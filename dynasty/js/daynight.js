// daynight.js — Ciclo dia/noite: sol, lua, céu, neblina, estrelas e janelas acesas
import * as THREE from 'three';
import { WIN_MAT } from './cities.js';
import { state } from './config.js';
import { clamp, smoothstep } from './util.js';

/* ============================================================
   CICLO DIA / NOITE
   ============================================================ */
const DAY_SECONDS = 720;                       // 12 min reais = 24 h do jogo (velocidade 1×)
const SPEEDS = [1, 6, 30];
const SKY = [[0, '#060a16'], [4.5, '#0a1022'], [5.5, '#5a4a6e'], [6.3, '#f09a70'], [7.5, '#9fc2e8'],
  [16.5, '#9fc2e8'], [17.8, '#f08c5c'], [18.8, '#6a4a6a'], [20, '#0a1022'], [24, '#060a16']].map(([h, c]) => [h, new THREE.Color(c)]);
const _a = new THREE.Color(), _sunWarm = new THREE.Color(0xff9a55), _sunDay = new THREE.Color(0xfff0d0);
const _hemiDay = new THREE.Color(0xcfe0ff), _hemiNight = new THREE.Color(0x2a3a6a);
let moon = null, stars = null, speedIdx = 0, lastUi = 0;

function skyAt(h, out) {
  for (let i = 0; i < SKY.length - 1; i++) {
    const [h0, c0] = SKY[i], [h1, c1] = SKY[i + 1];
    if (h >= h0 && h <= h1) return out.copy(c0).lerp(c1, (h - h0) / (h1 - h0));
  }
  return out.copy(SKY[0][1]);
}

export function initDayNight() {
  moon = new THREE.DirectionalLight(0x8fa8ff, 0);
  state.scene.add(moon); state.scene.add(moon.target);
  const n = 700, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {                // estrelas no hemisfério superior
    const u = Math.random(), v = Math.random() * 0.95 + 0.05, th = u * Math.PI * 2, r = Math.sqrt(1 - v * v);
    pos.set([Math.cos(th) * r * 600, v * 600, Math.sin(th) * r * 600], i * 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  stars.frustumCulled = false;
  state.scene.add(stars);

  // controles do painel
  const slider = document.getElementById('timeSlider'), pause = document.getElementById('btnTimePause'), spd = document.getElementById('btnTimeSpeed');
  if (slider) slider.oninput = () => { state.time = parseFloat(slider.value); };
  if (pause) pause.onclick = () => { state.timePaused = !state.timePaused; pause.textContent = state.timePaused ? 'Retomar tempo' : 'Pausar tempo'; };
  if (spd) spd.onclick = () => { speedIdx = (speedIdx + 1) % SPEEDS.length; state.timeSpeed = SPEEDS[speedIdx]; spd.textContent = 'Velocidade: ' + SPEEDS[speedIdx] + '×'; };
}

export function fmtTime(h) {
  const hh = Math.floor(h) % 24, mm = Math.floor((h % 1) * 60);
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}

// Chamada a cada quadro pelo loop
export function updateDayNight(dt) {
  if (!moon) return;
  if (!state.timePaused) state.time = (state.time + dt * 24 / DAY_SECONDS * state.timeSpeed) % 24;
  const h = state.time, a = (h - 6) / 12 * Math.PI;           // 0 = nascer do sol (leste), π/2 = meio-dia, π = pôr do sol
  const elev = Math.sin(a), dayK = smoothstep(clamp((elev + 0.08) / 0.4, 0, 1)), nightK = 1 - dayK;
  const p = state.playerPos, dir = new THREE.Vector3(Math.cos(a) * 0.9, elev, 0.35).normalize();

  state.sun.position.copy(p).addScaledVector(dir, 120); state.sun.target.position.copy(p);
  state.sun.intensity = 1.5 * dayK;
  state.sun.color.copy(_sunWarm).lerp(_sunDay, smoothstep(clamp(elev / 0.5, 0, 1)));   // sol alaranjado perto do horizonte
  moon.position.copy(p).addScaledVector(dir, -120); moon.target.position.copy(p);
  moon.intensity = 0.38 * nightK * clamp(-elev * 4 + 0.6, 0.3, 1);
  if (state.hemi) { state.hemi.intensity = 0.2 + 0.65 * dayK; state.hemi.color.copy(_hemiNight).lerp(_hemiDay, dayK); }

  skyAt(h, _a);
  state.scene.background.copy(_a); state.scene.fog.color.copy(_a);
  stars.material.opacity = clamp(nightK * 1.3 - 0.15, 0, 1);
  stars.position.copy(state.camera.position);
  WIN_MAT.emissiveIntensity = 0.5 + 2.2 * nightK;             // janelas acendem à noite

  const now = performance.now();
  if (now - lastUi > 250) {
    lastUi = now;
    const t = document.getElementById('hudTime'); if (t) t.textContent = fmtTime(h);
    const s = document.getElementById('timeSlider'), v = document.getElementById('timeValue');
    if (s && document.activeElement !== s) s.value = h;
    if (v) v.textContent = fmtTime(h);
  }
}
