import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import * as sound from './sound.js';

const $ = id => document.getElementById(id);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = THREE.MathUtils.clamp;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const buzz = ms => { try { navigator.vibrate?.(ms); } catch { /* 진동이 없는 기기 */ } };

/* ---------- 무대 ---------- */
const canvas = $('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
scene.environmentIntensity = .42;

const sun = new THREE.DirectionalLight(0xfff3e2, 1.75);
sun.position.set(-3, 6, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 14 });
sun.shadow.radius = 6; sun.shadow.normalBias = .03;
scene.add(sun);

const mat = new THREE.Mesh(new THREE.CircleGeometry(2.7, 72), new THREE.MeshBasicMaterial({ color: 0xffffff }));
mat.rotation.x = -Math.PI / 2;
const floor = new THREE.Mesh(new THREE.CircleGeometry(12, 48), new THREE.ShadowMaterial({ color: 0x5a2436, opacity: .3 }));
floor.rotation.x = -Math.PI / 2; floor.position.y = .004; floor.receiveShadow = true;
scene.add(mat, floor);

const cam = new THREE.PerspectiveCamera(28, 1, .1, 60);
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  const top = document.querySelector('header').offsetHeight, bottom = document.querySelector('footer').offsetHeight;
  const free = Math.max(h - top - bottom, h * .3);
  const t = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * 2;
  const dist = Math.max(3.1 / t * h / free, 3.8 / (t * w / h));
  cam.aspect = w / h;
  cam.position.copy(V(0, .42, 1).normalize().multiplyScalar(dist)).add(V(0, .85, 0));
  cam.lookAt(0, .85, 0);
  cam.setViewOffset(w, h, 0, (bottom - top) / 2, w, h);
}
addEventListener('resize', resize);

/* ---------- 말랑한 물체: 점마다 스프링이 달려 있어요 ---------- */
class Soft {
  constructor(o) { Object.assign(this, { k: 60, c: 9, spread: .42, depth: .5, bulge: .35, grab: 1 }, o); this.parts = []; this.energy = 0; }

  addMesh(mesh) {
    const p = mesh.geometry.attributes.position;
    const part = this.addPoints(new Float32Array(p.array));
    part.mesh = mesh;
    mesh.geometry.boundingSphere = new THREE.Sphere(V(), 6);
    mesh.frustumCulled = false;
    return part;
  }
  addPoints(rest) {
    const part = { rest, d: new Float32Array(rest.length), v: new Float32Array(rest.length) };
    this.parts.push(part);
    return part;
  }

  step(dt, presses, group) {
    if (!presses.length && this.energy < 1e-7) return;
    const held = presses.length > 0, k = held ? Math.max(this.k, 130) : this.k, c = held ? 19 : this.c;
    const inv = 1 / (2 * this.spread ** 2), e = group.matrixWorld.elements;
    const [ux, uy, uz, ty] = [e[1], e[5], e[9], e[13]];
    let energy = 0;
    for (const { rest, d, v } of this.parts) for (let i = 0; i < rest.length; i += 3) {
      const x = rest[i], y = rest[i + 1], z = rest[i + 2];
      let tx = 0, tyy = 0, tz = 0;
      for (const p of presses) {
        const r2 = (x - p.at.x) ** 2 + (y - p.at.y) ** 2 + (z - p.at.z) ** 2;
        const g = Math.exp(-r2 * inv), g2 = Math.exp(-r2 * inv * .6);
        const n = x * p.dir.x + y * p.dir.y + z * p.dir.z, b = p.depth * this.bulge * (1 - g);
        tx += p.dir.x * p.depth * g + p.pull.x * g2 + (x - n * p.dir.x) * b;
        tyy += p.dir.y * p.depth * g + p.pull.y * g2 + (y - n * p.dir.y) * b;
        tz += p.dir.z * p.depth * g + p.pull.z * g2 + (z - n * p.dir.z) * b;
      }
      // 바닥 아래로는 내려가지 않아요
      const low = ux * (x + tx) + uy * (y + tyy) + uz * (z + tz) + ty - .012;
      if (low < 0) { tx -= ux * low; tyy -= uy * low; tz -= uz * low; }
      v[i] += ((tx - d[i]) * k - v[i] * c) * dt;
      v[i + 1] += ((tyy - d[i + 1]) * k - v[i + 1] * c) * dt;
      v[i + 2] += ((tz - d[i + 2]) * k - v[i + 2] * c) * dt;
      d[i] += v[i] * dt; d[i + 1] += v[i + 1] * dt; d[i + 2] += v[i + 2] * dt;
      const q = v[i] ** 2 + v[i + 1] ** 2 + v[i + 2] ** 2 + d[i] ** 2 + d[i + 1] ** 2 + d[i + 2] ** 2;
      if (q > energy) energy = q;
    }
    this.energy = energy;
  }

