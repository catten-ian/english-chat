<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { DeckOptions, Preset, Request } from '../api/cards'

const props = defineProps<{ decks: {name:string}[], initialDeck: string, request: Request }>()
const emit = defineEmits<{ back: [] }>()
const deck = ref('')
const loaded = ref<Preset>()
const draft = ref<DeckOptions>()
const retention = ref(90)
const steps = ref(''), relearning = ref(''), weights = ref('')
const loading = ref(false), operation = ref<'save' | 'optimize'>(), message = ref('')
const days = ['周一','周二','周三','周四','周五','周六','周日']
const sourceLabels = { default:'标准参数', custom:'手动参数', optimized:'按历史优化' }

function apply(value:Preset) {
  loaded.value = value
  draft.value = {...value.options,easy_days:[...value.options.easy_days]}
  retention.value = Math.round(value.options.retention * 10000) / 100
  steps.value = value.options.learning_steps.join(' ')
  relearning.value = value.options.relearning_steps.join(' ')
  weights.value = value.options.weights?.join(', ') || ''
}
const dirty = computed(() => {
  const saved = loaded.value?.options
  return !!saved && (JSON.stringify(draft.value) !== JSON.stringify(saved) ||
    retention.value !== Math.round(saved.retention * 10000) / 100 ||
    steps.value !== saved.learning_steps.join(' ') || relearning.value !== saved.relearning_steps.join(' ') ||
    weights.value !== (saved.weights?.join(', ') || ''))
})
function canLeave() {
  return !operation.value && (!dirty.value || confirm('放弃尚未保存的排程设置？'))
}
defineExpose({canLeave})

let serial = 0
async function choose(name:string) {
  if (!name || !canLeave()) return
  const attempt = ++serial
  deck.value = name
  loading.value = true
  draft.value = undefined
  loaded.value = undefined
  message.value = ''
  try {
    const value = await props.request('deckOptions',{deck_name:name})
    if (attempt === serial) apply(value)
  } catch (error) {
    if (attempt === serial) message.value = (error as Error).message
  } finally { if (attempt === serial) loading.value = false }
}
watch(() => props.decks, decks => {
  if (!deck.value && decks.length) void choose(decks.find(d=>d.name===props.initialDeck)?.name || decks[0].name)
},{immediate:true})

const stepList = (value:string) => value.trim().split(/\s+/).filter(Boolean)
function fromDraft() {
  if (!draft.value) return
  const count = (value: number | null | '') => value === '' ? null : value
  const text = weights.value.trim()
  return {
    ...draft.value,
    retention: Number(retention.value) / 100,
    learning_steps:stepList(steps.value), relearning_steps:stepList(relearning.value),
    new_per_day:count(draft.value.new_per_day), reviews_per_day:count(draft.value.reviews_per_day),
    weights:text ? text.split(/[,\s]+/).map(Number) : null
  }
}

async function submit(kind:'save' | 'optimize') {
  const saved = loaded.value
  if (!saved || operation.value || loading.value || (kind === 'optimize' && dirty.value)) return
  if (kind === 'optimize' && !confirm('用这个牌组的复习历史重新拟合 FSRS-7 权重并应用？')) return
  operation.value = kind
  message.value = ''
  try {
    const payload = {deck_name:saved.deck_name,expected_revision:saved.revision}
    const next = kind === 'save'
      ? await props.request('saveDeckOptions',{...payload,options:fromDraft()})
      : await props.request('optimizeDeckOptions',payload)
    apply(next)
    message.value = kind === 'save' ? '设置已保存' : `已用 ${next.training_samples} 条评分优化并保存`
  } catch (error) { message.value = (error as Error).message }
  finally { operation.value = undefined }
}

function changeDeck(event:Event) {
  const select = event.target as HTMLSelectElement
  const target = select.value
  select.value = deck.value
  void choose(target)
}
</script>

