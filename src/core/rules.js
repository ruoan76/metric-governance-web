/**
 * 业务规则层 —— 从 MVP 原型 v0.4 原样移植的纯函数，不含任何 DOM 操作。
 * 所有函数显式接收 state / data，视图层只负责渲染与调用。
 * 真实数据一律来自基线 JSON，不在此处编造 ID / 批次号。
 */

export const STAGES = ['需求受理', '查重合并', '口径澄清', '指标设计', '落表设计', '评审签认', '开发登记', '装载校验', '发布', '归档']

/**
 * 每个批次阶段的最小任务包。任务是阶段推进的业务依据，角色使用稳定代码，
 * 具体执行人通过任务实例的 assigneeId 绑定，便于后续扩展组织用户和委派。
 */
export const STAGE_TASK_TEMPLATES = [
  [{ code: 'accept-value', title: '确认需求价值与业务目标', role: 'business' }, { code: 'accept-scope', title: '确认模块、批次和归口范围', role: 'business' }],
  [{ code: 'dedupe-check', title: '完成重复需求检查', role: 'business' }, { code: 'dedupe-merge', title: '确认标准名称与同义归并关系', role: 'business' }],
  [{ code: 'rule-scope', title: '确认统计对象、过滤条件和排除项', role: 'business' }, { code: 'rule-time', title: '确认时间口径与组织维度', role: 'business' }, { code: 'rule-close', title: '关闭本批次阻塞性口径问题单', role: 'business' }],
  [{ code: 'definition', title: '补齐单位、公式、解释、周期和来源', role: 'business' }, { code: 'indicator-id', title: '确认指标 ID 与需求关联', role: 'business' }, { code: 'definition-register', title: '登记指标定义卡', role: 'implementer' }],
  [{ code: 'mapping-target', title: '确认目标层、目标表和目标字段', role: 'implementer' }, { code: 'mapping-source', title: '登记来源、分子分母和组织维度', role: 'implementer' }, { code: 'mapping-review', title: '复核映射复合键唯一性', role: 'implementer' }],
  [{ code: 'review-business', title: '业务负责人评审签认', role: 'business' }, { code: 'review-technical', title: '实施负责人评审技术方案', role: 'implementer' }, { code: 'review-g1', title: '完成 G1 设计门控检查', role: 'admin' }],
  [{ code: 'dev-script', title: '登记脚本位置与版本', role: 'implementer' }, { code: 'dev-parameter', title: '登记参数化、分区和幂等策略', role: 'implementer' }],
  [{ code: 'load-test', title: '登记测试批次与执行结果', role: 'implementer' }, { code: 'load-quality', title: '登记完整性、数量和质量校验结果', role: 'implementer' }, { code: 'load-sign', title: '完成业务与技术签认', role: 'business' }],
  [{ code: 'release-gate', title: '复核 G2/G3 证据并确认发布门控', role: 'admin' }],
  [{ code: 'delivery', title: '导出交付单并核对交付材料', role: 'admin' }, { code: 'archive-close', title: '关闭遗留事项并完成归档', role: 'admin' }]
]

export const ROLE_NAMES = { business: '业务归口方', implementer: '数据治理实施方', admin: '超级管理员' }
export const INDICATOR_STATUS_TRANSITIONS = {
  '草稿': ['待审核', '变更中', '已停用'],
  '待审核': ['草稿', '已登记', '变更中'],
  '待补源': ['待审核', '变更中', '已停用'],
  '来源待补': ['待审核', '变更中', '已停用'],
  '已登记': ['变更中', '已停用'],
  '变更中': ['待审核', '已登记', '已停用'],
  '已停用': []
}

export function canTransitionIndicatorStatus(from, to) {
  return from === to || (INDICATOR_STATUS_TRANSITIONS[from] || []).includes(to)
}

export function createStageTasks(completedBefore = -1) {
  return STAGE_TASK_TEMPLATES.flatMap((items, stage) => items.map((item, index) => ({
    id: `S${stage + 1}-${item.code}`,
    stage,
    order: index + 1,
    title: item.title,
    role: item.role,
    assigneeId: '',
    status: stage < completedBefore ? '已完成' : '未开始',
    note: '',
    evidence: '',
    completedBy: '',
    completedAt: stage < completedBefore ? '基线初始化' : '',
    confirmedBy: '',
    confirmedAt: ''
  })))
}

export function taskSummary(batch, stage = batch?.stage) {
  const tasks = stageTasks(batch, stage)
  const required = tasks.length
  const completed = tasks.filter((task) => task.status === '已完成').length
  const blocked = tasks.filter((task) => task.status === '阻塞').length
  return { required, completed, blocked, done: required > 0 && completed === required && blocked === 0 }
}

