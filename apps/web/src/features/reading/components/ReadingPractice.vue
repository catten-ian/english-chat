<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref } from 'vue'
import type { Assessment, Capture, PracticeConnection, PracticeMode } from '../api/practice'
import { detectReadingLanguage } from '../services/language.mjs'
import { compareRecall, compareTyping, practiceRounds, practiceSections } from '../services/practice.mjs'

const props = defineProps<{
  title: string
  paragraphs: string[]
  initialMode: PracticeMode
  connection: PracticeConnection
  close: () => void
}>()

const modes = [
  { id: 'typing', name: '跟打' },
  { id: 'recall', name: '背诵' },
  { id: 'shadowing', name: '跟读' }
] as const
const state = reactive({
  typing: { size: 1 as number | 'paragraph', page: 0, answer: '' },
  recall: { size: 1 as number | 'paragraph', page: 0, answer: '' },
  shadowing: { size: 1 as number | 'paragraph', page: 0, answer: '' }
})
const sections = practiceSections(props.paragraphs)
const mode = ref(props.initialMode)
const active = computed(() => state[mode.value])
const rounds = computed(() => practiceRounds(sections, active.value.size))
const round = computed(() => rounds.value[active.value.page])
const reference = computed(() => round.value?.text || '')
const input = ref<HTMLTextAreaElement>()
const passage = ref<HTMLElement>()
const stage = ref<'read' | 'recall' | 'review'>('read')
const typing = computed(() => compareTyping(reference.value, active.value.answer))
const recall = computed(() => compareRecall(reference.value, active.value.answer))
const english = computed(() => detectReadingLanguage(reference.value) === 'en')
const showSource = ref(true)
const error = ref('')
const activity = ref<'sample' | 'permission' | 'recording' | 'preparing' | 'scoring' | ''>('')
const samplePlaying = ref(false)
const recordingURL = ref('')
const assessment = ref<Assessment>()
const replay = ref<HTMLAudioElement>()
let sample: Blob | undefined
let recording: Blob | undefined
let capture: Capture | undefined
let request: AbortController | undefined
let stopSample: (() => void) | undefined

function clearAudio() {
  request?.abort()
  request = undefined
  capture?.dispose()
  capture = undefined
  stopSample?.()
  stopSample = undefined
  replay.value?.pause()
  if (recordingURL.value) URL.revokeObjectURL(recordingURL.value)
  recordingURL.value = ''
  recording = undefined
  sample = undefined
  assessment.value = undefined
  activity.value = ''
  samplePlaying.value = false
  showSource.value = true
  error.value = ''
}

onBeforeUnmount(clearAudio)

function switchPractice(next: PracticeMode) {
  if (mode.value === next) return
  if (mode.value === 'shadowing') clearAudio()
  mode.value = next
}

function resetRound() {
  if (mode.value === 'shadowing') clearAudio()
  active.value.answer = ''
  if (mode.value === 'recall') stage.value = 'read'
}

function goTo(page: number) {
  if (page < 0 || page >= rounds.value.length || page === active.value.page) return
  resetRound()
  active.value.page = page
  void nextTick(() => (mode.value === 'typing' ? input.value : passage.value)?.focus())
}

function setSize(event: Event) {
  const selected = (event.target as HTMLSelectElement).value
  const oldStart = round.value?.start ?? 0
  resetRound()
  active.value.size = selected === 'paragraph' ? 'paragraph' : Number(selected)
  active.value.page = Math.max(0, rounds.value.findIndex(item => item.start <= oldStart && oldStart < item.end))
}

function beginRecall() {
  active.value.answer = ''
  stage.value = 'recall'
  void nextTick(() => input.value?.focus())
}

function reviewRecall() {
  stage.value = 'review'
  void nextTick(() => passage.value?.focus())
}

function pauseSample() {
  stopSample?.()
  stopSample = undefined
}

async function playSample() {
  if (samplePlaying.value) { pauseSample(); return }
  const controller = request = new AbortController()
  activity.value = 'sample'
  error.value = ''
  replay.value?.pause()
  try {
    const audio = sample || await props.connection.sample(reference.value, controller.signal)
    if (controller.signal.aborted) return
    sample = audio
    samplePlaying.value = true
    stopSample = props.connection.playSample(sample, reason => {
      samplePlaying.value = false
      if (reason === 'error') error.value = '示范音频播放失败，请重试。'
    })
  } catch (cause) {
    if (!controller.signal.aborted) error.value = cause instanceof Error ? cause.message : '示范音频暂不可用。'
  } finally {
    if (request === controller) {
      request = undefined
      activity.value = ''
    }
  }
}

