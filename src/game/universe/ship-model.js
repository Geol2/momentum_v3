// 우주선 모형(3인칭) — 실감 나게: 물리 기반 재질(금속·반사), 패널 선·내열 타일 텍스처, 조종석 유리,
// 엔진 노즐 안쪽이 달아오르고 배기 불꽃(겹 원뿔)과 빛이 선체 뒤를 비춤, 항법등(왼쪽 빨강·오른쪽 초록·꼬리 흰 섬광),
// 방향을 틀면 기수 옆 자세 제어 분사(RCS). 앞은 −Z, 위는 +Y, 길이 약 1.7 장면 단위.
import * as THREE from 'three';

// 배기 불꽃: 노즐에서 멀어질수록, 가장자리로 갈수록 옅게(딱딱한 원뿔이 아니라 빛나는 기체처럼)
const EXH_VERT = `varying float vAlong; varying float vFace;
void main(){ vAlong = clamp(position.z, 0.0, 1.0); vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 n = normalize(normalMatrix * normal); vFace = abs(dot(n, normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }`;
const EXH_FRAG = `uniform vec3 uCol; uniform float opacity; varying float vAlong; varying float vFace;
void main(){ float a = pow(1.0 - vAlong, 1.6) * pow(vFace, 1.4) * opacity; gl_FragColor = vec4(uCol * (1.0 + (1.0 - vAlong) * 0.6), a); }`;

