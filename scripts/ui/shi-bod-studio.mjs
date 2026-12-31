import { ID, tr } from '../utils.mjs';
import {
  BOD_VFX_DEFAULTS, BOD_VFX_LIMITS, BOD_WORLD_KEYS, BOD_SFX_KEYS, getBodConfig, extractBodWorldConfig, sanitizeBodConfig,
} from '../vfx/shi-bod-config.mjs';
import { playBoundaryOfDeathVfx, broadcastBoundaryOfDeathVfx, stopBoundaryOfDeathVfx } from '../vfx/shi-bod-vfx.mjs';

const api = foundry.applications?.api;
const BaseForm = foundry.appv1?.api?.FormApplication ?? globalThis.FormApplication;
export class BodStudioMenu extends BaseForm {
  render() { openBodStudio(); return this; }
}

const template = 'modules/pm-homebrew-5e/templates/shi-bod-studio.hbs';
let instance;

function context() {
  const config = getBodConfig();
  const audioFields = BOD_SFX_KEYS.map(key => ({
    key, label: tr('bodSetting' + key[0].toUpperCase() + key.slice(1)), value: config[key],
  }));
  const labels = {};
  for (const key of ['Title', 'Subtitle', 'Cut', 'Random', 'Stop', 'Broadcast', 'World', 'ReadOnly',
    'Pick', 'Clear', 'Client', 'Save', 'Defaults', 'Custom', 'Enabled', 'Volume']) {
    labels[key] = tr('bodStudio' + key);
  }
  const sliders = BOD_WORLD_KEYS.filter(key => BOD_VFX_LIMITS[key]).map(key => ({
    key, label: tr('bodSetting' + key[0].toUpperCase() + key.slice(1)),
    ...BOD_VFX_LIMITS[key], value: config[key], pause: key === 'slashPauseMs',
    unit: key.endsWith('Deg') ? '°' : key.endsWith('Ms') ? 'ms' : (key.endsWith('Px') || key === 'slashThickness') ? 'px' : '%',
  }));
  const { sfxEnabled, sfxVolume, customSlashSfx } = config;
  return { isGM: game.user.isGM, config, limits: BOD_VFX_LIMITS, sliders, labels, audioFields,
    sfxEnabled, sfxVolume, customSlashSfx, percent: Math.round(sfxVolume * 100) };
}

function readControls(root) {
  const values = getBodConfig();
  for (const field of root.querySelectorAll('[data-setting]:enabled')) {
    values[field.dataset.setting] = field.type === 'checkbox' ? field.checked : field.dataset.original ?? field.value;
  }
  return sanitizeBodConfig(values);
}

function bind(root, readConfig, refresh) {
  for (const field of root.querySelectorAll('input[type=range]')) {
    const key = field.dataset.setting;
    const badge = root.querySelector('[data-value-for="' + key + '"]');
    // Preserve off-grid settings (e.g. 820 ms) until this slider is touched.
    field.addEventListener('input', () => {
      delete field.dataset.original;
      badge.textContent = key === 'sfxVolume' ? Math.round(field.value * 100) : field.value;
    });
  }
  const preview = roll => {
    const broadcast = game.user.isGM && root.querySelector('[data-broadcast]')?.checked;
    const play = broadcast ? broadcastBoundaryOfDeathVfx : playBoundaryOfDeathVfx;
    return play(roll, { config: readConfig() });
  };
  async function persist(reset) {
    if (reset) stopBoundaryOfDeathVfx();
    const cfg = reset ? BOD_VFX_DEFAULTS : readConfig();
    if (game.user.isGM) await game.settings.set(ID, 'bodVfxConfig', extractBodWorldConfig(cfg));
    await game.settings.set(ID, 'bodSfxEnabled', cfg.sfxEnabled);
    await game.settings.set(ID, 'bodSfxVolume', cfg.sfxVolume);
    ui.notifications.info(tr(reset ? 'bodStudioReset' : 'bodStudioSaved'));
    await refresh();
  }
  const actions = {
    'preview-random': () => preview(Math.floor(Math.random() * 4) + 1),
    stop: stopBoundaryOfDeathVfx,
    save: () => persist(false),
    reset: () => persist(true),
    'clear-sfx': (button) => {
      if (!game.user.isGM) return;
      const field = root.querySelector('[data-setting="' + button.dataset.target + '"]');
      if (field) field.value = '';
    },
    'pick-sfx': (button) => {
      const target = button.dataset.target;
      const field = root.querySelector('[data-setting="' + target + '"]');
      if (!game.user.isGM || !field) return;
      const Picker = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
      new Picker({ type: 'audio', current: field.value, callback: path => { field.value = path; } }).render(true);
    },
  };
  for (const button of root.querySelectorAll('.pm5e-bod-studio button')) {
    button.addEventListener('click', async () => {
      try {
        if (button.dataset.previewRoll) await preview(Number(button.dataset.previewRoll));
        else await actions[button.dataset.action]?.(button);
      } catch (err) {
        console.error('[pm-homebrew-5e] BodStudio', err);
        ui.notifications.error(tr('error', { name: tr('bodStudioTitle') }));
      }
    });
  }
}

const ShiBodStudioApp = api?.HandlebarsApplicationMixin && api?.ApplicationV2
  ? class ShiBodStudioApp extends api.HandlebarsApplicationMixin(api.ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: 'pm5e-bod-studio', tag: 'div',
      window: { title: 'PM5E.bodStudioTitle', icon: 'fas fa-sliders', resizable: true },
      position: { width: 580, height: 'auto' },
    };
    static PARTS = { main: { template } };
    async _prepareContext() { return context(); }
    readFormConfig() { return readControls(this.element); }
    _onRender(...args) {
      super._onRender(...args);
      bind(this.element, () => this.readFormConfig(), () => this.render({ force: true }));
    }
    _onClose(...args) {
      stopBoundaryOfDeathVfx();
      instance = null;
      super._onClose(...args);
    }
  } : null;

export async function openBodStudio() {
  if (instance) {
    instance.bringToFront?.();
    return instance;
  }
  if (ShiBodStudioApp) {
    instance = new ShiBodStudioApp();
    try { await instance.render({ force: true }); }
    catch (err) { instance = null; throw err; }
  } else {
    const render = foundry.applications?.handlebars?.renderTemplate ?? globalThis.renderTemplate;
    const content = await render(template, context());
    instance = new Dialog({
      title: tr('bodStudioTitle'), content, buttons: {},
      render: html => {
        const root = html[0] ?? html;
        bind(root, () => readControls(root), async () => {
          await instance.close();
          return openBodStudio();
        });
      },
      close: () => { instance = null; stopBoundaryOfDeathVfx(); },
    }, { width: 580 });
    instance.render(true);
  }
  return instance;
}
