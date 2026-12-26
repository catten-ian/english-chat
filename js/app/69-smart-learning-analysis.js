/* ============================================================
   App module: Smart Learning bounded analysis functions
   Guest programs receive an explicit text/number snapshot. Neither
   interpreter has direct access to the DOM, the account or a data service.
   ============================================================ */
'use strict';

function smartLearningAnalysisOptions() {
  const admin = smartLearningToolStatus?.backendAnalysis === true;
  const settings = getSetting('smartLearningAnalysisPrefs', {});
  return {
    javascript: settings?.javascript === false ? null : admin && settings?.server === true ? 'server' :
      typeof Worker === 'function' && typeof WebAssembly !== 'undefined' ? 'browser' : null,
    python: admin && smartLearningToolStatus.python === true && settings?.python === true
  };
}

function smartLearningAnalysisBudget(host) {
  const prefs = getSetting('smartLearningAnalysisPrefs', {});
  const value = host === 'server' ? prefs?.serverBudget : prefs?.localBudget;
  return typeof value === 'string' && learningAnalysisLimits(value) ? value : 'standard';
}

function smartLearningAnalysisBudgets(features) {
  const budgets = {};
  const describe = host => {
    const { milliseconds, memoryMiB, calls, rows, input, output, code } = learningAnalysisLimits(smartLearningAnalysisBudget(host));
    return { milliseconds, memoryMiB, calls, rows, input, output, code };
  };
  if (features.javascript === 'browser') budgets.browser = describe('browser');
  if (features.javascript === 'server' || features.python) budgets.server = describe('server');
  return Object.keys(budgets).length ? budgets : undefined;
}

function smartLearningRenderAnalysisOptions() {
  const host = document.getElementById('smartLearningAnalysisOptions');
  if (!host) return;
  const features = smartLearningAnalysisOptions();
  const settings = getSetting('smartLearningAnalysisPrefs', {});
  const admin = smartLearningToolStatus?.backendAnalysis === true;
  const label = document.getElementById('smartLearningAnalysisSummary');
  const hostLabel = features.javascript === 'server' ? '后台 JS' : features.javascript ? '本机 JS' : '';
  label.textContent = [hostLabel, features.python ? '后台 Python' : ''].filter(Boolean).join(' · ') || '未启用';
  const limits = document.getElementById('smartLearningAnalysisLimits');
  limits.textContent = settings?.javascript !== false && !features.javascript ?
    '当前浏览器不支持本机计算。' : '计算按需使用资源。可以随时停止，程序无法联网或读写文件。';
  const renderBudget = (place, id, key, enabled) => {
    const select = host.querySelector('[data-arg1="' + key + '"]');
    const description = document.getElementById(id);
    if (!select || !description) return;
    select.value = smartLearningAnalysisBudget(place);
    select.disabled = !enabled;
    const budget = learningAnalysisLimits(select.value);
    description.textContent = '每次 ' + budget.milliseconds / 1000 + ' 秒、' + budget.memoryMiB +
      ' MiB，每轮最多 ' + budget.calls + ' 次。';
  };
  renderBudget('browser', 'smartLearningLocalBudget', 'localBudget', features.javascript === 'browser');
  host.querySelector('[data-arg1="javascript"]').checked = settings?.javascript !== false;
  host.querySelector('[data-action="smart-learning-analyze"]').disabled = !features.javascript && !features.python;
  const backend = document.getElementById('smartLearningAnalysisAdmin');
  backend.hidden = !admin;
  if (!admin) return;
  const server = host.querySelector('[data-arg1="server"]');
  server.checked = settings?.server === true;
  server.disabled = settings?.javascript === false;
  const python = host.querySelector('[data-arg1="python"]');
  python.checked = features.python;
  python.disabled = smartLearningToolStatus.python !== true;
  renderBudget('server', 'smartLearningServerBudget', 'serverBudget', features.javascript === 'server' || features.python);
  if (python.disabled) limits.textContent += ' 服务器暂未提供 Python 运行环境。';
}

