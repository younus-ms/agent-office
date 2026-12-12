'use strict';
/**
 * Engines turn a task into text. Three families:
 *  - mock:    offline demo engine, no network, clearly labelled in its output
 *  - openai:  any OpenAI-compatible /chat/completions endpoint (DeepSeek, OpenAI,
 *             GLM, Qwen, Kimi, OpenRouter, Groq, Ollama, LM Studio, vLLM, llama-server)
 *  - anthropic / gemini: their native message APIs
 * Every call has a hard timeout and one retry on 429/5xx. Errors never include the key.
 */
const { translator } = require('./i18n');

const ENGINE_TYPES = ['mock', 'openai', 'local', 'anthropic', 'gemini'];

function buildMessages({ task, agent, lang }) {
  const system = [
    `You are "${agent.name}", an agent in an office of AI agents.`,
    `Your role: ${agent.role || 'general assistant'}.`,
    agent.skills && agent.skills.length ? `Your skills: ${agent.skills.join(', ')}.` : '',
    agent.memory ? `Your standing notes (memory):\n${agent.memory}` : '',
    lang === 'ar'
      ? 'Answer in Arabic unless the task itself is written in another language. Be concrete and give a usable deliverable, not a description of one.'
      : 'Answer in English unless the task itself is written in another language. Be concrete and give a usable deliverable, not a description of one.',
  ].filter(Boolean).join('\n');
  const user = `Task: ${task.title}\n\n${task.description || ''}`.trim();
  return { system, user };
}

function mockAnswer({ task, agent, lang }) {
  const t = translator(lang);
  const skills = (agent.skills || []).join(', ') || (lang === 'ar' ? 'عامة' : 'general');
  const lines = lang === 'ar'
    ? [
        `[${t('engine.mock')}]`,
        `المهمة: ${task.title}`,
        `الوكيل: ${agent.name} — ${agent.role || ''}`,
        `المهارات المستخدمة: ${skills}`,
        '',
        'خطة تنفيذ مقترحة:',
        '1. فهم المطلوب وتحديد المخرجات المطلوبة.',
        '2. تقسيم العمل على المهارات المذكورة أعلاه.',
        '3. إعداد المسودة الأولى.',
        '4. مراجعة المسودة والتأكد من مطابقتها للمطلوب.',
        '',
        'ملاحظة: هذا النص من المحرك التجريبي الذي يعمل بلا إنترنت ولا يحتاج مفتاحًا. لتشغيل وكيل حقيقي أضف مفتاح مزوّد من صفحة المزوّدين.',
      ]
    : [
        `[${t('engine.mock')}]`,
        `Task: ${task.title}`,
        `Agent: ${agent.name} - ${agent.role || ''}`,
        `Skills used: ${skills}`,
        '',
        'Suggested plan:',
        '1. Read the request and fix the expected deliverable.',
        '2. Split the work across the skills listed above.',
        '3. Produce a first draft.',
        '4. Review the draft against the request.',
        '',
        'Note: this text comes from the offline demo engine, which needs no key and no network. Add a provider key on the Providers page to run a real model.',
      ];
  if (task.description) lines.splice(3, 0, '', (lang === 'ar' ? 'المطلوب: ' : 'Request: ') + task.description);
  return lines.join('\n');
}

function estimateTokens(text) {
  if (!text) return 0;
  // Rough but stable: ~4 characters per token for mixed Arabic/Latin text.
  return Math.max(1, Math.round(String(text).length / 4));
}

async function postJson(url, { headers = {}, body, timeoutMs = 60000, method = 'POST' }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      headers: Object.assign({ 'content-type': 'application/json' }, headers),
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* keep raw text */ }
    return { status: res.status, ok: res.ok, json, text };
  } finally {
    clearTimeout(timer);
  }
}

function providerError(status, payload) {
  const msg = payload && (payload.error && (payload.error.message || payload.error) || payload.message);
  const short = typeof msg === 'string' ? msg.slice(0, 300) : '';
  return new Error('provider returned HTTP ' + status + (short ? ': ' + short : ''));
}

async function withRetry(fn, attempts = 2) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const retriable = /HTTP (429|500|502|503|504)/.test(err.message || '') || err.name === 'AbortError';
      if (!retriable || i === attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 700 * (i + 1)));
    }
  }
  throw lastErr;
}

/**
 * @param {object} opts
 * @param {object} opts.agent
 * @param {object} opts.task
 * @param {object} opts.engine   {type, model, baseUrl}
 * @param {object} [opts.credential] {providerKey, apiKey, baseUrl, model}
 */
