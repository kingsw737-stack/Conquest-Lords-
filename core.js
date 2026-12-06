/* Realm core: shared world generation and rules, no rendering.
   The world is generated from a seed with pure maths, so the server and every browser build the SAME terrain,
   villages, trees and monster spawns without sending any of it over the network. */
(function (root) {
'use strict';
const SEED = 20261;
const CHUNK = 32, WORLD = 1024, MACRO = 256, CELL = 4; /* chunk size, half-size of the world, settlement grid, vegetation grid */
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

/* ---------- noise ---------- */
function hash(ix, iz, s) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function vnoise(x, z, s) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, s), b = hash(ix + 1, iz, s), c = hash(ix, iz + 1, s), d = hash(ix + 1, iz + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z, s, o) {
  let t = 0, a = .5, f = 1, n = 0;
  for (let i = 0; i < o; i++) { t += a * vnoise(x * f, z * f, s + i * 101); n += a; a *= .5; f *= 2; }
  return t / n;
}

/* ---------- terrain ---------- */
const BIOMES = [
  { name: 'Beach',     col: [.84, .78, .54] },
  { name: 'Plains',    col: [.42, .68, .30] },
  { name: 'Forest',    col: [.20, .50, .22] },
  { name: 'Desert',    col: [.87, .73, .43] },
  { name: 'Taiga',     col: [.62, .76, .70] },
  { name: 'Mountains', col: [.50, .48, .46] },
  { name: 'Swamp',     col: [.30, .42, .26] }
];
/* terrain height before towns flatten the ground. Water level is 0. */
function baseHeight(x, z) {
  let h = (fbm(x * .0012, z * .0012, SEED, 4) - .38) * 70;                 /* lowlands and lake basins */
  const mt = Math.max(0, fbm(x * .003 + 50, z * .003 + 50, SEED + 7, 3) - .6) / .2; /* mountain ranges */
  if (mt > 0) h += mt * mt * 70 * (.5 + fbm(x * .02, z * .02, SEED + 8, 3));
  h += (fbm(x * .03, z * .03, SEED + 9, 3) - .5) * 8;                      /* rolling hills */
  const r = Math.abs(fbm(x * .0022 + 9, z * .0022 + 9, SEED + 11, 2) - .5); /* rivers follow this contour line */
  let rm = 1 - r / .007;
  if (rm > 0) { rm = rm * rm * (3 - 2 * rm) * (1 - smooth((h - 25) / 20)); h += (Math.min(h, -1.6) - h) * rm; }
  return h;
}
function biomeAt(x, z, h) {
  if (h < 1.3) return 0;
  if (h > 38) return 5;
  const m = fbm(x * .0025 + 200, z * .0025 + 200, SEED + 21, 3);
  const t = fbm(x * .0018 - 300, z * .0018 - 300, SEED + 23, 3) - Math.max(0, h - 12) * .004;
  if (t < .36) return 4;
  if (t > .55 && m < .5) return 3;
  if (m > .6 && h < 8) return 6;
  if (m > .5) return 2;
  return 1;
}

/* ---------- settlements (one chance per 256x256 cell) ---------- */
const SET_R = { village: 28, city: 56, castle: 22, dungeon: 12 };
const NA = ['Oak', 'Stone', 'River', 'Ash', 'Iron', 'Mist', 'Gold', 'Raven', 'Elder', 'Frost', 'Sun', 'Wolf'];
const NB = ['ford', 'haven', 'hold', 'wick', 'mere', 'gate', 'fall', 'ridge', 'brook', 'watch'];
const sCache = new Map();
function settlement(mx, mz) {
  const k = (mx + 64) * 256 + (mz + 64);
  if (sCache.has(k)) return sCache.get(k);
  const s = genSettlement(mx, mz); sCache.set(k, s); return s;
}
function genSettlement(mx, mz) {
  if (mx < -4 || mx > 3 || mz < -4 || mz > 3) return null;
  const rng = mulberry32((hash(mx, mz, SEED + 500) * 4294967296) >>> 0);
  if (rng() < .12) return null;
  const roll = rng(), type = roll < .5 ? 'village' : roll < .65 ? 'city' : roll < .85 ? 'castle' : 'dungeon';
  const R = SET_R[type];
  let x = 0, z = 0, h = 0, ok = false;
  for (let t = 0; t < 12 && !ok; t++) {
    x = mx * MACRO + 64 + rng() * 128; z = mz * MACRO + 64 + rng() * 128; h = baseHeight(x, z);
    if (h < 2.5 || h > 28) continue;
    ok = true;
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, hh = baseHeight(x + Math.cos(a) * R, z + Math.sin(a) * R);
      if (hh < .6 || Math.abs(hh - h) > 10) { ok = false; break; }
    }
  }
  if (!ok) return null;
  const name = NA[Math.floor(rng() * NA.length)] + NB[Math.floor(rng() * NB.length)];
  const b = [], rn = (a, c) => a + rng() * (c - a);
  const add = (p, bx, bz, ry, v) => b.push({ p, x: bx, z: bz, ry, v: v === undefined ? rng() : v });
  const scatter = (n, rmin, rmax, minD, pick) => {
    const pts = []; let tries = 0;
    while (pts.length < n && tries++ < 300) {
      const a = rng() * 6.2832, d = rn(rmin, rmax), px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (pts.some(q => Math.hypot(q[0] - px, q[1] - pz) < minD)) continue;
      pts.push([px, pz]); add(pick(), px, pz, Math.atan2(x - px, z - pz) + rn(-.2, .2));
    }
  };
  if (type === 'village') {
    add('well', x, z, 0, 0);
    scatter(7 + Math.floor(rng() * 5), 9, R * .85, 9, () => rng() < .15 ? 'hall' : 'house');
  } else if (type === 'city') {
    add('keep', x, z, 0, 0);
    scatter(22, 18, R * .7, 8, () => rng() < .12 ? 'hall' : 'house');
    const segs = 18, Rw = R * .8, len = 2 * Math.PI * Rw / segs + .5;
    for (let k = 1; k < segs; k++) {
      const th = k * 2 * Math.PI / segs;
      add('wall', x + Math.cos(th) * Rw, z + Math.sin(th) * Rw, -th - Math.PI / 2, len);
    }
    for (let k = 0; k < segs; k += 3) { const th = (k + .5) * 2 * Math.PI / segs; add('tower', x + Math.cos(th) * Rw, z + Math.sin(th) * Rw, 0, 0); }
  } else if (type === 'castle') {
    add('keep', x, z, 0, 0);
    for (const sx of [-14, 14]) for (const sz of [-14, 14]) add('tower', x + sx, z + sz, 0, 0);
    add('wall', x, z - 14, 0, 28); add('wall', x - 14, z, Math.PI / 2, 28); add('wall', x + 14, z, Math.PI / 2, 28);
    add('wall', x - 9.5, z + 14, 0, 9); add('wall', x + 9.5, z + 14, 0, 9); /* gate gap on the south side */
  } else {
    add('portal', x, z, rng() * 6.28, 0);
    for (let k = 0; k < 6; k++) { const a = k * 1.047 + rng() * .5, d = rn(5, 9); add('pillar', x + Math.cos(a) * d, z + Math.sin(a) * d, rng() * 6.28, rng()); }
  }
  return { type, x, z, h, r: R, name, buildings: b };
}
function nearSettlements(x, z) {
  const mx = Math.floor(x / MACRO), mz = Math.floor(z / MACRO), out = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const s = settlement(mx + dx, mz + dz); if (s) out.push(s); }
  return out;
}
/* final terrain height: base terrain, flattened under towns so buildings sit on level ground */
function heightAt(x, z) {
  let h = baseHeight(x, z);
  const mx = Math.floor(x / MACRO), mz = Math.floor(z / MACRO);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const s = settlement(mx + dx, mz + dz); if (!s) continue;
    const d = Math.hypot(x - s.x, z - s.z), inner = s.r * .85;
    if (d < inner + 20) h += (s.h - h) * (d <= inner ? 1 : 1 - smooth((d - inner) / 20));
  }
  return h;
}

