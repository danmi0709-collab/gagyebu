// 🏝️ VoxIsland — 작은 블록을 쌓아 만든 3D 섬·유리컵 (주식앱·하루 플래너·비서앱 공통)
// three.js r128을 cdnjs에서 필요할 때만 불러온다. 못 불러오면 load()가 실패하고, 쓰는 쪽은 카드를 숨기면 된다.
// 사용법: VoxIsland.load().then(() => { const v = VoxIsland.create('island'); v.mount(box); v.update({...}); })
// 같은 파일이 gagyebu/stock/voxisland.js 와 claude-work/voxisland.js 에 있다. 고치면 둘 다 맞춘다.
(function () {
  const THREE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
  const NIGHT_KEY = 'voxNight';
  let loading = null;
  const instances = new Set();
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
  let night = store.get(NIGHT_KEY) === '1';
  const reduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  function load() {
    if (window.THREE) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = THREE_URL;
      s.onload = () => (window.THREE ? res() : rej(new Error('three 없음')));
      s.onerror = () => { loading = null; rej(new Error('three.js를 못 불러왔어')); };
      document.head.appendChild(s);
    });
    return loading;
  }

  // ── 작은 도우미 ──
  const mkRnd = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const S = 0.5;   // 블록 한 칸 = 0.5 (블록이 잘아짐)
  function voxMesh(T, list, rnd, jitter = 0.05, mat) {
    const mesh = new T.InstancedMesh(new T.BoxGeometry(S * 0.97, S * 0.97, S * 0.97), mat || new T.MeshLambertMaterial(), Math.max(1, list.length));
    const m = new T.Matrix4(), c = new T.Color();
    list.forEach(([x, y, z, hex], i) => { m.setPosition(x * S, y * S, z * S); mesh.setMatrixAt(i, m); c.setHex(hex); if (jitter) c.offsetHSL(0, 0, (rnd() - 0.5) * jitter); mesh.setColorAt(i, c); });
    mesh.count = list.length; mesh.castShadow = true; mesh.receiveShadow = true;
    return mesh;
  }
  const lerp = (a, b, t) => a + (b - a) * t;

  // ── 한 개의 그림(섬 또는 컵) ──
  function create(kind) {
    const T = window.THREE;
    const self = { kind, state: null, sig: '', box: null, raf: 0, nightT: night ? 1 : 0 };
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
    const canvas = renderer.domElement;
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(32, 1.6, 0.1, 300);
    camera.position.set(0, 15, 34); camera.lookAt(0, 2.2, 0);
    const hemi = new T.HemisphereLight(0xffffff, 0x8a9a7a, 0.75); scene.add(hemi);
    const sun = new T.DirectionalLight(0xffffff, 0.75); sun.position.set(12, 24, 14); sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16 });
    scene.add(sun);
    const moonLight = new T.PointLight(0xffd89a, 0, 30); moonLight.position.set(0, 6, 6); scene.add(moonLight);
    // 별
    const starGeo = new T.BufferGeometry(), sp = [], rs = mkRnd(3);
    for (let i = 0; i < 160; i++) sp.push((rs() - 0.5) * 80, 6 + rs() * 22, -20 - rs() * 20);
    starGeo.setAttribute('position', new T.Float32BufferAttribute(sp, 3));
    const stars = new T.Points(starGeo, new T.PointsMaterial({ color: 0xffffff, size: 0.35, transparent: true, opacity: 0 }));
    scene.add(stars);
    // 벚꽃잎
    const petalGeo = new T.BufferGeometry(), pp = new Float32Array(150 * 3), pv = [];
    for (let i = 0; i < 150; i++) { pp[i * 3] = (rs() - 0.5) * 24; pp[i * 3 + 1] = rs() * 14; pp[i * 3 + 2] = (rs() - 0.5) * 18; pv.push(0.4 + rs() * 0.8, rs() * 6.28); }
    petalGeo.setAttribute('position', new T.BufferAttribute(pp, 3));
    const petals = new T.Points(petalGeo, new T.PointsMaterial({ color: 0xffb3cf, size: 0.32, transparent: true, opacity: 0 }));
    scene.add(petals);

    let world = null;          // 다시 만들 때 통째로 갈아끼우는 묶음
    const anim = { climber: null, path: [], climbNow: -1, climbGoal: 0, trees: [], glows: [], drops: [], fills: [], clouds: [], hearts: [], heartMeshes: [], petalsOn: false };

    function disposeWorld() {
      if (!world) return; scene.remove(world);
      world.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose()); });
      world = null;
    }

    // ── 섬 ──
    function buildIsland(st, prev) {
      const rnd = mkRnd(11), cells = new Map(), glow = [];
      const put = (x, y, z, hex) => cells.set(`${x},${y},${z}`, [x, y, z, hex]);
      const has = (x, y, z) => cells.has(`${x},${y},${z}`);
      const R = 18;
      for (let x = -R; x <= R; x++) for (let z = -R; z <= R; z++) {
        const d = Math.hypot(x, z * 1.08); if (d > R + 0.4) continue;
        put(x, 0, z, rnd() < 0.18 ? 0x7bc043 : rnd() < 0.5 ? 0x8fd14f : 0x97d65a);
        const depth = Math.max(2, Math.round((R - d) * 0.7) + 2);
        for (let y = 1; y <= depth; y++) put(x, -y, z, y < 4 ? (rnd() < 0.25 ? 0x8b5a2b : 0x9c6b3c) : (rnd() < 0.35 ? 0x868e96 : 0x9aa0a6));
      }
      // 산(주식앱) — 사람이 오르는 길
      let path = [];
      const MX = -6, MZ = -7, MH = st.mountain ? 17 : 0;
      if (st.mountain) {
        for (let y = 1; y <= MH; y++) { const r = (MH - y + 1) * 0.62;
          for (let x = Math.floor(MX - r); x <= Math.ceil(MX + r); x++) for (let z = Math.floor(MZ - r); z <= Math.ceil(MZ + r); z++) {
            if (Math.hypot(x - MX, z - MZ) > r) continue;
            put(x, y, z, y >= MH - 3 ? 0xffffff : y >= MH - 5 && rnd() < 0.55 ? 0xf1f3f5 : rnd() < 0.2 ? 0x7e858c : rnd() < 0.15 ? 0x6f9a52 : 0x949ba2);
          } }
        for (let i = 0; i <= 24; i++) { const t = i / 24, y = Math.round(t * (MH - 1)) + 1, r = (MH - y + 1) * 0.62 + 0.3, a = 1.2 + t * 4.2;
          path.push([Math.round(MX + Math.cos(a) * r), y, Math.round(MZ + Math.sin(a) * r)]); }
        path.forEach(([x, y, z]) => put(x, y - 1, z, 0xd9b77e));
        if (st.flag) { for (let y = MH + 1; y <= MH + 5; y++) put(MX, y, MZ, 0x6b4b2a); for (let dx = 1; dx <= 3; dx++) for (let dy = 0; dy < 2 + (dx < 3 ? 1 : 0); dy++) put(MX + dx, MH + 5 - dy, MZ, 0xf03e3e); }
      }
      // 집 (빨간 지붕, 굴뚝, 창문)
      const HX = st.mountain ? 8 : -1, HZ = st.mountain ? -8 : -8, HW = 4, HD = 3, HH = 5;
      for (let x = HX - HW; x <= HX + HW; x++) for (let z = HZ - HD; z <= HZ + HD; z++) for (let y = 1; y <= HH; y++) {
        const edge = x === HX - HW || x === HX + HW || z === HZ - HD || z === HZ + HD; if (!edge) continue;
        put(x, y, z, (x === HX - HW || x === HX + HW) && (z === HZ - HD || z === HZ + HD) ? 0xe9d8c4 : 0xfff3e0);
      }
      for (let y = 1; y <= 3; y++) put(HX, y, HZ + HD, 0x8b5a2b);                          // 문
      [[HX - 2, 3], [HX + 2, 3]].forEach(([x, y]) => { cells.delete(`${x},${y},${HZ + HD}`); glow.push([x, y, HZ + HD]); });   // 앞 창문
      [[HX - HW, 3, HZ], [HX + HW, 3, HZ]].forEach(([x, y, z]) => { cells.delete(`${x},${y},${z}`); glow.push([x, y, z]); });  // 옆 창문
      for (let k = 0; k <= HD + 1; k++) for (let x = HX - HW - 1; x <= HX + HW + 1; x++) {
        put(x, HH + 1 + k, HZ - HD - 1 + k, rnd() < 0.3 ? 0xc92a2a : 0xe03131);
        put(x, HH + 1 + k, HZ + HD + 1 - k, rnd() < 0.3 ? 0xc92a2a : 0xe03131);
      }
      for (let y = HH + 2; y <= HH + 6; y++) { put(HX + 2, y, HZ - 1, 0x868e96); put(HX + 3, y, HZ - 1, 0x868e96); }
      // 돌길: 문에서 앞쪽 끝까지
      for (let z = HZ + HD + 1; z <= 16; z++) for (let dx = -1; dx <= 1; dx++) { const x = HX + dx + Math.round(Math.sin(z / 4) * 1.5); if (Math.hypot(x, z * 1.08) < R - 0.5) put(x, 0, z, rnd() < 0.5 ? 0xced4da : 0xb8bec5); }
      // 가로등 2개
      [[HX - 3, 6], [HX + 4, 11]].forEach(([x, z]) => { for (let y = 1; y <= 5; y++) put(x, y, z, 0x495057); glow.push([x, 6, z]); });
      // 연못
      const PX = st.mountain ? 11 : 10, PZ = 5;
      for (let x = PX - 4; x <= PX + 4; x++) for (let z = PZ - 3; z <= PZ + 3; z++) {
        const d = Math.hypot((x - PX) / 4, (z - PZ) / 3); if (d > 1.15) continue;
        if (d < 0.8) put(x, 0, z, rnd() < 0.3 ? 0x339af0 : 0x4dabf7); else put(x, 1, z, rnd() < 0.5 ? 0xadb5bd : 0x9aa0a6);
      }
      // 하얀 울타리: 앞쪽 가장자리, 길 자리는 비움
      for (let a = 0.25; a <= Math.PI - 0.25; a += 0.055) {
        const x = Math.round(Math.cos(a) * 16.2), z = Math.round(Math.sin(a) * 15);
        if (Math.abs(x - HX) <= 2) continue;
        put(x, 1, z, 0xffffff); if (Math.round(a / 0.055) % 3 === 0) put(x, 2, z, 0xf8f9fa);
      }
      // 금화 더미
      const coins = Math.min(st.coins || 0, 40);
      for (let n = 0, y = 1; n < coins; y++) for (let x = -3; x <= 3 - y && n < coins; x++) for (let z = 0; z <= 3 - y && n < coins; z++) { if (y > 1 && (x < -3 + y - 1)) continue; put(x - 1, y, z + 9, n % 3 ? 0xfcc419 : 0xf59f00); n++; }
      // 꽃·덤불
      for (let i = 0; i < 70; i++) { const a = rnd() * 6.28, r = 3 + rnd() * 14, x = Math.round(Math.cos(a) * r), z = Math.round(Math.sin(a) * r);
        if (has(x, 1, z) || !has(x, 0, z) || Math.hypot(x, z * 1.08) > R - 1) continue;
        if (i % 5 === 0) { put(x, 1, z, 0x2f9e44); put(x + 1, 1, z, 0x37b24d); put(x, 2, z, 0x40c057); }
        else put(x, 1, z, [0xffd43b, 0xff8787, 0xda77f2, 0xffffff, 0xffa94d][i % 5]); }
      // 구름
      const cloudCells = [];
      [[-26, 18, -14], [24, 21, -16], [-6, 24, -24], [14, 14, -20]].forEach(([cx, cy, cz], k) => { for (let i = 0; i < 14; i++) cloudCells.push([cx + (i % 6) - 2, cy + (i > 8 ? 1 : 0), cz + ((i + k) % 3), 0xffffff]); });
      world = new T.Group(); scene.add(world);
      world.add(voxMesh(T, [...cells.values()], rnd));
      const cm = voxMesh(T, cloudCells, rnd, 0); cm.castShadow = false; world.add(cm); anim.clouds = [cm];
      // 창문·가로등 불빛 (밤에 켜짐)
      const glowMat = new T.MeshBasicMaterial({ color: 0x8fb3d9 });
      const gm = voxMesh(T, glow.map(g => [...g, 0xffffff]), rnd, 0, glowMat); gm.castShadow = false; world.add(gm); anim.glows = [glowMat];
      // 나무 (하나씩 쑥 자람)
      const spots = [[-12, 6], [-9, 10], [-14, 1], [-5, 13], [6, 14], [-11, -3], [14, -3], [3, -14], [-15, -6], [15, 9], [12, -10], [-2, 6]];
      const count = Math.min(spots.length, st.trees || 0), oldTrees = prev ? prev.trees || 0 : count, oldBlossom = prev ? !!prev.blossom : !!st.blossom;
      anim.trees = [];
      spots.forEach(([x, z], i) => {
        if (i >= count) return;
        const tc = [], tr = mkRnd(100 + i);
        for (let y = 1; y <= 4; y++) tc.push([0, y, 0, 0x8b5a2b]);
        for (let y = 4; y <= 7; y++) { const r = y === 7 ? 1 : 2; for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) { if (Math.abs(dx) + Math.abs(dz) > r + 1) continue;
          tc.push([dx, y, dz, st.blossom ? (tr() < 0.5 ? 0xffc9de : tr() < 0.5 ? 0xffa8c5 : 0xffdeeb) : (tr() < 0.35 ? 0x2f9e44 : tr() < 0.6 ? 0x37b24d : 0x40c057)]); } }
        const tm = voxMesh(T, tc, tr); const g = new T.Group(); g.add(tm); g.position.set(x * S, 0, z * S);
        const fresh = i >= oldTrees || (st.blossom && !oldBlossom);
        g.scale.setScalar(fresh ? 0.01 : 1); world.add(g); anim.trees.push({ g, t: fresh ? 0 : 1, delay: fresh ? (i - Math.min(i, oldTrees)) * 0.25 : 0 });
      });
      // 산 오르는 사람 (한 칸씩 올라감)
      anim.path = path.map(([x, y, z]) => new T.Vector3(x * S, y * S, z * S));
      anim.climber = null;
      if (st.mountain && st.climb != null && path.length) {
        const cg = new T.Group(); const body = voxMesh(T, [[0, 0, 0, 0x3b5bdb], [0, 1, 0, 0xffd8b1], [0, 2, 0, 0x5c3d2e]], rnd, 0); cg.add(body); world.add(cg);
        anim.climber = cg; anim.climbGoal = Math.round(st.climb * (path.length - 1));
        if (anim.climbNow < 0 || !prev) anim.climbNow = prev && prev.climb != null ? Math.round(prev.climb * (path.length - 1)) : anim.climbGoal;
        anim.climbNow = Math.min(anim.climbNow, path.length - 1);
      }
      anim.petalsOn = !!st.petals;
    }

    // ── 유리컵 두 개 (물·잠) ──
    function buildGlass(st, prev) {
      const rnd = mkRnd(21), cells = [];
      for (let x = -17; x <= 17; x++) for (let z = -9; z <= 9; z++) { const d = Math.hypot(x / 17, z / 9); if (d > 1) continue;
        for (let y = -3; y <= 0; y++) cells.push([x, y, z, y === 0 ? (rnd() < 0.3 ? 0xf3d9a4 : 0xf8e3b6) : (rnd() < 0.3 ? 0xe0c08a : 0xe8cc98)]); }
      // 화분과 과일
      for (let y = 1; y <= 3; y++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) cells.push([-15 + dx, y, 2 + dz, 0xc0622b]);
      for (let i = 0; i < 18; i++) cells.push([-15 + Math.round((rnd() - 0.5) * 4), 4 + Math.floor(rnd() * 4), 2 + Math.round((rnd() - 0.5) * 3), rnd() < 0.5 ? 0x2f9e44 : 0x40c057]);
      [[-1, 1, 6, 0xfa5252], [0, 1, 6, 0xfa5252], [-1, 2, 6, 0xfa5252], [1, 1, 7, 0xfcc419], [2, 1, 7, 0xfcc419], [15, 1, 3, 0xffa94d], [14, 1, 4, 0xffa94d], [15, 2, 3, 0xffa94d]].forEach(c => cells.push(c));
      // 달 모양 장식 (잠 컵 옆)
      [[14, 5, -3], [15, 6, -3], [15, 7, -3], [15, 8, -3], [14, 9, -3], [16, 6, -3], [16, 7, -3], [16, 8, -3]].forEach(([x, y, z]) => cells.push([x, y, z, 0xffe066]));
      for (let y = 1; y <= 4; y++) cells.push([15, y, -3, 0xadb5bd]);
      world = new T.Group(); scene.add(world);
      world.add(voxMesh(T, cells, rnd));
      anim.fills = []; anim.drops = [];
      [{ x: -6, fill: st.water, color: [0x4dabf7, 0x339af0, 0x74c0fc], prev: prev && prev.water },
       { x: 6, fill: st.sleep, color: [0x5c7cfa, 0x4c6ef5, 0x748ffc], prev: prev && prev.sleep, star: true }].forEach(gl => {
        const rad = 4.2, h = 13;
        const glass = new T.Mesh(new T.CylinderGeometry(rad * S, rad * S, h * S, 40, 1, true), new T.MeshPhongMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, shininess: 90, side: T.DoubleSide, depthWrite: false }));
        glass.position.set(gl.x * S, (h / 2 + 0.5) * S, 0); world.add(glass);
        const rim = new T.Mesh(new T.TorusGeometry(rad * S, 0.08, 8, 40), new T.MeshLambertMaterial({ color: 0xffffff })); rim.rotation.x = Math.PI / 2; rim.position.set(gl.x * S, (h + 0.5) * S, 0); world.add(rim);
        for (let k = 1; k <= 3; k++) { const tick = new T.Mesh(new T.BoxGeometry(0.5, 0.05, 0.05), new T.MeshLambertMaterial({ color: 0xffffff })); tick.position.set(gl.x * S, (0.5 + h * k / 4) * S, rad * S + 0.02); world.add(tick); }
        const inner = []; const r2 = mkRnd(gl.x + 50);
        for (let y = 1; y <= h - 1; y++) for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) { if (Math.hypot(x, z) > 3.4) continue;
          inner.push([gl.x + x, y, z, gl.star && r2() < 0.04 ? 0xffe066 : gl.color[Math.floor(r2() * 3)]]); }
        const perLayer = inner.filter(c => c[1] === 1).length;
        const mesh = voxMesh(T, inner, r2, 0.03); mesh.castShadow = false;
        const goal = Math.round(Math.max(0, Math.min(1, gl.fill || 0)) * (h - 1)) * perLayer;
        const from = gl.prev == null ? goal : Math.round(Math.max(0, Math.min(1, gl.prev)) * (h - 1)) * perLayer;
        mesh.count = from; world.add(mesh);
        anim.fills.push({ mesh, now: from, goal });
        if (goal > from && !reduced()) for (let i = 0; i < 8; i++) {
          const d = voxMesh(T, [[0, 0, 0, gl.color[0]]], r2, 0); d.position.set((gl.x + (r2() - 0.5) * 4) * S, (h + 4 + i * 1.5) * S, (r2() - 0.5) * 3 * S); world.add(d); anim.drops.push({ m: d, v: 0, floor: (1 + goal / perLayer) * S });
        }
      });
    }

    // ── 공통: 흙·돌 받침 섬 (top 색을 정할 수 있음) ──
    function baseIsland(put, rnd, R, topFn) {
      for (let x = -R; x <= R; x++) for (let z = -R; z <= R; z++) {
        const d = Math.hypot(x, z * 1.08); if (d > R + 0.4) continue;
        put(x, 0, z, topFn(x, z, d));
        const depth = Math.max(2, Math.round((R - d) * 0.7) + 2);
        for (let y = 1; y <= depth; y++) put(x, -y, z, y < 4 ? (rnd() < 0.25 ? 0x8b5a2b : 0x9c6b3c) : (rnd() < 0.35 ? 0x868e96 : 0x9aa0a6));
      }
    }
    function addClouds(rnd) {
      const cc = [];
      [[-26, 18, -14], [24, 21, -16], [-6, 24, -24]].forEach(([cx, cy, cz], k) => { for (let i = 0; i < 14; i++) cc.push([cx + (i % 6) - 2, cy + (i > 8 ? 1 : 0), cz + ((i + k) % 3), 0xffffff]); });
      const cm = voxMesh(T, cc, rnd, 0); cm.castShadow = false; world.add(cm); anim.clouds = [cm];
    }
    function resetAnim() { anim.climber = null; anim.path = []; anim.trees = []; anim.glows = []; anim.drops = []; anim.fills = []; anim.clouds = []; anim.hearts = []; anim.petalsOn = false; }

    // ── 분홍 돼지 저금통: fill(0~1)만큼 배 속에 금화, 늘면 동전이 와르르 ──
    function buildPiggy(st, prev) {
      resetAnim();
      const rnd = mkRnd(31), cells = new Map(), put = (x, y, z, hex) => cells.set(`${x},${y},${z}`, [x, y, z, hex]);
      baseIsland(put, rnd, 15, () => rnd() < 0.2 ? 0x7bc043 : 0x8fd14f);
      const shell = [], gold = [];
      const CX = 0, CY = 9, CZ = 0, RX = 9, RY = 6.5, RZ = 6.5;
      const inBody = (x, y, z) => ((x - CX) / RX) ** 2 + ((y - CY) / RY) ** 2 + ((z - CZ) / RZ) ** 2 <= 1;
      const fillTop = CY - RY + 1 + Math.max(0, Math.min(1, st.fill || 0)) * (2 * RY - 2);
      for (let x = -RX - 1; x <= RX + 1; x++) for (let y = Math.floor(CY - RY) - 1; y <= CY + RY + 1; y++) for (let z = -RZ - 1; z <= RZ + 1; z++) {
        if (!inBody(x, y, z)) continue;
        const edge = !inBody(x + 1, y, z) || !inBody(x - 1, y, z) || !inBody(x, y + 1, z) || !inBody(x, y - 1, z) || !inBody(x, y, z + 1) || !inBody(x, y, z - 1);
        if (edge) shell.push([x, y, z, rnd() < 0.3 ? 0xf7a1c4 : 0xfbb4cf]);
        else if (y <= fillTop && Math.abs(z) < RZ - 1.5 && Math.abs(x) < RX - 1.5) gold.push([x, y, z, rnd() < 0.35 ? 0xf59f00 : 0xfcc419]);
      }
      // 주둥이·귀·다리·눈·꼬리·동전 구멍
      for (let x = -2; x <= 2; x++) for (let y = CY - 2; y <= CY + 1; y++) for (let z = RZ; z <= RZ + 1; z++) put(x, y, z, z === RZ + 1 && (x === -1 || x === 1) && y === CY - 1 ? 0xc2255c : 0xf783ac);
      [[-5, 1], [5, 1]].forEach(([x]) => { for (let dy = 0; dy < 3; dy++) for (let dx = -1; dx <= 1 - dy; dx++) put(x + dx * Math.sign(x), CY + RY - 1 + dy, 2, 0xf783ac); });
      [[-6, -4], [6, -4], [-6, 4], [6, 4]].forEach(([x, z]) => { for (let y = 1; y <= 3; y++) for (let dx = 0; dx <= 1; dx++) for (let dz = 0; dz <= 1; dz++) put(x + dx, y, z + dz, 0xf783ac); });
      [[-3, CY + 2, RZ], [3, CY + 2, RZ]].forEach(([x, y, z]) => put(x, y, z, 0x212529));
      put(-RX - 1, CY + 1, 0, 0xf783ac); put(-RX - 2, CY + 2, 0, 0xf783ac);
      for (let x = -2; x <= 2; x++) put(x, CY + RY + 1, -1, 0x495057);
      // 바깥 금화 더미: 목표 채운 달 수
      const piles = Math.min(st.months || 0, 12);
      for (let i = 0; i < piles; i++) { const a = 0.5 + i * 0.42, x = Math.round(Math.cos(a) * 12), z = Math.round(Math.sin(a) * 10) ; for (let y = 1; y <= 1 + (i % 3); y++) put(x, y, z, y % 2 ? 0xfcc419 : 0xf59f00); }
      world = new T.Group(); scene.add(world);
      world.add(voxMesh(T, [...cells.values()], rnd));
      if (gold.length) world.add(voxMesh(T, gold, rnd));
      const pig = voxMesh(T, shell, rnd, 0.04, new T.MeshLambertMaterial({ transparent: true, opacity: 0.55, depthWrite: false })); pig.castShadow = false; world.add(pig);
      addClouds(rnd);
      const grew = prev && (st.fill || 0) > (prev.fill || 0) + 1e-6;
      if ((grew || st.burst) && !reduced()) for (let i = 0; i < 14; i++) {
        const d = voxMesh(T, [[0, 0, 0, i % 2 ? 0xfcc419 : 0xf59f00]], rnd, 0); d.position.set((rnd() - 0.5) * 2 * S, (CY + RY + 6 + i * 1.2) * S, (-1 + (rnd() - 0.5)) * S); world.add(d);
        anim.drops.push({ m: d, v: 0, floor: Math.max(1, fillTop) * S });
      }
    }

    // ── 눈 마을: 집마다 한 사람(또는 가족 루틴), 챙기면 창문에 불 + 굴뚝에서 하트 ──
    function buildVillage(st, prev) {
      resetAnim();
      const rnd = mkRnd(41), cells = new Map(), put = (x, y, z, hex) => cells.set(`${x},${y},${z}`, [x, y, z, hex]);
      baseIsland(put, rnd, 17, () => rnd() < 0.15 ? 0xe9ecef : rnd() < 0.08 ? 0xa9d18e : 0xffffff);
      world = new T.Group(); scene.add(world);
      const houses = (st.houses || []).slice(0, 6), n = Math.max(1, houses.length);
      const roofs = [0xe03131, 0x1c7ed6, 0x2f9e44, 0xf59f00, 0x7048e8, 0xe8590c];
      houses.forEach((h, i) => {
        const a = Math.PI * (0.12 + 0.76 * (n === 1 ? 0.5 : i / (n - 1))), HX = Math.round(-Math.cos(a) * 11), HZ = Math.round(-Math.sin(a) * 5) + 2;
        const W = n > 4 ? 2 : 3, D = 2, H = 4;
        for (let x = HX - W; x <= HX + W; x++) for (let z = HZ - D; z <= HZ + D; z++) for (let y = 1; y <= H; y++) put(x, y, z, 0xfff3e0);
        for (let k = 0; k <= D + 1; k++) for (let x = HX - W - 1; x <= HX + W + 1; x++) {
          const top = k === D + 1;
          put(x, H + 1 + k, HZ - D - 1 + k, top || rnd() < 0.5 ? 0xffffff : roofs[i % 6]);
          put(x, H + 1 + k, HZ + D + 1 - k, top || rnd() < 0.5 ? 0xffffff : roofs[i % 6]);
        }
        for (let y = H + 2; y <= H + 5; y++) put(HX + 1, y, HZ - 1, 0x868e96);
        put(HX, 1, HZ + D, 0x8b5a2b); put(HX, 2, HZ + D, 0x8b5a2b); put(HX, 1, HZ + D + 1, 0xdee2e6); put(HX, 1, HZ + D + 2, 0xdee2e6);
        const wm = new T.MeshBasicMaterial({ color: h.lit ? 0xffd43b : 0x5c677d });
        const wl = []; [-W + 1, W - 1].forEach(dx => { if (dx === 0) return; for (let y = 2; y <= 3; y++) wl.push([HX + dx, y, HZ + D + 0.05, 0xffffff]); }); for (let y = 2; y <= 3; y++) { wl.push([HX - W - 0.05, y, HZ, 0xffffff]); wl.push([HX + W + 0.05, y, HZ, 0xffffff]); }
        const win = voxMesh(T, wl, rnd, 0, wm);
        win.castShadow = false; world.add(win);
        if (h.lit) anim.hearts.push({ x: (HX + 1) * S, y: (H + 6) * S, z: (HZ - 1) * S, t: rnd() * 2 });
      });
      // 전나무·눈사람·가로등
      [[-15, -6], [15, -6], [-4, -12], [5, -13], [15, 7], [-15, 7]].forEach(([x, z]) => { for (let y = 1; y <= 2; y++) put(x, y, z, 0x6b4b2a);
        for (let y = 3; y <= 8; y++) { const r = Math.max(0, Math.floor((8 - y) / 2)); for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) put(x + dx, y, z + dz, (y + dx) % 3 === 0 ? 0xffffff : rnd() < 0.5 ? 0x2b8a3e : 0x2f9e44); } });
      [[3, 10], [-5, 11]].forEach(([x, z]) => { for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { put(x + dx, 1, z + dz, 0xffffff); put(x + dx, 2, z + dz, 0xffffff); } put(x, 3, z, 0xffffff); put(x, 4, z, 0xffffff); put(x, 4, z + 1, 0xff922b); put(x, 5, z, 0x212529); });
      const glow = [];
      [[-8, 9], [9, 9]].forEach(([x, z]) => { for (let y = 1; y <= 5; y++) put(x, y, z, 0x495057); glow.push([x, 6, z, 0xffffff]); });
      for (let i = 0; i < 40; i++) { const x = Math.round((rnd() - 0.5) * 28), z = Math.round((rnd() - 0.5) * 24); if (!cells.has(`${x},1,${z}`) && cells.has(`${x},0,${z}`)) put(x, 1, z, 0xf1f3f5); }
      world.add(voxMesh(T, [...cells.values()], rnd));
      const gmat = new T.MeshBasicMaterial({ color: 0x8fb3d9 }); const gm = voxMesh(T, glow, rnd, 0, gmat); gm.castShadow = false; world.add(gm); anim.glows = [gmat];
      addClouds(rnd);
      // 하트 블록 (굴뚝에서 퐁퐁)
      anim.heartMeshes = anim.hearts.map(() => { const hm = voxMesh(T, [[0, 0, 0, 0xff6b9d], [-1, 1, 0, 0xff6b9d], [1, 1, 0, 0xff6b9d], [0, 1, 0, 0xff8cb4]], rnd, 0); hm.scale.setScalar(0.6); world.add(hm); return hm; });
    }

    // ── 목표 산: 꼭 할 일을 하나 할 때마다 한 칸(깃발 하나)씩, 다 하면 꼭대기 깃발 ──
    function buildGoals(st, prev) {
      resetAnim();
      const rnd = mkRnd(51), cells = new Map(), put = (x, y, z, hex) => cells.set(`${x},${y},${z}`, [x, y, z, hex]);
      baseIsland(put, rnd, 17, () => rnd() < 0.2 ? 0x7bc043 : 0x8fd14f);
      const MX = 0, MZ = -2, MH = 20, total = Math.max(1, st.total || 10), done = Math.max(0, Math.min(total, st.done || 0));
      for (let y = 1; y <= MH; y++) { const r = (MH - y + 1) * 0.62;
        for (let x = Math.floor(MX - r); x <= Math.ceil(MX + r); x++) for (let z = Math.floor(MZ - r); z <= Math.ceil(MZ + r); z++) {
          if (Math.hypot(x - MX, z - MZ) > r) continue;
          put(x, y, z, y >= MH - 6 ? (rnd() < 0.85 ? 0xffffff : 0xe9ecef) : rnd() < 0.25 ? 0x2f9e44 : rnd() < 0.3 ? 0x7e858c : 0x949ba2);
        } }
      const path = [];
      for (let i = 0; i <= total; i++) { const t = i / total, y = Math.round(t * (MH - 1)) + 1, r = (MH - y + 1) * 0.62 + 0.3, a = 1.3 + t * 5.2;
        path.push([Math.round(MX + Math.cos(a) * r), y, Math.round(MZ + Math.sin(a) * r)]); }
      path.forEach(([x, y, z], i) => { put(x, y - 1, z, 0xd9b77e); if (i > 0 && i < total) { put(x, y, z + 0, 0x6b4b2a); put(x, y + 1, z, i <= done ? 0xf03e3e : 0xced4da); } });
      if (done >= total) { for (let y = MH + 1; y <= MH + 5; y++) put(MX, y, MZ, 0x6b4b2a); for (let dx = 1; dx <= 3; dx++) for (let dy = 0; dy < 3 - (dx === 3 ? 1 : 0); dy++) put(MX + dx, MH + 5 - dy, MZ, 0xf03e3e); }
      // 텐트·나무
      for (let k = 0; k < 3; k++) for (let x = -2 + k; x <= 2 - k; x++) for (let z = 0; z <= 3; z++) put(x + 11, 1 + k, z + 7, 0xff922b);
      [[-12, 7], [-9, 11], [13, -3], [-14, -2], [6, 12]].forEach(([x, z]) => { for (let y = 1; y <= 3; y++) put(x, y, z, 0x6b4b2a); for (let y = 3; y <= 7; y++) { const r = Math.max(0, Math.floor((7 - y) / 2)); for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) put(x + dx, y, z + dz, rnd() < 0.5 ? 0x2b8a3e : 0x37b24d); } });
      world = new T.Group(); scene.add(world);
      world.add(voxMesh(T, [...cells.values()], rnd));
      addClouds(rnd);
      anim.path = path.map(([x, y, z]) => new T.Vector3(x * S, y * S, z * S));
      const cg = new T.Group(); cg.add(voxMesh(T, [[0, 0, 0, 0x3b5bdb], [0, 1, 0, 0xffd8b1], [0, 2, 0, 0x5c3d2e]], rnd, 0)); world.add(cg);
      anim.climber = cg; anim.climbGoal = done;
      anim.climbNow = prev && prev.done != null ? Math.max(0, Math.min(total, prev.done)) : done;
      anim.petalsOn = done >= total;
    }

    function applyNight(t) {
      hemi.intensity = lerp(0.75, 0.32, t); sun.intensity = lerp(0.75, 0.12, t);
      hemi.color.setHex(0xffffff).lerp(new T.Color(0x8ea2ff), t);
      moonLight.intensity = lerp(0, 0.9, t);
      stars.material.opacity = t;
      anim.glows.forEach(m => m.color.setHex(0x8fb3d9).lerp(new T.Color(0xffd43b), t));
      if (self.box) { const n = self.box.querySelector('.vox-night'); if (n) n.style.opacity = t; }
    }

    function frame(ms) {
      if (!self.box || !canvas.isConnected || self.box.offsetParent === null) { self.raf = 0; return; }   // 안 보이는 탭이면 멈춤 (다시 mount하면 이어감)
      const still = reduced(), dt = Math.min(0.1, Math.max(0.001, (ms - (self._last || ms - 16)) / 1000)); self._last = ms;   // 실제 흐른 시간 기준 (느린 폰에서도 1초)
      const goalN = night ? 1 : 0; self.nightT += Math.sign(goalN - self.nightT) * Math.min(Math.abs(goalN - self.nightT), dt);   // 1초에 걸쳐 밤으로
      applyNight(self.nightT);
      if (world) world.rotation.y = still ? 0.35 : Math.sin(ms / 9000) * 0.55;
      anim.clouds.forEach(c => { c.position.y = Math.sin(ms / 1800) * 0.15; });
      anim.trees.forEach(tr => { if (tr.t >= 1) return; if (tr.delay > 0) { tr.delay -= dt; return; } tr.t = Math.min(1, tr.t + dt * 1.6);
        const e = tr.t < 1 ? 1 + 0.25 * Math.sin(tr.t * Math.PI) * (1 - tr.t) : 1; tr.g.scale.setScalar(Math.max(0.01, tr.t * e)); });
      if (anim.climber && anim.path.length) {
        if (anim.climbNow !== anim.climbGoal) { anim._step = (anim._step || 0) + dt; if (anim._step > 0.35) { anim._step = 0; anim.climbNow += Math.sign(anim.climbGoal - anim.climbNow); } }
        const p = anim.path[Math.max(0, Math.min(anim.path.length - 1, anim.climbNow))];
        const hop = anim.climbNow !== anim.climbGoal ? Math.abs(Math.sin((anim._step || 0) / 0.35 * Math.PI)) * 0.35 : 0;
        anim.climber.position.lerp(new T.Vector3(p.x, p.y + hop, p.z), 0.25);
      }
      anim.fills.forEach(f => { if (f.now < f.goal) { f.now = Math.min(f.goal, f.now + (still ? 1e9 : 3)); f.mesh.count = f.now; } else if (f.now > f.goal) { f.now = f.goal; f.mesh.count = f.now; } });
      anim.drops = anim.drops.filter(d => { d.v += dt * 9.8; d.m.position.y -= d.v * dt * 3; if (d.m.position.y <= d.floor) { world.remove(d.m); d.m.geometry.dispose(); d.m.material.dispose(); return false; } return true; });
      (anim.heartMeshes || []).forEach((hm, i) => { const h = anim.hearts[i]; if (!h) return; h.t = (h.t + dt * 0.7) % 1.6; const k = h.t / 1.6; hm.position.set(h.x + Math.sin(k * 9) * 0.15, h.y + k * 2.4, h.z); hm.scale.setScalar(still ? 0.6 : 0.35 + 0.4 * Math.sin(k * Math.PI)); });
      petals.material.opacity += ((anim.petalsOn && !still ? 0.95 : 0) - petals.material.opacity) * 0.05;
      if (petals.material.opacity > 0.01) {
        const a = petals.geometry.attributes.position;
        for (let i = 0; i < 150; i++) { let y = a.getY(i) - pv[i * 2] * dt; if (y < -2) y = 14; a.setY(i, y); a.setX(i, a.getX(i) + Math.sin(ms / 900 + pv[i * 2 + 1]) * 0.01); }
        a.needsUpdate = true;
      }
      renderer.render(scene, camera);
      self.raf = requestAnimationFrame(frame);
    }

    self.mount = function (box) {
      self.box = box;
      box.style.position = box.style.position || 'relative';
      box.style.overflow = 'hidden';
      const gray = self.state && self.state.sky === 'gray';
      box.innerHTML = `<div class="vox-day" style="position:absolute;inset:0;background:linear-gradient(${gray ? '#c9d2dc,#eef1f4' : '#bfe3ff,#f3f9ff'})"></div>
        <div class="vox-night" style="position:absolute;inset:0;background:linear-gradient(#0b1437,#27356b);opacity:${self.nightT}"></div>`;
      box.appendChild(canvas);
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'vox-sunmoon'; btn.title = '낮 ↔ 밤';
      btn.style.cssText = 'position:absolute;top:8px;right:8px;z-index:2;width:32px;height:32px;border-radius:50%;border:none;background:rgba(255,255,255,.75);font-size:16px;cursor:pointer;line-height:32px;padding:0';
      btn.textContent = night ? '🌙' : '☀️';
      btn.onclick = e => { e.stopPropagation(); setNight(!night); };
      box.appendChild(btn);
      const w = box.clientWidth || 320, h = box.clientHeight || 200;
      renderer.setSize(w, h, false); camera.aspect = w / h;
      if (kind === 'glass') { camera.position.set(0, 11, 30); camera.lookAt(0, 3, 0); }
      if (kind === 'piggy') { camera.position.set(0, 12, 30); camera.lookAt(0, 3.6, 0); }
      if (kind === 'village') { camera.position.set(0, 13, 32); camera.lookAt(0, 2.6, 0); }
      if (kind === 'goals') { camera.position.set(0, 16, 36); camera.lookAt(0, 4, 0); }
      camera.fov = w / h < 1.3 ? 40 : 32; camera.updateProjectionMatrix();
      if (self.state && !world) { self.sig = ''; self.update(self.state); }
      if (!self.raf) self.raf = requestAnimationFrame(frame);
      return self;
    };
    self.running = () => !!self.raf;
    self.update = function (st) {
      const sig = JSON.stringify(st);
      if (sig === self.sig && world) return self;
      const prev = self.state; self.state = st; self.sig = sig;
      disposeWorld();
      ({ glass: buildGlass, piggy: buildPiggy, village: buildVillage, goals: buildGoals }[kind] || buildIsland)(st, prev);
      if (self.box) { const d = self.box.querySelector('.vox-day'); if (d) d.style.background = `linear-gradient(${st.sky === 'gray' ? '#c9d2dc,#eef1f4' : '#bfe3ff,#f3f9ff'})`; }
      return self;
    };
    instances.add(self);
    return self;
  }

  function setNight(on) {
    night = !!on; store.set(NIGHT_KEY, night ? '1' : '0');
    instances.forEach(v => { if (v.box) { const b = v.box.querySelector('.vox-sunmoon'); if (b) b.textContent = night ? '🌙' : '☀️'; } });
    document.dispatchEvent(new CustomEvent('voxnight', { detail: night }));
  }

  window.VoxIsland = { load, create, setNight, isNight: () => night };
})();
