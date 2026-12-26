// 모든 소리는 sounds 폴더의 실제 녹음이에요. (출처: README.md)
// 녹음마다 소리가 또렷한 구간을 [시작(초), 길이(초), 원래 크기]로 골라 두고(맨 끝 숫자는 부드럽게 시작하는 시간), 만질 때마다 무작위로 하나를 틀어요.
const K = {
  mochiDown: ['dough', [[18.9, .34, .06], [12.34, .34, .085], [11.2, .34, .055], [13.44, .34, .06], [14.44, .34, .07]], .03],
  mochiUp: ['dough', [[10.84, .3, .06], [14.8, .3, .06], [11.86, .3, .1]], .05],
  crack: ['chocolate', [[10.558, .3, .71], [2.521, .3, .68], [11.022, .3, .64], [9.55, .3, .7], [5.839, .3, .3], [16.569, .3, .25], [19.408, .3, .52], [18.141, .3, .67]]],
  crackSoft: ['shellcrush', [[2.746, .3, .87], [15.781, .3, .58], [1.608, .3, .68], [17.707, .3, .79], [16.674, .3, .55], [18.749, .3, .3]]],
  crunch: ['eggshell', [[.276, .17, .27], [10.228, .17, .25], [6.14, .17, .21], [3.992, .17, .18], [8.744, .17, .17], [13.144, .17, .17], [22.456, .17, .16], [21.488, .17, .14], [21.652, .17, .12], [4.212, .17, .09]]],
  slime: ['slime', [[19.92, .42, .24], [24.15, .42, .19], [3.93, .42, .17], [25.86, .42, .1], [16.41, .42, .1], [13.44, .42, .1], [3.48, .42, .13], [12.48, .42, .13], [2.91, .42, .13], [4.38, .42, .13], [15.75, .42, .12]]],
  slimeSoft: ['jelly', [[4.17, .42, .19], [3.66, .42, .26], [8.7, .42, .17], [13.92, .42, .26], [4.59, .42, .3], [3.21, .42, .22], [12, .42, .17], [5.97, .42, .19]]],
  blueDown: ['key-blue', [[4.068, .14, 1], [9.96, .14, .99], [16.656, .14, .92], [9.476, .14, .98], [10.176, .136, 1.06], [3.172, .132, 1.09], [5.972, .124, 1], [1.26, .12, 1.05]]],
  blueUp: ['key-blue', [[8.702, .09, 1], [5.222, .09, .9], [15.054, .08, .85], [6.166, .09, .8], [15.906, .068, .8]]],
  brownDown: ['key-brown', [[27.852, .14, .14], [25.516, .14, .09], [17.22, .14, .11], [3.2, .14, .12], [15.076, .14, .084], [27.568, .14, .105], [24.18, .132, .085]]],
  brownUp: ['key-brown', [[2.502, .09, .09], [11.206, .09, .09], [27.362, .076, .09], [17.73, .09, .09], [22.726, .09, .09]]],
  redDown: ['key-red', [[24.712, .14, .13], [24.068, .14, .15], [11.064, .14, .2], [1.752, .14, .17], [20.312, .136, .15], [1.32, .136, .15], [3.784, .132, .25]]],
  redUp: ['key-red', [[14.454, .09, .15], [17.702, .09, .15], [7.442, .09, .15], [4.154, .09, .15], [4.386, .09, .15]]],
  blackDown: ['key-black', [[4.512, .14, .18], [8.6, .14, .19], [14.308, .14, .16], [2.46, .14, .16], [23.336, .14, .17], [3.788, .14, .14], [10.94, .14, .3], [13.708, .14, .34]]],
  blackUp: ['key-black', [[3.258, .09, .16], [20.55, .09, .16], [3.134, .09, .16], [3.954, .09, .16], [4.19, .09, .16]]]
};
const NEED = {
  mochi: ['dough'], wax: ['chocolate', 'shellcrush', 'dough'],
  keys: ['key-blue', 'key-brown', 'key-red', 'key-black'], slime: ['slime', 'jelly', 'eggshell']
};

export const state = { effects: true };
const loading = {}, ready = {}, lastPick = {};
let ac, out, rainGain, rainOn = false;

const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
function get(name) {
  return loading[name] ||= fetch(`sounds/${name}.mp3`)
    .then(r => { if (!r.ok) throw new Error(`${name} ${r.status}`); return r.arrayBuffer(); })
    // 화면을 처음 누르기 전에도 미리 풀어 둘 수 있게 별도 도구로 읽어요
    .then(b => new Promise((ok, no) => new Offline(1, 1, 44100).decodeAudioData(b, ok, no)))
    .then(a => ready[name] = a)
    .catch(e => { delete loading[name]; console.warn('소리를 불러오지 못했어요', e); });
}
export const load = toy => NEED[toy].forEach(get);

export function wake() {
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    out = ac.createDynamicsCompressor();
    out.connect(ac.destination);
  }
  if (ac.state !== 'running') ac.resume();
}

export function play(name, { vol = 1, rate = 1 } = {}) {
  const [file, cuts, soft = .003] = K[name], buf = ready[file];
  if (!ac || !state.effects || !buf) return;
  let i = Math.floor(Math.random() * cuts.length);
  if (i === lastPick[name]) i = (i + 1) % cuts.length; // 같은 소리가 연달아 나오지 않게
  lastPick[name] = i;
  const [at, len, peak] = cuts[i], t = ac.currentTime, s = ac.createBufferSource(), g = ac.createGain();
  const loud = Math.min(8, .6 / peak) * vol;
  s.buffer = buf; s.playbackRate.value = rate;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(loud, t + soft);
  g.gain.setValueAtTime(loud, t + len * .6);
  g.gain.linearRampToValueAtTime(0, t + len);
  s.connect(g).connect(out);
  s.start(t, at, len * rate + .02);
}

export async function rain(on) {
  rainOn = on; wake();
  if (!ac) return;
  if (!rainGain) {
    const a = await get('rain');
    if (!a) return;
    if (!rainGain) {
      // 끝부분을 처음에 겹쳐서 이어지는 자리가 안 들리게 해요
      const f = a.sampleRate * 2, n = a.length - f, b = ac.createBuffer(a.numberOfChannels, n, a.sampleRate);
      for (let c = 0; c < a.numberOfChannels; c++) {
        const x = a.getChannelData(c), y = b.getChannelData(c);
        for (let i = 0; i < n; i++) y[i] = i < f ? x[i] * Math.sqrt(i / f) + x[n + i] * Math.sqrt(1 - i / f) : x[i];
      }
      const s = ac.createBufferSource();
      rainGain = ac.createGain(); rainGain.gain.value = 0;
      s.buffer = b; s.loop = true;
      s.connect(rainGain).connect(ac.destination); s.start();
    }
  }
  rainGain.gain.setTargetAtTime(rainOn ? .8 : 0, ac.currentTime, .5);
}