registerAction('smart-learning-analysis-options', function (event) {
  if (event?.type !== 'change') return;
  const key = this.dataset.arg1;
  if (!['javascript', 'localBudget'].includes(key) &&
      (!['server', 'python', 'serverBudget'].includes(key) || !smartLearningToolStatus?.backendAnalysis)) return;
  const budget = key === 'localBudget' || key === 'serverBudget';
  if (budget && (typeof this.value !== 'string' || !learningAnalysisLimits(this.value))) return;
  if (smartLearningTutorBusy) smartLearningCancelRequests();
  if (typeof smartLearningStopSimulation === 'function') smartLearningStopSimulation();
  setSetting('smartLearningAnalysisPrefs', { ...getSetting('smartLearningAnalysisPrefs', {}), [key]: budget ? this.value : !!this.checked });
  smartLearningRenderAnalysisOptions();
});

registerAction('smart-learning-analyze', function () {
  if (smartLearningTutorBusy || smartLearningBusy) return;
  const features = smartLearningAnalysisOptions();
  if (!features.javascript && !features.python) return;
  void smartLearningSendMessage('请用分析工具核对我近期的真实作答，区分做题、实际运用和有辅助的练习，说明哪些结论有依据，再建议下一步。如果样本还不够，请告诉我怎样补。', { shortcut: true });
});

const SMART_LEARNING_TABLES = ['records', 'items', 'observations', 'joined', 'practice', 'methods', 'vocabulary'];

function smartLearningAnalysisData(source, profile, options, args, context, report = {}) {
  if (source === 'datasets') {
    const names = args?.datasets;
    if (!Array.isArray(names) || !names.length || new Set(names).size !== names.length ||
        names.some(name => !SMART_LEARNING_TABLES.includes(name))) throw new Error('invalid_datasets');
    return Object.fromEntries(names.map(name => [name,
      smartLearningAnalysisData(name, profile, options, args, context, report)]));
  }
  if (source === 'passage') {
    const item = options.agent?.passages?.get(args.sourceId);
    if (!item || !options.agent.readPassages.has(item.id) || !item.material) throw new Error('no_material');
    return item.material;
  }
  if (source === 'webpage') {
    const source = options.agent?.sources?.get(args.sourceId);
    if (!source?.read || !source.ranges?.length || !context?.availableTools?.web ||
        !smartLearningWebMenu(profile, context.currentMessage)) throw new Error('no_material');
    return source.ranges.map(([start, end]) => source.page.slice(start, end)).join('\n');
  }
  if (source === 'material') {
    const material = context?.selectedMaterials?.[0];
    if (!material?.content || material.id !== getSetting('smartLearningSelectedSourceId', '')) throw new Error('no_material');
    return material.content;
  }
  if (['records', 'items', 'observations', 'joined'].includes(source))
    return smartLearningMeasureDataset(smartLearningLog(profile.goal), source);
  if (source === 'practice') {
    const history = smartLearningPriorLearning(profile, true);
    if (!history) throw new Error('no_material');
    report.unscoredPractice = history.unscored;
    return history.results;
  }
  if (source === 'methods') return smartLearningMethodReport(profile.goal).methods;
  if (source === 'vocabulary') {
    const samples = smartLearningVocabularySamples(smartLearningVocabularyRecords(profile.goal));
    return Array.from(samples, ({ entry, result, version, record }) => {
      const row = { id: entry.id, version, at: typeof record.at === 'number' ? record.at : Date.parse(record.at) || null,
        band: entry.band, correct: result.correct, unknown: result.unknown, assisted: false };
      if (version === SMART_LEARNING_VOCABULARY_LEGACY) return row;
      const levels = smartLearningWordLevels(entry.word, entry.pos).map(item => item.level);
      const tags = smartLearningExamWordTags(entry);
      return { ...row, word: entry.word, pos: entry.pos, zipf: entry.zipf,
        ...(levels.length ? { levels } : {}), ...(tags.length ? { examTags: tags } : {}) };
    });
  }
  if (source === 'candidates') return [...options.agent.candidates.entries()].map(([id, item]) => ({
    id, prompt: item.prompt, material: item.material, choices: item.options, minutes: item.estimatedMinutes
  })).slice(-6);
  if (source === 'input') {
    const value = args.inputJson || '[]';
    if (typeof value !== 'string' || value.length > 20000) throw new Error('invalid_input');
    return JSON.parse(value);
  }
  throw new Error('unknown_source');
}

