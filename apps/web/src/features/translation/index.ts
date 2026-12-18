import { translationHistoryApi } from './api/history'

export const TranslationFeature = {
  history: translationHistoryApi
}

Object.assign(globalThis, { TranslationFeature })
