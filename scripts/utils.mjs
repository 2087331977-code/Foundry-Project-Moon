export const ID = 'pm-homebrew-5e';
export const FLAG = `flags.${ID}`;

export function tr(key, data = {}) { return game.i18n.format(`PM5E.${key}`, data); }
export function active(id) { return !!game.modules.get(id)?.active; }
export function authority() {
  const first = game.users.filter(u => u.active && u.isGM).sort((a,b) => a.id.localeCompare(b.id))[0];
  return !!game.user.isGM && first?.id === game.user.id;
}
export function keyOf(doc) { return doc?.getFlag?.(ID,'key') ?? doc?.flags?.[ID]?.key; }
export function feature(actor,key,name='') { return actor?.items?.find(i => keyOf(i) === key) ?? (name ? actor?.items?.find(i => i.name === name) : null); }
export function has(actor,key,name='') { return !!feature(actor,key,name); }
export function classLevel(actor,klass) {
  return Number(actor?.items?.find(i => i.type==='class' && (i.system?.identifier===klass || i.name?.toLowerCase()===klass))?.system?.levels ?? 0);
}
export function mod(actor,ability) { return Number(actor?.system?.abilities?.[ability]?.mod ?? Math.floor((Number(actor?.system?.abilities?.[ability]?.value ?? 10)-10)/2)); }
export function prof(actor) { return Number(actor?.system?.attributes?.prof ?? 2); }
export function bloodied(actor) { const hp=actor?.system?.attributes?.hp; return !!hp && Number(hp.value) <= Math.floor(Number(hp.max)/2); }
export function initiative(actor) { return Number(actor?.combatant?.initiative ?? game.combat?.combatants?.find(c => c.actor?.id === actor?.id)?.initiative ?? -999); }
export function turnId() { return `${game.combat?.id ?? 'none'}:${game.combat?.round ?? 0}:${game.combat?.turn ?? 0}`; }
export function roundId() { return `${game.combat?.id ?? 'none'}:${game.combat?.round ?? 0}`; }
export function tokenOf(actor) { return actor?.getActiveTokens?.()[0] ?? globalThis.canvas?.tokens?.placeables?.find(t=>t.actor?.id===actor?.id); }
export function distance(a,b) {
  const x=tokenOf(a),y=tokenOf(b); if (!x||!y) return Infinity;
  if (typeof canvas.grid?.measurePath === 'function') return canvas.grid.measurePath([x.center,y.center]).distance;
  return canvas.grid.measureDistance(x.center,y.center);
}
export function allies(actor,range=Infinity) { return canvas.tokens.placeables.filter(t => t.actor && t.actor.id!==actor.id && t.document.disposition===tokenOf(actor)?.document.disposition && distance(actor,t.actor)<=range); }
export function enemies(actor,range=Infinity) { return canvas.tokens.placeables.filter(t => t.actor && t.document.disposition!==tokenOf(actor)?.document.disposition && distance(actor,t.actor)<=range); }
export function targets(workflow) { return [...(workflow?.hitTargets?.size ? workflow.hitTargets : workflow?.targets ?? [])].filter(t=>t?.actor); }
export function hitTargets(workflow) { return [...(workflow?.hitTargets ?? [])].filter(t=>t?.actor); }
export function source(workflow) { return workflow?.actor ?? workflow?.item?.actor ?? null; }
export function weapon(workflow) { return workflow?.item?.type==='weapon'; }
export function melee(workflow) { return weapon(workflow) && (workflow.item.system?.actionType === 'mwak' || workflow.item.system?.activities?.contents?.some(a=>a.attack?.type?.value==='melee')); }
export function rage(actor) { return actor?.effects?.some(e=>!e.disabled && /rage|狂暴/i.test(e.name)) || actor?.statuses?.has?.('rage'); }
export function flag(actor,name) { return actor?.getFlag?.(ID,name); }
export async function setFlag(actor,name,value) { if (authority() && actor) await actor.setFlag(ID,name,value); }
export async function resource(actor,name,delta,{min=0,max=Infinity}={}) {
  if (!authority()||!actor) return null;
  const old=Number(flag(actor,name) ?? 0); const next=Math.max(min,Math.min(max,old+delta));
  if (delta<0 && old < -delta) { ui.notifications.warn(tr('insufficient',{name})); return null; }
  await setFlag(actor,name,next); return next;
}
export async function once(actor,name,id=turnId()) {
  if (flag(actor,`${name}Stamp`)===id) return false;
  await setFlag(actor,`${name}Stamp`,id); return true;
}
export async function roll(formula) { return (await new Roll(formula).evaluate()).total; }
export async function hp(actor,delta,{floor=0,cap=true}={}) {
  if (!authority()||!actor) return;
  const h=actor.system.attributes.hp; await actor.update({'system.attributes.hp.value':Math.max(floor,Math.min(cap?Number(h.max):Infinity,Number(h.value)+delta))});
}
export async function tempHp(actor,value) { if(authority()&&actor) await actor.update({'system.attributes.hp.temp':Math.max(Number(actor.system.attributes.hp.temp??0),Math.max(0,value))}); }
export async function chat(actor,text) { if(authority()) await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),content:`<div class="pm5e-card">${text}</div>`}); }
export async function choice(title,choices) {
  if (!authority()) return null;
  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (DialogV2?.wait) {
    const buttons = choices.map(([id,label],idx)=>({action:id,label,default:idx===0,callback:()=>id}));
    buttons.push({action:'cancel',label:tr('cancel'),callback:()=>null});
    return DialogV2.wait({window:{title},content:'<div class="pm5e-choice"></div>',buttons,rejectClose:false});
  }
  const buttons=Object.fromEntries(choices.map(([id,label])=>[id,{label,callback:()=>id}]));
  buttons.cancel={label:tr('cancel'),callback:()=>null};
  return Dialog.wait({title,content:'<div class="pm5e-choice"></div>',buttons,default:choices[0]?.[0],close:()=>null});
}
export async function confirm(title,body) { return (await choice(title,[['yes',body]]))==='yes'; }

