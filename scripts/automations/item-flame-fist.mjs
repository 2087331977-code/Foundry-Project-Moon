import {ID,on,keyOf,chat,effect,clearEffect,authority} from '../utils.mjs';

const KEY_GAUNTLETS = 'flame-fist-gauntlets';
const KEY_FUEL = 'flame-fist-fuel';
const ACT_ACTIVATE = 'pmflameactivate0';
const ACT_REFILL = 'pmflamerefill000';
const ACT_FUEL = 'pmfuelrefill0000';
const EFFECT_ACTIVE = '炎拳护臂·燃焰';
const EFFECT_OVERLOAD = '炎拳护臂·燃尽过载';

const recentRuns = new Map();

function isGauntlets(item) {
  return keyOf(item) === KEY_GAUNTLETS || /炎拳护臂/.test(item?.name ?? '');
}

function isFuel(item) {
  if (isGauntlets(item)) return false;
  return keyOf(item) === KEY_FUEL || /炎拳燃料|^燃料$/.test(item?.name ?? '') || (/燃料/.test(item?.name ?? '') && item?.type !== 'equipment');
}

function findGauntlets(actor) {
  return actor?.items?.find(isGauntlets) ?? null;
}

function findFuel(actor, preferred = null) {
  if (preferred && isFuel(preferred) && Number(preferred.system?.quantity ?? 0) > 0) return preferred;
  return actor?.items?.find(i => isFuel(i) && Number(i.system?.quantity ?? 0) > 0) ?? null;
}

function findUnarmedStrikes(actor) {
  return actor?.items?.filter(i => {
    if (i.type !== 'weapon') return false;
    const ident = String(i.system?.identifier ?? '').toLowerCase();
    const name = String(i.name ?? '');
    return ident.includes('unarmed-strike') || /徒手打击|unarmed\s*strike/i.test(name);
  }) ?? [];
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

function dedupe(key) {
  const now = Date.now();
  const prev = recentRuns.get(key) ?? 0;
  if (now - prev < 200) return false;
  recentRuns.set(key, now);
  return true;
}

export async function activateFlameFist(actor, item = null) {
  if (!authority() || !actor) return null;
  const gauntlets = item && isGauntlets(item) ? item : findGauntlets(actor);
  if (!gauntlets) {
    ui.notifications?.warn('未找到炎拳护臂。');
    return null;
  }
  const max = Number(gauntlets.system?.uses?.max || 10);
  const spent = Number(gauntlets.system?.uses?.spent ?? 0);
  const remaining = Math.max(0, max - spent);
  if (remaining <= 0) {
    ui.notifications?.warn('炎拳护臂燃料已耗尽（0/10），请先补充燃料！');
    await chat(actor, '<strong>炎拳护臂</strong>：燃料已耗尽（0/10），请先使用「炎拳燃料」补充充能。');
    return { mode: 'empty', remaining: 0 };
  }

  const lowFuel = remaining < 5;
  const cost = lowFuel ? Math.min(2, remaining) : 1;
  const bonusDice = lowFuel ? '2d6[fire]' : '1d6[fire]';
  const bonusLabel = lowFuel ? '2d6 火焰' : '1d6 火焰';
  const newSpent = Math.min(max, spent + cost);
  const afterRemaining = Math.max(0, max - newSpent);

  await gauntlets.update({ 'system.uses.spent': newSpent });

  if (afterRemaining === 0) {
    await clearEffect(actor, EFFECT_ACTIVE);
    await setUnarmedReach(actor, false);
    await effect(
      actor,
      EFFECT_OVERLOAD,
      [
        ['system.bonuses.mwak.attack', '+2', 'add'],
        ['system.bonuses.mwak.damage', '+2d8', 'add']
      ],
      { seconds: 60, rounds: 10, origin: gauntlets.uuid }
    );
    await chat(
      actor,
      `<strong>炎拳护臂 · 燃尽过载</strong>：消耗 ${cost} 点充能（剩余 <strong>0/${max}</strong>），燃料全部耗尽！失去额外触及，1 分钟内徒手攻击额外获得 <strong>+2 命中</strong>与 <strong>+2d8 伤害</strong>。`
    );
    return { mode: 'overload', cost, remaining: 0 };
  }

  await effect(
    actor,
    EFFECT_ACTIVE,
    [['system.bonuses.mwak.damage', `+${bonusDice}`, 'add']],
    { rounds: 1, origin: gauntlets.uuid, specialDuration: ['turnEnd'] }
  );
  await setUnarmedReach(actor, true);
  await chat(
    actor,
    `<strong>炎拳护臂 · 燃焰${lowFuel ? '（低燃料超压）' : ''}</strong>：消耗 ${cost} 点充能（剩余 <strong>${afterRemaining}/${max}</strong>），本回合徒手攻击获得 <strong>+5 尺触及</strong>（当前 10 尺）与额外 <span style="color:#EE5500">${bonusLabel}伤害</span>。`
  );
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
  await fuel.update({ 'system.quantity': newQty });
  await gauntlets.update({ 'system.uses.spent': 0 });
  await chat(
    actor,
    `<strong>炎拳护臂 · 补充燃料</strong>：消耗 1 份「${fuel.name}」（剩余 ${newQty}），充能已全部补满（<strong>${max}/${max}</strong>）。`
  );
  return { refilled: true, remainingFuel: newQty, remainingCharges: max };
}

export function registerFlameFist() {
  game.pmHomebrew.automations.set('flame-fist-activate', activateFlameFist);
  game.pmHomebrew.automations.set('flame-fist-refill', refillFlameFist);

  on('dnd5e.postUseActivity', async (activity) => {
    const item = activity?.item;
    const actor = item?.actor;
    if (!item || !actor) return;
    const actId = activity?._id ?? activity?.id ?? '';
    const actName = String(activity?.name ?? '');

    if (isGauntlets(item)) {
      if (actId === ACT_ACTIVATE || /启动/.test(actName)) {
        if (!dedupe(`ff-act:${actor.id}:${item.id}`)) return;
        await activateFlameFist(actor, item);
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
  }, '炎拳护臂');

  on('deleteActiveEffect', async (deletedEffect) => {
    if (deletedEffect?.name !== EFFECT_ACTIVE) return;
    const actor = deletedEffect?.parent;
    if (!actor || actor.documentName !== 'Actor') return;
    if (actor.effects?.some(e => e.id !== deletedEffect.id && e.name === EFFECT_ACTIVE)) return;
    await setUnarmedReach(actor, false);
  }, '炎拳护臂·恢复触及');
}
