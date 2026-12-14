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

/* ================================================================ formas de hito */
const MS_ICONS = {
  diamond: { name: 'Rombo', sym: '◆' },
  circle: { name: 'Círculo', sym: '●' },
  square: { name: 'Cuadrado', sym: '■' },
  triangle: { name: 'Triángulo', sym: '▲' },
  triangleDown: { name: 'Triángulo invertido', sym: '▼' },
  star: { name: 'Estrella', sym: '★' },
  flag: { name: 'Bandera', sym: '⚑' },
  check: { name: 'Check', sym: '✔' },
  hexagon: { name: 'Hexágono', sym: '⬢' },
};
const MS_SIZES = { s: .8, m: 1, l: 1.3 };
/* Nombres aceptados al importar CSV (español o inglés) */
const MS_ICON_ALIASES = {
  rombo: 'diamond', diamante: 'diamond', diamond: 'diamond', circulo: 'circle', circle: 'circle', punto: 'circle',
  cuadrado: 'square', square: 'square', triangulo: 'triangle', triangle: 'triangle',
  'triangulo invertido': 'triangleDown', 'triangulo abajo': 'triangleDown', triangledown: 'triangleDown', 'triangle down': 'triangleDown',
  estrella: 'star', star: 'star', bandera: 'flag', flag: 'flag', check: 'check', 'visto bueno': 'check', ok: 'check',
  hexagono: 'hexagon', hexagon: 'hexagon',
};
function msIconOf(p, it) { return MS_ICONS[it.icon] ? it.icon : (MS_ICONS[p.settings.msIcon] ? p.settings.msIcon : 'diamond'); }

/* ================================================================ modelo */
function defaultSettings() {
  return { theme: 'oceano', font: 'sistema', scale: 'auto', layout: 'gantt', shape: 'rounded', showToday: true, showDates: true, showProgress: true, showTitle: true, msIcon: 'diamond', msSize: 'm', showLinks: true, scheduleMode: 'auto', useWorkdays: true, workdays: [1, 2, 3, 4, 5], holidays: [], showNonWork: true, rangeStart: '', rangeEnd: '' };
}
function newProject(title) {
  return { app: 'timeline-studio', version: 1, title: title || 'Nuevo proyecto', subtitle: '', settings: defaultSettings(), lanes: [], items: [], links: [], updated: new Date().toISOString() };
}
function normalize(p) {
  p = p && typeof p === 'object' ? p : {};
  p.app = 'timeline-studio'; p.version = 1;
  p.title = p.title || 'Sin título'; p.subtitle = p.subtitle || '';
  const rawSet = p.settings || {};
  p.settings = { ...defaultSettings(), ...rawSet };
  // Proyectos anteriores a los modos de programación: conservar su comportamiento (empujar / manual)
  if (!('scheduleMode' in rawSet)) p.settings.scheduleMode = rawSet.autoSchedule === false ? 'off' : 'push';
  delete p.settings.autoSchedule;
  if (!['off', 'push', 'auto'].includes(p.settings.scheduleMode)) p.settings.scheduleMode = 'push';
  p.settings.workdays = (Array.isArray(p.settings.workdays) ? p.settings.workdays : [1, 2, 3, 4, 5]).map(Number).filter(n => n >= 0 && n <= 6);
  p.settings.holidays = (Array.isArray(p.settings.holidays) ? p.settings.holidays : []).filter(h => h && isISO(h.date)).map(h => ({ date: h.date, name: String(h.name || '') }));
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
    i.icon = MS_ICONS[i.icon] ? i.icon : null;
  });
  const ids = new Set(p.items.map(i => i.id)); const seen = new Set(); const raw = Array.isArray(p.links) ? p.links : [];
  p.links = [];
  for (const l of raw) {
    if (!l || !ids.has(l.from) || !ids.has(l.to) || l.from === l.to) continue;
    const k = l.from + '>' + l.to; if (seen.has(k)) continue;
    if (wouldCycle(p, l.from, l.to)) continue;
    seen.add(k);
    p.links.push({ id: l.id || uid(), from: l.from, to: l.to, type: LINK_TYPES.includes(l.type) ? l.type : 'FS', lag: Math.round(+l.lag || 0) });
  }
  return p;
}
function sampleProject() {
  const m = unitStart(todayDay(), 'month') - 14; const d = o => fromDay(m + o);
  const L = ['Planificación', 'Diseño', 'Desarrollo', 'Lanzamiento'].map(name => ({ id: uid(), name, color: null }));
  const p = newProject('Lanzamiento de plataforma');
  p.subtitle = 'Plan maestro del proyecto';
  p.lanes = L;
  const t = (name, s, e, lane, progress = 0) => ({ id: uid(), type: 'task', name, start: d(s), end: d(e), lane: lane.id, progress, color: null });
  const ms = (name, s, lane, icon = null) => ({ id: uid(), type: 'milestone', name, start: d(s), end: d(s), lane: lane ? lane.id : '', progress: 0, color: null, icon });
  p.items = [
    ms('Arranque', 0, null, 'flag'), ms('Aprobación ejecutiva', 34, null, 'check'), ms('Go-live', 150, null, 'star'),
    t('Levantamiento de requisitos', 0, 20, L[0], 100), t('Plan de proyecto', 14, 33, L[0], 100), t('Presupuesto', 21, 34, L[0], 80),
    t('Investigación de usuarios', 28, 55, L[1], 60), t('Prototipos', 49, 84, L[1], 30), ms('Diseño final', 84, L[1]),
    t('Arquitectura', 42, 62, L[2], 40), t('Sprint 1', 63, 83, L[2]), t('Sprint 2', 84, 104, L[2]), t('Sprint 3', 105, 125, L[2]), t('Pruebas QA', 119, 143, L[2]),
    t('Campaña de comunicación', 112, 150, L[3]), t('Capacitación', 133, 148, L[3]), ms('Lanzamiento público', 157, L[3]),
  ];
  const I = p.items, k = (a, b, type = 'FS', lag = 0) => ({ id: uid(), from: I[a].id, to: I[b].id, type, lag });
  p.links = [k(3, 4, 'SS', 10), k(5, 1), k(7, 8), k(9, 10), k(10, 11), k(11, 12), k(12, 13, 'SS', 10), k(13, 2), k(15, 16)];
  const cal = calOf(p);
  p.items.forEach(it => { if (it.type === 'task') placeAt(cal, it, toDay(it.start)); });
  reschedule(p, 'push'); absorbSlack(p);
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
  undo: [], redo: [], snap: null, saveTimer: null, pendingDir: null, selLink: null,
  drag: null, dragRange: null, geom: null, userTemplates: [],
};

function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, err ? 5000 : 2600);
}
function setStatus(txt, err = false) { const s = $('#saveStatus'); s.textContent = txt; s.classList.toggle('err', err); }

/* ================================================================ plantillas */
/* Una plantilla es un proyecto guardado como punto de partida. Al usarla, todo el plan se traslada a la fecha de
 * inicio elegida conservando las distancias en días laborables, las duraciones y las dependencias.
 * Formato de archivo (<nombre>.template.json dentro de la subcarpeta "plantillas"):
 *   { app: 'timeline-studio-template', version: 1, name, description, created, project: { ...proyecto } } */
const TPL_EXT = '.template.json';
const TPL_DIR = 'plantillas';
const STYLE_KEYS = ['theme', 'font', 'scale', 'layout', 'shape', 'msIcon', 'msSize', 'showToday', 'showDates', 'showProgress', 'showTitle', 'showLinks', 'showNonWork'];

/* Constructor de plantillas incluidas: fechas como desplazamientos en días desde un lunes de referencia */
function tplBuild({ title, subtitle = '', settings = {}, lanes = [], items = [], links = [] }) {
  const p = newProject(title); p.subtitle = subtitle;
  Object.assign(p.settings, settings);
  const base = toDay('2027-01-04');
  p.lanes = lanes.map(name => ({ id: uid(), name, color: null }));
  p.items = items.map(([type, name, s, e, lane, extra = {}]) => ({
    id: uid(), type: type === 'm' ? 'milestone' : 'task', name, start: fromDay(base + s), end: fromDay(base + (type === 'm' ? s : e)),
    lane: lane == null ? '' : p.lanes[lane].id, progress: 0, color: null, icon: null, ...extra,
  }));
  p.links = links.map(([a, b, type = 'FS', lag = 0]) => ({ id: uid(), from: p.items[a].id, to: p.items[b].id, type, lag }));
  const cal = calOf(p);
  p.items.forEach(it => { if (it.type === 'task') placeAt(cal, it, toDay(it.start)); });
  reschedule(p, 'push'); absorbSlack(p);
  return p;
}
const BUILTIN_TEMPLATES = [
  {
    id: 'builtin:gantt', name: 'Plan de proyecto (Gantt)', description: 'Fases de PMBOK con tareas encadenadas: inicio, planificación, ejecución, control y cierre.',
    make: () => tplBuild({
      title: 'Plan de proyecto', subtitle: 'Cronograma por fases', settings: { theme: 'corporativo', layout: 'gantt' },
      lanes: ['Inicio', 'Planificación', 'Ejecución', 'Seguimiento y control', 'Cierre'],
      items: [
        ['m', 'Inicio del proyecto', 0, 0, null, { icon: 'flag' }],
        ['t', 'Acta de constitución', 0, 6, 0], ['t', 'Identificar interesados', 3, 10, 0],
        ['t', 'Alcance y EDT', 11, 22, 1], ['t', 'Cronograma y presupuesto', 18, 31, 1], ['t', 'Plan de riesgos', 21, 31, 1],
        ['m', 'Plan aprobado', 32, 32, null, { icon: 'check' }],
        ['t', 'Ejecución — fase 1', 35, 63, 2], ['t', 'Ejecución — fase 2', 66, 98, 2],
        ['t', 'Informes de avance', 35, 98, 3], ['t', 'Control de cambios', 35, 98, 3],
        ['t', 'Entrega y aceptación', 101, 110, 4], ['t', 'Lecciones aprendidas', 108, 115, 4],
        ['m', 'Cierre del proyecto', 116, 116, null, { icon: 'star' }],
      ],
      links: [[0, 1], [1, 3], [3, 4, 'SS', 5], [4, 6], [5, 6], [6, 7], [7, 8], [7, 9, 'SS'], [8, 11], [11, 12, 'SS', 5], [11, 13], [12, 13]],
    }),
  },
  {
    id: 'builtin:roadmap', name: 'Roadmap de producto', description: 'Un año por carriles de estrategia, producto, ingeniería y marketing, en vista compacta.',
    make: () => tplBuild({
      title: 'Roadmap de producto', subtitle: 'Visión a 12 meses',
      settings: { theme: 'oceano', layout: 'compact', showDates: false, showProgress: false, msIcon: 'star', scheduleMode: 'push' },
      lanes: ['Estrategia', 'Producto', 'Ingeniería', 'Marketing'],
      items: [
        ['t', 'Visión y OKR', 0, 30, 0], ['t', 'Investigación de mercado', 21, 80, 0], ['t', 'Revisión estratégica', 182, 196, 0],
        ['t', 'Descubrimiento', 28, 90, 1], ['t', 'MVP', 91, 180, 1], ['t', 'Versión 2.0', 203, 330, 1],
        ['t', 'Plataforma base', 56, 170, 2], ['t', 'Integraciones', 175, 260, 2], ['t', 'Escalabilidad', 266, 350, 2],
        ['t', 'Campaña de lanzamiento', 154, 196, 3], ['t', 'Programa de referidos', 224, 300, 3],
        ['m', 'Lanzamiento MVP', 182, 182, null], ['m', 'Versión 2.0 disponible', 332, 332, null],
      ],
      links: [[4, 11], [5, 12], [6, 4, 'SS', 25]],
    }),
  },
  {
    id: 'builtin:agile', name: 'Sprints ágiles', description: 'Dos equipos con sprints de 2 semanas encadenados y versiones de entrega.',
    make: () => tplBuild({
      title: 'Plan de sprints', subtitle: 'Sprints de 2 semanas', settings: { theme: 'bosque', layout: 'gantt', showProgress: true, msIcon: 'triangleDown' },
      lanes: ['Equipo A', 'Equipo B'],
      items: [
        ['t', 'Sprint A1', 0, 11, 0], ['t', 'Sprint A2', 14, 25, 0], ['t', 'Sprint A3', 28, 39, 0], ['t', 'Sprint A4', 42, 53, 0],
        ['t', 'Sprint B1', 0, 11, 1], ['t', 'Sprint B2', 14, 25, 1], ['t', 'Sprint B3', 28, 39, 1], ['t', 'Sprint B4', 42, 53, 1],
        ['m', 'Versión 1', 42, 42, null], ['m', 'Versión 2', 56, 56, null],
      ],
      links: [[0, 1], [1, 2], [2, 3], [4, 5], [5, 6], [6, 7], [2, 8], [6, 8], [3, 9], [7, 9]],
    }),
  },
  {
    id: 'builtin:events', name: 'Calendario de eventos', description: 'Solo hitos: fechas clave del año en una línea de tiempo limpia.',
    make: () => tplBuild({
      title: 'Calendario de eventos', subtitle: 'Fechas clave',
      settings: { theme: 'atardecer', layout: 'compact', msIcon: 'circle', msSize: 'l', showLinks: false, scheduleMode: 'off', showNonWork: false },
      items: [
        ['m', 'Reunión de arranque', 4, 4], ['m', 'Revisión T1', 87, 87], ['m', 'Feria del sector', 130, 130, null, { icon: 'star' }],
        ['m', 'Revisión T2', 178, 178], ['m', 'Retiro del equipo', 220, 220, null, { icon: 'flag' }], ['m', 'Revisión T3', 269, 269],
        ['m', 'Conferencia anual', 300, 300, null, { icon: 'star' }], ['m', 'Cierre del año', 346, 346, null, { icon: 'check' }],
      ],
    }),
  },
  {
    id: 'builtin:launch', name: 'Lanzamiento de plataforma', description: 'El proyecto de ejemplo: 4 carriles, tareas, hitos y dependencias.',
    make: () => sampleProject(),
  },
];

