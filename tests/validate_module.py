"""Static validation for the PM Foundry content module. Run from any directory."""
import html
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
    rules=load_rules()
    normalized_rules=' '.join(rules.split())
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
                check(f['name'] in rules and meta.get('referenceOnly') is True,f"invalid spell reference: {f['name']}")
        if 'choiceGroup' not in meta and f['type']=='feat':
            check(f['name'] in rules,f"name absent from canonical rules: {f['name']}")
            description=' '.join(html.unescape(re.sub(r'<[^>]+>',' ',f['system']['description']['value'])).split())
            check(description in normalized_rules,f"description differs from canonical rules: {f['name']}")
    check({f['flags'][ID]['key'] for f in features if f['type']=='spell' and f['flags'][ID].get('referenceOnly') is False}==set(BUILTIN_SPELLS),'built-in spell keys')
    check(any(x['flags'][ID]['key']=='thumb-magazine' for x in items),'magazine')
    check(any(x['flags'][ID]['key']=='hardblood-template' for x in items),'hardblood template')
    check(any(x['flags'][ID]['key']=='flame-fist-gauntlets' for x in items),'flame fist gauntlets')
    check(any(x['flags'][ID]['key']=='flame-fist-fuel' for x in items),'flame fist fuel')
    check(len(actors)==1 and actors[0]['type']=='npc','installation actor')
    actor=actors[0]['system']
    check(actor['attributes']['hp']['formula']=='20d8+60','installation HP')
    check(actor['attributes']['movement']['walk']==0,'installation movement')
    check(actor['attributes']['ac']['formula']=='10 + @prof','installation AC')
    check(len(actor['traits']['dr']['value'])==13,'installation all damage resistance')
    modules=list((ROOT/'scripts').rglob('*.mjs'))
    check(len(modules)==15,'expected module count')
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
