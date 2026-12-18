import {computed, ref} from 'vue'
import {normalizeSelection} from '../services/lemma'

export function useVocabularySelection() {
  const input = ref('')
  const context = ref('')
  const enabled = ref(true)
  const normalized = computed(() => normalizeSelection(input.value, context.value, enabled.value))
  return {input, context, enabled, normalized}
}
