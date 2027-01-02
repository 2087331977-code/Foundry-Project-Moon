import {ID, active, authority, chat, clearEffect, damage, effect, feature, keyOf, on,
  roll, source, targets, tempHp, weapon} from '../utils.mjs';

const shin = '心·钴蓝视野';
const spiral = '螺旋弹（禁疗/断专注）';
const burning = '龙息弹（点燃）';
const bullets = ['spectrum-nikita-spiral','spectrum-nikita-stun','spectrum-nikita-dragon'];

function remaining(actor,key) {
  const uses = feature(actor,key)?.system?.uses;
  return Math.max(0,Number(uses?.max ?? 0) - Number(uses?.spent ?? 0));
}

export function countRemainingSpecialBullets(actor) {
  return bullets.reduce((sum,key) => sum + remaining(actor,key),0);
}

function enabled(actor,name) {
  return actor?.effects?.find(e => e.name === name && !e.disabled && !e.isSuppressed && !e.isExpired);
}

// These four activities use fixed DCs, independent of spellcasting bonuses.
function cobaltUpdates(actor,from,to,ids) {
  const updates = [];
  for (const key of [...bullets,'spectrum-nikita-suppress']) {
    const item = feature(actor,key);
    const activities = item?.system.activities;
    for (const act of activities?.contents ?? Object.values(activities ?? {})) {
      if (ids && !ids.includes(act._id)) continue;
      if (act.type === 'save' && act.save.dc.formula === from && item.id) {
        updates.push({id:act._id,patch:{_id:item.id,['system.activities.'+act._id+'.save.dc.formula']:to}});
      }
    }
  }
  return updates;
}

async function restoreDC(actor,entry) {
  const ids = entry.flags?.[ID]?.cobaltActivities;
  if (!ids?.length || !actor) return;
  const changes = cobaltUpdates(actor,'22','20',ids);
  if (changes.length) await actor.updateEmbeddedDocuments('Item',changes.map(c => c.patch));
}

export async function activateShinCobalt(actor) {
  if (!authority() || enabled(actor,shin)) return;
  const changes = cobaltUpdates(actor,'20','22');
  await effect(actor,shin,[['system.attributes.ac.bonus','2']],{
    origin:actor.uuid,flags:{shinCobaltActive:true,cobaltActivities:changes.map(c => c.id)}
  });
  if (changes.length) await actor.updateEmbeddedDocuments('Item',changes.map(c => c.patch));
}

export async function clearShinCobalt(actor) {
  if (!authority()) return;
  const entry = actor.effects.find(e => e.flags?.[ID]?.shinCobaltActive);
  if (!entry) return;
  await restoreDC(actor,entry);
  await clearEffect(actor,shin);
}

const applied = new WeakSet();
async function cobaltDamage(workflow) {
  const actor = source(workflow);
  const key = keyOf(workflow.item);
  if (!enabled(actor,shin) || applied.has(workflow) || workflow.hitTargets?.size === 0) return;
  if (workflow.activity?.type && workflow.activity.type !== 'attack') return;
  if (!weapon(workflow) && !bullets.includes(key) && key !== 'spectrum-nikita-followup') return;
  const formula = '3d6[force]';
  if (!workflow.setDamageRolls || !workflow.damageRolls?.length) {
    return {damageRoll:formula,flavor:shin};
  }
  applied.add(workflow);
  const DamageRoll = CONFIG.Dice.DamageRoll;
  const bonus = await new DamageRoll(formula,{},{
    type:'force',flavor:shin,critical:!!workflow.isCritical
  }).evaluate();
  await workflow.setDamageRolls([...workflow.damageRolls,bonus]);
}

async function complete(workflow) {
  const actor = source(workflow);
  const key = keyOf(workflow.item);
  if (!actor || !key?.startsWith('spectrum-')) return;
  const origin = actor.uuid;
  if (key === 'spectrum-nikita-shin') return activateShinCobalt(actor);
  if (key === 'spectrum-nikita-deflect') {
    await effect(actor,'棱镜偏折',[['system.attributes.ac.bonus','5']],{
      origin,turns:1,specialDuration:['turnEnd']
    });
    return chat(actor,'棱镜偏折：仅本次攻击 AC +5，结算后移除。若失手，可命令一名可见且自愿的友军移动 30 尺并进行一次近战武器攻击。');
  }
  if (key === 'spectrum-balannikov-shockwave') return tempHp(actor,15);
  if (key === 'spectrum-anton-hack') {
    for (const {actor:target} of targets(workflow)) {
      const passive = target.system.skills?.prc?.passive ?? '未知';
      await effect(target,'已被骇入（光谱事务所）',[],{origin});
      await chat(actor,`骇入：黑客工具（奥术）对抗 ${target.name} 的被动察觉 ${passive}。已标记，若检定失败请移除标记并可重掷反追踪。离开范围或主动解除时移除。`);
    }
    return;
  }
  if (workflow.activity?.type === 'attack') return;
  for (const {actor:target} of workflow.failedSaves ?? []) {
    if (!target) continue;
    if (key === 'spectrum-anton-jam') {
      await effect(target,'信号断联',[],{origin,rounds:1,specialDuration:['turnStartSource']});
    } else if (key === bullets[0]) {
      await effect(target,spiral,[],{origin,seconds:3600,flags:{dc:enabled(actor,shin)?22:20}});
    } else if (key === bullets[1]) {
      await effect(target,'震撼弹（麻痹）',[],{
        origin,statuses:['paralyzed'],rounds:1,specialDuration:['turnEndSource']
      });
    } else if (key === bullets[2]) {
      await effect(target,burning,[
        ['flags.midi-qol.disadvantage.attack.all','1','override'],
        ['flags.midi-qol.disadvantage.ability.save.all','1','override']
      ],{origin,seconds:3600,flags:{dc:enabled(actor,shin)?22:20}});
    }
  }
}

export function registerSpectrum() {
  on('deleteActiveEffect',entry => {
    if (entry.flags?.[ID]?.shinCobaltActive) return restoreDC(entry.parent,entry);
  });
  on('pm5e.turnEnd',async actor => {
    if (!remaining(actor,'spectrum-nikita-shin') || enabled(actor,shin)) return;
    const count = countRemainingSpecialBullets(actor);
    if (count <= 1) await chat(actor,`剩余特殊弹 ${count} 颗，可激活心·钴蓝视野。`);
  });
  on('pm5e.turnStart',async actor => {
    const wound = enabled(actor,spiral);
    if (wound) await chat(actor,`螺旋弹：无法治疗或专注。可重掷 DC ${wound.flags[ID].dc} 体质豁免，成功移除。`);
    const fire = enabled(actor,burning);
    if (!fire) return;
    const amount = await roll('3d6');
    await damage(actor,amount,'fire');
    await chat(actor,`龙息弹：受到 3d6（${amount}）火焰伤害。攻击和豁免具有劣势，可用动作重掷 DC ${fire.flags[ID].dc} 敏捷豁免扑灭。`);
  });
  on('midi-qol.DamageBonusRoll',cobaltDamage);
  on('midi-qol.DamageRollComplete',cobaltDamage);
  on('midi-qol.RollComplete',complete);
  on('dnd5e.postUseActivity',activity => {
    if (!active('midi-qol')) return complete({activity,item:activity.item,targets:game.user.targets});
  });
}