export function stageTasks(batch, stage = batch?.stage) {
  return (Array.isArray(batch?.tasks) ? batch.tasks : []).filter((task) => task.stage === stage)
}

export const FUNC_ITEMS = [
  ['A1', '需求池', 'Excel 模板导入', '需求池 → Excel 导入', '已实现'],
  ['A2', '需求池', '按表头名称映射列（含无表头待办列）', '导入向导第 2 步', '已实现'],
  ['A3', '需求池', '校验预览与空白提示', '导入向导第 3 步', '已实现'],
  ['A4', '需求池', '新增需求（手工，字段对齐真实表）', '需求池 → 新增需求', '已实现'],
  ['A5', '需求池', '需求受理（过程字段）', '需求池 → 行详情 → 受理', '已实现'],
  ['A6', '需求池', '查重识别与归并', '需求池 → 查重识别', '已实现'],
  ['A7', '需求池', '需求转指标', '需求池 → 行详情 → 转指标', '已实现'],
  ['A8', '需求池', '按批次/模块/状态筛选', '需求池筛选栏', '已实现'],
  ['B1', '批次管理', '按真实 9+9 批次建档', '批次看板', '已实现'],
  ['B2', '批次管理', 'PQ / HZ 双轨分别管理', '批次看板类型筛选', '已实现'],
  ['B3', '批次管理', '阶段时间线（系统过程字段）', '批次详情时间线', '已实现'],
  ['B4', '批次管理', 'G1/G2/G3 门控（复合主键检查）', '批次详情门控表', '已实现'],
  ['B5', '批次管理', '阶段推进（门控未过禁用）', '批次详情 → 推进阶段', '已实现'],
  ['B6', '批次管理', 'PQ 与 HZ 多对多关联跳转', '批次关联表', '已实现'],
  ['B7', '批次管理', '无映射批次显式标识', '批次看板状态列', '已实现'],
  ['C1', '口径裁定', '从真实备注生成问题单', '口径裁定', '已实现'],
  ['C2', '口径裁定', '裁定书填写（人裁机记）', '问题单 → 裁定', '已实现'],
  ['C3', '口径裁定', '裁定留痕与查看', '裁定后详情显示记录', '已实现'],
  ['C4', '口径裁定', 'G1 自动复核联动', '裁定后批次门控重算', '已实现'],
  ['D1', '指标与落表', '460 指标真实 ID 字典', '指标与落表', '已实现'],
  ['D2', '指标与落表', '指标字典与筛选', '指标列表筛选栏', '已实现'],
  ['D3', '指标与落表', '真实字段展示（单位/公式/解释/维度）', '指标行详情', '已实现'],
  ['D4', '指标与落表', '落表映射登记', '指标详情 → 登记落表', '已实现'],
  ['D5', '指标与落表', '脚本路径登记（不执行）', '落表登记表单', '已实现'],
  ['D6', '指标与落表', '指标状态流转', '指标详情 → 发布/变更', '已实现'],
  ['E1', '落表映射', '103 行映射独立视图', '落表映射', '已实现'],
  ['E2', '落表映射', '复合主键（ID+组织+目标表）', '落表映射 → 唯一性', '已实现'],
  ['E3', '落表映射', '46 派生来源为空 / 5 待补源', '落表映射筛选', '已实现'],
  ['E4', '落表映射', '同一 ID 多组织多行展示', '映射详情', '已实现'],
  ['G1', '数据接入', '六类历史资产导入', '数据接入 → 导入', '已实现'],
  ['G2', '数据接入', '真实枚举维护（9/8/15）', '数据接入规则表', '已实现'],
  ['G3', '数据接入', '湖仓只读，不落指标值', '数据接入提示', '已实现'],
  ['G4', '数据接入', '缺口逐条闭环（含6个无映射批次）', '数据接入 → 缺口清单', '已实现'],
  ['H1', '支撑', '三方角色、权限维护与操作门禁', '顶部演示用户切换 / 系统管理 → 角色与权限', '已实现·前端演示门禁'],
  ['H2', '支撑', '操作审计留痕', '各写入操作自动留痕', '已实现'],
  ['H3', '支撑', '跨页数字一致', '工作台 / 各页统计', '已实现'],
  ['H4', '支撑', '演示数据重置', '顶部重置按钮', '已实现'],
  ['I1', '定义与血缘', '汇总需求台账（真实字段）', '汇总需求', '已实现'],
  ['I2', '定义与血缘', '需求-汇总-指标候选匹配与关联确认', '汇总需求 → 确认关联', '已实现'],
  ['I3', '定义与血缘', '指标定义卡与完整度', '指标与落表 → 行详情', '已实现'],
  ['I4', '定义与血缘', '定义补录与口径四要素登记', '指标详情 → 补录定义', '已实现'],
  ['I5', '定义与血缘', '派生体检（同期引用/来源空/引用不存在）', '落表映射 → 派生体检', '已实现'],
  ['I6', '定义与血缘', '年累月落表警示', '指标详情 → 登记落表', '已实现'],
  ['I7', '定义与血缘', '维度覆盖矩阵', '指标详情 / 落表映射', '已实现'],
  ['I8', '定义与血缘', '同义归并标准名与别名检索', '需求池 → 同义候选与别名检索', '已实现'],
  ['I9', '可信动作', '导入校验摘要', 'Excel 导入向导第 3 步', '已实现'],
  ['I10', '可信动作', '批次交付单导出', '批次管理 → 导出交付单', '已实现']
]

