// chunks.js — Malha do terreno e montagem de cada chunk
import * as THREE from 'three';
import { ASSETS, pickPalette } from './assets.js';
import { _dirt, addCityToChunk, citiesAround, inCityZone, roadStrength } from './cities.js';
import { buildColliders } from './colliders.js';
import { mergeStatic } from './merge.js';
import { CHUNK_SEGMENTS, CHUNK_SIZE, RIVER_BANK_HEIGHT, SEA_LEVEL, SKIRT_DEPTH, state } from './config.js';
import { addWorldItemsToChunk } from './roads.js';
import { fbm, seedHash, worldHeight } from './terrain.js';
import { clamp, hash2, makeRng } from './util.js';

/* ============================================================
   CHUNK
   ============================================================ */

export const _tc = new THREE.Color(), _sand = new THREE.Color(0xb8a77a), _rockC = new THREE.Color(0x8a8e86);
export function terrainColor(wx, wz, wy, s, cl, rs) {
  const n = fbm(wx * 0.01, wz * 0.01, s + 99, 2);
  _tc.setHSL(0.22 + n * 0.08, 0.38, 0.28 + n * 0.12);
  const rk = roadStrength(wx, wz, cl, rs);
  if (rk > 0) _tc.lerp(_dirt, rk * 0.9);
  _tc.lerp(_sand, clamp((SEA_LEVEL + 0.8 - wy) / 2, 0, 1));
  _tc.lerp(_rockC, clamp((wy - 18) / 20, 0, 1) * 0.7);
  return _tc;
}

