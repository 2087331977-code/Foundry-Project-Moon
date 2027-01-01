import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ID} from '../scripts/utils.mjs';
import {DEFAULT_PRESCRIPT_MARK_IMAGE, UNLOCK_STAGE_ICONS, sanitizePrescriptMarkConfig,
  computePrescriptMarkFrame} from '../scripts/vfx/index-mark-config.mjs';
import {registerIndex, isLoomOnline, syncIndexLoomState, setLoomOnline, issueRandomPrescriptTarget,
  executePrescriptComplete, getUnlockStage, setUnlockStage, advanceUnlockStage, clearPrescriptTargets} from '../scripts/automations/npc-index.mjs';
import {setPrescriptPreviewTokenId, setPrescriptMarkLiveConfig, teardownPrescriptMarkOverlay} from '../scripts/vfx/index-mark-overlay.mjs';

assert.deepEqual(sanitizePrescriptMarkConfig({imagePath:'  ',opacity:-5,scale:300,rotationSpeed:-300,breathSpeed:0.678,breathDepth:90}),
  {imagePath:DEFAULT_PRESCRIPT_MARK_IMAGE,opacity:10,scale:250,rotationSpeed:-180,breathSpeed:0.68,breathDepth:35});
assert.equal(sanitizePrescriptMarkConfig({imagePath:' foo.webp '}).imagePath,'foo.webp');
assert.deepEqual(computePrescriptMarkFrame({rotationSpeed:-90,breathSpeed:0},2),{scaleFactor:1.15,alpha:0.88,angleRad:-Math.PI});
const wave = {breathSpeed:1,scale:100,opacity:100,breathDepth:20};
assert.equal(computePrescriptMarkFrame(wave,0.25).scaleFactor,1.2);
assert.equal(computePrescriptMarkFrame(wave,0.75).alpha,0.8);
assert.equal(computePrescriptMarkFrame({...wave,breathDepth:0},0.75).alpha,1);

