// Lantai 1 parkir, lantai 2 musola & dapur, lantai 3 bot, lantai 4 karyawan.
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const WARNA = { kerja: '#17A9A6', boss: '#E5B423', gagal: '#E0524A', selesai: '#4C86B8', jeda: '#8A929C' };
const TIM = {
  nebula: { x: -14, w: 8, kolom: 2, c: '#1B9B92', nama: 'Shopee Nebula' },
  konten: { x: -5, w: 10, kolom: 2, c: '#538ACC', nama: 'Iklan dan konten' },
  sistem: { x: 9, w: 18, kolom: 5, c: '#245B99', nama: 'Sistem dan web' },
};
const LINTASAN = { x: 19.3, z: 15.3 };
const LT = 6.4;                              // jarak antar lantai saat tampilan gedung
const acak = s => [...s].reduce((a, c) => a * 31 + c.charCodeAt(0) >>> 0, 7);
const menghadap = (dx, dz) => Math.atan2(-dx, -dz);
// Waktu solat Tasikmalaya dihitung harian (metode Kemenag: Subuh 20°, Isya 18°, Ashar Syafii).
// Algoritma posisi matahari standar (PrayTimes); dihitung lokal, jeda "sedang solat" singkat.
const DURASI_SOLAT = 6; // menit bot berada di musola tiap waktu solat
const KOTA = { lat: -7.3274, lng: 108.2207, tz: 7 };
const dtr = d => d * Math.PI / 180, rtd = r => r * 180 / Math.PI;
const dsin = d => Math.sin(dtr(d)), dcos = d => Math.cos(dtr(d)), dtan = d => Math.tan(dtr(d));
const dasin = x => rtd(Math.asin(x)), dacos = x => rtd(Math.acos(x)), datan2 = (y, x) => rtd(Math.atan2(y, x)), dacot = x => rtd(Math.atan(1 / x));
const putar = (a, b) => { a -= b * Math.floor(a / b); return a < 0 ? a + b : a; };
function matahari(jd) {
  const D = jd - 2451545, g = putar(357.529 + 0.98560028 * D, 360), q = putar(280.459 + 0.98564736 * D, 360);
  const L = putar(q + 1.915 * dsin(g) + 0.02 * dsin(2 * g), 360), e = 23.439 - 3.6e-7 * D;
  return { d: dasin(dsin(e) * dsin(L)), eq: q / 15 - putar(datan2(dcos(e) * dsin(L), dcos(L)) / 15, 24) };
}
function jamSolat(date) {
  let y = date.getFullYear(), m = date.getMonth() + 1; const d = date.getDate();
  if (m <= 2) { y--; m += 12; } const A = Math.floor(y / 100), B = 2 - A + Math.floor(A / 4);
  const jD = Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5 - KOTA.lng / 360;
  const noon = () => putar(12 - matahari(jD + .5).eq, 24);
  const sudut = (ang, t, ccw) => { const dc = matahari(jD + t).d; return noon() + (ccw ? -1 : 1) * dacos((-dsin(ang) - dsin(dc) * dsin(KOTA.lat)) / (dcos(dc) * dcos(KOTA.lat))) / 15; };
  const asar = t => { const dc = matahari(jD + t).d; return sudut(-dacot(1 + dtan(Math.abs(KOTA.lat - dc))), t); };
  const menit = h => putar(h + KOTA.tz - KOTA.lng / 15, 24) * 60;
  return [['Subuh', menit(sudut(20, 5 / 24, true))], ['Dzuhur', menit(noon()) + 2], ['Ashar', menit(asar(13 / 24))], ['Maghrib', menit(sudut(.833, 18 / 24)) + 2], ['Isya', menit(sudut(18, 18 / 24))]];
}
let jadwalHari = '', jadwal = [];
function solatSekarang() {
  const now = new Date(), kunci = now.toDateString();
  if (kunci !== jadwalHari) { jadwalHari = kunci; jadwal = jamSolat(now); }
  const m = now.getHours() * 60 + now.getMinutes();
  return jadwal.find(([, t]) => m >= t && m < t + DURASI_SOLAT)?.[0] || null;
}

