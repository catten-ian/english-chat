import {createApp} from 'vue'
import {createPinia} from 'pinia'
import CardBrowser from './components/CardBrowser.vue'
import {useBrowser} from './store/browser'
import type {Request} from './api/cards'
import css from './styles/browser.css?inline'

export function mount(dialog:HTMLDialogElement,request:Request,sanitize:(html:string)=>string,showOptions = false) {
  const pinia = createPinia()
  const close = () => { if (view.canCloseOptions() && useBrowser(pinia).canLeave()) dialog.close() }
  dialog.oncancel = e => { e.preventDefault(); close() }
  const app = createApp(CardBrowser,{request,close,sanitize,showOptions})
  const style = document.createElement('style')
  style.textContent = css
  const view = app.use(pinia).mount(dialog) as InstanceType<typeof CardBrowser>
  dialog.prepend(style)
  return () => app.unmount()
}
