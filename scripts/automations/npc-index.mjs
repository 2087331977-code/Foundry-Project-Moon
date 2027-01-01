import { ID, active, authority, on, flag, setFlag, keyOf, once, roundId, chat, effect, clearEffect, safeDeleteEffects,
  save, tempHp, extraDamage, augmentRoll, hitTargets, source } from '../utils.mjs';
import { INDEX_ICON_PATH, UNLOCK_STAGE_ICONS, DEFAULT_PRESCRIPT_MARK_IMAGE, getPrescriptMarkConfig } from '../vfx/index-mark-config.mjs';
import { registerPrescriptMarkOverlay, broadcastPrescriptMarkRefresh, isTokenPrescriptTarget } from '../vfx/index-mark-overlay.mjs';
export { isTokenPrescriptTarget };

const tokens = () => globalThis.canvas?.tokens?.placeables ?? [];
const role = actor => flag(actor, 'indexRole') ?? actor?.flags?.[ID]?.indexRole;
const living = token => Number(token.actor?.system?.attributes?.hp?.value ?? 0) > 0;
const squad = () => tokens().filter(token => role(token.actor) && living(token));
const proxy = actor => ['apprentice','mordecai'].includes(role(actor));
const stages = ['', '解放-I', '解放-II', '解放-III'];
const markName = '指令的印记';
const blessing = '织机运转·指令加持';
const lost = '织机中断·失联动摇';
const disabled = ['incapacitated','stunned','paralyzed','petrified','unconscious','dead'];
const hasStatus = (actor, status) => actor.statuses?.has(status) || actor.effects?.some(entry => !entry.disabled && entry.statuses?.has?.(status));
const warn = message => globalThis.ui?.notifications?.warn(message);
let lastIssuedRound;
const docOf = token => token?.document ?? token;
let opQueue = Promise.resolve();
function enqueue(task) {
  const run = opQueue.then(task,task);
  opQueue = run.catch(() => {});
  return run;
}

async function clearStatus(actor,status) {
  if (!actor?.statuses?.has?.(status)) return;
  try {
    await actor.toggleStatusEffect?.(status,{active:false});
  } catch (err) {
    if (!/does not exist/i.test(String(err?.message ?? err))) throw err;
  }
}

export const clearPrescriptTargets = (...args) => enqueue(() => _clearPrescriptTargets(...args));
export const setPrescriptTargetToken = (...args) => enqueue(() => _setPrescriptTargetToken(...args));
export const issueRandomPrescriptTarget = (...args) => enqueue(() => _issueRandomPrescriptTarget(...args));
export const syncIndexLoomState = (...args) => enqueue(() => _syncIndexLoomState(...args));
export const setLoomOnline = (...args) => enqueue(() => _setLoomOnline(...args));
export const setUnlockStage = (...args) => enqueue(() => _setUnlockStage(...args));
export const advanceUnlockStage = (...args) => enqueue(() => _advanceUnlockStage(...args));

export function isLoomOnline(sceneTokens = tokens()) {
  return sceneTokens.some(({actor}) => role(actor) === 'moirai' && living({actor}) &&
    flag(actor,'loomOffline') !== true && !disabled.some(status => hasStatus(actor,status)));
}

async function _clearPrescriptTargets({announce = true} = {}) {
  if (!authority()) return;
  lastIssuedRound = null;
  for (const token of tokens()) {
    const status = 'pm5e-prescript-target';
    const ids = token.actor?.effects?.filter(entry => entry.name === markName ||
      entry.statuses?.has?.(status) || entry.flags?.[ID]?.prescriptTarget).map(entry => entry.id) ?? [];
    if (!ids.length && !isTokenPrescriptTarget(token)) continue;
    await docOf(token)?.setFlag?.(ID,'prescriptTarget',false);
    await safeDeleteEffects(token.actor,ids);
    if (!ids.length) await clearStatus(token.actor,status);
  }
  if (announce) broadcastPrescriptMarkRefresh();
}

async function _setPrescriptTargetToken(token) {
  if (!authority() || !token?.actor) return null;
  await _clearPrescriptTargets({announce:false});
  await docOf(token)?.setFlag?.(ID,'prescriptTarget',true);
  await effect(token.actor,markName,[],{img:getPrescriptMarkConfig().imagePath, statuses:['pm5e-prescript-target'], flags:{prescriptTarget:true}});
  lastIssuedRound = roundId();
  broadcastPrescriptMarkRefresh();
  return token;
}