const MODE_MAP = { 0:'custom', 1:'multiply', 2:'add', 3:'downgrade', 4:'upgrade', 5:'override' };
function modeToType(mode) {
  if (typeof mode === 'string' && ['add','multiply','override','upgrade','downgrade','subtract','custom'].includes(mode)) return mode;
  return MODE_MAP[Number(mode)] ?? 'add';
}

export async function effect(actor,label,changes,{seconds=0,rounds=0,turns=0,transfer=false,origin,specialDuration=[],img='icons/svg/aura.svg',statuses=[],flags={}}={}) {
  if(!authority()||!actor) return;
  const ids = actor.effects.filter(e => e.name === label && (!origin || e.origin === origin)).map(e => e.id);
  await safeDeleteEffects(actor,ids);
  const data={
    name:label,
    img,
    ...(statuses?.length ? {statuses} : {}),
    type:'base',
    origin,
    transfer,
    system:{
      changes:changes.map(([key,value,mode='add'])=>({key,value,type:modeToType(mode),priority:20,phase:'initial'}))
    },
    duration:{
      startTime:game.time.worldTime,
      seconds:seconds||undefined,
      rounds:rounds||undefined,
      ...(turns ? {turns} : {}),
      startRound:game.combat?.round,
      startTurn:game.combat?.turn
    },
    flags:{
      dae:{specialDuration,stackable:'noneName'},
      [ID]:{created:Date.now(),...flags}
    }
  };
  return actor.createEmbeddedDocuments('ActiveEffect',[data]);
}
export async function safeDeleteEffects(actor, ids) {
  if (!authority() || !actor) return;
  const present = id => actor.effects.get ? actor.effects.get(id) : actor.effects.some(e => e.id === id);
  const current = [...new Set((ids ?? []).filter(Boolean))].filter(present);
  if (!current.length) return;
  try {
    await actor.deleteEmbeddedDocuments('ActiveEffect', current);
  } catch (err) {
    if (!/does not exist/i.test(String(err?.message ?? err))) throw err;
    for (const id of current) {
      if (!present(id)) continue;
      try {
        await actor.deleteEmbeddedDocuments('ActiveEffect', [id]);
      } catch (retryError) {
        if (!/does not exist/i.test(String(retryError?.message ?? retryError))) throw retryError;
      }
    }
  }
}

