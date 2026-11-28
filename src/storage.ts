import type { Project } from './types'

const KEY = 'editor-animaciones:proyecto'

export function loadLocal(): Project | null {
  try {
    const s = localStorage.getItem(KEY)
    return s ? (JSON.parse(s) as Project) : null
  } catch { return null }
}

export function saveLocal(p: Project) {
  const json = JSON.stringify(p)
  // Con fotos el proyecto puede pasar el límite del navegador: IndexedDB guarda siempre la copia completa
  try { localStorage.setItem(KEY, json) } catch { try { localStorage.removeItem(KEY) } catch { /* nada */ } }
  putFile('project', new Blob([json])).catch(() => {})
}

export async function loadStored(): Promise<Project | null> {
  try { const b = await getFile('project'); return b ? (JSON.parse(await b.text()) as Project) : null } catch { return null }
}

// El audio es pesado: va en IndexedDB
function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('editor-animaciones', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('files')
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}

async function putFile(key: string, blob: Blob | null) {
  const d = await db()
  await new Promise<void>((res, rej) => {
    const tx = d.transaction('files', 'readwrite')
    if (blob) tx.objectStore('files').put(blob, key)
    else tx.objectStore('files').delete(key)
    tx.oncomplete = () => res()
    tx.onerror = () => rej(tx.error)
  })
}
async function getFile(key: string): Promise<Blob | null> {
  const d = await db()
  return new Promise(res => {
    const r = d.transaction('files').objectStore('files').get(key)
    r.onsuccess = () => res((r.result as Blob) ?? null)
    r.onerror = () => res(null)
  })
}

export async function putAudio(blob: Blob | null) {
  const d = await db()
  await new Promise<void>((res, rej) => {
    const tx = d.transaction('files', 'readwrite')
    if (blob) tx.objectStore('files').put(blob, 'audio')
    else tx.objectStore('files').delete('audio')
    tx.oncomplete = () => res()
    tx.onerror = () => rej(tx.error)
  })
}

export async function getAudio(): Promise<Blob | null> {
  const d = await db()
  return new Promise(res => {
    const r = d.transaction('files').objectStore('files').get('audio')
    r.onsuccess = () => res((r.result as Blob) ?? null)
    r.onerror = () => res(null)
  })
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

const blobToDataUrl = (b: Blob) => new Promise<string>(res => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(b) })

/** Archivo de proyecto: el JSON con el audio incluido. */
export async function projectFile(p: Project, audio: Blob | null): Promise<Blob> {
  const data = { app: 'editor-animaciones', version: 1, project: p, audio: audio ? await blobToDataUrl(audio) : null }
  return new Blob([JSON.stringify(data)], { type: 'application/json' })
}

export async function readProjectFile(file: File): Promise<{ project: Project; audio: Blob | null }> {
  const data = JSON.parse(await file.text())
  if (!data.project?.elements) throw new Error('Ese archivo no es un proyecto del editor.')
  const audio = data.audio ? await (await fetch(data.audio)).blob() : null
  return { project: data.project, audio }
}