  draw() {
    for (const { mesh, rest, d } of this.parts) if (mesh) {
      const p = mesh.geometry.attributes.position;
      for (let i = 0; i < rest.length; i++) p.array[i] = rest[i] + d[i];
      p.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
    }
  }
}

// 이음매가 없는 공. shape(방향)이 점의 위치를 정해요
function blob(shape, detail = 30) {
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  const p = g.attributes.position, v = V();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); shape(v); p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals();
  return g;
}
const flatBottom = (v, b) => { if (v.y < -b) v.y = -b + (v.y + b) * .12; return v; };
const placed = (g, pos, dir) => {
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), dir.clone().normalize()));
  return g.translate(pos.x, pos.y, pos.z);
};

/* ---------- 장난감 ---------- */
const group = new THREE.Group();
scene.add(group);
const presses = new Map();
let toy;

const pickMesh = (ray, mesh, rest) => {
  const hit = ray.intersectObject(mesh, false)[0];
  if (!hit) return null;
  const i = hit.face.a * 3;
  return { rest: V(rest[i], rest[i + 1], rest[i + 2]), point: hit.point };
};

const EARS = {
  cat: { dir: V(.66, .82, .05), h: .5, w: .42, sharp: 1 },
  rabbit: { dir: V(.36, .95, 0), h: 1.0, w: .3, sharp: 0 },
  bear: { dir: V(.74, .72, 0), h: .3, w: .4, sharp: 0 },
  chick: { dir: V(0, 1, 0), h: .24, w: .22, sharp: 0 }
};

function makeMochi(o) {
  const soft = new Soft({ k: 46, c: 6.5, spread: .42, depth: .62, bulge: .26 });
  const ear = EARS[o.kind], dirs = [ear.dir.clone().normalize(), ear.dir.clone().setX(-ear.dir.x).normalize()];
  if (!ear.dir.x) dirs.pop();
  const shape = v => {
    let r = 1;
    for (const e of dirs) {
      const a = Math.acos(clamp(v.dot(e), -1, 1)) / ear.w;
      if (a < 1) r += ear.h * (ear.sharp ? (1 - a) ** 1.15 : Math.sqrt(1 - a * a) * (1 - a ** 4));
    }
    v.multiplyScalar(r); v.x *= 1.14; v.y *= .9; v.z *= 1.0;
    return flatBottom(v, .72);
  };
  const skin = new THREE.MeshPhysicalMaterial({ color: o.color, roughness: .5, sheen: .6, sheenColor: 0xffffff, sheenRoughness: .5, clearcoat: .25, clearcoatRoughness: .5 });
  const body = new THREE.Mesh(blob(shape, 34), skin);
  body.castShadow = body.receiveShadow = true;
  group.add(body);
  const main = soft.addMesh(body);

  const dark = new THREE.MeshStandardMaterial({ color: 0x3a2430, roughness: .25 });
  const pink = new THREE.MeshStandardMaterial({ color: o.cheek, roughness: .8 });
  const add = (g, m) => { const x = new THREE.Mesh(g, m); group.add(x); soft.addMesh(x); return x; };
  const on = (x, y, lift = 0) => { const d = V(x, y, 1).normalize(), n = d.clone(); return [shape(d).addScaledVector(n, lift), n]; };
  const open = [], shut = [];
  for (const s of [-1, 1]) {
    open.push(add(placed(new THREE.SphereGeometry(.085, 18, 14).scale(1, 1.2, .5), ...on(s * .36, .1)), dark));
    shut.push(add(placed(new THREE.TorusGeometry(.085, .022, 8, 18, Math.PI), ...on(s * .36, .08, .015)), dark));
    add(placed(new THREE.SphereGeometry(.13, 18, 12).scale(1.2, .75, .14), ...on(s * .58, -.12)), pink);
  }
  if (o.kind === 'chick') add(placed(new THREE.SphereGeometry(.12, 18, 14).scale(1.3, .75, 1), ...on(0, -.05)), new THREE.MeshStandardMaterial({ color: 0xf28a1f, roughness: .5 }));
  else {
    add(placed(new THREE.SphereGeometry(.045, 14, 10).scale(1.4, 1, .6), ...on(0, -.02)), dark);
    for (const s of [-1, 1]) add(placed(new THREE.TorusGeometry(.055, .017, 8, 14, Math.PI).rotateZ(Math.PI), ...on(s * .06, -.1, .008)), dark);
  }
  let squint = 0;
  return {
    y: .715, soft, pitch: .5,
    pick: ray => pickMesh(ray, body, main.rest),
    press: () => sound.play('mochiDown'),
    release: p => sound.play('mochiUp', { vol: .5 + Math.min(.5, p.pull.length()) }),
    update(dt) {
      squint = presses.size ? .25 : Math.max(0, squint - dt);
      open.forEach(m => m.visible = !squint); shut.forEach(m => m.visible = !!squint);
      soft.draw();
    }
  };
}

