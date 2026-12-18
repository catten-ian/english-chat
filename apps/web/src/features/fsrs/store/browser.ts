import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type { Card, Request } from '../api/cards'

export const useBrowser = defineStore('card-browser', () => {
  const query = ref({q:'',deck_name:'',state:'',tag:''})
  const cards = ref<Card[]>([])
  const decks = ref<{name:string}[]>([])
  const selected = ref<Card>()
  const fields = ref<Record<string,string>>({})
  const tags = ref('')
  const total = ref(0), offset = ref(0), limit = 40
  const loading = ref(false), saving = ref(false), message = ref('')
  const dirty = computed(() => !!selected.value && (
    JSON.stringify(fields.value) !== JSON.stringify(selected.value.fields) ||
    tags.value !== selected.value.tags.join(' ')))
  watch(dirty, changed => {
    if (changed && message.value === '已保存') message.value = ''
  })
  const canLeave = () => !saving.value && (!dirty.value || confirm('放弃尚未保存的修改？'))
  function select(card?: Card) {
    selected.value = card
    fields.value = {...card?.fields}
    tags.value = card?.tags.join(' ') || ''
    message.value = ''
  }
  let serial = 0
  async function load(request: Request, start = 0, preferred?: string) {
    if (!canLeave()) return
    const id = ++serial
    loading.value = true
    message.value = ''
    try {
      const page = await request('browseCards',{...query.value,offset:start,limit})
      if (id !== serial) return
      cards.value = page.cards
      decks.value = page.decks
      total.value = page.total
      offset.value = start
      select(page.cards.find(c => c.id === preferred) || page.cards[0])
    } catch (error) {
      if (serial === id) message.value = '读取失败，请重试。' + (error as Error).message
    } finally {
      if (serial === id) loading.value = false
    }
  }
  async function save(request: Request) {
    const card = selected.value
    if (!card || !dirty.value || saving.value || loading.value) return
    saving.value = true
    try {
      const updated = await request('updateCard',{card_id:card.id,expected_version:card.version,
        fields:fields.value,tags:[...new Set(tags.value.trim().split(/\s+/).filter(Boolean))]})
      cards.value = cards.value.map(c => {
        if (c.id === updated.id) return updated
        if (!updated.note_id || c.note_id !== updated.note_id) return c
        // A note edit bumps each sibling once. Each retains its own schedule.
        return {...c, fields:updated.fields, tags:updated.tags, version:c.version + 1}
      })
      select(updated)
      message.value = '已保存'
    } catch (error) { message.value = (error as Error).message + '，草稿已保留' }
    finally { saving.value = false }
  }
  async function toggleSuspend(request: Request) {
    const card = selected.value
    if (!card || dirty.value || saving.value || loading.value) return
    saving.value = true
    try {
      const updated = await request('suspendCard',{card_id:card.id,expected_version:card.version,suspended:!card.suspended})
      cards.value = cards.value.map(c => c.id === card.id ? updated : c)
      select(updated)
      message.value = updated.suspended ? '已暂停' : '已恢复复习'
    } catch (error) { message.value = (error as Error).message }
    finally { saving.value = false }
  }
  return { query,cards,decks,selected,fields,tags,total,offset,limit,loading,saving,message,dirty,canLeave,select,load,save,toggleSuspend }
})