export async function clearEffect(actor,label) {
  if (!authority() || !actor) return;
  await safeDeleteEffects(actor,actor.effects.filter(e => e.name === label).map(e => e.id));
}
export async function damage(targetOrActor, amount, type = 'none', sourceActor = null) {
  const targetActor = targetOrActor?.actor ?? targetOrActor?.document?.actor ?? targetOrActor;
  if (!authority() || !targetActor) return;
  const targetToken = targetOrActor?.object ?? (targetOrActor?.document ? targetOrActor : tokenOf(targetActor));
  if (active('midi-qol') && globalThis.MidiQOL?.applyTokenDamage && targetToken) {
    try {
      await MidiQOL.applyTokenDamage([{ damage: amount, type }], amount, new Set([targetToken]), null, new Set(), { forceApply: true });
      return;
    } catch (err) {
      console.warn('[pm-homebrew-5e] applyTokenDamage failed, falling back to hp()', err);
    }
  }
  await hp(targetActor, -amount);
}
export async function extraDamage(workflow,target,formula,type,flavor) {
  if(!authority()||!target?.actor) return;
  const amount=await roll(formula); await damage(target,amount,type,source(workflow));
  await chat(source(workflow),`${flavor}：${amount} ${type}`);
}
export async function augmentRoll(workflow,kind,formula) {
  const property=kind==='attack'?'attackRoll':'damageRoll';
  const setter=kind==='attack'?'setAttackRoll':'setDamageRoll';
  const old=workflow?.[property]; if(!old)return false;
  let next;
  if(kind==='attack' && /^\d+$/.test(formula) && old.terms && typeof Roll.fromTerms==='function') {
    const bonus=await new Roll('0 + '+formula).evaluate();
    next=Roll.fromTerms([...old.terms,...bonus.terms.slice(1)],old.options);
    if(next.total==null) await next.evaluate();
  } else {
    next=await new Roll(`(${old.formula}) + (${formula})`,old.data??{}).evaluate();
  }
  if(typeof workflow[setter]==='function') await workflow[setter](next);
  else workflow[property]=next;
  return true;
}
export async function save(actor, ability, dc, { disadvantage = false } = {}) {
  if (!actor) return false;
  let res;
  if (typeof actor.rollSavingThrow === 'function') {
    const config = { ability };
    if (Number.isFinite(Number(dc))) config.target = Number(dc);
    if (disadvantage) config.rolls = [{ options: { disadvantage: true } }];
    res = await actor.rollSavingThrow(config, { configure: false }, { create: true });
  } else if (typeof actor.rollAbilitySave === 'function') {
    res = await actor.rollAbilitySave(ability, { chatMessage: true, fastForward: true, disadvantage });
  } else return false;
  const rollObj = Array.isArray(res) ? res[0] : res;
  return Number(rollObj?.total ?? -Infinity) >= Number(dc);
}
export function dc(actor,ability) { return 8+prof(actor)+mod(actor,ability); }
export function conditionCount(actor) { const values=['blinded','charmed','deafened','frightened','poisoned','incapacitated','prone','paralyzed','petrified','exhaustion','restrained']; return values.filter(s=>actor?.statuses?.has(s) || actor?.effects?.some(e=>!e.disabled && e.statuses?.has(s))).length; }
export async function promptAttack(actor,target,flavor) { await chat(actor,`${flavor}：请使用角色卡对 ${target?.name??'目标'} 发起攻击。`); }
export function safe(fn,name) { return async (...args)=>{ if(!authority()) return; try { return await fn(...args); } catch(e) { console.error(`[${ID}] ${name}`,e); ui.notifications.error(tr('error',{name})); } }; }
export function on(hook,fn,name=hook) { Hooks.on(hook,safe(fn,name)); }
export function isV4() { return Number(game.system.version?.split('.')[0]??0)>=4; }
export function itemActivity(item) { return item?.system?.activities?.contents?.[0] ?? Object.values(item?.system?.activities??{})[0]; }
export function uses(item) { return Number(item?.system?.uses?.value ?? itemActivity(item)?.uses?.value ?? 0); }
export async function spend(item,n=1) { if(uses(item)<n)return false; await item.update({'system.uses.value':uses(item)-n}); return true; }
export async function notifyManual(name) { ui.notifications.info(tr('manual',{name})); }

