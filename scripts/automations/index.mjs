import { playBoundaryOfDeathVfx } from '../vfx/shi-bod-vfx.mjs';
import {active,on,safe,authority,has,flag,setFlag,hp,mod,prof,tempHp,chat,roundId,turnId,roll,bloodied,clearEffect} from '../utils.mjs';
import {registerYou} from './barbarian-you.mjs';
import {registerWuma} from './barbarian-wuma.mjs';
import {registerThumb} from './fighter-thumb.mjs';
import {registerMiddle} from './monk-middle.mjs';
import {registerPaladin} from './paladin-confucian.mjs';
import {registerRing, clearCorpseIndicator} from './rogue-ring.mjs';
import {registerBloodfiend} from './sorcerer-bloodfiend.mjs';
import {registerMao} from './warlock-mao.mjs';
import {registerSea} from './warlock-sea.mjs';
import {registerTCorp} from './wizard-tcorp.mjs';

import {registerFlameFist} from './item-flame-fist.mjs';
import {registerShi} from './npc-shi.mjs';
import {registerSpectrum,clearShinCobalt} from './npc-spectrum.mjs';
import {registerIndex,setUnlockStage} from './npc-index.mjs';
import {refreshPrescriptMarkOverlay} from '../vfx/index-mark-overlay.mjs';