function makeWax(o) {
  const soft = new Soft({ k: 24, c: 8.5, spread: .36, depth: .42, bulge: .22 });
  const clay = new THREE.Mesh(blob(v => v, 28), new THREE.MeshPhysicalMaterial({ color: o.color, roughness: .38, clearcoat: .5, clearcoatRoughness: .3 }));
  clay.castShadow = clay.receiveShadow = true;
  group.add(clay);
  const main = soft.addMesh(clay);
  const wax = new THREE.MeshPhysicalMaterial({ color: o.wax, roughness: .34, clearcoat: .7, clearcoatRoughness: .25, side: THREE.DoubleSide });

  // 공 표면을 불규칙한 조각으로 나눠요
  const N = 170, sites = [];
  for (let i = 0; i < N; i++) {
    const y = 1 - 2 * (i + .5) / N, a = i * 2.39996, r = Math.sqrt(1 - y * y);
    sites.push(V(Math.cos(a) * r, y, Math.sin(a) * r).add(V(rnd(-.15, .15), rnd(-.15, .15), rnd(-.15, .15))).normalize());
  }
  const shards = sites.map((s, i) => {
    const u = V().crossVectors(s, Math.abs(s.y) < .9 ? V(0, 1, 0) : V(1, 0, 0)).normalize(), w = V().crossVectors(s, u);
    let poly = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let j = 0; j < N; j++) if (j !== i && s.dot(sites[j]) > .7) {
      const n = s.clone().sub(sites[j]), side = q => n.dot(s) + q[0] * n.dot(u) + q[1] * n.dot(w), next = [];
      poly.forEach((a, m) => {
        const b = poly[(m + 1) % poly.length], sa = side(a), sb = side(b);
        if (sa >= 0) next.push(a);
        if (sa >= 0 !== sb >= 0) { const t = sa / (sa - sb); next.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
      });
      poly = next;
    }
    const at = q => s.clone().addScaledVector(u, q[0]).addScaledVector(w, q[1]).normalize();
    const pos = [], nor = [], C = s.clone().multiplyScalar(1.03);
    const put = (d, r, n) => { const p = d.clone().multiplyScalar(r).sub(C); pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); };
    const rim = [];
    poly.forEach((a, m) => { const b = poly[(m + 1) % poly.length]; rim.push(a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); });
    rim.forEach((a, m) => {
      const b = rim[(m + 1) % rim.length], A = at(a), B = at(b), out = V().crossVectors(B.clone().sub(A), s).normalize();
      for (const [d, r] of [[s, 1.055], [A, 1.055], [B, 1.055]]) put(d, r, d);
      for (const d of [s, B, A]) put(d, 1.005, d.clone().negate());
      for (const [d, r] of [[A, 1.055], [A, 1.005], [B, 1.005], [A, 1.055], [B, 1.005], [B, 1.055]]) put(d, r, out);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    const mesh = new THREE.Mesh(g, wax);
    mesh.castShadow = true;
    mesh.position.copy(C);
    group.add(mesh);
    return { mesh, C, s, state: 0, hurt: 0, limit: rnd(.12, .34), v: V(), spin: V() };
  });
  const pts = soft.addPoints(new Float32Array(shards.flatMap(s => s.C.toArray())));
  let left = N, finished = false, quiet = 0;

  const crackOne = s => {
    s.state = 1;
    s.mesh.scale.setScalar(.93);
    s.mesh.rotation.set(rnd(-.09, .09), rnd(-.09, .09), rnd(-.09, .09));
  };
  const drop = s => {
    s.state = 2; left--;
    scene.attach(s.mesh);
    const out = s.mesh.position.clone().sub(group.position).normalize();
    s.v.copy(out).multiplyScalar(rnd(.5, 1.3)).add(V(0, rnd(.2, 1), 0));
    s.spin.set(rnd(-7, 7), rnd(-7, 7), rnd(-7, 7));
    $('again').hidden = false;
  };
  return {
    y: 1.02, soft, free: true, slide: true,
    pick: ray => pickMesh(ray, clay, main.rest),
    press() { if (left / N < .6) sound.play('mochiDown', { vol: .5 }); },
    release() { if (left / N < .6) sound.play('mochiUp', { vol: .35 }); },
    update(dt) {
      soft.draw();
      let broke = 0;
      for (const p of presses.values()) {
        const R = .14 + p.depth * .75;
        for (const s of shards) if (s.state < 2) {
          const d = s.s.distanceTo(p.at);
          if (d > R) continue;
          s.hurt += (dt * .85 + p.moved * .22) * (1 - d / R);
          if (!s.state && s.hurt > s.limit) { crackOne(s); broke++; }
          else if (s.state === 1 && s.hurt > s.limit * 2.3) { drop(s); broke++; }
        }
        p.moved = 0;
      }
      if (!finished && left < N * .4) {
        finished = true;
        shards.filter(s => s.state < 2).forEach(s => { crackOne(s); drop(s); });
        broke = 6;
        $('hint').textContent = '다 뿌셨어요! 속을 더 주물러도 좋아요';
      }
      quiet -= dt;
      if (broke && quiet <= 0) { sound.play('crack', { vol: Math.min(1, .6 + broke * .1), rate: rnd(.92, 1.06) }); buzz(8); quiet = rnd(.15, .24); }
      shards.forEach((s, i) => {
        const m = s.mesh;
        if (s.state < 2) { m.position.set(s.C.x + pts.d[i * 3], s.C.y + pts.d[i * 3 + 1], s.C.z + pts.d[i * 3 + 2]); return; }
        if (s.rest) return;
        s.v.y -= 9 * dt;
        m.position.addScaledVector(s.v, dt);
        m.rotation.x += s.spin.x * dt; m.rotation.y += s.spin.y * dt; m.rotation.z += s.spin.z * dt;
        // 공을 뚫고 지나가지 않게 밖으로 밀어요
        const off = m.position.clone().sub(group.position), L = off.length();
        if (L < 1.1) { off.divideScalar(L || 1); m.position.addScaledVector(off, 1.1 - L); s.v.addScaledVector(off, 1.4 * dt * 8); }
        if (m.position.y < .06) {
          m.position.y = .06;
          if (s.v.y < -1.2) { s.v.y *= -.25; if (Math.random() < .12) sound.play('crackSoft', { vol: .18 }); }
          else {
            // 납작하게 눕히기
            s.rest = true;
            const n = s.s.clone().applyQuaternion(m.quaternion);
            m.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(n, V(rnd(-.2, .2), n.y < 0 ? -1 : 1, rnd(-.2, .2)).normalize()));
            m.position.y = rnd(.03, .07);
          }
          s.v.x *= .6; s.v.z *= .6; s.spin.multiplyScalar(.5);
        }
      });
    },
    dispose() { shards.forEach(s => s.mesh.removeFromParent()); }
  };
}

