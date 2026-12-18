'use strict';

const { createScheduler, calculate, checkFSRS7Parameters, FSRS7_DEFAULT_WEIGHTS, getFuzzRange } = require('@english/fsrs');
const { createHash } = require('node:crypto');

const DAY = 86400000;
const defaults = {
  retention: 0.9, maximum_interval: 36500, learning_steps: ['1m', '10m'], relearning_steps: ['10m'],
  leech_threshold: 8, leech_action: 'tag', easy_days: Array(7).fill('normal'),
  time_zone: 'Asia/Shanghai', new_per_day: null, reviews_per_day: null, weights: null
};
function requireValid(condition, message, statusCode = 400) {
  if (!condition) throw Object.assign(new Error(message), {statusCode});
}
function validate(input) {
  requireValid(input && typeof input === 'object' && !Array.isArray(input) &&
    Object.keys(input).every(key => Object.hasOwn(defaults,key)), '无效的排程设置');
  const options = { ...defaults, ...input };
  const integer = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
  requireValid(Number.isFinite(options.retention) && options.retention >= 0.7 && options.retention <= 0.99,
    '目标保留率须在 70% 至 99% 之间');
  requireValid(integer(options.maximum_interval, 36500) && options.maximum_interval > 0, '最大间隔须为 1 至 36500 天');
  for (const key of ['learning_steps', 'relearning_steps']) {
    const steps = options[key];
    requireValid(Array.isArray(steps) && steps.length <= 10 &&
      steps.every(step => typeof step === 'string' && /^(?:[1-9]\d{0,2}m|[1-9]\d?h|[1-9]\d?d)$/.test(step)),
    '步骤须使用空格分隔的时间，例如 1m 10m 或 2h');
  }
  requireValid(integer(options.leech_threshold, 999) && ['tag','suspend'].includes(options.leech_action), '难卡设置无效');
  requireValid(Array.isArray(options.easy_days) && options.easy_days.length === 7 &&
    options.easy_days.every(value => ['normal','reduced','minimum'].includes(value)), '请为每个星期日选择负载级别');
  requireValid(typeof options.time_zone === 'string' && options.time_zone.length <= 80, '无效的时区');
  try { new Intl.DateTimeFormat('en', {timeZone:options.time_zone}); }
  catch { requireValid(false, '请输入有效的 IANA 时区，例如 Asia/Shanghai'); }
  for (const key of ['new_per_day','reviews_per_day']) {
    requireValid(options[key] === null || integer(options[key], 9999), '每日上限须为 0 至 9999，或留空表示不限');
  }
  if (options.weights !== null) {
    requireValid(Array.isArray(options.weights) && options.weights.length === FSRS7_DEFAULT_WEIGHTS.length &&
      options.weights.every(Number.isFinite), `请提供 ${FSRS7_DEFAULT_WEIGHTS.length} 个 FSRS-7 权重`);
    try { checkFSRS7Parameters(options.weights); }
    catch { requireValid(false, '权重超出 FSRS-7 支持范围'); }
  }
  return options;
}

function optionsFor(db, user, deckId) {
  const saved = db.prepare('SELECT options_json,revision FROM deck_schedule_options WHERE user_id=? AND deck_id=?').get(user,deckId);
  const preset = saved ? JSON.parse(saved.options_json) : {};
  return { options: { ...defaults, ...preset.options }, revision: saved?.revision || 0,
    parameter_source: preset.parameter_source || 'default', optimized_at: preset.optimized_at || null,
    training_samples: preset.training_samples || 0 };
}

const schedulers = new Map();
function schedulerFor(options) {
  const config = {
    desiredRetention: options.retention, maximumInterval: options.maximum_interval,
    learningSteps: options.learning_steps, relearningSteps: options.relearning_steps,
    weights: options.weights || undefined
  };
  const key = JSON.stringify(config);
  if (!schedulers.has(key)) {
    if (schedulers.size >= 128) schedulers.delete(schedulers.keys().next().value);
    const instance = createScheduler(config);
    schedulers.set(key, instance);
    instance.catch(() => schedulers.delete(key));
  }
  return schedulers.get(key);
}

