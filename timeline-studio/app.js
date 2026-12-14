/* Timeline Studio — aplicación local de timelines / Gantt.
 * Sin dependencias. Guarda cada proyecto como <nombre>.timeline.json en una carpeta
 * local (File System Access API) o, como alternativa, en el almacenamiento del navegador.
 */
'use strict';

/* ================================================================ utilidades */
const FILE_EXT = '.timeline.json';
const DAY_MS = 864e5;
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MONTHS_S = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const WD = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r1 = n => Math.round(n * 10) / 10;

const isISO = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
function toDay(s) { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY_MS); }
function fromDay(n) { return new Date(n * DAY_MS).toISOString().slice(0, 10); }
function todayDay() { const d = new Date(); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS); }
function ymd(n) { const d = new Date(n * DAY_MS); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCDay()]; }
function dayOf(y, m, d) { return Math.round(Date.UTC(y, m, d) / DAY_MS); }
function dShort(n) { const [, m, d] = ymd(n); return `${d} ${MONTHS_S[m]}`; }
function dFull(n) { const [y, m, d] = ymd(n); return `${d} ${MONTHS_S[m]} ${y}`; }
function dateRange(s, e) {
  if (s === e) return dShort(s);
  const [ys, ms, ds] = ymd(s), [ye, me, de] = ymd(e);
  if (ys !== ye) return `${ds} ${MONTHS_S[ms]} ${ys} – ${de} ${MONTHS_S[me]} ${ye}`;
  if (ms === me) return `${ds}–${de} ${MONTHS_S[ms]}`;
  return `${ds} ${MONTHS_S[ms]} – ${de} ${MONTHS_S[me]}`;
}

/* Unidades de la escala de tiempo */
function unitStart(n, u) {
  const [y, m, , wd] = ymd(n);
  switch (u) {
    case 'day': return n;
    case 'week': return n - ((wd + 6) % 7); // semanas comienzan en lunes
    case 'month': return dayOf(y, m, 1);
    case 'quarter': return dayOf(y, m - (m % 3), 1);
    case 'year': return dayOf(y, 0, 1);
  }
  return n;
}
function unitNext(n, u) {
  const s = unitStart(n, u); const [y, m] = ymd(s);
  switch (u) {
    case 'day': return s + 1;
    case 'week': return s + 7;
    case 'month': return dayOf(y, m + 1, 1);
    case 'quarter': return dayOf(y, m + 3, 1);
    case 'year': return dayOf(y + 1, 0, 1);
  }
  return s + 1;
}
const UNITS = ['day', 'week', 'month', 'quarter', 'year'];
const UNIT_DAYS = { day: 1, week: 7, month: 30.4, quarter: 91.3, year: 365.25 };
const MAJOR = { day: 'month', week: 'month', month: 'year', quarter: 'year', year: null };
function autoUnit(span) {
  if (span <= 35) return 'day';
  if (span <= 150) return 'week';
  if (span <= 640) return 'month';
  if (span <= 1900) return 'quarter';
  return 'year';
}

function lum(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 0;
  const v = parseInt(m[1], 16); const c = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map(x => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; });
  return .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
}
const onColor = hex => lum(hex) > .22 ? '#111827' : '#ffffff';

const measureCtx = document.createElement('canvas').getContext('2d');
function textW(t, size, weight, font) { measureCtx.font = `${weight || 400} ${size}px ${font}`; return measureCtx.measureText(t).width; }
function wrapText(text, maxW, size, weight, font, maxLines = 3) {
  const words = String(text || '').split(/\s+/).filter(Boolean); const lines = []; let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (!cur || textW(t, size, weight, font) <= maxW) cur = t; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] += '…'; }
  return lines;
}
/* Asignación codiciosa de niveles para evitar solapes (etiquetas / barras compactas) */
function pack(spans, gap = 8) {
  const ends = [];
  for (const s of spans) {
    let k = ends.findIndex(e => e <= s.a);
    if (k < 0) { k = ends.length; ends.push(0); }
    ends[k] = s.b + gap; s.level = k;
  }
  return ends.length;
}

/* ================================================================ temas */
const THEMES = {
  oceano: { name: 'Océano', bg: '#ffffff', text: '#1f2937', muted: '#6b7280', grid: '#e5e7eb', laneA: '#f6f8fb', laneB: '#ffffff', s1: '#1e3a5f', s1t: '#ffffff', s2: '#e6edf5', s2t: '#1e3a5f', today: '#e11d48', ms: '#1e3a5f', palette: ['#2563eb', '#0d9488', '#7c3aed', '#ea580c', '#db2777', '#0891b2', '#65a30d', '#475569'] },
  corporativo: { name: 'Corporativo', bg: '#ffffff', text: '#111827', muted: '#6b7280', grid: '#e5e7eb', laneA: '#f3f4f6', laneB: '#ffffff', s1: '#111827', s1t: '#ffffff', s2: '#e5e7eb', s2t: '#111827', today: '#dc2626', ms: '#111827', palette: ['#1f4e79', '#2e75b6', '#c55a11', '#548235', '#7030a0', '#bf9000', '#4472c4', '#595959'] },
  atardecer: { name: 'Atardecer', bg: '#fffaf5', text: '#3b2f2f', muted: '#8a7565', grid: '#f0e2d5', laneA: '#fdf1e6', laneB: '#fffaf5', s1: '#9a3412', s1t: '#ffffff', s2: '#fde3cf', s2t: '#7c2d12', today: '#be123c', ms: '#9a3412', palette: ['#ea580c', '#d97706', '#be123c', '#9333ea', '#0f766e', '#a16207', '#c2410c', '#78716c'] },
  bosque: { name: 'Bosque', bg: '#ffffff', text: '#1c2b22', muted: '#6b7a70', grid: '#e3ebe5', laneA: '#f3f8f4', laneB: '#ffffff', s1: '#14532d', s1t: '#ffffff', s2: '#dcefe2', s2t: '#14532d', today: '#dc2626', ms: '#14532d', palette: ['#15803d', '#0f766e', '#4d7c0f', '#b45309', '#1d4ed8', '#9d174d', '#0e7490', '#57534e'] },
  oscuro: { name: 'Oscuro', bg: '#0f172a', text: '#e2e8f0', muted: '#94a3b8', grid: '#1e293b', laneA: '#131d33', laneB: '#0f172a', s1: '#1e293b', s1t: '#e2e8f0', s2: '#334155', s2t: '#e2e8f0', today: '#f43f5e', ms: '#fbbf24', palette: ['#38bdf8', '#34d399', '#a78bfa', '#fb923c', '#f472b6', '#facc15', '#4ade80', '#94a3b8'] },
};
const FONTS = {
  sistema: { name: 'Sans (sistema)', css: '"Segoe UI", system-ui, -apple-system, Roboto, Helvetica, Arial, sans-serif' },
  serif: { name: 'Serif', css: 'Georgia, Cambria, "Times New Roman", serif' },
  mono: { name: 'Monoespaciada', css: 'Consolas, "SF Mono", Menlo, monospace' },
};

/* ================================================================ modelo */
function defaultSettings() {
  return { theme: 'oceano', font: 'sistema', scale: 'auto', layout: 'gantt', shape: 'rounded', showToday: true, showDates: true, showProgress: true, showTitle: true, rangeStart: '', rangeEnd: '' };
}
function newProject(title) {
  return { app: 'timeline-studio', version: 1, title: title || 'Nuevo proyecto', subtitle: '', settings: defaultSettings(), lanes: [], items: [], updated: new Date().toISOString() };
}
function normalize(p) {
  p = p && typeof p === 'object' ? p : {};
  p.app = 'timeline-studio'; p.version = 1;
  p.title = p.title || 'Sin título'; p.subtitle = p.subtitle || '';
  p.settings = { ...defaultSettings(), ...(p.settings || {}) };
  p.lanes = (Array.isArray(p.lanes) ? p.lanes : []).filter(l => l && typeof l === 'object');
  p.lanes.forEach(l => { l.id = l.id || uid(); l.name = l.name || 'Carril'; l.color = l.color || null; });
  p.items = (Array.isArray(p.items) ? p.items : []).filter(i => i && isISO(i.start));
  p.items.forEach(i => {
    i.id = i.id || uid();
    i.type = i.type === 'milestone' ? 'milestone' : 'task';
    i.name = i.name || '';
    if (i.type === 'task' && (!isISO(i.end) || toDay(i.end) < toDay(i.start))) i.end = i.start;
    if (i.type === 'milestone') i.end = i.start;
    i.progress = clamp(Math.round(+i.progress || 0), 0, 100);
    i.lane = i.lane || '';
    i.color = i.color || null;
  });
  return p;
}
function sampleProject() {
  const m = unitStart(todayDay(), 'month') - 14; const d = o => fromDay(m + o);
  const L = ['Planificación', 'Diseño', 'Desarrollo', 'Lanzamiento'].map(name => ({ id: uid(), name, color: null }));
  const p = newProject('Lanzamiento de plataforma');
  p.subtitle = 'Plan maestro del proyecto';
  p.lanes = L;
  const t = (name, s, e, lane, progress = 0) => ({ id: uid(), type: 'task', name, start: d(s), end: d(e), lane: lane.id, progress, color: null });
  const ms = (name, s, lane) => ({ id: uid(), type: 'milestone', name, start: d(s), end: d(s), lane: lane ? lane.id : '', progress: 0, color: null });
  p.items = [
    ms('Arranque', 0, null), ms('Aprobación ejecutiva', 34, null), ms('Go-live', 150, null),
    t('Levantamiento de requisitos', 0, 20, L[0], 100), t('Plan de proyecto', 14, 33, L[0], 100), t('Presupuesto', 21, 34, L[0], 80),
    t('Investigación de usuarios', 28, 55, L[1], 60), t('Prototipos', 49, 84, L[1], 30), ms('Diseño final', 84, L[1]),
    t('Arquitectura', 42, 63, L[2], 40), t('Sprint 1', 63, 84, L[2]), t('Sprint 2', 84, 105, L[2]), t('Sprint 3', 105, 126, L[2]), t('Pruebas QA', 119, 143, L[2]),
    t('Campaña de comunicación', 112, 150, L[3]), t('Capacitación', 133, 148, L[3]), ms('Lanzamiento público', 157, L[3]),
  ];
  return p;
}