const ownerMap = {
  绩效管理: '人事处（按模块推断）', 绩效考核: '人事处（按模块推断）',
  经济运行: '运行调控处（按模块推断）', 战略管理: '综合计划处（按模块推断）',
  对追达创: '企管处（按模块推断）', 营销: '销售处（按业务域推断）'
}

export function seedBatches(DATA) {
  const pq = Object.keys(DATA.reqBatches).map((no) => {
    const rs = DATA.requirements.filter((r) => r.batch === no)
    const mods = [...new Set(rs.map((r) => r.module).filter(Boolean))]
    return { no, type: 'PQ', domain: mods.join(' / '), owner: ownerMap[mods[0]] || '原表无负责人字段', responsible: { business: '', implementer: '', admin: '' }, reqCount: rs.length, stage: 2, status: '治理中（阶段为系统推断）', mapped: null, evidence: {}, signs: {}, tasks: createStageTasks(2), handoff: [] }
  })
  const hz = Object.keys(DATA.hzBatches).map((no) => {
    const rs = DATA.summaryReqs.filter((r) => r.batch === no)
    const mp = DATA.mappings.filter((m) => m.batch === no).length
    return { no, type: 'HZ', domain: '营销（数据需求业务域）', owner: '销售处（按业务域推断）', responsible: { business: '', implementer: '', admin: '' }, reqCount: rs.length, stage: mp ? 4 : 2, status: mp ? '已落表 ' + mp + ' 行' : '尚无映射（仅 3/9 批次有映射）', mapped: mp, evidence: {}, signs: {}, tasks: createStageTasks(mp ? 4 : 2), handoff: [] }
  })
  return pq.concat(hz)
}

export function seedIndicators(DATA) {
  const mapBy = {}
  DATA.mappings.forEach((m) => { (mapBy[m.id] = mapBy[m.id] || []).push(m) })
  return DATA.indicators.filter((i) => i.name).map((i) => {
    const ms = mapBy[i.id] || []
    const first = ms[0]
    const derived = ms.some((m) => m.type === '派生')
    return {
      id: i.id, name: i.name, row: i.row, line: i.line, unit: i.unit, cycle: i.cycle,
      org: i.orgDims, other: i.otherDims, formula: i.formula, explain: i.explain,
      level: i.level, source: i.source, sourceName: i.sourceName, importance: i.importance,
      agg: i.agg, modules: i.modules,
      sourceType: i.id ? '已带ID' : 'ID为空',
      status: first ? '已登记' : derived ? '来源待补' : '待补源',
      target: first ? first.targetLevel + ' · ' + first.targetTable : '—',
      table: first ? first.targetTable : '—', field: first ? first.targetField : '—',
      num: first ? first.numId : '—', den: first ? first.denId : '—',
      from: first ? first.sourceTable : '—', script: '未登记（本工具不执行 ETL）',
      batch: first ? first.batch : '—', note: first ? first.note : '主表已登记，来源映射无记录',
      mapCount: ms.length, responsible: { business: '', implementer: '', technical: '', quality: '' },
      version: 1, versionStatus: '当前', changes: []
    }
  })
}

export function seedIssues(DATA) {
  const groups = {}
  DATA.summaryReqs.forEach((r) => { if (r.note) (groups[r.note] = groups[r.note] || []).push(r) })
  const want = ['指标ID变更', '待明确口径', '企管业务写入（先空着）', '上述指标维度拆开', '国家局数据还未下行', '待明确取数来源', '指标定义变更']
  const out = []
  want.forEach((w, idx) => {
    const rs = groups[w] || []
    if (!rs.length) return
    out.push({
      id: 'ISS-' + String(idx + 1).padStart(5, '0'),
      ind: rs[0].id || '（多个指标）', desc: w, raiser: rs[0].domain || '业务域',
      batch: rs[0].batch, status: '待裁定', block: ['指标ID变更', '待明确口径'].indexOf(w) >= 0,
      basis: '数据需求（汇总用）备注列原文 · 共 ' + rs.length + ' 条 · 首行 ' + rs[0].row,
      count: rs.length, rows: rs.slice(0, 6).map((x) => x.row), owner: '', priority: '普通', dueAt: '', handling: ''
    })
  })
  return out
}