async function _issueRandomPrescriptTarget({moirai = null, force = false, rng = Math.random} = {}) {
  if (!authority()) return null;
  if (!force && !isLoomOnline()) {
    warn('莫伊莱的织机已中断。');
    return null;
  }
  const pool = tokens().filter(token => living(token) && !docOf(token)?.hidden && !role(token.actor));
  if (!force && lastIssuedRound === roundId()) {
    const existing = pool.find(isTokenPrescriptTarget);
    if (existing) return existing;
  }
  const party = pool.filter(token => docOf(token)?.disposition === 1 || token.actor.hasPlayerOwner);
  const candidates = party.length ? party : pool;
  if (!candidates.length) {
    await _clearPrescriptTargets();
    return null;
  }
  const chosen = candidates[Math.floor(rng() * candidates.length)];
  await _setPrescriptTargetToken(chosen);
  const name = String(chosen.name ?? chosen.actor.name).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  await chat(moirai ?? squad().find(token => role(token.actor) === 'moirai')?.actor ?? chosen.actor,
    '<strong>指令纺织机 · 派发指令</strong>：本轮随机选定 <strong>'+name+'</strong> 为<strong>【指令目标】</strong>！');
  return chosen;
}

const immunity = status => ['system.traits.ci.value',status,'add'];
const passives = {
  proselyte: [['system.attributes.senses.blindsight','30','upgrade'], immunity('frightened')],
  apprentice: [['system.attributes.senses.blindsight','10','upgrade'], immunity('frightened'), immunity('charmed')],
  mordecai: [['system.traits.dr.value','force','add'], immunity('charmed')]
};
async function maintain(actor, label, enabled, changes) {
  if (!enabled) return clearEffect(actor,label);
  if (!actor.effects.some(entry => entry.name === label && !entry.disabled)) await effect(actor,label,changes,{img:INDEX_ICON_PATH});
}
async function _syncIndexLoomState() {
  if (!authority()) return;
  const online = isLoomOnline();
  if (!online) {
    await _clearPrescriptTargets({announce:false});
    broadcastPrescriptMarkRefresh();
  }
  for (const token of tokens()) {
    const actor = token.actor;
    const kind = role(actor);
    if (!passives[kind]) continue;
    await maintain(actor,blessing,online && living(token),passives[kind]);
    if (kind === 'proselyte') await maintain(actor,lost,!online && living(token),[['flags.midi-qol.disadvantage.ability.save.wis','1','override']]);
  }
  return online;
}
async function _setLoomOnline(online, moirai = null) {
  if (!authority()) return;
  const operators = [...new Set([moirai,...tokens().map(t => t.actor)].filter(a => a && role(a) === 'moirai'))];
  for (const actor of operators) await setFlag(actor,'loomOffline',!online);
  const running = await _syncIndexLoomState();
  if (running) await _issueRandomPrescriptTarget({force:true});
  if (operators.length) await chat(operators[0],running ? '织机运转已恢复' : '织机运转已中断');
  return running;
}

const clampStage = value => Math.max(0, Math.min(3, Math.trunc(Number(value) || 0)));
export function getUnlockStage(actor) {
  return proxy(actor) ? clampStage(flag(actor,'unlockStage')) : 0;
}
async function _setUnlockStage(actor, stage) {
  if (!proxy(actor) || !authority()) return 0;
  const next = clampStage(stage);
  await setFlag(actor,'unlockStage',next);
  for (const label of stages.slice(1)) await clearEffect(actor,label);
  if (next) {
    const changes = [['system.bonuses.mwak.attack',next === 3 ? '+2' : '+1','add']];
    if (next >= 2 || role(actor) === 'mordecai') changes.push(['system.attributes.movement.walk','+10','add']);
    await effect(actor,stages[next],changes,{img:UNLOCK_STAGE_ICONS[next],statuses:['pm5e-index-unlock-'+next]});
  }
  return next;
}
async function _advanceUnlockStage(actor) {
  return isLoomOnline() ? _setUnlockStage(actor,getUnlockStage(actor)+1) : getUnlockStage(actor);
}
const pending = new WeakSet();
export async function executePrescriptComplete(actor, targetToken, workflow = {actor}) {
  const kind = role(actor);
  if (!authority() || !passives[kind] || !isLoomOnline() || !isTokenPrescriptTarget(targetToken) || pending.has(actor)) return false;
  pending.add(actor);
  try {
    if (!await once(actor,'indexPrescriptDone',roundId())) return false;
    const [dice,type] = {proselyte:['3d8','piercing'], apprentice:['2d10','slashing'], mordecai:['4d8','force']}[kind];
    await extraDamage(workflow,targetToken,dice,type,'履行指令');
    if (kind === 'proselyte') await tempHp(actor,10);
    else await advanceUnlockStage(actor);
    await chat(actor,kind === 'proselyte' ? '指令完成，获得 10 临时生命值。' : '指令完成，解放 '+getUnlockStage(actor)+' 阶。');
    return true;
  } finally { pending.delete(actor); }
}

