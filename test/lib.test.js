const test = require('node:test');
const assert = require('node:assert');
const { findQuote, sanitize, normalizeRequest } = require('../api/_lib');

const REQ = 'Need a modern one-page website ASAP.\nAlso add a separate blog page. It’s for my shop.';

test('finds exact, case-insensitive and whitespace-tolerant quotes', () => {
  assert.deepStrictEqual(findQuote(REQ, 'modern'), [7, 13]);
  assert.ok(findQuote(REQ, 'ONE-PAGE website'));
  assert.ok(findQuote(REQ, 'website asap.   also add'));
});

test('tolerates curly versus straight apostrophes only', () => {
  assert.ok(findQuote(REQ, "It's for my shop"));
});

test('rejects quotes that are not in the request', () => {
  assert.strictEqual(findQuote(REQ, 'online payments'), null);
  assert.strictEqual(findQuote(REQ, ''), null);
  assert.strictEqual(findQuote(REQ, 'a'), null);
});

test('sanitize drops invented confirmed or unclear items and fixes quotes to the original text', () => {
  const raw = {
    items: [
      { label: 'Blog page', status: 'confirmed', category: 'feature', quote: 'SEPARATE BLOG PAGE', note: '' },
      { label: 'Online payments', status: 'confirmed', category: 'feature', quote: 'online payments', note: '' },
      { label: 'Design style', status: 'unclear', category: 'vague_term', quote: 'modern', note: 'Which style?' },
      { label: 'Invented vague', status: 'unclear', category: 'vague_term', quote: 'luxurious', note: '' },
      { label: 'Content provider', status: 'missing', category: 'responsibility', quote: 'made up quote', note: '' },
      { label: 'Bad status', status: 'maybe', category: 'feature', quote: 'modern', note: '' }
    ],
    questions: [
      { priority: 'low', question: 'Hosting?' },
      { priority: 'high', question: 'Deadline date?' },
      { priority: 'weird', question: 'Pages?' }
    ]
  };
  const out = sanitize(raw, REQ);
  assert.strictEqual(out.items.length, 3);
  assert.strictEqual(out.dropped, 3);
  assert.strictEqual(out.items[0].quote, 'separate blog page');
  const missing = out.items.find((i) => i.status === 'missing');
  assert.strictEqual(missing.quote, '');
  assert.strictEqual(missing.range, null);
  assert.deepStrictEqual(out.questions.map((q) => q.priority), ['high', 'medium', 'low']);
});

test('normalizeRequest trims and unifies line endings', () => {
  assert.strictEqual(normalizeRequest('  a\r\nb  '), 'a\nb');
  assert.strictEqual(normalizeRequest(null), '');
});
