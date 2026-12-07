# 指标治理台账（前端一期）

开发实施团队内部使用的**可追溯台账工具**。按《指标治理系统前端技术选型建议方案 v1.1（简洁实用版）》落地，
由 MVP 交互原型 v0.4 迁移而来：9 个业务视图、47 个功能点核对项、业务规则原样复用。

> **数据已接入 PostgreSQL**：基线读取 `governance_catalog`，台账状态保存到 `frontend_state`。
> 项目自带轻量 API 服务，连接配置由 `DATABASE_URL` 提供。

## 跑起来

首次安装依赖、迁移数据库并建立管理员。已有 PostgreSQL 从最近一次已应用的迁移继续执行。

```bash
npm install
python3 -m pip install -r backend/requirements.txt
source ~/.config/metric-governance/database.env
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/migrations/007_local_password_auth.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/migrations/008_stage_tasks.sql
python3 backend/bootstrap_admin.py
npm run build
```

迁移 007、008、009、010、011、012、013 和 014 依赖 006。首次从备份恢复时，按[部署说明](docs/production-auth-and-rbac.md)依次应用所需迁移。数据库 owner 用于迁移和首位管理员初始化。API 使用独立数据库账号，连接配置在 `~/.config/metric-governance/app.env`。

本机运行时在两个终端分别执行以下命令，打开 `http://127.0.0.1:5178` 并使用已建立的账号登录。

```bash
source ~/.config/metric-governance/app.env
METRIC_GOVERNANCE_DEMO_MODE=0 npm run backend
```

```bash
npm run preview -- --host 127.0.0.1 --port 5178 --strictPort
```

前端依赖为 Vue 3 / Vite + TypeScript / Element Plus / `@lambo-design/xlsx`。
Vite 开发服务器将 `/api` 请求转发至本地 PostgreSQL API。

`@lambo-design/xlsx` 是团队内部包（现有 `emp-platform-monorepo` 已在使用）。若公共 registry 装不到，
从 `02_研发工程/emp-platform-monorepo/node_modules/@lambo-design/xlsx` 复制，或配置团队内部 registry。

## 数据从哪来

| 内容 | 位置 | 说明 |
|---|---|---|
| 真实数据基线 | PostgreSQL `governance_catalog` | 从项目数据库读取；434 需求 / 461 指标 / 236 汇总 / 103 映射 / 357 同义 |
| 台账状态 | PostgreSQL `frontend_state`（key `default`） | 补录、关联、裁定、门控、勾选等通过 API 保存 |
| 角色权限 | PostgreSQL RBAC 关系表 | 角色、权限、本地账号、角色分配和授权审计 |
| 数据快照 | 顶部「数据管理」弹窗 | JSON 文件，含台账状态摘要；导入时按当前基线重建原始数据，仅保留过程字段 |
| 需求批量提报 | 需求池「下载模板 / 导入提报」 | xlsx 模板回传后解析入台账，编号由系统分配 |

**导入导出分两层**：业务结果导出在各业务页（筛选结果 CSV、交付单、核对结果）；
全局「数据管理」只管状态保全（导出 / 导入快照、重置台账）。
Excel 校验属于数据接入，主入口在「数据接入」页，与导入校验规则、历史资产、缺口闭环同场景。
需求提报属于需求池业务，主入口在需求池页头，与「+ 新增需求」同场景——两者不要混：校验只读不写，提报会写入台账。

需求导入后仍可在需求池维护业务字段。编号、原表行号、受理状态和指标关联由独立流程动作管理，维护入口只修改名称、模块、批次、单位、公式、解释、周期、组织维度、标签和备注，并由服务端记录审计。

`public/baseline.json` 保留为源数据参考文件，运行时基线由 PostgreSQL API 提供。指标 ID、批次号、枚举全部来自数据库基线，禁止手写。

**换基线不丢过程字段**：前端 `hydrateState()` 以 PostgreSQL `governance_catalog` 基线合并持久化过程字段。快照导入经单独授权后也先按当前基线重建。

## 三方角色与权限管理

使用本地账号密码登录。管理员在「系统管理 → 角色与权限」创建账号、维护角色矩阵、分配角色并查看服务端审计记录。开发者如需切换演示用户，可显式启用回环演示模式。

| 角色 | 默认职责 |
|---|---|
| 业务归口方 | 受理需求、确认归并和汇总关联、补录业务定义、裁定口径 |
| 数据治理实施方 | 导入需求、转入指标、登记落表与脚本、处理缺口、登记门控证据 |
| 超级管理员 | 拥有完整治理权限，负责门控确认、阶段推进、发布归档、台账快照和权限管理 |

系统保留三个角色和固定权限目录，每个用户分配一个角色。每次保存需要填写原因。超级管理员拥有完整治理权限和权限维护职责，必须始终保留至少一位超级管理员。权限调整在当前页面立即生效。业务操作审计保存在台账状态和导出快照中。

