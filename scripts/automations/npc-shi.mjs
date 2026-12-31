import { bodBinaryBits, playBoundaryOfDeathVfx, broadcastBoundaryOfDeathVfx } from '../vfx/shi-bod-vfx.mjs';
import {
  ID,
  active,
  on,
  authority,
  keyOf,
  has,
  feature,
  flag,
  setFlag,
  source,
  hitTargets,
  targets,
  bloodied,
  distance,
  tokenOf,
  hp,
  tempHp,
  chat,
  confirm,
  effect,
  clearEffect,
  damage,
  extraDamage,
  roll,
  save,
  once,
  turnId,
  roundId,
} from '../utils.mjs';

const SQUAD_ID = 'section-2';
const ACT_STEADY_AIM = 'pmyjaim000000001';
const ACT_TENMA_DASH = 'pmtmwalk00000001';
const ACT_TENMA_TACK = 'pmtmtack00000001';
const CURE_SPELL_RE = /医疗术|再生术|高等医疗术|高等复原术|祈愿术|\b(heal|regenerate|mass heal|greater restoration|wish)\b/i;

function isShi(actor) {
  return flag(actor, 'shiSquad') === SQUAD_ID;
}

function shiRole(actor) {
  return flag(actor, 'shiRole') ?? null;
}

function isBloodied(actor) {
  return Boolean(actor?.statuses?.has?.('bloodied') || bloodied(actor));
}

function tokenDoc(t) {
  return t?.document ?? t ?? null;
}

function tokenActor(t) {
  return t?.actor ?? t?.document?.actor ?? null;
}

function hasAdjacentAlly(actor, target) {
  const targetAct = tokenActor(target);
  const myTok = tokenOf(actor);
  if (!targetAct || !myTok || !canvas?.tokens?.placeables) return false;
  return canvas.tokens.placeables.some((t) => {
    const a = t.actor;
    if (!a || a.id === actor.id) return false;
    if (t.document.disposition !== myTok.document.disposition) return false;
    if (Number(a.system?.attributes?.hp?.value ?? 0) <= 0) return false;
    if (a.statuses?.has?.('incapacitated') || a.statuses?.has?.('unconscious')) return false;
    return distance(a, targetAct) <= 5;
  });
}

function getActivityMeta(workflow) {
  const act = workflow?.activity ?? null;
  const actId = act?._id ?? act?.id ?? '';
  const actName = String(act?.name ?? '');
  return { act, actId, actName };
}

function isExcludedFromSneak(workflow) {
  const item = workflow?.item;
  const itemKey = keyOf(item);
  const { actId, actName } = getActivityMeta(workflow);
  if (item?.flags?.[ID]?.noSneak) return true;
  if (itemKey === 'shi-yujin-boundary-of-death' || itemKey === 'shi-valentin-wrathful-counter') return true;
  if (actId === ACT_TENMA_TACK || /拔刀牵制/.test(actName)) return true;
  return false;
}

function getSneakFormula(actor) {
  const role = shiRole(actor);
  const stacks = Math.max(0, Math.min(2, Number(flag(actor, 'kizunaStacks') ?? 0)));
  if (role === 'yujin') return `${10 + 2 * stacks}d6`;
  if (role === 'tenma' || role === 'valentin') {
    return stacks > 0 ? `8d6 + ${2 * stacks}d4` : '8d6';
  }
  return null;
}

async function applyNativeStatus(actor, statusId, rounds = 1) {
  if (!authority() || !actor) return;
  if (typeof actor.toggleStatusEffect === 'function') {
    try {
      const created = await actor.toggleStatusEffect(statusId, { active: true });
      if (rounds > 0) {
        const eff = typeof created?.update === 'function' ? created :
          actor.effects?.find(e => e.statuses?.has?.(statusId));
        if (eff) await eff.update({ duration: { rounds, startRound: game.combat?.round, startTurn: game.combat?.turn } });
      }
      return;
    } catch (_err) {
      // Fallback to ActiveEffect below
    }
  }
  await effect(actor, statusId === 'stunned' ? '震慑' : '倒地', [], { rounds });
}

