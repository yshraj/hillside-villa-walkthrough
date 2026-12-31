// The floor-plan panel: floor selector, drawing, and information about the floor or the chosen room.
// Choosing a floor or a room never moves the camera; "Walk here" does. The drawing data is display-only (floor-plans.js).
import { FLOOR_PLANS, PLAN_VIEW } from '../data/floor-plans.js';
import { VIEWPOINT_BY_ID } from '../data/viewpoints.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const FLOORS = [
  { key: 'ground', label: 'Ground floor', note: 'Living, dining and kitchen run together along the terrace glazing, with a guest suite to the east.' },
  { key: 'first', label: 'First floor', note: 'Two bedrooms with their own baths and a family lounge, wrapped by a balcony.' },
  { key: 'roof', label: 'Roof terrace', note: 'An open terrace with a shaded lounge, reached by the outside stair from the first-floor balcony.' },
];
const [X0, Y0, X1, Y1] = PLAN_VIEW;
const W = X1 - X0;
const H = Y1 - Y0;
const SCALE_BAR = 5; // metres
// offsets in metres a label may move from its chosen spot to get clear of a wall or a neighbour
const NUDGES = [];
for (let dx = -1.2; dx <= 1.21; dx += 0.2) for (let dy = -1.8; dy <= 1.81; dy += 0.2) NUDGES.push([dx, dy]);
NUDGES.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

const svgEl = (tag, attrs = {}) => {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
};
const htmlEl = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
const sqm = (a) => `approx. ${Math.round(a)} m²`;
// plan y grows north; the screen's grows down
const rectAttrs = ([x0, y0, x1, y1]) => ({ x: x0, y: Y1 + Y0 - y1, width: x1 - x0, height: y1 - y0 });

