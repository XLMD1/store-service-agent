# Windows 10 离线安装、启动与升级恢复补验

范围为 [PR #19](https://github.com/XLMD1/store-service-agent/pull/19) 合并后的 1.0.2。依据为 [PRD 11.2](../docs/prd/store-service-agent-prd-v1.0.md#112-数据保护要求)、开发计划 DEP-05/DEP-06 和实际 `deploy/offline/` 代码。自动检查、隔离数据库验证和目标机验收分别记录，不能互相代替。

## 补验计划与当前结论

- [ ] 在干净 Windows 10 x64 上断网双击 EXE 完成首装。
- [ ] 证明两个服务在重启后、交互登录前启动，并能实际登录查询。
- [ ] 完成 1.0.1 → 1.0.2 升级、备份失败阻断、迁移失败处置及完整恢复。
- [ ] 完成普通卸载保留数据、重装继续使用及另一台电脑恢复。

以上均待目标机执行。2026-12-07 开发机为 Windows build 22621，已有 Python/PostgreSQL；不是干净 Win10。本轮只运行下述代码与隔离数据库检查，实际结果在文末记录。

## 当前代码行为

| 项目 | 当前行为与验收边界 |
| --- | --- |
| 安装入口 | EXE 请求管理员权限，解压到 `%ProgramFiles%\StoreAssistant\releases\<随机编号>`，调用包内 Python；门店数据在同根 `data`，不随应用版本目录切换 |
| 首装 | 新建门店时设置老板账号；数据目录显式授予安装账号 SID、SYSTEM、Administrators 和 LocalService 权限；DeepSeek 默认关闭 |
| 数据库服务 | `StoreAssistantDB`，LocalService，自动启动，只监听 `127.0.0.1:55433` |
| 网页服务 | `StoreAssistantWeb`，LocalService，自动启动并依赖数据库服务；只监听 `127.0.0.1:8000`。桌面图标打开浏览器，外网入口另验 |
| 升级 | 检测已有 `data/store.json`，人工确认后停网页服务，将数据库及原件备份到 `data/upgrade-<随机编号>.zip`，再迁移、切换服务和启动，最后写 `active` |
| 失败 | 备份失败时不迁移，并尝试恢复原网页服务；迁移失败不继续启动。启动检查失败时服务路径可能已切换而 `active` 尚未更新；均没有完整自动回滚 |
| 启动检查 | 安装器只检查首页 HTML 含 `/web/app.js`，不能证明数据库登录、业务接口和登录前自启正常；必须补做下面的实机检查 |
| 恢复 | 仅新门店安装入口提供“2 从备份恢复”；校验 ZIP 清单、文件路径和 SHA-256，然后恢复至新空库和新原件目录。恢复失败不会发布新配置，不在已有门店库上直接覆盖 |
| 备份范围 | 包含数据库（账号、工费、知识扫描、任务等）和 `.original` 原件；不包含安装目录、集群凭据、`store.json` 或 DeepSeek 配置。恢复时重建本机连接配置，模型需另配 |
| 版本范围 | 1.0.1 与 1.0.2 的迁移头相同。本轮不验证 PostgreSQL 大版本升级，也不能据此宣称未来有结构变化的升级已通过 |

## 可重复的自动检查

在项目根目录、已安装锁定依赖的 Windows 开发环境执行。未设置 `OFFLINE_TEST_PG_BIN` 时，真实数据库用例会跳过；跳过不能记为通过。

```powershell
New-Item -ItemType Directory -Path .local/offline-acceptance -Force | Out-Null
$env:OFFLINE_TEST_PG_BIN = 'C:\Program Files\PostgreSQL\18\bin'
$env:PYTHONUTF8 = '1'
$offlineTemp = Join-Path '.local/offline-acceptance' ('checks-' + [guid]::NewGuid().ToString('N'))
.venv/Scripts/python -B -m pytest -q tests/test_offline_install.py tests/acceptance/test_offline_recovery.py --basetemp $offlineTemp
```

临时路径必须留在项目 `.local` 内，不能把已有安装目录或业务资料目录传给 `--basetemp`。测试只创建独立集群及随机回环端口，结束时停止该集群；不使用现有开发/业务数据库，也不注册服务、运行 EXE 或重启电脑。

- 流程检查替换了系统安装、注册表和服务调用：验证已有配置保留、取消无副作用、备份先于迁移、失败不发布新 `active`、首装恢复不重建老板、初始化密码临时文件清理。仅代表代码流程。
- 隔离 PostgreSQL 检查执行实际 `initdb`、迁移、`pg_dump` 和 `pg_restore`；构造账号、库存预留、部分完成任务、售后原图与档案、工费、已发布的样例说明书。逐表数据指纹和原件字节比较，再从 API 登录读取，核验旧回执、待办及重试无重复记账。
- 损坏备份检查使用真实 ZIP 和校验代码，确认哈希错误、额外文件或越界路径在调用数据库恢复前被拒绝。

## 实机前置与证据

使用可还原快照的隔离 Win10 x64 虚拟机或专用电脑及虚构材料。记录系统版本/版次/架构、执行人、时间、EXE 文件名与 SHA-256、`update.json`、来源提交号及每步实际结果。共享证据脱敏，不能抄录配置文件、数据库密码或模型密钥。备份文件含业务与账号数据，应限制访问。

首装机必须没有本产品的数据和服务，也没有另装的 Python/PostgreSQL；Windows 商店的 Python 别名不代表已安装运行环境。在目标机的管理员 PowerShell 记录以下只读检查，确认 8000、55433 无端口冲突，再关闭外网（保留回环访问）。有冲突应记录阻塞，不占用或卸载其他系统的服务。

```powershell
Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version,BuildNumber,OSArchitecture
Get-Service StoreAssistantDB,StoreAssistantWeb -ErrorAction SilentlyContinue
Test-Path "$env:ProgramFiles\StoreAssistant\data"
Get-NetTCPConnection -State Listen -LocalPort 8000,55433 -ErrorAction SilentlyContinue
Get-FileHash -LiteralPath '<本次安装包的完整路径>' -Algorithm SHA256
```

### W01 干净首装与退出安装器

1. 双击完整 1.0.2 EXE，记录 UAC、运行库提示和退出结果；选择“1 新建门店”，设置自己的老板账号和至少 12 位密码。若运行库提示重启，记录后按提示重启重试，不记为一次成功。
2. 选择安装 GB1S 时，断网按三个适用型号查询 E3/E4，核对含义、厂家建议和引用原页。未装 GB1S 时另记此项未执行。中文 OCR 缺失应有提示且仍可保存原件，不能声称已完成识别。
3. 关闭安装窗口，双击桌面图标，在 `http://127.0.0.1:8000` 登录；确认显示 1.0.2，新增并查回一条虚构资料。关闭全部浏览器后再打开，资料仍在；不要求启动终端或安装开发工具。
4. 记录两个服务的运行身份、状态、路径、启动方式和依赖。网页服务应为 LocalService/Auto、依赖 StoreAssistantDB；数据库同样为 LocalService/Auto，网络仅回环。保存只读输出，不保存 `store.json` 内容。

```powershell
Get-CimInstance Win32_Service -Filter "Name='StoreAssistantDB' OR Name='StoreAssistantWeb'" |
  Select-Object Name,State,StartMode,StartName,PathName,ProcessId
(Get-Service StoreAssistantWeb).ServicesDependedOn | Select-Object Name,Status
Get-NetTCPConnection -State Listen -LocalPort 8000,55433 | Select-Object LocalAddress,LocalPort,OwningProcess
```

### W02 重启后、登录前自启

1. 关闭自动登录，重启，停留在 Windows 登录界面至少两分钟；记录登录界面的时间及本次实际登录时间，不启动桌面快捷方式或手动服务。
2. 登录后立即重复 W01 的服务查询并保存输出；取本次启动以来 Service Control Manager 的服务启动事件，与本次交互登录事件/可核实的登录时间对照。
3. 必须证明数据库与网页服务启动时间早于本次交互登录。只看到 `Auto` 配置或登录后 `Running` 不足以勾选此项；没有可用的事件/时序证据就记“待验证”。不要为取证擅自更改系统审计策略。
4. 通过桌面图标登录，查回 W01 的资料并完成一次业务查询，证明数据库和 API 可用。再重启一次复验。

```powershell
$offlineBoot = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime
Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Service Control Manager';Id=7036;StartTime=$offlineBoot} |
  Where-Object Message -Match 'StoreAssistant(DB|Web)' | Select-Object TimeCreated,Id,Message
```

### W03 1.0.1 → 1.0.2 升级

1. 从已运行的 1.0.1 隔离快照开始。若 1.0.1 在干净机器首装失败，保留失败证据并使用已有的旧版快照；不能用同版重装代替跨版本升级。
2. 仅构造虚假样例：在库 10、预留 3；建立含两项入库的任务，只确认第一项 2 台，留下一项待确认，此时应为在库 12/预留 3/可售 9。另存一张照片并归档、一个核定待付 5000 分的工费、师傅账号和一份已发布说明书。
3. 记录库房/型号、任务、草稿、已提交操作及回执编号，工费金额和状态、说明书版本与原页、原件文件数及 SHA-256。技术人员记录原单/流水/操作/任务数量与迁移版次。账号接口操作见[后端说明](../docs/guides/backend-development.md)，不假设存在账号管理页面。
4. 安排停写窗口，等待任务停在可恢复状态，关闭其他客户端，先通过开始菜单“门店助手 → 导出门店备份”导出到独立介质；该维护入口需要 Windows 管理员授权，随后还会核验门店老板身份。记录备份哈希并复制到另一处。
5. 运行 1.0.2 EXE；应识别既有数据，输入 1 升级，不重新设置老板。核对新生成的 `data/upgrade-*.zip`、服务路径和新 `active`；旧版本程序目录保留不代表回滚已完成。
6. 登录后逐项核对步骤 2/3 的数据和原图；账号密码与权限仍有效，页面显示 1.0.2；查回原操作回执并使用原操作号重试，确认没有新增流水/原单。待确认项仍可继续核对，不能自动记账。
7. 用刷新或重新登录后的另一客户端核对相同数据，再执行 W02。保存升级实际用时、停写窗口和差异。1.0.1/1.0.2 迁移版次不变是预期，不是迁移漏执行。

### W04 备份换机恢复

1. 在另一干净 Win10 或还原的空白快照上安装 1.0.2，选择“2 从本产品备份恢复”，提供 W03 的完整 ZIP；不先新建门店，也不在已有门店库上叠加恢复。
2. 用备份时点的老板、师傅账号和原密码登录；恢复不会要求设置新的老板密码。逐项执行 W03 第 6 步，核对库存、预留、工费、档案与原图、知识原页、待确认任务和已提交回执；师傅不得读取未授权照片或他人工费。
3. 原件文件数和哈希一致；记录关联、任务数量和幂等核验无重复记账。先比对数据库快照，再记录登录/查询产生的预期会话或核验记录，避免混淆。
4. DeepSeek 默认关闭，本机路径和连接凭据由新安装重建；模型密钥另行配置。完成 W02 后才可评定换机恢复通过。

### W05 失败阻断与恢复处置

仅在隔离快照上操作，由维护人员执行；不在正式电脑制造故障，不删除 `data` 或修改原有集群。

| 故障 | 复现步骤与必须核对的结果 |
| --- | --- |
| 备份失败 | 在新版 EXE 解压后、输入升级确认前，找到本次新建且尚未激活的 release 目录（不要碰 `active` 指向的旧目录），将其中 `pg/bin/pg_dump.exe` 暂时改名后继续。应报失败、不迁移、不更新 `active`，并尝试恢复旧网页服务；重登核对原版本和数据。保存证据后恢复该文件或还原快照 |
| 迁移失败 | 在另一个旧版快照中，同样暂停在升级确认前，把本次新版 release 的 `alembic.ini` 中 `script_location` 指向不存在的目录。应先产生可读的升级前备份，再报迁移失败，不启动新网页服务、不更新 `active`；此用例只注入迁移执行前失败，不证明任意 DDL 故障都可回滚 |
| 损坏备份 | 在空白快照选择“2”，使用复制后篡改数据库字节、增加未列入清单文件或含越界路径的备份。应拒绝且不能激活工作台/新门店配置；允许留下未激活的临时空库供排查，不能把它当作恢复成功。可用新空白快照恢复原始完好备份作为对照 |

真实升级失败时，保留失败 release、`active`、服务路径/状态、迁移版次和脱敏错误，暂停写入。`active` 仍是旧值不代表服务路径或数据库已回退，不能直接删除新版目录、启动旧代码或降级数据库。由维护人员确认失败位置，在独立空白环境用匹配应用与升级前备份执行 W04；全部一致后再由负责人决定恢复服务，并核对备份时点后是否还有未纳入的数据。没有完整自动回滚功能。

### W06 卸载保留与重装

先导出可用备份，记录 `data` 内配置/原件哈希和业务基线。在 Windows 正常卸载入口确认卸载，应移除两个服务及快捷入口，保留 `data`。再装 1.0.2 应识别既有配置，选择备份并恢复运行，不重建老板；重做 W03 第 6 步及 W02。此项仍需在实际系统执行，Python 流程检查不覆盖 C# 卸载器和系统服务删除。

## 本轮检查记录

| 日期/环境 | 检查 | 实际结果 | 证据/限制 |
| --- | --- | --- | --- |
| 2026-12-07 / 开发机 build 22621、PostgreSQL 18.4 | 自动流程及隔离数据库检查 | 15 项通过：11 项流程、1 项真实备份恢复/API 核对、3 项损坏备份拒绝 | 按上面的命令复跑；Windows 服务调用被替换，真实 PG 使用临时集群。不等同于干净 Win10、EXE 安装、系统服务注册或重启验收 |
| 2026-12-07 / 同上、另建临时专用测试库 | 后端全量回归 `python -B -m pytest -q tests` | 343 项通过；最终版新增 15 项另行复跑通过 | `M1_TEST_CONFIG` 指向本轮新集群的 `store_agent_m1_test`，未使用既有业务/开发库；完成后已停止临时集群并删除临时连接配置 |
| 待安排 / 干净 Win10 x64 | W01～W06 | 未执行 | 逐项填写通过/失败/阻塞、实际结果、操作者与证据位置，不预勾选 |

即使自动检查全部通过，M4-03/M4-06 和 DEP-05/DEP-06 的目标机退出条件仍保持未完成。验收资料由负责人核对后决定放行。
