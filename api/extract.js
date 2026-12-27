'use strict';
const test = require('node:test');
const assert = require('node:assert');
const handler = require('../api/extract.js');

const call = async (body) => {
  const res = { setHeader() {}, status(c) { this.code = c; return this; }, json(j) { this.body = j; return this; } };
  await handler({ method: 'POST', headers: {}, body }, res);
  return res;
};

test('extract rejects other file types and returns transcribed text', async () => {
  process.env.GEMINI_API_KEY = 'test';
  assert.strictEqual((await call({ mimeType: 'text/html', data: 'eA==' })).code, 400);
  global.fetch = async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Need a website' }] } }] }) });
  const r = await call({ mimeType: 'image/png', data: 'eA==' });
  assert.strictEqual(r.code, 200);
  assert.strictEqual(r.body.text, 'Need a website');
});
