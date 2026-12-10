// main.js — 画面表示(three.js)・車モデルの読み込み・操作・コース作成
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Car, Track, CAR, STEER } from './physics.js';

window.__ok = 1;
const $ = id => document.getElementById(id), msg = $('msg');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fail = t => { msg.style.display = 'flex'; msg.textContent = t; };
addEventListener('error', e => fail('エラー: ' + e.message)); // iPadは画面にエラーを出す
addEventListener('unhandledrejection', e => fail('エラー: ' + ((e.reason && e.reason.message) || e.reason)));
// 画面の表示倍率が100%でない時(Safariの「ああ」の縮小表示など)でも、ボタンやメニューを同じ大きさで見せる
function setUiScale() {
  const k0 = Math.max(innerWidth, innerHeight) / Math.max(screen.width, screen.height), k = k0 > 1.12 ? Math.min(k0, 3) : 1; // 画面より広く表示されている分だけ拡大
  const st = document.documentElement.style;
  st.setProperty('--k', k.toFixed(3)); st.setProperty('--vh', (innerHeight / k / 100) + 'px'); st.setProperty('--vw', (innerWidth / k / 100) + 'px');
}
setUiScale(); addEventListener('resize', setUiScale);

// ---------- 画面の準備(iPad向けに軽く) ----------
let AA = true; try { AA = localStorage.getItem('aa') !== '0'; } catch (e) { } // ギザギザ防止(設定で切り替え。切り替えると再読み込み)
const renderer = new THREE.WebGLRenderer({ antialias: AA, powerPreference: 'high-performance' });
// 画質: 数字=その解像度に固定(初期値1.5。2=iPadの画面そのままの細かさ) / 'auto'=自動(重い時だけ下げる)
const maxPR = Math.min(devicePixelRatio, 2);
let quality = '1.5'; try { quality = localStorage.getItem('quality') || '1.5'; } catch (e) { }
let pr = quality === 'auto' ? 1.5 : Math.min(+quality || 1.5, maxPR);
if (quality === 'auto') { try { pr = clamp(+localStorage.getItem('pr') || 1.5, 0.75, maxPR); } catch (e) { } } // 前回うまく動いた解像度から始める
renderer.setPixelRatio(pr);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.9;
Object.assign(renderer.domElement.style, { width: '100%', height: '100%' }); // 画面いっぱいに広げる(大きさはCSS任せ)
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0xcfe3f3, 300, 2200);
const CAM = { dist: 7.25, fov: 68.6, h: 2.2, look: 4 }; // カメラの位置(車の後ろ7.25m・高さ2.2m・視野68.6°)。速度に関係なく固定
const cam = new THREE.PerspectiveCamera(CAM.fov, 1, 0.4, 4000);
scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x55633d, 1.2));
const sun = new THREE.DirectionalLight(0xfff2dd, 2.4); sun.position.set(-300, 400, 200); scene.add(sun);
const fit = () => { // 描画サイズを、実際に表示されている大きさに合わせる(拡大・縮小・回転しても崩れない)
  const c = renderer.domElement, w = c.clientWidth || 1, h = c.clientHeight || 1;
  renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
};
fit(); new ResizeObserver(fit).observe(renderer.domElement);

// 空(グラデーションの球)
const skyG = new THREE.SphereGeometry(2500, 16, 10), pa = skyG.attributes.position, cols = [];
for (let i = 0; i < pa.count; i++) { const t = Math.max(0, pa.getY(i) / 2500), c = new THREE.Color(0xcfe3f3).lerp(new THREE.Color(0x4a86c8), Math.pow(t, 0.6)); cols.push(c.r, c.g, c.b); }
skyG.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
const sky = new THREE.Mesh(skyG, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
scene.add(sky);

// ---------- テクスチャ(画像ファイル不要。プログラムで描く) ----------
const tex = (w, h, draw, rep) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); if (rep) t.repeat.set(rep, rep); return t;
};
// 細かいザラザラ模様(アスファルト・芝)をピクセル単位で作る。r,g,b=基本の色 / amp=ザラザラの強さ / spots=大きめのムラの数
const grain = (r, g, b, amp, spots) => (c, w, h) => {
  const im = c.createImageData(w, h), d = im.data;
  for (let i = 0, k = 0; i < w * h; i++, k += 4) { const n = (Math.random() - 0.5) * amp; d[k] = r + n; d[k + 1] = g + n; d[k + 2] = b + n; d[k + 3] = 255; }
  c.putImageData(im, 0, 0);
  for (let i = 0; i < spots; i++) { // ふちがぼやけた丸いムラ(明るい/暗い)
    const x = Math.random() * w, y = Math.random() * h, r = 6 + Math.random() * 22, gr = c.createRadialGradient(x, y, 0, x, y, r), light = Math.random() < 0.5;
    gr.addColorStop(0, light ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.09)'); gr.addColorStop(1, light ? 'rgba(255,255,255,0)' : 'rgba(0,0,0,0)');
    c.fillStyle = gr; c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
};
const ground = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: tex(512, 512, grain(66, 110, 46, 44, 500), 500) }));
ground.position.y = -0.05; scene.add(ground);

