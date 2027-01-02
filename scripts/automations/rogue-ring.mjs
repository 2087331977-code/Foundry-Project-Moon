import {
  ID, authority, on, safe, has, feature, keyOf, flag, setFlag, classLevel, bloodied, prof,
  effect, safeDeleteEffects, distance, tokenOf, roll, save, source, hitTargets,
  conditionCount, turnId, triggerWeaponAttack
} from '../utils.mjs';

const paths = {
  point: ['ring-pointillism', '点彩派', 'ring-brush'],
  beast: ['ring-fauvism', '野兽派', 'ring-claw'],
  body: ['ring-body', '人体派']
};
const ACT_PATH_PICK = 'pmringpathpick00';
const ACT_BODY_DISP = 'pmringbodydisp00';
const ACT_BODY_DOFF = 'pmringbodydoff00';
const ACT_BODY_DON = 'pmringbodydon000';
const ACT_BEAST_ROAR = 'pmringbeastroar0';
const ACT_BODY_BIND = 'pmringbodybind00';
const ACT_CLAW_BONUS = 'pmringclawbonus0';
const DAMAGE_TYPE_MAP = {
  pmringbrushslash: 'slashing', pmringbrushpierc: 'piercing',
  pmringclawslash0: 'slashing', pmringclawbludg0: 'bludgeoning'
};
const BEAST_RESIST_TYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'lightning', 'piercing', 'slashing', 'thunder'];
const ARMOR_TYPES = new Set(['light', 'medium', 'heavy']);
const indicator = '人体派·尸体强化';
const pendingPointSneak = new Map();
const pendingPointBonusWorkflow = new Set();
const prevHpMap = new Map();
const applyingPath = new Set();
const recent = new Map();
const syncing = new Map();
const stacksOf = actor => Math.max(0, Math.min(3, Number(flag(actor, 'corpseStacks') ?? 0)));
const levelOf = actor => classLevel(actor, 'rogue');
const pathFor = item => Object.keys(paths).find(p => paths[p][0] === keyOf(item));
const isArmor = item => item?.type === 'equipment' && ARMOR_TYPES.has(item.system?.type?.value);
const isEquippedArmor = item => isArmor(item) && !!item.system?.equipped;
const escape = text => foundry.utils.escapeHTML(String(text));

function dedupe(key, windowMs = 250) {
  const now = Date.now();
  if (now - (recent.get(key) ?? 0) < windowMs) return false;
  recent.set(key, now);
  return true;
}

function isController(actor) {
  const owner = game.users.filter(u => u.active && !u.isGM && actor.testUserPermission(u, 'OWNER'))
    .sort((a, b) => a.id.localeCompare(b.id))[0];
  return owner ? owner.id === game.user.id : authority();
}

async function writeActorFlag(actor, name, value) {
  if (actor && (actor.isOwner || authority())) await actor.setFlag(ID, name, value);
}

// The shared once() and chat() helpers only persist on the primary GM.
async function once(actor, name, stamp) {
  const key = name + 'Stamp';
  if (flag(actor, key) === stamp || !dedupe(`${actor.uuid}:${key}`)) return false;
  await writeActorFlag(actor, key, stamp);
  return true;
}