/* Lleva una plantilla a una fecha de inicio. El elemento más temprano cae en startDay; los demás conservan su
 * distancia en días laborables, las tareas su duración laboral, y las dependencias se recalculan. */
function instantiateTemplate(src, title, startDay) {
  const p = normalize(JSON.parse(JSON.stringify(src)));
  p.title = title || p.title;
  const cal = calOf(p);
  const days = p.items.map(i => toDay(i.start));
  if (days.length) {
    const anchor = Math.min(...days), s0 = nextWork(cal, startDay);
    const delta = s0 - anchor;
    for (const it of p.items) {
      const st = toDay(it.start);
      let ns;
      if (isWork(cal, st)) ns = endFromStart(cal, s0, workCount(cal, anchor, st) + 1); // n-ésimo día laborable desde s0
      else ns = st + delta;                                                         // hito en día no laborable
      if (it.type === 'task') placeAt(cal, it, ns); else it.start = it.end = fromDay(ns);
    }
    if (isISO(p.settings.rangeStart)) p.settings.rangeStart = fromDay(toDay(p.settings.rangeStart) + delta);
    if (isISO(p.settings.rangeEnd)) p.settings.rangeEnd = fromDay(toDay(p.settings.rangeEnd) + delta);
    reschedule(p);
  }
  p.items.forEach(i => { if (i.type === 'task') i.progress = 0; });
  p.updated = new Date().toISOString();
  return p;
}

/* Almacenamiento de plantillas del usuario */
FolderStore.prototype.tplDir = async function (create) {
  try { return await this.dir.getDirectoryHandle(TPL_DIR, { create }); } catch { return null; }
};
FolderStore.prototype.listTemplates = async function () {
  const d = await this.tplDir(false); if (!d) return [];
  const out = [];
  for await (const [name, h] of d.entries()) {
    if (h.kind !== 'file' || !name.endsWith(TPL_EXT)) continue;
    try { const j = JSON.parse(await (await h.getFile()).text()); if (j && j.project) out.push({ ...j, file: name }); } catch { /* archivo dañado: se ignora */ }
  }
  return out;
};
FolderStore.prototype.writeTemplate = async function (file, data) {
  const d = await this.tplDir(true);
  const h = await d.getFileHandle(file, { create: true }); const w = await h.createWritable(); await w.write(JSON.stringify(data, null, 2)); await w.close();
};
FolderStore.prototype.removeTemplate = async function (file) { const d = await this.tplDir(false); if (d) await d.removeEntry(file); };
LocalStore.prototype._tpls = function () { try { return JSON.parse(localStorage.getItem('ts:templates') || '{}'); } catch { return {}; } };
LocalStore.prototype.listTemplates = async function () { return Object.entries(this._tpls()).map(([file, j]) => ({ ...j, file })); };
LocalStore.prototype.writeTemplate = async function (file, data) { const a = this._tpls(); a[file] = data; localStorage.setItem('ts:templates', JSON.stringify(a)); };
LocalStore.prototype.removeTemplate = async function (file) { const a = this._tpls(); delete a[file]; localStorage.setItem('ts:templates', JSON.stringify(a)); };

async function refreshTemplates() {
  S.userTemplates = [];
  if (!S.store) return;
  try { S.userTemplates = (await S.store.listTemplates()).sort((a, b) => (a.name || '').localeCompare(b.name || '')); }
  catch (e) { console.warn('No se pudieron leer las plantillas', e); }
}
function allTemplates() {
  return [
    ...BUILTIN_TEMPLATES.map(t => ({ id: t.id, name: t.name, description: t.description, builtin: true, get project() { return t.make(); } })),
    ...(S.userTemplates || []).map(t => ({ id: 'user:' + t.file, name: t.name || t.file, description: t.description || '', builtin: false, file: t.file, project: t.project })),
  ];
}

