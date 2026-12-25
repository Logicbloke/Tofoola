import { PHASES, MAX_MONTHS } from './phases.js';
import { UI, LANGS } from './i18n.js';

const STORE_KEY = 'tofoola.v1';
const DAY = 86400000;
const DOMAINS = ['motor', 'cognitive', 'language', 'social', 'tips'];
const ICONS = { motor: '🤸', cognitive: '🧠', language: '💬', social: '💛', tips: '🌱' };
const $ = (id) => document.getElementById(id);

// ---------- state ----------
function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY)) || {};
    return { children: Array.isArray(s.children) ? s.children : [], activeId: s.activeId || null, lang: s.lang || null };
  } catch {
    return { children: [], activeId: null, lang: null };
  }
}
const state = loadState();
const saveState = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* private mode */ } };

function detectLang() {
  for (const l of navigator.languages || [navigator.language || 'en']) {
    const code = l.toLowerCase().split('-')[0];
    if (LANGS[code]) return code;
  }
  return 'en';
}
let lang = LANGS[state.lang] ? state.lang : detectLang();
let viewIndex = null; // null = follow the child's current phase
const contentCache = {};
let content = null;

// ---------- i18n helpers ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function t(key, vars = {}) {
  const s = UI[lang][key] ?? UI.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
}
function unit(u, n) {
  const forms = UI[lang].units[u];
  const tpl = forms[new Intl.PluralRules(lang).select(n)] ?? forms.other;
  return tpl.replace('{n}', n);
}
const joinParts = (parts) => new Intl.ListFormat(lang, { style: 'long', type: 'conjunction' }).format(parts);
const fmtDate = (d) => new Intl.DateTimeFormat(LANGS[lang].locale, { day: 'numeric', month: lang === 'ar' ? 'long' : 'short', year: 'numeric', timeZone: 'UTC' }).format(d);
function relDays(days) {
  const rtf = new Intl.RelativeTimeFormat(LANGS[lang].locale, { numeric: 'always' });
  const a = Math.abs(days), s = Math.sign(days) || 1;
  if (a < 14) return rtf.format(s * a, 'day');
  if (a < 61) return rtf.format(s * Math.round(a / 7), 'week');
  if (a < 730) return rtf.format(s * Math.round(a / 30.44), 'month');
  return rtf.format(s * Math.round(a / 365.25), 'year');
}
function rangeLabel(p) {
  const named = UI[lang].rangeNames?.[p.start + '-' + p.end];
  if (named) return named;
  const inMonths = p.end <= 24;
  const f = (x) => { if (inMonths) return String(x); const y = Math.floor(x / 12); return x % 12 === 6 ? y + '½' : String(y); };
  // pick the unit word that agrees with the upper bound ("0–1 month", "4–6 months")
  const forms = UI[lang].units[inMonths ? 'm' : 'y'];
  const form = forms[new Intl.PluralRules(lang).select(inMonths ? p.end : Math.floor(p.end / 12))];
  const tpl = form && form.includes('{n}') ? form : forms.other;
  return tpl.replace('{n}', t('range', { a: f(p.start), b: f(p.end) }));
}

