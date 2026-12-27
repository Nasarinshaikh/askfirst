'use strict';
const {
  MAX_CHARS,
  SYSTEM,
  RESPONSE_SCHEMA,
  REPLY_SYSTEM,
  REPLY_RESPONSE_SCHEMA,
  normalizeRequest,
  sanitize,
  sanitizeReply,
  parseModelJson
} = require('./_lib');

// Tries the main model first, then the fallbacks (override with GEMINI_MODEL / GEMINI_FALLBACKS).
const MODELS = [process.env.GEMINI_MODEL || 'gemini-3.8-flash']
  .concat((process.env.GEMINI_FALLBACKS || 'gemini-3.5-flash,gemini-3.5-flash-lite').split(','))
  .map((m) => m.trim()).filter((m, i, a) => m && a.indexOf(m) === i);
const hits = new Map(); // best-effort throttle per IP (resets when the function restarts)

function tooMany(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 500) hits.clear();
  return recent.length > 12;
}

async function callGemini(model, key, payload, signal) {
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(payload),
    signal
  });
}

function buildPayload(system, userPrompt, schema, withSchema, lowThinking) {
  const generationConfig = { temperature: 0.1, maxOutputTokens: 4096, responseMimeType: 'application/json' };
  if (withSchema) generationConfig.responseSchema = schema;
  if (lowThinking) generationConfig.thinkingConfig = { thinkingLevel: 'low' }; // faster replies
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
    generationConfig
  };
}

function sanitizeItemsInput(items) {
  if (!Array.isArray(items)) return [];
  return items.slice(0, 40).map((it, idx) => ({
    id: Number.isInteger(Number(it && it.id)) ? Number(it.id) : idx,
    status: String((it && it.status) || 'unclear').slice(0, 20),
    category: String((it && it.category) || 'decision').slice(0, 24),
    label: String((it && it.label) || '').slice(0, 140),
    quote: String((it && it.quote) || '').slice(0, 180)
  })).filter((it) => it.label);
}

// One model: if Gemini rejects a setting (HTTP 400) fall back to simpler settings.
// Skip immediately on 404 (unavailable model), 429/503 (busy/rate limit), or timeout.
async function tryModel(model, key, system, userPrompt, schema) {
  const configs = [[true, true], [true, false], [false, false]];
  for (const [useSchema, low] of configs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const r = await callGemini(model, key, buildPayload(system, userPrompt, schema, useSchema, low), ctrl.signal);
      if (r.ok) return { ok: true, data: await r.json() };
      const detail = await r.text().catch(() => '');
      console.error('Gemini error', r.status, model, detail.slice(0, 400));
      if (r.status === 400) continue;
      return { ok: false, status: r.status };
    } catch (e) {
      console.error('Gemini call failed', model, e && e.name);
      return { ok: false, status: e && e.name === 'AbortError' ? 408 : 500 };
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, status: 400 };
}

function extractModelText(data) {
  const parts = (((data && data.candidates || [])[0] || {}).content || {}).parts || [];
  // Filter out internal thinking parts emitted by thinking-capable Gemini models.
  return parts.filter((p) => p && !p.thought).map((p) => p.text || '').join('');
}

async function runGemini(key, system, userPrompt, schema) {
  let result = null;
  const statuses = [];
  for (const model of MODELS) {
    const t = await tryModel(model, key, system, userPrompt, schema);
    if (t.ok) { result = { data: t.data, model }; break; }
    statuses.push(t.status);
  }
  if (!result) {
    const busy = statuses.some((c) => c === 429 || c === 503);
    const slow = statuses.some((c) => c === 408);
    return {
      ok: false,
      code: busy ? 503 : slow ? 504 : 502,
      error: busy
        ? 'The AI service is busy or the free limit was reached. Wait a minute and try again.'
        : slow
          ? 'The AI took too long. Try again.'
          : 'The AI service could not process this request. Try again in a moment.'
    };
  }
  const raw = parseModelJson(extractModelText(result.data));
  if (!raw) return { ok: false, code: 502, error: 'The AI reply could not be read. Try again.' };
  return { ok: true, raw, model: result.model };
}

