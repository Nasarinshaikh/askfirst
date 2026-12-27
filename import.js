// Screenshot, PDF and text file import. Extracted text lands in the box for correction.
(() => {
  'use strict';
  const MAX_FILE = 3 * 1024 * 1024;

  function attach(boxSel, statusSel) {
    const box = document.querySelector(boxSel);
    const status = document.querySelector(statusSel);
    const bar = box.parentElement.querySelector('.composer-bar');
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = '.txt,.md,.png,.jpg,.jpeg,.webp,.pdf';
    file.hidden = true;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn';
    button.textContent = 'Import file';
    button.addEventListener('click', () => file.click());
    bar.insertBefore(button, bar.querySelector('.btn.primary'));
    bar.append(file);

    const say = (msg, error) => { status.textContent = msg; status.classList.toggle('error', !!error); };
    const base64 = (f) => new Promise((ok, fail) => {
      const r = new FileReader();
      r.onload = () => ok(r.result.split(',')[1]);
      r.onerror = () => fail(new Error('That file could not be opened.'));
      r.readAsDataURL(f);
    });

    async function read(f) {
      if (/\.(txt|md)$/i.test(f.name)) return { text: await f.text() };
      if (f.size > MAX_FILE) throw new Error('That file is over 3 MB. Use a smaller one.');
      const r = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mimeType: f.type, data: await base64(f) })
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(out.error || 'The file could not be read. Try again.');
      return out;
    }

    file.addEventListener('change', async () => {
      const f = file.files[0];
      file.value = '';
      if (!f) return;
      const before = box.value;
      button.disabled = true;
      say('Reading ' + f.name + '…');
      try {
        const out = await read(f);
        const text = out.text.replace(/\r\n?/g, '\n').trim();
        if (!text) throw new Error('That file is empty.');
        if (box.value !== before) throw new Error('You edited the box while the file was loading, so nothing was replaced. Import again.');
        if (before.trim() && !window.confirm('Replace the text in the box with the text from this file?')) return say('');
        box.value = text;
        box.dispatchEvent(new Event('input', { bubbles: true }));
        box.focus();
        say(out.cut ? 'Only part of the file was read. Check it against the original.'
          : text.length > 4000 ? 'Shorten this to 4,000 characters before checking it.'
          : 'Check the text against your file and fix any mistakes, then continue.', out.cut || text.length > 4000);
      } catch (e) {
        say(e.message, true);
      } finally {
        button.disabled = false;
      }
    });
  }

  attach('#request', '#status');
  attach('#reply-input', '#reply-status');
})();
