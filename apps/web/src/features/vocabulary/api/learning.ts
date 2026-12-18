import * as learningEvents from '../../../../../../packages/learning/events.mjs'
const {createLearningEvent, eventId} = learningEvents

export function vocabularyLearningEvent(input: Parameters<typeof createLearningEvent>[0]) {
  return createLearningEvent({...input, source: 'vocabulary'})
}

export {eventId}
