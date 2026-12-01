#!/usr/bin/env node
// Run with:  npm test
const fs = require('fs');
const path = require('path');
const { create, phonetic } = require('../engine/banglish-engine.js');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8');
const data = { en: read('en-bn.txt'), verbs: read('verbs.txt'), phrases: read('phrases.txt'), banglish: read('banglish.txt') };
const engine = create(data);
const formal = create(data, { formal: true });

let pass = 0, fail = 0;
function eq(label, got, want) {
  if (got === want) { pass++; return; }
  fail++;
  console.log(`✗ ${label}\n    got:  ${got}\n    want: ${want}`);
}
const tr = (s, e = engine) => e.translate(s.split(' ')).text;

// ── the original example
eq('I', tr('I'), 'আমি');

// ── English sentences
const sentences = [
  ['I eat rice', 'আমি ভাত খাই'],
  ['I love you', 'আমি তোমাকে ভালোবাসি'],
  ['she loves me', 'সে আমাকে ভালোবাসে'],
  ['I am going to school', 'আমি স্কুলে যাচ্ছি'],
  ['I go to school every day', 'আমি প্রতিদিন স্কুলে যাই'],
  ['I want to eat rice', 'আমি ভাত খেতে চাই'],
  ['I will go', 'আমি যাব'],
  ["I won't go", 'আমি যাব না'],
  ["I don't know", 'আমি জানি না'],
  ["he doesn't know", 'সে জানে না'],
  ["I didn't go", 'আমি যাইনি'],
  ["don't go", 'যাবে না'],
  ['I was happy', 'আমি খুশি ছিলাম'],
  ['I am not happy', 'আমি খুশি নই'],
  ['you are good', 'তুমি ভালো আছো'],
  ['this is good', 'এটা ভালো'],
  ['I am a student', 'আমি ছাত্র'],
  ['I have a book', 'আমার একটি বই আছে'],
  ["I don't have money", 'আমার টাকা নেই'],
  ['I have to go', 'আমাকে যেতে হবে'],
  ['I need water', 'আমার পানি দরকার'],
  ['I can help you', 'আমি তোমাকে সাহায্য করতে পারি'],
  ['can you help me', 'তুমি কি আমাকে সাহায্য করতে পারো'],
  ['do you know', 'তুমি কি জানো'],
  ['did you eat', 'তুমি কি খেয়েছ'],
  ['where do you live', 'তুমি কোথায় থাকো'],
  ['what do you want', 'তুমি কী চাও'],
  ['are you going', 'তুমি কি যাচ্ছ'],
  ['where are you', 'তুমি কোথায়'],
  ['what is your name', 'তোমার নাম কী'],
  ['where is the station', 'স্টেশন কোথায়'],
  ['how are you', 'তুমি কেমন আছো'],
  ["I'm fine", 'আমি ভালো আছি'],
  ['thank you', 'ধন্যবাদ'],
  ['good morning', 'শুভ সকাল'],
  ['the boy is playing football', 'ছেলে ফুটবল খেলছে'],
  ['come with me', 'আমার সাথে আসো'],
  ['this is for you', 'এটা তোমার জন্য'],
  ['I live in Dhaka', 'আমি ঢাকায় থাকি'],
  ['I am at home', 'আমি বাড়িতে আছি'],
  ['there is a problem', 'একটি সমস্যা আছে'],
  ['I eat rice and fish', 'আমি ভাত আর মাছ খাই'],
  ['I never go', 'আমি কখনো যাই না'],
  ['my friend has a car', 'আমার বন্ধুর একটি গাড়ি আছে'],
  ['I know that he is good', 'আমি জানি যে সে ভালো আছে'],
];
for (const [en, bn] of sentences) eq(en, tr(en), bn);

eq('formal you', tr('how are you', formal).length > 0, true);
eq('formal: you go', tr('you go', formal), 'আপনি যান');

// ── Banglish
eq('ami valo achi', tr('ami valo achi'), 'আমি ভালো আছি');
eq('tumi kemon acho', tr('tumi kemon acho'), 'তুমি কেমন আছো');
eq('ami tomake bhalobashi', tr('ami tomake bhalobashi'), 'আমি তোমাকে ভালোবাসি');

// ── phonetic fallback
eq('phonetic: kotha', phonetic('kotha'), 'কথা');
eq('phonetic: bangla', phonetic('bangla'), 'বাংলা');
eq('phonetic: prem', phonetic('prem'), 'প্রেম');
eq('phonetic: amra', phonetic('amra'), 'আমরা');
eq('phonetic: icche', phonetic('icche'), 'ইচ্ছে');
eq('phonetic: hoy', phonetic('hoy'), 'হয়');
eq('phonetic: boi', phonetic('boi'), 'বই');
eq('phonetic: kosht', phonetic('kosht'), 'কষ্ট');
eq('phonetic: 2024', phonetic('2024'), '২০২৪');
eq('phonetic avro: Taka', phonetic('Taka', { avroCase: true }), 'টাকা');

// ── whole text
eq('convertText', engine.convertText('I eat rice. You go home.'), 'আমি ভাত খাই। তুমি বাড়ি যাও।');

// ── while typing, half-finished helper words stay English
eq('pending will', engine.translate(['I', 'will'], { final: false }).text, 'আমি will');

// ── overrides & user words
eq('override', engine.translate([{ text: 'I' }, { text: 'eat', override: 'খেয়ে নিই' }, { text: 'rice' }]).text, 'আমি ভাত খেয়ে নিই');
engine.addUserWord('lol', 'হাহা');
eq('user word', tr('lol'), 'হাহা');

// ── candidates
const c = engine.candidates('go').map((x) => x.text);
eq('candidates include যাওয়া', c.includes('যাওয়া'), true);

console.log(`\n${pass} passed, ${fail} failed`);
console.log('stats', engine.stats());
process.exit(fail ? 1 : 0);
