const $ = s => document.querySelector(s);
const { PDFDocument, StandardFonts, rgb, degrees } = PDFLib;
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
let sources = [], pages = [], cur = 0, zoom = 1.2, mode = 'edit', sel = null, undo = [], redo = [], dirty = false, token = 0;
const page = () => pages[cur];
const status = t => $('#status').textContent = t;
const snap = () => JSON.stringify(pages);
function record() { undo.push(snap()); if (undo.length > 100) undo.shift(); redo = []; dirty = true; }
function travel(from, to) { if (!from.length) return; to.push(snap()); pages = JSON.parse(from.pop()); cur = Math.min(cur, pages.length - 1); sel = null; dirty = true; refresh(); }

async function load(file, merge) {
  if (!file) return;
  if (!/\.pdf$/i.test(file.name)) return alert('Choose a .pdf file.');
  if (file.size > 100e6) return alert('This file is over 100 MB. Split it first.');
  try {
    $('#drop').classList.add('loading'); status('Opening…');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pdf = await pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
    await PDFDocument.load(bytes); // fails early on encrypted files
    const src = sources.push({ bytes, pdf }) - 1;
    const added = Array.from({ length: pdf.numPages }, (_, idx) => ({ src, idx, rot: 0, objs: [] }));
    if (merge) record(); else $('#name').textContent = '· ' + file.name;
    document.title = 'PDF Studio — ' + (merge ? 'Merged' : file.name);
    pages = merge ? pages.concat(added) : added;
    $('#home').hidden = true; $('#editor').hidden = $('#bar').hidden = false;
    setMode(mode); thumbs();
  } catch (e) { alert('Could not open this PDF. It may be damaged or password protected.\n' + e.message); status(''); }
  $('#drop').firstChild.textContent = 'Drop a PDF here or ';

  $('#drop').classList.remove('loading');
  
}

async function paint(p, canvas, scale) {
  if (p.src < 0) { canvas.width = 595 * scale; canvas.height = 842 * scale; return {}; }
  const pg = await sources[p.src].pdf.getPage(p.idx + 1), viewport = pg.getViewport({ scale });
  canvas.width = viewport.width; canvas.height = viewport.height;
  await pg.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  return { pg, viewport };
}

async function thumbs() {
  const box = $('#thumbs'); box.innerHTML = '';
  pages.forEach((p, i) => {
    const c = document.createElement('canvas'); box.append(c);
    c.draggable = true; c.title = 'Page ' + (i + 1); c.className = i === cur ? 'on' : '';
    c.onclick = () => { cur = i; sel = null; refresh(); };
    c.ondragstart = e => e.dataTransfer.setData('text', i);
    c.ondragover = e => e.preventDefault();
    c.ondrop = e => { e.preventDefault(); const from = e.dataTransfer.getData('text'); if (from === '') return; record(); pages.splice(i, 0, ...pages.splice(+from, 1)); cur = i; refresh(); };
    paint(p, c, .2).then(() => c.style.transform = `rotate(${p.rot}deg)`);
  });
}
const refresh = () => { thumbs(); show(); };

async function show() {
  const t = ++token, p = page(), c = document.createElement('canvas');
  const { pg, viewport } = await paint(p, c, zoom);
  if (t !== token) return;
  $('#sheet canvas').replaceWith(c);
  const w = c.width, h = c.height, side = p.rot % 180 !== 0;
  Object.assign($('#sheet').style, { width: w + 'px', height: h + 'px', transform: ['none', `translate(${h}px,0) rotate(90deg)`, `translate(${w}px,${h}px) rotate(180deg)`, `translate(0,${w}px) rotate(270deg)`][p.rot / 90] });
  Object.assign($('#frame').style, { width: (side ? h : w) + 'px', height: (side ? w : h) + 'px' });
  p.lines = [];
  if (pg) {
    const tc = await pg.getTextContent(), base = pg.getViewport({ scale: 1 });
    if (t !== token) return;
    for (const it of tc.items) {
      if (!it.str.trim()) continue;
      const m = pdfjsLib.Util.transform(base.transform, it.transform), size = Math.hypot(m[2], m[3]);
      if (Math.abs(m[1]) > .01 || m[0] < 0) continue; // horizontal text only
      const fam = tc.styles[it.fontName].fontFamily, font = fam === 'monospace' ? 'Courier' : fam === 'serif' ? 'TimesRoman' : 'Helvetica';
      const last = p.lines.at(-1), y = m[5] - size * .85, gap = last ? m[4] - last.x - last.w : 0;
      if (last && Math.abs(last.y - y) < 2 && gap > -size && gap < size && Math.abs(last.size - size) < 1) {
        last.text += (gap > size * .2 && !last.text.endsWith(' ') ? ' ' : '') + it.str; last.w = m[4] + it.width - last.x;
      } else p.lines.push({ x: m[4], y, w: it.width, h: size * 1.15, size, font, text: it.str });
    }
  }
  status(`Page ${cur + 1} of ${pages.length}` + (mode === 'edit' && !p.lines.length ? '. No selectable text here. Scanned pages need OCR, which is not included.' : ''));

  const hasSel = sel && page().objs.includes(sel);
  $('#remove').disabled = !hasSel;

  draw();
}

