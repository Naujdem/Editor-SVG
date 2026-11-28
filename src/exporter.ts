import JSZip from 'jszip'
import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
import { frameSVGDocument } from './anim'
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

async function drawFrame(ctx: CanvasRenderingContext2D, p: Project, frame: number, bg: boolean) {
  const { width: w, height: h } = ctx.canvas
  ctx.clearRect(0, 0, w, h)
  if (bg) { ctx.fillStyle = p.background || '#000000'; ctx.fillRect(0, 0, w, h) }
  const img = await loadImage(frameSVGDocument(p, frame, false))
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
  const zip = new JSZip()
  const folder = zip.folder(p.name || 'animacion')!
  const digits = String(p.frames).length < 4 ? 4 : String(p.frames).length
  for (let f = 0; f < p.frames; f++) {
    if (signal.aborted) throw new Error('Cancelado')
    await drawFrame(ctx, p, f, opts.bg)
    const blob = await new Promise<Blob>(r => c.toBlob(b => r(b!), 'image/png'))
    folder.file(`${(p.name || 'cuadro').replace(/\s+/g, '_')}_${String(f).padStart(digits, '0')}.png`, blob)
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
    await drawFrame(ctx, p, f, true)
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
  await drawFrame(c.getContext('2d')!, p, frame, bg)
  return new Promise(r => c.toBlob(b => r(b!), 'image/png'))
}