const activityId = workflow => workflow.activity?.id ?? workflow.activity?._id ?? workflow.activityId;
function blocked(workflow) {
  const key = keyOf(workflow.item);
  if (activityId(workflow) === 'pmmoireroll00001' && !isLoomOnline()) return '莫伊莱当前未处于【织机运转】状态，无法执行加急重织！';
  if (key?.startsWith('index-moirai-lair-') && !isLoomOnline()) return '莫伊莱当前未处于【织机运转】状态，无法激活纺织区巢穴动作！';
  if (key === 'index-mordecai-leg-command' && !isLoomOnline()) return '织机已中断，无法使用「指令号令」！';
  if ((key === 'index-mordecai-leg-sweep' || activityId(workflow) === 'pmmordcast000002') && getUnlockStage(source(workflow)) < 2)
    return '需达到【解放 2 阶】方可使用该招式！';
}
function gate(workflow) {
  const message = blocked(workflow);
  if (message) {
    warn(message);
    if (authority()) void chat(source(workflow),message);
    return false;
  }
}
async function failed(workflow, ability, dc, fallbackTokens = []) {
  if (workflow.targets?.size && workflow.failedSaves != null) return [...workflow.failedSaves];
  const pool = workflow.targets?.size ? [...workflow.targets] : fallbackTokens;
  const result = [];
  for (const token of pool) if (token.actor && !await save(token.actor,ability,dc)) result.push(token);
  return result;
}
function condition(actor,status) {
  const def = globalThis.CONFIG?.statusEffects?.find(entry => entry.id === status);
  return effect(actor,'食指 · '+status,[],{statuses:[status],img:def?.img,rounds:1});
}
async function moiraiAction(workflow,key,code,actor) {
  if (code === 'pmmoireloom00001') {
    const sceneMoirais = tokens().map(t => t.actor).filter(a => a && role(a) === 'moirai');
    const currentlyOffline = sceneMoirais.length
      ? sceneMoirais.every(a => flag(a, 'loomOffline') === true)
      : Boolean(flag(actor, 'loomOffline'));
    return setLoomOnline(currentlyOffline, actor);
  }
  if (code === 'pmmoireveil00001' || key === 'index-moirai-thread-retreat') {
    return effect(actor,'丝幕退避',[['flags.midi-qol.grants.disadvantage.attack.all','1','override']],
      {img:INDEX_ICON_PATH,rounds:1,specialDuration:['isAttacked','turnStart']});
  }
  if (!isLoomOnline()) return;
  if (code === 'pmmoireroll00001') {
    await issueRandomPrescriptTarget({moirai:actor,force:true});
    const eligible = token => living(token) && passives[role(token.actor)];
    let allies = [...(workflow.targets ?? [])].filter(eligible);
    if (!allies.length) allies = [...(globalThis.game?.user?.targets ?? [])].filter(eligible);
    if (!allies.length) allies = squad().filter(eligible);
    for (const ally of allies.slice(0,2)) await effect(ally.actor,'加急重织',[['system.bonuses.mwak.attack','+1d4','add']],
      {img:INDEX_ICON_PATH,specialDuration:['1Attack'],rounds:1});
    return;
  }
  if (!key?.startsWith('index-moirai-lair-')) return;
  await issueRandomPrescriptTarget({moirai:actor});
  if (key.endsWith('convergence')) {
    for (const {actor:ally} of squad()) {
      const statuses = ['frightened','charmed'];
      const ids = ally.effects.filter(entry => statuses.some(s => entry.statuses?.has?.(s))).map(entry => entry.id);
      await safeDeleteEffects(ally,ids);
      if (!ids.length) for (const status of statuses) await clearStatus(ally,status);
    }
    await chat(actor,'至多 3 名食指成员可免费向【指令目标】无借机移动 15 尺。');
  } else if (key.endsWith('snare')) {
    for (const token of await failed(workflow,'dex',16)) await condition(token.actor,'restrained');
  } else if (key.endsWith('echo')) {
    for (const {actor:ally} of squad()) if (passives[role(ally)]) await tempHp(ally,role(ally) === 'mordecai' ? 15 : 10);
    const enemies = tokens().filter(t => living(t) && !docOf(t)?.hidden && !role(t.actor));
    for (const token of await failed(workflow,'wis',16,enemies)) await effect(token.actor,'织机低语干扰',[
      ['flags.midi-qol.disadvantage.concentration','1','override'],
      ['flags.midi-qol.disadvantage.attack.opportunity','1','override']
    ],{rounds:1});
  }
}