/* ---------- monsters ---------- */
const MONSTERS = {
  crab: { name: 'Giant Crab', speed: 1.2 }, goblin: { name: 'Goblin', speed: 1.6 }, wolf: { name: 'Wolf', speed: 2.6 },
  scorpion: { name: 'Scorpion', speed: 1.8 }, frostwolf: { name: 'Frost Wolf', speed: 2.6 }, golem: { name: 'Rock Golem', speed: 1.0 },
  lurker: { name: 'Bog Lurker', speed: 1.2 }, skeleton: { name: 'Skeleton', speed: 1.5 }
};
function monsterFor(bi, h) { return [ 'crab', 'goblin', 'wolf', 'scorpion', 'frostwolf', h > 30 ? 'golem' : 'wolf', 'lurker' ][bi]; }

/* ---------- chunk contents: trees, rocks, ore, fishing spots, buildings, monster spawns ---------- */
const fCache = new Map();
function chunkFeatures(cx, cz) {
  const key = cx + ',' + cz;
  if (fCache.has(key)) return fCache.get(key);
  const x0 = cx * CHUNK, z0 = cz * CHUNK;
  const rng = mulberry32((hash(cx, cz, SEED + 900) * 4294967296) >>> 0);
  const sets = nearSettlements(x0 + CHUNK / 2, z0 + CHUNK / 2);
  const keepout = (x, z, e) => sets.some(s => Math.hypot(x - s.x, z - s.z) < s.r + e);
  const f = { cx, cz, trees: [], rocks: [], ores: [], fish: [], buildings: [], spawns: [] };
  const TD = [0, .10, .50, .03, .32, .07, .22], RD = [.04, .03, .03, .10, .08, .18, .02], TK = [0, 0, 0, 2, 1, 1, 3];
  for (let j = 0; j < CHUNK / CELL; j++) for (let i = 0; i < CHUNK / CELL; i++) {
    const x = x0 + (i + .15 + rng() * .7) * CELL, z = z0 + (j + .15 + rng() * .7) * CELL, r3 = rng(), r4 = rng(), r5 = rng();
    const h = heightAt(x, z);
    if (h < .1) { if (h > -2 && h < -.3 && r3 < .04) f.fish.push({ x, z }); continue; }
    if (keepout(x, z, 5)) continue;
    if (Math.abs(heightAt(x + 1.5, z) - h) / 1.5 > .8) continue;
    const bi = biomeAt(x, z, h), td = (bi === 5 && h > 48) ? 0 : TD[bi];
    if (r3 < td) f.trees.push({ x, z, y: h, k: bi === 2 && r4 < .25 ? 1 : TK[bi], s: .8 + r4 * .7, r: r5, v: r4 });
    else if (r3 < td + RD[bi]) {
      if (bi === 5 && r4 < .3) f.ores.push({ x, z, y: h, t: h > 55 ? 'gold' : h > 42 ? 'iron' : r4 < .15 ? 'copper' : 'coal', s: 1, r: r5 });
      else f.rocks.push({ x, z, y: h, s: .6 + r4 * 1.1, r: r5, v: r4 });
    }
  }
  const ns = Math.floor(rng() * 3);
  for (let k = 0; k < ns; k++) {
    const x = x0 + rng() * CHUNK, z = z0 + rng() * CHUNK, h = heightAt(x, z);
    if (h < .6 || keepout(x, z, 22)) continue;
    const bi = biomeAt(x, z, h);
    f.spawns.push({ x, z, type: monsterFor(bi, h), lvl: 1 + Math.floor(Math.hypot(x, z) / 160) + (bi === 5 ? 2 : 0) });
  }
  for (const s of sets) {
    for (const b of s.buildings) if (Math.floor(b.x / CHUNK) === cx && Math.floor(b.z / CHUNK) === cz) f.buildings.push({ p: b.p, x: b.x, z: b.z, y: heightAt(b.x, b.z) - .3, ry: b.ry, v: b.v });
    if (s.type === 'dungeon' && Math.floor(s.x / CHUNK) === cx && Math.floor(s.z / CHUNK) === cz)
      for (let k = 0; k < 4; k++) { const a = k * 1.57 + .7; f.spawns.push({ x: s.x + Math.cos(a) * 9, z: s.z + Math.sin(a) * 9, type: 'skeleton', lvl: 4 }); }
  }
  if (fCache.size > 600) { let n = 0; for (const k of fCache.keys()) { fCache.delete(k); if (++n > 150) break; } }
  fCache.set(key, f);
  return f;
}