/* ================================================================ almacenamiento */
const idb = {
  db: null,
  async open() {
    if (this.db) return this.db;
    this.db = await new Promise((res, rej) => {
      const r = indexedDB.open('timeline-studio', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    return this.db;
  },
  async get(k) { const db = await this.open(); return new Promise((res, rej) => { const r = db.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  async set(k, v) { const db = await this.open(); return new Promise((res, rej) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }); },
};

class FolderStore {
  constructor(dir) { this.dir = dir; this.kind = 'folder'; this.name = dir.name || 'Carpeta'; }
  async list() {
    const out = [];
    for await (const [name, h] of this.dir.entries()) {
      if (h.kind !== 'file' || !name.endsWith(FILE_EXT)) continue;
      try {
        const f = await h.getFile(); const j = JSON.parse(await f.text());
        out.push({ file: name, title: j.title || name, updated: j.updated || new Date(f.lastModified).toISOString() });
      } catch { out.push({ file: name, title: name, updated: '', broken: true }); }
    }
    return out;
  }
  async read(file) { const h = await this.dir.getFileHandle(file); return JSON.parse(await (await h.getFile()).text()); }
  async write(file, data) {
    const h = await this.dir.getFileHandle(file, { create: true });
    const w = await h.createWritable(); await w.write(JSON.stringify(data, null, 2)); await w.close();
  }
  async remove(file) { await this.dir.removeEntry(file); }
  async exists(file) { try { await this.dir.getFileHandle(file); return true; } catch { return false; } }
}
class LocalStore {
  constructor() { this.kind = 'local'; this.name = 'Navegador'; }
  _all() { try { return JSON.parse(localStorage.getItem('ts:projects') || '{}'); } catch { return {}; } }
  _save(a) { localStorage.setItem('ts:projects', JSON.stringify(a)); }
  async list() { return Object.entries(this._all()).map(([file, j]) => ({ file, title: j.title || file, updated: j.updated || '' })); }
  async read(f) { const j = this._all()[f]; if (!j) throw new Error('El proyecto no existe'); return j; }
  async write(f, d) { const a = this._all(); a[f] = d; this._save(a); }
  async remove(f) { const a = this._all(); delete a[f]; this._save(a); }
  async exists(f) { return f in this._all(); }
}
const fsSupported = 'showDirectoryPicker' in window;

/* ================================================================ estado */
const S = {
  store: null, projects: [], file: null, p: null, sel: null, tab: 'items',
  undo: [], redo: [], snap: null, saveTimer: null, pendingDir: null,
  drag: null, dragRange: null, geom: null,
};

function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, err ? 5000 : 2600);
}
function setStatus(txt, err = false) { const s = $('#saveStatus'); s.textContent = txt; s.classList.toggle('err', err); }

/* ================================================================ arranque / carpeta */
async function init() {
  bindUI();
  const mode = localStorage.getItem('ts:mode');
  if (mode === 'folder' && fsSupported) {
    try {
      const h = await idb.get('dir');
      if (h) {
        const perm = h.queryPermission ? await h.queryPermission({ mode: 'readwrite' }) : 'granted';
        if (perm === 'granted') return useStore(new FolderStore(h));
        S.pendingDir = h;
      }
    } catch (e) { console.warn(e); }
  } else if (mode === 'local') {
    return useStore(new LocalStore());
  }
  renderFolderStatus(); renderProjectList(); showWelcome();
}

async function connectFolder() {
  if (!fsSupported) { toast('Este navegador no permite conectar carpetas. Usa Chrome o Edge.', true); return; }
  try {
    const h = await window.showDirectoryPicker({ id: 'timeline-studio', mode: 'readwrite' });
    if (h.requestPermission && (await h.requestPermission({ mode: 'readwrite' })) !== 'granted') { toast('Se necesita permiso de escritura en la carpeta.', true); return; }
    await flushSave();
    try { await idb.set('dir', h); } catch (e) { console.warn('No se pudo recordar la carpeta', e); }
    localStorage.setItem('ts:mode', 'folder');
    S.pendingDir = null;
    await useStore(new FolderStore(h));
    toast(`Carpeta conectada: ${h.name || 'lista'}`);
  } catch (e) { if (e.name !== 'AbortError') toast('No se pudo abrir la carpeta: ' + e.message, true); }
}
async function reconnectFolder() {
  const h = S.pendingDir; if (!h) return connectFolder();
  try {
    if ((await h.requestPermission({ mode: 'readwrite' })) === 'granted') { S.pendingDir = null; await useStore(new FolderStore(h)); }
    else toast('Permiso denegado.', true);
  } catch (e) { toast('No se pudo reconectar: ' + e.message, true); }
}
async function useLocal() {
  await flushSave();
  localStorage.setItem('ts:mode', 'local');
  await useStore(new LocalStore());
}

async function useStore(store) {
  S.store = store; S.file = null; S.p = null;
  renderFolderStatus();
  await refreshList();
  const last = localStorage.getItem('ts:last:' + store.kind + ':' + store.name);
  const target = S.projects.find(p => p.file === last && !p.broken) || S.projects.find(p => !p.broken);
  if (target) await openProject(target.file); else showWelcome();
}

async function refreshList() {
  if (!S.store) { S.projects = []; renderProjectList(); return; }
  try { S.projects = await S.store.list(); }
  catch (e) { S.projects = []; toast('No se pudo leer la carpeta: ' + e.message, true); }
  S.projects.sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
  renderProjectList();
}

/* ================================================================ proyectos */
function slug(t) {
  return (t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'proyecto';
}
async function uniqueFile(base) {
  let f = base + FILE_EXT, i = 2;
  while (await S.store.exists(f)) f = `${base}-${i++}${FILE_EXT}`;
  return f;
}
async function createProject(title, data) {
  if (!S.store) { toast('Primero conecta una carpeta o elige usar el navegador.', true); return; }
  await flushSave();
  const p = normalize(data || newProject(title)); p.title = title || p.title;
  p.updated = new Date().toISOString();
  const file = await uniqueFile(slug(p.title));
  try { await S.store.write(file, p); } catch (e) { toast('No se pudo crear el archivo: ' + e.message, true); return; }
  await refreshList(); await openProject(file);
}
async function openProject(file) {
  await flushSave();
  try {
    const p = normalize(await S.store.read(file));
    S.file = file; S.p = p; S.sel = null; S.undo = []; S.redo = []; S.snap = JSON.stringify(p);
    localStorage.setItem('ts:last:' + S.store.kind + ':' + S.store.name, file);
    $('#welcome').hidden = true; $('#editor').hidden = false;
    setStatus(S.store.kind === 'folder' ? 'Guardado en carpeta' : 'Guardado en navegador');
    renderAll();
  } catch (e) { toast(`No se pudo abrir ${file}: ${e.message}`, true); }
}
async function duplicateProject() {
  if (!S.p) return;
  commit();
  const copy = JSON.parse(JSON.stringify(S.p));
  await createProject(S.p.title + ' (copia)', copy);
}
async function deleteProject() {
  if (!S.p) return;
  const where = S.store.kind === 'folder' ? `de la carpeta "${S.store.name}"` : 'del navegador';
  if (!confirm(`¿Eliminar "${S.p.title}"?\nSe borrará el archivo ${S.file} ${where}.`)) return;
  clearTimeout(S.saveTimer); S.saveTimer = null;
  try { await S.store.remove(S.file); } catch (e) { toast('No se pudo eliminar: ' + e.message, true); return; }
  S.file = null; S.p = null;
  await refreshList();
  const next = S.projects.find(p => !p.broken);
  if (next) await openProject(next.file); else showWelcome();
  toast('Proyecto eliminado');
}

/* ================================================================ cambios, historial y guardado */
function commit() {
  if (!S.p) return;
  const s = JSON.stringify(S.p); if (s === S.snap) return;
  S.undo.push(S.snap); if (S.undo.length > 200) S.undo.shift();
  S.redo = []; S.snap = s; updateUndoButtons();
}
function changed({ panel = true } = {}) { commit(); if (panel) renderPanel(); renderChart(); scheduleSave(); }
function live() { renderChart(); scheduleSave(); }
function undo() {
  commit(); if (!S.undo.length) return;
  S.redo.push(S.snap); S.snap = S.undo.pop(); S.p = JSON.parse(S.snap); renderAll(); scheduleSave();
}
function redo() {
  if (!S.redo.length) return;
  S.undo.push(S.snap); S.snap = S.redo.pop(); S.p = JSON.parse(S.snap); renderAll(); scheduleSave();
}
function updateUndoButtons() { $('#undoBtn').disabled = !S.undo.length && (!S.p || JSON.stringify(S.p) === S.snap); $('#redoBtn').disabled = !S.redo.length; }

function scheduleSave() {
  if (!S.p) return;
  setStatus('Cambios sin guardar…'); updateUndoButtons();
  clearTimeout(S.saveTimer); S.saveTimer = setTimeout(saveNow, 600);
}
async function saveNow() {
  clearTimeout(S.saveTimer); S.saveTimer = null;
  if (!S.p || !S.file || !S.store) return;
  const data = { ...S.p, updated: new Date().toISOString() };
  try {
    await S.store.write(S.file, data);
    const t = new Date(); setStatus(`Guardado ✓ ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`);
    const entry = S.projects.find(x => x.file === S.file);
    if (entry) { entry.title = data.title; entry.updated = data.updated; renderProjectList(); }
  } catch (e) {
    setStatus('Error al guardar', true);
    toast('Error al guardar: ' + e.message + (S.store.kind === 'folder' ? ' — ¿sigue disponible la carpeta?' : ''), true);
  }
}
async function flushSave() { if (S.saveTimer) await saveNow(); }

/* ================================================================ render general */
function renderAll() {
  if (!S.p) return;
  $('#pTitle').value = S.p.title; $('#pSub').value = S.p.subtitle;
  $('#pFile').textContent = S.store.kind === 'folder' ? S.file : '';
  renderProjectList(); renderPanel(); renderChart(); updateUndoButtons();
}

function renderFolderStatus() {
  const el = $('#folderStatus'); const st = S.store;
  if (st && st.kind === 'folder') {
    el.innerHTML = `<span>📁 <strong>${esc(st.name)}</strong></span><button class="small" data-act="change">Cambiar carpeta</button><button class="small icon" data-act="reload" title="Volver a leer la carpeta">⟳</button>`;
  } else if (st && st.kind === 'local') {
    el.innerHTML = `<span>💾 <strong>Navegador</strong> (sin carpeta)</span>` + (fsSupported ? `<button class="small" data-act="change">Conectar carpeta</button>` : '');
  } else if (S.pendingDir) {
    el.innerHTML = `<button class="small primary" data-act="reconnect">Reconectar 📁 ${esc(S.pendingDir.name)}</button>`;
  } else el.innerHTML = '';
}

function relTime(iso) {
  if (!iso) return '';
  const t = new Date(iso); if (isNaN(t)) return '';
  const diff = (Date.now() - t) / 1000;
  if (diff < 60) return 'hace un momento';
  if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `hace ${Math.floor(diff / 3600)} h`;
  return dFull(Math.round(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / DAY_MS));
}
function renderProjectList() {
  const ul = $('#projectList');
  $('#newProjectBtn').disabled = !S.store; $('#sampleBtn').hidden = !S.store;
  if (!S.store) { ul.innerHTML = `<li class="empty">Conecta una carpeta para ver tus proyectos.</li>`; return; }
  if (!S.projects.length) { ul.innerHTML = `<li class="empty">No hay proyectos todavía.</li>`; return; }
  ul.innerHTML = S.projects.map(p => `<li data-file="${esc(p.file)}" class="${p.file === S.file ? 'active' : ''}" title="${esc(p.file)}">
      <div class="pl-title">${p.broken ? '⚠️ ' : ''}${esc(p.title)}</div>
      <div class="pl-meta">${p.broken ? 'Archivo dañado' : esc(relTime(p.updated))}</div></li>`).join('');
}

function showWelcome() {
  $('#editor').hidden = true; const w = $('#welcome'); w.hidden = false;
  if (S.store) {
    w.innerHTML = `<h1>Sin proyectos en ${S.store.kind === 'folder' ? `“${esc(S.store.name)}”` : 'el navegador'}</h1>
      <p>Crea tu primer timeline desde cero o empieza con un ejemplo para explorar las funciones.</p>
      <div class="cards">
        <div class="card"><h3>Proyecto en blanco</h3><p>Agrega tareas, hitos y carriles desde la tabla.</p><button class="primary" data-act="new">+ Nuevo proyecto</button></div>
        <div class="card"><h3>Proyecto de ejemplo</h3><p>Un plan de lanzamiento con 4 carriles, tareas e hitos.</p><button data-act="sample">Crear ejemplo</button></div>
      </div>`;
    return;
  }
  w.innerHTML = `<h1>Timeline Studio</h1>
    <p>Crea líneas de tiempo, diagramas de Gantt y roadmaps de aspecto profesional. Todo corre en tu navegador;
    cada proyecto se guarda como un archivo <code>.timeline.json</code> en la carpeta que elijas.</p>
    <div class="cards">
      <div class="card"><h3>📁 Conectar una carpeta</h3>
        <p>${fsSupported ? 'Recomendado. Elige una carpeta local (o sincronizada con OneDrive / Google Drive / Dropbox) donde se guardarán tus proyectos.' : 'Tu navegador no lo permite. Abre la app en Google Chrome o Microsoft Edge para usar carpetas.'}</p>
        ${S.pendingDir ? `<button class="primary" data-act="reconnect">Reconectar “${esc(S.pendingDir.name)}”</button>` : ''}
        <button class="${S.pendingDir ? '' : 'primary'}" data-act="connect" ${fsSupported ? '' : 'disabled'}>${S.pendingDir ? 'Elegir otra carpeta' : 'Elegir carpeta'}</button></div>
      <div class="card"><h3>💾 Usar el navegador</h3>
        <p>Guarda los proyectos dentro del navegador, sin carpeta. Útil para probar; puedes exportarlos a JSON cuando quieras.</p>
        <button data-act="local">Usar sin carpeta</button></div>
    </div>
    <p class="note">${S.pendingDir ? 'El navegador pide confirmar el acceso a la carpeta cada vez que abres la app.' : ''}</p>`;
}

/* ================================================================ panel inferior */
function renderPanel() {
  if (!S.p) return;
  $$('.tabs > button[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === S.tab));
  $$('.tab-actions').forEach(a => { a.hidden = a.dataset.for !== S.tab; });
  ['items', 'lanes', 'style'].forEach(t => { $('#tab-' + t).hidden = t !== S.tab; });
  if (S.tab === 'items') renderItems(); else if (S.tab === 'lanes') renderLanes(); else renderStyle();
}

const theme = () => THEMES[S.p.settings.theme] || THEMES.oceano;
function laneColor(lane, idx) { const pal = theme().palette; return lane.color || pal[idx % pal.length]; }
function itemColor(it) {
  const i = S.p.lanes.findIndex(l => l.id === it.lane);
  if (it.color) return it.color;
  if (it.type === 'milestone' && i < 0) return theme().ms;
  return i >= 0 ? laneColor(S.p.lanes[i], i) : theme().palette[0];
}
const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;

function renderItems() {
  const p = S.p; const box = $('#tab-items');
  const laneOpts = cur => opt('', '— Sin carril —', cur) + p.lanes.map(l => opt(l.id, l.name, cur)).join('');
  const rows = p.items.map((it, i) => {
    const ms = it.type === 'milestone';
    const dur = ms ? '—' : `${toDay(it.end) - toDay(it.start) + 1} d`;
    return `<tr data-id="${it.id}" class="${S.sel === it.id ? 'sel' : ''}">
      <td class="c-grip"><span class="grip" title="Arrastra para reordenar">⠿</span></td>
      <td style="width:96px"><select data-f="type">${opt('task', 'Tarea', it.type)}${opt('milestone', 'Hito', it.type)}</select></td>
      <td><input data-f="name" value="${esc(it.name)}" placeholder="Nombre"></td>
      <td style="width:140px"><input type="date" data-f="start" value="${it.start}"></td>
      <td style="width:140px"><input type="date" data-f="end" value="${ms ? '' : it.end}" ${ms ? 'disabled' : ''}></td>
      <td class="c-dur" style="width:56px">${dur}</td>
      <td style="width:170px"><select data-f="lane">${laneOpts(it.lane)}</select></td>
      <td style="width:80px"><input type="number" min="0" max="100" step="5" data-f="progress" value="${it.progress}" ${ms ? 'disabled' : ''}></td>
      <td class="c-color" style="width:78px"><input type="color" data-f="color" value="${itemColor(it)}" title="Color"><button data-act="autocolor" title="Usar color del carril"${it.color ? '' : ' hidden'}>↺</button></td>
      <td class="c-act" style="width:80px"><button data-act="dup" title="Duplicar">⧉</button><button data-act="del" title="Eliminar" class="danger">✕</button></td>
    </tr>`;
  }).join('');
  box.innerHTML = `<table class="grid"><thead><tr><th></th><th>Tipo</th><th>Nombre</th><th>Inicio</th><th>Fin</th><th>Duración</th><th>Carril</th><th>% Avance</th><th>Color</th><th></th></tr></thead>
    <tbody>${rows || `<tr class="empty-row"><td colspan="10">Sin elementos. Usa “+ Tarea” o “+ Hito”, o importa un CSV desde Excel.</td></tr>`}</tbody></table>`;
}

function renderLanes() {
  const p = S.p; const box = $('#tab-lanes');
  const rows = p.lanes.map((l, i) => {
    const n = p.items.filter(it => it.lane === l.id).length;
    return `<tr data-lane="${l.id}">
      <td class="c-grip"><span class="grip" title="Arrastra para reordenar">⠿</span></td>
      <td class="c-color" style="width:78px"><input type="color" data-lf="color" value="${laneColor(l, i)}"><button data-lact="autocolor" title="Color del tema"${l.color ? '' : ' hidden'}>↺</button></td>
      <td><input data-lf="name" value="${esc(l.name)}" placeholder="Nombre del carril"></td>
      <td class="c-dur" style="width:110px">${n} elemento${n === 1 ? '' : 's'}</td>
      <td class="c-act" style="width:60px"><button data-lact="del" class="danger" title="Eliminar carril">✕</button></td>
    </tr>`;
  }).join('');
  box.innerHTML = `<table class="grid" style="min-width:600px;max-width:900px"><thead><tr><th></th><th>Color</th><th>Carril (swimlane)</th><th>Uso</th><th></th></tr></thead>
    <tbody>${rows || `<tr class="empty-row"><td colspan="5">Sin carriles. Los carriles agrupan tareas por equipo, fase o responsable.</td></tr>`}</tbody></table>`;
}

function renderStyle() {
  const s = S.p.settings; const box = $('#tab-style');
  const themeOpts = Object.entries(THEMES).map(([k, t]) => opt(k, t.name, s.theme)).join('');
  const sw = (THEMES[s.theme] || THEMES.oceano).palette.map(c => `<span style="background:${c}"></span>`).join('');
  const chk = (k, label) => `<label class="check"><input type="checkbox" data-s="${k}"${s[k] ? ' checked' : ''}> ${label}</label>`;
  box.innerHTML = `<div class="style-form">
    <label>Tema de color<select data-s="theme">${themeOpts}</select><div class="theme-swatches">${sw}</div></label>
    <label>Tipografía<select data-s="font">${Object.entries(FONTS).map(([k, f]) => opt(k, f.name, s.font)).join('')}</select></label>
    <label>Escala de tiempo<select data-s="scale">${opt('auto', 'Automática', s.scale)}${opt('day', 'Días', s.scale)}${opt('week', 'Semanas', s.scale)}${opt('month', 'Meses', s.scale)}${opt('quarter', 'Trimestres', s.scale)}${opt('year', 'Años', s.scale)}</select></label>
    <label>Distribución<select data-s="layout">${opt('gantt', 'Gantt (una tarea por fila)', s.layout)}${opt('compact', 'Compacta (timeline)', s.layout)}</select></label>
    <label>Forma de las barras<select data-s="shape">${opt('rounded', 'Redondeada', s.shape)}${opt('square', 'Rectangular', s.shape)}${opt('pill', 'Píldora', s.shape)}</select></label>
    <label>Inicio del rango<input type="date" data-s="rangeStart" value="${esc(s.rangeStart)}"><span class="hint">Vacío = automático</span></label>
    <label>Fin del rango<input type="date" data-s="rangeEnd" value="${esc(s.rangeEnd)}"><span class="hint">Vacío = automático</span></label>
    <div></div>
    ${chk('showTitle', 'Mostrar título')}
    ${chk('showToday', 'Mostrar línea de “Hoy”')}
    ${chk('showDates', 'Mostrar fechas junto a las barras')}
    ${chk('showProgress', 'Mostrar % de avance')}
  </div>`;
}

/* ================================================================ diagrama (SVG) */
function buildChart(p, { width, interactive, fixed }) {
  const st = p.settings, th = THEMES[st.theme] || THEMES.oceano, font = (FONTS[st.font] || FONTS.sistema).css;
  const tw = (t, size, weight) => textW(t, size, weight, font);
  const W = Math.max(Math.floor(width), 720);
  const items = p.items;

  /* ----- rango y escala ----- */
  let r0, r1x, unit;
  if (fixed) ({ r0, r1: r1x, unit } = fixed);
  else {
    let lo, hi;
    if (items.length) { lo = Math.min(...items.map(i => toDay(i.start))); hi = Math.max(...items.map(i => toDay(i.end || i.start))); }
    else { lo = todayDay(); hi = lo + 90; }
    if (isISO(st.rangeStart)) lo = toDay(st.rangeStart);
    if (isISO(st.rangeEnd)) hi = Math.max(lo, toDay(st.rangeEnd));
    const span = hi - lo + 1;
    unit = st.scale === 'auto' ? autoUnit(span * 1.08) : st.scale;
    while ((span / UNIT_DAYS[unit]) > 400 && unit !== 'year') unit = UNITS[UNITS.indexOf(unit) + 1];
    const pad = Math.max(1, Math.round(span * 0.03));
    r0 = isISO(st.rangeStart) ? lo : unitStart(lo - pad, unit);
    r1x = isISO(st.rangeEnd) ? hi + 1 : unitNext(hi + pad, unit);
  }
  const days = Math.max(1, r1x - r0);

  const laneIds = new Set(p.lanes.map(l => l.id));
  const hasLanes = p.lanes.length > 0;
  const groups = [];
  if (hasLanes) {
    p.lanes.forEach((l, i) => groups.push({ id: l.id, name: l.name, color: laneColor(l, i), tasks: items.filter(it => it.type === 'task' && it.lane === l.id), ms: items.filter(it => it.type === 'milestone' && it.lane === l.id) }));
    const orphan = items.filter(it => it.type === 'task' && !laneIds.has(it.lane));
    if (orphan.length) groups.push({ id: '', name: 'Otros', color: th.muted, tasks: orphan, ms: [] });
  } else {
    groups.push({ id: '', name: '', color: th.muted, tasks: items.filter(it => it.type === 'task'), ms: [] });
  }
  const topMs = items.filter(it => it.type === 'milestone' && !laneIds.has(it.lane));

  const laneW = hasLanes ? clamp(Math.max(...groups.map(g => Math.min(tw(g.name, 13, 600), 170))) + 30, 110, 200) : 0;
  const L = 20 + laneW, R = W - 24, plotW = R - L, dayW = plotW / days;
  const X = d => L + (d - r0) * dayW;
  const colorOf = it => {
    if (it.color) return it.color;
    const i = p.lanes.findIndex(l => l.id === it.lane);
    if (i >= 0) return laneColor(p.lanes[i], i);
    return it.type === 'milestone' ? th.ms : th.palette[0];
  };
  const bg = [], grid = [], fg = [];
  const diamond = (cx, cy, r, fill, extra = '') => `<path d="M${r1(cx)} ${r1(cy - r)}L${r1(cx + r)} ${r1(cy)}L${r1(cx)} ${r1(cy + r)}L${r1(cx - r)} ${r1(cy)}Z" fill="${fill}" stroke="${th.bg}" stroke-width="1.5"${extra}/>`;
  const selStroke = id => interactive && S.sel === id;

  let y = 18;
  /* ----- título ----- */
  if (st.showTitle && (p.title || p.subtitle)) {
    if (p.title) { fg.push(`<text x="20" y="${y + 20}" font-size="22" font-weight="700" fill="${th.text}">${esc(p.title)}</text>`); y += 30; }
    if (p.subtitle) { fg.push(`<text x="20" y="${y + 14}" font-size="13.5" fill="${th.muted}">${esc(p.subtitle)}</text>`); y += 22; }
    y += 12;
  }

  /* ----- hitos generales (banda superior) ----- */
  if (topMs.length) {
    const spans = topMs.map(it => {
      const d = toDay(it.start); const cx = X(d) + dayW / 2;
      const name = it.name || '(hito)'; const date = dShort(d);
      const w = Math.max(tw(name, 12, 600), tw(date, 11, 400)) + 10;
      const a = clamp(cx - w / 2, L - laneW, R - w);
      return { it, d, cx, name, date, w, a, b: a + w };
    }).sort((u, v) => u.a - v.a);
    const levels = pack(spans, 6);
    const lvH = 30, bandH = levels * lvH + 26;
    const cy = y + bandH - 12;
    for (const s of spans) {
      const dateY = cy - 15 - s.level * lvH, nameY = dateY - 13, tx = s.a + s.w / 2;
      const c = colorOf(s.it);
      if (s.level > 0) grid.push(`<line x1="${r1(s.cx)}" y1="${dateY + 4}" x2="${r1(s.cx)}" y2="${cy - 8}" stroke="${th.muted}" stroke-width="1" stroke-dasharray="2 2"/>`);
      fg.push(`<g data-id="${s.it.id}"${interactive ? ' class="h-move" data-handle="move"' : ''}>
        <text x="${r1(tx)}" y="${nameY}" text-anchor="middle" font-size="12" font-weight="600" fill="${th.text}">${esc(s.name)}</text>
        <text x="${r1(tx)}" y="${dateY}" text-anchor="middle" font-size="11" fill="${th.muted}">${esc(s.date)}</text>
        ${diamond(s.cx, cy, 9, c, selStroke(s.it.id) ? ' stroke-dasharray="3 2"' : '')}
        ${selStroke(s.it.id) ? `<circle cx="${r1(s.cx)}" cy="${cy}" r="13" fill="none" stroke="${th.text}" stroke-dasharray="3 2"/>` : ''}
        ${interactive ? `<rect x="${r1(s.a)}" y="${nameY - 12}" width="${r1(s.w)}" height="${cy + 10 - nameY + 12}" fill="transparent"/>` : ''}</g>`);
    }
    y += bandH + 4;
  }

  /* ----- escala ----- */
  const scaleTop = y; const major = MAJOR[unit]; const h1 = major ? 24 : 0, h2 = 24;
  const majorLabel = (d, u, w) => {
    const [yy, m] = ymd(d);
    const cands = u === 'month' ? [`${MONTHS[m]} ${yy}`, `${MONTHS_S[m]} ${yy}`, `${MONTHS_S[m]} ${String(yy).slice(2)}`, MONTHS_S[m]] : [String(yy), `'${String(yy).slice(2)}`];
    return cands.find(c => tw(c, 12, 600) + 10 <= w) || '';
  };
  const minorLabel = (d, u, w) => {
    const [yy, m, dd, wd] = ymd(d);
    let cands;
    if (u === 'day') cands = [`${WD[wd]} ${dd}`, String(dd)];
    else if (u === 'week') cands = [`${dd} ${MONTHS_S[m]}`, String(dd)];
    else if (u === 'month') cands = [MONTHS_S[m], MONTHS_S[m][0].toUpperCase()];
    else if (u === 'quarter') cands = [`T${Math.floor(m / 3) + 1}`];
    else cands = [String(yy), `'${String(yy).slice(2)}`];
    return cands.find(c => tw(c, 11.5, 400) + 6 <= w) || '';
  };
  fg.push(`<rect x="${L}" y="${scaleTop}" width="${r1(plotW)}" height="${h1 + h2}" rx="5" fill="${th.s2}"/>`);
  if (major) {
    fg.push(`<path d="M${L} ${scaleTop + h1}V${scaleTop + 5}a5 5 0 0 1 5 -5H${r1(R - 5)}a5 5 0 0 1 5 5V${scaleTop + h1}Z" fill="${th.s1}"/>`);
    for (let d = unitStart(r0, major); d < r1x; d = unitNext(d, major)) {
      const a = Math.max(d, r0), b = Math.min(unitNext(d, major), r1x); const x = X(a), w = X(b) - x;
      if (a > r0) fg.push(`<line x1="${r1(x)}" y1="${scaleTop + 4}" x2="${r1(x)}" y2="${scaleTop + h1 - 4}" stroke="${th.s1t}" stroke-opacity=".35"/>`);
      const lbl = majorLabel(d, major, w);
      if (lbl) fg.push(`<text x="${r1(x + w / 2)}" y="${scaleTop + 16.5}" text-anchor="middle" font-size="12" font-weight="600" fill="${th.s1t}">${esc(lbl)}</text>`);
      if (a > r0) grid.push({ x, strong: true });
    }
  }
  const minorTicks = [];
  for (let d = unitStart(r0, unit); d < r1x; d = unitNext(d, unit)) {
    const a = Math.max(d, r0), b = Math.min(unitNext(d, unit), r1x); const x = X(a), w = X(b) - x;
    if (a > r0) fg.push(`<line x1="${r1(x)}" y1="${scaleTop + h1 + 5}" x2="${r1(x)}" y2="${scaleTop + h1 + h2 - 5}" stroke="${th.s2t}" stroke-opacity=".25"/>`);
    const lbl = minorLabel(d, unit, w);
    if (lbl) fg.push(`<text x="${r1(x + w / 2)}" y="${scaleTop + h1 + 16}" text-anchor="middle" font-size="11.5" fill="${th.s2t}">${esc(lbl)}</text>`);
    if (a > r0) minorTicks.push(x);
  }
  y = scaleTop + h1 + h2 + 8;
  const bodyTop = y;

  /* ----- carriles y barras ----- */
  const rowH = 30, msRowH = 28, barH = 20;
  const shapeR = st.shape === 'square' ? 0 : st.shape === 'pill' ? barH / 2 : 4;
  const taskGeom = it => {
    const s = toDay(it.start), e = toDay(it.end);
    const x = X(s), w = Math.max(X(e + 1) - x, 3);
    const label = it.name || '(sin nombre)'; const lw = tw(label, 12, 600);
    const inside = lw + 16 <= w;
    const extras = [st.showDates ? dateRange(s, e) : '', st.showProgress && it.progress ? it.progress + '%' : ''].filter(Boolean).join(' · ');
    const ew = extras ? tw(extras, 11, 400) : 0;
    const outW = inside ? (extras ? ew + 6 : 0) : lw + (extras ? ew + 8 : 0) + 6;
    let side = 'right';
    if (outW && x + w + outW > R && x - outW >= L - laneW + 4) side = 'left';
    const a = side === 'left' ? x - outW - 2 : x, b = side === 'left' ? x + w : x + w + outW + 2;
    return { it, s, e, x, w, label, lw, inside, extras, ew, side, a, b };
  };

  groups.forEach((g, gi) => {
    const gTop = y;
    // hitos del carril (fila propia, etiquetas a la derecha)
    let msLevels = 0, msSpans = [];
    if (g.ms.length) {
      msSpans = g.ms.map(it => {
        const d = toDay(it.start), cx = X(d) + dayW / 2, name = it.name || '(hito)';
        const txt = st.showDates ? `${name}  ${dShort(d)}` : name;
        return { it, d, cx, name, a: cx - 9, b: cx + 14 + tw(txt, 12, 600) };
      }).sort((u, v) => u.a - v.a);
      msLevels = pack(msSpans, 10);
    }
    const tg = g.tasks.map(taskGeom);
    let taskRows;
    if (st.layout === 'compact') { const sorted = [...tg].sort((u, v) => u.a - v.a); taskRows = pack(sorted, 10); }
    else { tg.forEach((t, i) => { t.level = i; }); taskRows = tg.length; }
    const inner = msLevels * msRowH + taskRows * rowH;
    const gH = Math.max(inner + 12, hasLanes ? 40 : 30);
    const labelLines = hasLanes ? wrapText(g.name, laneW - 26, 13, 600, font, Math.max(1, Math.floor((gH - 8) / 16))) : [];

    bg.push(`<rect x="${hasLanes ? 20 : L}" y="${gTop}" width="${r1(R - (hasLanes ? 20 : L))}" height="${gH}" fill="${gi % 2 ? th.laneB : th.laneA}"/>`);
    if (hasLanes) {
      fg.push(`<rect x="20" y="${gTop + 3}" width="${laneW - 10}" height="${gH - 6}" rx="5" fill="${g.color}"/>`);
      const tc = onColor(g.color), ly = gTop + gH / 2 - (labelLines.length - 1) * 8 + 4.5;
      labelLines.forEach((ln, k) => fg.push(`<text x="${20 + (laneW - 10) / 2}" y="${r1(ly + k * 16)}" text-anchor="middle" font-size="13" font-weight="600" fill="${tc}">${esc(ln)}</text>`));
    }
    let cy0 = gTop + 6;
    for (const s of msSpans) {
      const cy = cy0 + s.level * msRowH + msRowH / 2; const c = colorOf(s.it);
      fg.push(`<g data-id="${s.it.id}"${interactive ? ' class="h-move" data-handle="move"' : ''}>
        ${diamond(s.cx, cy, 8, c)}
        ${selStroke(s.it.id) ? `<circle cx="${r1(s.cx)}" cy="${cy}" r="12" fill="none" stroke="${th.text}" stroke-dasharray="3 2"/>` : ''}
        <text x="${r1(s.cx + 13)}" y="${cy + 4}" font-size="12" font-weight="600" fill="${th.text}">${esc(s.name)}${st.showDates ? `<tspan font-weight="400" fill="${th.muted}" font-size="11">  ${esc(dShort(s.d))}</tspan>` : ''}</text>
        ${interactive ? `<rect x="${r1(s.a)}" y="${cy - 10}" width="${r1(s.b - s.a)}" height="20" fill="transparent"/>` : ''}</g>`);
    }
    cy0 += msLevels * msRowH;
    for (const t of tg) {
      const by = cy0 + t.level * rowH + (rowH - barH) / 2; const c = colorOf(t.it); const id = t.it.id;
      const parts = [];
      parts.push(`<rect x="${r1(t.x)}" y="${by}" width="${r1(t.w)}" height="${barH}" rx="${Math.min(shapeR, t.w / 2)}" fill="${c}"/>`);
      if (st.showProgress && t.it.progress > 0) {
        const pw = t.w * t.it.progress / 100;
        parts.push(`<clipPath id="cp-${id}"><rect x="${r1(t.x)}" y="${by}" width="${r1(t.w)}" height="${barH}" rx="${Math.min(shapeR, t.w / 2)}"/></clipPath>
          <rect x="${r1(t.x)}" y="${by + barH - 5}" width="${r1(pw)}" height="5" fill="${onColor(c) === '#ffffff' ? '#ffffff' : '#000000'}" fill-opacity=".45" clip-path="url(#cp-${id})"/>`);
      }
      if (selStroke(id)) parts.push(`<rect x="${r1(t.x - 3)}" y="${by - 3}" width="${r1(t.w + 6)}" height="${barH + 6}" rx="${Math.min(shapeR, t.w / 2) + 3}" fill="none" stroke="${th.text}" stroke-width="1.2" stroke-dasharray="4 3"/>`);
      const ty = by + barH / 2 + 4.2;
      if (t.inside) parts.push(`<text x="${r1(t.x + 8)}" y="${r1(ty)}" font-size="12" font-weight="600" fill="${onColor(c)}">${esc(t.label)}</text>`);
      const ext = t.extras ? `<tspan font-weight="400" font-size="11" fill="${th.muted}">${esc(t.extras)}</tspan>` : '';
      if (t.inside && t.extras) {
        parts.push(t.side === 'right'
          ? `<text x="${r1(t.x + t.w + 6)}" y="${r1(ty)}">${ext}</text>`
          : `<text x="${r1(t.x - 6)}" y="${r1(ty)}" text-anchor="end">${ext}</text>`);
      } else if (!t.inside) {
        const nm = `<tspan font-weight="600" font-size="12" fill="${th.text}">${esc(t.label)}</tspan>`;
        parts.push(t.side === 'right'
          ? `<text x="${r1(t.x + t.w + 6)}" y="${r1(ty)}">${nm}${ext ? '  ' + ext : ''}</text>`
          : `<text x="${r1(t.x - 6)}" y="${r1(ty)}" text-anchor="end">${nm}${ext ? '  ' + ext : ''}</text>`);
      }
      if (interactive) {
        const hw = Math.min(8, t.w / 3);
        parts.push(`<rect class="h-move" data-handle="move" x="${r1(t.x)}" y="${by}" width="${r1(t.w)}" height="${barH}" fill="transparent"/>`);
        parts.push(`<rect class="h-edge" data-handle="start" x="${r1(t.x - 3)}" y="${by}" width="${r1(hw + 3)}" height="${barH}" fill="transparent"/>`);
        parts.push(`<rect class="h-edge" data-handle="end" x="${r1(t.x + t.w - hw)}" y="${by}" width="${r1(hw + 3)}" height="${barH}" fill="transparent"/>`);
      }
      fg.push(`<g data-id="${id}">${parts.join('')}</g>`);
    }
    y += gH + 2;
  });
  const bodyBottom = y;

  /* ----- rejilla y línea de hoy ----- */
  const gridSvg = [];
  for (const x of minorTicks) gridSvg.push(`<line x1="${r1(x)}" y1="${bodyTop}" x2="${r1(x)}" y2="${bodyBottom}" stroke="${th.grid}" stroke-width="1"/>`);
  for (const gl of grid) {
    if (typeof gl === 'string') gridSvg.push(gl);
    else gridSvg.push(`<line x1="${r1(gl.x)}" y1="${bodyTop}" x2="${r1(gl.x)}" y2="${bodyBottom}" stroke="${th.muted}" stroke-opacity=".35" stroke-width="1"/>`);
  }
  let H = bodyBottom + 16;
  const td = todayDay();
  if (st.showToday && td >= r0 && td < r1x) {
    const x = X(td) + dayW / 2;
    gridSvg.push(`<line x1="${r1(x)}" y1="${scaleTop + h1 + h2}" x2="${r1(x)}" y2="${bodyBottom + 4}" stroke="${th.today}" stroke-width="1.5" stroke-dasharray="5 3"/>`);
    const lw = tw('Hoy', 11, 700) + 12;
    fg.push(`<rect x="${r1(x - lw / 2)}" y="${bodyBottom + 4}" width="${r1(lw)}" height="18" rx="9" fill="${th.today}"/><text x="${r1(x)}" y="${bodyBottom + 17}" text-anchor="middle" font-size="11" font-weight="700" fill="#ffffff">Hoy</text>`);
    H = bodyBottom + 32;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(font)}">
<rect width="${W}" height="${H}" fill="${th.bg}"/>
${bg.join('\n')}
${gridSvg.join('\n')}
${fg.join('\n')}
</svg>`;
  return { svg, W, H, geom: { r0, r1: r1x, unit, dayW } };
}

function chartWidth() { return Math.max($('#chartWrap').clientWidth - 34, 720); }
function renderChart() {
  if (!S.p) return;
  const res = buildChart(S.p, { width: chartWidth(), interactive: true, fixed: S.dragRange });
  $('#chart').innerHTML = res.svg; S.geom = res.geom;
}

/* ----- arrastrar barras e hitos ----- */
function onChartDown(e) {
  if (e.button !== 0 || !S.p) return;
  const h = e.target.closest('[data-handle]'); const g = e.target.closest('[data-id]');
  if (!h || !g) { if (S.sel) { S.sel = null; renderChart(); highlightRow(); } return; }
  const it = S.p.items.find(i => i.id === g.dataset.id); if (!it) return;
  e.preventDefault();
  S.sel = it.id;
  S.drag = { id: it.id, mode: h.dataset.handle, x0: e.clientX, s: toDay(it.start), e: toDay(it.end || it.start), moved: false };
  S.dragRange = { ...S.geom };
  renderChart(); highlightRow();
  window.addEventListener('pointermove', onChartMove);
  window.addEventListener('pointerup', onChartUp, { once: true });
}
function onChartMove(e) {
  const d = S.drag; if (!d) return;
  if (Math.abs(e.clientX - d.x0) > 3) d.moved = true;
  if (!d.moved) return;
  const it = S.p.items.find(i => i.id === d.id); if (!it) return;
  const dd = Math.round((e.clientX - d.x0) / S.dragRange.dayW);
  let s = d.s, en = d.e;
  if (d.mode === 'move' || it.type === 'milestone') { s += dd; en += dd; }
  else if (d.mode === 'start') s = Math.min(d.s + dd, d.e);
  else if (d.mode === 'end') en = Math.max(d.e + dd, d.s);
  const ns = fromDay(s), ne = fromDay(it.type === 'milestone' ? s : en);
  if (ns !== it.start || ne !== it.end) {
    it.start = ns; it.end = ne; renderChart();
    setStatus(`${it.name || 'Elemento'}: ${it.type === 'milestone' ? dFull(s) : dFull(s) + ' – ' + dFull(en)}`);
  }
}
function onChartUp() {
  window.removeEventListener('pointermove', onChartMove);
  const d = S.drag; S.drag = null; S.dragRange = null;
  if (d && d.moved) changed(); else { renderChart(); }
  if (S.tab !== 'items') { S.tab = 'items'; renderPanel(); }
  highlightRow(true);
}
function highlightRow(scroll) {
  $$('#tab-items tr[data-id]').forEach(tr => tr.classList.toggle('sel', tr.dataset.id === S.sel));
  if (scroll && S.sel) { const tr = $(`#tab-items tr[data-id="${S.sel}"]`); if (tr) tr.scrollIntoView({ block: 'nearest' }); }
}

/* ================================================================ acciones sobre elementos */
function defaultStart() {
  const sel = S.p.items.find(i => i.id === S.sel);
  if (sel) return toDay(sel.type === 'task' ? sel.end : sel.start) + 1;
  return todayDay();
}
function defaultLane() {
  const sel = S.p.items.find(i => i.id === S.sel);
  if (sel) return sel.lane;
  return S.p.lanes[0] ? S.p.lanes[0].id : '';
}
function addItem(type) {
  if (!S.p) return;
  const s = defaultStart();
  const it = { id: uid(), type, name: type === 'task' ? 'Nueva tarea' : 'Nuevo hito', start: fromDay(s), end: fromDay(type === 'task' ? s + 13 : s), lane: defaultLane(), progress: 0, color: null };
  const idx = S.p.items.findIndex(i => i.id === S.sel);
  if (idx >= 0) S.p.items.splice(idx + 1, 0, it); else S.p.items.push(it);
  S.sel = it.id; S.tab = 'items'; changed();
  const inp = $(`#tab-items tr[data-id="${it.id}"] input[data-f="name"]`);
  if (inp) { inp.scrollIntoView({ block: 'nearest' }); inp.focus(); inp.select(); }
}
function deleteItem(id) {
  const i = S.p.items.findIndex(x => x.id === id); if (i < 0) return;
  S.p.items.splice(i, 1); if (S.sel === id) S.sel = null; changed();
}

function onItemsInput(e) {
  const el = e.target; const f = el.dataset.f; if (!f) return;
  const it = S.p.items.find(i => i.id === el.closest('tr').dataset.id); if (!it) return;
  if (f === 'name') { it.name = el.value; live(); }
  if (f === 'color') { it.color = el.value; live(); }
}
function onItemsChange(e) {
  const el = e.target; const f = el.dataset.f; if (!f) return;
  const it = S.p.items.find(i => i.id === el.closest('tr').dataset.id); if (!it) return;
  switch (f) {
    case 'name': it.name = el.value; return changed({ panel: false });
    case 'color': it.color = el.value; return changed();
    case 'type':
      it.type = el.value;
      if (it.type === 'milestone') it.end = it.start; else if (it.end === it.start) it.end = fromDay(toDay(it.start) + 13);
      return changed();
    case 'start': {
      if (!isISO(el.value)) { el.value = it.start; return; }
      const dur = toDay(it.end) - toDay(it.start);
      it.start = el.value; it.end = it.type === 'milestone' ? el.value : fromDay(toDay(el.value) + dur);
      return changed();
    }
    case 'end':
      if (!isISO(el.value)) { el.value = it.end; return; }
      it.end = toDay(el.value) < toDay(it.start) ? it.start : el.value; return changed();
    case 'lane': it.lane = el.value; return changed();
    case 'progress': it.progress = clamp(Math.round(+el.value || 0), 0, 100); return changed();
  }
}
function onItemsClick(e) {
  const tr = e.target.closest('tr[data-id]'); if (!tr) return;
  const id = tr.dataset.id; const act = e.target.closest('button')?.dataset.act;
  const items = S.p.items; const i = items.findIndex(x => x.id === id);
  if (act === 'dup') { const c = { ...items[i], id: uid(), name: items[i].name + ' (copia)' }; items.splice(i + 1, 0, c); S.sel = c.id; changed(); return; }
  if (act === 'del') { deleteItem(id); return; }
  if (act === 'autocolor') { items[i].color = null; changed(); return; }
  if (S.sel !== id) { S.sel = id; highlightRow(); renderChart(); }
}
/* ----- reordenar filas con arrastrar y soltar (tareas y carriles) ----- */
function enableRowDnD(box, attr, getList) {
  let dragId = null;
  const rows = () => $$(`tr[${attr}]`, box);
  const clearMarks = () => $$('.drop-before,.drop-after', box).forEach(t => t.classList.toggle('drop-before', false) || t.classList.toggle('drop-after', false));
  // Solo el asa (⠿) activa el arrastre; así los campos de la fila se siguen pudiendo editar y seleccionar.
  box.addEventListener('pointerdown', e => { const g = e.target.closest('.grip'); if (g) g.closest('tr').draggable = true; });
  box.addEventListener('pointerup', () => { if (!dragId) rows().forEach(t => { t.draggable = false; }); });
  box.addEventListener('dragstart', e => {
    const tr = e.target.closest ? e.target.closest(`tr[${attr}]`) : null;
    if (!tr || !tr.draggable) { e.preventDefault(); return; }
    dragId = tr.getAttribute(attr);
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId);
    tr.classList.add('dragging');
  });
  box.addEventListener('dragover', e => {
    if (!dragId) return;
    const tr = e.target.closest(`tr[${attr}]`); if (!tr) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    const r = tr.getBoundingClientRect(); const cls = e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after';
    if (!tr.classList.contains(cls)) { clearMarks(); tr.classList.add(cls); }
    // desplazamiento automático cerca de los bordes del panel
    const br = box.getBoundingClientRect();
    if (e.clientY < br.top + 30) box.scrollTop -= 12; else if (e.clientY > br.bottom - 30) box.scrollTop += 12;
  });
  box.addEventListener('drop', e => {
    if (!dragId) return;
    e.preventDefault();
    const tr = $('.drop-before,.drop-after', box); const id = dragId;
    if (!tr || tr.getAttribute(attr) === id) return;
    const before = tr.classList.contains('drop-before'); const target = tr.getAttribute(attr);
    const list = getList(); const from = list.findIndex(x => x.id === id); if (from < 0) return;
    const [moved] = list.splice(from, 1);
    let to = list.findIndex(x => x.id === target); if (!before) to++;
    list.splice(to, 0, moved);
    if (attr === 'data-id') S.sel = id;
    changed();
  });
  box.addEventListener('dragend', () => { dragId = null; clearMarks(); rows().forEach(t => { t.draggable = false; t.classList.toggle('dragging', false); }); });
}

function sortByDate() {
  if (!S.p) return;
  S.p.items.sort((a, b) => a.start.localeCompare(b.start) || (a.type === b.type ? 0 : a.type === 'milestone' ? -1 : 1) || a.end.localeCompare(b.end));
  changed(); toast('Elementos ordenados por fecha de inicio');
}

/* ----- carriles ----- */
function onLanesInput(e) {
  const el = e.target; const f = el.dataset.lf; if (!f) return;
  const l = S.p.lanes.find(x => x.id === el.closest('tr').dataset.lane); if (!l) return;
  l[f] = el.value; live();
}
function onLanesChange(e) {
  const el = e.target; const f = el.dataset.lf; if (!f) return;
  const l = S.p.lanes.find(x => x.id === el.closest('tr').dataset.lane); if (!l) return;
  l[f] = f === 'name' ? (el.value.trim() || 'Carril') : el.value; changed({ panel: f !== 'name' });
}
function onLanesClick(e) {
  const act = e.target.closest('button')?.dataset.lact; if (!act) return;
  const id = e.target.closest('tr').dataset.lane; const ls = S.p.lanes; const i = ls.findIndex(l => l.id === id);
  if (act === 'autocolor') ls[i].color = null;
  else if (act === 'del') {
    const n = S.p.items.filter(it => it.lane === id).length;
    if (n && !confirm(`El carril "${ls[i].name}" tiene ${n} elemento(s). Quedarán sin carril. ¿Continuar?`)) return;
    S.p.items.forEach(it => { if (it.lane === id) it.lane = ''; });
    ls.splice(i, 1);
  } else return;
  changed();
}
function addLane() {
  S.p.lanes.push({ id: uid(), name: `Carril ${S.p.lanes.length + 1}`, color: null }); changed();
  const inputs = $$('#tab-lanes input[data-lf="name"]'); const last = inputs[inputs.length - 1];
  if (last) { last.focus(); last.select(); }
}

function onStyleChange(e) {
  const el = e.target; const k = el.dataset.s; if (!k) return;
  S.p.settings[k] = el.type === 'checkbox' ? el.checked : el.value;
  changed({ panel: k === 'theme' });
}

/* ================================================================ importar / exportar */
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const baseName = () => (S.file || slug(S.p.title)).replace(FILE_EXT, '');
function exportWidth() { return Math.max(chartWidth(), 1200); }
async function exportAs(kind) {
  if (!S.p) { toast('Abre un proyecto primero.', true); return; }
  commit();
  if (kind === 'svg') {
    const { svg } = buildChart(S.p, { width: exportWidth(), interactive: false });
    download(new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n' + svg], { type: 'image/svg+xml' }), baseName() + '.svg');
  } else if (kind === 'png') {
    const { svg, W, H } = buildChart(S.p, { width: exportWidth(), interactive: false });
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    try { await img.decode(); } catch { toast('No se pudo generar la imagen.', true); return; }
    const scale = 2; const c = document.createElement('canvas'); c.width = W * scale; c.height = H * scale;
    const ctx = c.getContext('2d'); ctx.scale(scale, scale); ctx.drawImage(img, 0, 0, W, H);
    c.toBlob(b => download(b, baseName() + '.png'), 'image/png');
  } else if (kind === 'csv') {
    const laneName = id => (S.p.lanes.find(l => l.id === id) || {}).name || '';
    const q = v => { v = String(v ?? ''); return /[",\n;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
    const lines = [['Nombre', 'Tipo', 'Inicio', 'Fin', 'Carril', 'Progreso', 'Color'].join(',')];
    S.p.items.forEach(it => lines.push([it.name, it.type === 'milestone' ? 'Hito' : 'Tarea', it.start, it.end, laneName(it.lane), it.progress, it.color || ''].map(q).join(',')));
    download(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), baseName() + '.csv');
  } else if (kind === 'json') {
    download(new Blob([JSON.stringify({ ...S.p, updated: new Date().toISOString() }, null, 2)], { type: 'application/json' }), baseName() + FILE_EXT);
  }
}

function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/)[0] || '';
  const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : (first.includes('\t') && !first.includes(',') ? '\t' : ',');
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim()));
}
function parseDate(v) {
  v = String(v || '').trim(); if (!v) return null;
  let m;
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(v))) return fromDay(dayOf(+m[1], +m[2] - 1, +m[3]));
  if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(v))) {
    let a = +m[1], b = +m[2], y = +m[3]; if (y < 100) y += 2000;
    // Por defecto M/D/AAAA (Excel en EE. UU./PR); si el primer número > 12 se interpreta como D/M/AAAA
    const [mo, d] = a > 12 ? [b, a] : [a, b];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return fromDay(dayOf(y, mo - 1, d));
  }
  if (/^\d{5}$/.test(v)) return fromDay(+v - 25569); // número de serie de Excel
  const t = Date.parse(v); if (!isNaN(t)) { const d = new Date(t); return fromDay(dayOf(d.getFullYear(), d.getMonth(), d.getDate())); }
  return null;
}
async function importCSV(file) {
  if (!S.store) { toast('Primero conecta una carpeta o usa el navegador.', true); return; }
  const rows = parseCSV(await file.text());
  if (rows.length < 2) { toast('El CSV no tiene filas de datos.', true); return; }
  const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const head = rows[0].map(norm);
  const col = keys => head.findIndex(h => keys.some(k => h === k || h.includes(k)));
  const C = {
    name: col(['nombre', 'name', 'tarea', 'task', 'titulo', 'title', 'actividad']),
    type: col(['tipo', 'type']),
    start: col(['inicio', 'start', 'comienzo', 'desde', 'fecha']),
    end: col(['fin', 'end', 'final', 'hasta', 'termino', 'finish']),
    lane: col(['carril', 'lane', 'swimlane', 'grupo', 'group', 'fase', 'phase', 'equipo', 'team']),
    progress: col(['progreso', 'progress', 'avance', '%', 'complete']),
    color: col(['color']),
  };
  if (C.start < 0) { toast('No encontré una columna de fecha de inicio (“Inicio” o “Start”).', true); return; }
  if (C.name < 0) C.name = 0;
  if (!S.p) await createProject(file.name.replace(/\.(csv|txt)$/i, ''));
  if (!S.p) return;
  const laneByName = new Map(S.p.lanes.map(l => [norm(l.name), l]));
  let added = 0, skipped = 0;
  for (const r of rows.slice(1)) {
    const start = parseDate(r[C.start]); if (!start) { skipped++; continue; }
    let end = C.end >= 0 ? parseDate(r[C.end]) : null;
    const tRaw = C.type >= 0 ? norm(r[C.type] || '') : '';
    const type = /hito|milestone/.test(tRaw) || (!tRaw && !end) ? 'milestone' : 'task';
    if (!end || toDay(end) < toDay(start)) end = start;
    let lane = '';
    const ln = C.lane >= 0 ? (r[C.lane] || '').trim() : '';
    if (ln) { let l = laneByName.get(norm(ln)); if (!l) { l = { id: uid(), name: ln, color: null }; S.p.lanes.push(l); laneByName.set(norm(ln), l); } lane = l.id; }
    const color = C.color >= 0 && /^#[0-9a-f]{6}$/i.test((r[C.color] || '').trim()) ? r[C.color].trim() : null;
    S.p.items.push({ id: uid(), type, name: (r[C.name] || '').trim(), start, end: type === 'milestone' ? start : end, lane, progress: clamp(parseInt(C.progress >= 0 ? r[C.progress] : 0) || 0, 0, 100), color });
    added++;
  }
  S.tab = 'items'; changed();
  toast(`Importados ${added} elemento(s)` + (skipped ? ` · ${skipped} fila(s) sin fecha válida omitidas` : ''));
}

