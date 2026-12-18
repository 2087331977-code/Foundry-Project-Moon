# PM 私设内容包（D&D 5E）

九个 PM 都市主题子职业，按 `.codex-tasks/reference-rules.md` 收录中文规则说明。适用 Foundry VTT v11–v13、dnd5e 3.x/4.x。模块 ID 为 `pm-homebrew-5e`。

## 安装与导入

### 方式 A：通过 Foundry VTT 清单 URL（Manifest URL）在线安装
在 Foundry VTT 主界面的「附加模组 → 安装模组 → 清单 URL（Manifest URL）」中填入 **`module.json` 的直链**（注意：**不要**直接填 `module.zip`）：
```text
https://raw.githubusercontent.com/2087331977-code/Foundry-Project-Moon/main/module.json
```

### 方式 B：手动解压安装
将整个目录放在 Foundry 用户数据目录的 `Data/modules/pm-homebrew-5e/`，在世界的「管理模组」启用。GM 首次进入世界时会收到导入提示，也可在「游戏设置 → 管理模组设置 → PM 私设内容包 → 导入 / 更新」打开导入窗口，或在控制台调用 `game.pmHomebrew.importAll('world')`。再次导入会按内容键更新，保留角色卡。

导入位置可选世界物品文件夹，或世界物品合集 `world.pm-homebrew-5e`。装置艺术 NPC 始终导入世界角色文件夹。导入器先创建特性，再把晋升中的特性键替换为真实 UUID。选项特性单独存放，由角色选择对应艺术传承、战斗风格等时添加或启用。

阿莎德隆奔行、钢风斩及 21 区发明家可习得的 12 道时间／重力法术已内置，无需安装付费扩展包。世界导入时，法术位于「PM私设内容包 → 扩展与时间法术」。其余誓言和扩展列表法术仍按名称从已安装的 dnd5e 合集中查找；找不到时保留为「引用项」，不会自动授予誓言角色。时间法术作为可学习选项导入，GM 或玩家按角色的选法术流程加入角色卡；持续区域、多目标位移及逐轮随机效果需在场景内结算。

## 自动化

推荐同时启用 Midi-QOL、DAE、Chris's Premades。模块对三者均做存在检查；没有 Midi-QOL 时，子职业说明和导入仍可用，战斗伤害和攻击触发类自动化不会运行。GM 的首个在线客户端负责修改世界状态，以避免多客户端重复结算。资源记录在角色的 `flags.pm-homebrew-5e` 下。

部分选择由 GM 在触发时确认，如可见目标、反应、艺术作品的受众、点彩派目标状态等。拇指子弹制作可通过 `game.pmHomebrew.automations.get('thumb-craft')(actor, type, count)` 调用；`type` 为 `piercing`、`burning`、`freezing`、`tiger`、`shock`、`greatTiger` 或 `tracer`。CPR 特性标记采用 `flags.chris-premades.info`，如 CPR 版本提供 `registerMacro` 则注册统一入口；此外 `game.pmHomebrew.macros.run(id, ...args)` 可供宏调用。

先攻掷骰前，卯的可选 +5 反应可用 `game.pmHomebrew.automations.get('mao-init-boost')(actor)` 预备。时间收集装置可点击对应特性，或用 `game.pmHomebrew.automations.get('tcorp-collector')(wizard, target, 'plus')` 预备下一次敏捷检定或豁免；减值将 `'plus'` 改为 `'minus'`。

血魔浸泡于水中的判断需要由 GM 设置角色旗标 `pm-homebrew-5e.immersedInWater`；在水中设为 `true`，离水后设为 `false`。

## 开发验证

在模块根目录运行 `python tests/validate_module.py`。静态验证检查数据和晋升引用；本地没有 Foundry 战斗环境，安装后应由 GM 实测攻击、反应、额外回合和施法时机。不同 dnd5e/Midi-QOL 版本的 Hook 签名和 ActiveEffect 键可能需要针对所用版本调整。