// ---------- オリジナルコース(約3.8km) ----------
// 上から見た地図の座標 [x, z] (単位m, zが下方向)。スタートは左上から東(右)へ。時計回り。
const CP = [[-300, 0], [0, 0], [300, 0], [560, 0], [650, 35], [700, 110], [705, 200], [705, 300], [725, 375], [790, 425], [890, 455], [970, 500], [990, 580], [940, 650], [850, 655], [720, 610], [600, 590], [510, 598], [450, 640], [390, 600], [330, 632], [250, 610], [100, 615], [-100, 610], [-260, 600], [-380, 570], [-440, 500], [-445, 420], [-420, 340], [-445, 250], [-440, 150], [-400, 45], [-330, 8]];
const HW = 7, WALL = 17, N = 900; // コース半幅7m(幅14m) / 壁の位置 / 中心線の点の数
const curve = new THREE.CatmullRomCurve3(CP.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal'); curve.arcLengthDivisions = 3000;
let pts = curve.getSpacedPoints(N).slice(0, N);
const S0 = Math.round(N * 0.03); pts = pts.slice(S0).concat(pts.slice(0, S0)); // スタートラインを index 0 にする
const track = new Track(pts, HW);

const off = (k, o, y) => { const t = track.t[k]; return [pts[k].x + t.z * o, y, pts[k].z - t.x * o]; }; // 中心線からo[m]横の点
const flat = (o1, o2, y) => k => [...off(k, o1, y), ...off(k, o2, y)];
function strip(fn, mat, vs) { // コースに沿った帯(道路・縁石・壁)を作る
  const pos = [], uv = [], idx = []; let d = 0;
  for (let i = 0; i <= N; i++) {
    const k = i % N, p = pts[(k + N - 1) % N]; if (i > 0) d += Math.hypot(pts[k].x - p.x, pts[k].z - p.z);
    pos.push(...fn(k)); uv.push(0, d / vs, 1, d / vs);
    if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  scene.add(new THREE.Mesh(g, mat));
}
const dbl = THREE.DoubleSide, po = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 };
const stripe = tex(16, 256, g => { g.fillStyle = '#d02424'; g.fillRect(0, 0, 16, 128); g.fillStyle = '#eee'; g.fillRect(0, 128, 16, 128); });
const line = new THREE.MeshBasicMaterial({ color: 0xf4f4f4, side: dbl, ...po });
strip(flat(-HW, HW, 0), new THREE.MeshLambertMaterial({ map: tex(1024, 1024, grain(58, 58, 64, 40, 1500)), side: dbl }), 14); // 路面
strip(flat(HW - 0.55, HW - 0.2, 0.01), line, 10); strip(flat(-HW + 0.2, -HW + 0.55, 0.01), line, 10);        // 白線
const kerb = new THREE.MeshLambertMaterial({ map: stripe, side: dbl });
strip(flat(HW, HW + 1.2, 0.01), kerb, 6); strip(flat(-HW - 1.2, -HW, 0.01), kerb, 6);                          // 縁石
for (const s of [1, -1]) strip(k => [...off(k, s * WALL, 0), ...off(k, s * WALL, 1.1)], kerb, 12);               // 壁
const chk = tex(8, 2, g => { for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#fff'; g.fillRect(i, j, 1, 1); } });
chk.magFilter = chk.minFilter = THREE.NearestFilter; chk.generateMipmaps = false;
const sl = new THREE.Mesh(new THREE.PlaneGeometry(2 * HW, 2.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: chk, ...po })); // スタートライン
sl.position.set(pts[0].x, 0.02, pts[0].z); sl.rotation.y = Math.atan2(track.t[0].x, track.t[0].z); scene.add(sl);

// 簡易の影(車の下の丸い影)
const shT = tex(64, 64, (g, w, h) => { const r = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2); r.addColorStop(0, 'rgba(0,0,0,.65)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, w, h); });
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3, 6.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: shT, transparent: true, depthWrite: false, ...po }));
shadow.position.y = 0.03; scene.add(shadow);

// ---------- 操作(画面ボタン / キーボード) ----------
const key = { L: 0, R: 0, G: 0, B: 0, H: 0 }; let sIn = 0, rev = false, lastB = -9; // H=サイドブレーキ / rev=バック中
const hold = (id, k) => {
  const e = $(id);
  e.addEventListener('pointerdown', ev => { ev.preventDefault(); key[k] = 1; e.classList.add('on'); });
  for (const n of ['pointerup', 'pointercancel', 'pointerleave']) e.addEventListener(n, () => { key[k] = 0; e.classList.remove('on'); });
};
hold('bL', 'L'); hold('bR', 'R'); hold('bG', 'G'); hold('bB', 'B'); hold('bH', 'H');
// ブレーキを2回続けて押す(2回目は押し続ける)と、ほぼ停止している時だけバックできる
function brakePress() { const now = performance.now(); if (now - lastB < 400 && Math.abs(car.vx) < 2) rev = true; lastB = now; }
$('bB').addEventListener('pointerdown', brakePress);
const KM = { ArrowLeft: 'L', a: 'L', ArrowRight: 'R', d: 'R', ArrowUp: 'G', w: 'G', ArrowDown: 'B', s: 'B', ' ': 'B', x: 'H' };
addEventListener('keydown', e => { if (KM[e.key]) { if (KM[e.key] === 'B' && !e.repeat) brakePress(); key[KM[e.key]] = 1; } if (e.key === 'r') resetCar(); });
addEventListener('keyup', e => { if (KM[e.key]) key[KM[e.key]] = 0; });

// ---------- 車の状態 ----------
const car = new Car(); let idx = N - 8, ready = false, simT = 0, lapStart = null, lastLap = 0, bestLap = 0, lapNo = 0, camYaw = 0, camAz = 0, camEl = 0, camBack = false;
function resetCar(atStart) { // 今の位置のコース上(またはスタート位置)に戻す
  const i = atStart ? N - 8 : idx, p = pts[i], t = track.t[i]; idx = i; sIn = 0; rev = false;
  car.reset(p.x, p.z, Math.atan2(t.x, t.z)); camYaw = car.yaw; // カメラも車の向きに合わせる
}
resetCar(true);
$('bReset').onclick = () => resetCar();
// スワイプで視点を回す(横=車のまわりをぐるっと / 縦=高さ)。指を離してもそのまま。「視点戻す」かダブルタップで元に戻る
const canvasEl = renderer.domElement; canvasEl.style.touchAction = 'none';
let drag = null, tapAt = -9;
const camHome = () => { camAz = Math.atan2(Math.sin(camAz), Math.cos(camAz)); camBack = true; };
canvasEl.addEventListener('pointerdown', e => {
  if (phase !== 'race' || drag) return;
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 }; camBack = false;
  try { canvasEl.setPointerCapture(e.pointerId); } catch (err) { }
});
canvasEl.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
  camAz += dx * 0.0065; camEl = clamp(camEl + dy * 0.005, -0.15, 1.1); // 右にスワイプ=車の右側へ回り込む / 下にスワイプ=上から見る
});
const dragEnd = e => {
  if (!drag || e.pointerId !== drag.id) return;
  const now = performance.now(); if (drag.moved < 10 && now - drag.t < 300) { if (now - tapAt < 350) { camHome(); tapAt = -9; } else tapAt = now; } // ダブルタップ
  drag = null;
};
canvasEl.addEventListener('pointerup', dragEnd); canvasEl.addEventListener('pointercancel', dragEnd);
$('bCam').onclick = camHome;
// アシスト(チェックボックス)。選んだ状態はこの端末に保存される
const AS = [['aTC', 'tc'], ['aABS', 'abs'], ['aSTA', 'sta'], ['aESC', 'esc']];
let saved = {}; try { saved = JSON.parse(localStorage.getItem('assist') || '{}'); } catch (e) { }
for (const [id, k] of AS) {
  const el = $(id); if (k in saved) el.checked = !!saved[k]; car[k] = el.checked;
  el.addEventListener('change', () => { car[k] = el.checked; try { const o = {}; for (const [, k2] of AS) o[k2] = car[k2]; localStorage.setItem('assist', JSON.stringify(o)); } catch (e) { } });
}
$('bAs').onclick = () => { const p = $('panel'); p.style.display = p.style.display === 'block' ? 'none' : 'block'; };
// 画質(解像度)の選択。選んだ状態はこの端末に保存される
const aQ = $('aQ'), prNow = $('prNow'), showPR = () => { prNow.textContent = '現在 ×' + pr.toFixed(2); };
aQ.value = quality; if (aQ.value !== quality) { quality = '1.5'; aQ.value = quality; }
const aAA = $('aAA'), perf = $('perf'); aAA.checked = AA; // 性能の表示(perf)は、動きが重い時の原因探しに使う
aAA.addEventListener('change', () => { try { localStorage.setItem('aa', aAA.checked ? '1' : '0'); } catch (e) { } location.reload(); });
aQ.addEventListener('change', () => {
  quality = aQ.value; try { localStorage.setItem('quality', quality); } catch (e) { }
  if (quality !== 'auto') { pr = Math.min(+quality, maxPR); renderer.setPixelRatio(pr); } showPR();
});
showPR();

