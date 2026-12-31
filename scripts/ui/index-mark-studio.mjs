import { ID, tr } from '../utils.mjs';
import { DEFAULT_PRESCRIPT_MARK_IMAGE, PRESCRIPT_MARK_DEFAULTS, PRESCRIPT_MARK_LIMITS,
  sanitizePrescriptMarkConfig, getPrescriptMarkConfig, computePrescriptMarkFrame } from '../vfx/index-mark-config.mjs';
import { setPrescriptMarkLiveConfig, setPrescriptPreviewTokenId, refreshPrescriptMarkOverlay,
  broadcastPrescriptMarkRefresh } from '../vfx/index-mark-overlay.mjs';

const template = 'modules/' + ID + '/templates/index-mark-studio.hbs';
const api = globalThis.foundry?.applications?.api;
const BaseForm = globalThis.foundry?.appv1?.api?.FormApplication ?? globalThis.FormApplication ?? class {};
let instance, animation, preview;
export class PrescriptMarkStudioMenu extends BaseForm {
  render() { void openPrescriptMarkStudio(); return this; }
}
function context() {
  const config = getPrescriptMarkConfig();
  const units = {opacity:'%',scale:'%',rotationSpeed:'°/s',breathSpeed:'Hz',breathDepth:'%'};
  const fields = Object.entries(PRESCRIPT_MARK_LIMITS).map(([key,limits]) => ({
    key, ...limits, value:config[key], unit:units[key], label:tr('markSetting'+key[0].toUpperCase()+key.slice(1))
  }));
  return {config, fields, gm:game.user.isGM};
}
function cleanup() {
  cancelAnimationFrame(animation);
  instance = preview = null;
  setPrescriptMarkLiveConfig(null);
  setPrescriptPreviewTokenId(null);
  refreshPrescriptMarkOverlay();
}
function bind(root) {
  cancelAnimationFrame(animation);
  const image = root.querySelector('.pm5e-mark-studio-img');
  const field = name => root.querySelector('[name="'+name+'"]');
  let config = getPrescriptMarkConfig();
  const readConfig = () => config;
  function update(raw) {
    config = sanitizePrescriptMarkConfig(raw);
    if (image.getAttribute('src') !== config.imagePath) image.src = config.imagePath;
    for (const key of Object.keys(PRESCRIPT_MARK_LIMITS)) {
      field(key).value = config[key];
      root.querySelector('[data-value="'+key+'"]').textContent = config[key];
    }
  }
  image.onerror = () => {
    if (image.getAttribute('src') !== DEFAULT_PRESCRIPT_MARK_IMAGE) image.src = DEFAULT_PRESCRIPT_MARK_IMAGE;
  };
  function draw(now) {
    const frame = computePrescriptMarkFrame(readConfig(),now/1000);
    image.style.opacity = frame.alpha;
    image.style.transform = 'translate(-50%, -50%) scale('+frame.scaleFactor+') rotate('+frame.angleRad+'rad)';
    setPrescriptMarkLiveConfig(readConfig());
    animation = requestAnimationFrame(draw);
  }
  animation = requestAnimationFrame(draw);
  root.addEventListener('input',event => {
    const input = event.target;
    if (game.user.isGM && Object.hasOwn(config,input.name)) update({...config,[input.name]:input.value});
  });
  function changeImage(path) {
    field('imagePath').value = path;
    update({...config,imagePath:path});
  }
  root.addEventListener('click',async event => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    const selected = globalThis.canvas?.tokens?.controlled?.[0] ?? [...(game.user.targets ?? [])][0];
    if (!selected && (action === 'mark-selected' || (action === 'preview-selected' && preview == null))) {
      return globalThis.ui?.notifications?.warn?.('请先在画布上选中或瞄准一个角色 Token。');
    }
    if (action === 'preview-selected') {
      preview = preview === selected?.id ? null : selected?.id ?? null;
      return setPrescriptPreviewTokenId(preview);
    }
    if (!game.user.isGM) return;
    switch (action) {
      case 'roll-target': return game.pmHomebrew.issueRandomPrescriptTarget?.({force:true});
      case 'mark-selected': return game.pmHomebrew.setPrescriptTargetToken?.(selected);
      case 'clear-targets': return game.pmHomebrew.clearPrescriptTargets?.();
      case 'clear-image': return changeImage(DEFAULT_PRESCRIPT_MARK_IMAGE);
      case 'pick-image': {
        const Picker = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
        return new Picker({type:'image',current:config.imagePath,callback:changeImage}).render(true);
      }
      case 'save': case 'reset': {
        const cfg = action === 'reset' ? {...PRESCRIPT_MARK_DEFAULTS} : sanitizePrescriptMarkConfig(readConfig());
        await game.settings.set(ID,'prescriptMarkConfig',cfg);
        field('imagePath').value = cfg.imagePath;
        update(cfg);
        broadcastPrescriptMarkRefresh({config:cfg});
        globalThis.ui?.notifications?.info?.(tr(action === 'reset' ? 'bodStudioReset' : 'bodStudioSaved'));
      }
    }
  });
}
const Studio = api?.HandlebarsApplicationMixin && api?.ApplicationV2 ? class extends api.HandlebarsApplicationMixin(api.ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id:'pm5e-mark-studio',
    window:{title:'PM5E.markStudioTitle', icon:'fas fa-compass', resizable:true},
    position:{width:550,height:'auto'}
  };
  static PARTS = {main:{template}};
  async _prepareContext() { return context(); }
  _onRender(...args) { super._onRender(...args); bind(this.element.querySelector('.pm5e-mark-studio')); }
  _onClose(...args) { cleanup(); super._onClose(...args); }
} : null;

export async function openPrescriptMarkStudio() {
  if (instance) { instance.bringToFront?.(); return instance; }
  if (Studio) {
    instance = new Studio();
    try { await instance.render({force:true}); }
    catch (error) { cleanup(); throw error; }
  } else {
    const render = foundry.applications?.handlebars?.renderTemplate ?? globalThis.renderTemplate;
    instance = new Dialog({title:tr('markStudioTitle'),content:await render(template,context()),buttons:{},
      render:html => bind(html[0] ?? html),close:cleanup},{width:550});
    instance.render(true);
  }
  return instance;
}