function card(actor, text) {
  return ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<div class="pm5e-card">${text}</div>` });
}

async function openDialogV2({ title, content, buttons, width = 460 }) {
  const options = [...buttons, { action: 'cancel', label: '取消', read: () => null }];
  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (DialogV2?.wait) {
    return (await DialogV2.wait({
      window: { title }, position: { width }, content, rejectClose: false,
      buttons: options.map(({ action, label, read }) => ({
        action, label, callback: (_, button, dialog) => read ? read(button.form ?? dialog.element) : action
      }))
    })) || null;
  }
  return Dialog.wait({
    title, content, close: () => null,
    buttons: Object.fromEntries(options.map(({ action, label, read }) =>
      [action, { label, callback: html => read ? read(html[0] ?? html) : action }]))
  }, { width });
}

function confirmAction(title, content) {
  return openDialogV2({ title, content, buttons: [{ action: 'yes', label: '确认' }] });
}

function chooseItem(title, items) {
  return openDialogV2({
    title, content: `<select name="item">${items.map(i => `<option value="${i.id}">${escape(i.name)}</option>`).join('')}</select>`,
    buttons: [{ action: 'select', label: '选择', read: form => form.querySelector('select').value }]
  });
}

export function resolveRingPath(actor) {
  const p = flag(actor, 'ringPath');
  return Object.hasOwn(paths, p) ? p : Object.keys(paths).find(k => has(actor, paths[k][0]));
}

function isArtWeapon(actor, item) {
  return item?.type === 'weapon' && (['ring-brush', 'ring-claw'].includes(keyOf(item)) ||
    (!!item.id && item.id === flag(actor, 'ringWeaponId')));
}

async function findTemplateItem(key) {
  return game.items.find(i => keyOf(i) === key) ??
    (await game.packs.get('world.pm-homebrew-5e')?.getDocuments())?.find(i => keyOf(i) === key);
}

async function grant(actor, key) {
  if (!key || has(actor, key)) return;
  const template = await findTemplateItem(key);
  if (!template) throw new Error(`Missing Ring template: ${key}`);
  if (!has(actor, key)) await actor.createEmbeddedDocuments('Item', [template.toObject()]);
}

function requestGM(actor, action, data = {}) {
  if (!actor.isOwner || game.user.isGM) return;
  game.socket.emit('module.pm-homebrew-5e', {
    type: 'ringAction', action, actorId: actor.id, tokenId: actor.token?.id, ...data
  });
}

async function promptBodyWeaponBind(actor) {
  if (!isController(actor)) return;
  const weapons = actor.items.filter(i => i.type === 'weapon');
  if (!weapons.length) return ui.notifications.warn('请先添加武器，再绑定人体派原型。');
  const melee = weapons.filter(({ system: s }) => ['martialM', 'simpleM'].includes(s.type?.value) ||
    s.actionType === 'mwak' || (s.activities?.contents ?? Object.values(s.activities ?? {})).some(a => a.attack?.type?.value === 'melee'));
  const id = await chooseItem('绑定人体派武器原型', melee.length ? melee : weapons);
  if (id) await writeActorFlag(actor, 'ringWeaponId', id);
}

export async function applyRingPath(actor, pick, { fromCreateItem = false } = {}) {
  if (!Object.hasOwn(paths, pick) || applyingPath.has(actor.id) || !(authority() || actor.isOwner)) return;
  applyingPath.add(actor.id);
  try {
    const [key,, weapon] = paths[pick];
    if (flag(actor, 'ringPath') !== pick) await writeActorFlag(actor, 'ringPath', pick);
    await grant(actor, key);
    const conflicts = actor.items.filter(i => pathFor(i) && keyOf(i) !== key);
    if (conflicts.length) await actor.deleteEmbeddedDocuments('Item', conflicts.map(i => i.id));
    if (authority()) await grant(actor, weapon);
    else if (weapon && !has(actor, weapon)) requestGM(actor, 'grantPath', { pick });
    if (pick === 'body' && (!fromCreateItem || actor.items.get(flag(actor, 'ringWeaponId'))?.type !== 'weapon')) {
      await promptBodyWeaponBind(actor);
    }
    await syncRingActor(actor);
  } finally {
    applyingPath.delete(actor.id);
  }
}

async function promptPathChoice(actor) {
  if (!isController(actor)) return;
  const pick = await openDialogV2({
    title: '作品取名 · 艺术传承', content: `当前传承：${paths[resolveRingPath(actor)]?.[1] ?? '未选择'}`,
    buttons: Object.entries(paths).map(([action, [, label]]) => ({ action, label }))
  });
  if (pick) await applyRingPath(actor, pick);
}

async function ensureEffect(actor, name, changes, opts = {}) {
  if (!authority()) return;
  const existing = actor.effects.filter(e => e.name === name);
  if (!changes) return safeDeleteEffects(actor, existing.map(e => e.id));
  const current = existing[0]?.system?.changes;
  if (existing.length === 1 && !existing[0].disabled && current?.length === changes.length &&
      changes.every(([key, value, type], i) => current[i].key === key && current[i].value === value && current[i].type === type)) return;
  await effect(actor, name, changes, opts);
}

export async function clearCorpseIndicator(actor, keep = null) {
  await safeDeleteEffects(actor, actor.effects.filter(e => e.name.startsWith(indicator) && e.name !== keep).map(e => e.id));
}

async function refresh(actor) {
  const p = resolveRingPath(actor);
  const level = levelOf(actor);
  const claw = feature(actor, 'ring-claw');
  if (p === 'beast' && claw) {
    const desiredBonus = level >= 13 ? 2 : level >= 9 ? 1 : 0;
    const desiredDice = bloodied(actor) ? (level >= 9 ? 4 : 2) : 1;
    if (Number(claw.system.magicalBonus ?? 0) !== desiredBonus || Number(claw.system.damage?.base?.number ?? 1) !== desiredDice) {
      await claw.update({ 'system.magicalBonus': desiredBonus, 'system.damage.base.number': desiredDice });
    }
  }
  await ensureEffect(actor, '野兽派·浴血抗性', p === 'beast' && level >= 13 && bloodied(actor)
    ? BEAST_RESIST_TYPES.map(t => ['system.traits.dr.value', t, 'add']) : null);
  const adapted = p === 'body' && level >= 13;
  await ensureEffect(actor, '人体派·重甲适应', adapted ?
    [['system.traits.armorProf.value', 'med', 'add'], ['system.traits.armorProf.value', 'hvy', 'add']] : null);
  await ensureEffect(actor, '人体派·解放肉体', adapted && !actor.items.some(isEquippedArmor) ?
    [['system.attributes.ac.bonus', '2', 'add'], ['system.attributes.movement.walk', '10', 'add']] : null);
  const stacks = p === 'body' ? stacksOf(actor) : 0;
  const label = stacks ? `${indicator} (${stacks}/3层)` : null;
  await clearCorpseIndicator(actor, label);
  if (label) await ensureEffect(actor, label, []);
}

// Coalesce item hooks fired by our own updates, then reconcile the latest state.
export async function syncRingActor(actor) {
  if (!actor || (!has(actor, 'ring-path') && !resolveRingPath(actor))) return;
  if (!authority()) return requestGM(actor, 'syncActor');
  const running = syncing.get(actor);
  if (running) {
    running.dirty = true;
    return running.promise;
  }
  const state = {};
  syncing.set(actor, state);
  state.promise = (async () => {
    try {
      do {
        state.dirty = false;
        await refresh(actor);
      } while (state.dirty);
    } finally {
      syncing.delete(actor);
    }
  })();
  return state.promise;
}

function eligible(actor, path, level) {
  if (resolveRingPath(actor) === path && levelOf(actor) >= level) return true;
  ui.notifications.warn(`需要${paths[path][1]}传承和游荡者 ${level} 级。`);
  return false;
}

async function doffBodyArmor(actor) {
  if (!eligible(actor, 'body', 13)) return;
  const armor = actor.items.filter(isEquippedArmor);
  if (!armor.length) return ui.notifications.warn('未穿戴护甲。');
  await writeActorFlag(actor, 'lastRingArmorId', armor[0].id);
  for (const item of armor) await item.update({ 'system.equipped': false });
  await syncRingActor(actor);
  await card(actor, '人体派·解放肉体：已脱下护甲。');
}

async function donBodyArmor(actor) {
  if (!eligible(actor, 'body', 13)) return;
  const armor = actor.items.filter(i => isArmor(i) && !i.system.equipped);
  if (!armor.length) return ui.notifications.warn('没有可穿戴的护甲。');
  const id = armor.find(i => i.id === flag(actor, 'lastRingArmorId'))?.id ??
    (armor.length === 1 ? armor[0].id : await chooseItem('重新着甲', armor));
  if (!id) return;
  await actor.items.get(id).update({ 'system.equipped': true });
  await syncRingActor(actor);
  await card(actor, '人体派·重新着甲：已穿上护甲。');
}

function inRange(actor, roar) {
  return canvas.tokens.placeables.filter(t => t.actor && distance(actor, t.actor) <= (roar ? 120 : 60) &&
    (!roar || (t.actor !== actor && !flag(t.actor, 'ringRoarImmune'))));
}

async function selectTargets(actor, roar) {
  const tokens = inRange(actor, roar);
  if (!tokens.length) return ui.notifications.warn('范围内没有可选目标。');
  const disposition = tokenOf(actor)?.document.disposition;
  const hint = roar ? '120 尺内，已排除免疫目标。' : '60 尺内，最多选择 6 个目标。';
  const rows = tokens.map(t => {
    const checked = roar && t.document.disposition !== disposition;
    return `<label><input type="checkbox" name="target" value="${t.id}" ${checked ? 'checked' : ''}> ${escape(t.name)}</label><br>`;
  });
  return openDialogV2({
    title: roar ? '野兽派·野兽战吼' : '人体派·展示艺术作品',
    content: `<p>${hint}</p><div style="max-height:50vh;overflow:auto">${rows.join('')}</div>`,
    buttons: [{ action: 'apply', label: '确认', read: form =>
      [...form.querySelectorAll('input[name="target"]:checked')].map(i => i.value).slice(0, roar ? Infinity : 6) }]
  });
}

async function promptBodyDisplay(actor) {
  if (!isController(actor) || !eligible(actor, 'body', 9)) return;
  if (flag(actor, 'ringDisplayUsed')) return ui.notifications.warn('本次休息前已展示过作品。');
  const targetTokenIds = await selectTargets(actor, false);
  if (!targetTokenIds?.length) return;
  if (authority()) return executeBodyDisplay(actor, targetTokenIds);
  requestGM(actor, 'bodyDisplay', { targetTokenIds });
}

export async function executeBodyDisplay(actor, targetTokenIds) {
  if (!authority() || resolveRingPath(actor) !== 'body' || levelOf(actor) < 9 || flag(actor, 'ringDisplayUsed')) return;
  const targets = inRange(actor, false).filter(t => targetTokenIds.includes(t.id)).slice(0, 6);
  if (!targets.length || !dedupe('display:' + actor.uuid)) return;
  await setFlag(actor, 'ringDisplayUsed', true);
  const bonus = String(prof(actor) + stacksOf(actor));
  const changes = ['abilities.check', 'abilities.save', 'mwak.attack', 'rwak.attack', 'msak.attack', 'rsak.attack']
    .map(k => ['system.bonuses.' + k, bonus, 'add']);
  for (const t of targets) {
    await effect(t.actor, '人体派·艺术展示', changes, {
      origin: actor.uuid, rounds: 1, specialDuration: ['1Attack', 'isCheck', 'isSave', 'turnStartSource']
    });
  }
  if (levelOf(actor) >= 17 && !flag(actor, 'ringMasterUsed')) {
    if (await summonInstallation(actor)) await setFlag(actor, 'ringMasterUsed', true);
  }
}

export async function summonInstallation(actor) {
  if (!authority()) return;
  const template = game.actors.find(a => keyOf(a) === 'ring-installation');
  const token = tokenOf(actor);
  if (!template || !token) {
    ui.notifications.warn('未找到装置艺术模板或创作者棋子。');
    return;
  }
  const tokenData = (await template.getTokenDocument({ x: token.x + canvas.grid.size, y: token.y })).toObject();
  tokenData.actorLink = false;
  tokenData.disposition = token.document.disposition;
  const ac = 10 + prof(actor);
  tokenData.delta = { system: { attributes: { ac: { calc: 'flat', flat: ac, value: ac } } } };
  tokenData.flags ??= {};
  tokenData.flags[ID] = { ...tokenData.flags[ID], creatorId: actor.id,
    expiresAt: game.time.worldTime + (await roll('1d4+1')) * 86400 };
  const [created] = await canvas.scene.createEmbeddedDocuments('Token', [tokenData]);
  return created;
}

async function promptBeastRoar(actor) {
  if (!isController(actor) || !eligible(actor, 'beast', 17)) return;
  if (!bloodied(actor)) return ui.notifications.warn('野兽战吼需要浴血状态。');
  const targetTokenIds = await selectTargets(actor, true);
  if (!targetTokenIds?.length) return;
  if (authority()) return executeBeastRoar(actor, targetTokenIds);
  requestGM(actor, 'beastRoar', { targetTokenIds });
}

export async function executeBeastRoar(actor, targetTokenIds) {
  if (!authority() || resolveRingPath(actor) !== 'beast' || levelOf(actor) < 17 || !bloodied(actor)) return;
  for (const t of inRange(actor, true)) {
    if (!targetTokenIds.includes(t.id) || flag(t.actor, 'ringRoarImmune')) continue;
    if (!await save(t.actor, 'wis', 19)) {
      await effect(t.actor, '环指大师·恐慌', [], {
        origin: actor.uuid, statuses: ['frightened'], rounds: 1, specialDuration: ['turnStartSource']
      });
      await setFlag(t.actor, 'ringRoarImmune', true);
    }
  }
}

async function handleSocket(payload) {
  if (payload?.type !== 'ringAction') return;
  const { actorId, tokenId, action, targetTokenIds, pick } = payload;
  const actor = tokenId ? canvas.tokens.get(tokenId)?.actor : game.actors.get(actorId);
  if (!actor || actor.id !== actorId) return;
  if (action === 'syncActor') return syncRingActor(actor);
  if (action === 'grantPath' && Object.hasOwn(paths, pick) && resolveRingPath(actor) === pick && has(actor, paths[pick][0])) {
    // The GM's createItem hook may already be granting this weapon.
    if (applyingPath.has(actor.id)) return;
    await grant(actor, paths[pick][2]);
    return syncRingActor(actor);
  }
  if (!Array.isArray(targetTokenIds)) return;
  if (action === 'bodyDisplay') return executeBodyDisplay(actor, targetTokenIds);
  if (action === 'beastRoar') return executeBeastRoar(actor, targetTokenIds);
}

const absorbing = new Set();
async function absorb(actor, victim) {
  if (!isController(actor) || absorbing.has(actor) || stacksOf(actor) >= 3 ||
      distance(actor, victim) > 60 || globalThis.MidiQOL?.hasUsedReaction?.(actor)) return;
  absorbing.add(actor);
  try {
    if (!await confirmAction('人体派·吸收尸体', `消耗反应吸收 ${escape(victim.name)} 的尸体？`)) return;
    if (globalThis.MidiQOL?.hasUsedReaction?.(actor) || resolveRingPath(actor) !== 'body') return;
    await globalThis.MidiQOL?.setReactionUsed?.(actor);
    const stacks = Math.min(3, stacksOf(actor) + 1);
    await writeActorFlag(actor, 'corpseStacks', stacks);
    await syncRingActor(actor);
    await card(actor, `人体派·尸体强化（${stacks}/3 层）：攻击 +${stacks}，伤害 +${stacks}d4。`);
  } finally {
    absorbing.delete(actor);
  }
}

function registerDocuments() {
  Hooks.on('createItem', async item => {
    const actor = item.parent;
    if (actor?.documentName !== 'Actor') return;
    const pick = pathFor(item);
    if (pick && authority()) return applyRingPath(actor, pick, { fromCreateItem: true });
    // Native advancement may be applied by the GM while a player owns the actor.
    if (pick === 'body' && isController(actor) && !applyingPath.has(actor.id) &&
        actor.items.get(flag(actor, 'ringWeaponId'))?.type !== 'weapon') return promptBodyWeaponBind(actor);
    if (authority() && ['class', 'equipment'].includes(item.type)) await syncRingActor(actor);
  });
  for (const hook of ['updateItem', 'deleteItem']) {
    on(hook, item => {
      if (item.parent?.documentName === 'Actor' && (['class', 'equipment'].includes(item.type) ||
          keyOf(item) === 'ring-claw')) return syncRingActor(item.parent);
    });
  }

  Hooks.on('preUpdateActor', (actor, changes, options) => {
    if ((changes?.system?.attributes?.hp?.value ?? changes?.['system.attributes.hp.value']) === undefined) return;
    const hp = Number(actor.system?.attributes?.hp?.value ?? 0);
    prevHpMap.set(actor.uuid ?? actor.id, hp);
    // preUpdate runs on the initiating client. Forward the old value with the update.
    if (options) options.pmRingPreviousHp = hp;
  });
  Hooks.on('updateActor', async (victim, changes, options) => {
    const value = changes?.system?.attributes?.hp?.value ?? changes?.['system.attributes.hp.value'];
    if (value === undefined) return;
    const key = victim.uuid ?? victim.id;
    const prevHp = options?.pmRingPreviousHp ?? prevHpMap.get(key);
    prevHpMap.delete(key);
    if (authority() && (resolveRingPath(victim) || has(victim, 'ring-path'))) await syncRingActor(victim);
    if (!(prevHp > 0 && Number(value) <= 0 && Number(victim.system?.attributes?.hp?.max ?? 0) > 0) ||
        ['construct', 'undead'].includes(victim.system?.details?.type?.value)) return;
    const actors = new Set(canvas.tokens.placeables.map(t => t.actor).filter(Boolean));
    for (const actor of actors) {
      if (actor !== victim && resolveRingPath(actor) === 'body') await absorb(actor, victim);
    }
  });
}

function addPart(config, tag, formula) {
  const first = config?.rolls?.[0];
  if (!first || config[tag]) return;
  if (!Array.isArray(first.parts)) first.parts = [];
  first.parts.push(formula);
  config[tag] = true;
}

function registerRolls() {
  Hooks.on('dnd5e.preRollAttack', config => {
    const item = config?.subject?.item ?? config?.item;
    const actor = item?.actor ?? config?.subject?.actor;
    if (!actor || !isArtWeapon(actor, item) || resolveRingPath(actor) !== 'body') return;
    const stacks = stacksOf(actor);
    if (stacks) addPart(config, '__pmRingAtkApplied', String(stacks));
  });
  Hooks.on('dnd5e.preRollDamage', config => {
    const activity = config?.subject;
    const item = activity?.item ?? config?.item;
    const actor = item?.actor;
    if (!actor) return;
    const type = DAMAGE_TYPE_MAP[activity?._id ?? activity?.id];
    const first = config?.rolls?.[0];
    if (type && first) {
      first.options ??= {};
      first.options.type = type;
      if (Array.isArray(first.options.types)) first.options.types = [type];
    }
    if (!first || !isArtWeapon(actor, item)) return;
    const p = resolveRingPath(actor);
    const stacks = stacksOf(actor);
    if (p === 'body' && stacks) addPart(config, '__pmRingBodyDmgApplied', `${stacks}d4`);
    if (p === 'point' && pendingPointSneak.get(actor.id) && !config.__pmRingPointSneakApplied) {
      pendingPointSneak.delete(actor.id);
      const dice = Math.ceil(levelOf(actor) / 2);
      if (dice > 0) addPart(config, '__pmRingPointSneakApplied', `${dice}d6`);
    }
  });
}

function registerActivities() {
  const routes = new Map([
    [ACT_PATH_PICK, ['ring-path', promptPathChoice]],
    [ACT_BODY_BIND, ['ring-body', promptBodyWeaponBind]],
    [ACT_BODY_DISP, ['ring-refine', promptBodyDisplay]],
    [ACT_BODY_DOFF, ['ring-break', doffBodyArmor]],
    [ACT_BODY_DON, ['ring-break', donBodyArmor]],
    [ACT_BEAST_ROAR, ['ring-master', promptBeastRoar]]
  ]);
  Hooks.on('dnd5e.preUseActivity', activity => {
    if ((activity?._id ?? activity?.id) === ACT_CLAW_BONUS && levelOf(activity.item?.actor) < 9) {
      ui.notifications?.warn('附赠动作·兽爪打击需要环指 9级才能使用。');
      return false;
    }
  });
  Hooks.on('dnd5e.postUseActivity', async activity => {
    const id = activity?._id ?? activity?.id;
    const route = routes.get(id);
    const actor = activity?.item?.actor;
    if (!route || !actor || keyOf(activity.item) !== route[0] || !isController(actor)) return;
    if (dedupe(`${actor.uuid}:${id}`)) await route[1](actor);
  });
}

function installationAura(w, attacker, targets) {
  const attackerDisp = tokenOf(attacker)?.document.disposition;
  for (const tok of canvas.scene?.tokens ?? []) {
    const creatorId = tok.getFlag(ID, 'creatorId');
    if (!creatorId || !(tok.actor?.system?.attributes?.hp?.value > 0) || distance(attacker, tok.actor) > 120) continue;
    const creatorDisp = canvas.tokens.placeables.find(t => t.actor?.id === creatorId)?.document.disposition ?? tok.disposition;
    if (attackerDisp !== creatorDisp && targets.some(t => t.id !== tok.id && t.document?.disposition === creatorDisp)) {
      w.disadvantage = true;
      return;
    }
  }
}

function isPointAttack(actor, w, level) {
  return actor && resolveRingPath(actor) === 'point' && isArtWeapon(actor, w.item) && levelOf(actor) >= level;
}

function registerMidi() {
  Hooks.on('midi-qol.preAttackRoll', async w => {
    const actor = source(w);
    if (!actor) return;
    const targets = [...(w.targets ?? [])];
    installationAura(w, actor, targets);
    if (isPointAttack(actor, w, 17) && targets[0]?.actor && conditionCount(targets[0].actor) >= 3 &&
        await once(actor, 'ringMasterCrit', turnId())) {
      w.advantage = true;
      w.pmRingAutoCrit = true;
    }
  });
  Hooks.on('midi-qol.AttackRollComplete', w => {
    if (w.pmRingAutoCrit && hitTargets(w).length) w.isCritical = true;
  });
  Hooks.on('midi-qol.preDamageRoll', (w, activity, config) => {
    const target = hitTargets(w)[0];
    if (!target) return;
    if (w.pmRingAutoCrit) {
      w.isCritical = true;
      if (config) config.isCritical = true;
      if (config?.rolls?.[0]?.options) config.rolls[0].options.isCritical = true;
    }
    if (!isPointAttack(source(w), w, 13)) return;
    const conds = conditionCount(target.actor);
    if (conds > 0) addPart(config, '__pmRingPointDmgApplied', `${conds}d6`);
  });
  Hooks.on('midi-qol.RollComplete', async w => {
    const actor = source(w);
    const target = hitTargets(w)[0];
    if (!target || !isPointAttack(actor, w, 9) || w.pmRingBonusAttack ||
        pendingPointBonusWorkflow.has(actor.id) || !isController(actor)) return;
    const conds = conditionCount(target.actor);
    if (!conds || !await once(actor, 'ringPointBonusAttack', turnId())) return;
    if (!await confirmAction('点彩派·艺术精进', `对 ${escape(target.name)} 发动附赠攻击？`)) return;
    pendingPointBonusWorkflow.add(actor.id);
    try {
      const sneakLeft = Number(flag(actor, 'ringSneakUses') ?? prof(actor));
      if (conds >= 2 && sneakLeft > 0) {
        await writeActorFlag(actor, 'ringSneakUses', sneakLeft - 1);
        pendingPointSneak.set(actor.id, true);
        await card(actor, `点彩派·附赠攻击附加偷袭，剩余 ${sneakLeft - 1} 次。`);
      }
      await triggerWeaponAttack(actor, w.item, target);
    } finally {
      pendingPointSneak.delete(actor.id);
      pendingPointBonusWorkflow.delete(actor.id);
    }
  });
}

export function registerRing() {
  const registry = game.pmHomebrew.automations;
  registry.set('ring-path', promptPathChoice);
  registry.set('ring-sync', syncRingActor);
  registry.set('ring-refine', promptBodyDisplay);
  registry.set('ring-master', promptBeastRoar);
  game.socket.on('module.pm-homebrew-5e', safe(handleSocket, '环指'));
  registerDocuments();
  registerActivities();
  registerRolls();
  registerMidi();
  on('pm5e.turnStart', syncRingActor);
  on('updateWorldTime', async () => {
    for (const token of canvas.scene?.tokens ?? []) {
      if (token.getFlag(ID, 'creatorId') && Number(token.getFlag(ID, 'expiresAt') ?? Infinity) <= game.time.worldTime) {
        await token.delete();
      }
    }
  });
}
