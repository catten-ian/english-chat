import {createLemmatizer} from '../../../../../packages/learning/lemma.mjs'
import * as learningEvents from '../../../../../packages/learning/events.mjs'

declare const __VOCAB_FORMS__: {
  verbs: string, nouns: string, adjectives: string, participles:string, irregular: Record<string, string>
}

const normalizeVocabLemma = createLemmatizer(__VOCAB_FORMS__)
const vocabularyFeature = {
  normalizeSelection: (value:string, context = '', enabled = true) => normalizeVocabLemma(value, context, enabled),
  createLearningEvent: learningEvents.createLearningEvent,
  learningEventId: learningEvents.eventId
}

// Existing pages share this synchronous adapter, including standalone reports.
Object.assign(globalThis, {
  normalizeVocabLemma,
  VocabularyFeature: vocabularyFeature,
  createLearningEvent: learningEvents.createLearningEvent,
  learningEventId: learningEvents.eventId
})
