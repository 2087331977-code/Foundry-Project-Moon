export const SHI_ICON_PATH = 'modules/pm-homebrew-5e/assets/actors/shi/shi-icon.webp';

export function bodBinaryBits(rollValue) {
  const n = Number(rollValue) - 1;
  if (!Number.isInteger(n) || n < 0 || n > 3) throw new RangeError('Expected 1d4');
  return [n >> 1, n & 1];
}

let dismiss;
export function playBoundaryOfDeathVfx(rollValue, opts = {}) {
  if (typeof document === 'undefined' || !document.body) return Promise.resolve();
  const bits = bodBinaryBits(rollValue);
  const cut = Number(rollValue) === 4;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const duration = reduced ? (cut ? 1400 : 1100) : (cut ? 2800 : 2050);
  dismiss?.();
  const overlay = document.createElement('div');
  overlay.id = 'pm5e-bod-overlay';
  overlay.className = 'pm5e-bod-overlay' + (cut ? ' pm5e-bod-cut' : '');
  overlay.setAttribute('role', 'status');
  overlay.style.setProperty('--pm-bod-duration', duration + 'ms');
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
      const coin = add(half, 'coin pm5e-bod-' + (i ? 'low' : 'high'));
      add(coin, bit ? 'lit' : 'unlit', 'span').textContent = bit;
    });
  }
  if (cut) {
    const blade = add(stage, 'blade');
    add(blade, 'seam');
    add(blade, 'slash');
    for (let i = 0; i < 12; i++) {
      const spark = add(blade, 'spark');
      spark.style.left = (22 + i * 5) + '%';
      spark.style.setProperty('--drift', (i % 2 ? 1 : -1) * (18 + i % 5 * 9) + 'px');
    }
  }
  add(overlay, 'caption').textContent = bits.join('') + ' · ' +
    (opts.resultLabel || (cut ? '斩断生死' : '界限未破'));
  document.body.append(overlay);
  return new Promise(resolve => {
    const finish = () => {
      window.clearTimeout(timer);
      overlay.remove();
      if (dismiss === finish) dismiss = undefined;
      resolve();
    };
    const timer = window.setTimeout(finish, duration);
    dismiss = finish;
  });
}

export async function broadcastBoundaryOfDeathVfx(rollValue, opts = {}) {
  const roll = Number(rollValue);
  const bits = bodBinaryBits(roll).join('');
  try {
    globalThis.game?.socket?.emit?.('module.pm-homebrew-5e', {
      type: 'shiBodVfx', roll, bits, actorName: opts.actorName ?? '', resultLabel: opts.resultLabel ?? ''
    });
  } catch (err) {
    console.warn('[pm-homebrew-5e] shiBodVfx', err);
  }
  return playBoundaryOfDeathVfx(roll, opts);
}
