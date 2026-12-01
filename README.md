# Banglish Keyboard

Type in English or Banglish and get Bangla.

| You type | You get |
|---|---|
| `I` | আমি |
| `I want to eat rice.` | আমি ভাত খেতে চাই। |
| `can you help me?` | তুমি কি আমাকে সাহায্য করতে পারো? |
| `we will play football tomorrow` | আমরা আগামীকাল ফুটবল খেলব |
| `ami valo achi` | আমি ভালো আছি |

## Try it (web playground)

```bash
npm start
```

Then open http://localhost:5173/web/. No packages to install; it only needs Node.

- **Space** converts the word. The whole sentence is re-done as you type, so the verbs move to the end and get conjugated the Bangla way.
- **Tab** cycles through suggestions, **Esc** keeps a word in English, and clicking a word under the editor lets you swap it.
- **Teach** tab: add your own words (`lol → হাহা`). They are saved in your browser and can be exported as JSON.
- **Convert** tab: paste a paragraph.

```bash
npm test     # 66 engine tests
npm run build  # after editing data/*.txt
```

## How it works

```
data/                 ← edit these to grow the keyboard (plain text)
  en-bn.txt           English → Bangla words, grouped by part of speech
  verbs.txt           verbs with conjugation rules (আমি/তুমি/আপনি/সে × present/past/future/…)
  phrases.txt         multi-word phrases ("thank you" → ধন্যবাদ)
  banglish.txt        common Banglish spellings ("valo" → ভালো)
engine/
  banglish-engine.js  the whole engine, with no dependencies (browser + Node + native JS runtimes)
  data.bundle.js      generated from data/ for the web page
dist/data.json        generated: the same data for the native apps
web/                  the playground
tests/                engine tests
```

For each word, the engine tries these in order:

1. **Your words** (Teach tab)
2. **English**: dictionary plus grammar rules (subject → verb form, auxiliaries such as will/can/don't/have to, prepositions → postpositions like *in Dhaka → ঢাকায়*, Bangla word order with the verb last, question forms)
3. **Banglish dictionary**
4. **Phonetic** (Avro-style, letter by letter) for anything else, such as names

## Status and limits

- About 870 English words, 199 verbs, 116 phrases and 465 Banglish words. Words that aren't in the dictionary fall back to phonetic spelling. That works for Banglish and names, but an unknown *English* word comes out as a phonetic spelling, not a translation. Growing `data/en-bn.txt` is the main lever. Importing an open English–Bangla word list is the natural next step.
- The grammar rules handle everyday sentences. Long or complex English (relative clauses, passive voice, idioms) is translated more literally.
- Some words are both English and Banglish (`to`, `or`, `take`). English wins in **Auto** mode. Switch to **Banglish** mode or pick from the suggestion bar.

## Roadmap: native keyboards

The engine and data are platform-neutral, so every keyboard runs the same `banglish-engine.js` + `dist/data.json`:

| Platform | Shell | Engine |
|---|---|---|
| Android | `InputMethodService` (Kotlin) with a suggestion strip | embedded JS runtime (QuickJS) running the engine |
| macOS | Input Method (InputMethodKit, Swift) | `JavaScriptCore` (built into macOS) |
| Windows | Text Services Framework IME (C++), or a lighter AutoHotkey-style helper | embedded QuickJS / ChakraCore |
