import {on,has,flag,setFlag,source,targets,rage,initiative,prof,mod,roll,hp,tempHp,damage,save,dc,choice,chat,once,augmentRoll,effect,roundId} from '../utils.mjs';

export function registerWuma() {
  Hooks.on('dnd5e.preRollInitiative',(actor,config)=>{
    if(!actor||!has(actor,'wuma-carapace'))return;
    config.bonus=`${config.bonus??0} + ${mod(actor,'con')}`;
  });
  on('midi-qol.preAttackRoll',async(w)=>{
    const actor=source(w);
    for(const target of targets(w)) {
      if(has(target.actor,'wuma-carapace') && await once(target.actor,'wumaCarapace',roundId())) await hp(target.actor,-prof(target.actor),{floor:1});
    }
    if(!actor||!has(actor,'wuma-moon')||!rage(actor))return;
    if(targets(w).some(t=>initiative(actor)>initiative(t.actor))) await augmentRoll(w,'attack','1');
  },'午马·攻击');
  on('midi-qol.RollComplete',async(w)=>{
    const actor=source(w); if(!actor||!has(actor,'wuma-carapace'))return;
    if(/rage|狂暴/i.test(w.item?.name??'') && has(actor,'wuma-break')) await tempHp(actor,Math.max(0,initiative(actor)));
    if(!has(actor,'wuma-moon')||!rage(actor)||!targets(w).length||w.item?.type!=='weapon')return;
    const eligible=targets(w).filter(t=>initiative(actor)>initiative(t.actor));
    if(!eligible.length)return;
    const uses=Number(flag(actor,'moonUses')??prof(actor));
    if(uses<=0||await choice('黑风马蹄月斩',[['yes',`消耗一次（剩余 ${uses}）`],['no','跳过']])!=='yes')return;
    await setFlag(actor,'moonUses',uses-1);
    const target=eligible[0],diff=Math.max(0,initiative(actor)-initiative(target.actor));
    await damage(target.actor,diff,'slashing',actor);
    if(!await save(target.actor,'con',dc(actor,'con'))) await effect(target.actor,'黑风马蹄月斩·震慑',[['macro.CE','Stunned',0]],{rounds:1});
    if(has(actor,'wuma-chief')) {
      const chosen=[...game.user.targets].filter(t=>t.actor && t.actor!==actor && t.actor.getActiveTokens?.()[0]);
      for(const t of chosen) await effect(t.actor,'魁首',[['system.attributes.ac.bonus','2',2],['system.bonuses.mwak.attack','1',2],['system.bonuses.rwak.attack','1',2],['system.bonuses.msak.attack','1',2],['system.bonuses.rsak.attack','1',2]],{rounds:1});
      await chat(actor,'魁首：对 120 尺内选定生物施加 AC +2、攻击 +1，至下回合开始。');
    }
  },'午马·月斩');
  on('midi-qol.RollComplete',async(w)=>{
    const attacker=source(w); if(!attacker)return;
    for(const target of targets(w)) {
      const actor=target.actor;
      if(has(actor,'wuma-break') && initiative(actor)-initiative(attacker)>=2 && await once(actor,'wumaTemp',roundId())) await tempHp(actor,mod(actor,'con')+prof(actor));
    }
  },'午马·临时生命');
}