// Read background and ink colours from the rendered page
function colours(l) {
  const d = $('#sheet canvas').getContext('2d').getImageData(l.x * zoom - 2, l.y * zoom - 2, l.w * zoom + 4, l.h * zoom + 4).data;
  const hex = i => '#' + [0, 1, 2].map(k => d[i + k].toString(16).padStart(2, '0')).join('');
  let ink = 0, far = -1;
  for (let i = 0; i < d.length; i += 4) { const v = Math.abs(d[i] - d[0]) + Math.abs(d[i+1] - d[1]) + Math.abs(d[i+2] - d[2]); if (v > far) { far = v; ink = i; } }
  return { bg: hex(0), color: hex(ink) };
}
const sig = o => JSON.stringify([o.x, o.y, o.text, o.size, o.color, o.font, o.bold, o.italic]);
const css = f => ({ Helvetica: 'Arial, sans-serif', TimesRoman: 'Times New Roman, serif', Courier: 'Courier New, monospace' })[f];
function el(tag, style, parent = $('#layer')) { const e = document.createElement(tag); Object.assign(e.style, style); parent.append(e); return e; }
const box = (o, extra) => ({ left: o.x * zoom + 'px', top: o.y * zoom + 'px', width: o.w * zoom + 'px', height: o.h * zoom + 'px', ...extra });

function select(o, node) {
  sel = o; document.querySelectorAll('.sel').forEach(n => n.classList.remove('sel')); node.classList.add('sel');
  if (o.type === 'text') { for (const k of ['font', 'size', 'color']) $('#' + k).value = k === 'size' ? Math.round(o.size * 10) / 10 : o[k]; $('#bold').checked = o.bold; $('#italic').checked = o.italic; }
  else if (o.color) $('#color').value = o.color;
}

function draw() {
  const p = page(), layer = $('#layer'); layer.innerHTML = '';
  const NS = 'http://www.w3.org/2000/svg';
  for (const o of p.objs) {
    if (o.type === 'high') { const n = el('div', box(o, { background: o.color, opacity: .4 })); n.className = 'obj'; wire(o, n); }
    else if (o.type === 'draw') {
      const s = document.createElementNS(NS, 'svg'), l = document.createElementNS(NS, 'polyline');
      s.setAttribute('width', '100%'); s.setAttribute('height', '100%'); s.style.pointerEvents = 'none';
      l.setAttribute('points', o.pts.map(q => q.map(v => v * zoom)).join(' '));
      for (const [k, v] of Object.entries({ fill: 'none', stroke: o.color, 'stroke-width': 2 * zoom })) l.setAttribute(k, v);
      l.style.pointerEvents = 'stroke'; s.append(l); layer.append(s); wire(o, l);
    } else {
      const changed = !o.orig || sig(o) !== o.first;
      if (o.orig && changed) el('div', box(o.orig, { position: 'absolute', background: o.bg }));
      const n = el('div', { left: o.x * zoom + 'px', top: o.y * zoom + 'px', minWidth: (o.orig ? o.w : 20) * zoom + 'px', minHeight: o.size * 1.15 * zoom + 'px', font: `${o.italic ? 'italic' : ''} ${o.bold ? 700 : 400} ${o.size * zoom}px ${css(o.font)}`, lineHeight: 1.15, color: changed || sel === o ? o.color : 'transparent', background: sel === o && o.orig ? o.bg : '' });
      n.className = 'obj' + (sel === o ? ' sel' : ''); n.textContent = o.text;
      if (mode === 'edit' || mode === 'text') {
        n.contentEditable = 'plaintext-only';
        let saved = false;
        n.onfocus = () => { select(o, n); n.style.color = o.color; if (o.orig) n.style.background = o.bg; };
        n.oninput = () => { if (!saved) { record(); saved = true; } o.text = n.innerText.replace(/\n$/, ''); };
        n.onblur = () => { saved = false; setTimeout(() => { if (!layer.contains(document.activeElement) && !$('#props').contains(document.activeElement)) draw(); }); };
      }
      wire(o, n);
      if (sel === o && n.isContentEditable) n.focus();
    }
  }
  if (mode === 'edit') p.lines?.forEach((l, key) => {
    if (p.objs.some(o => o.key === key)) return;
    const n = el('div', box(l)); n.className = 'hit';
    n.onclick = () => { record(); const o = { type: 'text', key, ...l, ...colours(l), bold: false, italic: false, orig: { x: l.x, y: l.y, w: l.w, h: l.h } }; o.first = sig(o); p.objs.push(o); sel = o; draw(); };
  });
}

