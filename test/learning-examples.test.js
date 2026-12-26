'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeTutorHarness } = require('./learning-harness');
const { learningJavaScript } = require('../js/learning-analysis-worker');
const engine = require('../vendor/learning-quickjs');
const { analyze } = require('../server/services/learning-analysis');
const { learningCapabilities } = require('../server/services/learning');

const doc = fs.readFileSync(path.resolve(__dirname, '../docs/smart-learning-tools.md'), 'utf8');
const [js, python, exercise] = Array.from(doc.matchAll(/```json\s+([\s\S]*?)```/g), match => JSON.parse(match[1]));

test('published JS example counts independent materials and keeps exam and real use apart', async () => {
  const data = [{ track: 'exam', key: 'a', verdict: 'secure' }, { track: 'exam', key: 'a', verdict: 'partial' },
    { track: 'language', key: 'a', verdict: 'partial' }, { track: 'language', key: 'b', assisted: true, verdict: 'secure' },
    { track: 'exam', key: 'b', verdict: 'needs_work' }, { track: 'exam', key: 'c', verdict: 'uncertain' }];
  assert.equal(js.source, 'records');
  const result = await learningJavaScript({ code: js.code, data }, engine);
  assert.deepEqual(result.result, { exam: 2, language: 1 });
});

test('published Python example returns the documented average and median', { skip: !learningCapabilities('admin').python }, async () => {
  assert.equal(python.source, 'input');
  const result = await analyze({ language: 'python', code: python.code, data: JSON.parse(python.inputJson) }, 'example');
  assert.deepEqual(result.result, { mean: 11, median: 9 });
});

test('published interactive exercise passes the tutor checks and models all three legs', async () => {
  const { context: app, values } = makeTutorHarness();
  app.Worker = class {};
  const profile = { goal: '英语旅行表达' };
  values.set('smartLearningProfile', profile);
  const activity = app.smartLearningNormalizeActivity(exercise, { source: 'tutor', profile, goalKey: profile.goal });
  const context = app.smartLearningTutorContext(profile, '旅行');
  assert.ok(activity?.widget && activity.simulation);
  assert.equal(app.smartLearningCheckActivity(activity, profile, context, false, exercise), '');
  const balances = [];
  let state = null;
  for (const ride of ['bus', 'metro', 'bus']) {
    activity.widgetState = { answers: { ride } };
    const data = { answers: app.smartLearningWidgetInputs(activity), step: balances.length + 1, state };
    const output = await learningJavaScript({ code: activity.simulation.code, data }, engine);
    const step = app.smartLearningSimulationOutput(output.result);
    state = step.state;
    balances.push(state.left);
  }
  assert.deepEqual(balances, [37, 32, 29]);
});
