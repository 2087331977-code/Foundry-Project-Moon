"""Static validation for the PM Foundry content module. Run from any directory."""
import hashlib
import html
import os
import json
import re
import shutil
import subprocess
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
ID='pm-homebrew-5e'
EXPECTED={
 'heishou-you':('barbarian',{3,6,10,14}),
 'heishou-wuma':('barbarian',{3,6,10,14}),
 'thumb':('fighter',{3,7,10,15,18}),
 'middle':('monk',{3,6,11,17}),
 'oath-of-confucian':('paladin',{3,5,7,9,13,15,17,20}),
 'ring':('rogue',{3,9,13,17}),
 'bloodfiend-hardblood':('sorcerer',{1,6,14,18}),
 'heishou-mao':('warlock',{1,6,10,14}),
 'collective-unconscious':('warlock',{1,3,5,6,7,9,10,14}),
 'district-21-inventor':('wizard',{2,6,10,14}),
}
BUILTIN_SPELLS={
 'warlock-spell-stride':(3,'trs','damage'),
 'warlock-spell-steelwind':(5,'con','attack'),
 'chronurgy-gift-of-alacrity':(1,'div','utility'),
 'chronurgy-magnify-gravity':(1,'trs','save'),
 'chronurgy-fortunes-favor':(2,'div','utility'),
 'chronurgy-immovable-object':(2,'trs','utility'),
 'chronurgy-pulse-wave':(3,'evo','save'),
 'chronurgy-gravity-sinkhole':(4,'evo','save'),
 'chronurgy-temporal-shunt':(5,'trs','save'),
 'chronurgy-tether-essence':(7,'nec','save'),
 'chronurgy-reality-break':(8,'con','save'),
 'chronurgy-dark-star':(8,'evo','save'),
 'chronurgy-time-ravage':(9,'nec','save'),
 'chronurgy-ravenous-void':(9,'evo','save'),
 'sea-spell-alacrity':(1,'div','utility'),
 'sea-spell-absorb':(1,'abj','utility'),
 'sea-spell-mindwhip':(2,'enc','save'),
 'sea-spell-waterwall':(3,'evo','utility'),
 'sea-spell-holyweapon':(5,'evo','save'),
}

def load(path):
    return json.loads((ROOT/path).read_text(encoding='utf-8'))

def check(test,message):
    if not test: raise AssertionError(message)