function legend(i, color) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = x.strokeStyle = color; x.lineWidth = 12; x.lineCap = x.lineJoin = 'round';
  x.beginPath();
  if (i === 0) { x.moveTo(64, 106); x.bezierCurveTo(-8, 58, 22, 10, 64, 40); x.bezierCurveTo(106, 10, 136, 58, 64, 106); x.fill(); }
  if (i === 1) { for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5 - Math.PI / 2, r = k % 2 ? 24 : 50; x.lineTo(64 + r * Math.cos(a), 66 + r * Math.sin(a)); } x.closePath(); x.fill(); x.stroke(); }
  if (i === 2) { x.arc(40, 74, 24, 0, 7); x.arc(66, 54, 30, 0, 7); x.arc(92, 76, 22, 0, 7); x.fill(); x.fillRect(40, 72, 52, 26); }
  if (i === 3) { x.ellipse(64, 84, 28, 23, 0, 0, 7); x.fill(); for (const [a, b] of [[26, 60], [48, 34], [80, 34], [102, 60]]) { x.beginPath(); x.ellipse(a, b, 11, 15, 0, 0, 7); x.fill(); } }
  if (i === 4) { x.arc(42, 48, 8, 0, 7); x.arc(86, 48, 8, 0, 7); x.fill(); x.beginPath(); x.arc(64, 60, 34, .35, Math.PI - .35); x.stroke(); }
  if (i === 5) { x.arc(60, 64, 46, .6, 5.2); x.quadraticCurveTo(52, 62, 98, 90); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function makeKeys(o) {
  const plastic = { roughness: .42, clearcoat: .35, clearcoatRoughness: .4 };
  const add = (g, m, x, y, z) => { const e = new THREE.Mesh(g, m); e.position.set(x, y, z); e.castShadow = e.receiveShadow = true; group.add(e); return e; };
  add(new RoundedBoxGeometry(3.1, .5, 2.15, 6, .2), new THREE.MeshPhysicalMaterial({ color: o.base, ...plastic }), 0, -.12, 0);
  add(new RoundedBoxGeometry(2.86, .1, 1.92, 4, .05), new THREE.MeshStandardMaterial({ color: 0x4b3340, roughness: .8 }), 0, .11, 0);
  const metal = new THREE.MeshStandardMaterial({ color: 0xe9e4e0, roughness: .2, metalness: 1 });
  add(new THREE.TorusGeometry(.2, .035, 12, 40).rotateX(Math.PI / 2), metal, -1.68, -.05, -.85);

  const dish = g => {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), s = 1 - .2 * (y + .28) / .56, x = p.getX(i) * s, z = p.getZ(i) * s;
      p.setXYZ(i, x, y, z);
    }
    g.computeVertexNormals();
    return g;
  };
  const cap = dish(new RoundedBoxGeometry(.88, .56, .88, 10, .11));
  const face = dish(new THREE.PlaneGeometry(.56, .56).rotateX(-Math.PI / 2).translate(0, .286, 0));
  const stem = new RoundedBoxGeometry(.3, .3, .3, 2, .04), stemMat = new THREE.MeshStandardMaterial({ color: o.color, roughness: .5 });
  const keys = Array.from({ length: 6 }, (_, i) => {
    const x = (i % 3 - 1) * .93, z = i < 3 ? -.46 : .46;
    add(stem, stemMat, x, .22, z);
    const m = add(cap, new THREE.MeshPhysicalMaterial({ color: o.caps[i % o.caps.length], ...plastic }), x, .56, z);
    m.add(new THREE.Mesh(face, new THREE.MeshStandardMaterial({ map: legend(i, o.ink), transparent: true, roughness: .6 })));
    return { m, down: 0, y: 0, id: i };
  });
  const hold = k => { if (k.down++ === 0) { sound.play(o.sound + 'Down', { rate: 1 + (k.id - 2.5) * .012 }); buzz(12); } };
  const lift = k => { if (k.down > 0 && --k.down === 0) sound.play(o.sound + 'Up', { vol: .7 }); };
  group.rotation.x = .5;
  return {
    y: .85, pitch: .45, base: .5, keys, hold, lift,
    pick(ray) {
      const hit = ray.intersectObjects(keys.map(k => k.m), false)[0];
      return hit ? { key: keys.find(k => k.m === hit.object), point: hit.point } : null;
    },
    press(p) { hold(p.key); },
    move(p, hit) { if (hit?.key && hit.key !== p.key) { lift(p.key); p.key = hit.key; hold(p.key); } },
    release(p) { lift(p.key); },
    update(dt) {
      for (const k of keys) {
        k.y += ((k.down ? -.2 : 0) - k.y) * (1 - Math.exp(-(k.down ? 55 : 32) * dt));
        k.m.position.y = .56 + k.y;
      }
    }
  };
}

