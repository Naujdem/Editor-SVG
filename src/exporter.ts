import JSZip from 'jszip'
import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
import { frameSVGDocument, sceneSVG } from './anim'
import { projectFontCSS } from './fonts'
import type { Project } from './types'

type Progress = (done: number, total: number) => void

function loadImage(svg: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); res(img) }
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('No se pudo dibujar un cuadro (revise los SVG importados).')) }
    img.src = url
  })
}

async function drawFrame(ctx: CanvasRenderingContext2D, p: Project, frame: number, bg: boolean, fontCSS = '') {
  const { width: w, height: h } = ctx.canvas
  ctx.clearRect(0, 0, w, h)
  if (bg) { ctx.fillStyle = p.background || '#000000'; ctx.fillRect(0, 0, w, h) }
  const img = await loadImage(frameSVGDocument(p, frame, false, fontCSS))
  ctx.drawImage(img, 0, 0, w, h)
}

function canvasFor(p: Project, scale: number) {
  const c = document.createElement('canvas')
  // H.264 exige medidas pares
  c.width = Math.round((p.width * scale) / 2) * 2
  c.height = Math.round((p.height * scale) / 2) * 2
  return c
}

/** Secuencia de PNG (con transparencia si no hay fondo): DaVinci la importa como un solo clip. */
export async function exportPngSequence(p: Project, opts: { scale: number; bg: boolean }, onProgress: Progress, signal: AbortSignal): Promise<Blob> {
  const c = canvasFor(p, opts.scale)
  const ctx = c.getContext('2d')!
  const fontCSS = await projectFontCSS(p)
  const zip = new JSZip()
  const safe = (p.name || 'animacion').replace(/[\\/:*?"<>|]/g, '').trim() || 'animacion'
  const folder = zip.folder(safe)!
  const digits = String(p.frames).length < 4 ? 4 : String(p.frames).length
  for (let f = 0; f < p.frames; f++) {
    if (signal.aborted) throw new Error('Cancelado')
    await drawFrame(ctx, p, f, opts.bg, fontCSS)
    const blob = await new Promise<Blob>(r => c.toBlob(b => r(b!), 'image/png'))
    folder.file(`${safe.replace(/\s+/g, '_')}_${String(f).padStart(digits, '0')}.png`, blob)
    onProgress(f + 1, p.frames)
  }
  return zip.generateAsync({ type: 'blob', compression: 'STORE' })
}

async function pickVideoCodec(w: number, h: number, fps: number) {
  for (const codec of ['avc1.640033', 'avc1.64002A', 'avc1.640028', 'avc1.42E033']) {
    const cfg: VideoEncoderConfig = { codec, width: w, height: h, bitrate: Math.round(w * h * fps * 0.15), framerate: fps }
    try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return cfg } catch { /* probar el siguiente */ }
  }
  return null
}

async function pickAudioCodec(sampleRate: number, channels: number) {
  for (const [codec, mux] of [['mp4a.40.2', 'aac'], ['opus', 'opus']] as const) {
    const cfg: AudioEncoderConfig = { codec, sampleRate, numberOfChannels: channels, bitrate: 192000 }
    try { if ((await AudioEncoder.isConfigSupported(cfg)).supported) return { cfg, mux } } catch { /* siguiente */ }
  }
  return null
}

/** Video MP4 (H.264) cuadro a cuadro, sin perder cuadros; incluye la pista de audio si el navegador puede codificarla. */
export async function exportMp4(p: Project, audioBlob: Blob | null, opts: { scale: number }, onProgress: Progress, signal: AbortSignal): Promise<{ blob: Blob; audioIncluded: boolean }> {
  if (typeof VideoEncoder === 'undefined') throw new Error('Este navegador no permite exportar video. Use Chrome o Edge actualizados.')
  const c = canvasFor(p, opts.scale)
  const ctx = c.getContext('2d')!
  const fontCSS = await projectFontCSS(p)
  const vcfg = await pickVideoCodec(c.width, c.height, p.fps)
  if (!vcfg) throw new Error('El navegador no tiene codificador H.264 para ese tamaño. Pruebe exportar al 50 %.')

  // Audio: recortado a la duración y con el desfase de la pista
  let audio: { buf: AudioBuffer; acfg: AudioEncoderConfig; mux: 'aac' | 'opus' } | null = null
  if (audioBlob && p.audio && typeof AudioEncoder !== 'undefined') {
    try {
      const actx = new OfflineAudioContext(2, 48000, 48000)
      const decoded = await actx.decodeAudioData(await audioBlob.arrayBuffer())
      const dur = p.frames / p.fps
      const ch = Math.min(2, decoded.numberOfChannels)
      const out = new OfflineAudioContext(ch, Math.ceil(dur * 48000), 48000)
      const src = out.createBufferSource()
      src.buffer = decoded
      const gain = out.createGain()
      gain.gain.value = p.audio.volume
      src.connect(gain).connect(out.destination)
      const off = p.audio.offset / p.fps
      if (off >= 0) src.start(off)
      else src.start(0, -off)
      const rendered = await out.startRendering()
      const picked = await pickAudioCodec(48000, ch)
      if (picked) audio = { buf: rendered, acfg: picked.cfg, mux: picked.mux }
    } catch { audio = null }
  }

  const target = new ArrayBufferTarget()
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width: c.width, height: c.height, frameRate: p.fps },
    ...(audio ? { audio: { codec: audio.mux, sampleRate: 48000, numberOfChannels: audio.buf.numberOfChannels } } : {}),
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  })
  let failure: unknown = null
  const venc = new VideoEncoder({ output: (ch, meta) => muxer.addVideoChunk(ch, meta), error: e => { failure = e } })
  venc.configure(vcfg)

  for (let f = 0; f < p.frames; f++) {
    if (signal.aborted) throw new Error('Cancelado')
    if (failure) throw failure
    await drawFrame(ctx, p, f, true, fontCSS)
    const vf = new VideoFrame(c, { timestamp: Math.round((f * 1e6) / p.fps), duration: Math.round(1e6 / p.fps) })
    venc.encode(vf, { keyFrame: f % (p.fps * 2) === 0 })
    vf.close()
    if (venc.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 0))
    onProgress(f + 1, p.frames)
  }
  await venc.flush()

  if (audio) {
    const aenc = new AudioEncoder({ output: (ch, meta) => muxer.addAudioChunk(ch, meta), error: e => { failure = e } })
    aenc.configure(audio.acfg)
    const { buf } = audio
    const chunk = 1024
    for (let i = 0; i < buf.length; i += chunk) {
      const n = Math.min(chunk, buf.length - i)
      const data = new Float32Array(n * buf.numberOfChannels)
      for (let chn = 0; chn < buf.numberOfChannels; chn++) data.set(buf.getChannelData(chn).subarray(i, i + n), chn * n)
      const ad = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: buf.numberOfChannels, timestamp: Math.round((i / 48000) * 1e6), data })
      aenc.encode(ad)
      ad.close()
    }
    await aenc.flush()
  }
  if (failure) throw failure
  muxer.finalize()
  return { blob: new Blob([target.buffer], { type: 'video/mp4' }), audioIncluded: !!audio }
}

