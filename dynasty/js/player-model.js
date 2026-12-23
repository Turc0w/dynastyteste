// player-model.js - Modelo 3D do personagem (FBX/GLB), animacoes e corrida
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { state } from './config.js';

const CFG = {
  url: 'assets/personagem.glb',   // .fbx, .glb ou .gltf
  height: 1.7 * 1.15,             // altura final do personagem (unidades do jogo)
  rotY: 0,                        // gire (em radianos, ex.: Math.PI) se o modelo andar "de costas"
  texturePath: '',                // pasta das texturas, se nao ficarem junto do FBX
  debugUnlit: false,              // true = mostra so a textura, sem luz
  split: null,                    // se tudo vier num clipe so: { idle: [0, 60], walk: [61, 100] }
  fps: 30,
  idle: /^fold_arms$/i,
  walk: /^walk$/i,
  run: /^run$/i,
};

export const MODEL_ROT_Y = CFG.rotY;

let templatePromise = null;

async function loadTemplate() {
  if (templatePromise) return templatePromise;
  templatePromise = (async () => {
    let gltf;
    if (/\.fbx$/i.test(CFG.url)) {
      const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
      const mgr = new THREE.LoadingManager();
      mgr.onError = (u) => console.warn('Nao carregou:', u);
      mgr.setURLModifier((u) => u.replace(/\.(tga|psd|tiff?|dds)(\?.*)?$/i, '.png'));
      const loader = new FBXLoader(mgr);
      if (CFG.texturePath) loader.setResourcePath(CFG.texturePath);
      const g = await loader.loadAsync(CFG.url);
      g.traverse((o) => {
        if (!o.isMesh) return;
        const mats = [].concat(o.material);
        mats.forEach((m, i) => {
          if (CFG.debugUnlit) mats[i] = new THREE.MeshBasicMaterial({ map: m.map });
        });
        o.material = Array.isArray(o.material) ? mats : mats[0];
      });
      gltf = { scene: g, animations: g.animations || [] };
    } else {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      gltf = await new GLTFLoader().loadAsync(CFG.url);
    }

    // Normaliza tamanho/origem em uma copia-base
    const base = gltf.scene;
    const box = new THREE.Box3().setFromObject(base, true);
    const size = box.getSize(new THREE.Vector3());
    const h = size.y || 1;
    base.scale.setScalar(CFG.height / h);
    box.setFromObject(base, true);
    const c = box.getCenter(new THREE.Vector3());
    base.position.set(-c.x, -box.min.y, -c.z);
    base.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
      }
    });

    let clips = gltf.animations || [];
    console.log('Animacoes no arquivo:', clips.map((a) => `${a.name} (${a.duration.toFixed(2)}s)`));
    if (CFG.split && clips.length) {
      clips = Object.entries(CFG.split).map(([nome, [ini, fim]]) =>
        THREE.AnimationUtils.subclip(clips[0], nome, ini, fim, CFG.fps)
      );
    }
    return { scene: base, clips };
  })().catch((e) => {
    templatePromise = null; // permite tentar de novo depois
    throw e;
  });
  return templatePromise;
}

function getAction(clips, mixer, re) {
  const clip = clips.find((x) => re.test(x.name));
  return clip ? mixer.clipAction(clip) : null;
}

function createController({ pivot, model, clips, getMoving, getRunning }) {
  const mixer = clips.length ? new THREE.AnimationMixer(model) : null;
  const idle = mixer ? getAction(clips, mixer, CFG.idle) : null;
  const walk = mixer ? getAction(clips, mixer, CFG.walk) : null;
  const run = mixer ? getAction(clips, mixer, CFG.run) : null;
  let cur = null;

  const play = (a) => {
    if (!a || a === cur) return;
    a.reset().fadeIn(0.2).play();
    if (cur) cur.fadeOut(0.2);
    cur = a;
  };

  play(idle || walk || run);

  return {
    mixer,
    update(dt) {
      const moving = !!getMoving();
      const running = !!getRunning();
      play(moving ? ((running && run) || walk || run) : idle);
      if (cur) cur.paused = !moving && !idle; // sem idle: congela ao parar
      if (mixer) mixer.update(dt);
    },
    getPivot() { return pivot; },
  };
}

