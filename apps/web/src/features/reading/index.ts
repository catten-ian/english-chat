import { readingApi } from './api/language'

export const ReadingFeature = { api: readingApi }
Object.assign(globalThis, { ReadingFeature })