export function seedState(DATA) {
  return {
    ui: { view: 'dashboard', batch: Object.keys(DATA.reqBatches)[1] || Object.keys(DATA.reqBatches)[0], pageSize: 20, reqBatch: '全部批次', reqModule: '全部模块', reqStatus: '全部状态', reqQ: '', indSource: '全部来源类型', indAgg: '全部聚合类型', indQ: '', indStatus: '全部状态', indQuick: '全部', mapQ: '', mapBatch: '全部批次', mapSrc: '全部', hzBatch: '全部批次', hzQ: '', hzOnlyUnlinked: false, issueQ: '', issueStatus: '全部', checkQ: '', checkGroup: '全部分组' },
    requirements: DATA.requirements.map((r) => Object.assign({}, r, { status: '待受理', indicator: '', syn: '' })),
    indicators: seedIndicators(DATA),
    batches: seedBatches(DATA),
    issues: seedIssues(DATA),
    mappings: (DATA.mappings || []).map((m) => Object.assign({}, m)),
    assets: [
      { name: '指标体系及汇总需求', ver: 'V1.1～V1.4', scale: '17 sheet（含 10 隐藏）· 434/460/236 条', imported: true, origin: '指标体系及汇总需求-V1.4-20261124.xlsx · 17 sheet' },
      { name: '指标来源映射表', ver: 'V0.1', scale: '103 行 · 仅 3 个 HZ 批次', imported: true, origin: '指标来源映射表V0.1.xlsx · 指标-来源映射 sheet' },
      { name: '指标平台表结构设计说明书', ver: 'V2.6', scale: '批 1～批 10 · DIM/DWS/ADS', imported: true, origin: '指标平台表结构设计说明书V2.6.md' },
      { name: '长表结构设计说明书', ver: 'V1.1', scale: '7 张本期 / 2 张暂缓', imported: true, origin: '指标平台长表结构设计说明书V1.1.md' },
      { name: '批次计算逻辑 SQL', ver: '批 1～批 10', scale: '脚本库 · 路径未与原表建立关联', imported: false, origin: '未登记' },
      { name: '数据结构设计方法论', ver: '—', scale: '9 章', imported: true, origin: '指标平台数据结构设计方法论与注意事项.md' }
    ],
    gaps: [
      { id: '46', text: '派生指标来源表/字段为「-」（来源为空）', closed: false },
      { id: '5', text: '来源映射标记「待补源」', closed: false },
      { id: '20', text: '跨体系多命名待归并（同义清单 357 条）', closed: false },
      { id: '73', text: '指标重要性空白', closed: false },
      { id: '5', text: '指标级别空白', closed: false },
      { id: '6', text: '6 个 HZ 批次无来源映射', closed: false },
      { id: '1', text: '1 个命名指标指标ID为空', closed: false },
      { id: '37', text: '回收站 37 条废弃指标未纳入状态管理', closed: false }
    ],
    synPairs: DATA.synonyms.map((s) => ({ a: s.name, aliases: [s.dz, s.jj, s.zl, s.kh].filter(Boolean), b: [s.dz, s.jj, s.zl, s.kh].filter(Boolean).join('；'), status: '待归并', row: s.row, std: s.name })),
    hzLinks: {}, hzEdits: {}, koujing: {}, events: [], audit: [], checks: {}
  }
}

/**
 * 以当前 baseline.json 为骨架重建状态。
 * 旧状态 / 快照只贡献「过程字段」与「新增实体」，不把旧基线的原始行带回来；
 * 这样换一版 Excel 后刷新即可看到新基线，补录 / 裁定 / 关联 / 勾选不会丢。
 */