async function complete(workflow) {
  const actor = source(workflow);
  const key = keyOf(workflow.item);
  const code = activityId(workflow);
  if (!role(actor)) return;
  const message = blocked(workflow);
  if (message) return chat(actor,message);
  if (role(actor) === 'moirai') return moiraiAction(workflow,key,code,actor);
  if (role(actor) !== 'mordecai') return;
  const stage = workflow.pmIndexStage ?? getUnlockStage(actor);
  if (code === 'pmmordcane000001') {
    for (const token of hitTargets(workflow)) if (!await save(token.actor,'con',18))
      await effect(token.actor,'铜首震麻（无法反应）',[['flags.midi-qol.noReaction','1','override']],{rounds:1,statuses:['reaction']});
  } else if (code === 'pmmordcast000001') {
    for (const token of await failed(workflow,'dex',18)) {
      if (stage) await extraDamage(workflow,token,stage*2+'d6','force','横扫清场');
      await executePrescriptComplete(actor,token,workflow);
    }
  } else if (code === 'pmmordcast000002') {
    for (const token of hitTargets(workflow)) {
      if (stage >= 3) await extraDamage(workflow,token,'2d12','force','定点审裁');
      if (!await save(token.actor,'con',18)) await condition(token.actor,isLoomOnline() ? 'stunned' : 'incapacitated');
    }
  } else if (code === 'pmmordlock000001') {
    await effect(actor,'镜光锁定',[['flags.midi-qol.advantage.attack.all','1','override']],{rounds:1,specialDuration:['1Attack','turnEnd']});
  } else if (key === 'index-mordecai-deflect') {
    await effect(actor,'长杖拨挡',[['system.attributes.ac.bonus','+5','add']],{rounds:1,specialDuration:['isAttacked','turnStart']});
  } else if (key === 'index-mordecai-leg-sweep') {
    for (const token of await failed(workflow,'str',18)) await token.actor.toggleStatusEffect('prone',{active:true});
  }
}

function beforeAttack(workflow) {
  const kind = role(source(workflow));
  if (!kind || !isLoomOnline() || ![...(workflow.targets ?? [])].some(isTokenPrescriptTarget)) return;
  if (kind === 'proselyte') workflow.pmIndexPlus2 = true;
  if (kind === 'apprentice') workflow.advantage = true;
  if (kind === 'mordecai') workflow.pmIndexMordecaiLock = true;
}
async function afterAttack(workflow) {
  const actor = source(workflow);
  if (!role(actor) || !workflow.attackRoll) return;
  if (workflow.pmIndexPlus2) await augmentRoll(workflow,'attack','2');
  const critical = () => {
    const die = workflow.attackRoll.dice?.find(die => die.faces === 20);
    if (getUnlockStage(actor) === 3 && Number(die?.total ?? die?.results?.[0]?.result) >= 19) workflow.isCritical = true;
  };
  critical();
  if (!workflow.pmIndexMordecaiLock || workflow.isCritical || !isLoomOnline()) return;
  const target = [...workflow.targets].find(isTokenPrescriptTarget);
  const previous = workflow.attackRoll;
  if (previous.total < target?.actor.system.attributes.ac.value && await once(actor,'mordecaiReroll',roundId())) {
    const rerolled = await new Roll(previous.formula,previous.data).evaluate();
    if (workflow.setAttackRoll) await workflow.setAttackRoll(rerolled);
    else workflow.attackRoll = rerolled;
    critical();
    await chat(actor,'宿命校准：末底改重投攻击检定！');
  }
}
async function afterDamage(workflow) {
  const actor = source(workflow);
  if (!passives[role(actor)] || blocked(workflow) || workflow.activity?.type === 'save' ||
      ['pmmordcast000001','pmmordlswp000001'].includes(activityId(workflow))) return;
  const stage = workflow.pmIndexStage = getUnlockStage(actor);
  const key = keyOf(workflow.item);
  for (const token of hitTargets(workflow)) {
    if (stage && key === 'index-apprentice-longsword') await extraDamage(workflow,token,stage+'d8','slashing',stages[stage]);
    if (stage && ['index-mordecai-cane','index-mordecai-leg-poke'].includes(key)) await extraDamage(workflow,token,stage+'d12','force',stages[stage]);
    await executePrescriptComplete(actor,token,workflow);
  }
}

