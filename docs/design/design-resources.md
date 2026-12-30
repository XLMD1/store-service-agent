# 门店助手 · 设计资源与页面规范（AI阅读版）

版本 V2.89 · 整理日期 2026-12-30 · 正式页面采用浅色顶栏，业务表单沿用 C 方向。

### 工单代收与上交 · tickets?id · V2.89

老板在关联客户的工单内直接查看本单有效代收、已上交和还需上交，已抵扣工费时另列金额。多笔代收按师傅与日期逐笔展示，从原代收记录登记实际交给门店的钱。保存后原位刷新账单，沿用上交款记录与余额校验。

Edge 隔离样例验证了桌面 1440px 和手机模拟 390px 的布局、部分上交及刷新后的金额。账单集成测试验证上交不重复计入客户收款、重复提交只记一笔。

[服务工单](http://127.0.0.1:8002/#tickets) · [桌面样例](qa/ticket-handover/1440.jpg) · [手机样例](qa/ticket-handover/390.jpg)

### 对账卡片 · billing · V2.88

已实现。卡头按对象显示名称、笔数、两项收支金额和未结金额。展开补充此前欠款及截止日、退款、余额或抵扣，再按单查看。供货商保留待退回和资料不全提示。手机把未结金额放在名称右侧，明细分行对齐。

2026-12-30 已核对 8002 脚本及样式。Edge 隔离样例在 320、390、768、1024、1200、1440 像素下检查三类卡片开合和逐单明细，未发现横向溢出或脚本报错。另核对客户关联跳转、业务类型筛选、供货商截止日期和单独导出。手机为浏览器模拟，真机待验。

- [客户对账](http://127.0.0.1:8002/#billing?view=customers) · [电脑](qa/billing-cards/customers-1440.jpg) · [手机](qa/billing-cards/customers-390.jpg)
- [工费对账](http://127.0.0.1:8002/#billing?view=workers) · [电脑](qa/billing-cards/workers-1440.jpg) · [手机](qa/billing-cards/workers-390.jpg)
- [供货商对账](http://127.0.0.1:8002/#billing?view=suppliers) · [电脑](qa/billing-cards/suppliers-1440.jpg) · [手机](qa/billing-cards/suppliers-390.jpg)

### 业务页面视觉与操作反馈 · shell / home / task-center · V2.87

已实现。保留浅色顶栏、青绿色主操作和原有导航。桌面页头按业务配插画，窄屏优先显示标题和操作。工单突出超期与待办，库存区分可售与留货，金额分组显示并保留两位小数。客户与工单长列表滚动时保留表头。

手机新建工单的确认区位于底部导航上方，屏幕高度不足时随表单滚动。页面加载较慢时显示占位，提交期间提示处理中，成功反馈与警告分开。图表支持减少动态效果。

2026-12-30 本机 8002 已核对首页和 20 份静态资源。Edge 隔离样例覆盖老板、师傅共 49 种页面与角色组合，在 320、390、768、1024、1200、1440 像素下检查 294 次，未发现整页横向溢出或脚本报错。另核对长列表返回位置、窄屏提交区、弹窗、金额、加载提示、图表缩放及单日明细。手机为浏览器模拟，真机和实际软键盘待验。

| 页面编号 | 本机入口 | 样例截图 |
| --- | --- | --- |
| home | [工作台](http://127.0.0.1:8002/#home) | [工作台 1440](qa/business-polish/home-1440.jpg) · [工作台 · 师傅 390](qa/business-polish/home-390.jpg) |
| task-center | [业务中心](http://127.0.0.1:8002/#task-center) | [业务中心 390](qa/business-polish/task-center-390.jpg) |
| service-search | [客户管理](http://127.0.0.1:8002/#service-search) | [客户管理 1440](qa/business-polish/service-search-1440.jpg) · [客户管理 390](qa/business-polish/service-search-390.jpg) |
| tickets | [服务工单](http://127.0.0.1:8002/#tickets) | [服务工单 1440](qa/business-polish/tickets-1440.jpg) · [服务工单 · 新建 390](qa/business-polish/tickets-390.jpg) |
| repair-assistant | [维修辅助](http://127.0.0.1:8002/#repair-assistant) | [维修辅助 390](qa/business-polish/repair-assistant-390.jpg) |
| work-fees | [工费账本](http://127.0.0.1:8002/#work-fees) | [工费账本 1440](qa/business-polish/work-fees-1440.jpg) · [工费账本 · 师傅 390](qa/business-polish/work-fees-390.jpg) |
| inventory | [库存中心](http://127.0.0.1:8002/#inventory) | [库存中心 1440](qa/business-polish/inventory-1440.jpg) · [库存中心 390](qa/business-polish/inventory-390.jpg) |
| inbound | [入库登记](http://127.0.0.1:8002/#inbound) | [入库登记 390](qa/business-polish/inbound-390.jpg) |
| movement | [普通出库](http://127.0.0.1:8002/#movement?kind=inventory_outbound) | [普通出库 1440](qa/business-polish/movement-kind-inventory_outbound-1440.jpg) |
| sales | [客户要货](http://127.0.0.1:8002/#sales) | [客户要货 390](qa/business-polish/sales-390.jpg) |
| reservations | [留货管理](http://127.0.0.1:8002/#reservations) | [留货管理 390](qa/business-polish/reservations-390.jpg) |
| billing | [客户对账](http://127.0.0.1:8002/#billing) | [客户对账 1440](qa/business-polish/billing-1440.jpg) |
| billing | [工费对账](http://127.0.0.1:8002/#billing?view=workers) | [工费对账 390](qa/business-polish/billing-view-workers-390.jpg) |
| billing | [供货商对账](http://127.0.0.1:8002/#billing?view=suppliers) | [供货商对账 1440](qa/business-polish/billing-view-suppliers-1440.jpg) |
| business-report | [经营报表](http://127.0.0.1:8002/#business-report?period=month) | [经营报表 1440](qa/business-polish/business-report-period-month-1440.jpg) |
| catalog | [库房与型号](http://127.0.0.1:8002/#catalog) | [库房与型号 1440](qa/business-polish/catalog-1440.jpg) |

工单详情（tickets?id）已将「本单收费」改为「本单应收费」，保留「记收款」。Edge 隔离样例已核对 1440、390、320 像素下的按钮文字。 [样例截图](qa/business-polish/ticket-charge-1440.jpg)

### 业务页面布局与空状态 · shell / home / task-center · V2.86

桌面端按页面内容分栏，工作台常用操作分两列。业务中心同日有多类记录时显示分类笔数。客户、服务工单、工费、库存、报表和设置保留原有入口，统一标题、筛选、金额和空状态层次。手机端按可用宽度换行，保留底部导航。

初始库存、入库、普通出库和单品留货的电脑端表单在右侧同步显示当前填写内容。生成有效预览后以后台结果为准，编辑后重新核对。手机端省去重复摘要。

2026-12-29 已在本机 8002 核对静态资源。隔离样例库使用 Edge 检查老板、师傅共 49 种页面与角色组合，宽度为 320、390、768、1024、1200、1440 像素，未发现页面横向溢出或脚本报错。另核对入库填写、草稿预览、再次编辑、单品补录、对账标签及模拟多类别业务笔数。手机为浏览器模拟，实机待验。

| 页面编号 | 本机入口 | 样例截图 |
| --- | --- | --- |
| home | [工作台](http://127.0.0.1:8002/#home) | [工作台 1440](qa/business-density/home-1440.jpg) · [工作台 · 师傅 390](qa/business-density/home-390.jpg) |
| task-center | [业务中心](http://127.0.0.1:8002/#task-center) | [业务中心 1440](qa/business-density/task-center-1440.jpg) · [业务中心 390](qa/business-density/task-center-390.jpg) |
| service-search | [客户管理](http://127.0.0.1:8002/#service-search) | [客户管理 390](qa/business-density/service-search-390.jpg) |
| tickets | [服务工单](http://127.0.0.1:8002/#tickets) | [服务工单 1440](qa/business-density/tickets-1440.jpg) |
| repair-assistant | [维修辅助](http://127.0.0.1:8002/#repair-assistant) | [维修辅助 1440](qa/business-density/repair-assistant-1440.jpg) |
| knowledge | [维修资料](http://127.0.0.1:8002/#knowledge) | [维修资料 1440](qa/business-density/knowledge-1440.jpg) |
| work-fees | [工费账本](http://127.0.0.1:8002/#work-fees) | [工费账本 390](qa/business-density/work-fees-390.jpg) |
| inventory | [库存中心](http://127.0.0.1:8002/#inventory) | [库存中心 1440](qa/business-density/inventory-1440.jpg) |
| inbound | [入库登记](http://127.0.0.1:8002/#inbound) | [入库登记 1440](qa/business-density/inbound-1440.jpg) |
| sales | [客户要货](http://127.0.0.1:8002/#sales) | [客户要货 390](qa/business-density/sales-390.jpg) |
| billing | [客户对账](http://127.0.0.1:8002/#billing) | [客户对账 1440](qa/business-density/billing-1440.jpg) |
| business-report | [经营报表](http://127.0.0.1:8002/#business-report) | [经营报表 1440](qa/business-density/business-report-1440.jpg) |
| catalog | [库房与型号](http://127.0.0.1:8002/#catalog) | [库房与型号 1440](qa/business-density/catalog-1440.jpg) |

### 完工时申报工费 · tickets / work-fees · V2.85

师傅选择已完成后可勾选「一起申报工费」，共用日期与完工结果。老板可预览明细和自扣，确认完工后再审核工费。退回补充由原申报人修改或取消勾选。

隔离样例库，Edge 桌面 1440 和手机模拟 390。核对添加明细、合计、自扣预览、退回重提、确认后进入待核对及不勾选流程，无横向溢出。 [手机填报](qa/tickets-theme/combined-submit.jpg) · [老板核对](qa/tickets-theme/combined-owner.jpg) · [工费审核](qa/tickets-theme/combined-audit.jpg)

### 工单完工核对 · home / tickets · V2.84

工作台「待我处理」直达老板待确认完工或师傅待补充列表。师傅提交后只读，老板可核对日期和结果或填写原因退回。师傅重新提交时带入上次内容。工单列表、日历及客户档案同步状态。

隔离样例库，Edge 桌面 1440 和手机模拟 390。验证两端待办跳转、退回原因、重新提交和确认完工，无横向溢出。 [老板核对](qa/tickets-theme/review-owner.jpg) · [师傅补充](qa/tickets-theme/review-worker.jpg)

### 实际完工日期 · tickets / work-fees / business-report · V2.83

已实现。师傅填写实际完工日期，老板确认时可核对修改。旧单沿用确认日并标注来源。老板更正时须说明原因。新申报默认使用完工日，已报工费不变。工单完工统计按实际完工日，操作记录按发生时间。Edge 隔离样例核对 390px 师傅反馈与工费预填、1440px 老板确认与更正。未做手机真机验收。

[服务工单](http://127.0.0.1:8002/#tickets) · [师傅反馈](qa/tickets-theme/actual-worker.jpg) · [老板确认](qa/tickets-theme/actual-owner.jpg) · [更正日期](qa/tickets-theme/actual-correct.jpg) · [工费申报](qa/tickets-theme/actual-fee.jpg)

### 完工日期筛选 · tickets · V2.82

已实现并部署到本机 8002。工单列表选完工日期时，按老板确认完工的北京时间筛选和倒序显示，包含起止日。回访不改完工日，无完工事件的记录不参与。Edge 隔离样例核对老板 1440、390px 与师傅 1440、320px 的同日筛选、日历切换和重置，未做手机真机验收。

[服务工单](http://127.0.0.1:8002/#tickets) · [电脑样例](qa/tickets-theme/completed-1440.jpg) · [手机样例](qa/tickets-theme/completed-390.jpg)

### 服务工单筛选 · tickets · V2.81

已实现。列表默认按建单日或历史归档日筛选，可切换预约日或回访日，列表排序不变。Edge 隔离样例核对 320、390、701、768、1181、1351、1440、1799px 的布局、重置及日历切换。未做手机真机验收。

[服务工单](http://127.0.0.1:8002/#tickets) · [电脑样例](qa/tickets-theme/filter-1440.jpg) · [手机样例](qa/tickets-theme/filter-390.jpg)

### 设备与连接加载 · devices · V2.80

登录设备、免登录时间和备份信息先展示，网卡检测结束仅更新手机访问面板。30 秒内复用网络结果，高级设置可立即重新检测。Edge 隔离样例检查 1120、390、320px，未做手机真机计时。

慢速 Windows 网卡查询可继续在后台等待。检测超时或读取失败时，手机访问面板显示原因并提供「重新检测」。前端回归测试覆盖慢速查询、超时提示和重试入口。

[电脑样例](qa/lan-v2/fast-1120.png) · [窄屏样例](qa/lan-v2/fast-390.png)

### 设备与连接 · devices · V2.79

电脑左侧显示网络、证书和访问设置，右侧管理设备、免登录时间及备份。公用及未知网络不标推荐。手机仅展示原有可用操作，设备按待核对和已授权分组。Edge 隔离样例检查 1120、390、320px，未进行手机真机测试。

[电脑样例](qa/lan-v2/panel-1120.png) · [手机样例](qa/lan-v2/handset-390.png)

### 门店证书限制与换证 · devices · V2.78

开启前说明手机信任风险。旧版证书保留，老板确认换证后显示单一 IP 和 HTTPS 用途，明确手机可能忽略限制。Edge 隔离样例已核对 1120、390、320px，示意二维码不可登录。回环 HTTPS 已验证，鸿蒙真机待验。

[电脑样例](qa/lan-v2/limit-1120.png) · [手机样例](qa/lan-v2/limit-390.png)

### 手机证书与授权安全 · devices · V2.77

手机访问可选。安装前显示信任风险、名称和分组指纹，提醒即将到期、证书异常、原地址不可用或公用网络。关闭默认保留授权，可勾选解除全部。卸载说明独立保留。Edge 隔离样例已核对 1120、390、320px，二维码为样例。真机扫码、安装、卸载与门店网络连通性待验。

[电脑样例](qa/lan-v2/safety-1120.png) · [手机样例](qa/lan-v2/safety-390.png)

### 扫码安装与登录 · devices · V2.76

老板本机按需生成 5 分钟证书下载码，登录码始终使用 HTTPS。Edge 隔离样例核对 1120、390、320px。示意码不可登录，已在回环验证证书内容、撤销、到期及授权。鸿蒙扫码和门店网络仍待实机验收。

[设备与连接](http://127.0.0.1:8002/#devices) · [使用指南](../guides/lan-v2.md) · [桌面样例](qa/lan-v2/qr-1120.png) · [窄屏样例](qa/lan-v2/qr-390.png)

### 手机访问 · devices · V2.75

Windows 优先推荐已连接的物理 Wi-Fi，保留有效的已配置地址。高级设置手动选址，无地址时可重新检测。Edge 隔离样例已核对 1120、390、320px 未开启状态，手机实机扫码和门店网络待验。

[设备与连接](http://127.0.0.1:8002/#devices) · [桌面样例](qa/lan-v2/access-1120.png) · [窄屏样例](qa/lan-v2/access-390.png)

### 账号安全 · login / 头像菜单 · V2.74

老板和师傅通过头像进入改密弹窗。老板在门店电脑可切换至一次性恢复码。Edge 隔离样例在 320、390、1024、1440px 检查两种身份及布局，验证两次输入不一致、改密后重新登录和生成后关闭恢复码。截图仅含样例账号，未展示恢复码。未做手机真机和安装包验收。

[工作台](http://127.0.0.1:8002/#home) · [电脑改密](qa/security/owner-1024.jpg) · [师傅窄屏](qa/security/worker-390.jpg) · [恢复码设置](qa/security/recovery-320.jpg)

### 备份提醒 · home · V2.73

老板电脑工作台使用浅琥珀色图标和独立操作区。已核对 8002 静态文件。Edge 隔离样例在 320、390、1024、1440px 验证无横向溢出、查看备份方式和延后 24 小时提醒。窄屏为电脑浏览器模拟，未改变手机端提醒权限。

[工作台](http://127.0.0.1:8002/#home) · [电脑截图](qa/backup-notice/backup-1024.jpg) · [窄屏截图](qa/backup-notice/backup-320.jpg)

### 门店协作 · login / devices / technicians / work-fees · V2.72

沿用 C 方向。电脑分栏展示连接配置和授权设备，窄屏优先显示待核对设备。师傅账号下重置密码、核对交接，工费账本复用申报表格。Edge 隔离样例核对 320、390、1024、1440px 的登录锁定、页面布局、工费和配件暂存恢复。已核对 8002 静态文件。真实手机、门店网络和安装交付待验。

[设备与连接](http://127.0.0.1:8002/#devices) · [使用指南](../guides/lan-v2.md) · [电脑连接](qa/lan-v2/devices-1024.jpg) · [窄屏连接](qa/lan-v2/devices-390.jpg) · [师傅账号](qa/lan-v2/accounts-1440.jpg) · [手机代记](qa/lan-v2/proxy-390.jpg) · [锁定后登录](qa/lan-v2/lock-390.jpg)

### 核对与结算记录 · work-fee · V2.71

每笔记录独立展示，操作类型用标签区分，实际结算金额加粗，备注用虚线分隔。已核对 8002 静态文件。Edge 隔离样例在 320、390、1024、1440px 验证老板和师傅视图、分笔付款顺序、状态、金额、日期及备注。未做手机真机验收。

[工费账本](http://127.0.0.1:8002/#work-fees) · [电脑记录](qa/fee-history/history-owner-1024.jpg) · [手机记录](qa/fee-history/history-owner-320.jpg)

### 工费结清状态栏 · work-fee · V2.70

结清金额加粗，更多操作默认折叠，窄屏换行。已核对 8002 静态文件。Edge 隔离样例在 320、390、1024、1440px 验证老板与师傅权限差异、展开和撤销原因必填，验证到二次确认，未提交撤销。未做手机真机验收。

[工费账本](http://127.0.0.1:8002/#work-fees) · [电脑结清栏](qa/fee-settled/closed-1024.jpg) · [手机展开](qa/fee-settled/open-390.jpg)

### 工费详情卡片 · work-fee · V2.69

卡片宽度达到 800px 时工作资料和费用分栏，窄卡片按顺序排列。分次付款按笔区分。已核对本机 8002 静态文件与 Edge 隔离样例，老板和师傅在 320、390、1024、1440px 下可查看两笔付款、备注和剩余金额。未做手机真机验收。

[工费账本](http://127.0.0.1:8002/#work-fees) · [电脑分栏](qa/fee-statement/paid-owner-1440.jpg) · [手机明细](qa/fee-statement/paid-owner-390.jpg) · [师傅窄屏](qa/fee-statement/paid-worker-320.jpg)

### 工费账本与详情 · work-fees / work-fee · V2.68

已核对 8002 样式。白底分单，琥珀色待核对、蓝色待结算。明细原位展开，金额分行对齐，剩余金额加粗。Edge 隔离样例在 320、390、1024、1440px 检查老板与师傅视图及横向溢出。未做手机真机验收。

工费表初始化只计算合计。前端回归测试覆盖「我的工费」待申报页可直接返回工作台，以及编辑「无工单记工」后离开时的确认提示。

[工费账本](http://127.0.0.1:8002/#work-fees) · [手机列表](qa/fee-contrast/all-390.jpg) · [展开明细](qa/fee-contrast/review-open-390.jpg) · [电脑核对](qa/fee-contrast/audit-1440.jpg) · [师傅端](qa/fee-contrast/worker-320.jpg) · [查看详情](qa/fee-contrast/worker-review-390.jpg) · [工费明细](qa/fee-contrast/worker-detail-390.jpg)

### 趋势图类型切换 · home · V2.67

已核对本机 8002 脚本和样式。Edge 隔离样例在 320、390、1024、1440px 验证按钮高度、左右键焦点与选中状态、缩放位置保留及每日明细。窄屏保留文字，减少动态效果时关闭滑动过渡。未做手机真机验收。

[工作台](http://127.0.0.1:8002/#home) · [电脑折线图](qa/btn-trend/week-1440.jpg) · [窄屏切换](qa/btn-trend/week-320.jpg) · [手机柱形图](qa/btn-trend/bar-390.jpg)

### 工作台图表类型 · home · V2.66

已核对本机 8002 样式和脚本。Edge 隔离样例在 320、390、1024、1440px 验证默认柱形图、折线切换、近 7 天和近 30 天、缩放后保留日期位置、逐日明细与师傅权限。未做手机真机验收。

[工作台](http://127.0.0.1:8002/#home) · [电脑折线图](qa/line-trend/week-1440.jpg) · [手机折线图](qa/line-trend/week-320.jpg) · [手机柱形图](qa/line-trend/bar-390.jpg) · [手机折线缩放](qa/line-trend/zoom-390.jpg)

### 工作台进出库趋势 · home · V2.65

本机 8002 已核对脚本和样式。Edge 隔离样例在 320、390、1024、1440px 验证老板切换近 7 天与近 30 天、全期、放大缩小、逐日箭头、滑块起点、预留提货明细与核对原单入口。师傅端未显示库存图。经营报表趋势同步回归，未做手机真机验收。

[工作台](http://127.0.0.1:8002/#home) · [电脑近七天](qa/home-trend/week-1440.jpg) · [手机逐日](qa/home-trend/zoom-390.jpg) · [窄屏缩放](qa/home-trend/zoom-320.jpg) · [手机原单明细](qa/home-trend/detail-390.jpg)

### 库存趋势缩放 · business-report · V2.64

本机 8002 已核对脚本和样式。Edge 隔离样例在 320、390、1024、1440px 验证 42 天概览、放大缩小、逐日切换、滑动至区间起点、单日查询和原单明细。全期超过 31 天沿用分组，放大后按已有单据的有效数量逐日统计，出库含预留提货。未做手机真机验收。

[本月经营报表](http://127.0.0.1:8002/#business-report?period=month) · [电脑逐日](qa/trend-theme/daily-1440.jpg) · [手机逐日](qa/trend-theme/daily-390.jpg) · [手机放大](qa/trend-theme/zoom-390.jpg) · [全期概览](qa/trend-theme/all-320.jpg)

### 留货、统计与资料设置 · V2.63

本机 8002 已核对样式。Edge 隔离样例比对改版前后页面标题、控件类型、名称和必填状态，老板端 16 个视图各测 320、390、768、1024、1440px，师傅端维修资料、历史导入各测 390 和 1440px。核对留货查询、展开资料、账号、库房和切换自定义日期，未见页面横向溢出。未做手机真机或全部业务写入验收。

- m1-reservations · [留货管理](http://127.0.0.1:8002/#reservations) · [1440](qa/remaining-theme/reservations-1440.jpg) · [390](qa/remaining-theme/reservations-390.jpg)
- movement · [单品留货](http://127.0.0.1:8002/#movement?kind=reservation_create&single=1) · [1440](qa/remaining-theme/movement-1440.jpg) · [390](qa/remaining-theme/movement-390.jpg)
- m1-opening · [登记初始库存](http://127.0.0.1:8002/#opening) · [1440](qa/remaining-theme/opening-1440.jpg) · [390](qa/remaining-theme/opening-390.jpg)
- m1-correction · [原单数量更正](http://127.0.0.1:8002/#correction) · [1440](qa/remaining-theme/correction-1440.jpg) · [390](qa/remaining-theme/correction-390.jpg)
- billing · [客户对账](http://127.0.0.1:8002/#billing) · [1440](qa/remaining-theme/billing-1440.jpg) · [390](qa/remaining-theme/billing-390.jpg)
- billing · [工费对账](http://127.0.0.1:8002/#billing?view=workers) · [1440](qa/remaining-theme/billing-workers-1440.jpg) · [390](qa/remaining-theme/billing-workers-390.jpg)
- billing · [供货商对账](http://127.0.0.1:8002/#billing?view=suppliers) · [1440](qa/remaining-theme/billing-suppliers-1440.jpg) · [390](qa/remaining-theme/billing-suppliers-390.jpg)
- business-report · [经营概览](http://127.0.0.1:8002/#business-report) · [1440](qa/remaining-theme/business-report-1440.jpg) · [390](qa/remaining-theme/business-report-390.jpg)
- m1-statistics · [进货分析](http://127.0.0.1:8002/#business-report?view=stock) · [1440](qa/remaining-theme/business-report-stock-1440.jpg) · [390](qa/remaining-theme/business-report-stock-390.jpg)
- knowledge · [维修资料](http://127.0.0.1:8002/#knowledge) · [1440](qa/remaining-theme/knowledge-1440.jpg) · [390](qa/remaining-theme/knowledge-390.jpg)
- sources · [导入历史资料](http://127.0.0.1:8002/#sources) · [1440](qa/remaining-theme/sources-1440.jpg) · [390](qa/remaining-theme/sources-390.jpg)
- technicians · [师傅账号](http://127.0.0.1:8002/#technicians) · [1440](qa/remaining-theme/technicians-1440.jpg) · [390](qa/remaining-theme/technicians-390.jpg)
- m1-catalog · [库房与型号](http://127.0.0.1:8002/#catalog) · [1440](qa/remaining-theme/catalog-1440.jpg) · [390](qa/remaining-theme/catalog-390.jpg)
- deepseek-settings · [DeepSeek 设置](http://127.0.0.1:8002/#deepseek-settings) · [1440](qa/remaining-theme/deepseek-settings-1440.jpg) · [390](qa/remaining-theme/deepseek-settings-390.jpg)

### 客户要货 · sales · V2.62

本机 8002 样式已核对。Edge 隔离样例在 320、390、1024、1440px 核对商品与配件增删、可售数量、整单优惠和两种确认弹窗，分别提交留货或直接出库并打开要货单详情，未见横向溢出。未做手机真机验收。

[客户要货](http://127.0.0.1:8002/#sales) · [电脑混合开单](qa/sales-theme/mixed-1440.jpg) · [手机商品清单](qa/sales-theme/mixed-320.jpg) · [手机合计](qa/sales-theme/total-390.jpg) · [手机留货确认](qa/sales-theme/reserve-320.jpg) · [电脑直接出库](qa/sales-theme/direct-1440.jpg)

### 出库 · m1-outbound / m1-pickup · V2.61

已在本机 8002 核对样式与脚本。Edge 隔离样例在 320、390、1024、1440px 核对出库方式切换、型号选择、改量后原预览失效、普通出库记账回执和预留查询、提货弹窗打开，未见横向溢出。未做手机真机验收。

[普通出库](http://127.0.0.1:8002/#movement?kind=inventory_outbound) · [预留提货](http://127.0.0.1:8002/#movement?kind=reservation_pickup) · [电脑核对](qa/outbound-theme/preview-1440.jpg) · [手机填单](qa/outbound-theme/form-390.jpg) · [手机核对](qa/outbound-theme/preview-320.jpg) · [预留提货查询](qa/outbound-theme/pickup-390.jpg)

### 入库登记 · inbound · V2.60

已在本机 8002 核对样式与脚本。供货方、单价和货款集中展示，预览突出确认后预计数量。Edge 隔离样例在 320、390、1024、1440px 核对长型号列表、初始库存入口返回、具体时间切换、货款联动、草稿修改后重新预览、确认入库和回执。未做手机真机验收。

[入库登记](http://127.0.0.1:8002/#inbound) · [电脑填写与核对](qa/inbound-theme/inbound-1440.jpg) · [手机填单](qa/inbound-theme/inbound-390.jpg) · [长型号选择](qa/inbound-theme/models-390.jpg) · [手机核对](qa/inbound-theme/preview-320.jpg) · [入库回执](qa/inbound-theme/receipt-390.jpg)

### 库存中心 · inventory / ledger / count · V2.59

已在本机 8002 核对页面引用和样式。三页统一选中样式，手机按型号分卡，流水分列在库和预留变化，盘点突出差异。Edge 在 320、390、1024、1440px 使用隔离样例验证库存合计、型号筛选、异常明细及重查恢复、流水原单、快捷日期与盘点预览。未提交盘点调整，未做手机真机验收。

[库存总览](http://127.0.0.1:8002/#inventory) · [库存流水](http://127.0.0.1:8002/#ledger) · [库存盘点](http://127.0.0.1:8002/#count) · [电脑总览](qa/inventory-theme/normal-1440.jpg) · [手机型号明细](qa/inventory-theme/list-390.jpg) · [异常核对](qa/inventory-theme/issue-1024.jpg) · [流水筛选](qa/inventory-theme/ledger-320.jpg) · [查看原单](qa/inventory-theme/event-390.jpg) · [手机盘点](qa/inventory-theme/count-390.jpg) · [盘点预览](qa/inventory-theme/preview-1440.jpg)

### 工费账本 · work-fees / work-fee · V2.58

已在本机 8002 核对样式与脚本。账本区分页面切换与状态筛选，突出待付金额、自扣待核对和逐单明细。Edge 隔离样例在 320、390、1024、1440px 核对老板与师傅视图、批量选择、无工单记工表单、分项合计和结算明细。1440px 样例申报 750 元，核对自扣 200 元后剩余待付 550 元。未做手机真机验收。

[工费账本](http://127.0.0.1:8002/#work-fees) · [电脑账本](qa/ledger-theme/start-owner-1440.jpg) · [手机批量核对](qa/ledger-theme/review-open-390.jpg) · [师傅申报](qa/ledger-theme/sheet-320.jpg) · [无工单记工](qa/ledger-theme/manual-390.jpg) · [自扣审核](qa/ledger-theme/audit-1440.jpg) · [待结算明细](qa/ledger-theme/payment-390.jpg)

### 维修辅助 · repair-assistant · V2.57

已在本机 8002 核对样式与脚本。电脑端左侧查询、右侧阅读，手机端按顺序排列。厂家处理建议与故障说明分别列出，保留原页引用。Edge 在 320、390、1024、1440px 用隔离样例说明书和模拟答复核对老板及师傅查询、预览、追问、反馈入口、切换型号清空结果和老板查看评测反馈。未做手机真机或在线模型验收。

[维修辅助](http://127.0.0.1:8002/#repair-assistant) · [手机查询](qa/repair-theme/start-owner-390.jpg) · [电脑维修依据](qa/repair-theme/answer-owner-1440.jpg) · [师傅维修依据](qa/repair-theme/answer-worker-320.jpg) · [补充追问](qa/repair-theme/follow-worker-390.jpg) · [原页预览](qa/repair-theme/reader-owner-1024.jpg)

### 服务工单 · tickets · V2.56

已在本机 8002 核对页面引用和样式。列表与日历沿用业务中心的选中样式，手机工单分卡显示。Edge 隔离样例在 320、390、1024、1440px 验证老板和师傅的状态筛选、日历选日、重置、详情及未完成表单展开，核对老板新建安装和维修页面。未做手机真机验收。

[服务工单](http://127.0.0.1:8002/#tickets) · [电脑工单](qa/tickets-theme/owner-1440.jpg) · [手机工单](qa/tickets-theme/rows-owner-390.jpg) · [日历](qa/tickets-theme/calendar-owner-390.jpg) · [师傅详情](qa/tickets-theme/detail-worker-320.jpg) · [新建维修](qa/tickets-theme/repair-1440.jpg) · [新建安装](qa/tickets-theme/installation-390.jpg)

### 客户管理 · service-search · V2.55

已在本机 8002 核对样式和脚本。新增客户移至页头，六类客户在电脑上横排、手机上分两行。详情页分开显示资料编辑与业务入口。Edge 隔离样例在 320、390、1024、1440px 核对搜索重置、维修分类、详情、新增与编辑弹窗、归档和恢复。未做手机真机验收。

[客户管理](http://127.0.0.1:8002/#service-search) · [电脑客户列表](qa/directory-theme/list-1440.jpg) · [手机客户列表](qa/directory-theme/list-390.jpg) · [客户详情](qa/directory-theme/profile-390.jpg) · [新增客户](qa/directory-theme/create-320.jpg) · [已归档客户](qa/directory-theme/archived-1024.jpg)

### 业务中心 · task-center / m1-pending · V2.54

已在本机 8002 核对样式和脚本。三类入口沿用工作台选中样式，业务记录按类别显示图标，金额突出，时间和经办人放在摘要下方。日期、任务筛选和草稿沿用原权限与内容。Edge 隔离样例在 320、390、1024、1440px 核对老板和师傅视图、日期切换、原单跳转返回、智能任务筛选和老板待处理草稿。未做手机真机验收。

[业务中心](http://127.0.0.1:8002/#task-center) · [电脑业务记录](qa/center-theme/owner-1440.jpg) · [手机业务记录](qa/center-theme/owner-390.jpg) · [选日期](qa/center-theme/calendar-390.jpg) · [智能任务](qa/center-theme/tasks-1024.jpg) · [待处理草稿](qa/center-theme/pending-320.jpg)

### 工作台 · home · V2.53

已在本机 8002 核对样式和脚本。概况卡按图标配色，板块标题与趋势选择沿用松石绿，待办数量大于零时用琥珀色突出。师傅手机端上门地址可换行，状态另起一行。Edge 隔离样例在 320、390、1024、1440px 核对老板和师傅工作台、趋势切换、更多操作、新建任务弹窗、最近业务、待办筛选、今日安排与工单跳转。未做手机真机验收。

[工作台](http://127.0.0.1:8002/#home) · [老板电脑](qa/home-theme/home-owner-1440.jpg) · [老板手机](qa/home-theme/home-owner-390.jpg) · [师傅电脑](qa/home-theme/home-worker-1440.jpg) · [师傅手机](qa/home-theme/home-worker-320.jpg)

### 登录页 · m1-login · V2.52

已在本机 8002 核对脚本、样式和图标。宽屏左侧展示标识与本地门店插画，右侧登录，780px 及以下保留单列表单。原文字、必填、自动填充属性和认证流程不变。Edge 隔离样例在 320、390、768、800、1024、1440px 下核对老板和师傅登录、必填校验、Tab 和回车，390px 验证错误密码后重试。未做手机真机验收。

[登录](http://127.0.0.1:8002/#login) · [登录 1440](qa/login-theme/login-owner-1440.jpg) · [登录 390](qa/login-theme/login-owner-390.jpg) · [登录 320](qa/login-theme/login-owner-320.jpg)

### 头像菜单 · shell / workbench-preferences · V2.51

已在本机 8002 核对样式和脚本。顶部显示账号、登录状态和退出入口，下方依次为页面背景、页面模式、版本与更新。Edge 隔离样例在 320、390、1024、1440px 核对老板及师傅菜单、背景与模式切换、Esc 和退出登录。长更新说明与下载入口使用模拟内容，未下载或安装更新，未做手机真机验收。

[工作台](http://127.0.0.1:8002/#home) · [电脑账号菜单](qa/account-panel/menu-owner-1440.jpg) · [手机账号菜单](qa/account-panel/menu-owner-390.jpg) · [师傅账号菜单](qa/account-panel/menu-worker-390.jpg)

### 电脑搜索功能 · shell / function-finder · V2.50

已在本机 8002 核对样式。电脑搜索弹窗保留三列，采用手机端的分类标记和当前页高亮，搜索框固定在列表上方。Edge 隔离样例在 1024×720、1366×768、1799×974 下核对老板和师傅入口、Ctrl+K、方向键、回车、Esc、搜索和工单跳转，手机布局回归通过。

[工作台](http://127.0.0.1:8002/#home) · [老板搜索](qa/finder-desktop/home-owner-1366.jpg) · [师傅搜索](qa/finder-desktop/tickets-worker-1024.jpg)

### 手机全部功能 · shell / function-finder · V2.49

已在本机 8002 核对样式和脚本。底栏「全部」沿用原分组和权限，双列展示入口，当前页松石绿底白字。搜索框与关闭按钮固定在列表上方。Edge 隔离样例在 320、390、430、768px 下核对老板与师傅入口、滚动重开、搜索、空结果和工单跳转，未做手机真机验收。

[工作台](http://127.0.0.1:8002/#home) · [老板菜单](qa/finder-mobile/home-owner-390.jpg) · [师傅菜单](qa/finder-mobile/tickets-worker-390.jpg)

### 手机底栏选中状态 · shell / home · V2.48

已在本机 8002 核对样式。沿用五栏布局，当前页使用与顶栏一致的松石绿底、白色图标和加粗白字，按下其他入口显示浅绿反馈。Edge 隔离样例核对老板和师傅在 320、390、430px 下的栏目切换、选中状态和「全部」入口，无横向溢出。未做手机真机验收。

[工作台](http://127.0.0.1:8002/#home) · [老板工作台](qa/nav-mobile/0-owner-390.jpg) · [师傅工单](qa/nav-mobile/1-worker-320.jpg)

### 顶栏选中状态 · shell / home · V2.47

已实现。当前栏目采用松石绿底白字，其他栏目悬停或展开时显示浅绿底，子菜单当前项增加左侧标记。Edge 隔离样例已核对老板和师傅在 1024、1440、1799px 下切换至服务工单，390px 下沿用手机导航。未做真机验收。

[工作台](http://127.0.0.1:8002/#home) · [工作台选中](qa/nav-current/home-owner-1440.jpg) · [老板菜单](qa/nav-current/menu-owner-1024.jpg) · [师傅菜单](qa/nav-current/menu-worker-1440.jpg)

### 客户归档与恢复 · service-search · V2.46

已实现。无关联业务的客户可删除。已有历史的客户可在处理完待办和账款后归档，归档期间保留历史，从已归档客户进入详情可恢复。Edge 隔离样例已核对 1440、390px 下的归档确认、列表、历史账单和恢复流程，未做手机真机验收。

[已归档客户](http://127.0.0.1:8002/#service-search?view=archived) · [电脑列表](qa/customer-archive/archived-1440.jpg) · [电脑详情](qa/customer-archive/restore-1440.jpg) · [手机列表](qa/customer-archive/archived-390.jpg) · [手机详情](qa/customer-archive/restore-390.jpg)

### 库存总览与型号明细 · inventory · V2.45

已实现。全店核对和查询范围分开展示，库房合计前置，电脑端按列比较，手机端分行展示。未登记型号不计入合计。Edge 隔离样例在 320、390、1024、1440px 下核对多型号合计、按型号查询、异常检查和无横向溢出，未做手机真机验收。

[库存总览](http://127.0.0.1:8002/#inventory) · [电脑总览](qa/inventory-overview/normal-1440.jpg) · [手机总览](qa/inventory-overview/normal-390.jpg) · [手机明细](qa/inventory-overview/list-390.jpg) · [单型号及异常](qa/inventory-overview/issue-1024.jpg)

### 库存总览自动检查 · inventory / reconciliation · V2.44

已实现。取消独立账面核对页面，旧链接转到库存总览。具备库存更正权限的账号可查看全店核对时间、异常和未登记情况。后台每 5 分钟检查，进入总览或点击重新检查时实时核对，不修改库存。Edge 隔离样例验证 390px、1440px 下正常、异常明细及重查恢复，手机真机未验收。

[库存总览](http://127.0.0.1:8002/#inventory) · [正常1440px](qa/stock-health/normal-1440.jpg) · [异常1440px](qa/stock-health/issue-1440.jpg) · [正常390px](qa/stock-health/normal-390.jpg) · [异常390px](qa/stock-health/issue-390.jpg)

### 提货数量步长 · m1-reservations / sales · V2.43

已实现。按个、件、台等计数且待提量为整数时，提货箭头每次增减 1。按米等计量及已有小数余量保留三位小数。Edge 隔离样例在 390px 下验证增压泵从 2 个减至 1 个，货款同步更新。

[留货管理](http://127.0.0.1:8002/#reservations) · [提货样例](qa/pickup-step/step-390.jpg)

### 统一提货表单 · m1-reservations / sales · V2.42

已实现。要货单与普通留货共用商品、提货日期与依据、收款和核对区。要货单原价只读，普通留货可填单价。Edge 隔离样例核对 390px 和 1440px 布局、部分提货、预付抵扣及连续提交，未做手机真机验收。

[留货管理](http://127.0.0.1:8002/#reservations) · [要货单1440px](qa/same-pickup/sale-1440.jpg) · [普通留货1440px](qa/same-pickup/pickup-1440.jpg) · [要货单390px](qa/same-pickup/sale-390.jpg) · [普通留货390px](qa/same-pickup/pickup-390.jpg)

### 留货弹窗提货 · m1-reservations · V2.41

已实现。普通留货在弹窗内核对数量、日期和提货依据，有记账权限时填写单价及实收，核对库存后确认。要货单沿用原报价和预付抵扣。Edge 隔离样例已核对 390px 和 1440px 布局、部分提货与全提，未做手机真机验收。

[留货管理](http://127.0.0.1:8002/#reservations) · [电脑](qa/pickup-dialog/pickup-1440.jpg) · [手机](qa/pickup-dialog/pickup-390.jpg)

### 留货卡片分隔 · m1-reservations · V2.40

已实现。单品留货和要货单采用统一外框、左侧色条和 20px 间距，商品表格使用浅色分隔线。Edge 隔离样例在 390px 和 1440px 下核对混合列表与提货入口，未做手机真机验收。

[留货管理](http://127.0.0.1:8002/#reservations) · [电脑](qa/card-borders/holds-1440.jpg) · [手机](qa/card-borders/holds-390.jpg)

### 统一留货卡片 · m1-reservations / sales · V2.39

已实现。单品留货和要货单共用标题、商品及操作布局。单品不显示价格，库存商品可查对应流水。Edge 隔离样例在 390px 和 1440px 下核对混合列表、部分提货、已取消筛选与提货入口，未做手机真机验收。

[留货管理](http://127.0.0.1:8002/#reservations) · [电脑](qa/unified-holds/holds-1440.jpg) · [手机](qa/unified-holds/holds-390.jpg)

### 留货价格展示 · m1-reservations / sales · V2.38

已实现。商品行只列原价小计，底部汇总商品总价、整单优惠和优惠后总价。无优惠时只列商品总价。Edge 隔离样例核对 390px 和 1440px 布局、全单和部分提货金额，未做手机真机验收。

[留货管理](http://127.0.0.1:8002/#reservations) · [电脑](qa/sale-prices/holds-1440.jpg) · [手机](qa/sale-prices/holds-390.jpg)

### 留货管理 · m1-reservations / sales · V2.37

已实现。多商品卡片分区显示客户、商品待提量、报价和预付款。Edge 隔离样例核对 390px 和 1440px 布局，验证提货和取消弹窗、要货单详情及客户详情，未做手机真机验收。

[留货管理](http://127.0.0.1:8002/#reservations) · [电脑](qa/sale-holds/holds-1440.jpg) · [手机](qa/sale-holds/holds-390.jpg)

### 客户对账业务筛选 · billing?view=customers · V2.36

已实现。点击全部业务、要货货款、安装收费或维修收费自动查询，按当前业务、客户及日期导出。Edge 隔离样例已核对 390px 和 1440px 布局、切换及下载链接，未做手机真机验收。

[客户对账](http://127.0.0.1:8002/#billing?view=customers) · [电脑](qa/customer-business/goods-1440.jpg) · [手机](qa/customer-business/goods-390.jpg)

### 客户对账逐单明细 · billing?view=customers · V2.35

已实现。按原单展示截至结束日的金额，展开查看期间账目。合并收款只列一次，可按关联单号跳转核对。Edge 隔离样例已核对 390px 和 1440px 布局、同名商品分单、合并收款和关联跳转，未做手机真机验收。

[客户对账](http://127.0.0.1:8002/#billing?view=customers) · [电脑](qa/customer-orders/customers-1440.jpg) · [手机](qa/customer-orders/customers-390.jpg)

### 工费对账逐单明细 · billing?view=workers · V2.34

已实现。按工费单号归组，展开查看本期确认、自扣和门店付款。往期单展示此前未付。Edge 隔离样例已核对 390px 和 1440px 布局、原工单和跨月分次付款。已验证筛选日期及师傅后，审核与结算、汇总与导出可双向切换。未做手机真机验收。

[工费对账](http://127.0.0.1:8002/#billing?view=workers) · [电脑](qa/fee-orders/workers-1440.jpg) · [手机](qa/fee-orders/workers-390.jpg)

### 供货商对账 · billing?view=suppliers · V2.33

已实现。指定入库开始日期后显示此前欠供货商金额及截止日期，Excel 汇总同步。Edge 隔离样例已核对 390px 和 1440px 布局、跨月、跨年、闰日切换、供货商选择和重置，未做手机真机验收。

[供货商对账](http://127.0.0.1:8002/#billing?view=suppliers) · [电脑](qa/supplier-cutoff/selected-1440.jpg) · [手机](qa/supplier-cutoff/selected-390.jpg)

### 客户对账 · billing?view=customers · V2.32

已实现。此前客户欠款下方显示查询开始日前一天，Excel 汇总同步说明，负数表示客户有余额。Edge 隔离样例已核对 390px 和 1440px 的跨月、跨年和闰日切换，未做手机真机验收。

[客户对账](http://127.0.0.1:8002/#billing?view=customers) · [电脑](qa/customer-cutoff/customers-1440.jpg) · [手机](qa/customer-cutoff/customers-390.jpg)

### 工费对账 · billing?view=workers · V2.31

已实现。此前欠师傅下方标注查询开始日前一天，Excel 汇总同步说明。Edge 隔离样例已核对 390px 和 1440px 的跨月、跨年及闰日切换，未做手机真机验收。

[工费对账](http://127.0.0.1:8002/#billing?view=workers) · [电脑](qa/fee-cutoff/workers-1440.jpg) · [手机](qa/fee-cutoff/workers-390.jpg)

### 工费结清与撤销 · work-fee / fee-reopen · V2.30

已实现。已付、已扣及混合结清后隐藏处理表单和「添加同单师傅」，老板从更多操作撤销最近一笔，填写原因后再确认。Edge 隔离样例在 1440px 核对单笔撤销，在 390px 核对分次付款及取消操作，撤销仅恢复最后一笔的待付金额。390px、1440px 已核对待付时可添加、结清后隐藏、撤销后恢复。未做手机真机验收。

[工费账本](http://127.0.0.1:8002/#work-fees) · [电脑结清提示](qa/fee-closed/closed-1440.jpg) · [手机结清提示](qa/fee-closed/closed-390.jpg) · [手机二次确认](qa/fee-reopen/confirm-390.jpg)

### 未自扣工费付款 · work-fee / fee-decision · V2.28

已实现。未自扣时直接显示核定工费和还需支付，不提供自扣选项。更多操作按结算情况提供更正或撤销。Edge 隔离样例核定 80 元，1440px 全付后结清，390px 付款 30 元后剩余 50 元。未做手机真机验收。

[待结算](http://127.0.0.1:8002/#work-fees?state=payable) · [电脑](qa/no-deduction/pay-1440.jpg) · [手机](qa/no-deduction/pay-390.jpg)

### 部分自扣后的余款结算 · work-fee / fee-decision · V2.27

已实现。已确认部分自扣且无新申请时，默认登记门店付款，更多操作可补记再次自扣或撤销最近结算。Edge 隔离样例中核定 80 元、已扣 40 元，1440px 登记付款 40 元后结清，390px 另测追加自扣 10 元后剩余 30 元。未做手机真机验收。

[待结算](http://127.0.0.1:8002/#work-fees?state=payable) · [登记余款](qa/partial-fee/pay-1440.jpg) · [补记自扣](qa/partial-fee/again-390.jpg)

### 工费账本 · work-fees / fee-results · V2.26

已实现。每笔工费单独展示状态、工作、师傅与金额，批量勾选高亮。Edge 隔离样例已核对 390px、1440px 的全部记录、待核对、待结算和展开明细，未做手机真机验收。

[工费账本](http://127.0.0.1:8002/#work-fees) · [全部记录](qa/fee-cards/all-1440.jpg) · [待核对](qa/fee-cards/review-1440.jpg) · [手机批量核对](qa/fee-cards/review-open-390.jpg) · [手机待结算](qa/fee-cards/payable-open-390.jpg)

### 工费明细 · work-fee / fee-overview · V2.25

已实现。工作内容与状态并列，工单按派工记录展示上门日期，档案编号折叠，待付金额突出显示。Edge 隔离样例验证师傅申报、老板核对及自扣计算，未做手机真机验收。

[工费账本](http://127.0.0.1:8002/#work-fees) · [师傅手机](qa/fee-detail/detail-390.jpg) · [老板电脑](qa/fee-detail/owner-1440.jpg)

### 工作台最近业务 · home / daily-recent · V2.24

已实现。分类图标搭配加粗操作名，摘要在下方，经办人与时间靠右。保留原单跳转。Edge 隔离样例已检查师傅 390px、1440px 和老板 1440px，无横向溢出，样例标题均为一行。未做手机真机验收。

[工作台](http://127.0.0.1:8002/#home) · [师傅手机](qa/recent-ui/worker-390.jpg) · [师傅电脑](qa/recent-ui/worker-1440.jpg) · [老板电脑](qa/recent-ui/owner-1440.jpg)

### 师傅工作台与业务中心 · home / task-center · V2.23

已实现。师傅只显示服务相关入口，库存旧链接返回工作台。Edge 隔离样例在 390px 和 1440px 核对师傅工作台、业务中心、工单、维修辅助和工费，1440px 核对老板库存入口。未做手机真机验收。

[工作台](http://127.0.0.1:8002/#home) · [业务中心](http://127.0.0.1:8002/#task-center) · [师傅手机](qa/tech-access/home-390.jpg) · [师傅电脑](qa/tech-access/home-1440.jpg)

### 师傅自扣与老板核对代收款 · work-fees / work-fee · V2.22

已实现。师傅自扣只填金额和日期，老板确认时选择本人可用代收款或线下扣取。无符合条件的记录时显示线下扣取提示。Edge 隔离样例在 390px 申报自扣 200 元，1440px 关联原代收 300 元并核对剩余工费 550 元。未做手机真机验收。

[工费审核](http://127.0.0.1:8002/#work-fees?state=review) · [worker-390](qa/fee-link/worker-390.jpg) · [owner-1440](qa/fee-link/owner-1440.jpg)

### 师傅自填工费表 · work-fees / work-fee · V2.21

已实现。派工申报、无工单记工和修改申报统一使用收费项目与金额表格，表尾合计，自扣单列。每行填该项总金额，历史数量保留。Edge 隔离样例在 390px 和 1440px 核对添加、删除、合计、回填、老板审核和自扣，未做手机真机验收。

[我的工费](http://127.0.0.1:8002/#work-fees?state=assigned) · [sheet-390](qa/fee-table/sheet-390.jpg) · [edit-1440](qa/fee-table/edit-1440.jpg) · [owner-1440](qa/fee-table/owner-1440.jpg)

### 工费分项与自扣计算 · work-fees / work-fee · V2.20

已实现。基础工费不含附加费用，数量仅作记录。师傅可添加上门费、高空作业费和其他费用。Edge 隔离样例在 390px 申报 600 + 50 + 100 元，自扣 200 元，1440px 老板端核对明细并确认，剩余待付 550 元。未做手机真机验收。

[我的工费](http://127.0.0.1:8002/#work-fees?state=assigned) · [worker-390](qa/fee-math/worker-390.jpg) · [owner-1440](qa/fee-math/owner-1440.jpg)

### 师傅待申报与无工单记工 · work-fees · V2.19

已实现。师傅默认进入待申报，派工行内展开申报，无派工时展开无工单记工。待申报隐藏结算汇总。老板审核、结算权限与接口保持原样。隔离样例在 Edge 390px 和 1440px 核对分项、重试和无工单自扣，未做手机真机验收。

[我的工费](http://127.0.0.1:8002/#work-fees?state=assigned) · [pending-390](qa/fee-merged/pending-390.jpg) · [claim-390](qa/fee-merged/claim-390.jpg) · [claim-1440](qa/fee-merged/claim-1440.jpg) · [worker-390](qa/fee-merged/worker-390.jpg)

### 历史资料导入与客户分类 · sources / service-draft · V2.18

已实现。服务工单直接进入导入页，工单原件分开展示，有授权时显示授权入口。每条草稿预览时选择工作类型，核对客户后归档。Edge 隔离样例在 390px 和 1440px 检查列表和归档预览，390px 验证归档后客户安装标签。未做手机真机验收。

[导入历史资料](http://127.0.0.1:8002/#sources) · [list-1440](qa/history-import/list-1440.jpg) · [records-390](qa/history-import/records-390.jpg) · [review-1440](qa/history-import/review-1440.jpg) · [review-390](qa/history-import/review-390.jpg)

### 工单列表内地址汇总 · tickets · V2.17

已实现。更多操作取消按地址查档。更多筛选提供按地址汇总和已作废，复用原档案权限。精确筛选保留型号、故障码、维修日期和关联师傅。Edge 隔离样例在 390px 和 1440px 核对地址空格、搜索词传递、精确筛选、作废空状态及旧链接。未做手机真机验收。

[工单列表](http://127.0.0.1:8002/#tickets) · [group-1440.jpg](qa/address-inline/group-1440.jpg) · [group-390.jpg](qa/address-inline/group-390.jpg) · [precise-1440.jpg](qa/address-inline/precise-1440.jpg) · [precise-390.jpg](qa/address-inline/precise-390.jpg)

### 统一服务记录列表 · tickets / service-detail · V2.16

已实现。老板列表合并有效工单与未开单的有效历史记录，更多筛选可单看历史记录。日历只展示安排。更多操作保留导入、按地址查档及整理任务。Edge 隔离样例在 390px 和 1440px 核对列表、历史筛选、详情定位、旧链接和导入。手机真机待验。

[工单列表](http://127.0.0.1:8002/#tickets) · [按地址查档](http://127.0.0.1:8002/#tickets?view=addresses) · [detail-1440.jpg](qa/unified-list/detail-1440.jpg) · [detail-390.jpg](qa/unified-list/detail-390.jpg) · [list-1440.jpg](qa/unified-list/list-1440.jpg) · [list-390.jpg](qa/unified-list/list-390.jpg) · [more-1440.jpg](qa/unified-list/more-1440.jpg) · [more-390.jpg](qa/unified-list/more-390.jpg)

### 工单原始资料与历史导入 · tickets?id / tickets?view=history / sources · V2.15

已实现。移除工作台和独立导航入口。工单详情按原件权限显示折叠区，展开读取建单原文或照片。历史档案可导入资料，保留原链接、草稿和授权。Edge 隔离样例在 390px 和 1440px 核对原文、照片、历史导入和页面宽度，手机真机待验。

[历史档案](http://127.0.0.1:8002/#tickets?view=history) · [导入历史资料](http://127.0.0.1:8002/#sources) · [history-1440.jpg](qa/ticket-original/history-1440.jpg) · [history-390.jpg](qa/ticket-original/history-390.jpg) · [import-1440.jpg](qa/ticket-original/import-1440.jpg) · [import-390.jpg](qa/ticket-original/import-390.jpg) · [text-1440.jpg](qa/ticket-original/text-1440.jpg) · [text-390.jpg](qa/ticket-original/text-390.jpg)

### 维修工单选填项与工费账本 · tickets?new=1 / work-fees · V2.14

已实现。维修工单的设备型号、设备类型、故障码、预约上门日标为选填，问题描述必填。工费账本移除派单入口。Edge 隔离样例在 390px 和 1440px 核对表单与账本，1440px 验证四项留空建单成功。未做手机真机验收。

[新建工单](http://127.0.0.1:8002/#tickets?new=1) · [工费账本](http://127.0.0.1:8002/#work-fees) · [book-1440.jpg](qa/optional-ticket/book-1440.jpg) · [book-390.jpg](qa/optional-ticket/book-390.jpg) · [form-1440.jpg](qa/optional-ticket/form-1440.jpg) · [form-390.jpg](qa/optional-ticket/form-390.jpg)

### 服务工单 · tickets / home · V2.13

已实现。老板端「客户与服务」下的服务工单包含安装和维修，工作台与列表标题同步。Edge 隔离样例已核对老板端 1440px 菜单、标题及师傅端 390px「我的工单」标题，未做真机验收。

[服务工单](http://127.0.0.1:8002/#tickets) · [老板](qa/ticket-label/tickets-1440.jpg) · [师傅](qa/ticket-label/tickets-390.jpg)

### 工费账本 · work-fees / work-fee?id / billing?view=workers · V2.12

师傅在「我的工费」按日期、工作内容和总额记工。自扣时选本人的客户代收或线下扣取。老板在「审核与结算」核对申报、自扣和付款，在「汇总与导出」按师傅和日期对账。

2026-12-21 已实现。隔离样例在 Edge 390px 验证记工和部分自扣，1440px 验证老板确认自扣、汇总、批量核对和批量付款。未在手机真机验收。

[工费账本](http://127.0.0.1:8002/#work-fees) · [工费对账](http://127.0.0.1:8002/#billing?view=workers) · [worker-390.jpg](qa/fee-book/worker-390.jpg) · [owner-1440.jpg](qa/fee-book/owner-1440.jpg) · [summary-1440.jpg](qa/fee-book/summary-1440.jpg)

### 按供货商查询和单独导出 · billing?view=suppliers · V2.11

2026-12-21 已实现。搜索并选定供货商，汇总与明细按完整名称匹配。全部供货商下可展开一家单独导出，沿用当前入库日期和对账状态。未登记名称的单据需先补全资料。

隔离样例在 Edge 1440 和 390 像素宽度核对选择、重置、两个下载入口。接口测试核对相近名称的账单隔离。手机真机待验。

[供货商对账](http://127.0.0.1:8002/#billing?view=suppliers) · [selected-1440.jpg](qa/supplier-select/selected-1440.jpg) · [selected-390.jpg](qa/supplier-select/selected-390.jpg) · [export-1440.jpg](qa/supplier-select/export-1440.jpg) · [export-390.jpg](qa/supplier-select/export-390.jpg)

### 个人账单查询与导出 · billing / billing?view=workers · V2.10

2026-12-21 已实现。按客户姓名、电话或师傅账号搜索并选定，编号区分同名。可在个人查询结果导出，或从全部记录展开后单独导出。月度确认只在全部人员视图开放。

隔离样例在 Edge 1440 和 390 像素宽度核对切换人员、日期及下载。接口测试核对同名客户与两位师傅的个人明细和 Excel 隔离。手机真机待验。

[客户对账](http://127.0.0.1:8002/#billing) · [工费对账](http://127.0.0.1:8002/#billing?view=workers) · [customers-1440.jpg](qa/bill-person/customers-1440.jpg) · [customers-390.jpg](qa/bill-person/customers-390.jpg) · [workers-1440.jpg](qa/bill-person/workers-1440.jpg) · [workers-390.jpg](qa/bill-person/workers-390.jpg)

### 对账汇总与逐笔明细 · billing / billing?view=workers · V2.09

2026-12-21 已实现。沿用供货商对账样式，按期末欠款或待付金额降序分组，首组展开。所选期间汇总与明细分别写入同一 Excel 工作簿。卡片、分组和表头统一使用「客户还欠」「还需付给师傅」等名称。

隔离样例在 Edge 1440 和 390 像素宽度核对八个汇总名称、客户收款、师傅工费、日期切换、独立确认及两种工作簿。手机真机待验。

[客户对账](http://127.0.0.1:8002/#billing) · [工费对账](http://127.0.0.1:8002/#billing?view=workers) · [customers-1440.jpg](qa/bill-details/customers-1440.jpg) · [ledger-390.jpg](qa/bill-details/ledger-390.jpg) · [workers-1440.jpg](qa/bill-details/workers-1440.jpg) · [workers-390.jpg](qa/bill-details/workers-390.jpg)

### 客户对账与工费对账 · billing / billing?view=workers · V2.07

2026-12-21 已实现。两个页签共享已查询的日期范围，支持本月、上月、自选日期和单独导出。已结束的完整自然月按页签独立确认，旧合并快照按类别读取。

隔离样例在 Edge 1440 和 390 像素宽度核对跨月切换、CSV 内容、上月工费确认与客户未确认状态。手机真机待验。

[客户对账](http://127.0.0.1:8002/#billing) · [工费对账](http://127.0.0.1:8002/#billing?view=workers) · [customers-1440.jpg](qa/bill-period/customers-1440.jpg) · [customers-390.jpg](qa/bill-period/customers-390.jpg) · [workers-1440.jpg](qa/bill-period/workers-1440.jpg) · [workers-390.jpg](qa/bill-period/workers-390.jpg)

### 供货商对账 · billing?view=suppliers · V2.06

2026-12-21 已实现。老板从账务对账、入库回执或进货分析进入。按入库日、供货商名称和状态查单，分单登记付款、收回多付款、撤销错账和补录单价。已付净额按当前记录计算，独立于客户账款与工费。

隔离样例在 Edge 1440 和 390 像素宽度核对。电脑端进货 600.25 元，付款 200.15 元，剩余 400.10 元。手机宽度撤销后恢复 600.25 元。Excel 三张表只冻结标题行。真机待验。

[供货商对账](http://127.0.0.1:8002/#billing?view=suppliers) · [supplier-1440.jpg](qa/suppliers/supplier-1440.jpg) · [payment-1440.jpg](qa/suppliers/payment-1440.jpg) · [supplier-390.jpg](qa/suppliers/supplier-390.jpg) · [detail-390.jpg](qa/suppliers/detail-390.jpg)

### 进货货款 · inbound / business-report?view=stock · V2.05

2026-12-21 已实现。老板入库可填供货方和单价，按有效入库数量计算货款。进货分析支持日期与供货方筛选和 Excel 导出。缺单价的单据只计数量，货款不代表已付款。

隔离样例核对 1440 和 390 像素宽度的入库预览、供货方分组及下载链接。电脑端确认 5 台，每台 120.05 元，报表显示 600.25 元。手机真机待验。

[入库登记](http://127.0.0.1:8002/#inbound) · [进货分析](http://127.0.0.1:8002/#business-report?view=stock) · [inbound-1440.jpg](qa/purchase/inbound-1440.jpg) · [inbound-390.jpg](qa/purchase/inbound-390.jpg) · [report-1440.jpg](qa/purchase/report-1440.jpg) · [report-390.jpg](qa/purchase/report-390.jpg)

### 初始库存备注选填 · m1-opening · V2.04

2026-12-21 已实现。盘点依据与备注可留空，原有留货仍逐笔核对。旧草稿若仅缺盘点备注，可重新保存并预览。

隔离样例已验证电脑端原有库存为零、空备注保存预览和确认，390 像素宽度核对表单，手机真机待验。

[登记初始库存](http://127.0.0.1:8002/#opening) · [opening-390.jpg](qa/optional-opening/opening-390.jpg) · [preview-1440.jpg](qa/optional-opening/preview-1440.jpg)

### 入库时登记初始库存 · m1-opening / inbound / inventory · V2.03

2026-12-21 已实现。库存中心查询区可直接登记。入库保存时若缺初始库存，有权限的经办人可从提示带入库房与型号。返回原页面恢复本次资料，刷新后临时内容失效。

隔离样例已验证 1440 像素下确认登记、返回和入库预览，390 像素下验证中途返回。手机真机待验。

[库存中心](http://127.0.0.1:8002/#inventory) · [入库登记](http://127.0.0.1:8002/#inbound) · [inventory-1440.jpg](qa/inbound-start/inventory-1440.jpg) · [inventory-390.jpg](qa/inbound-start/inventory-390.jpg) · [prompt-1440.jpg](qa/inbound-start/prompt-1440.jpg) · [prompt-390.jpg](qa/inbound-start/prompt-390.jpg) · [receipt-1440.jpg](qa/inbound-start/receipt-1440.jpg)

### 登记初始库存与库存登记情况 · m1-opening / inventory · V2.02

2026-12-20 已实现。库存中心按当前库房及型号筛选显示已登记、未登记数量，展开未登记型号可带入库房和型号。新登记默认填入当前北京时间，补录可修改，历史草稿沿用原值。已给客户留货仅填写开始记录时尚未提走的数量。

隔离样例已核对 1440 和 390 像素宽度下的登记数量、登记入口、默认时间和留货字段，手机真机待验。

[库存中心](http://127.0.0.1:8002/#inventory) · [登记初始库存](http://127.0.0.1:8002/#opening) · [inventory-1440.jpg](qa/initial-stock/inventory-1440.jpg) · [inventory-390.jpg](qa/initial-stock/inventory-390.jpg) · [opening-1440.jpg](qa/initial-stock/opening-1440.jpg) · [opening-390.jpg](qa/initial-stock/opening-390.jpg)

### 最近业务与待我处理 · home · V2.01

2026-12-20 已部署到本机 8002。最近业务与业务中心复用同一查询，按业务日期倒序取最近 5 笔，可跨月。点击记录打开原单，查看全部定位到最新一笔所在日期。纯查询和未提交草稿不计入业务。

待我处理按权限展示。老板查看待审核工费和待安排工单，师傅查看本人待上门工单，工费状态保留在顶部概况。两端均可查看有权限处理的手工草稿和智能任务。

隔离样例已核对老板和师傅在 1440、1024、390、320 像素宽度下的记录顺序、空状态、待办筛选和详情返回。手机宽度使用浏览器模拟，门店真机待验收。

[打开工作台](http://127.0.0.1:8002/#home) · [业务中心](http://127.0.0.1:8002/#task-center) · [老板电脑](qa/home-activity/owner-1440.jpg) · [老板手机](qa/home-activity/owner-390.jpg) · [师傅电脑](qa/home-activity/worker-1440.jpg)

### 业务中心 · task-center / m1-pending · V2.00

2026-12-20 已部署到本机 8002，隔离样例核对通过。工作台顶栏的业务中心默认显示今天。电脑左侧月历、右侧时间轴，手机点「选日期」展开日历。点「昨天」查看前一天，进入原单再返回保留选中日期。

老板查看全店的库存变动、要货交付、客户账款、工单和工费。师傅只看到当前有权查阅的工单中本人办理的事项、代收与本人工费操作。按北京时间归日，缺少时刻的记录标注「仅日期」。多行要货合为一次办理，分次提货按次显示，同日关联货款并入交付，实收另列。业务记录为只读索引，原单仍在原功能中办理。智能任务按创建日期查询，待处理草稿沿用手工草稿范围。

隔离测试库、Edge 320 / 390 / 1024 / 1440 像素模拟视口核对两种身份、日期切换、库存流水原单、客户账单定位、要货单及工单返回和三个标签入口。未做门店手机实机验收。

[业务记录](http://127.0.0.1:8002/#task-center) · [智能任务](http://127.0.0.1:8002/#task-center?view=tasks) · [待处理草稿](http://127.0.0.1:8002/#pending) · [电脑样例](qa/activity/owner-1440.jpg) · [手机样例](qa/activity/owner-390.jpg) · [昨天的留货与提货](qa/activity/yesterday-390.jpg)

### 分角色服务菜单 · shell / home · V1.99

2026-12-20 已部署到本机 8002。老板端「客户与服务」依次显示客户管理、售后工单、维修辅助、工费台账。师傅端「上门服务」依次显示我的工单、维修辅助、我的工费。入口继续按原权限显示。

隔离样例核对通过。两种身份在 Edge 模拟 320、390、1024、1440 像素视口下核对顶栏或「全部功能」菜单名称及顺序，页面无横向溢出。94 项前端测试通过，未做门店手机实机验收。

[工作台](http://127.0.0.1:8002/#home) · [老板1440](qa/role-menu/owner-1440.jpg) · [老板390](qa/role-menu/owner-390.jpg) · [师傅1440](qa/role-menu/worker-1440.jpg) · [师傅390](qa/role-menu/worker-390.jpg)

### 页面背景色样 · V1.98

2026-12-20 已部署到本机 8002，隔离环境样例核对通过。页面编号 home / 共用顶栏。点击右上角头像，在「页面背景」下点色样或名称即可切换。勾号标记当前选择，键盘可用方向键切换。 [打开工作台](http://127.0.0.1:8002/#home)

保留当前青灰底色和原有五个偏好值。白色顶栏、卡片、松石绿主按钮和业务状态色保持原样。选择保存在当前浏览器，不随账号同步。

| 背景 | 色号 | 样例截图 |
| --- | --- | --- |
| 青灰（默认） | `#F4F7F8` | [工作台 1440](qa/workspace-tones/default-1440.jpg) |
| 雾蓝 | `#E5EFF8` | [工作台 1440](qa/workspace-tones/blue-1440.jpg) |
| 薄荷 | `#E2F2EC` | [工作台 390](qa/workspace-tones/green-390.jpg) |
| 燕麦 | `#F6EFE1` | [工作台 1440](qa/workspace-tones/sand-1440.jpg) |
| 藤紫 | `#EEEAF8` | [工作台 390](qa/workspace-tones/lilac-390.jpg) |

核对记录使用独立测试库和 Edge 模拟视口。320、390、768 和 1440 像素下实测五种色样与工作区底色一致，菜单无横向溢出。点击名称、方向键切换、跨页、返回、刷新及保留搜索框输入均通过。93 项前端测试通过。8002 首页、脚本和样式均返回 200，脚本与样式逐字节匹配测试版。手机截图为模拟视口，未在门店实机验收。

### 业务页面与工作台统一样式 · V1.97

2026-12-20 已部署到本机 8002，隔离环境样例核对通过。沿用白色导航、松石绿主操作和用户选择的背景。业务页统一返回按钮、标题、输入框焦点、折叠区、表格和弹窗。手机保留单列录入和底部导航。

- 客户管理用标签区分要货、安装和维修。工单日历用蓝色标记待上门、橙色标记未完成、绿色标记已完成、紫色标记待回访，保留文字图例和原筛选条件。
- 库存卡片突出可售数，留货卡片突出还可提数。要货单区分库存商品和临时配件。账单分列欠款、余额和留货预付款，经营报表用松石绿和橙色区分入库与出库。
- 电脑工费查询和留货查询使用紧凑筛选栏。桌面模式宽度达到 1100 像素时，工费明细与申报或审核表单并排展示。师傅和老板继续按原权限办理。任务中心把智能任务和手工草稿放在一起，维修辅助保留原页引用与同页查看。

核对记录采用独立 PostgreSQL 测试库和 Edge 模拟视口。老板 27 个页面状态覆盖 320、390、768、1024、1440 像素，师傅 10 个页面状态覆盖 320、390、1440 像素。165 组均无页面级横向溢出。对比改版前后的 54 组老板页面，标题、表单标识、字段顺序、类型与必填状态一致。

9 组浏览器测试通过，包含登录、五种背景和返回、键盘筛选、客户弹窗、工单日历、留货预收与提货抵扣、取消时退款或转余额、工费申报审核与分次结算、对账、报表下钻和维修引用。93 项前端测试通过。报表的模型响应与维修资料均使用样例，未验证真实模型或门店实机。8002 首页和 6 份样式文件返回 200，服务端样式文件与测试版逐份一致。在 8002 以 390 和 1440 像素查看登录页，9 份样式表均已加载。

截图为隔离环境样例，数字为视口宽度。详情页从对应列表选择记录进入，旧截图保留作历史对照。

| 页面编号 | 本机入口 | 样例截图 |
| --- | --- | --- |
| m1-login | [登录](http://127.0.0.1:8002/#login) | [登录 390](qa/business-light/login-390.jpg) |
| task-center / m1-pending | [智能任务](http://127.0.0.1:8002/#task-center) · [手工草稿](http://127.0.0.1:8002/#pending) | [任务中心 1440](qa/business-light/task-center-1440.jpg) · [手工草稿 390](qa/business-light/pending-390.jpg) |
| service-search | [客户管理](http://127.0.0.1:8002/#service-search) | [客户列表 1440](qa/business-light/service-search-1440.jpg) · [新增客户 390](qa/business-light/new-customer-390.jpg) · [客户详情 390](qa/business-light/profile-390.jpg) |
| tickets / tickets?new=1 | [售后工单](http://127.0.0.1:8002/#tickets) · [新建工单](http://127.0.0.1:8002/#tickets?new=1) | [工单列表 1440](qa/business-light/tickets-1440.jpg) · [新建工单 1440](qa/business-light/new-ticket-1440.jpg) |
| tickets?view=calendar / tickets?id | [日历](http://127.0.0.1:8002/#tickets?view=calendar) | [月历 390](qa/business-light/month-390.jpg) · [工单详情 1440](qa/business-light/detail-1440.jpg) · [师傅视图 390](qa/business-light/tech-detail-390.jpg) |
| sales / m1-reservations | [客户要货](http://127.0.0.1:8002/#sales) · [留货管理](http://127.0.0.1:8002/#reservations) | [客户要货 1440](qa/business-light/sales-1440.jpg) · [留货管理 1440](qa/business-light/reservations-1440.jpg) · [留货预收 390](qa/business-light/deposit-390.jpg) · [提货抵扣 390](qa/business-light/deduct-390.jpg) · [取消留货 390](qa/business-light/cancel-390.jpg) |
| m1-inventory / m1-inbound / m1-outbound | [库存中心](http://127.0.0.1:8002/#inventory) · [入库登记](http://127.0.0.1:8002/#inbound) · [普通出库](http://127.0.0.1:8002/#movement?kind=inventory_outbound) | [库存中心 1440](qa/business-light/inventory-1440.jpg) · [入库 390](qa/business-light/inbound-390.jpg) · [出库 390](qa/business-light/movement-390.jpg) |
| m1-ledger / count / m1-reconciliation / m1-correction | [库存流水](http://127.0.0.1:8002/#ledger) · [库存盘点](http://127.0.0.1:8002/#count) · [账面核对](http://127.0.0.1:8002/#reconciliation) · [原单数量更正](http://127.0.0.1:8002/#correction) | [流水 1440](qa/business-light/ledger-1440.jpg) · [盘点 390](qa/business-light/count-390.jpg) · [核对 1440](qa/business-light/reconciliation-1440.jpg) · [更正 390](qa/business-light/correction-390.jpg) |
| work-fees / work-fee?id | [工费台账](http://127.0.0.1:8002/#work-fees) | [老板查询 1440](qa/business-light/work-fees-1440.jpg) · [师傅查询 390](qa/business-light/tech-work-fees-390.jpg) · [师傅申报 415](qa/business-light/claim-415.jpg) · [老板审核 1440](qa/business-light/review-1440.jpg) |
| billing / business-report / m1-statistics | [账务对账](http://127.0.0.1:8002/#billing) · [经营报表](http://127.0.0.1:8002/#business-report) · [进货分析](http://127.0.0.1:8002/#statistics) | [账务对账 1440](qa/business-light/month.jpg) · [经营报表 390](qa/business-light/report-390.jpg) · [报表明细 390](qa/business-light/lines-390.jpg) · [进货分析 1440](qa/business-light/statistics-1440.jpg) |
| sources / knowledge / repair-assistant | [售后来源](http://127.0.0.1:8002/#sources) · [维修资料](http://127.0.0.1:8002/#knowledge) · [维修辅助](http://127.0.0.1:8002/#repair-assistant) | [售后来源 1440](qa/business-light/sources-1440.jpg) · [资料列表 390](qa/business-light/knowledge-390.jpg) · [故障查询 390](qa/business-light/repair-390.jpg) |
| m1-catalog / m1-opening | [库房与型号](http://127.0.0.1:8002/#catalog) · [期初建账](http://127.0.0.1:8002/#opening) | [基础资料 1440](qa/business-light/catalog-1440.jpg) · [期初建账 390](qa/business-light/opening-390.jpg) |
| technicians / deepseek-settings | [师傅账号](http://127.0.0.1:8002/#technicians) · [DeepSeek设置](http://127.0.0.1:8002/#deepseek-settings) | [师傅账号 1440](qa/business-light/technicians-1440.jpg) · [模型设置 390](qa/business-light/deepseek-settings-390.jpg) |

### 浅色顶部导航与工作台 · shell / home · V1.96

2026-12-20 已在本机 8002 实现。正式页面共用白色顶部导航，松石绿 #007B70 标识当前模块和主操作，沿用 C 方向的表单与卡片层次。工作台、任务中心可直接进入，其余入口按售后管理、库存管理、统计与核对、资料与设置分组。右侧头像内保留五种背景、显示模式、退出和版本信息。下方旧版侧栏与 B 版工作台截图仅供历史对照。

老板首页优先显示今日概况、趋势和常用操作，客户要货、留货管理、客户管理与售后工单排在一起。师傅首页突出今日安排与工费。窗口宽度不足 1000px 时默认切换到手机布局，手动选择优先。手机底栏「全部」打开功能列表。顶部放大镜或 Ctrl+K 可按当前账号可见的模块名、功能名搜索，方向键选取、回车进入、Esc 关闭。搜索在浏览器内完成。

隔离测试库和 Edge 样例核对通过。老板首页与客户要货在 320、390、768、1000、1024、1240、1241、1366、1440、1799、1920px 无页面级横向溢出，师傅首页在 320、390、1440px 核对。检查了菜单跳转、搜索留货、7 天与 30 天趋势、切换背景和布局、客户管理返回、新建任务开关及角色入口。8002 已在当前浏览器核对新版首页。门店电脑与手机实机待验。

[工作台](http://127.0.0.1:8002/#home) · [客户要货](http://127.0.0.1:8002/#sales) · [留货管理](http://127.0.0.1:8002/#reservations) · [客户管理](http://127.0.0.1:8002/#service-search)

[老板首页 1440](qa/workspace-light/home-1440.jpg) · [老板首页 390](qa/workspace-light/home-390.jpg) · [师傅首页 1440](qa/workspace-light/worker-1440.jpg) · [师傅首页 390](qa/workspace-light/worker-390.jpg) · [全部功能 1440](qa/workspace-light/finder-1440.jpg) · [全部功能 390](qa/workspace-light/finder-390.jpg) · [客户要货 1440](qa/workspace-light/sales-1440.jpg) · [客户要货 390](qa/workspace-light/sales-390.jpg) · [客户管理 1440](qa/workspace-light/customers-1440.jpg) · [客户管理 390](qa/workspace-light/customers-390.jpg) · [库存菜单](qa/workspace-light/menu-1440.jpg) · [账户与显示](qa/workspace-light/preferences-1440.jpg)

### 工费台账与审核 · work-fees / work-fee?id · V1.95

2026-12-18 已实现。师傅申报移除交通费快捷项，历史原账保留。老板查看工作日筛选合计，待审核显示总额与笔数，可以在列表展开明细。隔离 Edge 样例核对师傅 320、415px 和老板 390、1440px，验证工费 120 元与上门费 30 元合计、展开明细及审核。门店实机待验。

[待审核](http://127.0.0.1:8002/#work-fees?state=review) · [申报](qa/fee-summary/claim-415.jpg) · [手机台账](qa/fee-summary/ledger-390.jpg) · [电脑台账](qa/fee-summary/ledger-1440.jpg) · [审核](qa/fee-summary/review-390.jpg)

### 本单工费 · tickets?id / work-fee?id · V1.94

2026-12-18 已实现。完工后同一师傅合并申报，允许添加上门费、交通费和其他项目，老板核对后另行付款。隔离 Edge 样例核对师傅 320、415px 和老板 390、1440px，两次派工合并一笔，120 元工费加 30 元交通费核对后待付 150 元。门店实机待验。

[工单列表](http://127.0.0.1:8002/#tickets) · [工费台账](http://127.0.0.1:8002/#work-fees) · [本单工费](qa/ticket-claim/ticket-415.jpg) · [师傅申报](qa/ticket-claim/claim-415.jpg) · [老板手机审核](qa/ticket-claim/review-390.jpg) · [老板电脑审核](qa/ticket-claim/review-1440.jpg)

### 工单回访 · tickets?id · V1.93

2026-12-18 已实现。已完成工单默认显示跟进记录，老板点击标题旁的登记回访才展开。收起不提交，不改提醒，保留当前页输入并取消确认。隔离 Edge 样例核对老板 1440、1200、1024、390、320px 和师傅 415px，验证默认收起、切换、提交与权限。门店实机待验。

[工单列表](http://127.0.0.1:8002/#tickets) · [收起1440px](qa/ticket-callback/closed-1440.jpg) · [收起390px](qa/ticket-callback/closed-390.jpg) · [展开1440px](qa/ticket-callback/open-1440.jpg) · [展开390px](qa/ticket-callback/open-390.jpg)

### 工单历史服务记录 · tickets?id · V1.92

2026-12-16 已实现。取消独立设备历史卡片。客户摘要按同一服务地址档案展示其他可见有效工单，默认折叠，无记录隐藏。型号与设备标识均非空且相同时提示可能是同一台。老板在型号旁编辑本单标识。隔离 Edge 样例核对老板 1440、1200、1024、390、320px 和师傅 415px，验证展开记录、编辑后匹配更新、师傅无其他可见记录时隐藏。门店实机待验。

[工单列表](http://127.0.0.1:8002/#tickets) · [摘要1440px](qa/ticket-related/brief-1440.jpg) · [摘要390px](qa/ticket-related/brief-390.jpg) · [历史1440px](qa/ticket-related/related-1440.jpg) · [历史390px](qa/ticket-related/related-390.jpg) · [编辑1440px](qa/ticket-related/edit-1440.jpg) · [编辑390px](qa/ticket-related/edit-390.jpg) · [师傅415px](qa/ticket-related/worker-415.jpg)

### 工单详情布局 · tickets?id · V1.91

2026-12-16 已实现。保留页头返回，移除摘要内的工单列表和客户档案链接。客户、电话、状态、预约、师傅和设备需求集中展示。处理表单下接跟进时间线，电脑右栏展示账单、工费和设备历史。隔离 Edge 样例核对老板 1440、1200、1024、390、320px 和师傅 415px 的维修及安装详情、待配件与完工路径。门店实机和电话拨出待验。

[工单列表](http://127.0.0.1:8002/#tickets) · [维修 老板1440px](qa/ticket-detail/repair-1440.jpg) · [维修 老板390px](qa/ticket-detail/repair-390.jpg) · [维修 师傅415px](qa/ticket-detail/repair-415.jpg) · [安装 老板1440px](qa/ticket-finish/choice-1440.jpg) · [安装 老板390px](qa/ticket-finish/choice-390.jpg) · [安装 师傅415px](qa/ticket-finish/choice-415.jpg)

### 工单等待配件 · tickets?id · V1.90

2026-12-16 已实现。未完成先选后续安排，等待配件时仅选填配件说明。隔离 Edge 样例核对老板 1440、1200、1024、390、320px 和师傅 415px，验证空说明提交、跟进记录、再次打开和切换回仅记录原因时恢复必填。门店实机待验。

[工单列表](http://127.0.0.1:8002/#tickets) · [老板1440px](qa/ticket-parts/waiting-1440.jpg) · [老板390px](qa/ticket-parts/waiting-390.jpg) · [师傅415px](qa/ticket-parts/waiting-415.jpg)

### 工单筛选 · tickets / tickets?view=calendar · V1.89

2026-12-16 已实现。列表常显全部、待安排、待上门、未完成、已完成，更多筛选保留等待配件、上门超期及老板待回访。日历仅用图例筛选，再点同项恢复全部。派工次数在详情查看。隔离 Edge 样例核对老板 1440、1200、1024、390、320px 和师傅 415px，验证图例切换、视图切换和选日。门店实机待验。

[工单列表](http://127.0.0.1:8002/#tickets) · [日历视图](http://127.0.0.1:8002/#tickets?view=calendar) · [列表 老板1440px](qa/ticket-filters/list-1440.jpg) · [列表 老板390px](qa/ticket-filters/list-390.jpg) · [列表 师傅415px](qa/ticket-filters/list-415.jpg) · [日历 老板1440px](qa/ticket-filters/filtered-1440.jpg) · [日历 老板390px](qa/ticket-filters/filtered-390.jpg) · [日历 师傅415px](qa/ticket-filters/filtered-415.jpg)

### 工单日历 · tickets?view=calendar · V1.88

2026-12-16 已实现。按派工预约日保留记录，当前回访独立显示。日历按当月安排计数，列表按工单计数。点日期查看当次师傅、状态和处理记录，再点取消。隔离样例 Edge 核对老板 1440、1200、1024、390、320px 和师傅 415px，同日两单及回访可见范围已核对。门店实机待验。

[日历视图](http://127.0.0.1:8002/#tickets?view=calendar) · [月历 老板1440px](qa/ticket-calendar/month-1440.jpg) · [月历 老板390px](qa/ticket-calendar/month-390.jpg) · [月历 师傅415px](qa/ticket-calendar/month-415.jpg) · [当日安排 老板1440px](qa/ticket-calendar/day-1440.jpg) · [当日安排 老板390px](qa/ticket-calendar/day-390.jpg) · [当日安排 师傅415px](qa/ticket-calendar/day-415.jpg)

### 工单详情 · tickets?id · V1.87

2026-12-16 已实现。已派工的安装、维修单先选已完成或未完成。师傅提交结果，老板核对完工。未完成可记录原因、等配件或由老板再次派工。设备标识在设备历史中修改。隔离样例 Edge 核对老板 1440、1200、1024、390、320px 和师傅 415px，验证提交结果、完工与切换表单。门店实机待验。

[工单列表](http://127.0.0.1:8002/#tickets) · [选择结果 老板1440px](qa/ticket-finish/choice-1440.jpg) · [选择结果 老板390px](qa/ticket-finish/choice-390.jpg) · [选择结果 师傅415px](qa/ticket-finish/choice-415.jpg) · [已完成 老板1440px](qa/ticket-finish/done-1440.jpg) · [已完成 老板390px](qa/ticket-finish/done-390.jpg) · [已完成 师傅415px](qa/ticket-finish/done-415.jpg) · [未完成 老板1440px](qa/ticket-finish/unfinished-1440.jpg) · [未完成 老板390px](qa/ticket-finish/unfinished-390.jpg) · [未完成 师傅415px](qa/ticket-finish/unfinished-415.jpg)

### 工单列表、日历与历史档案 · tickets / tickets?view=history / service-search · V1.86

2026-12-16 已实现。客户管理移除档案查询链接，售后工单及我的工单提供历史档案视图，旧链接兼容。历史档案可组合筛选型号、完整故障码、维修日期和师傅，师傅可勾选仅看关联我的工作。隔离样例 Edge 核对老板 1440、1024、390、320px 和师傅 415px，已验证视图切换、未开单记录查询、详情返回恢复筛选和旧链接。门店实机待验。

[历史档案](http://127.0.0.1:8002/#tickets?view=history) · [客户管理 1440px](qa/ticket-history/customers-1440.jpg) · [客户管理 390px](qa/ticket-history/customers-390.jpg) · [工单列表 1440px](qa/ticket-history/list-1440.jpg) · [工单列表 390px](qa/ticket-history/list-390.jpg) · [工单列表 师傅 415px](qa/ticket-history/list-415.jpg) · [历史档案 1440px](qa/ticket-history/history-1440.jpg) · [历史档案 390px](qa/ticket-history/history-390.jpg) · [历史档案 师傅 415px](qa/ticket-history/history-415.jpg)

### 服务归档客户归属 · service-draft / service-task / service-detail · V1.85

2026-12-16 已实现。归档预览显示客户归属。同号候选不预选，允许人工选择已有客户或单独建档。旧地址保留手动关联。隔离样例 Edge 已核对 1440、1024、390、320px 布局，320px 实测确认、旧预览失效、重新核对与回执。门店实机待验。

[客户管理](http://127.0.0.1:8002/#service-search) · [归档草稿 1440px](qa/archive-ownership/draft-1440.jpg) · [归档草稿 390px](qa/archive-ownership/draft-390.jpg) · [售后任务 1440px](qa/archive-ownership/agent-1440.jpg) · [售后任务 390px](qa/archive-ownership/agent-390.jpg)

### 新增客户关联历史档案 · service-search · V1.84

2026-12-16 已实现。相同手机号的未关联服务档案按地址逐条勾选，默认不选，换号清空选择。隔离样例 Edge 已检查 1440、1024、390、320px 布局和勾选，320px 实测三份选一并保留其余两份。门店实机待验。

[客户管理](http://127.0.0.1:8002/#service-search) · [电脑 1440px](qa/new-customer-history/select-1440.jpg) · [手机 390px](qa/new-customer-history/select-390.jpg)

### 同名客户核对 · service-search / service-detail / tickets?new=1 · V1.83

2026-12-16 已实现。列表标记同名、同名同电话并展示短编号。客户备注可搜索。新建工单和历史地址关联按电话、地址、称呼优先级展示候选，人工选择。隔离样例 Edge 已核对 1440、1024、390、320px 列表、建档提醒及工单匹配。门店实机待验。

[客户管理](http://127.0.0.1:8002/#service-search) · [新建工单](http://127.0.0.1:8002/#tickets?new=1) · [客户列表 1440px](qa/customer-names/list-1440.jpg) · [客户列表 390px](qa/customer-names/list-390.jpg) · [建档提醒 1440px](qa/customer-names/editor-1440.jpg) · [建档提醒 390px](qa/customer-names/editor-390.jpg) · [工单匹配 1440px](qa/customer-names/match-1440.jpg) · [工单匹配 390px](qa/customer-names/match-390.jpg)

### 旧服务地址关联 · service-search / service-detail · V1.82

2026-12-16 已实现。未建档可直接确认沿用原资料，或先修改后建档。已有客户按相似提示或搜索结果选择，核对后关联。隔离样例 Edge 已检查 1440、1024、390、320px 布局、取消、资料预填、直接建档及关联已有客户。门店实机待验。

[客户管理](http://127.0.0.1:8002/#service-search) · [电脑 1440px](qa/address-link/link-1440.jpg) · [手机 390px](qa/address-link/link-390.jpg)

### 新建工单 · tickets?new=1 · V1.81

2026-12-16 已实现。输入称呼、电话或地址后自动匹配，有候选时选择客户与地址，无候选时建单同步登记客户。原有档案可手动关联。Edge 隔离样例在 1440、1024、390、320px 核对已有地址维修、新客户安装、原地址复用，门店实机待验。

[新建工单](http://127.0.0.1:8002/#tickets?new=1) · [已有客户 1440px](qa/intake-match/matches-1440.jpg) · [同步建档 1440px](qa/intake-match/new-1440.jpg) · [已有客户 390px](qa/intake-match/matches-390.jpg) · [同步建档 390px](qa/intake-match/new-390.jpg)

### 客户详情 · service-search · V1.80

2026-12-16 已实现。姓名统一进入客户详情，服务地址进入该地址的档案。未关联时可查单和开单，关联后按客户编号读账单、预留与出库提货记录。Edge 隔离样例核对 1440、1024、390、320px 页面宽度，已验证关联已有客户、新增并关联和师傅查询入口。门店实机待验。

[客户管理](http://127.0.0.1:8002/#service-search) · [待关联 1440px](qa/customer-unified/contact-1440.jpg) · [已登记 1440px](qa/customer-unified/customer-1440.jpg) · [待关联 390px](qa/customer-unified/contact-390.jpg) · [已登记 390px](qa/customer-unified/customer-390.jpg)

### 客户管理 · service-search · V1.79

2026-12-16 已实现。客户姓名与电话合为详情入口，未关联的记录打开服务档案。分类、搜索、待提筛选与结果共用一个面板。业务标签区分要货、安装和维修，待提数量单独标出。Edge 隔离样例已核对四种宽度的多地址显示、搜索重置和客户详情入口，门店实机待验。

[客户管理](http://127.0.0.1:8002/#service-search) · [1440px](qa/customer-modern/list-1440.jpg) · [1024px](qa/customer-modern/list-1024.jpg) · [390px](qa/customer-modern/list-390.jpg) · [320px](qa/customer-modern/list-320.jpg)

### 库存业务日期 · V1.78

2026-12-16 已实现。m1-inbound、m1-outbound、m1-reserve、m1-pickup、m1-cancel、m1-adjustment 新单默认北京时间当天，可选具体时间。旧草稿不补日期。仅在预览提示建账同日先后不明时要求核实，已填依据可回看。Edge 隔离样例已检查六个入口、入库精确时刻、留货同日提示及改期清空依据，门店实机待验。

[办理留货](http://127.0.0.1:8002/#movement?kind=reservation_create) · [日常 1440px](qa/stock-date/daily.jpg) · [同日核实 390px](qa/stock-date/same-day.jpg)

### [办理留货](http://127.0.0.1:8002/#movement?kind=reservation_create) · m1-reserve · V1.77

2026-12-16 已实现。新留货无需选择口头、定金或全款，历史标记保留。留货仅预留库存，收款在客户账单中单独登记。Edge 隔离样例已核对两种宽度下指定客户、预览和确认留货，门店实机待验。

[电脑 1440px](qa/reserve-simple/reserve-1440.jpg) · [手机 390px](qa/reserve-simple/reserve-390.jpg)

### 预留查询 · m1-reservations · V1.76

2026-12-16 已实现。客户详情进入预留与提货时，客户资料只显示一次，默认全部并优先显示待提单。按状态即时切换，仅多库房或多型号显示对应筛选。查询其他客户回到全店搜索。Edge 隔离样例已核对状态数量、单号展开和全店搜索入口，门店实机待验。

[客户预留 1799px](qa/billing/selected-1799.jpg) · [客户预留 390px](qa/billing/selected-390.jpg) · [客户预留 320px](qa/billing/selected-320.jpg)

2026-12-16 已实现。客户、型号和库房与数量分区，突出还可提数量。待提货、部分已提、已提完、已取消、余货已取消分别标明。Edge 隔离样例核对五种状态、展开单号、流水入口和仅有余量时显示办理按钮。门店实机待验。

[查询](http://127.0.0.1:8002/#reservations) · [1799px](qa/billing/holds-1799.jpg) · [390px](qa/billing/holds-390.jpg) · [320px](qa/billing/holds-320.jpg)

### M8 账务 · billing / work-fees / service-search / tickets / business-report · V1.74

2026-12-16 本机已实现。账单使用“撤销错账”“退货或减免金额”“历史欠款”“师傅上交代收款”。客户还欠表示尚未付清的钱，客户余额包括预付和多付的钱。客户详情进入普通出库时带入当前客户。记应收货款只列本人名下尚未记账的出库和提货单。1440 像素 Edge 样例已核对出库、返回客户和记货款。客户和工单原页登记款项，工费按工作日或实际结算日查看。老板在统计与核对中查月账。Edge 隔离样例覆盖 1440 像素桌面与 390 像素移动视口，核对分笔结算、预收、月表和报表明细。门店实机和实体打印待验。

[账务对账](http://127.0.0.1:8002/#billing) · [普通出库](qa/billing/outbound-customer.jpg) · [货款原单](qa/billing/bill-source.jpg) · [客户余额](qa/billing/customer.jpg) · [分笔抵扣](qa/billing/partial.jpg) · [师傅台账](qa/billing/worker.jpg) · [电脑月表](qa/billing/month.jpg) · [手机月表](qa/billing/mobile.jpg)

### 客户分类 · service-search / service-detail · V1.71

老板默认查看全部客户。新增客户或仅添加地址不产生业务分类。有预留记录即归入要货客户，包含已提完或取消的记录。安装和维修按未作废工单分类。同一登记客户可跨分类，每类只显示一次。未关联的历史档案按地址独立显示，需人工确认关联。师傅保留原档案查询权限。已实现。隔离样例 Edge 在 1440、1024、390、320 像素核对分类切换、查询档案和返回，门店实机待验。

[客户管理](http://127.0.0.1:8002/#service-search) · [档案查询](http://127.0.0.1:8002/#service-search?view=history) · [全部客户1440](qa/customer-categories/owner-all-1440.jpg) · [全部客户390](qa/customer-categories/owner-all-390.jpg) · [要货客户1440](qa/customer-categories/owner-stock-1440.jpg) · [要货客户390](qa/customer-categories/owner-stock-390.jpg)

### 客户资料维护 · service-search / service-detail · V1.70

老板可在客户列表新增客户，在详情编辑称呼、联系方式和登记地址，为不同地址添加联系人并办理留货、安装和维修。未使用的手工服务地址可单独移除。客户有预留历史、关联地址或在用留货草稿时显示删除限制。删除需再次确认，保留审计。已实现。隔离样例 Edge 在 1440、1024、390、320 像素核对资料编辑、增删地址、取消和确认删除、师傅入口限制。门店实机待验。

[要货客户](http://127.0.0.1:8002/#service-search?view=stock) · [客户列表1440](qa/customer-profile/owner-stock-1440.jpg) · [客户列表390](qa/customer-profile/owner-stock-390.jpg) · [客户详情1440](qa/customer-profile/owner-detail-1440.jpg) · [客户详情390](qa/customer-profile/owner-detail-390.jpg) · [新增地址1440](qa/customer-profile/owner-editor-1440.jpg) · [新增地址390](qa/customer-profile/owner-editor-390.jpg)

### 全站导航 · shell / tickets / service-search · V1.69

2026-12-15 已实现。侧栏与底栏切换一级页不显示跨模块返回，业务下钻保留入口，客户分类切换复用当前历史条目。建单成功由详情替换表单。工单列表在当前标签页恢复筛选和位置，缓存只存在内存中。主要录入表单经站内链接离开前提示。隔离样例 Edge 1440、1024、390、320 像素核对工单筛选与滚动恢复、工费一级页、留货与工单返回。门店实机待验。

[工作工单](http://127.0.0.1:8002/#tickets) · [客户管理](http://127.0.0.1:8002/#service-search) · [工单列表1440](qa/navigation/owner-restored-1440.jpg) · [工单列表390](qa/navigation/owner-restored-390.jpg) · [工费1440](qa/navigation/owner-fees-1440.jpg) · [工费390](qa/navigation/owner-fees-390.jpg) · [老板工单1440](qa/navigation/owner-steps-1440.jpg) · [老板工单390](qa/navigation/owner-steps-390.jpg) · [师傅工单1440](qa/navigation/worker-steps-1440.jpg) · [师傅工单390](qa/navigation/worker-steps-390.jpg) · [客户1440](qa/navigation/owner-customers-1440.jpg) · [客户390](qa/navigation/owner-customers-390.jpg) · [留货1440](qa/navigation/owner-return-1440.jpg) · [留货390](qa/navigation/owner-return-390.jpg)

### 全站页头 · shell / hash 路由 · V1.68

2026-12-15 已实现。业务页按标签页内实际来源返回，保留路由参数，按账号隔离。无来源时回上级列表或工作台。说明书翻页不改变业务来源。隔离样例 Edge 1440、1024、390、320 像素验证老板与师傅工单、客户资料及留货草稿刷新、任务中心到库存、工费、工单、客户、报表和维修资料的连续回退。其他路径未逐条实机验收。

[工作台](http://127.0.0.1:8002/#home) · [老板工单1440](qa/global-return/owner-steps-1440.jpg) · [老板工单390](qa/global-return/owner-steps-390.jpg) · [师傅工单1440](qa/global-return/worker-steps-1440.jpg) · [师傅工单390](qa/global-return/worker-steps-390.jpg) · [客户1440](qa/global-return/owner-customers-1440.jpg) · [客户390](qa/global-return/owner-customers-390.jpg) · [留货1440](qa/global-return/owner-return-1440.jpg) · [留货390](qa/global-return/owner-return-390.jpg)

### M7 · tickets / customers / movement · 工单操作与留货返回 V1.67

2026-12-15 已实现。按角色和状态展示常用操作，切换保留本页输入并清除提交确认。已有客户仅保留逐行办理留货。隔离样例 Edge 1440、1024、390、320 像素验证角色操作、客户资料、要货列表及详情原路返回，客户资料入口保存草稿刷新后仍可返回。另验证师傅提交结果后老板默认核对完工。门店实机待验。

[工作工单](http://127.0.0.1:8002/#tickets) · [客户资料](http://127.0.0.1:8002/#customers) · [老板1440](qa/action-return/owner-steps-1440.jpg) · [老板390](qa/action-return/owner-steps-390.jpg) · [师傅1440](qa/action-return/worker-steps-1440.jpg) · [师傅390](qa/action-return/worker-steps-390.jpg) · [客户1440](qa/action-return/owner-customers-1440.jpg) · [客户390](qa/action-return/owner-customers-390.jpg) · [留货1440](qa/action-return/owner-return-1440.jpg) · [留货390](qa/action-return/owner-return-390.jpg)

### M7 · service-search?customer / tickets?new=1 · 客户详情与建单关联 V1.66

2026-12-15 已实现。老板从要货客户姓名进入详情，按预留单查看数量，按已关联地址查看设备和有效工单。原业务页负责办理。首次开单选地址后可勾选同时关联，已有地址直接复用。隔离样例 Edge 在 1440、1024、390、320 像素完成安装建单、关联、详情回查和原址维修预填，师傅无要货目录入口。门店实机待验。

[要货客户](http://127.0.0.1:8002/#service-search?view=stock) · [目录1440](qa/customer-overview/owner-stock-1440.jpg) · [目录390](qa/customer-overview/owner-stock-390.jpg) · [详情1440](qa/customer-overview/owner-detail-1440.jpg) · [详情390](qa/customer-overview/owner-detail-390.jpg) · [关联1440](qa/customer-overview/owner-link-1440.jpg) · [关联390](qa/customer-overview/owner-link-390.jpg)

### M7 · service-search · 客户管理 V1.65

2026-12-15 已实现并部署至本机 8002。安装与维修按地址展示有效工单类型，支持筛选和带地址建单。老板可查要货客户、待提数量、已关联地址，按客户编号办理留货或查预留。跨业务带入资料须核对，关联需另行确认。隔离样例 Edge 1440、1024、390、320 像素核对角色入口、横向溢出、留货预选、预留列表及安装单预填通过。门店实机待验。

[安装与维修](http://127.0.0.1:8002/#service-search) · [要货客户](http://127.0.0.1:8002/#service-search?view=stock) · [售后1440](qa/customer-views/owner-service-1440.jpg) · [售后390](qa/customer-views/owner-service-390.jpg) · [要货1440](qa/customer-views/owner-stock-1440.jpg) · [要货390](qa/customer-views/owner-stock-390.jpg)

### M7 · home / tickets / task-center / service-search / work-fees / business-report / knowledge

[工作台](http://127.0.0.1:8002/#home) · [工作工单](http://127.0.0.1:8002/#tickets) · [客户管理](http://127.0.0.1:8002/#service-search)

M7-02 · tickets?new=1 安装与维修分表已接入 8002，四种屏宽验证切换、保留客户及提交隔离通过。[安装1440](qa/m7-kind/owner-install-1440.jpg) · [安装390](qa/m7-kind/owner-install-390.jpg) · [维修1440](qa/m7-kind/owner-repair-1440.jpg) · [维修390](qa/m7-kind/owner-repair-390.jpg)。2026-12-14 使用隔离库样例与模拟模型，在 Edge 1440、1024、390、320 像素核对老板和师傅视图、建单派工、联合反馈、任务中心及报表。M7-01 和 M7-05 另用 Windows OCR 合成照片核对建单、关联和刷新。独立验证 3 条真实模型样例，真机与门店升级待验。[照片建单1440](qa/m7-next/owner-photo-1440.jpg) · [照片建单390](qa/m7-next/owner-photo-390.jpg) · [关联客户1440](qa/m7-next/owner-linked-1440.jpg) · [关联客户390](qa/m7-next/owner-linked-390.jpg)

老板 · [派工1440](qa/m7/owner-assign-1440.jpg) · [派工390](qa/m7/owner-assign-390.jpg) · [经营报表1440](qa/m7/owner-business-report-1440.jpg) · [经营报表390](qa/m7/owner-business-report-390.jpg) · [日历1440](qa/m7/owner-calendar-1440.jpg) · [日历390](qa/m7/owner-calendar-390.jpg) · [详情1440](qa/m7/owner-detail-1440.jpg) · [详情390](qa/m7/owner-detail-390.jpg) · [工作台1440](qa/m7/owner-home-1440.jpg) · [工作台390](qa/m7/owner-home-390.jpg) · [建单1440](qa/m7-kind/owner-repair-1440.jpg) · [建单390](qa/m7-kind/owner-repair-390.jpg) · [知识库1440](qa/m7/owner-knowledge-1440.jpg) · [知识库390](qa/m7/owner-knowledge-390.jpg) · [工单1440](qa/m7/owner-list-1440.jpg) · [工单390](qa/m7/owner-list-390.jpg) · [手工草稿1440](qa/m7/owner-pending-1440.jpg) · [手工草稿390](qa/m7/owner-pending-390.jpg) · [客户管理1440](qa/m7/owner-service-search-1440.jpg) · [客户管理390](qa/m7/owner-service-search-390.jpg) · [任务中心1440](qa/m7/owner-task-center-1440.jpg) · [任务中心390](qa/m7/owner-task-center-390.jpg) · [工费1440](qa/m7/owner-work-fees-1440.jpg) · [工费390](qa/m7/owner-work-fees-390.jpg)

师傅 · [日历1440](qa/m7/worker-calendar-1440.jpg) · [日历390](qa/m7/worker-calendar-390.jpg) · [详情1440](qa/m7/worker-detail-1440.jpg) · [详情390](qa/m7/worker-detail-390.jpg) · [完工反馈1440](qa/m7/worker-feedback-1440.jpg) · [完工反馈390](qa/m7/worker-feedback-390.jpg) · [工作台1440](qa/m7/worker-home-1440.jpg) · [工作台390](qa/m7/worker-home-390.jpg) · [知识库1440](qa/m7/worker-knowledge-1440.jpg) · [知识库390](qa/m7/owner-knowledge-390.jpg) · [工单1440](qa/m7/worker-list-1440.jpg) · [工单390](qa/m7/worker-list-390.jpg) · [客户管理1440](qa/m7/worker-service-search-1440.jpg) · [客户管理390](qa/m7/worker-service-search-390.jpg) · [任务中心1440](qa/m7/worker-task-center-1440.jpg) · [任务中心390](qa/m7/owner-task-center-390.jpg) · [工费1440](qa/m7/worker-work-fees-1440.jpg) · [工费390](qa/m7/worker-work-fees-390.jpg)

### tickets · 工单与报修布局（V1.61，已接入本机）

[售后工单](http://127.0.0.1:8002/#tickets) · [新建报修](http://127.0.0.1:8002/#tickets?new=1)

桌面按列展示工单，报修页左侧保留客户原话与 AI 整理，右侧分组核对信息并提交。窄屏按顺序展示。2026-12-12 本机 Edge 使用样例在 1440、1024、390、320 像素检查双角色列表、日历、老板建单派工及维修辅助跳转，无横向溢出。实体手机待验。

[工单1440](qa/ticket-layout/list-1440.jpg) · [工单390](qa/ticket-layout/list-390.jpg) · [日历1440](qa/ticket-layout/calendar-1440.jpg) · [日历390](qa/ticket-layout/calendar-390.jpg) · [报修1440](qa/ticket-layout/intake-1440.jpg) · [报修390](qa/ticket-layout/intake-390.jpg) · [派工1440](qa/m6-tickets/assign-1440.jpg) · [派工390](qa/m6-tickets/assign-390.jpg) · [详情1440](qa/ticket-layout/detail-1440.jpg) · [详情390](qa/m6-tickets/detail-390.jpg)

### home · 常用操作（V1.60，已接入本地应用）

[工作台](http://127.0.0.1:8002/#home) · 常用操作默认显示六项，右上角展开后在同一三列网格中接续排列，不再嵌套折叠卡片。2026-12-12 本机 Edge 在 1440、390、320 像素宽度核对老板及师傅账号的展开、收起、列对齐与横向溢出。实体手机待验。

[电脑收起](qa/home-shortcuts/closed-1440.jpg) · [电脑展开](qa/home-shortcuts/open-1440.jpg) · [手机收起](qa/home-shortcuts/closed-390.jpg) · [手机展开](qa/home-shortcuts/open-390.jpg)

### M6-02～07 · 售后工单（tickets）与维修辅助（repair-assistant）

[售后工单](http://127.0.0.1:8002/#tickets) · [新建报修](http://127.0.0.1:8002/#tickets?new=1) · [维修辅助](http://127.0.0.1:8002/#repair-assistant)

2026-12-12 已接入本机 8002。按 C 方向展示状态计数、预约日历、地址与设备历史。老板确认报修、派工、完工及回访，师傅回填结果，按人查看本人费用。工单只向维修辅助传递编号，核对后再查说明书。

隔离库 Edge 1440、390、320 像素验证双角色列表、日历、建单派工、详情及故障码带入，无横向溢出。样例截图使用模拟模型，实体手机及门店试用待验。

[列表390](qa/m6-tickets/list-390.jpg) · [列表1440](qa/m6-tickets/list-1440.jpg) · [日历390](qa/m6-tickets/calendar-390.jpg) · [日历1440](qa/m6-tickets/calendar-1440.jpg) · [报修390](qa/m6-tickets/intake-390.jpg) · [报修1440](qa/m6-tickets/intake-1440.jpg) · [派工390](qa/m6-tickets/assign-390.jpg) · [派工1440](qa/m6-tickets/assign-1440.jpg) · [详情390](qa/m6-tickets/detail-390.jpg) · [详情1440](qa/m6-tickets/detail-1440.jpg)

### service-search / service-detail · M6-01 客户档案

[客户档案](http://127.0.0.1:8002/#service-search)沿用原路由，默认按服务地址展示最近归档；筛选后显示最新匹配记录，进入历史仍可浏览同址其他记录。维修日期只查精确到日且已核对的字段，关联师傅按已有工作单筛选。

2026-12-12 独立测试库 Edge 1440、390、320 像素验证老板和师傅的同号多址、故障码查询、进入历史、返回保留条件、重置与横向布局。实体手机待验。样例截图 [电脑列表](qa/m6-archive/directory-1440.jpg) · [手机列表](qa/m6-archive/directory-390.jpg) · [电脑历史](qa/m6-archive/history-1440.jpg) · [手机历史](qa/m6-archive/history-390.jpg)
[HTML可视化版](design-resources.html)使用相同的页面编号、路径和实现状态。

### home / task-center · 工作台 B 版与任务中心（V1.57，已接入本地应用）

新建任务弹窗最大宽度 760px，每次打开居中，按住标题栏拖动。窄屏设置另起一行。2026-12-12 在 Edge 1440、390、320 像素宽度验证设置和关闭不重叠、鼠标拖动到边缘、关闭与重开居中。实体触屏待验。

[工作台](http://127.0.0.1:8002/#home)按登录身份显示。老板使用经营报表和全店待审核工费，师傅使用本人安排与工费。库存和售后待办按本人任务统计。最近任务跨月显示最新 5 条，新建任务使用弹窗。

[任务中心](http://127.0.0.1:8002/#task-center)支持库存和售后分类、状态筛选和按月或按日查看。待处理跨月汇总。手机默认收起日历。2026-12-12 独立库验证 6 条库存待办、首页 5 条、月切换、返回今天和新建弹窗。
任务中心 [电脑](qa/workbench-live/center-1440.jpg) · [手机](qa/workbench-live/center-390.jpg) / 新建任务 [电脑](qa/workbench-live/dialog-1440.jpg) · [手机](qa/workbench-live/dialog-390.jpg)

2026-12-12 在独立测试库用 Edge 核对 1440、390、320 像素布局、7/30 天趋势、新建任务定位和师傅待申报筛选。截图使用测试数据，实体手机及门店安装版待验。
老板 [电脑](qa/workbench-live/owner-1440.jpg) · [手机](qa/workbench-live/owner-390.jpg) / 师傅 [电脑](qa/workbench-live/worker-1440.jpg) · [手机](qa/workbench-live/worker-390.jpg)

### home · B 版原型存档（V1.54）

[交互样板](../../prototypes/frontend/workbench-b.html)仅使用样例数据，未接入正式工作台。老板看经营变化与待办，师傅看本人工作进度与工费。身份切换仅供预览。

2026-12-12 使用 Edge 核对两种身份在 1440、390、320 像素宽度下无横向溢出，验证趋势周期切换与主操作弹窗。实体手机待验。
老板 [电脑](qa/workbench-b/owner-1440.jpg) · [手机](qa/workbench-b/owner-390.jpg) / 师傅 [电脑](qa/workbench-b/worker-1440.jpg) · [手机](qa/workbench-b/worker-390.jpg)

## 经营报表 · V1.53

经营分析区提供「AI 解读本期」、提问、查看全部统计依据和清空追问。展示回答来源、时间、范围和建议。已核对[电脑端](qa/business-report/analysis-1440.jpg)与[手机端](qa/business-report/analysis-390.jpg)样例，模型不可用时保留本地查询。

页面编号 `business-report`。仅老板可见。日期筛选、当前库存与待付、本期指标与上期对比、库存趋势、型号排名、师傅工作量和页内明细已在本机样例验证。见[电脑截图](qa/business-report/report-1440.jpg)、[手机截图](qa/business-report/report-390.jpg)及[核对记录](qa/business-report/README.md)。未验收实体手机。

## 维修经验案例 · V1.51

页面编号 `knowledge`。维修资料页可按完整型号、审核状态查询。师傅和老板可提交脱敏案例并确认通过或驳回，读者可查已核对案例；现场经验单独列示。构造样例交互及截图见[案例核对记录](qa/repair-cases/README.md)。

## 旧版页面背景与布局 · 2026-11-24

正式页面统一使用灰蓝导航、白色内容面板和品牌蓝操作。页首以低饱和渐变和局部点阵区分内容区。原有五种背景偏好继续生效，可在「账户与显示」切换。共用退出按钮已在 work-fees 的 1417px 和 390px 视口核对悬停、按下和键盘焦点，悬停文字对比度 7.72:1。[核对截图](qa/store-theme/logout-hover.jpg)

页面编号：home、inventory、reservations、ledger、pending、statistics、correction、reconciliation、inbound、movement、opening、catalog、customers、sources、source、service-draft、service-search、service-detail、service-agent、service-task、work-fees、work-fee、technicians、knowledge、repair-assistant、task、deepseek-settings、login。

8002 正式前端使用虚构接口响应，在 1440、390、320px 检查库存查询、售后档案、维修辅助和工费台账，四页均可切换到雾蓝且无页面级横向溢出。其余路由复用同一主题，尚未逐页真机验收。

[库存 · 1440px](qa/store-theme/inventory-1440.jpg) · [维修辅助 · 1440px](qa/store-theme/repair-assistant-1440.jpg) · [工费台账 · 390px](qa/store-theme/work-fees-390.jpg)

正式业务区的组合选择器共用一圈焦点边框，折叠标题使用右侧箭头标示开合。repair-assistant 已用虚构数据在 1440、390、320px 核对输入焦点、选项选择、空格键展开和收起。 [选择器焦点](qa/store-theme/repair-picker-focus.jpg) · [手机折叠面板](qa/store-theme/repair-disclosure-390.jpg)

维修结果区按用途分层：说明书入口紧接引用，现场追问使用独立按钮，反馈置于末尾。已用虚构数据核对展开与收起。[桌面](qa/store-theme/repair-actions-1440.jpg) · [手机](qa/store-theme/repair-actions-390.jpg)

正式桌面侧栏增加微缩门店插画。repair-assistant 归入门店工作区，已核对侧栏与顶部路径。 [桌面实测图](qa/store-theme/repair-storefront-1440.jpg) · [插画素材](../../app/web/assets/storefront.png)

正式桌面工作区铺满浏览器可用宽度。home 在 1758、1920px 核对侧栏左边界与主体右边界，并在 390px 检查横向溢出。 [宽屏截图](qa/workbench-task-modes/home-full-width-1758.jpg)

## 旧版工作台 · 2026-11-24

页面编号 `home`。[正式入口](http://127.0.0.1:8002/#home) 沿用原业务流程，首页采用灰蓝侧栏、品牌蓝主操作和白色任务面板。账户与显示菜单收纳原设置，常用卡片按权限展示。月历位于「我的任务」。

[桌面截图](qa/workbench-task-modes/workbench-blue-1440.jpg) · [手机截图](qa/workbench-task-modes/workbench-blue-390.jpg) · [核对范围](qa/workbench-task-modes/README.md)。已使用虚构响应完成浏览器布局核对，待门店试用。

## 使用约定与必读顺序

1. 按「效果图 → HTML样板 → 设计资源 → 设计规范」阅读，先确认页面编号和状态，再进行页面设计或修改。
2. 同时遵守[AGENTS.md](../../AGENTS.md)，结合[PRD](../prd/store-service-agent-prd-v1.0.md)核对内容；交互层级见本文第4.5节。
3. 查看实际图片与HTML，不能只凭文件名推断。当前工作台、待核对及七个核心业务页已有独立完整视图的本地交互样板；未接入后端。原样板与概念图作为历史依据保留。
4. Markdown维护资源映射与执行规则，HTML可视化展示同一份目录；变更时同步两版。本次保留原资源位置，通过索引串联，不复制一套素材。
5. 原有8张效果图（1张三方向对照、7张独立页）、2个样板HTML入口、8张浏览器截图、4张比对图、18枚SVG及1张纹理均保留；新增核心前端入口及本轮浏览器截图见[核对记录](qa/frontend-c/README.md)。概念图与业务HTML样板分别标明，不把图片浏览入口当作业务实现。

2026-11-04已按用户要求精简历史过程JPG，当前保留61张；原始设计PNG及素材保留。已移除入口标为“过程截图已精简”，保留图不替换原来源。现行保留集见[关键截图入口](qa/README.md)。

## 1. 效果图

### 1.1 已选方向

- C方向于2026-10-26选定；原界面简报的有效交互要求已合并至第4.5节。
- REF-C：[首页视觉方向对照](assets/homepage-visual-directions-v1.png)。用户已选最右侧C，A/B仅保留历史参考，不作为后续自行切换的方向。
- C以深墨青顶部、白色业务内容、深青绿主操作建立层级，以分组、文字和细分隔线组织内容。
- 七页概念图与实现统一按第1.2节页面映射定位；[HTML版](design-resources.html#concepts)可并排查看原图，无需重复图册入口。
- [提示词与修正记录](mobile-pages-c-prompts-v1.md)区分整理后的复现提示和实际局部修正原文，不将其全部称为首次逐字日志。
- 七张业务页原图均为853×1844px，逻辑目标390×844；图片像素与CSS视口不能直接混用。
- 概念图原件日期已修正为“日期未记”；详情未记结果保持待补充，维修手册为虚构示例。图中库存合计16−5=11、提货10/3/7→8/1/7、进货5+8+5=18，均为独立样例。

### 1.2 页面映射

| 页面编号 | 名称 | 效果图 | 状态 | 代码入口 | 截图 | 设计重点 |
| --- | --- | --- | --- | --- | --- | --- |
| home | 工作台 | [右栏C](assets/homepage-visual-directions-v1.png) | 完整视图交互样板（本地演示） | [独立页面](../../prototypes/frontend/index.html#home) | 390px截图（过程截图已精简） | 任务区、2×2入口、待核对及最近任务 |
| pending | 待核对列表 | [交互依据](#interaction) | 完整视图交互样板（本地演示） | [独立页面](../../prototypes/frontend/index.html#pending) | 390px截图（过程截图已精简） | 分类、对象摘要、继续核对 |
| service-draft | 售后草稿核对 | [效果图](assets/mobile-c/01-service-draft.png) | 完整视图交互样板（本地演示） | [独立页面](../../prototypes/frontend/index.html#service-draft) | 390px截图（过程截图已精简） | 原文对照、模糊手机号、未知日期、人工关联与归档条件 |
| service-search | 售后检索与候选选择 | [效果图](assets/mobile-c/02-service-search.png) | 完整视图交互样板（本地演示） | [独立页面](../../prototypes/frontend/index.html#service-search) | 390px截图（过程截图已精简） | 同一手机号对应不同服务地址，人工选择 |
| service-detail | 售后档案详情 | [效果图](assets/mobile-c/03-service-detail.png) | 完整视图交互样板（本地演示） | [独立页面](../../prototypes/frontend/index.html#service-detail) | 390px截图（过程截图已精简） | 历史记录、待补充结果、来源与修订 |
| repair-assistant | 维修辅助 | [效果图](assets/mobile-c/04-repair-assistant.png) | 完整视图交互样板（本地演示） | [独立页面](../../prototypes/frontend/index.html#repair-assistant) | 390px截图（过程截图已精简） | 机型、检查前提、条件性建议、对应引用 |
| inventory | 库存总览 | [效果图](assets/mobile-c/05-inventory.png) | 完整视图交互样板（本地演示） | [独立页面](../../prototypes/frontend/index.html#inventory) | 390px截图（过程截图已精简） | 按库房和型号查询在库、预留、可售；未建账 |
| reserved-pickup | 预留提货确认 | [效果图](assets/mobile-c/06-reserved-pickup.png) | 完整视图交互样板（本地演示） | [独立页面](../../prototypes/frontend/index.html#reserved-pickup) | 390px截图（过程截图已精简） | 在库10→8、预留3→1、可售7→7，人工确认 |
| inbound-statistics | 进货统计 | [效果图](assets/mobile-c/07-inbound-statistics.png) | 完整视图交互样板（本地演示） | [独立页面](../../prototypes/frontend/index.html#inbound-statistics) | 390px截图（过程截图已精简） | 日期/库房/型号分组及建账后有效进货 |

### 1.3 M1-02同源业务页面

下列是已接入后端的M1-02页面，完成本机技术/浏览器核对，**待用户审核**。不是完整库存闭环或已上线产品；原七页仍保留历史样板状态。

| 页面编号 | 名称 | 代码入口 | 本机运行入口 | 截图 | 状态 |
| --- | --- | --- | --- | --- | --- |
| m1-login | 登录 | [app/web](../../app/web/index.html) | [登录](http://127.0.0.1:8000/#login) | 390px（过程截图已精简） | 已接身份API，本机核对，待审核 |
| m1-inventory | 库存起点查询 | [app.js](../../app/web/app.js) | [查询](http://127.0.0.1:8000/#inventory) | 390px（过程截图已精简）、320px（过程截图已精简） | 已接余额API，限建账/查询，待审核 |
| m1-opening | 期初建账 | [app.js](../../app/web/app.js) | [建账](http://127.0.0.1:8000/#opening) | 电脑（过程截图已精简）、[预览](qa/m1-02/opening-preview-390.jpg)、[回执](qa/m1-02/opening-receipt-390.jpg) | 草稿/人工确认/回执已接后端，待审核 |
| m1-catalog | 基础资料 | [app.js](../../app/web/app.js) | [维护](http://127.0.0.1:8000/#catalog) | 电脑（过程截图已精简） | 库房/型号维护及客户引用已接后端，待审核 |

[核对记录与未覆盖项](qa/m1-02/README.md)说明样例性质、视口、流程和进程重启证据。[后端开发说明](../guides/backend-development.md)提供运行方式；不能用静态HTTP服务器运行这些业务页面。新增页面没有独立概念图，按C方向既有库存图与组件规范扩展。

生产公共维护源为[app/web/tokens.css](../../app/web/tokens.css)、[app.css](../../app/web/app.css)及[生产素材](../../app/web/assets/icons.svg)；原素材原样迁移，生产脚本不使用原型的模拟状态或规则。重复的tokens/图标/纹理副本已合并到app/web，原型改为引用同一份素材；历史交互脚本及原始设计图仍保留。

### 1.4 M1-03入库与待核对

M1-02已获准继续，保留其历史截图。当前新增/更新页面完成本机技术核对，**M1-03用户审核通过**；不代表完整库存或真机验收。

| 页面编号 | 名称 / 代码 | 本机入口 | 截图 | 状态 |
| --- | --- | --- | --- | --- |
| m1-inbound | [入库表单](../../app/web/inbound.js) | [入库](http://127.0.0.1:8000/#inbound) | 电脑（过程截图已精简）、390px预览（过程截图已精简）、[回执](qa/m1-03/inbound-receipt-390.jpg)、[T0待补](qa/m1-03/t0-pending-390.jpg) | 已接草稿/确认/回执，用户审核通过 |
| m1-pending | [待核对](../../app/web/inbound.js) | [待核对](http://127.0.0.1:8000/#pending) | 390px（过程截图已精简） | 当前账号授权的未完成草稿，用户审核通过 |
| m1-inventory | [库存导航与查询](../../app/web/app.js) | [库存](http://127.0.0.1:8000/#inventory) | 390px（过程截图已精简）、320px（过程截图已精简） | 已接入库后余额查询，用户审核通过 |

[核对与未覆盖项](qa/m1-03/README.md)区分浏览器、程序测试和未验证真机范围。只知日期不补时刻，修改后重新预览，入库5使10/3/7变15/3/12；截图数字来自后端。原型及M1-02截图不覆盖或冒充当前证据。

### 1.5 M1-04出库、留货与提货

以下页面接入真实后端，**本机技术/浏览器核对完成，待M1-04用户审核**。新增表单沿用C方向既有库存与提货效果图、样板及生产组件，没有新增独立概念图。

| 页面编号 | 名称 / 代码 | 本机入口 | 截图 | 状态 |
| --- | --- | --- | --- | --- |
| m1-outbound | [普通出库](../../app/web/movements.js) | [办理](http://127.0.0.1:8000/#movement?kind=inventory_outbound) | [320px预览](qa/m1-04/outbound-preview-320.jpg) | 后端校验可售，草稿/确认/回执已接入，待审核 |
| m1-reserve | [客户留货](../../app/web/movements.js) | [办理](http://127.0.0.1:8000/#movement?kind=reservation_create) | 电脑（过程截图已精简）、[390px预览](qa/m1-04/reserve-preview-390.jpg) | 显式选客户及依据标签，待审核 |
| m1-pickup | [预留提货](../../app/web/movements.js) | [先选具体预留](http://127.0.0.1:8000/#reservations) | 预览（过程截图已精简）、[回执](qa/m1-04/pickup-receipt-390.jpg) | 按所选预留同时扣H/R，待审核 |
| m1-cancel | [取消留货](../../app/web/movements.js) | [先选具体预留](http://127.0.0.1:8000/#reservations) | [回执](qa/m1-04/cancel-receipt-390.jpg) | 只取消本单剩余，待审核 |
| m1-reservations | [预留检索及明细](../../app/web/movements.js) | [查询](http://127.0.0.1:8000/#reservations) | 390px（过程截图已精简） | 客户/库房/型号/未提状态筛选，待审核 |
| m1-ledger | [库存流水](../../app/web/movements.js) | [查询](http://127.0.0.1:8000/#ledger) | 390px（过程截图已精简）、320px（过程截图已精简） | 发生日期/类型及原单关联，待审核 |
| m1-customers | [独立客户引用](../../app/web/movements.js) | [登记](http://127.0.0.1:8000/#customers) | 390px（过程截图已精简） | 已知字段人工登记，无售后档案依赖，待审核 |
| m1-pending | [本阶段草稿恢复](../../app/web/inbound.js) | [待核对](http://127.0.0.1:8000/#pending) | 390px（过程截图已精简） | 新业务草稿恢复，待审核 |
| m1-inventory | [库存及办理入口](../../app/web/app.js) | [库存](http://127.0.0.1:8000/#inventory) | 390px（过程截图已精简）、320px（过程截图已精简） | 客户预留及结束状态、实际余额，待审核 |

[核对记录](qa/m1-04/README.md)包含样例链、视口、恢复、截图版本与未覆盖项。原M1-02/M1-03及原型截图仅作其历史阶段证据；本阶段未做统计、更正或Agent，不代表完整M1。

### 1.6 M1-04审核反馈版本（历史）

以下保留本次优化时的入口，现行页面见1.9；**本机核对完成，待用户审核**；1.3～1.5截图保留为其历史版本。仍沿用C方向原图/样板及生产素材，库存页面维护源新增`app/web/inventory.js`。

| 页面编号 | 当前内容 / 代码 | 运行入口 | 最新证据 | 状态 |
| --- | --- | --- | --- | --- |
| m1-inventory | [库房名称查询、分型号及合计](../../app/web/inventory.js) | [库存](http://127.0.0.1:8000/#inventory) | 电脑（过程截图已精简）、分项（过程截图已精简）、390px（过程截图已精简）、320px（过程截图已精简）、日常办理（过程截图已精简） | 型号可不选、查询/办理/设置分层，待审核 |
| m1-catalog | [库房与型号](../../app/web/app.js) | [维护](http://127.0.0.1:8000/#catalog) | 电脑（过程截图已精简）、390px（过程截图已精简）、320px最终版（过程截图已精简） | 库房单名称输入，无重复客户表单，待审核 |
| m1-reservations | [预留查询](../../app/web/movements.js) | [查询](http://127.0.0.1:8000/#reservations) | 390px（过程截图已精简） | 标题/入口统一，分项入口预填对象，待审核 |
| m1-customers | [客户资料](../../app/web/movements.js) | [登记](http://127.0.0.1:8000/#customers) | [本轮入口联调记录](qa/m1-04-refinement/README.md) | 统一独立表单，不新增售后能力，待审核 |
| m1-reserve / m1-opening | [留货及建账入口](../../app/web/app.js) | [办理留货](http://127.0.0.1:8000/#movement?kind=reservation_create)、[建账](http://127.0.0.1:8000/#opening) | [联调记录](qa/m1-04-refinement/README.md) | 留货动作与预留查询区分；建账可预填对象，待审核 |

[完整核对与限制](qa/m1-04-refinement/README.md)包含0/未知、模糊候选、布局和回归。未建账型号只是资料目录中的候选，不能据此认定该库实际有货；合计只覆盖已建账分项。姓名/电话等客户内容不进入库存查询URL。

### 1.7 按AGENTS.md复核版本（历史）

本节保留规范复核时的历史目录，现行查询交互见1.9。**本机设计/页面复核完成，待用户审核**，不代表完整M1、真机或生产验收。先按C库存05原图及完整HTML样板核对，再修复规范4.5要求的“分项优先、合计随后”；颜色、SVG和纹理沿用既有资源。

| 页面编号 | 名称 / 代码 | 运行入口 | 当前截图 | 状态 |
| --- | --- | --- | --- | --- |
| m1-inventory | [库存查询与分项](../../app/web/inventory.js) | [打开](http://127.0.0.1:8000/#inventory) | inventory-query-390（过程截图已精简）、inventory-items-390（过程截图已精简）、inventory-total-390（过程截图已精简）、inventory-items-320（过程截图已精简）、inventory-desktop（过程截图已精简）、inventory-unknown-390（过程截图已精简）、keyboard-focus-390（过程截图已精简） | 本机设计/页面复核完成，待用户审核 |
| m1-catalog | [库房与型号](../../app/web/app.js) | [打开](http://127.0.0.1:8000/#catalog) | catalog-390（过程截图已精简）、catalog-desktop（过程截图已精简） | 本机设计/页面复核完成，待用户审核 |
| m1-reservations | [预留查询](../../app/web/movements.js) | [打开](http://127.0.0.1:8000/#reservations) | reservations-390（过程截图已精简） | 本机设计/页面复核完成，待用户审核 |
| m1-customers | [客户资料](../../app/web/movements.js) | [打开](http://127.0.0.1:8000/#customers) | customers-390（过程截图已精简） | 本机设计/页面复核完成，待用户审核 |
| m1-reserve | [办理留货](../../app/web/movements.js) | [打开](http://127.0.0.1:8000/#movement?kind=reservation_create) | reserve-390（过程截图已精简） | 本机设计/页面复核完成，待用户审核 |
| m1-opening | [期初建账](../../app/web/app.js) | [打开](http://127.0.0.1:8000/#opening) | opening-390（过程截图已精简） | 本机设计/页面复核完成，待用户审核 |

[逐项核对记录](qa/m1-04-design-check/README.md)列明实际查看方式、原图/样板对应、素材校验、截图像素与CSS视口区别、键盘及44px目标、未覆盖项；[资源证据](qa/m1-04-design-check/resource-evidence.json)与[布局证据](qa/m1-04-design-check/layout-evidence.json)可复查。客户、留货、建账为既有C组件的业务延伸，没有为它们虚构独立效果图。

### 1.8 型号必选与明确查询（历史）

**本机交互验证完成，待用户审核**。用户最新要求替代旧的“型号可选/自动恢复查询”：进入库存页时库房、型号均留空；型号必选，点击查询或键盘明确提交后才显示结果，候选选择不自动查询。沿用C方向颜色、字段及图标，不改后端库存业务规则。

| 页面编号 | 维护源 / 入口 | 当前证据 | 状态 |
| --- | --- | --- | --- |
| m1-inventory | [inventory.js](../../app/web/inventory.js) / [库存](http://127.0.0.1:8000/#inventory) | 390px初始（过程截图已精简）、320px（过程截图已精简）、电脑（过程截图已精简）、候选未查询（过程截图已精简）、手动结果（过程截图已精简） | 两项必选、空白进入、明确查询，待审核 |
| m1-catalog | [app.js](../../app/web/app.js) / [库房与型号](http://127.0.0.1:8000/#catalog) | 布局沿用（过程截图已精简）；[共用鼠标提示](qa/m1-04-manual-query/README.md) | 布局未改，统一按钮反馈，待审核 |
| m1-reservations | [movements.js](../../app/web/movements.js) / [预留查询](http://127.0.0.1:8000/#reservations) | 布局沿用（过程截图已精简）；[交互记录](qa/m1-04-manual-query/README.md) | 布局未改，统一按钮反馈，待审核 |
| m1-customers | [movements.js](../../app/web/movements.js) / [客户资料](http://127.0.0.1:8000/#customers) | 布局沿用（过程截图已精简）；[交互记录](qa/m1-04-manual-query/README.md) | 布局未改，统一按钮反馈，待审核 |
| m1-reserve | [movements.js](../../app/web/movements.js) / [办理留货](http://127.0.0.1:8000/#movement?kind=reservation_create) | 布局沿用（过程截图已精简）；[交互记录](qa/m1-04-manual-query/README.md) | 布局未改，统一按钮反馈，待审核 |
| m1-opening | [app.js](../../app/web/app.js) / [期初建账](http://127.0.0.1:8000/#opening) | 布局沿用（过程截图已精简）；[交互记录](qa/m1-04-manual-query/README.md) | 布局未改，统一按钮反馈，待审核 |

所有启用按钮和可点击入口使用手形光标，主/次按钮有悬停高亮；禁用按钮不显示可点样式，键盘保留可见焦点。共用维护源为[app.css](../../app/web/app.css)。[完整记录](qa/m1-04-manual-query/README.md)、[交互证据](qa/m1-04-manual-query/interaction-evidence.json)、主按钮截图（过程截图已精简）区分实际检查、沿用截图及未覆盖项。

### 1.9 电脑/手机模式与完整查询选择（布局基线，库房控件见1.10）

**本机页面与交互核对完成，待M1-04用户审核**。用户选定既有C方向电脑样板的左侧导航、右侧业务区，正式页面新增“电脑端 / 手机端”手动切换；切换仅改变布局，保留当前表单及查询结果，不重新请求或写入。首次按窗口宽度初始化，手动模式在页面会话内保留；刷新后重新按窗口宽度初始化。窄屏电脑模式使用紧凑侧栏（保留左侧导航），模式按钮始终可用。

查询初始仍为空，型号需明确选择“全部型号”或某一型号，再点击查询。全部型号复用后端overview省略model_id能力；库房旁的完整列表不受已输入名称过滤，可直接切换，选择不自动查询。旧V1.8具体型号限制已被本次要求替代。

布局依据：电脑样板原图（过程截图已精简）、[完整HTML](../../prototypes/frontend/index.html)、[C库存图](assets/mobile-c/05-inventory.png)。共用维护源：[shell](../../app/web/app.js)、[app.css](../../app/web/app.css)；颜色、SVG及纹理沿用原C资源，未引入样板模拟业务。

| 页面编号 | 页面 / 业务源码 | 本机入口 | 本轮电脑截图 | 核对范围（均待用户审核） |
| --- | --- | --- | --- | --- |
| m1-inventory | [库存查询](../../app/web/inventory.js) | [打开](http://127.0.0.1:8000/#inventory) | [desktop-all-models](qa/m1-04-desktop-query/desktop-all-models.jpg) | 全部/单型号、完整库房列表、两种模式已核对 |
| m1-inbound | [入库登记](../../app/web/inbound.js) | [打开](http://127.0.0.1:8000/#inbound) | inbound-desktop（过程截图已精简） | 布局和未保存表单切换已核对 |
| m1-outbound | [普通出库](../../app/web/movements.js) | [打开](http://127.0.0.1:8000/#movement?kind=inventory_outbound) | outbound-desktop（过程截图已精简） | 电脑表单布局已核对 |
| m1-reserve | [办理留货](../../app/web/movements.js) | [打开](http://127.0.0.1:8000/#movement?kind=reservation_create) | reserve-desktop（过程截图已精简） | 电脑表单布局已核对 |
| m1-pickup | [预留提货](../../app/web/movements.js) | [打开](http://127.0.0.1:8000/#reservations) | pickup-desktop（过程截图已精简） | 从具体样例预留进入，布局已核对 |
| m1-cancel | [取消留货](../../app/web/movements.js) | [打开](http://127.0.0.1:8000/#reservations) | cancel-desktop（过程截图已精简） | 从具体样例预留进入，布局已核对 |
| m1-reservations | [预留查询](../../app/web/movements.js) | [打开](http://127.0.0.1:8000/#reservations) | reservations-desktop（过程截图已精简） | 侧栏跳转和查询布局已核对 |
| m1-ledger | [库存流水](../../app/web/movements.js) | [打开](http://127.0.0.1:8000/#ledger) | ledger-desktop（过程截图已精简） | 侧栏跳转和查询布局已核对 |
| m1-pending | [待核对](../../app/web/inbound.js) | [打开](http://127.0.0.1:8000/#pending) | pending-desktop（过程截图已精简） | 侧栏跳转和列表布局已核对 |
| m1-customers | [客户资料](../../app/web/movements.js) | [打开](http://127.0.0.1:8000/#customers) | customers-desktop（过程截图已精简） | 侧栏跳转和表单布局已核对 |
| m1-catalog | [库房与型号](../../app/web/app.js) | [打开](http://127.0.0.1:8000/#catalog) | [catalog-desktop](qa/m1-04-desktop-query/catalog-desktop.jpg) | 侧栏跳转和维护布局已核对 |
| m1-opening | [期初建账](../../app/web/app.js) | [打开](http://127.0.0.1:8000/#opening) | opening-desktop（过程截图已精简） | 侧栏跳转和表单布局已核对 |

初始电脑页（过程截图已精简）、完整库房列表（过程截图已精简）、单型号（过程截图已精简）、电脑窗口中的手机模式（过程截图已精简）、320px手机（过程截图已精简）、320px电脑侧栏（过程截图已精简）、[核对记录与限制](qa/m1-04-desktop-query/README.md)、[实际交互证据](qa/m1-04-desktop-query/interaction-evidence.json)。本轮只核对页面和只读查询，不重新宣称业务确认、实体手机或生产验收完成。

### 1.10 手机库房选择位置（控件基线，型号统一见1.11）

**本机位置与交互核对完成，待用户审核**。沿用C方向；将库房输入及下拉入口连为一体，手机入口46px宽，列表紧贴名称输入框下方6px展开。可访问名称仍是“选择库房”，固定标签、键盘焦点及完整列表切换保留；查询逻辑不变。其他页面和电脑侧栏继续采用1.9基线。

| 页面编号 | 维护源 / 入口 | 本轮截图 | 状态 |
| --- | --- | --- | --- |
| m1-inventory | [inventory.js](../../app/web/inventory.js)、[app.css](../../app/web/app.css) / [库存](http://127.0.0.1:8000/#inventory) | 390px展开（过程截图已精简）、选定后（过程截图已精简）、320px（过程截图已精简）、电脑共用控件（过程截图已精简） | 6px间距、44px以上入口、键盘/手动查询核对完成，待审核 |

修改前（过程截图已精简）、[核对记录与限制](qa/m1-04-warehouse-position/README.md)、[交互证据](qa/m1-04-warehouse-position/interaction-evidence.json)。布局依据及原图仍见1.9；本次没有业务写入或重新宣称完整业务验收。

### 1.11 型号与库房选择统一（现行局部修订）

**2026-11-03 / 本机页面与交互核对完成，待用户审核**。沿用C方向及1.10库房控件：型号同样提供名称输入、右侧下拉入口及紧贴下方6px的完整列表；共用46px手机入口和电脑文字按钮。默认不选，保留全部型号与明确查询；文字变动清除旧型号ID，未知/多候选不自动查询，两个菜单互斥，Escape关闭并回焦点。其他页面沿用1.9基线。

| 页面编号 | 维护源 / 入口 | 本轮截图 | 状态 |
| --- | --- | --- | --- |
| m1-inventory | [inventory.js](../../app/web/inventory.js)、[app.css](../../app/web/app.css) / [库存](http://127.0.0.1:8000/#inventory) | 初始390px（过程截图已精简）、[型号展开390px](qa/m1-04-model-picker/model-open-390.jpg)、320px（过程截图已精简）、[电脑](qa/m1-04-model-picker/model-open-desktop.jpg) | 外观、全部/单型号、修改清选择、键盘及窄屏已核对，待审核 |

[完整核对与限制](qa/m1-04-model-picker/README.md)、[交互证据](qa/m1-04-model-picker/interaction-evidence.json)。布局依据仍为1.9的C原图与HTML样板；本轮只改库存查询控件，不宣称完整业务重验。

### 1.12 M1-05统计、更正与对账（真实API版本保留）

**2026-11-03 / 本机技术与页面核对完成，待用户审核**。统计沿用[07原图](assets/mobile-c/07-inbound-statistics.png)、[完整统计样板](../../prototypes/frontend/index.html#inbound-statistics)及C库存/确认组件；新负责人表单没有独立概念图，不虚构原图。共用维护源[reconciliation.js](../../app/web/reconciliation.js)、[shell](../../app/web/app.js)、[app.css](../../app/web/app.css)。统计先条件、有效合计/覆盖、分组与原单；更正先具体原单/原因、后端前后量，再人工确认及回执；对账只读不修复。原图18台与本轮独立样例有效4台不是同一台账，不作像素或数据复刻承诺。

| 页面编号 | 页面 / 本机入口 | 本轮截图 | 状态 |
| --- | --- | --- | --- |
| m1-statistics | [进货统计](http://127.0.0.1:8000/#statistics) | [statistics-desktop.jpg](qa/m1-05/statistics-desktop.jpg)、[statistics-result-320.jpg](qa/m1-05/statistics-result-320.jpg) | 已接真实API，本机核对，待审核 |
| m1-correction | [原单数量更正](http://127.0.0.1:8000/#correction) | [correction-preview-390.jpg](qa/m1-05/correction-preview-390.jpg)、[correction-receipt-390.jpg](qa/m1-05/correction-receipt-390.jpg) | 已接真实API，本机核对，待审核 |
| m1-adjustment | [盘点调整](http://127.0.0.1:8000/#correction?kind=inventory_adjustment) | adjustment-preview-390.jpg（过程截图已精简）、[adjustment-receipt-390.jpg](qa/m1-05/adjustment-receipt-390.jpg) | 已接真实API，本机核对，待审核 |
| m1-reconciliation | [库存对账](http://127.0.0.1:8000/#reconciliation) | reconciliation-final-390.jpg（过程截图已精简）、[reconciliation-desktop.jpg](qa/m1-05/reconciliation-desktop.jpg) | 已接真实API，本机核对，待审核 |

库存增加统计及负责人更正/盘点/对账入口，流水显示更正原单及前后量，待核对支持恢复新kind；这些共用入口保留既有编号与样式，核心新页见上表。[核对范围与限制](qa/m1-05/README.md)、[数据库证据](qa/m1-05/database-evidence.json)、[布局证据](qa/m1-05/layout-evidence.json)。自动审批限制按实记录；本机结果不代表生产或真实盘点验收。其他业务页沿用前述基线。

### 1.13 全量前端 mock 与选择框统一（当前前端演示）

2026-11-03 / **前端实现及本机检查完成，用户已审核通过；全为内存模拟，不代表真实业务已实现或上线。**
沿用C方向的电脑工作台样板（过程截图已精简）、[完整HTML](../../prototypes/frontend/index.html)及本页各业务原图。复用tokens、SVG及墨青纹理；历史原型和1.3～1.12真实API版本保留。本轮只改前端、前端工具链/测试及相关文档，已有后端变更保留且未追加修改；未运行数据库迁移或数据库测试。

运行 `npm run dev` 后打开[独立演示入口](http://127.0.0.1:8765/mock.html)。直接双击HTML不能运行；8000真实入口不加载mock。下列页面共享[选择框](../../app/web/pickers.js)：与库存查询一致的输入+手机46px/电脑文字展开入口、下方6px列表；支持完整列表换选、搜索、键盘、Escape返回焦点、禁用和表单数据同步。手机一级四项导航，二级办理只保留返回与本页操作，电脑/手机模式可手动选择。

| 页面编号 | 名称 / 模拟入口 | 本轮截图 | 已实现的前端交互 |
| --- | --- | --- | --- |
| m1-login | [登录](http://127.0.0.1:8765/mock.html#login) | [login-320](qa/frontend-mock/login-320.jpg) | 登录/退出、错误提示；demo-owner / demo |
| home | [工作台](http://127.0.0.1:8765/mock.html#home) | [home-390](qa/frontend-mock/home-390.jpg) | 任务文字/本地照片/预览去向、高频入口、两类待核对/最近档案 |
| m1-pending | [待核对](http://127.0.0.1:8765/mock.html#pending) | [pending-390](qa/frontend-mock/pending-390.jpg) | 全部/售后/库存分类、缺项、保存时间及草稿恢复 |
| service-draft | [售后草稿](http://127.0.0.1:8765/mock.html#service-draft) | [service-draft-390](qa/frontend-mock/service-draft-390.jpg) | 来源阅读、未知字段、人工地址关联、预览/模拟归档 |
| service-search | [售后检索](http://127.0.0.1:8765/mock.html#service-search) | [service-search-390](qa/frontend-mock/service-search-390.jpg) | 多地址候选、无匹配与保留查询条件 |
| service-detail | [售后详情](http://127.0.0.1:8765/mock.html#service-detail?customer=demo-c1) | [service-detail-390](qa/frontend-mock/service-detail-390.jpg) | 时间线、实际结果待补、原文/修订、补充草稿 |
| repair-assistant | [维修辅助](http://127.0.0.1:8765/mock.html#repair-assistant) | [repair-assistant-390](qa/frontend-mock/repair-assistant-390.jpg) | 准确机型、资料缺口、条件/引用原文/反馈、条件改变清旧结果 |
| settings | [资料与设置](http://127.0.0.1:8765/mock.html#settings) | [settings-390](qa/frontend-mock/settings-390.jpg) | 账号职责与最后负责人保护；手册登记/审核/发布/停用；资料入口 |
| m1-inventory | [库存查询](http://127.0.0.1:8765/mock.html#inventory) | [inventory-390](qa/frontend-mock/inventory-390.jpg) | 空白进入，选择库房和具体/全部型号后手动查询 |
| m1-opening | [期初建账](http://127.0.0.1:8765/mock.html#opening) | [opening-390](qa/frontend-mock/opening-390.jpg) | T0/实物/期初客户留货、缺项/预览/模拟确认 |
| m1-inbound | [入库登记](http://127.0.0.1:8765/mock.html#inbound) | [inbound-390](qa/frontend-mock/inbound-390.jpg) | 数量/时间精度/T0边界、草稿/预览/原操作核验/回执 |
| m1-outbound | [普通出库](http://127.0.0.1:8765/mock.html#movement?kind=inventory_outbound) | [outbound-390](qa/frontend-mock/outbound-390.jpg) | 可售约束、草稿/预览/模拟确认 |
| m1-reserve | [办理留货](http://127.0.0.1:8765/mock.html#movement?kind=reservation_create) | [reserve-390](qa/frontend-mock/reserve-390.jpg) | 客户、依据标签、预留约束与客户明确的预览 |
| m1-pickup | [预留提货](http://127.0.0.1:8765/mock.html#reservations) | [pickup-390](qa/frontend-mock/pickup-390.jpg) | 从具体预留进入，同时扣在库/该单预留；不自动换对象 |
| m1-cancel | [取消留货](http://127.0.0.1:8765/mock.html#reservations) | [cancel-390](qa/frontend-mock/cancel-390.jpg) | 从具体预留进入，只释放该单剩余 |
| m1-reservations | [预留查询](http://127.0.0.1:8765/mock.html#reservations) | [reservations-390](qa/frontend-mock/reservations-390.jpg) | 关键词/库房/型号/未提状态及办理入口 |
| m1-ledger | [库存流水](http://127.0.0.1:8765/mock.html#ledger) | [ledger-390](qa/frontend-mock/ledger-390.jpg) | 对象/日期/类型检索，当前原单有效量及更正关联 |
| m1-statistics | [进货统计](http://127.0.0.1:8765/mock.html#statistics) | statistics-390（过程截图已精简） | 日期/库房/型号/分组、有效进货/建账覆盖及原单 |
| m1-correction | [原单更正](http://127.0.0.1:8765/mock.html#correction) | [correction-390](qa/frontend-mock/correction-390.jpg) | 选具体原单、目标有效量/依据、前后量与模拟回执 |
| m1-adjustment | [盘点调整](http://127.0.0.1:8765/mock.html#correction?kind=inventory_adjustment) | [adjustment-390](qa/frontend-mock/adjustment-390.jpg) | 核实实物目标、不得低于预留、模拟确认 |
| m1-reconciliation | [库存对账](http://127.0.0.1:8765/mock.html#reconciliation) | [reconciliation-390](qa/frontend-mock/reconciliation-390.jpg) | 只读核对余额/流水/预留/原单；不自动修复 |
| m1-catalog | [库房与型号](http://127.0.0.1:8765/mock.html#catalog) | [catalog-390](qa/frontend-mock/catalog-390.jpg) | 新增/修改/启停及版本；一个库房多个型号 |
| m1-customers | [客户资料](http://127.0.0.1:8765/mock.html#customers) | [customers-390](qa/frontend-mock/customers-390.jpg) | 明确客户/地址引用登记、版本修改与未知字段 |

以上各行状态均为“前端mock已实现/本机核对，用户已审核通过”。`reserved-pickup`兼容预留查询入口，`inbound-statistics`兼容统计入口；提货/取消须先选具体预留。所有演示对象虚构，刷新重置；售后与库存客户范围分别展示，不自动跨域合并。维修只有虚构引用结构；手册登记目前为元信息；照片本地预览，不上传、不AI识别。账号设置仅模拟配置，演示角色由顶部控制切换，不能当作服务端授权。

[接口契约](frontend-api-contract.md) / [售后维修设置拟定契约](frontend-service-contract.md) / [实施与文件清单](../plans/frontend-mock-completion.md) / [完整核对记录](qa/frontend-mock/README.md)。72项路由/尺寸检查及55项前端测试通过；类型检查限严格接口声明，存量原生JS由lint和运行时测试检查。截图为浏览器视口截图，文件名表示CSS目标宽度，实际像素见清单，未做实体设备或生产验收。

### 1.14 M1-06 库存工作台与任务恢复

**实现及本机技术核对完成，本轮用户审核完成；真实DeepSeek调用未实测。** 沿用C方向工作台原图、完整HTML样板及现有SVG/墨青纹理。维护源为[agent-pages.js](../../app/web/agent-pages.js)、[agent-pages.css](../../app/web/agent-pages.css)，共用现有shell、service-pages.css和picker；生产入口不加载售后模拟脚本。

| 页面编号 | 真实功能 / 隔离审核入口 | 截图 | 状态 |
| --- | --- | --- | --- |
| home | [工作台](http://127.0.0.1:8001/#home)：保存任务、服务状态、任务继续 | 电脑（过程截图已精简）、[390px](qa/m1-06/home-390.jpg)、[320px](qa/m1-06/home-320.jpg)、缺Key（过程截图已精简） | 本轮用户审核完成 |
| task | 从工作台选任务：原文/候选/实际查询/草稿影响/人工确认/补充/核验/取消 | 电脑（过程截图已精简）、390px（过程截图已精简）、[确认](qa/m1-06/task-confirm-390.jpg)、[320px](qa/m1-06/task-confirm-320.jpg)、[候选](qa/m1-06/candidate-picker-390.jpg)、[查询](qa/m1-06/query-desktop.jpg)、[缺Key](qa/m1-06/task-unconfigured-390.jpg) | 本轮用户审核完成 |
| m1-pending | [待核对](http://127.0.0.1:8001/#pending)：本人任务及有权草稿 | [390px](qa/m1-06/pending-390.jpg) | 本轮用户审核完成 |
| m1-inventory | [库存](http://127.0.0.1:8001/#inventory)：模型不可用时仍可人工查询 | [390px](qa/m1-06/inventory-fallback-390.jpg) | 既有真实查询保留 |

[核对记录/文件范围](qa/m1-06/README.md)、[接口与配置](../guides/inventory-agent.md)、[布局证据](qa/m1-06/layout-checks.json)、[截图尺寸清单](qa/m1-06/screenshot-manifest.json)。8001为新建虚构审核库，当前明确使用模型测试替身；原8000审核库未迁移。期初预留未知先补问、非零去原表单逐笔核对；修改说明先撤销旧确认。历史mock及早期截图只适用于其版本，不代替真实模型、真机或生产验收。

### 1.15 M1-06真实模型与补充说明核对

2026-11-04：12次真实DeepSeek调用完成，任务详情补充展示已保存的用户说明；**本轮联调及此修复待用户审核**。沿用C方向及service-source样式，维护源仍为agent-pages.js、service.py与contracts.ts，没有新视觉方向或素材。

| 页面编号 | 当前入口 / 行为 | 最新截图 | 状态 |
| --- | --- | --- | --- |
| home | [8002真实工作台](http://127.0.0.1:8002/#home)，显示真实配置；历史任务仍保留 | [真实配置](qa/m1-06/live-home-desktop.jpg) | 本机核对，待本轮审核 |
| task | 从工作台进入本轮任务，原文与补充说明并列核对；2→4仍须人工确认 | [补充说明](qa/m1-06/live-followup-desktop.jpg) | 本机核对，待本轮审核 |

[实测记录与观察项](qa/m1-06/live-validation.md)、[结果](../../evals/inventory-agent/live-results-2026-11-04.json)、[截图尺寸](qa/m1-06/screenshot-manifest.json)。1.14的8001与截图是历史测试替身环境，不能冒充真实模型证据。本轮未确认业务写入，库存仍10/3/7；精确费用、扩大样本质量与正式金额预算待核定。

### 1.16 文件整理与空环境核对

2026-11-04：仅共用资源路径去重，颜色、纹理和图标内容不变。tokens、icons.svg、ink-grain.png统一维护于app/web，原型与本目录引用已同步；保留历史HTML内联图标与设计原图。

| 页面编号 | 当前状态 / 入口 | 证据 |
| --- | --- | --- |
| home | [8002工作台](http://127.0.0.1:8002/#home)，账号保留，当前无历史任务；本轮数据清空完成 | [空任务截图](../maintenance/empty-home.jpg)、[备份/清理核对](../maintenance/2026-11-04-cleanup.md) |

用户已确认仅清空当前共用样例库，未清空旧审核/开发/测试库。15张业务与任务表均为0；此前1.14/1.15截图及实际联调结果只证明当时数据与行为，不表示当前仍有样例。已核对登录与5个空接口；不因清空数据宣称Agent字段匹配问题已解决。

### 1.17 关键截图保留集

用户授权后，165张JPG精简为61张，删除104张过程图，减少约4.48 MiB。保留主要页面、电脑/手机代表布局、关键预览/回执和异常边界；原始设计PNG及素材不变。原图内容与保留图SHA256不变，不将旧mock截图冒充真实业务或真实模型实测。

[按页面和状态查看](qa/README.md)、[保留/移除清单](qa/screenshot-index.json)。当前截图文件数以此清单为准；历史各节的视口次数、技术成绩与当时截图数量不重新伪造。MD/HTML已删除图片入口改为明确的精简标记，两份screenshot-manifest仅列当前保留文件。本轮不改页面代码、服务或数据库。

### 1.18 M1-06收尾核对

home、task、task-candidates、m1-pending继续沿用C方向，页面结构与截图未改。新增库房编号/后缀等价匹配、动作字段/原文引文校验及补充后清空未核实值，**技术收尾完成，待本轮用户审核**；历史审核不代替本轮审核。

[收尾记录](qa/m1-06/closeout.md)列出247项后端、60项前端及lint/类型/构建结果；新增18次真实调用含失败诊断与5次修复后复验，不冒充一次性全量/独立质量评测。继续引用1.14/1.15已有截图作为布局历史证据，未生成或伪称新截图。8002已加载修复且业务仍空，样例仅在独立验证库；8001已退役。金额预算按用户决定部署前确定。

### 1.19 M1-06审核反馈：月历与本机密钥设置

**五项反馈已实现，本机验证完成，待本轮用户审核**。沿用C方向、现有字体/token/图标和统一picker，不新增视觉方向或素材。

| 页面编号 | 当前行为 / 入口 | 最新截图 |
| --- | --- | --- |
| home | [工作台](http://127.0.0.1:8002/#home)：移除粘贴按钮，月历按北京时间创建日期筛选本人任务，支持前后月/今天/选日/方向键 | [电脑](qa/m1-06-review/home-calendar-desktop.jpg)、[390px](qa/m1-06-review/home-calendar-390.jpg)、[320px](qa/m1-06-review/home-calendar-320.jpg) |
| deepseek-settings | [DeepSeek设置](http://127.0.0.1:8002/#deepseek-settings)：负责人本机输入、更换、清除密钥，空密码框、确认后保存，不回显；保存不调用模型 | [电脑](qa/m1-06-review/deepseek-settings-desktop.jpg)、[390px](qa/m1-06-review/deepseek-settings-390.jpg) |
| m1-inbound | [入库](http://127.0.0.1:8002/#inbound)：到货依据与备注可选；T0边界规则及其他业务依据不变 | [390px](qa/m1-06-review/inbound-optional-390.jpg) |
| m1-pending | [待核对](http://127.0.0.1:8002/#pending)：成功项退出待办，恢复焦点/可见时刷新，保留历史和原回执 | [电脑](qa/m1-06-review/pending-active-only-desktop.jpg) |

[本轮核对及文件清单](qa/m1-06-review/README.md)、[几何检查](qa/m1-06-review/layout-checks.json)、[七张截图清单](qa/m1-06-review/screenshot-manifest.json)。255项真实PostgreSQL、63项前端及lint/类型/构建通过。320px初检按钮撑出屏幕已修复并保留失败证据，复验无横向溢出。图片为本机浏览器视口，不是实体设备或生产验收。保留用户当前数据与未发送文字，不再把1.16空库视为当前状态；实际密钥未替换/清除。密钥不在仓库、数据库或浏览器持久存储。历史截图保留其原版本含义。

### 1.20 普通出库备注与库存侧栏分组

**本轮实现和本机验证完成，待用户审核**。用户撤回待核对月份变更；该逻辑未改。沿用C配色、字体、图标和组件，无新素材或数据库迁移。

| 页面/组件编号 | 当前行为 | 最新截图 |
| --- | --- | --- |
| shell-stock-sidebar | 日常工作常开，统计与核对/资料与设置可收起，资料设置默认收起；当前组展开、入口可见，权限不足及空组隐藏；账户区固定、菜单内部纵向滚动 | [电脑默认](qa/m1-06-navigation/sidebar-desktop.jpg)、[设置组展开](qa/m1-06-navigation/sidebar-settings-expanded.jpg)、[720px紧凑电脑](qa/m1-06-navigation/sidebar-compact.jpg) |
| m1-outbound | 既有普通出库增加侧栏直达；备注可选，T0/预留/可售/确认不变。旧缺备注草稿提示重新保存预览，读取不自动修改 | [390px](qa/m1-06-navigation/outbound-optional-390.jpg) |

[本轮核对/文件清单](qa/m1-06-navigation/README.md)、[几何](qa/m1-06-navigation/layout-checks.json)、[截图尺寸与哈希](qa/m1-06-navigation/screenshot-manifest.json)。259项真实PostgreSQL、67项前端及lint/类型/构建通过。当前13张表指纹不变，未提交业务或密钥，保留工作台未发送文字与用户日期选择。截图为浏览器视口，不是真机/生产验收；1.19旧侧栏截图属于历史版本，其余未改页面证据继续保留。

### 1.21 M2-01 售后来源保存与阅读

2026-11-11，本机技术验证和用户审核均已完成。沿用 C 方向，参照[售后草稿效果图](assets/mobile-c/01-service-draft.png)的原件信息层级。采用[来源页](../../app/web/sources.js)和[真实页面入口](../../app/web/index.html#sources)。

| 页面编号 | 当前行为 | 证据 |
| --- | --- | --- |
| sources | 保存文字或单张照片、显示服务端上限、查看自己提交的来源 | [手机提交](qa/m2-01/sources-photo-390.jpg) |
| source | 查看原文或原图，显示已知来源信息，原图不可用时重试 | [手机阅读](qa/m2-01/source-photo-390.jpg) · [电脑对照](qa/m2-01/source-photo-1440.jpg) |

[浏览器核对与测试记录](qa/m2-01/README.md)使用独立测试库及虚构样例。

### 1.22 二级页返回入口

共用页头沿用 C 方向，将返回入口设为带图标和浅色描边的链接，保留 44px 点击区域和键盘焦点。使用[共用页头](../../app/web/app.js)及[样式](../../app/web/app.css)。

| 页面编号 | 页面 | 截图 |
| --- | --- | --- |
| m1-inbound | [入库登记](http://127.0.0.1:8002/#inbound) | [电脑 1754px](qa/header-back/inbound-1754.jpg) |
| m1-outbound | [普通出库](http://127.0.0.1:8002/#movement?kind=inventory_outbound) | [手机 390px](qa/header-back/outbound-390.jpg) |

正式浅色页头的共用返回链接在悬停、按下和键盘聚焦时使用深蓝文字与浅蓝底色，焦点保留独立描边。8002 已核对原返回目标。

[维修辅助悬停](qa/header-back/repair-hover-1417.jpg) · [手机入库焦点](qa/header-back/inbound-focus-390.jpg)

本机浏览器已核对两页的返回目标、点击区域、键盘焦点及横向边界。[验收记录](qa/header-back/README.md)

### 1.23 办理留货备注选填

| 页面编号 | 当前交互 | 证据 |
| --- | --- | --- |
| m1-reserve | 历史样板，V1.77 已移除留货依据类型选择。旧草稿可按原编号重新保存并预览。 | [手机 390px](qa/reservation-note/reserve-note-390.jpg) |

[浏览器核对与测试记录](qa/reservation-note/README.md)

### 1.24 库存任务对话、删除与月历

| 页面编号 | 当前交互 | 证据 |
| --- | --- | --- |
| task | 库存助手汇总缺项，回复后继续原任务，候选可直接选择 | [手机对话](qa/agent-conversation/agent-conversation-390.jpg) |
| home | 月历只计算已完成任务，日期内仍可查看和删除任务 | [电脑月历](qa/agent-conversation/agent-calendar-1440.jpg) |
| m1-pending | 库存草稿与任务分别提供删除入口 | [电脑待核对](qa/agent-conversation/pending-deletes-1440.jpg) |

[浏览器核对记录](qa/agent-conversation/README.md)

### 1.25 库存任务表单入口

| 页面编号 | 当前交互 | 截图 |
| --- | --- | --- |
| task | 单笔普通出库待补信息时，若已有原草稿且无候选或预览，只在对话区保留“使用库存表单”，直接打开原草稿。候选、预览与回执仍按需展示，多笔任务保留各自的表单入口。 | [电脑 1440px](qa/agent-conversation/single-outbound-task-1440.jpg) |

沿用 C 方向，已完成本机浏览器核对，待用户审核。[页面代码](../../app/web/agent-pages.js) · [核对记录](qa/agent-conversation/README.md)

### 1.26 库存任务对话等待提示

| 页面编号 | 当前交互 | 截图 |
| --- | --- | --- |
| task | 首次整理、发送补充和重新整理时，对话显示「库存助手正在整理」和三个依次淡入的圆点。收到结果或请求结束后收起提示。系统偏好减少动态效果时显示静止圆点。 | [手机 390px](qa/agent-conversation/agent-thinking-390.jpg) |

已完成本机浏览器核对，待用户审核。[页面代码](../../app/web/agent-pages.js) · [核对记录](qa/agent-conversation/README.md)

### 1.27 库存任务追问与候选

| 页面编号 | 当前交互 | 截图 |
| --- | --- | --- |
| task | 仅说「准备出库」时先追问普通出库或预留提货。缺少对象信息时直接补充文字。同名、模糊匹配及有明确筛选条件的预留单可通过候选核对。 | [手机 390px](qa/agent-conversation/outbound-clarification-390.jpg) |

已完成本机浏览器核对，待用户审核。[核对记录](qa/agent-conversation/README.md)

### 1.28 出库统一入口

| 页面编号 | 当前交互 | 截图 |
| --- | --- | --- |
| m1-outbound / m1-pickup | 电脑侧栏和手机库存页的「出库」入口提供普通出库与预留提货。提货页标题为「预留提货」，选定待提预留后继续原提货表单。 | [电脑出库](qa/outbound-entry/outbound-entry-1440.jpg) · [手机待提预留](qa/outbound-entry/pickup-search-390.jpg) · [电脑提货页标题](qa/outbound-entry/pickup-title-1440.jpg) |

「预留查询」继续提供独立查找、查看流水和按权限办理取消或提货。 已完成本机浏览器核对，待用户审核。[出库入口](http://127.0.0.1:8002/#movement?kind=inventory_outbound) · [核对记录](qa/outbound-entry/README.md)

### 1.29 M2-02 手工草稿核对

本机浏览器核对通过。沿用 C 方向的[售后草稿效果图](assets/mobile-c/01-service-draft.png)与共用表单样式。由[售后来源入口](../../app/web/index.html#sources)打开已保存的原件，再新建或打开草稿。实现见[来源及草稿页面](../../app/web/sources.js)。

| 页面编号 | 当前行为 | 截图 |
| --- | --- | --- |
| source | 原件及其草稿列表，可新建多条独立草稿 | [电脑 1440px](qa/m2-02/source-draft-list-1440.jpg) |
| service-draft | 手机纵向、电脑并排对照原件与字段，保存后可刷新恢复，版本冲突时保留输入 | [手机 390px](qa/m2-02/service-draft-text-390.jpg) · [电脑 1440px](qa/m2-02/service-draft-photo-1440.jpg) |

[本机核对记录](qa/m2-02/README.md)使用专用测试库和虚构样例。现行归档入口见 M2-03。

### 1.30 M2-03 手工归档与查询

沿用 C 方向的[查询效果图](assets/mobile-c/02-service-search.png)和[档案详情效果图](assets/mobile-c/03-service-detail.png)。从[售后档案](../../app/web/index.html#service-search)按手机号或地址查询。草稿归档时需选已有客户与服务地址，或明确新建，再人工确认。源码见[售后归档与查询](../../app/web/service-archive.js)。

| 页面编号 | 本机已验证行为 | 截图 |
| --- | --- | --- |
| service-draft | 核对关联、预览并确认，归档后显示正式编号 | [手机回执](qa/m2-03/archive-receipt-390.jpg) |
| source | 原件可追溯，列表显示归档状态 | [手机原件](qa/m2-03/source-archived-390.jpg) |
| service-search | 手机号或地址查询，同号多址由人员选择 | [电脑查询](qa/m2-03/service-search-1440.jpg) |
| service-detail | 显示所选地址的历史、处理方法和原件入口，未知维修日期明确标记 | [电脑历史](qa/m2-03/service-history-1440.jpg) |

[本机核对记录](qa/m2-03/README.md)使用专用测试库和虚构样例。

### 1.31 M2-05 工费台账

沿用 C 方向共用表单、候选选择、状态卡与二级页返回。登录后由工作台或电脑侧栏进入[工费台账](../../app/web/index.html#work-fees)。角色决定可见操作，结算状态来自服务端。实现见[工费页面](../../app/web/work-fees.js)。

| 页面编号 | 本机核对范围 | 截图 |
| --- | --- | --- |
| work-fees | 老板安排工作及补录旧单，按师傅、工作日期和状态查询，汇总待付、已扣及已付 | [电脑台账](qa/m2-05/work-fees-1440.jpg) |
| work-fee | 师傅填写本人实际工作，老板核对应付、登记结算和更正，历史保留核对依据 | [手机申报](qa/m2-05/work-fee-report-390.jpg) · [手机结算明细](qa/m2-05/work-fee-settled-390.jpg) |
| technicians | 从工费台账进入，负责人创建维修师傅账号、启用和停用，安排列表随账号状态更新 | [手机](qa/m2-05/technician-accounts-390.jpg) · [电脑](qa/m2-05/technician-accounts-1440.jpg) |

[本机核对记录](qa/m2-05/README.md)使用专用测试库与虚构样例。

### 1.32 正式版前端细修（2026-11-13）

以正式版为基线，沿用墨青页头、任务输入卡、分组侧栏和各业务页布局。工作台保持原月历及任务入口，电脑端任务进度的按钮两列排列；今天、选中日期和键盘焦点各有视觉反馈。库存强调可售，工费强调待付。保留中文系统字体，细调标题行高、字段字重、记录间距和数字排版。

| 页面编号 | 入口与状态 | 正式入口本机样例截图 |
| --- | --- | --- |
| home | [工作台](http://127.0.0.1:8000/#home)，已核对月份切换、回到今天和工费入口 | [电脑工作台](qa/ui-refresh/official-home-1440.png) · [电脑月历](qa/ui-refresh/official-calendar-1440.png) · [手机月历](qa/ui-refresh/official-calendar-390.png) |
| inventory | [库存](http://127.0.0.1:8000/#inventory)，已查询并核对可售显示 | [电脑结果](qa/ui-refresh/official-inventory-1440.png) |
| work-fees | [工费台账](http://127.0.0.1:8000/#work-fees)，已核对样例待付金额 | [电脑工费](qa/ui-refresh/official-fees-1440.png) |
| service-draft | 售后来源进入草稿，已核对原文与表单布局 | [手机草稿](qa/ui-refresh/official-service-draft-390.png) |

其余页面沿用既有编号和路由。正式入口登录后 26 个页面状态已做三种宽度的布局检查。2026-11-13 用户审核通过。演示版 `shell-stock-sidebar` 复用正式版三个分区。参见[正式入口与历史演示核对](qa/ui-refresh/README.md)。

### 1.33 M2-02 从原件生成草稿

由[售后来源](../../app/web/index.html#sources)打开原件。沿用 C 方向与[售后草稿效果图](assets/mobile-c/01-service-draft.png)的对照布局。

| 页面编号 | 本机核对行为 | 截图 |
| --- | --- | --- |
| source | 文字提取或照片识别，显示草稿条数，可打开各条或手工新建 | [电脑照片分条](qa/m2-02/source-photo-extracted-1440.jpg) · [手机手工回退](qa/m2-02/source-extraction-fallback-390.jpg) |
| service-draft | 对照原件，OCR 字段默认待核对，保留维修日期精度 | [电脑照片核对](qa/m2-02/service-draft-ocr-1440.jpg) |

已用虚构样例在专用测试库和 Edge 视口核对。门店实物与手写质量待验证。[本机核对记录](qa/m2-02/README.md)

### 1.34 M2-04 补充维修结果

由[售后档案](../../app/web/index.html#service-search)查到客户和服务地址，在选中的历史记录下展开「补充处理结果」。沿用 C 方向的[档案详情效果图](assets/mobile-c/03-service-detail.png)和现有预览确认样式。

| 页面编号 | 本机核对行为 | 截图 |
| --- | --- | --- |
| service-detail | 查看归档时结果及最新补充；选择本人保存的新来源，核对后确认。档案版本变更时读取最新结果并保留输入 | [手机预览](qa/m2-04/service-supplement-preview-390.jpg) · [电脑冲突提示](qa/m2-04/service-supplement-conflict-1440.jpg) |

已用独立测试库和 Edge 双会话核对。门店资料与实体设备待验证。[本机核对记录](qa/m2-04/README.md)

### 1.35 M2-04 档案修订与售后助手

沿用 C 方向的档案详情、共用候选表单、确认和回执布局。

| 页面编号 | 本机核对行为 | 截图 |
| --- | --- | --- |
| home、service-agent | 工作台进入[售后助手](../../app/web/index.html#service-agent)，在「我的售后任务」找回已保存任务 | [手机入口](qa/m2-04/service-agent-home-390.jpg) |
| service-task | 核对同号不同地址的候选，按具体档案预览，刷新后恢复待确认内容与回执 | [手机恢复预览](qa/m2-04/service-task-restored-390.jpg) |
| service-detail | 更正维修字段，负责人确认作废；原件和更正记录保留 | [电脑更正与作废](qa/m2-04/service-void-and-revision-1440.jpg) |

[本机核对记录](qa/m2-04/README.md)使用虚构原件与专用测试库。

### 1.36 我的来源删除

| 页面编号 | 本机核对行为 | 截图 |
| --- | --- | --- |
| sources | 在[我的来源](../../app/web/index.html#sources)逐条删除可移除的来源，取消确认保留该条。被引用的来源显示须保留。刷新列表保留提交区的当前输入 | [手机来源列表](qa/m2-01/sources-delete-390.jpg) |

[删除验证记录](qa/m2-01/README.md)使用虚构原件与专用测试库。

### 1.37 工作台统一任务入口

沿用 C 方向的任务卡片。桌面右列、手机输入卡片下方显示待办。

| 页面编号 | 本机核对行为 | 截图 |
| --- | --- | --- |
| home | 模式切换分别保留输入。示例和提交按钮跟随当前模式，库存模式显示 DeepSeek 状态 | [手机售后模式](qa/workbench-task-modes/workbench-service-390.jpg) · [电脑库存模式和待办](qa/workbench-task-modes/workbench-all-1440.jpg) |
| home | 我的任务使用同一月历，可按创建日期和业务类型查询 | [电脑历史筛选](qa/workbench-task-modes/workbench-history-1440.jpg) |

[本机核对记录](qa/workbench-task-modes/README.md)使用虚构样例与专用测试库。

### 1.38 工作台入口精简

| 页面编号 | 本机核对行为 | 截图 |
| --- | --- | --- |
| home | 从「新建任务 → 售后」创建售后任务，从「待我处理」或「我的任务」继续。首页移除重复的售后助手快捷卡 | [手机售后模式](qa/workbench-task-modes/workbench-simplified-service-390.jpg) |
| home | DeepSeek 状态移到新建任务标题旁，仅库存模式显示。完整型号和配置在 DeepSeek 设置中查阅 | [电脑库存模式](qa/workbench-task-modes/workbench-simplified-inventory-1440.jpg) |

[工作台核对记录](qa/workbench-task-modes/README.md)

### 1.39 售后来源授权核对

| 页面编号 | 本机核对行为 | 截图 |
| --- | --- | --- |
| sources | [售后来源](../../app/web/index.html#sources)显示「我的来源」和「授权给我」。已获授权的原件可打开 | [原布局对照](qa/m2-01/sources-delete-390.jpg) |
| source | 打开原件后，提交者从「授权核对」确认范围、指定账号或撤销授权。接收人可打开原件和草稿 | 本轮会话的授权成功截图 |
| service-detail | 当前获授权的账号可由档案详情打开对应原件 | [档案原布局对照](qa/m2-03/service-history-1440.jpg) |

沿用 C 方向的表单和列表。独立浏览器测试使用虚构样例，已核对授权与撤销。[核对记录](qa/m2-03/README.md#跨人来源核对)

### 1.40 售后档案表格

| 页面编号 | 本机核对行为 | 截图 |
| --- | --- | --- |
| service-search | [售后档案](../../app/web/index.html#service-search)按手机号或地址查询，电脑分栏展示客户、地址和手机号，窄屏将每条结果排成卡片。返回时恢复查询及结果页 | [电脑查询表格](qa/m2-03/archive-search-table-1440.jpg) |
| service-detail | 所选服务地址的维修记录按原有时间顺序展示。点击「查看详情」展开处理结果、原件、补充和更正入口。部分日期和未知日期明确标记 | [电脑维修记录](qa/m2-03/archive-history-table-1440.jpg) · [手机维修卡片](qa/m2-03/archive-history-card-390.jpg) |

沿用 C 方向的颜色和控件，本机验证使用虚构档案。[本轮核对记录](qa/m2-03/README.md#售后档案表格)

### 1.41 M3-01 维修资料

| 页面编号 | 核对行为 | 证据 |
| --- | --- | --- |
| knowledge | 工作台或「资料与设置」进入维修资料。授权账号导入扫描件，按编号、版次、型号查看。翻页在原处换图，「打开这一页原图」在当前页预览，可查看原始大小。师傅核对后由负责人确认发布或停用 | [电脑布局参考](qa/m3-01/manual-review-1440.jpg) · [原地翻页实测](qa/m3-01/README.md#原地翻页) · [同页预览实测](qa/m3-03/README.md#同页原图预览) |

沿用 C 方向的原件对照、状态和确认表单。[独立测试记录](qa/m3-01/README.md)

### 1.42 M3-02 说明书原页检索

| 页面编号 | 入口与核对行为 | 证据 | 状态 |
| --- | --- | --- | --- |
| knowledge | 「资料与设置 → 维修资料 → 查说明书原页」先选择完整型号，再输入故障码或关键词。结果展示资料、版次和印刷页码；授权师傅可在已发布的原页登记检索词 | [电脑搜索结果](qa/m3-02/lookup-desktop.jpg) · [核对与部署记录](qa/m3-02/README.md) | 已部署到本机 8002，GB1S 第 19～21 页已登记 |

### 1.43 M3-02 批量识别与核对

| 页面编号 | 入口与行为 | 证据 | 状态 |
| --- | --- | --- | --- |
| knowledge | 打开已发布资料，展开「批量识别检索词」。选择印刷页码范围，对照原页修正识别草稿并确认选中页。失败或需重点核对的页可单独重试 | [电脑核对截图](qa/m3-02/batch-review-desktop.jpg) · [真实 OCR 与浏览器核对](qa/m3-02/README.md#批量识别与核对) | 已部署到本机 8002 |

### 1.44 M3-03 维修辅助与反馈

| 页面编号 | 入口与行为 | 证据 | 状态 |
| --- | --- | --- | --- |
| repair-assistant | 「日常工作 → 维修辅助」。选型号并输入故障码或现象。仅输入故障码时，首屏展示故障说明和可对应核对的厂家处理建议，两项都可打开引用页。资料缺少处理建议时直接提示缺口。答复标明说明书原文或 AI 整理；可就地展开说明书、补充现场观察或继续提问。改型号或起始问题会清除本次问答。没有现场检查结果且现象精确匹配已核对表格时，显示可能原因。点击引用在问答页预览原图，关闭后保留填写内容和答复。老板可在查询区下方展开「查看评测反馈」，按答复时间查看评价、原因、对应答复和原页。 | [老板回看反馈](qa/m3-03/repair-feedback-review-390.jpg) · [手机首查结果](qa/m3-03/repair-first-query-390.jpg) · [追问入口历史样例](qa/m3-03/repair-followup-390.jpg) · [早期电脑问答样例](qa/m3-03/repair-answer-desktop.jpg) · [手机原图预览样例](qa/m3-03/manual-preview-390.jpg) · [同页预览实测](qa/m3-03/README.md#同页原图预览) | 已部署本机 8002 审核版，待专业审核 |

### 1.45 工作台背景与老板资料核对

| 页面编号 | 入口与行为 | 证据 | 状态 |
| --- | --- | --- | --- |
| home / 共用顶栏 | 背景可选青灰 `#F7F9F8`、雾蓝 `#EEF4FA`、浅松绿 `#EEF5EF`、暖砂 `#F7F2E8`、淡藤紫 `#F2EFF7`。即时应用，当前浏览器保留选择 | [手机雾蓝](qa/m4-01/workspace-tone-390.jpg) · [电脑暖砂](qa/m4-01/workspace-tone-1440.jpg) | 8002 已更新，320、390 和 1440 px 浏览器核对通过 |
| knowledge | 老板可核对说明书、逐页登记检索词及确认批量 OCR 草稿，发布与停用各需确认 | [浏览器与接口核对](qa/m4-01/README.md) | 隔离测试通过，待真实资料专业验收 |

## 2. HTML样板

| 编号 | 入口 | 实际范围 |
| --- | --- | --- |
| HTML-HOME | [index.html](../../prototypes/ui-sample/index.html) | 完整工作台；任务预览、照片上传/移除、候选检索、库房筛选等局部演示 |
| HTML-CORE | [核心前端入口](../../prototypes/frontend/index.html) | 工作台、待核对及七个业务完整视图；手机与电脑布局，样例交互，无后端 |
| HTML-KIT | [ui-kit.html](../../prototypes/ui-sample/ui-kit.html) | 视觉组件目录；颜色、按钮、字段、状态、列表、库存数字与图标 |

共用源码：[tokens.css](../../app/web/tokens.css) / [ui.css](../../prototypes/ui-sample/ui.css) / [app.js](../../prototypes/ui-sample/app.js)。[样板说明](../../prototypes/ui-sample/README.md)提供交互范围。

历史局部演示位于ui-sample/app.js：草稿核对只有提示及手机号字段；历史查询有候选和简化详情；维修辅助只有条件输入与资料缺口；库存只展示筛选及数量；提货只有影响预览。它们保留原演示范围；完整页面现位于[prototypes/frontend](../../prototypes/frontend/README.md)，同样不执行正式写入。新页面分别由workbench.js、service.js和inventory.js组织，共用frontend.css、shared.js、rules.js及app.js。

在项目根目录启动：

```sh
python -m http.server 8765 --bind 127.0.0.1
```

访问`http://127.0.0.1:8765/docs/design/design-resources.html`；核心前端位于`/prototypes/frontend/`，原工作台位于`/prototypes/ui-sample/`。本可视化目录支持直接打开HTML浏览静态资源，完整链接访问建议使用HTTP。

## 3. 设计资源

### 3.1 产品/样板截图

以下为浏览器渲染的前端样板截图，不是已上线产品截图。链接均相对于本文；原文件位于`docs/design/qa/ui-sample-c/`。

| 编号 | 截图 | 用途 | 像素尺寸 |
| --- | --- | --- | --- |
| SHOT-HOME-390 | [工作台 · 390px](qa/ui-sample-c/homepage-390-final.png) | 首页最终样板 | 390×844 |
| SHOT-HOME-320 | [工作台 · 320px](qa/ui-sample-c/homepage-320.png) | 窄屏验证 | 320×844 |
| SHOT-HOME-DESKTOP | [工作台 · 电脑预览](qa/ui-sample-c/homepage-desktop.png) | 电脑中的手机样板，非桌面业务布局 | 1440×1000 |
| SHOT-HOME-FILE | [工作台 · 直接打开](qa/ui-sample-c/homepage-file-direct.png) | file方式加载验证 | 390×844 |
| SHOT-KIT-DESKTOP | [视觉组件 · 电脑](qa/ui-sample-c/ui-kit-desktop.png) | 组件页首屏，非整页长截图 | 1440×1000 |
| SHOT-KIT-390 | [视觉组件 · 手机](qa/ui-sample-c/ui-kit-390.png) | 组件页手机首屏 | 390×844 |
| SHOT-TASK | [任务内容预览](qa/ui-sample-c/task-preview-390.png) | 输入后的演示草稿弹层 | 390×844 |
| SHOT-INVENTORY | [库存筛选演示](qa/ui-sample-c/inventory-390.png) | 3号库筛选弹层，非完整库存页 | 390×844 |

### 3.2 视觉比对与历史

| 编号 | 图 | 用途 |
| --- | --- | --- |
| COMPARE-FINAL | [C源图与最终样板](qa/ui-sample-c/qa-reference-and-final.png) | 当前核对证据 |
| COMPARE-HEADER | [顶部与任务区](qa/ui-sample-c/qa-header-detail.png) | 当前局部核对证据 |
| COMPARE-LIST | [待核对与记录行](qa/ui-sample-c/qa-list-detail.png) | 当前局部核对证据 |
| COMPARE-INITIAL | [C源图与初版样板](qa/ui-sample-c/qa-reference-and-initial.png) | 历史：有遮挡和视口差异，不作为最新依据 |

[原工作台核对记录](qa/ui-sample-c/README.md)仅覆盖工作台和组件样板核对，不代表其他七个完整页已验收。COMPARE-INITIAL仅作历史修正记录，不作为当前布局基准。

### 3.3 SVG图标库

新核心页面通过HTTP直接引用该源，不新增内联副本。ICONS-01规范源：[icons.svg](../../app/web/assets/icons.svg)。现有两个HTML为兼容file方式内联同一组symbol；变更图标时同步源和内联副本。可视化目录展示同一组18枚图标。

| symbol id | 用途 |
| --- | --- |
| home | 工作台 |
| clipboard | 整理售后/粘贴 |
| history | 查上次记录 |
| wrench | 维修辅助/售后导航 |
| box | 库存/提货 |
| file | 档案/草稿 |
| photo | 上传照片 |
| settings | 资料与设置 |
| chevron | 进入下一层 |
| arrow | 前进/提交方向 |
| close | 关闭 |
| check | 完成/确认 |
| warning | 注意/待核对 |
| search | 搜索 |
| phone | 手机号 |
| pin | 服务地址 |
| back | 返回 |
| plus | 添加 |

HTTP引用（路径按消费页面调整）：

```html
<svg class="icon" aria-hidden="true">
  <use href="../../app/web/assets/icons.svg#box"></use>
</svg>
```

使用既有.icon类提供fill:none、currentColor和描边。图标按钮另有可访问名称；旁边有文字的图标可用aria-hidden。直接打开本地文件时，像现有样板一样内联相同symbol并引用`href="#box"`，避免file跨文件引用限制。

### 3.4 纹理与表面

- TEX-INK：[ink-grain.png](../../app/web/assets/ink-grain.png)是独立生成的深墨青细颗粒位图，使用tokens.css中的`.material-ink`，目前以628×628px重复铺设。
- SURFACE-PAPER：`.material-paper`为白色表面和轻边界的CSS组合，没有独立的白色纹理图片。
- [素材说明及实际纹理提示词](../../prototypes/ui-sample/assets/README.md)提供来源。纹理不保证数学意义上的无缝，需核对实际铺设效果。
- 当前没有厂家官方Logo、真实产品照片或额外字体文件，现有通用素材不代表厂家官方品牌资产。

## 4. 设计规范

### 4.1 必须遵循的规则

**依据与冲突**：用户最新明确要求优先。业务和字段依PRD；C方向及本文约束视觉与层级；tokens.css和ui.css作为当前组件实现基准。冲突时指出具体差异，按授权范围解决并同步文档，不默默采用生图误字或旧截图。

**页面骨架**：手机优先，一级导航为工作台/待核对/售后/库存。二级办理页使用返回及本页操作区，不叠加一级底栏。长地址和型号可换行，固定底栏及安全区不得挡住最后一条记录。

**组件与素材**：优先复用现有CSS变量、组件、SVG symbol和纹理。本次保持C方向，不另建图标风格；不用emoji替代业务图标，不把整张截图当作可操作HTML。新增图标遵循既有画布与描边，素材变更同步索引。

**业务状态**：草稿、待核对、已归档、已登记分别表达；未知日期/型号不编造，未建账不显示为零库存。多地址候选由人选择；维修建议注明机型、检查前提和对应引用，不当作实际处理结果。

**库存与确认**：可售=在库−预留。预留提货同时减少在库与对应预留，不重复减少可售。进货仅统计建账后有效入库，排除期初与盘点调整。正式写入须人工确认，并由后端保障权限、事务和幂等。

**可访问性**：操作有文字或可访问名称，状态同时配合文字与颜色，字段保留固定标签。新页面点击目标至少44px，键盘焦点可见，弹层可用键盘关闭；检查窄屏、长内容、对比度及遮挡。

**演示范围**：概念图、HTML演示和生产能力分别标明。现有图片均为示例数据，手册是虚构示例；样板无AI或后端接入。截图中的2026-10-26是样例日期，不能称为实时业务数据。

**更新与验收**：新增或修改页面时，同步两版的同一页面编号、状态、文件链接和截图。新版本命名清晰，保留并标明历史证据。在同一视口/状态下比对效果图与HTML，记录实际验证结果和未覆盖项。

### 4.2 CSS变量（当前代码快照）

以下取值来自tokens.css。变量改动时同步两版目录，组件细节仍以ui.css为准。

| 变量 | 值 |
| --- | --- |
| `--ink` | `#17313b` |
| `--primary` | `#0f766e` |
| `--primary-hover` | `#0b635d` |
| `--primary-soft` | `#e7f3f1` |
| `--page` | `#f7f9f8` |
| `--surface` | `#ffffff` |
| `--text` | `#17313b` |
| `--muted` | `#52646f` |
| `--line` | `#e2e9e9` |
| `--warning` | `#92400e` |
| `--warning-soft` | `#fff5e7` |
| `--success` | `#166534` |
| `--success-soft` | `#edf6ef` |
| `--danger` | `#b91c1c` |
| `--danger-soft` | `#fff1f1` |
| `--focus` | `#a96812` |
| `--radius-control` | `6px` |
| `--radius-surface` | `8px` |
| `--shadow-panel` | `0 12px 36px rgb(23 49 59 / 12%)` |
| `--space-1` | `4px` |
| `--space-2` | `8px` |
| `--space-3` | `12px` |
| `--space-4` | `16px` |
| `--space-5` | `20px` |
| `--space-6` | `24px` |
| `--font-ui` | `"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif` |

信息提示色建议为`#1D4ED8`，当前tokens.css没有对应变量；使用时按任务补充命名并同步，不假装已有该token。原简报初步计算白字/主色约5.47:1、正文/白底约13.65:1、次要文字/白底约6.16:1；这些不是本轮组件实测，最终仍按实际背景核对。

### 4.3 排版与组件参数（原样板基准）

| 项目 | 当前基准 |
| --- | --- |
| 字体 | Microsoft YaHei / PingFang SC / Noto Sans CJK SC / sans-serif |
| 标题 | 工作台标题22px；任务标题23px；模块18px；子标题16px |
| 正文 | 正文14px；快捷入口16px；记录标题15px；辅助13px；helper12px；导航11px |
| 字段 | 输入文字16px；普通字段与主要按钮最小高度44px |
| 布局 | 逻辑基准390×844；原ui-sample手机容器最大430px；核心前端在760px起提供侧栏、1100px起工作台分栏 |
| 间距 | token为4/8/12/16/20/24px；具体布局以现有ui.css为准 |
| 圆角 | 控件6px；表面8px；快捷入口4px；弹层12px，按组件区分 |
| 图标 | 24×24 viewBox；描边1.8；圆端点/连接；currentColor；常规22px、主入口32px |
| 纹理 | ink-grain.png按628×628px重复铺设；使用.material-ink |

现有实现有两点需明确：ui.css仍有部分硬编码，不是完全由token驱动；原ui-sample照片移除按钮最小高度36px，与新页面至少44px的规范存在差距，修改该控件时应处理。本次资源整理不改写样板组件。

### 4.4 新页面交付核对

- [ ] 明确页面编号、采用的效果图及完整HTML/局部演示/待实现状态。
- [ ] 复用既有颜色、组件、SVG和纹理，业务语义符合PRD。
- [ ] 核对长地址/型号、未知字段、多候选、异常状态及人工确认。
- [ ] 检查窄屏溢出、底栏遮挡、文字可读性、键盘焦点和图片加载。
- [ ] 使用同一视口和状态比较效果图与实际HTML，记录真实结果。
- [ ] 同步Markdown、HTML、截图和核对记录，保留历史版本并标清状态。
- [ ] 不把概念图、样板或历史截图称为尚未实现的生产能力。

<a id="interaction"></a>
### 4.5 页面布局与交互

界面简称“门店助手”。先让接单人员和师傅看清对象、问题、数量与状态，再看说明和依据；进出货时突出库房、准确型号及本次变化。少量主色、分组文字与细分隔线建立层级，不要求所有区域都做卡片。

- 自然语言和结构化入口并存，查到后可接着办理；进入业务页时保留已提供的信息，缺项就近补全，不反复抄写。
- 使用“查上次记录、留货、提货、查看原件”等业务词；不展示Token、向量、工具函数名或模型思考过程，不擅自增加语音、自动读群、派工或支付。
- 手机使用工作台/待核对/售后/库存四项导航；维修从工作台或详情进入，统计/预留/流水从库存进入，管理功能走资料与设置。二级页只保留返回和本页操作区，返回保留已保存的草稿与筛选。
- 手机原件用独立阅读层，显示来源及已知定位；关闭后回到原记录。只承诺查看保存的群原文或照片，不承诺跳回未接入的微信群。
- 主色强调可执行操作；取消、返回、查看更多降低权重。预留本身不是异常，三项数量用标签与顺序区分，不自动把预留涂成警报色。

| 页面 | 必须保留的内容顺序与交互 |
| --- | --- |
| home | 任务输入 → 2×2高频入口 → 待核对摘要 → 最近任务；不放宣传大图或无关经营KPI |
| pending | 全部/售后/库存筛选，只列有权处理的草稿；对象、缺失项、保存时间和继续核对，不在列表堆完整表单 |
| service-draft | 来源原文/照片 → 待核对项 → 人工关联 → 可编辑字段 → 稍后/确认；最低条件不足时说明缺什么，未知日期不替代为今天 |
| service-search | 手机号/地址检索；有歧义才列完整可区分的地址候选，由人选择；保留查询条件及归档范围说明 |
| service-detail | 客户/地址/型号 → 历史时间线 → 本次问题/处理/配件/结果 → 对应来源/修订；未知日期单独标记，补充结果进入草稿 |
| repair-assistant | 准确机型与故障条件 → 依据/缺口 → 故障说明、检查前提、条件化建议 → 相邻引用 → 反馈与补充；改条件后重新查询 |
| inventory | 库房/型号筛选 → 分项在库/预留/可售 → 流水与预留入口 → 已建账合计 → 统计入口与数据截至时间；未建账单独说明 |
| reserved-pickup | 选客户和具体预留 → 原单库房/型号/剩余 → 数量/发生日期/备注 → 当前与预计数量 → 明确确认及实际回执；不能静默换库或换型号 |
| inbound-statistics | 日期/库房/型号 → 合计和覆盖范围 → 日期/库房/型号分组 → 原入库单；先满足数字和明细，不强制图表 |

#### 电脑工作台

把手机的纵向内容合理分栏，保留同一套任务和入口。

```text
┌───────────┬──────────────────────────┬───────────────────┐
│ 门店助手  │ 当前门店 / 工作台        │ 登录人员 / 设置   │
├───────────┼──────────────────────────┼───────────────────┤
│ 工作台    │ 任务输入                 │ 待核对摘要        │
│ 待核对    │ [描述要处理的事……]      │ 对象 / 缺失项     │
│ 售后档案  │ [文字/照片]      [开始]  │ [继续核对]        │
│ 库存      ├──────────────────────────┤                   │
│           │ 整理售后 / 查历史        │                   │
│           │ 维修辅助 / 查库存        │                   │
│           ├──────────────────────────┤                   │
│ 资料与设置│ 最近任务与业务回执       │                   │
└───────────┴──────────────────────────┴───────────────────┘
```

右侧只放与工作有关的待核对信息，不变成多组经营 KPI。屏幕变窄时右侧内容下移，不挤压正文。

#### 电脑来源对照

```text
┌───────────┬──────────────────────────────────────────────┐
│ 一级导航  │ 售后草稿核对 / 当前条目 / 返回              │
├───────────┼──────────────────────┬───────────────────────┤
│           │ 原始资料             │ 待核对字段            │
│           │ 图片/原文阅读        │ 客户关联              │
│           │ 已知来源信息         │ 电话、地址、问题      │
│           │ 放大/翻页            │ 日期、型号、处理结果  │
│           │                      │ 缺失/冲突提示         │
│           │                      │ [稍后核对][确认归档]  │
└───────────┴──────────────────────┴───────────────────────┘
```

同样的对照原则可用于维修回答：一侧是回答和检查条件，另一侧是当前引用的文档页。首版不要求拖拽分栏或复杂窗口系统。

#### 资料与设置及关键状态

资料与设置按权限组织手册资料、库房/型号、账号权限、期初建账/库存更正四组；手册显示机型、版本和审核/发布状态，建账同屏核对时点、实物与既有留货，更正先定位原单再核对原因与影响。具体业务与权限仍以PRD为准，当前未实现的管理页按开发计划建设。

| 状态 | 页面怎么表达 | 用户下一步 |
| --- | --- | --- |
| 首次使用、尚无资料 | 说明当前可用范围，展示直接入口 | 提交资料、建账或发起已有范围的查询 |
| 无匹配 | 保留查询条件，说明当前归档范围内未找到 | 修改条件或明确新建草稿 |
| 多候选 | 显示可区分的客户/地址/机型信息 | 选择正确对象 |
| 缺字段/识别不清 | 原件和对应字段附近明确标记 | 修正、补充或稍后核对 |
| 未建账 | 显示“未建账”，不显示零库存 | 由有权限人员确认起点 |
| 资料未覆盖 | 在回答前部说明机型或依据缺口 | 补准确型号、资料或询问师傅 |
| 正在处理 | 显示当前阶段，如“正在识别资料” | 可返回任务列表后继续，避免重复发起 |
| 提交结果待核验 | 明确“结果正在核验”，保留任务入口 | 等待核验或返回继续查看 |
| 库存变化/版本冲突 | 展示最新对象与数量，说明原预览需重核 | 核对新草稿后重新确认 |
| 成功 | 展示业务编号、实际结果和登记时间 | 看记录、回列表或继续下一条 |
| 失败/无权限 | 明确失败原因或所需职责，不伪装成空列表 | 修正、重试或交相应人员处理 |

### 4.6 文档维护来源

本文件是设计规范与资源索引的维护源，HTML版提供可视化查阅，二者的页面编号、状态、入口、截图和执行要求保持一致。2026-10-29将早期界面简报及重复图册并入本入口，保留原图、提示词与核对证据。业务规则维护在PRD，不在设计文件另立口径。

## 5. 已交付样板与核对证据

2026-10-28交付核心前端的工作台、待核对及七个业务视图，支持手机与电脑布局，全部使用本地示例。原件照片未单独提供，采用标注的示例原文；尚未接入真实资料、登录、后台管理或业务服务，不标为产品已验收。

- [核心前端核对记录](qa/frontend-c/README.md) / [概念图与实现并排](qa/frontend-c/comparison.html) / 电脑工作台（过程截图已精简） / 电脑对照布局（过程截图已精简）。
- [原工作台与组件样板核对记录](qa/ui-sample-c/README.md)，仅适用于对应历史版本。
共用工作台（home 等正式页面）：账户与显示内显示已安装版本，老板可检查更新，有新版时菜单标题提示。已检查脚本语法，桌面和手机视觉待验。

### task · 库存任务识别事项核对

原话和补充下方展示已识别事项、数量及各项状态，漏项可单独新建任务。本机界面测试通过，待门店试用。[虚构漏项样例截图](qa/agent-conversation/recognized-items.png)

### work-fees · 负责人账号管理入口

管理师傅账号位于工费查询标题右侧，安排工作独立成区。Edge 已核对入口跳转和无横向溢出。[手机](qa/m2-05/fee-query-heading-390.jpg) · [电脑](qa/m2-05/fee-query-heading-1440.jpg)

### reservations 等桌面页面 · 业务导航滚动条

蓝灰滑块搭配透明轨道，与菜单留出间距。Edge 已核对配色和滚动到底。[电脑截图](qa/ui-refresh/sidebar-scroll-1440.jpg)

### M8 · 库存中心与进货分析

沿用 C 方向。已用隔离库样例在 Edge 核对 1440、1024、390、320 像素宽度，页面无横向溢出。已验证流水进入原单更正并返回、盘点差异预览及确认。门店实机待验收。

- m8-inventory [当前库存](http://127.0.0.1:8002/#inventory) · [电脑](qa/m8/inventory-1440.jpg) · [手机](qa/m8/inventory-390.jpg)
- m8-ledger [库存流水](http://127.0.0.1:8002/#ledger) · [电脑](qa/m8/ledger-1440.jpg) · [手机](qa/m8/ledger-390.jpg)
- m8-count [库存盘点](http://127.0.0.1:8002/#count) · [电脑](qa/m8/count-1440.jpg) · [手机](qa/m8/count-390.jpg)
- m8-reconciliation [账面核对](http://127.0.0.1:8002/#reconciliation) · [电脑](qa/m8/reconciliation-1440.jpg) · [手机](qa/m8/reconciliation-390.jpg)
- m8-report [进货分析](http://127.0.0.1:8002/#business-report?view=stock) · [电脑](qa/m8/report-1440.jpg) · [手机](qa/m8/report-390.jpg)

### m8-hold-labels · 客户留货入口

新增留货始终供已建档客户使用。有余量时突出待提货台数，有历史且无余量时显示留货记录，仅直接出库不显示记录入口。Edge 隔离样例已核对四种客户、待提跳转和 320、390、1024、1440 像素宽度，门店待验收。

[客户管理](http://127.0.0.1:8002/#service-search) · [留货管理](http://127.0.0.1:8002/#reservations) · [电脑](qa/hold-labels/list-1440.jpg) · [手机](qa/hold-labels/list-390.jpg)

### m8-hold-ledger · 留货记录操作区

查看流水使用浅蓝图标按钮，办理提货保留主色。隔离样例已通过 Edge 四种宽度检查和待提、已结束记录的关联跳转检查。

[留货管理](http://127.0.0.1:8002/#reservations) · [电脑](qa/hold-ledger/card-1440.jpg) · [手机](qa/hold-ledger/card-390.jpg)

### m8-hold-date · 留货记录日期与备注

卡片显示原留货发生日，期初单显示期初留货，隐藏编号和默认口头说明。隔离样例已核对待提、已结束、备注与流水跳转，门店待验收。

[留货管理](http://127.0.0.1:8002/#reservations) · [电脑](qa/hold-date/card-1440.jpg) · [手机](qa/hold-date/card-390.jpg)

### M9 客户要货与配件销售

老板从「库存管理 → 客户要货」直接开单，或从客户管理点「新增留货」带入客户。两条路径的桌面菜单高亮已在 Edge 核对。库存商品用浅蓝分区，临时配件用浅绿分区，电脑端右侧汇总报价，手机端纵向排列。隔离数据库与 Edge 已验证混合开单、直接销售配件、历史单价带入、提货自动记应收及客户详情，检查了 320、390、1024、1440 像素宽度。截图均为虚构样例。门店实机待验收。

- m9-create [客户要货](http://127.0.0.1:8002/#sales) · [电脑](qa/m9/create-1440.jpg) · [手机](qa/m9/create-390.jpg)
- m9-order [要货单详情（由留货记录进入）](http://127.0.0.1:8002/#reservations) · [电脑](qa/m9/order-1440.jpg) · [手机](qa/m9/order-390.jpg)
- m9-holds [留货管理](http://127.0.0.1:8002/#reservations) · [电脑](qa/m9/holds-1440.jpg) · [手机](qa/m9/holds-390.jpg)
- m9-customer [客户管理](http://127.0.0.1:8002/#service-search) · [电脑](qa/m9/customer-1440.jpg) · [手机](qa/m9/customer-390.jpg)
- m9-report [经营报表](http://127.0.0.1:8002/#business-report) · [电脑](qa/m9/report-1440.jpg) · [手机](qa/m9/report-390.jpg)

- m9-checkout [提货并记账](http://127.0.0.1:8002/#reservations) · [电脑](qa/m9/checkout-1440.jpg) · [手机](qa/m9/checkout-390.jpg)

老板确认提货或直接出库时，显示本次货款、可用余额抵扣、实收和累计欠款。留货不产生应收。隔离样例已在 Edge 验证部分收款、全部收清及单品提货。已部署本机 8002，门店实机待验。

留货可登记本单预收款。提货先抵本单，取消时对超出剩余货款的部分选择实际退款或转入余额。隔离样例已用 Edge 在 320、390、1024、1440 像素宽度核对，门店实机待验。

- m9-deposit [留货预收](http://127.0.0.1:8002/#sales) · [电脑](qa/m9/deposit-1440.jpg) · [手机](qa/m9/deposit-390.jpg)
- m9-deduct [本单抵扣](http://127.0.0.1:8002/#reservations) · [电脑](qa/m9/deduct-1440.jpg) · [手机](qa/m9/deduct-390.jpg)
- m9-cancel [取消与退款](http://127.0.0.1:8002/#reservations) · [电脑](qa/m9/cancel-1440.jpg) · [手机](qa/m9/cancel-390.jpg)