export function hydrateState(saved, DATA) {
  const S = seedState(DATA)
  if (!saved || typeof saved !== 'object') return S
  const arr = (v) => (Array.isArray(v) ? v : [])
  const clone = (v) => (v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v)
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k)

  const reqFields = ['status', 'indicator', 'syn', 'name', 'module', 'batch', 'unit', 'formula', 'explain', 'cycle', 'dims', 'tag', 'note']
  const reqById = new Map(arr(saved.requirements).filter(Boolean).map((r) => [String(r.id), r]))
  S.requirements.forEach((r) => {
    const old = reqById.get(String(r.id))
    if (old) reqFields.forEach((k) => { if (has(old, k)) r[k] = old[k] })
  })
  const newReq = arr(saved.requirements).filter((r) => r && String(r.id || '').startsWith('REQN-'))
  if (newReq.length) S.requirements = newReq.concat(S.requirements)

  const indFields = ['unit', 'formula', 'explain', 'importance', 'status', 'target', 'table', 'field', 'num', 'den', 'from', 'script', 'batch', 'note', 'org', 'responsible', 'version', 'versionStatus', 'changes']
  const savedInd = arr(saved.indicators).filter(Boolean)
  const indByRow = new Map(savedInd.filter((i) => i.row && i.row !== '新增').map((i) => [String(i.row), i]))
  S.indicators.forEach((i) => {
    const old = indByRow.get(String(i.row))
    if (old) indFields.forEach((k) => { if (has(old, k)) i[k] = old[k] })
  })
  const newInd = savedInd.filter((i) => i.row === '新增' || i.sourceType === '由需求转入' || i.sourceType === '新增' || /^NEW-\d+$/.test(String(i.id || '')))
  if (newInd.length) S.indicators = newInd.concat(S.indicators)
  S.indicators.forEach((i) => {
    if (!i.responsible || typeof i.responsible !== 'object') i.responsible = { business: '', implementer: '', technical: '', quality: '' }
    if (!Number.isInteger(i.version) || i.version < 1) i.version = 1
    if (!i.versionStatus) i.versionStatus = '当前'
    if (!Array.isArray(i.changes)) i.changes = []
  })

  const mapFields = ['name', 'type', 'orgDims', 'targetLevel', 'targetTable', 'targetField', 'numId', 'denId', 'sourceTable', 'sourceField', 'note', 'batch', 'cycle']
  const savedMap = arr(saved.mappings).filter(Boolean)
  const mapByRow = new Map(savedMap.filter((m) => !String(m.row || '').startsWith('MAPN-')).map((m) => [String(m.row), m]))
  S.mappings.forEach((m) => {
    const old = mapByRow.get(String(m.row))
    if (old) mapFields.forEach((k) => { if (has(old, k)) m[k] = old[k] })
  })
  const newMap = savedMap.filter((m) => String(m.row || '').startsWith('MAPN-'))
  if (newMap.length) S.mappings = newMap.concat(S.mappings)

  const issueByDesc = new Map(arr(saved.issues).filter((i) => i && !String(i.basis || '').startsWith('手工新建')).map((i) => [String(i.desc), i]))
  S.issues.forEach((i) => {
    const old = issueByDesc.get(String(i.desc))
    if (!old) return
    if (has(old, 'status')) i.status = old.status
    if (has(old, 'ruling')) i.ruling = clone(old.ruling)
    ;['owner', 'priority', 'dueAt', 'handling'].forEach((key) => { if (has(old, key)) i[key] = old[key] })
  })
  const newIssues = arr(saved.issues).filter((i) => i && String(i.basis || '').startsWith('手工新建'))
  if (newIssues.length) S.issues = newIssues.concat(S.issues)
  S.issues.forEach((issue) => { if (!('owner' in issue)) issue.owner = ''; if (!('priority' in issue)) issue.priority = '普通'; if (!('dueAt' in issue)) issue.dueAt = ''; if (!('handling' in issue)) issue.handling = '' })

  const seedNos = new Set(S.batches.map((b) => String(b.no)))
  const batchFields = ['stage', 'status', 'mapped', 'domain', 'owner', 'responsible', 'reqCount', 'evidence', 'signs', 'gateApproval', 'tasks', 'handoff']
  arr(saved.batches).filter(Boolean).forEach((b) => {
    if (!seedNos.has(String(b.no))) { S.batches.push(clone(b)); return }
    const hit = S.batches.find((x) => String(x.no) === String(b.no))
    if (!hit) return
    batchFields.forEach((k) => { if (has(b, k)) hit[k] = clone(b[k]) })
  })

  S.batches.forEach((b) => {
    if (!b.responsible || typeof b.responsible !== 'object') b.responsible = { business: '', implementer: '', admin: '' }
    if (!Array.isArray(b.tasks) || !b.tasks.length) b.tasks = createStageTasks(Number(b.stage) || 0)
    if (!Array.isArray(b.handoff)) b.handoff = []
  })

  // 旧台账以状态字段区分已经发布和已经归档。
  S.batches.forEach((b) => {
    if (b.stage >= 8) {
      b.stage = b.stage === 9 && b.status === '已发布' ? 8 : Math.min(b.stage, 9)
      b.status = statusOf(b.stage)
    }
  })

  const gapByText = new Map(arr(saved.gaps).filter(Boolean).map((g) => [String(g.text), g]))
  S.gaps.forEach((g) => { const old = gapByText.get(String(g.text)); if (old && has(old, 'closed')) g.closed = !!old.closed })
  const synByRow = new Map(arr(saved.synPairs).filter(Boolean).map((p) => [String(p.row), p]))
  S.synPairs.forEach((p) => { const old = synByRow.get(String(p.row)); if (old && has(old, 'status')) p.status = old.status })

  ;['koujing', 'hzLinks', 'hzEdits', 'checks'].forEach((k) => { if (saved[k] && typeof saved[k] === 'object') S[k] = clone(saved[k]) })
  ;['events', 'audit'].forEach((k) => { if (Array.isArray(saved[k])) S[k] = clone(saved[k]) })
  if (saved.ui && typeof saved.ui === 'object') S.ui = Object.assign({}, S.ui, clone(saved.ui))
  delete S.ui.traceQ
  if (S.ui.view === 'trace') S.ui.view = 'dashboard'
  return S
}

