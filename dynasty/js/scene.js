// scene.js — Cena, câmera, luzes, jogador (cápsula)
import * as THREE from 'three';
import { state } from './config.js';

/* ============================================================
   CENA
   ============================================================ */
export function initScene() {
  const container = document.getElementById('game');
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);
  state.renderer = renderer;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fc2e8);
  scene.fog = new THREE.Fog(0x9fc2e8, 150, 400);
  state.scene = scene;

  const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 900);
  state.camera = camera;

  const hemi = new THREE.HemisphereLight(0xcfe0ff, 0x5a4a3a, 0.85);
  scene.add(hemi);
  state.hemi = hemi;
  const sun = new THREE.DirectionalLight(0xfff0d0, 1.5);
  sun.position.set(60, 90, 40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -90; sun.shadow.camera.right = 90;
  sun.shadow.camera.top = 90; sun.shadow.camera.bottom = -90;
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 400;
  sun.shadow.bias = -0.0005;
  scene.add(sun);
  scene.add(sun.target);
  state.sun = sun;

  const player = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.4, 0.9, 6, 12),
    new THREE.MeshStandardMaterial({ color: 0x4a9eff, roughness: 0.5, metalness: 0.2 })
  );
  player.castShadow = true;
  scene.add(player);
  state.player = player;

  state.placedGroup = new THREE.Group();
  state.placedGroup.name = 'placed-objects';
  scene.add(state.placedGroup);

  state.raycaster = new THREE.Raycaster();
  state.clock = new THREE.Clock();
}
