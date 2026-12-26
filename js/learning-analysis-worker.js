/* A single-use worker. Guest source is executed only by QuickJS/WASM.
   No native functions, module loaders, browser or server objects are exposed. */
'use strict';

const analysisPolicy = typeof module !== 'undefined' && module.exports
  ? require('./app/81-smart-learning-analysis-limits')
  : (() => {
    importScripts('app/81-smart-learning-analysis-limits.js?v=1');
    return { learningAnalysisLimits, learningAnalysisInputSize };
  })();

async function learningJavaScript(job, engine) {
  const limits = analysisPolicy.learningAnalysisLimits(job?.budget);
  if (!limits || typeof job?.code !== 'string' || !job.code.trim() || job.code.length > limits.code ||
      !analysisPolicy.learningAnalysisInputSize(job.data, limits)) return { error: 'invalid_input' };
  const lib = await engine.load();
  const runtime = lib.newRuntime();
  runtime.setMemoryLimit(limits.memoryMiB * 1024 * 1024);
  runtime.setMaxStackSize((limits.memoryMiB > 16 ? 768 : 384) * 1024);
  const until = Date.now() + limits.milliseconds;
  let timedOut = false;
  runtime.setInterruptHandler(() => (timedOut = Date.now() >= until));
  const context = runtime.newContext();
  try {
    // Serialise inside the guest. Only a bounded string may cross the bridge;
    // even cyclic results and custom getters are subject to the VM's limits.
    const encoded = JSON.stringify(JSON.stringify(job.data === undefined ? [] : job.data));
    const body = '(function(){ "use strict"; const json=JSON.stringify;' +
      'const stringify=value=>json(value,(_,v)=>{' +
      'if(typeof v==="number"&&!Number.isFinite(v)||typeof v==="function"||typeof v==="symbol"||v instanceof Promise)throw Error("unsupported_result");' +
      'if(typeof v==="bigint")return String(v);if(v instanceof Set)return [...v];' +
      'if(v instanceof Map)return [...v.keys()].every(k=>typeof k==="string")?Object.fromEntries(v):[...v];return v});' +
      'const logs=[];let size=0;const console={ log: (...a)=>{const line=a.map(v=>typeof v==="string"?v:stringify(v)).join(" ");' +
      'if((size+=line.length+1)>' + limits.output + ')throw Error("output_limit");logs.push(line)}};' +
      'const result=(function(data,console){\n' + job.code + '\n})(JSON.parse(' + encoded + '),console);' +
      'const text=stringify({result: result===undefined?null:result,printed:logs.join("\\n")});' +
      'if(text.length>' + limits.output + ')throw Error("output_limit");return text;})()';
    const value = context.evalCode(body, 'analysis.js', { type: 'global' });
    if (value.error) {
      let message = '';
      try {
        const field = context.getProp(value.error, 'message');
        try { if (context.typeof(field) === 'string') message = context.getString(field).slice(0, 260); }
        finally { field.dispose(); }
      } catch (_) {}
      value.error.dispose();
      if (timedOut) return { error: 'time_limit' };
      if (/memory|stack overflow/i.test(message)) return { error: 'memory_limit' };
      if (/output_limit/.test(message)) return { error: 'output_limit' };
      if (/unsupported_result/.test(message)) return { error: 'unsupported_result', detail: '请返回有限数值和同步的 JSON 数据。' };
      return { error: 'program_error', detail: message || '检查代码和数据格式' };
    }
    try {
      if (context.typeof(value.value) !== 'string') return { error: 'unsupported_result' };
      const text = context.getString(value.value);
      if (text.length > limits.output) return { error: 'output_limit' };
      return JSON.parse(text);
    } finally { value.value.dispose(); }
  } catch (_) {
    return { error: timedOut ? 'time_limit' : 'program_error' };
  } finally {
    context.dispose();
    runtime.dispose();
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { learningJavaScript };
} else {
  self.onmessage = async ({ data }) => {
    self.onmessage = null;
    try {
      importScripts('../vendor/learning-quickjs.js?v=0.32.0');
      self.postMessage(await learningJavaScript(data, LearningQuickJS));
    } catch (_) { self.postMessage({ error: 'interpreter_unavailable' }); }
    finally { self.close(); }
  };
}