function drawing(floor, onPick) {
  const svg = svgEl('svg', { viewBox: `${X0} ${Y0} ${W} ${H}`, class: 'plan', 'aria-hidden': 'true', focusable: 'false' });
  const flipped = svgEl('g', { transform: `matrix(1 0 0 -1 0 ${Y0 + Y1})` }); // plan coordinates inside
  const path = (d, cls, extra) => { if (d) flipped.append(svgEl('path', { d, class: cls, ...extra })); };
  const line = ([x0, y0, x1, y1], cls) => flipped.append(svgEl('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: cls }));

  path(floor.deck, 'pl-deck');
  // room areas: the highlight and the pointer target, under the walls
  const rooms = svgEl('g', { class: 'pl-rooms' });
  // largest first, so a room inside another (the pergola on the terrace) stays on top and can be picked
  for (const room of [...floor.rooms].sort((a, b) => (b.area ?? 0) - (a.area ?? 0))) {
    const g = svgEl('g', { class: 'pl-room', 'data-room': room.id });
    for (const [x0, y0, x1, y1] of room.rects) g.append(svgEl('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }));
    g.addEventListener('click', () => onPick(room.id));
    rooms.append(g);
  }
  flipped.append(rooms);

  for (const [x0, y0, x1, y1, kind = ''] of floor.furniture) {
    const soft = kind === 'soft';
    if (kind === 'round') flipped.append(svgEl('ellipse', { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, rx: (x1 - x0) / 2, ry: (y1 - y0) / 2, class: 'pl-furn' }));
    else flipped.append(svgEl('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, rx: 0.08, class: soft ? 'pl-soft' : 'pl-furn' }));
    if (kind.startsWith('bed')) {
      // the pillow line, at the head of the bed
      const x = kind === 'bed-e' ? x1 - 0.55 : x0 + 0.55;
      line([x, y0 + 0.08, x, y1 - 0.08], 'pl-furn');
    }
  }
  for (const stair of floor.stairs) {
    for (const r of stair.outline) flipped.append(svgEl('rect', { x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], class: 'pl-stair' }));
    for (const t of [...stair.treads, ...stair.spine]) line(t, 'pl-tread');
  }
  path(floor.rail, 'pl-rail');
  path(floor.glass, 'pl-glass');
  path(floor.walls, 'pl-wall', { 'fill-rule': 'evenodd' });
  path(floor.partitions, 'pl-wall');
  for (const d of floor.doors) {
    const [hx, hy] = d.hinge;
    const r = Math.hypot(d.open[0] - hx, d.open[1] - hy);
    const sweep = (d.open[0] - hx) * (d.closed[1] - hy) - (d.open[1] - hy) * (d.closed[0] - hx) > 0 ? 1 : 0;
    line([hx, hy, d.open[0], d.open[1]], 'pl-leaf');
    path(`M${d.open[0]} ${d.open[1]}A${r} ${r} 0 0 ${sweep} ${d.closed[0]} ${d.closed[1]}`, 'pl-swing');
  }
  svg.append(flipped);
  return svg;
}

export function createPlanView({ floor, onWalk }) {
  let current = floor;
  let selected = null;
  const root = htmlEl('div', 'plans');

  const tabs = htmlEl('div', 'floor-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Floor');
  const stage = htmlEl('div', 'plan-stage');
  stage.id = 'plan-stage';
  stage.setAttribute('role', 'tabpanel');
  const sheet = htmlEl('div', 'plan-sheet');
  const labels = htmlEl('div', 'plan-labels');
  labels.setAttribute('aria-hidden', 'true');
  const bar = htmlEl('div', 'plan-scale');
  bar.style.width = `${(SCALE_BAR / W) * 100}%`;
  bar.append(htmlEl('span', '', `${SCALE_BAR} m`));
  const info = htmlEl('div', 'plan-info');

  const tabButtons = FLOORS.map((f, i) => {
    const b = htmlEl('button', 'floor-tab', f.label);
    b.type = 'button';
    b.id = `floor-${f.key}`;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', 'plan-stage');
    b.addEventListener('click', () => show(f.key));
    b.addEventListener('keydown', (e) => {
      const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? FLOORS.length - 1 : null;
      if (to === null) return;
      e.preventDefault();
      e.stopPropagation(); // the arrows choose a floor here; they do not turn the camera
      const next = (to + FLOORS.length) % FLOORS.length;
      show(FLOORS[next].key);
      tabButtons[next].focus();
    });
    tabs.append(b);
    return b;
  });

  function select(id) {
    selected = id;
    for (const g of sheet.querySelectorAll('.pl-room')) g.classList.toggle('is-on', g.dataset.room === id);
    for (const l of labels.children) l.classList.toggle('is-on', l.dataset.room === id);
    renderInfo();
  }

  function show(key) {
    current = key;
    selected = null;
    const floor = FLOOR_PLANS[key];
    const meta = FLOORS.find((f) => f.key === key);
    for (const [i, b] of tabButtons.entries()) {
      const on = FLOORS[i].key === key;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    }
    stage.setAttribute('aria-labelledby', `floor-${key}`);
    const svg = drawing(floor, (id) => select(id === selected ? null : id));
    labels.replaceChildren(...floor.rooms.map((r) => {
      const l = htmlEl('div', 'plan-label');
      l.dataset.room = r.id;
      l.append(htmlEl('span', 'plan-name', r.label), htmlEl('span', 'plan-area', r.area ? `${Math.round(r.area)} m²` : ''));
      l.style.left = `${((r.at[0] - X0) / W) * 100}%`;
      l.style.top = `${((Y1 - r.at[1]) / H) * 100}%`;
      return l;
    }));
    sheet.replaceChildren(svg, labels, bar);
    sheet.setAttribute('aria-label', `Plan of the ${meta.label.toLowerCase()}`);
    sheet.setAttribute('role', 'img');
    sheet.classList.remove('enter');
    void sheet.offsetWidth; // restart the short fade
    sheet.classList.add('enter');
    renderInfo();
    fitLabels();
  }

  // Labels are set in screen pixels, so each takes the longest form that fits its room and clears its neighbours.
  function fitLabels() {
    const perMetre = sheet.clientWidth / W;
    if (!perMetre) return;
    const placed = [];
    const floor = FLOOR_PLANS[current];
    const walls = [...sheet.querySelectorAll('.pl-wall')];
    const point = new DOMPoint();
    // does a box in sheet pixels touch any wall? (sampled finely enough to catch a 10 cm partition)
    const onWall = ([x0, y0, x1, y1]) => {
      for (let i = 0, nx = Math.ceil((x1 - x0) / 1.5); i <= nx; i++) {
        for (let j = 0, ny = Math.ceil((y1 - y0) / 2); j <= ny; j++) {
          point.x = X0 + (x0 + ((x1 - x0) * i) / nx) / perMetre;
          point.y = Y1 - (y0 + ((y1 - y0) * j) / ny) / perMetre;
          if (walls.some((w) => w.isPointInFill(point))) return true;
        }
      }
      return false;
    };
    // small rooms first: they have the fewest places to go
    const order = floor.rooms.map((r, i) => [r, labels.children[i]]).sort((a, b) => a[0].area - b[0].area);
    for (const [room, l] of order) {
      const [name, area] = l.children;
      const own = room.rects.find((r) => room.at[0] >= r[0] && room.at[0] <= r[2] && room.at[1] >= r[1] && room.at[1] <= r[3]) ?? room.rects[0];
      const left = (own[0] - X0) * perMetre;
      const right = (own[2] - X0) * perMetre;
      const top = (Y1 - own[3]) * perMetre;
      const bottom = (Y1 - own[1]) * perMetre;
      l.hidden = false;
      let fitted = false;
      for (const [text, withArea] of [[room.label, true], [room.label, false], [room.short, true], [room.short, false]]) {
        name.textContent = text;
        area.hidden = !withArea || !room.area;
        const w = l.offsetWidth;
        const h = l.offsetHeight;
        if (w > right - left + 3) continue; // a short name may touch the walls of a very small room
        // the chosen spot first, then nearby spots in the same room, nearest first
        for (const [dx, dy] of NUDGES) {
          const wanted = ((room.at[0] + dx - X0) / W) * sheet.clientWidth;
          const cx = w > right - left - 2 ? (left + right) / 2 : Math.min(Math.max(wanted, left + w / 2 + 1), right - w / 2 - 1);
          const cy = Math.min(Math.max((Y1 - room.at[1] - dy) * perMetre, top + h / 2), bottom - h / 2);
          const box = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
          if (placed.some((p) => box[0] < p[2] && box[2] > p[0] && box[1] < p[3] && box[3] > p[1])) continue;
          if (onWall([box[0] - 1, box[1] - 1, box[2] + 1, box[3] + 1])) continue; // a pixel of air
          l.style.left = `${cx}px`;
          l.style.top = `${cy}px`;
          placed.push(box);
          fitted = true;
          break;
        }
        if (fitted) break;
      }
      l.hidden = !fitted; // the room is still in the list below, and names itself there when chosen
    }
  }

  function renderInfo() {
    const floor = FLOOR_PLANS[current];
    const meta = FLOORS.find((f) => f.key === current);
    const room = floor.rooms.find((r) => r.id === selected);
    info.replaceChildren();
    const head = htmlEl('div', 'info-head');
    if (room) {
      head.append(htmlEl('h3', '', room.name), htmlEl('p', 'info-meta', [room.tag, room.area ? sqm(room.area) : '', meta.label].filter(Boolean).join(' · ')));
      info.append(head, htmlEl('p', 'info-note', room.note));
      const actions = htmlEl('div', 'info-actions');
      const vp = room.view && VIEWPOINT_BY_ID[room.view];
      if (vp) {
        const go = htmlEl('button', 'primary plan-walk', 'Walk here');
        go.type = 'button';
        go.addEventListener('click', () => onWalk(vp.id));
        actions.append(go);
      }
      const all = htmlEl('button', 'quiet plan-all', 'All rooms');
      all.type = 'button';
      all.addEventListener('click', () => {
        const was = selected;
        select(null);
        info.querySelector(`[data-room="${was}"]`)?.focus();
      });
      actions.append(all);
      info.append(actions);
      return;
    }
    const count = floor.rooms.length;
    head.append(htmlEl('h3', '', meta.label), htmlEl('p', 'info-meta', current === 'roof' ? sqm(152) : `${count} rooms and spaces`));
    info.append(head, htmlEl('p', 'info-note', meta.note));
    const list = htmlEl('ul', 'room-list');
    for (const r of floor.rooms) {
      const li = htmlEl('li');
      const b = htmlEl('button', 'plan-room');
      b.type = 'button';
      b.dataset.room = r.id;
      b.title = r.name;
      b.append(htmlEl('span', '', r.label), htmlEl('span', 'room-area', r.area ? `${Math.round(r.area)} m²` : ''));
      b.addEventListener('click', () => {
        select(r.id);
        (info.querySelector('.plan-walk') ?? info.querySelector('.plan-all'))?.focus({ preventScroll: true });
      });
      b.addEventListener('pointerenter', () => sheet.querySelector(`.pl-room[data-room="${r.id}"]`)?.classList.add('is-hover'));
      b.addEventListener('pointerleave', () => sheet.querySelector(`.pl-room[data-room="${r.id}"]`)?.classList.remove('is-hover'));
      li.append(b);
      list.append(li);
    }
    info.append(list, htmlEl('p', 'info-foot', current === 'roof' ? 'Areas are approximate; the terrace is measured inside its glass guard.' : 'Areas are approximate, from the design plan.'));
  }

  stage.append(sheet);
  root.append(tabs, stage, info);
  const observer = new ResizeObserver(() => fitLabels());
  return {
    element: root,
    mounted() {
      show(current);
      observer.observe(sheet);
      document.fonts?.ready.then(fitLabels);
    },
    destroy() { observer.disconnect(); },
  };
}