// ---------- 車モデル(GLB)の読み込みと、タイヤ等の取り付け ----------
const wheels = []; let carObj;
function buildCar(model) {
  const find = (re, root = model) => { let r = null; root.traverse(o => { if (!r && re.test(o.name)) r = o; }); return r; };
  const drop = o => o && o.parent && o.parent.remove(o);
  // 1) 重いだけで見えない室内パーツを削除(ガラス・ハンドル・シート・ダッシュは残す)
  const cp = find(/^COCKPIT_HR/); if (cp) for (const k of cp.children.slice()) if (!/Windshield|Windows|Glass|STEER|SEAT|DASH_PANEL/i.test(k.name)) cp.remove(k);
  drop(find(/^CINTURE/)); drop(find(/^WIPER/));
  for (const d of [find(/^DOOR_L/), find(/^DOOR_R/)]) if (d) for (const k of d.children.slice()) if (/INT_|REBIT|TRAV|DOBRADICA/.test(k.name)) d.remove(k);
  // 2) 大きなテクスチャを2048pxまでに縮小(iPadのメモリ対策。4096pxの車体の模様は2048pxになる) + 反射用の環境マップ
  const seen = new Set();
  const shrink = t => {
    const im = t.image, big = im ? Math.max(im.width, im.height) : 0; if (!(big > 2048) || seen.has(t)) return; seen.add(t);
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.width * 2048 / big)); c.height = Math.max(1, Math.round(im.height * 2048 / big));
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); t.image = c; t.needsUpdate = true;
  };
  const env = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  model.traverse(o => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) { for (const k in m) if (m[k] && m[k].isTexture) { shrink(m[k]); m[k].anisotropy = 4; } if (m.isMeshStandardMaterial) { m.envMap = env; m.envMapIntensity = 1; } }
  });
  // 3) 大きさと位置を実車に合わせる(ホイールベース2.78m、重心を原点、タイヤ底面を地面に)
  model.updateMatrixWorld(true);
  const box = o => new THREE.Box3().setFromObject(o), ctr = o => box(o).getCenter(new THREE.Vector3());
  const names = ['LF', 'RF', 'LR', 'RR'], W = {}; // 左前,右前,左後,右後
  for (const k of names) {
    W[k] = { wh: find(new RegExp('^WHEEL_' + k)), di: find(new RegExp('^DISC_' + k)), su: find(new RegExp('^SUSP_' + k)) };
    if (!W[k].wh) throw new Error('ホイール WHEEL_' + k + ' がモデルの中に見つかりません');
  }
  let wb = (ctr(W.LF.wh).z + ctr(W.RF.wh).z - ctr(W.LR.wh).z - ctr(W.RR.wh).z) / 2;
  if (wb < 0) { model.rotation.y = Math.PI; model.updateMatrixWorld(true); wb = -wb; } // 向きが逆なら回す
  model.scale.multiplyScalar(CAR.L / wb); model.updateMatrixWorld(true);
  const cs = names.map(k => ctr(W[k].wh)), bs = names.map(k => box(W[k].wh));
  model.position.set(-cs.reduce((s, v) => s + v.x, 0) / 4, -Math.min(...bs.map(b => b.min.y)), -CAR.b - (cs[2].z + cs[3].z) / 2);
  carObj = new THREE.Group(); carObj.add(model); scene.add(carObj); carObj.updateMatrixWorld(true);
  // 4) 各タイヤを「回転の軸(ホイール中心)」に付け替える。 piv=ハンドル切れ角 / spin=タイヤの回転
  for (const k of names) {
    const piv = new THREE.Group(), spin = new THREE.Group();
    piv.position.copy(ctr(W[k].wh)); piv.add(spin); carObj.add(piv); carObj.updateMatrixWorld(true);
    spin.attach(W[k].wh); if (W[k].di) spin.attach(W[k].di);   // タイヤ+ホイール+ブレーキディスクは回る
    if (W[k].su) piv.attach(W[k].su);                          // キャリパー等は回らない(前輪は一緒に切れる)
    const fr = re => find(re, W[k].wh);
    const wh = { piv, spin, rim: fr(new RegExp('^RIM_' + k)), blur: fr(/^RIM_BLUR/) };
    // ブレ用ホイール(RIM_BLUR)は、最初から透明(不透明度0)で作られている部品。表示を切り替えると本物のホイールが消えてしまうので、使わずに隠しておく
    if (wh.blur) wh.blur.visible = false; if (wh.rim) wh.rim.visible = true;
    wheels.push(wh);
  }
}
// ---------- 画面(タイトル → コース選択 → 車選択 → レース) ----------
let trackLen = 0; for (let i = 0; i < N; i++) trackLen += Math.hypot(pts[i].x - pts[(i + 1) % N].x, pts[i].z - pts[(i + 1) % N].z);
const SOON = { locked: true, head: '準備中', name: '???', sub: '', label: 'COMING SOON', value: '— —' }; // 準備中のカード(要らなければ下の配列から消す)
// head=カード上の見出し / name=名前 / sub=名前の下の小さい文字 / label,value=カード下の情報
const COURSES = [{ head: 'サーキット', name: 'サンデーサーキット', sub: '時計回り', label: '全長', value: (trackLen / 1000).toFixed(1) + ' km' }, SOON, SOON]; // コースを増やす時は、ここに足す
const CARS = [{ head: 'GT3クラス', name: '911 GT3 R', sub: '', label: '駆動方式 / 車重', value: 'RR / 1,300 kg' }, SOON, SOON];                     // 車を増やす時は、ここに足す
let phase = 'title', waiting = false;
const scr = { title: $('scrTitle'), course: $('scrCourse'), car: $('scrCar') };
function go(p) { // 画面を切り替える。'race' でレース開始
  phase = p; waiting = false;
  for (const k in scr) scr[k].style.display = (k === p) ? 'flex' : 'none';
  document.body.classList.toggle('menu', p !== 'race');
  if (p === 'race') startRace(); else { for (const k in key) key[k] = 0; rev = false; }
}
function startRace() { // レース開始(車の準備ができていなければ、できるまで待つ)
  if (!ready) { waiting = true; msg.style.display = 'flex'; msg.textContent = '車を読み込み中…'; return; }
  waiting = false; msg.style.display = 'none'; camAz = camEl = 0; camBack = false;
  resetCar(true); simT = 0; lapStart = null; lapNo = 0; lastLap = 0; bestLap = 0; acc = 0; last = performance.now();
}
function makeCards(listEl, list, onPick) { // GT7風の縦長カード(上:見出し / 画像 / 名前 / 下:情報)を横に並べる。最初のカードが選択中の見た目
  return list.map((it, i) => {
    const b = document.createElement('button');
    b.className = 'cd' + (i === 0 ? ' focus' : '') + (it.locked ? ' lock' : '');
    b.innerHTML = '<div class="hd"></div><div class="im"></div><div class="bd"><div class="nm"></div><div class="sub"></div></div><div class="ft"><small></small><b></b></div>';
    const q = k => b.querySelector(k), box = q('.im');
    q('.hd').textContent = it.head; q('.nm').textContent = it.name; q('.sub').textContent = it.sub; q('.ft small').textContent = it.label; q('.ft b').textContent = it.value;
    if (it.locked) box.textContent = '🔒'; else b.onclick = () => onPick(it);
    listEl.append(b);
    return { box, setImage: el => { box.textContent = ''; box.append(el); } };
  });
}
function drawMap(P) { // コースの形(中心線)から、上から見たコースマップを描く
  const cv = document.createElement('canvas'), W = cv.width = 640, H = cv.height = 480, g = cv.getContext('2d');
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const p of P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  const s = Math.min((W - 70) / (x1 - x0), (H - 70) / (z1 - z0));
  const X = p => (p.x - (x0 + x1) / 2) * s + W / 2, Z = p => (p.z - (z0 + z1) / 2) * s + H / 2;
  g.fillStyle = '#1f2d26'; g.fillRect(0, 0, W, H); g.lineJoin = g.lineCap = 'round';
  const path = () => { g.beginPath(); P.forEach((p, i) => i ? g.lineTo(X(p), Z(p)) : g.moveTo(X(p), Z(p))); g.closePath(); };
  g.strokeStyle = '#0b110e'; g.lineWidth = 17; path(); g.stroke(); // 縁取り
  g.strokeStyle = '#d9dde3'; g.lineWidth = 11; path(); g.stroke(); // コース
  const a = P[0], t = track.t[0], nx = t.z, nz = -t.x;              // スタートライン(赤)
  g.strokeStyle = '#ff3b30'; g.lineWidth = 5; g.beginPath(); g.moveTo(X(a) - nx * 12, Z(a) - nz * 12); g.lineTo(X(a) + nx * 12, Z(a) + nz * 12); g.stroke();
  const q = P[30], u = track.t[30]; g.fillStyle = '#ff3b30'; g.beginPath(); // 進行方向の矢印
  g.moveTo(X(q) + u.x * 13, Z(q) + u.z * 13); g.lineTo(X(q) - u.x * 7 + u.z * 8, Z(q) - u.z * 7 - u.x * 8); g.lineTo(X(q) - u.x * 7 - u.z * 8, Z(q) - u.z * 7 + u.x * 8); g.fill();
  return cv;
}
function makeThumb() { // 読み込んだ3Dモデルから、車の画像を作る
  const W = 1280, H = 960, out = document.createElement('canvas'); out.width = 640; out.height = 480;
  const sc = new THREE.Scene(); sc.background = new THREE.Color(0x232d3b);
  sc.add(new THREE.HemisphereLight(0xdfe9ff, 0x2a3038, 1.4));
  const dl = new THREE.DirectionalLight(0xffffff, 2.8); dl.position.set(5, 7, 6); sc.add(dl);
  const cm = new THREE.PerspectiveCamera(28, W / H, 0.5, 80); cm.position.set(5.6, 1.45, 6.4); cm.lookAt(0, 0.6, 0.2); // 左前から見た角度
  const p0 = carObj.position.clone(), r0 = carObj.rotation.clone();
  carObj.position.set(0, 0, 0); carObj.rotation.set(0, 0, 0, 'YXZ');
  wheels.forEach(w => { w.piv.rotation.y = 0; w.spin.rotation.x = 0; if (w.blur) w.blur.visible = false; if (w.rim) w.rim.visible = true; });
  scene.remove(carObj); sc.add(carObj);
  renderer.setPixelRatio(1); renderer.setSize(W, H, false); renderer.render(sc, cm);
  const g = out.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(renderer.domElement, 0, 0, 640, 480); // 2倍で描いて縮小(ギザギザ対策)
  sc.remove(carObj); scene.add(carObj); carObj.position.copy(p0); carObj.rotation.copy(r0);
  renderer.setPixelRatio(pr); fit();
  return out;
}
const courseCards = makeCards($('courseList'), COURSES, () => go('car'));
const carCards = makeCards($('carList'), CARS, () => go('race'));
courseCards[0].setImage(drawMap(pts)); carCards[0].box.textContent = '読み込み中…';
$('btnStart').onclick = () => go('course'); $('btnStart').disabled = false; // 準備ができたらSTARTを押せるように
$('bMenu').onclick = () => go('title');
document.querySelectorAll('.back').forEach(b => { b.onclick = () => go(b.dataset.to); });
go('title');