/* ----- diálogos ----- */
function openModal(html, { wide = false } = {}) {
  closeModal();
  const back = document.createElement('div'); back.className = 'modal-back'; back.id = 'modal';
  back.innerHTML = `<div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(back);
  back.addEventListener('mousedown', e => { if (e.target === back) closeModal(); });
  return back.firstElementChild;
}
function closeModal() { const m = $('#modal'); if (m) m.parentNode.removeChild(m); }

function tplThumb(project) {
  try {
    const p = normalize(JSON.parse(JSON.stringify(project))); p.settings.showTitle = false; p.settings.showToday = false;
    return renderSVG(layoutChart(p, { width: 900 }), { interactive: false });
  } catch (e) { return ''; }
}
async function newProjectDialog() {
  if (!S.store) { toast('Primero conecta una carpeta o elige usar el navegador.', true); return; }
  await refreshTemplates();
  const tpls = [{ id: 'blank', name: 'En blanco', description: 'Empieza sin tareas ni carriles.', builtin: true, project: null }, ...allTemplates()];
  let selected = 'blank';
  const thumbs = new Map(); const thumbOf = t => { if (!t.project) return '<div class="tpl-blank">+</div>'; if (!thumbs.has(t.id)) thumbs.set(t.id, tplThumb(t.project)); return thumbs.get(t.id); };
  const card = t => `<button class="tpl-card${t.id === selected ? ' sel' : ''}" data-tpl="${esc(t.id)}" type="button">
      <div class="tpl-thumb">${thumbOf(t)}</div>
      <div class="tpl-name">${esc(t.name)}${t.builtin ? '' : ' <span class="tpl-badge">Mía</span>'}</div>
      <div class="tpl-desc">${esc(t.description)}</div>
      ${t.builtin ? '' : `<span class="tpl-del" data-del="${esc(t.file)}" title="Eliminar plantilla">✕</span>`}
    </button>`;
  const m = openModal(`<h2>Nuevo proyecto</h2>
    <div class="modal-row">
      <label>Nombre<input id="npName" value="Nuevo proyecto"></label>
      <label>Fecha de inicio<input id="npStart" type="date" value="${fromDay(todayDay())}"></label>
    </div>
    <div class="tpl-grid" id="npGrid"></div>
    <div class="modal-actions"><span class="hint" id="npHint"></span><button type="button" data-close>Cancelar</button><button type="button" class="primary" id="npCreate">Crear proyecto</button></div>`, { wide: true });
  const grid = $('#npGrid', m);
  const draw = () => { grid.innerHTML = tpls.map(card).join(''); $('#npHint', m).textContent = selected === 'blank' ? '' : 'Todo el plan se trasladará a la fecha de inicio elegida.'; };
  draw();
  const name = $('#npName', m); name.focus(); name.select();
  grid.addEventListener('click', async e => {
    const del = e.target.closest('[data-del]');
    if (del) {
      e.stopPropagation();
      if (!confirm('¿Eliminar esta plantilla?')) return;
      await S.store.removeTemplate(del.dataset.del); await refreshTemplates();
      const i = tpls.findIndex(t => t.file === del.dataset.del); if (i >= 0) tpls.splice(i, 1);
      if (!tpls.some(t => t.id === selected)) selected = 'blank';
      draw(); return;
    }
    const c = e.target.closest('[data-tpl]'); if (!c) return;
    selected = c.dataset.tpl;
    const t = tpls.find(x => x.id === selected);
    if (t && t.project && (name.value === 'Nuevo proyecto' || tpls.some(x => x.name === name.value))) name.value = t.name;
    draw();
  });
  grid.addEventListener('dblclick', e => { if (e.target.closest('[data-tpl]')) $('#npCreate', m).click(); });
  $('[data-close]', m).addEventListener('click', closeModal);
  const create = async () => {
    const title = name.value.trim() || 'Nuevo proyecto';
    const start = $('#npStart', m).value; const t = tpls.find(x => x.id === selected);
    closeModal();
    if (!t || !t.project) return createProject(title);
    await createProject(title, instantiateTemplate(t.project, title, isISO(start) ? toDay(start) : todayDay()));
    toast(`Proyecto creado desde la plantilla “${t.name}”`);
  };
  $('#npCreate', m).addEventListener('click', create);
  m.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') create(); if (e.key === 'Escape') closeModal(); });
}

async function saveTemplateDialog() {
  if (!S.p) return;
  commit();
  const m = openModal(`<h2>Guardar como plantilla</h2>
    <label>Nombre de la plantilla<input id="stName" value="${esc(S.p.title)}"></label>
    <label>Descripción (opcional)<input id="stDesc" placeholder="Para qué sirve esta plantilla"></label>
    <label class="check"><input type="checkbox" id="stItems" checked> Incluir tareas, hitos y dependencias</label>
    <p class="hint">Sin esta opción, la plantilla guarda solo el estilo, el calendario y los carriles.<br>
    Se guarda en ${S.store.kind === 'folder' ? `la subcarpeta <code>${TPL_DIR}/</code> de “${esc(S.store.name)}”` : 'el navegador'}.</p>
    <div class="modal-actions"><button type="button" data-close>Cancelar</button><button type="button" class="primary" id="stSave">Guardar plantilla</button></div>`);
  $('#stName', m).focus(); $('#stName', m).select();
  $('[data-close]', m).addEventListener('click', closeModal);
  const save = async () => {
    const name = $('#stName', m).value.trim() || S.p.title; const description = $('#stDesc', m).value.trim();
    const project = JSON.parse(JSON.stringify(S.p));
    if (!$('#stItems', m).checked) { project.items = []; project.links = []; }
    project.items.forEach(i => { if (i.type === 'task') i.progress = 0; });
    delete project.updated;
    const file = slug(name) + TPL_EXT;
    await refreshTemplates();
    if (S.userTemplates.some(t => t.file === file) && !confirm(`Ya existe una plantilla “${name}”. ¿Reemplazarla?`)) return;
    try {
      await S.store.writeTemplate(file, { app: 'timeline-studio-template', version: 1, name, description, created: new Date().toISOString(), project });
    } catch (e) { toast('No se pudo guardar la plantilla: ' + e.message, true); return; }
    closeModal(); await refreshTemplates(); if (S.tab === 'style') renderPanel();
    toast(`Plantilla “${name}” guardada`);
  };
  $('#stSave', m).addEventListener('click', save);
  m.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') save(); if (e.key === 'Escape') closeModal(); });
}

/* Aplicar solo la apariencia de una plantilla al proyecto abierto (no cambia fechas ni tareas) */
function applyTemplateStyle(id) {
  const t = allTemplates().find(x => x.id === id); if (!t || !S.p) return;
  const src = normalize(JSON.parse(JSON.stringify(t.project))).settings;
  STYLE_KEYS.forEach(k => { if (k in src) S.p.settings[k] = src[k]; });
  changed(); toast(`Estilo de “${t.name}” aplicado`);
}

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
  await refreshTemplates();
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
    S.file = file; S.p = p; S.sel = null; S.selLink = null; S.undo = []; S.redo = []; S.snap = JSON.stringify(p);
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
function changed({ panel = true } = {}) {
  if (S.p && reschedule(S.p)) panel = true;
  commit(); if (panel) renderPanel(); renderChart(); scheduleSave();
}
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
        <div class="card"><h3>Nuevo proyecto</h3><p>En blanco o desde una plantilla: plan por fases, roadmap, sprints, eventos…</p><button class="primary" data-act="new">+ Nuevo proyecto</button></div>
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
  ['items', 'lanes', 'calendar', 'style'].forEach(t => { $('#tab-' + t).hidden = t !== S.tab; });
  if (S.tab === 'items') renderItems(); else if (S.tab === 'lanes') renderLanes(); else if (S.tab === 'calendar') renderCalendar(); else renderStyle();
}

const theme = () => THEMES[S.p.settings.theme] || THEMES.oceano;
function laneColor(lane, idx, th = theme()) { const pal = th.palette; return lane.color || pal[idx % pal.length]; }
function itemColor(it) {
  const i = S.p.lanes.findIndex(l => l.id === it.lane);
  if (it.color) return it.color;
  if (it.type === 'milestone' && i < 0) return theme().ms;
  return i >= 0 ? laneColor(S.p.lanes[i], i) : theme().palette[0];
}
const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;

function renderItems() {
  const p = S.p; const box = $('#tab-items'); const cal = calOf(p);
  const laneOpts = cur => opt('', '— Sin carril —', cur) + p.lanes.map(l => opt(l.id, l.name, cur)).join('');
  const rows = p.items.map((it, i) => {
    const ms = it.type === 'milestone';
    const nat = toDay(it.end) - toDay(it.start) + 1, wdur = cal ? workDur(cal, it) : nat;
    const dur = ms ? '—' : `<span title="${cal ? `${wdur} días laborables · ${nat} naturales` : `${nat} días`}">${wdur} d</span>`;
    return `<tr data-id="${it.id}" class="${S.sel === it.id ? 'sel' : ''}">
      <td class="c-grip"><span class="grip" title="Arrastra para reordenar">⠿</span></td>
      <td class="c-num">${i + 1}</td>
      <td style="width:96px"><select data-f="type">${opt('task', 'Tarea', it.type)}${opt('milestone', 'Hito', it.type)}</select></td>
      <td class="c-name"><input data-f="name" value="${esc(it.name)}" placeholder="Nombre"></td>
      <td style="width:140px"><input type="date" data-f="start" value="${it.start}"></td>
      <td style="width:140px"><input type="date" data-f="end" value="${ms ? '' : it.end}" ${ms ? 'disabled' : ''}></td>
      <td class="c-dur" style="width:56px">${dur}</td>
      <td style="width:120px"><input data-f="pred" value="${esc(predText(p, it.id))}" placeholder="—" title="Filas predecesoras. Ej.: 3 · 3, 5 · 4CC · 6FC+2d · 7FF-1d"></td>
      <td style="width:170px"><select data-f="lane">${laneOpts(it.lane)}</select></td>
      <td style="width:80px"><input type="number" min="0" max="100" step="5" data-f="progress" value="${it.progress}" ${ms ? 'disabled' : ''}></td>
      <td class="c-color" style="width:136px"><input type="color" data-f="color" value="${itemColor(it)}" title="Color">${ms ? `<select data-f="icon" class="icon-sel" title="Forma del hito">${opt('', `${MS_ICONS[p.settings.msIcon || 'diamond'].sym} Por defecto`, it.icon || '')}${Object.entries(MS_ICONS).map(([k, v]) => opt(k, `${v.sym} ${v.name}`, it.icon || '')).join('')}</select>` : ''}<button data-act="autocolor" title="Usar color del carril"${it.color ? '' : ' hidden'}>↺</button></td>
      <td class="c-act" style="width:80px"><button data-act="dup" title="Duplicar">⧉</button><button data-act="del" title="Eliminar" class="danger">✕</button></td>
    </tr>`;
  }).join('');
  box.innerHTML = `<table class="grid"><thead><tr><th></th><th>#</th><th>Tipo</th><th>Nombre</th><th>Inicio</th><th>Fin</th><th>Duración</th><th title="Número de fila de las tareas de las que depende. FC = fin a comienzo (por defecto), CC = comienzo a comienzo, FF = fin a fin, CF = comienzo a fin; +/- días laborables de desfase.">Predecesoras ⓘ</th><th>Carril</th><th>% Avance</th><th>Color / forma</th><th></th></tr></thead>
    <tbody>${rows || `<tr class="empty-row"><td colspan="12">Sin elementos. Usa “+ Tarea” o “+ Hito”, o importa un CSV desde Excel.</td></tr>`}</tbody></table>`;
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

const WD_LONG = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
function renderCalendar() {
  const st = S.p.settings; const box = $('#tab-calendar');
  const days = [1, 2, 3, 4, 5, 6, 0].map(d => `<label class="check"><input type="checkbox" data-wd="${d}"${st.workdays.includes(d) ? ' checked' : ''}${st.useWorkdays ? '' : ' disabled'}> ${WD_LONG[d]}</label>`).join('');
  const hol = [...st.holidays].sort((a, b) => a.date.localeCompare(b.date));
  const rows = hol.map(h => `<tr data-hol="${h.date}"><td style="width:160px"><input type="date" data-hf="date" value="${h.date}"></td><td><input data-hf="name" value="${esc(h.name)}" placeholder="Nombre del feriado"></td><td class="c-dur" style="width:110px">${WD_LONG[ymd(toDay(h.date))[3]]}</td><td class="c-act" style="width:50px"><button data-hact="del" class="danger" title="Quitar">✕</button></td></tr>`).join('');
  box.innerHTML = `<div class="cal-form">
    <section>
      <label class="check strong"><input type="checkbox" data-cs="useWorkdays"${st.useWorkdays ? ' checked' : ''}> Usar calendario laboral</label>
      <p class="hint">Con el calendario activo, la duración y los desfases de las dependencias (+2d) se cuentan en días laborables, y las tareas reprogramadas empiezan en un día laborable.</p>
      <h4>Días laborables</h4><div class="wd-list">${days}</div>
      <label class="check"><input type="checkbox" data-cs="showNonWork"${st.showNonWork ? ' checked' : ''}${st.useWorkdays ? '' : ' disabled'}> Sombrear días no laborables en el diagrama</label>
    </section>
    <section>
      <h4>Feriados <button class="small" data-hact="add"${st.useWorkdays ? '' : ' disabled'}>+ Feriado</button></h4>
      <table class="grid" style="min-width:420px"><thead><tr><th>Fecha</th><th>Nombre</th><th>Día</th><th></th></tr></thead>
      <tbody>${rows || '<tr class="empty-row"><td colspan="4">Sin feriados.</td></tr>'}</tbody></table>
    </section>
  </div>`;
}
/* Cambiar días laborables o feriados conserva la duración LABORAL de cada tarea (como MS Project):
 * una tarea de 5 días laborables que recibe un feriado en medio termina un día después. */
function changeCalendar(fn) {
  const old = calOf(S.p);
  const dur = new Map(S.p.items.filter(i => i.type === 'task').map(i => [i.id, workDur(old, i)]));
  fn();
  const cal = calOf(S.p);
  if (cal) for (const it of S.p.items) {
    const wd = dur.get(it.id); if (!wd) continue;
    const st = nextWork(cal, toDay(it.start)); it.start = fromDay(st); it.end = fromDay(endFromStart(cal, st, wd));
  }
  changed();
}
function onCalendarChange(e) {
  const el = e.target; const st = S.p.settings;
  if (el.dataset.cs === 'useWorkdays') { st.useWorkdays = el.checked; return changed(); } // activar/desactivar conserva las fechas
  if (el.dataset.cs) { st[el.dataset.cs] = el.checked; return changed(); }
  if (el.dataset.wd != null) {
    const d = +el.dataset.wd; const set = new Set(st.workdays);
    if (el.checked) set.add(d); else set.delete(d);
    if (!set.size) { el.checked = true; toast('Debe haber al menos un día laborable.', true); return; }
    return changeCalendar(() => { st.workdays = [...set].sort(); });
  }
  const f = el.dataset.hf; if (!f) return;
  const h = st.holidays.find(x => x.date === el.closest('tr').dataset.hol); if (!h) return;
  if (f === 'date') {
    if (!isISO(el.value) || st.holidays.some(x => x.date === el.value && x !== h)) { el.value = h.date; toast('Fecha no válida o repetida.', true); return; }
    return changeCalendar(() => { h.date = el.value; });
  }
  h.name = el.value; changed({ panel: false });
}
function onCalendarClick(e) {
  const act = e.target.closest('button')?.dataset.hact; if (!act) return;
  const st = S.p.settings;
  if (act === 'add') {
    let d = todayDay(); while (st.holidays.some(h => h.date === fromDay(d))) d++;
    changeCalendar(() => { st.holidays.push({ date: fromDay(d), name: '' }); });
    const inp = $(`#tab-calendar tr[data-hol="${fromDay(d)}"] input[data-hf="date"]`); if (inp) inp.focus();
  } else if (act === 'del') {
    const date = e.target.closest('tr').dataset.hol; changeCalendar(() => { st.holidays = st.holidays.filter(h => h.date !== date); });
  }
}

function renderStyle() {
  const s = S.p.settings; const box = $('#tab-style');
  const themeOpts = Object.entries(THEMES).map(([k, t]) => opt(k, t.name, s.theme)).join('');
  const sw = (THEMES[s.theme] || THEMES.oceano).palette.map(c => `<span style="background:${c}"></span>`).join('');
  const chk = (k, label) => `<label class="check"><input type="checkbox" data-s="${k}"${s[k] ? ' checked' : ''}> ${label}</label>`;
  const tplOpts = allTemplates().map(t => opt(t.id, t.name + (t.builtin ? '' : ' (mía)'), '')).join('');
  box.innerHTML = `<div class="tpl-apply"><span>Copiar la apariencia de una plantilla</span><select id="applyTplSel">${tplOpts}</select><button class="small" id="applyTplBtn">Aplicar estilo</button><span class="hint">Tema, tipografía, formas y opciones de vista. No cambia fechas ni tareas.</span></div>
  <div class="style-form">
    <label>Tema de color<select data-s="theme">${themeOpts}</select><div class="theme-swatches">${sw}</div></label>
    <label>Tipografía<select data-s="font">${Object.entries(FONTS).map(([k, f]) => opt(k, f.name, s.font)).join('')}</select></label>
    <label>Escala de tiempo<select data-s="scale">${opt('auto', 'Automática', s.scale)}${opt('day', 'Días', s.scale)}${opt('week', 'Semanas', s.scale)}${opt('month', 'Meses', s.scale)}${opt('quarter', 'Trimestres', s.scale)}${opt('year', 'Años', s.scale)}</select></label>
    <label>Distribución<select data-s="layout">${opt('gantt', 'Gantt (una tarea por fila)', s.layout)}${opt('compact', 'Compacta (timeline)', s.layout)}</select></label>
    <label>Programación con dependencias<select data-s="scheduleMode">${opt('auto', 'Automática (sucesoras pegadas)', s.scheduleMode)}${opt('push', 'Empujar sucesoras (no adelantar)', s.scheduleMode)}${opt('off', 'Manual (solo marcar conflictos)', s.scheduleMode)}</select></label>
    <label>Forma de los hitos<select data-s="msIcon">${Object.entries(MS_ICONS).map(([k, v]) => opt(k, `${v.sym} ${v.name}`, s.msIcon)).join('')}</select><span class="hint">Se aplica a los hitos con forma “Por defecto”</span></label>
    <label>Tamaño de los hitos<select data-s="msSize">${opt('s', 'Pequeño', s.msSize)}${opt('m', 'Mediano', s.msSize)}${opt('l', 'Grande', s.msSize)}</select></label>
    <label>Forma de las barras<select data-s="shape">${opt('rounded', 'Redondeada', s.shape)}${opt('square', 'Rectangular', s.shape)}${opt('pill', 'Píldora', s.shape)}</select></label>
    <label>Inicio del rango<input type="date" data-s="rangeStart" value="${esc(s.rangeStart)}"><span class="hint">Vacío = automático</span></label>
    <label>Fin del rango<input type="date" data-s="rangeEnd" value="${esc(s.rangeEnd)}"><span class="hint">Vacío = automático</span></label>
    <div></div>
    ${chk('showTitle', 'Mostrar título')}
    ${chk('showToday', 'Mostrar línea de “Hoy”')}
    ${chk('showDates', 'Mostrar fechas junto a las barras')}
    ${chk('showProgress', 'Mostrar % de avance')}
    ${chk('showLinks', 'Mostrar dependencias (flechas)')}

  </div>`;
}

/* ================================================================ dependencias (modelo) */
/* Tipos de dependencia. Internamente se guardan en inglés (FS/SS/FF/SF, como MS Project en inglés);
 * en la interfaz se muestran como en MS Project en español: FC, CC, FF, CF. */
const LINK_TYPES = ['FS', 'SS', 'FF', 'SF'];
const LINK_ES = { FS: 'FC', SS: 'CC', FF: 'FF', SF: 'CF' };
const LINK_FROM_ES = { FC: 'FS', CC: 'SS', FF: 'FF', CF: 'SF', FS: 'FS', SS: 'SS', SF: 'SF' };
const LINK_NAME = { FS: 'Fin a comienzo', SS: 'Comienzo a comienzo', FF: 'Fin a fin', SF: 'Comienzo a fin' };

/* Puntos en el tiempo (en días, como instantes al inicio del día):
 * una tarea ocupa [start, end+1); un hito es un punto en su día. Para que "la tarea termina el 10 y el hito
 * es el 10" se cumpla, el hito como sucesora cuenta como el final de su día. */