// ---------- date maths (all in UTC calendar days) ----------
const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const today = () => { const n = new Date(); return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())); };
const isoLocal = (yearsAhead = 0) => { const n = new Date(); n.setFullYear(n.getFullYear() + yearsAhead); return [n.getFullYear(), String(n.getMonth() + 1).padStart(2, '0'), String(n.getDate()).padStart(2, '0')].join('-'); };
function addMonths(date, n) {
  const y = date.getUTCFullYear(), m = date.getUTCMonth() + n, d = date.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d, last)));
}
function ageOf(birth, now) {
  let months = (now.getUTCFullYear() - birth.getUTCFullYear()) * 12 + now.getUTCMonth() - birth.getUTCMonth();
  if (addMonths(birth, months) > now) months--;
  return { months, days: Math.round((now - addMonths(birth, months)) / DAY), totalDays: Math.round((now - birth) / DAY) };
}
function fmtAge(a) {
  if (a.totalDays === 0) return t('bornToday');
  const parts = [];
  if (a.months < 1) {
    const w = Math.floor(a.days / 7), d = a.days % 7;
    if (w) parts.push(unit('w', w));
    if (d) parts.push(unit('d', d));
  } else if (a.months < 24) {
    parts.push(unit('m', a.months));
    if (a.days) parts.push(unit('d', a.days));
  } else {
    parts.push(unit('y', Math.floor(a.months / 12)));
    if (a.months % 12) parts.push(unit('m', a.months % 12));
  }
  return joinParts(parts);
}
function fmtAgeSub(a) {
  if (a.totalDays < 7) return '';
  if (a.months < 24) return unit('w', Math.floor(a.totalDays / 7)) + ' · ' + unit('d', a.totalDays);
  return unit('m', a.months) + ' · ' + unit('d', a.totalDays);
}
const phaseIndexFor = (months) => (months >= MAX_MONTHS ? -1 : PHASES.findIndex((p) => months >= p.start && months < p.end));
// Where a child is today: not born yet (a due date), in a phase (cur), or past the last phase.
function whereIs(child) {
  const birth = parseDate(child.birth), now = today();
  const daysLeft = Math.round((birth - now) / DAY);
  const unborn = daysLeft > 0;
  const age = unborn ? null : ageOf(birth, now);
  const cur = unborn ? -1 : phaseIndexFor(age.months);
  const home = unborn ? 0 : cur === -1 ? PHASES.length - 1 : cur;
  return { birth, now, daysLeft, unborn, age, cur, home };
}

// ---------- rendering ----------
const activeChild = () => state.children.find((c) => c.id === state.activeId) || state.children[0] || null;

function applyStaticText() {
  const html = document.documentElement;
  html.lang = lang;
  html.dir = LANGS[lang].dir;
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-label]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nLabel)); el.title = t(el.dataset.i18nLabel); });
  $('childName').placeholder = t('namePh');
  document.title = 'Tofoola – ' + t('tagline');
}

function renderChildren() {
  const active = activeChild();
  const chips = state.children.map((c) =>
    '<button type="button" class="chip' + (active && c.id === active.id ? ' active' : '') + '" data-child="' + esc(c.id) + '" aria-pressed="' + (active && c.id === active.id) + '">' + esc(c.name) + '</button>').join('');
  const edit = active ? '<button type="button" class="chip icon" id="editChild" aria-label="' + esc(t('editChild', { name: active.name })) + '" title="' + esc(t('editChild', { name: active.name })) + '">✎</button>' : '';
  $('children').innerHTML = chips + edit + '<button type="button" class="chip add" id="addChild">+ ' + esc(t('addChild')) + '</button>';
  $('children').hidden = state.children.length === 0;
}

