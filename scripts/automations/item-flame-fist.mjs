import {ID,active,on,keyOf,source,chat,effect,clearEffect,authority,setFlag} from '../utils.mjs';

const KEY_GAUNTLETS = 'flame-fist-gauntlets';
const KEY_FUEL = 'flame-fist-fuel';
const ACT_ACTIVATE = 'pmflameactivate0';
const ACT_REFILL = 'pmflamerefill000';
const ACT_FUEL = 'pmfuelrefill0000';
const EFFECT_ACTIVE = '炎拳护臂·已启动';
const EFFECT_OVERLOAD = '炎拳护臂·燃尽过载';

const recentRuns = new Map();
const suppressedOverloadUntil = new Map();
function suppressOverloadMsg(actorId, ms = 1500) { suppressedOverloadUntil.set(actorId, Date.now() + ms); }
function isOverloadMsgSuppressed(actorId) { return Date.now() < (suppressedOverloadUntil.get(actorId) ?? 0); }

function isGauntlets(item) {
  return keyOf(item) === KEY_GAUNTLETS || /炎拳护臂/.test(item?.name ?? '');
}

function isFuel(item) {
  if (isGauntlets(item)) return false;
  return keyOf(item) === KEY_FUEL || /炎拳燃料|^燃料$/.test(item?.name ?? '') || (/燃料/.test(item?.name ?? '') && item?.type !== 'equipment');
}

function isUnarmedStrike(item) {
  if (item?.type !== 'weapon') return false;
  const ident = String(item.system?.identifier ?? '').toLowerCase();
  const name = String(item.name ?? '');
  return ident.includes('unarmed-strike') || /徒手打击|unarmed\s*strike/i.test(name);
}

function findGauntlets(actor) {
  return actor?.items?.find(isGauntlets) ?? null;
}

function findFuel(actor, preferred = null) {
  if (preferred && isFuel(preferred) && Number(preferred.system?.quantity ?? 0) > 0) return preferred;
  return actor?.items?.find(i => isFuel(i) && Number(i.system?.quantity ?? 0) > 0) ?? null;
}

function findUnarmedStrikes(actor) {
  return actor?.items?.filter(isUnarmedStrike) ?? [];
}

function getCharges(gauntlets) {
  const max = Number(gauntlets?.system?.uses?.max || 10);
  const spent = Number(gauntlets?.system?.uses?.spent ?? 0);
  const remaining = Math.max(0, max - spent);
  return { max, spent, remaining };
}

function getActiveEffect(actor) {
  return actor?.effects?.find(e => !e.disabled && e.name === EFFECT_ACTIVE) ?? null;
}

function getOverloadEffect(actor) {
  return actor?.effects?.find(e => !e.disabled && e.name === EFFECT_OVERLOAD) ?? null;
}

function isEngaged(actor) {
  return Boolean(getActiveEffect(actor) || getOverloadEffect(actor));
}

async function setUnarmedReach(actor, enableReach) {
  if (!authority() || !actor) return;
  const weapons = findUnarmedStrikes(actor);
  for (const w of weapons) {
    const props = new Set(Array.from(w.system?.properties ?? []));
    const savedHadRch = w.getFlag?.(ID, 'baseHasReach');
    if (enableReach) {
      if (savedHadRch == null) await w.setFlag(ID, 'baseHasReach', props.has('rch'));
      if (!props.has('rch')) {
        props.add('rch');
        await w.update({ 'system.properties': Array.from(props) });
      }
    } else {
      const keepRch = Boolean(savedHadRch);
      if (!keepRch && props.has('rch')) {
        props.delete('rch');
        await w.update({ 'system.properties': Array.from(props) });
      }
      if (savedHadRch != null) await w.unsetFlag(ID, 'baseHasReach');
    }
  }
}

function dedupe(key, windowMs = 200) {
  const now = Date.now();
  const prev = recentRuns.get(key) ?? 0;
  if (now - prev < windowMs) return false;
  recentRuns.set(key, now);
  return true;
}

