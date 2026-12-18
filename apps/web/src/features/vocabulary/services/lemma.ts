import {createLemmatizer} from '../../../../../../packages/learning/lemma.mjs'

declare const __VOCAB_FORMS__: {
  verbs: string, nouns: string, adjectives: string, participles: string,
  irregular: Record<string, string>
}

export const normalizeSelection = createLemmatizer(__VOCAB_FORMS__)
