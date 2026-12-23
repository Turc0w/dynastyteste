// camera.js — Modos de câmera (Ctrl+1 livre / Ctrl+2 ação)
import * as THREE from 'three';
import { state } from './config.js';
import { animate } from './loop.js';
import { clamp } from './util.js';

/* ============================================================
   MODOS DE CÂMERA — Ctrl+1: livre · Ctrl+2: ação (sobre o ombro direito)
   ============================================================ */
export const CAM_TRANSITION = 1.5;                                    // segundos
export const CAM_ACTION = { dist: 4.2, pitch: 0.22, shoulder: 1.1, up: 1.6 };   // ajuste a gosto
export const camFx = { mode: 'free', k: 0, active: false, t0: 0, k0: 0, from: null, to: null, saved: { dist: 55, pitch: Math.PI / 4 } };

export function setCamMode(mode) {
  if (mode === camFx.mode) return;
  if (mode === 'action') camFx.saved = { dist: state.camDist, pitch: state.camPitch };   // lembra a câmera livre
  camFx.mode = mode; camFx.active = true; camFx.t0 = performance.now(); camFx.k0 = camFx.k;
  camFx.from = { dist: state.camDist, pitch: state.camPitch };
  camFx.to = mode === 'action' ? { dist: CAM_ACTION.dist, pitch: CAM_ACTION.pitch } : camFx.saved;
}
// Chamada a cada quadro pelo animate(): faz a transição e devolve o ponto que a câmera olha
export function cameraFocus() {
  const f = camFx;
  if (f.active) {
    const p = clamp((performance.now() - f.t0) / (CAM_TRANSITION * 1000), 0, 1), e = p * p * (3 - 2 * p);   // suavizado
    state.camDist = f.from.dist + (f.to.dist - f.from.dist) * e;
    state.camPitch = f.from.pitch + (f.to.pitch - f.from.pitch) * e;
    f.k = f.k0 + ((f.mode === 'action' ? 1 : 0) - f.k0) * e;
    if (p >= 1) f.active = false;
  }
  const right = new THREE.Vector3(Math.cos(state.camYaw), 0, -Math.sin(state.camYaw));
  return state.player.position.clone()
    .add(new THREE.Vector3(0, 1.2 + (CAM_ACTION.up - 1.2) * f.k, 0))
    .addScaledVector(right, CAM_ACTION.shoulder * f.k);          // deslocamento para o ombro direito
}
addEventListener('keydown', e => {
  if (!e.ctrlKey || e.repeat) return;
  if (e.code === 'Digit1') { e.preventDefault(); setCamMode('free'); }
  else if (e.code === 'Digit2') { e.preventDefault(); setCamMode('action'); }
});
// no modo ação o zoom pela roda fica desligado (a distância é fixa)
addEventListener('wheel', e => { if (camFx.mode === 'action' && e.target === state.renderer.domElement) e.stopPropagation(); }, { capture: true, passive: false });
