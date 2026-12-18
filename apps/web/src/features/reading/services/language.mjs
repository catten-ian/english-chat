export function detectReadingLanguage(text) {
  const value = String(text || '')
  const cjk = (value.match(/[\u4e00-\u9fff]/g) || []).length
  const english = (value.match(/[A-Za-z]/g) || []).length
  return english > cjk ? 'en' : 'zh'
}
