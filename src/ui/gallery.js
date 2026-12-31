// Gallery and lightbox. Every image is rendered live from this app's own model at the
// current canvas size (no reference photographs). Captured on first open, then cached.
import { VIEWPOINTS } from '../data/viewpoints.js';
import { FLOOR_PLANS } from '../data/floor-plans.js';
import { viewName } from './names.js';

const GROUPS = ['Outside and garage', 'Ground floor', 'First floor', 'Roof terrace']; // indexed by viewpoint level
const SWIPE_PX = 48;
// Captions say where the picture was taken. A room's sentence comes from the plan; the rest are listed here.
const CAPTIONS = {
  approach: 'The house from the road below.',
  street: 'The front of the house, with the garage and the entrance steps.',
  entry: 'At the front door.',
  garden: 'The terrace beside the pool.',
  rear: 'The pool and the back of the house.',
  stair: 'The stair from the entry passage to the first floor.',
  cupboard: 'Storage beside the garage.',
};

function captionFor(vp) {
  if (CAPTIONS[vp.id]) return CAPTIONS[vp.id];
  for (const floor of Object.values(FLOOR_PLANS)) {
    const room = floor.rooms.find((r) => r.view === vp.id);
    if (room) return room.note;
  }
  return '';
}

export function initGallery(app) {
  const $ = (sel) => document.querySelector(sel);
  const dlg = $('#lightbox');
  const grid = $('#gallery');
  const img = $('#lb-img');
  const stage = dlg.querySelector('.lb-stage');
  const caption = $('#lb-caption');
  const counter = $('#lb-count');
  const status = $('#gallery-status');
  const cache = new Map();
  const thumbs = []; // by viewpoint index
  let index = 0;
  let zoomed = false;
  let mode = 'closed';
  let opener = null;
  let run = 0; // a later open or close ends an earlier render loop

  function setZoom(on) {
    zoomed = on;
    img.classList.toggle('zoomed', on);
    $('#lb-zoom').setAttribute('aria-pressed', String(on));
  }

  // A capture is kept as two compressed files: the full one for the lightbox and a small one for the grid. A grid of 24
  // full-size pictures would be decoded at full size (about 500 MB on a Retina window).
  const THUMB_W = 560;
  async function keep(dataUrl) {
    const blob = await (await fetch(dataUrl)).blob();
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = Math.min(THUMB_W, bmp.width);
    c.height = Math.max(1, Math.round((bmp.height * c.width) / bmp.width));
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const small = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
    return { full: URL.createObjectURL(blob), thumb: URL.createObjectURL(small) };
  }

  function fill(i) {
    const hit = cache.get(VIEWPOINTS[i].id);
    const pic = thumbs[i]?.querySelector('img');
    if (hit && pic && !pic.src) pic.src = hit.thumb;
  }

  function build() {
    GROUPS.forEach((label, level) => {
      const inGroup = VIEWPOINTS.map((vp, i) => [vp, i]).filter(([vp]) => vp.level === level);
      if (!inGroup.length) return;
      const section = document.createElement('section');
      const h = document.createElement('h3');
      h.textContent = label;
      const row = document.createElement('div');
      row.className = 'gallery-row';
      for (const [vp, i] of inGroup) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'thumb';
        b.setAttribute('aria-label', `Open picture: ${viewName(vp)}`);
        const frame = document.createElement('span');
        frame.className = 'shot';
        const pic = document.createElement('img');
        pic.alt = '';
        pic.decoding = 'async';
        frame.append(pic);
        const name = document.createElement('span');
        name.className = 'name';
        name.textContent = viewName(vp);
        b.append(frame, name);
        b.addEventListener('click', () => show(i));
        thumbs[i] = b;
        row.append(b);
      }
      section.append(h, row);
      grid.append(section);
    });
  }

  async function ensureRenders(mine) {
    const todo = VIEWPOINTS.map((v, i) => [v, i]).filter(([v]) => !cache.has(v.id));
    let n = 0;
    for (const [vp, i] of todo) {
      if (mine !== run) return;
      status.textContent = `Rendering ${++n} of ${todo.length}…`;
      await new Promise((r) => requestAnimationFrame(r));
      if (mine !== run) return;
      cache.set(vp.id, await keep(app.capture(vp.id)));
      fill(i);
      if (mode === 'lightbox' && i === index) showImage();
    }
    status.textContent = `${VIEWPOINTS.length} renders`;
  }

  // the rest of the page is out of reach while the dialog is open
  function setBackgroundInert(on) {
    for (const el of document.body.children) {
      if (el !== dlg && el.tagName !== 'SCRIPT' && el.id !== 'sr-status') el.inert = on;
    }
  }

  async function open(from) {
    if (mode !== 'closed') return;
    opener = from ?? document.activeElement;
    mode = 'gallery';
    dlg.hidden = false;
    setBackgroundInert(true);
    $('#lb-view').hidden = true;
    $('#gallery-view').hidden = false;
    if (!thumbs.length) build();
    VIEWPOINTS.forEach((_, i) => fill(i));
    $('#gallery-close').focus();
    await ensureRenders(++run);
  }

  function showImage() {
    const vp = VIEWPOINTS[index];
    const full = cache.get(vp.id)?.full;
    img.classList.add('loading');
    if (full) img.src = full; // a picture still rendering appears when it is ready
    else img.removeAttribute('src');
    img.alt = `${viewName(vp)}, rendered from the villa model`;
    if (full) img.decode().catch(() => {}).then(() => img.classList.remove('loading'));
  }

  function show(i, focus = true) {
    index = (i + VIEWPOINTS.length) % VIEWPOINTS.length;
    const vp = VIEWPOINTS[index];
    mode = 'lightbox';
    $('#gallery-view').hidden = true;
    $('#lb-view').hidden = false;
    showImage();
    const name = document.createElement('strong');
    name.textContent = viewName(vp);
    const text = document.createElement('span');
    text.textContent = [GROUPS[vp.level], captionFor(vp)].filter(Boolean).join('. ');
    caption.replaceChildren(name, text);
    counter.textContent = `${index + 1} / ${VIEWPOINTS.length}`;
    setZoom(false);
    if (focus) $('#lb-next').focus({ preventScroll: true });
  }

  function close() {
    if (mode === 'closed') return;
    run++; // stop rendering: the frames belong to the walk again
    dlg.hidden = true;
    mode = 'closed';
    setBackgroundInert(false);
    opener?.focus?.({ preventScroll: true });
  }

  function back() {
    if (mode === 'lightbox') {
      mode = 'gallery';
      setZoom(false);
      $('#lb-view').hidden = true;
      $('#gallery-view').hidden = false;
      thumbs[index]?.focus(); // back to the picture that was open
    } else {
      close();
    }
  }

  const step = (d) => show(index + d, false);
  $('#lb-prev').addEventListener('click', () => step(-1));
  $('#lb-next').addEventListener('click', () => step(1));
  $('#lb-zoom').addEventListener('click', () => setZoom(!zoomed));
  img.addEventListener('click', () => setZoom(!zoomed));
  $('#lb-back').addEventListener('click', back);
  $('#lb-close').addEventListener('click', close);
  $('#gallery-close').addEventListener('click', close);
  dlg.addEventListener('keydown', (e) => {
    if (dlg.hidden) return;
    if (e.key === 'Escape') {
      e.stopPropagation(); // one level back; the page's Escape would close the whole gallery
      back();
    }
    if (mode === 'lightbox' && e.key === 'ArrowLeft') step(-1);
    if (mode === 'lightbox' && e.key === 'ArrowRight') step(1);
  });

  let from = null;
  stage.addEventListener('pointerdown', (e) => { from = e.pointerType === 'mouse' || zoomed ? null : { x: e.clientX, y: e.clientY }; });
  stage.addEventListener('pointerup', (e) => {
    if (!from) return;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    from = null;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
  });

  return { open, close, get isOpen() { return !dlg.hidden; } };
}
