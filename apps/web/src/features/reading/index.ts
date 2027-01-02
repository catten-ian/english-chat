import { readingApi } from './api/language'

export const ReadingFeature = {
  api: readingApi,
  loadPractice: async () => (await import('./practice')).mountPractice
}
Object.assign(globalThis, { ReadingFeature })
