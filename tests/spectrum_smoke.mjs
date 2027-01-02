import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ID,feature} from '../scripts/utils.mjs';
import {registerSpectrum,countRemainingSpecialBullets,activateShinCobalt,clearShinCobalt}
  from '../scripts/automations/npc-spectrum.mjs';

const handlers = new Map(), messages = [];
globalThis.Hooks = {on:(name,fn) => handlers.set(name,fn)};
const gm = {id:'gm',active:true,isGM:true};
globalThis.game = {user:gm,users:[gm],time:{worldTime:1},modules:new Map()};
globalThis.ChatMessage = {getSpeaker:() => ({}),create:({content}) => messages.push(content)};
globalThis.Roll = class {
  constructor(formula) { this.formula = formula; }
  async evaluate() { this.total = 11; return this; }
};
globalThis.CONFIG = {Dice:{DamageRoll:Roll}};
registerSpectrum();
const data = JSON.parse(await readFile(new URL('../data/actors.json',import.meta.url),'utf8'));
function mock(role) {
  const actor = data.find(a => a.flags[ID].spectrumRole === role);
  actor.uuid = 'Actor.'+role;
  actor.items.forEach((item,i) => item.id = String(i));
  actor.createEmbeddedDocuments = async (type,docs) => {
    assert.equal(type,'ActiveEffect');
    for (const doc of docs) actor.effects.push({...doc,id:doc.name});
  };
  actor.deleteEmbeddedDocuments = async (_,ids) => {
    actor.effects = actor.effects.filter(e => !ids.includes(e.id));
  };
  actor.updateEmbeddedDocuments = async (type,updates) => {
    assert.equal(type,'Item');
    for (const {_id,...changes} of updates) {
      for (const [path,value] of Object.entries(changes)) {
        const parts = path.split('.');
        const field = parts.pop();
        parts.reduce((obj,k) => obj[k],actor.items[_id])[field] = value;
      }
    }
  };
  actor.update = async changes => {
    for (const [path,value] of Object.entries(changes)) actor.system.attributes.hp[path.split('.').pop()] = value;
  };
  return actor;
}
const n = mock('nikita'), b = mock('balannikov'), a = mock('anton'), d = mock('drone');
const item = (actor,code) => feature(actor,actor.flags[ID].key+'-'+code);
const use = (actor,code,extra={}) => handlers.get('midi-qol.RollComplete')({actor,item:item(actor,code),...extra});
const end = handlers.get('pm5e.turnEnd');
assert.equal(countRemainingSpecialBullets(n),3);
await end(n);
assert.equal(messages.length,0);
for (const code of ['spiral','stun']) item(n,code).system.uses.spent = 1;
assert.equal(countRemainingSpecialBullets(n),1);
await end(n);
assert.match(messages[0],/心·钴蓝视野/);
const dc = () => Object.values(item(n,'suppress').system.activities)[0].save.dc.formula;
await activateShinCobalt(n);
const removed = n.effects.pop();
await handlers.get('deleteActiveEffect')({...removed,parent:n});
assert.equal(dc(),'20');
await use(n,'shin');
assert.equal(n.effects.length,1);
assert.equal(n.effects[0].flags[ID].shinCobaltActive,true);
assert.equal(n.effects[0].system.changes[0].value,'2');
assert.equal(dc(),'22');
await end(n);
assert.equal(messages.length,1);
const shot = {actor:n,item:item(n,'m700'),damageRolls:[{}],setDamageRolls(r) { this.damageRolls=r; }};
await handlers.get('midi-qol.DamageBonusRoll')(shot);
await handlers.get('midi-qol.DamageRollComplete')(shot);
assert.equal(shot.damageRolls.length,2);
assert.equal(shot.damageRolls[1].formula,'3d6[force]');
await clearShinCobalt(n);
assert.equal(dc(),'20');
assert.equal(n.effects.length,0);
item(n,'shin').system.uses.spent = 1;
await end(n);
assert.equal(messages.length,1);
await use(n,'deflect');
assert.equal(n.effects[0].system.changes[0].value,'5');
assert.equal(n.effects[0].duration.turns,1);
await use(b,'shockwave');
assert.equal(b.system.attributes.hp.temp,15);
b.system.attributes.hp.temp = 20;
await use(b,'shockwave');
assert.equal(b.system.attributes.hp.temp,20);
d.system.skills.prc.passive = 13;
const targets = new Set([{actor:d}]);
await use(a,'hack',{targets});
assert.equal(d.effects[0].name,'已被骇入（光谱事务所）');
assert.match(messages.at(-1),/奥术.*被动察觉 13/);
await use(a,'jam',{targets,failedSaves:new Set()});
assert.equal(d.effects.length,1);
await use(a,'jam',{targets,failedSaves:targets});
assert.equal(d.effects[1].name,'信号断联');
assert.equal(d.effects[1].duration.rounds,1);
for (const code of ['spiral','stun','dragon']) await use(n,code,{failedSaves:new Set([{actor:a}])});
assert.deepEqual(a.effects[1].statuses,['paralyzed']);
await handlers.get('pm5e.turnStart')(a);
assert.equal(a.system.attributes.hp.value,154);
assert.match(messages.at(-2),/螺旋弹/);
assert.match(messages.at(-1),/龙息弹/);
console.log('PASS: Spectrum ammunition, cobalt, DC reset, weapon bonus, deflection, shockwave, hack, jam and special rounds');
