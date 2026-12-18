export function translationStatKey(categoryKey, index) {
  return String(categoryKey) + ':' + index
}

export function normalizeTranslationPrompt(text) {
  return String(text || '').normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu, '')
}

export function uniqueTranslationEntries(entries) {
  const seen = new Set()
  return (Array.isArray(entries) ? entries : []).filter(entry => {
    const key = normalizeTranslationPrompt(entry?.item?.zh)
    if (!key) return true
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function translationCategoryLabel(categoryKey, bank) {
  return String(bank?.label || categoryKey).replace(/\s*[（(]\s*\d+\s*题\s*[）)]/g, '').trim()
}
