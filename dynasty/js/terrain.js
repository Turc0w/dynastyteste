// terrain.js — Ruído, relevo, rios e worldHeight()
import { RIVER_BANK_HEIGHT, SEA_LEVEL, state } from './config.js';
import { clamp, hash2, hashStr, makeRng, smoothstep } from './util.js';

/* ============================================================
   NOISE E RELEVO
   ============================================================ */
export function valueNoise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const h00 = (hash2(xi, yi, seed) & 0xffff) / 0xffff;
  const h10 = (hash2(xi + 1, yi, seed) & 0xffff) / 0xffff;
  const h01 = (hash2(xi, yi + 1, seed) & 0xffff) / 0xffff;
  const h11 = (hash2(xi + 1, yi + 1, seed) & 0xffff) / 0xffff;
  const hx0 = h00 + (h10 - h00) * u;
  const hx1 = h01 + (h11 - h01) * u;
  return hx0 + (hx1 - hx0) * v;
}
export function fbm(x, y, seed, octaves = 4) {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * freq, y * freq, seed + i * 1013) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}
export const seedHash = () => hashStr(state.worldSeed);

/* Rios: 1..2 por seed, com trajetórias mais naturais. */
export function rebuildRivers() {
  const s = seedHash();
  const rng = makeRng(s ^ 0x51ed270b);
  const count = 1 + Math.floor(rng() * 2);
  const rivers = [];
  for (let i = 0; i < count; i++) {
    const centerZ = (rng() - 0.5) * 160;
    const amp = 12 + rng() * 22;
    const amp2 = 4 + rng() * 10;
    const freq = 0.006 + rng() * 0.012;
    const freq2 = freq * (1.6 + rng() * 1.4);
    const phase = rng() * Math.PI * 2;
    const phase2 = rng() * Math.PI * 2;
    const tilt = (rng() - 0.5) * 0.06;
    const width = 12 + rng() * 30;
    const depth = 4.0 + rng() * 3.0;   // fundo da vala desce até ~ -4..-7
    rivers.push({ centerZ, amp, amp2, freq, freq2, phase, phase2, tilt, width, depth });
  }
  state.rivers = rivers;
}
export function riverCenterZAt(river, wx) {
  return river.centerZ
    + Math.sin(wx * river.freq + river.phase) * river.amp
    + Math.sin(wx * river.freq2 + river.phase2) * river.amp2
    + wx * river.tilt;
}

/* Altura do terreno.
   - Base do continente: relevo ascendente (ruído só soma) a partir de RIVER_BANK_HEIGHT.
   - Borda do rio (margem) fixa em RIVER_BANK_HEIGHT = 3.
   - Dentro da vala, o terreno desce até abaixo de 0 (água global cobre).
   A transição margem→continente usa smoothstep para não criar arestas duras. */
export function worldHeight(wx, wz) {
  const s = seedHash();

  // Relevo ascendente: começa em 0 e só soma (nunca negativo)
  const n1 = fbm(wx * 0.0035, wz * 0.0035, s + 7, 4);
  const n2 = fbm(wx * 0.012, wz * 0.012, s + 13, 3);
  const rawAscend = (n1 - 0.5) * 60 + (n2 - 0.5) * 15;
  const ascend = Math.max(0, rawAscend + 8) + n2 * 1.2;

  if (state.rivers.length === 0) return RIVER_BANK_HEIGHT + ascend;
  // Cada rio gera seu perfil; vale o mais baixo (contínuo mesmo com rios próximos)
  let h = Infinity;
  for (const r of state.rivers) {
    const d = Math.abs(wz - riverCenterZAt(r, wx));
    h = Math.min(h, riverProfile(r, d, ascend));
  }
  return h;
}
export function riverProfile(r, d, ascend) {
  const half = r.width * 0.5, bank = half + 3.0, blend = 15.0;
  if (d < half) {
    const centerY = RIVER_BANK_HEIGHT - r.depth;
    return centerY + (RIVER_BANK_HEIGHT - centerY) * smoothstep(d / half);
  }
  if (d < bank) return RIVER_BANK_HEIGHT;
  return RIVER_BANK_HEIGHT + smoothstep(clamp((d - bank) / blend, 0, 1)) * ascend;
}

export function inWater(wx, wz) {
  return worldHeight(wx, wz) < SEA_LEVEL;
}
export function inAnyRiver(wx, wz, margin = 0) {
  for (const r of state.rivers) {
    const zRiver = riverCenterZAt(r, wx);
    if (Math.abs(wz - zRiver) < r.width * 0.5 + margin) return true;
  }
  return false;
}
export function pushOutOfWater(pos, radius = 0.6) {
  if (!inWater(pos.x, pos.z)) return;
  let best = null, bestDist = Infinity;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    for (let d = radius; d < 16; d += 0.5) {
      const tx = pos.x + Math.cos(a) * d;
      const tz = pos.z + Math.sin(a) * d;
      if (worldHeight(tx, tz) > SEA_LEVEL + 0.05) {
        if (d < bestDist) { bestDist = d; best = { x: tx, z: tz }; }
        break;
      }
    }
  }
  if (best) { pos.x = best.x; pos.z = best.z; }
}