批次管理按十个阶段维护标准任务包。每个批次可以分配业务、实施和发布负责人，当前阶段任务支持负责人、状态、证据和阶段交接记录；阶段推进由后端校验当前阶段必需任务是否全部完成。指标定义卡支持治理责任人、版本状态、变更原因和影响范围，指标状态按合法流转路径校验。G2/G3 门控还要求登记测试批次、执行结果、质量检查、回滚依据和业务/技术签认。

权限配置和审计保存在 PostgreSQL 关系表。演示身份切换仅在回环开发模式开放。正式模式通过会话 Cookie 识别用户，后端按 PostgreSQL 中的角色权限检查操作。

## PostgreSQL API

`backend/server.py` 通过 `DATABASE_URL` 连接 PostgreSQL。当前提供以下接口：

本地账号、数据库迁移和启动方式见
[真实环境身份认证与权限方案](docs/production-auth-and-rbac.md)。

| 接口 | 对应方法 | 说明 |
|---|---|---|
| `GET /api/baseline` | `loadBaseline()` | 从 `governance_catalog` 组装真实数据基线 |
| `GET /api/state` | `loadState()` | 返回台账及 `record_version`，由基线重建当前显示状态 |
| `GET /api/state/snapshot` | 快照导出 | 要求 `snapshot.export` |
| `PUT /api/state/changes` | `saveState(changes)` | 提交允许的实体变更，按会话权限校验并递增版本 |
| `PUT /api/state/snapshot` | 快照导入 | 要求 `snapshot.import` |
| `DELETE /api/state/snapshot` | 台账重置 | 要求 `ledger.reset`，按当前基线重新初始化 |
| `POST /api/auth/login`、`POST /api/auth/logout` | 登录和退出 | 本地账号密码、服务端会话 |
| `POST /api/admin/users` | 创建账号 | 超级管理员创建用户并分配初始角色 |

前端提交变化时不提交 actor、权限、审计或基线原始数据。业务 API 服务端校验调用者权限、状态迁移和批次约束。

## 交互约定（易用性，后续改代码请遵守）

一个台账工具首先要能**看全、批量做、点得开、不误删**。以下约定已落地，不要退回原状：

1. **不硬截断数据**。所有列表走 `src/core/useTable.ts` 的真分页（20 / 50 / 100 / 全部）。
   需求池 434、汇总 236、指标 460、映射 103 都必须能翻到最后一页。禁止再出现 `list.slice(0, 50)`。
2. **批量条常驻**。`src/components/TableFooter.vue` 在未选行时也显示（按钮禁用），并提供
   「一键选中当前筛选全部 N 条」——跨页批量不必逐页勾。批量动作走 `src/store.ts` 的
   `batch*` 函数：一条汇总留痕 + 一次持久化，不逐条写盘。
   **批量范围与分页无关**，但三种选择语义必须分清，不许混：
   - 表头全选 = **只勾当前页**（el-table 只渲染当前页）。此时页脚必须显示「共 N 条，剩余 M 条未勾选」，
     不允许让人误以为选了全量。
   - 一键选中 / 扩展到全部 = `allFiltered`，作用范围是**当前筛选全量**；翻页后新页自动全勾，视觉与语义一致。
   - 全选后单独取消某行 = **排除法**（`excluded`），作用范围是「全量 - 排除项」，显示「从全部 N 条中排除 M 条」。
     不许出现「取消一行从 434 骤降到 19」的塌缩。
   - 筛选变化导致**行集合**变化时自动清空选择（含 `allFiltered` / `excluded`），不许带着上一筛选的勾选进入批量动作；同一批行的状态变更不会误清。
   选择状态由 `src/core/useTable.ts` 统一维护，程序性勾选走 `programmatic()` 屏蔽 `selection-change`，
   避免把自己触发的勾选当成用户操作而把 `allFiltered` 打回 false。
3. **点击行看明细**。`src/components/DetailDrawer.vue` 统一承载，完整展示公式 / 备注等长原文，
   不再依赖表格 tooltip。新增列表页一律加 `row-class-name="clickable-row"` + 行点击抽屉 + 固定右列「明细」按钮。
4. **不可逆动作二次确认**。重置台账、导入快照覆盖、批量受理 / 关联 / 裁定 / 闭环、阶段推进，
   统一走 `confirmAction()`。业务口径仍由人确认，批量关联只自动处理可确定的 ID，多候选不拍板。
5. **筛选要能用**。搜索统一 `match()`（不区分大小写、去空格）、每个列表有「重置筛选」、
   空结果有空态、筛选变化自动回第 1 页、结果计数统一在页脚。
