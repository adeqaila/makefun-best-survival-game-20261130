// The screenshot scenes behind ?shot=day|night|craft|dawn. Each one plays the real
// rules forward from a fresh world, steered by a simple autopilot (walk to the
// nearest tree and chop it, pick berries, build a campfire, stand by the fire
// when night falls), so the frame is what a short game really looks like and the
// same seed always gives the same frame. Nothing here draws anything: the
// renderer paints the staged world exactly as it paints live play.

import { STEP } from './config.js';
import { SCREEN_PLAY } from './render.js';

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/** Step the world once with a movement toward (tx, ty), and an optional attack. */
function stepToward(world, tx, ty, attack) {
  const p = world.state.player;
  const dx = tx - p.x;
  const dy = ty - p.y;
  const len = Math.hypot(dx, dy) || 1;
  const input = { mx: dx / len, my: dy / len, sprint: false, attack: false, tx, ty };
  if (attack && dist(p.x, p.y, tx, ty) < 70) input.attack = true;
  world.step(STEP, input);
}

/** Walk to (tx, ty) and stay there, up to `seconds`. */
function walkTo(world, tx, ty, seconds) {
  const steps = Math.floor(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    const p = world.state.player;
    if (dist(p.x, p.y, tx, ty) < 12) return;
    stepToward(world, tx, ty, false);
    if (world.state.over) return;
  }
}

/** Chop or mine the nearest node of `kind` until the pack holds `target` of it (or `seconds` pass). */
function gatherFor(world, kind, target, seconds) {
  const key = kind === 'tree' ? 'wood' : kind === 'rock' ? 'stone' : kind === 'bush' ? 'berry' : kind === 'fiber' ? 'fiber' : 'berry';
  const steps = Math.floor(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    if (world.state.inv[key] >= target) return;
    let best = null;
    let bestDist = Infinity;
    for (const n of world.state.nodes) {
      if (n.kind !== kind || n.hp <= 0) continue;
      const d = dist(world.state.player.x, world.state.player.y, n.x, n.y);
      if (d < bestDist) { bestDist = d; best = n; }
    }
    if (!best) return;
    if (bestDist > 55) stepToward(world, best.x, best.y, false);
    else stepToward(world, best.x, best.y, true);
    if (world.state.over) return;
  }
}

/** Idle in place for `seconds` (the world keeps turning: hunger drains, night falls). */
function idle(world, seconds) {
  const steps = Math.floor(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    world.step(STEP, { mx: 0, my: 0, sprint: false, attack: false, tx: 0, ty: 0 });
    if (world.state.over) return;
  }
}

/** Idle until the phase is `phase` (or `maxSeconds` pass): night never comes on a clock. */
function waitUntil(world, phase, maxSeconds) {
  const steps = Math.floor(maxSeconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    if (world.phase() === phase || world.state.over) return;
    world.step(STEP, { mx: 0, my: 0, sprint: false, attack: false, tx: 0, ty: 0 });
  }
}

function nearestNode(world, kind) {
  let best = null;
  let bestDist = Infinity;
  for (const n of world.state.nodes) {
    if (n.kind !== kind || n.hp <= 0) continue;
    const d = dist(world.state.player.x, world.state.player.y, n.x, n.y);
    if (d < bestDist) { bestDist = d; best = n; }
  }
  return best;
}

/** Gather the makings of a campfire, then build one beside the player, in a clear
 * spot (no tree in the way of the flame). */
function buildCampfire(world, extraWood) {
  gatherFor(world, 'tree', 8 + (extraWood ?? 0), 30);
  gatherFor(world, 'rock', 5, 25);
  gatherFor(world, 'bush', 3, 15);
  gatherFor(world, 'fiber', 2, 15);
  const p = world.state.player;
  // Try a few spots around the player; take the first with no node crowding it.
  const spots = [[46, 34], [-60, 40], [50, -50], [-50, -60], [80, 0]];
  let spot = spots[0];
  for (const [dx, dy] of spots) {
    const cx = p.x + dx;
    const cy = p.y + dy;
    let clear = true;
    for (const n of world.state.nodes) {
      if (n.hp > 0 && dist(cx, cy, n.x, n.y) < 55) { clear = false; break; }
    }
    if (clear) { spot = [dx, dy]; break; }
  }
  const fx = p.x + spot[0];
  const fy = p.y + spot[1];
  walkTo(world, p.x - 40, p.y - 20, 4);
  world.step(STEP, { mx: 0, my: 0, sprint: false, attack: false, tx: 0, ty: 0, buildKind: 'fire', buildX: fx, buildY: fy });
}

