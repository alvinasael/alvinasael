/* Timeline Studio — intercambio con Excel (.xlsx / .csv) y MS Project (XML): importar, exportar,
 * vincular un proyecto a su archivo de origen y sincronizar los cambios.
 * Se carga antes de app.js y solo usa sus funciones en tiempo de ejecución (sin módulos: funciona en file://). */
'use strict';

const nrm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const xesc = s => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SRC_NAME = { xlsx: 'Excel', csv: 'CSV', msp: 'MS Project' };

/* JSZip viene dentro de vendor/pptxgen.bundle.js: se carga una sola vez y solo cuando hace falta */
async function loadZip() { await loadPptxLib(); if (!window.JSZip) throw new Error('No se pudo cargar el lector de archivos .xlsx'); return window.JSZip; }

/* ================================================================ Excel .xlsx: lectura */
const colIndex = ref => { const m = /^[A-Z]+/i.exec(ref || ''); let n = 0; if (m) for (const ch of m[0].toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
const colName = i => { let s = ''; i++; while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; };

/* Devuelve [{name, rows: [[texto…]]}]. Las fechas salen como AAAA-MM-DD y los porcentajes como 0-100. */
async function xlsxRead(buf) {
  const JSZip = await loadZip();
  let zip; try { zip = await JSZip.loadAsync(buf); } catch { throw new Error('El archivo no es un libro de Excel .xlsx válido.'); }
  const xml = async path => { const f = zip.file(path); return f ? new DOMParser().parseFromString(await f.async('string'), 'application/xml') : null; };
  const all = (node, tag) => node ? [...node.getElementsByTagNameNS('*', tag)] : [];
  const kids = (node, tag) => node ? [...node.children].filter(n => n.localName === tag) : [];
  const wb = await xml('xl/workbook.xml'); if (!wb) throw new Error('El archivo no es un libro de Excel .xlsx válido.');
  const date1904 = all(wb, 'workbookPr').some(n => ['1', 'true'].includes(n.getAttribute('date1904')));
  const rels = await xml('xl/_rels/workbook.xml.rels');
  const relMap = new Map(all(rels, 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const ss = await xml('xl/sharedStrings.xml');
  const strings = all(ss, 'si').map(si => all(si, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join(''));
  const st = await xml('xl/styles.xml');
  const custom = new Map(all(st, 'numFmt').map(n => [+n.getAttribute('numFmtId'), n.getAttribute('formatCode') || '']));
  const xfFmt = kids(all(st, 'cellXfs')[0], 'xf').map(x => +x.getAttribute('numFmtId') || 0);
  const kindOf = id => {
    if ((id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || (id >= 50 && id <= 58)) return 'date';
    if (id === 9 || id === 10) return 'pct';
    const code = (custom.get(id) || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
    if (!code) return '';
    if (code.includes('%')) return 'pct';
    if (/[dy]/i.test(code) || (/m/i.test(code) && !/[hs]/i.test(code))) return 'date';
    return '';
  };
  const sheets = [];
  for (const s of all(wb, 'sheet')) {
    const rid = s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || s.getAttribute('r:id');
    let target = relMap.get(rid); if (!target) continue;
    target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    const doc = await xml(target); if (!doc) continue;
    const rows = [];
    for (const r of all(doc, 'row')) {
      const ri = (+r.getAttribute('r') || rows.length + 1) - 1;
      const row = rows[ri] = rows[ri] || [];
      let ci = -1;
      for (const c of kids(r, 'c')) {
        ci = c.getAttribute('r') ? colIndex(c.getAttribute('r')) : ci + 1;
        const t = c.getAttribute('t') || 'n', v = kids(c, 'v')[0], raw = v ? v.textContent : '';
        let val = '';
        if (t === 's') val = strings[+raw] ?? '';
        else if (t === 'inlineStr') val = all(c, 't').map(x => x.textContent).join('');
        else if (t === 'str' || t === 'e') val = raw;
        else if (t === 'b') val = raw === '1' ? 'VERDADERO' : 'FALSO';
        else if (t === 'd') val = raw.slice(0, 10);
        else if (raw !== '' && isFinite(+raw)) {
          const num = +raw, k = kindOf(xfFmt[+c.getAttribute('s') || 0] || 0);
          if (k === 'date') val = fromDay(Math.floor(num) - 25569 + (date1904 ? 1462 : 0));
          else if (k === 'pct') val = String(Math.round(num * 1000) / 10);
          else val = String(Math.round(num * 1e9) / 1e9);
        }
        row[ci] = val;
      }
    }
    for (let i = 0; i < rows.length; i++) rows[i] = Array.from(rows[i] || [], x => x ?? '');
    sheets.push({ name: s.getAttribute('name') || `Hoja ${sheets.length + 1}`, rows });
  }
  if (!sheets.length) throw new Error('El libro no tiene hojas con datos.');
  return sheets;
}

/* ================================================================ Excel .xlsx: escritura */
/* sheets: [{name, widths:[n…], rows:[[valor…]]}] — la fila 0 es el encabezado. Valor: texto, número o {date:'AAAA-MM-DD'} */
async function xlsxWrite(sheets) {
  const JSZip = await loadZip(); const zip = new JSZip();
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', NSR = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const sheetName = (n, i) => (String(n || '').replace(/[\\/?*[\]:]/g, ' ').trim() || `Hoja${i + 1}`).slice(0, 31);
  const names = sheets.map((s, i) => sheetName(s.name, i));
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`);
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  zip.file('docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>Timeline Studio</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`);
  zip.file('docProps/app.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Timeline Studio</Application></Properties>`);
  zip.file('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  const lastRef = s => `${colName(Math.max(0, ...s.rows.map(r => r.length)) - 1)}${s.rows.length}`;
  zip.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${NS}" xmlns:r="${NSR}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${names.map((n, i) => `<sheet name="${xesc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames>${sheets.map((s, i) => s.rows.length > 1 ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xesc(names[i].replace(/'/g, "''"))}'!$A$1:$${lastRef(s).replace(/(\d+)$/, '$$$1')}</definedName>` : '').join('')}</definedNames></workbook>`);
  // estilos: 0 normal · 1 encabezado (negrita, blanco sobre azul) · 2 fecha corta (formato regional de Excel)
  zip.file('xl/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
  sheets.forEach((s, si) => {
    const cell = (v, r, c) => {
      const ref = colName(c) + (r + 1);
      if (v == null || v === '') return '';
      if (r === 0) return `<c r="${ref}" t="inlineStr" s="1"><is><t xml:space="preserve">${xesc(v)}</t></is></c>`;
      if (typeof v === 'object' && v.date) return isISO(v.date) ? `<c r="${ref}" s="2"><v>${toDay(v.date) + 25569}</v></c>` : '';
      if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
      return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xesc(v)}</t></is></c>`;
    };
    const data = s.rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, r, c)).join('')}</row>`).join('');
    const cols = (s.widths || []).map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
    zip.file(`xl/worksheets/sheet${si + 1}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${NS}" xmlns:r="${NSR}"><sheetViews><sheetView workbookViewId="0"${si === 0 ? ' tabSelected="1"' : ''}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${data}</sheetData>${s.rows.length > 1 ? `<autoFilter ref="A1:${lastRef(s)}"/>` : ''}</worksheet>`);
  });
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', compression: 'DEFLATE' });
}

/* Libro de Excel del proyecto: hoja Tareas (mismas columnas que el CSV, con fechas reales) */
async function exportXLSX(p) {
  const laneName = id => (p.lanes.find(l => l.id === id) || {}).name || '';
  const cal = calOf(p);
  const head = ['#', 'Nombre', 'Tipo', 'Inicio', 'Fin', 'Duración (días)', 'Carril', 'Progreso', 'Predecesoras', 'Color', 'Forma'];
  const rows = [head, ...p.items.map((it, i) => [
    i + 1, it.name, it.type === 'milestone' ? 'Hito' : 'Tarea', { date: it.start }, it.type === 'milestone' ? '' : { date: it.end },
    it.type === 'milestone' ? 0 : workDur(cal, it), laneName(it.lane), it.progress || 0, predText(p, it.id), it.color || '', it.icon ? MS_ICONS[it.icon].name : '',
  ])];
  return xlsxWrite([{ name: 'Tareas', widths: [6, 38, 9, 12, 12, 15, 22, 10, 16, 10, 14], rows }]);
}

/* ================================================================ tablas (Excel / CSV) → elementos */
/* Campos que se pueden asignar a una columna. Los alias van en orden de preferencia (en español o inglés). */
const IM_FIELDS = [
  { k: 'name', label: 'Nombre', req: true, keys: ['nombre', 'name', 'nombre de tarea', 'task name', 'tarea', 'task', 'titulo', 'title', 'actividad', 'activity'] },
  { k: 'start', label: 'Inicio', req: true, keys: ['inicio', 'start', 'comienzo', 'fecha de inicio', 'start date', 'desde', 'fecha inicio', 'fecha'] },
  { k: 'end', label: 'Fin', keys: ['fin', 'end', 'finish', 'fecha de fin', 'end date', 'final', 'hasta', 'termino', 'fecha fin', 'vencimiento', 'due'] },
  { k: 'type', label: 'Tipo (Tarea / Hito)', keys: ['tipo', 'type'] },
  { k: 'milestone', label: '¿Es hito? (Sí / No)', keys: ['hito', 'milestone', 'es hito'] },
  { k: 'lane', label: 'Carril', keys: ['carril', 'lane', 'swimlane', 'grupo', 'group', 'fase', 'phase', 'equipo', 'team', 'categoria', 'category'] },
  { k: 'progress', label: '% avance', keys: ['progreso', 'progress', 'avance', '% completado', '% complete', 'porcentaje completado', 'percent complete', '%', 'complete', 'completado'] },
  { k: 'pred', label: 'Predecesoras', keys: ['predecesoras', 'predecesora', 'predecessors', 'predecessor', 'dependencias', 'depende de', 'dependencies'] },
  { k: 'id', label: 'ID (clave para sincronizar)', keys: ['id unico', 'unique id', 'uid', 'id', '#', 'no', 'no.', 'nº', 'n°', 'numero', 'wbs', 'edt'] },
  { k: 'color', label: 'Color', keys: ['color'] },
  { k: 'icon', label: 'Forma del hito', keys: ['forma', 'icono', 'icon', 'shape', 'simbolo'] },
];
const TRUTHY = new Set(['si', 'yes', 'true', 'verdadero', '1', 'x', 'y', 's']);

/* Fila de encabezados: la primera (de las 20 primeras) que tenga al menos dos nombres de columna conocidos */
function findHeaderRow(rows) {
  const known = new Set(IM_FIELDS.flatMap(f => f.keys));
  let best = -1;
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const hits = rows[i].filter(c => known.has(nrm(c))).length;
    if (hits >= 2) return i;
    if (best < 0 && rows[i].some(c => String(c).trim())) best = i;
  }
  return Math.max(0, best);
}
/* Asigna columnas a campos: primero coincidencia exacta, luego "contiene"; nunca dos campos a la misma columna */
function autoMap(head) {
  const h = head.map(nrm), used = new Set(), map = {};
  for (const f of IM_FIELDS) {
    let idx = -1;
    for (const k of f.keys) { idx = h.findIndex((x, i) => x === k && !used.has(i)); if (idx >= 0) break; }
    if (idx < 0) for (const k of f.keys) { if (k.length < 3) continue; idx = h.findIndex((x, i) => x.includes(k) && !used.has(i)); if (idx >= 0) break; }
    map[f.k] = idx; if (idx >= 0) used.add(idx);
  }
  return map;
}
/* ¿Las fechas son D/M/AAAA? Se decide por las propias celdas (un primer número > 12 lo delata) */
function detectDMY(rows, cols) {
  let dmy = 0, mdy = 0;
  for (const r of rows) for (const c of cols) {
    const m = /^(?:[a-záéíóúñ.]+,?\s+)?(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}\b/i.exec(String(r[c] ?? '').trim()); if (!m) continue;
    if (+m[1] > 12) dmy++; else if (+m[2] > 12) mdy++;
  }
  return dmy > mdy;
}

/* Convierte filas en registros neutros {key, ref, name, type, start, end, lane, progress, color, icon, preds}.
 * Los campos sin columna quedan undefined: al sincronizar no se tocan. */
function tableToRecs(rows, cfg) {
  const { header, map } = cfg; const C = k => map[k] ?? -1;
  const data = rows.slice(header + 1);
  const dmy = cfg.dmy ?? detectDMY(data, [C('start'), C('end')].filter(c => c >= 0));
  const hasId = C('id') >= 0;
  const idNumeric = hasId && data.every(r => !String(r[C('id')] ?? '').trim() || /^\d+$/.test(String(r[C('id')]).trim()));
  const recs = [], seen = new Map(); let skipped = 0, predErrors = 0;
  data.forEach((r, ri) => {
    const get = k => C(k) >= 0 ? String(r[C(k)] ?? '').trim() : undefined;
    if (r.every(c => !String(c ?? '').trim())) return; // fila vacía
    const start = parseDate(get('start'), dmy); if (!start) { skipped++; return; }
    let end = C('end') >= 0 ? parseDate(get('end'), dmy) : null;
    const tRaw = nrm(get('type') || ''), msRaw = nrm(get('milestone') || '');
    const type = /hito|milestone/.test(tRaw) || TRUTHY.has(msRaw) || (!tRaw && C('milestone') < 0 && !end) ? 'milestone' : 'task';
    if (!end || toDay(end) < toDay(start)) end = start;
    const name = get('name') || '';
    const idv = hasId ? get('id') : '';
    let key;
    if (idv) key = 'id:' + idv;
    else { const base = 'n:' + nrm(name); const n = (seen.get(base) || 0) + 1; seen.set(base, n); key = n > 1 ? `${base}#${n}` : base; }
    const iconRaw = nrm(get('icon') || '');
    const rec = {
      key, ref: idNumeric && idv ? idv : String(ri + 1), name, type, start, end: type === 'milestone' ? start : end,
      lane: C('lane') >= 0 ? get('lane') : undefined,
      progress: C('progress') >= 0 ? clamp(parseInt(get('progress')) || 0, 0, 100) : undefined,
      color: C('color') >= 0 && /^#[0-9a-f]{6}$/i.test(get('color')) ? get('color').toLowerCase() : undefined,
      icon: type === 'milestone' && C('icon') >= 0 ? (MS_ICON_ALIASES[iconRaw] || (MS_ICONS[iconRaw] ? iconRaw : undefined)) : undefined,
      preds: [],
    };
    if (C('pred') >= 0 && get('pred')) {
      try { rec.preds = parsePred(get('pred')).map(t => ({ ref: String(t.row), type: t.type, lag: t.lag })); }
      catch { predErrors++; }
    }
    recs.push(rec);
  });
  return { recs, skipped, predErrors, dmy, hasPreds: C('pred') >= 0 };
}

/* ================================================================ MS Project XML (Archivo → Guardar como → XML) */
const MSP_NS = 'http://schemas.microsoft.com/project';
const MSP_TYPE_IN = { 0: 'FF', 1: 'FS', 2: 'SF', 3: 'SS' };
const MSP_TYPE_OUT = { FF: 0, FS: 1, SF: 2, SS: 3 };

/* Lee el XML de MS Project. Las tareas resumen de primer nivel (fases) se convierten en carriles. */
function mspRead(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const root = doc.documentElement;
  if (doc.getElementsByTagName('parsererror').length || !root || root.localName !== 'Project') throw new Error('El archivo no es un XML de MS Project. En Project usa Archivo → Guardar como → XML.');
  const kid = (n, tag) => n ? [...n.children].find(c => c.localName === tag) || null : null;
  const kids = (n, tag) => n ? [...n.children].filter(c => c.localName === tag) : [];
  const txt = (n, tag) => { const c = kid(n, tag); return c ? c.textContent.trim() : ''; };
  const day = s => isISO(String(s).slice(0, 10)) ? String(s).slice(0, 10) : null;
  const minutesPerDay = +txt(root, 'MinutesPerDay') || 480;

  /* calendario del proyecto: días laborables y excepciones no laborables (feriados) */
  let workdays = null; const holidays = [];
  const cals = kids(kid(root, 'Calendars'), 'Calendar');
  const calByUid = new Map(cals.map(c => [txt(c, 'UID'), c]));
  let cal = calByUid.get(txt(root, 'CalendarUID')) || cals.find(c => txt(c, 'IsBaseCalendar') === '1');
  for (let guard = 0; cal && guard < 5; guard++) {
    const wds = kids(kid(cal, 'WeekDays'), 'WeekDay');
    for (const wd of wds) {
      const t = +txt(wd, 'DayType'), working = txt(wd, 'DayWorking') === '1';
      if (t >= 1 && t <= 7) { workdays = workdays || new Set(); if (working) workdays.add(t - 1); }
      else if (t === 0 && !working) { // formato antiguo: excepción dentro de WeekDays
        const tp = kid(wd, 'TimePeriod'); if (tp) holidays.push({ from: day(txt(tp, 'FromDate')), to: day(txt(tp, 'ToDate')), name: '' });
      }
    }
    for (const ex of kids(kid(cal, 'Exceptions'), 'Exception')) {
      if (txt(ex, 'DayWorking') === '1') continue;
      const tp = kid(ex, 'TimePeriod'); if (!tp) continue;
      holidays.push({ from: day(txt(tp, 'FromDate')), to: day(txt(tp, 'ToDate')), name: txt(ex, 'Name') });
    }
    if (workdays && workdays.size) break;
    cal = calByUid.get(txt(cal, 'BaseCalendarUID')); // hereda del calendario base
  }
  const hol = [];
  for (const h of holidays) {
    if (!h.from) continue; const a = toDay(h.from), b = h.to ? toDay(h.to) : a;
    if (b < a || b - a > 31) continue; // excepciones periódicas largas: se omiten
    for (let d = a; d <= b; d++) if (!hol.some(x => x.date === fromDay(d))) hol.push({ date: fromDay(d), name: h.name });
  }

  /* tareas */
  const recs = []; let lane = '', skippedSummaries = 0; const summaryUids = new Set();
  for (const t of kids(kid(root, 'Tasks'), 'Task')) {
    const uidv = txt(t, 'UID'), level = +txt(t, 'OutlineLevel') || 0;
    if (!uidv || uidv === '0' || level === 0 || txt(t, 'IsNull') === '1') continue;
    if (txt(t, 'Summary') === '1') {
      summaryUids.add(uidv);
      if (level === 1) lane = txt(t, 'Name') || 'Fase'; else skippedSummaries++;
      continue;
    }
    if (level === 1) lane = '';
    const start = day(txt(t, 'Start')); if (!start) continue;
    let end = day(txt(t, 'Finish')) || start;
    if (/T00:00(:00)?$/.test(txt(t, 'Finish')) && toDay(end) > toDay(start)) end = fromDay(toDay(end) - 1); // termina a medianoche
    const ms = txt(t, 'Milestone') === '1';
    const preds = kids(t, 'PredecessorLink').map(pl => {
      const fmt = +txt(pl, 'LagFormat') || 7, raw = +txt(pl, 'LinkLag') || 0;
      const lag = [19, 20, 35, 36, 51, 52, 53].includes(fmt) ? 0 : Math.round(raw / 10 / ([8, 6, 4, 10, 12].includes(fmt) ? 1440 : minutesPerDay)); // tiempo transcurrido = 24 h
      return { ref: txt(pl, 'PredecessorUID'), type: MSP_TYPE_IN[txt(pl, 'Type') || '1'] || 'FS', lag };
    });
    recs.push({
      key: 'uid:' + uidv, ref: uidv, name: txt(t, 'Name'), type: ms ? 'milestone' : 'task',
      start, end: ms ? start : (toDay(end) < toDay(start) ? start : end), lane,
      progress: clamp(Math.round(+txt(t, 'PercentComplete') || 0), 0, 100), color: undefined, icon: undefined, preds,
    });
  }
  let summaryLinks = 0;
  for (const r of recs) { const n = r.preds.length; r.preds = r.preds.filter(x => !summaryUids.has(x.ref)); summaryLinks += n - r.preds.length; }
  return {
    recs, skippedSummaries, summaryLinks, hasPreds: true,
    title: txt(root, 'Title') || txt(root, 'Name').replace(/\.(xml|mpp)$/i, ''),
    calendar: workdays && workdays.size ? { workdays: [...workdays].sort(), holidays: hol } : (hol.length ? { workdays: null, holidays: hol } : null),
  };
}

/* Escribe XML de MS Project: carriles → tareas resumen; tareas con restricción "No comenzar antes del" para conservar fechas */
function mspWrite(p) {
  const cal = calOf(p), useCal = !!cal;
  const wd = useCal ? new Set(p.settings.workdays) : new Set([0, 1, 2, 3, 4, 5, 6]);
  const T = (d, end) => `${d}T${end ? '17:00:00' : '08:00:00'}`;
  const dur = n => `PT${n * 8}H0M0S`;
  const el = (k, v) => v === undefined || v === null || v === '' ? '' : `<${k}>${xesc(v)}</${k}>`;
  const items = p.items;
  const rangeOf = list => list.length ? [fromDay(Math.min(...list.map(i => toDay(i.start)))), fromDay(Math.max(...list.map(i => toDay(i.end || i.start))))] : null;
  const all = rangeOf(items) || [fromDay(todayDay()), fromDay(todayDay())];

  /* orden de salida: por carril (como fases) y luego los elementos sin carril */
  const groups = p.lanes.map(l => ({ lane: l, list: items.filter(i => i.lane === l.id) })).filter(g => g.list.length);
  const loose = items.filter(i => !p.lanes.some(l => l.id === i.lane));
  const uidOf = new Map(); let uidN = 1;
  const rows = []; // {kind:'summary'|'item', ...}
  groups.forEach(g => { rows.push({ kind: 'summary', lane: g.lane, list: g.list }); g.list.forEach(it => rows.push({ kind: 'item', it, level: 2 })); });
  loose.forEach(it => rows.push({ kind: 'item', it, level: 1 }));
  rows.forEach(r => { r.uid = uidN++; if (r.kind === 'item') uidOf.set(r.it.id, r.uid); });

  let outline = [0, 0];
  const tasks = [`<Task><UID>0</UID><ID>0</ID>${el('Name', p.title)}<Type>1</Type><IsNull>0</IsNull><OutlineNumber>0</OutlineNumber><OutlineLevel>0</OutlineLevel><Start>${T(all[0])}</Start><Finish>${T(all[1], true)}</Finish><Summary>1</Summary></Task>`];
  rows.forEach((r, i) => {
    let level, num;
    if (r.kind === 'summary' || r.level === 1) { outline = [outline[0] + 1, 0]; level = 1; num = String(outline[0]); }
    else { outline[1]++; level = 2; num = `${outline[0]}.${outline[1]}`; }
    const head = `<UID>${r.uid}</UID><ID>${i + 1}</ID>`;
    if (r.kind === 'summary') {
      const [s, e] = rangeOf(r.list);
      const wdur = useCal ? workCount(cal, toDay(s), toDay(e) + 1) : toDay(e) - toDay(s) + 1;
      tasks.push(`<Task>${head}${el('Name', r.lane.name)}<Manual>0</Manual><Type>1</Type><IsNull>0</IsNull><WBS>${num}</WBS><OutlineNumber>${num}</OutlineNumber><OutlineLevel>${level}</OutlineLevel><Priority>500</Priority><Start>${T(s)}</Start><Finish>${T(e, true)}</Finish><Duration>${dur(Math.max(1, wdur))}</Duration><DurationFormat>7</DurationFormat><Milestone>0</Milestone><Summary>1</Summary><PercentComplete>0</PercentComplete><ConstraintType>0</ConstraintType></Task>`);
      return;
    }
    const it = r.it, ms = it.type === 'milestone';
    const n = ms ? 0 : (useCal ? workDur(cal, it) : toDay(it.end) - toDay(it.start) + 1);
    const links = p.links.filter(l => l.to === it.id && uidOf.has(l.from)).map(l =>
      `<PredecessorLink><PredecessorUID>${uidOf.get(l.from)}</PredecessorUID><Type>${MSP_TYPE_OUT[l.type]}</Type><CrossProject>0</CrossProject><LinkLag>${(l.lag || 0) * (useCal ? 4800 : 14400)}</LinkLag><LagFormat>${useCal ? 7 : 8}</LagFormat></PredecessorLink>`).join('');
    tasks.push(`<Task>${head}${el('Name', it.name)}<Manual>0</Manual><Type>0</Type><IsNull>0</IsNull><WBS>${num}</WBS><OutlineNumber>${num}</OutlineNumber><OutlineLevel>${level}</OutlineLevel><Priority>500</Priority><Start>${T(it.start)}</Start><Finish>${ms ? T(it.start) : T(it.end, true)}</Finish><Duration>${dur(n)}</Duration><DurationFormat>7</DurationFormat><Milestone>${ms ? 1 : 0}</Milestone><Summary>0</Summary><PercentComplete>${ms ? 0 : it.progress || 0}</PercentComplete><ConstraintType>4</ConstraintType><ConstraintDate>${T(it.start)}</ConstraintDate>${links}</Task>`);
  });

  const times = '<WorkingTimes><WorkingTime><FromTime>08:00:00</FromTime><ToTime>12:00:00</ToTime></WorkingTime><WorkingTime><FromTime>13:00:00</FromTime><ToTime>17:00:00</ToTime></WorkingTime></WorkingTimes>';
  const weekDays = [1, 2, 3, 4, 5, 6, 7].map(t => `<WeekDay><DayType>${t}</DayType><DayWorking>${wd.has(t - 1) ? 1 : 0}</DayWorking>${wd.has(t - 1) ? times : ''}</WeekDay>`).join('');
  const exceptions = useCal ? [...p.settings.holidays].sort((a, b) => a.date.localeCompare(b.date)).map(h =>
    `<Exception><EnteredByOccurrences>0</EnteredByOccurrences><TimePeriod><FromDate>${h.date}T00:00:00</FromDate><ToDate>${h.date}T23:59:00</ToDate></TimePeriod><Occurrences>1</Occurrences>${el('Name', h.name || 'Feriado')}<Type>1</Type><DayWorking>0</DayWorking></Exception>`).join('') : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Project xmlns="${MSP_NS}">
<SaveVersion>14</SaveVersion>${el('Name', slug(p.title) + '.xml')}${el('Title', p.title)}${el('Subject', p.subtitle)}<Author>Timeline Studio</Author>
<ScheduleFromStart>1</ScheduleFromStart><StartDate>${T(all[0])}</StartDate><FinishDate>${T(all[1], true)}</FinishDate>
<CalendarUID>1</CalendarUID><DefaultStartTime>08:00:00</DefaultStartTime><DefaultFinishTime>17:00:00</DefaultFinishTime><MinutesPerDay>480</MinutesPerDay><MinutesPerWeek>${480 * wd.size}</MinutesPerWeek><DaysPerMonth>20</DaysPerMonth>
<DurationFormat>7</DurationFormat><NewTasksAreManual>0</NewTasksAreManual>
<Calendars><Calendar><UID>1</UID><Name>Estándar</Name><IsBaseCalendar>1</IsBaseCalendar><BaseCalendarUID>-1</BaseCalendarUID><WeekDays>${weekDays}</WeekDays>${exceptions ? `<Exceptions>${exceptions}</Exceptions>` : ''}</Calendar></Calendars>
<Tasks>
${tasks.join('\n')}
</Tasks>
</Project>
`;
}

/* ================================================================ aplicar registros y comparar (sincronización) */
function laneFor(p, name, cache) {
  if (!name) return '';
  const k = nrm(name); let l = cache.get(k);
  if (!l) { l = p.lanes.find(x => nrm(x.name) === k); if (!l) { l = { id: uid(), name, color: null }; p.lanes.push(l); } cache.set(k, l); }
  return l.id;
}
/* Agrega los registros como elementos nuevos. link=true guarda la clave de origen en cada elemento. */
function addRecs(p, recs, { link }) {
  const lanes = new Map(), byRef = new Map(); let links = 0, linkErrors = 0;
  for (const r of recs) {
    const it = { id: uid(), type: r.type, name: r.name, start: r.start, end: r.end, lane: laneFor(p, r.lane, lanes), progress: r.progress || 0, color: r.color || null, icon: r.icon || null };
    if (link) it.src = r.key;
    p.items.push(it); byRef.set(r.ref, it.id);
  }
  for (const r of recs) for (const pr of r.preds) {
    const from = byRef.get(pr.ref), to = byRef.get(r.ref);
    if (!from || !to || from === to || p.links.some(l => l.from === from && l.to === to) || wouldCycle(p, from, to)) { linkErrors++; continue; }
    p.links.push({ id: uid(), from, to, type: pr.type, lag: pr.lag }); links++;
  }
  return { added: recs.length, links, linkErrors };
}

/* Diferencias entre el archivo (recs) y los elementos vinculados del proyecto */
function diffRecs(p, parsed) {
  const { recs, hasPreds } = parsed;
  const linked = p.items.filter(i => i.src);
  const byKey = new Map(linked.map(i => [i.src, i]));
  const pairs = new Map(), usedItems = new Set(), loose = [];
  for (const r of recs) { const it = byKey.get(r.key); if (it && !usedItems.has(it)) { pairs.set(r, it); usedItems.add(it); } else loose.push(r); }
  // Segunda oportunidad: mismo nombre (por ejemplo, si se renumeró la columna ID)
  const added = [];
  for (const r of loose) {
    const it = linked.find(i => !usedItems.has(i) && nrm(i.name) === nrm(r.name));
    if (it) { pairs.set(r, it); usedItems.add(it); } else added.push(r);
  }
  const removed = linked.filter(i => !usedItems.has(i));
  const laneName = id => (p.lanes.find(l => l.id === id) || {}).name || '';
  const changed = [];
  for (const [r, it] of pairs) {
    const ch = [];
    if (r.name !== it.name) ch.push(['Nombre', it.name, r.name]);
    if (r.type !== it.type) ch.push(['Tipo', it.type === 'milestone' ? 'Hito' : 'Tarea', r.type === 'milestone' ? 'Hito' : 'Tarea']);
    if (r.start !== it.start) ch.push(['Inicio', dShort(toDay(it.start)), dShort(toDay(r.start))]);
    if (r.type === 'task' && r.end !== it.end) ch.push(['Fin', dShort(toDay(it.end)), dShort(toDay(r.end))]);
    if (r.lane !== undefined && nrm(r.lane) !== nrm(laneName(it.lane))) ch.push(['Carril', laneName(it.lane) || '—', r.lane || '—']);
    if (r.progress !== undefined && r.type === 'task' && r.progress !== (it.progress || 0)) ch.push(['Avance', (it.progress || 0) + '%', r.progress + '%']);
    if (r.color !== undefined && r.color !== it.color) ch.push(['Color', it.color || 'del carril', r.color]);
    if (r.icon !== undefined && r.icon !== it.icon) ch.push(['Forma', it.icon ? MS_ICONS[it.icon].name : 'por defecto', MS_ICONS[r.icon].name]);
    if (ch.length || it.src !== r.key) changed.push({ r, it, ch });
  }
  // Dependencias: se comparan origen, destino y tipo (el desfase puede ajustarlo la programación)
  const linkAdd = [], linkDel = [], linkType = [];
  if (hasPreds) {
    const recByRef = new Map(recs.map(r => [r.ref, r])), want = new Map();
    for (const r of recs) for (const pr of r.preds) { const f = recByRef.get(pr.ref); if (f && f !== r) want.set(f.key + '>' + r.key, { from: f, to: r, type: pr.type, lag: pr.lag }); }
    const keyOfItem = new Map([...pairs].map(([r, it]) => [it.id, r.key]));
    const have = new Map();
    for (const l of p.links) { const a = keyOfItem.get(l.from), b = keyOfItem.get(l.to); if (a && b) have.set(a + '>' + b, l); else if (removed.some(i => i.id === l.from || i.id === l.to)) { /* se va con el elemento */ } }
    for (const [k, w] of want) { const l = have.get(k); if (!l) linkAdd.push(w); else if (l.type !== w.type) linkType.push({ l, w }); }
    for (const [k, l] of have) if (!want.has(k)) linkDel.push(l);
  }
  const count = added.length + removed.length + changed.filter(c => c.ch.length).length + linkAdd.length + linkDel.length + linkType.length;
  return { added, removed, changed, pairs, linkAdd, linkDel, linkType, count, recs };
}

function applyDiff(p, d, { removeMissing }) {
  const lanes = new Map();
  for (const { r, it } of d.changed) {
    it.src = r.key; it.name = r.name; it.type = r.type; it.start = r.start; it.end = r.type === 'milestone' ? r.start : r.end;
    if (r.lane !== undefined) it.lane = laneFor(p, r.lane, lanes);
    if (r.progress !== undefined) it.progress = r.type === 'task' ? r.progress : 0;
    if (r.color !== undefined) it.color = r.color;
    if (r.icon !== undefined) it.icon = r.icon;
    if (it.type === 'task') it.icon = null;
  }
  // Nuevos: se insertan detrás del elemento que los precede en el archivo
  const itemOfRec = new Map(d.pairs);
  let after = null;
  for (const r of d.recs) {
    if (itemOfRec.has(r)) { after = itemOfRec.get(r); continue; }
    const it = { id: uid(), type: r.type, name: r.name, start: r.start, end: r.end, lane: laneFor(p, r.lane, lanes), progress: r.progress || 0, color: r.color || null, icon: r.icon || null, src: r.key };
    const at = after ? p.items.indexOf(after) + 1 : p.items.length;
    p.items.splice(at, 0, it); itemOfRec.set(r, it); after = it;
  }
  if (removeMissing && d.removed.length) {
    const gone = new Set(d.removed.map(i => i.id));
    p.items = p.items.filter(i => !gone.has(i.id));
    p.links = p.links.filter(l => !gone.has(l.from) && !gone.has(l.to));
  } else d.removed.forEach(i => { delete i.src; }); // se quedan como elementos propios del timeline
  const delSet = new Set(d.linkDel);
  p.links = p.links.filter(l => !delSet.has(l));
  for (const { l, w } of d.linkType) { l.type = w.type; l.lag = w.lag; }
  for (const w of d.linkAdd) {
    const from = itemOfRec.get(w.from), to = itemOfRec.get(w.to);
    if (!from || !to || p.links.some(l => l.from === from.id && l.to === to.id) || wouldCycle(p, from.id, to.id)) continue;
    p.links.push({ id: uid(), from: from.id, to: to.id, type: w.type, lag: w.lag });
  }
}

/* ================================================================ importar: elegir archivo y pantalla de columnas */
const IMPORT_TYPES = [{ description: 'Excel, CSV o MS Project XML', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx', '.xlsm'], 'text/csv': ['.csv', '.txt'], 'application/xml': ['.xml'] } }];
function kindOfFile(name) {
  const e = (String(name).split('.').pop() || '').toLowerCase();
  return { xlsx: 'xlsx', xlsm: 'xlsx', csv: 'csv', txt: 'csv', xml: 'msp', mpp: 'mpp', xls: 'xls' }[e] || '';
}
async function readSource(file, kind) {
  if (kind === 'xlsx') return { sheets: await xlsxRead(await file.arrayBuffer()) };
  if (kind === 'csv') return { sheets: [{ name: file.name, rows: parseCSV(await file.text()) }] };
  if (kind === 'msp') return { msp: mspRead(await file.text()) };
  throw new Error('Formato no reconocido.');
}
/* Botón Importar: con el selector de archivos del sistema la app recibe un "handle" y puede volver a leer el archivo */
async function pickImportFile() {
  if (!S.store) { toast('Primero conecta una carpeta o usa el navegador.', true); return; }
  if (window.showOpenFilePicker) {
    try { const [h] = await window.showOpenFilePicker({ id: 'ts-import', types: IMPORT_TYPES }); return openImport(await h.getFile(), h); }
    catch (e) { if (e.name !== 'AbortError') toast('No se pudo abrir el archivo: ' + e.message, true); return; }
  }
  $('#importFile').click();
}
async function openImport(file, handle = null) {
  if (!S.store) { toast('Primero conecta una carpeta o usa el navegador.', true); return; }
  const kind = kindOfFile(file.name);
  if (kind === 'mpp') { toast('Los archivos .mpp no se pueden leer desde el navegador. En MS Project usa Archivo → Guardar como → XML e importa ese archivo.', true); return; }
  if (kind === 'xls') { toast('Formato .xls antiguo: ábrelo en Excel y guárdalo como .xlsx.', true); return; }
  if (!kind) { toast('Formato no reconocido. Usa Excel (.xlsx), CSV o el XML de MS Project.', true); return; }
  let src; try { src = await readSource(file, kind); } catch (e) { toast(e.message, true); return; }
  importDialog({ file, handle, kind, src });
}

function importDialog({ file, handle, kind, src }) {
  const table = kind !== 'msp';
  const curEmpty = !!S.p && !S.p.items.length;
  let sheetIdx = 0, header = 0, map = {}, dmy = null, parsed = null;
  const rows = () => src.sheets[sheetIdx].rows;
  const setSheet = i => { sheetIdx = i; header = findHeaderRow(rows()); map = autoMap(rows()[header] || []); dmy = null; };
  if (table) {
    const firstGood = src.sheets.findIndex(s => autoMap(s.rows[findHeaderRow(s.rows)] || []).start >= 0);
    setSheet(Math.max(0, firstGood));
  }
  const title = (kind === 'msp' && src.msp.title) || file.name.replace(/\.[^.]+$/, '');
  const m = openModal(`<h2>Importar “${esc(file.name)}”</h2>
    ${table && src.sheets.length > 1 ? `<label>Hoja<select id="imSheet">${src.sheets.map((s, i) => `<option value="${i}"${i === sheetIdx ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>` : ''}
    ${table ? `<div><div class="im-sub">Columnas</div><div class="im-map" id="imMap"></div></div>` : ''}
    <div><div class="im-sub">Vista previa</div><div id="imPreview" class="im-preview"></div></div>
    <div class="im-dest">
      <label class="check"><input type="radio" name="imDest" value="new"${curEmpty ? '' : ' checked'}> Proyecto nuevo:&nbsp;<input id="imName" value="${esc(title)}"></label>
      <label class="check"><input type="radio" name="imDest" value="cur"${curEmpty ? ' checked' : ''}${S.p ? '' : ' disabled'}> Agregar al proyecto abierto${S.p ? ` “${esc(S.p.title)}”` : ''}</label>
    </div>
    <label class="check"><input type="checkbox" id="imLink" checked> Mantener vinculado a <strong>${esc(file.name)}</strong> para traer los cambios que se hagan en el archivo</label>
    <div class="modal-actions"><span class="hint" id="imHint"></span><button type="button" data-close>Cancelar</button><button type="button" class="primary" id="imGo">Importar</button></div>`, { wide: true });

  const renderMap = () => {
    const head = rows()[header] || [];
    const opts = sel => `<option value="-1">— no usar —</option>` + head.map((h, i) => String(h).trim() ? `<option value="${i}"${i === sel ? ' selected' : ''}>${colName(i)} · ${esc(String(h).slice(0, 40))}</option>` : '').join('');
    const dateSel = `<label>Formato de fecha<select id="imDmy"><option value="0">Mes/Día/Año</option><option value="1">Día/Mes/Año</option></select></label>`;
    $('#imMap', m).innerHTML = IM_FIELDS.map(f => `<label>${f.label}${f.req ? ' *' : ''}<select data-f="${f.k}">${opts(map[f.k])}</select></label>`).join('') + dateSel;
  };
  const renderPreview = () => {
    let err = '';
    if (table) {
      if (map.start < 0) err = 'Elige la columna con la fecha de inicio.';
      else if (map.name < 0) err = 'Elige la columna con el nombre de las tareas.';
      parsed = err ? null : tableToRecs(rows(), { header, map, dmy: dmy ?? undefined });
      if (parsed && dmy === null) { dmy = parsed.dmy; const d = $('#imDmy', m); if (d) d.value = dmy ? '1' : '0'; }
    } else parsed = src.msp;
    $('#imGo', m).disabled = !parsed || !parsed.recs.length;
    if (!parsed) { $('#imPreview', m).innerHTML = `<p class="im-err">${err}</p>`; return; }
    const R = parsed.recs, nMs = R.filter(r => r.type === 'milestone').length;
    const lanes = new Set(R.map(r => r.lane).filter(Boolean)).size, nLinks = R.reduce((a, r) => a + r.preds.length, 0);
    const notes = [];
    if (parsed.skipped) notes.push(`${parsed.skipped} fila(s) sin fecha de inicio válida se omiten`);
    if (parsed.predErrors) notes.push(`${parsed.predErrors} predecesora(s) no se entienden y se omiten`);
    if (parsed.skippedSummaries) notes.push(`${parsed.skippedSummaries} tarea(s) resumen de segundo nivel no se dibujan (sus tareas sí)`);
    if (parsed.summaryLinks) notes.push(`${parsed.summaryLinks} dependencia(s) con tareas resumen se omiten`);
    if (parsed.calendar) notes.push(`Calendario: ${parsed.calendar.workdays ? parsed.calendar.workdays.map(d => WD_LONG[d].slice(0, 2)).join(' ') : 'L–V'}${parsed.calendar.holidays.length ? ` · ${parsed.calendar.holidays.length} día(s) feriado(s)` : ''}`);
    if (!R.length) notes.unshift('No hay filas con fecha de inicio válida.');
    const fmt = d => d ? dShort(toDay(d)) + ' ' + d.slice(2, 4) : '';
    $('#imPreview', m).innerHTML = `<p class="im-count"><strong>${R.length - nMs}</strong> tareas · <strong>${nMs}</strong> hitos · <strong>${lanes}</strong> carriles · <strong>${nLinks}</strong> dependencias</p>`
      + (notes.length ? `<p class="hint">${notes.map(esc).join(' · ')}</p>` : '')
      + `<table class="im-table"><thead><tr><th>Nombre</th><th>Tipo</th><th>Inicio</th><th>Fin</th><th>Carril</th><th>Avance</th><th>Pred.</th></tr></thead><tbody>${R.slice(0, 7).map(r =>
        `<tr><td>${esc(r.name)}</td><td>${r.type === 'milestone' ? 'Hito' : 'Tarea'}</td><td>${fmt(r.start)}</td><td>${r.type === 'milestone' ? '' : fmt(r.end)}</td><td>${esc(r.lane || '')}</td><td>${r.progress != null && r.type === 'task' ? r.progress + '%' : ''}</td><td>${r.preds.map(x => x.ref + (x.type !== 'FS' ? LINK_ES[x.type] : '') + (x.lag ? (x.lag > 0 ? '+' : '') + x.lag + 'd' : '')).join(', ')}</td></tr>`).join('')}</tbody></table>`
      + (R.length > 7 ? `<p class="hint">… y ${R.length - 7} más</p>` : '');
  };
  if (table) renderMap();
  renderPreview();

  m.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'imSheet') { setSheet(+t.value); renderMap(); renderPreview(); }
    else if (t.dataset.f) {
      const v = +t.value;
      if (v >= 0) for (const k in map) if (map[k] === v && k !== t.dataset.f) map[k] = -1; // una columna, un campo
      map[t.dataset.f] = v; renderMap(); renderPreview();
    } else if (t.id === 'imDmy') { dmy = t.value === '1'; renderPreview(); }
    else if (t.name === 'imDest') $('#imName', m).disabled = t.value !== 'new';
  });
  $('#imName', m).disabled = curEmpty;
  $('[data-close]', m).addEventListener('click', closeModal);
  m.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
  $('#imGo', m).addEventListener('click', async () => {
    if (!parsed || !parsed.recs.length) return;
    const dest = $('input[name=imDest]:checked', m).value, link = $('#imLink', m).checked;
    const name = ($('#imName', m).value || title).trim();
    const head = table ? rows()[header] || [] : [];
    const source = link ? {
      kind, name: file.name, sheet: table ? src.sheets[sheetIdx].name : '', header,
      map: table ? Object.fromEntries(Object.entries(map).filter(([, i]) => i >= 0).map(([k, i]) => [k, { h: String(head[i] ?? ''), i }])) : null,
      dmy: table ? !!parsed.dmy : false, modified: file.lastModified || Date.now(), synced: new Date().toISOString(),
    } : null;
    closeModal();
    await finishImport({ parsed, dest, name, link, source, handle, kind });
  });
}