function smartLearningBrowserAnalysis(job, signal) {
  return new Promise(resolve => {
    if (signal.aborted) return resolve({ error: 'cancelled' });
    const limits = learningAnalysisLimits(job.budget);
    if (!limits) return resolve({ error: 'invalid_input' });
    let worker;
    try {
      worker = new Worker(new URL('js/learning-analysis-worker.js?v=a73ed66b47b1c0c3', document.baseURI), { name: 'Learning analysis' });
    } catch (_) { return resolve({ error: 'interpreter_unavailable' }); }
    let done = false;
    const finish = result => {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
      worker.terminate();
      resolve(result);
    };
    const cancel = () => finish({ error: 'cancelled' });
    const timeout = setTimeout(() => finish({ error: 'time_limit' }), limits.milliseconds + 5000);
    signal.addEventListener('abort', cancel, { once: true });
    worker.onmessage = event => finish(event.data && typeof event.data === 'object' && JSON.stringify(event.data).length <= limits.output
      ? event.data : { error: 'output_limit' });
    worker.onerror = () => finish({ error: 'interpreter_unavailable' });
    worker.onmessageerror = () => finish({ error: 'unsupported_result' });
    try { worker.postMessage(job); } catch (_) { finish({ error: 'invalid_input' }); }
  });
}

// Models sometimes inspect the schema with print(data) before calculating.
// Keep the useful aggregate, but replace recognizable raw table dumps with a
// description. This is data minimization, not a guarantee about derived values.
function smartLearningAnalysisForTutor(source, data, output) {
  if (source === 'datasets') {
    for (const [name, values] of Object.entries(data))
      output = smartLearningAnalysisForTutor(name, values, output);
    return output;
  }
  if (source === 'input' || !output || !data?.length) return output;
  // Practice rows are already a projection of scores, dates and closed-set
  // labels. A small selection is often the requested evidence, e.g. the last
  // five translations. Do not discard it merely for containing every column.
  if (source === 'practice' && !output.error && JSON.stringify(output).length <= 6000) return output;
  const isText = typeof data === 'string';
  const fields = isText ? [] : [...new Set(data.flatMap(row => Object.keys(row).filter(k => row[k] !== undefined)))];
  const raw = JSON.stringify(data);
  const repeatsInput = part => {
    if (part == null || part === '') return false;
    const text = typeof part === 'string' ? part.trim() : JSON.stringify(part);
    if (isText) return text === data.trim() || text.includes(raw) || (data.length > 64 && text.includes(data));
    if (text.includes(raw)) return true;
    // Python repr uses single quotes and spacing. Check full rows by their
    // known field names, so an ordinary grouped result or key list survives.
    return fields.length >= 3 && fields.every(key => text.includes("'" + key + "':") || text.includes('"' + key + '":'));
  };
  const result = repeatsInput(output.result);
  const printed = repeatsInput(output.printed);
  if (!result && !printed && output.error !== 'output_limit') return output;
  return {
    ...output, ...(result ? { result: null } : {}), ...(printed ? { printed: '' } : {}),
    inputSummary: isText ? { characters: data.length } : { fields, rows: data.length },
    message: output.error === 'output_limit' ? '输出过长，请只返回需要的统计结果。' : '已省略原始输入，请按字段运算并返回汇总结果。'
  };
}

