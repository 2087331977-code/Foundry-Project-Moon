import {ID,authority,tr} from './utils.mjs';
import {importAll} from './importer.mjs';
import {registerAutomations} from './automations/index.mjs';

class ImportMenu extends FormApplication {
  static get defaultOptions() { return foundry.utils.mergeObject(super.defaultOptions,{id:'pm5e-import',title:tr('import'),width:480,closeOnSubmit:true}); }
  getData() { return {hint:tr('importHint'),mode:game.settings.get(ID,'importMode')}; }
  async _updateObject(_event,formData) { await game.settings.set(ID,'importMode',formData.mode); await importAll(formData.mode); }
  async _renderInner() {
    const current=game.settings.get(ID,'importMode');
    return $(`<form class="pm5e-dialog"><p>${tr('importHint')}</p><label>${tr('importMode')}<select name="mode"><option value="world" ${current==='world'?'selected':''}>${tr('world')}</option><option value="compendium" ${current==='compendium'?'selected':''}>${tr('compendium')}</option></select></label><button type="submit"><i class="fas fa-file-import"></i> ${tr('import')}</button></form>`);
  }
}

Hooks.once('init',()=>{
  game.settings.register(ID,'importMode',{name:tr('importMode'),hint:tr('importHint'),scope:'world',config:true,type:String,choices:{world:tr('world'),compendium:tr('compendium')},default:'world'});
  game.settings.register(ID,'importedVersion',{name:'Imported version',scope:'world',config:false,type:String,default:''});
  game.settings.registerMenu(ID,'importMenu',{name:tr('import'),label:tr('import'),hint:tr('importHint'),icon:'fas fa-file-import',type:ImportMenu,restricted:true});
  game.pmHomebrew={importAll,openImporter:()=>new ImportMenu().render(true),version:'1.0.0'};
});
Hooks.once('ready',async()=>{
  registerAutomations();
  if(authority() && !game.settings.get(ID,'importedVersion')) {
    const answer=await Dialog.confirm({title:tr('title'),content:`<p>${tr('firstRun')}</p>`});
    if(answer) new ImportMenu().render(true);
  }
});
