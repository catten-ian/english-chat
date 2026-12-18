'use strict';

const DAY = 86400000;
const MIN_SAMPLES = 50;
const { FSRS7_DEFAULT_WEIGHTS } = require('./index.cjs');
let fitting = false;

async function fit(history, relearningSteps) {
  if (fitting) throw Object.assign(new Error('正在优化另一组参数，请稍后重试'),{statusCode:429});
  fitting = true;
  try {
    const { FSRSBindingItem, FSRSBindingReview, computeParameters } = require('@open-spaced-repetition/binding');
    const items = [], ids = [];
    let group = 0, lastCard, eligible = false, steps = [], lastTime = 0, failures = 0, successes = 0;
    for (const review of history) {
      const time = Date.parse(review.reviewed_at);
      if (lastCard !== review.card_id) {
        lastCard = review.card_id;
        eligible = review.state_before === 0;
        group++;
        steps = [];
        lastTime = time;
      }
      if (!eligible || !Number.isFinite(time) || steps.length >= 256 || items.length >= 12000) continue;
      const delta = Math.max(0,(time-lastTime)/DAY);
      steps.push(new FSRSBindingReview(review.rating,delta));
      lastTime = time;
      if (steps.length < 2) continue;
      items.push(new FSRSBindingItem(steps.slice()));
      ids.push(group);
      if (delta >= 1 && review.rating === 1) failures++;
      if (delta >= 1 && review.rating > 1) successes++;
    }
    if (items.length < MIN_SAMPLES || successes < 5 || failures < 3) {
      throw Object.assign(new Error('历史不足。至少需要 50 条可训练评分，以及跨日的成功和遗忘记录。'),{statusCode:422});
    }
    const deadline = Date.now() + 35000;
    let weights;
    try {
      weights = await computeParameters(items,{modelVersion:'FSRS-7',enableShortTerm:true,
        numRelearningSteps:relearningSteps,cardIds:ids,timeout:250,progress:() => Date.now() < deadline});
    } catch (error) {
      if (Date.now() < deadline) throw error;
    }
    if (Date.now() >= deadline) throw Object.assign(new Error('本次优化超时，可以稍后重试'),{statusCode:503});
    if (weights?.length === FSRS7_DEFAULT_WEIGHTS.length &&
      weights.every((weight,i) => Math.abs(weight-FSRS7_DEFAULT_WEIGHTS[i]) < 1e-6)) {
      throw Object.assign(new Error('历史尚不足以拟合出不同的权重，当前参数已保留'),{statusCode:422});
    }
    return { weights, samples:items.length };
  } finally {
    fitting = false;
  }
}

module.exports = { fit };