function render() {
  applyStaticText();
  renderChildren();
  const child = activeChild();
  $('welcome').hidden = !!child;
  $('app').hidden = !child;
  if (!child) return;

  const { birth, now, daysLeft, unborn, age, cur, home } = whereIs(child);
  const idx = viewIndex ?? home;
  const p = PHASES[idx];
  const beyond = !unborn && cur === -1;

  $('heroName').textContent = child.name;
  if (unborn) {
    // countdown to the due date, with the pregnancy week when it is within 40 weeks
    const parts = [];
    if (daysLeft >= 7) parts.push(unit('w', Math.floor(daysLeft / 7)));
    if (daysLeft % 7) parts.push(unit('d', daysLeft % 7));
    $('heroAge').textContent = joinParts(parts);
    const week = daysLeft <= 280 ? Math.min(40, Math.floor((280 - daysLeft) / 7) + 1) : null;
    $('heroSub').textContent = t('untilDue') + (week ? ' · ' + t('pregWeek', { n: week }) : '');
    $('heroBorn').textContent = t('due', { date: fmtDate(birth) });
  } else {
    $('heroAge').textContent = fmtAge(age);
    $('heroSub').textContent = fmtAgeSub(age);
    $('heroBorn').textContent = t('born', { date: fmtDate(birth) });
  }
  $('heroNote').hidden = !beyond;
  $('heroNote').textContent = beyond ? t('beyond', { name: child.name }) : '';

  // timeline
  $('timeline').innerHTML = PHASES.map((ph, i) =>
    '<button type="button" class="seg stage-' + ph.stage + (i === idx ? ' selected' : '') + (i === cur ? ' current' : '') + (beyond || (cur !== -1 && i < cur) ? ' past' : '') +
    '" data-idx="' + i + '" aria-label="' + esc(rangeLabel(ph)) + '" title="' + esc(rangeLabel(ph)) + '"' + (i === idx ? ' aria-current="true"' : '') + '></button>').join('');
  const sel = $('timeline').querySelector('.selected');
  if (sel) $('timeline').scrollTo({ left: sel.offsetLeft - $('timeline').clientWidth / 2 + sel.offsetWidth / 2, behavior: 'smooth' });

  // pager
  $('prev').disabled = idx === 0;
  $('next').disabled = idx === PHASES.length - 1;
  $('stageTag').textContent = UI[lang].stages[p.stage];
  $('stageTag').className = 'stage-tag stage-' + p.stage;
  $('rangeLabel').textContent = rangeLabel(p);
  $('phaseCount').textContent = t('phaseOf', { n: idx + 1, total: PHASES.length });

  // phase card
  const start = addMonths(birth, p.start), end = addMonths(birth, p.end);
  const lastDay = new Date(end - DAY);
  let status;
  if (idx === cur) status = '<span class="badge now">' + esc(t('now')) + '</span>';
  else if (start > now) status = '<span class="badge">' + esc(t('starts', { rel: relDays(Math.round((start - now) / DAY)) })) + '</span>';
  else status = '<span class="badge">' + esc(t('ended', { rel: relDays(Math.round((lastDay - now) / DAY)) })) + '</span>';
  const progress = idx === cur ? '<div class="progress" role="presentation"><span style="inline-size:' + Math.round(((now - start) / (end - start)) * 100) + '%"></span></div>' : '';
  const c = (content && content[p.id]) || null;
  const body = c
    ? '<h2>' + esc(c.title) + '</h2><p class="summary">' + esc(c.summary) + '</p>' +
      DOMAINS.map((d) => '<section class="domain domain-' + d + '"><h3><span aria-hidden="true">' + ICONS[d] + '</span> ' + esc(UI[lang].domains[d]) + '</h3><p>' + esc(c[d]) + '</p></section>').join('')
    : '<p class="summary">…</p>';
  $('phase').className = 'phase card stage-' + p.stage;
  $('phase').innerHTML =
    '<div class="phase-meta">' + status + '<span class="dates">' + esc(fmtDate(start)) + ' – ' + esc(fmtDate(lastDay)) + '</span></div>' + progress + body;
  $('todayBtn').hidden = viewIndex === null;
}

async function loadContent() {
  const wanted = lang;
  if (!contentCache[wanted]) {
    try {
      const res = await fetch('content/' + wanted + '.json');
      if (!res.ok) throw new Error(res.status);
      contentCache[wanted] = await res.json();
    } catch {
      if (wanted !== 'en') {
        try { contentCache[wanted] = await (await fetch('content/en.json')).json(); } catch { /* offline, nothing cached */ }
      }
    }
  }
  if (wanted === lang) { content = contentCache[wanted] || null; render(); }
}

// ---------- actions ----------
function step(delta) {
  const child = activeChild();
  if (!child) return;
  const { home } = whereIs(child);
  const next = Math.min(PHASES.length - 1, Math.max(0, (viewIndex ?? home) + delta));
  viewIndex = next === home ? null : next;
  render();
}
function goTo(i) {
  viewIndex = i === whereIs(activeChild()).home ? null : i;
  render();
}

