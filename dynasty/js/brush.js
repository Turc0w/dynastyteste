// brush.js — Pincel de objetos
import * as THREE from 'three';
import { ASSETS, pickPalette } from './assets.js';
import { RIVER_BANK_HEIGHT, state } from './config.js';
import { seedHash, worldHeight } from './terrain.js';
import { hash2, makeRng } from './util.js';

/* ============================================================
   PINCEL
   ============================================================ */
export function placeAtCursor(event) {
  const rect = state.renderer.domElement.getBoundingClientRect();
  state.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  state.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  state.raycaster.setFromCamera(state.pointer, state.camera);

  const targets = [];
  for (const [, entry] of state.chunks) {
    entry.group.traverse(o => { if (o.isMesh && o.userData.isGround) targets.push(o); });
  }
  const hits = state.raycaster.intersectObjects(targets, false);
  let hitPoint;
  if (hits.length > 0) hitPoint = hits[0].point;
  else {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -state.player.position.y);
    const p = new THREE.Vector3();
    if (!state.raycaster.ray.intersectPlane(plane, p)) return;
    hitPoint = p;
  }

  const n = state.brushSize;
  const diskRadius = n <= 1 ? 0 : Math.sqrt(n) * 1.4;
  const s = seedHash();

  for (let i = 0; i < n; i++) {
    let wx, wz;
    if (n === 1) { wx = hitPoint.x; wz = hitPoint.z; }
    else {
      const ang = Math.random() * Math.PI * 2;
      const rr = Math.sqrt(Math.random()) * diskRadius;
      wx = hitPoint.x + Math.cos(ang) * rr;
      wz = hitPoint.z + Math.sin(ang) * rr;
    }
    const wy = worldHeight(wx, wz);
    if (wy <= RIVER_BANK_HEIGHT - 0.2) continue;
    const rng = makeRng(hash2(Math.floor(wx), Math.floor(wz), s));
    const palette = pickPalette(rng);
    let obj;
    if (state.brushMode === 'tree') obj = ASSETS.tree.build(rng, palette);
    else if (state.brushMode === 'rock') obj = ASSETS.rock.build(rng, palette);
    else return;
    obj.position.set(wx, wy, wz);
    obj.userData.placeholder = state.brushMode;
    state.placedGroup.add(obj);
    state.placedObjects.push(obj);
  }
}
