'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { canSave, mergeChange } = require('../core.js');

test('a request with no verified points is not saved', () => {
  assert.strictEqual(canSave({ text: 'asdfghjkl', items: [], conflicts: [] }), false);
  assert.strictEqual(canSave({ text: 'Need a blog', items: [{}], conflicts: [] }), true);
});

test('reply merge keeps manual edits and clears the answered question', () => {
  const state = { items: [{ id: 0, status: 'unclear', category: 'date', label: 'Deadline' }], edits: { i0: { text: 'My wording' } },
    questions: [{ question: 'When?', on: true }, { question: 'Budget?', on: true }], history: [], replyText: '15 Jan' };
  mergeChange(state, { type: 'answered', targetId: 0, label: '15 January', quote: '15 Jan', answers: 'When?' }, 1);
  assert.strictEqual(state.items[0].status, 'confirmed');
  assert.strictEqual(state.edits.i0.text, 'My wording');
  assert.deepStrictEqual(state.questions.filter((q) => !q.answered).map((q) => q.question), ['Budget?']);
  assert.strictEqual(state.history[0].before, 'Deadline');
});
