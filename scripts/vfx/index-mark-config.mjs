import { ID } from '../utils.mjs';

export const DEFAULT_PRESCRIPT_MARK_IMAGE = 'modules/pm-homebrew-5e/assets/vfx/prescript-mark.webp';
export const INDEX_ICON_PATH = 'modules/pm-homebrew-5e/assets/actors/index/index-icon.webp';
export const UNLOCK_STAGE_ICONS = Object.freeze({
  1: 'modules/pm-homebrew-5e/assets/icons/index-unlock-1.webp', 2: 'modules/pm-homebrew-5e/assets/icons/index-unlock-2.webp', 3: 'modules/pm-homebrew-5e/assets/icons/index-unlock-3.webp'
});
export const PRESCRIPT_MARK_DEFAULTS = Object.freeze({
  imagePath: DEFAULT_PRESCRIPT_MARK_IMAGE, opacity: 88, scale: 115,
  rotationSpeed: 24, breathSpeed: 0.6, breathDepth: 10
});
export const PRESCRIPT_MARK_KEYS = Object.freeze(Object.keys(PRESCRIPT_MARK_DEFAULTS));
export const PRESCRIPT_MARK_LIMITS = Object.freeze({
  opacity: { min: 10, max: 100, step: 5 }, scale: { min: 40, max: 250, step: 5 },
  rotationSpeed: { min: -180, max: 180, step: 5 },
  breathSpeed: { min: 0, max: 3, step: 0.1 }, breathDepth: { min: 0, max: 35, step: 1 }
});

export function sanitizePrescriptMarkConfig(raw = {}) {
  const imagePath = typeof raw?.imagePath === 'string' && raw.imagePath.trim();
  const result = { imagePath: imagePath || DEFAULT_PRESCRIPT_MARK_IMAGE };
  for (const [key, {min, max}] of Object.entries(PRESCRIPT_MARK_LIMITS)) {
    const value = Number(raw?.[key] ?? PRESCRIPT_MARK_DEFAULTS[key]);
    result[key] = Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : PRESCRIPT_MARK_DEFAULTS[key];
  }
  result.breathSpeed = Math.round(result.breathSpeed * 100) / 100;
  return result;
}

export function getPrescriptMarkConfig(overrides = {}) {
  return sanitizePrescriptMarkConfig({...globalThis.game?.settings?.get?.(ID, 'prescriptMarkConfig'), ...overrides});
}

export function computePrescriptMarkFrame(rawCfg = {}, timeSec = 0) {
  const cfg = sanitizePrescriptMarkConfig(rawCfg);
  const time = Number(timeSec) || 0;
  const angleRad = time * cfg.rotationSpeed * Math.PI / 180;
  const amp = cfg.breathSpeed > 0 ? cfg.breathDepth / 100 : 0;
  const wave = Math.sin(time * cfg.breathSpeed * Math.PI * 2);
  const scaleFactor = cfg.scale / 100 * (1 + amp * wave);
  const alpha = Math.min(1, Math.max(0, cfg.opacity / 100 * (1 - amp * 0.5 * (1 - wave))));
  return { alpha, scaleFactor, angleRad };
}
