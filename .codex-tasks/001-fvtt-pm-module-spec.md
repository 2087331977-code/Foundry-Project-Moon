# Implementation Task Specification: 001-fvtt-pm-module

## 1. Objective
Build a complete, production-ready Foundry VTT (`v11` / `v12` / `v13` compatible) `dnd5e` homebrew content module (`pm-homebrew-5e`) in the workspace root (`c:\Users\爱松露的龙鲨\Documents\fvtt`) for the 9 Project Moon (PM) themed subclasses defined in `.codex-tasks/reference-rules.md`, complete with automated `midi-qol`, `dae`, and `chris-premades` (CPR) integration.

## 2. Scope & File Boundaries
- **Files to Create / Modify**:
  - `module.json` — FVTT module manifest (`id: "pm-homebrew-5e"`, relationships for `dnd5e`, optional `midi-qol`, `dae`, `chris-premades`).
  - `lang/cn.json` and `lang/en.json` — Localization strings for module UI, dialogs, notifications, and settings.
  - `styles/pm-homebrew.css` — Clean styling for import dialog, resource tracker HUD/chat cards, and feature choice prompts.
  - `data/subclasses.json` — All 9 `dnd5e` Subclass items with `system.identifier`, `system.classIdentifier`, `system.advancement` (`ItemGrant`, `ScaleValue`), and formatted Chinese descriptions.
  - `data/features.json` — All class features, sub-options, and spells/actions referenced by the 9 subclasses, with `dae` ActiveEffects and `midi-qol` / `chris-premades` flags.
  - `data/items.json` — Special equipment/consumables (e.g., 拇指子弹匣, 点彩派画笔长柄刀, 硬血武器模板).
  - `data/actors.json` — `人体派装置艺术·作品名` summonable/placeable Actor (`npc` type) with full stats, AC formula/value, HP (`20d8+60`), 0 ft speed, and all-damage resistance.
  - `scripts/main.mjs` — Module entry point (`init` / `ready` hooks), settings registration, global `game.pmHomebrew` API, and one-click World/Compendium Importer (`importAll()`).
  - `scripts/utils.mjs` — Shared helpers for `dnd5e` v3/v4 compatibility, `midi-qol` workflow helpers, `dae` effect application, `chris-premades` optional macro registration, dialog prompts, and resource/bloodied (`hp.value <= hp.max / 2`) checks.
  - `scripts/importer.mjs` — Creates/updates organized World Folders (`PM私设内容包`) and/or a custom World Compendium (`world.pm-homebrew-5e`) from `data/*.json`, resolving advancement UUIDs dynamically after import.
  - `scripts/automations/index.mjs` — Registers all 9 subclass automation modules onto `midi-qol`, `dnd5e`, and `Combat` hooks (and `chrisPremades` macro registry when active).
  - `scripts/automations/barbarian-you.mjs` — 野蛮人 · 黑兽-酉 (`血炎刀`, `斗鸡`, `炎鸟不死战`, `互搏血斗`, `血天下鸡舞乱刀`).
  - `scripts/automations/barbarian-wuma.mjs` — 野蛮人 · 黑兽“午马” (`黑兽丸染-午马`, `踏破敌阵`, `黑风马蹄月斩`, `魁首`).
  - `scripts/automations/fighter-thumb.mjs` — 战士 · 拇指 (`拇指作训`, `拇指子弹`, `拇指战斗风格`, `强化拇指子弹`, `强化拇指射击`, `高级拇指子弹`).
  - `scripts/automations/monk-middle.mjs` — 武僧 · 中指 (`偿还`, `忠义锁链`, `仇怨纹身`, `长兄`).
  - `scripts/automations/paladin-confucian.mjs` — 圣武士 · 儒家之誓 (`儒家圣誓法术`, `望-儒家`, `心-儒家`, `全体黑兽之主`, `回应于我`, `污血泣泪`, `污血泣泪-终`).
  - `scripts/automations/rogue-ring.mjs` — 游荡者 · 环指 (`点彩派`, `野兽派`, `人体派` across levels 3/9/13/17).
  - `scripts/automations/sorcerer-bloodfiend.mjs` — 术士 · 血魔-硬血派 (`血魔`, `硬血护甲`, `硬血武器`, `硬血护甲强化`, `硬血武器强化`, `血宴`, `奥义`).
  - `scripts/automations/warlock-mao.mjs` — 邪术师 · 黑兽-卯 (`脚力`, `刻咒杀剑`, `援护防御`, `黑兽化[卯]`, `云解显现`).
  - `scripts/automations/wizard-tcorp.mjs` — 法师 · 21区发明家 (`机械训练`, `时间收集装置`, `时间租赁`, `时间延付`, `强力征收执行`).
  - `tests/validate_module.py` — Automated Python validation suite verifying `module.json`, all JSON schemas, cross-references between subclasses and features, balanced rules accuracy against `.codex-tasks/reference-rules.md`, and JS module syntax/brace/import integrity.
  - `README.md` — Concise installation, import, and CPR/Midi-QOL automation usage guide in Chinese.
- **Read-Only Reference Files**:
  - `.codex-tasks/reference-rules.md` — Exact canonical rules text for all 9 subclasses.
- **Strict Constraints (Forbidden Actions)**:
  - Do NOT run `git commit`, `git push`, `git reset --hard`, or `git checkout --`. Leave all edits unstaged in the working tree for architectural review.
  - Do NOT touch `.codex-tasks/`.

