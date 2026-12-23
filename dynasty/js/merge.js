// merge.js — Agrupa a geometria estática de cada chunk (menos draw calls)
import * as THREE from 'three';

/* ============================================================
   MERGE DE GEOMETRIA POR CHUNK
   Casas, árvores, pedras, pontes... viram poucas malhas (uma por material).
   Materiais iguais (mesma cor/propriedades) são compartilhados entre chunks.
   ============================================================ */
const canon = new Map();                       // chave → material compartilhado

function keyOf(o) {
  const m = o.material, fl = (o.castShadow ? 'c' : '') + (o.receiveShadow ? 'r' : '');
  if (m.userData.keep) return 'keep:' + m.uuid + fl;          // material animado (ex.: janelas): mantém o objeto original
  return [m.type, m.color.getHex(), m.roughness, m.metalness, m.emissive ? m.emissive.getHex() : 0,
    m.emissiveIntensity, m.side, m.flatShading ? 1 : 0, m.opacity, fl].join('|');
}
function shared(key, m) {
  let c = canon.get(key);
  if (!c) { c = m.userData.keep ? m : m.clone(); c.userData.shared = true; canon.set(key, c); }
  return c;
}

// Funde as malhas simples do chunk. Não mexe no terreno, em texturas, nem em malhas marcadas com userData.noMerge.
// (Transforma os vértices direto em arrays tipados: bem mais rápido que clonar/mesclar BufferGeometry.)
const _m = new THREE.Matrix4(), _n = new THREE.Matrix3();
export function mergeStatic(group) {
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert(), buckets = new Map();
  group.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh || o.userData.noMerge || o.userData.isGround) return;
    const m = o.material, a = o.geometry.attributes;
    if (Array.isArray(m) || m.map || m.vertexColors || m.transparent || !a.position || !a.normal || a.position.isInterleavedBufferAttribute) return;
    const k = keyOf(o); let b = buckets.get(k);
    if (!b) buckets.set(k, b = { mat: shared(k, m), cast: o.castShadow, recv: o.receiveShadow, src: [], n: 0 });
    b.src.push(o); b.n += o.geometry.index ? o.geometry.index.count : a.position.count;
  });
  let merged = 0;
  for (const b of buckets.values()) {
    const P = new Float32Array(b.n * 3), N = new Float32Array(b.n * 3); let w = 0;
    for (const o of b.src) {
      _m.multiplyMatrices(inv, o.matrixWorld); const e = _m.elements, ne = _n.getNormalMatrix(_m).elements;
      const g = o.geometry, pos = g.attributes.position.array, nor = g.attributes.normal.array;
      const idx = g.index ? g.index.array : null, cnt = idx ? idx.length : g.attributes.position.count;
      for (let i = 0; i < cnt; i++, w++) {
        const v = (idx ? idx[i] : i) * 3, x = pos[v], y = pos[v + 1], z = pos[v + 2], nx = nor[v], ny = nor[v + 1], nz = nor[v + 2], j = w * 3;
        P[j] = e[0] * x + e[4] * y + e[8] * z + e[12];
        P[j + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
        P[j + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        const A = ne[0] * nx + ne[3] * ny + ne[6] * nz, B = ne[1] * nx + ne[4] * ny + ne[7] * nz, C = ne[2] * nx + ne[5] * ny + ne[8] * nz, l = Math.hypot(A, B, C) || 1;
        N[j] = A / l; N[j + 1] = B / l; N[j + 2] = C / l;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, b.mat);
    mesh.castShadow = b.cast; mesh.receiveShadow = b.recv; mesh.userData.merged = true;
    group.add(mesh);
    for (const o of b.src) { o.parent.remove(o); o.geometry.dispose(); }
    merged += b.src.length;
  }
  (function prune(o) { for (const c of [...o.children]) { prune(c); if (c.isGroup && c.children.length === 0) o.remove(c); } })(group);
  return merged;
}

// Libera um chunk sem destruir os materiais compartilhados
export function disposeChunk(group) {
  group.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    for (const m of [].concat(o.material || [])) if (!m.userData.shared) m.dispose();
  });
}