async function finishImport({ parsed, dest, name, link, source, handle, kind }) {
  const applyCal = p => {
    const c = parsed.calendar; if (!c) return;
    if (c.workdays) p.settings.workdays = c.workdays;
    p.settings.holidays = c.holidays; p.settings.useWorkdays = true;
  };
  let st;
  if (dest === 'new') {
    const p = newProject(name);
    if (link) p.settings.scheduleMode = 'off'; // las fechas mandan desde el archivo
    applyCal(p);
    st = addRecs(p, parsed.recs, { link });
    if (link) p.source = source;
    else if (st.links && p.settings.scheduleMode === 'auto') absorbSlack(p);
    await createProject(name, p);
  } else {
    const p = S.p, wasEmpty = !p.items.length;
    if (wasEmpty) { if (link) p.settings.scheduleMode = 'off'; applyCal(p); }
    st = addRecs(p, parsed.recs, { link });
    if (link) p.source = source;
    if (st.links && p.settings.scheduleMode === 'auto') absorbSlack(p);
    S.tab = 'items'; S.srcChanged = false; changed(); renderSourceBar();
  }
  if (link && handle && S.file) { try { await idb.set(srcKey(), handle); } catch (e) { console.warn(e); } }
  toast(`Importados ${st.added} elemento(s)` + (st.links ? ` y ${st.links} dependencia(s)` : '') + (link ? ` · vinculado a ${source.name}` : '') + (st.linkErrors ? ` · ${st.linkErrors} predecesora(s) no válidas` : ''));
}

