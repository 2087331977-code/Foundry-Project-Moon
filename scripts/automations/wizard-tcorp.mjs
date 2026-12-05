import {on,has,flag,setFlag,source,targets,keyOf,feature,classLevel,mod,prof,initiative,distance,choice,chat,damage,effect,clearEffect,roll,once,roundId,turnId,authority} from '../utils.mjs';

const ID='pm-homebrew-5e';
function slot(actor){
  const spells=actor.system.spells??{};
  return Object.entries(spells).find(([k,v])=>/^spell[1-9]$/.test(k)&&Number(v.value)>0);
}
async function spendSlot(actor){const found=slot(actor);if(!found)return false;await actor.update({[`system.spells.${found[0]}.value`]:Number(found[1].value)-1});return true;}
async function beginLease(actor,combat){
  if(flag(actor,'leasePending'))return;
  const original=combat.combatants.find(c=>c.actor?.id===actor.id&&!c.getFlag(ID,'extraTurn'));
  if(!original)return;
  let strong=false;
  if(has(actor,'tcorp-collection')&&!flag(actor,'tcorpCollectionUsed'))strong=await choice('强力征收执行',[['yes','同时启用（每长休一次）'],['no','只租赁时间']])==='yes';
  if(strong)await setFlag(actor,'tcorpCollectionUsed',true);
  await setFlag(actor,'leasePending',true);
  await setFlag(actor,'leaseStrong',strong);
  const current=combat.combatant;
  const init=Number(current?.initiative??0)-.01;
  const extra=await combat.createEmbeddedDocuments('Combatant',[{actorId:actor.id,tokenId:original.tokenId,initiative:init,flags:{[ID]:{extraTurn:true}}}]);
  await setFlag(actor,'leaseCombatantId',extra[0]?.id);
  await chat(actor,'时间租赁：当前生物回合结束后插入额外回合；下次正常先攻轮到你时跳过并受 2d10 黯蚀伤害。');
}
export function registerTCorp(){
  on('dnd5e.preRollSkill',async(actor,skill,config)=>{
    if(actor&&has(actor,'tcorp-training')&&['inv','investigation'].includes(skill)&&config?.subject==='mechanical')config.advantage=true;
  },'21区·机械调查');
  game.pmHomebrew.automations.set('tcorp-collector',async(wizard,target,polarity='plus')=>{
    if(!authority()||!has(wizard,'tcorp-collector')||!target||distance(wizard,target)>60||!['plus','minus'].includes(polarity))return false;
    if(flag(wizard,'collectorReady')===false&&!await spendSlot(wizard))return false;
    await setFlag(target,'collectorPending',{wizardId:wizard.id,polarity});
    await setFlag(wizard,'collectorReady',false);
    return true;
  });
  const collect=(actor,ability,config)=>{
    if(!['dex','dexterity'].includes(ability)||!actor)return;
    const pending=flag(actor,'collectorPending');if(!pending)return;
    config.bonus=`${config.bonus??0} ${pending.polarity==='plus'?'+':'-'} 1d6`;
    queueMicrotask(()=>actor.unsetFlag(ID,'collectorPending'));
  };
  Hooks.on('dnd5e.preRollAbilitySave',collect);
  Hooks.on('dnd5e.preRollAbilityTest',collect);
  on('dnd5e.restCompleted',async(actor)=>{if(actor&&has(actor,'tcorp-collector'))await setFlag(actor,'collectorReady',true);},'21区·装置重置');
  on('midi-qol.RollComplete',async(w)=>{
    const actor=source(w);if(!actor||!has(actor,'tcorp-collector'))return;
    const key=keyOf(w.item);
    if(key==='tcorp-collector') {
      const candidates=[...game.actors.contents].filter(a=>a.getActiveTokens?.().length&&distance(actor,a)<=60);
      const targetId=await choice('时间收集装置·目标',candidates.map(a=>[a.id,a.name]));
      const polarity=await choice('时间收集装置·方向',[['plus','结果 +1d6'],['minus','结果 -1d6']]);
      const target=candidates.find(a=>a.id===targetId);
      if(target&&polarity)await game.pmHomebrew.automations.get('tcorp-collector')(actor,target,polarity);
    }
    if(key==='tcorp-lease')await beginLease(actor,game.combat);
    if(key==='tcorp-delay'){
      const seconds=await choice('时间延付',[['6','下一轮（约 6 秒）'],['60','一分钟后'],['3600','一小时后']]);
      if(seconds)await setFlag(actor,'delayArmed',{at:game.time.worldTime+Number(seconds)});
    }
  },'21区·能力');
  Hooks.on('midi-qol.preItemRoll',(w)=>{
    const actor=source(w),armed=actor&&flag(actor,'delayArmed');
    if(!armed||w.item?.type!=='spell'||flag(actor,'delayedSpell'))return;
    if(!game.user.isGM&&!actor.isOwner)return;
    const t=targets(w)[0];if(!t)return;
    queueMicrotask(async()=>{
      await actor.setFlag(ID,'delayedSpell',{itemId:w.item.id,targetUuid:t.document.uuid,at:armed.at});
      await actor.unsetFlag(ID,'delayArmed');
      await chat(actor,`时间延付：${w.item.name} 的效果将在指定时刻开始。`);
    });
    return false;
  });
  on('updateWorldTime',async()=>{
    for(const actor of game.actors.contents.filter(a=>has(a,'tcorp-delay'))) {
      const pending=flag(actor,'delayedSpell');if(!pending||Number(pending.at)>game.time.worldTime)continue;
      await setFlag(actor,'delayedSpell',null);
      const item=actor.items.get(pending.itemId);if(item&&globalThis.MidiQOL?.completeItemUse)await MidiQOL.completeItemUse(item,{configureDialog:false},{targetUuids:[pending.targetUuid]});
      else await chat(actor,`时间延付：现在结算 ${item?.name??'延付法术'}。`);
    }
  },'21区·延付结算');
  on('pm5e.turnStart',async(actor,combat)=>{
    if(!actor||!has(actor,'tcorp-lease'))return;
    const c=combat.combatant;
    if(c?.getFlag(ID,'extraTurn')) {
      await effect(actor,'时间租赁',[['system.attributes.movement.walk',flag(actor,'leaseStrong')?'20':'10',2],['flags.midi-qol.advantage.ability.check.dex','1',2],['flags.midi-qol.advantage.ability.save.dex','1',2]],{rounds:1});
      if(flag(actor,'leaseStrong'))await effect(actor,'强力征收执行',[['flags.midi-qol.advantage.concentration','1',2]],{rounds:1});
    } else if(flag(actor,'leasePending')) {
      await setFlag(actor,'leasePending',false);await clearEffect(actor,'时间租赁');await clearEffect(actor,'强力征收执行');
      await damage(actor,await roll('2d10'),'necrotic',actor);
      await combat.nextTurn();
    }
  },'21区·租赁回合');
  on('updateCombat',async(combat,changes)=>{
    if(!('turn' in changes))return;
    for(const c of combat.combatants.filter(x=>x.getFlag(ID,'extraTurn')&&x.id!==combat.combatant?.id)) {
      if(c.id===flag(c.actor,'leaseCombatantId')) {await c.delete();await setFlag(c.actor,'leaseCombatantId',null);}
    }
  },'21区·额外回合清理');
}
