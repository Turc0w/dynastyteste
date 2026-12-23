// player-model.js — Modelo 3D do personagem (FBX/GLB), animações e corrida
import * as THREE from 'three';
import { state } from './config.js';

/* ============================================================
   MODELO 3D DO PERSONAGEM (FBX ou GLB/glTF) — substitui a cápsula azul
   Parado / andando / correndo (Shift)
   ============================================================ */
export async function initPlayerModel() {
  const CFG = {
    url: 'assets/personagem.glb',   // .fbx, .glb ou .gltf
    height: 1.7*1.15,                    // altura final do personagem (unidades do jogo)
    rotY: 0,                        // gire (em radianos, ex.: Math.PI) se o modelo andar "de costas"
    texturePath: '',                // pasta das texturas, se não ficarem junto do FBX (ex.: 'assets/textures/')
    debugUnlit: false,              // true = mostra só a textura, sem luz (para diagnosticar escuro/preto)
    split: null,                    // se tudo vier num clipe só: { idle: [0, 60], walk: [61, 100] } (quadros)
    fps: 30,                        // quadros por segundo da animação original
    idle: /^fold_arms$/i,           // nome exato do clipe: parado
    walk: /^walk$/i,                // andando
    run: /^run$/i,                  // correndo (Shift)
  };

  // 1) Carrega o arquivo
  let gltf;
  try {
    if (/\.fbx$/i.test(CFG.url)) {
      const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
      const mgr = new THREE.LoadingManager();
      mgr.onError = u => console.warn('NÃO carregou:', u);
      mgr.setURLModifier(u => u.replace(/\.(tga|psd|tiff?|dds)(\?.*)?$/i, '.png'));
      const loader = new FBXLoader(mgr);
      if (CFG.texturePath) loader.setResourcePath(CFG.texturePath);
      const g = await loader.loadAsync(CFG.url);
      g.traverse(o => {
        if (!o.isMesh) return;
        const mats = [].concat(o.material);
        mats.forEach((m, i) => {
          console.log('Material', m.name, m.type, '| cor #' + m.color.getHexString(), '| mapa', m.map ? 'sim' : 'NÃO');
          if (CFG.debugUnlit) mats[i] = new THREE.MeshBasicMaterial({ map: m.map });
        });
        o.material = Array.isArray(o.material) ? mats : mats[0];
      });
      gltf = { scene: g, animations: g.animations };
    } else {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      gltf = await new GLTFLoader().loadAsync(CFG.url);
    }
  } catch (e) { console.warn('Modelo 3D não carregou (mantendo a cápsula):', e); return; }

  // 2) Normaliza: altura = CFG.height, pés em y=0, centrado (FBX costuma vir em centímetros)
  const model = gltf.scene, box = new THREE.Box3().setFromObject(model, true);
  model.scale.setScalar(CFG.height / box.getSize(new THREE.Vector3()).y);
  box.setFromObject(model, true); const c = box.getCenter(new THREE.Vector3());
  model.position.set(-c.x, -box.min.y, -c.z);
  model.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });

  const pivot = new THREE.Group(); pivot.position.y = -0.85;   // a cápsula fica 0,85 acima do chão
  pivot.add(model); state.player.add(pivot);
  state.player.material.visible = false;                        // esconde a cápsula

  // 3) Animações
  let clips = gltf.animations;
  console.log('Animações no arquivo:', clips.map(a => `${a.name} (${a.duration.toFixed(2)}s)`));
  if (CFG.split && clips.length) clips = Object.entries(CFG.split).map(([nome, [ini, fim]]) => THREE.AnimationUtils.subclip(clips[0], nome, ini, fim, CFG.fps));
  const mixer = clips.length ? new THREE.AnimationMixer(model) : null;
  const act = re => { const a = clips.find(x => re.test(x.name)); return a && mixer.clipAction(a); };
  const idle = mixer && act(CFG.idle), walk = mixer && act(CFG.walk), run = mixer && act(CFG.run);
  let cur = null;                                               // animação em execução
  const play = a => { if (!a || a === cur) return; a.reset().fadeIn(0.2).play(); if (cur) cur.fadeOut(0.2); cur = a; };
  play(idle || walk || run);

  // 4) Direção do corpo + escolha da animação a cada quadro
  let last = performance.now(), px = state.playerPos.x, pz = state.playerPos.z, heading = 0;
  (function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min((now - last) / 1000, 0.1); last = now;
    const dx = state.playerPos.x - px, dz = state.playerPos.z - pz, d = Math.hypot(dx, dz);
    px = state.playerPos.x; pz = state.playerPos.z;
    const m = d > 0.01 && d < 5;                                 // ignora teletransportes
    if (m) {
      let a = Math.atan2(dx, dz) - heading; a = Math.atan2(Math.sin(a), Math.cos(a));
      heading += a * Math.min(1, dt * 10); pivot.rotation.y = heading + CFG.rotY;
    }
    play(m ? ((state.keys['shift'] && run) || walk || run) : idle);   // parado / andando / correndo (Shift)
    if (cur) cur.paused = !m && !idle;                           // sem "idle": congela o passo ao parar
    if (mixer) mixer.update(dt);
  })(performance.now());
}