function point(e) { // pointer position in unrotated page units
  const r = $('#frame').getBoundingClientRect(), s = $('#sheet'), W = s.offsetWidth, H = s.offsetHeight;
  const x = e.clientX - r.left, y = e.clientY - r.top;
  const [a, b] = [[x, y], [y, H - x], [W - x, H - y], [W - y, x]][page().rot / 90];
  return [a / zoom, b / zoom];
}
function drag(move, end) {
  onpointermove = e => move(point(e));
  onpointerup = () => { onpointermove = onpointerup = null; end?.(); draw(); };
}
function wire(o, n) {
  n.onpointerdown = e => {
    if (mode === 'draw' || mode === 'high') return;
    e.stopPropagation(); select(o, n);
    if (mode !== 'select') return;
    let last = point(e), moved = false;
    drag(q => {
      if (!moved) { record(); moved = true; }
      const dx = q[0] - last[0], dy = q[1] - last[1]; last = q;
      if (o.pts) o.pts = o.pts.map(([x, y]) => [x + dx, y + dy]); else { o.x += dx; o.y += dy; }
      draw();
    });
  };
}
$('#sheet').onpointerdown = e => {
  if (e.target.closest('.obj,.hit') && mode !== 'draw' && mode !== 'high') return;
  const [x, y] = point(e), color = $('#color').value;
  if (mode === 'text') {
    e.preventDefault(); record();
    sel = { type: 'text', x, y, w: 100, h: 20, text: 'New text', size: +$('#size').value, color, font: $('#font').value, bold: false, italic: false };
    page().objs.push(sel); draw();
  } else if (mode === 'draw' || mode === 'high') {
    record();
    const o = mode === 'draw' ? { type: 'draw', color, pts: [[x, y]] } : { type: 'high', color: color === '#000000' ? '#ffe600' : color, x, y, w: 0, h: 0 };
    page().objs.push(o);
    drag(([a, b]) => { if (o.pts) o.pts.push([a, b]); else Object.assign(o, { x: Math.min(a, x), y: Math.min(b, y), w: Math.abs(a - x), h: Math.abs(b - y) }); draw(); });
  } else { sel = null; draw(); }
};

for (const k of ['font', 'size', 'color', 'bold', 'italic']) $('#' + k).onchange = e => {
  if (!sel || !page().objs.includes(sel) || (sel.type !== 'text' && k !== 'color')) return;
  record(); sel[k] = e.target.type === 'checkbox' ? e.target.checked : k === 'size' ? Math.max(4, +e.target.value) : e.target.value; draw();
};
$('#remove').onclick = () => {
  if (!sel || !page().objs.includes(sel)) return;
  record(); if (sel.orig) sel.text = ''; else page().objs.splice(page().objs.indexOf(sel), 1);
  sel = null; draw();
};
function setMode(m) { mode = m; sel = null; document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === m)); show(); }
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode));

document.querySelectorAll('[data-page]').forEach(b => b.onclick = async () => {
  const a = b.dataset.page;
  if (a === 'extract') return exportPdf([page()], 'page-' + (cur + 1));
  const to = cur + (a === 'up' ? -1 : 1);
  if ((a === 'up' || a === 'down') && !pages[to]) return;
  if (a === 'del' && (pages.length === 1 || !confirm('Delete this page?'))) return;
  record();
  if (a === 'up' || a === 'down') { [pages[cur], pages[to]] = [pages[to], pages[cur]]; cur = to; }
  if (a === 'rot') page().rot = (page().rot + 90) % 360;
  if (a === 'dup') pages.splice(cur + 1, 0, structuredClone(page()));
  if (a === 'blank') pages.splice(++cur, 0, { src: -1, idx: 0, rot: 0, objs: [] });
  if (a === 'del') { pages.splice(cur, 1); cur = Math.min(cur, pages.length - 1); }
  sel = null; refresh();
});

