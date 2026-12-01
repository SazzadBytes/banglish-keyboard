/*!
 * Banglish Keyboard Engine
 *
 * Turns what you type in Latin letters into Bangla, three ways:
 *   1. English → Bangla  ("I eat rice"  → "আমি ভাত খাই")  dictionary + light grammar rules
 *   2. Banglish → Bangla ("ami valo achi" → "আমি ভালো আছি") common-spelling dictionary
 *   3. Phonetic          (anything else, letter by letter, Avro-style)
 *
 * Pure JavaScript with no dependencies, so the same file runs in the browser, in Node,
 * and inside native keyboards (Android via a JS runtime, or as the reference for a port).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BanglishEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ───────────────────────── Bangla string helpers ─────────────────────────
  const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
  const KARS = 'ািীুূৃেৈোৌ';
  const IND_VOWELS = 'অআইঈউঊঋএঐওঔ';

  const toBnDigits = (s) => s.replace(/[0-9]/g, (d) => BN_DIGITS[+d]);
  const lastChar = (t) => t.charAt(t.length - 1);
  const endsWithVowel = (t) => KARS.includes(lastChar(t)) || IND_VOWELS.includes(lastChar(t));

  /** রহিম → রহিমের, বাবা → বাবার */
  function possessive(t) {
    if (!t) return t;
    if (lastChar(t) === 'ং') return t + 'য়ের';
    return endsWithVowel(t) ? t + 'র' : t + 'ের';
  }
  /** ঘর → ঘরে, ঢাকা → ঢাকায়, বাড়ি → বাড়িতে */
  function locative(t) {
    if (!t) return t;
    const c = lastChar(t);
    if (c === 'া') return t + 'য়';
    if (c === 'ং') return t + 'য়ে';
    if (endsWithVowel(t)) return t + 'তে';
    return t + 'ে';
  }
  const objective = (t) => (t ? t + 'কে' : t);

  // ───────────────────────── data parsing ─────────────────────────
  function lines(text) {
    return String(text || '')
      .split(/\r?\n/)
      .map((l) => l.replace(/#.*$/, '').trim())
      .filter(Boolean);
  }
  const splitList = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);

  /** "a, b = x, y" lines, optional [section] headers → Map(word → {pos:Set, bn:[]}) */
  function parseWordList(text, defaultPos) {
    const map = new Map();
    let pos = defaultPos || 'misc';
    for (const line of lines(text)) {
      const sec = line.match(/^\[(\w+)\]$/);
      if (sec) { pos = sec[1]; continue; }
      const eq = line.indexOf('=');
      if (eq < 0) continue;
      const keys = splitList(line.slice(0, eq).toLowerCase());
      const bn = splitList(line.slice(eq + 1));
      for (const k of keys) {
        const e = map.get(k) || { pos: new Set(), bn: [] };
        e.pos.add(pos);
        for (const b of bn) if (!e.bn.includes(b)) e.bn.push(b);
        map.set(k, e);
      }
    }
    return map;
  }

  function parsePhrases(text) {
    const map = new Map();
    let maxLen = 0;
    for (const line of lines(text)) {
      const eq = line.indexOf('=');
      if (eq < 0) continue;
      const key = line.slice(0, eq).toLowerCase().trim().split(/\s+/).join(' ');
      let val = line.slice(eq + 1).trim();
      let type = 'np';
      if (/\s@v$/.test(val)) { type = 'verb'; val = val.replace(/\s@v$/, '').trim(); }
      map.set(key, { text: val, type });
      maxLen = Math.max(maxLen, key.split(' ').length);
    }
    return { map, maxLen };
  }

  // English inflections for regular verbs
  function sForm(b) {
    if (/(s|x|z|ch|sh|o)$/.test(b)) return [b + 'es'];
    if (/[^aeiou]y$/.test(b)) return [b.slice(0, -1) + 'ies'];
    return [b + 's'];
  }
  function edForms(b) {
    if (/e$/.test(b)) return [b + 'd'];
    if (/[^aeiou]y$/.test(b)) return [b.slice(0, -1) + 'ied'];
    const out = [b + 'ed'];
    if (/[^aeiou][aeiou][bdgklmnprt]$/.test(b)) out.push(b + b.slice(-1) + 'ed');
    return out;
  }
  function ingForms(b) {
    if (/ie$/.test(b)) return [b.slice(0, -2) + 'ying'];
    if (/[^e]e$/.test(b) && b.length > 2) return [b.slice(0, -1) + 'ing'];
    const out = [b + 'ing'];
    if (/[^aeiou][aeiou][bdgklmnprt]$/.test(b)) out.push(b + b.slice(-1) + 'ing');
    return out;
  }

  /** Build the conjugation table for one verb. Persons: 0 আমি, 1 তুমি, 2 আপনি, 3 সে */
  function conjC(H, L, P) {
    P = P || H;
    return {
      pres: [H + 'ি', L + 'ো', L + 'েন', L + 'ে'],
      past: [H + 'লাম', H + 'লে', H + 'লেন', H + 'ল'],
      fut: [H + 'ব', H + 'বে', H + 'বেন', H + 'বে'],
      prog: [H + 'ছি', H + 'ছ', H + 'ছেন', H + 'ছে'],
      perf: [P + 'েছি', P + 'েছ', P + 'েছেন', P + 'েছে'],
      inf: H + 'তে',
      noun: L + 'া',
    };
  }
  function conjA(S, P) {
    return {
      pres: [S + 'ই', S + 'ও', S + 'ন', S + 'য়'],
      past: [S + 'লাম', S + 'লে', S + 'লেন', S + 'ল'],
      fut: [S + 'ব', S + 'বে', S + 'বেন', S + 'বে'],
      prog: [S + 'চ্ছি', S + 'চ্ছ', S + 'চ্ছেন', S + 'চ্ছে'],
      perf: [P + 'ছি', P + 'ছ', P + 'ছেন', P + 'ছে'],
      inf: S + 'তে',
      noun: S + 'নো',
    };
  }
  function prefixed(prefix, v) {
    const p = (x) => prefix + ' ' + x;
    return {
      pres: v.pres.map(p), past: v.past.map(p), fut: v.fut.map(p),
      prog: v.prog.map(p), perf: v.perf.map(p), inf: p(v.inf), noun: p(v.noun),
    };
  }

  function parseVerbs(text) {
    const byBase = new Map();   // english base → conjugation
    const index = new Map();    // any english form → {verb, form, base}
    for (const line of lines(text)) {
      const m = line.match(/^([CAX+])\s+(.+?)\s*=\s*(.+)$/);
      if (!m) continue;
      const [, kind, engPart, bnPart] = m;
      const eng = splitList(engPart.toLowerCase());
      const base = eng[0];
      let v;
      if (kind === 'C') { const s = splitList(bnPart); v = conjC(s[0], s[1] || s[0], s[2]); }
      else if (kind === 'A') { const s = splitList(bnPart); v = conjA(s[0], s[1]); }
      else if (kind === 'X') {
        const t = bnPart.split('/').map((x) => x.trim());
        v = {
          pres: splitList(t[0]), past: splitList(t[1]), fut: splitList(t[2]),
          prog: splitList(t[3]), perf: splitList(t[4]), inf: t[5], noun: t[6],
        };
      } else {
        const mm = bnPart.match(/^(.*?)\s*@(\S+)$/);
        if (!mm || !byBase.has(mm[2].toLowerCase())) continue;
        v = prefixed(mm[1].trim(), byBase.get(mm[2].toLowerCase()));
      }
      v.base = base;
      if (byBase.has(base)) continue; // first definition wins
      byBase.set(base, v);
      const past = eng[1] ? [eng[1]] : edForms(base);
      const pp = eng[2] ? [eng[2]] : eng[1] ? [eng[1]] : past;
      const add = (form, kind2) => { if (!index.has(form)) index.set(form, { verb: v, form: kind2, base }); };
      add(base, 'base');
      sForm(base).forEach((f) => add(f, 's'));
      past.forEach((f) => add(f, 'past'));
      pp.forEach((f) => add(f, 'pp'));
      ingForms(base).forEach((f) => add(f, 'ing'));
    }
    return { byBase, index };
  }

  // ───────────────────────── phonetic (Avro-style) ─────────────────────────
  // [independent vowel, vowel sign]
  const V_LOWER = {
    rri: ['ঋ', 'ৃ'], aa: ['আ', 'া'], ee: ['ঈ', 'ী'], oo: ['উ', 'ু'],
    a: ['আ', 'া'], i: ['ই', 'ি'], u: ['উ', 'ু'], e: ['এ', 'ে'], o: ['অ', ''],
  };
  const V_UPPER = { // only used with "Avro case rules" on
    OI: ['ঐ', 'ৈ'], OU: ['ঔ', 'ৌ'], A: ['আ', 'া'], I: ['ঈ', 'ী'], U: ['ঊ', 'ূ'], E: ['এ', 'ে'], O: ['ও', 'ো'],
  };
  const C_LOWER = {
    kh: 'খ', k: 'ক', gh: 'ঘ', g: 'গ', chh: 'ছ', ch: 'চ', c: 'চ', jh: 'ঝ', j: 'জ',
    th: 'থ', t: 'ত', dh: 'ধ', d: 'দ', n: 'ন', ph: 'ফ', f: 'ফ', p: 'প', bh: 'ভ', v: 'ভ', b: 'ব', m: 'ম',
    z: 'য', r: 'র', l: 'ল', sh: 'শ', s: 'স', h: 'হ', q: 'ক', x: 'ক্স',
  };
  const C_UPPER = {
    T: 'ট', Th: 'ঠ', D: 'ড', Dh: 'ঢ', N: 'ণ', R: 'ড়', Rh: 'ঢ়', S: 'শ', Sh: 'ষ', Z: 'য', J: 'জ', Ng: 'ঙ', NG: 'ঞ',
  };
  // Consonant clusters joined with হসন্ত. "basic" are near-always right in Banglish.
  const CONJ_BASIC = {
    kkh: 'ক্ষ', ksh: 'ক্ষ', kk: 'ক্ক', kt: 'ক্ত', kl: 'ক্ল', gg: 'জ্ঞ', gl: 'গ্ল',
    cch: 'চ্ছ', cc: 'চ্চ', jj: 'জ্জ', tt: 'ত্ত', tth: 'ত্থ', tm: 'ত্ম', dd: 'দ্দ', ddh: 'দ্ধ', dbh: 'দ্ভ',
    nd: 'ন্দ', ndh: 'ন্ধ', nn: 'ন্ন', nth: 'ন্থ', nk: 'ঙ্ক', ngk: 'ঙ্ক', ngg: 'ঙ্গ', nch: 'ঞ্চ', nj: 'ঞ্জ',
    pp: 'প্প', pt: 'প্ত', pl: 'প্ল', bb: 'ব্ব', bd: 'ব্দ', bl: 'ব্ল', mm: 'ম্ম', mp: 'ম্প', mb: 'ম্ব', mbh: 'ম্ভ',
    ll: 'ল্ল', ss: 'স্স', sk: 'স্ক', sp: 'স্প', sth: 'স্থ', sl: 'স্ল', sm: 'স্ম', sn: 'স্ন',
    sht: 'ষ্ট', shth: 'ষ্ঠ', shn: 'ষ্ণ',
  };
  // Extra clusters only tried as an alternative (they clash with verb endings like jante/aste).
  const CONJ_EXT = { nt: 'ন্ত', st: 'স্ত', lp: 'ল্প', lk: 'ল্ক' };
  const R_PHALA_AFTER = new Set(['k', 'kh', 'g', 'gh', 'p', 'ph', 'f', 'b', 'bh', 'v', 't', 'th', 'd', 'dh', 'sh', 's']);
  const isLatinVowel = (ch) => /[aeiouAEIOU]/.test(ch || '');

  function phonetic(input, opt) {
    opt = Object.assign({ o: 'smart', ch: 'c', conj: 'basic', avroCase: false, digits: true }, opt);
    const word = opt.avroCase ? input : input.toLowerCase();
    const V = opt.avroCase ? Object.assign({}, V_LOWER, V_UPPER) : V_LOWER;
    const C = Object.assign({}, C_LOWER, opt.avroCase ? C_UPPER : {}, CONJ_BASIC, opt.conj === 'ext' ? CONJ_EXT : {});
    if (opt.ch === 'chh') { C.ch = 'ছ'; }
    let out = '';
    let prev = 'start'; // start | C | V
    let prevKey = '';
    let i = 0;
    const n = word.length;
    while (i < n) {
      const ch = word[i];
      if (/[0-9]/.test(ch)) { out += opt.digits ? BN_DIGITS[+ch] : ch; prev = 'start'; i++; continue; }
      if (ch === '^') { out += 'ঁ'; i++; continue; }
      // "ng": ঙ before a vowel, ং otherwise (unless part of ngg/ngk)
      if (word.startsWith('ng', i) && !word.startsWith('ngg', i) && !word.startsWith('ngk', i)) {
        if (isLatinVowel(word[i + 2])) { out += 'ঙ'; prev = 'C'; } else { out += 'ং'; prev = 'V'; }
        prevKey = 'ng'; i += 2; continue;
      }
      // longest match
      let key = null, kind = null;
      for (let L = 4; L >= 1; L--) {
        const s = word.substr(i, L);
        if (s.length < L) continue;
        if (V[s]) { key = s; kind = 'V'; break; }
        if (C[s]) { key = s; kind = 'C'; break; }
      }
      if (!key) {
        if (ch === 'y' || ch === 'Y') {
          if (prev === 'C') { out += '্য'; } else { out += 'য়'; prev = 'C'; }
          prevKey = 'y'; i++; continue;
        }
        if (ch === 'w' || ch === 'W') {
          if (prev === 'C') { out += '্ব'; prevKey = 'w'; i++; continue; }
          out += 'ও'; prev = 'V'; prevKey = 'w'; i++; continue;
        }
        out += ch; prev = 'start'; prevKey = ''; i++; continue;
      }
      const atEnd = i + key.length >= n;
      if (kind === 'V') {
        const [ind, kar] = V[key];
        if (key === 'o' || key === 'O') {
          if (prev === 'C') {
            if (key === 'O' || opt.o === 'kar' || (opt.o === 'smart' && atEnd)) out += 'ো';
          } else if (prev === 'V') out += 'ও';
          else out += (opt.o === 'kar' ? 'ও' : 'অ');
        } else if (prev === 'C') out += kar;
        else out += ind;
        prev = 'V';
      } else {
        // r-phala: kr, pr, tr, br … before a vowel
        if (key === 'r' && prev === 'C' && R_PHALA_AFTER.has(prevKey) && isLatinVowel(word[i + 1])) {
          out += '্র';
        } else {
          out += C[key];
        }
        prev = 'C';
      }
      prevKey = key;
      i += key.length;
    }
    return out;
  }

  function phoneticVariants(word, base) {
    const combos = [
      {},
      { ch: 'chh' },
      { o: 'kar' },
      { conj: 'ext' },
      { o: 'none' },
      { o: 'kar', ch: 'chh' },
    ];
    const seen = new Set();
    const out = [];
    for (const c of combos) {
      const r = phonetic(word, Object.assign({}, base, c));
      if (!seen.has(r)) { seen.add(r); out.push(r); }
    }
    return out;
  }

  // ───────────────────────── grammar tables ─────────────────────────
  const PRON = {
    i: ['i', 'nom'], me: ['i', 'obj'], my: ['i', 'poss'], mine: ['i', 'poss'],
    we: ['we', 'nom'], us: ['we', 'obj'], our: ['we', 'poss'], ours: ['we', 'poss'],
    you: ['you', 'nom'], your: ['you', 'poss'], yours: ['you', 'poss'],
    he: ['he', 'nom'], him: ['he', 'obj'], his: ['he', 'poss'],
    she: ['he', 'nom'], her: ['he', 'her'], hers: ['he', 'poss'],
    it: ['it', 'nom'], its: ['it', 'poss'],
    they: ['they', 'nom'], them: ['they', 'obj'], their: ['they', 'poss'], theirs: ['they', 'poss'],
    this: ['this', 'nom'], that: ['that', 'nom'], these: ['these', 'nom'], those: ['those', 'nom'],
  };
  const PRON_FORMS = {
    i: { p: 0, nom: 'আমি', obj: 'আমাকে', poss: 'আমার', animate: true },
    we: { p: 0, nom: 'আমরা', obj: 'আমাদেরকে', poss: 'আমাদের', animate: true },
    you: { p: 1, nom: 'তুমি', obj: 'তোমাকে', poss: 'তোমার', animate: true },
    youFormal: { p: 2, nom: 'আপনি', obj: 'আপনাকে', poss: 'আপনার', animate: true },
    he: { p: 3, nom: 'সে', obj: 'তাকে', poss: 'তার', animate: true },
    it: { p: 3, nom: 'এটা', obj: 'এটা', poss: 'এর' },
    they: { p: 3, nom: 'তারা', obj: 'তাদেরকে', poss: 'তাদের', animate: true },
    this: { p: 3, nom: 'এটা', obj: 'এটা', poss: 'এটার', det: 'এই' },
    that: { p: 3, nom: 'ওটা', obj: 'ওটা', poss: 'ওটার', det: 'ওই' },
    these: { p: 3, nom: 'এগুলো', obj: 'এগুলো', poss: 'এগুলোর', det: 'এই' },
    those: { p: 3, nom: 'ওগুলো', obj: 'ওগুলো', poss: 'ওগুলোর', det: 'ওই' },
  };
  const COP = {
    presNeg: ['নই', 'নও', 'নন', 'নয়'],
    exist: ['আছি', 'আছো', 'আছেন', 'আছে'],
    past: ['ছিলাম', 'ছিলে', 'ছিলেন', 'ছিল'],
  };
  const PARA = {
    pres: ['পারি', 'পারো', 'পারেন', 'পারে'],
    past: ['পারলাম', 'পারলে', 'পারলেন', 'পারল'],
    pastNeg: ['পারিনি', 'পারোনি', 'পারেননি', 'পারেনি'],
  };
  const PAST_SUFFIX = ['িলাম', 'িলে', 'িলেন', 'িল'];
  const BE = { am: 'pres', is: 'pres', are: 'pres', was: 'past', were: 'past' };
  const HAVE = { have: 'pres', has: 'pres', had: 'past' };
  const DO = { do: 'pres', does: 'pres', did: 'past' };
  const MODALS = new Set(['will', 'shall', 'would', 'can', 'could', 'should', 'must', 'may', 'might']);
  const NEED = { need: 'pres', needs: 'pres', needed: 'past' };
  const EXIST_WORDS = new Set(['fine', 'well', 'ok', 'okay', 'alright', 'good', 'here', 'there', 'home']);
  const DETS = new Set(['the', 'a', 'an']);
  // kind: loc (ঘরে) · to · poss (X-এর + word) · plain (X + word) · of
  const PREPS = {
    in: ['loc', ''], at: ['loc', ''], on: ['loc', ''], by: ['loc', ''], to: ['to', ''],
    into: ['poss', 'ভিতরে'], inside: ['poss', 'ভিতরে'], outside: ['poss', 'বাইরে'],
    from: ['plain', 'থেকে'], since: ['plain', 'থেকে'], with: ['poss', 'সাথে'], for: ['poss', 'জন্য'],
    about: ['poss', 'সম্পর্কে'], of: ['of', ''], near: ['poss', 'কাছে'], under: ['poss', 'নিচে'],
    below: ['poss', 'নিচে'], over: ['poss', 'উপরে'], above: ['poss', 'উপরে'], behind: ['poss', 'পিছনে'],
    between: ['poss', 'মধ্যে'], among: ['poss', 'মধ্যে'], without: ['plain', 'ছাড়া'],
    until: ['plain', 'পর্যন্ত'], till: ['plain', 'পর্যন্ত'], through: ['plain', 'দিয়ে'],
    during: ['poss', 'সময়'], against: ['poss', 'বিরুদ্ধে'], around: ['poss', 'চারপাশে'],
    after: ['poss', 'পরে'], before: ['poss', 'আগে'], than: ['poss', 'চেয়ে'],
  };
  const TIME_WORDS = new Set(['today', 'tomorrow', 'yesterday', 'tonight', 'now', 'always', 'sometimes', 'often', 'usually',
    'soon', 'later', 'already', 'still', 'everyday', 'day', 'week', 'month', 'year', 'morning', 'night', 'evening', 'afternoon',
    'saturday', 'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'time', 'early']);
  const LOC_PREPS =new Set(['in', 'at', 'on', 'near', 'under', 'over', 'above', 'below', 'behind', 'inside', 'outside', 'between', 'among', 'around', 'by']);
  const PREP_MULTI = { 'in front of': ['poss', 'সামনে'], 'next to': ['poss', 'পাশে'], 'because of': ['poss', 'কারণে'], 'instead of': ['poss', 'বদলে'] };
  const WH = { what: 'কী', who: 'কে', whom: 'কাকে', whose: 'কার', where: 'কোথায়', when: 'কখন', why: 'কেন', how: 'কীভাবে', which: 'কোনটি' };
  const WH_MULTI = { 'how much': 'কত', 'how many': 'কতগুলো', 'what time': 'কয়টা', 'which one': 'কোনটা', 'how old': 'কত বয়সী' };
  const BOUNDARY_CONJ = { but: 'কিন্তু', because: 'কারণ', if: 'যদি', although: 'যদিও', though: 'যদিও', unless: 'যদি না', so: 'তাই', when: 'যখন', while: 'যখন', then: 'তারপর' };
  const CONTRACTIONS = {
    "i'm": ['i', 'am'], im: ['i', 'am'], "you're": ['you', 'are'], youre: ['you', 'are'], "we're": ['we', 'are'], "they're": ['they', 'are'],
    "he's": ['he', 'is'], "she's": ['she', 'is'], "it's": ['it', 'is'], "that's": ['that', 'is'], thats: ['that', 'is'],
    "what's": ['what', 'is'], whats: ['what', 'is'], "where's": ['where', 'is'], "who's": ['who', 'is'], "how's": ['how', 'is'],
    "there's": ['there', 'is'], "here's": ['here', 'is'],
    "i've": ['i', 'have'], ive: ['i', 'have'], "you've": ['you', 'have'], "we've": ['we', 'have'], "they've": ['they', 'have'],
    "i'll": ['i', 'will'], "you'll": ['you', 'will'], "he'll": ['he', 'will'], "she'll": ['she', 'will'], "it'll": ['it', 'will'],
    "we'll": ['we', 'will'], "they'll": ['they', 'will'],
    "i'd": ['i', 'would'], "you'd": ['you', 'would'], "he'd": ['he', 'would'], "she'd": ['she', 'would'], "we'd": ['we', 'would'], "they'd": ['they', 'would'],
    "don't": ['do', 'not'], dont: ['do', 'not'], "doesn't": ['does', 'not'], doesnt: ['does', 'not'], "didn't": ['did', 'not'], didnt: ['did', 'not'],
    "isn't": ['is', 'not'], isnt: ['is', 'not'], "aren't": ['are', 'not'], arent: ['are', 'not'], "wasn't": ['was', 'not'], wasnt: ['was', 'not'],
    "weren't": ['were', 'not'], "haven't": ['have', 'not'], havent: ['have', 'not'], "hasn't": ['has', 'not'], "hadn't": ['had', 'not'],
    "won't": ['will', 'not'], wont: ['will', 'not'], "wouldn't": ['would', 'not'], "can't": ['can', 'not'], cant: ['can', 'not'],
    cannot: ['can', 'not'], "couldn't": ['could', 'not'], couldnt: ['could', 'not'], "shouldn't": ['should', 'not'], "mustn't": ['must', 'not'],
    "let's": ['let', 'us'],
  };

  const DEFAULTS = {
    mode: 'auto',        // auto | english | banglish
    smart: true,         // grammar rules (verb conjugation, Bangla word order)
    formal: false,       // you → আপনি
    avroCase: false,     // case-sensitive phonetic (T=ট, D=ড, O=ো …)
    digits: true,        // 123 → ১২৩
  };

  // ───────────────────────── Engine ─────────────────────────
  class Engine {
    constructor(data, options) {
      this.options = Object.assign({}, DEFAULTS, options);
      this.user = new Map();
      this.load(data || {});
    }

    load(data) {
      this.en = parseWordList(data.en, 'misc');
      this.bl = parseWordList(data.banglish, 'banglish');
      this.phr = parsePhrases(data.phrases);
      this.verbs = parseVerbs(data.verbs);
    }

    stats() {
      return {
        english: this.en.size,
        verbs: this.verbs.byBase.size,
        verbForms: this.verbs.index.size,
        phrases: this.phr.map.size,
        banglish: this.bl.size,
        user: this.user.size,
      };
    }

    // user dictionary ------------------------------------------------------
    setUserDict(obj) { this.user = new Map(Object.entries(obj || {}).map(([k, v]) => [k.toLowerCase(), v])); }
    getUserDict() { return Object.fromEntries(this.user); }
    addUserWord(src, bn) { if (src && bn) this.user.set(src.toLowerCase().trim(), bn.trim()); }
    removeUserWord(src) { this.user.delete(String(src).toLowerCase()); }

    // phonetic ------------------------------------------------------------
    phonetic(word, opt) { return phonetic(word, Object.assign({ avroCase: this.options.avroCase, digits: this.options.digits }, opt)); }
    phoneticVariants(word) { return phoneticVariants(word, { avroCase: this.options.avroCase, digits: this.options.digits }); }

    // single words ----------------------------------------------------------
    /** English dictionary entry, trying simple plural / -ly endings. */
    enEntry(w) {
      if (this.en.has(w)) return this.en.get(w);
      const tries = [];
      if (/ies$/.test(w)) tries.push(w.slice(0, -3) + 'y');
      if (/es$/.test(w)) tries.push(w.slice(0, -2));
      if (/s$/.test(w)) tries.push(w.slice(0, -1));
      for (const t of tries) if (t.length > 1 && this.en.has(t)) return this.en.get(t);
      if (/ly$/.test(w) && this.en.has(w.slice(0, -2))) {
        const e = this.en.get(w.slice(0, -2));
        return { pos: new Set(['adv']), bn: e.bn.map((b) => b + 'ভাবে') };
      }
      return null;
    }

    /** Best non-English reading of a token: Banglish dictionary, then phonetic. */
    fallback(raw) {
      const w = raw.toLowerCase();
      if (/^[0-9]+$/.test(w)) return this.options.digits ? toBnDigits(w) : w;
      const b = this.bl.get(w);
      if (b) return b.bn[0];
      return this.phonetic(raw);
    }

    /** Is this token something we translate as English? */
    isEnglish(w) {
      if (this.options.mode === 'banglish') return false;
      return !!(PRON[w] || BE[w] || HAVE[w] || DO[w] || MODALS.has(w) || NEED[w] || w === 'not' || w === 'be' ||
        CONTRACTIONS[w] || this.en.has(w) || this.verbs.index.has(w) || this.enEntry(w));
    }

    /**
     * All suggestions for one typed word, best first.
     * Each item: {text, kind} where kind is user | english | banglish | phonetic | raw
     */
    candidates(raw) {
      const w = raw.toLowerCase().replace(/’/g, "'");
      const out = [];
      const add = (text, kind) => { if (text && !out.some((c) => c.text === text)) out.push({ text, kind }); };
      if (this.user.has(w)) add(this.user.get(w), 'user');
      if (this.options.mode !== 'banglish') {
        if (this.isEnglish(w)) add(this.translate([{ text: raw }], { final: true }).text, 'english');
        const e = this.enEntry(w);
        if (e) e.bn.forEach((b) => add(b, 'english'));
        const v = this.verbs.index.get(w);
        if (v) {
          const vb = v.verb;
          const forms = v.form === 'past' ? vb.past : v.form === 'ing' ? vb.prog : v.form === 'pp' ? vb.perf : vb.pres;
          forms.forEach((f) => add(f, 'english'));
          add(vb.noun, 'english');
        }
      }
      if (this.options.mode !== 'english') {
        const b = this.bl.get(w);
        if (b) b.bn.forEach((x) => add(x, 'banglish'));
        this.phoneticVariants(raw).forEach((p) => add(p, 'phonetic'));
      }
      add(raw, 'raw');
      return out;
    }

    // sentences -------------------------------------------------------------
    /**
     * Translate a run of typed words (one sentence or clause).
     * @param {Array<{text:string, override?:string}|string>} words
     * @param {{final?:boolean}} opts  final=false while the user is still typing:
     *        trailing helper words (will, to, the …) stay in English until the next word arrives.
     * @returns {{text:string, chunks:Array}}
     */
    translate(words, opts) {
      opts = Object.assign({ final: true }, opts);
      const o = this.options;
      const items = words.map((x) => (typeof x === 'string' ? { text: x } : x));

      // 1. tokens (contractions expanded, overrides/user words fixed)
      const T = [];
      items.forEach((it, src) => {
        const raw = String(it.text || '').replace(/’/g, "'");
        if (it.override != null) {
          const lw0 = raw.toLowerCase();
          const verbish = o.smart && this.verbs.index.has(lw0) && !this.en.has(lw0);
          T.push({ fixed: it.override, src, raw, verbish });
          return;
        }
        const lw = raw.toLowerCase();
        if (this.user.has(lw)) { T.push({ fixed: this.user.get(lw), src, raw }); return; }
        if (o.mode === 'english' && !this.isEnglishOrNum(lw)) { T.push({ fixed: raw, src, raw }); return; }
        if (o.mode === 'banglish' || (!this.isEnglish(lw) && !/'s$/.test(lw))) {
          T.push({ fixed: this.fallback(raw), src, raw, banglish: true });
          return;
        }
        if (CONTRACTIONS[lw]) { CONTRACTIONS[lw].forEach((w) => T.push({ w, src, raw })); return; }
        if (/'s$/.test(lw) && !this.isEnglish(lw)) {
          const stem = raw.slice(0, -2);
          const sw = stem.toLowerCase();
          const base = this.isEnglish(sw) ? (this.enEntry(sw) || { bn: [this.fallback(stem)] }).bn[0] : this.fallback(stem);
          T.push({ fixed: possessive(base), src, raw });
          return;
        }
        T.push({ w: lw.replace(/'/g, ''), src, raw });
      });

      if (!o.smart) return this.wordByWord(T, opts);

      const n = T.length;
      const word = (j) => (j >= 0 && j < n && T[j].w ? T[j].w : null);
      const verbAt = (j) => { const w = word(j); return w ? this.verbs.index.get(w) || null : null; };
      const isBase = (j) => { const v = verbAt(j); return v && (v.form === 'base' || v.form === 's'); };
      const pos = (w) => { const e = w && this.enEntry(w); return e ? e.pos : new Set(); };
      const isFunc = (w) => !!(w && (BE[w] || HAVE[w] || DO[w] || MODALS.has(w) || PREPS[w] || DETS.has(w) || BOUNDARY_CONJ[w] || w === 'and' || w === 'or' || w === 'not' || w === 'to'));
      const nounish = (j) => {
        if (j >= n) return false;
        if (!T[j].w) return true; // Banglish / fixed words count as nouns
        const w = T[j].w;
        if (isFunc(w) || PRON[w] || WH[w]) return false;
        if (verbAt(j) && !pos(w).size) return false;
        return true;
      };
      const raws = (a, b) => { const out = []; for (let k = a; k < b && k < n; k++) if (!out.includes(T[k].raw)) out.push(T[k].raw); return out.join(' '); };
      const srcs = (a, b) => { const s = []; for (let k = a; k < b && k < n; k++) if (!s.includes(T[k].src)) s.push(T[k].src); return s; };

      const chunks = [];
      let st;
      const newClause = (inherit) => {
        st = {
          start: chunks.length, subj: null, subjPron: null, person: inherit ? inherit.person : null,
          inherited: !!inherit, hasVerb: false, np: false, animate: inherit ? inherit.animate : false,
          negNext: false, tail: [],
        };
      };
      newClause();
      const push = (t, text, a, b, extra) => {
        const c = Object.assign({ t, text, src: srcs(a, b) }, extra);
        for (let k = a; k < b && k < n; k++) if (T[k].w && TIME_WORDS.has(T[k].w)) c.time = true;
        if (c.time && (t === 'np' || t === 'adv')) { chunks.push(c); return c; }
        chunks.push(c);
        if (t === 'verb') st.hasVerb = true;
        if (t === 'np' && !st.hasVerb) {
          st.np = true;
          if (!st.subj) { if (st.subjCand) st.subjCand.isSubj = false; st.subjCand = c; c.isSubj = true; }
        }
        return c;
      };
      const pendingRaw = (a, b) => push('raw', raws(a, b), a, b);
      const clauseEmpty = () => chunks.slice(st.start).every((c) => c.t === 'adv' || c.t === 'raw' || c.text === '');
      const personNow = () => {
        if (st.person != null) return st.person;
        if (st.np || st.subjCand) return 3;
        return null; // imperative
      };
      const pIdx = (p) => (p == null ? (o.formal ? 2 : 1) : p);
      const pronForms = (base) => (base === 'you' && o.formal ? PRON_FORMS.youFormal : PRON_FORMS[base]);
      const setSubjectForm = (form) => {
        if (st.subj && st.subjPron) st.subj.text = st.subjPron[form];
        else if (st.subjCand) st.subjCand.text = form === 'poss' ? possessive(st.subjCand.text) : objective(st.subjCand.text);
      };
      const takeNeg = () => { const x = st.negNext; st.negNext = false; return x; };

      const conjugate = (v, ctx) => {
        const p = pIdx(ctx.p);
        let neg = ctx.neg || takeNeg();
        switch (ctx.tense) {
          case 'past': return neg ? v.pres[p] + 'নি' : v.past[p];
          case 'perf': return neg ? v.pres[p] + 'নি' : v.perf[p];
          case 'fut': return v.fut[p] + (neg ? ' না' : '');
          case 'prog': return v.prog[p] + (neg ? ' না' : '');
          case 'pastprog': return v.prog[0].replace(/ি$/, '') + PAST_SUFFIX[p] + (neg ? ' না' : '');
          case 'pastperf': return v.perf[0].replace(/ি$/, '') + PAST_SUFFIX[p] + (neg ? ' না' : '');
          default:
            if (ctx.imperative) return neg ? v.fut[p] + ' না' : v.pres[p];
            return v.pres[p] + (neg ? ' না' : '');
        }
      };
      /** verb at j, plus "verb to verb" (want to go → যেতে চাই). Returns [text, nextIndex] */
      const verbPhrase = (j, ctx) => {
        const v = verbAt(j).verb;
        if (word(j + 1) === 'to' && isBase(j + 2)) {
          const v2 = verbAt(j + 2).verb;
          if (v.base === 'go' && ctx.tense === 'prog') return [conjugate(v2, Object.assign({}, ctx, { tense: 'fut' })), j + 3];
          return [v2.inf + ' ' + conjugate(v, ctx), j + 3];
        }
        if (word(j + 1) === 'to' && word(j + 2) === 'be') {
          return [this.verbs.byBase.get('become').inf + ' ' + conjugate(v, ctx), j + 3];
        }
        if (word(j + 1) === 'to' && j + 2 >= n && !opts.final) return [conjugate(v, ctx) + ' to', j + 2];
        return [conjugate(v, ctx), j + 1];
      };

      // possession / need / obligation after have-type words. Returns next index.
      const haveLike = (kind, j, tense, neg, a) => {
        while (word(j) === 'no' || word(j) === 'any' || word(j) === 'not') { if (word(j) !== 'any') neg = true; j++; }
        const p = personNow();
        if (word(j) === 'to' && isBase(j + 1)) {
          setSubjectForm('obj');
          const v = verbAt(j + 1).verb;
          const aux = tense === 'past' ? 'হয়েছিল' : 'হবে';
          push('verb', v.inf + ' ' + aux + (neg ? ' না' : ''), a, j + 2);
          return j + 2;
        }
        if (kind === 'have' && verbAt(j) && (verbAt(j).form === 'pp' || verbAt(j).form === 'past')) {
          const [txt, nx] = verbPhrase(j, { p, neg, tense: tense === 'past' ? 'pastperf' : 'perf' });
          push('verb', txt, a, nx);
          return nx;
        }
        setSubjectForm('poss');
        let txt;
        if (kind === 'need') txt = tense === 'past' ? (neg ? 'দরকার ছিল না' : 'দরকার ছিল') : (neg ? 'দরকার নেই' : 'দরকার');
        else if (tense === 'fut') txt = neg ? 'থাকবে না' : 'থাকবে';
        else if (tense === 'past') txt = neg ? 'ছিল না' : 'ছিল';
        else txt = neg ? 'নেই' : 'আছে';
        push('verb', txt, a, j);
        return j;
      };

      /** auxiliary verb (be/do/have/modal) whose main verb starts at j. Returns next index. */
      const aux = (w, j, a, ctx) => {
        let neg = !!ctx.neg;
        if (word(j) === 'not') { neg = true; j++; }
        if (word(j) === 'never') { neg = true; push('adv', 'কখনো', j, j + 1); j++; }
        const p = personNow();
        const end = j >= n;

        if (BE[w]) {
          const tense = BE[w];
          const v = verbAt(j);
          if (v && v.form === 'ing') {
            const [txt, nx] = verbPhrase(j, { p, neg, tense: tense === 'pres' ? 'prog' : 'pastprog' });
            push('verb', txt, a, nx);
            return nx;
          }
          if (tense === 'past') {
            push('verb', COP.past[pIdx(p)] + (neg ? ' না' : ''), a, j);
            return j;
          }
          if (word(j) === 'a' || word(j) === 'an') j++; // I am a student → আমি ছাত্র
          const nx = word(j);
          const isLoc = !!(nx && LOC_PREPS.has(nx)) ||!!(nx && EXIST_WORDS.has(nx) && (st.animate || nx === 'here' || nx === 'there' || nx === 'home'));
          if (neg) push('verb', isLoc && LOC_PREPS.has(nx) ? 'নেই' : COP.presNeg[pIdx(p)], a, j);
          else if (isLoc && !ctx.wh) push('verb', COP.exist[pIdx(p)], a, j);
          else push('verb', '', a, j);
          return j;
        }
        if (DO[w]) {
          const tense = DO[w];
          if (HAVE[word(j)] || NEED[word(j)]) return haveLike(HAVE[word(j)] ? 'have' : 'need', j + 1, tense, neg, a);
          if (verbAt(j)) {
            let t = 'pres';
            if (tense === 'past') t = ctx.question && !ctx.wh ? 'perf' : 'past';
            const imperative = p == null && !ctx.question;
            const [txt, nx] = verbPhrase(j, { p, neg, tense: t, imperative });
            push('verb', txt, a, nx);
            return nx;
          }
          if (end && !opts.final) { pendingRaw(a, j); return j; }
          const v = this.verbs.byBase.get('do');
          push('verb', conjugate(v, { p, neg, tense: tense === 'past' ? 'past' : 'pres' }), a, j);
          return j;
        }
        if (HAVE[w]) return haveLike('have', j, HAVE[w], neg, a);
        if (MODALS.has(w)) {
          if (word(j) === 'have' || word(j) === 'has') return haveLike('have', j + 1, 'fut', neg, a);
          const isBe = word(j) === 'be';
          if (!verbAt(j) && !isBe) {
            if (end && !opts.final) { pendingRaw(a, j); return j; }
            push('verb', (this.enEntry(w) || { bn: [''] }).bn[0], a, j);
            return j;
          }
          const become = this.verbs.byBase.get('become');
          if ((w === 'would') && word(j) === 'like') { // would like (to) = চাই
            const want = this.verbs.byBase.get('want');
            if (word(j + 1) === 'to' && isBase(j + 2)) { push('verb', verbAt(j + 2).verb.inf + ' ' + conjugate(want, { p, neg, tense: 'pres' }), a, j + 3); return j + 3; }
            push('verb', conjugate(want, { p, neg, tense: 'pres' }), a, j + 1); return j + 1;
          }
          if (w === 'will' || w === 'shall' || w === 'would') {
            if (isBe) { push('verb', conjugate(become, { p, neg, tense: 'fut' }), a, j + 1); return j + 1; }
            const [txt, nx] = verbPhrase(j, { p, neg, tense: 'fut' });
            push('verb', txt, a, nx); return nx;
          }
          if (w === 'may' || w === 'might') {
            push('adv', 'হয়তো', a, a + 1);
            if (isBe) { push('verb', conjugate(become, { p, neg, tense: 'fut' }), a, j + 1); return j + 1; }
            const [txt, nx] = verbPhrase(j, { p, neg, tense: 'fut' });
            push('verb', txt, a, nx); return nx;
          }
          const v = isBe ? become : verbAt(j).verb;
          const inf = v.inf;
          const P = pIdx(p);
          if (w === 'can') { push('verb', inf + ' ' + PARA.pres[P] + (neg ? ' না' : ''), a, j + 1); return j + 1; }
          if (w === 'could') { push('verb', inf + ' ' + (neg ? PARA.pastNeg[P] : PARA.past[P]), a, j + 1); return j + 1; }
          if (w === 'should') { setSubjectForm('poss'); push('verb', v.noun + ' উচিত' + (neg ? ' না' : ''), a, j + 1); return j + 1; }
          if (w === 'must') { setSubjectForm('obj'); push('verb', inf + ' হবে' + (neg ? ' না' : ''), a, j + 1); return j + 1; }
        }
        push('np', w, a, j);
        return j;
      };

      /** noun phrase after a preposition. Returns {text, pron, next, pending} */
      const nounPhrase = (j) => {
        const parts = [];
        let k = j;
        for (;;) {
          const w = word(k);
          if (!w) break;
          if (DETS.has(w)) { k++; continue; }
          const pr = PRON[w];
          if (pr && pr[1] === 'poss' && k + 1 < n) { parts.push(pronForms(pr[0]).poss); k++; continue; }
          if (pr && pr[1] === 'her' && nounish(k + 1)) { parts.push(PRON_FORMS.he.poss); k++; continue; }
          if (pr && PRON_FORMS[pr[0]].det && nounish(k + 1)) { parts.push(PRON_FORMS[pr[0]].det); k++; continue; }
          const ps = pos(w);
          if ((ps.has('adj') || ps.has('num')) && nounish(k + 1) && !PREPS[word(k + 1)]) { parts.push(this.enEntry(w).bn[0]); k++; continue; }
          break;
        }
        if (k >= n) return { pending: true, next: k };
        const w = word(k);
        if (w && PRON[w] && PRON[w][1] !== 'poss') return { pron: pronForms(PRON[w][0]), parts, next: k + 1 };
        let head;
        if (!T[k].w) head = T[k].fixed;
        else if (verbAt(k) && verbAt(k).form === 'ing') head = verbAt(k).verb.noun;
        else head = this.wordText(T[k]);
        return { head, parts, next: k + 1 };
      };

      const placePrep = (kind, post, j, a) => {
        const np = nounPhrase(j);
        if (np.pending) { if (opts.final) { push('np', (this.enEntry(word(a)) || { bn: [''] }).bn[0], a, j); return j; } pendingRaw(a, j); return j; }
        let text;
        if (np.pron) {
          const f = np.pron;
          if (kind === 'to') text = f.obj;
          else if (kind === 'plain' || kind === 'poss' || kind === 'of') text = f.poss + (post ? ' ' + post : '');
          else text = f.poss + ' কাছে';
        } else {
          let h = np.head;
          if (kind === 'loc' || kind === 'to') h = locative(h);
          else if (kind === 'poss' || kind === 'of') h = possessive(h) + (post ? ' ' + post : '');
          else h = h + (post ? ' ' + post : '');
          text = [...np.parts, h].join(' ');
        }
        if (kind === 'of') {
          const prev = chunks[chunks.length - 1];
          if (prev && prev.t === 'np') { chunks.pop(); push('pp', text, a, np.next); chunks.push(prev); return np.next; }
        }
        push('pp', text, a, np.next);
        return np.next;
      };

      // 2. main loop
      let i = 0;
      while (i < n) {
        const tk = T[i];
        if (!tk.w) { push(tk.verbish ? 'verb' : 'np', tk.fixed, i, i + 1); i++; continue; }
        const w = tk.w;

        // phrases (longest first)
        let matched = false;
        for (let L = Math.min(this.phr.maxLen, n - i); L >= 2; L--) {
          let ok = true; const ws = [];
          for (let k = i; k < i + L; k++) { if (!T[k].w) { ok = false; break; } ws.push(T[k].w); }
          if (!ok) continue;
          const ph = this.phr.map.get(ws.join(' '));
          if (ph) {
            if (ph.type === 'verb') push('verb', ph.text, i, i + L);
            else { push('np', ph.text, i, i + L); }
            i += L; matched = true; break;
          }
        }
        if (matched) continue;

        // question inversion at clause start: [wh] aux subject …
        if (clauseEmpty()) {
          let k = i, wh = null;
          const two = word(i) && word(i + 1) ? word(i) + ' ' + word(i + 1) : '';
          if (WH_MULTI[two]) { wh = WH_MULTI[two]; k = i + 2; }
          else if (WH[w]) { wh = WH[w]; k = i + 1; }
          const ax = word(k);
          if (ax && (BE[ax] || DO[ax] || HAVE[ax] || MODALS.has(ax))) {
            let s = k + 1;
            if (word(s) === 'not') s++;
            const sw = word(s);
            if (sw && PRON[sw] && PRON[sw][1] === 'nom') {
              // do you know → তুমি কি জানো · where do you live → তুমি কোথায় থাকো
              const f = pronForms(PRON[sw][0]);
              const c = push('subj', f.nom, s, s + 1);
              st.subj = c; st.subjPron = f; st.person = f.p; st.animate = !!f.animate;
              if (wh && w === 'how' && BE[ax]) wh = 'কেমন';
              push('q', wh || 'কি', i, k);
              i = aux(ax, s + 1, k, { question: true, wh: !!wh, neg: word(k + 1) === 'not' });
              continue;
            }
            if (wh && BE[ax]) {
              // what is your name → তোমার নাম কী (question word moves after the subject)
              const neg = word(k + 1) === 'not';
              push('q', w === 'how' ? 'কেমন' : wh, i, k, { late: true });
              if (BE[ax] === 'past') push('verb', COP.past[3] + (neg ? ' না' : ''), k, k + 1);
              i = k + 1 + (neg ? 1 : 0);
              continue;
            }
          }
          if (wh && wh !== WH[w]) { push('np', wh, i, i + 2); i += 2; continue; }
        }

        // never → কখনো … না
        if (w === 'never') { push('adv', 'কখনো', i, i + 1); st.negNext = true; i++; continue; }
        if (w === 'not') {
          const last = [...chunks].reverse().find((c) => c.t === 'verb');
          if (last && chunks.indexOf(last) >= st.start) last.text += ' না'; else push('adv', 'না', i, i + 1);
          i++; continue;
        }

        // pronouns
        if (PRON[w]) {
          const [base, role] = PRON[w];
          const f = pronForms(base);
          if (f.det && nounish(i + 1) && !(base === 'that' && st.hasVerb)) { push('np', f.det, i, i + 1); i++; continue; }
          if (base === 'that' && st.hasVerb && i + 1 < n) { push('conj', 'যে', i, i + 1); newClause(); i++; continue; }
          if (role === 'poss') { push('np', f.poss, i, i + 1); i++; continue; }
          if (role === 'her') { push('np', nounish(i + 1) ? f.poss : f.obj, i, i + 1); i++; continue; }
          if (role === 'nom' && !st.subj && !st.hasVerb) {
            const c = push('subj', f.nom, i, i + 1);
            st.subj = c; st.subjPron = f; st.person = f.p; st.animate = !!f.animate;
            i++; continue;
          }
          push('np', f.obj, i, i + 1); i++; continue;
        }

        // auxiliaries
        if (BE[w] || DO[w] || HAVE[w] || MODALS.has(w)) { i = aux(w, i + 1, i, {}); continue; }
        if (NEED[w]) { i = haveLike('need', i + 1, NEED[w], takeNeg(), i); continue; }
        if (w === 'be') {
          const v = this.verbs.byBase.get('become');
          push('verb', conjugate(v, { p: personNow(), tense: 'pres', imperative: personNow() == null }), i, i + 1); i++; continue;
        }

        // to + verb (purpose) — "to go" → যেতে
        if (w === 'to' && isBase(i + 1)) {
          push('np', verbAt(i + 1).verb.inf, i, i + 2); i += 2; continue;
        }

        // prepositions → Bangla postpositions (in the room → ঘরে, with me → আমার সাথে)
        const two = word(i + 1) ? w + ' ' + word(i + 1) : '';
        const three = word(i + 2) ? two + ' ' + word(i + 2) : '';
        if (PREP_MULTI[three]) { i = placePrep(PREP_MULTI[three][0], PREP_MULTI[three][1], i + 3, i); continue; }
        if (PREP_MULTI[two]) { i = placePrep(PREP_MULTI[two][0], PREP_MULTI[two][1], i + 2, i); continue; }
        if (PREPS[w]) {
          const nx = word(i + 1);
          if ((w === 'before' || w === 'after') && (opts.final && i + 1 >= n || (nx && PRON[nx] && PRON[nx][1] === 'nom'))) {
            push('adv', w === 'before' ? 'আগে' : 'পরে', i, i + 1); i++; continue;
          }
          i = placePrep(PREPS[w][0], PREPS[w][1], i + 1, i); continue;
        }

        // determiners
        if (DETS.has(w)) {
          if (i + 1 >= n) { if (opts.final) push('np', this.enEntry(w).bn[0], i, i + 1); else pendingRaw(i, i + 1); i++; continue; }
          if (w !== 'the') push('np', 'একটি', i, i + 1);
          i++; continue;
        }

        // conjunctions
        if (w === 'and' || w === 'or') {
          const nx = word(i + 1);
          const clauseNext = nx && (PRON[nx] && PRON[nx][1] === 'nom' || verbAt(i + 1) && !pos(nx).size || BE[nx] || MODALS.has(nx) || DO[nx]);
          const text = w === 'and' ? 'আর' : 'বা';
          if (clauseNext && st.hasVerb) { push('conj', w === 'and' ? 'এবং' : 'অথবা', i, i + 1); newClause(st); }
          else push('np', text, i, i + 1);
          i++; continue;
        }
        if (w === 'so' && pos(word(i + 1)).has('adj')) { push('adv', 'খুব', i, i + 1); i++; continue; }
        if (BOUNDARY_CONJ[w] && !(w === 'when' && !chunks.length)) {
          push('conj', BOUNDARY_CONJ[w], i, i + 1); newClause(); i++; continue;
        }
        if (w === 'how' && pos(word(i + 1)).has('adj')) { push('np', 'কত', i, i + 1); i++; continue; }

        // main verbs (a word like "work" or "love" is a verb only where a verb fits)
        const v = verbAt(i);
        if (v) {
          const ps = pos(w);
          const prevW = word(i - 1);
          const afterDet = i > 0 && !!(DETS.has(prevW) || (PRON[prevW] && PRON[prevW][1] === 'poss') || PREPS[prevW]);
          const nextIsAux = !!(BE[word(i + 1)] || MODALS.has(word(i + 1)));
          const canBeVerb = !st.hasVerb && !afterDet && !(ps.size && nextIsAux);
          if (canBeVerb) {
            const p = personNow();
            if (v.form === 'ing' && p == null) { push('np', v.verb.noun, i, i + 1); i++; continue; }
            let tense = 'pres';
            if (v.form === 'past' || v.form === 'pp') tense = 'past';
            if (v.form === 'ing') tense = 'prog';
            const imperative = p == null && v.form === 'base' && !st.inherited;
            const [txt, nx] = verbPhrase(i, { p, tense, imperative });
            push('verb', txt, i, nx);
            i = nx; continue;
          }
          if (!ps.size) { push('np', v.verb.noun, i, i + 1); i++; continue; }
        }

        // ordinary dictionary word
        push(pos(w).has('adv') ? 'adv' : 'np', this.wordText(tk), i, i + 1);
        i++;
      }

      // 3. Bangla word order: within each clause, verbs go last (SOV)
      //    order inside a clause: words · late question words · verbs · still-typing English
      const out = [];
      let clause = [];
      const flush = () => {
        // time words move up to just after the subject: আমরা আগামীকাল ফুটবল খেলব
        const si = clause.findIndex((c) => c.t === 'subj' || c.isSubj);
        if (si >= 0) {
          const times = clause.filter((c, k) => k > si && c.time && c.t !== 'verb');
          if (times.length) {
            const rest = clause.filter((c) => !times.includes(c));
            const at = rest.findIndex((c) => c.t === 'subj' || c.isSubj) + 1;
            rest.splice(at + (rest[at] && rest[at].t === 'q' ? 1 : 0), 0, ...times);
            clause = rest;
          }
        }
        out.push(
          ...clause.filter((c) => c.t !== 'verb' && c.t !== 'raw' && !c.late),
          ...clause.filter((c) => c.late && c.t !== 'verb'),
          ...clause.filter((c) => c.t === 'verb'),
          ...clause.filter((c) => c.t === 'raw'),
        );
        clause = [];
      };
      for (const c of chunks) {
        if (c.t === 'conj') { flush(); out.push(c); continue; }
        clause.push(c);
      }
      flush();
      const text = out.map((c) => c.text).filter((t) => t && t.trim()).join(' ').replace(/\s+/g, ' ').trim();
      return { text, chunks: out };
    }

    isEnglishOrNum(w) { return /^[0-9]+$/.test(w) || this.isEnglish(w); }

    /** Default Bangla for one English token (no grammar). */
    wordText(tk) {
      if (!tk.w) return tk.fixed;
      const w = tk.w;
      if (/^[0-9]+$/.test(w)) return this.options.digits ? toBnDigits(w) : w;
      if (PRON[w]) {
        const [base, role] = PRON[w];
        const f = base === 'you' && this.options.formal ? PRON_FORMS.youFormal : PRON_FORMS[base];
        return role === 'poss' ? f.poss : role === 'obj' ? f.obj : role === 'her' ? f.obj : f.nom;
      }
      const e = this.enEntry(w);
      if (e) return e.bn[0];
      const v = this.verbs.index.get(w);
      if (v) return v.verb.noun;
      return this.fallback(tk.raw);
    }

    wordByWord(T, opts) {
      const out = T.map((tk) => (tk.w ? this.wordText(tk) : tk.fixed));
      return { text: out.filter(Boolean).join(' '), chunks: T.map((tk, k) => ({ t: 'np', text: out[k], src: [tk.src] })) };
    }

    /**
     * Convert a whole block of text (paste box, tests).
     * Runs of words between punctuation are translated together; "." becomes "।".
     */
    convertText(text, opts) {
      opts = Object.assign({ dari: true }, opts);
      const re = /([A-Za-z0-9'’]+)|(\s+)|([^A-Za-z0-9'’\s]+)/g;
      const parts = [];
      let m;
      while ((m = re.exec(text))) parts.push(m[1] ? { w: m[1] } : m[2] ? { s: m[2] } : { p: m[3] });
      let out = '';
      let run = [];
      let gap = [];
      let lastWasBangla = false;
      const flushRun = () => {
        if (!run.length) return;
        out += this.translate(run, { final: true }).text;
        run = [];
        lastWasBangla = true;
      };
      for (const pt of parts) {
        if (pt.w) {
          if (gap.length && run.length) { /* spaces inside run are re-created by translate */ }
          else if (gap.length) out += gap.join('');
          gap = [];
          run.push(pt.w);
        } else if (pt.s) {
          if (/\n/.test(pt.s)) { flushRun(); out += pt.s; gap = []; }
          else gap.push(pt.s);
        } else {
          flushRun();
          if (gap.length) { out += gap.join(''); gap = []; }
          let p = pt.p;
          if (opts.dari && lastWasBangla) p = p.replace(/^\.(?!\.)/, '।');
          out += p;
          lastWasBangla = false;
        }
      }
      flushRun();
      if (gap.length) out += gap.join('');
      return out;
    }
  }

  return {
    Engine,
    create: (data, options) => new Engine(data, options),
    phonetic,
    toBnDigits,
    version: '0.1.0',
  };
});