async function generate(opts) {
  const { agent, task, engine = {}, credential = null, lang = 'ar', timeoutMs = 90000, maxTokens = 1600 } = opts;
  const type = ENGINE_TYPES.includes(engine.type) ? engine.type : 'mock';
  const { system, user } = buildMessages({ task, agent, lang });

  if (type === 'mock') {
    const text = mockAnswer({ task, agent, lang });
    return {
      text,
      tokensIn: estimateTokens(system + user),
      tokensOut: estimateTokens(text),
      model: 'offline-demo',
      providerKey: 'mock',
    };
  }

  if (type === 'local') {
    const baseUrl = (engine.baseUrl || '').replace(/\/+$/, '');
    if (!baseUrl) throw new Error('local engine URL is not set');
    const out = await withRetry(async () => {
      const res = await postJson(baseUrl + '/chat/completions', {
        body: { model: engine.model || 'local-model', messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: maxTokens, temperature: 0.4 },
        timeoutMs,
      });
      if (!res.ok) throw providerError(res.status, res.json);
      return res.json;
    });
    const text = (out.choices && out.choices[0] && out.choices[0].message && out.choices[0].message.content) || '';
    return {
      text,
      tokensIn: (out.usage && out.usage.prompt_tokens) || estimateTokens(system + user),
      tokensOut: (out.usage && out.usage.completion_tokens) || estimateTokens(text),
      model: out.model || engine.model || 'local-model',
      providerKey: 'local',
    };
  }

  if (!credential || !credential.apiKey) {
    throw new Error('no provider key attached to this agent');
  }

  if (type === 'openai') {
    const baseUrl = (engine.baseUrl || credential.baseUrl || '').replace(/\/+$/, '');
    if (!baseUrl) throw new Error('provider base URL is missing');
    const out = await withRetry(async () => {
      const res = await postJson(baseUrl + '/chat/completions', {
        headers: { authorization: 'Bearer ' + credential.apiKey },
        body: { model: engine.model || credential.model || 'default', messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: maxTokens, temperature: 0.4 },
        timeoutMs,
      });
      if (!res.ok) throw providerError(res.status, res.json);
      return res.json;
    });
    const text = (out.choices && out.choices[0] && out.choices[0].message && out.choices[0].message.content) || '';
    return {
      text,
      tokensIn: (out.usage && out.usage.prompt_tokens) || estimateTokens(system + user),
      tokensOut: (out.usage && out.usage.completion_tokens) || estimateTokens(text),
      model: out.model || engine.model || '',
      providerKey: credential.providerKey,
    };
  }

  if (type === 'anthropic') {
    const baseUrl = (engine.baseUrl || credential.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '');
    const out = await withRetry(async () => {
      const res = await postJson(baseUrl + '/v1/messages', {
        headers: { 'x-api-key': credential.apiKey, 'anthropic-version': '2023-06-01' },
        body: { model: engine.model || credential.model || 'claude-sonnet-4-5', max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] },
        timeoutMs,
      });
      if (!res.ok) throw providerError(res.status, res.json);
      return res.json;
    });
    const text = Array.isArray(out.content) ? out.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n') : '';
    return {
      text,
      tokensIn: (out.usage && out.usage.input_tokens) || estimateTokens(system + user),
      tokensOut: (out.usage && out.usage.output_tokens) || estimateTokens(text),
      model: out.model || engine.model || '',
      providerKey: credential.providerKey,
    };
  }

  if (type === 'gemini') {
    const baseUrl = (engine.baseUrl || credential.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
    const model = engine.model || credential.model || 'gemini-2.0-flash';
    const out = await withRetry(async () => {
      const res = await postJson(baseUrl + '/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(credential.apiKey), {
        body: {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: { maxOutputTokens: maxTokens, temperature: 0.4 },
        },
        timeoutMs,
      });
      if (!res.ok) throw providerError(res.status, res.json);
      return res.json;
    });
    const cand = out.candidates && out.candidates[0];
    const text = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts.map((p) => p.text || '').join('') : '';
    return {
      text,
      tokensIn: (out.usageMetadata && out.usageMetadata.promptTokenCount) || estimateTokens(system + user),
      tokensOut: (out.usageMetadata && out.usageMetadata.candidatesTokenCount) || estimateTokens(text),
      model,
      providerKey: credential.providerKey,
    };
  }

  throw new Error('unsupported engine type: ' + type);
}

/** Cheap connectivity check used by the "Test" button on a provider key. */
async function testCredential({ api, baseUrl, apiKey, model, timeoutMs = 20000 }) {
  const type = api === 'anthropic' ? 'anthropic' : api === 'gemini' ? 'gemini' : 'openai';
  const agent = { name: 'Connection test', role: 'connectivity check', skills: [], memory: '' };
  const task = { title: 'ping', description: 'Reply with the single word OK.' };
  const res = await generate({
    agent, task, lang: 'en', timeoutMs, maxTokens: 24,
    engine: { type, model, baseUrl },
    credential: { apiKey, baseUrl, model, providerKey: 'test' },
  });
  return { ok: true, sample: String(res.text || '').slice(0, 80), model: res.model };
}

module.exports = { generate, testCredential, estimateTokens, ENGINE_TYPES };
