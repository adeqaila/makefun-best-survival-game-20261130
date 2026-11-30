// The simulation: one world, one player, and everything that lives in it. The
// world is a fixed-size island (2400x1600) the camera moves over. It knows nothing
// about drawing or sound: it steps forward in fixed 1/60 s steps and reports what
// happened as event flags, so the renderer and the screenshot scenes both read the
// same truth. Every random choice comes from the seeded generator, so the same
// seed always grows the same island.

import { ALPHA, BUILD, FOOD, NODE, PLAYER, THEME, WOLF, WORLD } from './config.js';

export const EVENT_HIT = 1;
export const EVENT_OVER = 2;
export const EVENT_PICKUP = 4;
export const EVENT_BUILD = 8;
export const EVENT_SLEEP = 16;
export const EVENT_COOK = 32;

const DAWN_END = 15;
const DAY_END = 75;
const DUSK_END = 95;

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

export function createWorld(random) {
  const state = {
    day: 1,
    time: 35, // the world opens in late morning, sun high
    player: {
      x: WORLD.width / 2, y: WORLD.height / 2, hp: PLAYER.maxHp, hunger: PLAYER.maxHunger,
      face: -Math.PI / 2, moving: false, attackT: 0, attackCd: 0, hurtT: 0,
      torch: false, selected: 0, fishing: 0, dead: false,
    },
    inv: { wood: 0, stone: 0, berry: 0, fiber: 0, fish: 0, meat: 0, cooked: 0 },
    nodes: [],
    creatures: [],
    buildings: [],
    pond: { x: 0, y: 0, r: 130 },
    toasts: [],
    particles: [],
    score: 0,
    kills: 0,
    gathered: 0,
    built: 0,
    over: false,
    slept: false,
    nightSpawned: false,
    howled: false,
    elapsed: 0,
  };

  function toast(text) {
    const last = state.toasts[state.toasts.length - 1];
    if (last && last.text === text && last.t < 1.5) { last.t = 0; return; } // don't spam the same line
    state.toasts.push({ text, t: 0 });
    if (state.toasts.length > 4) state.toasts.shift();
  }

  function scatter(kind, count, minGap, nearPondOk) {
    const placed = [];
    let attempts = 0;
    while (placed.length < count && attempts < count * 40) {
      attempts += 1;
      const x = 90 + random() * (WORLD.width - 180);
      const y = 90 + random() * (WORLD.height - 180);
      if (!nearPondOk && dist(x, y, state.pond.x, state.pond.y) < state.pond.r + 70) continue;
      if (dist(x, y, WORLD.width / 2, WORLD.height / 2) < 150) continue; // the home clearing
      let ok = true;
      for (const other of placed) {
        if (dist(x, y, other.x, other.y) < minGap) { ok = false; break; }
      }
      if (!ok) continue;
      const node = { kind, x, y, hp: NODE[kind].hp, maxHp: NODE[kind].hp, sway: random() * Math.PI * 2, respawnT: 0 };
      placed.push(node);
      state.nodes.push(node);
    }
  }

  function generate() {
    state.pond.x = WORLD.width * 0.78;
    state.pond.y = WORLD.height * 0.26;
    scatter('tree', 95, 85, false);
    scatter('rock', 42, 110, false);
    scatter('bush', 38, 90, false);
    scatter('fiber', 44, 80, false);
    if (THEME.weatherKind === 'spores') scatter('shroom', 30, 90, false);
  }

  function reset() {
    state.day = 1;
    state.time = 35;
    state.player.x = WORLD.width / 2;
    state.player.y = WORLD.height / 2;
    state.player.hp = PLAYER.maxHp;
    state.player.hunger = PLAYER.maxHunger;
    state.player.face = -Math.PI / 2;
    state.player.moving = false;
    state.player.attackT = 0;
    state.player.attackCd = 0;
    state.player.hurtT = 0;
    state.player.torch = false;
    state.player.selected = 0;
    state.player.fishing = 0;
    state.player.dead = false;
    state.inv = { wood: 0, stone: 0, berry: 0, fiber: 0, fish: 0, meat: 0, cooked: 0 };
    state.nodes = [];
    state.creatures = [];
    state.buildings = [];
    state.toasts = [];
    state.particles = [];
    state.score = 0;
    state.kills = 0;
    state.gathered = 0;
    state.built = 0;
    state.over = false;
    state.slept = false;
    state.nightSpawned = false;
    state.howled = false;
    state.elapsed = 0;
    generate();
  }

  /** Dawn, day, dusk or night, from the clock. */
  function phase() {
    if (state.time < DAWN_END) return 'dawn';
    if (state.time < DAY_END) return 'day';
    if (state.time < DUSK_END) return 'dusk';
    return 'night';
  }

  /** 0 at dawn, 1 at noon, back to 0 at midnight: how high the sun or moon rides. */
  function daylight() {
    const t = state.time;
    if (t < DAWN_END) return 0.25 + (0.75 * t) / DAWN_END;
    if (t < DAY_END) return 1;
    if (t < DUSK_END) return 1 - (0.75 * (t - DAY_END)) / (DUSK_END - DAY_END);
    return 0.25 - (0.25 * (t - DUSK_END)) / (THEME.dayLength - DUSK_END);
  }

  function nearestFire(x, y) {
    let best = null;
    let bestDist = Infinity;
    for (const b of state.buildings) {
      if (b.kind !== 'fire' || b.fuel <= 0) continue;
      const d = dist(x, y, b.x, b.y);
      if (d < bestDist) { bestDist = d; best = b; }
    }
    return best === null ? null : { building: best, dist: bestDist };
  }

  /** True when the player is warm: near a lit fire, holding a torch, or inside a shelter. */
  function isWarm() {
    const fire = nearestFire(state.player.x, state.player.y);
    if (fire && fire.dist < BUILD.fire.warmth) return true;
    if (state.player.torch) return true;
    for (const b of state.buildings) {
      if (b.kind === 'shelter' && dist(state.player.x, state.player.y, b.x, b.y) < 90) return true;
    }
    return false;
  }

  function burst(x, y, color, count, speed) {
    for (let i = 0; i < count; i += 1) {
      const angle = random() * Math.PI * 2;
      const v = speed * (0.4 + random() * 0.8);
      state.particles.push({
        x, y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v - 30,
        t: 0, life: 0.4 + random() * 0.4, color, size: 2 + random() * 3,
      });
    }
    if (state.particles.length > 220) state.particles.splice(0, state.particles.length - 220);
  }

  function spawnWolves() {
    const count = Math.min(2 + state.day, 5);
    for (let i = 0; i < count; i += 1) {
      const angle = random() * Math.PI * 2;
      const r = 620 + random() * 260;
      state.creatures.push({
        kind: 'wolf', x: clamp(state.player.x + Math.cos(angle) * r, 60, WORLD.width - 60),
        y: clamp(state.player.y + Math.sin(angle) * r, 60, WORLD.height - 60),
        hp: WOLF.hp, maxHp: WOLF.hp, state: 'stalk', biteCd: 0, hitT: 0, howlT: random() * 2,
      });
    }
    if (THEME.alpha && state.day >= 2) {
      const angle = random() * Math.PI * 2;
      state.creatures.push({
        kind: 'alpha', x: clamp(state.player.x + Math.cos(angle) * 700, 60, WORLD.width - 60),
        y: clamp(state.player.y + Math.sin(angle) * 700, 60, WORLD.height - 60),
        hp: ALPHA.hp, maxHp: ALPHA.hp, state: 'stalk', biteCd: 0, hitT: 0, howlT: 0,
      });
    }
    state.nightSpawned = true;
    toast(`Night falls — ${THEME.creatureName}s hunt in the dark!`);
  }

  /** The axe swing: hits the nearest node or creature by the aim point. */
  function attack(tx, ty) {
    const p = state.player;
    if (p.attackCd > 0 || p.dead) return 0;
    p.attackCd = PLAYER.attackCooldown;
    p.attackT = 0.22;
    p.face = Math.atan2(ty - p.y, tx - p.x);
    let events = 0;
    // Creatures first: a swing that can reach a wolf hits the wolf.
    let bestCreature = null;
    let bestCreatureDist = Infinity;
    for (const c of state.creatures) {
      if (c.state === 'dead') continue;
      const d = dist(p.x, p.y, c.x, c.y);
      const aim = dist(tx, ty, c.x, c.y);
      if (d < PLAYER.attackRange + 26 && aim < bestCreatureDist) { bestCreature = c; bestCreatureDist = aim; }
    }
    if (bestCreature) {
      bestCreature.hp -= PLAYER.attackDamage;
      bestCreature.hitT = 0.25;
      const away = Math.atan2(bestCreature.y - p.y, bestCreature.x - p.x);
      bestCreature.x += Math.cos(away) * 18;
      bestCreature.y += Math.sin(away) * 18;
      burst(bestCreature.x, bestCreature.y, '#e0483e', 6, 120);
      if (bestCreature.hp <= 0) {
        bestCreature.state = 'dead';
        state.kills += 1;
        state.score += 15;
        const meat = bestCreature.kind === 'alpha' ? ALPHA.meat : WOLF.meat;
        state.inv.meat += meat;
        toast(`${bestCreature.kind === 'alpha' ? THEME.alphaName : THEME.creatureName} slain! +${meat} ${THEME.meatName}`);
      }
      return events;
    }
    // Then nodes: chop, mine, pick.
    let bestNode = null;
    let bestNodeDist = Infinity;
    for (const n of state.nodes) {
      if (n.hp <= 0) continue;
      const d = dist(p.x, p.y, n.x, n.y);
      const aim = dist(tx, ty, n.x, n.y);
      if (d < PLAYER.attackRange + 30 && aim < bestNodeDist) { bestNode = n; bestNodeDist = aim; }
    }
    if (bestNode) {
      bestNode.hp -= 1;
      const def = NODE[bestNode.kind];
      const color = bestNode.kind === 'tree' ? '#8a6b45' : bestNode.kind === 'rock' ? '#8d9299' : bestNode.kind === 'bush' ? '#e0483e' : '#7ec850';
      burst(bestNode.x, bestNode.y - 10, color, 7, 130);
      if (bestNode.kind === 'tree') { state.inv.wood += def.yieldWood; state.gathered += def.yieldWood; state.score += 2; }
      else if (bestNode.kind === 'rock') { state.inv.stone += def.yieldStone; state.gathered += def.yieldStone; state.score += 2; }
      else if (bestNode.kind === 'bush') { state.inv.berry += def.yieldBerry; state.gathered += def.yieldBerry; state.score += 2; }
      else if (bestNode.kind === 'fiber') { state.inv.fiber += def.yieldFiber; state.gathered += def.yieldFiber; state.score += 2; }
      else if (bestNode.kind === 'shroom') { state.inv.berry += def.yieldBerry; state.gathered += def.yieldBerry; state.score += 2; }
      if (bestNode.hp <= 0) {
        bestNode.respawnT = 60 + random() * 60; // it grows back after a minute or two
        toast(bestNode.kind === 'tree' ? 'Tree felled!' : bestNode.kind === 'rock' ? 'Rock broken!' : 'Gathered!');
      }
      return EVENT_PICKUP;
    }
    // Water: a swing at the pond fishes.
    if (THEME.fishing && dist(tx, ty, state.pond.x, state.pond.y) < state.pond.r && dist(p.x, p.y, state.pond.x, state.pond.y) < state.pond.r + 80) {
      if (p.fishing <= 0) { p.fishing = 1.2; }
    }
    return events;
  }

  function canBuild(kind) {
    const recipe = BUILD[kind];
    if (!recipe) return false;
    if (state.inv.wood < (recipe.wood ?? 0)) return false;
    if (state.inv.stone < (recipe.stone ?? 0)) return false;
    if (state.inv.fiber < (recipe.fiber ?? 0)) return false;
    return true;
  }

  function build(kind, wx, wy) {
    if (!canBuild(kind)) return false;
    const p = state.player;
    if (dist(p.x, p.y, wx, wy) > 130) return false;
    for (const b of state.buildings) {
      if (dist(wx, wy, b.x, b.y) < 60) return false;
    }
    const recipe = BUILD[kind];
    state.inv.wood -= recipe.wood ?? 0;
    state.inv.stone -= recipe.stone ?? 0;
    state.inv.fiber -= recipe.fiber ?? 0;
    if (kind === 'fire') state.buildings.push({ kind, x: wx, y: wy, fuel: BUILD.fire.fuelSeconds });
    else if (kind === 'trap') state.buildings.push({ kind, x: wx, y: wy });
    else if (kind === 'shelter') state.buildings.push({ kind, x: wx, y: wy });
    else if (kind === 'torch') { p.torch = true; }
    state.built += 1;
    state.score += 25;
    burst(wx, wy, '#ffd23c', 10, 110);
    const shownName = kind === 'fire' ? THEME.fireName : kind === 'shelter' ? THEME.shelterName : recipe.label;
    toast(`${shownName} built!`);
    return true;
  }

  function eat(kind) {
    const key = kind === 'cooked' ? 'cooked' : kind;
    if ((state.inv[key] ?? 0) <= 0) return false;
    const values = FOOD[kind];
    if (!values) return false;
    state.inv[key] -= 1;
    state.player.hunger = clamp(state.player.hunger + values[0], 0, PLAYER.maxHunger);
    state.player.hp = clamp(state.player.hp + values[1], 0, PLAYER.maxHp);
    toast(kind === 'cooked' ? 'Ate a cooked meal. Delicious!' : `Ate ${kind}.`);
    return true;
  }

  function cook(kind) {
    const fire = nearestFire(state.player.x, state.player.y);
    if (!fire || fire.dist > 130) { toast('Cook at a campfire!'); return false; }
    if ((state.inv[kind] ?? 0) <= 0) return false;
    state.inv[kind] -= 1;
    state.inv.cooked += 1;
    toast(`Cooked ${kind} over the fire.`);
    return true;
  }

  function sleep() {
    if (phase() !== 'night') { toast('You can only sleep at night.'); return false; }
    let near = false;
    for (const b of state.buildings) {
      if (b.kind === 'shelter' && dist(state.player.x, state.player.y, b.x, b.y) < 100) near = true;
    }
    if (!near) { toast('Sleep in a shelter!'); return false; }
    state.day += 1;
    state.time = 0;
    state.creatures = [];
    state.nightSpawned = false;
    state.player.hp = clamp(state.player.hp + 30, 0, PLAYER.maxHp);
    state.player.hunger = clamp(state.player.hunger - 15, 0, PLAYER.maxHunger);
    state.player.fishing = 0;
    state.score += 100;
    state.slept = true;
    toast(`Dawn of day ${state.day}. You survived the night!`);
    return true;
  }

  function refuel() {
    const fire = nearestFire(state.player.x, state.player.y);
    if (!fire || fire.dist > 110) { toast('Stand by a campfire to feed it.'); return false; }
    if (state.inv.wood <= 0) { toast('No timber to feed the fire.'); return false; }
    state.inv.wood -= 1;
    fire.building.fuel = Math.min(fire.building.fuel + 60, 240);
    toast('Fed the fire. It burns brighter.');
    return true;
  }

  function step(dt, input) {
    const p = state.player;
    let events = 0;
    if (state.over || p.dead) return events;
    state.elapsed += dt;

    // --- the clock: dusk brings wolves, dawn sends them away ---
    const previousPhase = phase();
    state.time += dt;
    if (state.time >= THEME.dayLength) {
      state.time -= THEME.dayLength;
      state.day += 1;
      state.nightSpawned = false;
      state.score += 100;
      toast(`Day ${state.day} dawns.`);
    }
    if (phase() === 'dusk' && !state.nightSpawned) spawnWolves();
    if (phase() === 'dawn' && previousPhase === 'night') {
      for (const c of state.creatures) if (c.state !== 'dead') c.state = 'flee';
      toast('Dawn breaks. The hunt is over — for now.');
    }
    if (phase() === 'night' && !state.howled) {
      state.howled = true;
      // The renderer plays the howl when it sees this flag flip; the world only marks it.
    }
    if (phase() !== 'night') state.howled = false;

    // --- the player: move, sprint, hunger, cold, starvation ---
    const speed = input.sprint ? PLAYER.sprintSpeed : PLAYER.speed;
    const len = Math.hypot(input.mx, input.my);
    p.moving = len > 0;
    if (len > 0) {
      const nx = p.x + (input.mx / len) * speed * dt;
      const ny = p.y + (input.my / len) * speed * dt;
      p.x = clamp(nx, 30, WORLD.width - 30);
      p.y = clamp(ny, 30, WORLD.height - 30);
      p.face = Math.atan2(input.my, input.mx);
    }
    p.attackCd = Math.max(0, p.attackCd - dt);
    p.attackT = Math.max(0, p.attackT - dt);
    p.hurtT = Math.max(0, p.hurtT - dt);
    p.hunger = clamp(p.hunger - (input.sprint ? PLAYER.sprintHungerPerSecond : PLAYER.hungerPerSecond) * dt, 0, PLAYER.maxHunger);
    if (p.hunger <= 0) p.hp -= PLAYER.starvePerSecond * dt;
    if (phase() === 'night' && !isWarm()) p.hp -= THEME.coldRate * dt;
    if (p.fishing > 0) {
      p.fishing -= dt;
      if (p.fishing <= 0) {
        state.inv.fish += 1;
        state.gathered += 1;
        state.score += 4;
        toast(`Caught a ${THEME.fishName}!`);
        events |= EVENT_PICKUP;
      }
    }
    if (input.attack) events |= attack(input.tx, input.ty);
    if (input.eatKind) { if (eat(input.eatKind)) events |= EVENT_PICKUP; }
    if (input.cookKind) { if (cook(input.cookKind)) events |= EVENT_COOK; }
    if (input.sleep) { if (sleep()) events |= EVENT_SLEEP; }
    if (input.refuel) refuel();
    if (input.buildKind) { if (build(input.buildKind, input.buildX, input.buildY)) events |= EVENT_BUILD; }
    if (typeof input.slot === 'number' && input.slot >= 0) p.selected = input.slot;

    // --- nodes grow back ---
    for (const n of state.nodes) {
      if (n.hp <= 0) {
        n.respawnT -= dt;
        if (n.respawnT <= 0) n.hp = n.maxHp;
      }
    }

    // --- buildings: fires burn down, traps wait ---
    for (const b of state.buildings) {
      if (b.kind === 'fire' && b.fuel > 0) {
        b.fuel -= dt;
        if (b.fuel <= 0) toast('A campfire has gone out.');
      }
    }

    // --- creatures: stalk the edge of the firelight, chase, bite, flee at dawn ---
    for (const c of state.creatures) {
      if (c.state === 'dead') continue;
      c.biteCd = Math.max(0, c.biteCd - dt);
      c.hitT = Math.max(0, c.hitT - dt);
      const spec = c.kind === 'alpha' ? ALPHA : WOLF;
      const d = dist(c.x, c.y, p.x, p.y);
      const fire = nearestFire(c.x, c.y);
      const fireDist = fire ? fire.dist : Infinity;
      if (c.state === 'flee') {
        const away = Math.atan2(c.y - p.y, c.x - p.x);
        c.x += Math.cos(away) * spec.speed * dt;
        c.y += Math.sin(away) * spec.speed * dt;
        if (dist(c.x, c.y, p.x, p.y) > 900) c.state = 'dead';
        continue;
      }
      // A trap underfoot ends the hunt.
      for (const b of state.buildings) {
        if (b.kind === 'trap' && dist(c.x, c.y, b.x, b.y) < 26) {
          c.hp -= BUILD.trap.damage;
          c.hitT = 0.3;
          b.kind = 'spent';
          burst(c.x, c.y, '#c9a35c', 8, 140);
          toast('A spike trap snaps shut!');
          if (c.hp <= 0) {
            c.state = 'dead';
            state.kills += 1;
            state.score += 15;
            state.inv.meat += spec.meat;
          }
          break;
        }
      }
      if (c.state === 'dead') continue;
      if (fireDist < spec.fleeFromFire + 60) {
        // Circle the firelight at its edge, waiting for the player to step out.
        const angle = Math.atan2(c.y - fire.building.y, c.x - fire.building.x) + dt * 0.5;
        const want = spec.fleeFromFire + 40;
        const tx = fire.building.x + Math.cos(angle) * want;
        const ty = fire.building.y + Math.sin(angle) * want;
        c.x += (tx - c.x) * dt * 0.8;
        c.y += (ty - c.y) * dt * 0.8;
        c.state = 'stalk';
      } else {
        c.state = 'chase';
        const angle = Math.atan2(p.y - c.y, p.x - c.x);
        c.x += Math.cos(angle) * spec.speed * dt;
        c.y += Math.sin(angle) * spec.speed * dt;
        if (d < 30 && c.biteCd <= 0) {
          c.biteCd = spec.biteCooldown;
          p.hp -= spec.bite;
          p.hurtT = 0.5;
          burst(p.x, p.y, '#e0483e', 8, 150);
          events |= EVENT_HIT;
        }
      }
    }
    state.buildings = state.buildings.filter((b) => b.kind !== 'spent');

    // --- particles and toasts age out ---
    for (const pt of state.particles) {
      pt.t += dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 60 * dt;
    }
    state.particles = state.particles.filter((pt) => pt.t < pt.life);
    for (const t of state.toasts) t.t += dt;
    state.toasts = state.toasts.filter((t) => t.t < 4);

    if (p.hp <= 0 && !p.dead) {
      p.hp = 0;
      p.dead = true;
      state.over = true;
      events |= EVENT_OVER;
    }
    return events;
  }

  reset();

  return {
    state,
    step,
    reset,
    phase,
    daylight,
    nearestFire,
    isWarm,
    canBuild,
    build,
    eat,
    cook,
    sleep,
    refuel,
    toast,
    burst,
  };
}
