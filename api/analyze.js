'use strict';
const { MAX_CHARS, SYSTEM, RESPONSE_SCHEMA, normalizeRequest, sanitize, parseModelJson } = require('./_lib');

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const hits = new Map(); // best-effort throttle per IP (resets when the function restarts)

function tooMany(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 500) hits.clear();
  return recent.length > 12;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callGemini(key, payload, signal) {
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(MODEL) + ':generateContent';
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(payload),
    signal
  });
}

function buildPayload(request, withSchema) {
  const generationConfig = { temperature: 0.1, responseMimeType: 'application/json' };
  if (withSchema) generationConfig.responseSchema = RESPONSE_SCHEMA;
  return {
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [{
      role: 'user',
      parts: [{ text: 'Analyse the client request between the markers. Reply with JSON only.\n<<<REQUEST\n' + request + '\nREQUEST>>>' }]
    }],
    generationConfig
  };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });

  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: 'The server is missing its GEMINI_API_KEY setting.' });

  const ip = String((req.headers && req.headers['x-forwarded-for']) || 'local').split(',')[0].trim();
  if (tooMany(ip)) return res.status(429).json({ error: 'Too many requests. Wait a minute and try again.' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const request = normalizeRequest(body && body.request);
  if (request.length < 10) return res.status(400).json({ error: 'Paste a project request first (at least a sentence).' });
  if (request.length > MAX_CHARS) return res.status(400).json({ error: 'That request is longer than ' + MAX_CHARS + ' characters. Shorten it and try again.' });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 28000);
  try {
    let withSchema = true;
    let retried = false;
    let r;
    for (let attempt = 0; attempt < 3; attempt++) {
      r = await callGemini(key, buildPayload(request, withSchema), ctrl.signal);
      if (r.ok) break;
      if (r.status === 400 && withSchema) { withSchema = false; continue; }
      if ([429, 500, 503].includes(r.status) && !retried) { retried = true; await sleep(1200); continue; }
      break;
    }
    if (!r.ok) {
      const busy = r.status === 429 || r.status === 503;
      return res.status(busy ? 503 : 502).json({
        error: busy
          ? 'The AI service is busy or the free limit was reached. Wait a minute and try again.'
          : 'The AI service could not process this request. Try again in a moment.'
      });
    }
    const data = await r.json();
    const parts = (((data.candidates || [])[0] || {}).content || {}).parts || [];
    const raw = parseModelJson(parts.map((p) => p.text || '').join(''));
    if (!raw) return res.status(502).json({ error: 'The AI reply could not be read. Try again.' });
    const clean = sanitize(raw, request);
    return res.status(200).json({ text: request, items: clean.items, questions: clean.questions, dropped: clean.dropped, model: MODEL });
  } catch (e) {
    const timeout = e && e.name === 'AbortError';
    return res.status(timeout ? 504 : 500).json({ error: timeout ? 'The AI took too long. Try again.' : 'Something went wrong on the server. Try again.' });
  } finally {
    clearTimeout(timer);
  }
};