/* ===== 基线事实（展示数字统一从基线 JSON 计算，禁止在视图写死） ===== */
/** 所有统计来自 baseline.json 的 stats 字段或原样数据；换基线后自动跟随。
 *  原始指标 461 行（含 1 条无名空行）与命名指标 460 的口径差异保留，避免评审口径串用。 */
export function baselineFacts(DATA) {
  const st = (DATA && DATA.stats) || {}
  const inds = (DATA && DATA.indicators) || []
  const maps = (DATA && DATA.mappings) || []
  const reqs = (DATA && DATA.requirements) || []
  const named = inds.filter((i) => i.name)
  const withId = named.filter((i) => i.id)
  const denSame = maps.filter((m) => /\((同期)\)/.test(m.denId || '')).length
  const denProv = maps.filter((m) => /\((全省)\)/.test(m.denId || '')).length
  return {
    requirements: st.requirements ?? reqs.length,
    indicators: st.indicators ?? named.length,
    indicatorsWithId: st.indicatorsWithId ?? withId.length,
    indicatorNoId: named.length - withId.length,
    rawIndicators: inds.length,
    summaryReqs: st.summaryReqs ?? (DATA && DATA.summaryReqs ? DATA.summaryReqs.length : 0),
    hzBatches: st.hzBatches ?? Object.keys((DATA && DATA.hzBatches) || {}).length,
    pqBatches: st.pqBatches ?? Object.keys((DATA && DATA.reqBatches) || {}).length,
    mappings: st.mappings ?? maps.length,
    mapBatches: st.mapBatches ?? Object.keys((DATA && DATA.mapBatches) || {}).length,
    synonyms: st.synonyms ?? (DATA && DATA.synonyms ? DATA.synonyms.length : 0),
    derMapping: maps.filter((m) => m.type === '派生').length,
    atomMapping: maps.filter((m) => m.type !== '派生').length,
    yearIndicators: named.filter((i) => /年累月/.test((i.cycle || ''))).length,
    yearInMapping: maps.filter((m) => /年累月/.test((m.cycle || ''))).length,
    denLimit: denSame + denProv,
    denSame, denProv,
    manualScore: reqs.filter((r) => /手动录入分值/.test((r.note || '') + (r.tag || ''))).length
  }
}

/* ===== 定义质量 ===== */
export function isQueryOnly(i) { return /年累月/.test((i && i.cycle) || '') }

export function defOf(i) {
  const checks = [['单位', i.unit], ['公式', i.formula], ['解释', i.explain], ['周期', i.cycle], ['组织维度', i.org], ['数据来源', i.source], ['重要性', i.importance]]
  const missing = checks.filter((x) => !x[1] || x[1] === '—').map((x) => x[0])
  return { pct: Math.round((checks.length - missing.length) / checks.length * 100), missing }
}

/**
 * 定义完整度统计，双口径并存，避免"跨页数字不一致"：
 *   - 命名指标口径（460）：前端表格实际展示的对象
 *   - 原始行口径（461，含 1 条无名空行）：评审意见采用的口径
 * 差额恒为 1 条无名行（row 391，全部字段为空，仅有来源模块）。
 */
export function defStats(S, DATA) {
  const named = S.indicators.filter((i) => i.name && i.row !== '新增')
  const raw = DATA ? DATA.indicators : named
  return {
    total: named.length,
    formula: named.filter((i) => !i.formula).length,
    explain: named.filter((i) => !i.explain).length,
    good: named.filter((i) => defOf(i).pct >= 80).length,
    rawTotal: raw.length,
    rawFormula: raw.filter((i) => !i.formula).length,
    rawExplain: raw.filter((i) => !i.explain).length
  }
}

export function coverageOf(S, id) {
  const ms = S.mappings.filter((m) => m.id === id)
  if (!ms.length) return '无映射'
  const orgs = [...new Set(ms.map((m) => m.orgDims))]
  const all = ['省公司', '市公司', '县公司']
  const miss = all.filter((x) => !orgs.some((o) => (o || '').indexOf(x.replace('公司', '')) >= 0))
  return orgs.join('/') + (miss.length ? ' · 缺 ' + miss.join('、') : ' · 齐全')
}