export async function exportFramePng(p: Project, frame: number, bg: boolean): Promise<Blob> {
  const c = canvasFor(p, 1)
  await drawFrame(c.getContext('2d')!, p, frame, bg, await projectFontCSS(p))
  return new Promise(r => c.toBlob(b => r(b!), 'image/png'))
}

const blobToDataUrl = (b: Blob) => new Promise<string>(res => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(b) })

/**
 * Página web de un solo archivo que reproduce la animación (con audio).
 * Cada cuadro va ya dibujado; los cuadros repetidos se guardan una sola vez.
 */
export async function exportHtml(p: Project, audioBlob: Blob | null, onProgress: Progress): Promise<Blob> {
  const uniq: string[] = []
  const index = new Map<string, number>()
  const seq: number[] = []
  // Las fotos se guardan una sola vez y los cuadros solo las nombran
  const imgs: string[] = []
  const imgIdx = new Map<string, number>()
  const strip = (svg: string) => svg.replace(/href="(data:[^"]+)"/g, (m, d: string) => {
    if (!d.slice(0, 60).includes(';base64,')) return m
    let i = imgIdx.get(d)
    if (i === undefined) { i = imgs.length; imgs.push(d); imgIdx.set(d, i) }
    return `href="@@IMG${i}@@"`
  })
  for (let f = 0; f < p.frames; f++) {
    const svg = strip(sceneSVG(p, f))
    let i = index.get(svg)
    if (i === undefined) { i = uniq.length; uniq.push(svg); index.set(svg, i) }
    seq.push(i)
    if (f % 10 === 0) { onProgress(f + 1, p.frames); await new Promise(r => setTimeout(r, 0)) }
  }
  const audio = audioBlob && p.audio ? { src: await blobToDataUrl(audioBlob), offset: p.audio.offset / p.fps, volume: p.audio.volume } : null
  const data = JSON.stringify({ w: p.width, h: p.height, fps: p.fps, bg: p.background, frames: uniq, seq, audio, imgs }).replace(/</g, '\\u003c')
  const title = (p.name || 'Animación').replace(/</g, '&lt;')
  const fontCSS = (await projectFontCSS(p)).replace(/<\/style/gi, '')
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>${fontCSS}</style><style>html,body{margin:0;height:100%;background:#111;font-family:system-ui,sans-serif}#w{height:100%;display:flex;flex-direction:column}#s{flex:1;display:grid;place-items:center;min-height:0}svg{max-width:100%;max-height:100%;cursor:pointer}#c{display:flex;gap:8px;align-items:center;padding:6px 10px;background:#222;color:#ddd}#c button{background:#0284c7;color:#fff;border:0;border-radius:4px;padding:4px 12px;font-size:15px;cursor:pointer}#c input{flex:1}</style></head>
<body><div id="w"><div id="s"></div><div id="c"><button id="pl">▶</button><input id="r" type="range" min="0" value="0"><span id="t"></span><label><input id="lp" type="checkbox" checked> bucle</label></div></div>
<script>
const D=${data};
const s=document.getElementById('s'),r=document.getElementById('r'),pl=document.getElementById('pl'),t=document.getElementById('t'),lp=document.getElementById('lp');
s.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+D.w+' '+D.h+'" width="'+D.w+'" height="'+D.h+'">'+(D.bg?'<rect width="100%" height="100%" fill="'+D.bg+'"/>':'')+'<g id="g"></g></svg>';
const g=document.getElementById('g');r.max=D.seq.length-1;
const U=D.imgs.map(d=>{const[h,b]=d.split(',');const s=atob(b),a=new Uint8Array(s.length);for(let i=0;i<s.length;i++)a[i]=s.charCodeAt(i);return URL.createObjectURL(new Blob([a],{type:h.slice(5).split(';')[0]}))});
D.frames=D.frames.map(x=>x.replace(/@@IMG(\\d+)@@/g,(_,i)=>U[+i]));
let f=0,on=false,t0=0,f0=0,last=-1;const a=D.audio?new Audio(D.audio.src):null;if(a)a.volume=D.audio.volume;
function show(n){f=n;r.value=n;const i=D.seq[n];if(i!==last){g.innerHTML=D.frames[i];last=i}t.textContent=(n/D.fps).toFixed(1)+' s'}
function au(){if(!a)return;a.pause();const x=f/D.fps-D.audio.offset;if(on&&x>=0&&x<a.duration){a.currentTime=x;a.play().catch(()=>{})}}
function tick(){if(!on)return;let n=f0+Math.floor((performance.now()-t0)/1000*D.fps);if(n>=D.seq.length){if(lp.checked){f0=0;t0=performance.now();n=0;show(0);au()}else{show(D.seq.length-1);stop();return}}if(n!==f)show(n);
if(a&&on&&a.paused&&n/D.fps-D.audio.offset>=0&&n/D.fps-D.audio.offset<a.duration-0.05)au();requestAnimationFrame(tick)}
function play(){if(f>=D.seq.length-1)show(0);on=true;f0=f;t0=performance.now();pl.textContent='⏸';au();requestAnimationFrame(tick)}
function stop(){on=false;pl.textContent='▶';if(a)a.pause()}
pl.onclick=()=>on?stop():play();s.onclick=()=>on?stop():play();r.oninput=()=>{stop();show(+r.value)};
document.addEventListener('keydown',e=>{if(e.key===' '){e.preventDefault();on?stop():play()}});
show(0);
</script></body></html>`
  return new Blob([html], { type: 'text/html' })
}
