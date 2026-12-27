// Pure rules shared by the page and the tests.
(function (root) {
  'use strict';
  const canSave = (s) => !!(s.text && ((s.items || []).length || (s.conflicts || []).length));

  // Applies one approved reply change. Manual edits (state.edits, checks, custom) are not touched.
  function mergeChange(state, ch, newId) {
    const existing = ch.targetId != null ? state.items.find((i) => i.id === ch.targetId) : null;
    const updates = !!existing && (ch.type === 'answered' || ch.type === 'changed');
    state.history.push({ at: new Date().toISOString(), type: ch.type, before: updates ? existing.label : '', after: ch.label, quote: ch.quote, reply: state.replyText });
    const q = ch.answers && state.questions.find((x) => !x.answered && x.question === ch.answers);
    if (q) { q.answered = true; q.on = false; }
    const note = (updates ? (ch.type === 'changed' ? 'Updated from client reply: ' : 'Answered in client reply: ')
      : (ch.type === 'added' ? 'Added in client reply. ' : 'Confirmed from client reply. ')) + (ch.explanation || '');
    const fields = { status: 'confirmed', label: ch.label, quote: ch.quote, range: null, note, options: [], pickedOptions: [] };
    if (updates) Object.assign(existing, fields, { category: ch.category || existing.category });
    else state.items.push(Object.assign({ id: newId, category: ch.category || 'feature' }, fields));
    return { added: !updates, answered: !!q };
  }
  const api = { canSave, mergeChange };
  if (typeof module !== 'undefined') module.exports = api; else root.BriefCore = api;
})(this);