function predStart(a) { return toDay(a.start); }
function predFinish(a) { return a.type === 'milestone' ? toDay(a.start) : toDay(a.end) + 1; }
function succStart(b) { return toDay(b.start) + (b.type === 'milestone' ? 1 : 0); }
function succFinish(b) { return b.type === 'milestone' ? toDay(b.start) + 1 : toDay(b.end) + 1; }

/* ---------------------------------------------------------------- calendario laboral
 * Días como enteros (días desde 1970). cal = null significa "todos los días son laborables". */
function calOf(p) {
  const st = p.settings;
  if (!st.useWorkdays || !st.workdays || !st.workdays.length) return null;
  return { wd: new Set(st.workdays), hol: new Set((st.holidays || []).map(h => toDay(h.date))) };
}
function isWork(cal, d) { return !cal || (cal.wd.has(ymd(d)[3]) && !cal.hol.has(d)); }
function nextWork(cal, d) { if (!cal) return d; for (let i = 0; i < 3700 && !isWork(cal, d); i++) d++; return d; }
function prevWork(cal, d) { if (!cal) return d; for (let i = 0; i < 3700 && !isWork(cal, d); i++) d--; return d; }
/* Avanza (n>0) o retrocede (n<0) n días laborables desde el instante t (inicio de día) */
function workShift(cal, t, n) {
  if (n > 0) for (let i = 0; i < n; i++) t = nextWork(cal, t) + 1;
  else for (let i = 0; i < -n; i++) t = prevWork(cal, t - 1);
  return t;
}
/* Días laborables en [a, b) con signo */
function workCount(cal, a, b) {
  if (b < a) return -workCount(cal, b, a);
  if (!cal) return b - a;
  let n = 0; for (let d = a; d < b; d++) if (isWork(cal, d)) n++;
  return n;
}
function workDur(cal, it) { return workCount(cal, toDay(it.start), toDay(it.end) + 1); }
function endFromStart(cal, st, wd) {
  if (!cal) return st + wd - 1;
  let d = st, n = 0;
  for (let i = 0; i < 40000; i++, d++) if (isWork(cal, d) && ++n >= wd) return d;
  return d;
}
function startFromEnd(cal, en, wd) {
  if (!cal) return en - wd + 1;
  let d = en, n = 0;
  for (let i = 0; i < 40000; i++, d--) if (isWork(cal, d) && ++n >= wd) return d;
  return d;
}
/* Coloca un elemento para que empiece en el día st, conservando su duración laboral */
function placeAt(cal, it, st) {
  if (it.type === 'milestone') { it.start = it.end = fromDay(st); return; }
  const wd = workDur(cal, it);
  if (!cal || wd <= 0) { const len = toDay(it.end) - toDay(it.start); it.start = fromDay(st); it.end = fromDay(st + len); return; }
  st = nextWork(cal, st);
  it.start = fromDay(st); it.end = fromDay(endFromStart(cal, st, wd));
}

/* ---------------------------------------------------------------- restricciones de dependencias
 * linkReq devuelve el día de inicio más temprano que la dependencia l permite a la sucesora B.
 * Los desfases (lag) se cuentan en días laborables. */
function linkReq(cal, l, A, B) {
  const lag = l.lag || 0;
  const base = (l.type === 'SS' || l.type === 'SF') ? predStart(A) : predFinish(A);
  const E = workShift(cal, base, lag);                    // instante requerido
  const startType = l.type === 'FS' || l.type === 'SS';
  if (B.type === 'milestone') {                           // el hito es un punto al final de su día
    let r = E - 1;
    if (A.type === 'milestone' && startType) r = Math.max(r, toDay(A.start) + (lag > 0 ? lag : 0));
    return r;
  }
  if (startType) return nextWork(cal, E);
  // FF / CF: el fin de B (fin de su último día) debe ser >= E
  const wd = workDur(cal, B);
  if (!cal || wd <= 0) return E - 1 - (toDay(B.end) - toDay(B.start));
  return startFromEnd(cal, prevWork(cal, E - 1), wd);
}
/* Holgura de un vínculo en días naturales: negativa = la sucesora viola la dependencia. */
function linkSlack(p, l, byId) {
  const a = byId.get(l.from), b = byId.get(l.to); if (!a || !b) return null;
  return toDay(b.start) - linkReq(calOf(p), l, a, b);
}
const itemMap = p => new Map(p.items.map(i => [i.id, i]));

/* ¿Crear from→to formaría un ciclo? (to ya llega a from siguiendo sucesoras) */
function wouldCycle(p, from, to) {
  if (from === to) return true;
  const succ = new Map(); p.links.forEach(l => { if (!succ.has(l.from)) succ.set(l.from, []); succ.get(l.from).push(l.to); });
  const seen = new Set(); const stack = [to];
  while (stack.length) { const n = stack.pop(); if (n === from) return true; if (seen.has(n)) continue; seen.add(n); (succ.get(n) || []).forEach(x => stack.push(x)); }
  return false;
}

/* Orden topológico de los elementos según las dependencias (no hay ciclos: se rechazan al crearlas) */
function topoOrder(p) {
  const indeg = new Map(p.items.map(i => [i.id, 0])); const out = new Map();
  for (const l of p.links) { indeg.set(l.to, (indeg.get(l.to) || 0) + 1); if (!out.has(l.from)) out.set(l.from, []); out.get(l.from).push(l.to); }
  const q = p.items.filter(i => !indeg.get(i.id)).map(i => i.id); const order = [];
  while (q.length) { const id = q.shift(); order.push(id); for (const t of out.get(id) || []) { indeg.set(t, indeg.get(t) - 1); if (!indeg.get(t)) q.push(t); } }
  return order;
}
function incomingMap(p) { const m = new Map(); p.links.forEach(l => { if (!m.has(l.to)) m.set(l.to, []); m.get(l.to).push(l); }); return m; }
function requiredStart(cal, ls, B, byId) {
  let req = -Infinity;
  for (const l of ls) { const A = byId.get(l.from); if (A) req = Math.max(req, linkReq(cal, l, A, B)); }
  return req === -Infinity ? null : req;
}

/* Programación según el modo:
 *   'auto' → cada elemento con predecesoras empieza exactamente cuando sus dependencias lo permiten
 *            (se adelanta y se atrasa con ellas), como "lo antes posible" en MS Project.
 *   'push' → solo se empujan hacia adelante las sucesoras que violan una dependencia.
 *   'off'  → no se mueve nada (los conflictos se marcan en rojo).
 * Devuelve cuántos elementos cambiaron de fecha. */
function reschedule(p, mode = p.settings.scheduleMode) {
  if (mode === 'off' || !p.links.length) return 0;
  const cal = calOf(p), byId = itemMap(p), inc = incomingMap(p);
  let moved = 0;
  for (const id of topoOrder(p)) {
    const ls = inc.get(id); if (!ls) continue;
    const B = byId.get(id); const req = requiredStart(cal, ls, B, byId); if (req === null) continue;
    const cur = toDay(B.start);
    if (mode === 'auto' ? req !== cur : req > cur) {
      const before = B.start + B.end; placeAt(cal, B, req);
      if (B.start + B.end !== before) moved++;
    }
  }
  return moved;
}
/* Convierte la holgura actual en desfase para que el modo automático conserve las fechas */
function absorbSlack(p) {
  const cal = calOf(p), byId = itemMap(p), inc = incomingMap(p);
  for (const [id, ls] of inc) {
    const B = byId.get(id); const req = requiredStart(cal, ls, B, byId); if (req === null) continue;
    const delta = workCount(cal, req, toDay(B.start));
    if (delta) ls.forEach(l => { l.lag = (l.lag || 0) + delta; });
  }
}
/* En modo automático, mover a mano una sucesora ajusta el desfase de sus dependencias (como en MS Project) */
function shiftIncomingLags(p, it, oldStart, newStart, origLags) {
  if (p.settings.scheduleMode !== 'auto') return false;
  const ls = p.links.filter(l => l.to === it.id); if (!ls.length) return false;
  const delta = workCount(calOf(p), oldStart, newStart);
  ls.forEach(l => { l.lag = (origLags ? (origLags.get(l.id) || 0) : (l.lag || 0)) + delta; });
  return true;
}

/* Texto de predecesoras al estilo MS Project: "3, 5CC+2d" (números de fila) */
function predText(p, id) {
  const row = new Map(p.items.map((x, i) => [x.id, i + 1]));
  return p.links.filter(l => l.to === id && row.has(l.from)).map(l => {
    let t = String(row.get(l.from));
    if (l.type !== 'FS' || l.lag) t += LINK_ES[l.type];
    if (l.lag) t += (l.lag > 0 ? '+' : '') + l.lag + 'd';
    return t;
  }).join(', ');
}
/* Analiza "3, 5CC+2d, 7FF-1" → [{row, type, lag}] o lanza un Error con mensaje para el usuario */
function parsePred(text) {
  const out = [];
  for (const raw of String(text || '').split(/[,;]/)) {
    const tok = raw.trim().toUpperCase(); if (!tok) continue;
    const m = /^(\d+)\s*(FC|CC|FF|CF|FS|SS|SF)?\s*(?:([+-])\s*(\d+)\s*(?:D|DIAS|DÍAS|DAYS?)?)?$/.exec(tok);
    if (!m) throw new Error(`“${raw.trim()}” no es válido. Usa el número de fila, por ejemplo: 3, 5CC, 7FC+2d`);
    out.push({ row: +m[1], type: LINK_FROM_ES[m[2] || 'FC'], lag: m[3] ? (m[3] === '-' ? -1 : 1) * +m[4] : 0 });
  }
  return out;
}

/* ================================================================ diagrama: layout (posiciones) */
/* layoutChart calcula TODAS las posiciones y produce una lista de figuras simples e independientes del
 * formato de salida. Figuras (coordenadas en px):
 *   rect    {x,y,w,h,rx,fill,fillOpacity,stroke,sw,dash,corners:'top',clip:{x,y,w,h,rx}}
 *   line    {x1,y1,x2,y2,stroke,sw,dash,opacity}
 *   text    {x,y,anchor,runs:[{text,size,weight,fill,dx}]}   (y = línea base)
 *   diamond {cx,cy,r,fill,stroke,sw}
 *   circle  {cx,cy,r,fill,stroke,sw,dash}
 *   poly    {pts:[[x,y]..],stroke,sw,dash,fill,closed}
 *   group   {id|link, children}
 *   hit / hitpoly: zonas invisibles para el ratón (solo en pantalla)
 * Las figuras marcadas ui:true (selección, asas) no se exportan.
 * Además devuelve boxes: la caja de cada tarea/hito, para flechas y futuros exportadores. */