function makeSlime(o) {
  const soft = new Soft({ k: 13, c: 4.6, spread: .46, depth: .72, bulge: .24 });
  const size = V(1.32, .92, 1.0);
  const shape = v => {
    const p = 2.6, r = (Math.abs(v.x) ** p + Math.abs(v.y) ** p + Math.abs(v.z) ** p) ** (-1 / p);
    return flatBottom(v.multiplyScalar(r).multiply(size), .74);
  };
  const g = blob(shape, 28);
  const back = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: o.deep, emissive: o.deep, emissiveIntensity: .55, roughness: .6, side: THREE.BackSide }));
  const skin = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: o.color, transparent: true, opacity: o.opacity, roughness: .08, clearcoat: 1, clearcoatRoughness: .04, depthWrite: false }));
  back.castShadow = true; back.renderOrder = 0; skin.renderOrder = 2;
  group.add(back, skin);
  const main = soft.addMesh(back); skin.frustumCulled = false;

  const n = o.count, rest = new Float32Array(n * 3), flow = new Float32Array(n * 3);
  const star = () => {
    const s = new THREE.Shape();
    for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5 + Math.PI / 2, r = k % 2 ? .5 : 1; s.lineTo(r * Math.cos(a), r * Math.sin(a)); }
    return new THREE.ExtrudeGeometry(s, { depth: .3, bevelSize: .12, bevelThickness: .12, bevelSegments: 2 });
  };
  const beads = new THREE.InstancedMesh(o.star ? star() : new THREE.IcosahedronGeometry(1, 3), new THREE.MeshStandardMaterial({ roughness: .35, emissive: 0xffffff, emissiveIntensity: .12, metalness: o.metal || 0 }), n);
  beads.renderOrder = 1; beads.frustumCulled = false;
  group.add(beads);
  const tilt = [], sizes = [], q = V(), m4 = new THREE.Matrix4(), sc = V();
  for (let i = 0; i < n; i++) {
    do q.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)); while (q.length() > 1);
    q.multiply(size).multiplyScalar(.84); q.y = Math.max(q.y, -.62);
    q.toArray(rest, i * 3);
    beads.setColorAt(i, new THREE.Color(o.beads[i % o.beads.length]));
    tilt.push(new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(0, 6), rnd(0, 6), rnd(0, 6))));
    sizes.push(o.bead * rnd(.75, 1.25));
  }
  const pts = soft.addPoints(rest);
  let rub = 0;
  return {
    y: .76, soft, pitch: .5, slide: true, stretch: .35,
    pick: ray => pickMesh(ray, skin, main.rest),
    press: () => { sound.play('slime'); if (o.crunch) sound.play('crunch'); },
    release: () => sound.play('slimeSoft', { vol: .7 }),
    update(dt) {
      for (const p of presses.values()) {
        rub += p.moved;
        for (let i = 0; i < rest.length; i += 3) {
          const x = rest[i] - p.at.x, y = rest[i + 1] - p.at.y, z = rest[i + 2] - p.at.z, d2 = x * x + y * y + z * z;
          if (d2 > 1) continue;
          const f = (1 - d2) * dt, push = f * p.depth * 2.2 / (Math.sqrt(d2) + .15);
          flow[i] += x * push + p.sweep.x * (1 - d2) * 1.6;
          flow[i + 1] += y * push + p.sweep.y * (1 - d2) * 1.6;
          flow[i + 2] += z * push + p.sweep.z * (1 - d2) * 1.6;
        }
        p.sweep.set(0, 0, 0); p.moved = 0;
      }
      if (rub > .5) { rub = 0; sound.play(o.crunch ? 'crunch' : 'slime', { vol: .7 }); }
      const drag = Math.exp(-2.6 * dt);
      for (let i = 0, j = 0; j < n; i += 3, j++) {
        for (let a = 0; a < 3; a++) { rest[i + a] += flow[i + a] * dt; flow[i + a] *= drag; }
        q.set(rest[i], rest[i + 1], rest[i + 2]).divide(size);
        const L = q.length() / .86;
        if (L > 1) q.divideScalar(L);
        q.multiply(size); q.y = Math.max(q.y, -.64); q.toArray(rest, i);
        q.x += pts.d[i]; q.y += pts.d[i + 1]; q.z += pts.d[i + 2];
        beads.setMatrixAt(j, m4.compose(q, tilt[j], sc.setScalar(sizes[j])));
      }
      beads.instanceMatrix.needsUpdate = true;
      soft.draw();
    }
  };
}