/* ---------- movement ---------- */
function walkable(x, z) { return Math.abs(x) < WORLD && Math.abs(z) < WORLD && heightAt(x, z) > -2; } /* deep lake water blocks, rivers can be waded */
let spawnCache = null;
function spawnPoint() {
  if (spawnCache) return spawnCache;
  let best = null, bd = 1e9;
  for (let mx = -4; mx <= 3; mx++) for (let mz = -4; mz <= 3; mz++) {
    const s = settlement(mx, mz);
    if (s && (s.type === 'village' || s.type === 'city')) { const d = Math.hypot(s.x, s.z); if (d < bd) { bd = d; best = s; } }
  }
  spawnCache = best ? { x: best.x + 4, z: best.z + 4 } : { x: 0, z: 0 };
  return spawnCache;
}

const Core = {
  SEED, CHUNK, WORLD, MACRO, CELL, SPEED: 5, TICK_MS: 100, BIOMES, MONSTERS, SET_R,
  hash, mulberry32, fbm, clamp, smooth, baseHeight, heightAt, biomeAt, nearSettlements, chunkFeatures, walkable, spawnPoint,
  num(v) { return (typeof v === 'number' && isFinite(v)) ? v : 0; },
  r2(v) { return Math.round(v * 100) / 100; },
  clampWorld(v) { return clamp(v, -WORLD + 1, WORLD - 1); },
  cleanName(s) { return String(s || '').replace(/[^\w ]/g, '').trim().slice(0, 16) || 'Wanderer'; },
  cleanChat(s) { return String(s || '').trim().slice(0, 120); },
  /* move p (x, z) toward its target (tx, tz); stops at deep water and the world edge */
  step(p, dt, speed) {
    const dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz);
    if (d < 1e-6) return;
    const s = (speed || Core.SPEED) * dt;
    const nx = d <= s ? p.tx : p.x + dx / d * s, nz = d <= s ? p.tz : p.z + dz / d * s;
    if (walkable(nx, nz)) { p.x = nx; p.z = nz; } else { p.tx = p.x; p.tz = p.z; }
  }
};
if (typeof module !== 'undefined' && module.exports) module.exports = Core; else root.Core = Core;
})(typeof self !== 'undefined' ? self : this);
