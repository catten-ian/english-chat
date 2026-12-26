/* ============================================================
   App module: Smart Learning local, learner-triggered simulations
   The frame holds controls only. A fresh analysis worker receives the
   normalized answers and the prior simulation state on each explicit step.
   ============================================================ */
'use strict';

let smartLearningSimulationRequest = null;
const SMART_LEARNING_SIMULATION_STEPS = 8;

function smartLearningCanSimulate() {
  return typeof Worker === 'function' && typeof WebAssembly !== 'undefined' &&
    getSetting('smartLearningAnalysisPrefs', {})?.javascript !== false;
}

function smartLearningSimulationSpec(raw) {
  if (typeof raw?.code !== 'string' || !raw.code.trim() || raw.code.length > 6000) return null;
  const action = typeof raw.action === 'string' ? smartLearningCleanText(raw.action, 34) : '';
  if (!action || /[<>]|https?:|提交|交卷|评分|登录|下载|上传|支付|授权/i.test(action)) return null;
  return { action, code: raw.code };
}

function smartLearningSimulationHistory(activity) {
  const rows = activity.simulationRun?.steps;
  if (!activity.simulation || !Array.isArray(rows)) return [];
  return rows.slice(-SMART_LEARNING_SIMULATION_STEPS).map((row, i) => ({
    step: i + 1, input: smartLearningCleanText(row?.input, 700), outcome: smartLearningCleanText(row?.outcome, 960)
  })).filter(row => row.outcome);
}

function smartLearningSimulationOutput(value) {
  // The only visible result is plain text. Internal state is small, stays
  // separate from responses, and is never merged into the activity object.
  if (!value || typeof value.text !== 'string' || !value.text.trim() || value.text.length > 960) return null;
  const state = value.state ?? null;
  try {
    if (JSON.stringify(state).length > 2000) return null;
  } catch (_) { return null; }
  return { outcome: value.text.trim(), state };
}

function smartLearningStopSimulation() {
  smartLearningSimulationRequest?.abort();
  smartLearningSimulationRequest = null;
}

function smartLearningRenderSimulation(activity, card) {
  const panel = smartLearningSimulationPanel(activity);
  if (panel.childNodes.length) card.append(panel);
}

function smartLearningSimulationPanel(activity) {
  const host = smartLearningLine('section', 'sl-simulation', '');
  host.setAttribute('aria-label', '互动推演');
  const steps = smartLearningSimulationHistory(activity);
  const paint = smartLearningLine;
  if (steps.length) {
    const past = paint('details', 'sl-simulation-past', '');
    past.append(paint('summary', '', '查看推演过程 · ' + steps.length + ' 步'));
    for (const item of steps) {
      past.append(paint('p', '', '第 ' + item.step + ' 步 · ' + item.input), paint('p', 'sl-muted', item.outcome));
    }
    host.append(past, paint('p', 'sl-simulation-output', steps.at(-1).outcome));
  }
  if (activity.status === 'active') {
    const remaining = Math.max(0, SMART_LEARNING_SIMULATION_STEPS - (activity.simulationRun?.runs || 0));
    const message = paint('p', 'sl-muted', remaining ?
      '点按后用本题作答在本机推演。计为有辅助练习，还可运行 ' + remaining + ' 次。' :
      '推演次数已用完，仍可修改答案并提交。');
    message.setAttribute('role', 'status');
    if (remaining) {
      const button = smartLearningButton(activity.simulation.action, 'smart-learning-simulate', activity.id);
      button.className = 'a-btn';
      host.append(button);
    }
    host.append(message);
  }
  return host;
}

async function smartLearningSimulate(id, button) {
  if (smartLearningSimulationRequest || !button?.isConnected) return;
  smartLearningFlushWidget();
  const activity = smartLearningGetActiveActivity();
  if (activity?.id !== id || activity.status !== 'active' || activity.type === 'diagnosis' || !activity.widget) return;
  const spec = smartLearningSimulationSpec(activity.simulation);
  const steps = smartLearningSimulationHistory(activity);
  const runs = activity.simulationRun?.runs ?? 0;
  if (!spec || !Number.isInteger(runs) || runs < 0 || runs >= SMART_LEARNING_SIMULATION_STEPS) return;
  const host = button.parentElement;
  const message = host.querySelector('[role="status"]');
  if (!smartLearningCanSimulate()) {
    message.textContent = '需要启用本机 JavaScript 才能推演。你仍可直接作答。';
    return;
  }
  const answers = smartLearningWidgetInputs(activity);
  if (!answers || !Object.keys(answers).length) {
    message.textContent = '请先在互动区做出选择或填写内容，再运行推演。';
    return;
  }
  const scope = smartLearningRequestScope();
  const data = { answers, step: steps.length + 1, state: activity.simulationRun?.state ?? null };
  const controller = smartLearningSimulationRequest = new AbortController();
  const job = { language: 'javascript', code: spec.code, data, budget: 'light' };
  const input = smartLearningCleanText(smartLearningWidgetAnswer(activity), 700);
  button.disabled = true;
  message.textContent = '正在本机推演…';
  // Charge every launch, including invalid programs and timeouts.
  activity.simulationRun = { runs: runs + 1, steps, state: data.state };
  try {
    setSetting('smartLearningActiveActivity', activity);
    const result = await smartLearningBrowserAnalysis(job, controller.signal);
    if (controller.signal.aborted || !smartLearningScopeCurrent(scope) || !host.isConnected) return;
    smartLearningFlushWidget();
    const current = smartLearningGetActiveActivity();
    if (current?.id !== id || current.status !== 'active' || current.simulation?.code !== spec.code ||
        current.simulationRun?.runs !== runs + 1 || !smartLearningCanSimulate()) return;
    const output = !result.error && smartLearningSimulationOutput(result.result);
    const unchanged = JSON.stringify(answers) === JSON.stringify(smartLearningWidgetInputs(current));
    if (output && unchanged) {
      current.simulationRun = { runs: runs + 1, steps: [...steps, { input, outcome: output.outcome }], state: output.state };
      setSetting('smartLearningActiveActivity', current);
    }
    const updated = smartLearningSimulationPanel(current);
    host.replaceWith(updated);
    if (output && unchanged) updated.querySelector('.sl-simulation-output').setAttribute('role', 'status');
    else {
      updated.querySelector('[role="status"]').textContent = !unchanged ? '作答已变化，请按新内容重新推演。' :
        '这次未能推演，已保留你的作答。可以直接提交，或请导师调整规则。';
    }
    (updated.querySelector('button') || updated.querySelector('summary'))?.focus({ preventScroll: true });
  } catch (_) {
    if (host.isConnected) message.textContent = '暂时无法推演，仍可继续作答。';
  } finally {
    if (smartLearningSimulationRequest === controller) smartLearningSimulationRequest = null;
    if (button.isConnected) {
      button.disabled = runs + 1 >= SMART_LEARNING_SIMULATION_STEPS;
      if (controller.signal.aborted) message.textContent = '推演已停止，原有作答还在。';
    }
  }
}

registerAction('smart-learning-simulate', function () {
  return smartLearningSimulate(this.dataset.arg1, this);
});