## 3. Architectural Design & Implementation Plan
1. **Manifest & Compatibility (`module.json`)**:
   - Use `id: "pm-homebrew-5e"`, `title: "D&D 5E 私设不全书（PM都市主题）"`, `version: "1.0.0"`.
   - `compatibility`: `{ "minimum": "11", "verified": "12", "maximum": "13" }`.
   - `esmodules`: `["scripts/main.mjs"]`, `styles`: `["styles/pm-homebrew.css"]`.
   - `languages`: `cn` (`lang/cn.json`), `en` (`lang/en.json`).
   - `relationships.systems`: `dnd5e` (`minimum: "3.0.0"`, `verified: "4.3.0"`).
   - `relationships.recommends`: `midi-qol`, `dae`, `chris-premades`.
   - Since no external LevelDB packer is required, do NOT declare broken empty `packs` paths in `module.json`; instead, provide `importer.mjs` which imports all JSON data into Foundry World Folders + optional World Compendium on user click (or auto-prompt on first GM load) and wires `ItemGrant` advancement UUIDs to the created items.

2. **Data Model (`data/*.json`)**:
   - Every subclass in `data/subclasses.json` must have:
     - `name`, `type: "subclass"`, `img` (valid Foundry core/dnd5e icon path such as `icons/skills/melee/...` or `icons/magic/...`),
     - `system.identifier` (e.g., `heishou-you`, `heishou-wuma`, `thumb`, `middle`, `oath-of-confucian`, `ring`, `bloodfiend-hardblood`, `heishou-mao`, `district-21-inventor`),
     - `system.classIdentifier` (`barbarian`, `fighter`, `monk`, `paladin`, `rogue`, `sorcerer`, `warlock`, `wizard`),
     - `system.advancement`: `ItemGrant` entries at the exact levels matching `.codex-tasks/reference-rules.md`, referencing feature keys via `flags["pm-homebrew-5e"].featureKey` so `importer.mjs` can resolve real Foundry `uuid`s upon import!
   - Every feature in `data/features.json` must include:
     - `flags["pm-homebrew-5e"]`: `{ key, subclass, level, automationId }`,
     - `flags["chris-premades"]`: `{ info: { name, version: "1.0.0", identifier: automationId } }` so CPR-aware tooling recognizes them,
     - `flags["midi-qol"]` and `effects` (`dae` ActiveEffects) where passive bonuses apply (e.g., AC bonuses, initiative bonuses, damage resistances, save bonuses).
   - Dual compatibility for `dnd5e` v3 (`system.activation`, `system.damage`, `system.save`, `system.uses`) and `dnd5e` v4 (`system.activities` where applicable, or helper normalization in `utils.mjs`).

3. **Automation Architecture (`scripts/automations/*.mjs`)**:
   - **Graceful Degradation**: Check `game.modules.get("midi-qol")?.active` and `game.modules.get("chris-premades")?.active` before registering hooks. If `midi-qol` is active, hook into:
     - `midi-qol.preAttackRoll` / `midi-qol.preDamageRoll` / `midi-qol.AttackRollComplete` / `midi-qol.DamageRollComplete` / `midi-qol.RollComplete` / `midi-qol.preTargetDamageApplication`
   - Also hook into core Foundry/dnd5e hooks:
     - `dnd5e.restCompleted` (short/long rest refills for Thumb bullets, Middle Finger free uses, Rogue Ring Corpse stacks reset, etc.)
     - `dnd5e.preRollInitiative` / `dnd5e.rollInitiative` (Wuma CON to init, Mao CHA to init + optional +5 reaction, Thumb 15th empty magazine refill, Wizard Time Collector)
     - `combatTurnChange` / `updateCombat` (You self-burn 1d8/2d8 at turn start, Wuma per-round target penalty reset, Mao end-of-round reroll prompt, Wizard Time Lease skip turn & 2d10 necrotic)
     - `preUpdateActor` / `updateActor` (0 HP interception for `炎鸟不死战` & `长兄` & `污血泣泪-终`; Bloodied detection `hp.value <= Math.floor(hp.max / 2)`).
   - **Exact Rules Fidelity**: Implement every single mechanic from `.codex-tasks/reference-rules.md` accurately—no missing edge cases, no hardcoded English-only assumptions when matching items (always match primarily by `flags["pm-homebrew-5e"].key` or `system.identifier` and fallback to Chinese name).
   - **Clean Error Handling**: Guard every hook callback with try/catch or early returns if actor/token/workflow is null, if the user is not the owning player/GM (prevent duplicate execution across multiple connected clients by checking `if (!game.user.isGM && !actor.isOwner) return;` or running GM-only mutations via `game.user.isGM` / `chrisPremades.utils.socket` / `midi-qol` socket!).

4. **Validation (`tests/validate_module.py`)**:
   - Parse `module.json`, `lang/*.json`, `data/*.json` to ensure valid UTF-8 JSON.
   - Verify all 9 subclasses exist and every `featureKey` referenced in `subclasses.json` exists in `features.json`.
   - Verify all 20+ `.mjs` files have balanced braces/parens/brackets, valid ES module import paths (every relative `import` resolves to an existing file), and no syntax errors.

## 4. Self-Verification Requirements
Run the following command(s) inside the workspace before finishing and fix any errors introduced by your changes:
```text
python tests/validate_module.py
```

## 5. Required Final Summary Format
In your final response message, provide a structured report with:
1. **Changed Files**: List of every created/modified file and a 1-line summary of each change.
2. **Verification Output**: Exact command(s) run and pass/fail status.
3. **Deviations / Risks**: Any assumptions made or edge cases requiring the architect's attention.
