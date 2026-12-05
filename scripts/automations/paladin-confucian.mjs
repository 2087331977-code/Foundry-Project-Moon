import {on,has,flag,setFlag,source,targets,keyOf,feature,mod,prof,dc,save,roll,damage,hp,choice,chat,effect,clearEffect,allies,enemies,initiative,augmentRoll,extraDamage,once,turnId,classLevel,promptAttack,distance,uses,spend} from '../utils.mjs';

const WANG={ren:'望-仁',yi:'望-义',li:'望-礼',zhi:'望-智',xin:'望-信'};
const CREATURES={ren:['fiend','aberration','undead','celestial'],li:['humanoid','giant','dragon','monstrosity','beast']};
function types(actor){ const t=actor?.system?.details?.type;return [t?.value,t?.subtype].filter(Boolean).map(x=>String(x).toLowerCase()); }
async function channel(actor){
  const item=actor.items.find(i=>/Channel Divinity|引导神力/i.test(i.name));
  if(!item){await chat(actor,'未找到角色的引导神力资源；GM 请核对并手动消耗。');return true;}
  return spend(item,1);
}
async function finalAttack(actor){
  const DC=Number(actor.system.attributes.spelldc??dc(actor,'cha'));
  const origin=actor.getActiveTokens?.()[0];
  for(const t of [...(origin?[origin]:[]),...allies(actor,120),...enemies(actor,120)]) {
    const amount=await roll('12d8'); const saved=await save(t.actor,'dex',DC);
    await damage(t.actor,saved?Math.floor(amount/2):amount,'piercing',actor);
  }
  await chat(actor,'污血泣泪-终：120 尺内所有其他生物已进行敏捷豁免，魔法穿刺伤害 12d8（成功减半）。');
}
export function registerPaladin(){
  game.pmHomebrew.automations.set('paladin-ego-final',finalAttack);
  game.pmHomebrew.automations.set('paladin-ego-zero',async(actor)=>{
    if(!actor||!has(actor,'paladin-ego'))return;
    const available=actor.items.filter(i=>i.type==='class').reduce((n,i)=>n+Math.max(0,Number(i.system.levels??0)-Number(i.system.hitDiceUsed??0)),0);
    const count=await choice('污血泣泪·生命骰',Array.from({length:Math.min(available,20)+1},(_,n)=>[String(n),`消耗 ${n} 枚生命骰`]));
    for(let n=0;n<Number(count??0);n++)if(typeof actor.rollHitDie==='function')await actor.rollHitDie();
    await clearEffect(actor,'污血泣泪');
    await finalAttack(actor);
  });
  on('midi-qol.RollComplete',async(w)=>{
    const actor=source(w);if(!actor||!has(actor,'paladin-wang'))return;
    const key=keyOf(w.item);
    if(key==='paladin-wang') {
      const pick=await choice('望-儒家',Object.entries(WANG));if(!pick)return;
      if(!await channel(actor))return;
      const current={...(flag(actor,'wang')??{})}; current[pick]=game.time.worldTime+60;await setFlag(actor,'wang',current);
      await chat(actor,`${WANG[pick]}：持续 1 分钟，可与不同类型的「望」叠加。`);return;
    }
    if(key==='paladin-xin') {
      if(!await channel(actor))return;
      await setFlag(actor,'xinUntil',game.time.worldTime+60);
      await effect(actor,'心-儒家',[['system.attributes.ac.bonus','1',2]],{seconds:60});return;
    }
    if(key==='paladin-ego') {
      if(flag(actor,'paladinEgoUsed'))return;
      await setFlag(actor,'egoActive',true);await setFlag(actor,'egoEnd',game.time.worldTime+60);await setFlag(actor,'paladinEgoUsed',true);
      await effect(actor,'污血泣泪',[['system.bonuses.mwak.attack','2',2],['system.bonuses.rwak.attack','2',2],['system.bonuses.msak.attack','2',2],['system.bonuses.rsak.attack','2',2]],{seconds:60});return;
    }
    if(key==='paladin-ego-final') {await setFlag(actor,'egoActive',false);await clearEffect(actor,'污血泣泪');await finalAttack(actor);return;}
    if(!w.item || !targets(w).length)return;
    const activeWang=Object.entries(flag(actor,'wang')??{}).filter(([,expiry])=>expiry>game.time.worldTime).map(([id])=>id);
    if(activeWang.includes('zhi') && w.hitTargets?.size===0 && w.item.type==='weapon') {
      const part=w.item.system?.damage?.parts?.[0]?.[0];
      if(part) {
        const base=await new Roll(part,actor.getRollData?.()??{}).evaluate({async:true});
        await damage(targets(w)[0].actor,Math.floor(base.total/2),w.item.system?.damage?.parts?.[0]?.[1]??'slashing',actor);
        await chat(actor,'望-智：未命中仍造成本次攻击一半伤害。');
      }
    }
    for(const t of targets(w)) {
      if(activeWang.includes('ren')&&types(t.actor).some(x=>CREATURES.ren.includes(x)))await extraDamage(w,t,'1d8','radiant','望-仁');
      if(activeWang.includes('li')&&types(t.actor).some(x=>CREATURES.li.includes(x)))await extraDamage(w,t,'1d8','radiant','望-礼');
      if(activeWang.includes('xin')&&/smite|至圣斩/i.test(w.item?.name??''))await extraDamage(w,t,'1d8','radiant','望-信');
      if(flag(actor,'egoActive')) {
        const type=await choice('污血泣泪伤害类型',[['radiant','光耀'],['necrotic','黯蚀']]);
        if(type)await extraDamage(w,t,'2d8',type,'污血泣泪');
      }
    }
    if(keyOf(w.item)==='paladin-respond'||(w.item.type==='weapon' && w.item.system?.actionType==='mwak' && has(actor,'paladin-respond'))) {
      if(!await once(actor,'respond',turnId()))return;
      const candidates=allies(actor,30).slice(0,Math.max(0,mod(actor,'cha')));
      for(const t of candidates) if(await choice('回应于我',[['yes',`${t.name} 使用反应攻击`],['no','跳过']])==='yes') {
        await effect(t.actor,'黑兽之主反应攻击',[['system.bonuses.mwak.attack',String(Math.max(1,mod(actor,'cha'))),2],['system.bonuses.mwak.damage',String(Math.max(1,mod(actor,'cha'))),2]],{rounds:1});
        await promptAttack(t.actor,targets(w)[0],'回应于我');
      }
    }
  },'儒家·能力');
  on('midi-qol.AttackRollComplete',async(w)=>{
    const actor=source(w);if(!actor||!has(actor,'paladin-wang'))return;
    const activeWang=flag(actor,'wang')??{};
    if(activeWang.yi>game.time.worldTime)await augmentRoll(w,'attack',String(Math.max(2,mod(actor,'cha'))));
  },'儒家·望义');
  on('midi-qol.preTargetDamageApplication',async(token,item)=>{
    const actor=token?.actor;if(!actor||!has(actor,'paladin-xin'))return;
    if(Number(flag(actor,'xinUntil')??0)<=game.time.worldTime)return;
    if(item?.hpDamage!==undefined)item.hpDamage=Math.floor(Number(item.hpDamage)/2);
  },'儒家·心');
  Hooks.on('dnd5e.preRollAbilitySave',(actor,ability,config)=>{
    if(!actor)return;
    const paladin=game.actors.contents.find(a=>has(a,'paladin-aura') && (a.id===actor.id||allies(a,classLevel(a,'paladin')>=18?30:10).some(t=>t.actor?.id===actor.id)));
    if(paladin)config.bonus=`${config.bonus??0} + 1`;
    if(['wis','dex'].includes(ability)&&Number(flag(actor,'xinUntil')??0)>game.time.worldTime)config.bonus=`${config.bonus??0} + 2`;
  });
  Hooks.on('dnd5e.preRollAbilityTest',(actor,ability,config)=>{
    if(actor && ability==='cha' && Number(flag(actor,'xinUntil')??0)>game.time.worldTime)config.bonus=`${config.bonus??0} + 2`;
  });
  on('pm5e.turnStart',async(actor)=>{
    if(!actor||!has(actor,'paladin-ego')||!flag(actor,'egoActive'))return;
    if(game.time.worldTime>=Number(flag(actor,'egoEnd')??0)) {await setFlag(actor,'egoActive',false);await clearEffect(actor,'污血泣泪');return;}
    await damage(actor,await roll('2d8'),'necrotic',actor);
  },'儒家·污血回合');
}
