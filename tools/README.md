# 数值表 → 代码 工作流

本目录里的小脚本把 `data/` 下的 Excel 表转成游戏运行时用的 TypeScript 数据文件。
策划改数值不需要碰 `assets/` 里的代码，改 CSV 跑一条命令即可。

## 战役强化

运行 `node tools/buildCampaignUpgradeDB.js` 生成 `assets/scripts/core/CampaignUpgradeDB.ts`。常规池读取 `data/campaign_upgrades.csv` 的 19 项。主动机制试验单列在 `data/campaign_upgrade_prototypes.csv`，仅配置编号和文案键，默认没有被动加成。抽取模式由 `CampaignUpgrade.ts` 控制。修改 `data/lang.csv` 后运行 `node tools/buildLangDB.js`。

## 坦克调试界面直接保存

在项目根目录运行 `npm run tank:debug-server`，保持终端运行，然后使用本机的 Cocos 浏览器预览（`http://localhost:...` 或 `http://127.0.0.1:...`）。
在“坦克图片调试”里调整参数，点击“保存配置”即可把**当前坦克修改过的字段**写入 `data/tank_visuals.csv`，并自动重新生成 `assets/scripts/core/TankVisualDB.ts`。
其他坦克的草稿、资源路径、裁切、备注、排气口数量等未编辑字段会保留；德军灰与后期迷彩共用这一组参数。
保存成功后刷新预览，让战斗界面加载新的运行配置。没有启动服务或写入失败时，页面会显示原因，草稿保留以便重试。
服务仅监听本机 `127.0.0.1:3219`，不随游戏发布；关闭终端或按 Ctrl+C 即可停止。此功能用于本机 HTTP 预览。

## 关卡编辑器写回现有关卡

运行 `npm run editor:server`（与 `tank:debug-server` 共用同一服务，启动其中一个即可），在本机 Cocos HTTP 预览中进入关卡编辑器，点击右上角“编辑现有关卡”，从列表选择关卡。
此模式从磁盘读取最新 JSON，右下角按钮变为“保存现有关卡”，直接写回 `assets/resources/missions/` 下原有 JSON，保留关卡 ID，不占用自定义关卡名额。
回合事件存入关卡 JSON；随机事件有修改时同步 `data/turn_end_events.csv` 并重新生成 `TurnEndEventDB.ts`。借用其它关卡事件表的关卡会使用自身 ID 保存事件，保留被借用的源表。
保存前的文件备份在 `.codex-tmp/mission-editor-backups/`。如果文件在读取后被其它工具修改，会拒绝覆盖并提示重新选择。保存后刷新预览，让游戏重新加载配置。
“新建”恢复自定义草稿模式；“导入关卡”保留原有复制到自定义草稿的行为；生成随机关卡也会退出现有关卡编辑模式。此模式不提供删除原关卡文件的操作。

---

## 1. 在哪里改单位（坦克 / 步兵）数值？

文件：`data/units.csv`

| 列名             | 含义                       | 允许值                                         |
| ---------------- | -------------------------- | ---------------------------------------------- |
| `unitKind`       | 单位代号（代码层会用）     | `sherman` / `tiger` / `panzer4` / `panzer3` / `truck` / `infantry` |
| `displayName`    | 显示名（仅作注释）         | 任意中文                                       |
| `size`           | 命中难度（数值越高越难命中） | 非负整数                                     |
| `armorFront`     | 正面装甲                   | 非负整数                                       |
| `armorFrontSide` | 前侧装甲                   | 非负整数                                       |
| `armorRearSide`  | 后侧装甲                   | 非负整数                                       |
| `armorRear`      | 后方装甲                   | 非负整数                                       |
| `penetration`    | 穿甲值                     | 非负整数                                       |
| `notes`          | 备注（仅作注释）           | 任意中文                                       |

