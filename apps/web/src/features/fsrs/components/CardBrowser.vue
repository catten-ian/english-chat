<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import HtmlField from './HtmlField.vue'
import ScheduleOptions from './ScheduleOptions.vue'
import { useBrowser } from '../store/browser'
import type { Card, Request } from '../api/cards'
import { titleOf, dueDate, states } from '../services/labels.js'
const props = defineProps<{ request: Request, close: () => void, sanitize: (html:string)=>string, showOptions:boolean }>()
const b = useBrowser()
const onOptions = ref(props.showOptions)
const optionsPanel = ref<InstanceType<typeof ScheduleOptions>>()
const canCloseOptions = () => optionsPanel.value?.canLeave() ?? true
defineExpose({canCloseOptions})
function openOptions() { if (b.canLeave()) onOptions.value = true }
function filterLeeches() {
  if (!b.canLeave()) return
  b.select(b.selected)
  b.query.tag = b.query.tag === 'leech' ? '' : 'leech'
  load()
}
const editing = ref(false)
const preview = ref(false)
const showBack = ref(false)
const sides = computed(() => {
  const entries = Object.entries(b.fields)
  const find = (pattern:RegExp) => entries.find(([key]) => pattern.test(key))
  const front = find(/^(question|front)$/i) || entries[0]
  const back = find(/^(answer|back)$/i) || entries.find(entry => entry !== front)
  const explanation = find(/^(explanation|notes)$/i)
  return {
    front: props.sanitize(front?.[1] || ''),
    back: props.sanitize(back?.[1] || ''),
    explanation: explanation && explanation !== front && explanation !== back ? props.sanitize(explanation[1]) : ''
  }
})
watch(() => b.selected?.id, () => { showBack.value = false })
function togglePreview() {
  preview.value = !preview.value
  showBack.value = false
}
const load = (start=0) => { editing.value = false; return b.load(props.request,start) }
function choose(card:Card) {
  if (b.loading || b.saving) return
  if (card.id !== b.selected?.id) {
    if (!b.canLeave()) return
    b.select(card)
  }
  editing.value = true
}
function move(by:number) {
  const next = b.cards[b.cards.findIndex(c => c.id === b.selected?.id) + by]
  if (next) choose(next)
}
function warnBeforeUnload(event:BeforeUnloadEvent) {
  if (!b.dirty) return
  event.preventDefault()
  event.returnValue = true
}
onMounted(() => {
  window.addEventListener('beforeunload',warnBeforeUnload)
  load()
})
onBeforeUnmount(() => window.removeEventListener('beforeunload',warnBeforeUnload))
</script>
<template>
  <ScheduleOptions v-if="onOptions" ref="optionsPanel" :decks="b.decks"
    :initial-deck="b.query.deck_name || b.selected?.deck_name || ''" :request="request" @back="onOptions = false" />
  <section v-else class="cb" :class="{editing}" @keydown.ctrl.s.prevent="b.save(request)" @keydown.meta.s.prevent="b.save(request)">
    <header><h2>浏览卡片</h2><span>共 {{ b.total }} 张</span><button @click="openOptions">排程设置</button><button @click="close">返回</button></header>
    <form @submit.prevent="load()">
      <input type="search" v-model.trim="b.query.q" placeholder="搜索问题、答案或标签" aria-label="搜索卡片">
      <select v-model="b.query.deck_name" aria-label="牌组" @change="load()">
        <option value="">全部牌组</option>
        <option v-for="d of b.decks" :key="d.name">{{ d.name }}</option>
      </select>
      <select v-model="b.query.state" aria-label="状态" @change="load()">
        <option value="">全部状态</option><option value="due">待处理</option>
        <option value="suspended">已暂停</option>
        <option v-for="(label,key) in states" :key="key" :value="key">{{ label }}</option>
      </select>
      <input v-model.trim="b.query.tag" placeholder="精确标签" aria-label="精确标签">
      <button class="accent" :disabled="b.saving">搜索</button>
      <button type="button" class="leech-filter" :aria-pressed="b.query.tag === 'leech'" @click="filterLeeches">难卡</button>
    </form>
    <main>
      <section class="list">
        <div class="rows" @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)">
          <div class="row heading"><span>正面</span><span>状态</span><span>到期日</span></div>
          <button v-for="card of b.cards" :key="card.id" class="row" :aria-pressed="card.id === b.selected?.id" @click="choose(card)">
            <span>{{ titleOf(card) }}<small>{{ card.deck_name }}</small></span>
            <span>{{ card.suspended ? '已暂停' : states[card.state_name as keyof typeof states] }}</span>
            <span>{{ dueDate(card) }}</span>
          </button>
          <p v-if="!b.cards.length">{{ b.loading ? '读取中…' : b.message || '没有符合条件的卡片' }}</p>
        </div>
        <footer>
          <button :disabled="!b.offset || b.loading" @click="load(b.offset-b.limit)">上一页</button>
          <span>{{ b.total ? b.offset+1 : 0 }} – {{ b.offset+b.cards.length }} / {{ b.total }}</span>
          <button :disabled="b.offset+b.limit>=b.total || b.loading" @click="load(b.offset+b.limit)">下一页</button>
        </footer>
      </section>
      <section class="editor" v-if="b.selected">
        <div class="fields">
          <button class="back" @click="editing=false">返回列表</button>
          <div class="editor-heading"><h3>{{ preview ? '预览卡片' : '编辑笔记' }}</h3>
            <button @click="togglePreview" :aria-pressed="preview">{{ preview ? '返回编辑' : '预览卡片' }}</button>
          </div>
          <div class="card-schedule">
            <p>{{ b.selected.deck_name }} · 复习 {{ b.selected.reps }} 次 · 遗忘 {{ b.selected.lapses }} 次<template v-if="b.selected.tags.includes('leech')"> · 难卡</template></p>
            <button :disabled="b.dirty || b.saving || b.loading" @click="b.toggleSuspend(request)">{{ b.selected.suspended ? '恢复复习' : '暂停复习' }}</button>
          </div>
          <section v-if="preview" class="card-preview" aria-label="卡片预览">
            <small>正面</small><div class="rich-content" v-html="sides.front"></div>
            <template v-if="showBack">
              <small>背面</small><div class="rich-content" v-html="sides.back"></div>
              <div v-if="sides.explanation" class="rich-content" v-html="sides.explanation"></div>
            </template>
            <button type="button" @click="showBack = !showBack">{{ showBack ? '只看正面' : '翻到背面' }}</button>
          </section>
          <fieldset v-show="!preview" :disabled="b.loading || b.saving">
            <HtmlField v-for="(_,name) in b.fields" :key="b.selected.id + ':' + name"
              :name="String(name)" :sanitize="sanitize" :disabled="b.loading || b.saving" v-model="b.fields[name]" />
            <label>标签（空格分隔）<input v-model="b.tags"></label>
          </fieldset>
        </div>
        <footer><span role="status">{{ b.message || (b.dirty ? '未保存' : '') }}</span>
          <button @click="b.load(request,b.offset,b.selected.id)" :disabled="b.saving">重新加载</button>
          <button class="accent" @click="b.save(request)" :disabled="!b.dirty || b.loading || b.saving">{{ b.saving ? '保存中' : '保存' }}</button>
        </footer>
      </section>
    </main>
  </section>
</template>