const handlers = new Map();
globalThis.Hooks = {on(name,fn) { handlers.set(name,[...(handlers.get(name) ?? []),fn]); }};
async function fire(name,...args) {
  for (const fn of handlers.get(name) ?? []) if (await fn(...args) === false) return false;
}
const gm = {id:'gm',active:true,isGM:true,targets:new Set()};
globalThis.game = {user:gm, users:[gm],combat:{id:'test',round:1,turn:0},time:{worldTime:0},modules:new Map(),settings:{get:()=>({})}};
globalThis.CONFIG = {statusEffects:[]};
const rolls = [];
const cards=[], missing=[], updates=[], saves=[];
globalThis.ChatMessage = {getSpeaker:()=>({}),create:({content})=>cards.push(content)};
globalThis.Roll = class {
  constructor(formula) { this.formula=formula; this.total=1; }
  async evaluate() { rolls.push(this.formula); return this; }
};
const data = JSON.parse(await readFile(new URL('../data/actors.json',import.meta.url),'utf8'));
let serial = 0;
function makeToken(name,disposition=-1) {
  const flags = {};
  const actor = data.find(entry => entry.flags[ID].indexRole === name) ?? {
    name,flags:{[ID]:{}},system:{attributes:{hp:{value:200,max:200},ac:{value:15}}},effects:[]
  };
  Object.assign(actor,{
    statuses:new Set(),getFlag(ns,key){return this.flags[ns][key];},
    async setFlag(ns,key,value){
      this.flags[ns][key]=value;
      updates.push(Promise.resolve().then(() => fire('updateActor',this,{flags:{[ns]:{[key]:value}}})));
    },
    update(changes){for (const [path,value] of Object.entries(changes)) this.system.attributes.hp[path.split('.').at(-1)]=value;},
    createEmbeddedDocuments(_type,entries){
      for (const entry of entries) {
        entry.id=++serial;
        entry.statuses=new Set(entry.statuses);
        entry.delete=()=>this.deleteEmbeddedDocuments('ActiveEffect',[entry.id]);
        this.effects.push(entry);
      }
    },
    async deleteEmbeddedDocuments(_type,ids){
      await new Promise(resolve => setTimeout(resolve,0));
      for (const id of ids) if (!this.effects.some(entry => entry.id === id)) {
        missing.push(id);
        throw new Error('ActiveEffect "'+id+'" does not exist!');
      }
      this.effects=this.effects.filter(entry=>!ids.includes(entry.id));
    },
    toggleStatusEffect(status,{active}){if (active) this.statuses.add(status); else this.statuses.delete(status);},
    rollSavingThrow:async ({ability,target})=>{saves.push([name,ability,target]);return {total:5};}
  });
  return {actor,name,id:name,visible:true,w:100,h:100,center:{x:20,y:30},document:{disposition,
    getFlag:(_ns,key)=>flags[key],setFlag:(_ns,key,value)=>{flags[key]=value;}}};
}
const [loom,troop,student,boss] = ['moirai','proselyte','apprentice','mordecai'].map(name=>makeToken(name));
const pc=makeToken('PC',1), hidden=makeToken('hidden',1), dead=makeToken('dead',1);
hidden.document.hidden=true;
dead.actor.system.attributes.hp.value=0;
const placeables=[loom,troop,student,boss,hidden,dead,makeToken('enemy'),pc];
globalThis.canvas={tokens:{placeables}};
const has=(token,name)=>token.actor.effects.some(entry=>entry.name===name);
const marked=()=>pc.document.getFlag(ID,'prescriptTarget');
const workflow=(token,code)=>{
  const item=token.actor.items.find(entry=>entry.system.activities[code]);
  assert.ok(item,code);
  return {actor:token.actor,item,activity:item.system.activities[code],targets:new Set([pc]),hitTargets:new Set([pc])};
};
registerIndex();
assert.equal(CONFIG.statusEffects.length,4);
assert.equal(isLoomOnline(),true);
assert.equal(isLoomOnline([troop]),false);
for (const status of ['incapacitated','stunned','paralyzed','petrified','unconscious','dead']) {
  loom.actor.statuses.add(status);
  assert.equal(isLoomOnline(),false);
  loom.actor.statuses.clear();
}
loom.actor.system.attributes.hp.value=0;
assert.equal(isLoomOnline(),false);
loom.actor.system.attributes.hp.value=27;
await syncIndexLoomState();
for (const [token,range] of [[troop,'30'],[student,'10']]) {
  assert.equal(token.actor.effects.find(entry=>entry.name==='织机运转·指令加持').system.changes[0].value,range);
}
assert.equal(await issueRandomPrescriptTarget({rng:()=>0}),pc);
assert.equal(await issueRandomPrescriptTarget({rng:()=>assert.fail('second draw')}),pc);
assert.ok(marked() && has(pc,'指令的印记'));
assert.ok(pc.actor.effects[0].statuses.has('pm5e-prescript-target'));
assert.equal(await executePrescriptComplete(student.actor,hidden),false);
assert.equal(await fire('midi-qol.preItemRoll',workflow(boss,'pmmordcast000002')),false);
for (const [token,code,prop] of [[troop,'pmidxprapier0001','pmIndexPlus2'],[student,'pmidxalongsw0001','advantage'],[boss,'pmmordcane000001','pmIndexMordecaiLock']]) {
  const attack=workflow(token,code);
  await fire('midi-qol.preAttackRoll',attack);
  assert.ok(attack[prop]);
}
await executePrescriptComplete(troop.actor,pc);
assert.equal(troop.actor.system.attributes.hp.temp,10);
assert.equal(await advanceUnlockStage(troop.actor),0);
assert.equal(troop.actor.getFlag(ID,'unlockStage'),undefined);
for (const token of [student,boss]) assert.equal(getUnlockStage(token.actor),0);
for (const round of [1,2,3,4]) {
  game.combat.round=round;
  await fire('updateCombat',game.combat,{round});
  for (const token of [student,boss]) {
    assert.equal(await executePrescriptComplete(token.actor,pc),true);
    assert.equal(await executePrescriptComplete(token.actor,pc),false);
    const stage=Math.min(3,round);
    assert.equal(getUnlockStage(token.actor),stage);
    const buffs=token.actor.effects.filter(entry=>entry.name.startsWith('解放-'));
    assert.equal(buffs.length,1);
    assert.equal(buffs[0].img,UNLOCK_STAGE_ICONS[stage]);
    assert.ok(buffs[0].statuses.has('pm5e-index-unlock-'+stage));
  }
}
const accuracy=workflow(troop,'pmidxprapier0001');
const originalDie={faces:20,total:8};
accuracy.attackRoll={terms:[originalDie],total:8,formula:'1d20'};
await fire('midi-qol.preAttackRoll',accuracy);
const BasicRoll=Roll;
globalThis.Roll=class extends BasicRoll {
  async evaluate(){assert.equal(this.formula,'0 + 2');this.terms=[0,'+',2];return this;}
  static fromTerms(terms){return {terms,total:terms[0].total+terms[2]};}
};
await fire('midi-qol.AttackRollComplete',accuracy);
assert.equal(accuracy.attackRoll.total,10);
assert.equal(accuracy.attackRoll.terms[0],originalDie);
globalThis.Roll=BasicRoll;
const crit=workflow(student,'pmidxalongsw0001');
crit.attackRoll={dice:[{faces:20,total:19}]};
await fire('midi-qol.AttackRollComplete',crit);
assert.equal(crit.isCritical,true);
const finish=code=>fire('midi-qol.RollComplete',workflow(code.startsWith('pmmoire')?loom:boss,code));
const members = [troop,student,boss];
const world = {...loom.actor,flags:structuredClone(loom.actor.flags)};
for (const online of [false,true]) {
  if (online) {
    assert.equal(loom.actor.flags[ID].loomOffline,true);
    world.flags[ID].loomOffline = undefined;
  }
  await fire('midi-qol.RollComplete',{...workflow(loom,'pmmoireloom00001'),actor:world});
  await Promise.all(updates.splice(0));
  assert.equal(isLoomOnline(),online);
  assert.equal(world.flags[ID].loomOffline,!online);
  assert.equal(loom.actor.flags[ID].loomOffline,!online);
  assert.ok(cards.some(card => card.includes(online ? '织机运转已恢复' : '织机运转已中断')));
  for (const member of members) {
    assert.equal(member.actor.effects.filter(e => e.name === '织机运转·指令加持').length,Number(online));
  }
  assert.deepEqual(missing,[]);
  const previous = loom.actor.effects.find(e => e.name === '丝幕退避');
  await finish('pmmoireveil00001');
  const veil = loom.actor.effects.find(e => e.name === '丝幕退避');
  assert.notEqual(veil,previous);
  assert.equal(veil.system.changes[0].key,'flags.midi-qol.grants.disadvantage.attack.all');
  assert.deepEqual(veil.flags.dae.specialDuration,['isAttacked','turnStart']);
  const rush = {...workflow(loom,'pmmoireroll00001'),targets:new Set()};
  if (!online) assert.equal(await fire('midi-qol.preItemRoll',rush),false);
  else {
    await fire('midi-qol.RollComplete',rush);
    assert.deepEqual(members.map(token => has(token,'加急重织')),[true,true,false]);
  }
}
saves.length = 0;
await fire('midi-qol.RollComplete',{...workflow(loom,'pmmoirelair00003'),targets:new Set(),failedSaves:new Set()});
assert.deepEqual(saves,[['enemy','wis',16],['PC','wis',16]]);
assert.ok(has(pc,'指令的印记'));
assert.equal(pc.actor.effects.find(e => e.name === '指令的印记').duration.rounds,undefined);
await fire('deleteCombat');
assert.ok(!marked() && !has(pc,'指令的印记'));
await finish('pmmoirelair00002');
assert.ok(has(pc,'食指 · restrained'));
await finish('pmmoirelair00003');
assert.equal(boss.actor.system.attributes.hp.temp,15);
assert.equal(student.actor.system.attributes.hp.temp,10);
assert.ok(has(pc,'织机低语干扰'));
troop.actor.statuses.add('charmed');
await finish('pmmoirelair00001');
assert.ok(!troop.actor.statuses.has('charmed'));
await finish('pmmordcane000001');
assert.ok(has(pc,'铜首震麻（无法反应）'));
await finish('pmmordcast000002');
assert.ok(has(pc,'食指 · stunned'));
assert.equal(rolls.at(-1),'2d12');
await finish('pmmordlswp000001');
assert.ok(pc.actor.statuses.has('prone'));
await finish('pmmordlock000001');
await finish('pmmorddefl000001');
assert.ok(has(boss,'镜光锁定') && has(boss,'长杖拨挡'));
await setUnlockStage(student.actor,1);
await setUnlockStage(boss.actor,2);
await setLoomOnline(false);
assert.equal(isLoomOnline(),false);
assert.ok(!marked() && !has(pc,'指令的印记'));
assert.ok(has(troop,'织机中断·失联动摇'));
assert.equal(await issueRandomPrescriptTarget(),null);
assert.equal(await fire('midi-qol.preItemRoll',workflow(boss,'pmmordlcmd000001')),false);
await finish('pmmordcast000002');
assert.ok(has(pc,'食指 · incapacitated'));
game.combat.round++;
await issueRandomPrescriptTarget({force:true});
for (const token of [student,troop,boss]) {
  assert.ok(!has(token,'织机运转·指令加持'));
  assert.equal(await executePrescriptComplete(token.actor,pc),false);
}
await fire('midi-qol.DamageRollComplete',workflow(student,'pmidxalongsw0001'));
assert.equal(rolls.at(-1),'1d8');
assert.equal(getUnlockStage(student.actor),1);
assert.equal(getUnlockStage(boss.actor),2);
await setLoomOnline(true);
await finish('pmmordcast000001');
assert.deepEqual(rolls.slice(-2),['4d6','4d8']);
assert.equal(getUnlockStage(boss.actor),3);
await clearPrescriptTargets();