/* ================================================================ vínculo con el archivo de origen */
const srcKey = () => `src:${S.store.kind}:${S.store.name}:${S.file}`;

/* Obtiene el archivo de origen: handle guardado → archivo con el mismo nombre en la carpeta conectada → pedirlo */
async function getSourceFile(interactive) {
  const s = S.p.source;
  let h = null; try { h = await idb.get(srcKey()); } catch { /* sin IndexedDB */ }
  if (h) {
    let perm = h.queryPermission ? await h.queryPermission({ mode: 'read' }) : 'granted';
    if (perm === 'prompt' && interactive) { try { perm = await h.requestPermission({ mode: 'read' }); } catch { perm = 'denied'; } }
    if (perm === 'granted') { try { return await h.getFile(); } catch { /* el archivo se movió o se borró */ } }
    else if (!interactive) return null;
  }
  if (S.store.kind === 'folder') { try { return await (await S.store.dir.getFileHandle(s.name)).getFile(); } catch { /* no está en la carpeta */ } }
  if (!interactive) return null;
  return pickSourceFile();
}
async function pickSourceFile() {
  const s = S.p.source; let file = null, h = null;
  if (window.showOpenFilePicker) {
    try { [h] = await window.showOpenFilePicker({ id: 'ts-import', types: IMPORT_TYPES }); file = await h.getFile(); }
    catch (e) { if (e.name !== 'AbortError') toast(e.message, true); return null; }
  } else {
    file = await new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.xlsx,.xlsm,.csv,.txt,.xml'; i.onchange = () => res(i.files[0] || null); i.click(); });
    if (!file) return null;
  }
  if (kindOfFile(file.name) !== s.kind) { toast(`El proyecto está vinculado a un archivo de ${SRC_NAME[s.kind]}; elegiste ${file.name}.`, true); return null; }
  if (file.name !== s.name && !confirm(`Elegiste “${file.name}”, pero el proyecto está vinculado a “${s.name}”.\n¿Usar “${file.name}” como origen a partir de ahora?`)) return null;
  s.name = file.name;
  if (h) { try { await idb.set(srcKey(), h); } catch { /* opcional */ } }
  return file;
}
async function parseSource(file, s) {
  const src = await readSource(file, s.kind);
  if (s.kind === 'msp') return src.msp;
  const sheet = src.sheets.find(x => x.name === s.sheet) || (s.kind === 'csv' || src.sheets.length === 1 ? src.sheets[0] : null);
  if (!sheet) throw new Error(`No encontré la hoja “${s.sheet}” en ${file.name}.`);
  let header = s.header, head = sheet.rows[header] || [];
  const fits = h => Object.values(s.map).every(c => !c.h || h.some(x => nrm(x) === nrm(c.h)));
  if (!fits(head)) { header = findHeaderRow(sheet.rows); head = sheet.rows[header] || []; } // se agregaron filas encima
  const map = {};
  for (const f of IM_FIELDS) {
    const c = s.map[f.k]; if (!c) { map[f.k] = -1; continue; }
    let i = head.findIndex(x => nrm(x) === nrm(c.h)); if (i < 0 && !c.h) i = c.i;
    map[f.k] = i;
  }
  for (const k of ['start', 'name']) if (map[k] < 0) throw new Error(`La columna “${s.map[k].h}” ya no está en ${file.name}. Vuelve a importar el archivo.`);
  return tableToRecs(sheet.rows, { header, map, dmy: s.dmy });
}