function layoutChart(p, { width, fixed = null, selId = null, selLink = null }) {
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
    p.lanes.forEach((l, i) => groups.push({ id: l.id, name: l.name, color: laneColor(l, i, th), tasks: items.filter(it => it.type === 'task' && it.lane === l.id), ms: items.filter(it => it.type === 'milestone' && it.lane === l.id) }));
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
    if (i >= 0) return laneColor(p.lanes[i], i, th);
    return it.type === 'milestone' ? th.ms : th.palette[0];
  };
  const bg = [], grid = [], links = [], fg = [];
  const boxes = {};
  const msK = MS_SIZES[st.msSize] || 1, rL = 8 * msK; // tamaño de los hitos (rL = radio en carriles)
  const linked = new Set(); p.links.forEach(l => { linked.add(l.from); linked.add(l.to); });
  const T = (x, y, runs, anchor = 'start') => ({ t: 'text', x, y, anchor, runs });
  const run = (text, size, weight, fill, dx) => ({ text, size, weight, fill, dx });
  /* asa para crear dependencias arrastrando (solo visible con el elemento seleccionado) */
  const linkHandle = (cx, cy) => [
    { t: 'circle', cx, cy, r: 5, fill: th.bg, stroke: th.text, sw: 1.5, ui: true },
    { t: 'hit', x: cx - 8, y: cy - 8, w: 16, h: 16, handle: 'link', cls: 'h-link', title: 'Arrastra hasta otra tarea para crear una dependencia' },
  ];

  let y = 18;
  /* ----- título ----- */
  if (st.showTitle && (p.title || p.subtitle)) {
    if (p.title) { fg.push(T(20, y + 20, [run(p.title, 22, 700, th.text)])); y += 30; }
    if (p.subtitle) { fg.push(T(20, y + 14, [run(p.subtitle, 13.5, 400, th.muted)])); y += 22; }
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
    const rT = 9 * msK; // radio del marcador en la banda superior
    const lvH = 30, bandH = levels * lvH + 17 + rT + (topMs.some(m => linked.has(m.id) || m.id === selId) ? 8 : 0);
    const cy = y + levels * lvH + 5 + rT;
    for (const s of spans) {
      const dateY = cy - rT - 6 - s.level * lvH, nameY = dateY - 13, tx = s.a + s.w / 2, sel = s.it.id === selId;
      if (s.level > 0) grid.push({ t: 'line', x1: s.cx, y1: dateY + 4, x2: s.cx, y2: cy - rT, stroke: th.muted, sw: 1, dash: '2 2' });
      const ch = [
        T(tx, nameY, [run(s.name, 12, 600, th.text)], 'middle'),
        T(tx, dateY, [run(s.date, 11, 400, th.muted)], 'middle'),
        { t: 'marker', shape: msIconOf(p, s.it), cx: s.cx, cy, r: rT, fill: colorOf(s.it), stroke: th.bg, sw: 1.5, on: onColor(colorOf(s.it)) },
        { t: 'hit', x: Math.min(s.a, s.cx - rT), y: nameY - 12, w: Math.max(s.w, 2 * rT), h: cy + rT + 1 - nameY + 12, handle: 'move', cls: 'h-move' },
      ];
      if (sel) ch.push({ t: 'circle', cx: s.cx, cy, r: rT + 4, fill: 'none', stroke: th.text, sw: 1, dash: '3 2', ui: true }, ...linkHandle(s.cx + rT + 11, cy));
      fg.push({ t: 'group', id: s.it.id, children: ch });
      boxes[s.it.id] = { kind: 'milestone', x: s.cx - rT, y: cy - rT, w: 2 * rT, h: 2 * rT, cx: s.cx, cy, top: true };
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
  fg.push({ t: 'rect', x: L, y: scaleTop, w: plotW, h: h1 + h2, rx: 5, fill: th.s2 });
  const strongX = [];
  if (major) {
    fg.push({ t: 'rect', x: L, y: scaleTop, w: plotW, h: h1, rx: 5, corners: 'top', fill: th.s1 });
    for (let d = unitStart(r0, major); d < r1x; d = unitNext(d, major)) {
      const a = Math.max(d, r0), b = Math.min(unitNext(d, major), r1x); const x = X(a), w = X(b) - x;
      if (a > r0) { fg.push({ t: 'line', x1: x, y1: scaleTop + 4, x2: x, y2: scaleTop + h1 - 4, stroke: th.s1t, sw: 1, opacity: .35 }); strongX.push(x); }
      const lbl = majorLabel(d, major, w);
      if (lbl) fg.push(T(x + w / 2, scaleTop + 16.5, [run(lbl, 12, 600, th.s1t)], 'middle'));
    }
  }
  const minorX = [];
  for (let d = unitStart(r0, unit); d < r1x; d = unitNext(d, unit)) {
    const a = Math.max(d, r0), b = Math.min(unitNext(d, unit), r1x); const x = X(a), w = X(b) - x;
    if (a > r0) { fg.push({ t: 'line', x1: x, y1: scaleTop + h1 + 5, x2: x, y2: scaleTop + h1 + h2 - 5, stroke: th.s2t, sw: 1, opacity: .25 }); minorX.push(x); }
    const lbl = minorLabel(d, unit, w);
    if (lbl) fg.push(T(x + w / 2, scaleTop + h1 + 16, [run(lbl, 11.5, 400, th.s2t)], 'middle'));
  }
  y = scaleTop + h1 + h2 + 8;
  const bodyTop = y;

  /* ----- carriles y barras ----- */
  const rowH = 30, msRowH = Math.max(28, Math.ceil(2 * rL + 10)), barH = 20;
  const shapeR = st.shape === 'square' ? 0 : st.shape === 'pill' ? barH / 2 : 4;
  const taskGeom = it => {
    const s = toDay(it.start), e = toDay(it.end);
    const x = X(s), w = Math.max(X(e + 1) - x, 3);
    const label = it.name || '(sin nombre)'; const lw = tw(label, 12, 600);
    const inside = lw + 16 <= w;
    const extras = [st.showDates ? dateRange(s, e) : '', st.showProgress && it.progress ? it.progress + '%' : ''].filter(Boolean).join(' · ');
    const ew = extras ? tw(extras, 11, 400) : 0;
    const gap = linked.has(it.id) && st.showLinks ? 10 : 6; // deja sitio a la flecha que sale de la barra
    const outW = inside ? (extras ? ew + gap : 0) : lw + (extras ? ew + 8 : 0) + gap;
    let side = 'right';
    if (outW && x + w + outW > R && x - outW >= L - laneW + 4) side = 'left';
    const a = side === 'left' ? x - outW - 2 : x, b = side === 'left' ? x + w : x + w + outW + 2;
    return { it, s, e, x, w, label, lw, inside, extras, ew, side, gap, a, b };
  };

  groups.forEach((g, gi) => {
    const gTop = y;
    let msLevels = 0, msSpans = [];
    if (g.ms.length) {
      msSpans = g.ms.map(it => {
        const d = toDay(it.start), cx = X(d) + dayW / 2, name = it.name || '(hito)';
        const txt = st.showDates ? `${name}  ${dShort(d)}` : name; const w = tw(txt, 12, 600);
        const left = cx + rL + 6 + w > W - 6 && cx - rL - 6 - w > L; // sin espacio a la derecha: etiqueta a la izquierda
        return { it, d, cx, name, left, a: left ? cx - rL - 6 - w : cx - rL - 1, b: left ? cx + rL + 1 : cx + rL + 6 + w };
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

    bg.push({ t: 'rect', x: hasLanes ? 20 : L, y: gTop, w: R - (hasLanes ? 20 : L), h: gH, fill: gi % 2 ? th.laneB : th.laneA });
    if (hasLanes) {
      fg.push({ t: 'rect', x: 20, y: gTop + 3, w: laneW - 10, h: gH - 6, rx: 5, fill: g.color });
      const tc = onColor(g.color), ly = gTop + gH / 2 - (labelLines.length - 1) * 8 + 4.5;
      labelLines.forEach((ln, k) => fg.push(T(20 + (laneW - 10) / 2, ly + k * 16, [run(ln, 13, 600, tc)], 'middle')));
    }
    let cy0 = gTop + 6;
    for (const s of msSpans) {
      const cy = cy0 + s.level * msRowH + msRowH / 2; const sel = s.it.id === selId;
      const runs = [run(s.name, 12, 600, th.text)];
      if (st.showDates) runs.push(run(dShort(s.d), 11, 400, th.muted, 6));
      const ch = [
        { t: 'marker', shape: msIconOf(p, s.it), cx: s.cx, cy, r: rL, fill: colorOf(s.it), stroke: th.bg, sw: 1.5, on: onColor(colorOf(s.it)) },
        s.left ? T(s.cx - rL - 5, cy + 4, runs, 'end') : T(s.cx + rL + 5, cy + 4, runs),
        { t: 'hit', x: s.a, y: cy - Math.max(10, rL), w: s.b - s.a, h: 2 * Math.max(10, rL), handle: 'move', cls: 'h-move' },
      ];
      if (sel) ch.push({ t: 'circle', cx: s.cx, cy, r: rL + 4, fill: 'none', stroke: th.text, sw: 1, dash: '3 2', ui: true }, ...linkHandle(s.cx, cy + rL + 6));
      fg.push({ t: 'group', id: s.it.id, children: ch });
      boxes[s.it.id] = { kind: 'milestone', x: s.cx - rL, y: cy - rL, w: 2 * rL, h: 2 * rL, cx: s.cx, cy };
    }
    cy0 += msLevels * msRowH;
    for (const t of tg) {
      const by = cy0 + t.level * rowH + (rowH - barH) / 2; const c = colorOf(t.it); const id = t.it.id; const sel = id === selId;
      const rx = Math.min(shapeR, t.w / 2);
      const ch = [{ t: 'rect', x: t.x, y: by, w: t.w, h: barH, rx, fill: c }];
      if (st.showProgress && t.it.progress > 0) {
        ch.push({ t: 'rect', x: t.x, y: by + barH - 5, w: t.w * t.it.progress / 100, h: 5, fill: onColor(c) === '#ffffff' ? '#ffffff' : '#000000', fillOpacity: .45, clip: { x: t.x, y: by, w: t.w, h: barH, rx } });
      }
      if (sel) ch.push({ t: 'rect', x: t.x - 3, y: by - 3, w: t.w + 6, h: barH + 6, rx: rx + 3, fill: 'none', stroke: th.text, sw: 1.2, dash: '4 3', ui: true });
      const ty = by + barH / 2 + 4.2;
      if (t.inside) ch.push(T(t.x + 8, ty, [run(t.label, 12, 600, onColor(c))]));
      const ext = t.extras ? run(t.extras, 11, 400, th.muted) : null;
      const outX = t.side === 'right' ? t.x + t.w + t.gap : t.x - t.gap, anchor = t.side === 'right' ? 'start' : 'end';
      if (t.inside && ext) ch.push(T(outX, ty, [ext], anchor));
      else if (!t.inside) ch.push(T(outX, ty, ext ? [run(t.label, 12, 600, th.text), { ...ext, dx: 6 }] : [run(t.label, 12, 600, th.text)], anchor));
      const hw = Math.min(8, t.w / 3);
      ch.push(
        { t: 'hit', x: t.x, y: by, w: t.w, h: barH, handle: 'move', cls: 'h-move' },
        { t: 'hit', x: t.x - 3, y: by, w: hw + 3, h: barH, handle: 'start', cls: 'h-edge' },
        { t: 'hit', x: t.x + t.w - hw, y: by, w: hw + 3, h: barH, handle: 'end', cls: 'h-edge' },
      );
      if (sel) ch.push(...linkHandle(t.x + t.w + 10, by - 2));
      fg.push({ t: 'group', id, children: ch });
      boxes[id] = { kind: 'task', x: t.x, y: by, w: t.w, h: barH, cx: t.x + t.w / 2, cy: by + barH / 2 };
    }
    y += gH + 2;
  });
  const bodyBottom = y;

  /* ----- dependencias (flechas en ángulo recto) ----- */
  if (st.showLinks) {
    const byId = itemMap(p);
    for (const l of p.links) {
      const A = boxes[l.from], B = boxes[l.to]; if (!A || !B) continue;
      const fromEnd = l.type === 'FS' || l.type === 'FF', toStart = l.type === 'FS' || l.type === 'SS';
      const ax = fromEnd ? A.x + A.w : A.x, ay = A.cy;
      const bx = toStart ? B.x : B.x + B.w, by = B.cy;
      const g = 8, dir = toStart ? 1 : -1;            // dir: sentido horizontal de llegada (1 = hacia la derecha)
      const ex = fromEnd ? ax + g : ax - g;           // salida desde la predecesora
      const nx = bx - dir * g;                        // aproximación a la sucesora
      const vy = by >= ay ? 1 : -1;                   // sentido vertical de A hacia B
      const rows = Math.abs(by - ay) >= 1;            // están en filas distintas
      // Las etiquetas de los hitos van a los lados del marcador: las flechas entran y salen de ellos en vertical.
      const aV = rows && A.kind === 'milestone', bV = rows && B.kind === 'milestone';
      const aEdge = ay + vy * A.h / 2, bEdge = by - vy * B.h / 2;
      let pts = null;
      if (aV && bV) {
        const mid = (aEdge + bEdge) / 2;
        pts = Math.abs(A.cx - B.cx) < 1 ? [[A.cx, aEdge], [B.cx, bEdge - vy * 5]] : [[A.cx, aEdge], [A.cx, mid], [B.cx, mid], [B.cx, bEdge - vy * 5]];
      } else if (bV && (fromEnd ? B.cx >= ax : B.cx <= ax)) {
        // De tarea a hito: salir por el borde superior/inferior de la barra (no cruzar su etiqueta lateral),
        // avanzar por el espacio entre filas junto al hito y entrar en él en vertical.
        const x0 = fromEnd ? ax - Math.min(5, A.w / 3) : ax + Math.min(5, A.w / 3);
        const yM = by - vy * Math.max(B.h / 2 + 11, msRowH / 2); // deja un tramo final visible para la punta
        pts = [[x0, ay + vy * A.h / 2], [x0, yM], [B.cx, yM], [B.cx, bEdge - vy * 5]];
      } else if (aV && (toStart ? A.cx <= nx : A.cx >= nx)) {
        pts = [[A.cx, aEdge], [A.cx, by], [bx - dir * 5, by]];
      } else if (toStart ? ex <= nx + 0.5 : ex >= nx - 0.5) {
        pts = [[ax, ay], [ex, ay], [ex, by], [bx - dir * 5, by]];
      } else {
        const midY = !rows ? by - B.h / 2 - 6 : by - vy * (B.h / 2 + 5);
        pts = [[ax, ay], [ex, ay], [ex, midY], [nx, midY], [nx, by], [bx - dir * 5, by]];
      }
      // punta de flecha según la dirección del último tramo
      const [px, py] = pts[pts.length - 2], [qx, qy] = pts[pts.length - 1];
      const len = Math.hypot(qx - px, qy - py) || 1, ux = (qx - px) / len, uy = (qy - py) / len;
      const tip = [qx + ux * 5, qy + uy * 5];
      const head = [tip, [tip[0] - ux * 6 - uy * 4, tip[1] - uy * 6 + ux * 4], [tip[0] - ux * 6 + uy * 4, tip[1] - uy * 6 - ux * 4]];
      const slack = linkSlack(p, l, byId); const bad = slack !== null && slack < 0; const sel = l.id === selLink;
      const col = sel ? th.text : bad ? th.today : th.muted;
      links.push({ t: 'group', link: l.id, children: [
        { t: 'poly', pts, stroke: col, sw: sel ? 2 : 1.3, dash: bad ? '4 3' : null, fill: 'none' },
        { t: 'poly', pts: head, fill: col, closed: true },
        { t: 'hitpoly', pts, title: `${(byId.get(l.from) || {}).name || ''} → ${(byId.get(l.to) || {}).name || ''} · ${LINK_NAME[l.type]}${l.lag ? ` ${l.lag > 0 ? '+' : ''}${l.lag} d` : ''}${bad ? ' · CONFLICTO' : ''}` },
      ] });
    }
  }

  /* ----- días no laborables (fines de semana y feriados) ----- */
  const cal = calOf(p);
  if (cal && st.showNonWork && dayW >= 2.5) {
    let runStart = null;
    for (let d = r0; d <= r1x; d++) {
      const off = d < r1x && !isWork(cal, d);
      if (off && runStart === null) runStart = d;
      if (!off && runStart !== null) { grid.push({ t: 'rect', x: X(runStart), y: bodyTop, w: X(d) - X(runStart), h: bodyBottom - bodyTop, fill: th.grid, fillOpacity: .55 }); runStart = null; }
    }
  }

  /* ----- rejilla y línea de hoy ----- */
  for (const x of minorX) grid.push({ t: 'line', x1: x, y1: bodyTop, x2: x, y2: bodyBottom, stroke: th.grid, sw: 1 });
  for (const x of strongX) grid.push({ t: 'line', x1: x, y1: bodyTop, x2: x, y2: bodyBottom, stroke: th.muted, sw: 1, opacity: .35 });
  let H = bodyBottom + 16;
  const td = todayDay();
  if (st.showToday && td >= r0 && td < r1x) {
    const x = X(td) + dayW / 2;
    grid.push({ t: 'line', x1: x, y1: scaleTop + h1 + h2, x2: x, y2: bodyBottom + 4, stroke: th.today, sw: 1.5, dash: '5 3' });
    const lw = tw('Hoy', 11, 700) + 12;
    fg.push({ t: 'rect', x: x - lw / 2, y: bodyBottom + 4, w: lw, h: 18, rx: 9, fill: th.today }, T(x, bodyBottom + 17, [run('Hoy', 11, 700, '#ffffff')], 'middle'));
    H = bodyBottom + 32;
  }

  return { W, H, font, bg: th.bg, layers: [bg, grid, links, fg], boxes, geom: { r0, r1: r1x, unit, dayW } };
}

/* ================================================================ diagrama: dibujo SVG */
/* Geometría de cada forma de hito (centro cx,cy; radio r). Devuelve SVG. */
function markerSVG(s) {
  const { cx, cy, r } = s, n = v => r1(v);
  const paint = `fill="${s.fill}"${s.stroke ? ` stroke="${s.stroke}" stroke-width="${s.sw || 1}" stroke-linejoin="round"` : ''}`;
  const poly = pts => `<polygon points="${pts.map(([x, y]) => `${n(x)},${n(y)}`).join(' ')}" ${paint}/>`;
  switch (s.shape) {
    case 'circle': return `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * .85)}" ${paint}/>`;
    case 'square': { const h = r * .78; return `<rect x="${n(cx - h)}" y="${n(cy - h)}" width="${n(2 * h)}" height="${n(2 * h)}" rx="${n(r * .15)}" ${paint}/>`; }
    case 'triangle': return poly([[cx, cy - r], [cx + r * .95, cy + r * .72], [cx - r * .95, cy + r * .72]]);
    case 'triangleDown': return poly([[cx, cy + r], [cx + r * .95, cy - r * .72], [cx - r * .95, cy - r * .72]]);
    case 'star': {
      const pts = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .48 : r * 1.12; pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a) + r * .08]); }
      return poly(pts);
    }
    case 'hexagon': { const pts = []; for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; pts.push([cx + r * .95 * Math.cos(a), cy + r * .95 * Math.sin(a)]); } return poly(pts); }
    case 'flag': {
      const x0 = cx - r * .55, top = cy - r, bot = cy + r;
      return `<rect x="${n(x0 - r * .11)}" y="${n(top)}" width="${n(r * .22)}" height="${n(bot - top)}" rx="${n(r * .1)}" fill="${s.fill}"/>`
        + poly([[x0, top], [x0 + r * 1.45, top + r * .48], [x0, top + r * .98]]);
    }
    case 'check':
      return `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * .9)}" ${paint}/>`
        + `<polyline points="${n(cx - r * .42)},${n(cy + r * .02)} ${n(cx - r * .1)},${n(cy + r * .34)} ${n(cx + r * .45)},${n(cy - r * .3)}" fill="none" stroke="${s.on || '#fff'}" stroke-width="${n(Math.max(1.6, r * .22))}" stroke-linecap="round" stroke-linejoin="round"/>`;
    default: return poly([[cx, cy - r], [cx + r, cy], [cx, cy + r], [cx - r, cy]]);
  }
}