const color = h => rgb(...[1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255));
async function exportPdf(list, suggested) {
  const name = prompt('File name', suggested); if (!name) return;
  let n = 0;
  try {
    status('Saving…');
    const out = await PDFDocument.create(), docs = [], fonts = {};
    for (const p of list) {
      n++;
      let pg, vp;
      if (p.src < 0) { pg = out.addPage([595, 842]); vp = { convertToPdfPoint: (x, y) => [x, 842 - y] }; }
      else {
        docs[p.src] ||= await PDFDocument.load(sources[p.src].bytes);
        [pg] = await out.copyPages(docs[p.src], [p.idx]); out.addPage(pg);
        vp = (await sources[p.src].pdf.getPage(p.idx + 1)).getViewport({ scale: 1 });
      }
      const R = pg.getRotation().angle, pt = (x, y) => vp.convertToPdfPoint(x, y);
      const rect = (o, c, opacity = 1) => { const a = pt(o.x, o.y), b = pt(o.x + o.w, o.y + o.h); pg.drawRectangle({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), width: Math.abs(a[0] - b[0]), height: Math.abs(a[1] - b[1]), color: color(c), opacity }); };
      for (const o of p.objs) {
        if (o.type === 'high') rect(o, o.color, .4);
        else if (o.type === 'draw') o.pts.slice(1).forEach((q, i) => { const a = pt(...o.pts[i]), b = pt(...q); pg.drawLine({ start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] }, thickness: 2, color: color(o.color) }); });
        else if (!o.orig || sig(o) !== o.first) {
          if (o.orig) rect(o.orig, o.bg);
          const bi = (o.bold ? 'Bold' : '') + (o.italic ? (o.font === 'TimesRoman' ? 'Italic' : 'Oblique') : '');
          const key = o.font === 'TimesRoman' ? 'TimesRoman' + bi : o.font + bi;
          const std = { TimesRoman: 'Times-Roman', TimesRomanBold: 'Times-Bold', TimesRomanItalic: 'Times-Italic', TimesRomanBoldItalic: 'Times-BoldItalic' }[key] || o.font + (bi ? '-' + bi : '');
          fonts[std] ||= await out.embedFont(std);
          o.text.split('\n').forEach((line, i) => { const [x, y] = pt(o.x, o.y + o.size * (.85 + i * 1.15)); pg.drawText(line, { x, y, size: o.size, font: fonts[std], color: color(o.color), rotate: degrees(R) }); });
        }
      }
      pg.setRotation(degrees((R + p.rot) % 360));
    }
    const url = URL.createObjectURL(new Blob([await out.save()], { type: 'application/pdf' }));
    Object.assign(document.createElement('a'), { href: url, download: name.replace(/\.pdf$/i, '') + '.pdf' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    if (list === pages) dirty = false;
    status('Download started.');
  } catch (e) { alert(`Could not save page ${n}. The built-in fonts support Latin characters only.\n${e.message}`); status(''); }
}

$('#file').onchange = e => load(e.target.files[0]);
$('#merge').onchange = e => { load(e.target.files[0], true); e.target.value = ''; };
$('#drop').ondragover = e => e.preventDefault();
$('#drop').ondrop = e => { e.preventDefault(); load(e.dataTransfer.files[0]); };
$('#undo').onclick = () => travel(undo, redo);
$('#redo').onclick = () => travel(redo, undo);
$('#zi').onclick = () => { zoom = Math.min(3, zoom + .2); show(); };
$('#zo').onclick = () => { zoom = Math.max(.4, zoom - .2); show(); };
$('#fit').onclick = () => { const s = $('#sheet'), side = page().rot % 180; zoom *= Math.min(($('#work').clientWidth - 40) / (side ? s.offsetHeight : s.offsetWidth), ($('#work').clientHeight - 40) / (side ? s.offsetWidth : s.offsetHeight)); show(); };
$('#save').onclick = () => exportPdf(pages, $('#name').textContent.replace(/\.pdf$/i, '') + '-edited');
onbeforeunload = e => { if (dirty) e.preventDefault(); };
