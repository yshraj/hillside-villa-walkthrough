// Dock, panels, floor plans and help. Each control is a native button with a label.
// Plans (plan-view.js): floors and rooms only change the drawing; "Walk here" moves the camera.
import { VIEWPOINTS } from '../data/viewpoints.js';
import { FINISHES } from '../scene/finishes.js';
import { initGallery } from './gallery.js';
import { createPlanView } from './plan-view.js';
import { viewName } from './names.js';

const LEVEL_GROUPS = [
  { level: 0, label: 'Outside' },
  { level: 1, label: 'Ground floor' },
  { level: 2, label: 'First floor' },
  { level: 3, label: 'Roof terrace' },
];

// below this the plan is a full-screen sheet (the same query as ui.css)
const SHEET_QUERY = '(max-width: 899px), (max-height: 559px)';

export function initUI(app) {
  const $ = (sel) => document.querySelector(sel);
  const dock = $('#dock');
  const panel = $('#panel');
  const title = $('#panel-title');
  const body = $('#panel-body');
  const viewTitle = $('#vp-title');
  const srStatus = $('#sr-status');
  const gallery = initGallery(app);
  let openName = null;
  let opener = null;
  let planView = null;
  const sheetQuery = window.matchMedia(SHEET_QUERY);

  function setPressed(name) {
    for (const b of dock.querySelectorAll('button[data-act][aria-expanded]')) {
      b.setAttribute('aria-expanded', String(b.dataset.act === name));
    }
  }

  // The full-screen sheet is modal: what it covers cannot be focused or tapped. The side panel is not: walking goes on.
  function applyModality() {
    const sheet = openName === 'plans' && sheetQuery.matches;
    for (const el of [dock, $('#view'), $('#interact-prompt')]) el.inert = sheet;
    if (sheet) {
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-modal', 'true');
    } else {
      panel.removeAttribute('role');
      panel.removeAttribute('aria-modal');
    }
  }
  sheetQuery.addEventListener('change', applyModality);

  function openPanel(name, label, render) {
    planView?.destroy();
    planView = null;
    openName = name;
    opener = dock.querySelector(`button[data-act=${name}]`);
    title.textContent = label;
    body.replaceChildren();
    body.scrollTop = 0;
    render(body);
    panel.dataset.view = name;
    panel.hidden = false;
    planView?.mounted();
    document.body.classList.toggle('side-panel', name === 'plans');
    setPressed(name);
    applyModality();
    panel.focus({ preventScroll: true });
  }

  function closePanel() {
    if (!openName) return;
    const hadFocus = panel.contains(document.activeElement);
    openName = null;
    panel.hidden = true;
    document.body.classList.remove('side-panel');
    planView?.destroy();
    planView = null;
    setPressed(null);
    applyModality();
    if (hadFocus) opener?.focus({ preventScroll: true });
  }

  function setPanoramaLabel(on) {
    const b = dock.querySelector('[data-act=look360]');
    if (!b) return;
    b.textContent = on ? 'Back to walk' : '360°';
    b.setAttribute('aria-pressed', String(on));
  }

  function closeAll() {
    closePanel();
    gallery.close();
  }

  function walkToPanel(root) {
    for (const g of LEVEL_GROUPS) {
      const section = document.createElement('section');
      const h = document.createElement('h3');
      h.textContent = g.label;
      section.append(h);
      const list = document.createElement('div');
      list.className = 'vp-list';
      for (const vp of VIEWPOINTS.filter((v) => v.level === g.level)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = viewName(vp);
        b.addEventListener('click', () => {
          closePanel();
          app.goTo(vp.id);
        });
        list.append(b);
      }
      section.append(list);
      root.append(section);
    }
  }

  function stylesPanel(root) {
    const list = document.createElement('div');
    list.className = 'style-list';
    FINISHES.forEach((f, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'style-btn';
      b.setAttribute('aria-pressed', String(app.state.finish === i));
      const sw = document.createElement('span');
      sw.className = 'swatch';
      sw.style.background = `linear-gradient(90deg, ${f.wall} 0 33%, ${f.timber} 33% 66%, ${f.floor} 66%)`;
      const t = document.createElement('span');
      t.textContent = f.label;
      b.append(sw, t);
      b.addEventListener('click', () => {
        app.setFinish(i);
        for (const other of list.querySelectorAll('.style-btn')) other.setAttribute('aria-pressed', 'false');
        b.setAttribute('aria-pressed', 'true');
      });
      list.append(b);
    });
    root.append(list);
  }

  function plansPanel(root) {
    const level = app.walker.level; // open on the floor the visitor is standing on
    planView = createPlanView({
      floor: level === 3 ? 'roof' : level === 2 ? 'first' : 'ground',
      onWalk(id) {
        if (sheetQuery.matches) closePanel(); // the sheet covers the view; the side panel does not
        app.goTo(id);
      },
    });
    root.append(planView.element);
  }

  function helpPanel(root) {
    const dl = document.createElement('dl');
    dl.className = 'help';
    const rows = [
      ['W A S D', 'Walk forward, left, back, right'],
      ['Shift', 'Walk faster'],
      ['← →', 'Turn left and right'],
      ['Page Up / Page Down', 'Look up and down'],
      ['Drag', 'Look around'],
      ['Mouse wheel', 'Zoom (field of view)'],
      ['Walk to', 'Fly the camera to a viewpoint'],
      ['Floor plans', 'Choose a floor and a room; Walk here moves the camera'],
      ['Gallery', 'Pictures of the villa; arrow keys or swipe to move through them'],
      ['Day, Golden, Dusk, Night', 'Choose the lighting: each has its own sky, sun and lamps'],
      ['N', 'Cycle the lighting'],
      ['E / click / tap', 'Open or close the door in front of you'],
      ['M', 'Sound on or off (footsteps and ambience; off until you press it)'],
      ['H / F / G / R / ?', 'Hide controls / fullscreen / gallery / back to the street / this help'],
      ['1 – 4', 'Material finishes'],
      ['Q', 'Cycle quality: Auto → Low → Medium → High'],
      ['Esc', 'Close panels'],
    ];
    for (const [k, v] of rows) {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      dl.append(dt, dd);
    }
    const note = document.createElement('p');
    note.textContent = 'Walking uses collision with the house walls. Stairs are the only way between floors.';

    // Quality section
    const qualitySection = document.createElement('section');
    qualitySection.className = 'help-quality';
    const qualityHeader = document.createElement('h3');
    qualityHeader.textContent = 'Quality';
    qualitySection.append(qualityHeader);

    const qualityInfo = document.createElement('p');
    qualityInfo.id = 'quality-info';
    const currentTier = app.qualityManager?.tier || 'high';
    const isManual = app.qualityManager?.manualOverride;
    qualityInfo.textContent = `Current: ${currentTier.charAt(0).toUpperCase() + currentTier.slice(1)} (${isManual ? 'manual' : 'auto-detected'})`;
    qualitySection.append(qualityInfo);

    const qualityBtns = document.createElement('div');
    qualityBtns.className = 'quality-btns';
    const tiers = ['auto', 'low', 'medium', 'high'];
    const savedQuality = localStorage.getItem('villa-quality');
    const activeTier = savedQuality === null ? 'auto' : savedQuality;
    for (const t of tiers) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quality-btn';
      btn.textContent = t.charAt(0).toUpperCase() + t.slice(1);
      btn.dataset.quality = t;
      btn.setAttribute('aria-pressed', String(t === activeTier));
      btn.addEventListener('click', () => {
        if (t === 'auto') {
          localStorage.removeItem('villa-quality');
          // Re-detect and apply automatic tier
          const detection = app.qualityManager.detectAndApply(app.renderer.getContext());
          app.setQuality(detection.tier);
          qualityInfo.textContent = `Current: ${detection.tier.charAt(0).toUpperCase() + detection.tier.slice(1)} (auto-detected)`;
        } else {
          localStorage.setItem('villa-quality', t);
          app.setQuality(t);
          qualityInfo.textContent = `Current: ${t.charAt(0).toUpperCase() + t.slice(1)} (manual)`;
        }
        for (const other of qualityBtns.querySelectorAll('.quality-btn')) {
          other.setAttribute('aria-pressed', String(other.dataset.quality === (t === 'auto' ? 'auto' : t)));
        }
      });
      qualityBtns.append(btn);
    }
    qualitySection.append(qualityBtns);

    root.append(dl, note, qualitySection);
  }

  dock.addEventListener('click', (e) => {
    const lb = e.target.closest('button[data-light]');
    if (lb) {
      app.setLighting(lb.dataset.light);
      return;
    }
    const lv = e.target.closest('button[data-level]');
    if (lv) {
      closePanel();
      app.goTo(lv.dataset.level);
      return;
    }
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'home') {
      closePanel();
      app.goTo('street');
    } else if (act === 'walkto') {
      if (openName === 'walkto') closePanel();
      else openPanel('walkto', 'Walk to', walkToPanel);
    } else if (act === 'styles') {
      if (openName === 'styles') closePanel();
      else openPanel('styles', 'Styles', stylesPanel);
    } else if (act === 'plans') {
      if (openName === 'plans') closePanel();
      else openPanel('plans', 'Floor plans', plansPanel);
    } else if (act === 'gallery') {
      closePanel();
      gallery.open(b);
    } else if (act === 'inside') {
      app.walkInside();
    } else if (act === 'look360') {
      if (app.panorama.active) {
        app.closePanorama();
        setPanoramaLabel(false);
      } else if (app.openPanorama()) {
        setPanoramaLabel(true);
      }
    } else if (act === 'sound') {
      app.audio.toggle();
    } else if (act === 'hide') {
      document.body.classList.add('ui-hidden');
    } else if (act === 'fullscreen') {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen?.();
    } else if (act === 'help') {
      if (openName === 'help') closePanel();
      else openPanel('help', 'Help', helpPanel);
    }
  });

  // Keyboard shortcuts (the reference's set): N light, H hide controls, F fullscreen, G gallery, R street, ? help, 1-4 finishes, Q quality.
  const CYCLE = ['day', 'golden', 'dusk', 'night'];
  const QUALITY_CYCLE = ['auto', 'low', 'medium', 'high'];
  let currentQualityIndex = 0; // Start at auto
  // Initialize quality index from localStorage
  const savedQuality = localStorage.getItem('villa-quality');
  if (savedQuality && QUALITY_CYCLE.includes(savedQuality)) {
    currentQualityIndex = QUALITY_CYCLE.indexOf(savedQuality);
  }
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select')) return;
    const click = (sel) => dock.querySelector(sel)?.click();
    switch (e.key) {
      case 'n': case 'N': app.setLighting(CYCLE[(CYCLE.indexOf(app.lighting.mode) + 1) % CYCLE.length]); break;
      case 'h': case 'H':
        document.body.classList.toggle('ui-hidden');
        break;
      case 'f': case 'F': click('[data-act=fullscreen]'); break;
      case 'm': case 'M': click('[data-act=sound]'); break;
      case 'g': case 'G': click('[data-act=gallery]'); break;
      case 'r': case 'R': click('[data-act=home]'); break;
      case '?': click('[data-act=help]'); break;
      case '1': case '2': case '3': case '4': app.setFinish(Number(e.key) - 1); break;
      case 'q': case 'Q': {
        currentQualityIndex = (currentQualityIndex + 1) % QUALITY_CYCLE.length;
        const tier = QUALITY_CYCLE[currentQualityIndex];
        if (tier === 'auto') {
          localStorage.removeItem('villa-quality');
          const detection = app.qualityManager.detectAndApply(app.renderer.getContext());
          app.setQuality(detection.tier);
          showQualityFeedback(`Quality: Auto (${detection.tier})`);
        } else {
          localStorage.setItem('villa-quality', tier);
          app.setQuality(tier);
          showQualityFeedback(`Quality: ${tier.charAt(0).toUpperCase() + tier.slice(1)}`);
        }
        break;
      }
      default: return;
    }
  });

  // Show brief visual feedback when quality changes via keyboard
  function showQualityFeedback(message) {
    let feedback = document.getElementById('quality-feedback');
    if (!feedback) {
      feedback = document.createElement('div');
      feedback.id = 'quality-feedback';
      feedback.style.cssText = `
        position: fixed;
        bottom: 60px;
        left: 50%;
        transform: translateX(-50%);
        padding: 8px 16px;
        background: rgba(0, 0, 0, 0.75);
        color: white;
        font-family: system-ui, sans-serif;
        font-size: 14px;
        border-radius: 4px;
        z-index: 10000;
        pointer-events: none;
        transition: opacity 0.3s;
      `;
      document.body.appendChild(feedback);
    }
    feedback.textContent = message;
    feedback.style.opacity = '1';
    clearTimeout(feedback._timer);
    feedback._timer = setTimeout(() => { feedback.style.opacity = '0'; }, 1500);
  }

  app.audio.onChange = (on) => {
    const b = dock.querySelector('[data-act=sound]');
    if (!b) return;
    b.setAttribute('aria-pressed', String(on));
  };

  $('#panel-close').addEventListener('click', closePanel);
  $('#show-ui').addEventListener('click', () => document.body.classList.remove('ui-hidden'));

  return {
    closeAll,
    closeGallery: () => gallery.close(),
    get galleryOpen() { return gallery.isOpen; },
    // true while the gallery or a full-screen sheet hides the 3D view
    get covered() { return gallery.isOpen || (openName === 'plans' && sheetQuery.matches); },
    setPanoramaLabel,
    onView(vp) {
      // Phase 6: the roof terrace and deck are reached by the terrace stair from the rear balcony (no longer view-only).
      viewTitle.textContent = vp ? viewName(vp) : '';
      if (vp) srStatus.textContent = `Arrived: ${viewName(vp)}.`;
    },
    onWalk(vp) {
      viewTitle.textContent = vp ? `Walking to ${viewName(vp)}…` : '';
      // the camera moves on its own for up to half a minute: say how to stop it (WCAG 2.2.2)
      if (vp) srStatus.textContent = `Walking to ${viewName(vp)}. To skip, tap the view or press Escape or a movement key.`;
    },
    setLightingLabel(mode) {
      for (const b of dock.querySelectorAll('button[data-light]')) b.setAttribute('aria-pressed', String(b.dataset.light === mode));
    },
  };
}
