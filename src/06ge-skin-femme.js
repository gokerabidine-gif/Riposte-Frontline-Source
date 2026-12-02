/* ==========================================================================
   SKIN FEMME : modèle GLB sans armature, lié au squelette commun des soldats.
   Le chargement est différé jusqu'à la première sélection ; les 31 os et les
   animations restent ceux du soldat. Le maillage est exprimé dans le repère
   de repos du soldat (pieds à y=0, bassin à y=0.995).
   ========================================================================== */
(() => {
  if (!SKINS.woman) SKINS.woman = { ...SKINS.assault, name: _t('Urban'), role: _t('Tenue civile'), tone: [[1, 1, 1], [0.82, 0.82, 0.82]], parts: { ...SKINS.assault.parts }, cloth: null };
  if (!SKIN_IDS.includes('woman')) SKIN_IDS.push('woman');

  const _womanSoldierGeometry = soldierGeometry;
  const _womanSoldierMaterial = soldierMaterial;
  const _womanSoldierPrebuild = soldierPrebuild;
  const _womanSoldierMatsCsm = soldierMatsCsm;
  const WOMAN_FILE = 'woman-base-character.glb';
  const WOMAN_GEO = { hi: null, lo: null };
  const WOMAN_PLACEHOLDERS = { hi: null, lo: null };
  const WOMAN_MATS = {};
  let WOMAN_TEXTURES = null, womanPromise = null;

  function womanPlaceholder(lod) {
    if (WOMAN_GEO[lod]) return WOMAN_GEO[lod];
    if (!WOMAN_PLACEHOLDERS[lod]) {
      // Keep a visible fallback while the GLB is fetched (or if the request fails).
      // Clone: the shared assault geometry must never be overwritten by the async copy.
      const g = _womanSoldierGeometry('assault', lod).clone();
      g.boundingSphere = new THREE.Sphere(new V3(0, 0.1, 0), 1.35);
      WOMAN_PLACEHOLDERS[lod] = g;
    }
    womanLoad();
    return WOMAN_PLACEHOLDERS[lod];
  }

  // Scalar segment distance avoids millions of temporary Vector3/object allocations on mobile.
  const WOMAN_SEG_A = { t: 0, distance: 0 }, WOMAN_SEG_B = { t: 0, distance: 0 };
  function womanSegmentDistance(x, y, z, a, b, out) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len2 = dx * dx + dy * dy + dz * dz;
    if (len2 < 1e-12) { out.t = 0; out.distance = Math.hypot(x - a.x, y - a.y, z - a.z); return out; }
    const t = clamp(((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) / len2, 0, 1);
    out.t = t; out.distance = Math.hypot(x - a.x - dx * t, y - a.y - dy * t, z - a.z - dz * t);
    return out;
  }

  function womanWeights(x, y, z, R) {
    const side = SIDE_B(x < 0 ? -1 : 1);
    if (y >= 1.49) return [[SB.HEA, 1]];
    if (y >= 1.435) return [[SB.NEC, 0.72], [SB.HEA, 0.28]];
    if (y <= 0.12) return [[x < 0 ? SB.FTL : SB.FTR, 1]];

    // Les bras pendent près des cuisses dans le modèle source : choisir le membre
    // le plus proche évite d'affecter le bas des bras aux os des jambes.
    let best = null;
    if (y < 1.05 && Math.abs(x) > 0.035 && Math.abs(x) < 0.24) {
      const hip = R.J[side.jHi], knee = R.J[side.jKn], foot = R.J[side.jFt];
      const a = womanSegmentDistance(x, y, z, hip, knee, WOMAN_SEG_A), b = womanSegmentDistance(x, y, z, knee, foot, WOMAN_SEG_B);
      best = { kind: 'leg', distance: Math.min(a.distance, b.distance),
        d: a.distance < b.distance ? a.t * hip.distanceTo(knee) : SD.thigh + b.t * knee.distanceTo(foot) };
    }
    if (Math.abs(x) > 0.13 && y > 0.72 && y < 1.49) {
      const sh = R.J[side.jSh], el = R.J[side.jEl], hand = R.J[side.jHa];
      const a = womanSegmentDistance(x, y, z, sh, el, WOMAN_SEG_A), b = womanSegmentDistance(x, y, z, el, hand, WOMAN_SEG_B);
      const arm = { kind: 'arm', distance: Math.min(a.distance, b.distance),
        d: a.distance < b.distance ? a.t * sh.distanceTo(el) : SD.ua + b.t * el.distanceTo(hand) };
      if (!best || arm.distance < best.distance) best = arm;
    }
    if (best && best.distance < 0.14) return best.kind === 'arm' ? armW(side)(best.d) : legW(side)(best.d);
    return torsoW(new V3(x, y, z));
  }

  function womanAccessor(gltf, bin, index) {
    const a = gltf.accessors[index], v = gltf.bufferViews[a.bufferView];
    const comps = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 })[a.type];
    const bytes = ({ 5121: 1, 5123: 2, 5125: 4, 5126: 4 })[a.componentType];
    const stride = v.byteStride || comps * bytes, start = (v.byteOffset || 0) + (a.byteOffset || 0);
    const dv = new DataView(bin), out = a.componentType === 5126 ? new Float32Array(a.count * comps) : a.componentType === 5125 ? new Uint32Array(a.count * comps) : new Uint16Array(a.count * comps);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < comps; k++) {
      const o = start + i * stride + k * bytes, n = i * comps + k;
      out[n] = a.componentType === 5126 ? dv.getFloat32(o, true) : a.componentType === 5125 ? dv.getUint32(o, true) : a.componentType === 5123 ? dv.getUint16(o, true) : dv.getUint8(o);
    }
    return { array: out, count: a.count, itemSize: comps };
  }

  async function womanImageTexture(gltf, bin, imageIndex, srgb) {
    const im = gltf.images[imageIndex], view = gltf.bufferViews[im.bufferView];
    const bytes = new Uint8Array(bin, view.byteOffset || 0, view.byteLength);
    const blob = new Blob([bytes], { type: im.mimeType || 'image/jpeg' });
    let source;
    if (typeof createImageBitmap === 'function') source = await createImageBitmap(blob);
    else source = await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob), img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = reject; img.src = url;
    });
    const t = new THREE.Texture(source);
    t.flipY = false; t.encoding = srgb ? THREE.sRGBEncoding : THREE.LinearEncoding;
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    return t;
  }

  async function womanLoad() {
    if (womanPromise) return womanPromise;
    womanPromise = (async () => {
      const response = await fetch(WOMAN_FILE, { cache: 'force-cache' });
      if (!response.ok) throw new Error('GLB ' + response.status + ' : ' + WOMAN_FILE);
      const bytes = await response.arrayBuffer(), dv = new DataView(bytes);
      if (dv.getUint32(0, true) !== 0x46546c67 || dv.getUint32(4, true) !== 2) throw new Error('GLB invalide (format v2 attendu)');
      const jsonLen = dv.getUint32(12, true), gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonLen)));
      const binOffset = 20 + jsonLen + 8, binLen = dv.getUint32(20 + jsonLen, true), bin = bytes.slice(binOffset, binOffset + binLen);
      const primitive = gltf.meshes[0].primitives[0], attrs = primitive.attributes;
      const pos = womanAccessor(gltf, bin, attrs.POSITION), nor = womanAccessor(gltf, bin, attrs.NORMAL), uv = womanAccessor(gltf, bin, attrs.TEXCOORD_0);
      // Apply the mesh node's full local transform (matrix or TRS), not only translation/scale.
      // This also rotates normals correctly when the authoring scene is not axis-aligned.
      const nodes = gltf.nodes || [], meshNode = nodes.findIndex(n => n.mesh === 0);
      const localMatrix = n => n.matrix
        ? new THREE.Matrix4().fromArray(n.matrix)
        : new THREE.Matrix4().compose(
            new V3(...(n.translation || [0, 0, 0])),
            new THREE.Quaternion(...(n.rotation || [0, 0, 0, 1])),
            new V3(...(n.scale || [1, 1, 1]))
          );
      // Include parent transforms too: GLB exporters often place the mesh below a scaled/rotated scene node.
      const parents = new Map();
      nodes.forEach((n, i) => (n.children || []).forEach(child => parents.set(child, i)));
      const chain = [];
      for (let i = meshNode; i >= 0; i = parents.has(i) ? parents.get(i) : -1) chain.push(i);
      const nodeMatrix = new THREE.Matrix4();
      for (let i = chain.length - 1; i >= 0; i--) nodeMatrix.multiply(localMatrix(nodes[chain[i]]));
      const normalMatrix = new THREE.Matrix3().getNormalMatrix(nodeMatrix);
      const point = new V3(), normalVec = new V3();
      for (let i = 0; i < pos.count; i++) {
        point.fromArray(pos.array, i * 3).applyMatrix4(nodeMatrix).toArray(pos.array, i * 3);
        if (nor) normalVec.fromArray(nor.array, i * 3).applyMatrix3(normalMatrix).normalize().toArray(nor.array, i * 3);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos.array, 3));
      if (nor) geo.setAttribute('normal', new THREE.BufferAttribute(nor.array, 3));
      if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(uv.array, 2));
      const ind = womanAccessor(gltf, bin, primitive.indices);
      geo.setIndex(new THREE.BufferAttribute(ind.array, 1));
      const R = soldierRest(), si = new Uint16Array(pos.count * 4), sw = new Float32Array(pos.count * 4);
      for (let i = 0; i < pos.count; i++) {
        const w = womanWeights(pos.array[i * 3], pos.array[i * 3 + 1], pos.array[i * 3 + 2], R).filter(e => e[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 4);
        const sum = w.reduce((n, e) => n + e[1], 0) || 1;
        for (let k = 0; k < 4; k++) { si[i * 4 + k] = w[k] ? w[k][0] : 0; sw[i * 4 + k] = w[k] ? w[k][1] / sum : 0; }
      }
      geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
      geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
      if (!nor) geo.computeVertexNormals();
      geo.computeBoundingSphere(); geo.userData.shared = true;

      const matDef = gltf.materials[primitive.material || 0] || {}, pbr = matDef.pbrMetallicRoughness || {}, texDefs = gltf.textures || [];
      const getTex = async (slot, srgb) => slot && texDefs[slot.index] ? womanImageTexture(gltf, bin, texDefs[slot.index].source, srgb) : null;
      const [map, mr, normal] = await Promise.all([getTex(pbr.baseColorTexture, true), getTex(pbr.metallicRoughnessTexture, false), getTex(matDef.normalTexture, false)]);
      const color = pbr.baseColorFactor || [1, 1, 1, 1];
      WOMAN_TEXTURES = { map, mr, normal, color, pbr, matDef };
      const applyMaterial = m => womanApplyMaterial(m);
      for (const lod of ['hi', 'lo']) {
        WOMAN_GEO[lod] = geo;
        if (WOMAN_PLACEHOLDERS[lod]) WOMAN_PLACEHOLDERS[lod].copy(geo);
      }
      for (const m of Object.values(WOMAN_MATS)) applyMaterial(m);
      return geo;
    })().catch(err => {
      womanPromise = null;
      console.error('[Riposte] Chargement du skin femme impossible :', err);
      return null;
    });
    return womanPromise;
  }

  function womanApplyMaterial(m) {
    if (!WOMAN_TEXTURES) return;
    const { map, mr, normal, color, pbr, matDef } = WOMAN_TEXTURES;
    m.map = map; m.normalMap = normal; m.roughnessMap = mr; m.metalnessMap = mr;
    m.color.setRGB(color[0], color[1], color[2]);
    // Reapply the game's faction tint after the GLB's baseColorFactor; async texture
    // loading must not silently turn every team into the same neutral color.
    const key = Object.keys(WOMAN_MATS).find(k => WOMAN_MATS[k] === m);
    if (key && key.startsWith('tp')) skinTone('woman', key.slice(2), m.color);
    m.metalness = pbr.metallicFactor === undefined ? 0 : pbr.metallicFactor;
    m.roughness = pbr.roughnessFactor === undefined ? 1 : pbr.roughnessFactor;
    m.side = matDef.doubleSided ? THREE.DoubleSide : THREE.FrontSide;
    m.opacity = color[3] === undefined ? 1 : color[3];
    m.transparent = matDef.alphaMode === 'BLEND';
    m.depthWrite = matDef.alphaMode !== 'BLEND';
    m.alphaTest = matDef.alphaMode === 'MASK' ? (matDef.alphaCutoff || 0.5) : 0;
    m.needsUpdate = true;
  }
  function womanMaterial(key) {
    if (!WOMAN_MATS[key]) {
      const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, envMapIntensity: 0.7 });
      m.userData.skU = { tag: { value: new THREE.Color(1, 1, 1) }, glow: { value: 0 }, neon: { value: 0 } };
      WOMAN_MATS[key] = m;
      // In-game materials must join the cascade-shadow shader chain; preview stays lightweight.
      if (key.startsWith('tp')) csmMaterial(m);
      womanLoad();
    }
    if (WOMAN_TEXTURES) womanApplyMaterial(WOMAN_MATS[key]);
    return WOMAN_MATS[key];
  }

  soldierGeometry = function (skin, lod) {
    return skin === 'woman' ? womanPlaceholder(lod) : _womanSoldierGeometry(skin, lod);
  };
  soldierMaterial = function (skin, rel) {
    if (skin !== 'woman') return _womanSoldierMaterial(skin, rel);
    const m = womanMaterial('tp' + rel);
    skinTone(skin, rel, m.color);
    return m;
  };
  soldierPrebuild = function () {
    const i = SKIN_IDS.indexOf('woman');
    if (i >= 0) SKIN_IDS.splice(i, 1);
    try { _womanSoldierPrebuild(); } finally { if (i >= 0) SKIN_IDS.splice(i, 0, 'woman'); }
  };
  soldierMatsCsm = function () {
    _womanSoldierMatsCsm();
    for (const [key, m] of Object.entries(WOMAN_MATS)) if (key.startsWith('tp')) csmMaterial(m);
  };
  window.WOMAN_SKIN_MATERIAL = womanMaterial;
})();