async function syncFueledEffect(actor, gauntlets, remaining) {
  if (!authority() || !actor) return;
  const lowFuel = remaining < 5;
  const bonusDice = lowFuel ? '+2d6[fire]' : '+1d6[fire]';
  const existing = getActiveEffect(actor);
  if (existing) {
    const curVal = existing.system?.changes?.[0]?.value;
    if (curVal !== bonusDice) {
      await existing.update({
        'system.changes': [{
          key: 'system.bonuses.mwak.damage',
          value: bonusDice,
          type: 'add',
          priority: 20,
          phase: 'initial'
        }]
      });
    }
    return existing;
  }
  return effect(
    actor,
    EFFECT_ACTIVE,
    [['system.bonuses.mwak.damage', bonusDice, 'add']],
    { origin: gauntlets?.uuid }
  );
}

async function enterOverload(actor, gauntlets) {
  if (!authority() || !actor) return;
  await setUnarmedReach(actor, false);
  await effect(
    actor,
    EFFECT_OVERLOAD,
    [
      ['system.bonuses.mwak.attack', '+2', 'add'],
      ['system.bonuses.mwak.damage', '+2d8', 'add']
    ],
    { seconds: 60, rounds: 10, origin: gauntlets?.uuid }
  );
  await clearEffect(actor, EFFECT_ACTIVE);
  await setFlag(actor, 'flameFistOn', true);
  const max = Number(gauntlets?.system?.uses?.max || 10);
  await chat(
    actor,
    `<strong>炎拳护臂 · 燃尽过载</strong>：燃料已耗尽（<strong>0/${max}</strong>）！失去额外触及，1 分钟内徒手攻击额外获得 <strong>+2 命中</strong>与 <strong>+2d8 伤害</strong>，过载结束后自动关闭。`
  );
}

async function turnOffFlameFist(actor, reason = '手动关闭') {
  if (!authority() || !actor) return;
  suppressOverloadMsg(actor.id);
  await clearEffect(actor, EFFECT_ACTIVE);
  await clearEffect(actor, EFFECT_OVERLOAD);
  await setUnarmedReach(actor, false);
  await setFlag(actor, 'flameFistOn', false);
  await chat(actor, `<strong>炎拳护臂</strong>：已关闭（${reason}），徒手攻击恢复常规触及。`);
}

export async function toggleFlameFist(actor, item = null) {
  if (!authority() || !actor) return null;
  if (isEngaged(actor)) {
    await turnOffFlameFist(actor, '手动关闭');
    return { state: 'off' };
  }

  const gauntlets = item && isGauntlets(item) ? item : findGauntlets(actor);
  if (!gauntlets) {
    ui.notifications?.warn('未找到炎拳护臂。');
    return null;
  }

  const { max, remaining } = getCharges(gauntlets);
  if (remaining <= 0) {
    ui.notifications?.warn('炎拳护臂燃料已耗尽（0/10），请先补充燃料！');
    await chat(actor, `<strong>炎拳护臂</strong>：燃料已耗尽（0/${max}），请先使用「炎拳燃料」补充充能。`);
    return { state: 'empty', remaining: 0 };
  }

  const low = remaining < 5;
  await setFlag(actor, 'flameFistOn', true);
  await syncFueledEffect(actor, gauntlets, remaining);
  await setUnarmedReach(actor, true);
  await chat(
    actor,
    `<strong>炎拳护臂 · 已启动</strong>（剩余充能 <strong>${remaining}/${max}</strong>）：持续生效中，获得 <strong>+5 尺触及</strong>（10 尺），接下来每次徒手打击前将自动消耗 <strong>${low ? 2 : 1}</strong> 点充能并附带 <span style="color:#EE5500">${low ? '2d6' : '1d6'} 火焰伤害</span>，直至燃料耗尽且过载结束或手动关闭。`
  );
  return { state: 'on', remaining, mode: low ? 'low' : 'normal' };
}

