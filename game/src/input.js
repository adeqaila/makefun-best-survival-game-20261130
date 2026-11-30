// Keyboard and pointer input. Held keys give a movement vector; one-shot presses
// (start, pause, eat, cook, build menu) are queued as bit flags and taken once by
// the loop, so a press between two frames is never lost and never counted twice.
// The mouse aims the axe and places buildings; a click is an attack.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_EAT = 4;
export const ACTION_COOK = 8;
export const ACTION_BUILD_MENU = 16;
export const ACTION_SLEEP = 32;
export const ACTION_REFUEL = 64;

const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const EAT = new Set(['KeyF']);
const COOK = new Set(['KeyC']);
const BUILD_MENU = new Set(['KeyB']);
const SLEEP = new Set(['KeyE']);
const REFUEL = new Set(['KeyR']);
const SPRINT = new Set(['ShiftLeft', 'ShiftRight']);

export function createInput(canvas) {
  let up = false;
  let down = false;
  let left = false;
  let right = false;
  let sprint = false;
  let actions = 0;
  let mouseX = 0;
  let mouseY = 0;
  let mouseDown = false;
  let mouseClicked = false;
  let slot = -1;

  window.addEventListener('keydown', (event) => {
    if (UP.has(event.code)) up = true;
    else if (DOWN.has(event.code)) down = true;
    else if (LEFT.has(event.code)) left = true;
    else if (RIGHT.has(event.code)) right = true;
    else if (SPRINT.has(event.code)) sprint = true;
    else if (CONFIRM.has(event.code)) { if (!event.repeat) actions |= ACTION_CONFIRM; }
    else if (PAUSE.has(event.code)) { if (!event.repeat) actions |= ACTION_PAUSE; }
    else if (EAT.has(event.code)) { if (!event.repeat) actions |= ACTION_EAT; }
    else if (COOK.has(event.code)) { if (!event.repeat) actions |= ACTION_COOK; }
    else if (BUILD_MENU.has(event.code)) { if (!event.repeat) actions |= ACTION_BUILD_MENU; }
    else if (SLEEP.has(event.code)) { if (!event.repeat) actions |= ACTION_SLEEP; }
    else if (REFUEL.has(event.code)) { if (!event.repeat) actions |= ACTION_REFUEL; }
    else if (/^Digit[1-6]$/.test(event.code)) slot = Number(event.code.slice(5)) - 1;
    else return;
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    if (UP.has(event.code)) up = false;
    else if (DOWN.has(event.code)) down = false;
    else if (LEFT.has(event.code)) left = false;
    else if (RIGHT.has(event.code)) right = false;
    else if (SPRINT.has(event.code)) sprint = false;
  });
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => {
    up = down = left = right = sprint = mouseDown = false;
  });
  canvas.addEventListener('pointermove', (event) => {
    const rect = canvas.getBoundingClientRect();
    mouseX = ((event.clientX - rect.left) / rect.width) * 1280;
    mouseY = ((event.clientY - rect.top) / rect.height) * 720;
  });
  canvas.addEventListener('pointerdown', (event) => {
    const rect = canvas.getBoundingClientRect();
    mouseX = ((event.clientX - rect.left) / rect.width) * 1280;
    mouseY = ((event.clientY - rect.top) / rect.height) * 720;
    mouseDown = true;
    mouseClicked = true;
    if (event.button === 0) actions |= ACTION_CONFIRM;
  });
  window.addEventListener('pointerup', () => { mouseDown = false; });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  return {
    /** Movement vector, each component -1, 0 or 1, normalised by the caller. */
    move() {
      return { x: (right ? 1 : 0) - (left ? 1 : 0), y: (down ? 1 : 0) - (up ? 1 : 0) };
    },
    sprint() { return sprint; },
    /** Mouse position in the 1280x720 logical view. */
    mouse() { return { x: mouseX, y: mouseY }; },
    mouseHeld() { return mouseDown; },
    /** True once after each click; the loop takes it. */
    takeClick() {
      const clicked = mouseClicked;
      mouseClicked = false;
      return clicked;
    },
    /** Hotbar slot pressed since the last call, or -1. */
    takeSlot() {
      const taken = slot;
      slot = -1;
      return taken;
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
  };
}