export function derivedStat(S) {
  const der = S.mappings.filter((m) => m.type === '派生')
  const known = new Set(S.indicators.map((i) => i.id))
  return {
    total: der.length,
    noSource: der.filter((m) => m.sourceTable === '-').length,
    samePeriod: der.filter((m) => /\((同期|全省)\)/.test(m.denId || '')).length,
    broken: der.filter((m) => [m.numId, m.denId].some((x) => x && x !== '-' && !known.has(x.replace(/\((同期|全省)\)/, '')))).length,
    ads: der.filter((m) => m.targetLevel === 'ADS').length
  }
}

export function hzCandidates(S, h) {
  const exact = S.indicators.filter((i) => (h.id && i.id === h.id) || (h.name && i.name === h.name))
  if (exact.length) return exact.slice(0, 5)
  const key = String(h.name || '').replace(/[（(].*?[)）]/g, '').trim()
  return S.indicators.filter((i) => key && (i.name.indexOf(key) >= 0 || key.indexOf(i.name) >= 0)).slice(0, 5)
}

/* ===== 门控 ===== */
export function statusOf(stage) {
  return stage >= 9 ? '已归档' : stage === 8 ? '已发布' : stage === 7 ? '校验中' : stage === 6 ? '开发中' : stage >= 2 ? '治理中' : '计划中'
}

export function g1Check(S, b) {
  const issues = S.issues.filter((i) => i.batch === b.no && i.status === '待裁定')
  const keys = S.mappings.map((m) => m.id + '|' + m.orgDims + '|' + m.targetTable)
  const dup = keys.length !== new Set(keys).size
  const unmapped = S.batches.filter((x) => x.type === 'HZ' && !x.mapped).length
  const dt = derivedStat(S), ds = defStats(S)
  const conflict = S.mappings.filter((m) => /年累月/.test(m.cycle || '')).length
  return {
    ok: issues.length === 0 && !dup, sign: b.signs.g1 || '', items: [
      { ok: issues.length === 0, text: '本批次口径问题单全部关闭（剩余 ' + issues.length + ' 项）' },
      { ok: !dup, text: '复合主键唯一（ID+组织维度+目标表）；单看ID有 6 组多行属合法' },
      { ok: true, text: '落表映射覆盖：' + (b.type === 'HZ' && !b.mapped ? '本批次无映射，需显式标注' : '已登记') + '（全局 ' + unmapped + ' 批无映射）' },
      { ok: true, text: '定义完整度提示：公式待补 ' + ds.formula + ' / 解释待补 ' + ds.explain + '（提示项，不阻塞）' },
      { ok: true, text: '派生引用提示：限定引用 ' + dt.samePeriod + ' 条 / 引用目标不存在 ' + dt.broken + ' 条（提示项）' },
      { ok: true, text: '周期一致性：年累月落表 ' + conflict + ' 条（应为 0）' }
    ]
  }
}

export function g2Check(b) {
  const ok = ['script', 'param', 'part', 'testBatch', 'testAt', 'testResult'].every((key) => String(b.evidence[key] ?? '').trim()) && b.evidence.testResult === '通过'
  return { ok, sign: b.signs.g2 || '', items: [
    { ok: !!String(b.evidence.script ?? '').trim(), text: '脚本位置与版本已登记' + (b.evidence.script ? '：' + b.evidence.script : '') },
    { ok: !!String(b.evidence.param ?? '').trim(), text: '作业参数化说明' },
    { ok: !!String(b.evidence.part ?? '').trim(), text: '分区与幂等策略' },
    { ok: !!String(b.evidence.testBatch ?? '').trim(), text: '测试批次已登记' },
    { ok: !!String(b.evidence.testAt ?? '').trim(), text: '测试执行时间已登记' },
    { ok: b.evidence.testResult === '通过', text: '测试结果为通过' }
  ] }
}

export function g3Check(b) {
  const ok = !!String(b.signs.g3 ?? '').trim() && !!String(b.signs.business ?? '').trim() && !!String(b.signs.technical ?? '').trim() && !!String(b.evidence.material ?? '').trim() && !!String(b.evidence.qualityResult ?? '').trim() && !!String(b.evidence.rollback ?? '').trim()
  return { ok, sign: b.signs.g3 || '', items: [
    { ok: !!String(b.evidence.material ?? '').trim(), text: '完整性检查证据材料' + (b.evidence.material ? ' · ' + b.evidence.material : '') },
    { ok: !!String(b.evidence.qualityResult ?? '').trim(), text: '数据质量检查结果' },
    { ok: !!String(b.evidence.rollback ?? '').trim(), text: '回滚依据和责任人' },
    { ok: !!String(b.signs.business ?? '').trim(), text: '业务负责人签认' },
    { ok: !!String(b.signs.technical ?? '').trim(), text: '技术负责人签认' },
    { ok: !!String(b.signs.g3 ?? '').trim(), text: '超级管理员签认' }
  ] }
}