export function findSorceryPointsItem(actor) {
  return actor?.items?.find(i =>
    i.system?.identifier === 'font-of-magic' ||
    i.flags?.['chris-premades']?.info?.identifier === 'sorceryPoints' ||
    /魔力泉涌|术法点|Font of Magic|Sorcery Points/i.test(i.name ?? '')
  ) ?? null;
}

export function getSorceryPoints(actor) {
  const item = findSorceryPointsItem(actor);
  if (item) {
    const val = item.system?.uses?.value;
    if (val !== undefined && val !== null && Number.isFinite(Number(val))) return Math.max(0, Number(val));
    const rawMax = Number(item.system?.uses?.max);
    const max = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : classLevel(actor, 'sorcerer');
    const spent = Number(item.system?.uses?.spent ?? 0);
    return Math.max(0, max - spent);
  }
  return Number(actor?.system?.resources?.primary?.value ?? 0);
}

export async function spendSorceryPoints(actor, n) {
  const item = findSorceryPointsItem(actor);
  if (item) {
    const remain = getSorceryPoints(actor);
    if (remain < n) {
      ui.notifications.warn('术法点不足');
      return false;
    }
    const spent = Number(item.system?.uses?.spent ?? 0);
    await item.update({ 'system.uses.spent': spent + n });
    return true;
  }
  const cur = Number(actor?.system?.resources?.primary?.value ?? 0);
  if (cur < n) {
    ui.notifications.warn('术法点不足');
    return false;
  }
  await actor.update({ 'system.resources.primary.value': cur - n });
  return true;
}

export async function addSorceryPoints(actor, n) {
  const item = findSorceryPointsItem(actor);
  if (item) {
    const spent = Number(item.system?.uses?.spent ?? 0);
    await item.update({ 'system.uses.spent': Math.max(0, spent - n) });
    return;
  }
  const cur = Number(actor?.system?.resources?.primary?.value ?? 0);
  const max = Number(actor?.system?.resources?.primary?.max ?? cur + n);
  await actor.update({ 'system.resources.primary.value': Math.min(max, cur + n) });
}

export async function triggerWeaponAttack(actor, weaponItem, target) {
  if (!weaponItem) return null;
  const activity = weaponItem.system?.activities?.find?.(a => a.type === 'attack') ?? itemActivity(weaponItem);
  const targetToken = target?.object ?? target ?? null;
  if (active('midi-qol') && globalThis.MidiQOL?.completeActivityUse && activity) {
    return MidiQOL.completeActivityUse(
      activity,
      { midiOptions: { targetsToUse: targetToken ? new Set([targetToken]) : new Set() } },
      { configure: false }
    );
  }
  if (active('midi-qol') && globalThis.MidiQOL?.completeItemUse) {
    const uuid = targetToken?.document?.uuid ?? targetToken?.uuid;
    return MidiQOL.completeItemUse(weaponItem, { configureDialog: false }, uuid ? { targetUuids: [uuid] } : {});
  }
  if (activity?.use) return activity.use({}, { configure: false });
  return weaponItem.use?.();
}