/** A wolf at the treeline, watching: the threat the cover needs on screen. Tries
 * the requested spot first, then its mirrors, and takes the first with no tree
 * or rock crowding it, so the wolf reads at a glance instead of hiding behind a canopy. */
function placeWolf(world, dx, dy, kind) {
  const p = world.state.player;
  const tries = [[dx, dy], [-dx, dy], [dx, -dy], [-dx, -dy], [dx * 0.6, dy * 0.6]];
  let spot = tries[0];
  for (const [ox, oy] of tries) {
    const cx = p.x + ox;
    const cy = p.y + oy;
    let clear = true;
    for (const n of world.state.nodes) {
      if (n.hp > 0 && dist(cx, cy, n.x, n.y) < 65) { clear = false; break; }
    }
    if (clear) { spot = [ox, oy]; break; }
  }
  world.state.creatures.push({
    kind: kind ?? 'wolf', x: p.x + spot[0], y: p.y + spot[1],
    hp: kind === 'alpha' ? 95 : 30, maxHp: kind === 'alpha' ? 95 : 30,
    state: 'stalk', biteCd: 0, hitT: 0, howlT: 0,
  });
}

/**
 * Set `world` to the named scene and return the screen to draw over it, the UI
 * state (whether the build menu is open) and the score to show.
 */
export function stageShot(name, world) {
  world.reset();
  if (name === 'night') {
    buildCampfire(world, 2);
    // A torch for the long night, then stand by the fire as dusk turns to night.
    const p = world.state.player;
    world.step(STEP, { mx: 0, my: 0, sprint: false, attack: false, tx: 0, ty: 0, buildKind: 'torch', buildX: p.x + 20, buildY: p.y });
    walkTo(world, p.x - 30, p.y + 10, 3);
    idle(world, 45); // dusk, then night: the wolves arrive on their own
    idle(world, 10); // let the pack close in and the firelight do its work
    return { screen: SCREEN_PLAY, ui: { buildMenu: false }, best: world.state.score };
  }
  if (name === 'craft') {
    gatherFor(world, 'tree', 4, 20);
    gatherFor(world, 'rock', 2, 15);
    // Mid-swing at the next tree, build menu open, golden late afternoon.
    const tree = nearestNode(world, 'tree');
    if (tree) {
      walkTo(world, tree.x - 40, tree.y + 10, 6);
      stepToward(world, tree.x, tree.y, true);
      stepToward(world, tree.x, tree.y, true);
    }
    idle(world, 12); // the sun drops toward dusk
    return { screen: SCREEN_PLAY, ui: { buildMenu: true }, best: world.state.score };
  }
  if (name === 'dawn') {
    buildCampfire(world, 3);
    // Timber for the shelter, then back to the fire to raise it beside the flame.
    gatherFor(world, 'tree', 11, 25);
    gatherFor(world, 'fiber', 5, 15);
    const fire = world.state.buildings.find((b) => b.kind === 'fire');
    if (fire) {
      walkTo(world, fire.x - 40, fire.y - 20, 5);
      world.step(STEP, { mx: 0, my: 0, sprint: false, attack: false, tx: 0, ty: 0, buildKind: 'shelter', buildX: fire.x - 80, buildY: fire.y + 70 });
      walkTo(world, fire.x - 60, fire.y + 50, 4);
    }
    idle(world, 10); // let the night settle in around the fire
    waitUntil(world, 'night', 60); // night falls; the fire holds the treeline
    // Sleep the night away in the shelter, then cook breakfast at dawn.
    world.step(STEP, { mx: 0, my: 0, sprint: false, attack: false, tx: 0, ty: 0, sleep: true });
    idle(world, 6);
    if (fire) walkTo(world, fire.x - 30, fire.y + 20, 3);
    world.step(STEP, { mx: 0, my: 0, sprint: false, attack: false, tx: 0, ty: 0, cookKind: 'berry' });
    placeWolf(world, -420, 160, 'wolf');
    const wolf = world.state.creatures[world.state.creatures.length - 1];
    wolf.state = 'flee';
    return { screen: SCREEN_PLAY, ui: { buildMenu: false }, best: world.state.score };
  }
  // 'day' (and any other name): the cover. A morning of honest work — timber and
  // stone gathered, a campfire built, berries in the pack — and one wolf watching
  // from the treeline while the sun is still high.
  buildCampfire(world);
  placeWolf(world, 380, -170, 'wolf');
  return { screen: SCREEN_PLAY, ui: { buildMenu: false }, best: world.state.score };
}
