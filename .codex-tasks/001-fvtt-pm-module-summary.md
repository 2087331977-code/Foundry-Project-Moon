已在工作区创建模块，并保持所有文件未暂存。**静态验证通过；由于没有 Foundry 实战环境，当前不能确认它已达到 production-ready 要求。**

## Changed Files

- [module.json](<C:/Users/爱松露的龙鲨/Documents/fvtt/module.json>)：模块清单、版本兼容范围及可选依赖。
- [lang/cn.json](<C:/Users/爱松露的龙鲨/Documents/fvtt/lang/cn.json>)：中文界面文案。
- [lang/en.json](<C:/Users/爱松露的龙鲨/Documents/fvtt/lang/en.json>)：英文界面文案。
- [styles/pm-homebrew.css](<C:/Users/爱松露的龙鲨/Documents/fvtt/styles/pm-homebrew.css>)：导入窗口、资源和聊天卡样式。
- [data/subclasses.json](<C:/Users/爱松露的龙鲨/Documents/fvtt/data/subclasses.json>)：9 个子职业及晋升配置。
- [data/features.json](<C:/Users/爱松露的龙鲨/Documents/fvtt/data/features.json>)：70 个特性及选项、20 个法术引用。
- [data/items.json](<C:/Users/爱松露的龙鲨/Documents/fvtt/data/items.json>)：4 件特殊装备。
- [data/actors.json](<C:/Users/爱松露的龙鲨/Documents/fvtt/data/actors.json>)：人体派装置艺术 NPC。
- [scripts/main.mjs](<C:/Users/爱松露的龙鲨/Documents/fvtt/scripts/main.mjs>)：设置、首次导入提示及公开 API。
- [scripts/utils.mjs](<C:/Users/爱松露的龙鲨/Documents/fvtt/scripts/utils.mjs>)：掷骰、资源、效果和 Hook 共用函数。
- [scripts/importer.mjs](<C:/Users/爱松露的龙鲨/Documents/fvtt/scripts/importer.mjs>)：世界或合集导入、更新及晋升 UUID 解析；合集 UUID 的用法参照 [dnd5e 官方指南](https://github.com/foundryvtt/dnd5e/wiki/Custom-Class-Advancement)。
- [scripts/automations/index.mjs](<C:/Users/爱松露的龙鲨/Documents/fvtt/scripts/automations/index.mjs>)：九个自动化模块的注册与通用战斗事件。
- [scripts/automations/barbarian-you.mjs](<C:/Users/爱松露的龙鲨/Documents/fvtt/scripts/automations/barbarian-you.mjs>)：黑兽酉能力。
- [scripts/automations/barbarian-wuma.mjs](<C:/Users/爱松露的龙鲨/Documents/fvtt/scripts/automations/barbarian-wuma.mjs>)：午马能力。
- [scripts/automations/fighter-thumb.mjs](<C:/Users/爱松露的龙鲨/Documents/fvtt/scripts/automations/fighter-thumb.mjs>)：拇指弹药与战斗风格。
- [scripts/automations/monk-middle.mjs](<C:/Users/爱松露的龙鲨/Documents/fvtt/scripts/automations/monk-middle.mjs>)：中指能力。
- [scripts/automations/paladin-confucian.mjs](<C:/Users/爱松露的龙鲨/Documents/fvtt/scripts/automations/paladin-confucian.mjs>)：儒家之誓能力。
- [scripts/automations/rogue-ring.mjs](<C:/Users/爱松露的龙鲨/Documents/fvtt/scripts/automations/rogue-ring.mjs>)：环指三种艺术传承。
- [scripts/automations/sorcerer-bloodfiend.mjs](<C:/Users/爱松露的龙鲨/Documents/fvtt/scripts/automations/sorcerer-bloodfiend.mjs>)：血魔硬血派能力。
- [scripts/automations/warlock-mao.mjs](<C:/Users/爱松露的龙鲨/Documents/fvtt/scripts/automations/warlock-mao.mjs>)：黑兽卯能力。
- [scripts/automations/wizard-tcorp.mjs](<C:/Users/爱松露的龙鲨/Documents/fvtt/scripts/automations/wizard-tcorp.mjs>)：21 区发明家能力。
- [tests/validate_module.py](<C:/Users/爱松露的龙鲨/Documents/fvtt/tests/validate_module.py>)：数据、规则文本、交叉引用和脚本静态验证。
- [README.md](<C:/Users/爱松露的龙鲨/Documents/fvtt/README.md>)：中文安装、导入及自动化使用说明。

## Verification Output

- `python tests/validate_module.py`：**PASS**；检查了 9 个子职业、90 个特性或法术引用、4 件装备、1 个 NPC 和 13 个 ES 模块。
- Node VM `SourceTextModule`：**PASS**；13 个模块均完成语法解析与相互链接。本机 shell 没有 `node` 命令，因此 Python 验证器自身未运行 `node --check`。

## Deviations / Risks

- **尚未完成 Foundry v11–v13、dnd5e、Midi-QOL、DAE 和 CPR 的运行时测试**，不能据静态通过宣称生产可用。
- 原规则只给出法术名称。导入器会查找已安装合集中的完整法术；未找到时保留标记的引用项，不自动授予角色。
- 部分规则仍依赖 GM 操作或进一步实现，包括熟练项与半血裔血统授予、若干战斗风格的条件效果，以及时间延付的法术位结算时机。