async function smartLearningCalculate(name, args, profile, context, options) {
  const features = smartLearningAnalysisOptions();
  const language = name === 'run_python' ? 'python' : 'javascript';
  const enabled = context.availableTools.analysis?.[language];
  if (!enabled || enabled !== features[language]) return { error: 'analysis_unavailable' };
  const host = language === 'python' ? 'server' : enabled;
  const agent = options.agent;
  const budget = smartLearningAnalysisBudget(host);
  const limits = learningAnalysisLimits(budget);
  const usage = agent.analysisRuns ||= { browser: 0, server: 0 };
  if (usage[host] >= limits.calls) return { error: 'analysis_budget', host, calls: limits.calls,
    message: '本轮该位置的计算次数已用完，可用 summarize_learning 核对统计。' };
  if (typeof args.code !== 'string' || !args.code.trim() || args.code.length > limits.code)
    return { error: 'invalid_code_length', maxCode: limits.code };
  let data, total, offset;
  const source = args.source || 'input';
  const report = {};
  try {
    data = smartLearningAnalysisData(source, profile, options, args, context, report);
    offset = args.offset ?? 0;
    const limit = args.limit ?? limits.rows;
    if (!Number.isInteger(offset) || offset < 0 || offset > 100000 ||
        !Number.isInteger(limit) || limit < 1 || limit > 16384) return { error: 'invalid_range' };
    if (source === 'datasets') {
      report.coverage = Object.fromEntries(Object.entries(data).map(([name, table]) => [name, table.length]));
      total = Object.values(report.coverage).reduce((a, b) => a + b, 0);
      // Never silently truncate either side of a comparison or join.
      if (offset !== 0 || total > Math.min(limit, limits.rows) || !learningAnalysisInputSize(data, limits))
        return { error: offset ? 'invalid_range' : 'input_too_large', total, coverage: report.coverage,
          maxRows: limits.rows, maxInput: limits.input, message: '多表查询只使用完整表。可改为选用较少的表，或单表分页。' };
    } else if (Array.isArray(data)) {
      total = data.length;
      if ((args.source && args.source !== 'input') || args.limit != null || args.offset != null)
        data = data.slice(offset, offset + Math.min(limit, limits.rows));
      if (SMART_LEARNING_TABLES.includes(source) || source === 'candidates') {
        // Preserve a contiguous page and report the actual boundary, even if
        // unusually large rows reach the payload cap before the row cap.
        let chars = 2, nodes = 1, length = 0;
        for (const row of data) {
          const size = learningAnalysisInputSize(row, limits, 1);
          if (!size) break;
          chars += size.chars + (length ? 1 : 0);
          nodes += size.nodes;
          if (chars > limits.input || nodes > limits.nodes) break;
          length++;
        }
        if (length && length < data.length) data = data.slice(0, length);
      }
    }
    if (source !== 'datasets' && !learningAnalysisInputSize(data, limits)) return { error: 'input_too_large', total, maxInput: limits.input,
      message: '请缩短或简化输入，或分批计算。' };
  } catch (error) {
    if (error.message === 'invalid_datasets') return { error: 'invalid_datasets', available: SMART_LEARNING_TABLES };
    return { error: error.message === 'no_material' ? 'no_material' : 'invalid_input' };
  }
  const job = { language, code: args.code, data, budget };
  usage[host]++;
  const controller = new AbortController();
  const scope = smartLearningRequestScope(true);
  smartLearningRequests.set(controller, 'analysis');
  if (typeof smartLearningActionPrefs !== 'function' || smartLearningActionPrefs().visible)
    smartLearningWaitingText('导师正在' + (host === 'server' ? '服务器' : '本机') + '用 ' + (language === 'python' ? 'Python' : 'JavaScript') + ' 分析数据…');
  let result;
  try {
    if (host === 'browser') result = await smartLearningBrowserAnalysis(job, controller.signal);
    else {
      const response = await apiFetch('/api/learning/analysis', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(job), signal: controller.signal
      });
      result = await response.json();
      if (!response.ok && !result?.error) result = { error: 'analysis_unavailable' };
    }
    if (!smartLearningScopeCurrent(scope) || controller.signal.aborted) throw new Error('expired');
    result = smartLearningAnalysisForTutor(source, data, result);
    if (report.unscoredPractice) result = { ...result, unscoredPractice: report.unscoredPractice,
      basis: '同账号英语练习与全真历史，按原分制分开比较。仅 answered 和 correct 是已核对题数。retryOnly 表示专项订正，未标明的作答不保证首次独立。无效成绩、草稿和未完成整卷不计。unscoredPractice 为全表检测到的无有效成绩数，非全部排除数。' };
    if (report.coverage) result = { ...result, coverage: report.coverage,
      basis: (result.basis || '') + '各表行数见 coverage。不同表可能引用相同作答或材料，行数不能相加作为独立样本。' };
    const size = report.coverage ? { rows: total, offset: 0, total } : Array.isArray(data) ? { rows: data.length, offset, total, ...(offset + data.length < total
      ? { nextOffset: offset + data.length, pageOnly: true, message: '仅本页样本，可按 nextOffset 续算或改用 summarize_learning 统计全部保留记录。' } : {}) } : {};
    const purpose = smartLearningCleanText(args.purpose, 140);
    const restricted = !!(agent.candidates?.size || agent.passages?.size || agent.sources?.size);
    (agent.calculations ||= []).push({ language, host, source, budget, purpose, code: args.code, result, restricted, ...size });
    return { ...result, host, language, source, callsLeft: limits.calls - usage[host], ...size };
  } catch (_) {
    return { error: controller.signal.aborted ? 'cancelled' : 'analysis_unavailable' };
  } finally { smartLearningRequests.delete(controller); }
}

