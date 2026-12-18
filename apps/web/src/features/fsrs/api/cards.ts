export type Card = {
  id: string
  note_id: string
  version: number
  fields: Record<string,string>
  state_name: string
  deck_name: string
  due_at: string
  tags: string[]
  reps: number
  lapses: number
  suspended?: boolean
}
export type Page = { cards: Card[], total: number, decks: {name:string}[] }
export type Request = {
  (action: 'browseCards', query: object): Promise<Page>
  (action: 'updateCard', data: object): Promise<Card>
  (action: 'suspendCard', data: object): Promise<Card>
  (action: 'deckOptions' | 'saveDeckOptions' | 'optimizeDeckOptions', data: object): Promise<Preset>
}

export type DeckOptions = {
  retention: number
  maximum_interval: number
  learning_steps: string[]
  relearning_steps: string[]
  new_per_day: number | null
  reviews_per_day: number | null
  leech_threshold: number
  leech_action: 'tag' | 'suspend'
  time_zone: string
  easy_days: ('normal' | 'reduced' | 'minimum')[]
  weights: number[] | null
}

export type Preset = {
  deck_name: string
  revision: number
  options: DeckOptions
  parameter_source: 'default' | 'custom' | 'optimized'
  optimized_at: string | null
  training_samples: number
}