const TOYS = {
  mochi: { name: '말랑이', hint: '꾹 누르고, 쭉 당겨 보세요', mat: 0xffe3cf, make: makeMochi, options: [
    { name: '고양이', kind: 'cat', color: 0xfff0dc, cheek: 0xffa09a },
    { name: '토끼', kind: 'rabbit', color: 0xffb3c4, cheek: 0xf4718f },
    { name: '곰', kind: 'bear', color: 0xc98a55, cheek: 0xe8745a },
    { name: '병아리', kind: 'chick', color: 0xffd23f, cheek: 0xff9a4a }] },
  wax: { name: '왁뿌볼', hint: '겉을 꾹꾹 문질러 왁스를 뿌셔요', mat: 0xc9ece8, make: makeWax, options: [
    { name: '딸기', color: 0xff3f5e, wax: 0xffe1dd },
    { name: '귤', color: 0xff8a1c, wax: 0xfff3d2 },
    { name: '포도', color: 0x7a45d6, wax: 0xe6dafb },
    { name: '초코', color: 0xffd9a0, wax: 0x6d3f2c }] },
  keys: { name: '키캡', hint: '톡톡 누르거나 손가락으로 쓸어 보세요', mat: 0xffe9a8, make: makeKeys, options: [
    { name: '청축', sound: 'blue', color: 0x2f7de0, base: 0xffffff, caps: [0xbfe0ff, 0xffffff, 0x7db8f5], ink: '#24508c' },
    { name: '갈축', sound: 'brown', color: 0x9a5f35, base: 0xf3dcc0, caps: [0xfff4e0, 0xd9a878, 0xf0cfa6], ink: '#5e3518' },
    { name: '적축', sound: 'red', color: 0xe23b3b, base: 0xffc9cf, caps: [0xfff0f0, 0xff8f9c, 0xffc2c9], ink: '#8f1f33' },
    { name: '흑축', sound: 'black', color: 0x2b2730, base: 0x5b5566, caps: [0xdad5e2, 0x8f889c, 0xb9b2c6], ink: '#2b2730' }] },
  slime: { name: '슬랑이', hint: '눌러서 알갱이를 이리저리 밀어 보세요', mat: 0xded3fb, make: makeSlime, options: [
    { name: '구슬', color: 0x9b7bff, deep: 0x6a48d8, opacity: .34, count: 120, bead: .075, beads: [0xffd84d, 0x7ff0d0, 0xff8fbd, 0xffffff] },
    { name: '크런치', color: 0xff9ecb, deep: 0xe85a9a, opacity: .3, count: 260, bead: .085, beads: [0xffffff, 0xfff1a8, 0xffc4dd], crunch: true },
    { name: '샤베트', color: 0xaaf3e4, deep: 0x4fcdb8, opacity: .62, count: 170, bead: .04, beads: [0xffffff, 0xeafffa] },
    { name: '별', color: 0x5a8bff, deep: 0x2c4fc4, opacity: .32, count: 70, bead: .095, beads: [0xffe066, 0xfff6c9, 0xffb84d], star: true, metal: .3 }] }
};

