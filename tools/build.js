// Build the site (../index.html) from engine.html + content/c*.js.
// usage: node build.js [out.html] [--final]
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const HERE = __dirname;
/* shortcut: the final part (content/c3*.js) stays out of the public build until it is re-read; --final adds it */
const WITH_FINAL = process.argv.includes('--final');
const out = process.argv.slice(2).find((a) => !a.startsWith('--')) || path.join(HERE, '..', 'index.html');

const LESSONS = [];
const REFS = {};
let PART = '';
const ctx = { REFS, LESSONS, Math, JSON, Number, String, Array, Object, console };

/* Content lists the key first; the engine shows options in the given order, so mix them.
   Seeded by lesson id and step number: the same build gives the same order every time. */
function rng(seed) {
  let h = 2166136261;
  for (const ch of seed) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return (h >>> 0) / 4294967296; };
}
function mix(st, seed) {
  if (!Array.isArray(st.opts) || st.keep) return;
  const r = rng(seed);
  const perm = st.opts.map((_, i) => i);
  for (let i = perm.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  st.opts = perm.map((i) => st.opts[i]);
  if (st.why) st.why = perm.map((i) => st.why[i]);
  st.a = Array.isArray(st.a) ? st.a.map((k) => perm.indexOf(k)).sort((x, y) => x - y) : perm.indexOf(st.a);
}

ctx.part = (t) => { PART = t; };
ctx.lesson = (L) => {
  if (!L.id || !L.title || !Array.isArray(L.steps)) throw new Error('bad lesson ' + JSON.stringify(L).slice(0, 80));
  if (LESSONS.some((x) => x.id === L.id)) throw new Error('duplicate lesson id ' + L.id);
  L.part = L.part || PART;
  L.steps.forEach((s, i) => {
    if (!s || !s.t) throw new Error(`lesson ${L.id} step ${i + 1} is empty`);
    mix(s, L.id + '.' + i);
  });
  LESSONS.push(L);
  return L;
};

/* steps */
ctx.learn = (title, html, o = {}) => Object.assign({ t: 'learn', title, html }, o);
ctx.mc = (q, opts, a, sol, why, o = {}) => Object.assign({ t: 'mc', q, opts, a, sol, why: why || undefined }, o);
ctx.multi = (q, opts, a, sol, o = {}) => Object.assign({ t: 'multi', q, opts, a, sol }, o);
ctx.open = (q, model, o = {}) => Object.assign({ t: 'open', q, model }, o);

/* html helpers */
ctx.P = (...ps) => ps.map((p) => `<p>${p}</p>`).join('');
ctx.UL = (items) => '<ul>' + items.map((x) => `<li>${x}</li>`).join('') + '</ul>';
ctx.OL = (items) => '<ol>' + items.map((x) => `<li>${x}</li>`).join('') + '</ol>';
ctx.KEY = (t) => `<p class="key">${t}</p>`;
ctx.EX = (title, html) => `<div class="ex"><b>${title}</b>${html}</div>`;
ctx.tbl = (caption, head, rows, o = {}) => {
  let h = `<div class="tbl-wrap"><table class="ft wrap left${o.cls ? ' ' + o.cls : ''}">`;
  if (caption) h += `<caption>${caption}</caption>`;
  if (head) h += '<thead><tr>' + head.map((c) => `<th>${c}</th>`).join('') + '</tr></thead>';
  /* data-h: on narrow screens each row becomes a card and every cell shows its column name */
  const dh = (j) => (head ? ` data-h="${String(head[j]).replace(/<[^>]+>/g, '').replace(/"/g, '&quot;')}"` : '');
  h += '<tbody>' + rows.map((r) => '<tr>' + r.map((c, j) => {
    const tag = (o.rowHead && j === 0) ? 'th' : 'td';
    return `<${tag}${dh(j)}>${c}</${tag}>`;
  }).join('') + '</tr>').join('') + '</tbody>';
  return h + '</table></div>';
};

vm.createContext(ctx);
const files = fs.readdirSync(path.join(HERE, 'content')).filter((f) => /^c\d.*\.js$/.test(f) && (WITH_FINAL || !/^c3/.test(f))).sort();
for (const f of files) {
  const code = fs.readFileSync(path.join(HERE, 'content', f), 'utf8');
  vm.runInContext(code, ctx, { filename: f, timeout: 5000 });
}

/* glossary: every lesson's terms, grouped by part, in lesson order */
if (!REFS.terms) {
  let h = '<div class="gl">', part = null;
  LESSONS.forEach((L) => {
    if (!L.terms || !L.terms.length) return;
    if (L.part !== part) { part = L.part; h += `<h3>${part}</h3>`; }
    L.terms.forEach(([term, def, src]) => {
      h += `<div class="row"><b>${term}</b><span>${def}${src ? `<span class="pg">${src}</span>` : ''}</span></div>`;
    });
  });
  REFS.terms = h + '</div>';
}

/* ---------- write ---------- */
/* anchors are verbatim book phrases for check.js only: keep them out of the public page */
const data = 'const LESSONS = ' + JSON.stringify(LESSONS, (k, v) => (k === 'anc' ? undefined : v)) + ';\nconst REFS = ' + JSON.stringify(REFS) + ';';
const safe = data.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const tpl = fs.readFileSync(path.join(HERE, 'engine.html'), 'utf8');
if (!tpl.includes('/*__DATA__*/')) throw new Error('template marker missing');
fs.writeFileSync(out, tpl.replace('/*__DATA__*/', () => safe), 'utf8');
fs.writeFileSync(path.join(HERE, 'lessons.json'), JSON.stringify({ LESSONS, REFS }, null, 1), 'utf8');
const steps = LESSONS.reduce((a, l) => a + l.steps.length, 0);
const ex = LESSONS.reduce((a, l) => a + l.steps.filter((s) => s.t !== 'learn').length, 0);
console.log(`files ${files.length}; lessons ${LESSONS.length}; steps ${steps} (questions ${ex}); ${Math.round(fs.statSync(out).size / 1024)} KB -> ${out}`);
