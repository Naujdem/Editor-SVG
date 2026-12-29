export type ElType = 'rect' | 'ellipse' | 'polygon' | 'line' | 'path' | 'text' | 'svg' | 'group' | 'camera'

export type Ease = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'hold' | 'custom'

/** Propiedades que se pueden animar con fotogramas clave. */
export type AnimProp =
  | 'x' | 'y' | 'w' | 'h' | 'rotation' | 'opacity'
  | 'fill' | 'stroke' | 'strokeWidth' | 'draw' | 'd' | 'blur' | 'sx' | 'sy' | 'bright' | 'contrast' | 'sat' | 'hue'

export const NUM_PROPS: AnimProp[] = ['x', 'y', 'w', 'h', 'rotation', 'opacity', 'strokeWidth', 'draw', 'blur', 'sx', 'sy', 'bright', 'contrast', 'sat', 'hue']
export const COLOR_PROPS: AnimProp[] = ['fill', 'stroke']

export const PROP_LABEL: Record<AnimProp, string> = {
  x: 'Posición X', y: 'Posición Y', w: 'Ancho', h: 'Alto', rotation: 'Rotación',
  opacity: 'Opacidad', fill: 'Relleno', stroke: 'Borde', strokeWidth: 'Grosor', draw: 'Trazo dibujado', d: 'Forma', blur: 'Desenfoque', sx: 'Voltear ↔', sy: 'Voltear ↕', bright: 'Brillo', contrast: 'Contraste', sat: 'Saturación', hue: 'Tono',
}

export interface Keyframe {
  frame: number
  value: number | string
  ease: Ease
  /** Curva propia (como cubic-bezier de CSS) cuando ease = 'custom'. */
  bez?: [number, number, number, number]
}

export interface Base {
  x: number; y: number; w: number; h: number
  rotation: number; opacity: number
  fill: string; stroke: string; strokeWidth: number
  /** 0–1: cuánto del contorno está dibujado (efecto "se va dibujando"). */
  draw: number
  /** Forma (trazo SVG) de las capas de tipo path; se puede animar para transformar una figura en otra. */
  d?: string
  /** Desenfoque en px. */
  blur?: number
  /** Espejo animable: 1 normal, −1 volteado; los valores de en medio se ven como si girara. */
  sx?: number
  sy?: number
  /** Filtros (100 = normal; tono en grados). */
  bright?: number
  contrast?: number
  sat?: number
  hue?: number
}

export interface El {
  id: string
  name: string
  type: ElType
  base: Base
  tracks: Partial<Record<AnimProp, Keyframe[]>>
  visible: boolean
  locked: boolean
  /** Cuadro en que aparece y en que desaparece (inclusive). */
  inFrame: number
  outFrame: number
  /** Tamaño original del contenido (path, texto, svg) para escalarlo a w×h. */
  ow?: number
  oh?: number
  /** Origen del viewBox del SVG importado. */
  ox?: number
  oy?: number
  d?: string
  text?: string
  fontSize?: number
  fontWeight?: number
  fontFamily?: string
  italic?: boolean
  underline?: boolean
  align?: 'left' | 'center' | 'right'
  letterSpacing?: number
  lineHeight?: number
  svg?: string
  sides?: number
  star?: boolean
  arrow?: boolean
  noFill?: boolean
  /** Grupo al que pertenece: su posición y animación son relativas al centro del grupo. */
  parent?: string
  /** El recorrido pasa en curva suave por las claves de posición. */
  curve?: boolean
  /** Pivote: punto desde el que gira, crece y se voltea, relativo al recuadro (−0,5…0,5; 0,0 = centro). La posición X/Y es la de este punto. */
  pivot?: [number, number]
  flipX?: boolean
  /** Relleno degradado: del color de relleno a `c2`. */
  gradient?: { type: 'linear' | 'radial'; c2: string; angle: number }
  flipY?: boolean
  shadow?: boolean
  /** Filtros fijos de un clic. */
  grayscale?: boolean
  sepia?: boolean
  invert?: boolean
  blend?: 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'color-dodge' | 'difference'
  /** Esta capa no se ve: sirve de recorte (máscara) para otras. */
  asMask?: boolean
  /** Id de la capa que la recorta: solo se ve lo que queda dentro de esa forma. */
  maskId?: string
  /** Recorte invertido: se ve lo que queda fuera de la forma. */
  maskInvert?: boolean
}

export interface AudioClip {
  name: string
  /** Desfase en cuadros desde el inicio de la animación. */
  offset: number
  volume: number
  /** Duración del audio en segundos. */
  seconds?: number
}

export interface Project {
  name: string
  width: number
  height: number
  fps: number
  frames: number
  background: string | null
  elements: El[]
  audio: AudioClip | null
  /** Marcadores en la línea de tiempo (cuadros), p. ej. golpes o palabras del audio. */
  markers?: number[]
  /** Dibujo propuesto por la IA que está en revisión. */
  propuesta?: { ids: string[]; foto: string; opacidad: number; bloqueada: boolean }
}