async function syncBloodiedPassives(actor) {
  if (!authority() || !isShi(actor)) return;
  const role = shiRole(actor);
  const b = isBloodied(actor);

  // Use native bloodied status directly; DO NOT create a custom bloodied ActiveEffect.
  if (role === 'tenma') {
    const cur = Boolean(actor.flags?.dnd5e?.initiativeAdv);
    if (b && !cur) {
      await actor.update({ 'flags.dnd5e.initiativeAdv': true, 'flags.midi-qol.advantage.initiative': true });
    } else if (!b && cur) {
      await actor.update({ 'flags.dnd5e.initiativeAdv': false, 'flags.midi-qol.advantage.initiative': false });
    }
  }

  if (role === 'valentin') {
    const ci = new Set(Array.from(actor.system?.traits?.ci?.value ?? []));
    const added = new Set(Array.from(flag(actor, 'shiAddedCi') ?? []));
    let changed = false;
    if (b) {
      for (const s of ['charmed', 'frightened']) {
        if (!ci.has(s)) {
          ci.add(s);
          added.add(s);
          changed = true;
        }
      }
    } else if (added.size) {
      for (const s of added) {
        ci.delete(s);
        changed = true;
      }
      added.clear();
    }
    if (changed) {
      await actor.update({ 'system.traits.ci.value': Array.from(ci) });
      await setFlag(actor, 'shiAddedCi', Array.from(added));
    }
  }
}

async function updateKizunaEffect(actor, stacks) {
  if (!authority() || !actor) return;
  const labelPrefix = '手足之情';
  const old = actor.effects?.filter((e) => String(e.name ?? '').startsWith(labelPrefix)) ?? [];
  if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old.map((e) => e.id));
  if (stacks <= 0) return;

  const changes = [
    ['system.attributes.ac.bonus', `+${stacks}`, 'add'],
    ['system.bonuses.mwak.attack', `+${stacks}`, 'add'],
  ];
  if (shiRole(actor) === 'tenma') {
    changes.push(['system.attributes.movement.walk', `+${stacks * 10}`, 'add']);
  }
  await effect(actor, `${labelPrefix}（${stacks} 层）`, changes);
}

export async function addKizunaStack(actor, fallenName = '四协会友军') {
  if (!authority() || !isShi(actor)) return;
  const cur = Math.max(0, Number(flag(actor, 'kizunaStacks') ?? 0));
  if (cur >= 2) return;
  const next = cur + 1;
  await setFlag(actor, 'kizunaStacks', next);
  await updateKizunaEffect(actor, next);
  if (shiRole(actor) === 'yujin') {
    await tempHp(actor, 20);
    await chat(actor, `<strong>手足之情（${next} 层）</strong>：目睹 <strong>${fallenName}</strong> 倒下！获得 <span style="color:#00998C">20 临时生命值</span>，命中与 AC <strong>+${next}</strong>，偷袭提升至 <strong>${10 + 2 * next}d6</strong>。`);
  } else {
    const extra = shiRole(actor) === 'tenma' ? `、移速 <strong>+${next * 10} 尺</strong>` : '';
    await chat(actor, `<strong>手足之情（${next} 层）</strong>：目睹 <strong>${fallenName}</strong> 倒下！命中与 AC <strong>+${next}</strong>${extra}，偷袭额外 <strong>+${2 * next}d4</strong>。`);
  }
}

export async function resetKizuna(actor) {
  if (!authority() || !actor) return;
  await setFlag(actor, 'kizunaStacks', 0);
  await updateKizunaEffect(actor, 0);
}

export async function cureLongTermInjury(actor) {
  if (!authority() || !isShi(actor)) return;
  await setFlag(actor, 'longTermInjuryCured', true);
  await chat(actor, `<strong>长期损伤已治愈</strong>：${actor.name} 的 HP 恢复上限已解除，现在可恢复至最大生命值（${actor.system?.attributes?.hp?.max ?? '?'}）。`);
}

