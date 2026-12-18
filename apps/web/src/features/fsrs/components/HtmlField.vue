<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
const props = defineProps<{ name:string, disabled:boolean, sanitize:(html:string)=>string }>()
const model = defineModel<string>({required:true})
const source = ref(false)
const visual = ref<HTMLDivElement>()
const code = ref<HTMLTextAreaElement>()
const warning = ref(false)
const preview = computed(() => props.sanitize(model.value))
const commands = [
  ['bold','B','加粗 (Ctrl+B)'],['italic','I','斜体 (Ctrl+I)'],['underline','U','下划线 (Ctrl+U)'],
  ['strikeThrough','S','删除线'],['superscript','x²','上标'],['subscript','x₂','下标'],
  ['insertUnorderedList','• 列表','无序列表'],['removeFormat','Tx','清除格式']
]
let lastInput:string | null = null
function refresh() {
  if (!visual.value || source.value) return
  const safe = preview.value
  visual.value.innerHTML = safe
  const template = document.createElement('template')
  template.innerHTML = model.value
  // Ignore harmless CSS serialization differences such as a trailing ';'.
  template.content.querySelectorAll<HTMLElement>('[style]').forEach(el => {
    const css = el.style.cssText
    if (css) el.setAttribute('style',css)
  })
  warning.value = safe !== template.innerHTML
}
watch([visual,model],() => {
  if (lastInput !== model.value || !visual.value?.matches(':focus')) refresh()
  lastInput = null
},{flush:'post'})
function changed() {
  if (!visual.value || warning.value) return
  lastInput = visual.value.innerHTML
  model.value = lastInput
}
async function toggle() {
  if (props.disabled) return
  source.value = !source.value
  await nextTick()
  if (source.value) code.value?.focus()
  else { refresh(); visual.value?.focus() }
}
function command(action:string, value?:string) {
  if (props.disabled || warning.value || !visual.value) return
  visual.value.focus()
  // These browser commands preserve the editor undo stack and selection.
  document.execCommand(action,false,value)
  changed()
}
function paste(e:ClipboardEvent) {
  const html = e.clipboardData?.getData('text/html')
  if (html) command('insertHTML',props.sanitize(html))
  else command('insertText',e.clipboardData?.getData('text/plain') || '')
}
function shortcut(e:KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'x') {
    e.preventDefault()
    toggle()
  }
}
</script>
<template>
  <section class="html-field" @keydown="shortcut">
    <div class="field-title"><strong>{{ name }}</strong>
      <button type="button" class="code-mode" :aria-pressed="source" :title="name + ' · Ctrl+Shift+X'" @click="toggle">
        {{ source ? '可视编辑' : '〈〉 HTML' }}
      </button>
    </div>
    <div class="source-panel" v-if="source">
      <textarea ref="code" class="source" :aria-label="name + ' HTML'" v-model="model" rows="5" spellcheck="false" autocapitalize="off" autocorrect="off"></textarea>
      <div class="preview-title">实时预览</div>
      <div class="rich-content" :aria-label="name + ' 预览'" v-html="preview"></div>
    </div>
    <div class="rich-box" v-else>
      <div class="format-tools" role="toolbar" :aria-label="name + ' 格式'">
        <button v-for="[action,label,title] in commands" :key="action" :class="action"
          type="button" :disabled="warning" :aria-label="title" :title="title" @mousedown.prevent @click="command(action)">{{ label }}</button>
        <button type="button" :disabled="warning" title="红色文字" aria-label="红色文字" class="red-text" @mousedown.prevent @click="command('foreColor','#b91c1c')">A</button>
        <button type="button" :disabled="warning" title="高亮" aria-label="高亮" @mousedown.prevent @click="command('hiliteColor','#fef08a')"><mark>A</mark></button>
      </div>
      <div ref="visual" class="rich-content" :contenteditable="!disabled && !warning" role="textbox" aria-multiline="true"
        :aria-label="name" @input="changed" @paste.prevent="paste" @drop.prevent></div>
    </div>
    <small v-if="warning && !source">此字段含未支持的标记。预览只读，请在 HTML 模式编辑以保留原文。</small>
  </section>
</template>
