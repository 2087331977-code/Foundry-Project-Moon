import { ID, authority, tr } from './utils.mjs';
import { PRESCRIPT_MARK_DEFAULTS } from './vfx/index-mark-config.mjs';
import { refreshPrescriptMarkOverlay } from './vfx/index-mark-overlay.mjs';
import { PrescriptMarkStudioMenu, openPrescriptMarkStudio } from './ui/index-mark-studio.mjs';
import { issueRandomPrescriptTarget, setPrescriptTargetToken, clearPrescriptTargets } from './automations/npc-index.mjs';
import { BOD_VFX_DEFAULTS, extractBodWorldConfig } from './vfx/shi-bod-config.mjs';
import { stopBoundaryOfDeathVfx } from './vfx/shi-bod-vfx.mjs';
import { BodStudioMenu, openBodStudio } from './ui/shi-bod-studio.mjs';
import {importAll} from './importer.mjs';
import {registerAutomations} from './automations/index.mjs';

async function openImportDialog() {
  const current=game.settings.get(ID,'importMode');
  const content=`<form class="pm5e-dialog"><p>${tr('importHint')}</p><label>${tr('importMode')}<select name="mode"><option value="world" ${current==='world'?'selected':''}>${tr('world')}</option><option value="compendium" ${current==='compendium'?'selected':''}>${tr('compendium')}</option></select></label></form>`;
  const DialogV2=foundry.applications?.api?.DialogV2;
  if(DialogV2?.wait) {
    return DialogV2.wait({
      window:{title:tr('import')},
      content,
      buttons:[{
        action:'import',
        label:tr('import'),
        icon:'fas fa-file-import',
        default:true,
        callback:async(_event,button)=>{
          const mode=button.form?.elements?.mode?.value ?? current;
          await game.settings.set(ID,'importMode',mode);
          await importAll(mode);
        }
      },{action:'cancel',label:tr('cancel')}],
      rejectClose:false
    });
  }
  return new Dialog({
    title:tr('import'),
    content,
    buttons:{
      import:{
        icon:'<i class="fas fa-file-import"></i>',
        label:tr('import'),
        callback:async(html)=>{
          const mode=html.find('[name="mode"]').val() ?? current;
          await game.settings.set(ID,'importMode',mode);
          await importAll(mode);
        }
      },
      cancel:{label:tr('cancel')}
    },
    default:'import'
  }).render(true);
}

const BaseForm=foundry.appv1?.api?.FormApplication ?? globalThis.FormApplication;
class ImportMenu extends BaseForm {
  render() { openImportDialog(); return this; }
}

Hooks.once('init',()=>{
  game.settings.register(ID,'importMode',{name:tr('importMode'),hint:tr('importHint'),scope:'world',config:true,type:String,choices:{world:tr('world'),compendium:tr('compendium')},default:'world'});
  game.settings.register(ID,'importedVersion',{name:'Imported version',scope:'world',config:false,type:String,default:''});
  game.settings.registerMenu(ID,'importMenu',{name:tr('import'),label:tr('import'),hint:tr('importHint'),icon:'fas fa-file-import',type:ImportMenu,restricted:true});
  game.settings.register(ID, 'bodVfxConfig', {
    scope: 'world', config: false, type: Object, default: extractBodWorldConfig(BOD_VFX_DEFAULTS),
  });
  game.settings.register(ID, 'bodSfxEnabled', {
    scope: 'client', config: false, type: Boolean, default: BOD_VFX_DEFAULTS.sfxEnabled,
  });
  game.settings.register(ID, 'bodSfxVolume', {
    scope: 'client', config: false, type: Number, default: BOD_VFX_DEFAULTS.sfxVolume,
  });
  game.settings.registerMenu(ID, 'bodStudioMenu', {
    name: tr('bodStudioName'), label: tr('bodStudioLabel'), hint: tr('bodStudioHint'),
    icon: 'fas fa-sliders', type: BodStudioMenu, restricted: false,
  });
  game.settings.register(ID, 'prescriptMarkConfig', {
    scope:'world', config:false, type:Object, default:PRESCRIPT_MARK_DEFAULTS, onChange:refreshPrescriptMarkOverlay
  });
  game.settings.registerMenu(ID, 'prescriptMarkStudioMenu', {
    name:tr('markStudioName'), label:tr('markStudioLabel'), hint:tr('markStudioHint'),
    icon:'fas fa-compass', type:PrescriptMarkStudioMenu, restricted:false
  });
  game.pmHomebrew = {
    openPrescriptMarkStudio, issueRandomPrescriptTarget, setPrescriptTargetToken, clearPrescriptTargets,
    importAll, openImporter: openImportDialog, version: '1.3.1', openBodStudio, stopBoundaryOfDeathVfx,
    rollBoundaryOfDeath: (...args) => game.pmHomebrew.automations?.get('shi-bod-roll')?.(...args),
    playBoundaryOfDeathVfx: (...args) => game.pmHomebrew.automations?.get('shi-bod-vfx')?.(...args)
  };
});
Hooks.once('ready',async()=>{
  registerAutomations();
  if(authority() && !game.settings.get(ID,'importedVersion')) {
    const DialogV2=foundry.applications?.api?.DialogV2;
    const answer=DialogV2?.confirm
      ? await DialogV2.confirm({window:{title:tr('title')},content:`<p>${tr('firstRun')}</p>`,rejectClose:false})
      : await Dialog.confirm({title:tr('title'),content:`<p>${tr('firstRun')}</p>`});
    if(answer) await openImportDialog();
  }
});