export async function triggerRelentlessGrit(actor) {
  if (!authority() || !actor || !has(actor, 'shi-valentin-relentless-grit')) return false;
  if (flag(actor, 'shiRelentlessUsed')) return false;
  await setFlag(actor, 'shiRelentlessUsed', true);
  const feat = feature(actor, 'shi-valentin-relentless-grit');
  if (feat) await feat.update({ 'system.uses.spent': 1 });
  await chat(actor, '<strong>死战不屈（1/日）</strong>：瓦伦汀强撑一口恶气，生命值改为保留 <strong>1 HP</strong>！');
  return true;
}

async function handleCureSpellCheck(sourceItem, targetList) {
  if (!authority() || !sourceItem || sourceItem.type !== 'spell') return;
  if (!CURE_SPELL_RE.test(sourceItem.name ?? '')) return;
  for (const t of targetList) {
    const a = tokenActor(t);
    if (!a || !isShi(a) || flag(a, 'longTermInjuryCured')) continue;
    const ok = await confirm('治疗长期损伤', `是否判定「${sourceItem.name}」治愈了 ${a.name} 的长期损伤并解除 HP 上限？`);
    if (ok) await cureLongTermInjury(a);
  }
}

async function restoreYujinLegAct(actor, reason = '过度呼吸') {
  if (!authority() || !actor) return;
  const leg = actor.system?.resources?.legact;
  const max = Number(leg?.max ?? 2);
  const hasSpent = Boolean(leg && Object.prototype.hasOwnProperty.call(leg, 'spent'));
  const spent = hasSpent ? Number(leg.spent ?? 0) : Math.max(0, max - Number(leg?.value ?? max));
  const cur = Number(leg?.value ?? Math.max(0, max - spent));
  if (cur >= 3) return;
  const nextValue = Math.min(3, cur + 1);
  if (!hasSpent) {
    await actor.update({ 'system.resources.legact.value': nextValue });
  } else if (spent > 0) {
    await actor.update({ 'system.resources.legact.spent': Math.max(0, spent - 1) });
  } else if (max < 3) {
    if (flag(actor, 'shiLegactBaseMax') == null) await setFlag(actor, 'shiLegactBaseMax', max);
    await actor.update({ 'system.resources.legact.max': Math.min(3, max + 1) });
  } else return;
  await chat(actor, `<strong>${reason}</strong>：柳真强行压榨肺活量，恢复 <strong>1 点传奇动作</strong>（当前 <strong>${nextValue}</strong> 点）。`);
}

async function restoreYujinLegActBaseMax(actor) {
  if (!authority() || shiRole(actor) !== 'yujin') return;
  const saved = flag(actor, 'shiLegactBaseMax');
  if (saved == null) return;
  const baseMax = Number(saved);
  const leg = actor.system?.resources?.legact;
  if (Number.isFinite(baseMax) && Number(leg?.max ?? baseMax) > baseMax) {
    const changes = { 'system.resources.legact.max': baseMax };
    if (leg.spent < 0 || leg.spent > baseMax) {
      changes['system.resources.legact.spent'] = Math.max(0, Math.min(baseMax, leg.spent));
    }
    await actor.update(changes);
  }
  await setFlag(actor, 'shiLegactBaseMax', null);
}

function findYujin() {
  const tokens = globalThis.canvas?.tokens;
  const yujin = actor => actor && shiRole(actor) === 'yujin';
  return tokens?.controlled?.find(t => yujin(t.actor))?.actor ??
    tokens?.placeables?.find(t => yujin(t.actor))?.actor ?? game.actors?.find(yujin) ?? null;
}