def validate():
    manifest=load('module.json')
    check(manifest['id']==ID,'manifest id')
    check(manifest['compatibility']=={'minimum':'11','verified':'14','maximum':'14'},'Foundry compatibility')
    check(manifest['esmodules']==['scripts/main.mjs'],'entry point')
    check(not manifest.get('packs'),'broken or undeclared pack path')
    check({x['id'] for x in manifest['relationships']['systems']}=={'dnd5e'},'system relationship')
    check({'midi-qol','dae','chris-premades'} <= {x['id'] for x in manifest['relationships']['recommends']},'optional modules')
    for lang in ('cn','en'):
        data=load(f'lang/{lang}.json')
        check('PM5E' in data and 'import' in data['PM5E'],f'{lang} localization')
    subclasses=load('data/subclasses.json')
    features=load('data/features.json')
    items=load('data/items.json')
    actors=load('data/actors.json')
    check(len(subclasses)==10,'ten subclasses required')
    check(len(features)>=75,'feature count')
    check(sum(f['type']=='spell' for f in features)==42,'spell count')
    feature_keys={f['flags'][ID]['key'] for f in features}
    check(len(feature_keys)==len(features),'duplicate feature key')
    keys=set()
    for s in subclasses:
        check(s['type']=='subclass' and s['img'].startswith('icons/'),'subclass type/icon')
        sys=s['system']; ident=sys['identifier'];keys.add(ident)
        check(ident in EXPECTED,f'unknown subclass {ident}')
        check(sys['classIdentifier']==EXPECTED[ident][0],f'{ident} class')
        check(sys['description']['value'].startswith('<p>'),f'{ident} description')
        grants=[a for a in sys['advancement'] if a['type']=='ItemGrant']
        choices=[a['configuration'] for a in sys['advancement'] if a['type']=='ItemChoice']
        for config in choices:
            check(isinstance(config.get('choices'),dict) and config['choices'],f'{ident} empty choices')
            check(isinstance(config.get('pool'),list) and config['pool'],f'{ident} empty pool')
            for entry in config['pool']:
                key=entry['flags'][ID]['featureKey']
                check(key in feature_keys,f'{ident} missing choice {key}')
                feat=next(f for f in features if f['flags'][ID]['key']==key)
                check(feat['flags'][ID]['subclass']==ident,f'{key} wrong choice subclass')
        if ident=='ring':
            check(any(a['type']=='Trait' and a['level']==3 and
                      {'tool:art:painter','tool:art:mason'}<=set(a['configuration']['grants'])
                      for a in sys['advancement']),'Ring tool proficiencies')
            check(any(c['choices'].get('3')=={'count':1,'replacement':False} and len(c['pool'])==3 and
                      {e['flags'][ID]['featureKey'] for e in c['pool']}==
                      {'ring-pointillism','ring-fauvism','ring-body'} for c in choices),'Ring path choice')
        check({a['level'] for a in grants}==EXPECTED[ident][1],f'{ident} grant levels')
        for scale in (a for a in sys['advancement'] if a['type']=='ScaleValue'):
            kind=scale['configuration']['type']
            check(kind in {'dice','number'},f'{ident} scale type')
            for value in scale['configuration']['scale'].values():
                check({'number','faces'}<=value.keys() if kind=='dice' else isinstance(value.get('value'),int),f'{ident} scale value')
        for a in grants:
            check(a['configuration']['items'],f'{ident} empty grant')
            for entry in a['configuration']['items']:
                key=entry['flags'][ID]['featureKey']
                check(key in feature_keys,f'{ident} missing {key}')
                feat=next(f for f in features if f['flags'][ID]['key']==key)
                check(feat['flags'][ID]['level']==a['level'],f'{key} wrong level')
                check(feat['flags'][ID]['subclass']==ident,f'{key} wrong subclass')
    check(keys==set(EXPECTED),'subclass identifiers')
    rules=None if os.getenv('PM5E_SKIP_REFERENCE')=='1' else load_rules()
    if rules is None:
        print('SKIP: canonical reference comparisons (PM5E_SKIP_REFERENCE=1)')
    normalized_rules=' '.join((rules or '').split())
    for f in features:
        check(f['type'] in {'feat','spell'} and f['img'].startswith('icons/'),'feature type/icon')
        meta=f['flags'][ID]
        check(meta['automationId']==meta['key'],'automation identifier')
        check(f['flags']['chris-premades']['info']['identifier']==meta['key'],'CPR identifier')
        check(f['flags']['chris-premades']['info']['version']=='1.0.0','CPR version')
        check('midi-qol' in f['flags'] and isinstance(f['effects'],list),'automation data')
        check(f['system']['description']['value'],f"empty description {meta['key']}")
        if f['type']=='spell':
            check(meta.get('sourceName'),f"missing spell source name: {f['name']}")
            if meta['key'] in BUILTIN_SPELLS:
                level,school,activity_type=BUILTIN_SPELLS[meta['key']]
                system=f['system']
                check(meta.get('referenceOnly') is False,f"reference-only built-in spell: {f['name']}")
                check(meta['subclass']==('heishou-mao' if meta['key'].startswith('warlock-') else 'collective-unconscious' if meta['key'].startswith('sea-') else 'district-21-inventor'),f"spell subclass: {f['name']}")
                check(system.get('level')==level and system.get('school')==school,f"spell level/school: {f['name']}")
                check(system['description']['value'].startswith('<p>') and len(system['description']['value'])>80,f"spell description: {f['name']}")
                check(system.get('actionType') and 'parts' in system.get('damage',{}) and 'ability' in system.get('save',{}),f"legacy spell fields: {f['name']}")
                activities=system.get('activities',{})
                check(activities and any(a['type']==activity_type for a in activities.values()),f"spell activity: {f['name']}")
                check('onUseMacroName' in f['flags']['midi-qol'],f"midi-qol metadata: {f['name']}")
                if system['save']['ability']:
                    check(any(a.get('save',{}).get('ability')==[system['save']['ability']] for a in activities.values()),f"save activity: {f['name']}")
                if system['damage']['parts']:
                    check(any(a.get('damage',{}).get('parts') for a in activities.values()),f"damage activity: {f['name']}")
                if meta['key'] in {'warlock-spell-stride','chronurgy-gift-of-alacrity','sea-spell-alacrity'}:
                    expected_key='system.attributes.movement.walk' if meta['key']=='warlock-spell-stride' else 'system.attributes.init.bonus'
                    check(any(c['key']==expected_key for e in f['effects'] for c in e['changes']),f"DAE effect: {f['name']}")
                if meta['key']=='warlock-spell-steelwind':
                    check(system['damage']['parts']==[['6d10','force']] and system['target']['value']==5,'steel wind attack')
            else:
                check((rules is None or f['name'] in rules) and meta.get('referenceOnly') is True,f"invalid spell reference: {f['name']}")
        if 'choiceGroup' not in meta and f['type']=='feat':
            check(rules is None or f['name'] in rules,f"name absent from canonical rules: {f['name']}")
            description=' '.join(html.unescape(re.sub(r'<[^>]+>',' ',f['system']['description']['value'])).split())
            check(rules is None or description in normalized_rules,f"description differs from canonical rules: {f['name']}")
    check({f['flags'][ID]['key'] for f in features if f['type']=='spell' and f['flags'][ID].get('referenceOnly') is False}==set(BUILTIN_SPELLS),'built-in spell keys')
    check(any(x['flags'][ID]['key']=='thumb-magazine' for x in items),'magazine')
    check(any(x['flags'][ID]['key']=='hardblood-template' for x in items),'hardblood template')
    check(any(x['flags'][ID]['key']=='flame-fist-gauntlets' for x in items),'flame fist gauntlets')
    check(any(x['flags'][ID]['key']=='flame-fist-fuel' for x in items),'flame fist fuel')
    ring_feats=[f for f in features if f['flags'][ID].get('subclass')=='ring']
    check(len(ring_feats)==8 and all(f['system'].get('type')=={'value':'class','subtype':'subclass'}
                                    for f in ring_feats),'Ring subclass features')
    for key,count,props,die in [('ring-brush',2,{'fin','mgc','rch'},10),('ring-claw',3,{'fin','mgc'},8)]:
        weapon=next(i for i in items if i['flags'][ID]['key']==key)
        system=weapon['system']
        check(weapon['type']=='weapon' and set(system['properties'])==props,key+' properties')
        check(system['damage']['base']['denomination']==die,key+' damage')
        attacks=system.get('activities',{})
        check(len(attacks)==count and all(len(k)==16 and a['_id']==k and a['type']=='attack' and
              a['damage']['includeBase'] for k,a in attacks.items()),key+' attacks')
    utilities=[(k,a) for f in ring_feats for k,a in f['system']['activities'].items()]
    check(len(utilities)==6 and all(len(k)==16 and a['_id']==k and a['type']=='utility'
                                   for k,a in utilities),'Ring utility activities')
    ring_js=(ROOT/'scripts/automations/rogue-ring.mjs').read_text(encoding='utf-8')
    for obsolete in ('macro.CE','acid,bludgeoning',"includes?.('armor')","includes('armor')",'actorData'):
        check(obsolete not in ring_js,'obsolete Ring automation: '+obsolete)
    check(len(actors)==12,'twelve actors required')
    check(manifest['version']=='1.4.0','Spectrum release')
    spectrum_specs={
        'spectrum-nikita': (17,19,247,16), 'spectrum-balannikov': (13,20,210,6),
        'spectrum-anton': (13,18,165,8), 'spectrum-drone': (0,11,1,3),
    }
    for key,(cr,ac,hp,count) in spectrum_specs.items():
        npc=next(a for a in actors if a['flags'][ID]['key']==key)
        meta=npc['flags'][ID]
        role=key.removeprefix('spectrum-')
        check(meta['subfolder']=='光谱事务所' and meta['spectrumSquad']=='spectrum-office'
              and meta['spectrumRole']==role,key+' flags')
        attrs=npc['system']['attributes']
        check(npc['system']['details']['cr']==cr and attrs['ac']['flat']==ac,key+' CR/AC')
        check(attrs['hp']['value']==attrs['hp']['max']==hp,key+' HP')
        base=f'assets/actors/spectrum/{role}-'
        for url,kind in [(npc['img'],'token' if role=='drone' else 'portrait'),
                         (npc['prototypeToken']['texture']['src'],'token')]:
            path=ROOT/(base+kind+'.png')
            check(url==f'modules/{ID}/{base}{kind}.png' and path.is_file() and path.stat().st_size>0,url)
        keys={i['flags'][ID]['key'] for i in npc['items']}
        check(len(keys)==len(npc['items'])==count and all(k.startswith(key+'-') for k in keys),key+' items')
        for item in npc['items']:
            for aid,act in item['system']['activities'].items():
                check(len(aid)==16 and aid==act['_id'],key+' activity ID')
    index_specs={
        'index-moirai': (0.5,12,27,8), 'index-proselyte': (6,16,112,3),
        'index-apprentice-proxy': (10,18,165,3), 'index-mordecai': (16,20,255,12),
    }
    for key, (cr,ac,hp,count) in index_specs.items():
        npc=next(actor for actor in actors if actor['flags'][ID]['key']==key)
        meta=npc['flags'][ID]
        check(meta['indexSquad']=='weaving-district' and meta['subfolder']=='食指 · 纺织区',key)
        attrs=npc['system']['attributes']
        check(npc['system']['details']['cr']==cr and attrs['ac']['flat']==ac,key+' CR/AC')
        check(attrs['hp']['value']==attrs['hp']['max']==hp,key+' HP')
        check(len(npc['items'])==count,key+' item count')
        for url in (npc['img'],npc['prototypeToken']['texture']['src']):
            check((ROOT/url.removeprefix(f'modules/{ID}/')).is_file(),url)
        activities=[act for item in npc['items'] for act in item['system']['activities'].values()]
        activations=[act['activation']['type'] for act in activities]
        check(all(len(act['_id'])==16 for act in activities),key+' activity IDs')
        if key=='index-moirai':
            check(npc['system']['resources']['lair']=={'value':True,'initiative':20},'loom initiative')
            check(activations.count('lair')==3,'Moirai lair actions')
        else:
            check('lair' not in activations,key+' cannot own lair actions')
        if cr in (6,10):
            check(activations==['action'],key+' simple attack only')
            check('blindsight' not in attrs['senses'] and 'ci' not in npc['system']['traits'],key+' conditional senses')
            check('recharge' not in json.dumps(npc['items']),key+' no recharge')
        if cr==6:
            check('unlockStage' not in meta and 'unlock' not in json.dumps(npc['items']),key+' no unlock')
        if cr==16:
            check(npc['system']['resources']['legact']=={'value':3,'max':3},'legendary actions')
    for file in (
        'templates/index-mark-studio.hbs',
        'assets/actors/index/index-icon.webp',
        'assets/actors/index/moirai-portrait.webp',
        'assets/actors/index/moirai-token.png',
        'assets/actors/index/proselyte-token.png',
        'assets/actors/index/apprentice-token.png',
        'assets/actors/index/mordecai-portrait.png',
        'assets/actors/index/mordecai-token.png',
        'assets/vfx/prescript-mark.webp',
        'assets/icons/index-unlock-1.webp',
        'assets/icons/index-unlock-2.webp',
        'assets/icons/index-unlock-3.webp',
    ):
        path=ROOT/file
        check(path.is_file() and path.stat().st_size>0,f'missing or empty {file}')
    inst=next(a for a in actors if a['flags'][ID]['key']=='ring-installation')
    actor=inst['system']
    check(actor['attributes']['hp']['formula']=='20d8+60','installation HP')
    check(actor['attributes']['movement']['walk']==0,'installation movement')
    check(actor['attributes']['ac']['formula']=='10 + @prof','installation AC')
    check(len(actor['traits']['dr']['value'])==13,'installation all damage resistance')
    shi_specs={
        'shi-yujin':('柳真',15,19,190,760,{'披荆斩棘','疾风飞剑','生死界限','灵巧步伐','直觉闪避','暗杀步伐','绝命急斩','长期损伤 / 遍体鳞伤','偷袭','现死之眼 / 身心交瘁','过度呼吸 / 疲惫不堪','手足之情','反射闪避','传奇抗性'}),
        'shi-tenma':('天满',10,18,136,272,{'飞剑刺杀','闪击战术','飞剑突进','残影卸力','长期损伤 / 过度劳累','偷袭','呼吸调息','手足之情','反射闪避'}),
        'shi-valentin':('瓦伦汀',10,17,153,306,{'无尽鏖战','极意之剑','血怒突进','愤怒回斩','长期损伤 / 过度劳累','一刀毙命 / 偷袭','手足之情','死战不屈'}),
    }
    for key,(name,cr,ac,hp_val,hp_max,item_names) in shi_specs.items():
        npc=next((a for a in actors if a['flags'][ID]['key']==key),None)
        check(npc is not None,f'missing npc {key}')
        check(npc['name']==name and npc['type']=='npc',f'npc name/type {key}')
        s=npc['system']
        check(s['details']['cr']==cr,f'npc cr {key}')
        check(s['attributes']['ac']['flat']==ac,f'npc ac {key}')
        check(s['attributes']['hp']['value']==hp_val and s['attributes']['hp']['max']==hp_max,f'npc hp {key}')
        check(npc['flags'][ID]['longTermInjuryCap']==hp_val,f'npc injury cap {key}')
        check(npc.get('effects',[])==[],f'npc should not ship custom bloodied effect {key}')
        for asset_url in (npc['img'], npc['prototypeToken']['texture']['src']):
            rel=asset_url.removeprefix(f'modules/{ID}/')
            check((ROOT/rel).is_file(),f'missing asset {rel}')
        embedded={i['name'] for i in npc.get('items',[])}
        check(embedded==item_names,f'npc items mismatch {key}: {embedded ^ item_names}')
        blob=json.dumps(npc,ensure_ascii=False)
        for bad in ('正面迎敌','克服危机','多重攻击'):
            check(bad not in blob,f'forbidden term {bad} in {key}')
        for it in npc['items']:
            if it['type']=='weapon' or it['name'] in {'疾风飞剑','生死界限','灵巧步伐','直觉闪避','暗杀步伐','绝命急斩','传奇抗性','闪击战术','飞剑突进','残影卸力','极意之剑','血怒突进','愤怒回斩'}:
                check(it['system'].get('activities'),f"missing activities on {key}/{it['name']}")
    modules=list((ROOT/'scripts').rglob('*.mjs'))
    check(len(modules)==25,'expected module count')
    for file in ('templates/shi-bod-studio.hbs', 'scripts/vfx/shi-bod-config.mjs',
                 'scripts/vfx/shi-bod-sfx.mjs', 'scripts/ui/shi-bod-studio.mjs'):
        check((ROOT/file).is_file(),f'missing {file}')
    utils=(ROOT/'scripts/utils.mjs').read_text(encoding='utf-8')
    main=(ROOT/'scripts/main.mjs').read_text(encoding='utf-8')
    check('actor.rollSavingThrow(' in utils,'modern saving throws')
    check("registerMenu(ID, 'bodStudioMenu'" in main,'Studio settings menu')
    vfx_path=ROOT/'scripts/vfx/shi-bod-vfx.mjs'
    check(vfx_path.is_file(),'missing Shi VFX')
    vfx=vfx_path.read_text(encoding='utf-8')
    for name in ('playBoundaryOfDeathVfx','broadcastBoundaryOfDeathVfx','stopBoundaryOfDeathVfx','bodBinaryBits'):
        check(re.search(r'export (?:async )?function '+name+r'\(',vfx),f'missing export {name}')
    config=(ROOT/'scripts/vfx/shi-bod-config.mjs').read_text(encoding='utf-8')
    for key in ('customCoinTossSfx', 'customCoinLandSfx', 'customCoinLandLitSfx'):
        check(key in config, f'missing Shi audio setting {key}')
    studio=(ROOT/'templates/shi-bod-studio.hbs').read_text(encoding='utf-8')
    check('audioFields' in studio,'missing Shi audio fields')
    check('export function computeBodGeometry(' in config,'missing Shi geometry export')
    css=(ROOT/'styles/pm-homebrew.css').read_text(encoding='utf-8')
    coin_assets = {
        'assets/vfx/coin-heads-sheet.webp': (245254, '910ce9f8dfa8c81eca68a9b826820297573bf30488e20d5c2752b2b6139e26bf'),
        'assets/vfx/coin-tails-sheet.webp': (228430, 'e74e9d70957b325cfbf9fd46f156822e8b94fcae5be30838009518ac4b2193eb'),
        'assets/sfx/coin-heads.ogg': (10928, 'f062e2cda67cc8a6363aaef69fd67c83e7752600ecf7ff161faa5d40fa1f3ee3'),
        'assets/sfx/coin-tails.ogg': (12077, '8ceed863254c513cca0df46b38d78cc5719629db7fcf5c3cf0464d1a69d63dbb'),
    }
    for file, (size, digest) in coin_assets.items():
        path = ROOT / file
        check(path.is_file() and path.stat().st_size == size, f'missing or invalid size: {file}')
        check(hashlib.sha256(path.read_bytes()).hexdigest() == digest, f'invalid SHA-256: {file}')
    sfx = (ROOT / 'scripts/vfx/shi-bod-sfx.mjs').read_text(encoding='utf-8')
    for face in ('heads', 'tails'):
        check(f'COIN_{face.upper()}_SHEET_PATH' in vfx, f'missing {face} sheet')
        check(f'DEFAULT_COIN_{face.upper()}_SFX' in sfx, f'missing {face} sound')
        check(f'.pm5e-bod-coin--{face}' in css, f'missing {face} style')
    for prop in ('--pm-bod-angle','--pm-bod-icon-scale','--pm-bod-coin-scale','--pm-bod-slash-px'):
        check(prop in css,f'missing Shi style {prop}')
    for part in ('overlay','half--top','half--bottom','slash','tension','flash','studio'):
        check('.pm5e-bod-'+part in css,f'missing Shi style {part}')
    shi=(ROOT/'scripts/automations/npc-shi.mjs').read_text(encoding='utf-8')
    check(not re.search(r"(?<!Hooks\.)\bon\(['\"]preUpdateActor",shi),'async preUpdateActor wrapper')
    check("Hooks.on('preUpdateActor', async" not in shi,'async preUpdateActor hook')
    check('resources.legact.spent' in shi,'legendary action spending')
    check("Hooks.on('chatMessage'" in shi and r'\/(?:bod|生死界限)' in shi,'Shi commands')
    pre=shi.split("on('midi-qol.preDamageRoll'",1)[1].split('},',1)[0]
    check('await revealBod(workflow, actor)' in pre and 'hitTargets(workflow)' in pre,'Shi pre-damage reveal')
    reveal=shi.split('function revealBod(',1)[1].split('export function registerShi',1)[0]
    check('await broadcastBoundaryOfDeathVfx(' in reveal,'Shi must await VFX')
    complete=shi.split("on('midi-qol.RollComplete'",1)[1]
    check(0 <= complete.find('await revealBod(') < complete.find('await settleBod('),'Shi settlement order')
    check(not re.search(r"""(?:effect\([^,]+,\s*|(?:name|statuses):\s*\[?)['"](?:bloodied|浴血)['"]""",shi,re.I),'custom bloodied effect')
    for path in modules:
        text=path.read_text(encoding='utf-8')
        for relative in re.findall(r"(?:import|export)\s+(?:[^;]*?\s+from\s+)?['\"](\.[^'\"]+)['\"]",text):
            check((path.parent/relative).resolve().is_file(),f'missing import {relative} in {path.name}')
        for opening,closing in (('{','}'),('(',')'),('[',']')):
            check(text.count(opening)==text.count(closing),f'unbalanced {opening}{closing} in {path.name}')
    node=shutil.which('node')
    if node:
        for path in modules:
            result=subprocess.run([node,'--check',str(path)],capture_output=True,text=True)
            check(result.returncode==0,f'JS syntax {path.name}: {result.stderr}')
    print(f'PASS: manifest, 2 locales, {len(subclasses)} subclasses, {len(features)} features, {len(items)} items, {len(actors)} actor, {len(modules)} ES modules; JS syntax '+('checked' if node else 'Node unavailable (delimiter/import checks only)'))

def load_rules():
    return (ROOT/'.codex-tasks/reference-rules.md').read_text(encoding='utf-8')

if __name__=='__main__': validate()