export const activateFlameFist = toggleFlameFist;

export async function finalizeAfterStrike(actor, gauntlets, afterRemaining) {
  if (!authority() || !actor) return;
  if (!getActiveEffect(actor)) return;
  if (afterRemaining <= 0) {
    await enterOverload(actor, gauntlets);
  } else {
    await syncFueledEffect(actor, gauntlets, afterRemaining);
  }
}

export async function consumeForUnarmedStrike(actor, workflow = null) {
  if (!authority() || !actor) return null;
  if (!getActiveEffect(actor)) return null;
  const gauntlets = findGauntlets(actor);
  if (!gauntlets) return null;

  const { max, spent, remaining } = getCharges(gauntlets);
  if (remaining <= 0) {
    await enterOverload(actor, gauntlets);
    return { mode: 'overload', cost: 0, remaining: 0 };
  }

  const lowFuel = remaining < 5;
  const cost = lowFuel ? Math.min(2, remaining) : 1;
  const bonusLabel = lowFuel ? '2d6 火焰' : '1d6 火焰';
  const newSpent = Math.min(max, spent + cost);
  const afterRemaining = Math.max(0, max - newSpent);

  await syncFueledEffect(actor, gauntlets, remaining);
  await gauntlets.update({ 'system.uses.spent': newSpent });

  if (workflow) {
    workflow.pmFlameFistStrike = { cost, remainingBefore: remaining, afterRemaining, lowFuel };
  }

  await chat(
    actor,
    `<strong>炎拳护臂 · 触发${lowFuel ? '（低燃料超压）' : ''}</strong>：本次徒手打击前自动消耗 <strong>${cost}</strong> 点充能（剩余 <strong>${afterRemaining}/${max}</strong>），附加 <span style="color:#EE5500">+${bonusLabel}伤害</span>。`
  );

  if (!workflow) {
    await finalizeAfterStrike(actor, gauntlets, afterRemaining);
  }

  return { mode: lowFuel ? 'low' : 'normal', cost, remaining: afterRemaining };
}

export async function refillFlameFist(actor, sourceItem = null) {
  if (!authority() || !actor) return null;
  const gauntlets = findGauntlets(actor);
  if (!gauntlets) {
    ui.notifications?.warn('未找到炎拳护臂。');
    return null;
  }
  const fuel = findFuel(actor, sourceItem);
  if (!fuel) {
    ui.notifications?.warn('背包中没有剩余的炎拳燃料！');
    await chat(actor, '<strong>炎拳护臂</strong>：背包中没有剩余的「炎拳燃料」。');
    return { refilled: false };
  }

  const max = Number(gauntlets.system?.uses?.max || 10);
  const oldQty = Number(fuel.system?.quantity ?? 0);
  const newQty = Math.max(0, oldQty - 1);

  suppressOverloadMsg(actor.id);
  await fuel.update({ 'system.quantity': newQty });
  await gauntlets.update({ 'system.uses.spent': 0 });
  if (getOverloadEffect(actor)) {
    await clearEffect(actor, EFFECT_OVERLOAD);
    if (!getActiveEffect(actor)) await setFlag(actor, 'flameFistOn', false);
  }
  if (getActiveEffect(actor)) {
    await syncFueledEffect(actor, gauntlets, max);
  }

  await chat(
    actor,
    `<strong>炎拳护臂 · 补充燃料</strong>：消耗 1 份「${fuel.name}」（剩余 ${newQty}），充能已全部补满（<strong>${max}/${max}</strong>）。`
  );
  return { refilled: true, remainingFuel: newQty, remainingCharges: max };
}