**装甲规则速查**：开火时先掷 2d6 命中（`≥ 命中难度 + 距离 + …` 即命中），命中后再掷 1d6 击穿
（`d6 ≥ 装甲 - 穿甲` 才造成伤害）。所以：

- 想让某辆坦克"更难被打穿" → 加 `armorFront` / `armorFrontSide` 等
- 想让某门炮"对所有目标都打穿" → 加 `penetration`
- 想让某辆坦克"更难命中" → 加 `size`（或敌方加距离）

---

## 2. 修改流程

1. **打开 CSV**：双击 `data/units.csv`，Excel 会以中文 UTF-8 正常显示
2. **改数值**：直接在表格里修改对应单元格
3. **保存**：Excel 会弹"是否保留 CSV 格式" → 点 **是 / 保留** （**不要**另存为 `.xlsx`）
4. **重新生成代码**：在项目根目录打开 PowerShell，运行：

   ```powershell
   node tools/buildUnitDB.js
   ```

   看到 `[buildUnitDB] OK  6 units → assets\scripts\core\UnitDB.ts` 即成功。
5. **回到 Cocos Creator** 点预览，新数值立即生效。

### 可以调整列顺序

配置表按英文表头名称读取，不依赖列的位置。你可以在 Excel / WPS 中拖动整列，之后运行：

```powershell
node E:\cocos\Project\Sherman\tools\updateAllConfigTables.js
```

批量更新器会记住每张表运行前的列顺序，并在生成代码后保持该顺序。调整时必须移动整列，
且不要修改、删除或重复英文表头；中文说明行也要和对应英文表头一起移动。

> **关于 Excel 中文乱码**
>
> 中文版 Excel 默认会把 CSV 保存为 GBK 编码并去掉 BOM 标记，下次再打开就会乱码。
> 本脚本对此做了双重保护：
>
> - 读 CSV 时同时支持 **UTF-8** 和 **GBK**，编辑保存为哪种都能解析
> - 解析后会**自动把 CSV 重写为 "UTF-8 + BOM"**，保证下次 Excel 打开不乱码
>
> 所以即便忘了选格式，下一次跑 `node tools/buildUnitDB.js` 之后，再打开 CSV 就恢复正常了。
> 如果想一步到位避免脚本提示，Excel 保存时选 **"CSV UTF-8 (逗号分隔) (*.csv)"** 这个格式即可
> （Office 2016 及以上版本支持；WPS 表格直接保存为 CSV 默认就是 UTF-8）。

---

## 3. 出错怎么办？

脚本会在写文件**之前**检查所有数据，发现错误时不会污染游戏代码。常见报错：

| 报错                                    | 解决                                                   |
| --------------------------------------- | ------------------------------------------------------ |
| `第 N 行: 未知 unitKind="xxx"`          | `unitKind` 列拼写错了，必须是文档第 1 节列出的 6 个之一 |
| `第 N 行 xxx: 字段 armorFront 为空`     | 该单元格漏填，补一个非负整数                           |
| `第 N 行 xxx: 字段 size="2.5" 不是整数` | 数值必须是整数                                         |
| `CSV 缺少 unitKind="xxx" 这一行`        | 6 种单位都必须各占一行，不能删除                       |

如果看到乱码（比如打开 CSV 全是问号），说明 Excel 没识别 BOM —— 用记事本另存为
"UTF-8（带 BOM）"再保存即可。

---

## 4. 后续可拓展

下面这些"还在代码里"的数值，将来都可以照同一套路转移到 CSV：

- 命中修正常量（树篱、建筑加成）
- 地形移动开销（`assets/scripts/core/MoveCost.ts`）
- 任务关卡放置（已经在 `assets/resources/missions/*.json` 里，已是策划友好的 JSON）
- 行动表 / AI 表（手册 P11 / P14，目前 MVP 简化处理）

需要再加表的时候告诉我，按一样的方式（CSV → build 脚本 → TS）扩。
