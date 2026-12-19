// world.js — the Ember Isles: procedural islands, sea, town, pines and the home runway.
// Everything is a pure function of position (plus seeded scatter), so the archipelago is
// identical on every load and in every screenshot.

// Small deterministic PRNG (mulberry32) for scatter placement.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Value noise over a hashed lattice, smoothed; used for ridges and coastline detail.
function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export function noise2(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}
function fbm(x, z) {
  return noise2(x, z) * 0.55 + noise2(x * 2.13 + 7.3, z * 2.13 - 3.1) * 0.3 + noise2(x * 4.7 - 2.2, z * 4.7 + 5.9) * 0.15;
}

// Island peaks: centre, radius, summit height (metres). The home island holds the runway.
export const ISLANDS = [
  { x: 0, z: 600, r: 2600, h: 155, name: 'Emberholm' },
  { x: 3400, z: 2600, r: 2100, h: 330, name: 'Cindervale' },
  { x: -3600, z: 3200, r: 1900, h: 280, name: 'Gullspire' },
  { x: 1500, z: 6200, r: 2400, h: 390, name: 'Ashen Crown' },
  { x: -2600, z: -1800, r: 1700, h: 190, name: 'Lantern Cay' },
  { x: 4200, z: -1400, r: 1800, h: 240, name: 'Saltwind' },
  { x: -800, z: 9800, r: 2600, h: 430, name: 'Far Ember' },
  { x: 6800, z: 5600, r: 2200, h: 310, name: 'Vesper Rock' },
  { x: -7000, z: 7000, r: 2400, h: 360, name: 'Mistral' },
  { x: 900, z: -5200, r: 2000, h: 220, name: 'South Shoal' },
];

// Home runway: a north-facing strip on Emberholm, flattened into the hillside.
export const RUNWAY = { x: 0, z: 900, heading: 0, length: 1100, width: 64, elevation: 26 };
export const SEA_LEVEL = 0;

// Raw island height before the runway flattening.
function islandHeight(x, z) {
  let best = -46; // seabed
  for (const isl of ISLANDS) {
    const dx = x - isl.x, dz = z - isl.z;
    const d2 = dx * dx + dz * dz;
    const rr = isl.r * 1.35;
    if (d2 > rr * rr) continue;
    const d = Math.sqrt(d2) / isl.r;
    // Smooth cone with a ridged crest so summits read as rock, not scoops of ice cream.
    const cone = Math.max(0, 1 - d);
    const ridge = 0.72 + 0.55 * fbm(x / 620 + isl.x * 0.001, z / 620 - isl.z * 0.001);
    const h = isl.h * Math.pow(cone, 1.45) * ridge - 14 * d;
    if (h > best) best = h;
  }
  // Gentle swell on the seabed so shallow water has shape and colour bands.
  best += (fbm(x / 900, z / 900) - 0.5) * 10;
  return best;
}

// Terrain height in metres at a world position (exact, analytic).
function rawTerrainHeight(x, z) {
  let h = islandHeight(x, z);
  // Flatten a generous apron around the runway so approaches are fair and the strip sits level.
  const dx = Math.abs(x - RUNWAY.x);
  const dz = Math.abs(z - RUNWAY.z);
  const ax = RUNWAY.width * 3.4, az = RUNWAY.length * 0.72;
  if (dx < ax && dz < az) {
    const tx = 1 - Math.max(0, (dx - RUNWAY.width * 1.1) / (ax - RUNWAY.width * 1.1));
    const tz = 1 - Math.max(0, (dz - RUNWAY.length * 0.52) / (az - RUNWAY.length * 0.52));
    const t = Math.min(tx, tz);
    const smooth = t * t * (3 - 2 * t);
    h = h + (RUNWAY.elevation - h) * smooth;
  }
  // Carve a shallow approach valley north and south of the strip so final
  // approach is a glide over falling ground, not a dive into a bowl.
  if (Math.abs(x) < 340 && z > -1100 && z < 2100) {
    const beyond = Math.max(0, (RUNWAY.z - RUNWAY.length / 2) - z, z - (RUNWAY.z + RUNWAY.length / 2));
    const profile = RUNWAY.elevation + beyond * 0.035;
    const lat = 1 - Math.max(0, (Math.abs(x) - 120) / 220);
    const smooth = lat * lat * (3 - 2 * lat);
    if (h > profile) h = h + (profile - h) * smooth;
  }
  // Harbour town terrace east of the strip: gentle ground for streets and roofs.
  {
    const dx = (x - 640) / 560, dz = (z - 900) / 780;
    const d = dx * dx + dz * dz;
    if (d < 1) {
      const t = 1 - d;
      const smooth = t * t * (3 - 2 * t);
      h = h + (Math.min(h, 52) - h) * smooth * 0.85;
    }
  }
  return h;
}

