/* loop.js - Loop principal: movimento, câmera e render */
import * as THREE from 'three';
import { cameraFocus } from './camera.js';
import { updateDayNight } from './daynight.js';
import { updateMinimap } from './minimap.js';
import { bridgeAt, walkable } from './cities.js';
import { nearColliders, pushOutColliders } from './colliders.js';
import { BASE_SPEED, WORLD_LIMIT, state } from './config.js';
import { updateHUD } from './hud.js';
import { updateStreaming } from './streaming.js';
import { worldHeight } from './terrain.js';
import { clamp } from './util.js';
import { updateNet } from './net.js';

/* ============================================================
   LOOP
   ============================================================ */
let lastStreamUpdate = 0;
export function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(state.clock.getDelta(), 0.05);
  const now = performance.now();

  if (!state.gameStarted) {
    state.renderer.render(state.scene, state.camera);
    return;
  }

  const speed = BASE_SPEED * state.speedMultiplier * (state.keys['shift'] ? 3 : 1);   // Shift = correr
  const forward = new THREE.Vector3(-Math.sin(state.camYaw), 0, -Math.cos(state.camYaw));
  const right = new THREE.Vector3(Math.cos(state.camYaw), 0, -Math.sin(state.camYaw));
  const move = new THREE.Vector3();
  if (state.keys['w']) move.add(forward);
  if (state.keys['s']) move.sub(forward);
  if (state.keys['d']) move.add(right);
  if (state.keys['a']) move.sub(right);
  if (move.lengthSq() > 0) {
    move.normalize();
    const total = speed * dt;
    const steps = Math.max(1, Math.ceil(total / 0.75));
    const stepLen = total / steps;
    const cols = nearColliders(state.playerPos);
    for (let i = 0; i < steps; i++) {
      const prevX = state.playerPos.x, prevZ = state.playerPos.z;
      state.playerPos.x = clamp(prevX + move.x * stepLen, -WORLD_LIMIT, WORLD_LIMIT);
      state.playerPos.z = clamp(prevZ + move.z * stepLen, -WORLD_LIMIT, WORLD_LIMIT);
      if (state.riverCollision && !walkable(state.playerPos.x, state.playerPos.z)) {
        if (walkable(state.playerPos.x, prevZ)) {
          state.playerPos.z = prevZ;
        } else if (walkable(prevX, state.playerPos.z)) {
          state.playerPos.x = prevX;
        } else {
          state.playerPos.x = prevX;
          state.playerPos.z = prevZ;
        }
      }
      pushOutColliders(state.playerPos, cols);
    }
  }

  const terrainY = bridgeAt(state.playerPos.x, state.playerPos.z) ?? worldHeight(state.playerPos.x, state.playerPos.z);
  state.playerPos.y = terrainY;
  state.player.position.copy(state.playerPos);
  state.player.position.y += 0.85;
  updateDayNight(dt);                                           // sol, lua, céu e janelas (posiciona o sol)

  if (now - lastStreamUpdate > 80) {
    lastStreamUpdate = now;
    updateStreaming(2);
  }

  const focus = cameraFocus();
  const offset = new THREE.Vector3(
    Math.sin(state.camYaw) * Math.cos(state.camPitch),
    Math.sin(state.camPitch),
    Math.cos(state.camYaw) * Math.cos(state.camPitch)
  ).multiplyScalar(state.camDist);
  state.camera.position.copy(focus).add(offset);
  state.camera.lookAt(focus);

  updateHUD();
  updateNet(dt);
  updateMinimap(now);
  state.renderer.render(state.scene, state.camera);
}