function resolveBodTargets(explicitTargets) {
  const entries = new Map();
  for (const t of explicitTargets ?? game.user?.targets ?? []) {
    const actor = tokenActor(t) ?? (t?.documentName === 'Actor' || t?.system ? t : null);
    if (!actor) continue;
    let token = null;
    if (t !== actor) {
      token = Object.hasOwn(t, 'token') && !t.document ? t.token : t.object ?? t;
    }
    const key = token?.document?.uuid ?? token?.uuid ?? actor.uuid ?? actor.id;
    entries.set(key, { actor, token });
  }
  return [...entries.values()];
}

async function settleBod(actor, die, victims, settleDamage) {
  if (!Number.isInteger(Number(die)) || Number(die) < 1 || Number(die) > 4) {
    return { roll: die, bits: '', triggered: false, targets: [] };
  }
  die = Number(die);
  const bits = bodBinaryBits(die).join('');
  const triggered = die === 4;
  const outcome = triggered ? '斩断生死！额外 45 点力场伤害，DC 19 体质豁免失败则震慑 1 轮。'
    : '界限未破。柳真可立即免费移动 15 尺，不触发借机攻击。';
  const content = `<strong>生死界限 · ${bits}（原生 1d4 = ${die}）</strong><br>${outcome}`;
  const settled = [];
  if (authority()) {
    await chat(actor, content);
    if (triggered && settleDamage) {
      for (const entry of resolveBodTargets(victims)) {
        await damage(entry.token ?? entry.actor, 45, 'force', actor);
        const saved = await save(entry.actor, 'con', 19);
        if (!saved) await applyNativeStatus(entry.actor, 'stunned', 1);
        settled.push(entry.actor);
      }
    }
  } else {
    await ChatMessage.create({ content: `<div class="pm5e-card">${content}</div>` });
  }
  return { roll: die, bits, triggered, targets: settled };
}

export async function rollBoundaryOfDeath(actor = null, {
  forcedRoll = null, targets: explicitTargets = null, settleDamage = true, consumeOverbreathing = true
} = {}) {
  const activeActor = actor ?? findYujin();
  const victims = [...(explicitTargets ?? game.user?.targets ?? [])];
  const die = game.user?.isGM && Number.isInteger(forcedRoll) && forcedRoll >= 1 && forcedRoll <= 4
    ? forcedRoll : await roll('1d4');
  try {
    await broadcastBoundaryOfDeathVfx(die, { actorName: activeActor?.name ?? '柳真' });
  } catch (err) {
    console.warn('[pm-homebrew-5e] 生死界限演出', err);
  }
  if (consumeOverbreathing && activeActor && shiRole(activeActor) === 'yujin') {
    await restoreYujinLegAct(activeActor, '过度呼吸');
  }
  return settleBod(activeActor, die, victims, settleDamage);
}

// Share the in-flight roll as well as the result across repeated or overlapping hooks.
function revealBod(workflow, actor) {
  return workflow.pmBodReveal ??= (async () => {
    if (workflow.pmBodResult !== undefined) return;
    const die = await roll('1d4');
    workflow.pmBodResult = die;
    try {
      await broadcastBoundaryOfDeathVfx(die, { actorName: actor.name });
    } catch (err) {
      console.warn('[pm-homebrew-5e] 生死界限演出', err);
    }
  })();
}

