import {
  normalizeTranslationPrompt,
  translationCategoryLabel,
  translationStatKey,
  uniqueTranslationEntries
} from '../services/history.mjs'

export const translationHistoryApi = {
  normalizePrompt: normalizeTranslationPrompt,
  categoryLabel: translationCategoryLabel,
  statKey: translationStatKey,
  uniqueEntries: uniqueTranslationEntries
}
