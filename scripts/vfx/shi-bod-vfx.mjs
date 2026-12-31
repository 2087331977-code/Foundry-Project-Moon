import { getBodConfig, extractBodWorldConfig, computeBodCoinAnim, computeBodTimeline, computeBodGeometry } from './shi-bod-config.mjs';
import { playBoundaryOfDeathSfx, stopBoundaryOfDeathSfx } from './shi-bod-sfx.mjs';

export const SHI_ICON_PATH = 'modules/pm-homebrew-5e/assets/actors/shi/shi-icon.webp';
export const COIN_HEADS_SHEET_PATH = 'modules/pm-homebrew-5e/assets/vfx/coin-heads-sheet.webp';
export const COIN_TAILS_SHEET_PATH = 'modules/pm-homebrew-5e/assets/vfx/coin-tails-sheet.webp';

let preloaded = false;
function preloadBodImages() {
  if (preloaded || typeof globalThis.Image !== 'function') return;
  preloaded = true;
  for (const src of [SHI_ICON_PATH, COIN_HEADS_SHEET_PATH, COIN_TAILS_SHEET_PATH]) {
    const img = new globalThis.Image();
    img.src = src;
  }
}

export function bodBinaryBits(rollValue) {
  const n = Number(rollValue) - 1;
  if (!Number.isInteger(n) || n < 0 || n > 3) throw new RangeError('Expected 1d4');
  return [n >> 1, n & 1];
}

let dismiss;
export function stopBoundaryOfDeathVfx() {
  dismiss?.();
}

export function playBoundaryOfDeathVfx(rollValue, opts = {}) {
  const bits = bodBinaryBits(rollValue);
  if (typeof document === 'undefined' || !document.body) return Promise.resolve();
  preloadBodImages();
  const cfg = getBodConfig(opts.config ?? {});
  const reduced = Boolean(globalThis.window?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const geo = computeBodGeometry(cfg);
  const timeline = computeBodTimeline(rollValue, cfg, reduced);
  const { cut } = timeline;
  const coin1Anim = computeBodCoinAnim(timeline.coin1At);
  const coin2Anim = computeBodCoinAnim(timeline.coin2At);
  dismiss?.();
  const overlay = document.createElement('div');
  overlay.id = 'pm5e-bod-overlay';
  overlay.className = 'pm5e-bod-overlay' + (cut ? ' pm5e-bod-cut' : '');
  overlay.setAttribute('role', 'status');
  const vars = {
    duration: timeline.totalDuration + 'ms',
    'coin1-ms': timeline.coin1At + 'ms',
    'coin2-ms': timeline.coin2At + 'ms',
    'coin1-delay-ms': coin1Anim.delayMs + 'ms',
    'coin1-anim-ms': coin1Anim.durationMs + 'ms',
    'coin2-delay-ms': coin2Anim.delayMs + 'ms',
    'coin2-anim-ms': coin2Anim.durationMs + 'ms',
    'pause-ms': timeline.pauseMs + 'ms',
    'slash-start-ms': timeline.slashStart + 'ms',
    'slash-ms': timeline.slashMs + 'ms',
    'impact-ms': timeline.impactAt + 'ms',
    scale: String(cfg.stageScale / 100),
    angle: geo.angleDeg + 'deg',
    'coin1-x': geo.coin1X + '%', 'coin1-y': geo.coin1Y + '%',
    'coin2-x': geo.coin2X + '%', 'coin2-y': geo.coin2Y + '%',
    'clip-top': geo.clipTop, 'clip-bottom': geo.clipBottom,
    'icon-scale': String(geo.iconScale), 'coin-scale': String(geo.coinScale),
    'slash-px': geo.slashPx + 'px',
    'split-x': geo.splitX + 'px',
    'split-y': geo.splitY + 'px',
  };
  for (const [key, value] of Object.entries(vars)) overlay.style.setProperty('--pm-bod-' + key, value);
  function add(parent, name, tag = 'div') {
    const el = document.createElement(tag);
    el.className = 'pm5e-bod-' + name;
    parent.append(el);
    return el;
  }
  const stage = add(overlay, 'stage');
  stage.setAttribute('aria-hidden', 'true');
  for (const side of ['top', 'bottom']) {
    const half = add(stage, 'half pm5e-bod-half--' + side);
    add(half, 'icon', 'img').src = SHI_ICON_PATH;
    bits.forEach((bit, i) => {
      const coin = add(half, 'coin pm5e-bod-' + (i ? 'low' : 'high')
        + ' pm5e-bod-coin--' + (bit ? 'heads' : 'tails'));
      add(coin, bit ? 'lit' : 'unlit', 'span').textContent = bit;
    });
  }
  if (cut) {
    add(overlay, 'tension');
    add(overlay, 'flash');
    add(overlay, 'tension-caption').textContent = '11';
    const blade = add(stage, 'blade');
    add(blade, 'seam');
    add(blade, 'slash');
    for (let i = 0; i < 16; i++) {
      const spark = add(blade, 'spark');
      spark.style.left = (12 + i * 5) + '%';
      spark.style.setProperty('--drift', (i % 2 ? 1 : -1) * (18 + i % 5 * 9) + 'px');
    }
  }
  add(overlay, 'caption').textContent = opts.resultLabel || bits.join('') + ' · ' + (cut ? '斩断生死' : '界限未破');
  document.body.append(overlay);
  playBoundaryOfDeathSfx(rollValue, timeline, cfg);
  return new Promise(resolve => {
    const finish = () => {
      globalThis.clearTimeout(timer);
      stopBoundaryOfDeathSfx();
      overlay.remove();
      if (dismiss === finish) dismiss = undefined;
      resolve();
    };
    const timer = globalThis.setTimeout(finish, timeline.totalDuration);
    dismiss = finish;
  });
}

export async function broadcastBoundaryOfDeathVfx(rollValue, opts = {}) {
  const roll = Number(rollValue);
  const bits = bodBinaryBits(roll).join('');
  try {
    globalThis.game?.socket?.emit?.('module.pm-homebrew-5e', {
      type: 'shiBodVfx', roll, bits, actorName: opts.actorName ?? '', resultLabel: opts.resultLabel ?? '',
      config: extractBodWorldConfig(getBodConfig(opts.config ?? {}))
    });
  } catch (err) {
    console.warn('[pm-homebrew-5e] shiBodVfx', err);
  }
  return playBoundaryOfDeathVfx(roll, opts);
}