/* ---------- 장난감 바꾸기 ---------- */
let current = 'mochi';
const chosen = { mochi: 0, wax: 0, keys: 0, slime: 0 };
try { const s = JSON.parse(localStorage.getItem('mallang') || '{}'); if (TOYS[s.t]) current = s.t; for (const k in chosen) if (TOYS[k].options[s.c?.[k]]) chosen[k] = s.c[k]; } catch { /* 저장을 못 쓰는 브라우저 */ }

const spin = { x: 0, y: 0, vx: 0, vy: 0 };
function build() {
  presses.clear();
  toy?.dispose?.();
  group.traverse(m => { m.geometry?.dispose(); if (m.material) { m.material.map?.dispose(); m.material.dispose(); } });
  group.clear(); group.quaternion.identity();
  Object.assign(spin, { x: 0, y: 0, vx: 0, vy: 0 });
  $('again').hidden = true;
  const T = TOYS[current];
  document.body.dataset.toy = current;
  $('name').textContent = T.name; $('hint').textContent = T.hint;
  mat.material.color.set(T.mat);
  toy = T.make(T.options[chosen[current]]);
  group.position.y = toy.y;
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.body).getPropertyValue('--bg').trim();
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === current));
  $('options').replaceChildren(...T.options.map((o, i) => {
    const b = document.createElement('button'), dot = document.createElement('i');
    b.type = 'button'; b.setAttribute('aria-pressed', i === chosen[current]);
    dot.style.background = '#' + new THREE.Color(o.color).getHexString();
    b.append(dot, o.name);
    b.onclick = () => { chosen[current] = i; build(); $('options').children[i].focus({ preventScroll: true }); };
    return b;
  }));
  try { localStorage.setItem('mallang', JSON.stringify({ t: current, c: chosen })); } catch { /* 저장 안 됨 */ }
  sound.load(current);
}
$('tabs').onclick = e => { const b = e.target.closest('button'); if (b && b.dataset.t !== current) { current = b.dataset.t; build(); } };
$('again').onclick = build;
$('effects').onclick = e => { sound.state.effects = !sound.state.effects; e.currentTarget.setAttribute('aria-pressed', sound.state.effects); };
$('rain').onclick = e => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on); sound.rain(on); };

/* ---------- 만지기 ---------- */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(), turning = new Map();
const aim = e => { ndc.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); ray.setFromCamera(ndc, cam); return ray; };
const toLocal = v => v.applyQuaternion(group.quaternion.clone().invert());

function startPress(id, hit) {
  const p = { ...hit, at: hit.rest || V(), start: hit.point, dir: toLocal(ray.ray.direction.clone()), pull: V(), sweep: V(), depth: 0, moved: 0 };
  // 화면 방향과 물체 안쪽 방향을 섞으면 자연스럽게 눌려요
  if (hit.rest) p.dir.addScaledVector(hit.rest.clone().normalize(), -.8).normalize();
  presses.set(id, p);
  toy.press(p);
}
function endPress(id) { const p = presses.get(id); if (p) { presses.delete(id); toy.release(p); } }

