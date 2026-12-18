export function titleOf(card) {
  const { Question, Front, ...rest } = card.fields
  return String(Question || Front || Object.values(rest).find(Boolean) || '未命名卡片')
    .replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}
export const states = {new:'新学', learning:'学习中', review:'复习', relearning:'重新学习'}
export function dueDate(card) {
  return card.state_name === 'new' ? '未学习' : new Date(card.due_at).toLocaleDateString('zh-CN')
}
