export const DEFAULT_COIN_HEADS_SFX = 'modules/pm-homebrew-5e/assets/sfx/coin-heads.ogg';
export const DEFAULT_COIN_TAILS_SFX = 'modules/pm-homebrew-5e/assets/sfx/coin-tails.ogg';

let audioCtx = null;
const activeTimers = new Set();
const activeNodes = new Set();
let generation = 0;

function release(node) {
  try { node.stop?.()?.catch?.(() => {}); } catch {}
  try { node.disconnect?.(); } catch {}
}

export function stopBoundaryOfDeathSfx() {
  generation++;
  for (const timer of activeTimers) globalThis.clearTimeout(timer);
  activeTimers.clear();
  for (const node of activeNodes) release(node);
  activeNodes.clear();
}

export function playBoundaryOfDeathSfx(rollValue, timeline, rawCfg = {}) {
  stopBoundaryOfDeathSfx();
  if (!rawCfg?.sfxEnabled || Number(rawCfg?.sfxVolume ?? 0) <= 0) return;
  const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  const helper = globalThis.foundry?.audio?.AudioHelper;
  const tossSrc = rawCfg.customCoinTossSfx?.trim();
  const landSrc = rawCfg.customCoinLandSfx?.trim();
  const landLitSrc = rawCfg.customCoinLandLitSfx?.trim();
  const slashSrc = rawCfg.customSlashSfx?.trim();
  const canPlayAudio = Boolean(helper?.play);
  if (!Context && !canPlayAudio) return;
  const resolveCoinLandSrc = bit => bit
    ? (landLitSrc || landSrc || DEFAULT_COIN_HEADS_SFX)
    : (landSrc || DEFAULT_COIN_TAILS_SFX);
  const session = generation;
  const n = Number(rollValue) - 1;
  const bits = [n >> 1, n & 1];
  const cut = Number(rollValue) === 4;
  const vol = Math.max(0, Math.min(1, Number(rawCfg.sfxVolume)));
  const { coin1At, coin2At, pauseMs, slashStart, impactAt } = timeline;
  try {
    if (Context) audioCtx ??= new Context();
    if (audioCtx?.state === 'suspended') audioCtx.resume().catch(() => {});
  } catch {}
  const ctx = audioCtx;
  function at(ms, cue) {
    const timer = globalThis.setTimeout(() => {
      activeTimers.delete(timer);
      if (generation !== session) return;
      try { cue()?.catch?.(() => {}); } catch {}
    }, ms);
    activeTimers.add(timer);
  }

  // With a Q value the frequency sweep drives a bandpass over white noise.
  function voice(from, to, seconds, level, q = 0, rise = 0.005) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const source = q ? ctx.createBufferSource() : ctx.createOscillator();
    const gain = ctx.createGain();
    let filter;
    if (q) {
      const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      source.buffer = buffer;
      filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = q;
      source.connect(filter);
    }
    const output = filter ?? source;
    output.frequency.setValueAtTime(from, t);
    output.frequency.exponentialRampToValueAtTime(to, t + seconds);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level * vol, t + rise);
    gain.gain.exponentialRampToValueAtTime(0.00001, t + seconds);
    output.connect(gain);
    gain.connect(ctx.destination);
    activeNodes.add(source);
    source.onended = () => {
      activeNodes.delete(source);
      try { source.disconnect(); filter?.disconnect(); gain.disconnect(); } catch {}
    };
    source.start(t);
    source.stop(t + seconds);
  }
  function chime(notes, length = 0.42) {
    notes.forEach((hz, i) => voice(hz, hz, length, 0.14 / (i + 1)));
  }
  async function playCustomOrFallback(src, fallback) {
    if (src && helper?.play) {
      try {
        const sound = await helper.play({ src, volume: vol, autoplay: true, loop: false }, false);
        if (generation !== session) {
          release(sound);
          return true;
        }
        if (sound) {
          activeNodes.add(sound);
          return true;
        }
      } catch {}
    }
    if (generation !== session) return true;
    fallback?.();
    return false;
  }
  at(0, () => playCustomOrFallback(tossSrc, () => {
    voice(1100, 240, 0.48, 0.46, 0.8, 0.08);
    voice(78, 42, 0.44, 0.18);
  }));
  at(coin1At, () => {
    const src1 = resolveCoinLandSrc(bits[0]);
    return playCustomOrFallback(src1, () =>
      bits[0] ? chime([1180, 1770, 2950], Math.min(0.42, (coin2At - coin1At) / 1000))
        : voice(310, 165, 0.19, 0.24));
  });
  at(coin2At, () => {
    const src2 = resolveCoinLandSrc(bits[1]);
    if (!cut) {
      return playCustomOrFallback(src2, () =>
        bits[1] ? chime([1320, 1980]) : voice(270, 140, 0.2, 0.24));
    }
    const duration = (pauseMs - Math.min(40, Math.floor(pauseMs * 0.12))) / 1000;
    if (pauseMs >= 100) {
      voice(58, 94, duration, 0.27, 0, duration * 0.93);
      voice(1800, 3400, duration, 0.16, 5, duration * 0.9);
    }
    return playCustomOrFallback(src2, () =>
      chime([1568, 2350, 4700], pauseMs >= 100 ? Math.min(0.56, duration) : 0.16));
  });
  if (!cut) {
    at(coin2At + 140, () => voice(1350, 310, 0.32, 0.32, 1, 0.06));
    return;
  }
  function impact() {
    voice(115, 32, 0.52, 0.52);
    voice(6200, 980, 0.12, 0.76, 0.7);
    chime([880, 440], 0.6);
  }
  let procedural = false;
  let impactDue = false;
  at(slashStart, () => playCustomOrFallback(slashSrc, () => {
    procedural = true;
    voice(4800, 650, 0.26, 0.85, 1.2, 0.04);
    voice(2400, 720, 0.23, 0.14);
    if (impactDue) impact();
  }));
  at(impactAt, () => {
    impactDue = true;
    if (procedural) impact();
  });
}