export async function initPlayerModel() {
  let tpl;
  try {
    tpl = await loadTemplate();
  } catch (e) {
    console.warn('Modelo 3D nao carregou (mantendo a capsula):', e);
    return;
  }

  const model = cloneSkinned(tpl.scene);
  // garante materiais proprios para evitar efeitos colaterais
  model.traverse((o) => {
    if (!o.isMesh) return;
    if (Array.isArray(o.material)) o.material = o.material.map((m) => m.clone());
    else if (o.material) o.material = o.material.clone();
  });

  const pivot = new THREE.Group();
  pivot.position.y = -0.85; // a capsula fica 0,85 acima do chao
  pivot.add(model);
  state.player.add(pivot);
  state.player.material.visible = false; // esconde a capsula

  // Estado de movimento local
  let last = performance.now();
  let px = state.playerPos.x;
  let pz = state.playerPos.z;
  let heading = 0;
  let moving = false;

  const ctrl = createController({
    pivot,
    model,
    clips: tpl.clips,
    getMoving: () => moving,
    getRunning: () => !!state.keys['shift'],
  });

  (function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const dx = state.playerPos.x - px;
    const dz = state.playerPos.z - pz;
    const d = Math.hypot(dx, dz);
    px = state.playerPos.x;
    pz = state.playerPos.z;
    moving = d > 0.01 && d < 5; // ignora teletransportes
    if (moving) {
      let a = Math.atan2(dx, dz) - heading;
      a = Math.atan2(Math.sin(a), Math.cos(a));
      heading += a * Math.min(1, dt * 10);
      pivot.rotation.y = heading + CFG.rotY;
    }
    ctrl.update(dt);
  })(performance.now());
}

export async function attachRemoteCharacterModel(remote) {
  if (!remote || remote.modelLoading || remote.modelCtrl) return remote?.modelCtrl || null;
  remote.modelLoading = true;
  try {
    const tpl = await loadTemplate();
    if (!remote.group || remote._removed) return null;

    const model = cloneSkinned(tpl.scene);
    model.traverse((o) => {
      if (!o.isMesh) return;
      if (Array.isArray(o.material)) o.material = o.material.map((m) => m.clone());
      else if (o.material) o.material = o.material.clone();
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false;
    });

    const pivot = new THREE.Group();
    // Remote group ja esta na altura do terreno (playerPos.y). Nao aplicar -0.85 aqui.
    pivot.position.y = 0;
    pivot.add(model);

    // Oculta placeholder (capsula/anel) quando o modelo carregar
    if (remote.body) remote.body.visible = false;
    if (remote.ring) remote.ring.visible = false;

    remote.group.add(pivot);
    remote.model = model;
    remote.pivot = pivot;
    remote.heading = typeof remote.yaw === 'number' ? remote.yaw : 0;
    remote._moveAmount = 0;
    remote._moving = false;

    remote.modelCtrl = createController({
      pivot,
      model,
      clips: tpl.clips,
      getMoving: () => !!remote._moving,
      getRunning: () => !!remote._running,
    });
    return remote.modelCtrl;
  } catch (e) {
    console.warn('Modelo 3D remoto nao carregou (mantendo placeholder):', e);
    return null;
  } finally {
    remote.modelLoading = false;
  }
}

export function updateRemoteCharacterModel(remote, dt, moveAmount = 0) {
  if (!remote) return;
  // Heuristica simples: velocidade -> andando/correndo
  remote._moveAmount = moveAmount;
  remote._moving = moveAmount > 0.001;
  remote._running = moveAmount > 3.5 * dt; // aprox. corrida
  if (remote.modelCtrl) remote.modelCtrl.update(dt);
}


