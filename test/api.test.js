// Exercises the full server function with a fake Gemini response (no API key or network needed).
const test = require('node:test');
const assert = require('node:assert');

function fakeRes() {
  return { code: 200, headers: {}, body: null,
    setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
}
const REQ = 'Need a modern one-page website ASAP. Also add a separate blog page.';

test('analyze returns verified items and rejects invented quotes', async () => {
  process.env.GEMINI_API_KEY = 'test';
  global.fetch = async () => ({
    ok: true, status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({
      items: [
        { label: 'Blog page', status: 'confirmed', category: 'feature', quote: 'separate blog page', note: '' },
        { label: 'Payments', status: 'confirmed', category: 'feature', quote: 'online payments', note: '' },
        { label: 'Page count conflict', status: 'unclear', category: 'decision', quote: 'one-page', note: 'Conflicts with a separate blog page' },
        { label: 'Deadline', status: 'unclear', category: 'vague_term', quote: 'ASAP', note: 'No date given' },
        { label: 'Content provider', status: 'missing', category: 'responsibility', quote: '', note: '' }
      ],
      questions: [{ priority: 'high', question: 'What exact date do you need it by?' }]
    }) }] } }] })
  });
  const handler = require('../api/analyze');
  const res = fakeRes();
  await handler({ method: 'POST', headers: {}, body: { request: REQ } }, res);
  assert.strictEqual(res.code, 200);
  assert.strictEqual(res.body.items.length, 4);
  assert.strictEqual(res.body.dropped, 1);
  assert.strictEqual(res.body.text, REQ);
  assert.ok(res.body.items.every((i) => i.status === 'missing' || REQ.includes(i.quote)));
});

test('analyze rejects empty, oversized and non-POST requests', async () => {
  const handler = require('../api/analyze');
  let res = fakeRes();
  await handler({ method: 'POST', headers: {}, body: { request: 'hi' } }, res);
  assert.strictEqual(res.code, 400);
  res = fakeRes();
  await handler({ method: 'POST', headers: {}, body: { request: 'x'.repeat(4001) } }, res);
  assert.strictEqual(res.code, 400);
  res = fakeRes();
  await handler({ method: 'GET', headers: {} }, res);
  assert.strictEqual(res.code, 405);
});
