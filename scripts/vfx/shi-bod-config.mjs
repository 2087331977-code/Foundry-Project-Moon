import { ID } from '../utils.mjs';

export const BOD_VFX_DEFAULTS = Object.freeze({
  coin1LockMs: 650,
  coin2LockMs: 1050,
  slashPauseMs: 820,
  slashDurationMs: 320,
  splitDistancePx: 28,
  holdAfterMs: 1150,
  slashAngleDeg: -30,
  stageScale: 100,
  iconScale: 100,
  coinScale: 100,
  slashThickness: 3,
  sfxEnabled: true,
  sfxVolume: 0.75,
  customCoinTossSfx: '',
  customCoinLandSfx: '',
  customCoinLandLitSfx: '',
  customSlashSfx: '',
});

export const BOD_VFX_LIMITS = {
  coin1LockMs: { min: 200, max: 1500, step: 50 },
  coin2LockMs: { min: 400, max: 2200, step: 50 },
  slashPauseMs: { min: 0, max: 2500, step: 50 },
  slashDurationMs: { min: 120, max: 1000, step: 20 },
  splitDistancePx: { min: 8, max: 80, step: 2 },
  holdAfterMs: { min: 400, max: 2500, step: 50 },
  slashAngleDeg: { min: -90, max: 90, step: 1 },
  stageScale: { min: 40, max: 200, step: 5 },
  iconScale: { min: 40, max: 180, step: 5 },
  coinScale: { min: 50, max: 180, step: 5 },
  slashThickness: { min: 1, max: 16, step: 1 },
  sfxVolume: { min: 0, max: 1, step: 0.05 },
};
export const BOD_SFX_KEYS = ['customCoinTossSfx', 'customCoinLandSfx', 'customCoinLandLitSfx', 'customSlashSfx'];
export const BOD_WORLD_KEYS = ['coin1LockMs', 'coin2LockMs', 'slashPauseMs', 'slashDurationMs',
  'splitDistancePx', 'holdAfterMs', 'slashAngleDeg', 'stageScale', 'iconScale', 'coinScale',
  'slashThickness', ...BOD_SFX_KEYS];
export const BOD_CLIENT_KEYS = ['sfxEnabled', 'sfxVolume'];

export function sanitizeBodConfig(raw = {}) {
  const cfg = { ...BOD_VFX_DEFAULTS, ...raw };
  for (const [key, { min, max }] of Object.entries(BOD_VFX_LIMITS)) {
    const n = Number(cfg[key]);
    cfg[key] = Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : BOD_VFX_DEFAULTS[key];
  }
  cfg.sfxEnabled = Boolean(cfg.sfxEnabled);
  for (const key of BOD_SFX_KEYS) cfg[key] = String(cfg[key] ?? '').trim();
  cfg.coin2LockMs = Math.max(cfg.coin2LockMs, Math.min(BOD_VFX_LIMITS.coin2LockMs.max, cfg.coin1LockMs + 180));
  return cfg;
}

export function extractBodWorldConfig(raw = {}) {
  const cfg = sanitizeBodConfig(raw);
  return Object.fromEntries(BOD_WORLD_KEYS.map(key => [key, cfg[key]]));
}

export function getBodConfig(overrides = {}) {
  function setting(key, fallback) {
    try { return globalThis.game?.settings?.get(ID, key) ?? fallback; }
    catch { return fallback; }
  }
  return sanitizeBodConfig({
    ...setting('bodVfxConfig', {}),
    sfxEnabled: setting('bodSfxEnabled', BOD_VFX_DEFAULTS.sfxEnabled),
    sfxVolume: setting('bodSfxVolume', BOD_VFX_DEFAULTS.sfxVolume),
    ...overrides,
  });
}

export function computeBodGeometry(rawCfg = {}) {
  const cfg = sanitizeBodConfig(rawCfg);
  const angleDeg = cfg.slashAngleDeg;
  const rad = angleDeg * Math.PI / 180;
  const dx = Math.cos(rad), dy = Math.sin(rad);
  const nx = Math.sin(rad), ny = -Math.cos(rad);
  const square = [[0, 0], [100, 0], [100, 100], [0, 100]];
  const signedDist = point => (point[0] - 50) * nx + (point[1] - 50) * ny;
  const fmt = value => `${+value.toFixed(2)}%`;
  function clipHalfPlane(poly, sign) {
    const vertices = [];
    let previous = poly.at(-1);
    for (const current of poly) {
      const from = sign * signedDist(previous), to = sign * signedDist(current);
      if ((from >= -1e-9) !== (to >= -1e-9)) {
        const ratio = from / (from - to);
        vertices.push(previous.map((value, axis) => value + ratio * (current[axis] - value)));
      }
      if (to >= -1e-9) vertices.push(current);
      previous = current;
    }
    const points = vertices.map(point => point.map(fmt).join(' '));
    return 'polygon(' + [...new Set(points)].join(', ') + ')';
  }
  return {
    angleDeg,
    coin1X: +(50 - 32 * dx).toFixed(4), coin1Y: +(50 - 32 * dy).toFixed(4),
    coin2X: +(50 + 32 * dx).toFixed(4), coin2Y: +(50 + 32 * dy).toFixed(4),
    clipTop: clipHalfPlane(square, 1), clipBottom: clipHalfPlane(square, -1),
    splitX: Math.round(cfg.splitDistancePx * (nx * 0.96 - dx * 0.26)),
    splitY: Math.round(cfg.splitDistancePx * (ny * 0.96 - dy * 0.26)),
    iconScale: cfg.iconScale / 100, coinScale: cfg.coinScale / 100, slashPx: cfg.slashThickness,
  };
}

export function computeBodCoinAnim(lockAt) {
  const lock = Math.max(1, Number(lockAt) || BOD_VFX_DEFAULTS.coin1LockMs);
  const preLockMs = Math.min(lock, 633);
  return {
    delayMs: Math.max(0, Math.round(lock - preLockMs)),
    durationMs: Math.max(1, Math.round(preLockMs * 23 / 19)),
  };
}

export function computeBodTimeline(rollValue, rawCfg = {}, reduced = false) {
  const cfg = sanitizeBodConfig(rawCfg);
  const cut = Number(rollValue) === 4;
  const limit = (ms, cap) => reduced ? Math.min(ms, cap) : ms;
  const coin1At = limit(cfg.coin1LockMs, 350);
  const coin2At = limit(cfg.coin2LockMs, 600);
  const pauseMs = cut ? limit(cfg.slashPauseMs, 320) : 0;
  const slashStart = coin2At + pauseMs;
  const slashMs = cut ? limit(cfg.slashDurationMs, 220) : 0;
  const impactAt = slashStart + Math.round(slashMs * 0.42);
  const totalDuration = slashStart + slashMs + cfg.holdAfterMs;
  return { cut, coin1At, coin2At, pauseMs, slashStart, slashMs, impactAt, totalDuration };
}