async function syncSource() {
  const s = S.p && S.p.source; if (!s) return;
  commit();
  let file; try { file = await getSourceFile(true); } catch (e) { toast('No se pudo leer el archivo: ' + e.message, true); return; }
  if (!file) { toast(`No se encontró “${s.name}”. Elige el archivo para sincronizar.`, true); return; }
  let parsed; try { parsed = await parseSource(file, s); } catch (e) { toast(e.message, true); return; }
  const d = diffRecs(S.p, parsed);
  const done = () => { s.modified = file.lastModified || Date.now(); s.synced = new Date().toISOString(); S.srcChanged = false; changed(); renderSourceBar(); };
  if (!d.count) { // sin cambios: solo se anota la fecha de sincronización, sin ocupar un paso de "deshacer"
    applyDiff(S.p, d, { removeMissing: false });
    s.modified = file.lastModified || Date.now(); s.synced = new Date().toISOString(); S.srcChanged = false;
    S.snap = JSON.stringify(S.p); scheduleSave(); renderSourceBar();
    toast(`Sin cambios: el timeline ya coincide con ${s.name}.`); return;
  }
  syncDialog(d, file, done);
}

function syncDialog(d, file, done) {
  const MAX = 25, more = n => n > MAX ? `<li class="hint">… y ${n - MAX} más</li>` : '';
  const when = S.p.source.synced ? relTime(S.p.source.synced) : '';
  const range = r => r.type === 'milestone' ? dShort(toDay(r.start)) : `${dShort(toDay(r.start))} – ${dShort(toDay(r.end))}`;
  const chg = d.changed.filter(c => c.ch.length);
  const nl = d.linkAdd.length + d.linkDel.length + d.linkType.length;
  const m = openModal(`<h2>Cambios en “${esc(file.name)}”</h2>
    <p class="hint">Comparado con el timeline${when ? ` (última sincronización ${esc(when)})` : ''}. Se conservan los colores, las formas, el orden y el estilo.</p>
    <div class="sync-list">
      ${d.added.length ? `<h4>➕ Nuevos (${d.added.length})</h4><ul>${d.added.slice(0, MAX).map(r => `<li><strong>${esc(r.name || '(sin nombre)')}</strong> <span class="hint">${r.type === 'milestone' ? 'Hito' : 'Tarea'} · ${range(r)}${r.lane ? ' · ' + esc(r.lane) : ''}</span></li>`).join('')}${more(d.added.length)}</ul>` : ''}
      ${chg.length ? `<h4>✎ Modificados (${chg.length})</h4><ul>${chg.slice(0, MAX).map(c => `<li><strong>${esc(c.it.name || c.r.name)}</strong>: ${c.ch.map(([f, a, b]) => `${f} <span class="was">${esc(a)}</span> → <span class="now">${esc(b)}</span>`).join(' · ')}</li>`).join('')}${more(chg.length)}</ul>` : ''}
      ${d.removed.length ? `<h4>➖ Ya no están en el archivo (${d.removed.length})</h4><ul>${d.removed.slice(0, MAX).map(i => `<li>${esc(i.name || '(sin nombre)')}</li>`).join('')}${more(d.removed.length)}</ul>
        <label class="check"><input type="checkbox" id="syRemove" checked> Quitarlos del timeline (si no, se quedan como elementos propios, sin vínculo)</label>` : ''}
      ${nl ? `<h4>🔗 Dependencias</h4><p class="hint">${[d.linkAdd.length && `${d.linkAdd.length} nueva(s)`, d.linkDel.length && `${d.linkDel.length} quitada(s)`, d.linkType.length && `${d.linkType.length} cambian de tipo`].filter(Boolean).join(' · ')}</p>` : ''}
    </div>
    <div class="modal-actions"><button type="button" data-close>Ahora no</button><button type="button" class="primary" id="syApply">Aplicar cambios</button></div>`, { wide: true });
  $('[data-close]', m).addEventListener('click', closeModal);
  m.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
  $('#syApply', m).addEventListener('click', () => {
    const rm = $('#syRemove', m); const removeMissing = rm ? rm.checked : true;
    applyDiff(S.p, d, { removeMissing });
    closeModal(); done();
    toast(`Sincronizado con ${file.name}: ${d.added.length} nuevo(s), ${chg.length} modificado(s)` + (d.removed.length ? `, ${d.removed.length} ${removeMissing ? 'quitado(s)' : 'desvinculado(s)'}` : '') + (nl ? `, ${nl} cambio(s) en dependencias` : ''));
  });
}