// The analytic height is sampled once into a heightmap; the renderer then reads
// bilinear heights from the map, which keeps the frame rate high on any machine.
const MAP = { x0: -9800, z0: -7800, step: 45, nx: 436, nz: 456, data: null };
{
  MAP.data = new Float32Array(MAP.nx * MAP.nz);
  for (let j = 0; j < MAP.nz; j++) {
    for (let i = 0; i < MAP.nx; i++) {
      MAP.data[j * MAP.nx + i] = rawTerrainHeight(MAP.x0 + i * MAP.step, MAP.z0 + j * MAP.step);
    }
  }
}

export function terrainHeight(x, z) {
  const fx = (x - MAP.x0) / MAP.step;
  const fz = (z - MAP.z0) / MAP.step;
  if (fx < 0 || fz < 0 || fx > MAP.nx - 1.001 || fz > MAP.nz - 1.001) return rawTerrainHeight(x, z);
  const ix = Math.floor(fx), iz = Math.floor(fz);
  const tx = fx - ix, tz = fz - iz;
  const a = MAP.data[iz * MAP.nx + ix];
  const b = MAP.data[iz * MAP.nx + ix + 1];
  const c = MAP.data[(iz + 1) * MAP.nx + ix];
  const d = MAP.data[(iz + 1) * MAP.nx + ix + 1];
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
}

// Is this point on the paved strip (with a small margin for forgiving touchdowns)?
export function onRunway(x, z, margin = 6) {
  return Math.abs(x - RUNWAY.x) <= RUNWAY.width / 2 + margin &&
    Math.abs(z - RUNWAY.z) <= RUNWAY.length / 2 + margin;
}

// ---- Seeded scatter: pines on the slopes, houses in the harbour town, clouds aloft. ----
function scatter(count, seed, accept) {
  const rand = rng(seed);
  const out = [];
  let guard = count * 40;
  while (out.length < count && guard-- > 0) {
    const isl = ISLANDS[Math.floor(rand() * ISLANDS.length)];
    const ang = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * isl.r * 0.92;
    const x = isl.x + Math.cos(ang) * rad;
    const z = isl.z + Math.sin(ang) * rad;
    const y = terrainHeight(x, z);
    const item = accept(x, z, y, rand);
    if (item) out.push(item);
  }
  return out;
}

export const PINES = scatter(1500, 1234567, (x, z, y, rand) => {
  if (y < 7 || y > 175 || onRunway(x, z, 90)) return null;
  if (noise2(x / 480, z / 480) < 0.42) return null; // forest stands, not confetti
  return { x, z, y, s: 9 + rand() * 13, tone: rand() };
});

// Harbour town clustered east of the runway, windows lit for the dusk courier run.
export const HOUSES = (() => {
  const rand = rng(987654);
  const out = [];
  for (let i = 0; i < 420 && out.length < 150; i++) {
    const x = 260 + rand() * 760;
    const z = 240 + rand() * 1250;
    const y = terrainHeight(x, z);
    if (y < 4 || y > 110) continue;
    out.push({ x, z, y, w: 16 + rand() * 22, h: 10 + rand() * 20, lit: rand(), roof: rand() });
  }
  return out;
})();

// Lighthouse on the point south of the strip — the courier's home beacon.
export const LIGHTHOUSE = { x: -420, z: -260, y: 0 };
LIGHTHOUSE.y = Math.max(6, terrainHeight(LIGHTHOUSE.x, LIGHTHOUSE.z));

// Cloud puffs drifting in two decks; positions wrap around the flying area.
export const CLOUDS = (() => {
  const rand = rng(424242);
  const out = [];
  for (let i = 0; i < 84; i++) {
    out.push({
      x: -9000 + rand() * 18000,
      z: -7000 + rand() * 18000,
      y: 640 + rand() * 520,
      r: 140 + rand() * 330,
      shade: rand(),
    });
  }
  return out;
})();

// Terrain palette by height and slope, in the game's dusk-ember art direction.
export function terrainColour(h, slope, x, z) {
  const n = noise2(x / 260, z / 260);
  if (h < 1.2) {
    // Sea: deep teal offshore, bright shallows over the sand shelf, foam at the waterline.
    const depth = h + (n - 0.5) * 9;
    if (depth > -2.5) return [196, 226, 214];
    if (depth > -12) return [64, 165, 178];
    if (depth > -28) return [34, 116, 158];
    return [22, 82, 128];
  }
  if (h < 5) return [232, 203, 148];                       // ember sand
  if (slope > 1.55) return h > 210 ? [226, 230, 238] : [122, 108, 104]; // rock / snowcap
  if (h > 235) return [238, 240, 244];                     // summit snow
  if (h > 150) return [128, 118, 112];                     // bare high rock
  if (h > 95) return n > 0.5 ? [82, 116, 72] : [76, 110, 70];   // pine slopes
  if (h > 42) return n > 0.5 ? [100, 146, 76] : [94, 140, 73];  // meadow
  return n > 0.5 ? [122, 168, 86] : [114, 160, 81];        // coastal grass
}
