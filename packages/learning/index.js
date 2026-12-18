'use strict';

// Keep evidence separate from the scheduling model. A successful recognition
// attempt does not prove the learner can produce the same phrase unaided.
function summarize(events) {
  const groups = new Map();
  for (const e of events) {
    if (!e.concept_id) continue;
    const group = groups.get(e.concept_id) || { scenarios: new Set(), cards: new Set(),
      passed: new Set(), attempts: 0, successes: 0, ratings: 0, rated:0, duration:0, timed:0, abilities: {} };
    groups.set(e.concept_id, group);
    if (e.card_id) group.cards.add(e.card_id);
    if (e.scenario) {
      group.scenarios.add(e.scenario);
      if (e.success) group.passed.add(e.scenario);
    }
    group.attempts++;
    group.successes += Number(e.success);
    if (e.rating) { group.ratings += e.rating; group.rated++; }
    if (Number.isFinite(e.response_time_ms)) { group.duration += e.response_time_ms; group.timed++; }
    const skill = e.ability === 'production' ? 'production' : e.ability === 'recognition' ? 'recognition' : 'other';
    const stats = group.abilities[skill] ||= { attempts:0, successes:0 };
    stats.attempts++;
    stats.successes += Number(e.success);
  }
  return Array.from(groups, ([concept_id, g]) => ({
    concept_id, evidence_count:g.attempts, success_rate:g.successes / g.attempts, card_count:g.cards.size,
    scenario_count:g.scenarios.size, scenario_ids:[...g.scenarios].sort(), successful_scenarios:g.passed.size,
    average_rating:g.rated ? g.ratings / g.rated : null, abilities:g.abilities,
    average_response_ms:g.timed ? Math.round(g.duration / g.timed) : null,
    mastery_status:g.passed.size >= 2 ? 'cross-scenario-evidence' : g.scenarios.size ? 'limited-evidence' : 'scenario-not-tagged'
  }));
}

module.exports = { summarize };