export function registerFlameFist() {
  game.pmHomebrew.automations.set('flame-fist-activate', toggleFlameFist);
  game.pmHomebrew.automations.set('flame-fist-toggle', toggleFlameFist);
  game.pmHomebrew.automations.set('flame-fist-refill', refillFlameFist);
  game.pmHomebrew.automations.set('flame-fist-strike', consumeForUnarmedStrike);

  on('dnd5e.postUseActivity', async (activity) => {
    const item = activity?.item;
    const actor = item?.actor;
    if (!item || !actor) return;
    const actId = activity?._id ?? activity?.id ?? '';
    const actName = String(activity?.name ?? '');

    if (isGauntlets(item)) {
      if (actId === ACT_ACTIVATE || /启动|关闭/.test(actName)) {
        if (!dedupe(`ff-toggle:${actor.id}:${item.id}`)) return;
        await toggleFlameFist(actor, item);
      } else if (actId === ACT_REFILL || /补充/.test(actName)) {
        if (!dedupe(`ff-refill:${actor.id}:${item.id}`)) return;
        await refillFlameFist(actor, item);
      }
      return;
    }

    if (isFuel(item) && (actId === ACT_FUEL || /装填|补充/.test(actName) || !actName)) {
      if (!dedupe(`ff-fuel:${actor.id}:${item.id}`)) return;
      await refillFlameFist(actor, item);
    }
  }, '炎拳护臂·开关与装填');

  on('midi-qol.preAttackRoll', async (workflow) => {
    const actor = source(workflow);
    if (!actor || !isUnarmedStrike(workflow?.item)) return;
    if (!getActiveEffect(actor)) return;
    if (workflow.__pmFlameFistProcessed) return;
    const wfKey = workflow?.id ?? workflow?.itemCardUuid;
    if (wfKey && !dedupe(`ff-wf:${actor.id}:${wfKey}`, 1000)) return;
    workflow.__pmFlameFistProcessed = true;
    await consumeForUnarmedStrike(actor, workflow);
  }, '炎拳护臂·打击前触发');

  on('midi-qol.RollComplete', async (workflow) => {
    const actor = source(workflow);
    if (!actor || !workflow?.pmFlameFistStrike) return;
    const gauntlets = findGauntlets(actor);
    await finalizeAfterStrike(actor, gauntlets, workflow.pmFlameFistStrike.afterRemaining);
  }, '炎拳护臂·打击后结算');

  // Fallback for worlds running without Midi-QOL
  const handleFallbackAttack = async (arg1) => {
    if (active('midi-qol')) return;
    const item = arg1?.item ?? arg1?.subject?.item ?? null;
    const actor = item?.actor ?? null;
    if (!actor || !isUnarmedStrike(item) || !getActiveEffect(actor)) return;
    if (!dedupe(`ff-fb:${actor.id}:${item.id}`, 300)) return;
    await consumeForUnarmedStrike(actor, null);
  };
  on('dnd5e.preRollAttack', handleFallbackAttack, '炎拳护臂·原生回退');

  on('deleteActiveEffect', async (deletedEffect) => {
    const name = deletedEffect?.name;
    if (name !== EFFECT_ACTIVE && name !== EFFECT_OVERLOAD) return;
    const actor = deletedEffect?.parent;
    if (!actor || actor.documentName !== 'Actor') return;

    const hasActiveLeft = actor.effects?.some(e => e.id !== deletedEffect.id && e.name === EFFECT_ACTIVE);
    const hasOverloadLeft = actor.effects?.some(e => e.id !== deletedEffect.id && e.name === EFFECT_OVERLOAD);

    if (name === EFFECT_ACTIVE && !hasActiveLeft) {
      await setUnarmedReach(actor, false);
    }
    if (!hasActiveLeft && !hasOverloadLeft) {
      await setFlag(actor, 'flameFistOn', false);
      if (name === EFFECT_OVERLOAD && !isOverloadMsgSuppressed(actor.id)) {
        await chat(actor, '<strong>炎拳护臂</strong>：过载结束，护臂已自动关闭。');
      }
    }
  }, '炎拳护臂·状态清理');
}
