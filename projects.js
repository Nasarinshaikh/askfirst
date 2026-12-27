// Saved projects (this browser only), scope history, JSON export and import.
(() => {
  'use strict';
  const KEY = 'briefready.projects.v1';
  const app = window.BriefReady;
  const make = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  // Returns null when saved data cannot be read, so it is never overwritten.
  function load() {
    try {
      const list = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(list) ? list : null;
    } catch (e) { return null; }
  }
  function store(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); return true; }
    catch (e) { app.toast('Could not save. Export your project to keep it.', 'error'); return false; }
  }
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  function save() {
    const s = app.state;
    const list = load();
    if (!window.BriefCore.canSave(s) || !list) { remember(); return; }
    if (!s.projectId) s.projectId = newId();
    let p = list.find((x) => x.id === s.projectId);
    const data = app.snapshot();
    remember();
    if (p && JSON.stringify(p.data) === JSON.stringify(data)) return;
    if (p && p.data.meta.title !== data.meta.title) p.name = (data.meta.title || '').trim();
    if (!p) { p = { id: s.projectId, name: '' }; list.unshift(p); }
    p.data = data;
    if (store(list)) { refresh(); }
  }
  // The open project, so a refresh returns to it ('' after New request).
  const LAST = 'briefready.last';
  function remember() {
    try { localStorage.setItem(LAST, window.BriefCore.canSave(app.state) ? app.state.projectId || '' : ''); } catch (e) { /* storage off */ }
  }
  const nameOf = (p) => p.name || p.data.meta.title || p.data.text.slice(0, 40);

  // Toolbar
  const bar = make('div', 'projects');
  const pick = make('select');
  pick.setAttribute('aria-label', 'Saved projects');
  const needsProject = [];
  const button = (label, fn) => {
    const b = make('button', 'btn sm', label);
    b.type = 'button';
    b.addEventListener('click', fn);
    bar.append(b);
    if (label !== 'Import') needsProject.push(b);
  };
  bar.append(pick);
  const current = () => (load() || []).find((p) => p.id === app.state.projectId);

  function refresh() {
    const list = load() || [];
    pick.textContent = '';
    pick.append(new Option(list.length ? 'Open a saved project (' + list.length + ')' : 'No saved projects yet', ''));
    list.forEach((p) => pick.append(new Option(nameOf(p), p.id)));
    pick.value = current() ? app.state.projectId : '';
    needsProject.forEach((b) => { b.disabled = !current(); });
    renderHistory();
  }
  pick.addEventListener('change', () => {
    const id = pick.value;
    save();
    const p = (load() || []).find((x) => x.id === id);
    if (p) app.open(p.data);
    refresh();
  });
  button('Rename', () => {
    save();
    const p = current();
    if (!p) return app.toast('Open a project first');
    const name = window.prompt('Project name', nameOf(p));
    if (name && name.trim()) {
      const list = load();
      const title = name.trim().slice(0, 80);
      app.state.meta.title = title;
      document.querySelector('#doc-title').textContent = title;
      const q = list.find((x) => x.id === p.id);
      q.name = title; q.data.meta.title = title;
      store(list); refresh();
    }
  });
  button('Delete', () => {
    const p = current();
    if (!p) return app.toast('Open a project first');
    if (!window.confirm('Delete "' + nameOf(p) + '"? This cannot be undone.')) return;
    store(load().filter((x) => x.id !== p.id));
    app.reset(); refresh();
  });
  button('Export', () => {
    save();
    const p = current();
    if (!p) return app.toast('Open a project first');
    const a = make('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'BriefReady', version: 1, project: p }, null, 2)], { type: 'application/json' }));
    a.download = 'briefready-project.json';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  const file = make('input');
  file.type = 'file'; file.accept = '.json,application/json'; file.hidden = true;
  button('Import', () => file.click());
  bar.append(file);

  function valid(d) {
    const arrays = ['items', 'conflicts', 'questions', 'custom', 'history', 'replyChanges'];
    const objects = ['edits', 'checks', 'meta'];
    return !!d && typeof d.text === 'string' && d.text.length > 0 &&
      arrays.every((k) => Array.isArray(d[k]) && d[k].every((x) => x && typeof x === 'object')) &&
      objects.every((k) => d[k] && typeof d[k] === 'object') &&
      d.questions.every((q) => typeof q.question === 'string') &&
      Number.isInteger(d.nextItemId) && Number.isInteger(d.nextCustomId);
  }
  file.addEventListener('change', async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    try {
      const p = JSON.parse(await f.text()).project;
      if (!valid(p.data)) throw new Error('shape');
      const list = load();
      if (!list) throw new Error('storage');
      save();
      const copy = { id: newId(), name: String(p.name || '').slice(0, 80), data: p.data };
      copy.data.projectId = copy.id;
      app.open(copy.data); // throws before anything is stored if the file is unusable
      const fresh = load().filter((x) => x.id !== copy.id); fresh.unshift(copy); // open() may have autosaved it
      store(fresh); refresh();
      app.toast('Project imported');
    } catch (e) {
      app.reset(); refresh();
      app.toast('That file is not a valid BriefReady project', 'error');
    }
  });

  // Scope history: what each approved change replaced, and the reply it came from.
  const history = make('section', 'history');
  function renderHistory() {
    history.textContent = '';
    const rows = app.state.history;
    if (!rows.length) return;
    history.append(make('h3', null, 'Scope history'));
    const ol = make('ol');
    rows.forEach((h) => {
      const li = make('li');
      li.append(make('b', null, new Date(h.at).toLocaleString('en-GB') + ' · ' + h.type));
      li.append(make('div', null, 'Before: ' + (h.before || 'Not in the brief')));
      li.append(make('div', null, 'After: ' + h.after + ' (“' + h.quote + '”)'));
      const d = make('details');
      d.append(make('summary', null, 'Show the reply'), make('p', null, h.reply));
      li.append(d);
      ol.append(li);
    });
    history.append(ol);
  }

  document.querySelector('.top').after(bar);
  document.querySelector('#p-reply').append(history);
  // Autosave after the page's own handlers have updated the state.
  ['input', 'click'].forEach((type) => document.addEventListener(type, () => setTimeout(save, 0)));
  window.addEventListener('pagehide', save);
  document.addEventListener('briefready:change', () => { save(); refresh(); });

  // Reopen the most recently created project after a refresh.
  let lastId = null;
  try { lastId = localStorage.getItem(LAST); } catch (e) { /* storage off */ }
  const last = (load() || []).find((p, i) => lastId === null ? i === 0 : p.id === lastId);
  if (last) { try { app.open(last.data); } catch (e) { app.reset(); } }
  if (load() === null) app.toast('Saved projects could not be read, so saving is off.');
  refresh();
})();