export function gatePassed(S, b) {
  if (b.stage === 5) return g1Check(S, b).ok
  if (b.stage === 7) return g2Check(b).ok && g3Check(b).ok && !!b.gateApproval
  return true
}

/* ===== 交付单 / 核对结果 ===== */
const cut = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n) + '…' : s }

export function buildDeliverySheet(S, DATA, b) {
  const reqs = b.type === 'PQ' ? S.requirements.filter((r) => r.batch === b.no) : DATA.summaryReqs.filter((r) => r.batch === b.no)
  const inds = S.indicators.filter((i) => reqs.some((r) => (r.name && i.name === r.name) || S.hzLinks[String(r.row)] === i.id) || S.mappings.some((m) => m.batch === b.no && m.id === i.id))
  const maps = S.mappings.filter((m) => m.batch === b.no || inds.some((i) => i.id === m.id))
  const issues = S.issues.filter((i) => i.batch === b.no)
  const lines = [
    '指标治理系统 · 批次交付核对单',
    '批次：' + b.no + '　类型：' + b.type + '　业务域：' + b.domain,
    '阶段：' + STAGES[Math.min(b.stage, 9)] + '　导出时间：' + new Date().toLocaleString('zh-CN'), ''
  ]
  lines.push('一、需求清单（' + reqs.length + ' 条）')
  reqs.slice(0, 200).forEach((r) => lines.push('  ' + r.row + '\t' + (r.name || '') + '\t' + (r.id || '') + '\t' + (r.unit || '') + '\t' + (r.formula || '') + '\t' + (r.note || '')))
  lines.push('', '二、关联指标（' + inds.length + ' 个）')
  inds.slice(0, 200).forEach((i) => lines.push('  ' + i.id + '\t' + i.name + '\t完整度 ' + defOf(i).pct + '%\t待补 ' + defOf(i).missing.join('、')))
  lines.push('', '三、落表映射（' + maps.length + ' 行）')
  maps.slice(0, 200).forEach((m) => lines.push('  ' + m.id + '\t' + m.orgDims + '\t' + m.targetTable + '\t' + m.targetField + '\t来源 ' + (m.sourceTable || '') + '\t口径 ' + cut(m.note, 120)))
  lines.push('', '四、口径要素登记')
  inds.slice(0, 200).forEach((i) => { const k = S.koujing[i.id]; if (k) lines.push('  ' + i.id + '\t过滤 ' + k.filter + '\t换算 ' + k.calc + '\t时间 ' + k.time + '\t排除 ' + k.exclude) })
  lines.push('', '五、口径裁定')
  issues.forEach((x) => lines.push('  ' + x.id + '\t' + x.desc + '\t' + x.status + (x.ruling ? '\t裁定：' + cut(x.ruling.result, 120) : '')))
  lines.push('', '六、未闭环缺口')
  S.gaps.filter((g) => !g.closed).forEach((g) => lines.push('  ' + g.id + '\t' + g.text))
  return lines.join('\n')
}

/** 导出快照前的状态摘要：让「导出了什么」带上业务上下文，同时写入快照 JSON */
export function snapshotStats(S) {
  const checks = S.checks || {}
  const activeCodes = new Set(FUNC_ITEMS.map((item) => item[0]))
  const confirmed = Object.keys(checks).filter((k) => activeCodes.has(k) && checks[k] === '确认').length
  const last = (S.audit || [])[0]
  return {
    definitions: Object.keys(S.koujing || {}).length,
    hzLinks: Object.keys(S.hzLinks || {}).length,
    ruled: (S.issues || []).filter((i) => i.status === '已裁定').length,
    issues: (S.issues || []).length,
    gapsClosed: (S.gaps || []).filter((g) => g.closed).length,
    gaps: (S.gaps || []).length,
    checked: confirmed,
    checkTotal: FUNC_ITEMS.length,
    reqHandled: (S.requirements || []).filter((r) => r.status !== '待受理').length,
    lastAction: last ? last.time + ' · ' + last.action : '尚无操作记录'
  }
}

export function buildChecklist(S) {
  const lines = ['指标治理系统 MVP 功能需求核对结果', '导出时间：' + new Date().toLocaleString('zh-CN'), '']
  FUNC_ITEMS.forEach((f) => lines.push(f[0] + '\t' + f[1] + '\t' + f[2] + '\t' + (S.checks[f[0]] || '未确认') + '\t' + (S.checks[f[0] + '_note'] || '')))
  return lines.join('\n')
}
