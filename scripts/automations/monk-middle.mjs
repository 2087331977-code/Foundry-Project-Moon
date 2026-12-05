import {on,has,flag,setFlag,source,targets,feature,mod,prof,bloodied,distance,allies,choice,chat,extraDamage,effect,roundId,classLevel,promptAttack} from '../utils.mjs';

export function registerMiddle() {
  on('midi-qol.preAttackRoll',async(w)=>{
    const attacker=source(w);if(!attacker)return;
    for(const actor of game.actors.contents.filter(a=>has(a,'middle-ledger') && a.getActiveTokens?.().length)) {
      if(targets(w).some(t=>t.actor!==actor && (allies(actor,120).some(x=>x.actor?.id===t.actor.id))) && distance(actor,targets(w)[0]?.actor)<=120)
        await setFlag(actor,'ledger',Math.min(10,Number(flag(actor,'ledger')??0)+1));
    }
  },'中指·账簿');
  on('midi-qol.RollComplete',async(w)=>{
    const attacker=source(w);if(!attacker)return;
    for(const t of targets(w)) {
      await setFlag(t.actor,'lastDamageRound',roundId());
      const monks=game.actors.contents.filter(a=>has(a,'middle-repay') && a.getActiveTokens?.().length && distance(a,attacker)<=5 && (a.id===t.actor.id || allies(a,120).some(x=>x.actor?.id===t.actor.id)));
      for(const monk of monks) {
        if(await choice('偿还',[['yes',`对 ${attacker.name} 发动疾风连击`],['no','跳过']])!=='yes')continue;
        let free=Number(flag(monk,'repayFree')??Math.max(1,mod(monk,'wis')));
        if(free>0) await setFlag(monk,'repayFree',free-1);
        else {
          const ki=Number(monk.system.resources?.primary?.value??0);if(ki<1)continue;
          await monk.update({'system.resources.primary.value':ki-1});
        }
        const flurry=monk.items.find(i=>/疾风连击|Flurry of Blows/i.test(i.name));
        if(flurry && globalThis.MidiQOL?.completeItemUse) await MidiQOL.completeItemUse(flurry,{configureDialog:false},{targetUuids:[w.token?.document?.uuid].filter(Boolean)});
        else await promptAttack(monk,w.token,'偿还：以反应进行疾风连击');
      }
    }
  },'中指·偿还');
  on('midi-qol.RollComplete',async(w)=>{
    const actor=source(w);if(!actor)return;
    if(has(actor,'middle-ledger') && targets(w).length && w.item?.type==='weapon') {
      const stacks=Number(flag(actor,'ledger')??0);
      if(stacks>0 && await choice('忠义锁链',[['yes',`消耗 ${stacks} 层，附加 ${stacks}d8 力场伤害`],['no','保留']])==='yes') {
        await setFlag(actor,'ledger',0);await extraDamage(w,targets(w)[0],`${stacks}d8`,'force','忠义锁链');
      }
    }
    if(w.item?.getFlag?.('pm-homebrew-5e','key')==='middle-tattoo') {
      const candidates=allies(actor,60).filter(t=>bloodied(t.actor)||flag(t.actor,'lastDamageRound')===roundId());
      for(const t of candidates) {
        if(await choice('仇怨纹身',[['yes',`保护 ${t.name}`],['no','跳过']])==='yes')
          await effect(t.actor,'仇怨纹身',[['system.attributes.ac.bonus','2',2],['system.traits.dr.value','acid,cold,fire,lightning,necrotic,poison,radiant,thunder,force,bludgeoning,piercing,slashing',2]],{rounds:1});
      }
    }
  },'中指·能力');
  on('pm5e.turnStart',async(actor)=>{if(actor&&has(actor,'middle-ledger'))await setFlag(actor,'lastDamageRound',null);},'中指·回合');
  on('pm5e.turnEnd',async(actor)=>{if(actor&&flag(actor,'middleElderPending')&&Number(game.combat?.round??0)>=Number(flag(actor,'middleElderExpiry')??Infinity))await setFlag(actor,'middleElderPending',false);},'中指·长兄结束');
}