6. **导出的是当前筛选全量**，不受分页影响；批量条另可「导出选中行」。CSV 带 BOM，Excel 直接打开不乱码。
7. **跨页联动**。工作台统计卡 / 今日待办点击后带筛选上下文跳转（`jumpTo`），
   需求 / 汇总和口径问题单可跳指标台账。筛选上下文存在 `state.ui`，可随快照保存。
8. **数据管理分层**。顶部只保留一个「数据管理」入口（避免覆盖式操作常驻误触），
   内含导出 / 导入快照、重置台账与 Excel 校验；导出前用 `snapshotStats()` 显示台账状态摘要，
   摘要同时写入快照 JSON，拿到文件的人不导入也能看懂内容。
   **Excel 校验主入口归位「数据接入」页**（`src/components/ExcelCheck.vue` 复用），
   校验只输出摘要，不写库、不写入台账。业务结果导出仍在各业务页，两者不要混。
9. **批量提报走模板，不走手填编号**。需求池页头「下载模板 / 导入提报」
   （`src/utils/reqTemplate.ts` + `src/components/ReqImport.vue`）：
   模板 3 个 sheet（需求提报 / 可选值 / 填写说明），**故意不含编号列**，编号由系统分配 `REQN-`；
   需求转指标生成的新指标用 `NEW-0001` 过程编号（不再共用「新增待编码」），真实 ID 仍由归口确认；
   导入先出校验分级（可导入 / 跳过重复 / 需修正），只导「可导入」的行，一次汇总留痕。
   校验口径：名称、模块、批次必填，**批次必须是真实批次实体（阻断）**，模块清单外只警告，
   周期 / 组织维度的非标准写法只提示不拒绝（存量数据本来就写「自然天」「省、市」）。

「指标与落表」页的落表登记会同步写入 `S.mappings`（复合键 = 指标 ID + 组织维度 + 目标表），门控、派生体检和交付单读取同一份台账；新增映射用 `MAPN-` 过程行号，不覆盖原表行号。

复用模块：`src/core/useTable.ts`（分页 / 选择 / 匹配 / CSV）、
`src/components/TableFooter.vue`、`src/components/DetailDrawer.vue`、
`src/components/ExcelCheck.vue`（Excel 校验）、`src/components/ReqImport.vue`（批量提报）。
**仍只有 4 类依赖，未引入任何新库。**

## 不能踩的红线

1. 实体编号一律从 `baseline.json` / Excel 原样取，禁止手工编写 ID 或批次号。
   批量提报模板不设编号列，需求编号由 `nextReqNo()` 分配，不允许人工填。
2. Excel 解析必须 `header: 1` 二维数组 + `raw: false`，否则 V1.4 第 10 列无表头的「手动录入分值」28 条会整列丢失。
3. 复合主键 = **指标 ID + 组织维度 + 目标表**，单按 ID 查重会误判。
4. 年累月 = 查询端窗口累计、**不落表**；落表登记时拦截并提示。
5. 本工具只登记，不执行 ETL、不回写湖仓、不落指标值。
6. 导入需求时**编造的批次号必须阻断**（破坏批次门控与交付单统计）；
   模块 / 周期 / 维度的口径偏差只提示，不替业务拍板。

## 一期不做什么

在线填报工作流、多人实时协同编辑、服务端权威鉴权、指标评分、命名规范强校验、
同义归并影响分析、ETL 执行编排、运营驾驶舱。界面美观度不作为验收项。

## 目录

```
metric-governance-web/
├─ public/baseline.json      真实数据基线（只读）
├─ src/
│  ├─ data/api.ts            PostgreSQL API
│  ├─ backend/server.py      账号登录、RBAC 与 PostgreSQL 业务 API
│  ├─ core/rules.js          业务规则（原型 v0.4 纯函数）+ snapshotStats() 状态摘要
│  ├─ core/useTable.ts       列表通用能力：分页 / 选择 / 匹配 / CSV 导出
│  ├─ store.ts               一个 reactive 状态 + 单条/批量写动作 + 持久化 + 二次确认
│  ├─ components/            TableFooter（页脚+批量条）/ DetailDrawer（行详情）
│  │                         / ExcelCheck（Excel 校验）/ ReqImport（需求批量提报）
│  ├─ utils/excel.ts         header:1 解析、多 sheet 读取、xlsx 模板写出
│  ├─ utils/reqTemplate.ts   需求提报模板生成 + 导入校验分级
│  ├─ utils/download.ts      交付单 / 快照 / CSV 导出
│  ├─ App.vue                布局、导航、「数据管理」弹窗、角色
│  └─ views/                 9 个业务视图组件
```

参照文档：`01_项目文档/03_架构数据与安全/01_总体架构/` 下的
前端技术选型建议方案 v1.1、功能需求确认清单 v0.3、指标专家深度评审意见 v0.1。