async function record() {
  const controller = request = new AbortController()
  activity.value = 'permission'
  error.value = ''
  pauseSample()
  replay.value?.pause()
  try {
    const current = await props.connection.capture(controller.signal)
    if (controller.signal.aborted) { current.dispose(); return }
    capture = current
    activity.value = 'recording'
    const raw = await current.result
    if (controller.signal.aborted) return
    capture = undefined
    activity.value = 'preparing'
    const blob = await props.connection.prepare(raw)
    if (controller.signal.aborted) return
    if (recordingURL.value) URL.revokeObjectURL(recordingURL.value)
    recordingURL.value = URL.createObjectURL(blob)
    recording = blob
    assessment.value = undefined
  } catch (cause) {
    if (!controller.signal.aborted) error.value = cause instanceof Error && cause.name === 'NotAllowedError'
      ? '请允许麦克风权限后再录音。'
      : cause instanceof Error ? cause.message : '录音失败，请重试。'
  } finally {
    if (request === controller) {
      request = undefined
      capture = undefined
      activity.value = ''
    }
  }
}

async function score() {
  if (!recording) return
  const controller = request = new AbortController()
  activity.value = 'scoring'
  error.value = ''
  pauseSample()
  replay.value?.pause()
  const kind = round.value.end - round.value.start > 1 || reference.value.length > 350 ? 'paragraph' : 'sentence'
  try {
    const result = await props.connection.assess(recording, reference.value, kind, controller.signal)
    if (controller.signal.aborted) return
    if (result.complete || !assessment.value?.complete) assessment.value = result
    error.value = result.error
  } catch (cause) {
    if (!controller.signal.aborted) error.value = cause instanceof Error ? cause.message : '评测未完成，请用本次录音重试。'
  } finally {
    if (request === controller) {
      request = undefined
      activity.value = ''
    }
  }
}
</script>

