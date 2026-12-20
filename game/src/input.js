// Keyboard and pointer controls. Arrows or WASD fly, Shift/Ctrl (or R/F, or
// the mouse wheel) work the throttle, holding the mouse down and dragging
// leans the stick. Everything is polled each frame — no event queue to drain.

export function createInput(canvas) {
  const keys = new Set();
  const state = {
    pitchIn: 0, rollIn: 0, throttleDelta: 0,
    pressed: new Set(),       // keys that went down since last poll (menus)
    pointer: { down: false, dx: 0, dy: 0, x: 0, y: 0, clicked: null },
    wheel: 0,
  };

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (!e.repeat) state.pressed.add(e.code);
    keys.add(e.code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  let dragStart = null;
  canvas.addEventListener('pointerdown', (e) => {
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 1280;
    const y = ((e.clientY - r.top) / r.height) * 720;
    state.pointer.down = true;
    state.pointer.x = x; state.pointer.y = y;
    state.pointer.clicked = { x, y };
    dragStart = { x, y };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!state.pointer.down || !dragStart) return;
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 1280;
    const y = ((e.clientY - r.top) / r.height) * 720;
    state.pointer.dx = (x - dragStart.x) / 160;
    state.pointer.dy = (y - dragStart.y) / 160;
    state.pointer.x = x; state.pointer.y = y;
  });
  const release = () => {
    state.pointer.down = false;
    state.pointer.dx = 0; state.pointer.dy = 0;
    dragStart = null;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    state.wheel += -Math.sign(e.deltaY) * 0.09;
  }, { passive: false });

  // Called once per frame: fold held keys + pointer lean into stick values.
  state.poll = () => {
    const has = (...codes) => codes.some((c) => keys.has(c));
    let roll = (has('ArrowRight', 'KeyD') ? 1 : 0) - (has('ArrowLeft', 'KeyA') ? 1 : 0);
    let pitch = (has('ArrowUp', 'KeyW') ? 1 : 0) - (has('ArrowDown', 'KeyS') ? 1 : 0);
    // Flight-stick convention can be flipped with I; default is arcade
    // (Up climbs), which is what the title screen promises.
    if (state.invertPitch) pitch = -pitch;
    if (state.pointer.down) {
      roll += clampUnit(state.pointer.dx);
      pitch += clampUnit(-state.pointer.dy);
    }
    state.rollIn = clampUnit(roll);
    state.pitchIn = clampUnit(pitch);
    let throttle = 0;
    if (has('ShiftLeft', 'ShiftRight', 'KeyR', 'Equal')) throttle += 0.55;
    if (has('ControlLeft', 'ControlRight', 'KeyF', 'Minus')) throttle -= 0.55;
    state.throttleDelta = throttle;
    if (state.wheel !== 0) {
      state.throttleDelta += state.wheel * 4;
      state.wheel = 0;
    }
    return state;
  };

  state.takePressed = () => {
    const p = new Set(state.pressed);
    state.pressed.clear();
    return p;
  };
  state.takeClick = () => {
    const c = state.pointer.clicked;
    state.pointer.clicked = null;
    return c;
  };
  state.invertPitch = false;
  return state;
}

const clampUnit = (v) => (v < -1 ? -1 : v > 1 ? 1 : v);
