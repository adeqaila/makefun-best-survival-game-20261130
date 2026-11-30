// Frostfall — theme and tuning for one survival game. Every number and colour
// lives here, so a new theme is a new config, not a new game. The playfield is a
// fixed 1280x720 logical view; the renderer scales it to the window, so no rule
// below depends on the screen size.

export const THEME = {
  name: 'Frostfall',
  tagline: 'Survive the White Night',
  hero: 'Sella, a lost trapper',
  // What the player gathers, builds and fears — the game's own names.
  woodName: 'Pinewood',
  stoneName: 'Granite',
  berryName: 'Snowberries',
  fiberName: 'Moss',
  fishName: 'Icefish',
  meatName: 'Fang meat',
  creatureName: 'Icefang',
  alphaName: 'Wintermaw, the alpha',
  fireName: 'Hearthfire',
  shelterName: 'Snow den',
  // Systems the theme switches on or off.
  fishing: true,
  alpha: true,
  coldRate: 3.0, // health lost per second at night, away from fire
  weatherKind: 'snow', // rain | snow | embers | spores
  dayLength: 150, // seconds per day: dawn 15, day 60, dusk 20, night 55
  palette: {
    skyDawn: '#e8b08a', skyDay: '#a8c8e0', skyDusk: '#d88a6a', skyNight: '#0a1220',
    ground: '#dfe8f0', groundAlt: '#c8d4e0', dirt: '#b8a890', water: '#6a9ab8',
    tree: '#2e5a44', treeDark: '#1e4030', treeTrunk: '#5a4030',
    rock: '#a8b0b8', bush: '#3a6a4a', berry: '#c94a5a',
    player: '#f2c14e', playerDark: '#b98a2e', playerCloth: '#7a3e3e',
    wolf: '#8a94a8', wolfDark: '#5a6478', alpha: '#3a4258',
    fire: '#ff9a3c', fireCore: '#ffd23c', ember: '#ff6b35',
    panel: '#20262e', panelEdge: '#5a6a7a', text: '#f4f0e8', muted: '#a8b0b8',
    hp: '#e0483e', hunger: '#f2a93c', stamina: '#7ec850',
  },
};

export const WORLD = { width: 2400, height: 1600 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

export const PLAYER = {
  radius: 15,
  speed: 215,
  sprintSpeed: 305,
  maxHp: 100,
  maxHunger: 100,
  hungerPerSecond: 0.42,
  sprintHungerPerSecond: 0.85,
  starvePerSecond: 2,
  attackRange: 62,
  attackCooldown: 0.38,
  attackDamage: 12,
};

export const NODE = {
  tree: { hp: 3, yieldWood: 1 },
  rock: { hp: 3, yieldStone: 1 },
  bush: { hp: 2, yieldBerry: 1 },
  fiber: { hp: 1, yieldFiber: 2 },
  shroom: { hp: 1, yieldBerry: 1 },
};

/** Build recipes: what a structure costs and what it does. */
export const BUILD = {
  fire: { wood: 5, stone: 3, light: 270, warmth: 320, fuelSeconds: 120, label: 'Campfire' },
  trap: { wood: 3, stone: 0, damage: 30, label: 'Spike trap' },
  shelter: { wood: 8, stone: 0, fiber: 4, label: 'Lean-to shelter' },
  torch: { wood: 1, stone: 0, fiber: 1, light: 170, label: 'Torch' },
};

export const WOLF = {
  hp: 30, speed: 152, bite: 12, biteCooldown: 0.9, fleeFromFire: 150, meat: 2,
};
export const ALPHA = {
  hp: 95, speed: 172, bite: 20, biteCooldown: 0.8, fleeFromFire: 85, meat: 4,
};

/** Food values: [hunger restored, health restored]. Raw food is weak; cooking at a fire makes a proper meal. */
export const FOOD = {
  berry: [9, 0], fish: [14, 2], meat: [6, -2],
  cooked: [26, 6],
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best run is kept between visits (this browser only). */
export const BEST_KEY = 'frostfall.best';