<template>
  <header class="rdp-header">
    <div>
      <h2 id="rdPracticeTitle">文章练习</h2>
      <p>{{ title }}</p>
    </div>
    <button class="rdp-close" type="button" aria-label="关闭文章练习" autofocus @click="close">×</button>
  </header>
  <div class="rdp-toolbar">
    <div class="rdp-modes" role="group" aria-label="练习方式">
      <button v-for="item in modes" :key="item.id" type="button" :aria-pressed="mode === item.id"
        @click="switchPractice(item.id)">{{ item.name }}</button>
    </div>
    <label class="rdp-size">每轮
      <select :value="active.size" :disabled="!!activity" @change="setSize">
        <option v-for="size in [1, 2, 3, 5, 10]" :key="size" :value="size">{{ size }} 句</option>
        <option value="paragraph">1 段</option>
      </select>
    </label>
  </div>

  <section v-if="round" class="rdp-body" :key="mode">
    <h3 ref="passage" tabindex="-1">{{ mode === 'typing' ? '按原文输入' : mode === 'shadowing' ? '听示范并跟读' :
      stage === 'read' ? '先记住这段原文' : stage === 'recall' ? '凭记忆写下原文' : '核对背诵结果' }}</h3>

    <template v-if="mode === 'typing'">
      <div class="rdp-passage" :lang="english ? 'en' : undefined" aria-label="跟打原文">
        <span v-for="(run, index) in typing.runs" :key="index" :class="'rdp-' + run.kind">{{ run.text }}</span>
      </div>
      <label class="rdp-field">跟打输入
        <textarea v-model="active.answer" ref="input" rows="3" :maxlength="reference.length + 200"
          autocomplete="off" autocapitalize="off" :spellcheck="false" />
      </label>
      <p v-if="typing.complete" class="rdp-success" role="status">本轮跟打完成。</p>
      <p v-else class="rdp-meta">正确 {{ typing.correct }} / {{ typing.total }} 字符<span v-if="typing.extra"> · 多输入 {{ typing.extra }} 字符</span></p>
    </template>

    <template v-else-if="mode === 'recall'">
      <div v-if="stage !== 'recall'" class="rdp-passage" :lang="english ? 'en' : undefined" aria-label="背诵原文"><span v-if="stage === 'review'" class="rdp-passage-label">原文</span>{{ reference }}</div>
      <button v-if="stage === 'read'" class="rdp-primary" type="button" @click="beginRecall">遮住原文，开始默写</button>
      <form v-else-if="stage === 'recall'" class="rdp-recall" @submit.prevent="reviewRecall">
        <label class="rdp-field">默写内容
          <textarea v-model="active.answer" ref="input" rows="4" :maxlength="reference.length * 2 + 100"
            autocomplete="off" autocapitalize="off" :spellcheck="false" />
        </label>
        <button type="submit" class="rdp-primary" :disabled="!active.answer.trim()">核对原文</button>
      </form>
      <template v-else>
        <p class="rdp-passage rdp-answer" aria-label="你的默写"><span class="rdp-passage-label">你的默写</span>{{ active.answer }}</p>
        <p v-if="!recall.errors" class="rdp-success" role="status">默写与原文一致。</p>
        <template v-else>
          <p class="rdp-meta" role="status">有 {{ recall.errors }} 处差异</p>
          <ul class="rdp-differences" aria-label="默写差异">
            <li v-for="(change, index) in recall.changes" :key="index">
              <span v-if="change.kind === 'missing'">漏写</span>
              <span v-else-if="change.kind === 'extra'">多写</span>
              <span v-else>写错</span>
              <del v-if="change.typed">{{ change.typed }}</del>
              <ins v-if="change.expected">{{ change.expected }}</ins>
            </li>
          </ul>
        </template>
        <button type="button" @click="beginRecall">重新默写</button>
      </template>
    </template>

    <template v-else>
      <div v-if="showSource" class="rdp-passage" :lang="english ? 'en' : undefined">{{ reference }}</div>
      <p v-if="!english" class="rdp-meta">跟读评分支持英文内容。</p>
      <div v-else class="rdp-voice">
        <div class="rdp-actions">
          <button type="button" :disabled="!!activity" @click="playSample">
            {{ activity === 'sample' ? '正在生成…' : samplePlaying ? '停止播放' : '听示范' }}
          </button>
          <button type="button" :aria-expanded="showSource" @click="showSource = !showSource">
            {{ showSource ? '隐藏原文' : '显示原文' }}
          </button>
          <button v-if="activity === 'recording'" type="button" class="rdp-primary" @click="capture?.stop()">结束录音</button>
          <button v-else type="button" :class="{ 'rdp-primary': !recordingURL }" :disabled="!!activity" @click="record">
            {{ activity === 'permission' ? '正在打开麦克风…' : activity === 'preparing' ? '正在处理录音…' : recordingURL ? '重新录音' : '开始录音' }}
          </button>
        </div>
        <p v-if="activity === 'recording'" class="rdp-recording" role="status">录音中 · 最长 110 秒</p>
        <template v-if="recordingURL && !['permission', 'recording', 'preparing'].includes(activity)">
          <audio ref="replay" :src="recordingURL" controls preload="metadata" aria-label="回听本轮录音" @play="pauseSample" />
          <button type="button" :class="{ 'rdp-primary': !assessment?.complete }" :disabled="!!activity" @click="score">
            {{ activity === 'scoring' ? '讯飞和驰声正在评分…' : error ? '用本次录音重试' : assessment ? '重新评分' : '提交双评' }}
          </button>
        </template>
        <p v-if="error" class="rdp-error" role="alert">{{ error }}</p>
        <section v-if="assessment?.html" class="rdp-grade" aria-label="跟读评分结果" v-html="assessment.html" />
      </div>
    </template>
  </section>
  <p v-else class="rdp-body">当前文章没有可练习的正文。</p>

  <footer class="rdp-footer">
    <button type="button" :disabled="!active.page || !!activity" @click="goTo(active.page - 1)">上一轮</button>
    <span class="rdp-meta" aria-live="polite">第 {{ rounds.length ? active.page + 1 : 0 }} / {{ rounds.length }} 轮</span>
    <button type="button" :disabled="active.page + 1 >= rounds.length || !!activity"
      :class="{ 'rdp-primary': mode === 'typing' && typing.complete || mode === 'recall' && stage === 'review' || assessment?.complete }"
      @click="goTo(active.page + 1)">下一轮</button>
  </footer>
</template>
