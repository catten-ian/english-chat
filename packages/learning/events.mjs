const SOURCES = Object.freeze(['chat','reading','writing','translation','speaking','listening','game','vocabulary']);
const ABILITIES = Object.freeze(['recognition','production','other']);
function nonEmpty(value, name, max = 160) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new TypeError('invalid ' + name);
  return value.trim();
}
export function createLearningEvent(input) {
  const p = input && typeof input === 'object' ? input : {};
  const event_id = nonEmpty(p.event_id, 'event_id');
  const concept_id = nonEmpty(p.concept_id, 'concept_id');
  const source = nonEmpty(p.source, 'source', 32);
  if (!SOURCES.includes(source)) throw new TypeError('unknown source');
  const ability = nonEmpty(p.ability, 'ability', 32);
  if (!ABILITIES.includes(ability)) throw new TypeError('invalid ability');
  if (typeof p.success !== 'boolean') throw new TypeError('success must be boolean');
  const scenario = p.scenario == null ? null : nonEmpty(p.scenario, 'scenario', 80);
  const response_time_ms = p.response_time_ms == null ? null : Number(p.response_time_ms);
  if (response_time_ms != null && (!Number.isInteger(response_time_ms) || response_time_ms < 0 || response_time_ms > 3600000)) throw new TypeError('invalid response time');
  return {event_id,concept_id,source,scenario,ability,success:p.success,response_time_ms};
}
export function eventId(prefix,id,index) { return [String(prefix || 'learning'),String(id || 'event'),Number.isInteger(index) ? index : 0].join(':'); }