function unlinkSource() {
  const s = S.p && S.p.source; if (!s) return;
  if (!confirm(`¿Desvincular el proyecto de “${s.name}”?\nLos elementos se quedan en el timeline, pero ya no se actualizarán desde el archivo.`)) return;
  delete S.p.source; S.p.items.forEach(i => { delete i.src; }); S.srcChanged = false;
  changed(); renderSourceBar(); toast('Proyecto desvinculado');
}

function renderSourceBar() {
  const bar = $('#sourceBar'); if (!bar) return;
  const s = S.p && S.p.source;
  bar.hidden = !s; if (!s) return;
  bar.classList.toggle('changed', !!S.srcChanged);
  const n = S.p.items.filter(i => i.src).length;
  bar.innerHTML = `<span class="src-icon">⇄</span><span>Vinculado a <strong>${esc(s.name)}</strong> <span class="hint">(${SRC_NAME[s.kind]}${s.kind === 'xlsx' && s.sheet ? ' · hoja ' + esc(s.sheet) : ''} · ${n} elemento${n === 1 ? '' : 's'}) · ${S.srcChanged ? '<strong class="src-changed">el archivo cambió</strong>' : 'sincronizado ' + esc(relTime(s.synced))}</span></span>
    <button class="small${S.srcChanged ? ' primary' : ''}" id="syncBtn">${S.srcChanged ? 'Revisar cambios' : 'Sincronizar'}</button><button class="small" id="unlinkBtn">Desvincular</button>`;
}

/* Detecta cambios en el archivo de origen sin pedir permisos: al volver a la ventana y cada 15 s */
let srcCheckBusy = false;
async function checkSourceChanged() {
  if (!S.p || !S.p.source || !S.store || srcCheckBusy) return;
  srcCheckBusy = true;
  try {
    const f = await getSourceFile(false);
    const now = !!(f && f.lastModified > (S.p.source.modified || 0));
    if (now !== !!S.srcChanged) { S.srcChanged = now; renderSourceBar(); }
  } catch (e) { console.warn(e); } finally { srcCheckBusy = false; }
}
window.addEventListener('focus', () => checkSourceChanged());
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkSourceChanged(); });
setInterval(() => { if (!document.hidden) checkSourceChanged(); }, 15000);
document.addEventListener('click', e => {
  if (e.target.closest('#syncBtn')) syncSource();
  else if (e.target.closest('#unlinkBtn')) unlinkSource();
});
