// water.js — Plano de água global
import * as THREE from 'three';
import { SEA_LEVEL, WORLD_LIMIT, state } from './config.js';

/* ============================================================
   ÁGUA GLOBAL EM y = SEA_LEVEL (2)
   ============================================================ */
export function ensureWaterPlane() {
  if (state.waterMesh) return;
  const size = WORLD_LIMIT * 2 + 200;
  const geo = new THREE.PlaneGeometry(size, size, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x3a78b8, roughness: 0.15, metalness: 0.3,
    transparent: true, opacity: 0.86,
    side: THREE.DoubleSide, emissive: 0x0a2a4a, emissiveIntensity: 0.15,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, SEA_LEVEL, 0);
  mesh.receiveShadow = false;
  mesh.renderOrder = 1;
  mesh.userData.placeholder = 'water-plane';
  state.scene.add(mesh);
  state.waterMesh = mesh;
}