let editingId = null;
function openDialog(child) {
  editingId = child ? child.id : null;
  $('dialogTitle').textContent = child ? t('editChild', { name: child.name }) : t('addChild');
  $('childName').value = child ? child.name : '';
  $('childBirth').value = child ? child.birth : '';
  $('childBirth').max = isoLocal(1); // up to a year ahead, for a due date
  $('childBirth').min = '1900-01-01';
  $('removeChild').hidden = !child;
  $('formError').hidden = true;
  $('childDialog').showModal();
}
function submitDialog(e) {
  e.preventDefault();
  const birth = $('childBirth').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birth) || birth > isoLocal(1) || birth < '1900-01-01' || isNaN(parseDate(birth))) {
    $('formError').textContent = t('invalidDate');
    $('formError').hidden = false;
    return;
  }
  const name = $('childName').value.trim() || t('defaultName');
  if (editingId) {
    Object.assign(state.children.find((c) => c.id === editingId), { name, birth });
  } else {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    state.children.push({ id, name, birth });
    state.activeId = id;
  }
  viewIndex = null;
  saveState();
  $('childDialog').close();
  render();
}
function removeChild() {
  const child = state.children.find((c) => c.id === editingId);
  if (!child || !confirm(t('confirmRemove', { name: child.name }))) return;
  state.children = state.children.filter((c) => c.id !== editingId);
  state.activeId = state.children[0]?.id || null;
  viewIndex = null;
  saveState();
  $('childDialog').close();
  render();
}

// ---------- wiring ----------
function init() {
  const sel = $('lang');
  sel.innerHTML = Object.entries(LANGS).map(([k, v]) => '<option value="' + k + '">' + v.label + '</option>').join('');
  sel.value = lang;
  sel.addEventListener('change', () => { lang = sel.value; state.lang = lang; saveState(); content = contentCache[lang] || content; render(); loadContent(); });

  $('children').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'addChild') openDialog(null);
    else if (b.id === 'editChild') openDialog(activeChild());
    else if (b.dataset.child) { state.activeId = b.dataset.child; viewIndex = null; saveState(); render(); }
  });
  $('welcomeAdd').addEventListener('click', () => openDialog(null));
  $('childForm').addEventListener('submit', submitDialog);
  $('cancelChild').addEventListener('click', () => $('childDialog').close());
  $('removeChild').addEventListener('click', removeChild);

  $('prev').addEventListener('click', () => step(-1));
  $('next').addEventListener('click', () => step(1));
  $('todayBtn').addEventListener('click', () => { viewIndex = null; render(); });
  $('timeline').addEventListener('click', (e) => { const b = e.target.closest('.seg'); if (b) goTo(Number(b.dataset.idx)); });

  document.addEventListener('keydown', (e) => {
    if ($('childDialog').open || e.target.matches('input, select, textarea')) return;
    const fwd = LANGS[lang].dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const back = LANGS[lang].dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === fwd) step(1);
    else if (e.key === back) step(-1);
  });

  let touch = null;
  $('phase').addEventListener('touchstart', (e) => { touch = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  $('phase').addEventListener('touchend', (e) => {
    if (!touch) return;
    const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y;
    touch = null;
    if (Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
    const dir = dx < 0 ? 1 : -1;
    step(LANGS[lang].dir === 'rtl' ? -dir : dir);
  }, { passive: true });

  // refresh the age when the app comes back to the foreground (e.g. the next day)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

  let installEvent = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; $('install').hidden = false; });
  $('install').addEventListener('click', async () => { if (!installEvent) return; installEvent.prompt(); await installEvent.userChoice; installEvent = null; $('install').hidden = true; });
  window.addEventListener('appinstalled', () => { $('install').hidden = true; });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  render();
  loadContent();
}
init();
