import {on,has,flag,setFlag,feature,keyOf,source,targets,rage,bloodied,classLevel,mod,prof,roll,hp,damage,chat,choice,once,augmentRoll,extraDamage,authority,clearEffect,effect} from '../utils.mjs';

export function registerYou() {
  on('midi-qol.RollComplete',async(w)=>{
    const actor=source(w); if(!actor||!has(actor,'you-bloodflame'))return;
    if(/rage|狂暴/i.test(w.item?.name??'')) {
      const eligible=actor.items.some(i=>i.type==='weapon' && !i.system?.properties?.has?.('two') && !i.system?.properties?.includes?.('two'));
      if(eligible && await choice('血炎刀',[['yes','点燃非双手武器'],['no','不点燃']])==='yes') {
        await setFlag(actor,'bloodflame',true);
        await effect(actor,'血炎刀火焰抗性',[['system.traits.dr.value','fire',2]],{rounds:10});
      }
      return;
    }
    if(keyOf(w.item)==='you-dance' && flag(actor,'bloodflame') && !flag(actor,'youDanceUsed')) {
      await setFlag(actor,'youDanceUsed',true);
      const lost=Math.max(0,Number(actor.system.attributes.hp.max)-Number(actor.system.attributes.hp.value));
      const stacks=Math.min(prof(actor),Math.floor(lost/20));
      await setFlag(actor,'danceStacks',stacks);
      const weapons=actor.items.filter(i=>i.type==='weapon' && !i.system?.properties?.has?.('two'));
      const chosen=weapons[0], target=targets(w)[0];
      if(chosen && target && globalThis.MidiQOL?.completeItemUse) {
        for(let i=0;i<4;i++) await MidiQOL.completeItemUse(chosen,{configureDialog:false},{targetUuids:[target.document.uuid]});
      } else await chat(actor,`血天下鸡舞乱刀：最多四次近战攻击，每次命中 +${stacks}，额外 ${stacks}d8 火焰伤害。`);
      await setFlag(actor,'danceStacks',0);
      if(bloodied(actor)) await hp(actor,await roll('2d12')+mod(actor,'con'));
      return;
    }
    if(!w.item || !targets(w).length)return;
    const crit=!!w.isCritical; const killed=targets(w).some(t=>Number(t.actor.system.attributes.hp.value)<=0);
    if((crit||killed) && await once(actor,`cockfight:${w.id}`,w.id??Math.random().toString())) {
      await hp(actor,await roll(classLevel(actor,'barbarian')>=10?'2d8':'1d8')+mod(actor,'con'));
    }
  },'酉·完成');
  on('midi-qol.preDamageRoll',async(w)=>{
    const actor=source(w); if(!actor||!flag(actor,'bloodflame')||!rage(actor)||!targets(w).length)return;
    if(w.item?.type!=='weapon' || w.item.system?.actionType==='rwak')return;
    const dice=classLevel(actor,'barbarian')>=10?'2d8':'1d8';
    for(const target of targets(w)) await extraDamage(w,target,dice,'fire','血炎刀');
    const stacks=Number(flag(actor,'danceStacks')??0);
    if(stacks) for(const target of targets(w)) await extraDamage(w,target,`${stacks}d8`,'fire','血天下鸡舞乱刀');
  },'酉·血炎刀');
  on('midi-qol.AttackRollComplete',async(w)=>{
    const actor=source(w); if(!actor||!has(actor,'you-cockfight')||!bloodied(actor))return;
    const level=classLevel(actor,'barbarian'); const bonus=level>=10?3:level>=6?2:1;
    await augmentRoll(w,'attack',String(bonus+Number(flag(actor,'danceStacks')??0)));
  },'酉·斗鸡命中');
  on('midi-qol.DamageRollComplete',async(w)=>{
    const actor=source(w); if(!actor||!has(actor,'you-cockfight')||!bloodied(actor))return;
    const level=classLevel(actor,'barbarian'); await augmentRoll(w,'damage',String(level>=10?3:level>=6?2:1));
  },'酉·斗鸡伤害');
  on('pm5e.turnStart',async(actor)=>{
    if(!actor||!has(actor,'you-bloodflame'))return;
    if(!rage(actor) && flag(actor,'bloodflame')) { await setFlag(actor,'bloodflame',false); await clearEffect(actor,'血炎刀火焰抗性'); }
    if(flag(actor,'youUndyingPending')) {
      await setFlag(actor,'youUndyingPending',false);
      await hp(actor,await roll('1d12')+mod(actor,'con'));
    }
    if(flag(actor,'bloodflame') && rage(actor)) await damage(actor,await roll(classLevel(actor,'barbarian')>=10?'2d8':'1d8'),'fire',actor);
  },'酉·回合开始');
}