function command(_log,text) {
  const match = /^\/(?:prescript|指令)(?:\s+(\S+))?\s*$/i.exec(text);
  if (!match) return;
  const action = match[1]?.toLowerCase() ?? '随机';
  if (['studio','调试'].includes(action)) void game.pmHomebrew.openPrescriptMarkStudio();
  else if (!authority()) warn('仅主持 GM 可操作指令。');
  else if (['随机','random'].includes(action)) void issueRandomPrescriptTarget({force:true});
  else if (['标记','mark'].includes(action)) void setPrescriptTargetToken(globalThis.canvas?.tokens?.controlled?.[0] ?? [...(game.user.targets ?? [])][0]);
  else if (['清除','clear'].includes(action)) void clearPrescriptTargets();
  else if (['开启','on','关闭','off'].includes(action)) void setLoomOnline(['开启','on'].includes(action));
  return false;
}

function scheduleSync(dispatch = false) {
  return enqueue(async () => {
    if (await _syncIndexLoomState() && dispatch && lastIssuedRound !== roundId()) await _issueRandomPrescriptTarget({force:true});
  });
}
export function registerIndex() {
  const statuses = globalThis.CONFIG?.statusEffects;
  if (Array.isArray(statuses)) {
    const definitions = [{id:'pm5e-prescript-target',name:markName,img:DEFAULT_PRESCRIPT_MARK_IMAGE},
      ...[1,2,3].map(stage => ({id:'pm5e-index-unlock-'+stage,name:stages[stage],img:UNLOCK_STAGE_ICONS[stage]}))];
    for (const def of definitions) if (!statuses.some(entry => entry.id === def.id)) statuses.push(def);
  }
  if (!globalThis.Hooks?.on) return;
  registerPrescriptMarkOverlay();
  Hooks.on('chatMessage',command);
  on('combatStart',() => scheduleSync(true));
  on('deleteCombat',() => clearPrescriptTargets());
  on('updateCombat',(_combat,changes) => { if (changes.round !== undefined) return scheduleSync(true); });
  on('canvasReady',() => scheduleSync());
  for (const hook of ['createToken','deleteToken']) on(hook,doc => { if (role(doc.actor)) return scheduleSync(); });
  on('updateActor',(actor,changes) => {
    const kind = role(actor);
    if (!kind) return;
    const hpChanged = changes.system?.attributes?.hp?.value !== undefined || changes['system.attributes.hp.value'] !== undefined;
    if (hpChanged || (kind === 'moirai' && (changes.statuses || changes.effects ||
        changes.flags?.[ID]?.loomOffline !== undefined))) return scheduleSync();
  });
  for (const hook of ['createActiveEffect','deleteActiveEffect','updateActiveEffect']) on(hook,entry => {
    if (role(entry.parent) === 'moirai') return scheduleSync();
  });
  Hooks.on('midi-qol.preItemRoll',gate);
  on('midi-qol.preAttackRoll',beforeAttack);
  on('midi-qol.AttackRollComplete',afterAttack);
  on('midi-qol.DamageRollComplete',afterDamage);
  on('midi-qol.RollComplete',complete);
  Hooks.on('dnd5e.preUseActivity',activity => {
    if (!active('midi-qol')) return gate({activity,item:activity.item});
  });
  on('dnd5e.postUseActivity',activity => {
    if (!active('midi-qol')) return complete({activity,item:activity.item,targets:game.user.targets});
  });
  if (globalThis.canvas?.ready && authority()) void scheduleSync();
}
