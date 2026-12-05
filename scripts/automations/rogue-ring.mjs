import {on,has,flag,setFlag,source,targets,keyOf,feature,classLevel,prof,mod,bloodied,conditionCount,allies,enemies,distance,choice,chat,damage,extraDamage,effect,roll,save,once,turnId,roundId,augmentRoll,authority} from '../utils.mjs';

const ID='pm-homebrew-5e';
function path(actor){return flag(actor,'ringPath');}
function isArtWeapon(actor,item){return !!item && (keyOf(item)==='ring-brush'||keyOf(item)==='ring-claw'||item.id===flag(actor,'ringWeaponId'));}
async function grantWeapon(actor,key){
  const template=game.items.find(i=>keyOf(i)===key)??(await game.packs.get('world.pm-homebrew-5e')?.getDocuments())?.find(i=>keyOf(i)===key);
  if(template && !actor.items.some(i=>keyOf(i)===key))await actor.createEmbeddedDocuments('Item',[template.toObject()]);
}
async function installation(actor){
  const template=game.actors.find(a=>keyOf(a)==='ring-installation');const token=actor.getActiveTokens?.()[0];
  if(!template||!token)return;
  const grid=canvas.grid.size; const data=await template.getTokenDocument({x:token.x+grid,y:token.y});
  const tokenData=data.toObject();
  tokenData.actorLink=false; tokenData.disposition=token.document.disposition;
  tokenData.actorData={system:{attributes:{ac:{calc:'flat',value:10+prof(actor)}}}};
  tokenData.delta={system:{attributes:{ac:{calc:'flat',value:10+prof(actor)}}}};
  const result=await canvas.scene.createEmbeddedDocuments('Token',[tokenData]);
  if(result[0]){await result[0].setFlag(ID,'expiresAt',game.time.worldTime+(await roll('1d4+1'))*86400);await result[0].setFlag(ID,'creatorId',actor.id);}
}
export function registerRing(){
  on('midi-qol.RollComplete',async(w)=>{
    const actor=source(w);if(!actor||!has(actor,'ring-path'))return;
    const key=keyOf(w.item),level=classLevel(actor,'rogue');
    if(key==='ring-path') {
      const pick=await choice('作品取名',[['point','点彩派'],['beast','野兽派'],['body','人体派']]);if(!pick)return;
      await setFlag(actor,'ringPath',pick);
      if(pick==='point')await grantWeapon(actor,'ring-brush');
      if(pick==='beast')await grantWeapon(actor,'ring-claw');
      if(pick==='body') {
        const weapons=actor.items.filter(i=>i.type==='weapon');
        const weaponId=await choice('人体派武器原型',weapons.map(i=>[i.id,i.name]));if(weaponId)await setFlag(actor,'ringWeaponId',weaponId);
      }
      return;
    }
    if(key==='ring-refine' && path(actor)==='body' && !flag(actor,'ringDisplayUsed')) {
      await setFlag(actor,'ringDisplayUsed',true);
      const bonus=prof(actor)+Number(flag(actor,'corpseStacks')??0);
      for(const t of [...allies(actor,60),...enemies(actor,60)].slice(0,6))
        if(await choice('人体派·展示作品',[['yes',`给予 ${t.name} 下一次检定 +${bonus}`],['no','跳过']])==='yes')
          await effect(t.actor,'人体派·艺术展示',[['system.bonuses.abilities.check',String(bonus),2],['system.bonuses.abilities.save',String(bonus),2],['system.bonuses.mwak.attack',String(bonus),2]],{rounds:1});
      if(level>=17 && !flag(actor,'ringMasterUsed')) {await installation(actor);await setFlag(actor,'ringMasterUsed',true);}
      return;
    }
    if(key==='ring-master' && path(actor)==='beast' && bloodied(actor)) {
      for(const t of enemies(actor,120)) {
        if(flag(t.actor,'ringRoarImmune'))continue;
        if(!await save(t.actor,'wis',19)) {await effect(t.actor,'环指大师·恐慌',[['macro.CE','Frightened',0]],{rounds:1});await setFlag(t.actor,'ringRoarImmune',true);}
      }
      return;
    }
    if(!targets(w).length||!isArtWeapon(actor,w.item))return;
    if(path(actor)==='point') {
      const target=targets(w)[0],conditions=conditionCount(target.actor);
      if(level>=13&&conditions)await extraDamage(w,target,`${conditions}d6`,w.item.system?.damage?.parts?.[0]?.[1]??'slashing','点彩派·艺术破格');
      if(level>=9&&conditions && await choice('点彩派·艺术精进',[['yes','附赠动作再次攻击'],['no','跳过']])==='yes') {
        if(conditions>=2 && Number(flag(actor,'ringSneakUses')??prof(actor))>0) {
          await setFlag(actor,'ringSneakUses',Number(flag(actor,'ringSneakUses')??prof(actor))-1);
          await chat(actor,'本次附赠攻击命中后可以额外加入偷袭骰。');
        }
        if(globalThis.MidiQOL?.completeItemUse)await MidiQOL.completeItemUse(w.item,{configureDialog:false},{targetUuids:[target.document.uuid]});
      }
    }
  },'环指·能力');
  on('midi-qol.preAttackRoll',async(w)=>{
    const actor=source(w);if(!actor||!has(actor,'ring-path')||!isArtWeapon(actor,w.item))return;
    const target=targets(w)[0];if(!target)return;
    if(path(actor)==='point'&&classLevel(actor,'rogue')>=17&&conditionCount(target.actor)>=3&&await once(actor,'ringMasterCrit',turnId())) {
      w.advantage=true;w.pmRingCrit=true;
    }
  },'环指·大师');
  on('midi-qol.preAttackRoll',async(w)=>{
    const attacker=source(w);if(!attacker)return;
    for(const installation of canvas.scene?.tokens??[]) {
      const creatorId=installation.getFlag(ID,'creatorId');if(!creatorId)continue;
      const creator=game.actors.get(creatorId);if(!creator||!has(creator,'ring-master'))continue;
      const sceneToken=canvas.tokens.get(installation.id);if(!sceneToken?.actor||Number(sceneToken.actor.system.attributes.hp.value)<=0)continue;
      if(distance(attacker,sceneToken.actor)>120)continue;
      if(targets(w).some(t=>t.id!==sceneToken.id && t.actor && t.document.disposition===creator.getActiveTokens?.()[0]?.document.disposition))w.disadvantage=true;
    }
  },'环指·装置艺术威慑');
  on('midi-qol.AttackRollComplete',async(w)=>{
    const actor=source(w);if(!actor||!has(actor,'ring-path'))return;
    if(w.pmRingCrit&&targets(w).length)w.isCritical=true;
    if(path(actor)==='body'&&isArtWeapon(actor,w.item))await augmentRoll(w,'attack',String(Number(flag(actor,'corpseStacks')??0)));
    if(path(actor)==='beast'&&isArtWeapon(actor,w.item)&&classLevel(actor,'rogue')>=9)await augmentRoll(w,'attack',String(classLevel(actor,'rogue')>=13?2:1));
  },'环指·命中');
  on('midi-qol.DamageRollComplete',async(w)=>{
    const actor=source(w);if(!actor||!has(actor,'ring-path')||!isArtWeapon(actor,w.item))return;
    if(path(actor)==='body')await augmentRoll(w,'damage',`${Number(flag(actor,'corpseStacks')??0)}d4`);
    if(path(actor)==='beast') {
      const level=classLevel(actor,'rogue');
      if(level>=9)await augmentRoll(w,'damage',String(level>=13?2:1));
      if(bloodied(actor))for(const t of targets(w))await extraDamage(w,t,level>=9?'3d8':'1d8','slashing','野兽派·浴血兽爪');
    }
  },'环指·伤害');
  on('updateActor',async(victim,changes)=>{
    const hp=changes?.system?.attributes?.hp?.value;
    if(hp===undefined||hp>0||Number(victim.system.attributes.hp.max)<=0||['construct','undead'].includes(victim.system.details?.type?.value))return;
    for(const actor of game.actors.contents.filter(a=>has(a,'ring-path')&&path(a)==='body'&&distance(a,victim)<=60)) {
      const stacks=Number(flag(actor,'corpseStacks')??0);if(stacks>=3)continue;
      if(await choice('人体派·吸收尸体',[['yes',`使用反应吸收 ${victim.name}`],['no','跳过']])==='yes')await setFlag(actor,'corpseStacks',stacks+1);
    }
  },'环指·尸体');
  on('dnd5e.restCompleted',async(actor)=>{if(actor)await setFlag(actor,'ringRoarImmune',false);},'环指·战吼免疫');
  on('updateWorldTime',async()=>{
    for(const token of canvas.scene?.tokens??[])if(Number(token.getFlag(ID,'expiresAt')??Infinity)<=game.time.worldTime)await token.delete();
  },'环指·装置腐烂');
  on('pm5e.turnStart',async(actor)=>{
    if(!actor||!has(actor,'ring-break'))return;
    const level=classLevel(actor,'rogue');
    if(path(actor)==='body'&&level>=13) {
      const armored=actor.items.some(i=>i.type==='equipment'&&i.system?.equipped&&i.system?.type?.value?.includes?.('armor'));
      const existing=actor.effects.find(e=>e.name==='人体派·解放肉体');
      if(!armored&&!existing)await effect(actor,'人体派·解放肉体',[['system.attributes.ac.bonus','2',2],['system.attributes.movement.walk','10',2]]);
      if(armored&&existing)await existing.delete();
    }
    if(path(actor)==='beast'&&level>=13) {
      const existing=actor.effects.find(e=>e.name==='野兽派·浴血抗性');
      if(bloodied(actor)&&!existing)await effect(actor,'野兽派·浴血抗性',[['system.traits.dr.value','acid,bludgeoning,cold,fire,lightning,piercing,slashing,thunder',2]]);
      if(!bloodied(actor)&&existing)await existing.delete();
    }
  },'环指·被动能力');
}
