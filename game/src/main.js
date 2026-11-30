// Boot and the one loop: input is read every frame, the world advances in fixed
// 1/60 s steps (several in a slow frame, none in a fast one), and the renderer
// paints what is there. The game moves between four screens: title, play, paused
// and game over.
//
// ?seed=N fixes the island. ?shot=day|night|craft|dawn (with &seed=N) stages
// that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.

import { BEST_KEY, STEP, THEME } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_HIT, EVENT_OVER } from './world.js';
import {
  ACTION_BUILD_MENU, ACTION_CONFIRM, ACTION_COOK, ACTION_EAT,
  ACTION_PAUSE, ACTION_REFUEL, ACTION_SLEEP, createInput,
} from './input.js';
import { unlockAudio } from './audio.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const BUILD_KEYS = ['fire', 'trap', 'shelter', 'torch'];

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best run then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.ui, world, scene.best);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  const ui = { buildMenu: false, buildCards: [] };
  let screen = SCREEN_TITLE;
  let best = readBest();
  let pendingBuild = null;
  let accumulator = 0;
  let last = performance.now();

  // Screen readers (and anyone watching the page's text) hear the screen changes and each hit.
  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    world.reset();
    accumulator = 0;
    pendingBuild = null;
    ui.buildMenu = false;
    screen = SCREEN_PLAY;
    announce(`Playing. Day 1. Gather ${THEME.woodName.toLowerCase()} and build a ${THEME.fireName.toLowerCase()} before night.`);
  }

  function endGame() {
    screen = SCREEN_OVER;
    if (world.state.day > best) {
      best = world.state.day;
      saveBest(best);
    }
    announce(`The night took you. You survived ${world.state.day} days. Score ${world.state.score}.`);
  }

  /** The best food in the pack: a cooked meal first, then fish, berries, meat. */
  function bestFood() {
    const inv = world.state.inv;
    if (inv.cooked > 0) return 'cooked';
    if (inv.fish > 0) return 'fish';
    if (inv.berry > 0) return 'berry';
    if (inv.meat > 0) return 'meat';
    return null;
  }

  function bestRawFood() {
    const inv = world.state.inv;
    if (inv.berry > 0) return 'berry';
    if (inv.fish > 0) return 'fish';
    if (inv.meat > 0) return 'meat';
    return null;
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_CONFIRM && (screen === SCREEN_TITLE || screen === SCREEN_OVER)) {
      unlockAudio();
      startGame();
      return;
    }
    if (screen !== SCREEN_PLAY) return;
    if (actions & ACTION_PAUSE) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
      return;
    }
    if (actions & ACTION_BUILD_MENU) {
      ui.buildMenu = !ui.buildMenu;
      pendingBuild = null;
      return;
    }
    if (actions & ACTION_EAT) {
      const food = bestFood();
      if (food) world.step(STEP, { mx: 0, my: 0, sprint: false, attack: false, tx: 0, ty: 0, eatKind: food });
      return;
    }
    if (actions & ACTION_COOK) {
      const raw = bestRawFood();
      if (raw) world.step(STEP, { mx: 0, my: 0, sprint: false, attack: false, tx: 0, ty: 0, cookKind: raw });
      return;
    }
    if (actions & ACTION_SLEEP) {
      world.step(STEP, { mx: 0, my: 0, sprint: false, attack: false, tx: 0, ty: 0, sleep: true });
      return;
    }
    if (actions & ACTION_REFUEL) {
      world.step(STEP, { mx: 0, my: 0, sprint: false, attack: false, tx: 0, ty: 0, refuel: true });
    }
  }

  function handleMouse() {
    const slot = input.takeSlot();
    if (slot >= 0 && slot < BUILD_KEYS.length && ui.buildMenu) {
      pendingBuild = BUILD_KEYS[slot];
      return;
    }
    if (slot >= 0 && slot < 7) world.state.player.selected = slot;
    if (!input.takeClick()) return;
    const mouse = input.mouse();
    const cam = renderer.cameraFor(world.state);
    const wx = mouse.x + cam.x;
    const wy = mouse.y + cam.y;
    if (ui.buildMenu) {
      for (const card of ui.buildCards) {
        if (mouse.x >= card.x && mouse.x <= card.x + card.w && mouse.y >= card.y && mouse.y <= card.y + card.h) {
          pendingBuild = card.kind;
          return;
        }
      }
      if (pendingBuild) {
        const built = world.build(pendingBuild, wx, wy);
        if (built) {
          pendingBuild = null;
          ui.buildMenu = false;
        }
        return;
      }
    }
    // A click on the world swings the axe toward it (or fishes, at the pond).
    world.step(STEP, { mx: 0, my: 0, sprint: false, attack: true, tx: wx, ty: wy });
  }

  function step() {
    if (screen === SCREEN_TITLE) {
      world.step(STEP, { mx: 0, my: 0, sprint: false, attack: false, tx: 0, ty: 0 });
      return;
    }
    const move = input.move();
    const mouse = input.mouse();
    const cam = renderer.cameraFor(world.state);
    const events = world.step(STEP, {
      mx: move.x, my: move.y, sprint: input.sprint(),
      attack: input.mouseHeld(), tx: mouse.x + cam.x, ty: mouse.y + cam.y,
    });
    if (events & EVENT_OVER) endGame();
    else if (events & EVENT_HIT) announce(world.state.player.hp <= 20 ? 'Hit! Your health is low — get to the fire!' : 'A wolf bit you!');
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    if (screen === SCREEN_PLAY) handleMouse();
    renderer.draw(world.state, screen, ui, world, best);
  }

  // Leaving the tab pauses a running game rather than letting wolves hunt unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce(`${THEME.name}. Press Space or click to start.`);
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
