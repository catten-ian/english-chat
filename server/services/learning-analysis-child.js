'use strict';

const { learningAnalysisLimits } = require('../../js/app/81-smart-learning-analysis-limits');

// One process per calculation. No application configuration, user database,
// host functions, OS callbacks, file mounts or network adapters in the guest.
async function python(job, limits) {
  const { Monty, CollectString } = await import('@pydantic/monty');
  const seconds = limits.milliseconds / 1000;
  const pool = await Monty.create({ maxProcesses: 1, minProcesses: 0, requestTimeout: Math.max(3, seconds + 1),
    maxCheckoutsPerWorker: 1, feedDurationLimitGrace: 0.2 });
  let session;
  try {
    session = await pool.checkout({ limits: { maxFeedDurationSecs: seconds, maxTurnDurationSecs: seconds,
      maxMemory: limits.memoryMiB * 1024 * 1024, maxRecursionDepth: 160, maxSuspensions: 32, maxTotalSleepSecs: 0 } });
    if (process.connected) process.send('interpreter_ready');
    const output = new CollectString(limits.output);
    const value = await session.feedRun(job.code, { inputs: { data: job.data }, printCallback: output });
    return { result: value ?? null, printed: output.output };
  } catch (error) {
    const message = String(error?.message || '');
    // Monty reports both CollectString overflow and heap exhaustion as
    // MemoryError. Match the configured collector cap, not any byte count.
    if (/print.*(?:bytes|limit)|collect.*limit/i.test(message) ||
      Number(message.match(/>\s*(\d+) bytes/i)?.[1]) === limits.output) return { error: 'output_limit' };
    if (/timeout|time limit|duration|timed out/i.test(message)) return { error: 'time_limit' };
    if (/memory|recursion|allocat/i.test(message)) return { error: 'memory_limit' };
    const type = message.match(/(Syntax|Name|Type|ZeroDivision|Attribute|Import|ModuleNotFound|Index|Key|Value|Permission)Error/)?.[0];
    return { error: 'program_error', detail: type || 'Python 子集不支持这段代码，或输入不符合预期。' };
  } finally {
    await session?.close();
    await pool.close();
  }
}

async function execute(job) {
  const limits = learningAnalysisLimits(job.budget);
  if (!limits) return { error: 'invalid_input' };
  const output = job.language === 'python' ? await python(job, limits) :
    await require('../../js/learning-analysis-worker').learningJavaScript(job, require('../../vendor/learning-quickjs'));
  let text;
  try {
    text = JSON.stringify(output, (_, value) => {
      if (value instanceof Map) return [...value.keys()].every(key => typeof key === 'string') ? Object.fromEntries(value) : [...value];
      if (value instanceof Set) return [...value];
      if (typeof value === 'bigint') return value.toString();
      if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('unsupported_result');
      return value;
    });
  }
  catch (_) { return { error: 'unsupported_result' }; }
  return text.length <= limits.output ? JSON.parse(text) : { error: 'output_limit' };
}

if (require.main === module && process.send) {
  process.once('message', async job => {
    let result;
    try { result = await execute(job); } catch (_) { result = { error: 'interpreter_unavailable' }; }
    if (process.connected) process.send(result, () => process.disconnect());
  });
}
