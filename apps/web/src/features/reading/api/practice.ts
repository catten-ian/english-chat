export type PracticeMode = 'typing' | 'recall' | 'shadowing'
export type Capture = { stop: () => void; result: Promise<Blob>; dispose: () => void }
export type Assessment = { html: string; complete: boolean; error: string }
export interface PracticeConnection {
  sample: (text: string, signal: AbortSignal) => Promise<Blob>
  playSample: (blob: Blob, done: (reason: string) => void) => () => void
  capture: (signal: AbortSignal) => Promise<Capture>
  prepare: (recording: Blob) => Promise<Blob>
  assess: (blob: Blob, text: string, kind: 'sentence' | 'paragraph', signal: AbortSignal) => Promise<Assessment>
}