function renderSVG(lay, { interactive = false } = {}) {
  let clipN = 0; const n = v => r1(v);
  const dashA = d => d ? ` stroke-dasharray="${d}"` : '';
  const pts = a => a.map(([x, y]) => `${n(x)},${n(y)}`).join(' ');
  const shape = s => {
    if (s.ui && !interactive) return '';
    switch (s.t) {
      case 'rect': {
        const paint = `fill="${s.fill}"${s.fillOpacity != null ? ` fill-opacity="${s.fillOpacity}"` : ''}${s.stroke ? ` stroke="${s.stroke}" stroke-width="${s.sw || 1}"` : ''}${dashA(s.dash)}`;
        let clip = '', defs = '';
        if (s.clip) { const id = `cp${clipN++}`; defs = `<clipPath id="${id}"><rect x="${n(s.clip.x)}" y="${n(s.clip.y)}" width="${n(s.clip.w)}" height="${n(s.clip.h)}" rx="${n(s.clip.rx || 0)}"/></clipPath>`; clip = ` clip-path="url(#${id})"`; }
        if (s.corners === 'top') {
          const r = s.rx || 0;
          return `<path d="M${n(s.x)} ${n(s.y + s.h)}V${n(s.y + r)}a${r} ${r} 0 0 1 ${r} ${-r}H${n(s.x + s.w - r)}a${r} ${r} 0 0 1 ${r} ${r}V${n(s.y + s.h)}Z" ${paint}/>`;
        }
        return `${defs}<rect x="${n(s.x)}" y="${n(s.y)}" width="${n(Math.max(0, s.w))}" height="${n(s.h)}"${s.rx ? ` rx="${n(s.rx)}"` : ''} ${paint}${clip}/>`;
      }
      case 'line':
        return `<line x1="${n(s.x1)}" y1="${n(s.y1)}" x2="${n(s.x2)}" y2="${n(s.y2)}" stroke="${s.stroke}" stroke-width="${s.sw || 1}"${s.opacity != null ? ` stroke-opacity="${s.opacity}"` : ''}${dashA(s.dash)}/>`;
      case 'text': {
        const spans = s.runs.map(r => `<tspan${r.dx ? ` dx="${r.dx}"` : ''} font-size="${r.size}" font-weight="${r.weight || 400}" fill="${r.fill}">${esc(r.text)}</tspan>`).join('');
        return `<text x="${n(s.x)}" y="${n(s.y)}"${s.anchor !== 'start' ? ` text-anchor="${s.anchor}"` : ''}>${spans}</text>`;
      }
      case 'marker': return markerSVG(s);
      case 'diamond':
        return `<path d="M${n(s.cx)} ${n(s.cy - s.r)}L${n(s.cx + s.r)} ${n(s.cy)}L${n(s.cx)} ${n(s.cy + s.r)}L${n(s.cx - s.r)} ${n(s.cy)}Z" fill="${s.fill}"${s.stroke ? ` stroke="${s.stroke}" stroke-width="${s.sw || 1}"` : ''}/>`;
      case 'circle':
        return `<circle cx="${n(s.cx)}" cy="${n(s.cy)}" r="${s.r}" fill="${s.fill}"${s.stroke ? ` stroke="${s.stroke}" stroke-width="${s.sw || 1}"` : ''}${dashA(s.dash)}/>`;
      case 'poly':
        return s.closed
          ? `<polygon points="${pts(s.pts)}" fill="${s.fill}"/>`
          : `<polyline points="${pts(s.pts)}" fill="none" stroke="${s.stroke}" stroke-width="${s.sw || 1}" stroke-linejoin="round"${dashA(s.dash)}/>`;
      case 'hit':
        return interactive ? `<rect class="${s.cls}" data-handle="${s.handle}" x="${n(s.x)}" y="${n(s.y)}" width="${n(Math.max(1, s.w))}" height="${n(s.h)}" fill="transparent">${s.title ? `<title>${esc(s.title)}</title>` : ''}</rect>` : '';
      case 'hitpoly':
        return interactive ? `<polyline class="h-linkline" points="${pts(s.pts)}" fill="none" stroke="transparent" stroke-width="9">${s.title ? `<title>${esc(s.title)}</title>` : ''}</polyline>` : '';
      case 'group': {
        const inner = s.children.map(shape).join('');
        return `<g${s.id ? ` data-id="${s.id}"` : ''}${s.link ? ` data-link="${s.link}"` : ''}>${inner}</g>`;
      }
    }
    return '';
  };
  const body = lay.layers.map(layer => layer.map(shape).join('\n')).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${lay.W}" height="${lay.H}" viewBox="0 0 ${lay.W} ${lay.H}" font-family="${esc(lay.font)}">
<rect width="${lay.W}" height="${lay.H}" fill="${lay.bg}"/>
${body}
</svg>`;
}

/* Compatibilidad: calcula + dibuja en un paso */
function buildChart(p, { width, interactive, fixed }) {
  const lay = layoutChart(p, { width, fixed, selId: interactive ? S.sel : null, selLink: interactive ? S.selLink : null });
  return { svg: renderSVG(lay, { interactive }), W: lay.W, H: lay.H, geom: lay.geom, layout: lay };
}

function chartWidth() { return Math.max($('#chartWrap').clientWidth - 34, 720); }
function renderChart() {
  if (!S.p) return;
  const res = buildChart(S.p, { width: chartWidth(), interactive: true, fixed: S.dragRange });
  $('#chart').innerHTML = res.svg; S.geom = res.geom;
}

/* ----- interacción en el diagrama: mover, redimensionar, crear y seleccionar dependencias ----- */
function onChartDown(e) {
  if (e.button !== 0 || !S.p) return;
  const h = e.target.closest('[data-handle]'); const g = e.target.closest('[data-id]'); const lk = e.target.closest('[data-link]');
  if (lk && !h) { // clic en una flecha: seleccionar la dependencia
    S.selLink = lk.dataset.link; S.sel = null; renderChart(); highlightRow();
    setStatus('Dependencia seleccionada · Supr para eliminar'); return;
  }
  if (!h || !g) { if (S.sel || S.selLink) { S.sel = null; S.selLink = null; renderChart(); highlightRow(); } return; }
  const it = S.p.items.find(i => i.id === g.dataset.id); if (!it) return;
  e.preventDefault();
  S.selLink = null;
  if (h.dataset.handle === 'link') return startLinkDrag(e, it);
  S.sel = it.id;
  S.drag = {
    id: it.id, mode: h.dataset.handle, x0: e.clientX, s: toDay(it.start), e: toDay(it.end || it.start), moved: false,
    orig: new Map(S.p.items.map(i => [i.id, [i.start, i.end]])),
    origLags: new Map(S.p.links.map(l => [l.id, l.lag || 0])),
  };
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
  // Restaurar las fechas originales antes de reprogramar: si el usuario retrocede, las sucesoras vuelven a su sitio.
  for (const x of S.p.items) { const o = d.orig.get(x.id); if (o) { x.start = o[0]; x.end = o[1]; } }
  for (const l of S.p.links) if (d.origLags.has(l.id)) l.lag = d.origLags.get(l.id);
  it.start = fromDay(s); it.end = fromDay(it.type === 'milestone' ? s : en);
  if (s !== d.s) shiftIncomingLags(S.p, it, d.s, s, d.origLags);
  const pushed = reschedule(S.p);
  renderChart();
  setStatus(`${it.name || 'Elemento'}: ${it.type === 'milestone' ? dFull(toDay(it.start)) : dFull(toDay(it.start)) + ' – ' + dFull(toDay(it.end))}${pushed ? ' · sucesoras ajustadas' : ''}`);
}
function onChartUp() {
  window.removeEventListener('pointermove', onChartMove);
  const d = S.drag; S.drag = null; S.dragRange = null;
  if (d && d.moved) changed(); else { renderChart(); }
  if (S.tab !== 'items') { S.tab = 'items'; renderPanel(); }
  highlightRow(true);
}

/* Crear dependencia arrastrando desde el asa ○ hasta otra tarea o hito */
function startLinkDrag(e, from) {
  const svg = $('#chart svg'); const box = svg.getBoundingClientRect();
  const sx = e.clientX - box.left, sy = e.clientY - box.top;
  const ns = 'http://www.w3.org/2000/svg';
  const line = document.createElementNS(ns, 'line');
  line.setAttribute('x1', sx); line.setAttribute('y1', sy); line.setAttribute('x2', sx); line.setAttribute('y2', sy);
  line.setAttribute('stroke', (THEMES[S.p.settings.theme] || THEMES.oceano).text); line.setAttribute('stroke-width', '1.5'); line.setAttribute('stroke-dasharray', '4 3');
  line.setAttribute('pointer-events', 'none');
  svg.appendChild(line);
  setStatus('Suelta sobre la tarea o hito sucesor…');
  const mv = ev => { const b = svg.getBoundingClientRect(); line.setAttribute('x2', ev.clientX - b.left); line.setAttribute('y2', ev.clientY - b.top); };
  window.addEventListener('pointermove', mv);
  window.addEventListener('pointerup', ev => {
    window.removeEventListener('pointermove', mv); line.parentNode && line.parentNode.removeChild(line);
    const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('#chart [data-id]');
    if (!target || target.dataset.id === from.id) { setStatus(''); return; }
    addLink(from.id, target.dataset.id, 'FS', 0);
  }, { once: true });
}
function addLink(from, to, type = 'FS', lag = 0) {
  const p = S.p;
  if (p.links.some(l => l.from === from && l.to === to)) { toast('Esa dependencia ya existe.'); return false; }
  if (wouldCycle(p, from, to)) { toast('No se puede: esa dependencia crearía un ciclo.', true); return false; }
  const l = { id: uid(), from, to, type, lag };
  p.links.push(l); S.selLink = l.id; S.sel = null;
  changed();
  const byId = itemMap(p);
  toast(`Dependencia creada: ${byId.get(from).name || '—'} → ${byId.get(to).name || '—'}`);
  return true;
}
function deleteLink(id) {
  const i = S.p.links.findIndex(l => l.id === id); if (i < 0) return;
  S.p.links.splice(i, 1); S.selLink = null; changed(); toast('Dependencia eliminada');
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
  S.p.items.splice(i, 1); S.p.links = S.p.links.filter(l => l.from !== id && l.to !== id);
  if (S.sel === id) S.sel = null; changed();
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
      const old = toDay(it.start), cal = calOf(S.p);
      if (shiftIncomingLags(S.p, it, old, toDay(el.value))) toast('Modo automático: se ajustó el desfase de sus predecesoras.');
      placeAt(cal, it, toDay(el.value));
      return changed();
    }
    case 'end':
      if (!isISO(el.value)) { el.value = it.end; return; }
      it.end = toDay(el.value) < toDay(it.start) ? it.start : el.value; return changed();
    case 'lane': it.lane = el.value; return changed();
    case 'icon': it.icon = el.value || null; return changed();
    case 'progress': it.progress = clamp(Math.round(+el.value || 0), 0, 100); return changed();
    case 'pred': return setPredecessors(it, el);
  }
}
function setPredecessors(it, el) {
  const p = S.p; const revert = msg => { toast(msg, true); el.value = predText(p, it.id); };
  let list; try { list = parsePred(el.value); } catch (err) { return revert(err.message); }
  const old = p.links; const next = [];
  for (const t of list) {
    const src = p.items[t.row - 1];
    if (!src) return revert(`No existe la fila ${t.row}.`);
    if (src.id === it.id) return revert('Un elemento no puede depender de sí mismo.');
    if (next.some(l => l.from === src.id)) continue;
    const prev = old.find(l => l.from === src.id && l.to === it.id);
    next.push({ id: prev ? prev.id : uid(), from: src.id, to: it.id, type: t.type, lag: t.lag, row: t.row });
  }
  p.links = old.filter(l => l.to !== it.id);
  for (const l of next) {
    if (wouldCycle(p, l.from, l.to)) { p.links = old; return revert(`La fila ${l.row} crearía un ciclo de dependencias.`); }
    delete l.row; p.links.push(l);
  }
  changed();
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
  if (k === 'scheduleMode' && el.value === 'auto' && S.p.settings.scheduleMode !== 'auto' && S.p.links.length) {
    if (confirm('Modo automático: cada sucesora quedará pegada a sus predecesoras.\n\n'
      + 'Aceptar = conservar las fechas actuales (la holgura se convierte en desfase).\n'
      + 'Cancelar = mover cada sucesora junto a su predecesora.')) absorbSlack(S.p);
  }
  S.p.settings[k] = el.type === 'checkbox' ? el.checked : el.value;
  changed({ panel: k === 'theme' || k === 'msIcon' });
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
    const lines = [['#', 'Nombre', 'Tipo', 'Inicio', 'Fin', 'Carril', 'Progreso', 'Predecesoras', 'Color', 'Forma'].join(',')];
    S.p.items.forEach((it, i) => lines.push([i + 1, it.name, it.type === 'milestone' ? 'Hito' : 'Tarea', it.start, it.end, laneName(it.lane), it.progress, predText(S.p, it.id), it.color || '', it.icon ? MS_ICONS[it.icon].name : ''].map(q).join(',')));
    download(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), baseName() + '.csv');
  } else if (kind === 'pptx') {
    toast('Generando PowerPoint…');
    try { download(await exportPPTX(S.p), baseName() + '.pptx'); toast('PowerPoint exportado: cada barra, hito y texto se puede editar.'); }
    catch (err) { console.error(err); toast('No se pudo generar el PowerPoint: ' + err.message, true); }
  } else if (kind === 'json') {
    download(new Blob([JSON.stringify({ ...S.p, updated: new Date().toISOString() }, null, 2)], { type: 'application/json' }), baseName() + FILE_EXT);
  }
}

/* ================================================================ exportar a PowerPoint editable */
/* Segundo dibujante sobre las mismas formas de layoutChart: cada barra, hito, texto y flecha
   pasa a ser un objeto nativo de PowerPoint. Usa PptxGenJS (vendor/), cargado solo al exportar. */
const PPTX_LIB = 'vendor/pptxgen.bundle.js';
const SLIDE_W = 13.333, SLIDE_H = 7.5, SLIDE_M = 0.3; // diapositiva panorámica 16:9 (pulgadas)
let pptxLibPromise = null;
function loadPptxLib() {
  if (window.PptxGenJS) return Promise.resolve();
  if (!pptxLibPromise) pptxLibPromise = new Promise((ok, fail) => {
    const s = document.createElement('script'); s.src = PPTX_LIB;
    s.onload = () => window.PptxGenJS ? ok() : fail(new Error('PptxGenJS no se cargó'));
    s.onerror = () => { pptxLibPromise = null; fail(new Error('No se encontró ' + PPTX_LIB)); };
    document.head.appendChild(s);
  });
  return pptxLibPromise;
}

/* Calcula el diagrama con un ancho que aproveche la diapositiva: si sale alto, se ensancha. */
function pptxLayout(p) {
  const ratio = (SLIDE_W - 2 * SLIDE_M) / (SLIDE_H - 2 * SLIDE_M);
  let lay = layoutChart(p, { width: 1280 });
  for (let i = 0; i < 2 && lay.W / lay.H < ratio - 0.01; i++) {
    const w = Math.min(2400, Math.ceil(lay.H * ratio));
    if (w <= lay.W) break;
    lay = layoutChart(p, { width: w });
  }
  return lay;
}

const hex6 = c => {
  c = String(c || '#000000').trim().replace('#', '');
  if (c.length === 3) c = c.split('').map(ch => ch + ch).join('');
  return /^[0-9a-f]{6}$/i.test(c) ? c.toUpperCase() : '000000';
};
const PPTX_DASH = d => !d ? null : (+String(d).split(' ')[0] <= 2 ? 'sysDot' : 'dash');

/* Convierte las capas del diagrama en objetos de la diapositiva. Devuelve los grupos que hay que formar. */
function drawPptxSlide(pptx, slide, lay, p) {
  const k = Math.min((SLIDE_W - 2 * SLIDE_M) / lay.W, (SLIDE_H - 2 * SLIDE_M) / lay.H); // pulgadas por px
  const ox = (SLIDE_W - lay.W * k) / 2, oy = (SLIDE_H - lay.H * k) / 2;
  const X = v => ox + v * k, Y = v => oy + v * k, L = v => v * k, PT = v => Math.max(0.25, v * k * 72);
  const face = (lay.font.split(',')[0] || 'Calibri').replace(/["']/g, '').trim();
  const S_ = pptx.ShapeType;
  const byId = itemMap(p), lanes = new Map(p.lanes.map(l => [l.id, l.name]));
  slide.background = { color: hex6(lay.bg) };

  let ctx = null; const groups = []; let nameN = 0;
  const nm = label => (ctx ? ctx.token : '') + (label || 'Forma ' + (++nameN));
  const fillOf = (c, op) => c && c !== 'none' ? { color: hex6(c), ...(op != null && op < 1 ? { transparency: Math.round((1 - op) * 100) } : {}) } : undefined;
  const lineOf = s => s.stroke && s.stroke !== 'none' && s.stroke !== 'transparent'
    ? { color: hex6(s.stroke), width: PT(s.sw || 1), ...(PPTX_DASH(s.dash) ? { dashType: PPTX_DASH(s.dash) } : {}), ...(s.opacity != null && s.opacity < 1 ? { transparency: Math.round((1 - s.opacity) * 100) } : {}) }
    : undefined;
  /* forma libre: puntos en px absolutos → caja + puntos relativos en pulgadas */
  const cust = (pts, opts, label, closed) => {
    let x0 = Math.min(...pts.map(q => q[0])), y0 = Math.min(...pts.map(q => q[1]));
    let w = Math.max(...pts.map(q => q[0])) - x0, h = Math.max(...pts.map(q => q[1])) - y0;
    if (w < 1) { x0 -= 0.5; w = 1; } if (h < 1) { y0 -= 0.5; h = 1; } // PowerPoint no admite cajas de tamaño cero
    const points = pts.map(([x, y]) => ({ x: L(x - x0), y: L(y - y0) }));
    if (closed) points.push({ close: true });
    slide.addShape(S_.custGeom, { x: X(x0), y: Y(y0), w: L(w), h: L(h), points, objectName: nm(label), ...opts });
  };
  const box = (shape, x, y, w, h, opts, label) =>
    slide.addShape(shape, { x: X(x), y: Y(y), w: L(Math.max(w, 0.5)), h: L(Math.max(h, 0.5)), objectName: nm(label), ...opts });

  const marker = (s, label) => {
    const { cx, cy, r } = s; const paint = { fill: fillOf(s.fill), line: s.stroke ? { color: hex6(s.stroke), width: PT(s.sw || 1) } : undefined };
    switch (s.shape) {
      case 'circle': return box(S_.ellipse, cx - r * .85, cy - r * .85, r * 1.7, r * 1.7, paint, label);
      case 'square': { const h = r * .78; return box(S_.roundRect, cx - h, cy - h, 2 * h, 2 * h, { ...paint, rectRadius: L(r * .15) }, label); }
      case 'triangle': return box(S_.triangle, cx - r * .95, cy - r, r * 1.9, r * 1.72, paint, label);
      case 'triangleDown': return box(S_.triangle, cx - r * .95, cy - r * .72, r * 1.9, r * 1.72, { ...paint, flipV: true }, label);
      case 'star': {
        const pts = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .48 : r * 1.12; pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a) + r * .08]); }
        return cust(pts, paint, label, true);
      }
      case 'hexagon': { const pts = []; for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; pts.push([cx + r * .95 * Math.cos(a), cy + r * .95 * Math.sin(a)]); } return cust(pts, paint, label, true); }
      case 'flag': {
        const x0 = cx - r * .55, top = cy - r, bot = cy + r;
        box(S_.roundRect, x0 - r * .11, top, r * .22, bot - top, { fill: fillOf(s.fill), rectRadius: L(r * .1) }, label + ' (asta)');
        return cust([[x0, top], [x0 + r * 1.45, top + r * .48], [x0, top + r * .98]], paint, label, true);
      }
      case 'check':
        box(S_.ellipse, cx - r * .9, cy - r * .9, r * 1.8, r * 1.8, paint, label);
        return cust([[cx - r * .42, cy + r * .02], [cx - r * .1, cy + r * .34], [cx + r * .45, cy - r * .3]],
          { line: { color: hex6(s.on || '#ffffff'), width: PT(Math.max(1.6, r * .22)) } }, label + ' (marca)', false);
      default: return box(S_.diamond, cx - r, cy - r, 2 * r, 2 * r, paint, label);
    }
  };

  const text = (s, label) => {
    const runs = s.runs.filter(r => r.text);
    if (!runs.length) return;
    const w = runs.reduce((a, r) => a + textW(r.text, r.size, r.weight, lay.font) + (r.dx || 0), 0) * 1.12 + 6;
    const size = Math.max(...runs.map(r => r.size));
    const h = size * 1.6, cy = s.y - size * 0.36;
    const x = s.anchor === 'middle' ? s.x - w / 2 : s.anchor === 'end' ? s.x - w : s.x;
    const parts = runs.map((r, i) => ({
      text: (i && r.dx ? ' '.repeat(Math.max(1, Math.round(r.dx / (r.size * .3)))) : '') + r.text,
      options: { fontFace: face, fontSize: Math.round(PT(r.size) * 2) / 2, bold: (r.weight || 400) >= 600, color: hex6(r.fill) },
    }));
    slide.addText(parts, {
      x: X(x), y: Y(cy - h / 2), w: L(w), h: L(h), margin: 0, wrap: false, valign: 'middle',
      align: s.anchor === 'middle' ? 'center' : s.anchor === 'end' ? 'right' : 'left',
      objectName: nm(label || 'Texto: ' + runs.map(r => r.text).join(' ')),
    });
  };

  const draw = s => {
    if (s.ui) return;
    switch (s.t) {
      case 'rect': {
        if (!s.fill || s.fill === 'none') return;
        let { x, y, w, h } = s; const rx = s.rx || 0;
        if (s.clip) { // barra de avance: se mete dentro de las esquinas redondeadas de la barra
          const c = s.clip, cr = c.rx || 0, dy = Math.max(0, cr - h / 2), ins = cr > h / 2 ? cr - Math.sqrt(Math.max(0, cr * cr - dy * dy)) : 0;
          x = Math.max(x, c.x + ins); w = Math.min(s.x + s.w, c.x + c.w - ins) - x; if (w <= 0) return;
        }
        const shape = s.corners === 'top' && rx ? S_.round2SameRect : rx ? S_.roundRect : S_.rect;
        const opts = { fill: fillOf(s.fill, s.fillOpacity), line: lineOf(s) };
        if (rx && s.corners !== 'top') opts.rectRadius = L(Math.min(rx, w / 2, h / 2));
        return box(shape, x, y, w, h, opts, ctx ? ctx.label(s) : null);
      }
      case 'line': {
        const x = Math.min(s.x1, s.x2), y = Math.min(s.y1, s.y2);
        const flipV = (s.x2 - s.x1) * (s.y2 - s.y1) < 0;
        return slide.addShape(S_.line, { x: X(x), y: Y(y), w: L(Math.abs(s.x2 - s.x1)), h: L(Math.abs(s.y2 - s.y1)), flipV, line: lineOf(s), objectName: nm('Línea') });
      }
      case 'text': return text(s, ctx ? ctx.text(s) : null);
      case 'marker': return marker(s, ctx ? ctx.markerLabel : 'Hito');
      case 'diamond': return marker({ ...s, shape: 'diamond' }, 'Hito');
      case 'circle': return box(S_.ellipse, s.cx - s.r, s.cy - s.r, 2 * s.r, 2 * s.r, { fill: fillOf(s.fill), line: lineOf(s) }, nm('Círculo'));
      case 'poly': {
        if (s.closed) { if (ctx && ctx.arrow) return; return cust(s.pts, { fill: fillOf(s.fill) }, null, true); }
        if (ctx && ctx.arrow) { // la punta pasa a ser la punta de flecha nativa de la línea
          const pts = s.pts.slice(), [px, py] = pts[pts.length - 2], [qx, qy] = pts[pts.length - 1];
          const len = Math.hypot(qx - px, qy - py) || 1; pts[pts.length - 1] = [qx + (qx - px) / len * 5, qy + (qy - py) / len * 5];
          return cust(pts, { line: { ...lineOf(s), endArrowType: 'triangle' } }, ctx.arrow, false);
        }
        return cust(s.pts, { line: lineOf(s) }, null, false);
      }
      case 'group': {
        if (s.link) {
          const l = p.links.find(v => v.id === s.link) || {};
          const a = byId.get(l.from), b = byId.get(l.to);
          ctx = { token: '', arrow: `Dependencia: ${a ? a.name : '?'} → ${b ? b.name : '?'} (${LINK_NAME[l.type] || ''})` };
          s.children.forEach(draw); ctx = null; return;
        }
        const it = byId.get(s.id); const kind = it && it.type === 'milestone' ? 'Hito' : 'Tarea';
        const name = it ? it.name || '(sin nombre)' : '';
        const token = `g${groups.length}::`;
        groups.push({ token, name: `${kind}: ${name}${it && lanes.get(it.lane) ? ` · ${lanes.get(it.lane)}` : ''}` });
        let n = 0;
        ctx = {
          token, markerLabel: `Marcador: ${name}`,
          label: () => n++ ? `Avance: ${name}` : `Barra: ${name}`,
          text: t => t.runs.some(r => r.text === name) ? `Etiqueta: ${name}` : `Fechas: ${name}`,
        };
        s.children.forEach(draw); ctx = null; return;
      }
    }
  };
  lay.layers.forEach(layer => layer.forEach(draw));
  return groups;
}

/* Agrupa en PowerPoint las piezas de cada tarea o hito (barra + etiquetas) para moverlas juntas.
   PptxGenJS no crea grupos: se envuelven las formas en <p:grpSp> dentro del XML de la diapositiva. */
function groupPptxShapes(xml, groups) {
  const names = new Map(groups.map(g => [g.token, g.name]));
  let res = '', last = 0, cur = null, gid = 100000;
  const flush = () => {
    if (!cur) return;
    const it = cur.items;
    if (it.length === 1) res += it[0].xml;
    else {
      const x0 = Math.min(...it.map(i => i.x)), y0 = Math.min(...it.map(i => i.y));
      const w = Math.max(...it.map(i => i.x + i.cx)) - x0, h = Math.max(...it.map(i => i.y + i.cy)) - y0;
      res += `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${gid++}" name="${esc(names.get(cur.token) || 'Grupo')}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>`
        + `<p:grpSpPr><a:xfrm><a:off x="${x0}" y="${y0}"/><a:ext cx="${w}" cy="${h}"/><a:chOff x="${x0}" y="${y0}"/><a:chExt cx="${w}" cy="${h}"/></a:xfrm></p:grpSpPr>`
        + it.map(i => i.xml).join('') + '</p:grpSp>';
    }
    cur = null;
  };
  for (const m of xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)) {
    const between = xml.slice(last, m.index);
    if (between) { flush(); res += between; }
    last = m.index + m[0].length;
    const t = /name="(g\d+::)/.exec(m[0]), token = t ? t[1] : null;
    const sp = token ? m[0].replace(`name="${token}`, 'name="') : m[0];
    if (!token) { flush(); res += sp; continue; }
    if (cur && cur.token !== token) flush();
    if (!cur) cur = { token, items: [] };
    const o = /<a:off x="(-?\d+)" y="(-?\d+)"\/>\s*<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(sp) || [0, 0, 0, 0, 0];
    cur.items.push({ xml: sp, x: +o[1], y: +o[2], cx: +o[3], cy: +o[4] });
  }
  flush();
  return res + xml.slice(last);
}

