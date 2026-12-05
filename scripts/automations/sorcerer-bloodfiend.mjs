import {on,has,flag,setFlag,source,targets,keyOf,feature,classLevel,prof,mod,bloodied,distance,enemies,choice,chat,damage,extraDamage,effect,clearEffect,roll,hp,tempHp,once,roundId,augmentRoll,authority} from '../utils.mjs';

const ID='pm-homebrew-5e';
function points(actor){return Number(actor.system.resources?.primary?.value??0);}
async function spendPoints(actor,n){if(points(actor)<n)return false;await actor.update({'system.resources.primary.value':points(actor)-n});return true;}
async function syncArmor(actor){
  if(!has(actor,'hardblood-armor'))return;
  const armored=actor.items.some(i=>i.type==='equipment'&&i.system?.equipped&&i.system?.type?.value?.includes?.('armor'));
  if(armored)await clearEffect(actor,'硬血护甲·无甲防御');
  else if(!actor.effects.some(e=>e.name==='硬血护甲·无甲防御'))await effect(actor,'硬血护甲·无甲防御',[['system.attributes.ac.calc','custom',5],['system.attributes.ac.formula','10 + @abilities.dex.mod + @abilities.cha.mod',5]]);
}
export function registerBloodfiend(){
  queueMicrotask(async()=>{for(const actor of game.actors.contents.filter(a=>has(a,'hardblood-armor')))await syncArmor(actor);});
  on('updateActor',async(actor)=>{if(actor&&has(actor,'hardblood-armor'))await syncArmor(actor);},'硬血护甲');
  on('updateItem',async(item)=>{if(item.actor&&has(item.actor,'hardblood-armor'))await syncArmor(item.actor);},'硬血装备');
  on('dnd5e.restCompleted',async(actor,data)=>{
    if(!actor||!has(actor,'bloodfiend'))return;
    const long=!!(data?.longRest||data?.type==='long'||data?.restType==='long');
    if(long){await setFlag(actor,'feastBlocked',!flag(actor,'bloodFed'));await setFlag(actor,'bloodFed',false);}
  },'血魔·渴血');
  Hooks.on('dnd5e.preRollAbilitySave',(actor,_ability,config)=>{if(actor&&has(actor,'bloodfiend')&&flag(actor,'immersedInWater'))config.disadvantage=true;});
  Hooks.on('dnd5e.preRollAbilityTest',(actor,_ability,config)=>{if(actor&&has(actor,'bloodfiend')&&flag(actor,'immersedInWater'))config.disadvantage=true;});
  on('midi-qol.preAttackRoll',async(w)=>{
    const actor=source(w);if(!actor||!has(actor,'blood-ultimate'))return;
    if(keyOf(w.item)==='blood-ultimate' && !flag(actor,'ultimateUsed')) {
      const target=targets(w)[0];if(target?.actor && bloodied(target.actor))w.advantage=true;
      w.pmUltimate=true;w.pmUltimateBloodied=!!target?.actor&&bloodied(target.actor);
    }
  },'硬血奥义·追踪');
  on('midi-qol.AttackRollComplete',async(w)=>{
    const actor=source(w);if(!actor||!has(actor,'hardblood-weapon'))return;
    if(w.pmUltimate)w.isCritical=true;
    const key=keyOf(w.item);
    if(key==='hardblood-template')await augmentRoll(w,'attack',String(classLevel(actor,'sorcerer')>=18?3:classLevel(actor,'sorcerer')>=14?2:classLevel(actor,'sorcerer')>=6?1:0));
  },'硬血武器·命中');
  on('midi-qol.DamageRollComplete',async(w)=>{
    const actor=source(w);if(!actor||!has(actor,'hardblood-weapon'))return;
    if(keyOf(w.item)==='hardblood-template')await augmentRoll(w,'damage',String(classLevel(actor,'sorcerer')>=18?3:classLevel(actor,'sorcerer')>=14?2:classLevel(actor,'sorcerer')>=6?1:0));
  },'硬血武器·伤害');
  on('midi-qol.RollComplete',async(w)=>{
    const actor=source(w);if(!actor||!has(actor,'bloodfiend'))return;
    const key=keyOf(w.item);
    if(key==='hardblood-armor-plus') {
      if(!await spendPoints(actor,2))return;
      await tempHp(actor,classLevel(actor,'sorcerer'));
      await effect(actor,'硬血护甲强化',[['system.traits.dr.value','bludgeoning,piercing,slashing',2]],{rounds:1});return;
    }
    if(key==='hardblood-weapon') {
      const template=game.items.find(i=>keyOf(i)==='hardblood-template')??(await game.packs.get('world.pm-homebrew-5e')?.getDocuments())?.find(i=>keyOf(i)==='hardblood-template');
      if(template&&!actor.items.some(i=>keyOf(i)==='hardblood-template')) {
        const candidates=actor.items.filter(i=>i.type==='weapon' && (i.system?.type?.value?.startsWith?.('martial')||i.system?.weaponType?.startsWith?.('martial')));
        const id=await choice('选择硬血武器原型',candidates.map(i=>[i.id,i.name]));
        const original=candidates.find(i=>i.id===id);
        const data=template.toObject();delete data._id;
        if(original) {
          data.name=`硬血武器·${original.name}`;
          data.system.damage=foundry.utils.deepClone(original.system.damage);
          data.system.properties=foundry.utils.deepClone(original.system.properties);
          data.system.type=foundry.utils.deepClone(original.system.type);
        }
        data.system.ability='cha';
        await actor.createEmbeddedDocuments('Item',[data]);
      }
      return;
    }
    if(['hardblood-crush','hardblood-wound'].includes(key)) {
      const cost=key==='hardblood-crush'?2:1;if(!await spendPoints(actor,cost))return;
      const weapon=actor.items.find(i=>keyOf(i)==='hardblood-template'),target=targets(w)[0];
      if(weapon&&target&&globalThis.MidiQOL?.completeItemUse)for(let n=0;n<(key==='hardblood-crush'?2:1);n++)await MidiQOL.completeItemUse(weapon,{configureDialog:false},{targetUuids:[target.document.uuid]});
      else await chat(actor,`${w.item.name}：请使用硬血武器进行 ${key==='hardblood-crush'?2:1} 次攻击。`);
      return;
    }
    if(w.pmUltimate) {
      await setFlag(actor,'ultimateUsed',true);
      if(w.pmUltimateBloodied)for(const t of targets(w))await extraDamage(w,t,'4d8','necrotic','硬血奥义·血喜');
      await hp(actor,Number(w.damageRoll?.total??0));
      return;
    }
    if(/吸血啃咬|Vampiric Bite/i.test(w.item?.name??'')&&targets(w).some(t=>!['construct','undead'].includes(t.actor.system.details?.type?.value)))await setFlag(actor,'bloodFed',true);
    if(!has(actor,'blood-feast'))return;
  },'血魔·能力');
  on('midi-qol.RollComplete',async(w)=>{
    const victim=targets(w)[0]?.actor;if(!victim||!bloodied(victim))return;
    const cr=Number(victim.system.details?.cr??0);if(cr<.25)return;
    for(const actor of game.actors.contents.filter(a=>has(a,'blood-feast')&&distance(a,victim)<=60&&a.getActiveTokens?.()[0]?.document.disposition!==victim.getActiveTokens?.()[0]?.document.disposition)) {
      if(!await once(actor,'bloodFeast',roundId()))continue;
      const max=Number(actor.system.resources?.primary?.max??points(actor));
      await actor.update({'system.resources.primary.value':Math.min(max,points(actor)+1)});
      if(!flag(actor,'feastBlocked'))await hp(actor,await roll('1d6')+mod(actor,'con'));
    }
  },'血宴');
}