const dr = new DRACOLoader(); dr.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/draco/gltf/');
const loader = new GLTFLoader(); loader.setDRACOLoader(dr);
loader.load('PorscheGT3Rrexy.glb', g => {
  try { buildCar(g.scene); } catch (e) { fail('車の準備でエラー: ' + e.message); return; }
  $('loadNote').textContent = '車を準備中…'; carCards[0].box.textContent = '準備中…';
  setTimeout(() => { // 文字を表示してから、車の画像づくり(数秒かかることがある)
    try { carCards[0].setImage(makeThumb()); } catch (e) { console.warn(e); carCards[0].box.textContent = ''; }
    ready = true; resetCar(true); $('loadNote').textContent = '';
    if (waiting) startRace();
  }, 60);
},
  e => { const t = '読み込み中… ' + (e.loaded / 1e6).toFixed(1) + ' MB'; $('loadNote').textContent = '車を' + t; carCards[0].box.textContent = t; },
  e => fail('車モデルの読み込みに失敗しました。\nPorscheGT3Rrexy.glb が index.html と同じ場所にあるか確認してください。\n' + (e.message || e)));

// ---------- 毎フレームの処理 ----------
function physics(dt) {
  simT += dt;
  if (rev && (!key.B || key.G)) rev = false; // ボタンを離す/アクセルでバック終了
  car.step(dt, { steer: sIn, thr: rev ? key.B : key.G, brk: rev ? 0 : key.B, hb: key.H, rev }, (x, z) => { const a = Math.abs(track.near(x, z, idx).off); return a < HW + 0.3 ? 1 : a < HW + 2.2 ? 0.8 : 0.5; }); // 路面→グリップ(芝は低い)
  const q = track.near(car.x, car.z, idx), a = Math.abs(q.off), lim = WALL - 1.3;
  if (a > lim) { const t = track.t[q.i], s = q.off > 0 ? -1 : 1; car.bump(t.z * s, -t.x * s, a - lim); } // 壁
  if (idx > N * 0.9 && q.i < N * 0.1) { // スタートラインを通過
    if (lapStart != null) { lastLap = simT - lapStart; if (!bestLap || lastLap < bestLap) bestLap = lastLap; }
    lapStart = simT; lapNo++;
  }
  idx = q.i;
}
const ang = [0, 0, 0, 0];
function showCar(dt) {
  carObj.position.set(car.x, 0, car.z);
  carObj.rotation.set(clamp(-car.axf * 0.0009, -0.02, 0.02), car.yaw, clamp(car.ayf * 0.0008, -0.015, 0.015), 'YXZ'); // GT3は足が硬いので、車体の傾きはわずか(最大約1度)
  shadow.position.x = car.x; shadow.position.z = car.z; shadow.rotation.y = car.yaw;
  wheels.forEach((w, i) => {
    ang[i] = (ang[i] + car.w[i] * dt) % (Math.PI * 2); w.spin.rotation.x = ang[i];
    if (i < 2) w.piv.rotation.y = car.swa[i]; // 前輪は内側のほうが大きく切れる(アッカーマン)
  });
}
function showCam(dt) {
  camYaw += Math.atan2(Math.sin(car.yaw - camYaw), Math.cos(car.yaw - camYaw)) * Math.min(1, dt * 4);
  if (camBack) { const k = Math.min(1, dt * 7); camAz -= camAz * k; camEl -= camEl * k; if (Math.abs(camAz) + Math.abs(camEl) < 0.003) { camAz = camEl = 0; camBack = false; } } // 元の視点へゆっくり戻る
  // 車の中心を軸に、「後ろ上」の位置(距離は固定)を、スワイプした分だけ回す
  const cy = 0.9, r = Math.hypot(CAM.dist, CAM.h - cy), e = clamp(Math.atan2(CAM.h - cy, CAM.dist) + camEl, 0.03, 1.3), psi = camYaw + Math.PI + camAz;
  cam.position.set(car.x + Math.sin(psi) * r * Math.cos(e), cy + r * Math.sin(e), car.z + Math.cos(psi) * r * Math.cos(e));
  const la = CAM.look * Math.max(0, Math.cos(camAz)); // 横や前から見る時は、車の中心を見る
  cam.lookAt(car.x + Math.sin(camYaw) * la, 1.0, car.z + Math.cos(camYaw) * la);
  sky.position.copy(cam.position);
}
const fmt = t => t ? Math.floor(t / 60) + ':' + (t % 60).toFixed(3).padStart(6, '0') : '-:--.---';
let hudT = 0; const swi = $('swi'), swd = $('swd');
function hud(dt) {
  const deg = car.steer * 57.2958 * STEER.ratio; // ハンドルの角度(ステアリングレシオ12.5:1)
  swi.style.transform = 'rotate(' + (-deg).toFixed(1) + 'deg)';
  hudT += dt; if (hudT < 0.1) return; hudT = 0;
  swd.textContent = Math.round(Math.abs(deg)) + '°' + (deg > 3 ? ' ◀' : deg < -3 ? ' ▶' : '');
  $('spd').innerHTML = Math.round(Math.abs(car.kmh)) + '<small> km/h</small>';
  $('gear').textContent = 'GEAR ' + (car.gear < 0 ? 'R' : car.gear);
  $('rpmb').style.width = Math.min(100, car.rpm / 90) + '%'; $('rpmb').style.background = car.rpm > 8300 ? '#f44' : '#4fd';
  $('lap').textContent = (lapNo ? 'LAP ' + lapNo + '  ' + fmt(simT - lapStart) : 'スタートラインまで加速!') + '\nLAST ' + fmt(lastLap) + '   BEST ' + fmt(bestLap) + (rev ? '\nバック中(ボタンを離すと停止)' : Math.abs(car.kmh) < 2 ? '\nブレーキを2回押す(2回目は押し続ける)とバック\n画面をスワイプで視点を回せる(ダブルタップで戻る)' : '');
}
const H = 1 / 240; let acc = 0, last = performance.now(), fc = 0, ft = 0, warm = 0, probe = null, noDown = false;
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000, dt = Math.min(0.05, raw); last = now;
  if (phase !== 'race') return; // メニュー中は描かない(省電力)
  if (ready) {
    const tg = key.L - key.R; sIn += (tg - sIn) * Math.min(1, dt * (tg === 0 ? 11 : tg * sIn < 0 ? 8 : 5)); // ハンドルを切る/戻す速さ(大きいほど速い)
    acc += dt; while (acc >= H) { physics(H); acc -= H; }
    showCar(dt); hud(dt);
    fc++; ft += raw; // 重い時は解像度を自動で下げる(処理落ち対策)
    if (ft > 1.5) {
      const f = fc / ft; fc = 0; ft = 0;
      perf.textContent = 'FPS ' + f.toFixed(0) + ' / 描画 ' + renderer.info.render.calls + '回 / 三角形 ' + Math.round(renderer.info.render.triangles / 1000) + 'k';
      if (quality === 'auto' && ++warm > 3) {
        const old = pr;
        if (probe) { if (f < probe.fps + 4) { pr = probe.pr; noDown = true; } probe = null; } // 下げても軽くならなかったら、元に戻して、もう下げない
        else if (f < 45 && pr > 1 && !noDown) { probe = { fps: f, pr }; pr = Math.max(1, pr - 0.15); }
        else if (f > 58.5 && pr < maxPR) pr = Math.min(maxPR, pr + 0.05);
        if (pr !== old) { renderer.setPixelRatio(pr); showPR(); try { localStorage.setItem('pr', pr.toFixed(2)); } catch (e) { } }
      }
    }
  }
  showCam(dt);
  renderer.render(scene, cam);
}
requestAnimationFrame(frame);
