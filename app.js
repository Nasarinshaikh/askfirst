(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const state = { text: '', items: [], questions: [] };
  const EXAMPLE = 'Need a modern one-page website for my bakery ASAP. It should be simple and easy to use. Also add a separate blog page and online ordering. I will send the logo later. Budget is not big.';
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  const byId = (id) => state.items.find((i) => i.id === id);
  const plural = (n, w) => n + ' ' + w;

  function setStatus(msg, kind) {
    const s = $('#status');
    s.textContent = msg || '';
    s.className = 'status' + (kind === 'error' ? ' error' : '');
  }

  function setBusy(b) {
    const go = $('#go');
    go.disabled = b;
    go.textContent = b ? 'Reviewing…' : 'Review request';
    if (b) setStatus('Reading the request. This takes a few seconds.');
  }

  async function analyze() {
    const text = $('#request').value.replace(/\r\n?/g, '\n').trim();
    if (text.length < 10) { setStatus('Paste a project request first (at least a sentence).', 'error'); return; }
    setBusy(true);
    try {
      const r = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ request: text })
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || 'Something went wrong. Your text is still here, so try again.');
      state.text = data.text;
      state.items = data.items.map((it, i) => Object.assign({ id: i }, it));
      state.questions = data.questions.map((q) => Object.assign({ on: true }, q));
      if (!state.items.length) {
        $('#results').hidden = true;
        setStatus('No project details could be verified in this text. Add more detail and try again.', 'error');
        return;
      }
      renderAll(data.dropped);
      $('#results').hidden = false;
      setStatus('Review ready: ' + plural(state.items.length, 'points') + ' found.');
      $('#results').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    } catch (e) {
      setStatus(e instanceof TypeError ? 'Could not reach the server. Check your connection and try again.' : e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  function renderAll(dropped) {
    const c = (s) => state.items.filter((i) => i.status === s).length;
    $('#n-confirmed').textContent = c('confirmed') + ' Confirmed';
    $('#n-unclear').textContent = c('unclear') + ' Unclear';
    $('#n-missing').textContent = c('missing') + ' Missing';
    $('#dropped').textContent = dropped ? dropped + ' AI point(s) removed because their quote was not found in the request.' : '';
    renderDoc();
    renderReview();
    $('#brief').value = buildBrief();
    renderChecklist(defaultChecklist());
    renderQuestions();
    $('#t-review').textContent = 'Review (' + state.items.length + ')';
    $('#t-questions').textContent = 'Questions for the client (' + state.questions.length + ')';
    showTab('review');
  }

  // Original request with underlined, quoted phrases.
  function renderDoc() {
    const box = $('#doc');
    box.textContent = '';
    const text = state.text;
    const cuts = new Set([0, text.length]);
    state.items.forEach((it) => { if (it.range) { cuts.add(it.range[0]); cuts.add(it.range[1]); } });
    const pts = [...cuts].sort((a, b) => a - b);
    for (let k = 0; k < pts.length - 1; k++) {
      const s = pts[k], e = pts[k + 1];
      if (s === e) continue;
      const ids = state.items.filter((it) => it.range && it.range[0] <= s && it.range[1] >= e).map((it) => it.id);
      const chunk = text.slice(s, e);
      if (!ids.length) { box.append(document.createTextNode(chunk)); continue; }
      const m = el('mark', ids.some((id) => byId(id).status === 'unclear') ? 'm-unclear' : 'm-confirmed', chunk);
      m.dataset.ids = ids.join(',');
      m.addEventListener('click', () => focusItem(ids[0], false));
      box.append(m);
    }
  }

  function renderReview() {
    const box = $('#review');
    box.textContent = '';
    [['confirmed', 'Confirmed: the client said this'], ['unclear', 'Unclear: needs the client to clarify'], ['missing', 'Missing: not decided in the request']].forEach(([status, title]) => {
      const group = el('div', 'group');
      const list = state.items.filter((i) => i.status === status);
      group.append(el('h3', null, title + ' (' + list.length + ')'));
      if (!list.length) { group.append(el('p', 'empty', 'Nothing here.')); box.append(group); return; }
      const ul = el('ul');
      list.forEach((it) => {
        const li = el('li');
        const traceable = !!it.range;
        const node = el(traceable ? 'button' : 'div', 'item ' + it.status);
        if (traceable) { node.type = 'button'; node.setAttribute('aria-pressed', 'false'); node.dataset.id = it.id; node.addEventListener('click', () => focusItem(it.id, true)); }
        node.append(el('span', 'lab', it.label));
        if (it.quote) node.append(el('span', 'q', '“' + it.quote + '”'));
        if (it.note) node.append(el('span', 'n', it.note));
        li.append(node);
        ul.append(li);
      });
      group.append(ul);
      box.append(group);
    });
  }

  function focusItem(id, scrollDoc) {
    document.querySelectorAll('mark.focus').forEach((m) => m.classList.remove('focus'));
    document.querySelectorAll('button.item').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.id) === id)));
    const marks = [...document.querySelectorAll('mark')].filter((m) => m.dataset.ids.split(',').map(Number).includes(id));
    marks.forEach((m) => m.classList.add('focus'));
    const target = scrollDoc ? marks[0] : document.querySelector('button.item[data-id="' + id + '"]');
    if (target) target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
  }

  // Draft brief: only confirmed details; everything else is To be confirmed.
  function buildBrief() {
    const conf = state.items.filter((i) => i.status === 'confirmed');
    const said = (i) => '- ' + i.label + ' (client said: “' + i.quote + '”)';
    const lines = ['PROJECT BRIEF (draft, based only on what the client confirmed)', ''];
    const sections = [['Deliverables', ['deliverable']], ['Features', ['feature']], ['Constraints', ['constraint']], ['Dates and deadline', ['date']], ['Responsibilities', ['responsibility']]];
    const used = new Set();
    sections.forEach(([title, cats]) => {
      const list = conf.filter((i) => cats.includes(i.category));
      list.forEach((i) => used.add(i.id));
      lines.push(title.toUpperCase());
      lines.push(...(list.length ? list.map(said) : ['- To be confirmed']));
      lines.push('');
    });
    const other = conf.filter((i) => !used.has(i.id));
    if (other.length) { lines.push('OTHER CONFIRMED DETAILS', ...other.map(said), ''); }
    const unclear = state.items.filter((i) => i.status === 'unclear');
    if (unclear.length) {
      lines.push('NEEDS THE CLIENT’S ANSWER');
      unclear.forEach((i) => lines.push('- ' + i.label + ': “' + i.quote + '”' + (i.note ? ' (' + i.note + ')' : '')));
      lines.push('');
    }
    const missing = state.items.filter((i) => i.status === 'missing');
    if (missing.length) {
      lines.push('NOT YET DECIDED');
      missing.forEach((i) => lines.push('- ' + i.label + ': To be confirmed'));
      lines.push('');
    }
    lines.push('ORIGINAL REQUEST', '“' + state.text + '”');
    return lines.join('\n');
  }

  function defaultChecklist() {
    const rows = state.items.filter((i) => i.status === 'confirmed' && ['deliverable', 'feature', 'constraint', 'date'].includes(i.category)).map((i) => i.label);
    return rows.length ? rows : ['Deliverables: To be confirmed'];
  }

  function addCheckRow(text) {
    const li = el('li');
    const cb = el('input'); cb.type = 'checkbox'; cb.setAttribute('aria-label', 'Done');
    const inp = el('textarea'); inp.rows = 1; inp.value = text; inp.setAttribute('aria-label', 'Checklist item'); inp.addEventListener('input', () => autosize(inp));
    const rm = el('button', 'icon-btn', '✕'); rm.type = 'button'; rm.setAttribute('aria-label', 'Remove item');
    rm.addEventListener('click', () => li.remove());
    li.append(cb, inp, rm);
    $('#checklist').append(li);
    autosize(inp);
    return inp;
  }
  function renderChecklist(rows) { $('#checklist').textContent = ''; rows.forEach(addCheckRow); }

  function renderQuestions() {
    const ul = $('#questions');
    ul.textContent = '';
    if (!state.questions.length) { ul.append(el('li', 'empty', 'No questions were suggested. Add your own below the brief.')); return; }
    state.questions.forEach((q) => {
      const li = el('li');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = true; cb.setAttribute('aria-label', 'Include this question');
      const pri = el('span', 'pri ' + q.priority, q.priority);
      const inp = el('textarea'); inp.rows = 1; inp.value = q.question; inp.setAttribute('aria-label', 'Question'); inp.addEventListener('input', () => autosize(inp));
      li.append(cb, pri, inp);
      ul.append(li);
    });
  }

  function autosize(t) { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; }
  function autosizeVisible() { document.querySelectorAll('[role=tabpanel]:not([hidden]) textarea').forEach(autosize); }

  const TABS = ['review', 'brief', 'questions'];
  function showTab(name, focus) {
    TABS.forEach((t) => {
      const on = t === name;
      $('#t-' + t).setAttribute('aria-selected', String(on));
      $('#t-' + t).tabIndex = on ? 0 : -1;
      $('#p-' + t).hidden = !on;
    });
    autosizeVisible();
    if (focus) $('#t-' + name).focus();
  }
  TABS.forEach((t, i) => {
    $('#t-' + t).addEventListener('click', () => showTab(t));
    $('#t-' + t).addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        showTab(TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length], true);
      }
    });
  });
  $('#brief').addEventListener('input', () => autosize($('#brief')));
  $('#rebuild').addEventListener('click', () => setTimeout(autosizeVisible, 0));
  window.addEventListener('resize', autosizeVisible);

  async function copyText(text, btn) {
    try { await navigator.clipboard.writeText(text); }
    catch (e) {
      const t = el('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.append(t); t.select();
      try { document.execCommand('copy'); } catch (e2) { /* ignore */ }
      t.remove();
    }
    const old = btn.textContent;
    btn.textContent = 'Copied';
    setTimeout(() => { btn.textContent = old; }, 1500);
  }

  $('#go').addEventListener('click', analyze);
  $('#example').addEventListener('click', () => { $('#request').value = EXAMPLE; updateCount(); $('#request').focus(); });
  $('#clear').addEventListener('click', () => { $('#request').value = ''; updateCount(); $('#results').hidden = true; setStatus(''); $('#request').focus(); });
  $('#request').addEventListener('input', updateCount);
  $('#request').addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') analyze(); });
  function updateCount() { $('#count').textContent = $('#request').value.length + ' / 4000'; }

  $('#copy-brief').addEventListener('click', (e) => copyText($('#brief').value, e.currentTarget));
  $('#rebuild').addEventListener('click', () => {
    if (window.confirm('Replace your edits with a fresh brief built from the review?')) $('#brief').value = buildBrief();
  });
  $('#add-check').addEventListener('click', () => addCheckRow('').focus());
  $('#copy-check').addEventListener('click', (e) => {
    const rows = [...document.querySelectorAll('#checklist li')].map((li) => {
      const t = li.querySelector('textarea').value.trim();
      return t ? '- [' + (li.querySelector('input[type=checkbox]').checked ? 'x' : ' ') + '] ' + t : '';
    }).filter(Boolean);
    copyText(rows.join('\n'), e.currentTarget);
  });
  $('#copy-q').addEventListener('click', (e) => {
    const rows = [...document.querySelectorAll('#questions li')].filter((li) => li.querySelector('input[type=checkbox]') && li.querySelector('input[type=checkbox]').checked)
      .map((li) => li.querySelector('textarea').value.trim()).filter(Boolean);
    copyText(['Hi! A few questions before I start:', '', ...rows.map((r, i) => (i + 1) + '. ' + r)].join('\n'), e.currentTarget);
  });
  updateCount();
})();
