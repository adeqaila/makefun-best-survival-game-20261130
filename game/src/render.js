// The renderer: everything the player sees, painted on one canvas. The world is
// drawn top-down in a hand-painted vector style — layered canopies, stone rings,
// firelight that pools on the grass — and the HUD is drawn in the same art, so
// the bars and the hotbar look like part of the world, not pasted on it. The
// canvas is a fixed 1280x720 logical view; the page scales it to the window.

import { BUILD, FONT, PLAYER, THEME, WORLD } from './config.js';
import { createRandom } from './random.js';
import { setFireLevel, sfx } from './audio.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const VIEW = { width: 1280, height: 720 };

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function mixColor(c1, c2, t) {
  const p = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  const a = p(c1);
  const b = p(c2);
  return `rgb(${Math.round(lerp(a[0], b[0], t))},${Math.round(lerp(a[1], b[1], t))},${Math.round(lerp(a[2], b[2], t))})`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  canvas.width = VIEW.width;
  canvas.height = VIEW.height;

  // Decorations the world never changes: grass tufts, flowers, dirt patches and
  // pebbles, placed once from a fixed seed so every run paints the same island.
  const decorRandom = createRandom(20261201);
  const tufts = [];
  for (let i = 0; i < 520; i += 1) {
    tufts.push({ x: decorRandom() * WORLD.width, y: decorRandom() * WORLD.height, s: 3 + decorRandom() * 5, a: decorRandom() * Math.PI });
  }
  const patches = [];
  for (let i = 0; i < 46; i += 1) {
    patches.push({ x: decorRandom() * WORLD.width, y: decorRandom() * WORLD.height, r: 24 + decorRandom() * 60 });
  }
  const flowers = [];
  for (let i = 0; i < 70; i += 1) {
    flowers.push({ x: decorRandom() * WORLD.width, y: decorRandom() * WORLD.height, c: ['#e8a0b4', '#f2d06b', '#c9a0e8'][i % 3] });
  }
  // Weather motes: 130 drops or flakes that wrap around the view, driven by time.
  const motes = [];
  for (let i = 0; i < 130; i += 1) {
    motes.push({ x: decorRandom() * VIEW.width, y: decorRandom() * VIEW.height, s: 0.6 + decorRandom() * 1.6, v: 260 + decorRandom() * 320 });
  }
  let lastHowl = false;

  function cameraFor(state) {
    const p = state.player;
    return {
      x: Math.max(0, Math.min(WORLD.width - VIEW.width, p.x - VIEW.width / 2)),
      y: Math.max(0, Math.min(WORLD.height - VIEW.height, p.y - VIEW.height / 2)),
    };
  }

  function skyColor(state, world) {
    const day = world.daylight();
    const phase = world.phase();
    if (phase === 'night') return THEME.palette.skyNight;
    if (phase === 'dawn') return mixColor(THEME.palette.skyNight, THEME.palette.skyDawn, day);
    if (phase === 'dusk') return mixColor(THEME.palette.skyDay, THEME.palette.skyDusk, 1 - day);
    return THEME.palette.skyDay;
  }

  function drawGround(ctx2, cam, state) {
    ctx2.fillStyle = THEME.palette.ground;
    ctx2.fillRect(cam.x, cam.y, VIEW.width, VIEW.height);
    // Dirt patches.
    for (const pt of patches) {
      if (pt.x < cam.x - 80 || pt.x > cam.x + VIEW.width + 80 || pt.y < cam.y - 80 || pt.y > cam.y + VIEW.height + 80) continue;
      ctx2.fillStyle = THEME.palette.dirt;
      ctx2.globalAlpha = 0.25;
      ctx2.beginPath();
      ctx2.ellipse(pt.x, pt.y, pt.r, pt.r * 0.6, 0, 0, Math.PI * 2);
      ctx2.fill();
    }
    ctx2.globalAlpha = 1;
    // Grass tufts.
    ctx2.strokeStyle = THEME.palette.groundAlt;
    ctx2.lineWidth = 2;
    for (const t of tufts) {
      if (t.x < cam.x - 20 || t.x > cam.x + VIEW.width + 20 || t.y < cam.y - 20 || t.y > cam.y + VIEW.height + 20) continue;
      ctx2.beginPath();
      ctx2.moveTo(t.x, t.y);
      ctx2.lineTo(t.x + Math.cos(t.a) * t.s, t.y - t.s);
      ctx2.moveTo(t.x + 3, t.y);
      ctx2.lineTo(t.x + 3 + Math.cos(t.a + 0.6) * t.s, t.y - t.s * 0.9);
      ctx2.stroke();
    }
    // Flowers.
    for (const f of flowers) {
      if (f.x < cam.x - 10 || f.x > cam.x + VIEW.width + 10 || f.y < cam.y - 10 || f.y > cam.y + VIEW.height + 10) continue;
      ctx2.fillStyle = f.c;
      ctx2.beginPath();
      ctx2.arc(f.x, f.y, 2.5, 0, Math.PI * 2);
      ctx2.fill();
    }
    // The pond, with a slow shimmer.
    const pond = state.pond;
    const shimmer = Math.sin(state.elapsed * 1.4) * 4;
    ctx2.fillStyle = THEME.palette.water;
    ctx2.beginPath();
    ctx2.ellipse(pond.x, pond.y, pond.r, pond.r * 0.72, 0, 0, Math.PI * 2);
    ctx2.fill();
    ctx2.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx2.lineWidth = 2;
    ctx2.beginPath();
    ctx2.ellipse(pond.x - 18 + shimmer, pond.y - 8, pond.r * 0.5, 10, 0, 0.2, Math.PI - 0.4);
    ctx2.stroke();
    ctx2.beginPath();
    ctx2.ellipse(pond.x + 22 - shimmer, pond.y + 14, pond.r * 0.35, 8, 0, 0.4, Math.PI - 0.6);
    ctx2.stroke();
  }

  function drawTree(ctx2, n, time) {
    const sway = Math.sin(time * 0.9 + n.sway) * 3;
    ctx2.fillStyle = THEME.palette.treeTrunk;
    ctx2.fillRect(n.x - 5, n.y - 8, 10, 26);
    ctx2.fillStyle = THEME.palette.treeDark;
    ctx2.beginPath();
    ctx2.arc(n.x + sway * 0.4, n.y - 26, 24, 0, Math.PI * 2);
    ctx2.fill();
    ctx2.fillStyle = THEME.palette.tree;
    ctx2.beginPath();
    ctx2.arc(n.x - 10 + sway, n.y - 34, 18, 0, Math.PI * 2);
    ctx2.arc(n.x + 12 + sway, n.y - 32, 17, 0, Math.PI * 2);
    ctx2.arc(n.x + sway, n.y - 46, 19, 0, Math.PI * 2);
    ctx2.fill();
  }

  function drawNode(ctx2, n, time) {
    if (n.hp <= 0) return; // felled or picked clean; it grows back
    if (n.kind === 'tree') { drawTree(ctx2, n, time); return; }
    if (n.kind === 'rock') {
      ctx2.fillStyle = THEME.palette.rock;
      ctx2.beginPath();
      ctx2.moveTo(n.x - 18, n.y + 8);
      ctx2.lineTo(n.x - 10, n.y - 16);
      ctx2.lineTo(n.x + 8, n.y - 18);
      ctx2.lineTo(n.x + 18, n.y + 6);
      ctx2.closePath();
      ctx2.fill();
      ctx2.fillStyle = 'rgba(255,255,255,0.25)';
      ctx2.beginPath();
      ctx2.moveTo(n.x - 10, n.y - 16);
      ctx2.lineTo(n.x + 8, n.y - 18);
      ctx2.lineTo(n.x + 2, n.y - 4);
      ctx2.closePath();
      ctx2.fill();
      return;
    }
    if (n.kind === 'bush') {
      ctx2.fillStyle = THEME.palette.bush;
      ctx2.beginPath();
      ctx2.arc(n.x - 10, n.y - 4, 13, 0, Math.PI * 2);
      ctx2.arc(n.x + 10, n.y - 4, 13, 0, Math.PI * 2);
      ctx2.arc(n.x, n.y - 14, 14, 0, Math.PI * 2);
      ctx2.fill();
      ctx2.fillStyle = THEME.palette.berry;
      for (let i = 0; i < 5; i += 1) {
        const a = (i / 5) * Math.PI * 2 + 0.5;
        ctx2.beginPath();
        ctx2.arc(n.x + Math.cos(a) * 10, n.y - 6 + Math.sin(a) * 7, 3, 0, Math.PI * 2);
        ctx2.fill();
      }
      return;
    }
    if (n.kind === 'fiber') {
      ctx2.strokeStyle = '#a8c66a';
      ctx2.lineWidth = 2.5;
      for (let i = -2; i <= 2; i += 1) {
        ctx2.beginPath();
        ctx2.moveTo(n.x + i * 4, n.y + 6);
        ctx2.quadraticCurveTo(n.x + i * 5, n.y - 10, n.x + i * 7, n.y - 16);
        ctx2.stroke();
      }
      return;
    }
    // shroom: a glowing cap, the mushroom forest's own berry.
    ctx2.fillStyle = '#e8e4f2';
    ctx2.fillRect(n.x - 3, n.y - 6, 6, 14);
    ctx2.fillStyle = '#b06ae8';
    ctx2.beginPath();
    ctx2.arc(n.x, n.y - 6, 11, Math.PI, 0);
    ctx2.fill();
    ctx2.fillStyle = '#f4ecd8';
    ctx2.beginPath();
    ctx2.arc(n.x - 4, n.y - 10, 2, 0, Math.PI * 2);
    ctx2.arc(n.x + 4, n.y - 12, 2, 0, Math.PI * 2);
    ctx2.fill();
  }

  function drawBuilding(ctx2, b, state, time) {
    if (b.kind === 'fire') {
      const lit = b.fuel > 0;
      // Stone ring.
      ctx2.fillStyle = '#7d838c';
      for (let i = 0; i < 7; i += 1) {
        const a = (i / 7) * Math.PI * 2;
        ctx2.beginPath();
        ctx2.arc(b.x + Math.cos(a) * 24, b.y + Math.sin(a) * 16, 6, 0, Math.PI * 2);
        ctx2.fill();
      }
      // Crossed logs.
      ctx2.strokeStyle = '#5a3d24';
      ctx2.lineWidth = 6;
      ctx2.beginPath();
      ctx2.moveTo(b.x - 14, b.y + 8); ctx2.lineTo(b.x + 14, b.y - 8);
      ctx2.moveTo(b.x + 14, b.y + 8); ctx2.lineTo(b.x - 14, b.y - 8);
      ctx2.stroke();
      if (lit) {
        const flick = Math.sin(time * 11 + b.x) * 3 + Math.sin(time * 23) * 2;
        ctx2.fillStyle = THEME.palette.fire;
        ctx2.beginPath();
        ctx2.moveTo(b.x - 11, b.y);
        ctx2.quadraticCurveTo(b.x - 6, b.y - 30 - flick, b.x, b.y - 38 - flick);
        ctx2.quadraticCurveTo(b.x + 6, b.y - 30 - flick, b.x + 11, b.y);
        ctx2.closePath();
        ctx2.fill();
        ctx2.fillStyle = THEME.palette.fireCore;
        ctx2.beginPath();
        ctx2.moveTo(b.x - 6, b.y);
        ctx2.quadraticCurveTo(b.x - 3, b.y - 18 - flick, b.x, b.y - 24 - flick);
        ctx2.quadraticCurveTo(b.x + 3, b.y - 18 - flick, b.x + 6, b.y);
        ctx2.closePath();
        ctx2.fill();
      } else {
        ctx2.fillStyle = '#3a3a3a';
        ctx2.beginPath();
        ctx2.ellipse(b.x, b.y - 2, 12, 5, 0, 0, Math.PI * 2);
        ctx2.fill();
      }
      return;
    }
    if (b.kind === 'trap') {
      ctx2.strokeStyle = '#c9a35c';
      ctx2.lineWidth = 4;
      for (let i = -1; i <= 1; i += 1) {
        ctx2.beginPath();
        ctx2.moveTo(b.x + i * 12 - 6, b.y + 10);
        ctx2.lineTo(b.x + i * 12, b.y - 14);
        ctx2.lineTo(b.x + i * 12 + 6, b.y + 10);
        ctx2.stroke();
      }
      return;
    }
    // shelter: a lean-to of hide and poles.
    ctx2.strokeStyle = '#6b4a2f';
    ctx2.lineWidth = 5;
    ctx2.beginPath();
    ctx2.moveTo(b.x - 34, b.y + 16); ctx2.lineTo(b.x - 18, b.y - 26);
    ctx2.moveTo(b.x + 34, b.y + 16); ctx2.lineTo(b.x + 18, b.y - 26);
    ctx2.stroke();
    ctx2.fillStyle = '#8a6b45';
    ctx2.beginPath();
    ctx2.moveTo(b.x - 40, b.y + 18);
    ctx2.lineTo(b.x, b.y - 34);
    ctx2.lineTo(b.x + 40, b.y + 18);
    ctx2.closePath();
    ctx2.fill();
    ctx2.fillStyle = 'rgba(0,0,0,0.25)';
    ctx2.beginPath();
    ctx2.moveTo(b.x - 40, b.y + 18);
    ctx2.lineTo(b.x, b.y - 34);
    ctx2.lineTo(b.x, b.y + 18);
    ctx2.closePath();
    ctx2.fill();
  }

  function drawCreature(ctx2, c, time) {
    const isAlpha = c.kind === 'alpha';
    const body = THEME.palette.wolf;
    const dark = THEME.palette.wolfDark;
    const scale = isAlpha ? 1.45 : 1;
    const bob = Math.sin(time * 9 + c.x * 0.05) * (c.state === 'chase' ? 3 : 1);
    ctx2.save();
    ctx2.translate(c.x, c.y + bob * 0.4);
    ctx2.scale(scale, scale);
    if (c.hitT > 0) ctx2.globalAlpha = 0.6;
    // Tail.
    ctx2.strokeStyle = dark;
    ctx2.lineWidth = 5;
    ctx2.beginPath();
    ctx2.moveTo(-16, -4);
    ctx2.quadraticCurveTo(-26, -8 + Math.sin(time * 6) * 3, -24, 2);
    ctx2.stroke();
    // Body.
    ctx2.fillStyle = isAlpha ? THEME.palette.alpha : body;
    ctx2.beginPath();
    ctx2.ellipse(0, -6, 22, 12, 0, 0, Math.PI * 2);
    ctx2.fill();
    // Legs.
    ctx2.strokeStyle = dark;
    ctx2.lineWidth = 4;
    const legSwing = c.state === 'chase' ? Math.sin(time * 14) * 5 : 0;
    for (const lx of [-12, -4, 6, 13]) {
      ctx2.beginPath();
      ctx2.moveTo(lx, 2);
      ctx2.lineTo(lx + legSwing * (lx % 2 === 0 ? 1 : -1), 12);
      ctx2.stroke();
    }
    // Head.
    ctx2.fillStyle = isAlpha ? THEME.palette.alpha : body;
    ctx2.beginPath();
    ctx2.arc(20, -12, 10, 0, Math.PI * 2);
    ctx2.fill();
    // Ears.
    ctx2.beginPath();
    ctx2.moveTo(14, -20); ctx2.lineTo(17, -30); ctx2.lineTo(21, -20);
    ctx2.moveTo(22, -21); ctx2.lineTo(26, -30); ctx2.lineTo(28, -20);
    ctx2.fill();
    // Snout.
    ctx2.fillStyle = dark;
    ctx2.beginPath();
    ctx2.ellipse(29, -9, 6, 4, 0, 0, Math.PI * 2);
    ctx2.fill();
    // Eyes: they glow in the dark.
    ctx2.fillStyle = isAlpha ? '#ff5a3c' : '#ffd23c';
    ctx2.beginPath();
    ctx2.arc(21, -14, 2.2, 0, Math.PI * 2);
    ctx2.fill();
    ctx2.restore();
    // Health bar when hurt.
    if (c.hp < c.maxHp) {
      ctx2.fillStyle = 'rgba(0,0,0,0.5)';
      ctx2.fillRect(c.x - 20, c.y - 40 * scale, 40, 5);
      ctx2.fillStyle = '#e0483e';
      ctx2.fillRect(c.x - 20, c.y - 40 * scale, 40 * (c.hp / c.maxHp), 5);
    }
  }

  function drawPlayer(ctx2, p, state, time) {
    const pal = THEME.palette;
    ctx2.save();
    ctx2.translate(p.x, p.y);
    if (p.hurtT > 0 && Math.floor(time * 12) % 2 === 0) ctx2.globalAlpha = 0.45;
    // A soft glow under the hero, so the eye always finds them first.
    const glow = ctx2.createRadialGradient(0, 0, 6, 0, 0, 52);
    glow.addColorStop(0, 'rgba(255,240,200,0.20)');
    glow.addColorStop(1, 'rgba(255,240,200,0)');
    ctx2.fillStyle = glow;
    ctx2.beginPath();
    ctx2.arc(0, 0, 52, 0, Math.PI * 2);
    ctx2.fill();
    // Shadow.
    ctx2.fillStyle = 'rgba(0,0,0,0.3)';
    ctx2.beginPath();
    ctx2.ellipse(0, 14, 16, 6, 0, 0, Math.PI * 2);
    ctx2.fill();
    const walk = p.moving ? Math.sin(time * 11) * 4 : 0;
    // Legs.
    ctx2.strokeStyle = '#3a2c1e';
    ctx2.lineWidth = 5;
    ctx2.beginPath();
    ctx2.moveTo(-5, 2); ctx2.lineTo(-5 + walk, 14);
    ctx2.moveTo(5, 2); ctx2.lineTo(5 - walk, 14);
    ctx2.stroke();
    // Cloak body.
    ctx2.fillStyle = pal.playerCloth;
    ctx2.beginPath();
    ctx2.moveTo(-13, 12);
    ctx2.quadraticCurveTo(-15, -8, 0, -12);
    ctx2.quadraticCurveTo(15, -8, 13, 12);
    ctx2.closePath();
    ctx2.fill();
    // Belt.
    ctx2.fillStyle = '#2c2118';
    ctx2.fillRect(-13, 2, 26, 4);
    // Head and hood.
    ctx2.fillStyle = '#e8b98a';
    ctx2.beginPath();
    ctx2.arc(0, -18, 9, 0, Math.PI * 2);
    ctx2.fill();
    ctx2.fillStyle = pal.playerCloth;
    ctx2.beginPath();
    ctx2.arc(0, -20, 11, Math.PI * 0.95, Math.PI * 2.05);
    ctx2.fill();
    // Face toward the aim.
    const fx = Math.cos(p.face);
    const fy = Math.sin(p.face);
    ctx2.fillStyle = '#1d1a16';
    ctx2.beginPath();
    ctx2.arc(fx * 4, -18 + fy * 3, 1.8, 0, Math.PI * 2);
    ctx2.fill();
    // The axe, swung when attacking.
    const swing = p.attackT > 0 ? (1 - p.attackT / 0.22) * Math.PI * 1.2 - 0.6 : -0.5;
    ctx2.save();
    ctx2.translate(10, -2);
    ctx2.rotate(p.face + swing);
    ctx2.strokeStyle = '#6b4a2f';
    ctx2.lineWidth = 4;
    ctx2.beginPath();
    ctx2.moveTo(0, 0); ctx2.lineTo(20, 0);
    ctx2.stroke();
    ctx2.fillStyle = '#c8ccd2';
    ctx2.beginPath();
    ctx2.moveTo(20, -7); ctx2.lineTo(30, 0); ctx2.lineTo(20, 7);
    ctx2.closePath();
    ctx2.fill();
    ctx2.restore();
    // Torch flame when carried.
    if (p.torch) {
      ctx2.fillStyle = pal.fire;
      ctx2.beginPath();
      ctx2.moveTo(-16, -6);
      ctx2.quadraticCurveTo(-18, -20, -14, -26);
      ctx2.quadraticCurveTo(-10, -20, -12, -6);
      ctx2.closePath();
      ctx2.fill();
    }
    ctx2.restore();
    // Fishing line and bobber.
    if (p.fishing > 0) {
      ctx2.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx2.lineWidth = 1.5;
      ctx2.beginPath();
      ctx2.moveTo(p.x, p.y - 8);
      ctx2.lineTo(p.x + 40, p.y + 30);
      ctx2.stroke();
      ctx2.fillStyle = '#ff5a3c';
      ctx2.beginPath();
      ctx2.arc(p.x + 40, p.y + 30, 4, 0, Math.PI * 2);
      ctx2.fill();
    }
  }

  function drawParticles(ctx2, state) {
    for (const pt of state.particles) {
      ctx2.globalAlpha = 1 - pt.t / pt.life;
      ctx2.fillStyle = pt.color;
      ctx2.beginPath();
      ctx2.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx2.fill();
    }
    ctx2.globalAlpha = 1;
  }

  function drawWeather(ctx2, state, world, time) {
    const phase = world.phase();
    const kind = THEME.weatherKind;
    if (kind === 'rain' && (phase === 'night' || phase === 'dusk')) {
      ctx2.strokeStyle = 'rgba(180,200,230,0.5)';
      ctx2.lineWidth = 1.5;
      for (const m of motes) {
        const y = (m.y + time * m.v) % (VIEW.height + 40);
        const x = (m.x + time * 40) % (VIEW.width + 40);
        ctx2.beginPath();
        ctx2.moveTo(x, y);
        ctx2.lineTo(x - 4, y + 14);
        ctx2.stroke();
      }
    } else if (kind === 'snow') {
      ctx2.fillStyle = 'rgba(255,255,255,0.85)';
      for (const m of motes) {
        const y = (m.y + time * m.v * 0.5) % (VIEW.height + 20);
        const x = (m.x + Math.sin(time + m.y) * 20 + time * 12) % (VIEW.width + 20);
        ctx2.beginPath();
        ctx2.arc(x, y, m.s, 0, Math.PI * 2);
        ctx2.fill();
      }
    } else if (kind === 'embers') {
      for (const m of motes) {
        const y = (m.y - time * m.v * 0.35 + VIEW.height * 2) % (VIEW.height + 20);
        const x = (m.x + Math.sin(time * 2 + m.y) * 30) % (VIEW.width + 20);
        ctx2.fillStyle = Math.floor(m.y) % 2 === 0 ? 'rgba(255,150,60,0.8)' : 'rgba(255,80,40,0.7)';
        ctx2.beginPath();
        ctx2.arc(x, y, m.s * 1.4, 0, Math.PI * 2);
        ctx2.fill();
      }
    } else if (kind === 'spores') {
      for (const m of motes) {
        const y = (m.y + Math.sin(time * 0.7 + m.x) * 24) % (VIEW.height + 20);
        const x = (m.x + time * 14) % (VIEW.width + 20);
        ctx2.fillStyle = 'rgba(190,140,255,0.55)';
        ctx2.beginPath();
        ctx2.arc(x, y, m.s * 1.6, 0, Math.PI * 2);
        ctx2.fill();
      }
    }
  }

  /** Night darkness and firelight, in world coordinates: the world goes dark,
   * then every lit fire and the torch paint a warm pool back into it. */
  function drawLighting(ctx2, cam, state, world) {
    const day = world.daylight();
    const phase = world.phase();
    const darkness = phase === 'night' ? 0.62 : phase === 'dusk' ? 0.28 : phase === 'dawn' ? 0.18 : 0;
    if (darkness > 0) {
      ctx2.fillStyle = `rgba(8,12,30,${darkness * (1 - day * 0.4)})`;
      ctx2.fillRect(cam.x, cam.y, VIEW.width, VIEW.height);
    }
    // Firelight pools.
    ctx2.save();
    ctx2.globalCompositeOperation = 'lighter';
    for (const b of state.buildings) {
      if (b.kind !== 'fire' || b.fuel <= 0) continue;
      const r = BUILD.fire.light * (0.92 + Math.sin(state.elapsed * 9 + b.x) * 0.06);
      const g = ctx2.createRadialGradient(b.x, b.y, 8, b.x, b.y, r);
      g.addColorStop(0, 'rgba(255,170,60,0.34)');
      g.addColorStop(0.55, 'rgba(255,120,40,0.14)');
      g.addColorStop(1, 'rgba(255,120,40,0)');
      ctx2.fillStyle = g;
      ctx2.beginPath();
      ctx2.arc(b.x, b.y, r, 0, Math.PI * 2);
      ctx2.fill();
    }
    if (state.player.torch) {
      const r = BUILD.torch.light;
      const g = ctx2.createRadialGradient(state.player.x, state.player.y, 8, state.player.x, state.player.y, r);
      g.addColorStop(0, 'rgba(255,170,60,0.28)');
      g.addColorStop(1, 'rgba(255,120,40,0)');
      ctx2.fillStyle = g;
      ctx2.beginPath();
      ctx2.arc(state.player.x, state.player.y, r, 0, Math.PI * 2);
      ctx2.fill();
    }
    ctx2.restore();
  }

  /** The vignette, in screen coordinates: the edges are always a little darker. */
  function drawVignette(ctx2) {
    const v = ctx2.createRadialGradient(VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.42, VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.78);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx2.fillStyle = v;
    ctx2.fillRect(0, 0, VIEW.width, VIEW.height);
  }

  function iconFor(ctx2, kind, x, y, s) {
    ctx2.save();
    ctx2.translate(x, y);
    if (kind === 'wood') {
      ctx2.fillStyle = '#8a6b45';
      ctx2.fillRect(-s, -s * 0.45, s * 2, s * 0.9);
      ctx2.fillStyle = '#c9a35c';
      ctx2.beginPath();
      ctx2.arc(s, 0, s * 0.45, 0, Math.PI * 2);
      ctx2.fill();
      ctx2.strokeStyle = '#8a6b45';
      ctx2.beginPath();
      ctx2.arc(s, 0, s * 0.22, 0, Math.PI * 2);
      ctx2.stroke();
    } else if (kind === 'stone') {
      ctx2.fillStyle = '#9aa0a8';
      ctx2.beginPath();
      ctx2.moveTo(-s, s * 0.6); ctx2.lineTo(-s * 0.5, -s * 0.7); ctx2.lineTo(s * 0.7, -s * 0.5); ctx2.lineTo(s * 0.8, s * 0.6);
      ctx2.closePath();
      ctx2.fill();
    } else if (kind === 'berry') {
      ctx2.fillStyle = '#e0483e';
      for (const [ox, oy] of [[-s * 0.4, s * 0.2], [s * 0.4, s * 0.2], [0, -s * 0.5]]) {
        ctx2.beginPath();
        ctx2.arc(ox, oy, s * 0.42, 0, Math.PI * 2);
        ctx2.fill();
      }
    } else if (kind === 'fiber') {
      ctx2.strokeStyle = '#a8c66a';
      ctx2.lineWidth = 2.5;
      for (let i = -2; i <= 2; i += 1) {
        ctx2.beginPath();
        ctx2.moveTo(i * s * 0.35, s * 0.7);
        ctx2.quadraticCurveTo(i * s * 0.4, -s * 0.4, i * s * 0.55, -s * 0.8);
        ctx2.stroke();
      }
    } else if (kind === 'fish') {
      ctx2.fillStyle = '#7fb8d8';
      ctx2.beginPath();
      ctx2.ellipse(0, 0, s * 0.8, s * 0.45, 0, 0, Math.PI * 2);
      ctx2.fill();
      ctx2.beginPath();
      ctx2.moveTo(-s * 0.7, 0); ctx2.lineTo(-s * 1.2, -s * 0.5); ctx2.lineTo(-s * 1.2, s * 0.5);
      ctx2.closePath();
      ctx2.fill();
      ctx2.fillStyle = '#1d1a16';
      ctx2.beginPath();
      ctx2.arc(s * 0.4, -s * 0.1, s * 0.12, 0, Math.PI * 2);
      ctx2.fill();
    } else if (kind === 'meat') {
      ctx2.fillStyle = '#c94f43';
      ctx2.beginPath();
      ctx2.ellipse(0, 0, s * 0.75, s * 0.55, 0, 0, Math.PI * 2);
      ctx2.fill();
      ctx2.fillStyle = '#e8e4f2';
      ctx2.beginPath();
      ctx2.arc(-s * 0.8, -s * 0.4, s * 0.3, 0, Math.PI * 2);
      ctx2.fill();
    } else if (kind === 'cooked') {
      ctx2.fillStyle = '#e08a3c';
      ctx2.beginPath();
      ctx2.ellipse(0, 0, s * 0.7, s * 0.5, 0, 0, Math.PI * 2);
      ctx2.fill();
      ctx2.fillStyle = '#f4ecd8';
      ctx2.beginPath();
      ctx2.arc(-s * 0.85, s * 0.3, s * 0.28, 0, Math.PI * 2);
      ctx2.fill();
    }
    ctx2.restore();
  }

  function bar(ctx2, x, y, w, h, frac, color, label, value) {
    ctx2.fillStyle = 'rgba(0,0,0,0.55)';
    roundRect(ctx2, x, y, w, h, h / 2);
    ctx2.fill();
    ctx2.fillStyle = color;
    if (frac > 0) {
      roundRect(ctx2, x + 3, y + 3, Math.max(8, (w - 6) * frac), h - 6, (h - 6) / 2);
      ctx2.fill();
    }
    ctx2.fillStyle = THEME.palette.text;
    ctx2.font = `bold ${h - 6}px ${FONT}`;
    ctx2.textAlign = 'left';
    ctx2.textBaseline = 'middle';
    ctx2.lineWidth = 3;
    ctx2.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx2.strokeText(label, x + 10, y + h / 2 + 1);
    ctx2.fillText(label, x + 10, y + h / 2 + 1);
    ctx2.textAlign = 'right';
    ctx2.strokeText(String(value), x + w - 10, y + h / 2 + 1);
    ctx2.fillText(String(value), x + w - 10, y + h / 2 + 1);
  }

  function drawHud(ctx2, state, world, ui) {
    const pal = THEME.palette;
    const p = state.player;
    const phase = world.phase();
    ctx2.textBaseline = 'middle';
    // Top-left: health and hunger.
    ctx2.fillStyle = 'rgba(20,24,18,0.72)';
    roundRect(ctx2, 16, 14, 260, 84, 12);
    ctx2.fill();
    ctx2.strokeStyle = pal.panelEdge;
    ctx2.lineWidth = 2;
    roundRect(ctx2, 16, 14, 260, 84, 12);
    ctx2.stroke();
    ctx2.font = `bold 22px ${FONT}`;
    ctx2.textAlign = 'left';
    ctx2.fillStyle = '#ff7a6e';
    ctx2.fillText('♥', 28, 40);
    bar(ctx2, 52, 26, 210, 26, p.hp / PLAYER.maxHp, pal.hp, 'Health', Math.ceil(p.hp));
    ctx2.fillStyle = '#f2c14e';
    ctx2.fillText('◐', 28, 74);
    bar(ctx2, 52, 60, 210, 26, p.hunger / PLAYER.maxHunger, pal.hunger, 'Hunger', Math.ceil(p.hunger));
    // Top-centre: the day dial — the day's name above, the sun's arc below.
    const cx = VIEW.width / 2;
    ctx2.fillStyle = 'rgba(20,24,18,0.72)';
    roundRect(ctx2, cx - 150, 14, 300, 64, 12);
    ctx2.fill();
    ctx2.strokeStyle = pal.panelEdge;
    roundRect(ctx2, cx - 150, 14, 300, 64, 12);
    ctx2.stroke();
    const dayFrac = state.time / THEME.dayLength;
    const sunAngle = Math.PI * (1 - dayFrac);
    const sx = cx + Math.cos(sunAngle) * 62;
    const sy = 72 - Math.sin(sunAngle) * 22;
    ctx2.strokeStyle = 'rgba(244,236,216,0.5)';
    ctx2.lineWidth = 2;
    ctx2.beginPath();
    ctx2.arc(cx, 72, 62, Math.PI, 0);
    ctx2.stroke();
    ctx2.fillStyle = phase === 'night' ? '#dfe6f2' : '#ffd23c';
    ctx2.beginPath();
    ctx2.arc(sx, sy, 9, 0, Math.PI * 2);
    ctx2.fill();
    ctx2.fillStyle = pal.text;
    ctx2.font = `bold 20px ${FONT}`;
    ctx2.textAlign = 'center';
    const phaseName = phase === 'dawn' ? 'Dawn' : phase === 'day' ? 'Day' : phase === 'dusk' ? 'Dusk' : 'Night';
    ctx2.fillText(`Day ${state.day} — ${phaseName}`, cx, 32);
    // Top-right: score and the objective.
    ctx2.fillStyle = 'rgba(20,24,18,0.72)';
    roundRect(ctx2, VIEW.width - 276, 14, 260, 56, 12);
    ctx2.fill();
    ctx2.strokeStyle = pal.panelEdge;
    roundRect(ctx2, VIEW.width - 276, 14, 260, 56, 12);
    ctx2.stroke();
    ctx2.fillStyle = pal.text;
    ctx2.font = `bold 20px ${FONT}`;
    ctx2.textAlign = 'right';
    ctx2.fillText(`Score ${state.score}`, VIEW.width - 30, 32);
    ctx2.font = `15px ${FONT}`;
    ctx2.fillStyle = pal.muted;
    ctx2.fillText(`${state.kills} ${THEME.creatureName}s slain · ${state.built} built`, VIEW.width - 30, 56);
    // Objective line under the dial.
    let objective = '';
    if (!state.buildings.some((b) => b.kind === 'fire')) objective = `Gather ${THEME.woodName} + ${THEME.stoneName} — build a ${THEME.fireName} before night`;
    else if (phase === 'night') objective = 'Night! Stay in the firelight — watch the treeline';
    else if (phase === 'dusk') objective = 'Dusk — the hunt begins soon. Feed the fire!';
    else objective = 'Gather, craft, cook — and be ready for night';
    ctx2.font = `bold 17px ${FONT}`;
    ctx2.textAlign = 'center';
    ctx2.fillStyle = 'rgba(20,24,18,0.72)';
    const ow = ctx2.measureText(objective).width + 28;
    roundRect(ctx2, cx - ow / 2, 86, ow, 28, 14);
    ctx2.fill();
    ctx2.fillStyle = '#ffe9a8';
    ctx2.fillText(objective, cx, 101);
    // Toasts, top-right below the score.
    ctx2.textAlign = 'right';
    ctx2.font = `bold 16px ${FONT}`;
    state.toasts.forEach((t, i) => {
      ctx2.globalAlpha = Math.min(1, (4 - t.t) / 0.8);
      ctx2.fillStyle = '#ffe9a8';
      ctx2.fillText(t.text, VIEW.width - 20, 100 + i * 24);
    });
    ctx2.globalAlpha = 1;
    // Hotbar along the bottom: every resource, counted, in the world's own art.
    const slots = [
      ['wood', state.inv.wood, THEME.woodName],
      ['stone', state.inv.stone, THEME.stoneName],
      ['berry', state.inv.berry, THEME.berryName],
      ['fiber', state.inv.fiber, THEME.fiberName],
      ['fish', state.inv.fish, THEME.fishName],
      ['meat', state.inv.meat, THEME.meatName],
      ['cooked', state.inv.cooked, 'Cooked meal'],
    ];
    const slotW = 76;
    const totalW = slots.length * slotW + (slots.length - 1) * 8;
    let sx0 = (VIEW.width - totalW) / 2;
    slots.forEach(([kind, count, label], i) => {
      const x = sx0 + i * (slotW + 8);
      const y = VIEW.height - 66;
      ctx2.fillStyle = i === p.selected ? 'rgba(255,210,60,0.28)' : 'rgba(20,24,18,0.78)';
      roundRect(ctx2, x, y, slotW, 54, 10);
      ctx2.fill();
      ctx2.strokeStyle = i === p.selected ? '#ffd23c' : pal.panelEdge;
      ctx2.lineWidth = i === p.selected ? 3 : 2;
      roundRect(ctx2, x, y, slotW, 54, 10);
      ctx2.stroke();
      iconFor(ctx2, kind, x + 20, y + 27, 11);
      ctx2.fillStyle = pal.text;
      ctx2.font = `bold 20px ${FONT}`;
      ctx2.textAlign = 'left';
      ctx2.fillText(String(count), x + 36, y + 28);
      ctx2.font = `11px ${FONT}`;
      ctx2.fillStyle = pal.muted;
      ctx2.fillText(label, x + 8, y + 46);
    });
    // Build menu: four cards with their costs, greyed out when unaffordable.
    if (ui.buildMenu) {
      const cards = [
        ['fire', `${THEME.fireName}`, `${BUILD.fire.wood} ${THEME.woodName} · ${BUILD.fire.stone} ${THEME.stoneName}`, world.canBuild('fire')],
        ['trap', 'Spike trap', `${BUILD.trap.wood} ${THEME.woodName}`, world.canBuild('trap')],
        ['shelter', THEME.shelterName, `${BUILD.shelter.wood} ${THEME.woodName} · ${BUILD.shelter.fiber} ${THEME.fiberName}`, world.canBuild('shelter')],
        ['torch', 'Torch', `${BUILD.torch.wood} ${THEME.woodName} · ${BUILD.torch.fiber} ${THEME.fiberName}`, world.canBuild('torch')],
      ];
      const cw = 210;
      const ch = 64;
      const gap = 10;
      const total = cards.length * cw + (cards.length - 1) * gap;
      let bx = (VIEW.width - total) / 2;
      const by = VIEW.height - 150;
      ctx2.font = `bold 15px ${FONT}`;
      ctx2.textAlign = 'center';
      const headerText = 'BUILD — click a card, then click the ground (B to close)';
      const hw = ctx2.measureText(headerText).width + 24;
      ctx2.fillStyle = 'rgba(20,24,18,0.8)';
      roundRect(ctx2, VIEW.width / 2 - hw / 2, by - 26, hw, 24, 12);
      ctx2.fill();
      ctx2.fillStyle = pal.text;
      ctx2.fillText(headerText, VIEW.width / 2, by - 13);
      cards.forEach(([kind, name, cost, afford], i) => {
        const x = bx + i * (cw + gap);
        ctx2.globalAlpha = afford ? 1 : 0.45;
        ctx2.fillStyle = 'rgba(20,24,18,0.94)';
        roundRect(ctx2, x, by, cw, ch, 10);
        ctx2.fill();
        ctx2.strokeStyle = afford ? '#ffd23c' : pal.panelEdge;
        ctx2.lineWidth = 2;
        roundRect(ctx2, x, by, cw, ch, 10);
        ctx2.stroke();
        ctx2.fillStyle = pal.text;
        ctx2.font = `bold 17px ${FONT}`;
        ctx2.fillText(`${i + 1} · ${name}`, x + cw / 2, by + 24);
        ctx2.font = `14px ${FONT}`;
        ctx2.fillStyle = pal.muted;
        ctx2.fillText(cost, x + cw / 2, by + 48);
        ctx2.globalAlpha = 1;
      });
      ui.buildCards = cards.map(([kind], i) => ({ kind, x: bx + i * (cw + gap), y: by, w: cw, h: ch }));
    } else {
      ui.buildCards = [];
    }
    // Controls hint, bottom-right.
    ctx2.font = `14px ${FONT}`;
    ctx2.textAlign = 'right';
    const hintText = 'WASD move · Click chop / fight · E sleep · F eat · C cook · R feed fire · B build';
    const hintW = ctx2.measureText(hintText).width + 20;
    ctx2.fillStyle = 'rgba(20,24,18,0.65)';
    roundRect(ctx2, VIEW.width - 16 - hintW, VIEW.height - 90, hintW, 22, 11);
    ctx2.fill();
    ctx2.fillStyle = 'rgba(244,236,216,0.9)';
    ctx2.fillText(hintText, VIEW.width - 26, VIEW.height - 79);
    // Fishing progress.
    if (p.fishing > 0) {
      ctx2.fillStyle = 'rgba(20,24,18,0.8)';
      roundRect(ctx2, VIEW.width / 2 - 90, VIEW.height - 190, 180, 20, 10);
      ctx2.fill();
      ctx2.fillStyle = '#7fb8d8';
      roundRect(ctx2, VIEW.width / 2 - 88, VIEW.height - 188, 176 * (1 - p.fishing / 1.2), 16, 8);
      ctx2.fill();
      ctx2.fillStyle = pal.text;
      ctx2.font = `bold 13px ${FONT}`;
      ctx2.textAlign = 'center';
      ctx2.fillText('Fishing…', VIEW.width / 2, VIEW.height - 179);
    }
  }

  function drawScreen(ctx2, state, screen, best) {
    const pal = THEME.palette;
    ctx2.fillStyle = 'rgba(8,12,20,0.72)';
    ctx2.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx2.textAlign = 'center';
    if (screen === SCREEN_TITLE) {
      ctx2.fillStyle = '#ffd23c';
      ctx2.font = `bold 84px ${FONT}`;
      ctx2.fillText(THEME.name.toUpperCase(), VIEW.width / 2, 210);
      ctx2.fillStyle = pal.text;
      ctx2.font = `italic 30px ${FONT}`;
      ctx2.fillText(THEME.tagline, VIEW.width / 2, 258);
      ctx2.font = `19px ${FONT}`;
      ctx2.fillStyle = pal.muted;
      const lines = [
        `${THEME.hero} wakes in a strange wood with nothing but an axe.`,
        `Gather ${THEME.woodName.toLowerCase()} and ${THEME.stoneName.toLowerCase()}, build a ${THEME.fireName.toLowerCase()}, cook what you catch —`,
        `and when the sun goes down, the ${THEME.creatureName.toLowerCase()}s come. Survive as many nights as you can.`,
      ];
      lines.forEach((line, i) => ctx2.fillText(line, VIEW.width / 2, 320 + i * 30));
      ctx2.fillStyle = '#ffe9a8';
      ctx2.font = `bold 24px ${FONT}`;
      ctx2.fillText('Press SPACE or click to survive', VIEW.width / 2, 448);
      ctx2.fillStyle = pal.muted;
      ctx2.font = `17px ${FONT}`;
      ctx2.fillText('WASD / arrows move · mouse aims the axe · E gather & sleep · F eat · C cook · B build · Shift sprint', VIEW.width / 2, 492);
      if (best > 0) {
        ctx2.fillStyle = pal.text;
        ctx2.fillText(`Best run: ${best} days`, VIEW.width / 2, 530);
      }
    } else if (screen === SCREEN_PAUSED) {
      ctx2.fillStyle = pal.text;
      ctx2.font = `bold 56px ${FONT}`;
      ctx2.fillText('Paused', VIEW.width / 2, 330);
      ctx2.font = `20px ${FONT}`;
      ctx2.fillStyle = pal.muted;
      ctx2.fillText('Press P or Space to keep surviving', VIEW.width / 2, 380);
    } else if (screen === SCREEN_OVER) {
      ctx2.fillStyle = '#ff7a6e';
      ctx2.font = `bold 56px ${FONT}`;
      ctx2.fillText('The night took you.', VIEW.width / 2, 280);
      ctx2.fillStyle = pal.text;
      ctx2.font = `26px ${FONT}`;
      ctx2.fillText(`You survived ${state.day} ${state.day === 1 ? 'day' : 'days'} · Score ${state.score} · ${state.kills} ${THEME.creatureName}s slain`, VIEW.width / 2, 340);
      if (state.score > best) {
        ctx2.fillStyle = '#ffd23c';
        ctx2.fillText('A new best run!', VIEW.width / 2, 388);
      } else {
        ctx2.fillStyle = pal.muted;
        ctx2.fillText(`Best run: ${best} days`, VIEW.width / 2, 388);
      }
      ctx2.fillStyle = '#ffe9a8';
      ctx2.font = `bold 22px ${FONT}`;
      ctx2.fillText('Press SPACE to try again', VIEW.width / 2, 448);
    }
  }

  function draw(state, screen, ui, world, best) {
    const time = state.elapsed;
    // The howl plays once, when night first falls; the fire crackles while near one.
    if (state.howled && !lastHowl) {
      lastHowl = true;
      sfx.howl();
    }
    if (!state.howled) lastHowl = false;
    const nearFire = world.nearestFire(state.player.x, state.player.y);
    setFireLevel(nearFire && nearFire.dist < 420 ? 1 - nearFire.dist / 420 : 0);
    const cam = cameraFor(state);
    ctx.save();
    ctx.translate(-cam.x, -cam.y);
    // The sky tints the ground at dawn and dusk; at night the lighting pass darkens it.
    ctx.fillStyle = skyColor(state, world);
    ctx.fillRect(cam.x, cam.y, VIEW.width, VIEW.height);
    drawGround(ctx, cam, state);
    // A wash of sky colour over the ground at dawn and dusk, so the hour reads in the light.
    const phaseNow = world.phase();
    if (phaseNow === 'dawn' || phaseNow === 'dusk') {
      ctx.fillStyle = skyColor(state, world);
      ctx.globalAlpha = 0.22;
      ctx.fillRect(cam.x, cam.y, VIEW.width, VIEW.height);
      ctx.globalAlpha = 1;
    }
    // Everything standing on the island, back to front.
    const drawables = [];
    for (const n of state.nodes) drawables.push({ y: n.y, draw: () => drawNode(ctx, n, time) });
    for (const b of state.buildings) drawables.push({ y: b.y + 10, draw: () => drawBuilding(ctx, b, state, time) });
    for (const c of state.creatures) {
      if (c.state !== 'dead') drawables.push({ y: c.y, draw: () => drawCreature(ctx, c, time) });
    }
    drawables.push({ y: state.player.y, draw: () => drawPlayer(ctx, state.player, state, time) });
    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) d.draw();
    drawParticles(ctx, state);
    drawLighting(ctx, cam, state, world);
    ctx.restore();
    // Weather and vignette live in screen space, over the world.
    drawWeather(ctx, state, world, time);
    drawVignette(ctx);
    if (screen === SCREEN_PLAY) drawHud(ctx, state, world, ui);
    else drawScreen(ctx, state, screen, best);
    // A hurt flash at the screen's edge.
    if (state.player.hurtT > 0) {
      ctx.fillStyle = `rgba(224,72,62,${state.player.hurtT * 0.35})`;
      ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    }
  }

  return { draw, cameraFor };
}
