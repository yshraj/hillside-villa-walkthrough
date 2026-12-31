// Keyboard, pointer, touch and wheel input. Input records intent only; the main loop applies it.
// Keys: W/S forward/back, A/D strafe, Shift run, ArrowLeft/ArrowRight turn, PageUp/PageDown pitch.
// Mouse: drag to look, wheel to zoom (FOV). Touch: a touch that starts on the left 42% of the screen is a movement stick
// (analog, with a dead zone and a visible stick); a touch on the right looks around. Two fingers pinch to zoom.
const MOVE_KEYS = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'ShiftLeft', 'ShiftRight', 'Space']);
const STICK_RADIUS = 56;   // px for full deflection
const STICK_DEAD = 0.12;

export class Input {
  constructor(canvas, onEscape) {
    this.keys = new Set();
    this.drag = null;       // { id, x, y } last pointer position while dragging (look)
    this.dragDx = 0;
    this.dragDy = 0;
    this.wheel = 0;
    this.canvas = canvas;
    this.blocked = null;    // optional () => boolean, set by the app: true while a modal owns the keyboard
    this.stick = null;      // { id, x0, y0, x, y }
    this.pinch = null;      // { a, b, dist }
    this.touches = new Map();
    this.stickEl = document.getElementById('stick');
    this.knobEl = document.getElementById('stick-knob');

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && onEscape) onEscape();
      if (isTyping(e.target)) return;
      // Cmd and Ctrl combinations are the browser's (save, bookmark, close), not steps.
      if (e.metaKey || e.ctrlKey) return;
      if (this.blocked?.()) return;   // a modal is open: walking keys are not captured (Space must still press buttons)
      if (isControlKey(e)) return;
      if (MOVE_KEYS.has(e.code)) {
        e.preventDefault();
        this.keys.add(e.code);
      }
    });
    window.addEventListener('keyup', (e) => {
      // macOS sends no keyup for keys released while Cmd is down: after Cmd, forget what was held, or it walks on by itself
      if (e.code === 'MetaLeft' || e.code === 'MetaRight') this.keys.clear();
      else this.keys.delete(e.code);
    });
    window.addEventListener('contextmenu', () => this.keys.clear());   // the menu swallows the keyup too
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.endAll();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.keys.clear();
        this.endAll();
      }
    });

    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      if (e.pointerType === 'touch') {
        this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.touches.size === 2) {
          // second finger: pinch (cancels the look drag, keeps the stick)
          const pts = [...this.touches.entries()].filter(([id]) => !this.stick || id !== this.stick.id);
          if (pts.length === 2) this.pinch = { a: pts[0][0], b: pts[1][0], dist: Math.hypot(pts[0][1].x - pts[1][1].x, pts[0][1].y - pts[1][1].y) };
        }
        if (e.clientX < window.innerWidth * 0.42 && !this.stick) {
          this.stick = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
          this.showStick(true);
          return;
        }
      }
      if (!this.drag) this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.stick && e.pointerId === this.stick.id) {
        this.stick.x = e.clientX;
        this.stick.y = e.clientY;
        this.drawStick();
        return;
      }
      if (this.pinch && (e.pointerId === this.pinch.a || e.pointerId === this.pinch.b)) {
        const A = this.touches.get(this.pinch.a);
        const B = this.touches.get(this.pinch.b);
        if (A && B) {
          const d = Math.hypot(A.x - B.x, A.y - B.y);
          if (this.pinch.dist > 0) this.wheel += (this.pinch.dist - d) * 2.2;   // spreading fingers zooms in (negative wheel)
          this.pinch.dist = d;
        }
        return;
      }
      if (!this.drag || e.pointerId !== this.drag.id) return;
      this.dragDx += e.clientX - this.drag.x;
      this.dragDy += e.clientY - this.drag.y;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    const end = (e) => {
      this.touches.delete(e.pointerId);
      if (this.stick && e.pointerId === this.stick.id) {
        this.stick = null;
        this.showStick(false);
      }
      if (this.drag && e.pointerId === this.drag.id) this.drag = null;
      if (this.pinch && (e.pointerId === this.pinch.a || e.pointerId === this.pinch.b)) this.pinch = null;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('lostpointercapture', end);
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.wheel += e.deltaY;
    }, { passive: false });
  }

  endAll() {
    this.drag = null;
    this.stick = null;
    this.pinch = null;
    this.touches.clear();
    this.showStick(false);
  }

  showStick(on) {
    if (!this.stickEl) return;
    this.stickEl.hidden = !on;
    if (on) this.drawStick();
  }

  drawStick() {
    if (!this.stickEl || !this.stick) return;
    const s = this.stick;
    const dx = Math.max(-STICK_RADIUS, Math.min(STICK_RADIUS, s.x - s.x0));
    const dy = Math.max(-STICK_RADIUS, Math.min(STICK_RADIUS, s.y - s.y0));
    this.stickEl.style.left = `${s.x0}px`;
    this.stickEl.style.top = `${s.y0}px`;
    this.knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  // Movement intent for this frame: forward, strafe (analog -1..1), turn and pitch rate (-1..1), run.
  intent() {
    const k = this.keys;
    let fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let strafe = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    const turn = (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0);
    const pitch = (k.has('PageUp') ? 1 : 0) - (k.has('PageDown') ? 1 : 0);
    let run = k.has('ShiftLeft') || k.has('ShiftRight');
    if (this.stick) {
      const dx = (this.stick.x - this.stick.x0) / STICK_RADIUS;
      const dy = (this.stick.y - this.stick.y0) / STICK_RADIUS;
      const m = Math.min(1, Math.hypot(dx, dy));
      if (m > STICK_DEAD) {
        const scale = (m - STICK_DEAD) / (1 - STICK_DEAD) / m;
        fwd += -dy * scale;
        strafe += dx * scale;
        if (m > 0.97) run = true;
      }
    }
    const len = Math.hypot(fwd, strafe);
    if (len > 1) {
      fwd /= len;
      strafe /= len;
    }
    return { fwd, strafe, turn, pitch, run };
  }

  // Drag and wheel accumulated since the last call.
  consume() {
    const out = { dx: this.dragDx, dy: this.dragDy, wheel: this.wheel };
    this.dragDx = 0;
    this.dragDy = 0;
    this.wheel = 0;
    return out;
  }
}

// Space presses the focused button. Arrows and Page keys belong to a panel the visitor is working through by keyboard
// (:focus-visible), so it can scroll; after a mouse click they still steer. W A S D always walk.
function isControlKey(e) {
  const el = e.target;
  if (!el?.closest) return false;
  if (e.code === 'Space') return Boolean(el.closest('button'));
  return /^(Arrow|Page)/.test(e.code) && Boolean(el.closest('#panel, #lightbox')) && el.matches(':focus-visible');
}

function isTyping(el) {
  return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}