export function registerShi() {
  game.pmHomebrew.automations.set('shi-bod-roll', rollBoundaryOfDeath);
  game.pmHomebrew.automations.set('shi-bod-vfx', playBoundaryOfDeathVfx);

  Hooks.on('chatMessage', (_log, text) => {
    const match = /^\/(?:bod|生死界限)(?:\s+([1-4]))?$/i.exec(text.trim());
    if (!match) return;
    Promise.resolve().then(() => {
      const actor = globalThis.canvas?.tokens?.controlled?.[0]?.actor ?? findYujin();
      return rollBoundaryOfDeath(actor, {
        forcedRoll: match[1] ? Number(match[1]) : null,
        settleDamage: Boolean(game.user?.isGM && game.user?.targets?.size),
        consumeOverbreathing: Boolean(game.user?.isGM && actor && shiRole(actor) === 'yujin')
      });
    }).catch(err => {
      console.error(`[${ID}] 生死界限`, err);
      ui.notifications.error('生死界限执行失败，请检查控制台。');
    });
    return false;
  });

  on('midi-qol.preDamageRoll', async workflow => {
    const actor = source(workflow);
    if (!actor || !isShi(actor) || keyOf(workflow?.item) !== 'shi-yujin-boundary-of-death') return;
    if (hitTargets(workflow).length) await revealBod(workflow, actor);
  }, '柳真·生死界限演出');

  game.pmHomebrew.automations.set('shi-cure-injury', cureLongTermInjury);
  game.pmHomebrew.automations.set('shi-kizuna-add', addKizunaStack);
  game.pmHomebrew.automations.set('shi-kizuna-reset', resetKizuna);
  game.pmHomebrew.automations.set('shi-valentin-relentless-grit', triggerRelentlessGrit);

  // 1. Long-term injury HP cap enforcement + Bloodied tracking + Kizuna trigger
  Hooks.on('preUpdateActor', (actor, changes) => {
    if (!isShi(actor)) return;
    if (!flag(actor, 'longTermInjuryCured')) {
      const nextHp = changes?.system?.attributes?.hp?.value;
      const cap = Number(flag(actor, 'longTermInjuryCap') ?? 0);
      if (nextHp !== undefined && cap > 0 && Number(nextHp) > cap) {
        changes.system.attributes.hp.value = cap;
        if (authority()) {
          queueMicrotask(() => {
            ui.notifications?.info(`${actor.name} 受长期损伤限制，HP 无法超过 ${cap}（需医疗术/再生术/高等医疗术/祈愿术）。`);
          });
        }
      }
    }
  });

  on('updateActor', async (actor, changes) => {
    if (!isShi(actor)) return;
    if (changes?.system?.attributes?.hp?.value !== undefined) {
      await syncBloodiedPassives(actor);
    }
  }, '四协会·浴血状态同步');

  Hooks.on('preUpdateActor', (actor, changes) => {
    // Capture transition from >0 HP to <=0 HP for Kizuna before update commits
    if (!isShi(actor)) return;
    const prevHp = Number(actor.system?.attributes?.hp?.value ?? 0);
    const nextHp = changes?.system?.attributes?.hp?.value;
    if (nextHp === undefined || prevHp <= 0 || Number(nextHp) > 0) return;
    if (shiRole(actor) === 'valentin' && !flag(actor, 'shiRelentlessUsed')) return;
    queueMicrotask(async () => {
      if (!authority()) return;
      try {
        const squadTokens = (canvas?.tokens?.placeables ?? []).filter((t) => {
          const a = t.actor;
          return a && a.id !== actor.id && isShi(a) && Number(a.system?.attributes?.hp?.value ?? 0) > 0;
        });
        for (const t of squadTokens) {
          await setFlag(t.actor, 'shiAllyDownRound', roundId());
          await addKizunaStack(t.actor, actor.name);
        }
      } catch (err) {
        console.error('[pm-homebrew-5e] 四协会·手足之情触发', err);
      }
    });
  });

  on('dnd5e.restCompleted', async (actor) => {
    if (!isShi(actor)) return;
    await restoreYujinLegActBaseMax(actor);
    if (!flag(actor, 'longTermInjuryCured')) {
      const cap = Number(flag(actor, 'longTermInjuryCap') ?? 0);
      if (cap > 0 && Number(actor.system?.attributes?.hp?.value ?? 0) > cap) {
        await actor.update({ 'system.attributes.hp.value': cap });
      }
      await chat(actor, `<strong>长期损伤</strong>：休息无法使 ${actor.name} 的 HP 恢复至 <strong>${cap}</strong> 以上。需使用<em>医疗术</em>、<em>再生术</em>、<em>高等医疗术</em>或<em>祈愿术</em>治愈。`);
    }
  }, '四协会·休息上限提示');

  // 2. Turn tracking for Tenma's 呼吸调息
  on('pm5e.turnStart', async (actor) => {
    if (!isShi(actor)) return;
    await restoreYujinLegActBaseMax(actor);
    await syncBloodiedPassives(actor);
    if (shiRole(actor) === 'tenma') {
      await setFlag(actor, 'tenmaAttackedThisTurn', false);
    }
  }, '四协会·回合开始');

  on('pm5e.turnEnd', async (actor) => {
    if (!isShi(actor) || shiRole(actor) !== 'tenma') return;
    if (!flag(actor, 'tenmaAttackedThisTurn')) {
      await tempHp(actor, 10);
      await chat(actor, '<strong>呼吸调息</strong>：天满本回合未执行攻击动作，获得 <span style="color:#00998C">10 临时生命值</span>。');
    }
  }, '天满·呼吸调息');

  // 3. Pre-attack automation (advantage grants & tracking)
  on('midi-qol.preAttackRoll', async (workflow) => {
    const actor = source(workflow);
    if (!actor || !isShi(actor)) return;
    const itemKey = keyOf(workflow?.item);

    if (shiRole(actor) === 'tenma') {
      await setFlag(actor, 'tenmaAttackedThisTurn', true);
    }
    if (itemKey === 'shi-yujin-flying-sword') {
      workflow.advantage = true;
    }
    if (itemKey === 'shi-tenma-flashing-strike') {
      const walk = Number(actor.system?.attributes?.movement?.walk ?? 0);
      if (walk >= 50) workflow.advantage = true;
    }
  }, '四协会·攻击前判定');

  // 4. Crit 19-20 check for Yujin & Valentin
  on('midi-qol.AttackRollComplete', async (workflow) => {
    const actor = source(workflow);
    if (!actor || !isShi(actor)) return;
    const role = shiRole(actor);
    const shouldCrit19 = role === 'yujin' || (role === 'valentin' && isBloodied(actor));
    if (!shouldCrit19 || workflow.isCritical) return;
    const d20Term = workflow.attackRoll?.dice?.find?.((d) => d.faces === 20);
    const natural = Number(d20Term?.total ?? d20Term?.results?.[0]?.result ?? 0);
    if (natural >= 19) workflow.isCritical = true;
  }, '四协会·重击阈值19');

  // 5. Sneak Attack (once per turn) & Wrathful Counter bonus
  on('midi-qol.DamageRollComplete', async (workflow) => {
    const actor = source(workflow);
    if (!actor || !isShi(actor)) return;
    const itemKey = keyOf(workflow?.item);
    const hit = hitTargets(workflow);
    if (!hit.length) return;

    // Valentin 愤怒回斩 bonus if an ally fell this round
    if (itemKey === 'shi-valentin-wrathful-counter') {
      if (flag(actor, 'shiAllyDownRound') === roundId()) {
        for (const t of hit) {
          await extraDamage(workflow, t, '2d8', 'slashing', '愤怒回斩·同伴倒下');
        }
      }
      return;
    }

    if (isExcludedFromSneak(workflow)) return;
    const target = hit[0];
    const qualified = !workflow.disadvantage && (
      workflow.advantage ||
      isBloodied(actor) ||
      hasAdjacentAlly(actor, target)
    );
    if (!qualified) return;
    const formula = getSneakFormula(actor);
    if (!formula) return;
    if (!(await once(actor, 'shiSneak', turnId()))) return;
    const dmgType = shiRole(actor) === 'tenma' ? 'piercing' : 'slashing';
    const label = shiRole(actor) === 'valentin' ? '一刀毙命 / 偷袭' : '偷袭';
    await extraDamage(workflow, target, formula, dmgType, label);
  }, '四协会·偷袭结算');

  // 6. RollComplete special abilities & cure spell detection
  on('midi-qol.RollComplete', async (workflow) => {
    const actor = source(workflow);
    await handleCureSpellCheck(workflow?.item, targets(workflow));
    if (!actor || !isShi(actor)) return;

    const itemKey = keyOf(workflow?.item);
    const hit = hitTargets(workflow);

    // 柳真：疾风飞剑 -> +15 ft walk speed for 1 round
    if (itemKey === 'shi-yujin-flying-sword') {
      await effect(actor, '疾风飞剑·迅捷', [['system.attributes.movement.walk', '+15', 'add']], {
        rounds: 1,
        specialDuration: ['turnStart'],
      });
    }

    if (itemKey === 'shi-yujin-boundary-of-death') {
      if (workflow.pmBodSettled) return;
      workflow.pmBodSettled = true;
      if (hit.length) await revealBod(workflow, actor);
      await restoreYujinLegAct(actor, '过度呼吸');
      if (hit.length) await settleBod(actor, workflow.pmBodResult, hit, true);
    }

    // 天满：闪击战术 -> DC 17 DEX save -> 破绽暴露 (advantage on next attack against target)
    if (itemKey === 'shi-tenma-flashing-strike') {
      for (const t of hit) {
        const tActor = tokenActor(t);
        if (!tActor) continue;
        const ok = await save(tActor, 'dex', 17);
        if (!ok) {
          await effect(tActor, '闪击破绽', [['flags.midi-qol.grants.advantage.attack.all', '1', 'override']], {
            rounds: 1,
            specialDuration: ['isAttacked', 'turnStartSource'],
          });
          await chat(actor, `<strong>闪击战术</strong>：${tActor.name} 暴露破绽，下一次针对其的攻击具有优势！`);
        }
      }
    }

    // 瓦伦汀：极意之剑 -> DC 17 STR save -> push 10ft & prone + ALWAYS 10 recoil (min 1 HP)
    if (itemKey === 'shi-valentin-desperate-cleave') {
      for (const t of hit) {
        const tActor = tokenActor(t);
        if (!tActor) continue;
        const ok = await save(tActor, 'str', 17);
        if (!ok) {
          await applyNativeStatus(tActor, 'prone', 0);
          await chat(actor, `<strong>极意之剑</strong>：${tActor.name} 被震退 <strong>10 尺</strong>并陷入<strong>倒地</strong>！`);
        }
      }
      await hp(actor, -10, { floor: 1 });
      await chat(actor, '<strong>极意之剑 · 旧伤崩裂</strong>：瓦伦汀承受 <strong>10 点不可减免透支伤害</strong>（最低保留 1 HP）。');
    }

    // Utility activities (stable aim / flying sword dash / reckless rush)
    const { actId, actName } = getActivityMeta(workflow);
    if (itemKey === 'shi-yujin-cunning-action' && (actId === ACT_STEADY_AIM || /稳定瞄准/.test(actName))) {
      await effect(actor, '稳定瞄准', [
        ['system.attributes.movement.walk', '0', 'override'],
        ['flags.midi-qol.advantage.attack.all', '1', 'override'],
      ], { rounds: 1, specialDuration: ['1Attack', 'turnEnd'] });
    }
    if (itemKey === 'shi-tenma-flying-sword' && (actId === ACT_TENMA_DASH || /高速游走/.test(actName))) {
      await effect(actor, '飞剑突进·迅捷', [['system.attributes.movement.walk', '+20', 'add']], {
        rounds: 1,
        specialDuration: ['turnEnd'],
      });
    }
    if (itemKey === 'shi-valentin-cunning-rush') {
      if (await confirm('舍命死斗', '是否同时开启「舍命死斗」（本回合近战攻击优势，敌方攻击亦具优势）？')) {
        await effect(actor, '舍命死斗', [
          ['flags.midi-qol.advantage.attack.mwak', '1', 'override'],
          ['flags.midi-qol.grants.advantage.attack.all', '1', 'override'],
        ], { rounds: 1, specialDuration: ['turnStart'] });
      }
    }
  }, '四协会·技能结算');

  // 7. Native dnd5e fallback for worlds without Midi-QOL (utility activities + cure spell prompt)
  on('dnd5e.postUseActivity', async (activity) => {
    const item = activity?.item;
    const actor = item?.actor;
    if (!item || !actor) return;
    if (!active('midi-qol')) {
      const targetTokens = Array.from(game.user?.targets ?? []);
      await handleCureSpellCheck(item, targetTokens);
    }
    if (!isShi(actor)) return;
    const itemKey = keyOf(item);
    const actId = activity?._id ?? activity?.id ?? '';
    const actName = String(activity?.name ?? '');

    if (shiRole(actor) === 'tenma' && activity?.type === 'attack') {
      await setFlag(actor, 'tenmaAttackedThisTurn', true);
    }
    if (!active('midi-qol')) {
      if (itemKey === 'shi-yujin-boundary-of-death') {
        await rollBoundaryOfDeath(actor, { targets: Array.from(game.user?.targets ?? []) });
      }
      if (itemKey === 'shi-yujin-cunning-action' && (actId === ACT_STEADY_AIM || /稳定瞄准/.test(actName))) {
        await effect(actor, '稳定瞄准', [['system.attributes.movement.walk', '0', 'override']], { rounds: 1 });
      }
      if (itemKey === 'shi-tenma-flying-sword' && (actId === ACT_TENMA_DASH || /高速游走/.test(actName))) {
        await effect(actor, '飞剑突进·迅捷', [['system.attributes.movement.walk', '+20', 'add']], { rounds: 1 });
      }
      if (itemKey === 'shi-valentin-desperate-cleave') {
        await hp(actor, -10, { floor: 1 });
      }
    }
  }, '四协会·原生回退');

  // 8. Reaction damage-halving prompt (柳真 直觉闪避 & 天满 残影卸力)
  on('midi-qol.preTargetDamageApplication', async (token, damageItem) => {
    const actor = tokenActor(token);
    if (!actor || !isShi(actor)) return;
    const role = shiRole(actor);
    if (role !== 'yujin' && role !== 'tenma') return;
    const incoming = Number(damageItem?.hpDamage ?? damageItem?.appliedDamage ?? 0);
    if (incoming <= 0) return;
    if (!(await once(actor, 'shiDodgeReaction', roundId()))) return;
    const label = role === 'yujin' ? '直觉闪避' : '残影卸力';
    const extra = role === 'tenma' ? '并立刻移动 10 尺（不触发借机）' : '';
    const useIt = await confirm(label, `${actor.name} 即将受到 ${incoming} 点伤害，是否使用反应「${label}」使其减半${extra}？`);
    if (useIt) {
      const halved = Math.floor(incoming / 2);
      if (damageItem.hpDamage !== undefined) damageItem.hpDamage = halved;
      if (damageItem.appliedDamage !== undefined) damageItem.appliedDamage = halved;
      await chat(actor, `<strong>${label}</strong>：${actor.name} 将本次伤害减半至 <strong>${halved}</strong>${extra ? `，${extra}` : ''}！`);
    }
  }, '四协会·反应减伤');

  // 9. Valentin 死战不屈 on Midi zeroHP path
  on('pm5e.zeroHP', async (actor, damageItem) => {
    if (!isShi(actor) || shiRole(actor) !== 'valentin') return;
    if (!has(actor, 'shi-valentin-relentless-grit') || flag(actor, 'shiRelentlessUsed')) return;
    const ok = await triggerRelentlessGrit(actor);
    if (ok && damageItem) {
      const curHp = Number(actor.system?.attributes?.hp?.value ?? 1);
      const maxAllowed = Math.max(0, curHp - 1);
      if (damageItem.hpDamage !== undefined) damageItem.hpDamage = maxAllowed;
      if (damageItem.appliedDamage !== undefined) damageItem.appliedDamage = maxAllowed;
    }
  }, '瓦伦汀·死战不屈');

  // Silence unused-import warning if tokenDoc is needed by callers later
  void tokenDoc;
}
