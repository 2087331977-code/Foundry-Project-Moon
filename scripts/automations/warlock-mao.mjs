import {on,has,flag,setFlag,source,targets,keyOf,feature,classLevel,mod,prof,initiative,distance,allies,choice,chat,damage,extraDamage,effect,roll,once,roundId,augmentRoll,promptAttack} from '../utils.mjs';

export function registerMao(){
  Hooks.on('dnd5e.preRollInitiative',(actor,config)=>{
    if(!actor||!has(actor,'mao-speed'))return;
    config.bonus=`${config.bonus??0} + ${mod(actor,'cha')}`;
    if(flag(actor,'maoInitBoostArmed')&&!flag(actor,'maoInitReaction')) {
      config.bonus=`${config.bonus} + 5`;
      queueMicrotask(async()=>{await actor.setFlag('pm-homebrew-5e','maoInitReaction',true);await actor.setFlag('pm-homebrew-5e','maoInitBoostArmed',false);});
    }
  });
  game.pmHomebrew.automations.set('mao-init-boost',async(actor)=>{
    if(!has(actor,'mao-speed')||flag(actor,'maoInitReaction'))return false;
    await setFlag(actor,'maoInitBoostArmed',true);return true;
  });
  on('midi-qol.preAttackRoll',async(w)=>{
    const attacker=source(w);if(!attacker)return;
    for(const t of targets(w)) {
      const defender=t.actor;
      if(has(defender,'mao-beast') && initiative(attacker)<initiative(defender))w.disadvantage=true;
      for(const guardian of game.actors.contents.filter(a=>has(a,'mao-guard') && a.id!==defender.id && distance(a,defender)<=15)) {
        if(!allies(guardian,15).some(x=>x.actor?.id===defender.id))continue;
        if(await choice('援护防御',[['yes',`${guardian.name} 使用反应承受攻击`],['no','跳过']])!=='yes')continue;
        const token=guardian.getActiveTokens?.()[0];if(token) {w.targets?.delete?.(t);w.targets?.add?.(token);}
        await effect(guardian,'援护防御·本次伤害抗性',[['system.traits.dr.value','acid,bludgeoning,cold,fire,force,lightning,necrotic,piercing,poison,psychic,radiant,slashing,thunder',2]],{rounds:1});
        await chat(guardian,'援护防御：本次攻击结束后可移动最多 15 尺，不触发借机攻击。');
        break;
      }
    }
  },'卯·防御');
  on('midi-qol.RollComplete',async(w)=>{
    const actor=source(w);if(!actor||!has(actor,'mao-curse'))return;
    if(keyOf(w.item)==='mao-curse') {
      const weapons=actor.items.filter(i=>i.type==='weapon'&&!i.system?.properties?.has?.('two')&&!i.system?.properties?.includes?.('two'));
      const weaponId=await choice('刻咒杀剑·选择单手近战武器',weapons.map(i=>[i.id,i.name]));
      const weapon=weapons.find(i=>i.id===weaponId);
      if(weapon)await weapon.update({'system.ability':'cha'});
      return;
    }
    if(/脆弱诅咒|Hex/i.test(w.item?.name??'')) {
      for(const t of targets(w))await setFlag(t.actor,`maoMark:${actor.id}`,true);
      return;
    }
    if(!targets(w).length)return;
    const t=targets(w)[0];if(!flag(t.actor,`maoMark:${actor.id}`)||initiative(actor)<=initiative(t.actor))return;
    await extraDamage(w,t,'1d6','necrotic','咒杀-迅捷');
    if(has(actor,'mao-cloud')&&await choice('云解显现',[['yes','使用附赠动作引爆咒印'],['no','跳过']])==='yes') {
      const diff=initiative(actor)-initiative(t.actor);
      const weapon=actor.items.find(i=>i.type==='weapon' && i.system?.equipped);
      if(weapon && globalThis.MidiQOL?.completeItemUse)await MidiQOL.completeItemUse(weapon,{configureDialog:false},{targetUuids:[t.document.uuid]});
      else await promptAttack(actor,t,'云解显现：额外攻击');
      await extraDamage(w,t,`4d8 + ${diff}`,'necrotic','云解显现');
      await setFlag(actor,'maoCloudReroll',true);
    }
  },'卯·咒杀');
  on('updateCombat',async(combat,changes)=>{
    if(!('round' in changes))return;
    for(const c of combat.combatants) {
      const actor=c.actor;if(!actor||!has(actor,'mao-beast'))continue;
      if(await choice('黑兽化[卯]',[['yes',`${actor.name} 重投先攻`],['no','保留']])!=='yes')continue;
      const old=Number(c.initiative??0),fresh=await roll('1d20')+mod(actor,'dex')+mod(actor,'cha');
      const next=flag(actor,'maoCloudReroll')?Math.max(old,fresh):fresh;
      await c.update({initiative:next});await setFlag(actor,'maoCloudReroll',false);
    }
  },'卯·轮末先攻');
}
