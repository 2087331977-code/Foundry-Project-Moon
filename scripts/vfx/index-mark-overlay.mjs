import { ID } from '../utils.mjs';
import { DEFAULT_PRESCRIPT_MARK_IMAGE, computePrescriptMarkFrame, getPrescriptMarkConfig } from './index-mark-config.mjs';

const sprites = new Map();
const textures = new Map();
let overlayContainer, ticker, previewTokenId, liveOverrideConfig;

export function isTokenPrescriptTarget(token) {
  const status = 'pm5e-prescript-target';
  return Boolean((token?.document ?? token)?.getFlag?.(ID, 'prescriptTarget') || token?.actor?.statuses?.has?.(status) ||
    token?.actor?.effects?.some?.(entry => !entry.disabled && (entry.statuses?.has?.(status) || entry.flags?.[ID]?.prescriptTarget)));
}

function isTokenMarked(token) {
  return (previewTokenId != null && token.id === previewTokenId) || isTokenPrescriptTarget(token);
}

function texture(src) {
  if (!textures.has(src)) {
    const loader = globalThis.foundry?.canvas?.loadTexture ?? globalThis.loadTexture;
    textures.set(src, Promise.resolve().then(async () => {
      const raw = loader ? await loader(src) : globalThis.PIXI?.Texture?.from?.(src);
      if (!raw) throw Error(src);
      const Tex = globalThis.PIXI?.Texture;
      if (Tex && !(raw instanceof Tex)) {
        return typeof Tex.from === 'function' ? Tex.from(raw) : new Tex(raw);
      }
      return raw;
    }).catch(() => src === DEFAULT_PRESCRIPT_MARK_IMAGE ? null : texture(DEFAULT_PRESCRIPT_MARK_IMAGE)));
  }
  return textures.get(src);
}

function tickOverlay() {
  if (!overlayContainer) return;
  const cfg = liveOverrideConfig ?? getPrescriptMarkConfig();
  const frame = computePrescriptMarkFrame(cfg, (globalThis.performance?.now?.() ?? Date.now()) / 1000);
  const current = new Set();
  for (const token of globalThis.canvas?.tokens?.placeables ?? []) {
    if (!isTokenMarked(token) || token.destroyed) continue;
    current.add(token.id);
    let entry = sprites.get(token.id);
    if (!entry || entry.src !== cfg.imagePath) {
      entry?.sprite?.destroy();
      entry = {src: cfg.imagePath, sprite: null};
      sprites.set(token.id, entry);
      texture(entry.src).then(result => {
        if (!result || sprites.get(token.id) !== entry) return;
        const sprite = entry.sprite = new PIXI.Sprite(result);
        sprite.visible = false;
        sprite.anchor.set(0.5);
        overlayContainer.addChild(sprite);
      });
    }
    const sprite = entry.sprite;
    if (!sprite) continue;
    sprite.visible = Boolean(token.visible) && !(token.document?.hidden && !globalThis.game?.user?.isGM);
    if (!sprite.visible) continue;
    sprite.position.set(token.center?.x ?? token.x + (token.w ?? 100)/2, token.center?.y ?? token.y + (token.h ?? 100)/2);
    const size = Math.max(token.w || 100, token.h || 100);
    const width = sprite.texture?.width || sprite.texture?.baseTexture?.width || 128;
    const height = sprite.texture?.height || sprite.texture?.baseTexture?.height || 128;
    const scale = size * frame.scaleFactor / Math.max(1, width, height);
    sprite.scale.set(scale, scale);
    sprite.rotation = frame.angleRad;
    sprite.alpha = frame.alpha;
  }
  for (const [key, entry] of sprites) if (!current.has(key)) {
    entry.sprite?.destroy();
    sprites.delete(key);
  }
  if (!current.size && ticker) {
    ticker.remove(tickOverlay);
    ticker = null;
  }
}

export function refreshPrescriptMarkOverlay() {
  const layer = globalThis.canvas?.tokens;
  if (!layer?.addChild || !globalThis.PIXI?.Container || !globalThis.PIXI?.Sprite) return;
  if (!overlayContainer) {
    if (!layer.placeables?.some(isTokenMarked)) return;
    overlayContainer = new PIXI.Container();
    Object.assign(overlayContainer, {interactive: false, interactiveChildren: false, eventMode: 'none', zIndex: 950});
    layer.addChild(overlayContainer);
  }
  tickOverlay();
  if (sprites.size && !ticker) {
    ticker = canvas.app?.ticker;
    ticker?.add(tickOverlay);
  }
}

export function setPrescriptMarkLiveConfig(cfgOrNull) {
  liveOverrideConfig = cfgOrNull;
  if (!ticker) refreshPrescriptMarkOverlay();
}
export function setPrescriptPreviewTokenId(tokenIdOrNull) {
  previewTokenId = tokenIdOrNull;
  refreshPrescriptMarkOverlay();
}
export function teardownPrescriptMarkOverlay() {
  ticker?.remove(tickOverlay);
  sprites.clear();
  textures.clear();
  if (overlayContainer && !overlayContainer.destroyed) overlayContainer.destroy({children: true});
  overlayContainer = ticker = previewTokenId = null;
}
export function broadcastPrescriptMarkRefresh(extra = {}) {
  globalThis.game?.socket?.emit?.('module.' + ID, {type: 'indexPrescriptMark', ...extra});
  refreshPrescriptMarkOverlay();
}
export function registerPrescriptMarkOverlay() {
  for (const hook of ['canvasReady','refreshToken','updateToken','deleteToken','createActiveEffect','deleteActiveEffect','updateActiveEffect']) {
    globalThis.Hooks?.on(hook, refreshPrescriptMarkOverlay);
  }
  globalThis.Hooks?.on('canvasTearDown', teardownPrescriptMarkOverlay);
  refreshPrescriptMarkOverlay();
}
