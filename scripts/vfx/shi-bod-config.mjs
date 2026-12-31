import { ID } from '../utils.mjs';

export const BOD_VFX_DEFAULTS = Object.freeze({
  coin1LockMs: 650,
  coin2LockMs: 1050,
  slashPauseMs: 820,
  slashDurationMs: 320,
  splitDistancePx: 28,
  holdAfterMs: 1150,
  stageScale: 100,
  sfxEnabled: true,
  sfxVolume: 0.75,
  customSlashSfx: '',
});

export const BOD_VFX_LIMITS = {
  coin1LockMs: { min: 200, max: 1500, step: 50 },
  coin2LockMs: { min: 400, max: 2200, step: 50 },
  slashPauseMs: { min: 0, max: 2500, step: 50 },
  slashDurationMs: { min: 120, max: 1000, step: 20 },
  splitDistancePx: { min: 8, max: 80, step: 2 },
  holdAfterMs: { min: 400, max: 2500, step: 50 },
  stageScale: { min: 50, max: 150, step: 5 },
  sfxVolume: { min: 0, max: 1, step: 0.05 },
};
export const BOD_WORLD_KEYS = ['coin1LockMs', 'coin2LockMs', 'slashPauseMs', 'slashDurationMs',
  'splitDistancePx', 'holdAfterMs', 'stageScale', 'customSlashSfx'];
export const BOD_CLIENT_KEYS = ['sfxEnabled', 'sfxVolume'];

export function sanitizeBodConfig(raw = {}) {
  const cfg = { ...BOD_VFX_DEFAULTS, ...raw };
  for (const [key, { min, max }] of Object.entries(BOD_VFX_LIMITS)) {
    const n = Number(cfg[key]);
    cfg[key] = Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : BOD_VFX_DEFAULTS[key];
  }
  cfg.sfxEnabled = Boolean(cfg.sfxEnabled);
  cfg.customSlashSfx = String(cfg.customSlashSfx ?? '').trim();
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