async function exportPPTX(p) {
  await loadPptxLib();
  const pptx = new window.PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = p.title || 'Timeline'; pptx.subject = p.subtitle || ''; pptx.company = 'Timeline Studio';
  const lay = pptxLayout(p);
  const slide = pptx.addSlide();
  const groups = drawPptxSlide(pptx, slide, lay, p);
  const buf = await pptx.write({ outputType: 'arraybuffer' });
  const zip = await window.JSZip.loadAsync(buf);
  const f = 'ppt/slides/slide1.xml';
  zip.file(f, groupPptxShapes(await zip.file(f).async('string'), groups)
    .replace(/<a:tailEnd type="triangle"\/>/g, '<a:tailEnd type="triangle" w="med" len="med"/>'));
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', compression: 'DEFLATE' });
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
  const col = keys => { const ex = head.findIndex(h => keys.includes(h)); return ex >= 0 ? ex : head.findIndex(h => keys.some(k => k.length > 2 && h.includes(k))); };
  const C = {
    name: col(['nombre', 'name', 'tarea', 'task', 'titulo', 'title', 'actividad']),
    type: col(['tipo', 'type']),
    start: col(['inicio', 'start', 'comienzo', 'desde', 'fecha']),
    end: col(['fin', 'end', 'final', 'hasta', 'termino', 'finish']),
    lane: col(['carril', 'lane', 'swimlane', 'grupo', 'group', 'fase', 'phase', 'equipo', 'team']),
    progress: col(['progreso', 'progress', 'avance', '%', 'complete']),
    color: col(['color']),
    icon: col(['forma', 'icono', 'icon', 'shape', 'simbolo']),
    pred: col(['predecesoras', 'predecesora', 'predecessors', 'predecessor', 'dependencias', 'depende de']),
  };
  if (C.start < 0) { toast('No encontré una columna de fecha de inicio (“Inicio” o “Start”).', true); return; }
  if (C.name < 0) C.name = 0;
  if (!S.p) await createProject(file.name.replace(/\.(csv|txt)$/i, ''));
  if (!S.p) return;
  const laneByName = new Map(S.p.lanes.map(l => [norm(l.name), l]));
  let added = 0, skipped = 0, linksAdded = 0, linkErrors = 0;
  const rowId = new Map(); const preds = [];
  for (const [ri, r] of rows.slice(1).entries()) {
    const start = parseDate(r[C.start]); if (!start) { skipped++; continue; }
    let end = C.end >= 0 ? parseDate(r[C.end]) : null;
    const tRaw = C.type >= 0 ? norm(r[C.type] || '') : '';
    const type = /hito|milestone/.test(tRaw) || (!tRaw && !end) ? 'milestone' : 'task';
    if (!end || toDay(end) < toDay(start)) end = start;
    let lane = '';
    const ln = C.lane >= 0 ? (r[C.lane] || '').trim() : '';
    if (ln) { let l = laneByName.get(norm(ln)); if (!l) { l = { id: uid(), name: ln, color: null }; S.p.lanes.push(l); laneByName.set(norm(ln), l); } lane = l.id; }
    const color = C.color >= 0 && /^#[0-9a-f]{6}$/i.test((r[C.color] || '').trim()) ? r[C.color].trim() : null;
    const nid = uid(); rowId.set(ri + 1, nid);
    if (C.pred >= 0 && (r[C.pred] || '').trim()) preds.push([nid, r[C.pred]]);
    const iconRaw = C.icon >= 0 ? norm(r[C.icon] || '') : '';
    const icon = MS_ICON_ALIASES[iconRaw] || (MS_ICONS[iconRaw] ? iconRaw : null);
    S.p.items.push({ id: nid, type, name: (r[C.name] || '').trim(), start, end: type === 'milestone' ? start : end, lane, progress: clamp(parseInt(C.progress >= 0 ? r[C.progress] : 0) || 0, 0, 100), color, icon: type === 'milestone' ? icon : null });
    added++;
  }
  // Las predecesoras del CSV se refieren al número de fila de datos del propio CSV
  for (const [to, txt] of preds) {
    let list; try { list = parsePred(txt); } catch { linkErrors++; continue; }
    for (const t of list) {
      const from = rowId.get(t.row);
      if (!from || from === to || S.p.links.some(l => l.from === from && l.to === to) || wouldCycle(S.p, from, to)) { linkErrors++; continue; }
      S.p.links.push({ id: uid(), from, to, type: t.type, lag: t.lag }); linksAdded++;
    }
  }
  if (linksAdded && S.p.settings.scheduleMode === 'auto') absorbSlack(S.p); // respetar las fechas del archivo
  S.tab = 'items'; changed();
  toast(`Importados ${added} elemento(s)` + (linksAdded ? ` y ${linksAdded} dependencia(s)` : '') + (skipped ? ` · ${skipped} fila(s) sin fecha válida omitidas` : '') + (linkErrors ? ` · ${linkErrors} predecesora(s) no válidas` : ''));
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
  $('#saveTplBtn').addEventListener('click', saveTemplateDialog);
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
  $('#tab-style').addEventListener('click', e => { if (e.target.id === 'applyTplBtn') applyTemplateStyle($('#applyTplSel').value); });
  const tc = $('#tab-calendar'); tc.addEventListener('change', onCalendarChange); tc.addEventListener('click', onCalendarClick);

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
    else if ((e.key === 'Delete' || e.key === 'Backspace') && S.selLink && S.p) { e.preventDefault(); deleteLink(S.selLink); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel && S.p) { e.preventDefault(); deleteItem(S.sel); }
    else if (e.key === 'Escape' && (S.sel || S.selLink)) { S.sel = null; S.selLink = null; renderChart(); highlightRow(); }
  });
  window.addEventListener('beforeunload', e => { if (S.saveTimer) { saveNow(); e.preventDefault(); e.returnValue = ''; } });
}

function promptNew() { newProjectDialog(); }

init();
