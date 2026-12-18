import {on,has,flag,setFlag,source,targets,keyOf,classLevel,prof,mod,choice,chat,hp,tempHp,effect,clearEffect,extraDamage,authority} from '../utils.mjs';

function warlockLevel(actor) { return classLevel(actor,'warlock') || Number(actor?.system?.details?.level??0); }
async function grantAbyssBonus(actor,reason) {
  const half=Math.max(1,Math.floor(warlockLevel(actor)/2));
  await tempHp(actor,half);
  await setFlag(actor,'seaAbyssDamage',true);
  await chat(actor,`${reason}：获得 ${half} 点临时生命值，下一次武器攻击命中额外造成 1d6 心灵伤害。`);
}

export function registerSea() {
  on('midi-qol.preAttackRoll',async(w)=>{
    const actor=source(w);if(!actor||!has(actor,'sea-pact'))return;
    const target=targets(w)[0];
    if(target && flag(actor,'seaLinkedTarget')===target.actor.id && w.item?.id===flag(actor,'seaPactWeapon')) {
      w.pmSeaLinked=true;
    }
  },'潜意识·深潜判定');

  on('midi-qol.AttackRollComplete',async(w)=>{
    const actor=source(w);if(!actor||!w.pmSeaLinked)return;
    const d20=w.attackRoll?.terms?.find(t=>t.faces===20)?.results?.find(r=>r.active)?.result;
    if(d20>=19)w.isCritical=true;
  },'潜意识·重击');

  on('midi-qol.RollComplete',async(w)=>{
    const actor=source(w);if(!actor)return;
    if(keyOf(w.item)==='sea-pact') {
      if(flag(actor,'seaPactUsed')) { ui.notifications.warn('深潜之契需完成短休或长休后才能再次使用。'); return; }
      const weapons=actor.items.filter(i=>i.type==='weapon');
      const pick=await choice('深潜之契·选择浸入潜意识的武器',weapons.map(i=>[i.id,i.name]));
      const weapon=weapons.find(i=>i.id===pick);
      if(weapon) {
        await weapon.update({'system.ability':'cha'});
        await setFlag(actor,'seaPactWeapon',weapon.id);
        await setFlag(actor,'seaLinkedTarget',null);
        await effect(actor,'深潜之契·魔契武器',[],{seconds:600});
        await chat(actor,`深潜之契：已将【${weapon.name}】浸入潜意识（10 分钟，以魅力进行攻击与伤害）。`);
      }
      return;
    }
    if(keyOf(w.item)==='sea-gaze' && has(actor,'sea-gaze')) {
      if(flag(actor,'seaLegendUsed')) { ui.notifications.warn('深渊凝视打捞信息需短休或长休后重置。'); return; }
      await setFlag(actor,'seaLegendUsed',true);
      await chat(actor,'深渊凝视：从潜意识之海中打捞一条信息（等同《通晓传奇》）。');
      return;
    }
    const t=targets(w)[0];
    if(t && has(actor,'sea-pact') && w.item?.id===flag(actor,'seaPactWeapon')) {
      let linked=flag(actor,'seaLinkedTarget');
      if(!linked && !flag(actor,'seaPactUsed')) {
        linked=t.actor.id;
        await setFlag(actor,'seaLinkedTarget',linked);
        await chat(actor,`深潜之契：已与 ${t.name} 建立心灵链接。`);
      }
      if(linked===t.actor.id) {
        await extraDamage(w,t,String(prof(actor)),'none','深潜之契·链接加值');
      }
    }
    if(t && flag(actor,'seaAbyssDamage') && w.item?.type==='weapon') {
      await setFlag(actor,'seaAbyssDamage',false);
      await extraDamage(w,t,'1d6','psychic','深渊凝视·心灵追击');
    }
  },'潜意识·攻击结算');

  on('midi-qol.preTargetSave',async(w)=>{
    const saveAbility=w?.saveAbility ?? w?.item?.system?.save?.ability;
    const isPsychic=w?.item?.system?.damage?.parts?.some(([,t])=>t==='psychic') || /心灵|psychic/i.test(w?.item?.name??'');
    const isCharmFear=/魅惑|恐惧|恐慌|charm|frighten|fear/i.test(w?.item?.name??'');
    if(!isPsychic && !isCharmFear)return;
    const attacker=source(w);
    for(const t of targets(w)) {
      const actor=t.actor;if(!actor)continue;
      if(attacker && actor.id===attacker.id)continue;
      if(isCharmFear && has(actor,'sea-gaze')) {
        w.advantage=true;
        await grantAbyssBonus(actor,'深渊凝视（免疫魅惑/恐惧）');
      } else if(isPsychic && has(actor,'sea-eternal')) {
        await grantAbyssBonus(actor,'永远（心灵免疫反制）');
      } else if(isPsychic && has(actor,'sea-gaze')) {
        if(await choice('深渊凝视',[['yes',`${actor.name} 使用反应获得对抗心灵伤害豁免优势`],['no','不使用']])==='yes') {
          w.advantage=true;
          await setFlag(actor,'seaPendingPsychicSave',true);
        }
      }
    }
  },'潜意识·深渊凝视');

  on('dnd5e.rollAbilitySave',async(actor,rollObj)=>{
    if(!actor||!flag(actor,'seaPendingPsychicSave'))return;
    await setFlag(actor,'seaPendingPsychicSave',false);
    if(Number(rollObj?.total??0)>=10)await grantAbyssBonus(actor,'深渊凝视（心灵豁免成功）');
  },'潜意识·豁免后');

  on('updateActor',async(actor,changes)=>{
    const nextHp=changes?.system?.attributes?.hp?.value;
    if(nextHp===undefined || Number(nextHp)>0)return;
    for(const warlock of game.actors.contents) {
      if(has(warlock,'sea-undying')) await hp(warlock,prof(warlock));
      if(has(warlock,'sea-pact') && flag(warlock,'seaLinkedTarget')===actor.id) {
        await setFlag(warlock,'seaLinkedTarget',null);
        await setFlag(warlock,'seaPactUsed',true);
        await clearEffect(warlock,'深潜之契·魔契武器');
        await chat(warlock,`深潜之契：链接目标 ${actor.name} 已被击杀，需短休或长休后才可再次浸入武器。`);
      }
    }
  },'潜意识·归零触发');

  game.pmHomebrew.automations.set('sea-eternal-revive',async(actor)=>{
    if(!authority()||!has(actor,'sea-eternal')||flag(actor,'seaEternalUsed'))return false;
    const lvl=Math.max(1,warlockLevel(actor));
    await setFlag(actor,'seaEternalUsed',true);
    await actor.update({'system.attributes.hp.value':lvl});
    await effect(actor,'永远·等级暂降1级',[['system.attributes.prof','-1',2]]);
    await chat(actor,`永远：${actor.name} 无视灵魂牢笼等效果强行复活并恢复 ${lvl} 点生命值（等级暂降 1 级，长休后恢复）。`);
    return true;
  });
}