canvas.addEventListener('pointerdown', e => {
  sound.wake();
  try { canvas.setPointerCapture(e.pointerId); } catch { /* 이미 끝난 터치 */ }
  canvas.classList.add('touching');
  const hit = toy.pick(aim(e));
  if (hit) startPress(e.pointerId, hit); else turning.set(e.pointerId, [e.clientX, e.clientY]);
});
canvas.addEventListener('pointermove', e => {
  const t = turning.get(e.pointerId), p = presses.get(e.pointerId);
  if (t) { spin.vy = (e.clientX - t[0]) * .5; spin.vx = (e.clientY - t[1]) * .5; turning.set(e.pointerId, [e.clientX, e.clientY]); }
  if (!p) return;
  aim(e);
  if (toy.move) return toy.move(p, toy.pick(ray));
  plane.setFromNormalAndCoplanarPoint(cam.getWorldDirection(V()), p.start);
  const to = ray.ray.intersectPlane(plane, V());
  if (toy.slide) {
    const hit = toy.pick(ray);
    if (hit) {
      const step = hit.rest.clone().sub(p.at);
      p.moved += Math.min(step.length(), .4); p.sweep.add(step); p.at = hit.rest;
      p.dir = toLocal(ray.ray.direction.clone()).addScaledVector(hit.rest.clone().normalize(), -.8).normalize();
      p.start = hit.point; p.pull.set(0, 0, 0);
      return;
    }
  }
  if (to) { toLocal(to.sub(p.start)); const L = to.length(); p.pull.copy(to).multiplyScalar(1.5 / (1.5 + L) * (toy.stretch ?? (toy.slide ? .25 : 1))); }
});
const finish = e => { turning.delete(e.pointerId); endPress(e.pointerId); if (!presses.size && !turning.size) canvas.classList.remove('touching'); };
canvas.addEventListener('pointerup', finish);
canvas.addEventListener('pointercancel', finish);
canvas.addEventListener('contextmenu', e => e.preventDefault());

// 키보드로도 만질 수 있어요: 키캡은 아무 글자나, 나머지는 스페이스
const typed = new Map();
addEventListener('keydown', e => {
  if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || typed.has(e.code)) return;
  const space = e.code === 'Space';
  if (space && e.target.closest?.('button')) return;
  if (toy.keys && (space || /^(Key|Digit)/.test(e.code))) {
    sound.wake();
    const k = toy.keys[e.code.charCodeAt(e.code.length - 1) % 6];
    typed.set(e.code, { toy, k }); toy.hold(k);
  } else if (space && !toy.keys) {
    e.preventDefault(); sound.wake();
    ray.set(cam.position, V(rnd(-.4, .4), toy.y + rnd(-.1, .4), 0).sub(cam.position).normalize());
    const hit = toy.pick(ray);
    if (hit) { typed.set(e.code, { toy }); startPress('space', hit); }
  }
});
const keyUp = code => { const t = typed.get(code); if (!t) return; typed.delete(code); if (t.toy === toy) t.k ? toy.lift(t.k) : endPress('space'); };
addEventListener('keyup', e => keyUp(e.code));
addEventListener('blur', () => { [...typed.keys()].forEach(keyUp); [...presses.keys()].forEach(endPress); turning.clear(); });

/* ---------- 매 프레임 ---------- */
let last = performance.now(), clock = 0;
const turn = new THREE.Quaternion();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 1 / 24); last = now; clock += dt;
  if (!turning.size) { const f = Math.exp(-4 * dt); spin.vx *= f; spin.vy *= f; }
  if (toy.free) {
    group.quaternion.premultiply(turn.setFromEuler(new THREE.Euler(spin.vx * dt * 1.4, spin.vy * dt * 1.4, 0)));
  } else {
    spin.y += spin.vy * dt * 1.4; spin.x = clamp(spin.x + spin.vx * dt * 1.4, -toy.pitch * .5, toy.pitch);
    group.rotation.set((toy.base || 0) + spin.x, spin.y, 0);
  }
  if (turning.size) { spin.vx *= .7; spin.vy *= .7; }
  group.scale.y = calm || presses.size || toy.keys ? 1 : 1 + Math.sin(clock * 1.8) * .008;
  group.updateMatrixWorld();
  const max = toy.soft?.depth || 0;
  for (const p of presses.values()) p.depth += (max - p.depth) * (1 - Math.exp(-5 * dt));
  if (toy.soft) for (let i = 0; i < 2; i++) toy.soft.step(dt / 2, [...presses.values()], group);
  toy.update(dt);
  renderer.render(scene, cam);
  requestAnimationFrame(frame);
}
build(); resize();
new ResizeObserver(resize).observe(document.querySelector('footer'));
window.toyReady = true; $('fail').hidden = true;
requestAnimationFrame(frame);