const registrations=[registerYou,registerWuma,registerThumb,registerMiddle,registerPaladin,registerRing,registerBloodfiend,registerMao,registerSea,registerTCorp,registerFlameFist,registerShi,registerIndex,registerSpectrum];
const lastTurnActors=new Map();
export function registerAutomations() {
  if(game.system.id!=='dnd5e') return;
  game.pmHomebrew.automations ??= new Map();
  for(const register of registrations) register();
  // CPR versions expose different registries. Publish a stable macro resolver for either version.
  game.pmHomebrew.macros={run:async(id,...args)=>game.pmHomebrew.automations?.get(id)?.(...args),list:()=>[...(game.pmHomebrew.automations?.keys()??[])]};
  if(active('chris-premades')) {
    const api=game.modules.get('chris-premades')?.api;
    if(typeof api?.registerMacro==='function') {
      try { api.registerMacro('pm-homebrew-5e',game.pmHomebrew.macros.run); }
      catch(error) { console.warn('[pm-homebrew-5e] CPR macro registry rejected registration',error); }
    }
  }
  game.socket.on('module.pm-homebrew-5e', async payload => {
    if (payload?.type === 'indexPrescriptMark') return refreshPrescriptMarkOverlay();
    if (payload?.type !== 'shiBodVfx') return;
    try { await playBoundaryOfDeathVfx(payload.roll, { ...payload, config: payload.config }); }
    catch (err) { console.error('[pm-homebrew-5e] shiBodVfx', err); }
  });
  game.socket.on(`module.${'pm-homebrew-5e'}`,safe(async(payload)=>{
    if(payload?.type!=='egoZero')return;
    const actor=game.actors.get(payload.actorId);
    if(actor&&has(actor,'paladin-ego'))await game.pmHomebrew.automations.get('paladin-ego-zero')?.(actor);
  },'污血泣泪·终'));
  on('dnd5e.restCompleted',async(actor,data)=>{
    if(!actor) return;
    const long=!!(data?.longRest || data?.type==='long' || data?.restType==='long');
    if(has(actor,'thumb-bullets')) await setFlag(actor,'bullets',{piercing:prof(actor)*2,burning:0,freezing:0,tiger:0,shock:0,greatTiger:0,tracer:0});
    if(has(actor,'middle-repay')) await setFlag(actor,'repayFree',Math.max(1,mod(actor,'wis')));
    if(has(actor,'ring-path')) {
      await setFlag(actor,'corpseStacks',0);
      await clearCorpseIndicator(actor);
    }
    if(has(actor,'ring-refine') || has(actor,'ring-path')) {
      await setFlag(actor,'ringSneakUses',prof(actor));
      await setFlag(actor,'ringDisplayUsed',false);
    }
    if(flag(actor,'ringRoarImmune')) await setFlag(actor,'ringRoarImmune',false);
    if(has(actor,'blood-ultimate')) await setFlag(actor,'ultimateUsed',false);
    if(has(actor,'wuma-moon')) await setFlag(actor,'moonUses',prof(actor));
    if(has(actor,'mao-speed')) await setFlag(actor,'maoInitReaction',false);
    if(has(actor,'mao-speed')) await setFlag(actor,'maoInitBoostArmed',false);
    if(has(actor,'sea-pact')) { await setFlag(actor,'seaPactUsed',false); await setFlag(actor,'seaLinkedTarget',null); }
    if(has(actor,'sea-gaze')) await setFlag(actor,'seaLegendUsed',false);
    if(has(actor,'spectrum-nikita-shin')) await clearShinCobalt(actor);
    if(long) {
      if(flag(actor,'indexSquad') === 'weaving-district') await setUnlockStage(actor,0);
      for(const name of ['youUndyingUsed','youDanceUsed','middleElderUsed','paladinEgoUsed','tcorpCollectionUsed','ringMasterUsed','seaEternalUsed','shiRelentlessUsed']) await setFlag(actor,name,false);
      await clearEffect(actor,'永远·等级暂降1级');
    }
  },'rest');
  on('deleteCombat',combat=>{ lastTurnActors.delete(combat.id); });
  on('updateCombat',async(combat,changes)=>{
    if(!('turn' in changes || 'round' in changes)) return;
    const actor=combat.combatant?.actor; if(!actor)return;
    const marker=`${combat.id}:${combat.round}:${combat.turn}`;
    if(flag(actor,'pmTurnMarker')===marker)return;
    const previousActor=lastTurnActors.get(combat.id);
    if(previousActor) await Hooks.callAll('pm5e.turnEnd',previousActor,combat);
    lastTurnActors.set(combat.id,actor);
    await setFlag(actor,'pmTurnMarker',marker);
    await Hooks.callAll('pm5e.turnStart',actor,combat);
  },'combat turn');
  on('midi-qol.preTargetDamageApplication',async(_token,damageItem)=>{
    const actor=_token?.actor; if(!actor)return;
    const remaining=Number(actor.system.attributes.hp.value)-Number(damageItem?.hpDamage??damageItem?.appliedDamage??0);
    if(remaining>0)return;
    await Hooks.callAll('pm5e.zeroHP',actor,damageItem);
  },'zero HP');
  // Fallback for non-Midi damage updates. Only one feature can intercept a given hit.
  Hooks.on('preUpdateActor',(actor,changes)=>{
    if(!actor?.isOwner && !game.user.isGM)return;
    const next=changes?.system?.attributes?.hp?.value;
    if(next===undefined || Number(next)>0 || Number(actor.system.attributes.hp.value)<=0)return;
    if(flag(actor,'youUndyingPending') || (flag(actor,'middleElderPending') && Number(flag(actor,'middleElderExpiry')??0)>=Number(game.combat?.round??0))) {
      changes.system.attributes.hp.value=1;
      return;
    }
    if(has(actor,'you-undying') && !flag(actor,'youUndyingUsed')) {
      changes.system.attributes.hp.value=Number(actor.system.attributes.hp.value);
      queueMicrotask(async()=>{await actor.setFlag('pm-homebrew-5e','youUndyingUsed',true);await actor.setFlag('pm-homebrew-5e','youUndyingPending',true);await chat(actor,'炎鸟不死战：本次伤害被无视，生命值在下一回合前不会低于 1。');});
    } else if(has(actor,'middle-elder') && !flag(actor,'middleElderUsed')) {
      changes.system.attributes.hp.value=1;
      queueMicrotask(async()=>{await actor.setFlag('pm-homebrew-5e','middleElderUsed',true);await actor.setFlag('pm-homebrew-5e','middleElderPending',true);await actor.setFlag('pm-homebrew-5e','middleElderExpiry',Number(game.combat?.round??0)+1);await actor.setFlag('pm-homebrew-5e','ledger',10);await actor.update({'system.attributes.hp.temp':Math.max(Number(actor.system.attributes.hp.temp??0),2*Number(actor.system?.details?.level??17))});await chat(actor,'长兄：保持 1 HP，获得临时生命值，复仇账簿补至 10。');});
    } else if(has(actor,'sea-eternal') && !flag(actor,'seaEternalUsed')) {
      changes.system.attributes.hp.value=Math.max(1,Number(actor.system?.details?.level??14));
      queueMicrotask(async()=>{await game.pmHomebrew.automations.get('sea-eternal-revive')?.(actor);});
    } else if(has(actor,'shi-valentin-relentless-grit') && !flag(actor,'shiRelentlessUsed')) {
      changes.system.attributes.hp.value=1;
      queueMicrotask(async()=>{await game.pmHomebrew.automations.get('shi-valentin-relentless-grit')?.(actor);});
    } else if(has(actor,'paladin-ego') && flag(actor,'egoActive')) {
      changes.system.attributes.hp.value=1;
      queueMicrotask(async()=>{
        await actor.setFlag('pm-homebrew-5e','egoActive',false);
        if(authority())await game.pmHomebrew.automations.get('paladin-ego-zero')?.(actor);
        else game.socket.emit('module.pm-homebrew-5e',{type:'egoZero',actorId:actor.id});
      });
    }
  });
}
