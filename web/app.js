/* Banglish Keyboard — web playground.
 * Behaves like the real keyboard will: you type Latin letters, and when you press
 * space (or punctuation / Enter) the word — and the sentence so far — turns into Bangla.
 */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const engine = BanglishEngine.create(window.BANGLISH_DATA);

  // ── persistence (per-browser conveniences; everything still works without it)
  const store = {
    get(k, d) { try { const v = localStorage.getItem('bk.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('bk.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };
  const settings = Object.assign(
    { mode: 'auto', smart: true, formal: false, dari: true, digits: true, avroCase: false, tab: 'inspect' },
    store.get('settings', {}),
  );
  engine.setUserDict(store.get('user', {}));
  const save = () => store.set('settings', settings);
  const saveUser = () => store.set('user', engine.getUserDict());

  function applyEngineOptions() {
    Object.assign(engine.options, {
      mode: settings.mode === 'off' ? 'auto' : settings.mode,
      smart: settings.smart, formal: settings.formal, digits: settings.digits, avroCase: settings.avroCase,
    });
  }
  applyEngineOptions();

  // ── editor state
  const ed = $('#ed');
  const bar = $('#bar');
  const preview = $('#preview');
  const TRIGGERS = new Set([' ', '.', ',', '?', '!', ';', ':', ')', '"', ']', '}']);
  const WORD_RE = /[A-Za-z0-9][A-Za-z0-9'’^]*$/;
  const BN_RE = /[ঀ-৿]/;

  let busy = false;      // true while we edit the textarea ourselves
  let run = null;        // the sentence being typed: {start, words:[{text, override}], rendered, closed, final}
  let cands = [];        // suggestions for the word being typed
  let candIdx = 0;       // 0 = let the engine decide
  let focus = null;      // index in run.words whose alternatives are shown after commit

  const isOn = () => settings.mode !== 'off';

  function composing() {
    if (ed.selectionStart !== ed.selectionEnd) return null;
    const end = ed.selectionStart;
    const before = ed.value.slice(Math.max(0, end - 60), end);
    const m = before.match(WORD_RE);
    if (!m) return null;
    return { text: m[0], start: end - m[0].length, end };
  }

  function runValid() {
    return run && ed.value.slice(run.start, run.start + run.rendered.length) === run.rendered;
  }

  function replaceRange(start, end, text) {
    ed.focus();
    ed.setSelectionRange(start, end);
    busy = true;
    let ok = false;
    try { ok = document.execCommand('insertText', false, text); } catch (e) { ok = false; }
    busy = false;
    if (!ok || ed.value.slice(start, start + text.length) !== text) {
      ed.setRangeText(text, start, end, 'end');
    }
  }
  const insertAtCaret = (text) => replaceRange(ed.selectionStart, ed.selectionEnd, text);

  function renderRun(final, end) {
    const res = engine.translate(run.words, { final });
    replaceRange(run.start, end == null ? run.start + run.rendered.length : end, res.text);
    run.rendered = res.text;
    run.chunks = res.chunks;
    run.final = final;
  }

  /** Called on space / punctuation / Enter (trigger) or Esc (trigger = null, keep English). */
  function commit(trigger, opts) {
    opts = opts || {};
    const comp = composing();
    const sentenceEnd = trigger != null && trigger !== ' ';
    if (comp) {
      let override;
      if (opts.override != null) override = opts.override;
      else if (opts.keepEnglish) override = comp.text;
      else if (candIdx > 0 && cands[candIdx]) override = cands[candIdx].text;
      const continuing = run && !run.closed && runValid() &&
        comp.start === run.start + run.rendered.length + 1 && ed.value[comp.start - 1] === ' ';
      if (!continuing) {
        finishRun();
        run = { start: comp.start, words: [], rendered: '', closed: false };
      }
      run.words.push(override != null ? { text: comp.text, override } : { text: comp.text });
      renderRun(sentenceEnd, comp.end);
      focus = run.words.length - 1;
    } else if (sentenceEnd) {
      finishRun(); // turn any half-typed helper words ("will", "to") into Bangla
    }
    if (trigger != null) {
      let ch = trigger;
      const caret = ed.selectionStart;
      // "ভাত খাই ." → "ভাত খাই।" — drop the auto space before punctuation
      if (sentenceEnd && !comp &&ed.value[caret - 1] === ' ' && BN_RE.test(ed.value[caret - 2] || '')) {
        replaceRange(caret - 1, caret, '');
      }
      if (ch === '.' && settings.dari && BN_RE.test(ed.value[ed.selectionStart - 1] || '')) ch = '।';
      insertAtCaret(ch);
      if (sentenceEnd && run) run.closed = true;
    }
    cands = []; candIdx = 0;
    refresh();
  }

  function finishRun() {
    if (run && !run.closed && !run.final && runValid()) {
      const caret = ed.selectionStart;
      const before = run.rendered.length;
      renderRun(true);
      const delta = run.rendered.length - before;
      const pos = caret >= run.start + before ? caret + delta : caret;
      ed.setSelectionRange(pos, pos);
    }
  }

  /** Re-render the run after changing one word's choice. */
  function setOverride(idx, text) {
    if (!runValid()) return;
    const caret = ed.selectionStart;
    const before = run.rendered.length;
    if (text == null) delete run.words[idx].override; else run.words[idx].override = text;
    renderRun(run.final || run.closed);
    const delta = run.rendered.length - before;
    const pos = caret >= run.start + before ? caret + delta : caret;
    ed.setSelectionRange(pos, pos);
    ed.focus();
    refresh();
  }

  // ── UI rendering
  const KIND_LABEL = { smart: 'auto', english: 'EN', banglish: 'Banglish', phonetic: 'phonetic', user: 'yours', raw: 'keep' };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function chipHTML(c, i, sel) {
    return `<button class="chip${sel ? ' sel' : ''}" data-i="${i}" title="${esc(KIND_LABEL[c.kind] || c.kind)}"><span class="t">${esc(c.text)}</span><span class="k k-${c.kind}">${KIND_LABEL[c.kind] || c.kind}</span></button>`;
  }

  /** What the word currently being typed would become inside the sentence. */
  function contextual(word) {
    const words = (run && !run.closed && runValid() && composingContinues()) ? run.words.concat([{ text: word }]) : [{ text: word }];
    const res = engine.translate(words, { final: false });
    const last = words.length - 1;
    const own = res.chunks.filter((c) => c.src && c.src.includes(last));
    return { sentence: res.text, word: own.map((c) => c.text).filter(Boolean).join(' ') };
  }
  function composingContinues() {
    const comp = composing();
    return comp && run && comp.start === run.start + run.rendered.length + 1;
  }

  function refresh() {
    if (!isOn()) {
      bar.innerHTML = '<span class="label">Bangla is <b>off</b> — you are typing plain English. Press <kbd>Ctrl</kbd>+<kbd>.</kbd> to turn it back on.</span>';
      preview.innerHTML = '';
      renderInspect(null);
      return;
    }
    const comp = composing();
    if (comp) {
      const ctx = contextual(comp.text);
      const list = engine.candidates(comp.text);
      cands = [{ text: ctx.word || list[0].text, kind: 'smart' }].concat(list.filter((c) => c.text !== (ctx.word || list[0].text)));
      if (candIdx >= cands.length) candIdx = 0;
      bar.innerHTML = cands.slice(0, 9).map((c, i) => chipHTML(c, i, i === candIdx)).join('');
      bar.querySelectorAll('.chip').forEach((b) => b.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const i = +b.dataset.i;
        commit(' ', { override: i === 0 ? undefined : cands[i].text });
      }));
      preview.innerHTML = `<span class="bn-line">${esc(ctx.sentence)}</span><span>preview</span>`;
      renderInspect(comp.text);
      return;
    }
    // not typing a word: show the sentence's words, and alternatives for the focused one
    if (run && runValid()) {
      if (focus == null || focus >= run.words.length) focus = run.words.length - 1;
      const wd = run.words[focus];
      const list = engine.candidates(wd.text);
      const current = wd.override;
      let html = `<span class="label">Change <b>${esc(wd.text)}</b></span>`;
      html += chipHTML({ text: 'auto', kind: 'smart' }, -1, current == null);
      html += list.slice(0, 8).map((c, i) => chipHTML(c, i, current === c.text)).join('');
      if (current != null && current !== wd.text) html += `<button class="pin" id="pin">★ Always use ${esc(current)}</button>`;
      bar.innerHTML = html;
      bar.querySelectorAll('.chip').forEach((b) => b.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const i = +b.dataset.i;
        setOverride(focus, i < 0 ? null : list[i].text);
      }));
      const pin = $('#pin');
      if (pin) pin.addEventListener('mousedown', (e) => {
        e.preventDefault();
        engine.addUserWord(wd.text, current); saveUser(); renderUserList(); toast(`Saved: ${wd.text} → ${current}`);
        refresh();
      });
      preview.innerHTML = run.words.map((w, i) =>
        `<button class="src${i === focus ? ' on' : ''}${w.override != null ? ' ov' : ''}" data-i="${i}">${esc(w.text)}</button>`).join('');
      preview.querySelectorAll('.src').forEach((b) => b.addEventListener('mousedown', (e) => {
        e.preventDefault(); focus = +b.dataset.i; refresh();
      }));
      renderInspect(wd.text);
      return;
    }
    bar.innerHTML = '<span class="label">Suggestions appear here while you type.</span>';
    preview.innerHTML = '';
    renderInspect(null);
  }

  // ── inspector
  function renderInspect(word) {
    const box = $('#inspect');
    if (!word) {
      box.innerHTML = '<p class="empty">Type a word to see how the engine reads it: dictionary meanings, verb forms, Banglish and phonetic spellings.</p>';
      return;
    }
    const lw = word.toLowerCase();
    const groups = [];
    const user = engine.user.get(lw);
    if (user) groups.push(['Your word', [user]]);
    const e = engine.enEntry(lw);
    if (e) groups.push([`English (${[...e.pos].join(', ')})`, e.bn]);
    const b = engine.bl.get(lw);
    if (b) groups.push(['Banglish', b.bn]);
    groups.push(['Phonetic', engine.phoneticVariants(word)]);
    let html = `<div class="ins-word">Reading <b>${esc(word)}</b></div>`;
    for (const [h, items] of groups) html += `<div class="ins-group"><h3>${esc(h)}</h3><div class="ins-list">${items.map((x) => `<span>${esc(x)}</span>`).join('')}</div></div>`;
    const v = engine.verbs.index.get(lw);
    if (v) {
      const vb = v.verb;
      const row = (name, arr) => `<tr><th>${name}</th><td>${arr.join(' · ')}</td></tr>`;
      html += `<div class="ins-group"><h3>Verb “${esc(v.base)}” (${esc(v.form)}) · আমি · তুমি · আপনি · সে</h3><table class="conj">` +
        row('present', vb.pres) + row('past', vb.past) + row('future', vb.fut) + row('-ing', vb.prog) + row('have done', vb.perf) +
        row('to …', [vb.inf]) + row('noun', [vb.noun]) + '</table></div>';
    }
    box.innerHTML = html;
  }

  // ── events
  ed.addEventListener('beforeinput', (e) => {
    if (busy || !isOn() || e.isComposing) return;
    if (e.inputType === 'insertText' && e.data && e.data.length === 1 && TRIGGERS.has(e.data)) {
      e.preventDefault();
      commit(e.data);
    } else if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') {
      // Enter while a word is being typed accepts the suggestion (+ space), like a phone keyboard.
      // Enter with no word in progress makes a new line.
      e.preventDefault();
      commit(composing() ? ' ' : '\n');
    }
  });
  ed.addEventListener('input', () => { if (!busy) { candIdx = 0; refresh(); } });
  ['click', 'keyup', 'focus'].forEach((t) => ed.addEventListener(t, (e) => {
    if (t === 'keyup' && ['Tab', 'Shift', 'Escape'].includes(e.key)) return;
    refresh();
  }));
  ed.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === '.') { e.preventDefault(); setMode(isOn() ? 'off' : 'auto'); return; }
    if (!isOn()) return;
    const comp = composing();
    if (e.key === 'Tab' && comp && cands.length) {
      e.preventDefault();
      candIdx = (candIdx + (e.shiftKey ? cands.length - 1 : 1)) % Math.min(cands.length, 9);
      bar.querySelectorAll('.chip').forEach((b, i) => b.classList.toggle('sel', i === candIdx));
      return;
    }
    if (e.key === 'Escape' && comp) { e.preventDefault(); commit(null, { keepEnglish: true }); }
  });

  // ── mode + options
  function setMode(m) {
    settings.mode = m; save(); applyEngineOptions();
    $$('.modes button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === m)));
    document.body.classList.toggle('off', m === 'off');
    if (run) run.closed = true;
    refresh(); renderConvert();
  }
  $$('.modes button').forEach((b) => b.addEventListener('click', () => { setMode(b.dataset.mode); ed.focus(); }));
  const opts = { smart: '#opt-smart', formal: '#opt-formal', dari: '#opt-dari', digits: '#opt-digits', avroCase: '#opt-avro' };
  Object.entries(opts).forEach(([k, sel]) => {
    const el = $(sel);
    el.checked = !!settings[k];
    el.addEventListener('change', () => {
      settings[k] = el.checked; save(); applyEngineOptions();
      if (run && runValid() && k !== 'dari') renderRun(run.final || run.closed);
      refresh(); renderConvert();
    });
  });
  $('#btn-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(ed.value); toast('Copied'); } catch (e) { ed.select(); document.execCommand('copy'); toast('Copied'); }
  });
  $('#btn-clear').addEventListener('click', () => { ed.value = ''; run = null; focus = null; ed.focus(); refresh(); });

  // ── tabs
  function setTab(t) {
    settings.tab = t; save();
    $$('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
    $$('.panel').forEach((p) => { p.hidden = p.dataset.panel !== t; });
  }
  $$('.tabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));

  // ── teach
  function renderUserList() {
    const ul = $('#user-list');
    const entries = Object.entries(engine.getUserDict());
    ul.innerHTML = entries.length
      ? entries.map(([k, v]) => `<li><span>${esc(k)}</span><span class="bn">${esc(v)}</span><button data-k="${esc(k)}" aria-label="Remove ${esc(k)}">×</button></li>`).join('')
      : '<li class="empty">No words yet.</li>';
    ul.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      engine.removeUserWord(b.dataset.k); saveUser(); renderUserList(); refresh(); renderConvert();
    }));
  }
  $('#teach-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const s = $('#teach-src').value.trim(), b = $('#teach-bn').value.trim();
    if (!s || !b) return;
    engine.addUserWord(s, b); saveUser(); renderUserList(); renderConvert();
    $('#teach-src').value = ''; $('#teach-bn').value = ''; $('#teach-src').focus();
    toast(`Saved: ${s} → ${b}`);
  });
  $('#btn-export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(engine.getUserDict(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'banglish-my-words.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#file-import').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const obj = JSON.parse(await f.text());
      Object.entries(obj).forEach(([k, v]) => typeof v === 'string' && engine.addUserWord(k, v));
      saveUser(); renderUserList(); renderConvert(); toast('Imported');
    } catch (err) { toast('That file is not valid JSON'); }
    e.target.value = '';
  });

  // ── convert tab
  const SAMPLES = [
    'I eat rice', 'I love you', 'How are you?', 'I am going to school.', 'I want to eat rice',
    'Can you help me?', 'What is your name?', "I don't have money", 'We will play football tomorrow.',
    'Where do you live?', 'ami tomake bhalobashi', 'tumi kemon acho?', 'My mother is cooking rice.',
  ];
  function renderConvert() {
    const src = $('#conv-in').value;
    $('#conv-out').textContent = src.trim() && isOn() ? engine.convertText(src, { dari: settings.dari }) : '';
  }
  $('#conv-in').addEventListener('input', renderConvert);
  $('#samples').innerHTML = SAMPLES.map((s) => `<button>${esc(s)}</button>`).join('');
  $('#samples').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    $('#conv-in').value = b.textContent; renderConvert();
  }));

  // ── misc
  let toastTimer;
  function toast(msg) {
    let t = $('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 1600);
  }
  const s = engine.stats();
  $('#stats').textContent = `Engine v${BanglishEngine.version} · ${s.english} English words · ${s.verbs} verbs (${s.verbForms} forms) · ${s.phrases} phrases · ${s.banglish} Banglish words`;

  setMode(settings.mode);
  setTab(settings.tab);
  renderUserList();
  ed.focus();
  window.__bk = { engine, get run() { return run; } }; // handy in the console
})();
