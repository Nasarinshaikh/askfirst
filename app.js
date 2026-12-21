(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const state = { text: '', items: [], questions: [] };
  let view = 'request', tab = 'review', stageTimer;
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
    go.classList.toggle('loading', b);
    $('#go-t').textContent = b ? 'Reviewing…' : 'Review request';
    if (b) setStatus('Reading the request. This takes a few seconds.');
  }

  async function analyze() {
    const text = $('#request').value.replace(/\r\n?/g, '\n').trim();
    if (text.length < 10) { setStatus('Paste a project request first (at least a sentence).', 'error'); return; }
    setBusy(true);
    startLoading(text);
    const t0 = Date.now();
    try {
      const r = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ request: text })
      });
      const data = await r.json().catch(() => ({}));
      await new Promise((res) => setTimeout(res, Math.max(0, 1800 - (Date.now() - t0))));
      if (!r.ok) throw new Error(data.error || 'Something went wrong. Your text is still here, so try again.');
      state.text = data.text;
      state.items = data.items.map((it, i) => Object.assign({ id: i }, it));
      state.questions = data.questions.map((q) => Object.assign({ on: true }, q));
      if (!state.items.length) {
        stopLoading(); go('request');
        setStatus('No project details could be verified in this text. Add more detail and try again.', 'error');
        return;
      }
      stopLoading();
      renderAll(data.dropped);
      go('results');
      setStatus('');
    } catch (e) {
      stopLoading(); go('request');
      setStatus(e instanceof TypeError ? 'Could not reach the server. Check your connection and try again.' : e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  function renderAll(dropped) {
    const c = (s) => state.items.filter((i) => i.status === s).length;
    $('#n-confirmed').textContent = c('confirmed') + ' confirmed';
    $('#n-unclear').textContent = c('unclear') + ' unclear';
    $('#n-missing').textContent = c('missing') + ' missing';
    $('#meter').hidden = false;
    $('#m-c').style.flex = c('confirmed') + ' 1 0'; $('#m-u').style.flex = c('unclear') + ' 1 0'; $('#m-m').style.flex = c('missing') + ' 1 0';
    const f = $('#filters'); f.textContent = '';
    [['all', 'All', state.items.length], ['confirmed', 'Confirmed', c('confirmed')], ['unclear', 'Unclear', c('unclear')], ['missing', 'Missing', c('missing')]].forEach(([k, l, n]) => {
      const b = el('button', 'flt', l + ' ' + n); b.type = 'button'; b.setAttribute('aria-pressed', String(k === 'all'));
      b.addEventListener('click', () => { $('#review').dataset.filter = k; f.querySelectorAll('.flt').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); });
      f.append(b);
    });
    $('#review').dataset.filter = 'all';
    const rd = c('confirmed'), tot = state.items.length;
    $('#ready-t').textContent = rd + ' of ' + tot + ' points are ready. ' + (tot - rd ? (tot - rd) + ' need the client. Start with the amber items.' : 'Nothing is waiting on the client.');
    $('#r-fill').style.width = (tot ? (rd / tot) * 100 : 0) + '%';
    $('#dropped').textContent = dropped ? dropped + ' AI point(s) removed because their quote was not found in the request.' : '';
    renderDoc();
    renderReview();
    renderBrief();
    renderChecklist(defaultChecklist());
    renderQuestions();
    $('#c-review').textContent = state.items.length;
    $('#c-questions').textContent = state.questions.length;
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

  const CAT = { deliverable: 'Deliverable', feature: 'Feature', constraint: 'Constraint', date: 'Date', responsibility: 'Responsibility', vague_term: 'Vague wording', decision: 'Decision', context: 'Context' };
  function renderReview() {
    const box = $('#review');
    box.textContent = '';
    [['unclear', 'Needs clarification', 'Vague or conflicting wording. Ask the client before you build.'], ['missing', 'Missing decisions', 'Important choices the request never settles.'], ['confirmed', 'Confirmed', 'Clearly stated by the client, with the exact quote.']].forEach(([status, title, desc]) => {
      const group = el('div', 'group');
      group.dataset.s = status;
      const list = state.items.filter((i) => i.status === status);
      const h3 = el('h3', null, title);
      h3.append(el('span', 'gc', String(list.length)));
      group.append(h3, el('p', 'gd', desc));
      if (!list.length) { group.append(el('p', 'empty', 'Nothing here.')); box.append(group); return; }
      const ul = el('ul');
      list.forEach((it) => {
        const li = el('li');
        const traceable = !!it.range;
        const node = el(traceable ? 'button' : 'div', 'item ' + it.status);
        if (traceable) { node.type = 'button'; node.setAttribute('aria-pressed', 'false'); node.dataset.id = it.id; node.addEventListener('click', () => focusItem(it.id, true)); }
        node.append(el('i', 'ico ' + it.status, { confirmed: '✓', unclear: '!', missing: '?' }[it.status]));
        const body = el('span', 'bd');
        body.append(el('span', 'cat', CAT[it.category] || 'Detail'), el('span', 'lab', it.label));
        if (it.quote) body.append(el('span', 'q', '“' + it.quote + '”'));
        if (it.note) body.append(el('span', 'n', it.note));
        node.append(body);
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
    const marks = [...document.querySelectorAll('#doc mark')].filter((m) => m.dataset.ids.split(',').map(Number).includes(id));
    marks.forEach((m) => m.classList.add('focus'));
    const target = scrollDoc ? marks[0] : document.querySelector('button.item[data-id="' + id + '"]');
    if (target) target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
  }

  // Draft brief: only confirmed details; everything else is To be confirmed.
  function briefSections() {
    const conf = state.items.filter((i) => i.status === 'confirmed');
    const said = (i) => ({ t: i.label, q: ' — “' + i.quote + '”' });
    const secs = [];
    const used = new Set();
    [['Deliverables', ['deliverable']], ['Features', ['feature']], ['Constraints', ['constraint']], ['Dates and deadline', ['date']], ['Responsibilities', ['responsibility']]].forEach(([t, cats]) => {
      const list = conf.filter((i) => cats.includes(i.category));
      list.forEach((i) => used.add(i.id));
      secs.push({ t, rows: list.length ? list.map(said) : [{ t: 'To be confirmed', q: '', tbc: true }] });
    });
    const other = conf.filter((i) => !used.has(i.id));
    if (other.length) secs.push({ t: 'Other confirmed details', rows: other.map(said) });
    const unclear = state.items.filter((i) => i.status === 'unclear');
    if (unclear.length) secs.push({ t: 'Needs the client’s answer', rows: unclear.map((i) => ({ t: i.label, q: ': “' + i.quote + '”' + (i.note ? ' (' + i.note + ')' : '') })) });
    const missing = state.items.filter((i) => i.status === 'missing');
    if (missing.length) secs.push({ t: 'Not yet decided', rows: missing.map((i) => ({ t: i.label + ': To be confirmed', q: '', tbc: true })) });
    return secs;
  }
  function renderBrief() {
    const box = $('#brief');
    box.textContent = '';
    briefSections().forEach((s) => {
      const sec = el('section', 'bsec');
      sec.append(el('h4', null, s.t));
      const ul = el('ul');
      s.rows.forEach((r) => {
        const li = el('li', r.tbc ? 'tbc' : null);
        const t = el('span', 't', r.t); t.contentEditable = 'true'; t.spellcheck = false;
        li.append(t);
        if (r.q) li.append(el('span', 'qt', r.q));
        ul.append(li);
      });
      sec.append(ul);
      box.append(sec);
    });
    const o = el('section', 'bsec');
    o.append(el('h4', null, 'Original request'), el('blockquote', null, '“' + state.text + '”'));
    box.append(o);
    const conf = state.items.filter((i) => i.status === 'confirmed').length;
    $('#m-date').textContent = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    $('#m-basis').textContent = conf + ' confirmed · ' + (state.items.length - conf) + ' to confirm';
  }
  // Plain text (copy) or Markdown (download) version of the brief as currently edited.
  function exportBrief(md) {
    const g = (id) => $(id).textContent.trim();
    const showQ = $('#tg-quotes').checked;
    const title = g('#doc-title') || 'Project brief';
    const L = [md ? '# ' + title : title.toUpperCase(), ''];
    const meta = [['Prepared for', g('#m-for')], ['Prepared by', g('#m-by')], ['Date', g('#m-date')]].filter((m) => m[1]);
    meta.forEach(([k, v]) => L.push(md ? '**' + k + ':** ' + v + '  ' : k + ': ' + v));
    if (meta.length) L.push('');
    L.push('Draft, based only on details the client confirmed.', '');
    document.querySelectorAll('#brief .bsec').forEach((sec, n) => {
      const h = sec.querySelector('h4').textContent;
      L.push(md ? '## ' + (n + 1) + '. ' + h : (n + 1) + '. ' + h.toUpperCase());
      const bq = sec.querySelector('blockquote');
      if (bq) L.push(md ? '> ' + bq.textContent : bq.textContent);
      else sec.querySelectorAll('li').forEach((li) => {
        const t = li.querySelector('.t').textContent.trim();
        const q = li.querySelector('.qt');
        if (t) L.push('- ' + t + (showQ && q ? q.textContent : ''));
      });
      L.push('');
    });
    return L.join('\n').trim() + '\n';
  }

  const CL = [['deliverables', 'Deliverables', 'Nothing confirmed yet.'], ['constraints', 'Constraints, dates and responsibilities', 'None confirmed yet.'], ['confirm', 'To confirm with the client', 'Nothing left to confirm.']];
  function defaultChecklist() {
    const c = state.items.filter((i) => i.status === 'confirmed');
    const lab = (cats) => c.filter((i) => cats.includes(i.category)).map((i) => i.label);
    return { deliverables: lab(['deliverable', 'feature']), constraints: lab(['constraint', 'date', 'responsibility']), confirm: state.items.filter((i) => i.status !== 'confirmed').map((i) => i.label) };
  }

  function chkBox(checked, label, onChange) {
    const lab = el('label', 'chk');
    const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!checked; cb.setAttribute('aria-label', label);
    cb.addEventListener('change', onChange);
    lab.append(cb, el('span', 'box'));
    return lab;
  }
  function progress() {
    const rows = [...document.querySelectorAll('#checklist li')];
    const done = rows.filter((l) => l.querySelector('input').checked).length;
    $('#prog-t').textContent = done + ' of ' + rows.length + ' done';
    $('#prog-b').style.width = (rows.length ? (done / rows.length) * 100 : 0) + '%';
  }
  function addCheckRow(text, k) {
    const li = el('li', 'task');
    const inp = el('textarea'); inp.rows = 1; inp.value = text; inp.setAttribute('aria-label', 'Checklist item');
    inp.addEventListener('input', () => autosize(inp));
    const rm = el('button', 'icon-btn', '✕'); rm.type = 'button'; rm.setAttribute('aria-label', 'Remove item');
    rm.addEventListener('click', () => { li.remove(); progress(); });
    li.append(chkBox(false, 'Done', (e) => { li.classList.toggle('done', e.target.checked); progress(); }), inp, rm);
    $('#cl-' + (k || 'deliverables')).append(li);
    autosize(inp);
    progress();
    return inp;
  }
  function renderChecklist(g) {
    const box = $('#checklist');
    box.textContent = '';
    CL.forEach(([k, t, e]) => {
      const sec = el('section', 'cl');
      sec.append(el('h4', null, t));
      const ul = el('ul'); ul.id = 'cl-' + k; ul.dataset.empty = e;
      sec.append(ul); box.append(sec);
      (g[k] || []).forEach((x) => addCheckRow(x, k));
    });
    progress();
  }
  function qCount() {
    const all = [...document.querySelectorAll('#questions .qcard')];
    renderPreview();
    $('#q-count').textContent = all.length ? all.filter((l) => l.querySelector('input').checked).length + ' of ' + all.length + ' selected' : '';
  }
  function questionsList() {
    return [...document.querySelectorAll('#questions .qcard')].filter((l) => l.querySelector('input').checked).map((l) => l.querySelector('textarea').value.trim()).filter(Boolean);
  }
  function renderPreview() {
    const box = $('#preview'); box.textContent = '';
    const rows = questionsList();
    if (!rows.length) { box.append(el('p', null, 'Select at least one question to build your message.')); return; }
    box.append(el('p', null, 'Hi! A few questions before I start:'));
    const ol = el('ol'); rows.forEach((r) => ol.append(el('li', null, r))); box.append(ol);
  }
  function addQuestion() {
    const ul = $('#questions');
    const empty = ul.querySelector('.empty'); if (empty) empty.remove();
    const li = el('li', 'qcard p-custom');
    const inp = el('textarea'); inp.rows = 1; inp.placeholder = 'Type your own question'; inp.setAttribute('aria-label', 'Your own question');
    inp.addEventListener('input', () => autosize(inp));
    const body = el('div', 'qbody'); body.append(el('span', 'pri', 'Your question'), inp);
    const rm = el('button', 'icon-btn', '✕'); rm.type = 'button'; rm.setAttribute('aria-label', 'Remove question');
    rm.addEventListener('click', () => { li.remove(); qCount(); });
    li.append(chkBox(true, 'Include this question', (e) => { li.classList.toggle('off', !e.target.checked); qCount(); }), body, rm);
    ul.append(li); autosize(inp); inp.focus(); qCount();
  }
  function renderQuestions() {
    const ul = $('#questions');
    ul.textContent = '';
    if (!state.questions.length) { ul.append(el('li', 'empty', 'No questions were suggested for this request.')); qCount(); return; }
    state.questions.forEach((q) => {
      const li = el('li', 'qcard p-' + q.priority);
      const inp = el('textarea'); inp.rows = 1; inp.value = q.question; inp.setAttribute('aria-label', 'Question');
      inp.addEventListener('input', () => autosize(inp));
      const body = el('div', 'qbody');
      body.append(el('span', 'pri ' + q.priority, q.priority), inp);
      li.append(chkBox(true, 'Include this question', (e) => { li.classList.toggle('off', !e.target.checked); qCount(); }), body);
      ul.append(li);
    });
    qCount();
  }

  function autosize(t) { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; }
  function autosizeVisible() { document.querySelectorAll('[role=tabpanel]:not([hidden]) textarea').forEach(autosize); }

  const G = {
    request: [1, 'Paste the client’s request, then choose Review request.'],
    loading: [2, 'Analysing the request. This usually takes a few seconds.'],
    review: [3, () => { const n = state.items.filter((i) => i.status !== 'confirmed').length; return (n ? n + ' point' + (n > 1 ? 's' : '') + ' need the client’s answer. ' : 'Everything is confirmed. ') + 'Next: continue to the brief.'; }],
    brief: [4, 'Edit any line, then copy or export. Next: prepare the client questions.'],
    questions: [5, 'Copy the message and send it to your client. You’re done.']
  };
  function updateGuide(v, t) {
    const [n, x] = G[v === 'results' ? t : v];
    $('#g-step').textContent = 'Step ' + n + ' of 5';
    $('#g-text').textContent = typeof x === 'function' ? x() : x;
    document.querySelectorAll('#guide .gbar i').forEach((b, i) => b.classList.toggle('on', i < n));
  }
  function setRail(v, t) {
    updateGuide(v, t);
    const has = state.items.length > 0;
    const st = (id, s) => { $(id).dataset.state = s; $(id).setAttribute('aria-selected', String(s === 'current')); };
    st('#s-request', v === 'request' ? 'current' : has || v === 'loading' ? 'done' : 'todo');
    st('#s-analysis', v === 'loading' ? 'current' : has ? 'done' : 'todo');
    ['review', 'brief', 'questions'].forEach((k) => { $('#t-' + k).disabled = !has; st('#t-' + k, v === 'results' && t === k ? 'current' : has ? 'ready' : 'locked'); });
  }
  function go(v) {
    view = v;
    $('#v-request').hidden = v !== 'request'; $('#v-loading').hidden = v !== 'loading'; $('#results').hidden = v !== 'results';
    setRail(v, tab);
    if (v === 'results') autosizeVisible();
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  }
  function startLoading(text) {
    $('#scan-text').textContent = text; go('loading');
    const li = [...document.querySelectorAll('#stages li')]; let i = 0;
    const tick = () => li.forEach((n, k) => { n.className = k < i ? 'ok' : k === i ? 'on' : ''; });
    tick(); clearInterval(stageTimer);
    stageTimer = setInterval(() => { if (i < li.length - 1) { i++; tick(); } }, 2200);
  }
  function stopLoading() { clearInterval(stageTimer); document.querySelectorAll('#stages li').forEach((n) => { n.className = 'ok'; }); }

  const TABS = ['review', 'brief', 'questions'];
  function showTab(name, focus) {
    TABS.forEach((t) => {
      const on = t === name;
      $('#t-' + t).setAttribute('aria-selected', String(on));
      $('#t-' + t).tabIndex = on ? 0 : -1;
      $('#p-' + t).hidden = !on;
    });
    tab = name; setRail(view, name);
    autosizeVisible();
    if (focus) $('#t-' + name).focus();
  }
  TABS.forEach((t, i) => {
    $('#t-' + t).addEventListener('click', () => { go('results'); showTab(t); });
    $('#t-' + t).addEventListener('keydown', (e) => {
      if (/^Arrow(Right|Left|Down|Up)$/.test(e.key)) {
        e.preventDefault();
        showTab(TABS[(i + (/Right|Down/.test(e.key) ? 1 : TABS.length - 1)) % TABS.length], true);
      }
    });
  });
  $('#rebuild').addEventListener('click', () => setTimeout(autosizeVisible, 0));
  window.addEventListener('resize', autosizeVisible);

  function toast(msg) {
    const t = el('div', 'toast', msg);
    $('#toasts').append(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 2200);
  }

  async function copyText(text, btn) {
    try { await navigator.clipboard.writeText(text); }
    catch (e) {
      const t = el('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.append(t); t.select();
      try { document.execCommand('copy'); } catch (e2) { /* ignore */ }
      t.remove();
    }
    const old = btn.textContent;
    toast('Copied to your clipboard');
    btn.textContent = 'Copied ✓';
    setTimeout(() => { btn.textContent = old; }, 1500);
  }

  $('#go').addEventListener('click', analyze);
  $('#example').addEventListener('click', () => { $('#request').value = EXAMPLE; updateCount(); $('#request').focus(); });
  $('#clear').addEventListener('click', () => { $('#request').value = ''; updateCount(); state.items = []; $('#meter').hidden = true; go('request'); setStatus(''); $('#request').focus(); });
  $('#request').addEventListener('input', updateCount);
  $('#request').addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') analyze(); });
  function updateCount() { $('#count').textContent = $('#request').value.length + ' / 4000'; }

  $('#copy-brief').addEventListener('click', (e) => copyText(exportBrief(false), e.currentTarget));
  $('#rebuild').addEventListener('click', () => {
    if (window.confirm('Replace your edits with a fresh brief built from the review?')) { renderBrief(); toast('Brief rebuilt from the review'); }
  });
  $('#add-check').addEventListener('click', () => addCheckRow('').focus());
  $('#copy-check').addEventListener('click', (e) => {
    const out = [];
    document.querySelectorAll('#checklist .cl').forEach((sec) => {
      const rows = [...sec.querySelectorAll('li')].map((li) => { const t = li.querySelector('textarea').value.trim(); return t ? '- [' + (li.querySelector('input').checked ? 'x' : ' ') + '] ' + t : ''; }).filter(Boolean);
      if (rows.length) out.push(sec.querySelector('h4').textContent, ...rows, '');
    });
    copyText(out.join('\n').trim(), e.currentTarget);
  });
  $('#copy-q').addEventListener('click', (e) => {
    copyText(['Hi! A few questions before I start:', '', ...questionsList().map((r, i) => (i + 1) + '. ' + r)].join('\n'), e.currentTarget);
  });
  $('#questions').addEventListener('input', renderPreview);
  $('#add-q').addEventListener('click', addQuestion);
  $('#tg-quotes').addEventListener('change', (e) => $('#brief').classList.toggle('hq', !e.target.checked));
  $('#dl-md').addEventListener('click', () => {
    const name = ($('#doc-title').textContent.trim() || 'project-brief').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project-brief';
    const a = el('a'); a.href = URL.createObjectURL(new Blob([exportBrief(true)], { type: 'text/markdown' })); a.download = name + '.md';
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Brief downloaded');
  });
  $('#print').addEventListener('click', () => window.print());
  $('#again').addEventListener('click', () => $('#clear').click());
  $('#new').addEventListener('click', () => $('#clear').click());
  $('#s-request').addEventListener('click', () => go('request'));
  $('#to-brief').addEventListener('click', () => showTab('brief'));
  $('#to-q').addEventListener('click', () => showTab('questions'));
  setRail('request', 'review');
  updateCount();
})();
