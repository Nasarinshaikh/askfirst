(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const state = {
    text: '',
    items: [],
    conflicts: [],
    questions: [],
    dropped: 0,
    replyText: '',
    replyChanges: [],
    replyDropped: 0,
    edits: {},      // brief lines the user rewrote: key -> { text, base }
    checks: {},     // checklist rows the user touched: key -> { done, removed, text, base }
    custom: [],     // checklist rows the user added: { id, group, text, done }
    meta: { title: '', for: '', by: '' },
    history: [],      // approved changes: { at, type, before, after, quote, reply }
    projectId: null
  };
  const META = { title: '#doc-title', for: '#m-for', by: '#m-by' };
  let nextCustomId = 0;

  // Forget all user edits (new request, reset, or an explicit rebuild of the brief).
  function clearEdits() { state.edits = {}; state.checks = {}; state.custom = []; }
  function clearMeta() {
    Object.keys(META).forEach((k) => { state.meta[k] = ''; $(META[k]).textContent = ''; });
  }

  // Shown when the source line changed after the user had rewritten it: the user decides.
  function staleNote(current, onUse, onKeep) {
    const n = el('span', 'stale');
    n.append(el('span', null, 'Updated since your edit: ' + current));
    const use = el('button', 'btn sm', 'Use new wording'); use.type = 'button'; use.addEventListener('click', onUse);
    const keep = el('button', 'btn sm quiet', 'Keep mine'); keep.type = 'button'; keep.addEventListener('click', onKeep);
    n.append(use, keep);
    return n;
  }
  let view = 'request', tab = 'review', stageTimer, nextItemId = 0;
  const EXAMPLE = 'Need a modern one-page website for my bakery ASAP. It should be simple and easy to use. Also add a separate blog page and online ordering. I will send the logo later. Budget is not big.';
  const SAMPLE_REPLY = "Let's go with minimal and clean design. Let's make it a multi-page site with a separate blog page. Deadline is 15 January 2027. I'll provide the text and logo, you source stock images. Also add a contact form with WhatsApp integration.";
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  const byId = (id) => state.items.find((i) => i.id === id);

  function setStatus(msg, kind, retryFn) {
    const s = $('#status');
    s.textContent = msg || '';
    s.className = 'status' + (kind === 'error' ? ' error' : '');
    const rb = $('#retry-btn');
    rb.hidden = !retryFn;
    rb.onclick = retryFn || null;
  }

  function setReplyStatus(msg, kind, retryFn) {
    const s = $('#reply-status');
    s.textContent = msg || '';
    s.className = 'status' + (kind === 'error' ? ' error' : '');
    const rb = $('#reply-retry');
    rb.hidden = !retryFn;
    rb.onclick = retryFn || null;
  }

  function setBusy(b) {
    const go = $('#go');
    go.disabled = b;
    go.classList.toggle('loading', b);
    $('#go-t').textContent = b ? 'Reviewing…' : 'Review request';
    if (b) setStatus('Reading the request. This takes a few seconds.');
  }

  function setReplyBusy(b) {
    const btn = $('#reply-go');
    btn.disabled = b;
    btn.classList.toggle('loading', b);
    $('#reply-go-t').textContent = b ? 'Checking…' : 'Check reply';
    if (b) setReplyStatus('Comparing the reply against your original request…');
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
      await new Promise((res) => setTimeout(res, Math.max(0, 1200 - (Date.now() - t0))));
      if (!r.ok) throw new Error(data.error || 'Something went wrong. Your text is still here, so try again.');
      state.text = data.text;
      nextItemId = 0;
      state.items = (data.items || []).map((it) => Object.assign({
        id: nextItemId++,
        options: Array.isArray(it.options) ? it.options : [],
        pickedOptions: []
      }, it));
      state.conflicts = (data.conflicts || []).map((c, i) => Object.assign({ id: i }, c));
      state.questions = (data.questions || []).map((q) => Object.assign({ on: true }, q));
      state.dropped = data.dropped || 0;
      clearEdits();
      clearMeta();
      state.history = [];
      state.projectId = null;
      state.replyText = '';
      state.replyChanges = [];
      state.replyDropped = 0;
      $('#reply-input').value = '';
      updateReplyCount();
      $('#reply-results').hidden = true;
      setReplyStatus('');
      if (!state.items.length && !state.conflicts.length) {
        stopLoading(); go('request');
        setStatus('No project details could be verified in this text. Add more detail and try again.', 'error', analyze);
        return;
      }
      stopLoading();
      renderAll(state.dropped, true);
      go('results');
      setStatus('');
    } catch (e) {
      stopLoading(); go('request');
      const msg = e instanceof TypeError ? 'Could not reach the server. Check your connection and try again.' : e.message;
      setStatus(msg, 'error', analyze);
    } finally {
      setBusy(false);
    }
  }

  function updateSummaryMeters(dropped) {
    const c = (s) => state.items.filter((i) => i.status === s).length;
    $('#n-confirmed').textContent = c('confirmed') + ' confirmed';
    $('#n-unclear').textContent = c('unclear') + ' unclear';
    $('#n-missing').textContent = c('missing') + ' missing';
    $('#meter').hidden = !state.items.length;
    $('#m-c').style.flex = c('confirmed') + ' 1 0';
    $('#m-u').style.flex = c('unclear') + ' 1 0';
    $('#m-m').style.flex = c('missing') + ' 1 0';
    const f = $('#filters');
    const activeFilter = $('#review').dataset.filter || 'all';
    f.textContent = '';
    [['all', 'All', state.items.length], ['confirmed', 'Confirmed', c('confirmed')], ['unclear', 'Unclear', c('unclear')], ['missing', 'Missing', c('missing')]].forEach(([k, l, n]) => {
      const b = el('button', 'flt', l + ' ' + n);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(k === activeFilter));
      b.addEventListener('click', () => {
        $('#review').dataset.filter = k;
        f.querySelectorAll('.flt').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      });
      f.append(b);
    });
    const rd = c('confirmed'), tot = state.items.length;
    const conflictNote = state.conflicts.length ? ' ' + state.conflicts.length + ' conflict' + (state.conflicts.length > 1 ? 's' : '') + ' caught.' : '';
    $('#ready-t').textContent = rd + ' of ' + tot + ' points are confirmed.' + (tot - rd ? ' ' + (tot - rd) + ' need the client.' : ' Nothing is waiting on the client.') + conflictNote;
    $('#r-fill').style.width = (tot ? (rd / tot) * 100 : 0) + '%';
    const totalDropped = dropped != null ? dropped : state.dropped;
    $('#dropped').textContent = totalDropped ? totalDropped + ' AI point(s) removed because their quote was not found in the request.' : '';
    $('#c-review').textContent = state.items.length ? String(state.items.length) : '';
    $('#c-questions').textContent = state.questions.length ? String(state.questions.length) : '';
    const pendingReply = state.replyChanges.filter((ch) => ch.decision === 'pending').length;
    $('#c-reply').textContent = pendingReply ? String(pendingReply) : (state.replyChanges.length ? '✓' : '');
  }

  function renderAll(dropped, switchToReview) {
    $('#review').dataset.filter = 'all';
    updateSummaryMeters(dropped);
    renderDoc();
    renderConflicts();
    renderReview();
    renderBrief();
    renderChecklist(defaultChecklist());
    renderQuestions();
    if (switchToReview) showTab('review');
  }

  // Re-sync derived views after a user explicitly confirms a choice or approves a reply change.
  function refreshAfterChange(rebuildBrief) {
    updateSummaryMeters(state.dropped);
    renderDoc();
    renderConflicts();
    renderReview();
    if (rebuildBrief) {
      renderBrief();
      renderChecklist(defaultChecklist());
    }
    renderPreview();
    setRail(view, tab);
  }

  function isInRange(range, s, e) {
    return range && range[0] <= s && range[1] >= e;
  }

  // Original request with underlined, quoted phrases (including paired conflict phrases).
  function renderDoc() {
    const box = $('#doc');
    box.textContent = '';
    const text = state.text;
    const cuts = new Set([0, text.length]);
    state.items.forEach((it) => { if (it.range) { cuts.add(it.range[0]); cuts.add(it.range[1]); } });
    state.conflicts.forEach((c) => {
      if (c.rangeA) { cuts.add(c.rangeA[0]); cuts.add(c.rangeA[1]); }
      if (c.rangeB) { cuts.add(c.rangeB[0]); cuts.add(c.rangeB[1]); }
    });
    const pts = [...cuts].sort((a, b) => a - b);
    for (let k = 0; k < pts.length - 1; k++) {
      const s = pts[k], e = pts[k + 1];
      if (s === e) continue;
      const ids = state.items.filter((it) => isInRange(it.range, s, e)).map((it) => it.id);
      const cids = state.conflicts.filter((c) => isInRange(c.rangeA, s, e) || isInRange(c.rangeB, s, e)).map((c) => c.id);
      const chunk = text.slice(s, e);
      if (!ids.length && !cids.length) { box.append(document.createTextNode(chunk)); continue; }
      const cls = cids.length ? 'm-conflict' : ids.some((id) => byId(id) && byId(id).status === 'unclear') ? 'm-unclear' : 'm-confirmed';
      const m = el('mark', cls, chunk);
      m.dataset.ids = ids.join(',');
      m.dataset.cids = cids.join(',');
      m.addEventListener('click', () => {
        if (cids.length) focusConflict(cids[0], false);
        else if (ids.length) focusItem(ids[0], false);
      });
      box.append(m);
    }
  }

  // Improvement 1: dedicated conflict cards pairing both phrases with one question.
  function renderConflicts() {
    const box = $('#conflicts-box');
    box.textContent = '';
    if (!state.conflicts.length) { box.hidden = true; return; }
    box.hidden = false;
    const h3 = el('h3', null, 'Conflicts to resolve');
    h3.append(el('span', 'gc', String(state.conflicts.length)));
    box.append(h3, el('p', 'muted small', 'Contradictory statements found before work starts. Neither side is marked Confirmed. Click a conflict to highlight both phrases.'));
    state.conflicts.forEach((c) => {
      const card = el('button', 'conflict-card');
      card.type = 'button';
      card.dataset.cid = String(c.id);
      card.setAttribute('aria-pressed', 'false');
      card.addEventListener('click', () => focusConflict(c.id, true));
      card.append(el('span', 'ctitle', c.title));
      const pair = el('span', 'conflict-pair');
      pair.append(el('span', 'cquote', '“' + c.quoteA + '”'), el('span', 'cv', 'vs'), el('span', 'cquote', '“' + c.quoteB + '”'));
      card.append(pair);
      if (c.explanation) card.append(el('span', 'n', c.explanation));
      if (c.question) {
        const q = el('span', 'conflict-q');
        q.append(el('b', null, 'Ask: '), document.createTextNode(c.question));
        card.append(q);
      }
      // Manual fallback for replies the AI did not link to either side.
      const done = el('button', 'btn sm', 'Client resolved this');
      done.type = 'button';
      done.addEventListener('click', () => {
        state.conflicts = state.conflicts.filter((x) => x.id !== c.id);
        toast('Conflict marked resolved');
        refreshAfterChange(true);
      });
      box.append(card, done);
    });
  }

  function focusConflict(cid, scrollDoc) {
    document.querySelectorAll('#doc mark.focus').forEach((m) => m.classList.remove('focus'));
    document.querySelectorAll('button.item').forEach((b) => b.setAttribute('aria-pressed', 'false'));
    document.querySelectorAll('button.conflict-card').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.cid) === cid)));
    const marks = [...document.querySelectorAll('#doc mark')].filter((m) => (m.dataset.cids || '').split(',').filter(Boolean).map(Number).includes(cid));
    marks.forEach((m) => m.classList.add('focus'));
    const target = scrollDoc ? marks[0] : document.querySelector('button.conflict-card[data-cid="' + cid + '"]');
    if (target) target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
  }

  const CAT = { deliverable: 'Deliverable', feature: 'Feature', constraint: 'Constraint', date: 'Date', responsibility: 'Responsibility', vague_term: 'Vague wording', decision: 'Decision', context: 'Context' };
  function renderReview() {
    const box = $('#review');
    box.textContent = '';
    [['unclear', 'Needs clarification', 'Vague or conflicting wording. Nothing is Confirmed until the client chooses.'], ['missing', 'Missing decisions', 'Important choices the request never settles.'], ['confirmed', 'Confirmed', 'Clearly stated by the client (or explicitly confirmed by you).']].forEach(([status, title, desc]) => {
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
        if (traceable) {
          node.type = 'button';
          node.setAttribute('aria-pressed', 'false');
          node.dataset.id = it.id;
          node.addEventListener('click', () => focusItem(it.id, true));
        }
        node.append(el('i', 'ico ' + it.status, { confirmed: '✓', unclear: '!', missing: '?' }[it.status]));
        const body = el('span', 'bd');
        body.append(el('span', 'cat', CAT[it.category] || 'Detail'), el('span', 'lab', it.label));
        if (it.quote) body.append(el('span', 'q', '“' + it.quote + '”'));
        if (it.note) body.append(el('span', 'n', it.note));
        node.append(body);
        li.append(node);

        // Improvement 2: "Which did you mean?" options for unclear items.
        // Selecting chips adds them to the question sent to the client — nothing is Confirmed until the client chooses.
        if (it.status === 'unclear' && Array.isArray(it.options) && it.options.length) {
          const wrap = el('div', 'opt-wrap');
          wrap.append(el('p', 'opt-head', 'Which did you mean? (include as choices)'));
          const chips = el('div', 'opt-chips');
          if (!Array.isArray(it.pickedOptions)) it.pickedOptions = [];
          it.options.forEach((opt) => {
            const on = it.pickedOptions.includes(opt);
            const chip = el('button', 'opt-chip', opt);
            chip.type = 'button';
            chip.setAttribute('aria-pressed', String(on));
            chip.addEventListener('click', () => {
              const idx = it.pickedOptions.indexOf(opt);
              if (idx >= 0) it.pickedOptions.splice(idx, 1);
              else it.pickedOptions.push(opt);
              renderReview();
              renderPreview();
            });
            chips.append(chip);
          });
          wrap.append(chips);
          wrap.append(el('p', 'opt-note', it.pickedOptions.length
            ? 'Added to your client question preview. Remains Unclear until the client chooses.'
            : 'Pick 1 or more choices to offer in your question. Nothing is marked Confirmed automatically.'));
          if (it.pickedOptions.length === 1) {
            const confirmBtn = el('button', 'btn sm opt-confirm', 'Client chose “' + it.pickedOptions[0] + '” — mark Confirmed');
            confirmBtn.type = 'button';
            confirmBtn.addEventListener('click', () => {
              const chosen = it.pickedOptions[0];
              it.status = 'confirmed';
              it.label = it.label + ' — ' + chosen;
              it.note = 'Confirmed from “Which did you mean?” choice.';
              toast('Marked Confirmed — brief updated');
              refreshAfterChange(true);
            });
            wrap.append(confirmBtn);
          }
          li.append(wrap);
        }

        ul.append(li);
      });
      group.append(ul);
      box.append(group);
    });
  }

  function focusItem(id, scrollDoc) {
    document.querySelectorAll('#doc mark.focus').forEach((m) => m.classList.remove('focus'));
    document.querySelectorAll('button.conflict-card').forEach((b) => b.setAttribute('aria-pressed', 'false'));
    document.querySelectorAll('button.item').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.id) === id)));
    const marks = [...document.querySelectorAll('#doc mark')].filter((m) => (m.dataset.ids || '').split(',').filter(Boolean).map(Number).includes(id));
    marks.forEach((m) => m.classList.add('focus'));
    const target = scrollDoc ? marks[0] : document.querySelector('button.item[data-id="' + id + '"]');
    if (target) target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
  }

  // Draft brief: only confirmed details; everything else is To be confirmed.
  function briefSections() {
    const conf = state.items.filter((i) => i.status === 'confirmed');
    const said = (i) => ({ k: 'i' + i.id, t: i.label, q: i.quote ? ' — “' + i.quote + '”' : '' });
    const secs = [];
    const used = new Set();
    [['Deliverables', ['deliverable']], ['Features', ['feature']], ['Constraints', ['constraint']], ['Dates and deadline', ['date']], ['Responsibilities', ['responsibility']]].forEach(([t, cats]) => {
      const list = conf.filter((i) => cats.includes(i.category));
      list.forEach((i) => used.add(i.id));
      secs.push({ t, rows: list.length ? list.map(said) : [{ k: 'empty-' + t, t: 'To be confirmed', q: '', tbc: true }] });
    });
    const other = conf.filter((i) => !used.has(i.id));
    if (other.length) secs.push({ t: 'Other confirmed details', rows: other.map(said) });
    if (state.conflicts.length) {
      secs.push({
        t: 'Conflicts to resolve',
        rows: state.conflicts.map((c) => ({ k: 'c' + c.id, t: c.title, q: ': “' + c.quoteA + '” vs “' + c.quoteB + '”' + (c.question ? ' — Ask: ' + c.question : '') }))
      });
    }
    const unclear = state.items.filter((i) => i.status === 'unclear');
    if (unclear.length) secs.push({ t: 'Needs the client’s answer', rows: unclear.map((i) => ({ k: 'i' + i.id, t: i.label, q: ': “' + i.quote + '”' + (i.note ? ' (' + i.note + ')' : '') })) });
    const missing = state.items.filter((i) => i.status === 'missing');
    if (missing.length) secs.push({ t: 'Not yet decided', rows: missing.map((i) => ({ k: 'i' + i.id, t: i.label + ': To be confirmed', q: '', tbc: true })) });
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
        const edit = state.edits[r.k];
        const t = el('span', 't', edit ? edit.text : r.t); t.contentEditable = 'true'; t.spellcheck = false;
        t.addEventListener('input', () => {
          const prev = state.edits[r.k];
          state.edits[r.k] = { text: t.textContent, base: prev ? prev.base : r.t };
        });
        li.append(t);
        if (r.q) li.append(el('span', 'qt', r.q));
        if (edit && edit.base !== r.t) {
          li.append(staleNote(r.t,
            () => { delete state.edits[r.k]; renderBrief(); },
            () => { edit.base = r.t; renderBrief(); }));
        }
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
    const row = (i) => ({ key: 'i' + i.id, text: i.label });
    const c = state.items.filter((i) => i.status === 'confirmed');
    const lab = (cats) => c.filter((i) => cats.includes(i.category)).map(row);
    return { deliverables: lab(['deliverable', 'feature']), constraints: lab(['constraint', 'date', 'responsibility']), confirm: state.items.filter((i) => i.status !== 'confirmed').map(row) };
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
  // row is either a generated row { key, text } or a user-added row in state.custom.
  function addCheckRow(row, k) {
    const custom = !row.key;
    const saved = custom ? row : state.checks[row.key];
    if (!custom && saved && saved.removed) return null;
    const touch = () => custom ? row : (state.checks[row.key] = state.checks[row.key] || { done: false });
    const done = !!(saved && saved.done);
    const li = el('li', 'task' + (done ? ' done' : ''));
    const inp = el('textarea'); inp.rows = 1; inp.setAttribute('aria-label', 'Checklist item');
    inp.value = saved && saved.text != null ? saved.text : row.text;
    inp.addEventListener('input', () => {
      const r = touch();
      if (!custom && r.text == null) r.base = row.text;
      r.text = inp.value;
      autosize(inp);
    });
    const rm = el('button', 'icon-btn', '✕'); rm.type = 'button'; rm.setAttribute('aria-label', 'Remove item');
    rm.addEventListener('click', () => {
      if (custom) state.custom = state.custom.filter((x) => x !== row);
      else touch().removed = true;
      li.remove(); progress();
    });
    li.append(chkBox(done, 'Done', (e) => { touch().done = e.target.checked; li.classList.toggle('done', e.target.checked); progress(); }), inp, rm);
    if (!custom && saved && saved.text != null && saved.base !== row.text) {
      li.append(staleNote(row.text,
        () => { delete saved.text; renderChecklist(defaultChecklist()); },
        () => { saved.base = row.text; renderChecklist(defaultChecklist()); }));
    }
    $('#cl-' + k).append(li);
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
      (g[k] || []).concat(state.custom.filter((x) => x.group === k)).forEach((x) => addCheckRow(x, k));
    });
    progress();
  }

  function pickedChoiceLines() {
    return state.items
      .filter((i) => i.status === 'unclear' && Array.isArray(i.pickedOptions) && i.pickedOptions.length)
      .map((i) => 'For “' + (i.quote || i.label) + '”, which option fits best? ' + i.pickedOptions.join(' / '));
  }
  function qCount() {
    const all = [...document.querySelectorAll('#questions .qcard')];
    renderPreview();
    $('#q-count').textContent = all.length ? all.filter((l) => l.querySelector('input').checked).length + ' of ' + all.length + ' selected' : '';
  }
  function questionsList() {
    const base = state.questions
      .filter((q) => q.on)
      .map((q) => q.question.trim())
      .filter(Boolean);
    return base.concat(pickedChoiceLines());
  }
  function renderPreview() {
    const box = $('#preview'); box.textContent = '';
    const rows = questionsList();
    if (!rows.length) { box.append(el('p', null, 'Select at least one question to build your message.')); return; }
    box.append(el('p', null, 'Hi! A few questions before I start:'));
    const ol = el('ol'); rows.forEach((r) => ol.append(el('li', null, r))); box.append(ol);
  }
  function questionCard(q) {
    const li = el('li', 'qcard p-' + (q.custom ? 'custom' : q.priority) + (q.on ? '' : ' off'));
    const inp = el('textarea'); inp.rows = 1; inp.value = q.question;
    inp.setAttribute('aria-label', q.custom ? 'Your own question' : 'Question');
    if (q.custom) inp.placeholder = 'Type your own question';
    inp.addEventListener('input', () => { q.question = inp.value; autosize(inp); renderPreview(); });
    const body = el('div', 'qbody');
    body.append(el('span', q.custom ? 'pri' : 'pri ' + q.priority, q.custom ? 'Your question' : q.priority), inp);
    li.append(chkBox(q.on, 'Include this question', (e) => { q.on = e.target.checked; li.classList.toggle('off', !q.on); qCount(); }), body);
    if (q.custom) {
      const rm = el('button', 'icon-btn', '✕'); rm.type = 'button'; rm.setAttribute('aria-label', 'Remove question');
      rm.addEventListener('click', () => { state.questions = state.questions.filter((x) => x !== q); li.remove(); qCount(); });
      li.append(rm);
    }
    return li;
  }
  function addQuestion() {
    const ul = $('#questions');
    const empty = ul.querySelector('.empty'); if (empty) empty.remove();
    const q = { question: '', on: true, custom: true };
    state.questions.push(q);
    const li = questionCard(q);
    const inp = li.querySelector('textarea');
    ul.append(li); autosize(inp); inp.focus(); qCount();
  }
  function renderQuestions() {
    const ul = $('#questions');
    ul.textContent = '';
    if (!state.questions.length) { ul.append(el('li', 'empty', 'No questions were suggested for this request.')); qCount(); return; }
    state.questions.filter((q) => !q.answered).forEach((q) => ul.append(questionCard(q)));
    qCount();
  }

  // Improvement 3: Reply and scope-change check (Step 6).
  async function checkReply() {
    const reply = $('#reply-input').value.replace(/\r\n?/g, '\n').trim();
    if (reply.length < 5) { setReplyStatus('Paste a client reply or later message first.', 'error'); return; }
    setReplyBusy(true);
    try {
      const r = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'reply',
          questions: state.questions.map((q) => q.question),
          request: state.text,
          items: state.items.map((it) => ({ id: it.id, status: it.status, category: it.category, label: it.label, quote: it.quote })),
          reply
        })
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || 'Could not check the reply. Try again.');
      state.replyText = data.replyText || reply;
      state.replyChanges = (data.changes || []).map((ch, i) => Object.assign({ cid: i, decision: 'pending', answers: (state.questions[ch.answersQuestion] || {}).question || '' }, ch));
      state.replyDropped = data.dropped || 0;
      renderReplyResults();
      setReplyStatus('');
    } catch (e) {
      const msg = e instanceof TypeError ? 'Could not reach the server. Check your connection and try again.' : e.message;
      setReplyStatus(msg, 'error', checkReply);
    } finally {
      setReplyBusy(false);
    }
  }

  function renderReplyDoc() {
    const box = $('#reply-doc');
    box.textContent = '';
    const text = state.replyText;
    const cuts = new Set([0, text.length]);
    state.replyChanges.forEach((ch) => { if (ch.range) { cuts.add(ch.range[0]); cuts.add(ch.range[1]); } });
    const pts = [...cuts].sort((a, b) => a - b);
    for (let k = 0; k < pts.length - 1; k++) {
      const s = pts[k], e = pts[k + 1];
      if (s === e) continue;
      const matched = state.replyChanges.filter((ch) => isInRange(ch.range, s, e));
      const chunk = text.slice(s, e);
      if (!matched.length) { box.append(document.createTextNode(chunk)); continue; }
      const type = matched.some((c) => c.type === 'changed') ? 'changed' : matched.some((c) => c.type === 'added') ? 'added' : 'answered';
      const m = el('mark', 'm-reply-' + type, chunk);
      m.dataset.rids = matched.map((c) => c.cid).join(',');
      m.addEventListener('click', () => focusReplyChange(matched[0].cid));
      box.append(m);
    }
  }

  function focusReplyChange(cid) {
    document.querySelectorAll('#reply-doc mark.focus').forEach((m) => m.classList.remove('focus'));
    const marks = [...document.querySelectorAll('#reply-doc mark')].filter((m) => (m.dataset.rids || '').split(',').filter(Boolean).map(Number).includes(cid));
    marks.forEach((m) => m.classList.add('focus'));
    if (marks[0]) marks[0].scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
  }

  // A conflict is settled when an approved reply updates a point on either side of it.
  function resolveConflictsFor(item) {
    const r = item.range;
    if (!r) return;
    const overlaps = (x) => x && r[0] < x[1] && x[0] < r[1];
    state.conflicts = state.conflicts.filter((c) => !overlaps(c.rangeA) && !overlaps(c.rangeB));
  }

  function applyReplyChange(ch) {
    if (ch.decision === 'approved') return;
    ch.decision = 'approved';
    const answered = ch.answers && state.questions.find((q) => !q.answered && q.question === ch.answers);
    if (answered) { answered.answered = true; answered.on = false; renderQuestions(); }
    const existing = ch.targetId != null ? byId(ch.targetId) : null;
    const updates = existing && (ch.type === 'answered' || ch.type === 'changed');
    state.history.push({ at: new Date().toISOString(), type: ch.type, before: updates ? existing.label : '', after: ch.label, quote: ch.quote, reply: state.replyText });
    if (updates) {
      resolveConflictsFor(existing);
      existing.status = 'confirmed';
      existing.category = ch.category || existing.category;
      existing.label = ch.label;
      existing.quote = ch.quote;
      existing.range = null;
      existing.note = (ch.type === 'changed' ? 'Updated from client reply: ' : 'Answered in client reply: ') + (ch.explanation || '');
      existing.options = [];
      existing.pickedOptions = [];
    } else {
      state.items.push({
        id: nextItemId++,
        label: ch.label,
        status: 'confirmed',
        category: ch.category || 'feature',
        quote: ch.quote,
        range: null,
        note: (ch.type === 'added' ? 'Added in client reply. ' : 'Confirmed from client reply. ') + (ch.explanation || ''),
        options: [],
        pickedOptions: []
      });
    }
    toast('Approved — brief & checklist updated');
    refreshAfterChange(true);
    renderReplyResults();
  }

  function renderReplyResults() {
    const wrap = $('#reply-results');
    wrap.hidden = false;
    renderReplyDoc();
    const list = $('#reply-list');
    list.textContent = '';
    const count = (t) => state.replyChanges.filter((c) => c.type === t).length;
    const pending = state.replyChanges.filter((c) => c.decision === 'pending').length;
    $('#reply-summary').textContent = state.replyChanges.length
      ? count('answered') + ' answered · ' + count('changed') + ' changed · ' + count('added') + ' newly added · ' + pending + ' awaiting approval'
      : 'No verifiable answers, changes, or additions were found in this reply.';
    $('#reply-approve-all').hidden = pending === 0;
    $('#reply-dropped').textContent = state.replyDropped ? state.replyDropped + ' AI change(s) removed because their quote was not found in the reply.' : '';
    const LABEL = { answered: 'Answered', changed: 'Changed', added: 'Newly added' };
    state.replyChanges.forEach((ch) => {
      const card = el('article', 'change-card');
      card.dataset.type = ch.type;
      card.dataset.decision = ch.decision;
      const top = el('div', 'change-top');
      top.append(el('span', 'ctype ' + ch.type, LABEL[ch.type] || ch.type), el('span', 'cat', CAT[ch.category] || 'Detail'));
      if (ch.decision !== 'pending') top.append(el('span', 'cstate', ch.decision === 'approved' ? 'Approved ✓' : 'Ignored'));
      card.append(top, el('strong', null, ch.label));
      if (ch.before) card.append(el('p', 'change-before', 'Previously: ' + ch.before));
      const qBtn = el('button', 'change-quote', '“' + ch.quote + '”');
      qBtn.type = 'button';
      qBtn.addEventListener('click', () => focusReplyChange(ch.cid));
      card.append(qBtn);
      if (ch.explanation) card.append(el('span', 'n', ch.explanation));
      const actions = el('div', 'change-actions');
      if (ch.decision === 'pending') {
        const approve = el('button', 'btn sm approve', 'Approve & update brief');
        approve.type = 'button';
        approve.addEventListener('click', () => applyReplyChange(ch));
        const ignore = el('button', 'btn sm quiet', 'Ignore');
        ignore.type = 'button';
        ignore.addEventListener('click', () => { ch.decision = 'ignored'; updateSummaryMeters(state.dropped); renderReplyResults(); });
        actions.append(approve, ignore);
      } else if (ch.decision === 'ignored') {
        const undo = el('button', 'btn sm', 'Restore for review');
        undo.type = 'button';
        undo.addEventListener('click', () => { ch.decision = 'pending'; updateSummaryMeters(state.dropped); renderReplyResults(); });
        actions.append(undo);
      }
      if (actions.childNodes.length) card.append(actions);
      list.append(card);
    });
    updateSummaryMeters(state.dropped);
  }

  function autosize(t) { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 6) + 'px'; }
  function autosizeVisible() { document.querySelectorAll('[role=tabpanel]:not([hidden]) textarea').forEach(autosize); }

  const G = {
    request: [1, 'Paste the client’s request, then choose Review request.'],
    loading: [2, 'Analysing the request. This usually takes a few seconds.'],
    review: [3, () => {
      const n = state.items.filter((i) => i.status !== 'confirmed').length;
      const cf = state.conflicts.length;
      return (cf ? cf + ' conflict' + (cf > 1 ? 's' : '') + ' caught. ' : '') + (n ? n + ' point' + (n > 1 ? 's' : '') + ' need the client’s answer. ' : 'Everything is confirmed. ') + 'Next: continue to the brief.';
    }],
    brief: [4, 'Edit any line, then copy or export. Next: prepare the client questions.'],
    questions: [5, 'Copy the message to send to your client. When they reply, open Step 6.'],
    reply: [6, 'Paste a later client message to review answered, changed, or added items before approving.']
  };
  function updateGuide(v, t) {
    const [n, x] = G[v === 'results' ? t : v];
    $('#g-step').textContent = 'Step ' + n + ' of 6';
    $('#g-text').textContent = typeof x === 'function' ? x() : x;
    document.querySelectorAll('#guide .gbar i').forEach((b, i) => b.classList.toggle('on', i < n));
  }
  function setRail(v, t) {
    updateGuide(v, t);
    const has = state.items.length > 0 || state.conflicts.length > 0;
    const st = (id, s) => { $(id).dataset.state = s; $(id).setAttribute('aria-selected', String(s === 'current')); };
    st('#s-request', v === 'request' ? 'current' : has || v === 'loading' ? 'done' : 'todo');
    st('#s-analysis', v === 'loading' ? 'current' : has ? 'done' : 'todo');
    ['review', 'brief', 'questions', 'reply'].forEach((k) => {
      $('#t-' + k).disabled = !has;
      st('#t-' + k, v === 'results' && t === k ? 'current' : has ? 'ready' : 'locked');
    });
  }
  function go(v) {
    view = v;
    $('#v-request').hidden = v !== 'request';
    $('#v-loading').hidden = v !== 'loading';
    $('#results').hidden = v !== 'results';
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

  const TABS = ['review', 'brief', 'questions', 'reply'];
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
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(autosizeVisible);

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

  function resetAll() {
    $('#request').value = '';
    updateCount();
    state.text = '';
    state.items = [];
    state.conflicts = [];
    state.questions = [];
    state.dropped = 0;
    state.replyText = '';
    state.replyChanges = [];
    state.replyDropped = 0;
    clearEdits();
    clearMeta();
    state.history = [];
    state.projectId = null;
    $('#c-review').textContent = '';
    $('#c-questions').textContent = '';
    $('#c-reply').textContent = '';
    $('#reply-input').value = '';
    updateReplyCount();
    $('#reply-results').hidden = true;
    setReplyStatus('');
    $('#meter').hidden = true;
    go('request');
    setStatus('');
    $('#request').focus();
  }

  $('#go').addEventListener('click', analyze);
  $('#example').addEventListener('click', () => { $('#request').value = EXAMPLE; updateCount(); setStatus(''); $('#request').focus(); });
  $('#clear').addEventListener('click', resetAll);
  $('#request').addEventListener('input', updateCount);
  $('#request').addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') analyze(); });
  function updateCount() { $('#count').textContent = $('#request').value.length + ' / 4000'; }
  function updateReplyCount() { $('#reply-count').textContent = $('#reply-input').value.length + ' / 4000'; }

  $('#reply-go').addEventListener('click', checkReply);
  $('#reply-example').addEventListener('click', () => { $('#reply-input').value = SAMPLE_REPLY; updateReplyCount(); setReplyStatus(''); $('#reply-input').focus(); });
  $('#reply-clear').addEventListener('click', () => {
    $('#reply-input').value = '';
    updateReplyCount();
    state.replyText = '';
    state.replyChanges = [];
    state.replyDropped = 0;
    $('#reply-results').hidden = true;
    setReplyStatus('');
    updateSummaryMeters(state.dropped);
    $('#reply-input').focus();
  });
  $('#reply-input').addEventListener('input', updateReplyCount);
  $('#reply-approve-all').addEventListener('click', () => {
    const pending = state.replyChanges.filter((ch) => ch.decision === 'pending');
    pending.forEach((ch) => applyReplyChange(ch));
  });

  $('#copy-brief').addEventListener('click', (e) => copyText(exportBrief(false), e.currentTarget));
  $('#rebuild').addEventListener('click', () => {
    if (window.confirm('Replace your edits with a fresh brief built from the review?')) {
      clearEdits();
      renderBrief();
      renderChecklist(defaultChecklist());
      toast('Brief rebuilt from the review');
    }
  });
  $('#add-check').addEventListener('click', () => {
    const row = { id: nextCustomId++, group: 'deliverables', text: '', done: false };
    state.custom.push(row);
    addCheckRow(row, row.group).focus();
  });
  Object.keys(META).forEach((k) => $(META[k]).addEventListener('input', () => { state.meta[k] = $(META[k]).textContent; }));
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
  $('#add-q').addEventListener('click', addQuestion);
  $('#tg-quotes').addEventListener('change', (e) => $('#brief').classList.toggle('hq', !e.target.checked));
  $('#dl-md').addEventListener('click', () => {
    const name = ($('#doc-title').textContent.trim() || 'project-brief').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project-brief';
    const a = el('a'); a.href = URL.createObjectURL(new Blob([exportBrief(true)], { type: 'text/markdown' })); a.download = name + '.md';
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Brief downloaded');
  });
  $('#print').addEventListener('click', () => window.print());
  $('#again').addEventListener('click', resetAll);
  $('#new').addEventListener('click', resetAll);
  $('#s-request').addEventListener('click', () => go('request'));
  $('#to-brief').addEventListener('click', () => showTab('brief'));
  $('#to-q').addEventListener('click', () => showTab('questions'));
  $('#to-reply').addEventListener('click', () => showTab('reply'));
  $('#reply-to-review').addEventListener('click', () => showTab('review'));
  $('#reply-to-brief').addEventListener('click', () => showTab('brief'));
  // Used by projects.js to save and reopen work.
  window.BriefReady = {
    state, toast, questionsList,
    snapshot: () => JSON.parse(JSON.stringify(Object.assign({}, state, { nextItemId, nextCustomId }))),
    reset: resetAll,
    open(data) {
      resetAll();
      const d = JSON.parse(JSON.stringify(data));
      nextItemId = d.nextItemId; nextCustomId = d.nextCustomId;
      delete d.nextItemId; delete d.nextCustomId;
      Object.assign(state, d);
      $('#request').value = state.text; updateCount();
      Object.keys(META).forEach((k) => { $(META[k]).textContent = state.meta[k]; });
      renderAll(state.dropped, false);
      if (state.replyChanges.length) renderReplyResults();
      go('results'); showTab('review');
    }
  };
  setRail('request', 'review');
  updateCount();
  updateReplyCount();
})();