let tick, sprite, loads=0;
canvas.app={ticker:{add(fn){tick=fn;},remove(fn){assert.equal(fn,tick);tick=null;}}};
canvas.tokens.addChild=()=>{};
const point=()=>({set(...values){this.values=values;}});
class Texture {
  constructor(base) {
    this.baseTexture=base;
    this.width=base.width;
    this.height=base.height;
  }
  static from(base) { return base instanceof Texture ? base : new Texture(base); }
}
globalThis.PIXI={Texture,Container:class {addChild(child){sprite=child;} destroy(){}},
  Sprite:class {constructor(texture){Object.assign(this,{texture,anchor:point(),position:point(),scale:point()});} destroy(){this.destroyed=true;}}};
globalThis.loadTexture=async path=>{loads++; if(path==='bad') throw Error('missing'); return {width:100,height:100};};
setPrescriptMarkLiveConfig({...sanitizePrescriptMarkConfig(),imagePath:'bad',breathSpeed:0,scale:100});
setPrescriptPreviewTokenId(pc.id);
await new Promise(resolve=>setImmediate(resolve));
tick();
assert.equal(loads,2);
assert.ok(sprite.texture instanceof PIXI.Texture);
assert.deepEqual(sprite.position.values,[20,30]);
assert.deepEqual(sprite.scale.values,[1,1]);
sprite.texture.width=sprite.texture.height=0;
tick();
assert.deepEqual(sprite.scale.values,[1,1]);
assert.equal(sprite.visible,true);
pc.visible=false;
tick();
assert.equal(sprite.visible,false);
setPrescriptPreviewTokenId(null);
assert.ok(sprite.destroyed && !tick);
teardownPrescriptMarkOverlay();
handlers.clear();
game.system={id:'dnd5e'};
game.pmHomebrew={};
game.actors={contents:[]};
game.socket={on(){},emit(){}};
const {registerAutomations}=await import('../scripts/automations/index.mjs');
registerAutomations();
assert.equal(CONFIG.statusEffects.length,4);
await fire('dnd5e.restCompleted',boss.actor,{longRest:true});
assert.equal(getUnlockStage(boss.actor),0);
assert.ok(!boss.actor.effects.some(entry=>entry.name.startsWith('解放-')));
console.log('PASS: mark config, animation, loom, targeting, execution, unlock stages, lair actions, Mordecai, overlay fallback and cleanup, long rest');
