// Checks for lessons.json (run node build.js first).
//   node check.js           structure, markup, anchors on the cited pages, src <-> anchors, term order
//   node check.js --plant   the same on a copy with planted errors: every check must go red
// Anchors need the books' text copies, which are not in the repo: tools/sources.local.json
//   { "ზ": { "path": ".../zimbardo.md", "offset": 0 }, "ი": { "path": ".../imedadze.md", "offset": 2 } }
// offset: book page = PDF page + offset; the text copies mark pages as "=== PDF გვ. N ===".
'use strict';
const fs = require('fs');
const path = require('path');

const HERE = __dirname;
const PLANT = process.argv.includes('--plant');
const BOOK = { 'ზ': 'ზიმბარდო', 'ი': 'იმედაძე' };

const norm = (s) => String(s)
  .replace(/<[^>]+>/g, ' ')
  .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '')
  .replace(/[„“”"«»~‘’'`]/g, '')
  .replace(/[–—−-]/g, '-')
  .replace(/[¹²³⁴⁵⁶⁷⁸⁹⁰]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

/* ---------- sources ---------- */
function loadBooks() {
  const cfg = path.join(HERE, 'sources.local.json');
  if (!fs.existsSync(cfg)) return null;
  const C = JSON.parse(fs.readFileSync(cfg, 'utf8'));
  const books = {};
  for (const k of Object.keys(C)) {
    const txt = fs.readFileSync(C[k].path, 'utf8').replace(/\r/g, '');
    const pages = {};
    let cur = null;
    for (const line of txt.split('\n')) {
      const m = /^=== PDF გვ\. (\d+) ===/.exec(line);
      if (m) { cur = +m[1] + C[k].offset; pages[cur] = ''; continue; }
      if (cur !== null) pages[cur] += ' ' + line;
    }
    for (const p of Object.keys(pages)) pages[p] = norm(pages[p]);
    books[k] = pages;
  }
  return books;
}

/* "ზიმბარდო, გვ. 155–157, 160; იმედაძე, გვ. 166" -> { ზ: Set(155,156,157,160), ი: Set(166) } */
function srcPages(src) {
  const out = {};
  if (!src) return out;
  for (const part of String(src).split(';')) {
    const m = /(ზიმბარდო|იმედაძე)[^,]*,\s*გვ\.\s*([\d–\-,\s]+)/.exec(part);
    if (!m) continue;
    const k = m[1] === 'ზიმბარდო' ? 'ზ' : 'ი';
    out[k] = out[k] || new Set();
    for (const r of m[2].split(',')) {
      const mm = /(\d+)\s*[–-]\s*(\d+)|(\d+)/.exec(r.trim());
      if (!mm) continue;
      if (mm[3]) out[k].add(+mm[3]);
      else for (let p = +mm[1]; p <= +mm[2]; p++) out[k].add(p);
    }
  }
  return out;
}

/* ---------- checks ---------- */
function run(data, books) {
  const errs = [];
  const E = (where, msg) => errs.push(`${where}: ${msg}`);
  const L = data.LESSONS;
  const ids = new Set();

  const texts = (st) => [st.title, st.html, st.q, st.sol, st.model, ...(st.opts || []), ...(st.why || [])].filter(Boolean);

  L.forEach((les, li) => {
    if (ids.has(les.id)) E(les.id, 'duplicate id');
    ids.add(les.id);
    if (!les.steps.length) E(les.id, 'no steps');
    if (!les.test && !les.recap) E(les.id, 'no recap');
    les.steps.forEach((st, si) => {
      const w = `${les.id}.${si + 1}`;
      if (les.test && st.t !== 'learn' && !st.origin) E(w, 'test question without origin');
      /* structure */
      if (st.t === 'learn') {
        if (!st.title || !st.html) E(w, 'learn without title or html');
      } else if (st.t === 'mc') {
        if (!Array.isArray(st.opts) || st.opts.length < 3 || st.opts.length > 5) E(w, 'mc needs 3–5 options');
        else {
          if (!(Number.isInteger(st.a) && st.a >= 0 && st.a < st.opts.length)) E(w, 'mc answer index out of range');
          if (new Set(st.opts.map(norm)).size !== st.opts.length) E(w, 'mc options repeat');
          if (!st.sol) E(w, 'mc without solution');
          if (!les.test) {
            if (!st.why || st.why.length !== st.opts.length) E(w, 'mc why[] must match options');
            else st.why.forEach((x, k) => {
              if (k === st.a && x) E(w, 'why[] given for the right answer');
              if (k !== st.a && !x) E(w, `no why for wrong option ${k + 1}`);
            });
          }
        }
      } else if (st.t === 'multi') {
        if (!Array.isArray(st.a) || !st.a.length || st.a.some((k) => !(k >= 0 && k < st.opts.length))) E(w, 'multi answers out of range');
        if (!st.sol) E(w, 'multi without solution');
      } else if (st.t === 'open') {
        if (!st.q || !st.model) E(w, 'open without question or model');
      } else E(w, 'unknown step type ' + st.t);

      /* markup and typography */
      for (const t of texts(st)) {
        const s = String(t);
        if (/\[\[|\]\]|\*\*|__|\{[ზი] /.test(s)) E(w, 'raw markup: ' + s.slice(0, 60));
        if (/"/.test(s.replace(/<[^>]*>/g, ''))) E(w, 'straight double quote (use „…“): ' + s.slice(0, 60));
        if (/ - /.test(s)) E(w, 'hyphen used as a dash (use –): ' + s.slice(0, 60));
        if (/ {2,}/.test(s.replace(/<[^>]*>/g, ''))) E(w, 'double space: ' + s.slice(0, 60));
        if (/\s[,.;:]/.test(s.replace(/<[^>]*>/g, '').replace(/\s\.\.\./g, ''))) E(w, 'space before punctuation: ' + s.slice(0, 60));
        const stack = [];
        const re = /<(\/?)(p|ul|ol|li|b|i|div|span|table|thead|tbody|tr|td|th|caption|em|strong|sup|sub)\b[^>]*>/g;
        let m;
        while ((m = re.exec(s))) {
          if (!m[1]) stack.push(m[2]);
          else if (stack.pop() !== m[2]) { E(w, 'unbalanced <' + m[2] + '>'); break; }
        }
        if (stack.length) E(w, 'unclosed <' + stack[stack.length - 1] + '>');
      }

      /* anchors */
      const sp = srcPages(st.src);
      if (st.t === 'learn' || st.t === 'mc' || st.t === 'multi') {
        if (!st.src) E(w, 'no src');
        if (!st.anc || !st.anc.length) E(w, 'no anchors');
      }
      const seen = {};
      (st.anc || []).forEach((a) => {
        const m = /^([ზი])(\d+):\s*(.+)$/.exec(a);
        if (!m) { E(w, 'bad anchor ' + a); return; }
        const [, k, p, phrase] = m;
        if (!sp[k] || !sp[k].has(+p)) E(w, `anchor page ${BOOK[k]} ${p} is not in src (${st.src})`);
        (seen[k] = seen[k] || new Set()).add(+p);
        if (books && books[k]) {
          const page = books[k][+p];
          if (page === undefined) E(w, `${BOOK[k]} has no page ${p}`);
          else if (!page.includes(norm(phrase))) E(w, `anchor not on ${BOOK[k]} p. ${p}: ${phrase}`);
        }
      });
      if (st.t === 'learn') {
        for (const k of Object.keys(sp)) for (const p of sp[k]) {
          if (!seen[k] || !seen[k].has(p)) E(w, `src page ${BOOK[k]} ${p} has no anchor`);
        }
      }
    });
  });

  /* key position: content lists the key first and build.js mixes; no position may hold > 40% of the keys */
  const mcs = L.flatMap((les) => les.steps).filter((st) => st.t === 'mc' && Number.isInteger(st.a));
  if (mcs.length >= 10) {
    const pos = {};
    mcs.forEach((st) => { pos[st.a] = (pos[st.a] || 0) + 1; });
    for (const k of Object.keys(pos)) {
      if (pos[k] / mcs.length > 0.4) E('all', `key in position ${+k + 1} for ${pos[k]} of ${mcs.length} mc questions`);
    }
  }

  /* term order: a question may use a glossary term only in the lesson that explains it or later */
  const first = {};
  const full = {}; // a second entry is allowed only with its own qualifier, e.g. „ცნობიერება (ზიმბარდო)“
  L.forEach((les, li) => (les.terms || []).forEach(([term]) => {
    const t = norm(term).replace(/\s*\(.*\)$/, '');
    if (!(t in first)) first[t] = li;
    if (norm(term) in full) E(les.id, `term „${term}“ already explained in lesson ${full[norm(term)]}`);
    else full[norm(term)] = les.id;
  }));
  const stem = (t) => (t.length > 6 ? t.slice(0, t.length - 1) : t);
  L.forEach((les, li) => les.steps.forEach((st, si) => {
    if (st.t === 'learn') return;
    const body = norm(texts(st).join(' '));
    for (const t of Object.keys(first)) {
      if (first[t] > li && body.includes(stem(t))) E(`${les.id}.${si + 1}`, `uses „${t}“ before lesson ${L[first[t]].id} explains it`);
    }
  }));

  /* the syllabus panel: every link opens the lesson whose number it shows; every midterm-2 lesson is in the topic table */
  const plan = data.REFS && typeof data.REFS.plan === 'string' ? data.REFS.plan : '';
  if (!plan) E('REFS.plan', 'missing: the syllabus button would open nothing');
  for (const m of plan.matchAll(/data-act="lesson" data-li="(\d+)"[^>]*>(?:<b>)?([^<\s]+)/g)) {
    const les = L[+m[1]];
    if (!les) E('REFS.plan', `link to lesson index ${m[1]}, which does not exist`);
    else if (les.no && les.no !== m[2]) E('REFS.plan', `link „${m[2]}“ opens lesson ${les.no}`);
  }
  /* tags: the lecturer's final topics are thinking, speech, intelligence, sensation, perception and attention, memory.
     Weeks 1, 2 (introduction, research methods) and 8 (consciousness) are outside them: each of their lessons says so,
     no other lesson does; engine.html labels a numbered lesson without any tag „ფინალურში შედის“ in green. 8.5–8.7 were not in midterm 2 either; 14.12–14.17 are the syllabus's additional reading.
     4.7–4.8 (structure of the sense organs) are syllabus week 4 but were left out of midterm 1: tagged so, part I only,
     and listed in the final table, since the lecturer's final topic is sensation without that limit. */
  const NOT_FINAL_WEEKS = new Set([1, 2, 8]);
  const TAGS = ['ფინალურში არ შედის', 'II შუალედურსა და ფინალურში არ შედის', 'დამატებითი მასალა', 'I შუალედურში არ შედიოდა'];
  const notFinal = (les) => /ფინალურში არ შედის/.test(les.tag || '');
  const notMid2 = (les) => /II შუალედურ/.test(les.tag || '');
  L.forEach((les) => {
    if (les.tag && !TAGS.includes(les.tag)) E(les.id, `unknown tag „${les.tag}“`);
    if (!les.no) { if (les.tag) E(les.id, 'tag on a test'); return; }
    if (NOT_FINAL_WEEKS.has(+les.week) && !notFinal(les)) E(`lesson ${les.no}`, `week ${les.week} lesson without the „not in the final“ tag`);
    if (!NOT_FINAL_WEEKS.has(+les.week) && notFinal(les)) E(`lesson ${les.no}`, `tagged „not in the final“ in week ${les.week}`);
    if (les.tag === 'I შუალედურში არ შედიოდა' && !/^I\. /.test(les.part || '')) E(`lesson ${les.no}`, 'tagged „not in midterm 1“ outside part I');
  });
  /* the midterm-2 topic table links every part-II lesson except those tagged „not in midterm 2“ */
  const topics = (plan.match(/<table class="ft wrap left topics">[\s\S]*?<\/table>/) || [''])[0];
  const linked = new Set([...topics.matchAll(/data-li="(\d+)"/g)].map((m) => +m[1]));
  L.forEach((les, li) => {
    if (les.part !== 'II. მეორე შუალედური' || !les.no) return;
    if (!notMid2(les) && !linked.has(li)) E(`lesson ${les.no}`, 'not in the syllabus panel topic table');
    if (notMid2(les) && linked.has(li)) E(`lesson ${les.no}`, 'tagged „not in midterm 2“ but linked in the midterm topic table');
  });
  /* the final topic table links every numbered lesson except those tagged „not in the final“ */
  const ftopics = (plan.match(/<table class="ft wrap left topics fin">[\s\S]*?<\/table>/) || [''])[0];
  if (!ftopics) E('REFS.plan', 'final topic table missing');
  const flinked = new Set([...ftopics.matchAll(/data-li="(\d+)"/g)].map((m) => +m[1]));
  L.forEach((les, li) => {
    if (!les.no) return;
    if (!notFinal(les) && !flinked.has(li)) E(`lesson ${les.no}`, 'not in the final topic table');
    if (notFinal(les) && flinked.has(li)) E(`lesson ${les.no}`, 'tagged „not in the final“ but linked in the final topic table');
  });
  /* the weeks table of the syllabus panel links every numbered lesson */
  const wtable = (plan.match(/<table class="ft wrap left weeks">[\s\S]*?<\/table>/) || [''])[0];
  if (!wtable) E('REFS.plan', 'weeks table missing');
  const wlinked = new Set([...wtable.matchAll(/data-li="(\d+)"/g)].map((m) => +m[1]));
  L.forEach((les, li) => {
    if (les.no && !wlinked.has(li)) E(`lesson ${les.no}`, 'not in the weeks table');
  });

  return errs;
}

/* ---------- main ---------- */
const data = JSON.parse(fs.readFileSync(path.join(HERE, 'lessons.json'), 'utf8'));
const books = loadBooks();
if (!books) console.log('NOTE: tools/sources.local.json not found: anchors are checked for form and pages only, not against the books.');

if (!PLANT) {
  const errs = run(data, books);
  const steps = data.LESSONS.reduce((a, l) => a + l.steps.length, 0);
  const anc = data.LESSONS.reduce((a, l) => a + l.steps.reduce((b, s) => b + (s.anc || []).length, 0), 0);
  if (errs.length) { console.log(errs.join('\n')); console.log(`FAIL: ${errs.length} problem(s)`); process.exit(1); }
  console.log(`OK: ${data.LESSONS.length} lessons, ${steps} steps, ${anc} anchors${books ? ' found on their pages' : ''}`);
} else {
  const plants = [
    ['anchor', (d) => { const s = d.LESSONS.flatMap((l) => l.steps).find((x) => x.anc && x.anc.length); s.anc[0] = s.anc[0].replace(/:\s*(.+)$/, ': ეს ფრაზა წიგნში არ არის'); }, /anchor not on/],
    ['origin', (d) => { const s = d.LESSONS.filter((l) => l.test).flatMap((l) => l.steps).find((x) => x.origin); delete s.origin; }, /without origin/],
    ['mc answer', (d) => { const s = d.LESSONS.flatMap((l) => l.steps).find((x) => x.t === 'mc'); s.a = 9; }, /answer index out of range/],
    ['why for right answer', (d) => { const s = d.LESSONS.filter((l) => !l.test).flatMap((l) => l.steps).find((x) => x.t === 'mc' && x.why); s.why[s.a] = 'ზედმეტი'; }, /why\[\] given/],
    ['src page without anchor', (d) => { const s = d.LESSONS.flatMap((l) => l.steps).find((x) => x.t === 'learn' && x.src); s.src = s.src + ', 999'; }, /has no anchor/],
    ['markup', (d) => { const s = d.LESSONS.flatMap((l) => l.steps).find((x) => x.t === 'learn'); s.html += '<p>[[x|y]]</p>'; }, /raw markup/],
    ['unbalanced tag', (d) => { const s = d.LESSONS.flatMap((l) => l.steps).find((x) => x.t === 'learn'); s.html += '<b>ღია'; }, /unclosed|unbalanced/],
    ['duplicate term', (d) => { const withTerms = d.LESSONS.filter((l) => l.terms && l.terms.length); withTerms[withTerms.length - 1].terms.push(withTerms[0].terms[0].slice()); }, /already explained/],
    ['key position', (d) => {
      d.LESSONS.flatMap((l) => l.steps).filter((x) => x.t === 'mc').forEach((s) => {
        const sw = (arr) => { if (arr) [arr[0], arr[s.a]] = [arr[s.a], arr[0]]; };
        sw(s.opts); sw(s.why); s.a = 0;
      });
    }, /key in position/],
    ['term order', (d) => {
      const li = d.LESSONS.findIndex((l) => l.terms && l.terms.length);
      const later = d.LESSONS.findIndex((l, i) => i > li && l.terms && l.terms.length);
      const t = d.LESSONS[later].terms[0][0];
      const s = d.LESSONS[li].steps.find((x) => x.t === 'mc');
      s.q = s.q + ' ' + t;
    }, /before lesson/],
    ['plan link', (d) => { d.REFS.plan = d.REFS.plan.replace(/data-li="(\d+)">(?=<b>)/, (m, n) => `data-li="${+n + 1}">`); }, /opens lesson/],
    ['plan coverage', (d) => {
      const i = d.LESSONS.findIndex((l) => l.no === '9.5');
      d.REFS.plan = d.REFS.plan.split(`data-li="${i}"`).join('data-li="0"');
    }, /not in the syllabus panel/],
    ['final coverage', (d) => {
      const i = d.LESSONS.findIndex((l) => l.no === '12.7');
      d.REFS.plan = d.REFS.plan.split(`data-li="${i}"`).join('data-li="0"');
    }, /not in the final topic table/],
    ['weeks coverage', (d) => {
      const i = d.LESSONS.findIndex((l) => l.no === '2.3');
      d.REFS.plan = d.REFS.plan.split(`data-li="${i}"`).join('data-li="0"');
    }, /not in the weeks table/],
    ['tag missing', (d) => { delete d.LESSONS.find((l) => l.no === '8.2').tag; }, /without the „not in the final“ tag/],
    ['tag outside weeks 1, 2, 8', (d) => { d.LESSONS.find((l) => l.no === '9.1').tag = 'ფინალურში არ შედის'; }, /tagged „not in the final“ in week/],
    ['unknown tag', (d) => { d.LESSONS.find((l) => l.no === '14.12').tag = 'დამატებითი'; }, /unknown tag/],
    ['midterm-1 tag outside part I', (d) => { d.LESSONS.find((l) => l.no === '9.1').tag = 'I შუალედურში არ შედიოდა'; }, /outside part I/],
    ['tagged lesson in the final table', (d) => {
      const i = d.LESSONS.findIndex((l) => l.no === '1.1');
      d.REFS.plan = d.REFS.plan.replace('<table class="ft wrap left topics fin">', `<table class="ft wrap left topics fin"><tr><td><button data-act="lesson" data-li="${i}">1.1</button></td></tr>`);
    }, /but linked in the final topic table/],
    ['not-in-midterm lesson in the midterm table', (d) => {
      const i = d.LESSONS.findIndex((l) => l.no === '8.6');
      d.REFS.plan = d.REFS.plan.replace('<table class="ft wrap left topics">', `<table class="ft wrap left topics"><tr><td><button data-act="lesson" data-li="${i}">8.6</button></td></tr>`);
    }, /but linked in the midterm topic table/],
  ];
  let bad = 0;
  for (const [name, f, re] of plants) {
    const d = JSON.parse(JSON.stringify(data));
    f(d);
    const errs = run(d, books);
    const caught = errs.some((e) => re.test(e));
    console.log(`${caught ? 'caught' : 'MISSED'}: ${name}`);
    if (!caught) bad++;
  }
  if (bad) { console.log(`FAIL: ${bad} plant(s) missed`); process.exit(1); }
  console.log('OK: every plant caught');
}
