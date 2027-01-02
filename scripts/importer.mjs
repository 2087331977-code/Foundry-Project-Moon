import {ID,authority,tr,isV4} from './utils.mjs';

async function read(name) {
  const response=await fetch(`modules/${ID}/data/${name}.json`);
  if(!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  return response.json();
}
function key(doc) { return doc.getFlag?.(ID,'key') ?? doc.flags?.[ID]?.key; }
let spellSources;
async function sourceSpells() {
  if(spellSources)return spellSources;
  const entries=[];
  for(const pack of game.packs.filter(p=>(p.documentName==='Item'||p.metadata?.type==='Item') && p.collection.startsWith('dnd5e.'))) {
    try {
      const index=await pack.getIndex({fields:['system.identifier','type']});
      for(const entry of index)if(entry.type==='spell')entries.push({pack,id:entry._id,name:entry.name,identifier:entry.system?.identifier});
    } catch(error) { console.warn(`[${ID}] Could not index ${pack.collection}`,error); }
  }
  spellSources=entries;return entries;
}
async function completeSpell(reference) {
  if(reference.type!=='spell'||!reference.flags?.[ID]?.referenceOnly)return reference;
  const sourceName=reference.flags[ID].sourceName;
  const slug=sourceName.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  const found=(await sourceSpells()).find(entry=>entry.name?.toLowerCase()===sourceName.toLowerCase() || entry.identifier===slug);
  if(!found)return reference;
  const original=await found.pack.getDocument(found.id);
  if(!original)return reference;
  const out=original.toObject();delete out._id;delete out.folder;
  out.name=reference.name;
  out.flags={...(out.flags??{}),...reference.flags,[ID]:{...reference.flags[ID],referenceOnly:false,sourceUuid:original.uuid}};
  if(reference.flags[ID].subclass==='oath-of-confucian')out.system.preparation={...(out.system.preparation??{}),mode:'always',prepared:true};
  return out;
}
async function folder(name,type,parent=null) {
  let result=game.folders.find(f=>f.name===name && f.type===type && (f.folder?.id??null)===(parent?.id??null));
  if(!result) result=await Folder.create({name,type,folder:parent?.id??null,color:'#842c32'});
  return result;
}
async function pack() {
  let found=game.packs.get(`world.${ID}`);
  if(!found) found=await CompendiumCollection.createCompendium({name:ID,label:'PM私设内容包',type:'Item',package:'world',system:'dnd5e'});
  if(found.locked) await found.configure({locked:false});
  return found;
}
async function upsertActorItems(actor, itemsData) {
  if (!actor || !Array.isArray(itemsData)) return;
  const incomingKeys = new Set(itemsData.map((i) => i.flags?.[ID]?.key).filter(Boolean));
  const stale = actor.items.filter((i) => {
    const k = key(i);
    return k && !incomingKeys.has(k);
  });
  if (stale.length) await actor.deleteEmbeddedDocuments('Item', stale.map((i) => i.id));
  const toCreate = [];
  for (const raw of itemsData) {
    const itemKey = raw.flags?.[ID]?.key;
    const payload = normalize(raw);
    const existing = itemKey ? actor.items.find((i) => key(i) === itemKey) : actor.items.find((i) => i.name === raw.name);
    if (existing) await existing.update(payload);
    else toCreate.push(payload);
  }
  if (toCreate.length) await actor.createEmbeddedDocuments('Item', toCreate);
}
async function upsert(data,{collection,folderId=null,packId=null}) {
  const id=data.flags?.[ID]?.key;
  const existing=collection.find(doc=>key(doc)===id);
  const payload=foundry.utils.deepClone(data);
  const embeddedItems = payload.type==='npc' && Array.isArray(payload.items) ? payload.items : null;
  if(folderId) payload.folder=folderId;
  if(existing) {
    if (embeddedItems) delete payload.items;
    await existing.update(payload);
    if (embeddedItems) await upsertActorItems(existing, embeddedItems);
    return existing;
  }
  if(packId) return Item.create(payload,{pack:packId});
  if (data.type==='npc') {
    if (embeddedItems) payload.items = embeddedItems.map(normalize);
    return Actor.create(payload);
  }
  return Item.create(payload);
}
function normalize(item) {
  const result=foundry.utils.deepClone(item);
  if(isV4() && result.type==='feat' && result.system?.activation?.type) {
    result.system.activities ??= {'pm-action':{type:'utility',name:result.name,activation:{type:result.system.activation.type,value:result.system.activation.cost||1,condition:result.system.activation.condition||''}}};
  }
  if(isV4() && result.type==='spell' && !result.system?.activities &&
      (result.system?.actionType || result.system?.save?.ability || result.system?.damage?.parts?.length)) {
    const system=result.system??{};
    const parts=(system.damage?.parts??[]).map(([formula,damageType])=>({custom:{enabled:true,formula},types:damageType?[damageType]:[]}));
    const saveAbility=system.save?.ability;
    const type=system.actionType==='msak'||system.actionType==='rsak'?'attack':saveAbility?'save':parts.length?'damage':'utility';
    const activity={type,name:result.name};
    if(type==='attack')activity.attack={type:{value:system.actionType==='msak'?'melee':'ranged',classification:'spell'}};
    if(type==='save')activity.save={ability:[saveAbility],dc:{calculation:'spellcasting',formula:''}};
    if(parts.length)activity.damage={parts,...(type==='save'?{onSave:'none'}:{})};
    result.system.activities={'pm-cast':activity};
  }
  return result;
}
function resolve(subclass,refs) {
  const out=foundry.utils.deepClone(subclass);
  let idx=0;
  for(const adv of out.system.advancement??[]) {
    idx++;
    adv._id ??= foundry.utils.randomID?.() ?? `pm5eadv${String(idx).padStart(9,'0')}`;
    adv.value ??= {};
    if(adv.type==='ItemGrant') {
      adv.configuration.items=(adv.configuration.items??[]).filter(entry=>!refs.get(entry.flags?.[ID]?.featureKey)?.getFlag?.(ID,'referenceOnly'));
    }
    if(adv.type==='ItemGrant' || adv.type==='ItemChoice') {
      const choice = adv.type==='ItemChoice';
      for(const entry of choice ? adv.configuration.pool ?? [] : adv.configuration.items) {
        const featureKey=entry.flags?.[ID]?.featureKey;
        if(choice && !featureKey) continue;
        const doc=refs.get(featureKey);
        if(!doc?.uuid) throw new Error(`Unresolved advancement: ${featureKey}`);
        entry.uuid=doc.uuid;
        delete entry.flags;
      }
    }
  }
  return out;
}
export async function importAll(mode=game.settings.get(ID,'importMode')) {
  if(!authority()) { ui.notifications.warn(tr('gmOnly')); return null; }
  const [features,equipment,subclasses,actors]=await Promise.all(['features','items','subclasses','actors'].map(read));
  const root=await folder('PM私设内容包','Item');
  const featureFolder=await folder('职业特性','Item',root);
  const spellFolder=mode==='world' ? await folder('扩展与时间法术','Item',root) : null;
  const equipmentFolder=await folder('特殊装备','Item',root);
  const subclassFolder=await folder('子职业','Item',root);
  const actorFolder=await folder('PM私设内容包','Actor');
  const chosenPack=mode==='compendium' ? await pack() : null;
  const collection=chosenPack ? await chosenPack.getDocuments() : game.items.contents;
  const opts=(folderId)=>({collection,folderId:chosenPack?null:folderId,packId:chosenPack?.collection});
  const refs=new Map();
  const missingSpells=[];
  for(const data of features) {
    const prepared=await completeSpell(data);
    if(prepared.type==='spell'&&prepared.flags[ID].referenceOnly)missingSpells.push(prepared.name);
    refs.set(data.flags[ID].key,await upsert(normalize(prepared),opts(prepared.type==='spell' ? spellFolder?.id : featureFolder.id)));
  }
  for(const data of equipment) await upsert(normalize(data),opts(equipmentFolder.id));
  for(const data of subclasses) await upsert(resolve(data,refs),opts(subclassFolder.id));
  for(const data of actors) {
    const sub = data.flags?.[ID]?.subfolder;
    const targetFolder = sub ? await folder(sub,'Actor',actorFolder) : actorFolder;
    await upsert(data,{collection:game.actors.contents,folderId:targetFolder.id});
  }
  await game.settings.set(ID,'importedVersion',game.modules.get(ID)?.version ?? '1.4.0');
  ui.notifications.info(tr('complete',{items:features.length+equipment.length+subclasses.length,actors:actors.length}));
  if(missingSpells.length)ui.notifications.warn(`PM：${missingSpells.length} 个法术未在 dnd5e 合集中找到：${missingSpells.join('、')}`);
  return {items:features.length+equipment.length+subclasses.length,actors:actors.length,mode};
}