// The synced transcript stores short tool labels. Programs and returned values
// remain in this page's memory, bound to the account, goal and final reply.
const smartLearningCalculations = new Map();

function smartLearningClearCalculations() {
  smartLearningCalculations.clear();
}

function smartLearningHoldCalculations(row, agent) {
  // Later book searches cannot taint calculations already performed. Do not
  // expose any program written after private answers or web text were read.
  if (!row?.id || !agent) return;
  const runs = (agent.calculations || []).filter(run => run.restricted === false);
  // The most recent summary is saved with the reply. Make the other queries
  // in a comparison inspectable too, without multiplying synced chat size.
  const earlier = (agent.statistics || []).slice(0, row.statistics ? -1 : undefined);
  if (!runs.length && !earlier.length) return;
  smartLearningCalculations.set(row.id, { owner: smartLearningOwner(), goal: row.goalKey, runs, earlier });
  while (smartLearningCalculations.size > 12) smartLearningCalculations.delete(smartLearningCalculations.keys().next().value);
}

function smartLearningRenderCalculations(row, host) {
  if (row.goalKey !== smartLearningCurrentProfile().goal) return;
  const entry = smartLearningCalculations.get(row.id);
  const available = entry && entry.owner === smartLearningOwner() && entry.goal === row.goalKey;
  if (available) for (const snapshot of entry.earlier) smartLearningRenderStatistics(snapshot, host);
  if (row.statistics) smartLearningRenderStatistics(row.statistics, host);
  if (!available) return;
  const sources = { records: '学习记录', items: '作答分项', observations: '能力观察', joined: '活动、作答与观察', practice: '英语练习与全真历史', methods: '练法比较', vocabulary: '词汇抽样', candidates: '候选题',
    datasets: '多表对照', material: '所选资料', passage: '已查阅原文', webpage: '已读取正文', input: '导师给定的输入' };
  for (const run of entry.runs) {
    const section = smartLearningLine('details', 'sl-analysis-reading', '');
    const label = run.language === 'python' ? 'Python' : 'JavaScript';
    section.append(smartLearningLine('summary', '', label + ' · ' + (run.purpose || '查看计算过程')));
    const data = sources[run.source] + (run.rows == null ? '' : ' · ' + run.rows + ' 条' +
      (run.total > run.rows && run.rows ? '（第 ' + (run.offset + 1) + ' 至 ' + (run.offset + run.rows) + ' 条）' : ''));
    const coverage = run.result?.coverage && Object.entries(run.result.coverage)
      .map(([name, n]) => sources[name] + ' ' + n + ' 条').join('，');
    section.append(smartLearningLine('p', '', (run.host === 'server' ? '服务器' : '浏览器') + ' · ' + data +
      (coverage ? '（' + coverage + '）' : '')),
      smartLearningLine('pre', '', run.code), smartLearningLine('strong', '', '返回给导师的结果'),
      smartLearningLine('pre', '', JSON.stringify(run.result, null, 2)),
      smartLearningLine('p', '', '程序和结果详情仅在本页保留。'));
    host.append(section);
  }
}