/* ================================================================ eventos */
function bindUI() {
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (b && (b.closest('#welcome') || b.closest('#folderStatus'))) {
      const a = b.dataset.act;
      if (a === 'connect' || a === 'change') connectFolder();
      else if (a === 'reconnect') reconnectFolder();
      else if (a === 'local') useLocal();
      else if (a === 'reload') refreshList();
      else if (a === 'new') promptNew();
      else if (a === 'sample') createProject('Lanzamiento de plataforma', sampleProject());
    }
    if (!e.target.closest('.menu')) $('#exportMenu').hidden = true;
  });
  $('#projectList').addEventListener('click', e => {
    const li = e.target.closest('li[data-file]'); if (!li || li.dataset.file === S.file) return;
    const entry = S.projects.find(p => p.file === li.dataset.file);
    if (entry && entry.broken) { toast(`El archivo ${entry.file} no es un JSON válido.`, true); return; }
    openProject(li.dataset.file);
  });
  $('#newProjectBtn').addEventListener('click', promptNew);
  $('#sampleBtn').addEventListener('click', () => createProject('Lanzamiento de plataforma', sampleProject()));
  $('#dupProjectBtn').addEventListener('click', duplicateProject);
  $('#delProjectBtn').addEventListener('click', deleteProject);
  $('#undoBtn').addEventListener('click', undo);
  $('#redoBtn').addEventListener('click', redo);
  $('#exportBtn').addEventListener('click', () => { $('#exportMenu').hidden = !$('#exportMenu').hidden; });
  $('#exportMenu').addEventListener('click', e => { const k = e.target.closest('[data-export]')?.dataset.export; if (k) { $('#exportMenu').hidden = true; exportAs(k); } });
  $('#importBtn').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) importCSV(f); });

  $('#pTitle').addEventListener('input', e => { S.p.title = e.target.value; live(); });
  $('#pTitle').addEventListener('change', e => { S.p.title = e.target.value.trim() || 'Sin título'; e.target.value = S.p.title; changed({ panel: false }); });
  $('#pSub').addEventListener('input', e => { S.p.subtitle = e.target.value; live(); });
  $('#pSub').addEventListener('change', () => changed({ panel: false }));

  $$('.tabs > button[data-tab]').forEach(b => b.addEventListener('click', () => { S.tab = b.dataset.tab; renderPanel(); }));
  $('#addTaskBtn').addEventListener('click', () => addItem('task'));
  $('#addMilestoneBtn').addEventListener('click', () => addItem('milestone'));
  $('#sortBtn').addEventListener('click', sortByDate);
  $('#addLaneBtn').addEventListener('click', addLane);

  const ti = $('#tab-items'); ti.addEventListener('input', onItemsInput); ti.addEventListener('change', onItemsChange); ti.addEventListener('click', onItemsClick);
  enableRowDnD(ti, 'data-id', () => S.p.items);
  const tl = $('#tab-lanes'); enableRowDnD(tl, 'data-lane', () => S.p.lanes); tl.addEventListener('input', onLanesInput); tl.addEventListener('change', onLanesChange); tl.addEventListener('click', onLanesClick);
  $('#tab-style').addEventListener('change', onStyleChange);

  $('#chart').addEventListener('pointerdown', onChartDown);
  $('#chart').addEventListener('dblclick', e => {
    const g = e.target.closest('[data-id]'); if (!g) return;
    S.sel = g.dataset.id; S.tab = 'items'; renderPanel();
    const inp = $(`#tab-items tr[data-id="${S.sel}"] input[data-f="name"]`); if (inp) { inp.scrollIntoView({ block: 'nearest' }); inp.focus(); inp.select(); }
  });
  // divisor arrastrable entre diagrama y panel
  const panel = $('.panel'); const savedH = +localStorage.getItem('ts:panelH');
  if (savedH) panel.style.height = savedH + 'px';
  $('#splitter').addEventListener('pointerdown', e => {
    e.preventDefault(); const y0 = e.clientY, h0 = panel.getBoundingClientRect().height;
    const mv = ev => { panel.style.height = clamp(h0 - (ev.clientY - y0), 120, window.innerHeight - 220) + 'px'; };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', () => { window.removeEventListener('pointermove', mv); localStorage.setItem('ts:panelH', Math.round(panel.getBoundingClientRect().height)); }, { once: true });
  });
  let rt; new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(renderChart, 60); }).observe($('#chartWrap'));

  document.addEventListener('keydown', e => {
    const inField = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName);
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); commit(); saveNow(); return; }
    if (inField) return;
    if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel && S.p) { e.preventDefault(); deleteItem(S.sel); }
    else if (e.key === 'Escape' && S.sel) { S.sel = null; renderChart(); highlightRow(); }
  });
  window.addEventListener('beforeunload', e => { if (S.saveTimer) { saveNow(); e.preventDefault(); e.returnValue = ''; } });
}

function promptNew() {
  if (!S.store) { toast('Primero conecta una carpeta o elige usar el navegador.', true); return; }
  const t = prompt('Nombre del nuevo proyecto:', 'Nuevo proyecto');
  if (t && t.trim()) createProject(t.trim());
}

init();