export function buildChunk(cx, cz) {
  const group = new THREE.Group();
  const s = seedHash();
  const rng = makeRng(hash2(cx, cz, s));

  const originX = cx * CHUNK_SIZE;
  const originZ = cz * CHUNK_SIZE;
  const step = CHUNK_SIZE / CHUNK_SEGMENTS;

  const N = CHUNK_SEGMENTS;
  const gridX0 = Math.round(originX / step) * step;
  const gridZ0 = Math.round(originZ / step) * step;
  const heights = new Float32Array((N + 1) * (N + 1));
  for (let iz = 0; iz <= N; iz++) {
    for (let ix = 0; ix <= N; ix++) {
      const wx = gridX0 + ix * step;
      const wz = gridZ0 + iz * step;
      heights[iz * (N + 1) + ix] = worldHeight(wx, wz);
    }
  }

  const ccx = originX + CHUNK_SIZE / 2, ccz = originZ + CHUNK_SIZE / 2;
  const cityList = citiesAround(ccx, ccz).filter(c => Math.hypot(ccx - c.x, ccz - c.z) < c.radius + 50);
  const roadSegs = state.roadGrid.get(cx + ',' + cz) || [];
  const geo = new THREE.BufferGeometry();
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  for (let iz = 0; iz <= N; iz++) {
    for (let ix = 0; ix <= N; ix++) {
      const wx = gridX0 + ix * step;
      const wz = gridZ0 + iz * step;
      const wy = heights[iz * (N + 1) + ix];
      positions.push(wx, wy, wz);
      uvs.push(wx * 0.05, wz * 0.05);
      const tc = terrainColor(wx, wz, wy, s, cityList, roadSegs);
      colors.push(tc.r, tc.g, tc.b);
    }
  }
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const a = iz * (N + 1) + ix;
      const b = a + 1;
      const c = a + (N + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const palette = pickPalette(rng);
  const grassColor = new THREE.Color().setHSL(0.26, 0.4, 0.3);
  const groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const ground = new THREE.Mesh(geo, groundMat);
  ground.userData.isGround = true;
  ground.receiveShadow = true;
  group.add(ground);

  // Skirt
  const skirtPositions = [];
  const skirtIndices = [];
  let skBase = 0;
  function addSkirtSegment(wx0, wz0, y0, wx1, wz1, y1) {
    skirtPositions.push(wx0, y0, wz0, wx0, y0 - SKIRT_DEPTH, wz0);
    skirtPositions.push(wx1, y1, wz1, wx1, y1 - SKIRT_DEPTH, wz1);
    skirtIndices.push(skBase, skBase + 2, skBase + 1, skBase + 1, skBase + 2, skBase + 3);
    skBase += 4;
  }
  for (let ix = 0; ix < N; ix++) {
    const wx0 = gridX0 + ix * step, wx1 = gridX0 + (ix + 1) * step;
    const wz = gridZ0;
    addSkirtSegment(wx0, wz, heights[0 * (N + 1) + ix], wx1, wz, heights[0 * (N + 1) + ix + 1]);
  }
  for (let ix = 0; ix < N; ix++) {
    const wx0 = gridX0 + ix * step, wx1 = gridX0 + (ix + 1) * step;
    const wz = gridZ0 + CHUNK_SIZE;
    addSkirtSegment(wx0, wz, heights[N * (N + 1) + ix], wx1, wz, heights[N * (N + 1) + ix + 1]);
  }
  for (let iz = 0; iz < N; iz++) {
    const wz0 = gridZ0 + iz * step, wz1 = gridZ0 + (iz + 1) * step;
    const wx = gridX0;
    addSkirtSegment(wx, wz0, heights[iz * (N + 1) + 0], wx, wz1, heights[(iz + 1) * (N + 1) + 0]);
  }
  for (let iz = 0; iz < N; iz++) {
    const wz0 = gridZ0 + iz * step, wz1 = gridZ0 + (iz + 1) * step;
    const wx = gridX0 + CHUNK_SIZE;
    addSkirtSegment(wx, wz0, heights[iz * (N + 1) + N], wx, wz1, heights[(iz + 1) * (N + 1) + N]);
  }
  const skirtGeo = new THREE.BufferGeometry();
  skirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtPositions, 3));
  skirtGeo.setIndex(skirtIndices);
  skirtGeo.computeVertexNormals();
  const skirtMat = new THREE.MeshStandardMaterial({
    color: grassColor.clone().multiplyScalar(0.7), roughness: 1, side: THREE.DoubleSide,
  });
  const skirt = new THREE.Mesh(skirtGeo, skirtMat);
  skirt.receiveShadow = true;
  skirt.userData.noMerge = true;
  group.add(skirt);

  // Vegetação/rochas — só em terra firme (acima da margem do rio)
  const treeCount = Math.floor(rng() * 120);
  for (let i = 0; i < treeCount; i++) {
    const lx = rng() * CHUNK_SIZE, lz = rng() * CHUNK_SIZE;
    const wx = originX + lx, wz = originZ + lz;
    const wy = worldHeight(wx, wz);
    if (wy <= RIVER_BANK_HEIGHT - 0.2 || inCityZone(wx, wz)) continue;
    const tree = ASSETS.tree.build(rng, palette);
    tree.position.set(wx, wy, wz);
    tree.userData.placeholder = 'tree';
    group.add(tree);
  }
  const rockCount = Math.floor(rng() * 5);
  for (let i = 0; i < rockCount; i++) {
    const lx = rng() * CHUNK_SIZE, lz = rng() * CHUNK_SIZE;
    const wx = originX + lx, wz = originZ + lz;
    const wy = worldHeight(wx, wz);
    if (wy <= RIVER_BANK_HEIGHT - 0.2 || inCityZone(wx, wz)) continue;
    const rock = ASSETS.rock.build(rng, palette);
    rock.position.set(wx, wy, wz);
    rock.userData.placeholder = 'rock';
    group.add(rock);
  }

  addCityToChunk(group, originX, originZ);
  addWorldItemsToChunk(group, cx, cz);

  if (state.showChunkGrid) {
    const grid = new THREE.GridHelper(CHUNK_SIZE, 4, 0xffffff, 0x335588);
    grid.position.set(originX + CHUNK_SIZE / 2, 0.2, originZ + CHUNK_SIZE / 2);
    group.add(grid);
  }
  group.userData.colliders = buildColliders(group, cx, cz);   // antes do merge: lê as árvores/pedras individuais
  mergeStatic(group);                                         // junta tudo por material (poucas draw calls)
  return group;
}