// 선체 텍스처: u = 둘레(0 → 1), v = 길이(뒤 0 → 앞 1). 아랫면(u 0.25~0.75 근처)은 검은 내열 타일
function hullTexture() {
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#c9cdd0'; g.fillRect(0, 0, W, H);
  // 미세한 얼룩(오래 쓴 금속 느낌)
  for (let i = 0; i < 2600; i++) {
    const x = Math.random() * W, y = Math.random() * H, r = Math.random() * 6 + 1;
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '40,45,50'},${Math.random() * 0.05})`;
    g.fillRect(x, y, r * 3, r);
  }
  // 아랫면 내열 타일(둘레 기준 아래쪽 = u 0.5 근처)
  const tile = 22;
  for (let x = W * 0.3; x < W * 0.7; x += tile) for (let y = 0; y < H; y += tile) {
    const k = 22 + Math.random() * 16;
    g.fillStyle = `rgb(${k},${k + 2},${k + 4})`; g.fillRect(x + 1, y + 1, tile - 2, tile - 2);
  }
  const edge = g.createLinearGradient(W * 0.26, 0, W * 0.32, 0); edge.addColorStop(0, 'rgba(30,32,35,0)'); edge.addColorStop(1, 'rgba(30,32,35,.9)');
  g.fillStyle = edge; g.fillRect(W * 0.26, 0, W * 0.06, H);
  const edge2 = g.createLinearGradient(W * 0.68, 0, W * 0.74, 0); edge2.addColorStop(0, 'rgba(30,32,35,.9)'); edge2.addColorStop(1, 'rgba(30,32,35,0)');
  g.fillStyle = edge2; g.fillRect(W * 0.68, 0, W * 0.06, H);
  // 패널 선
  g.strokeStyle = 'rgba(40,46,52,.55)'; g.lineWidth = 2;
  for (let y = 0; y < H; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  for (let x = 0; x < W; x += 96) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 1;
  for (let y = 2; y < H; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  // 리벳
  g.fillStyle = 'rgba(60,66,72,.6)';
  for (let y = 8; y < H; y += 64) for (let x = 0; x < W; x += 12) g.fillRect(x, y, 2, 2);
  // 윗면 초록 줄무늬 + 표기
  g.fillStyle = '#1f9d5a'; g.fillRect(W * 0.9, 0, W * 0.03, H); g.fillRect(W * 0.07, 0, W * 0.03, H);
  g.save(); g.translate(W * 0.955, H * 0.25); g.rotate(Math.PI / 2); // 길이 방향(뒤→앞)으로 읽히게
  g.fillStyle = 'rgba(30,36,40,.85)'; g.font = 'bold 34px "SF Mono",Menlo,monospace'; g.fillText('MOMENTUM  MX-01', 0, 0); g.restore();
  // 경고 줄무늬(엔진 쪽)
  for (let x = 0; x < W; x += 28) { g.fillStyle = (x / 28) % 2 ? '#e0b020' : '#222'; g.fillRect(x, H - 26, 14, 12); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.wrapS = THREE.RepeatWrapping;
  return t;
}

// 날개 텍스처: 위는 회색 패널, 앞전은 어두운 내열재
function wingTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#bfc3c6'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(45,50,55,.5)'; g.lineWidth = 2;
  for (let i = 0; i < 256; i += 42) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); }
  g.fillStyle = '#1f9d5a'; g.fillRect(200, 0, 16, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// 우주 반사 환경: 검은 하늘에 별 점과 은하수 띠 — 금속에 은은하게 비침
function spaceEnv(renderer) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#020305'; g.fillRect(0, 0, 1024, 512);
  const band = g.createLinearGradient(0, 180, 0, 330); band.addColorStop(0, 'rgba(0,0,0,0)'); band.addColorStop(0.5, 'rgba(120,115,100,.35)'); band.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = band; g.fillRect(0, 150, 1024, 210);
  for (let i = 0; i < 1500; i++) { const a = Math.random(); g.fillStyle = `rgba(255,255,255,${a * a})`; g.fillRect(Math.random() * 1024, Math.random() * 512, 1, 1); }
  const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromEquirectangular(t).texture;
  t.dispose(); pm.dispose();
  return env;
}

function glowTex(rgb) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.25, `rgba(${rgb},.5)`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function makeShipModel(renderer) {
  const root = new THREE.Group();   // 위치·방향(바깥에서)
  const body = new THREE.Group();   // 기울기·흔들림(안에서)
  root.add(body);
  const env = spaceEnv(renderer);
  const hullMap = hullTexture(), wingMap = wingTexture();
  const hullMat = new THREE.MeshPhysicalMaterial({ map: hullMap, metalness: 0.55, roughness: 0.38, clearcoat: 0.35, clearcoatRoughness: 0.4, envMap: env, envMapIntensity: 0.9 });
  const wingMat = new THREE.MeshPhysicalMaterial({ map: wingMap, metalness: 0.5, roughness: 0.42, envMap: env, envMapIntensity: 0.8 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x23272b, metalness: 0.7, roughness: 0.5, envMap: env, envMapIntensity: 0.6 });
  const shieldMat = new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.1, roughness: 0.85 });
  const nozzleMat = new THREE.MeshStandardMaterial({ color: 0x5a524a, metalness: 0.95, roughness: 0.28, envMap: env, envMapIntensity: 1, side: THREE.DoubleSide });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0b1418, metalness: 0.2, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02, envMap: env, envMapIntensity: 2.2, reflectivity: 1 });
  const mats = [hullMat, wingMat, darkMat, shieldMat, nozzleMat, glassMat];

  // 몸통: 회전체(뒤 → 앞) 후 살짝 납작하게(양력 동체)
  const prof = [[0.0, -0.78], [0.16, -0.78], [0.2, -0.72], [0.23, -0.5], [0.235, -0.1], [0.22, 0.25], [0.18, 0.5], [0.12, 0.7], [0.06, 0.84], [0.015, 0.9], [0, 0.905]];
  const fus = new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 48), hullMat);
  fus.rotation.x = -Math.PI / 2; fus.rotation.y = 0; fus.scale.set(1.18, 1, 0.78); // x 넓게, (회전 후) y 낮게
  body.add(fus);
  // 기수 아래 내열 덮개
  const chin = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), shieldMat);
  chin.scale.set(1.15, 0.35, 2.6); chin.position.set(0, -0.06, -0.45); body.add(chin);
  // 조종석: 유리 + 틀
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.13, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), glassMat);
  canopy.scale.set(1, 0.75, 2.3); canopy.position.set(0, 0.1, -0.42); body.add(canopy);
  for (const z of [-0.6, -0.42, -0.25]) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.008, 6, 24, Math.PI), darkMat);
    rib.position.set(0, 0.1, z); rib.scale.set(1, 0.75, 1); body.add(rib);
  }
  // 등 위 척추(센서·방열판)
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.7), darkMat); spine.position.set(0, 0.17, 0.12); body.add(spine);
  const radi = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.012, 0.22), hullMat); radi.position.set(0, 0.2, 0.18); body.add(radi);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.18, 6), darkMat); ant.position.set(0.04, 0.27, -0.05); ant.rotation.x = 0.4; body.add(ant);

  // 날개: 두께 있는 델타(경사진 앞전), 앞전은 검은 내열재
  const ws = new THREE.Shape();
  ws.moveTo(0, -0.05); ws.lineTo(0.92, 0.42); ws.lineTo(0.95, 0.5); ws.lineTo(0.78, 0.56); ws.lineTo(0, 0.6); ws.lineTo(0, -0.05);
  const wingGeo = new THREE.ExtrudeGeometry(ws, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2 });
  wingGeo.translate(0, 0, -0.015);
  const lead = new THREE.Shape(); lead.moveTo(0, -0.05); lead.lineTo(0.92, 0.42); lead.lineTo(0.9, 0.46); lead.lineTo(0, 0.02); lead.lineTo(0, -0.05);
  const leadGeo = new THREE.ExtrudeGeometry(lead, { depth: 0.036, bevelEnabled: false }); leadGeo.translate(0, 0, -0.018);
  const navL = [];
  for (const s of [1, -1]) {
    const w = new THREE.Group();
    const m = new THREE.Mesh(wingGeo, wingMat); const l = new THREE.Mesh(leadGeo, shieldMat);
    w.add(m, l);
    w.rotation.x = Math.PI / 2; w.position.set(s * 0.17, -0.04, -0.12); w.scale.set(s, 1, 1);
    w.rotation.y = s * -0.06; // 살짝 아래로 꺾임(앤헤드럴)
    body.add(w);
    // 날개 끝 항법등
    const col = s > 0 ? 0x30ff70 : 0xff3030;
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), new THREE.MeshBasicMaterial({ color: col }));
    lamp.position.set(s * 1.1, -0.06, 0.36); body.add(lamp);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(s > 0 ? '60,255,120' : '255,60,60'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.position.copy(lamp.position); sp.scale.setScalar(0.12); body.add(sp); navL.push(sp);
    // 꼬리 날개(바깥으로 기운 두 장)
    const fs = new THREE.Shape(); fs.moveTo(0, 0); fs.lineTo(0.36, 0); fs.lineTo(0.38, 0.05); fs.lineTo(0.16, 0.3); fs.lineTo(0.06, 0.3); fs.lineTo(0, 0); // 뒤로 젖힌 꼬리 날개
    const fin = new THREE.Mesh(new THREE.ExtrudeGeometry(fs, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 1 }), darkMat);
    fin.rotation.y = -Math.PI / 2; fin.position.set(s * 0.2, 0.08, 0.72); fin.rotation.z = 0; fin.rotation.x = 0;
    const finG = new THREE.Group(); finG.add(fin); finG.rotation.z = s * -0.38; finG.position.set(s * 0.0, 0, 0); body.add(finG);
  }
  // 꼬리 흰 섬광등
  const strobe = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('255,255,255'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  strobe.position.set(0, 0.22, 0.78); strobe.scale.setScalar(0.18); body.add(strobe);

  // 엔진: 가운데 큰 노즐 1 + 양옆 작은 노즐 2 (종 모양, 안쪽이 달아오름)
  const bell = (r0, r1, L) => new THREE.LatheGeometry([new THREE.Vector2(r0, 0), new THREE.Vector2(r0 * 1.05, L * 0.3), new THREE.Vector2(r1 * 0.8, L * 0.75), new THREE.Vector2(r1, L)], 32);
  const engines = [];
  const coreTex = glowTex('180,230,255');
  for (const [x, y, r] of [[0, 0, 0.12], [0.2, -0.03, 0.07], [-0.2, -0.03, 0.07]]) {
    const g = new THREE.Group(); g.position.set(x, y, 0.78);
    const n = new THREE.Mesh(bell(r * 0.55, r, r * 1.5), nozzleMat); n.rotation.x = Math.PI / 2; g.add(n);
    // 노즐 안쪽 열(속도에 따라 밝아짐)
    const heatMat = new THREE.MeshBasicMaterial({ color: 0xff7a30, transparent: true, opacity: 0, side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const heat = new THREE.Mesh(bell(r * 0.5, r * 0.94, r * 1.45), heatMat); heat.rotation.x = Math.PI / 2; g.add(heat);
    if (x !== 0) { const pod = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.75, r * 0.8, 0.5, 20), hullMat); pod.rotation.x = Math.PI / 2; pod.position.z = -0.25; g.add(pod); }
    // 배기: 안쪽 하얀 심 + 바깥 푸른 원뿔 (뒤 = +Z 방향으로 길어짐)
    const mk = (rad, col, op) => {
      const geo = new THREE.ConeGeometry(rad, 1, 28, 8, true); geo.translate(0, 0.5, 0); geo.rotateX(Math.PI / 2); // 밑면(굵은 쪽)이 노즐, 끝이 뒤(+Z)
      const mat = new THREE.ShaderMaterial({
        uniforms: { uCol: { value: new THREE.Color(col) }, opacity: { value: op } },
        vertexShader: EXH_VERT, fragmentShader: EXH_FRAG,
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      mats.push(mat);
      return new THREE.Mesh(geo, mat);
    };
    const core = mk(r * 0.42, 0xeaf6ff, 0.9), plume = mk(r * 0.8, 0x5aa8ff, 0.35), outer = mk(r * 1.05, 0x3060ff, 0.1);
    for (const m of [core, plume, outer]) { m.position.z = r * 1.45; g.add(m); }
    const flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: coreTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xbfe0ff }));
    flare.position.z = r * 1.5; g.add(flare);
    body.add(g);
    engines.push({ r, heatMat, core, plume, outer, flare });
  }
  // 엔진 빛이 선체 뒤를 비춤
  const engLight = new THREE.PointLight(0x8fc4ff, 0, 3, 2); engLight.position.set(0, 0, 1.1); body.add(engLight);

  // 자세 제어 분사(RCS): 기수 양옆·위아래 작은 하얀 분출
  const rcsTex = glowTex('235,245,255');
  const rcs = {};
  for (const [k, pos] of Object.entries({ L: [-0.2, 0.02, -0.55], R: [0.2, 0.02, -0.55], U: [0, 0.17, -0.6], D: [0, -0.1, -0.6] })) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: rcsTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.position.set(...pos); sp.scale.setScalar(0.16); body.add(sp); rcs[k] = sp;
  }

  let t = 0, bank = 0, pitchLean = 0;
  /**
   * @param dt 초
   * @param s { thrust 0..1 (속도의 로그 비율), yawRate, pitchRate (rad/s), boost }
   */
  function update(dt, s) {
    t += dt;
    // 기울기: 도는 쪽으로 날개를 눕히고, 기수를 들 땐 살짝 들림 — 부드럽게
    bank += (Math.max(-0.85, Math.min(0.85, -s.yawRate * 0.55)) * -1 - bank) * Math.min(1, dt * 3.5);
    pitchLean += (Math.max(-0.25, Math.min(0.25, s.pitchRate * 0.15)) - pitchLean) * Math.min(1, dt * 3);
    body.rotation.set(pitchLean, 0, bank);
    // 우주에 떠 있는 듯한 아주 작은 흔들림
    body.position.set(Math.sin(t * 0.7) * 0.006, Math.sin(t * 0.9) * 0.012, 0);
    // 엔진
    const th = Math.max(0, Math.min(1, s.thrust)) * (s.boost ? 1.35 : 1);
    const flick = 0.9 + Math.random() * 0.2;
    for (const e of engines) {
      const L = th > 0.001 ? (0.12 + th * 1.4) * (e.r / 0.12) * flick : 0;
      e.core.scale.set(1, 1, Math.max(0.001, L * 0.55)); e.plume.scale.set(1, 1, Math.max(0.001, L)); e.outer.scale.set(1 + th * 0.3, 1 + th * 0.3, Math.max(0.001, L * 1.25));
      e.core.visible = e.plume.visible = e.outer.visible = L > 0;
      e.core.material.uniforms.opacity.value = 0.6 + th * 0.4; e.plume.material.uniforms.opacity.value = 0.25 + th * 0.35; e.outer.material.uniforms.opacity.value = 0.08 + th * 0.12;
      e.heatMat.opacity = Math.min(0.9, 0.15 + th * 0.9);
      e.flare.scale.setScalar((0.12 + th * 0.55) * (e.r / 0.12) * flick); e.flare.material.opacity = 0.3 + th * 0.7;
    }
    engLight.intensity = th * 6 * flick;
    // 항법등: 계속 켜짐 + 꼬리 섬광 1초에 한 번 번쩍
    for (const sp of navL) sp.material.opacity = 0.8 + Math.sin(t * 3) * 0.1;
    const ph = t % 1.2; strobe.material.opacity = ph < 0.07 ? 1 : 0; strobe.scale.setScalar(ph < 0.07 ? 0.35 : 0.1);
    // RCS: 회전할 때만 짧게
    const puff = (sp, on) => { sp.material.opacity += ((on ? 0.9 : 0) - sp.material.opacity) * Math.min(1, dt * 12); sp.scale.setScalar(0.08 + sp.material.opacity * 0.12); };
    puff(rcs.L, s.yawRate < -0.15); puff(rcs.R, s.yawRate > 0.15); puff(rcs.U, s.pitchRate < -0.15); puff(rcs.D, s.pitchRate > 0.15);
  }
  function dispose() {
    root.traverse((o) => { o.geometry?.dispose(); });
    for (const m of mats) m.dispose();
    env.dispose(); hullMap.dispose(); wingMap.dispose(); coreTex.dispose(); rcsTex.dispose();
  }
  return { root, update, dispose };
}
