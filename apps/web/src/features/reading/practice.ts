import { createApp } from 'vue'
import type { PracticeConnection, PracticeMode } from './api/practice'
import ReadingPractice from './components/ReadingPractice.vue'
import styles from './styles/practice.css?inline'

export function mountPractice(dialog: HTMLDialogElement, options: {
  title: string
  paragraphs: string[]
  initialMode: PracticeMode
  connection: PracticeConnection
  close: () => void
}) {
  const root = document.createElement('div')
  root.style.display = 'contents'
  const style = document.createElement('style')
  style.textContent = styles
  dialog.append(style, root)
  const app = createApp(ReadingPractice, options)
  app.mount(root)
  return () => app.unmount()
}