<template>
  <section class="cb schedule-options">
    <header><h2>排程设置</h2><span></span><button @click="canLeave() && emit('back')">返回</button></header>
    <div class="schedule-scroll">
      <label>牌组
        <select :value="deck" :disabled="!!operation" @change="changeDeck">
          <option v-for="entry in decks" :key="entry.name" :value="entry.name">{{ entry.name }}</option>
        </select>
      </label>
      <p v-if="loading" role="status">读取中…</p>
      <p v-else-if="!decks.length">创建或导入卡片后，就能设置所属牌组的排程。</p>
      <template v-if="draft && loaded">
        <fieldset :disabled="!!operation">
          <section class="schedule-block">
            <h3>每日上限</h3>
            <div class="schedule-grid">
              <label>新学卡片<input v-model.number="draft.new_per_day" type="number" min="0" max="9999" placeholder="不限"></label>
              <label>到期复习<input v-model.number="draft.reviews_per_day" type="number" min="0" max="9999" placeholder="不限"></label>
            </div>
            <p>每天按所选时区凌晨 4 点换日。已在学习或重学的卡片可继续复习。</p>
          </section>
          <section class="schedule-block">
            <h3>FSRS-7</h3>
            <div class="schedule-grid">
              <label>目标保留率（%）<input v-model.number="retention" type="number" min="70" max="99" step="0.01"></label>
              <label>最大间隔（天）<input v-model.number="draft.maximum_interval" type="number" min="1" max="36500"></label>
              <label>学习步骤<input v-model="steps" placeholder="例如 1m 10m"></label>
              <label>重学步骤<input v-model="relearning" placeholder="例如 10m"></label>
            </div>
            <p>当前使用{{ sourceLabels[loaded.parameter_source] }}<template v-if="loaded.optimized_at"> · {{ new Date(loaded.optimized_at).toLocaleDateString() }} · {{ loaded.training_samples }} 条训练评分</template>。</p>
            <div class="schedule-actions">
              <button :disabled="dirty || !!operation" @click="submit('optimize')">{{ operation === 'optimize' ? '正在优化…' : '用复习历史优化' }}</button>
            </div>
            <details>
              <summary>手动编辑 FSRS-7 权重</summary>
              <label>FSRS-7 权重<textarea v-model="weights" rows="3" placeholder="留空使用标准参数"></textarea></label>
              <p>这里只接受同版本权重。保存后应用于后续评分，已有到期日继续有效。</p>
            </details>
          </section>
          <section class="schedule-block">
            <h3>难卡（Leech）</h3>
            <div class="schedule-grid">
              <label>遗忘次数阈值<input v-model.number="draft.leech_threshold" type="number" min="0" max="999"></label>
              <label>达到阈值时
                <select v-model="draft.leech_action"><option value="tag">添加难卡标签</option><option value="suspend">添加标签并暂停</option></select>
              </label>
            </div>
            <p>设为 0 则关闭自动标记。可以在卡片浏览器筛选难卡并恢复复习。</p>
          </section>
          <section class="schedule-block">
            <h3>轻松日</h3>
            <div class="schedule-days">
              <label v-for="(day,i) in days" :key="day">{{ day }}
                <select v-model="draft.easy_days[i]"><option value="normal">正常</option><option value="reduced">少量</option><option value="minimum">尽量少</option></select>
              </label>
            </div>
            <p>在 FSRS 允许的间隔范围内优先安排到负载较低的日子。已到期的卡片仍会出现在复习队列中。</p>
            <label>时区<input v-model.trim="draft.time_zone" placeholder="Asia/Shanghai"></label>
          </section>
        </fieldset>
      </template>
    </div>
    <footer>
      <span role="status">{{ message || (dirty ? '有未保存的修改' : '') }}</span>
      <button v-if="deck && !loaded && !loading" @click="choose(deck)">重试</button>
      <button class="accent" :disabled="!draft || !dirty || !!operation" @click="submit('save')">{{ operation === 'save' ? '保存中…' : '保存设置' }}</button>
    </footer>
  </section>
</template>
