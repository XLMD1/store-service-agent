# 门店助手

门店助手为家电安装与维修门店提供单店协作工作台。老板在电脑上接单、派工、调库存和核账，师傅在手机上查今日安排、核对说明书、回填结果并申报工费。双方共用一套门店数据。师傅账号不能查看或修改库存，也不能查询留货、进货统计和库存流水。

[操作手册 · 44 项](docs/guides/store-workflow-2026-12-14.html) · [安装与恢复](deploy/README.md) · [开发环境](docs/guides/backend-development.md) · [需求与架构](docs/README.md) · [已发布版本](https://github.com/XLMD1/store-service-agent/releases)

**当前源码版本为 v1.3.0。** 新增客户要货、预付款抵扣和客户账单，工作台与业务中心共用业务记录。安装包以 Releases 实际发布的版本为准。门店已安装的旧版本不会随源码提交自动升级。

![老板工作台，展示库存趋势、今日待办和常用操作，数据均为测试样例](docs/design/qa/m7/owner-home-1440.jpg)

## 门店怎么用

### 首次使用

1. 在门店常开的 Windows 10 x64 电脑运行离线安装包。安装包自带 Python 和 PostgreSQL，可选装 GB1S 说明书资料。首次使用选择「新建门店」，设置老板账号。换机恢复请使用「从本产品备份恢复」。
2. 双击桌面「门店助手」，在浏览器登录。老板打开「资料与设置 → 师傅账号」，为每位师傅创建独立账号。
3. 进入「库房与型号」登记基础资料。在「期初建账」按库房和型号录入盘点时点、实物及尚未提走的留货。已有账套跳过此步。
4. 下载上方 HTML 操作手册，在浏览器打开，可按身份筛选、搜索按钮或打印。GitHub 文件预览显示源码时，请使用下载按钮。

### 一张工单从接单到结算

| 谁来办 | 点击路径 | 办完看哪里 |
| --- | --- | --- |
| 老板接单 | 工作工单 → 新建工单 → 安装或维修报修 → 查找客户 → 选地址 → 确认建单并归档 | 待安排。安装填项目、数量和现场要求，维修填故障现象和机型 |
| 老板派工 | 打开工单 → 安排上门 → 选师傅、日期和地址 → 核对提交 | 上门与工费。再次上门沿用原工单 |
| 师傅上门 | 今日安排 → 具体工单 → 开始处理。维修单可点带入维修辅助 | 核对型号、说明书版本及引用页，缺配件时登记等待配件 |
| 师傅申报 | 回填结果 → 同时申报本次工费 → 填实际工作日、项目和本项合计 → 提交 | 我的工费 → 待核对。多人同单分别申报 |
| 老板完工 | 核对跟进记录 → 确认完工 → 按需填下次回访日 | 客户档案和待回访 |
| 老板结算 | 工费台账 → 待核对 → 查看 → 核对应付 → 确认保存。实际结算后再登记门店已付或已从代收款扣除 | 核对与结算记录。完工不会自动付款 |

[安装表单](docs/design/qa/m7-kind/owner-install-1440.jpg) · [维修表单](docs/design/qa/m7-kind/owner-repair-1440.jpg) · [师傅手机反馈](docs/design/qa/m7/worker-feedback-390.jpg) · [老板经营报表](docs/design/qa/m7/owner-business-report-1440.jpg)

单条微信消息或照片可以直接从新建工单整理。历史纸本、群消息或一页多条记录走「售后原始资料 → 查看原件 → 生成草稿 → 核对归档」。老板可在「客户管理 → 查看历史」手动关联库存客户，原始账目保持独立。

### 库存与关店核账

**可售 = 实物在库 − 已预留。** 下面用同一库房、同一型号的虚构样例说明。预留提货只登记一次。

| 当天操作 | 实物在库 | 已预留 | 可售 |
| --- | ---: | ---: | ---: |
| 期初盘点 | 10 | 3 | 7 |
| 登记入库 5 台 | 15 | 3 | 12 |
| 办理留货 2 台 | 15 | 5 | 10 |
| 从原预留提货 2 台 | 13 | 3 | 10 |
| 普通出库 1 台 | 12 | 3 | 9 |

关店时从「经营报表」选择今天或自定义日期，核对总出库、工单进度、工费和结算。总出库包含预留提货。通过「库存流水」追溯原单，通过「库存对账」检查账内一致性。未建账范围不能按零库存理解。

## 系统如何工作

Python 3.12 · FastAPI · SQLAlchemy · PostgreSQL 18 · Alembic · LangGraph · 原生 JavaScript

```mermaid
flowchart TD
    UI["电脑与手机浏览器"] --> API["FastAPI · 会话、权限和请求校验"]
    API --> Agent["任务中心 · 库存任务编排"]
    API --> Stock["库存 · 预留 · 原单更正"]
    Agent -->|"查询或生成待确认草稿"| Stock
    API --> Service["售后来源 · 档案 · 工单 · 工费"]
    API --> Search["维修知识库 · 版本与原页检索"]
    API --> Report["经营报表 · 确定性统计"]
    Stock --> DB[("PostgreSQL")]
    Agent -->|"LangGraph 检查点"| DB
    Service --> DB
    Service --> Files["售后照片原件目录"]
    Search --> DB
    DB --> Report
    Agent -.-> AI["DeepSeek · 按配置启用"]
    Search -.-> AI
    Report -.-> AI
    Service -.->|"报修关键词整理"| AI
```

### 关键设计

| 业务问题 | 工程处理 |
| --- | --- |
| 多人同时预留最后一台 | [库存事务](app/inventory/)在确认时重新校验库存和预留，禁止负库存及超额预留。[操作回执](app/operations/service.py)让重复请求可核验 |
| 对话中断或网络重试 | [库存 Agent](app/agent/graph.py)保存检查点，恢复时核对原操作回执。模型可以查询和整理草稿，正式记账仍由人逐笔确认 |
| 一次报修多次上门 | [工单](app/service_records/tickets.py)关联原档案，按上门安排和师傅分别记录[工费](app/work_fees/)。回填结果和本次工费可以在同一事务提交 |
| 同一故障码适用不同型号 | [检索](app/knowledge/lookup.py)限定完整型号、已发布版本和已核对的页索引。[答复校验](app/knowledge/repair.py)要求引用可追溯，证据不足时保留原页供人工核对 |
| 经营数字需要复核 | [报表](app/business_report.py)由后端计算，区分当期发生额和当前余额。[智能分析](app/business_analysis.py)在限定的统计范围内解读，原始凭据可回查 |

## 当前边界

- **工费**仅支持整笔结算。师傅自报扣款不自动冲减应付。遇到部分扣款或分次付款，先人工核实余款，避免重复付款。台账不执行实际资金划转。
- **客户权限**按当前派工限制师傅的工单，工费只显示本人记录。客户管理仍允许查询其他服务地址的售后历史，关联库存客户后暂不支持页面直接改绑。
- **报表日期**按确认完工时间统计完工单量，按档案中精确到日的维修日期统计实际服务。两者可能不同。安装数量随描述保存，安装工单不自动扣库存。
- **联网与资料**核心台账和已收录的说明书原页可本机使用。照片识别依赖 Windows 本机 OCR。DeepSeek 和在线检查更新需要联网。外出访问需另行配置 HTTPS 入口，见[部署与外出访问](deploy/trial.md)。
- **备份与升级**从 Windows 开始菜单「门店助手 → 导出门店备份」保管数据库与照片原件。升级前核对备份，使用「账户与显示 → 版本与更新」查看版本。配置、密钥、门店备份与客户原件不得提交到仓库。

## 开发与验证

在 Windows 开发机准备 Python 3.12、uv、PostgreSQL 18。以下 PowerShell 命令适用于首次创建独立开发环境。已有集群请按[后端开发指南](docs/guides/backend-development.md)启动，跳过初始化步骤。

```powershell
uv venv .venv --python 3.12
uv pip sync requirements.lock --python .venv/Scripts/python.exe
.venv/Scripts/python.exe scripts/setup_local_postgres.py
$env:APP_CONFIG_FILE = '.local/dev.json'
.venv/Scripts/python.exe -m alembic upgrade head
.venv/Scripts/python.exe -m app.cli init-owner
.venv/Scripts/python.exe -m uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000 --no-proxy-headers
```

开发地址为 [127.0.0.1:8000](http://127.0.0.1:8000/)，服务端直接提供 [app/web](app/web/) 页面。前端检查使用 Node.js 26 或更高版本。另开 PowerShell 运行以下命令。

**测试会清空指定测试库的业务表。** 仅使用专用的本机 `store_agent_m1_test` 库，禁止指向门店库。

```powershell
$env:M1_TEST_CONFIG = '.local/test.json'
.venv/Scripts/python.exe -m pytest -q tests/integration tests/acceptance/test_m4_workflows.py
npm ci
npm run test:frontend
```

本机已用虚构数据验证双角色派工、联合反馈、工费结算、库存与报表核对，并在隔离环境演练历史安装包升级和恢复。实体 Win10 覆盖升级、重启自启、安卓和鸿蒙外出访问仍需现场验收。

[产品需求](docs/prd/store-service-agent-prd-v1.0.md) · [架构设计](docs/architecture/store-service-agent-architecture-v1.0.md) · [开发计划](docs/plans/development-plan-v1.0.md) · [前端开发](docs/guides/frontend-development.md) · [库存 Agent](docs/guides/inventory-agent.md) · [维修评测](evals/repair/README.md) · [完整文档目录](docs/README.md)