export function bangun({ wadah, label, pilih, pilihKaryawan, onLantai, onLepas }) {
  const tenang = matchMedia('(prefers-reduced-motion: reduce)');
  const R = new T.WebGLRenderer({ antialias: true });
  R.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap;
  wadah.prepend(R.domElement);
  R.domElement.setAttribute('aria-hidden', 'true');
  const sc = new T.Scene(); sc.background = new T.Color('#081F38');
  const cam = new T.OrthographicCamera(-1, 1, 1, -1, -600, 900) // near negatif: tanah dan kota di belakang kamera ikut terlihat di bagian bawah;
  const AWAL = new T.Vector3(26, 54, 65);
  cam.position.copy(AWAL);
  const kontrol = new OrbitControls(cam, R.domElement);
  Object.assign(kontrol, { enableDamping: true, dampingFactor: .08, minZoom: .55, maxZoom: 7, minPolarAngle: .15, maxPolarAngle: 1.35, zoomToCursor: true, autoRotateSpeed: 1.2 });

  const hemi = new T.HemisphereLight('#ffffff', '#6f7b8c', 1.75); sc.add(hemi);
  const sun = new T.DirectionalLight('#ffeccc', 2);
  sun.position.set(26, 52, 20); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: .5, far: 220 });
  sun.shadow.bias = -.0005; sc.add(sun);

  // ---- Balok dan silinder, geometri serta material dipakai ulang ----
  const mats = {}, geos = {};
  const bahan = c => mats[c] ||= new T.MeshStandardMaterial({ color: c, roughness: .8 });
  const pasang = (m, x, y, z, g) => { m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  const box = (w, h, d, c, x, y, z, g) => {
    const geo = geos[[w, h, d]] ||= new RoundedBoxGeometry(w, h, d, 2, Math.min(.07, w / 3, h / 3, d / 3));
    return pasang(new T.Mesh(geo, bahan(c)), x, y + h / 2, z, g);
  };
  const silinder = (r, h, c, x, y, z, g) => {
    const geo = geos['s' + [r, h]] ||= new T.CylinderGeometry(r, r, h, 24);
    return pasang(new T.Mesh(geo, bahan(c)), x, y + h / 2, z, g);
  };


  const lantai = [0, 1, 2, 3].map(() => { const g = new T.Group(); sc.add(g); return g; });
  // Siang/malam mengikuti jam perangkat, dicek tiap menit (lihat terapkanWaktu).
  const langitMat = new T.MeshBasicMaterial();
  const kacaMalam = new T.MeshBasicMaterial({ color: '#FFD98C', transparent: true, opacity: .55 });
  const kacaGlow = [];         // lapisan cahaya jendela kantor, tampil saat malam
  const jendelaKotaNyala = []; // material jendela kota, menyala saat malam
  sc.fog = new T.Fog('#B9DBEB', 111, 178);
  let malam = null, cahaya = 'auto';
  function terapkanWaktu() {
    const jam = cahaya === 'siang' ? 12 : cahaya === 'malam' ? 22 : new Date().getHours();
    langitMat.color.set(jam < 5 || jam >= 19 ? '#1B2F55' : jam >= 16 ? '#F2A65A' : '#A8D8F0');
    const m = jam < 6 || jam >= 18;
    if (m === malam) return;
    malam = m;
    sc.background.set(m ? '#18345A' : '#B9DBEB');
    sc.fog.color.copy(sc.background);
    hemi.color.set(m ? '#B7C9FF' : '#F4FCFF');
    hemi.intensity = m ? 1.6 : 2.1;
    sun.color.set(m ? '#FFD69A' : '#FFF0D8');
    sun.intensity = m ? 1.45 : 2.4;
    kacaGlow.forEach(g => g.visible = m);
    jendelaKotaNyala.forEach(([b, i]) => b.emissiveIntensity = m ? i : 0);
    tanahKota.color.set(m ? '#7796C8' : '#FFFFFF');
  }
  const dinding = [];
  const ekstensi = []; // perpanjangan dinding sampai lantai di atasnya, tampil hanya di tampilan Gedung
  function cangkang(g, fi) {
    [[0, -1, 43, 17.3], [0, 1, 43, 17.3], [-1, 0, 35, 21.3], [1, 0, 35, 21.3]].forEach(([nx, nz, panjang, jarak], i) => {
      const d = new T.Group(); g.add(d);
      d.position.set(nx * jarak, 0, nz * jarak); d.rotation.y = menghadap(nx, nz);
      if (fi === 0 && nz === 1) {
        for (const x of [-13.75, 13.75]) box(15.5, 3.18, .4, '#E7E3DA', x, 0, 0, d);
        dinding.push({ d, nx, nz, fi });
        return;
      }
      box(panjang, 2.9, .4, '#E7E3DA', 0, 0, 0, d); box(panjang, .28, .5, '#0F345B', 0, 2.9, 0, d);
      for (const x of [-panjang * .34, -panjang * .12, panjang * .12, panjang * .34]) {
        const kaca = new T.Mesh(new T.PlaneGeometry(3, 1.5), langitMat); kaca.position.set(x, 1.5, .26); d.add(kaca);
        const glow = new T.Mesh(new T.PlaneGeometry(2.75, 1.3), kacaMalam); glow.position.set(x, 1.5, .266); glow.visible = false; kacaGlow.push(glow); d.add(glow);
        box(.1, 1.5, .06, '#ffffff', x, .75, .27, d); box(3.2, .1, .06, '#ffffff', x, 1.5, .27, d);
      }
      const ek = [box(panjang, LT - 3.6, .4, '#E7E3DA', 0, 3.18, 0, d)];
      for (const f of [-.34, -.12, .12, .34]) { const k = new T.Mesh(new T.PlaneGeometry(3, 1.8), langitMat); k.position.set(f * panjang, 3.18 + (LT - 3.6) / 2, .26); d.add(k); ek.push(k); }
      ek.forEach(o => { o.visible = false; ekstensi.push(o); });
      dinding.push({ d, nx, nz, fi });
    });
  }
  const tanaman = (x, z, g) => {
    box(.8, .7, .8, '#E8E4DC', x, 0, z, g); box(.14, .6, .14, '#6B4A2B', x, .7, z, g);
    [[0, 1.2, 0, .95], [.25, 1.85, .1, .65], [-.2, 1.8, -.15, .55], [0, 2.3, 0, .4]].forEach(([a, y, b, s]) => box(s, s, s, '#3E8E4E', x + a, y, z + b, g));
  };

  // ---- Aksesoris industrial: kaca pembatas ruangan, jam, kanvas quote, papan pin, vas ----
  const bidang = (geo, mat, x, y, z, g) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  const aksesoris = (x, y, z, ry, g, buat) => { const d = new T.Group(); g.add(d); d.position.set(x, y, z); d.rotation.y = ry; buat(d); return d; };
  const kacaPartisi = new T.MeshPhysicalMaterial({ color: '#CFE6EC', transparent: true, opacity: .22, roughness: .05, metalness: .05, side: T.DoubleSide });
  function partisiZ(x, z1, z2, g, tinggi = 2.6) {
    const panjang = z2 - z1, mid = (z1 + z2) / 2, grp = new T.Group();
    grp.position.set(x, 0, mid); g.add(grp);
    box(.14, .1, panjang, '#20242B', 0, 0, 0, grp); box(.14, .1, panjang, '#20242B', 0, tinggi - .1, 0, grp);
    const n = Math.max(2, Math.round(panjang / 3));
    for (let i = 0; i <= n; i++) box(.14, tinggi, .1, '#2B2F36', 0, 0, -panjang / 2 + i * panjang / n, grp);
    const kaca = new T.Mesh(new T.BoxGeometry(.035, tinggi - .2, Math.max(.3, panjang - .12)), kacaPartisi);
    kaca.position.y = tinggi / 2; grp.add(kaca);
  }
  function jamDinding(x, y, z, ry, g) {
    aksesoris(x, y, z, ry, g, d => {
      bidang(new T.CircleGeometry(.3, 28), bahan('#20242B'), 0, 0, 0, d);
      bidang(new T.CircleGeometry(.25, 28), bahan('#F4F1EA'), 0, 0, .01, d);
      bidang(new T.PlaneGeometry(.025, .17), bahan('#20242B'), 0, .06, .02, d);
      bidang(new T.PlaneGeometry(.13, .025), bahan('#20242B'), .045, 0, .02, d);
    });
  }
  const kanvasCache = {};
  function kanvasMat(teks, bg, warna) {
    return kanvasCache[teks] ||= (() => {
      const k = document.createElement('canvas'); k.width = 512; k.height = 320;
      const c = k.getContext('2d');
      c.fillStyle = bg; c.fillRect(0, 0, 512, 320);
      c.fillStyle = warna; c.font = teks === 'FahmyID' ? '800 102px system-ui,sans-serif' : '700 44px system-ui,sans-serif'; c.textAlign = 'center';
      const baris = teks.split('\n');
      baris.forEach((b, i) => c.fillText(b, 256, 150 + i * 56 - (baris.length - 1) * 28));
      const t = new T.CanvasTexture(k); t.colorSpace = T.SRGBColorSpace;
      return new T.MeshBasicMaterial({ map: t });
    })();
  }
  function kanvas(x, y, z, ry, g, teks, bg, warna, w = .95, h = .6) {
    aksesoris(x, y, z, ry, g, d => {
      bidang(new T.PlaneGeometry(w + .08, h + .08), bahan('#2B2F36'), 0, 0, 0, d);
      bidang(new T.PlaneGeometry(w, h), kanvasMat(teks, bg, warna), 0, 0, .01, d);
    });
  }
  function papanBoard(x, y, z, ry, g) {
    aksesoris(x, y, z, ry, g, d => {
      bidang(new T.PlaneGeometry(1.1, .75), bahan('#6B4A2B'), 0, 0, 0, d);
      bidang(new T.PlaneGeometry(1, .65), bahan('#D8C49A'), 0, 0, .005, d);
      [['#FDE68A', -.28, .15], ['#BFE3D0', .08, .1], ['#FBCFE8', -.1, -.12], ['#BFDBFE', .3, -.08]].forEach(([c, px, py]) => {
        bidang(new T.PlaneGeometry(.18, .14), bahan(c), px, py, .01, d);
        bidang(new T.CircleGeometry(.012, 8), bahan('#B02E25'), px, py + .06, .015, d);
      });
    });
  }
  function vas(x, z, g, y = 0) {
    silinder(.13, .3, '#B4553A', x, y, z, g); silinder(.1, .26, '#B4553A', x, y + .28, z, g);
    [0, 1, 2, 3].forEach(i => { const a = i / 4 * Math.PI * 2; box(.04, .45, .04, '#3E8E4E', x + Math.cos(a) * .05, y + .5, z + Math.sin(a) * .05, g); });
    [['#E05C6E', 0, 0], ['#F2C14E', .07, .04], ['#E9E9E9', -.06, .05]].forEach(([c, dx, dz]) => silinder(.08, .07, c, x + dx, y + .9, z + dz, g));
  }

  // ---- Reaksi emoji di atas kepala sesuai aktivitas santai ----
  const emojiCache = {};
  function emojiMat(ch) {
    return emojiCache[ch] ||= (() => {
      const k = document.createElement('canvas'); k.width = 64; k.height = 64;
      const c = k.getContext('2d'); c.font = '48px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(ch, 32, 36);
      const t = new T.CanvasTexture(k); t.colorSpace = T.SRGBColorSpace;
      return new T.SpriteMaterial({ map: t, transparent: true, depthTest: false });
    })();
  }
  const EMOJI_AKT = { game: '🎮', tidur: '💤', solat: '🙏' };
  // Gelembung pikiran bot yang sedang bekerja: emoji naik pelan, memudar, lalu diganti. Menunggu Boss dan gagal tetap diam dan bergoyang.
  const EMOJI_KERJA = ['💻', '⚙️', '💡', '📝'], EMOJI_TETAP = { boss: '❓', gagal: '⚠️' };

  // ---- Detail atap (AC, tandon, tiang bendera; tampil hanya di tampilan Gedung) ----
  const atapGrup = new T.Group(); sc.add(atapGrup); atapGrup.position.y = 3 * LT;
  function acUnit(x, z, g) {
    box(1.1, .5, .7, '#D8DCE1', x, 3.3, z, g); box(.9, .04, .5, '#AEB4BC', x, 3.8, z, g);
    [-.3, 0, .3].forEach(dz => box(.75, .03, .04, '#6B7280', x, 3.62, z + dz, g));
  }
  function tandon(x, z, g) { silinder(.75, 1.3, '#1F6E63', x, 3.3, z, g); silinder(.8, .12, '#14544B', x, 3.3 + 1.3, z, g); }
  function tiangBendera(x, z, g) {
    box(.08, 2.6, .08, '#D8DCE1', x, 3.3, z, g);
    box(.55, .3, .02, '#B5342B', x + .33, 3.3 + 2, z, g); box(.55, .15, .02, '#F4F1EA', x + .33, 3.3 + 1.7, z, g);
  }
  acUnit(14.5, -14.5, atapGrup); acUnit(16.2, -14.5, atapGrup);
  tandon(-17.5, 14.5, atapGrup);
  tiangBendera(-19.6, -16, atapGrup);

  // ---- Tangga luar penghubung lantai (tampil hanya di tampilan Gedung) ----
  const tanggaGrup = new T.Group(); sc.add(tanggaGrup);
  function anakTangga(x, zA, zB, yA, g, langkah = 16, lebar = 2.3) {
    const stepD = (zB - zA) / langkah, stepH = LT / langkah, grp = new T.Group(); g.add(grp);
    for (let i = 0; i < langkah; i++) {
      box(lebar, stepH + .05, Math.abs(stepD) + .1, i % 2 ? '#7A5A34' : '#8C6B3E', x, yA + i * stepH, zA + stepD * (i + .5), grp);
      if (i % 3 === 0) [-lebar / 2, lebar / 2].forEach(dx => box(.07, stepH * 3.3, .07, '#20242B', x + dx, yA + i * stepH, zA + stepD * i, grp));
    }
    box(lebar + .3, .14, 2.2, '#5A4228', x, yA + langkah * stepH, zB + (zB > zA ? 1 : -1), grp);
    return grp;
  }
  function tangga(x, g) {
    anakTangga(x, -7.6, 1.6, 0, g);
    anakTangga(x + 3, 1.6, -7.6, LT, g);
    anakTangga(x, -7.6, 1.6, 2 * LT, g);
  }
  tangga(23.6, tanggaGrup);

  const spot = [];
  const [g1, g2, g3, g4] = lantai;

  // ===================== LANTAI 3: KANTOR =====================
  const polaLantai = (gambar, ukuran = 512) => {
    const k = document.createElement('canvas'); k.width = k.height = ukuran;
    gambar(k.getContext('2d'));
    const tekstur = new T.CanvasTexture(k); tekstur.colorSpace = T.SRGBColorSpace;
    return tekstur;
  };
  const bayangMat = new T.MeshBasicMaterial({ map: polaLantai(c => {
    const gr = c.createRadialGradient(32, 32, 6, 32, 32, 32);
    gr.addColorStop(0, '#19162A88'); gr.addColorStop(1, '#19162A00');
    c.fillStyle = gr; c.fillRect(0, 0, 64, 64);
  }, 64), transparent: true, depthWrite: false });
  const alas = new T.PlaneGeometry(1, 1);
  function bayang(g, x, z, w, d) {
    const m = bidang(alas, bayangMat, x, .068, z, g);
    m.rotation.x = -Math.PI / 2; m.scale.set(w, d, 1);
  }
  function lantaiKayu(grup) {
    const map = polaLantai(c => {
      c.fillStyle = '#B3815C'; c.fillRect(0, 0, 512, 512);
      for (let j = 0; j < 16; j++) for (let i = -1; i < 4; i++) {
        const x = i * 128 + (j % 2) * 64;
        c.fillStyle = ['#EAC198', '#F0CEAB', '#DDAF85', '#EDC296'][(i + j * 3 + 4) % 4];
        c.fillRect(x, j * 32, 127, 31);
        c.fillStyle = '#FEF2CF59'; c.fillRect(x + 8, j * 32 + 6, 80, 2);
      }
    });
    map.wrapS = map.wrapT = T.RepeatWrapping; map.repeat.set(3, 3);
    const kayu = box(43, .6, 35, '#AE845F', 0, -.6, 0, grup);
    kayu.material = new T.MeshStandardMaterial({ map });
  }
  lantaiKayu(g3);
  lantaiKayu(g4);
  cangkang(g4, 3);
  for (const x of [-19, 19]) for (const z of [-14, 0, 14]) tanaman(x, z, g4);
  kanvas(0, 1.8, -16.95, 0, g4, 'FahmyID', '#0F345B', '#FFFFFF', 5, 2);
  for (const x of [-10, 10]) {
    box(15, .04, 28, '#2C636D', x, 0, 0, g4);
    box(14.6, .02, 27.6, '#47858A', x, .04, 0, g4);
  }
  // Furnitur tetap berbagi satu geometri dan satu draw call.
  const dekor = [];
  function balok(w, h, d, warna, x, y, z) { dekor.push({ w, h, d, warna, x, y, z }); }
  function sofa(x, z, warna, arah = 1) {
    bayang(g3, x, z, 7, 3);
    balok(5.2, .55, 1.6, warna, x, .1, z);
    balok(5.2, 1.1, .45, warna, x, .55, z + arah * .7);
    for (const sisi of [-1, 1]) {
      balok(.43, 1.05, 1.8, warna, x + sisi * 2.42, .1, z);
      balok(.65, .64, .38, sisi === -1 ? '#FFCD4B' : '#FEF3D5', x + sisi * 1.82, .64, z + arah * .21);
    }
  }
  const gagang = new T.TorusGeometry(.088, .026, 6, 12);
  function cangkir(g, x, y, z, skala = 1) {
    const mug = new T.Group(); mug.position.set(x, y, z); mug.scale.setScalar(skala); g.add(mug);
    silinder(.18, .34, '#FFF5DF', 0, 0, 0, mug);
    silinder(.145, .012, '#5E341E', 0, .34, 0, mug);
    bidang(gagang, bahan('#FFF5DF'), .207, .175, 0, mug);
  }
  function sudutKopi(x, z, warna) {
    const arah = z > 0 ? -1 : 1;
    sofa(x, z, warna, arah);
    balok(3.1, .19, 1.4, '#EBA765', x, .72, z - arah * 2.35);
    for (const sisi of [-1, 1]) {
      const a = x + sisi * .92, tepi = x + sisi * 3;
      balok(.2, .72, 1.2, '#644741', a, .05, z - arah * 2.35);
      cangkir(g3, a, .91, z - arah * 2.3);
      spot.push({ act: 'obrol', grup: g3, fi: 2, x: a, z, ry: menghadap(-sisi, -arah), pose: 'duduk', y: 0,
        prop: 'gelas', jalur: [[tepi, 0], [tepi, z - arah * 1.13], [a, z - arah * 1.13], [a, z]] });
    }
  }
  // Rak pengiriman dan boks dengan pita pengemas.
  for (const x of [-16.7, -14.65, -12.6]) {
    for (const y of [.2, 1.42, 2.64]) {
      balok(2.1, .15, 1.65, '#25446A', x, y, -12.4);
      balok(1.7, .91, 1.36, y === 2.64 ? '#D99049' : '#F2B965', x, y + .16, -12.4);
      balok(.27, .94, 1.39, '#FFF0C8', x, y + .16, -12.4);
    }
  }
  // Area studio konten dengan kamera dan dua lampu panel.
  balok(6.5, 3.45, .28, '#35456E', -5, 0, -13.1);
  balok(5.8, 2.85, .18, '#EFA975', -5, .35, -12.92);
  kanvas(-5, 1.95, -12.79, 0, g3, 'FahmyID', '#143A66', '#FFD053', 4.9, 2.25);
  for (const x of [-8, -5, -2]) {
    const kamera = x === -5;
    balok(.17, 1.85, .17, '#132D49', x, 0, -10.8);
    balok(1.25, kamera ? .83 : 1.46, .56, '#142844', x, 1.75, -10.8);
    balok(1.02, kamera ? .57 : 1.23, .09, kamera ? '#4B99A9' : '#FFF6C2', x, 1.87, -10.5);
  }
  for (const x of [-19.6, -10, 0, 10, 19.6]) {
    balok(.45, 3.25, .45, '#214364', x, 0, -16.87);
    balok(.24, 2.35, .12, '#FFDB82', x, .62, -16.61);
  }
  for (const x of [-14, -5, 9]) balok(6.5, .08, .65, '#FFF3B0', x, 2.83, -16.76);

  box(40.6, .04, 2.2, '#D65E3A', 0, 0, -15.3, g3); box(40.6, .04, 2.2, '#D65E3A', 0, 0, 15.3, g3);
  box(2.2, .04, 28.4, '#D65E3A', -19.3, 0, 0, g3); box(2.2, .04, 28.4, '#D65E3A', 19.3, 0, 0, g3);
  for (let x = -17; x <= 17; x += 2) { box(.9, .02, .1, '#F1D9CF', x, .04, -15.3, g3); box(.9, .02, .1, '#F1D9CF', x, .04, 15.3, g3); }
  for (const { x, c, w } of Object.values(TIM)) {
    const karpet = box(w - .38, .05, 11.8, c, x, 0, -7.6, g3);
    karpet.material = new T.MeshStandardMaterial({ color: c, map: polaLantai(ctx => {
      ctx.fillStyle = '#DADADA'; ctx.fillRect(0, 0, 512, 512);
      ctx.fillStyle = '#F4F4F4'; ctx.fillRect(7, 7, 498, 498);
      ctx.fillStyle = '#FFFFFF';
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
        if ((i + j) % 2) ctx.fillRect(8 + i * 62, 8 + j * 62, 62, 62);
      }
      ctx.strokeStyle = '#B6B6B6'; ctx.lineWidth = 2; ctx.strokeRect(14, 14, 484, 484);
    }) });
    for (const sisi of [-1, 1]) {
      const a = x + sisi * 1.1;
      spot.push({ act: 'ngopi', grup: g3, fi: 2, x: a, z: -1.55, ry: menghadap(-sisi, .25), pose: 'berdiri', y: 0, prop: 'gelas', jalur: [[a, 0], [a, -1.55]] });
    }
  }
  box(8, .05, 11.8, '#AA5C58', -3.6, 0, 7.6, g3);   // poker
  box(6.4, .05, 11.8, '#7760AC', 3.9, 0, 7.6, g3);  // game
  box(5.6, .05, 11.8, '#587388', 10.2, 0, 7.6, g3); // gym
  box(4.8, .05, 11.8, '#438CA1', 15.6, 0, 7.6, g3); // tidur
  cangkang(g3, 2);
  [[-17.6, -13.6], [17.6, -13.6], [-17.6, 13.6], [17.6, 13.6], [-7.8, 13], [8, 13]].forEach(p => tanaman(...p, g3));

  // ---- Kaca pembatas ruangan (konsep industrial) + aksesoris dinding lantai kantor ----
  [-10, 0].forEach(x => partisiZ(x, -13.4, -1.8, g3));           // sekat antar divisi
  [.5, 7.2, 13.0].forEach(x => partisiZ(x, 1.8, 13.4, g3));            // sekat sudut santai (poker/game/gym/tidur)
  const kutip1 = 'MALAS TERTINDAS\nLAMBAN TERTINGGAL\nBERHENTI MATI', kutip2 = 'KERJA TUNTAS\nHASIL JELAS',
    kutip3 = 'FOKUS. EKSEKUSI.\nEVALUASI.', kutip4 = 'DISIPLIN HARI INI\nHASIL BESOK';
  jamDinding(-10.04, 2.1, -10.8, -Math.PI / 2, g3); kanvas(-10.04, 1.75, -7.4, -Math.PI / 2, g3, kutip1, '#0E6E6C', '#F4F1EA'); papanBoard(-10.04, 1.7, -4, -Math.PI / 2, g3);
  jamDinding(-9.96, 2.1, -4, Math.PI / 2, g3); kanvas(-9.96, 1.75, -7.4, Math.PI / 2, g3, kutip2, '#3A6E9E', '#F4F1EA'); papanBoard(-9.96, 1.7, -10.8, Math.PI / 2, g3);
  jamDinding(-.04, 2.1, -10.8, -Math.PI / 2, g3); kanvas(-.04, 1.75, -7.4, -Math.PI / 2, g3, kutip3, '#3A6E9E', '#F4F1EA'); papanBoard(-.04, 1.7, -4, -Math.PI / 2, g3);
  jamDinding(.04, 2.1, -4, Math.PI / 2, g3); kanvas(.04, 1.75, -7.4, Math.PI / 2, g3, kutip4, '#22508A', '#F4F1EA'); papanBoard(.04, 1.7, -10.8, Math.PI / 2, g3);
  jamDinding(.46, 2.1, 4, -Math.PI / 2, g3); kanvas(.46, 1.75, 10, -Math.PI / 2, g3, 'SANTAI DULU\nBIAR WARAS', '#5A2C3A', '#F4F1EA');
  jamDinding(.54, 2.1, 10, Math.PI / 2, g3); kanvas(.54, 1.75, 4, Math.PI / 2, g3, 'GAME ON\nJAGA RITME', '#3B3560', '#F4F1EA');
  kanvas(7.16, 1.75, 5, -Math.PI / 2, g3, 'GYM CORNER\nOTOT BAJA', '#3A3F48', '#F4F1EA'); jamDinding(7.24, 2.1, 10, Math.PI / 2, g3);
  jamDinding(12.96, 2.1, 5, -Math.PI / 2, g3); kanvas(13.04, 1.75, 10, Math.PI / 2, g3, 'TIDUR CUKUP\nMIKIR LANCAR', '#1F4560', '#F4F1EA');
  [[-16.8, -12.6], [16.8, -12.6], [-9.6, -1.9], [9.6, -1.9], [-2, 13.2], [18, 13.2]].forEach(([x, z]) => vas(x, z, g3));

  // Poker oval 12 kursi: bot yang menunggu jadwal.
  const P = { x: -3.6, z: 7.6 };
  [[1.8, 3.9, .16, '#5B3416', .9], [1.55, 3.6, .06, '#14794A', 1.06], [1.05, 2.9, .01, '#1A9159', 1.12]].forEach(([rx, rz, h, c, y]) => silinder(1, h, c, P.x, y, P.z, g3).scale.set(rx, 1, rz));
  [-2.2, 2.2].forEach(z => silinder(.35, .9, '#2B1A0E', P.x, 0, P.z + z, g3));
  const bersama = [-.9, -.45, 0, .45, .9].map(z => box(.55, .03, .36, '#ffffff', P.x, 1.14, P.z + z, g3));
  box(.34, .2, .48, '#B02E25', P.x, 1.13, P.z + 1.7, g3);
  const kartuTerbang = box(.36, .03, .5, '#ffffff', P.x, 1.3, P.z, g3), keping = silinder(.17, .1, '#E5B423', P.x, 1.3, P.z, g3);
  for (let i = 0; i < 12; i++) {
    const t = (i + .5) / 12 * Math.PI * 2, x = P.x + Math.sin(t) * 2.75, z = P.z + Math.cos(t) * 4.75;
    box(.8, .2, .8, '#20242B', x, .55, z, g3); box(.14, .55, .14, '#3A3F47', x, 0, z, g3);
    const chip = new T.Group(); g3.add(chip); chip.visible = false;
    chip.position.set(P.x + Math.sin(t) * 1.2, 1.12, P.z + Math.cos(t) * 3.05);
    ['#D64545', '#2F6FD0', '#E5B423'].forEach((c, k) => silinder(.11, .08 + (i + k) % 4 * .05, c, (k - 1) * .24, 0, 0, chip));
    spot.push({ act: 'poker', grup: g3, fi: 2, x, z, ry: menghadap(P.x - x, (P.z - z) * .45), pose: 'duduk', y: 0, prop: 'kartu', chip, jalur: [[P.x + Math.sign(x - P.x) * 3.6, 0], [P.x + Math.sign(x - P.x) * 3.6, z], [x, z]] });
  }
  let pemenang = null;
  function mainPoker(s) {
    const duduk = new Set([...orang.values()].filter(o => o.spot?.act === 'poker' && !o.rute.length).map(o => o.spot));
    const kursi = spot.filter(x => x.act === 'poker');
    kursi.forEach(x => x.chip.visible = duduk.has(x) && g3.visible);
    const isi = kursi.filter(x => duduk.has(x));
    kartuTerbang.visible = keping.visible = !!isi.length && !tenang.matches && g3.visible;
    pemenang = null;
    if (!isi.length || tenang.matches) return;
    const ke = isi[Math.floor(s * 1.4) % isi.length], f = (s * 1.4) % 1;
    kartuTerbang.position.set(P.x + (ke.chip.position.x - P.x) * f, 1.25 + Math.sin(f * Math.PI) * .6, P.z + (ke.chip.position.z - P.z) * f);
    kartuTerbang.rotation.y = f * 7;
    const menang = s % 9 > 7, siapa = isi[(Math.floor(s / 9) * 5 + 3) % isi.length];
    const dari = menang ? { x: P.x, z: P.z - 1.6 } : isi[Math.floor(s * .8) % isi.length].chip.position;
    const tuju = menang ? siapa.chip.position : { x: P.x, z: P.z - 1.6 };
    const gg = menang ? (s % 9 - 7) / 2 : (s * .8) % 1;
    keping.position.set(dari.x + (tuju.x - dari.x) * gg, 1.3 + Math.sin(gg * Math.PI) * .9, dari.z + (tuju.z - dari.z) * gg);
    bersama.forEach((k, i) => k.visible = s % 9 > i * 1.2);
    if (menang) pemenang = siapa;
  }

  // Pojok game.
  box(4.2, .7, .9, '#2A2440', 3.9, 0, 3.6, g3); box(3.8, 2.1, .18, '#14161A', 3.9, .8, 3.6, g3);
  const layarGame = new T.Mesh(new T.PlaneGeometry(3.5, 1.8), new T.MeshBasicMaterial({ color: '#2F6FD0' }));
  layarGame.position.set(3.9, 1.85, 3.71); g3.add(layarGame);
  const bola = box(.22, .22, .05, '#FFE066', 3.9, 1.7, 3.74, g3);
  sofa(3.85, 10.5, '#664093');
  for (const sisi of [-1, 1]) balok(.16, .72, .09, '#F3F8FF', 3.9 + sisi * 1.55, 1.48, 3.76);
  [2.5, 3.9, 5.3].forEach(x => spot.push({ act: 'game', grup: g3, fi: 2, x, z: 10.5, ry: 0, pose: 'duduk', y: 0, prop: 'stik', jalur: [[1.17, 0], [1.17, 8.95], [x, 8.95], [x, 10.5]] }));

  // Gym.
  const sabuk = [];
  [8.8, 11.4].forEach(x => {
    box(1.4, .35, 2.6, '#20242B', x, 0, 3.8, g3); box(1.1, .06, 2.3, '#5B616C', x, .35, 3.8, g3);
    box(.1, 1.5, .1, '#C9CDD3', x - .6, .35, 4.9, g3); box(.1, 1.5, .1, '#C9CDD3', x + .6, .35, 4.9, g3);
    for (let i = 0; i < 4; i++) sabuk.push(box(1.05, .02, .12, '#8D93A0', x, .41, 2.9 + i * .6, g3));
    spot.push({ act: 'gym', grup: g3, fi: 2, x, z: 3.6, ry: menghadap(0, 1), pose: 'treadmill', y: .42, prop: null, jalur: [[x, 0], [x, 3.6]] });
  });
  box(1, .5, 2.6, '#B02E25', 10.2, .1, 8.2, g3);
  box(.14, 2, .14, '#C9CDD3', 9.3, 0, 9.3, g3); box(.14, 2, .14, '#C9CDD3', 11.1, 0, 9.3, g3);
  const barbel = new T.Group(); g3.add(barbel); barbel.position.set(10.2, 1.9, 9);
  box(3, .1, .1, '#C9CDD3', 0, -.05, 0, barbel); [-1.4, 1.4].forEach(x => box(.2, .8, .8, '#101216', x, -.4, 0, barbel));
  spot.push({ act: 'gym', grup: g3, fi: 2, x: 10.2, z: 8.1, ry: 0, pose: 'bench', y: .6, prop: null, jalur: [[10.2, 0], [10.2, 8.1]] });

  // Kasur tidur siang.
  [3.6, 7.4, 11.2].forEach(z => {
    box(3.4, .45, 1.6, '#6B4A2B', 15.6, 0, z, g3); box(3.2, .2, 1.45, '#F4F1EA', 15.6, .45, z, g3);
    box(.7, .22, 1.1, '#ffffff', 16.8, .65, z, g3);
    spot.push({ act: 'tidur', grup: g3, fi: 2, x: 15.4, z, ry: Math.PI / 2, pose: 'tidur', y: .65, prop: 'selimut', jalur: [[13.4, 0], [13.4, z], [15.4, z]] });
  });

  // ---- Ruang kerja Project Manager (Fahra), di petak kosong sebelah poker ----
  const PM = { x: -13.1, z: 7.6 }, PM_DESK = { x: -14.3, z: 4.6 };
  box(11, .05, 11.6, '#0F345B', PM.x, 0, PM.z, g3);
  box(10.6, .02, .1, '#E5B423', PM.x, .04, PM.z - 5.75, g3); // garis emas di ambang pintu (sisi aisle)
  partisiZ(-7.6, 1.8, 13.4, g3); // kaca pembatas dengan ruang poker
  box(6.6, .012, 4.95, '#426791', -13.85, .052, 9.8, g3);
  sudutKopi(-13.95, 8.75, '#DC7140');
  sudutKopi(-14, -3.3, '#24628A');
  const isi = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshStandardMaterial(), dekor.length);
  dekor.forEach(({ w, h, d, warna, x, y, z }, i) => {
    isi.setMatrixAt(i, new T.Matrix4().makeScale(w, h, d).setPosition(x, y + h / 2, z));
    isi.setColorAt(i, new T.Color(warna));
  });
  isi.castShadow = isi.receiveShadow = true; g3.add(isi);
  box(1.5, .72, .75, '#6B4A2B', -9.2, 0, 11.6, g3); box(1.4, .1, .65, '#D9B27C', -9.2, .72, 11.6, g3); // meja tamu
  [[-.5, -.3], [.5, -.3]].forEach(([dx, dz]) => box(.5, .55, .5, '#8A5A32', -9.2 + dx, 0, 11.6 + .85 + dz, g3)); // kursi tamu
  box(2.2, 1.9, .4, '#4A2E1B', -17.8, 0, 11.6, g3); // rak piala/buku
  for (let i = 0; i < 3; i++) box(1.9, .04, .32, '#D8C49A', -17.8, .55 + i * .6, 11.6, g3);
  vas(-9.2, 9.6, g3); vas(-17.9, 3.0, g3);
  jamDinding(-7.64, 2.3, 4.0, -Math.PI / 2, g3); kanvas(-7.64, 1.8, 10.5, -Math.PI / 2, g3, 'FOKUS TIM\nHASIL TIM', '#0F345B', '#E5B423', 1.1, .62);
  kanvas(-7.56, 2.0, PM.z, Math.PI / 2, g3, 'FAHRA\nPROJECT MANAGER', '#0F345B', '#E5B423', 1.3, .78); // nameplate kebaca dari sisi poker

  // ===================== LANTAI 2: MUSOLA & DAPUR =====================
  box(43, .6, 35, '#C7CBD2', 0, -.6, 0, g2);
  box(20, .05, 24, '#1F6E63', -10.5, 0, -1, g2);   // karpet musola (barat)
  box(18, .05, 24, '#D8C49A', 9.5, 0, -1, g2);     // lantai dapur (timur)
  cangkang(g2, 1);
  tanaman(-18, 13.4, g2); tanaman(18, 13.4, g2); tanaman(-1, 13.4, g2);
  partisiZ(0, -14, 1, g2);
  jamDinding(-.04, 2.1, -4, -Math.PI / 2, g2); kanvas(-.04, 1.75, -9, -Math.PI / 2, g2, 'JAGA SOLAT\nJAGA HATI', '#15605A', '#F4F1EA');
  jamDinding(.04, 2.1, -9, Math.PI / 2, g2); papanBoard(.04, 1.7, -4, Math.PI / 2, g2);
  vas(-15, -1.8, g2); vas(15, -1.8, g2);
  // Mihrab + sajadah menghadap -z (kiblat ditandai arah utara denah).
  box(3.2, 3, .6, '#14544B', -10.5, 0, -14.8, g2); box(2.2, 2.4, .3, '#0E3F38', -10.5, .2, -14.5, g2);
  box(.8, 1.6, .8, '#8A5A32', -6, 0, -14.4, g2); box(1, .3, 1, '#6B4A2B', -6, 1.6, -14.4, g2); // mimbar
  for (let b = 0; b < 4; b++) for (let k = 0; k < 5; k++) {
    const x = -17 + k * 3.2, z = -11 + b * 3.4;
    box(1.5, .04, 2.4, b % 2 ? '#15605A' : '#2B8278', x, .05, z, g2); box(1.5, .05, .5, '#E5B423', x, .06, z - .95, g2);
    spot.push({ act: 'solat', grup: g2, fi: 1, x, z: z + .3, ry: menghadap(0, -1), pose: 'solat', y: 0, prop: null, jalur: [[x, 2], [x, z + .3]] });
  }
  // Dapur: counter, kulkas, mesin kopi, meja makan.
  box(7, 1.1, 1.3, '#7A4F2A', 9.5, 0, -13.2, g2); box(7.2, .12, 1.4, '#EFE9DD', 9.5, 1.1, -13.2, g2);
  box(1, 1, .8, '#20242B', 6.6, 1.22, -13.1, g2); box(.3, .3, .1, '#E5B423', 6.6, 1.7, -12.7, g2);
  box(1.3, 2.6, 1.2, '#D9DEE4', 13.4, 0, -13.2, g2); box(.08, .9, .1, '#7C8591', 12.9, 1.2, -13.85, g2);
  [8, 9.5, 11].forEach(x => spot.push({ act: 'ngopi', grup: g2, fi: 1, x, z: -11.6, ry: menghadap(0, -1), pose: 'berdiri', y: 0, prop: 'gelas', jalur: [[x, 2], [x, -11.6]] }));
  [[6.5, 2], [11, 2], [6.5, 7], [11, 7]].forEach(([cx, cz]) => {
    box(3.4, .14, 2, '#E9C892', cx, .95, cz, g2); box(.3, .95, .3, '#4A3420', cx, 0, cz, g2);
    silinder(.22, .4, '#B02E25', cx, 1.09, cz, g2);
    for (const [dx, dz, ry] of [[-1, -1, menghadap(0, 1)], [1, -1, menghadap(0, 1)], [-1, 1, menghadap(0, -1)], [1, 1, menghadap(0, -1)]]) {
      box(.8, .2, .8, '#8A5A32', cx + dx, .55, cz + dz, g2); box(.16, .55, .16, '#4A3420', cx + dx, 0, cz + dz, g2);
      spot.push({ act: 'makan', grup: g2, fi: 1, x: cx + dx, z: cz + dz, ry, pose: 'duduk', y: 0, prop: 'sendok', jalur: [[cx + dx, 2], [cx + dx, cz + dz]] });
    }
  });

  // ===================== LANTAI 1: PARKIR =====================
  box(43, .6, 35, '#8E939B', 0, -.6, 0, g1);
  for (let x = -17; x <= 17; x += 1.6) box(.12, .02, 33, '#C9CDD3', x, 0, 0, g1); // garis slot samar
  box(43, .02, 3, '#2B2F36', 0, .01, 0, g1); // jalur tengah
  for (let x = -18; x <= 18; x += 2) box(1, .03, .12, '#E5B423', x, .02, 0, g1);
  cangkang(g1, 0);
  box(2.4, 2.4, 2, '#20242B', 19, 0, -14, g1); box(2.6, .2, 2.2, '#0F345B', 19, 2.4, -14, g1); // pos satpam

  // ---- Gerbang & pagar depan ----
  function pilarGerbang(x, z, g) { box(.6, 3.2, .6, '#0F345B', x, 0, z, g); box(.7, .15, .7, '#E5B423', x, 3.2, z, g); }
  function pagarSegmen(x, z, g, panjang = 2.3) {
    const grp = new T.Group(); grp.position.set(x, 0, z); g.add(grp);
    box(.08, 1.1, .08, '#20242B', -panjang / 2, 0, 0, grp); box(.08, 1.1, .08, '#20242B', panjang / 2, 0, 0, grp);
    [.35, .75].forEach(y => box(panjang, .05, .05, '#20242B', 0, y, 0, grp));
  }
  pilarGerbang(-6, -15.5, g1); pilarGerbang(6, -15.5, g1);
  box(12.4, .3, .5, '#0F345B', 0, 3.2, -15.5, g1);
  for (let x = -19.5; x <= -7; x += 2.5) pagarSegmen(x, -15.5, g1);
  for (let x = 7; x <= 19.5; x += 2.5) pagarSegmen(x, -15.5, g1);
  const slot = [];
  for (const z of [-11, -6, 6, 11]) for (let c = 0; c < 6; c++) slot.push({ x: -15 + c * 6, z, ry: z < 0 ? 0 : Math.PI });
  const MOTOR = ['Vario', 'Mio', 'Supra', 'CBR', 'Beat', 'NMAX', 'Scoopy'];
  const CATMOTOR = ['#D64545', '#2F6FD0', '#1A9159', '#E5B423', '#E9E9E9', '#15171C', '#B5651D', '#6A3A80'];
  function buatMotor(x, z, ry, tipe, warna) {
    const b = new T.Group(); g1.add(b); b.position.set(x, 0, z); b.rotation.y = ry;
    [.95, -.95].forEach(dz => { const w = silinder(.34, .2, '#15171c', 0, .34, dz, b); w.rotation.z = Math.PI / 2; const v = silinder(.17, .22, '#9a9da3', 0, .34, dz, b); v.rotation.z = Math.PI / 2; });
    if (tipe === 'sport') { box(.5, .5, 1.7, warna, 0, .72, .1, b); box(.42, .2, .7, '#15171C', 0, .95, -.5, b); box(.5, .46, .5, warna, 0, .82, .95, b); }
    else if (tipe === 'bebek') { box(.42, .35, 1.3, warna, 0, .66, 0, b); box(.4, .18, .5, '#2a2a2a', 0, .9, -.4, b); box(.44, .4, .28, warna, 0, .7, .72, b); }
    else { box(.46, .3, 1.5, warna, 0, .6, 0, b); box(.44, .22, .55, '#2a2a2a', 0, .86, -.45, b); box(.46, .55, .3, warna, 0, .7, .78, b); }
    box(.52, .08, .08, '#15171C', 0, 1.14, .66, b); box(.06, .5, .06, '#15171C', 0, .72, .7, b);
    box(.22, .2, .06, '#FFE066', 0, .92, 1.02, b);
    return b;
  }

  // ---- Karyawan ----
  const orang = new Map();
  const cincinGeo = new T.RingGeometry(1.36, 1.5, 40);
  function meja(tim, i, n) {
    const { x, w, kolom } = TIM[tim];
    const jarak = Math.min(3.65, 8.3 / Math.max(1, Math.ceil(n / kolom) - 1));
    const z = tim === 'sistem' || n > kolom * 2 ? -11.6 : -8.3;
    return { x: x + (i % kolom - (kolom - 1) / 2) * (w - 1) / kolom - .4, z: z + Math.floor(i / kolom) * jarak };
  }
  function buatMeja(x, z, grup = g3) {
    const g = new T.Group(); g.position.set(x, 0, z); g.rotation.y = -Math.PI / 2; grup.add(g);
    bayang(g, 0, -.25, 4.4, 3.9);
    box(2.5, .12, 1.2, '#D9B27C', 0, 1.05, -.85, g);
    [[-1.15, -1.35], [1.15, -1.35], [-1.15, -.35], [1.15, -.35]].forEach(([a, c]) => box(.1, 1.05, .1, '#2B2F36', a, 0, c, g));
    // Monitor berwarna status (bukan casing hitam) supaya kebaca sekilas dan tidak jadi balok gelap.
    box(.16, .3, .12, '#2B2F36', 0, 1.14, -1.2, g); box(.5, .05, .34, '#2B2F36', 0, 1.14, -1.2, g);
    box(1.46, 1, .15, '#19354D', 0, 1.4, -1.22, g);
    const layar = box(1.31, .8, .04, '#4C86B8', 0, 1.52, -1.13, g);
    if (grup === g3) layar.material = new T.MeshStandardMaterial({ roughness: .45 });
    box(.8, .05, .3, '#20242B', 0, 1.17, -.55, g); cangkir(g, .95, 1.17, -.55, .8);
    box(.8, .16, .75, '#20242B', 0, .5, .1, g); box(1.02, 1.1, .23, '#234969', 0, .66, .52, g); box(.14, .5, .14, '#3A3F47', 0, 0, .1, g);
    return { g, layar };
  }
  function buatOrang(b, klik = () => pilih(b.id)) {
    const n = acak(b.nama);
    const baju = ['#0F345B', '#B5651D', '#129796', '#E9E9E9', '#6A3A80', '#A23B3B', '#0B57C9', '#CF8B00', '#2E7D4F'][n % 9];
    const rambut = ['#241A14', '#3B2618', '#5A3416', '#15171C', '#9A9DA3'][(n >>> 3) % 5];
    const kulit = ['#E0A87E', '#C98E66', '#EBB98F'][(n >>> 6) % 3];
    const celana = ['#26303F', '#3C4658', '#1F1F24', '#6B5A45'][(n >>> 9) % 4];
    const akar = new T.Group(), tubuh = new T.Group(); akar.add(tubuh);
    const sendi = (x, y) => { const s = new T.Group(); s.position.set(x, y, 0); tubuh.add(s); return s; };
    const kaki = [-.19, .19].map(x => { const s = sendi(x, .72); box(.28, .62, .3, celana, 0, -.62, 0, s); box(.3, .14, .42, '#15171C', 0, -.72, -.06, s); return s; });
    box(.72, .82, .44, baju, 0, .7, 0, tubuh);
    const tangan = [-.46, .46].map(x => { const s = sendi(x, 1.44); box(.2, .6, .22, baju, 0, -.54, 0, s); box(.18, .16, .2, kulit, 0, -.69, 0, s); return s; });
    tubuh.scale.set(1.17, 1.04, 1.17);
    box(.94, .84, .82, kulit, 0, 1.54, 0, tubuh);
    box(1.04, .32, .94, rambut, 0, 2.24, .02, tubuh);
    box(1.04, .7, .24, rambut, 0, 1.67, .38, tubuh);
    for (const x of [-.44,.44]) {
      box(.16, .4, .78, rambut, x, 1.94, .03, tubuh);
      box(.12, .16, .04, '#17192B', x * .5, 1.84, -.41, tubuh);
    }
    if (n % 3 === 0 && n % 4 !== 1) box(.47, .4, .48, rambut, 0, 2.46, .32, tubuh);
    if (n % 4 === 1) box(1.12, .12, 1.15, '#1B3A5C', 0, 2.54, -.1, tubuh);
    box(.21, .055, .04, '#8A4B3A', 0, 1.68, -.41, tubuh);
    box(.2, .15, .04, '#FFEDBC', .16, 1.25, -.23, tubuh);
    bayang(akar, 0, 0, 2.1, 1.7);
    const prop = {};
    const barang = (nama, induk, isi) => { const g = new T.Group(); g.visible = false; induk.add(g); isi(g); (prop[nama] ||= []).push(g); };
    barang('stik', tubuh, g => box(.88, .18, .28, '#1B304E', 0, 1.32, -.65, g));
    barang('gelas', tangan[1], g => cangkir(g, 0, -.82, -.14, .7));
    barang('sendok', tangan[1], g => box(.06, .06, .42, '#C9CDD3', 0, -.68, -.26, g));
    barang('kartu', tubuh, g => [-.14, 0, .14].forEach((x, i) => box(.16, .26, .03, i === 1 ? '#FBE3E1' : '#ffffff', x, 1.05, -.62, g)));
    tangan.forEach(t => barang('dumbel', t, g => { box(.5, .1, .1, '#C9CDD3', 0, -.68, -.1, g); [-.26, .26].forEach(x => box(.14, .3, .3, '#101216', x, -.78, -.1, g)); }));
    barang('selimut', tubuh, g => box(.95, 1.15, .14, '#4C86B8', 0, .02, -.33, g));
    const zz = new T.Group(); akar.add(zz); zz.visible = false;
    [.14, .2, .27].forEach(s => box(s, s, s, '#ffffff', 0, 0, 0, zz));
    const tanda = new T.Mesh(new T.OctahedronGeometry(.5), new T.MeshBasicMaterial()); akar.add(tanda);
    const emoji = new T.Sprite(emojiMat('☕')); emoji.scale.set(.85, .85, 1); emoji.position.set(0, 3.7, 0); emoji.visible = false; akar.add(emoji);
    const gelembung = new T.Sprite(emojiMat('💻').clone()); gelembung.scale.set(.8, .8, 1); gelembung.visible = false; akar.add(gelembung);
    const tag = document.createElement('button'); tag.type = 'button'; tag.dataset.id = b.id; tag.onclick = klik; label.append(tag);
    return { id: b.id, akar, tubuh, kaki, tangan, prop, zz, tanda, emoji, gelembung, gKey: '', emojiKey: '', diperbarui: 0, tag, fase: n % 97 / 10, grup: g3, fi: 2, spot: null, rute: [], sisa: 0, lari: 0, teks: '' };
  }

  const staf = [];
  function bebasAct(act, kecuali) {
    const terisi = new Set([...orang.values(), ...staf].filter(x => x !== kecuali).map(x => x.spot));
    const calon = spot.filter(s => s.act === act && !terisi.has(s));
    return calon[Math.random() * calon.length | 0];
  }
  function pilihSantai(o) {
    const h = new Date().getHours();
    const bobot = { obrol: 6, ngopi: 6, poker: o.tunggu ? 4 : 0, makan: h >= 6 && h < 9 || h >= 11 && h < 14 ? 5 : 2, game: 3, gym: 2, lari: h >= 5 && h < 9 || h >= 15 && h < 18 ? 4 : 2, tidur: h >= 22 || h < 5 ? 8 : h >= 12 && h < 14 ? 3 : 1 };
    const terisi = new Set([...orang.values()].filter(x => x !== o).map(x => x.spot));
    const bebas = spot.filter(s => !terisi.has(s) && s.act !== o.spot?.act);
    const acara = Object.keys(bobot).filter(a => bobot[a] && a !== o.spot?.act && (a === 'lari' || bebas.some(s => s.act === a)));
    let r = Math.random() * acara.reduce((t, a) => t + bobot[a], 0);
    const act = acara.find(a => (r -= bobot[a]) <= 0) || acara[0];
    if (act === 'lari') return { act, grup: g3, fi: 2, x: LINTASAN.x, z: 0, ry: 0, pose: 'lari', y: 0, prop: null, jalur: [[LINTASAN.x, 0]] };
    const calon = bebas.filter(s => s.act === act);
    return calon[Math.random() * calon.length | 0];
  }
  function targetNormal(o) {
    if (o.keadaan === 'kerja') return o.duduk;
    if (o.keadaan === 'boss') return o.berdiri;
    if (o.keadaan === 'gagal') return o.lesu;
    if (o.keadaan === 'selesai') {
      const kursi = bebasAct('obrol', o);
      if (kursi) return kursi;
    }
    if (o.tunggu && acak(o.nama) % 3 === 0) return bebasAct('poker', o) || pilihSantai(o);
    return pilihSantai(o);
  }
  function pergi(o, tujuan, langsung) {
    if (!tujuan) return;
    const pindah = tujuan.grup !== o.grup, jalan = !langsung && !tenang.matches, asal = o.spot;
    if (pindah) { tujuan.grup.add(o.akar); o.grup = tujuan.grup; o.fi = tujuan.fi; }
    if (jalan && !pindah && asal) {
      const keluar = o.rute.length || asal.pose === 'lari' ? [[o.akar.position.x, 0]] : asal.jalur.slice(0, -1).reverse();
      o.rute = [...keluar, ...tujuan.jalur].map(p => [...p]);
    } else if (jalan && pindah) {
      const [ex, ez] = tujuan.jalur[0]; o.akar.position.set(ex, 0, ez);
      o.rute = tujuan.jalur.slice(1).map(p => [...p]);
    } else { const [x, z] = tujuan.jalur.at(-1); o.akar.position.set(x, 0, z); o.rute = []; }
    o.spot = tujuan; o.sisa = 16 + Math.random() * 36;
    if (tujuan.pose === 'lari') o.lari = !jalan ? Math.random() * keliling : 0;
    o.prop && Object.values(o.prop).forEach(a => a.forEach(g => g.visible = false));
  }

  function kursiParkir(o, sakit) {
    const g = o.akar;
    box(1.3, .58, 1, '#224967', 0, 0, 0, g);
    box(1.3, 1, .2, '#32618A', 0, .55, .47, g);
    if (sakit) {
      silinder(.42, .12, '#344357', 1.28, 0, 0, g);
      silinder(.06, 3.3, '#CFDFE7', 1.28, 0, 0, g);
      box(.83, .09, .1, '#CFDFE7', 1.05, 3.25, 0, g);
      box(.49, .8, .26, '#F2FAFE', .8, 2.45, 0, g);
      box(.45, .42, .28, '#68D8FF', .8, 2.46, 0, g);
      box(.06, 1.41, .06, '#ECF8FF', .8, 1.04, -.1, g);
      box(.36, .06, .06, '#ECF8FF', .68, 1.04, -.1, g);
    } else {
      box(.92, 1.17, .59, '#DB7732', 1.24, .16, -.24, g);
      for (const x of [.96, 1.52]) {
        box(.08, 1.72, .1, '#623625', x, .16, -.24, g);
        box(.16, .2, .23, '#222D38', x, 0, -.24, g);
      }
      box(.65, .13, .13, '#222D38', 1.24, 1.8, -.24, g);
    }
  }

  function jalanKeluar(o, i) {
    const x = (i % 4 - 1.5) * 2;
    const z = 15 - Math.floor(i / 4) * 2.6;
    pergi(o, { grup: g1, fi: 0, pose: 'jalan', y: 0, ry: Math.PI,
      jalur: [[x, z], [x, 23]] }, true);
    o.akar.visible = true;
    if (!tenang.matches) {
      o.akar.position.z = z;
      o.rute = [[x, 23]];
    }
  }

  let susunan = '';
  function susunKaryawan(data, istirahat) {
    const kunci = JSON.stringify([data, istirahat]);
    if (susunan === kunci) return;
    susunan = kunci;
    const sudahPulang = staf.map(o => o.spot.pose === 'jalan' && !o.akar.visible ? o.nama : null);
    if (typeof dipilih === 'number' && staf[dipilih]?.nama !== data[dipilih]?.nama) {
      dipilih = null; ikuti = false;
    }
    for (const o of staf) {
      o.akar.removeFromParent();
      o.meja.g.removeFromParent();
      o.tag.remove();
      o.tanda.geometry.dispose();
      o.tanda.material.dispose();
      o.gelembung.material.dispose();
    }
    staf.length = 0;
    let bermain = 0, duduk = 0, pulang = 0, rehat = 0;
    const baris = Math.max(4, Math.ceil(data.length / 6));
    data.forEach((b, i) => {
      const o = buatOrang({ nama: b.nama, id: i }, () => pilihKaryawan(i));
      o.nama = b.nama;
      staf.push(o);
      const x = [-15.5, -10.8, -6, 4.4, 9.2, 14][i % 6];
      const z = (Math.floor(i / 6) + .5) * 27 / baris - 13.5;
      o.meja = buatMeja(x, z, g4);
      o.tanda.visible = false;
      o.tag.className = 'tag staf ' + b.kelas;
      o.tag.textContent = b.nama + (b.status === 'masuk' && !b.telat ? '' : ' · ' + b.label);
      if (b.status === 'masuk') {
        o.meja.layar.material = bahan(b.telat ? '#E5B423' : '#18B6AD');
        if (istirahat) {
          const tujuan = bebasAct(rehat++ % 2 ? 'solat' : 'makan') || bebasAct('ngopi') || bebasAct('solat');
          if (tujuan) { pergi(o, tujuan, tenang.matches); return; }
        }
        pergi(o, { grup: g4, fi: 3, pose: 'ketik', y: 0, ry: -Math.PI / 2, jalur: [[x - .1, z]] }, true);
      } else if (b.status === 'pulang') {
        jalanKeluar(o, pulang++);
        if (sudahPulang[i] === b.nama) o.rute = [];
      } else if (b.status === 'belum') {
        const j = bermain++, kolom = Math.floor(j / 2) % 6;
        const luar = j % 2 === 0 && j < 12;
        const lokasi = luar ? [[-15, -12, -6, 6, 13, 21][kolom], 19.8] :
          [-17 + kolom * 6 + (j >= 12 && j % 2 ? 2.8 : 0), 14 - Math.floor(j / 12) * 11];
        const game = j % 3 === 1;
        if (game) box(1.25, .58, 1, '#214364', 0, 0, 0, o.akar);
        pergi(o, { grup: g1, fi: 0, pose: game ? 'duduk' : 'angkat', act: game ? 'game' : 'angkat',
          prop: game ? 'stik' : 'dumbel', y: 0, ry: Math.PI + (kolom % 2 ? .55 : -.55), jalur: [lokasi] }, true);
        if (luar) o.akar.position.y = -.54;
      } else {
        kursiParkir(o, b.status === 'sakit');
        const j = duduk++;
        pergi(o, { grup: g1, fi: 0, pose: 'duduk', y: 0, ry: Math.PI,
          jalur: [[-17 + j % 9 * 4.25, -3 - Math.floor(j / 9) * 5]] }, true);
      }
    });
  }

  const sudutLintasan = [[LINTASAN.x, 0], [LINTASAN.x, LINTASAN.z], [-LINTASAN.x, LINTASAN.z], [-LINTASAN.x, -LINTASAN.z], [LINTASAN.x, -LINTASAN.z], [LINTASAN.x, 0]];
  const keliling = 4 * (LINTASAN.x + LINTASAN.z);
  function diLintasan(d) {
    for (let i = 1; i < sudutLintasan.length; i++) {
      const [ax, az] = sudutLintasan[i - 1], [bx, bz] = sudutLintasan[i], p = Math.abs(bx - ax) + Math.abs(bz - az);
      if (d <= p) return [ax + (bx - ax) * d / p, az + (bz - az) * d / p, menghadap(bx - ax, bz - az)];
      d -= p;
    }
    return [LINTASAN.x, 0, 0];
  }

  function gerak(o, s, dt) {
    const g = tenang.matches ? 0 : 1, t = s + o.fase, p = o.akar.position;
    let pose = o.spot.pose, y = o.spot.y, miring = 0, angkat = 0;
    const kaki = [0, 0], tangan = [0, 0]; let lambai = 0;
    if (o.rute.length) {
      const [x, z] = o.rute[0], dx = x - p.x, dz = z - p.z, jarak = Math.hypot(dx, dz), langkah = (o.keadaan === 'kerja' ? 11 : 5) * dt;
      if (jarak <= langkah) { p.x = x; p.z = z; o.rute.shift(); }
      else { p.x += dx / jarak * langkah; p.z += dz / jarak * langkah; o.akar.rotation.y = menghadap(dx, dz); }
      pose = 'jalan'; y = 0;
    } else if (pose === 'lari') {
      o.lari = (o.lari + 6 * dt * g) % keliling;
      const [x, z, ry] = diLintasan(o.lari); p.x = x; p.z = z; o.akar.rotation.y = ry;
    } else o.akar.rotation.y = o.spot.ry;

    const ayun = (cepat, lebar) => Math.sin(t * cepat) * lebar * g;
    if (pose === 'jalan') { kaki[0] = ayun(9, .65); kaki[1] = -kaki[0]; tangan[0] = -kaki[0]; tangan[1] = kaki[0]; }
    if (pose === 'lari' || pose === 'treadmill') { kaki[0] = ayun(12, 1); kaki[1] = -kaki[0]; tangan[0] = -kaki[0] + .4; tangan[1] = kaki[0] + .4; miring = -.18; angkat = Math.abs(Math.sin(t * 12)) * .12 * g; }
    if (pose === 'duduk' || pose === 'ketik' || pose === 'lesu') { y = -.08; kaki[0] = kaki[1] = 1.45; tangan[0] = tangan[1] = .9; }
    if (pose === 'ketik') { tangan[0] += .25 + ayun(14, .14); tangan[1] += .25 - ayun(14, .14); }
    if (pose === 'lesu') { miring = -.4; tangan[0] = tangan[1] = 2.3; }
    if (pose === 'duduk') {
      const a = o.spot.act;
      if (a === 'obrol') tangan[1] += Math.max(0, ayun(1.7, 1));
      if (a === 'makan') tangan[1] = 1.2 + Math.max(0, ayun(2.6, 1));
      if (a === 'poker') { tangan[0] = 1.1; tangan[1] = 1.1 + Math.max(0, ayun(1.3, 1) - .5); miring = ayun(.8, .07); if (pemenang === o.spot) { tangan[0] = tangan[1] = 2.9 + ayun(10, .2); angkat = Math.abs(ayun(6, .15)); } }
      if (a === 'game') { tangan[0] = tangan[1] = 1.15 + ayun(13, .08); miring = ayun(1.7, .1); }
    }
    if (pose === 'berdiri') tangan[1] = .5 + Math.max(0, ayun(1.4, 2.4) - .6);
    if (pose === 'panggil') { lambai = 2.5 + ayun(7, .35); angkat = Math.max(0, ayun(3.5, .18)); }
    if (pose === 'angkat') { tangan[0] = .3 + (Math.sin(t * 3) + 1) * g; tangan[1] = .3 + (Math.sin(t * 3 + Math.PI) + 1) * g; }
    if (pose === 'bench') { miring = Math.PI / 2; kaki[0] = kaki[1] = -.9; tangan[0] = tangan[1] = 1.5 + ayun(2.4, .15); barbel.position.y = 1.62 + ayun(2.4, .28); }
    if (pose === 'tidur') { miring = Math.PI / 2; angkat = ayun(1.6, .03); }
    if (pose === 'solat') {
      // Rakaat pelan dan selaras: berdiri sedekap, ruku, lalu sujud.
      const f = ((t * .12) % 1);
      if (f < .5) { tangan[0] = tangan[1] = 1.3; }
      else if (f < .62) { miring = 1.15; tangan[0] = tangan[1] = 1.45; }
      else { miring = 1.5; y = -.28; kaki[0] = kaki[1] = 2.2; }
    }

    o.kaki.forEach((k, i) => k.rotation.x = kaki[i]);
    o.tangan.forEach((k, i) => k.rotation.set(tangan[i], 0, 0));
    if (lambai) o.tangan[1].rotation.set(0, 0, lambai);
    o.tubuh.rotation.x = miring;
    const rebah = pose === 'tidur' || pose === 'bench';
    o.tubuh.position.set(0, y + angkat, rebah ? -1.1 : 0);
    const diam = !o.rute.length;
    if (o.prop[o.spot.prop]) o.prop[o.spot.prop].forEach(x => x.visible = diam);
    o.zz.visible = diam && pose === 'tidur';
    if (o.zz.visible) o.zz.children.forEach((z, i) => { const f = (t * .45 + i / 3) % 1; z.position.set(f * .5, 1.5 + f * 1.8, .9); z.scale.setScalar(.5 + f * .7); });
    const ikonAkt = EMOJI_AKT[o.spot.act];
    o.emoji.visible = diam && !!ikonAkt;
    if (o.emoji.visible && o.emojiKey !== ikonAkt) { o.emoji.material = emojiMat(ikonAkt); o.emojiKey = ikonAkt; }
    const tetap = EMOJI_TETAP[o.keadaan], bekerja = o.keadaan === 'kerja' && !tenang.matches;
    o.gelembung.visible = diam && !ikonAkt && (!!tetap || o.keadaan === 'kerja');
    if (o.gelembung.visible) {
      const u = (s + o.fase) / 2.6, f = u % 1, ikon = tetap || EMOJI_KERJA[Math.floor(u) % EMOJI_KERJA.length];
      if (o.gKey !== ikon) { o.gelembung.material.map = emojiMat(ikon).map; o.gelembung.material.needsUpdate = true; o.gKey = ikon; }
      if (bekerja) {
        o.gelembung.position.set(-1.9 + Math.sin(u * 5) * .1, 3.5 + f * 1.1, 0);
        o.gelembung.material.opacity = Math.min(1, f * 6, (1 - f) * 4);
        o.gelembung.scale.setScalar(.9 + Math.min(1, f * 5) * .4);
      } else {
        o.gelembung.position.set(-1.9, 3.7 + (tetap && !tenang.matches ? Math.abs(Math.sin(s * 3 + o.fase)) * .25 : 0), 0);
        o.gelembung.material.opacity = 1; o.gelembung.scale.setScalar(1.3);
      }
    }
    o.tanda.position.set(0, 4.7 + (o.keadaan === 'boss' || o.keadaan === 'gagal' ? Math.abs(ayun(3, .35)) : 0), 0);
    o.tanda.rotation.y = s * 1.5 * g;
  }

  // ---- Label ----
  const v = new T.Vector3(), wv = new T.Vector3();
  function tempel(el, x, y, z, terpasang) {
    v.set(x, y, z).project(cam);
    const keluar = Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || v.z > 1;
    el.hidden = keluar;
    if (keluar) return;
    const px = (v.x + 1) / 2 * wadah.clientWidth;
    let py = (1 - v.y) / 2 * wadah.clientHeight;
    if (terpasang) {
      const l = el.offsetWidth, tt = el.offsetHeight;
      const tabrak = () => terpasang.find(r => Math.abs(r.x - px) < (r.l + l) / 2 && Math.abs(r.y - py) < tt);
      for (let r, n = 0; n < 6 && (r = tabrak()); n++) py = r.y - tt - 1;
      terpasang.push({ x: px, y: py, l });
    }
    el.style.transform = `translate(${px}px,${py}px) translate(-50%,-100%)`;
  }
  const ruang = [
    ...Object.values(TIM).map(z => [z.nama, z.x, -16.5, g3, 2]),
    ['Fahra · Project Manager', PM.x, 16.8, g3, 2],
    ['Musola', -10.5, -13.4, g2, 1], ['Dapur', 9.5, -13.4, g2, 1], ['Parkir', 0, -13.4, g1, 0]
  ].map(([nama, x, z, grup, fi]) => {
    const d = document.createElement('button'); d.type = 'button'; d.className = 'ruang'; d.textContent = nama;
    d.onclick = () => {
      dipilih = null; ikuti = false; onLepas?.();
      if (mode !== fi) { setLantai(fi); onLantai?.(fi); }
      grup.localToWorld(wv.set(x, 1, fi === 2 ? Math.sign(z) * 7.6 : z)); cam.position.sub(kontrol.target).add(wv); kontrol.target.copy(wv);
      cam.zoom = Math.max(cam.zoom, 1.6); cam.updateProjectionMatrix(); tulisLabel();
    };
    label.append(d); return { d, x, z, grup, fi };
  });

  let tekan, botSorot;
  let dipilih = null, ikuti = false, transisi = false, lalu = performance.now(), mode = 2;
  function bingkai(kini = performance.now()) {
    const dt = Math.min(.1, (kini - lalu) / 1000), s = tenang.matches ? 0 : kini / 1000; lalu = kini;
    mainPoker(s);
    const doa = tenang.matches ? null : solatSekarang();
    for (const o of orang.values()) {
      const diam = !o.rute.length;
      if (o.keadaan !== 'kerja' && diam) {
        if (doa && o.spot.act !== 'solat') pergi(o, bebasAct('solat', o));
        else if (!doa && o.spot.act === 'solat') pergi(o, targetNormal(o));
        else if ((o.keadaan === 'selesai' || o.keadaan === 'jeda') && o.spot.act !== 'solat') {
          o.sisa -= dt;
          const bisa = o.spot.pose !== 'lari' || o.lari < 1 || tenang.matches;
          if (o.sisa <= 0 && bisa && !tenang.matches) pergi(o, pilihSantai(o));
        }
      }
      gerak(o, s, dt);
      const urgent = !tenang.matches && o.keadaan === 'boss' && o.diperbarui && Date.now() - o.diperbarui > 30 * 60000;
      const denyut = tenang.matches ? 0 : Math.sin(s * (urgent ? 8 : 3) + o.fase);
      o.cincin.scale.setScalar(1 + denyut * (urgent ? .18 : .08)); o.cincin.material.opacity = (urgent ? .6 : .75) + denyut * (urgent ? .4 : .2);
      if (o.tanda.visible) o.tanda.material.color.set(urgent && Math.sin(s * 6) > 0 ? '#E0524A' : WARNA[o.keadaan]);
    }
    if (!tenang.matches) {
      for (const mobil of laluLintas) mobil.position.x = putar(mobil.position.x + 5 * dt * mobil.userData.arah + 128, 256) - 128;
      sabuk.forEach((m, i) => m.position.z = 2.9 + ((s * 1.6 + i % 4 * .55) % 2.1));
      bola.position.set(3.9 + Math.sin(s * 2.3) * 1.5, 1.85 + Math.sin(s * 3.7) * .7, 3.74);
      layarGame.material.color.setHSL(.6 + Math.sin(s * .4) * .08, .7, .42);
    }
    for (const o of staf) {
      if (!o.grup.visible && dipilih !== o.id) continue;
      if (o.spot.pose === 'jalan') {
        o.akar.visible = !!o.rute.length || tenang.matches || o.id === dipilih;
        o.akar.position.y = -.54 * T.MathUtils.clamp(o.akar.position.z - 17, 0, 1);
      }
      if (o.akar.visible) gerak(o, s, dt);
    }
    const o = typeof dipilih === 'number' ? staf[dipilih] : orang.get(dipilih);
    if (ikuti && o) {
      if (transisi) {
        const tujuan = 3.1;
        cam.zoom = T.MathUtils.lerp(cam.zoom, tujuan, tenang.matches ? 1 : 1 - Math.exp(-dt * 4));
        if (Math.abs(cam.zoom - tujuan) < .005) { cam.zoom = tujuan; transisi = false; }
        cam.updateProjectionMatrix();
      }
      if (mode !== o.fi) { setLantai(o.fi, cam.zoom); onLantai?.(mode); }
      o.akar.getWorldPosition(wv);
      wv.y += 1.3;
      const geser = wv.sub(kontrol.target).multiplyScalar(tenang.matches ? 1 : 1 - Math.exp(-dt * 5));
      kontrol.target.add(geser); cam.position.add(geser);
    }
    kontrol.update();
    const dx = cam.position.x - kontrol.target.x, dz = cam.position.z - kontrol.target.z, pj = Math.hypot(dx, dz);
    for (const d of dinding) d.d.visible = (d.nx * dx + d.nz * dz) / pj < .15;
    R.render(sc, cam);
    label.classList.toggle('dekat', cam.zoom >= 1.6);
    const terpasang = [];
    const rombongan = staf.filter(m => m.spot.pose === 'jalan' && m.akar.visible).length > 2;
    for (const m of staf) {
      const ramai = rombongan && m.spot.pose === 'jalan';
      const sempit = wadah.clientWidth <= 600 && cam.zoom < 1.6 && m.tag.classList.contains('kerja');
      if (!m.grup.visible || !m.akar.visible || (mode < 0 && m.fi !== 3) ||
          ((ramai || sempit) && m.id !== dipilih && m !== botSorot)) { m.tag.hidden = true; continue; }
      m.akar.getWorldPosition(wv);
      tempel(m.tag, wv.x, wv.y + 3.4, wv.z, terpasang);
    }
    const urutan = [...orang.values()].sort((a, b) => (a.keadaan === 'selesai') - (b.keadaan === 'selesai'));
    for (const m of urutan) {
      if (!m.grup.visible) { m.tag.hidden = true; continue; }
      const tersembunyi = (m.keadaan === 'selesai' || m.keadaan === 'jeda') && !label.classList.contains('namaSemua') && !m.tag.classList.contains('sorotDaftar') && dipilih !== m.id && botSorot !== m && document.activeElement !== m.tag;
      m.akar.getWorldPosition(wv); tempel(m.tag, wv.x, wv.y + 3.3, wv.z, tersembunyi ? null : terpasang);
    }
    for (const r of ruang) { if (!r.grup.visible) { r.d.hidden = true; continue; } r.grup.localToWorld(wv.set(r.x, .2, r.z)); tempel(r.d, wv.x, wv.y, wv.z); }
  }
  function fmtDurasi(ms) {
    const m = Math.floor(ms / 60000);
    if (m < 1) return 'baru';
    if (m < 60) return m + 'm';
    return Math.floor(m / 60) + 'j ' + (m % 60) + 'm';
  }
  function tulisLabel() {
    for (const o of orang.values()) {
      const pakaiDurasi = (o.keadaan === 'kerja' || o.keadaan === 'boss') && o.diperbarui;
      const menit = pakaiDurasi ? Math.floor((Date.now() - o.diperbarui) / 60000) : -1;
      const teks = `${o.nama}|${o.keadaan}|${o.id === dipilih}|${menit}`;
      if (teks === o.teks) continue;
      o.teks = teks;
      const titik = document.createElement('span'); titik.className = 'titik';
      const anak = [titik, o.pendek];
      if (pakaiDurasi) anak.push(Object.assign(document.createElement('span'), { className: 'durasi', textContent: ' · ' + fmtDurasi(Date.now() - o.diperbarui) }));
      o.tag.replaceChildren(...anak);
      o.tag.className = 'tag ' + o.keadaan;
      o.tag.classList.toggle('disorot', o === botSorot);
      o.tag.setAttribute('aria-pressed', o.id === dipilih);
      o.tag.setAttribute('aria-label', `${o.nama}, ${o.keadaan === 'boss' ? 'menunggu Boss' : o.keadaan === 'selesai' ? 'santai' : o.keadaan}${pakaiDurasi ? ', sudah ' + fmtDurasi(Date.now() - o.diperbarui) : ''}`);
    }
  }

  // ---- Tampilan lantai ----
  function setLantai(n, zoom = n < 0 ? .74 : 1) {
    cam.zoom = zoom;
    mode = n;
    tanggaGrup.visible = atapGrup.visible = n < 0;
    if (n < 0) { lantai.forEach((g, i) => { g.visible = true; g.position.set(0, i * LT, 0); }); }
    else { lantai.forEach((g, i) => { g.visible = i === n; g.position.set(0, 0, 0); }); }
    ekstensi.forEach(o => { o.visible = n < 0; });
    badan1.visible = n === 1; badan2.visible = n === 2; badan3.visible = n === 3;
    kota.position.y = (n < 0 ? 0 : -n * LT) - .7;   // permukaan jalan = dasar gedung, jadi lantai atas tidak melayang
    const ty = n < 0 ? 1.5 * LT + 1 : n >= 2 ? .45 : 0;
    cam.position.sub(kontrol.target);
    kontrol.target.set(0, ty, 0);
    cam.position.add(kontrol.target);
    cam.updateProjectionMatrix();
  }

  const kota = new T.Group(); sc.add(kota);
  const atapKota = bahan('#D8E4EF'), daun = bahan('#278961'), pucuk = bahan('#63C480'), batang = bahan('#79553F');
  let benih = 7; const acakKota = () => (benih = (benih * 16807) % 2147483647) / 2147483647; // acakKota tetap: tata letak selalu sama
  const palet = [['#CFDBE9', '#A9C7DC'], ['#54809F', '#A7CDDB'], ['#7397B5', '#B3D7ED'], ['#8599AC', '#BDE2EA'], ['#66A7AD', '#B2E2E5'], ['#EADCC7', '#A1BDD2']];
  const teksturKanvas = (gambar, skala = 1) => {
    const k = document.createElement('canvas'); k.width = k.height = 128 * skala;
    const c = k.getContext('2d'); c.scale(skala, skala); gambar(c);
    const t = new T.CanvasTexture(k);
    t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping;
    return t;
  };
  // Satu petak jalan 64 × 56 unit. Garis tengah berada di tepi tekstur yang berulang.
  const jalan = teksturKanvas(c => {
    c.fillStyle = '#536981'; c.fillRect(0, 0, 128, 128);
    c.fillStyle = '#B6CDDA'; c.fillRect(6, 7, 116, 114);
    c.fillStyle = '#8FBAA7'; c.fillRect(8, 9, 112, 110);
    for (let i = 0; i < 4; i++) {
      c.translate(128, 0); c.rotate(Math.PI / 2);
      c.fillStyle = '#FDE6A0';
      for (let x = 16; x < 116; x += 8) c.fillRect(x, 0, 4, .4);
      c.fillStyle = '#E1E7E8';
      for (const x of [9, 116]) for (let y = 1; y < 6; y += 2) c.fillRect(x, y, 3, 1);
    }
  }, 6);
  jalan.repeat.set(41, 41);
  const tanahKota = new T.MeshStandardMaterial({ map: jalan, roughness: 1 });
  const tanah = new T.Mesh(new T.PlaneGeometry(64 * 41, 56 * 41), tanahKota);
  tanah.receiveShadow = true; tanah.rotation.x = -Math.PI / 2; tanah.position.y = -.05; kota.add(tanah);

  // Empat persil per blok, kecuali blok pusat yang dikhususkan untuk kantor.
  for (let bi = -3; bi <= 3; bi++) for (let bj = -3; bj <= 3; bj++) {
    if (!bi && !bj) continue;
    for (const dx of [-13, 13]) for (const dz of [-11, 11]) {
      const x = bi * 64 + dx, z = bj * 56 + dz;
      const w = 9 + acakKota() * 8, d = 8 + acakKota() * 7;
      const h = x + z > 15 ? 3 + acakKota() * 4 : 6 + acakKota() * 14;
      const [warna, kaca] = palet[Math.floor(acakKota() * palet.length)];
      const ulang = Math.max(1, Math.round(w / 3)), tinggi = Math.max(1, Math.round(h / 3));
      const tekstur = teksturKanvas(c => { c.fillStyle = warna; c.fillRect(0, 0, 128, 128); c.fillStyle = kaca;
        for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) c.fillRect(14 + k * 60, 16 + j * 60, 46, 40); });
      const nyala = teksturKanvas(c => { c.fillStyle = '#000'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#FFD98C';
        for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) if (acakKota() < .7) c.fillRect(14 + k * 60, 16 + j * 60, 46, 40); });
      tekstur.repeat.set(ulang, tinggi); nyala.repeat.set(ulang, tinggi);
      const mat = new T.MeshStandardMaterial({ map: tekstur, emissiveMap: nyala, emissive: '#FFD98C', emissiveIntensity: 0, roughness: .75 });
      jendelaKotaNyala.push([mat, .55]);
      const bangunan = new T.Mesh(new T.BoxGeometry(w, h, d), mat); bangunan.position.set(x, h / 2, z); kota.add(bangunan);
      const atap = new T.Mesh(new T.BoxGeometry(w + .4, .5, d + .4), atapKota); atap.position.set(x, h + .25, z); kota.add(atap);
    }
  }
  const laluLintas = [];
  const bodi = new T.BoxGeometry(1, 1, 1);
  const cat = ['#FFC137', '#EE5642', '#F9F4DF', '#2A9DF1', '#20BBB6'];
  const sorot = new T.MeshBasicMaterial({ color: '#FFF1AE' });
  for (const arah of [-1, 1]) for (const z of [-28, 28]) for (let i = 0; i < 9; i++) {
    const mobil = new T.Group();
    mobil.userData.arah = arah;
    mobil.rotation.y = arah === 1 ? 0 : Math.PI;
    mobil.position.set((i + acakKota() * .4) * 256 / 9 - 128, 0, z - arah * 1.5);
    const warna = bahan(cat[Math.floor(acakKota() * cat.length)]);
    const bagian = (m, x, y, w, h, d) => {
      const balok = bidang(bodi, m, x, y, 0, mobil);
      balok.scale.set(w, h, d); balok.castShadow = true;
    };
    bagian(warna, 0, .58, 3.6, .66, 1.6);
    bagian(bahan('#253C58'), -.2, 1.15, 2.2, .56, 1.43);
    bagian(warna, -.2, 1.5, 2.24, .16, 1.48);
    bagian(sorot, 1.82, .68, .08, .16, 1.26);
    for (const x of [-1.1, 1.1]) bagian(bahan('#16283D'), x, .25, .56, .54, 1.68);
    kota.add(mobil); laluLintas.push(mobil);
  }

  // ---- Pelataran dan badan gedung: lantai atas berdiri di atas badan gedung sampai jalan ----
  const PX = 43, PZ = 35;
  const kotakKota = (w, h, d, m, x, y, z) => { const o = new T.Mesh(new T.BoxGeometry(w, h, d), m); o.position.set(x, y + h / 2, z); o.castShadow = true; kota.add(o); return o; };
  const pohonKota = (x, z, sk = 1, y0 = 0) => {
    kotakKota(.5 * sk, 1.6 * sk, .5 * sk, batang, x, y0, z);
    kotakKota(2.6 * sk, 2 * sk, 2.6 * sk, daun, x, y0 + 1.6 * sk, z);
    kotakKota(1.9 * sk, .85 * sk, 1.9 * sk, pucuk, x, y0 + 3.6 * sk, z);
  };
  for (const sisi of [-1, 1]) {
    for (let z = -16; z <= 16; z += 8) {
      pohonKota(sisi * 25, z, 1.1, .15);
      pohonKota(sisi * 38, z, 1.4);
    }
    for (let x = -20; x <= 20; x += 8) pohonKota(x, sisi * 33.8, 1.2);
  }
  const lampuMat = new T.MeshStandardMaterial({ color: '#FFE9B0', emissive: '#FFD98C', emissiveIntensity: 0, roughness: .5 });
  jendelaKotaNyala.push([lampuMat, 2.2]);
  box(PX + 14, .2, PZ + 14, '#B9C1CC', 0, -.05, 0, kota);
  box(PX + 14.6, .12, PZ + 14.6, '#8D97A5', 0, -.05, 0, kota);
  box(8, .02, 7, '#9AA4B1', 0, .15, PZ / 2 + 2.4, kota);
  for (const [x, z] of [[-PX / 2 - 4, PZ / 2 + 4], [PX / 2 + 4, PZ / 2 + 4], [-PX / 2 - 4, -PZ / 2 - 4], [PX / 2 + 4, -PZ / 2 - 4], [0, PZ / 2 + 5.5], [-14, PZ / 2 + 5.5], [14, PZ / 2 + 5.5]]) {
    silinder(.14, 5.4, '#20242B', x, .15, z, kota); pasang(new T.Mesh(new T.BoxGeometry(.9, .35, .9), lampuMat), x, 5.73, z, kota);
  }
  for (const x of [-18, -9, 9, 18]) { box(2.2, .7, 2.2, '#7A8594', x, .15, PZ / 2 + 3.2, kota); pohonKota(x, PZ / 2 + 3.2, .8, .85); }
  for (let x = -4; x <= 4; x += 2) silinder(.18, .9, '#E5B423', x, .15, PZ / 2 + 6.2, kota);

  function fasad(rx, lobi) {
    const gambar = em => c => {
      c.fillStyle = em ? '#000' : '#E7E3DA'; c.fillRect(0, 0, 128, 128);
      if (!em) { c.fillStyle = '#D3CEC2'; c.fillRect(0, 0, 9, 128); c.fillRect(119, 0, 9, 128); }
      const [x0, y0, x1, y1] = lobi ? [12, 14, 116, 112] : [18, 26, 110, 100];
      if (em) { c.fillStyle = '#FFD98C'; c.fillRect(x0, y0, x1 - x0, y1 - y0); return; }
      const gr = c.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, '#CFEAF8'); gr.addColorStop(1, '#6FA9D3'); c.fillStyle = gr; c.fillRect(x0, y0, x1 - x0, y1 - y0);
      c.fillStyle = '#0F345B'; c.fillRect(x0 - 3, y0 - 3, x1 - x0 + 6, 3); c.fillRect(x0 - 3, y1, x1 - x0 + 6, 5); c.fillRect(x0 - 3, y0, 3, y1 - y0); c.fillRect(x1, y0, 3, y1 - y0);
      c.fillStyle = '#ffffffcc'; const bagi = lobi ? 4 : 2; for (let k = 1; k < bagi; k++) c.fillRect(x0 + k * (x1 - x0) / bagi - 2, y0, 4, y1 - y0);
      c.fillStyle = '#0F345B'; c.fillRect(0, 120, 128, 8); c.fillStyle = '#E5B423'; c.fillRect(0, 118, 128, 2);
    };
    const map = teksturKanvas(gambar(false)), em = teksturKanvas(gambar(true));
    map.repeat.set(rx, 1); em.repeat.set(rx, 1);
    const m = new T.MeshStandardMaterial({ map, emissiveMap: em, emissive: '#FFD98C', emissiveIntensity: 0, roughness: .6 });
    jendelaKotaNyala.push([m, .65]); return m;
  }
  function badanGedung(n) {
    const g = new T.Group(); g.visible = false; sc.add(g);
    for (let f = 0; f < n; f++) {
      const y = -.6 - (n - f) * LT, lobi = f === 0;
      const b = new T.Mesh(new T.BoxGeometry(PX, LT, PZ), [fasad(8, lobi), fasad(8, lobi), bahan('#0F345B'), bahan('#222222'), fasad(10, lobi), fasad(10, lobi)]);
      b.position.set(0, y + LT / 2, 0); g.add(b);
      box(PX + .6, .5, PZ + .6, '#0F345B', 0, y + LT - .5, 0, g);
    }
    const dasar = -.6 - n * LT;
    box(6.4, 4.6, .5, '#0F345B', 0, dasar, PZ / 2 + .05, g);
    box(5.6, 4.2, .3, '#7FB7E0', 0, dasar, PZ / 2 + .3, g);
    box(11, .45, 3.2, '#E5B423', 0, dasar + 5.1, PZ / 2 + 1.6, g);
    for (const x of [-5, 5]) silinder(.16, 5.1, '#20242B', x, dasar, PZ / 2 + 2.9, g);
    return g;
  }
  const badan1 = badanGedung(1), badan2 = badanGedung(2), badan3 = badanGedung(3);

  function ukur() {
    const w = wadah.clientWidth, h = wadah.clientHeight, rasio = w / h;
    // Lantai kerja diproyeksikan selebar 53 unit. Jaga ruang untuk kendali kamera.
    const lebar = Math.max(56, 32 * w / Math.max(h - 142, h * .67));
    Object.assign(cam, { left: -lebar / 2, right: lebar / 2, top: lebar / rasio / 2, bottom: -lebar / rasio / 2 });
    cam.updateProjectionMatrix(); R.setSize(w, h);
    label.classList.toggle('sempit', w < 900);
  }
  new ResizeObserver(ukur).observe(wadah); ukur();
  // Proyeksi tubuh mengikuti pose, termasuk saat berbaring. Pilih yang paling dekat dengan jari.
  function kena(e) {
    const r = R.domElement.getBoundingClientRect();
    const skala = cam.zoom * r.width / (cam.right - cam.left);
    let terdekat, jarak = Math.max(e.pointerType === 'touch' ? 17 : 9, skala * .8);
    for (const o of [...orang.values(), ...staf]) {
      if (!o.grup.visible || !o.akar.visible) continue;
      o.tubuh.localToWorld(v.set(0, 1.4, 0)).project(cam);
      const d = Math.hypot((v.x + 1) * r.width / 2 + r.left - e.clientX, (1 - v.y) * r.height / 2 + r.top - e.clientY);
      if (d < jarak) { terdekat = o; jarak = d; }
    }
    return terdekat;
  }
  const kanvas3D = R.domElement;
  function lepas() { tekan = null; ikuti = false; onLepas?.(); }
  kanvas3D.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0) return lepas();
    tekan = { x: e.clientX, y: e.clientY, bot: kena(e) };
  });
  kanvas3D.addEventListener('pointermove', e => {
    if (tekan && Math.hypot(e.clientX - tekan.x, e.clientY - tekan.y) > 5) lepas();
    if (!e.buttons) {
      const bot = kena(e);
      if (bot !== botSorot) {
        botSorot?.tag.classList.remove('disorot');
        botSorot = bot; botSorot?.tag.classList.add('disorot');
      }
      kanvas3D.style.cursor = bot ? 'pointer' : 'grab';
    }
  });
  kanvas3D.addEventListener('pointerleave', e => {
    if (botSorot && e.relatedTarget === botSorot.tag) return;
    botSorot?.tag.classList.remove('disorot'); botSorot = null;
  });
  kanvas3D.addEventListener('pointercancel', lepas);
  kanvas3D.addEventListener('wheel', lepas, { passive: true });
  kanvas3D.addEventListener('pointerup', e => {
    if (tekan?.bot && Math.hypot(e.clientX - tekan.x, e.clientY - tekan.y) <= 5) {
      const o = tekan.bot;
      if (staf[o.id] === o) pilihKaryawan(o.id);
      else if (orang.get(o.id) === o) pilih(o.id);
    }
    tekan = null;
  });
  R.setAnimationLoop(bingkai);
  terapkanWaktu(); setInterval(terapkanWaktu, 60000);
  setInterval(tulisLabel, 10000);
  tenang.addEventListener('change', () => {
    if (!tenang.matches) return;
    kontrol.autoRotate = false;
    for (const o of [...orang.values(), ...staf]) if (o.rute.length) pergi(o, o.spot, true);
  });
  setLantai(2);

  return {
    susunKaryawan,
    fokusKaryawan(i) {
      const o = staf[i];
      if (o.spot.pose === 'jalan' && !o.akar.visible) jalanKeluar(o, 0);
      if (mode !== o.fi) setLantai(o.fi);
      dipilih = i; ikuti = true; transisi = true; tulisLabel();
      return mode;
    },
    cahaya(pilihan) { cahaya = pilihan; terapkanWaktu(); },
    susun(bots, pendek) {
      const urut = {}, doa = tenang.matches ? null : solatSekarang();
      for (const b of bots) {
        const istimewa = b.nama === 'Fahra';
        const m = istimewa ? PM_DESK : (() => {
          const i = urut[b.tim] = (urut[b.tim] ?? -1) + 1;
          return meja(b.tim, i, bots.filter(x => x.tim === b.tim && x.nama !== 'Fahra').length);
        })();
        let o = orang.get(b.id);
        if (o && (o.mejaX !== m.x || o.mejaZ !== m.z)) { o.grup.remove(o.akar); g3.remove(o.meja.g, o.cincin); o.tag.remove(); orang.delete(b.id); o = null; }
        const baru = !o;
        if (baru) {
          o = buatOrang(b); orang.set(b.id, o); g3.add(o.akar);
          o.meja = buatMeja(m.x, m.z); o.mejaX = m.x; o.mejaZ = m.z;
          o.cincin = new T.Mesh(cincinGeo, new T.MeshBasicMaterial({ transparent: true, depthWrite: false }));
          o.cincin.rotation.x = -Math.PI / 2; o.cincin.position.set(m.x - .1, .09, m.z); g3.add(o.cincin);
          const lorong = [[m.x + 1.75, 0], [m.x + 1.75, m.z]];
          o.duduk = { act: 'meja', grup: g3, fi: 2, x: m.x - .1, z: m.z, ry: -Math.PI / 2, pose: 'ketik', y: 0, prop: null, jalur: [...lorong, [m.x - .1, m.z]] };
          o.berdiri = { ...o.duduk, x: m.x + 1.4, pose: 'panggil', ry: menghadap(1, 1), jalur: [...lorong, [m.x + 1.4, m.z]] };
          o.lesu = { ...o.duduk, pose: 'lesu' };
          // Kendaraan di parkir, satu per bot.
          const sl = slot[orang.size % slot.length];
          buatMotor(sl.x, sl.z, sl.ry, ((x => x === 'CBR' ? 'sport' : x === 'Supra' ? 'bebek' : 'matic'))(MOTOR[acak(b.nama) % MOTOR.length]), CATMOTOR[(acak(b.nama) >>> 4) % CATMOTOR.length]);
        }
        o.nama = b.nama; o.pendek = pendek(b.nama); o.diperbarui = b.diperbarui || 0;
        const tunggu = b.keadaan === 'selesai' && !!b.berikut;
        if (o.keadaan !== b.keadaan || o.tunggu !== tunggu) {
          o.keadaan = b.keadaan; o.tunggu = tunggu;
          const tujuan = (doa && b.keadaan !== 'kerja') ? bebasAct('solat', o) : targetNormal(o);
          pergi(o, tujuan || targetNormal(o), baru);
        }
        o.meja.layar.material.color.set(WARNA[b.keadaan]);
        o.meja.layar.material.emissive.set(b.keadaan === 'kerja' ? '#0B5A59' : '#000000');
        o.tanda.visible = b.keadaan !== 'selesai' && b.keadaan !== 'jeda';
        o.tanda.material.color.set(WARNA[b.keadaan]);
        o.cincin.visible = o.tanda.visible; o.cincin.material.color.set(WARNA[b.keadaan]);
      }
      for (const [id, o] of orang) if (!bots.some(b => b.id === id)) { o.grup.remove(o.akar); g3.remove(o.meja.g, o.cincin); o.tag.remove(); orang.delete(id); }
      tulisLabel();
    },
    fokus(id) { const o = orang.get(id); if (o && mode !== o.fi) setLantai(o.fi, mode < 0 ? 1 : cam.zoom); dipilih = id; ikuti = true; transisi = true; tulisLabel(); return mode; },
    lantai(n) { ikuti = false; dipilih = null; setLantai(n); tulisLabel(); },
    zoom(k) { transisi = false; cam.zoom = T.MathUtils.clamp(cam.zoom * k, kontrol.minZoom, kontrol.maxZoom); cam.updateProjectionMatrix(); },
    putar(a) { const d = cam.position.clone().sub(kontrol.target).applyAxisAngle(new T.Vector3(0, 1, 0), a); cam.position.copy(kontrol.target).add(d); },
    otomatis() { return kontrol.autoRotate = !kontrol.autoRotate && !tenang.matches; },
    awal() {
      ikuti = false; dipilih = null; kontrol.autoRotate = false;
      // Habiskan momentum drag sebelum mengembalikan posisi kamera.
      kontrol.enableDamping = false; kontrol.update(); kontrol.enableDamping = true;
      cam.position.copy(AWAL); kontrol.target.set(0, 0, 0); setLantai(mode); tulisLabel();
    }
  };
}