// Protected diagnostic endpoint: only enabled when CHECK_SECRET is set and supplied.
async function checkModels(key, res) {
  const started = Date.now();
  let list = { ok: false };
  try {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), 10000);
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', { headers: { 'x-goog-api-key': key }, signal: c.signal });
    clearTimeout(t);
    const j = await r.json().catch(() => ({}));
    list = {
      ok: r.ok, status: r.status, ms: Date.now() - started,
      flashModels: (j.models || []).filter((m) => /flash/.test(m.name) && (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => m.name.replace('models/', '')),
      error: r.ok ? '' : JSON.stringify(j).slice(0, 300)
    };
  } catch (e) {
    list = { ok: false, status: e && e.name === 'AbortError' ? 'no reply in 10s' : 'network error', ms: Date.now() - started };
  }
  const results = await Promise.all(MODELS.map(async (model) => {
    const t0 = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const r = await callGemini(model, key, { contents: [{ role: 'user', parts: [{ text: 'Reply with the word OK.' }] }], generationConfig: { maxOutputTokens: 20 } }, ctrl.signal);
      const body = await r.text().catch(() => '');
      return { model, ok: r.ok, status: r.status, ms: Date.now() - t0, detail: r.ok ? '' : body.slice(0, 300) };
    } catch (e) {
      return { model, ok: false, status: e && e.name === 'AbortError' ? 'no reply in 15s' : 'network error', ms: Date.now() - t0, detail: String((e && e.message) || '') };
    } finally {
      clearTimeout(timer);
    }
  }));
  return res.status(200).json({ keyIsSet: true, modelList: list, results });
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET' && /[?&]check=1/.test(String(req.url || ''))) {
    const checkSecret = process.env.CHECK_SECRET;
    const provided = (req.headers && req.headers['x-check-secret']) || '';
    if (!checkSecret || provided !== checkSecret) {
      return res.status(404).json({ error: 'Not found.' });
    }
    const k = process.env.GEMINI_API_KEY;
    if (!k) return res.status(200).json({ keyIsSet: false, hint: 'Add GEMINI_API_KEY in Vercel settings and redeploy.' });
    return checkModels(k, res);
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });

  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: 'The server is missing its GEMINI_API_KEY setting.' });

  const ip = String((req.headers && req.headers['x-forwarded-for']) || 'local').split(',')[0].trim();
  if (tooMany(ip)) return res.status(429).json({ error: 'Too many requests. Wait a minute and try again.' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const mode = body && body.mode === 'reply' ? 'reply' : 'analyze';

  try {
    if (mode === 'reply') {
      const request = normalizeRequest(body && body.request);
      const reply = normalizeRequest(body && body.reply);
      const items = sanitizeItemsInput(body && body.items);
      if (reply.length < 5) return res.status(400).json({ error: 'Paste a client reply or later message first.' });
      if (reply.length > MAX_CHARS) return res.status(400).json({ error: 'That reply is longer than ' + MAX_CHARS + ' characters. Shorten it and try again.' });
      if (request.length > MAX_CHARS) return res.status(400).json({ error: 'The original request is too long.' });
      const questions = (Array.isArray(body && body.questions) ? body.questions : []).slice(0, 20).map((q) => String(q).slice(0, 240));
      const prompt = [
        'Compare the client REPLY against the ORIGINAL request and CURRENT review items. Reply with JSON only.',
        '<<<ORIGINAL',
        request,
        'ORIGINAL>>>',
        '<<<ITEMS',
        JSON.stringify(items),
        'ITEMS>>>',
        'For each change set answersQuestion to the index of the QUESTIONS entry that the quote fully answers, or -1.',
        '<<<QUESTIONS',
        JSON.stringify(questions.map((text, index) => ({ index, text }))),
        'QUESTIONS>>>',
        '<<<REPLY',
        reply,
        'REPLY>>>'
      ].join('\n');
      const run = await runGemini(key, REPLY_SYSTEM, prompt, REPLY_RESPONSE_SCHEMA);
      if (!run.ok) return res.status(run.code).json({ error: run.error });
      const clean = sanitizeReply(run.raw, reply, items);
      return res.status(200).json({ replyText: reply, changes: clean.changes, dropped: clean.dropped, model: run.model });
    }

    const request = normalizeRequest(body && body.request);
    if (request.length < 10) return res.status(400).json({ error: 'Paste a project request first (at least a sentence).' });
    if (request.length > MAX_CHARS) return res.status(400).json({ error: 'That request is longer than ' + MAX_CHARS + ' characters. Shorten it and try again.' });
    const prompt = 'Analyse the client request between the markers. Reply with JSON only.\n<<<REQUEST\n' + request + '\nREQUEST>>>';
    const run = await runGemini(key, SYSTEM, prompt, RESPONSE_SCHEMA);
    if (!run.ok) return res.status(run.code).json({ error: run.error });
    const clean = sanitize(run.raw, request);
    return res.status(200).json({
      text: request,
      items: clean.items,
      conflicts: clean.conflicts,
      questions: clean.questions,
      dropped: clean.dropped,
      model: run.model
    });
  } catch (e) {
    console.error('analyze failed', e);
    return res.status(500).json({ error: 'Something went wrong on the server. Try again.' });
  }
};