function weightsKey(weights) {
  return weights ? createHash('sha256').update(JSON.stringify(weights)).digest('hex') : 'default';
}

function refreshMemory(db, user, card, scheduler, options) {
  const key = weightsKey(options.weights);
  const last = db.prepare('SELECT weights_key FROM card_fsrs_model WHERE user_id=? AND card_id=?').get(user,card.id);
  if ((last?.weights_key || 'default') === key || !card.reps || !card.last_review_at) return card;
  const reviews = db.prepare(`SELECT reviewed_at,rating,state_before FROM revlog WHERE user_id=? AND card_id=?
    ORDER BY reviewed_at,id LIMIT 2001`).all(user,card.id);
  // Imported or partially truncated histories cannot safely reconstruct memory.
  if (reviews.length !== card.reps || reviews.length > 2000 || reviews[0].state_before !== 0 ||
      Date.parse(reviews.at(-1).reviewed_at) !== Date.parse(card.last_review_at)) return card;
  const { card: rebuilt } = calculate(scheduler,{op:'replay',card_id:card.id,reviews});
  return { ...card, stability:rebuilt.stability, stability_fast:rebuilt.stability_fast, difficulty:rebuilt.difficulty };
}

function isLeech(card, next, threshold) {
  return threshold > 0 && next.lapses > card.lapses && next.lapses >= threshold &&
    (next.lapses - threshold) % Math.ceil(threshold / 2) === 0;
}

function applyEasyDays(review, options, now, min = 1, max = options.maximum_interval) {
  const day = review.scheduled_days;
  if (review.state !== 2 || day < 2 || !options.easy_days.some(value => value !== 'normal')) return review;
  const weekday = new Intl.DateTimeFormat('en-US',{weekday:'short',timeZone:options.time_zone});
  const names = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  const score = { normal:2, reduced:1, minimum:0 };
  const base = Date.parse(review.due_at);
  const preference = delta => score[options.easy_days[names.indexOf(weekday.format(base + delta * DAY))]];
  const bounds = getFuzzRange(day, 0, options.maximum_interval);
  let chosen = day;
  for (let candidate = Math.max(min,bounds.minInterval); candidate <= Math.min(max,bounds.maxInterval); candidate++) {
    const a = preference(candidate-day), b = preference(chosen-day);
    if (a > b || (a === b && Math.abs(candidate-day) < Math.abs(chosen-day))) chosen = candidate;
  }
  if (chosen === day) return review;
  return { ...review, scheduled_days:chosen, due_at:new Date(Math.max(Date.parse(now),base+(chosen-day)*DAY)).toISOString().replace(/\.\d{3}Z$/,'Z') };
}

function previewWithPolicy(scheduler, card, now, options) {
  const { options: previews } = calculate(scheduler,{op:'preview',now,card:{...card,card_id:card.id}});
  const ordered = Object.values(previews).filter(item => item.card.state === 2);
  ordered.forEach((item,index) => {
    // Keep adjacent ratings ordered even if they prefer different weekdays.
    const day = item.scheduled_days;
    const min = index ? Math.ceil((ordered[index-1].scheduled_days+day)/2) : 1;
    const max = index < ordered.length-1 ? Math.floor((day+ordered[index+1].scheduled_days)/2) : options.maximum_interval;
    item.card = applyEasyDays(item.card,options,now,min,max);
  });
  for (const item of Object.values(previews)) {
    item.due_at = item.card.due_at;
    item.scheduled_days = item.card.scheduled_days;
  }
  return previews;
}

function reviewWithPolicy(scheduler, card, now, options, rating) {
  if (options.easy_days.every(day => day === 'normal')) {
    return calculate(scheduler,{op:'review',now,rating,card:{...card,card_id:card.id}}).card;
  }
  return previewWithPolicy(scheduler,card,now,options)[rating].card;
}

module.exports = { validate, optionsFor, schedulerFor, weightsKey, refreshMemory, isLeech, previewWithPolicy, reviewWithPolicy };
