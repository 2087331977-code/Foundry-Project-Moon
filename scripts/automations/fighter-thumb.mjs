import {on,has,flag,setFlag,source,targets,feature,keyOf,classLevel,prof,mod,dc,save,roll,damage,extraDamage,choice,effect,chat,augmentRoll,authority,bloodied} from '../utils.mjs';

const TYPES={piercing:'彻甲弹',burning:'燃烧弹',freezing:'冻结弹',tiger:'虎标弹',shock:'震撼弹',greatTiger:'猛虎标弹',tracer:'曳光弹'};
const COST={piercing:2,burning:2,freezing:2,tiger:10,shock:10,greatTiger:50,tracer:50};
function bullets(actor) { return flag(actor,'bullets')??{piercing:prof(actor)*2,burning:0,freezing:0,tiger:0,shock:0,greatTiger:0,tracer:0}; }
function gun(item) { const p=item?.system?.properties; return !!(p?.has?.('fir')||p?.includes?.('fir')||/枪|火铳|pistol|musket|rifle/i.test(item?.name??'')); }
function eligible(item) { return item?.type==='weapon' && (gun(item)||item.system?.type?.value==='martialM'||item.system?.weaponType==='martialM'); }
function style(actor) { return flag(actor,'thumbStyle'); }
function dice(actor) { const l=classLevel(actor,'fighter');return l>=17?'2d12':l>=11?'2d10':l>=5?'2d8':'2d6'; }
export function registerThumb() {
  game.pmHomebrew.automations.set('thumb-craft',async(actor,type,count=1)=>{
    if(!authority()||!has(actor,'thumb-bullets')||!TYPES[type]||count<1)return false;
    const level=classLevel(actor,'fighter'); if((['tiger','shock'].includes(type)&&level<10)||(['greatTiger','tracer'].includes(type)&&level<18))return false;
    const stock=bullets(actor),capacity=2*prof(actor);
    if(Object.values(stock).reduce((a,b)=>a+Number(b),0)+count>capacity)return false;
    const price=COST[type]*count, gold=Number(actor.system.currency?.gp??0); if(gold<price)return false;
    await actor.update({'system.currency.gp':gold-price}); stock[type]=(stock[type]??0)+count;await setFlag(actor,'bullets',stock);return true;
  });
  on('dnd5e.rollInitiative',async(actor)=>{
    if(!actor||!has(actor,'thumb-shot')||classLevel(actor,'fighter')<15)return;
    const stock=bullets(actor); if(Object.values(stock).some(Number))return;
    stock.piercing=2;await setFlag(actor,'bullets',stock);
  },'拇指·先攻补弹');
  on('midi-qol.preAttackRoll',async(w)=>{
    const actor=source(w);if(!actor||!has(actor,'thumb-bullets')||!eligible(w.item))return;
    const stock=bullets(actor), options=Object.entries(stock).filter(([,n])=>n>0).map(([id,n])=>[id,`${TYPES[id]} ×${n}`]);
    if(!options.length)return;
    options.push(['none','不消耗']);
    const selected=await choice('拇指子弹',options);if(!selected||selected==='none')return;
    stock[selected]--; await setFlag(actor,'bullets',stock);w.pmBullet=selected;
    if(has(actor,'thumb-shot')) w.pmBulletAttackBonus=1;
  },'拇指·选弹');
  on('midi-qol.AttackRollComplete',async(w)=>{
    const actor=source(w);if(!actor||!has(actor,'thumb-bullets'))return;
    let bonus=Number(w.pmBulletAttackBonus??0);
    const s=style(actor);
    if(gun(w.item) && ['sniper','stock'].includes(s))bonus+=2;
    if(s==='palermo' && w.item?.type==='weapon' && !gun(w.item))bonus+=1;
    if(s==='propel' && w.pmBullet && !gun(w.item))bonus+=Math.max(1,Math.ceil(Math.max(mod(actor,'str'),mod(actor,'dex'))/2));
    if(bonus)await augmentRoll(w,'attack',String(bonus));
    if(w.pmBullet && has(actor,'thumb-shot')) {
      const d20=w.attackRoll?.terms?.find(t=>t.faces===20)?.results?.find(r=>r.active)?.result;
      if(d20>=19)w.isCritical=true;
    }
  },'拇指·命中加值');
  on('midi-qol.RollComplete',async(w)=>{
    const actor=source(w);if(!actor||!has(actor,'thumb-bullets'))return;
    if(keyOf(w.item)==='thumb-style') {
      const pick=await choice('拇指战斗风格',[['sniper','狙击手'],['stock','枪托猛击'],['propel','子弹推进'],['palermo','巴勒莫剑术']]);
      if(pick)await setFlag(actor,'thumbStyle',pick);return;
    }
    const type=w.pmBullet,ts=targets(w);if(!type||!ts.length)return;
    const saveAbility=['burning','tiger','greatTiger'].includes(type)?'dex':['shock','tracer'].includes(type)?'wis':'con';
    const DC=8+prof(actor)+Math.max(mod(actor,'str'),mod(actor,'dex'));
    for(const t of ts) {
      await extraDamage(w,t,dice(actor),w.item?.system?.damage?.parts?.[0]?.[1]??'piercing','拇指子弹');
      const success=await save(t.actor,saveAbility,DC);
      if(type==='piercing'&&!success)await effect(t.actor,'彻甲弹·下一次攻击优势',[['flags.midi-qol.grants.advantage.attack.all','1',2]],{rounds:1});
      if(type==='freezing'&&!success)await effect(t.actor,'冻结弹',[['system.attributes.movement.all','*0.5',1]],{rounds:1});
      if(type==='burning'&&!success)await damage(t.actor,await roll('2d6'),'fire',actor);
      if(type==='tiger'||type==='greatTiger') {
        await damage(t.actor,Math.floor((await roll(type==='tiger'?'3d6':'4d6'))*(success?0.5:1)),'fire',actor);
        if(!success)await effect(t.actor,type==='tiger'?'虎标弹·倒地':'猛虎标弹·麻痹',[['macro.CE',type==='tiger'?'Prone':'Paralyzed',0]],{rounds:1});
      }
      if(type==='shock'&&!success)await effect(t.actor,'震撼弹',[['macro.CE','Blinded',0],['macro.CE','Deafened',0]],{rounds:1});
      if(type==='tracer'&&!success)await effect(t.actor,'曳光弹·攻击优势',[['flags.midi-qol.grants.advantage.attack.all','1',2]],{rounds:1});
      if(style(actor)==='propel'&&!gun(w.item))await chat(actor,`子弹推进：将 ${t.name} 推离 10 尺。`);
    }
  },'拇指·子弹结算');
  on('midi-qol.RollComplete',async(w)=>{
    const actor=source(w);if(!actor||!has(actor,'thumb-style')||!gun(w.item)||!targets(w).length)return;
    if(style(actor)==='sniper'&&await choice('狙击手',[['yes','目标没有意识到你存在：附加 4d6'],['no','目标已察觉']])==='yes')
      await extraDamage(w,targets(w)[0],'4d6','piercing','狙击手');
  },'拇指·狙击手');
  on('pm5e.turnStart',async(actor)=>{
    if(!actor||style(actor)!=='palermo')return;
    const weapons=actor.items.filter(i=>i.type==='weapon'&&i.system?.equipped);
    const names=weapons.map(i=>i.name);const paired=names.some(n=>names.filter(x=>x===n).length>=2);
    const existing=actor.effects.find(e=>e.name==='巴勒莫剑术');
    if(paired&&!existing)await effect(actor,'巴勒莫剑术',[['system.attributes.ac.bonus','1',2]]);
    if(!paired&&existing)await existing.delete();
  },'拇指·巴勒莫');
}
