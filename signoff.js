// Client clarification sheet and read-only sign-off summary, as standalone HTML files.
(() => {
  'use strict';
  const app = window.BriefReady;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const list = (rows) => rows.length ? '<ol>' + rows.map((r) => '<li>' + esc(r) + '</li>').join('') + '</ol>' : '<p>None.</p>';
  const title = () => app.state.meta.title || 'Project';

  function download(name, heading, body) {
    const page = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + esc(heading) +
      '</title><style>body{font:16px/1.6 system-ui,sans-serif;max-width:680px;margin:32px auto;padding:0 16px}li{margin:6px 0}</style><h1>' + esc(heading) + '</h1>' + body + '</html>';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([page], { type: 'text/html' }));
    a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const conflicts = () => app.state.conflicts.map((c) => (c.question || c.title) + ' (“' + c.quoteA + '” or “' + c.quoteB + '”)');
  const options = () => app.state.items.filter((i) => i.status === 'unclear' && i.options && i.options.length)
    .map((i) => i.label + ': ' + i.options.join(' / '));

  function sheet() {
    download('clarification-sheet.html', title() + ': questions before we start',
      '<p>Please reply to these by message or email.</p><h2>Questions</h2>' + list(app.questionsList()) +
      '<h2>Choose one</h2>' + list(options()) + '<h2>These seem to differ. Which is right?</h2>' + list(conflicts()));
  }
  function signoff() {
    const s = app.state;
    const text = (i) => (s.edits['i' + i.id] || {}).text || i.label; // keeps manual brief edits
    const locked = s.items.filter((i) => i.status === 'confirmed').map(text);
    const open = s.items.filter((i) => i.status !== 'confirmed').map((i) => text(i) + ' (to be confirmed)')
      .concat(conflicts(), s.questions.filter((q) => q.on && !q.answered && q.question.trim()).map((q) => q.question));
    download('sign-off-summary.html', title() + ': sign-off summary',
      '<p>Generated ' + esc(new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })) +
      '</p><h2>Locked requirements</h2>' + list(locked) + '<h2>Still open</h2>' + list(open) +
      '<p>Client name and date: ______________________</p>');
  }
  function add(where, label, fn) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn sm'; b.textContent = label;
    b.addEventListener('click', fn);
    where.append(b);
  }
  add(document.querySelector('.preview'), 'Download clarification sheet', sheet);
  add(document.querySelector('.paper .toolbar'), 'Sign-off summary', signoff);
})();
