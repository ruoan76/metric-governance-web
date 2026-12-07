/**
 * 全局状态：一个 reactive 对象，不引 Pinia / Vue Router。
 * 所有写动作结束后调用 persist() 整份保存到 PostgreSQL API。
 */
import { reactive, markRaw } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api, ApiError, snapshotOf } from './data/api'
import { seedState, hydrateState, STAGES, statusOf, gatePassed, g2Check, g3Check, buildDeliverySheet, buildChecklist, defOf, hzCandidates, snapshotStats, taskSummary, canTransitionIndicatorStatus } from './core/rules.js'
import { can, currentRole, currentUser, initAccess, permissionLabels, roles, type Permission } from './access'
export { can } from './access'
export const userCan = can
import { downloadText, downloadJson } from './utils/download'
import { normalizeUnit } from './core/unitOptions'

export const store = reactive({
  ready: false,
  loginRequired: false,
  error: '',
  data: null as any,      // 真实数据基线（只读，markRaw）
  s: null as any,         // 台账状态（可写、持久化）
  view: 'dashboard'
})

export async function init() {
  store.error = ''
  store.loginRequired = false
  try {
    await initAccess()
    const data = await api.loadBaseline()
    store.data = markRaw(data)
    const saved = await api.loadState()
    store.s = hydrateState(saved, data)
    store.view = (store.s.ui && store.s.ui.view) || 'dashboard'
    if (!saved && can('ledger.reset')) await persist()
    store.ready = true
  } catch (e: any) {
    if (e instanceof ApiError && e.status === 401) store.loginRequired = true
    else store.error = e?.message || String(e)
  }
}

/** 唯一的台账状态写入口；通过 API 整份保存到 PostgreSQL。 */
export async function persist() {
  if (!store.s) return
  const saved = await api.saveState(JSON.parse(JSON.stringify(store.s)))
  if (Array.isArray(saved.audit)) store.s.audit = saved.audit
}

export function go(view: string) {
  store.view = view
  if (store.s) store.s.ui.view = view
  void persist()
}

export function toast(msg: string, type: any = 'success') {
  ElMessage({ message: msg, type, duration: 2600 })
}

export function log(action: string, detail: string) {
  if (!store.s) return
  store.s.audit.unshift({
    time: new Date().toLocaleString('zh-CN', { hour12: false }),
    user: currentUser.value?.name, role: roleName(), action, detail
  })
}

export function roleName() {
  return currentRole.value ? roles[currentRole.value] : '未知角色'
}

export function requireCan(permission: Permission) {
  if (can(permission)) return true
  toast('当前角色无权执行「' + permissionLabels[permission] + '」', 'warning')
  return false
}

/** 导出整份状态快照（多人共享 / 回溯 / 迁移到后端时导入）
 *  摘要随快照一起写入：拿到 JSON 的人不导入也能看懂这份台账做了多少事。 */
export function exportSnapshot() {
  if (!requireCan('snapshot.export')) return
  const d = new Date()
  const tag = d.toISOString().slice(0, 10) + '-' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0')
  const stats = snapshotStats(store.s)
  const summaryText = '定义补录 ' + stats.definitions + ' · 汇总关联 ' + stats.hzLinks +
    ' · 口径裁定 ' + stats.ruled + '/' + stats.issues + ' · 缺口闭环 ' + stats.gapsClosed + '/' + stats.gaps +
    ' · 功能核对 ' + stats.checked + '/' + stats.checkTotal + ' · 最后操作 ' + stats.lastAction
  log('导出数据快照', summaryText)
  const snap: any = snapshotOf(store.s, store.data.meta)
  snap.summary = stats
  snap.summaryText = summaryText
  downloadJson('指标治理台账-快照-' + tag + '.json', snap)
  void persist()
}

/** 导入他人共享的快照（覆盖前先确认，避免误点丢数据）
 *  确认框显示来源快照的导出时间与摘要，先看清要覆盖成什么再拍板。 */
export async function importSnapshot(file: File) {
  if (!requireCan('snapshot.import')) return
  const actor = currentUser.value?.id
  try {
    const obj = JSON.parse(await file.text())
    if (actor !== currentUser.value?.id || currentRole.value !== 'admin' || !requireCan('snapshot.import')) return
    if (obj.format !== 'metric-governance-snapshot@1' || !obj.state) throw new Error('不是本工具导出的快照文件')
    const s = obj.state
    const arrays = ['requirements', 'indicators', 'mappings', 'issues', 'batches', 'gaps', 'synPairs', 'events', 'audit']
    const objects = ['ui', 'koujing', 'hzLinks', 'checks']
    if (arrays.some((k) => !Array.isArray(s[k])) || objects.some((k) => !s[k] || typeof s[k] !== 'object')) {
      throw new Error('快照中的台账结构不完整，拒绝导入')
    }
    const at = obj.exportedAt ? new Date(obj.exportedAt).toLocaleString('zh-CN', { hour12: false }) : '未知时间'
    const oldBase = obj.baseline?.exported || '未知版本'
    const nowBase = store.data?.meta?.exported || '未知版本'
    const baseHint = oldBase === nowBase ? '' :
      ' 注意：快照基于 ' + oldBase + ' 的基线，当前基线为 ' + nowBase + '；导入后按当前基线重建原始数据，只保留过程字段与新增实体。'
    const msg = '导入快照会覆盖当前本机的全部台账状态（补录、裁定、关联、核对等），此操作不可撤销。建议先「导出快照」备份。' +
      ' 来源快照导出于 ' + at + '。' + (obj.summaryText ? ' 快照摘要：' + obj.summaryText : '') + baseHint
    if (!await confirmAction(msg, '导入快照', '确认覆盖') || !requireCan('snapshot.import')) return
    store.s = hydrateState(s, store.data)
    store.s.ui.pageSize = store.s.ui.pageSize || 20
    store.view = store.s.ui.view || 'dashboard'
    log('导入数据快照', '覆盖本机状态 · 来源快照 ' + at + (baseHint ? ' · 基线跨版本' : ''))
    const saved = await api.replaceState(store.s)
    if (Array.isArray(saved.audit)) store.s.audit = saved.audit
    toast('快照已导入并覆盖当前台账（导出于 ' + at + '）')
  } catch (e: any) {
    toast('导入失败：' + e.message, 'error')
  }
}

export function exportBatch() {
  const b = store.s.batches.find((x: any) => x.no === store.s.ui.batch) || store.s.batches[0]
  if (!b) return
  downloadText('交付单-' + b.no + '.txt', buildDeliverySheet(store.s, store.data, b))
  log('导出交付单', b.no)
  void persist()
  toast('已导出交付单：' + b.no)
}

export function exportChecklist() {
  downloadText('功能需求核对结果.txt', buildChecklist(store.s))
  log('导出核对结果', '')
  void persist()
}

export function batchAdvancePermission(stage: number): Permission {
  if (stage === 7) return 'batch.publish'
  if (stage === 8) return 'batch.archive'
  return 'batch.advance'
}

export async function confirmReleaseGate(no: string) {
  if (!requireCan('gate.confirm')) return
  const b = store.s.batches.find((x: any) => x.no === no)
  if (!b || b.stage !== 7 || b.gateApproval || !g2Check(b).ok || !g3Check(b).ok) return
  const evidence = b.evidence
  const sign = b.signs.g3
  if (!await confirmAction('确认批次 ' + no + ' 的发布门控证据和签认？', '确认发布门控') ||
      !requireCan('gate.confirm') || !store.s.batches.includes(b) ||
      b.stage !== 7 || b.gateApproval || b.evidence !== evidence || b.signs.g3 !== sign) return
  b.gateApproval = { user: currentUser.value?.name, at: new Date().toISOString() }
  log('确认发布门控', no)
  await persist()
  toast(no + ' 发布门控已确认')
}

/** 按实际发生的操作校验推进、发布或归档权限。 */
export async function advanceBatch(no: string, stage: number) {
  const b = store.s.batches.find((x: any) => x.no === no)
  if (!b || b.stage !== stage || stage >= 9 || !requireCan(batchAdvancePermission(stage))) return
  const tasks = taskSummary(b, stage)
  if (!tasks.done) { toast('当前阶段必需任务尚未全部完成（已完成 ' + tasks.completed + '/' + tasks.required + '）', 'error'); return }
  if (stage === 7 && !b.gateApproval) { toast('发布门控尚未确认', 'error'); return }
  if (!gatePassed(store.s, b)) { toast('门控未通过，不可推进', 'error'); return }
  b.stage = stage + 1
  b.status = statusOf(b.stage)
  log(stage === 7 ? '发布批次' : stage === 8 ? '归档批次' : '批次推进', b.no + ' → ' + STAGES[b.stage])
  await persist()
  toast(b.no + ' 已推进到 ' + STAGES[b.stage])
}

/** 定义补录：完整度即时重算 + 留痕 */
export async function saveDefinition(i: any, d: any) {
  if (!requireCan('business.definition') || !store.s.indicators.includes(i)) return
  const id = i.id
  i.unit = normalizeUnit(d.unit); i.formula = d.formula; i.explain = d.explain; i.importance = d.importance
  store.s.koujing[id] = { filter: d.filter, calc: d.calc, time: d.time, exclude: d.exclude }
  log('定义补录', id + ' 完整度 ' + defOf(i).pct + '%')
  await persist()
  toast('已补录，完整度 ' + defOf(i).pct + '%')
}

/* ==================== 易用性支撑：确认、跨页联动、批量动作 ==================== */

/** 统一二次确认；不可逆动作一律先问，确认失败返回 false 不抛异常 */
export async function confirmAction(msg: string, title = '请确认', confirmText = '确认执行') {
  const actor = currentUser.value?.id
  const role = currentRole.value
  try {
    await ElMessageBox.confirm(msg, title, {
      confirmButtonText: confirmText, cancelButtonText: '取消', type: 'warning'
    })
    if (actor === currentUser.value?.id && role === currentRole.value) return true
    toast('当前用户或角色已变化，请重新操作', 'warning')
    return false
  } catch { return false }
}

/** 跨页联动：设置筛选上下文后跳转（工作台统计卡和指标关联入口等） */
export function jumpTo(view: string, patch: Record<string, any> = {}) {
  Object.assign(store.s.ui, patch)
  go(view)
}

/** 阶段任务由负责人更新，完成、阻塞和确认均保留过程字段。 */
export async function updateBatchTask(no: string, taskId: string, patch: Record<string, any>) {
  if (!requireCan('batch.task')) return false
  const batch = store.s?.batches.find((item: any) => item.no === no)
  const task = batch?.tasks?.find((item: any) => item.id === taskId)
  if (!batch || !task) return false
  const allowed = ['status', 'assigneeId', 'note', 'evidence']
  Object.keys(patch).filter((key) => allowed.includes(key)).forEach((key) => { task[key] = String(patch[key] ?? '').trim() })
  if (task.status === '已完成') {
    task.completedBy = currentUser.value?.name || ''
    task.completedAt = new Date().toISOString()
  } else {
    task.completedBy = ''
    task.completedAt = ''
  }
  log('更新阶段任务', no + ' · ' + task.title + ' · ' + task.status)
  await persist()
  toast('阶段任务已保存')
  return true
}

export async function assignBatchResponsibility(no: string, responsible: Record<string, string>) {
  if (!requireCan('batch.task')) return false
  const batch = store.s?.batches.find((item: any) => item.no === no)
  if (!batch) return false
  batch.responsible = { business: String(responsible.business || ''), implementer: String(responsible.implementer || ''), admin: String(responsible.admin || '') }
  log('更新批次负责人', no)
  await persist()
  toast('批次负责人已保存')
  return true
}

export async function addBatchHandoff(no: string, note: string) {
  if (!requireCan('batch.task') || !String(note || '').trim()) return false
  const batch = store.s?.batches.find((item: any) => item.no === no)
  if (!batch) return false
  if (!Array.isArray(batch.handoff)) batch.handoff = []
  batch.handoff.unshift({ stage: batch.stage, stageName: STAGES[batch.stage], note: String(note).trim(), user: currentUser.value?.name || '', at: new Date().toISOString() })
  log('登记阶段交接', no + ' · ' + String(note).trim())
  await persist()
  toast('阶段交接已记录')
  return true
}

/** —— 单条动作（纯状态变更）：单条按钮与批量动作共用，保证行为一致 —— */
export function acceptOne(r: any) {
  if (!requireCan('requirement.accept') || r.status !== '待受理') return
  r.status = '已受理'
  return r.id
}

/** 过程编号分配：扫描现有 REQN- 取最大号 +1，避免「按长度自增」在导入后撞号 */
export function nextReqNo(): string {
  let max = 0
  ;(store.s?.requirements || []).forEach((r: any) => {
    const m = /^REQN-(\d+)$/.exec(String(r.id || ''))
    if (m) max = Math.max(max, Number(m[1]))
  })
  return 'REQN-' + String(max + 1).padStart(4, '0')
}

/** 落表映射过程行号：与 REQN- 同思路，不覆盖原表行号 */
export function nextMapRowNo(): string {
  let max = 0
  ;(store.s?.mappings || []).forEach((m: any) => {
    const hit = /^MAPN-(\d+)$/.exec(String(m.row || ''))
    if (hit) max = Math.max(max, Number(hit[1]))
  })
  return 'MAPN-' + String(max + 1).padStart(4, '0')
}

/** 需求转指标过程编号：与 REQN- 同思路，避免多条转指标共用「新增待编码」导致 row-key 冲突 */
export function nextNewIndNo(): string {
  let max = 0
  ;(store.s?.indicators || []).forEach((i: any) => {
    const m = /^NEW-(\d+)$/.exec(String(i.id || ''))
    if (m) max = Math.max(max, Number(m[1]))
  })
  return 'NEW-' + String(max + 1).padStart(4, '0')
}

/** 指标卡登记落表时同步映射台账；复合键 = 指标 ID + 组织维度 + 目标表。
 *  派生类型按分子/分母是否同时非空推断；本工具只登记，不执行 ETL。 */
export function upsertMappingForIndicator(i: any, f: any): 'created' | 'updated' | undefined {
  if (!requireCan('mapping.edit')) return
  const seg = String(f.target || '').split('·').map((x) => x.trim())
  const targetLevel = seg[0] && seg[0] !== '—' ? seg[0] : '—'
  const table = seg[1] && seg[1] !== '—' ? seg[1] : '—'
  const num = String(f.num || '').trim() || '—'
  const den = String(f.den || '').trim() || '—'
  const src = String(f.from || '').trim()
  const payload = {
    id: i.id, name: i.name,
    type: num !== '—' && den !== '—' ? '派生' : '原子',
    orgDims: String(f.org || '').trim() || '—',
    targetLevel, targetTable: table, targetField: String(f.field || '').trim() || '—',
    numId: num, denId: den,
    sourceTable: !src || src === '—' ? '-' : src,
    sourceField: '', note: String(f.note || ''),
    batch: String(f.batch || '').trim() || '—', cycle: i.cycle || '—'
  }
  const hit = (store.s?.mappings || []).find((m: any) =>
    m.id === i.id && String(m.orgDims) === payload.orgDims && String(m.targetTable) === table)
  if (hit) { Object.assign(hit, payload); return 'updated' }
  store.s.mappings.unshift({ row: nextMapRowNo(), ...payload })
  return 'created'
}

/** 批量导入需求（模板提报）：编号统一由系统分配，状态「待受理」，一条汇总留痕 */
export async function importRequirements(items: any[], meta: { file: string; skipped: number; failed: number }) {
  if (!requireCan('requirement.import')) return 0
  if (!items.length) { toast('没有可导入的行', 'warning'); return 0 }
  let seq = Number(nextReqNo().slice(5))
  const built = items.map((d) => ({
    id: 'REQN-' + String(seq++).padStart(4, '0'),
    row: d.row || '导入',
    name: d.name, module: d.module, batch: d.batch, unit: d.unit,
    formula: d.formula, explain: d.explain, cycle: d.cycle, dims: d.dims,
    tag: d.tag, note: d.note, status: '待受理', indicator: '', syn: ''
  }))
  store.s.requirements.unshift(...built)
  log('批量导入需求', built.length + ' 条 · ' + meta.file +
    (meta.skipped ? ' · 跳过重复 ' + meta.skipped : '') +
    (meta.failed ? ' · 拒绝 ' + meta.failed : '') +
    ' · 编号 ' + built[0].id + (built.length > 1 ? '～' + built[built.length - 1].id : ''))
  await persist()
  toast('已导入 ' + built.length + ' 条需求（待受理）')
  return built.length
}

export function toIndicatorOne(r: any) {
  if (!requireCan('requirement.convert') || r.status === '待受理' || r.status === '已转指标' || !store.s.requirements.includes(r)) return
  let hit = store.s.indicators.find((i: any) => i.name === r.name)
  if (!hit) {
    const newId = nextNewIndNo()
    hit = {
      id: newId, name: r.name, row: '新增', line: '—', unit: r.unit || '—',
      cycle: r.cycle || '—', org: r.dims || '—', other: '—', formula: r.formula || '',
      explain: '', level: '—', source: '系统生成', sourceName: '—', importance: '—',
      agg: '—', modules: r.module || '—', sourceType: '由需求转入', status: '草稿',
      target: '—', table: '—', field: '—', num: '—', den: '—', from: '—',
      script: '未登记', batch: r.batch, note: '由需求 ' + r.id + ' 转入，过程编号 ' + newId + '，待分配真实指标 ID', mapCount: 0,
      responsible: { business: '', implementer: '', technical: '', quality: '' }, version: 1, versionStatus: '当前', changes: []
    }
    store.s.indicators.unshift(hit)
  }
  r.indicator = hit.id
  r.status = '已转指标'
  return hit.id
}

/** 汇总需求批量关联：只自动处理可确定的 ID，多候选/无候选留给人工逐条确认 */
export function linkResolve(r: any): string {
  const known = new Set(store.s.indicators.map((i: any) => i.id))
  if (r.id && known.has(r.id)) return r.id
  const c = hzCandidates(store.s, r)
  return c.length === 1 ? c[0].id : ''
}
export function linkOne(r: any, id: string) {
  if (!requireCan('business.link') || !store.s.indicators.some((i: any) => i.id === id)) return false
  store.s.hzLinks[String(r.row)] = id
  return true
}
export function unlinkOne(r: any) {
  if (!requireCan('business.link')) return false
  delete store.s.hzLinks[String(r.row)]
  return true
}

export function ruleOne(i: any, f: any) {
  if (!requireCan('business.rule')) return false
  if (!store.s.issues.includes(i) || i.status !== '待裁定') return false
  i.status = '已裁定'
  i.ruling = { ...f }
  return true
}

export function closeGapOne(g: any) {
  if (!requireCan('gap.close')) return false
  g.closed = true
  return true
}

/** —— 批量动作：统一一条汇总留痕 + 一次持久化，避免几百次写盘 —— */
export async function batchAccept(rows: any[]) {
  if (!requireCan('requirement.accept')) return
  const todo = rows.filter((r) => r.status === '待受理')
  if (!todo.length) { toast('所选需求均已受理，无需重复操作', 'warning'); return }
  if (!await confirmAction('将 ' + todo.length + ' 条需求标记为「已受理」？此操作会写入操作审计。', '批量受理') || !requireCan('requirement.accept')) return
  todo.forEach(acceptOne)
  log('批量受理', todo.length + ' 条 · ' + todo.slice(0, 3).map((r) => r.id).join('、') + (todo.length > 3 ? ' 等' : ''))
  await persist()
  toast('已批量受理 ' + todo.length + ' 条')
}

export async function batchToIndicator(rows: any[]) {
  if (!requireCan('requirement.convert')) return
  const todo = rows.filter((r) => r.status !== '待受理' && r.status !== '已转指标')
  if (!todo.length) { toast('所选需求均已转指标', 'warning'); return }
  if (!await confirmAction('将 ' + todo.length + ' 条需求转入指标台账？同名指标自动复用，不新建重复实体；新指标用 NEW- 过程编号，真实 ID 仍待归口确认。', '批量转指标') || !requireCan('requirement.convert')) return
  todo.forEach(toIndicatorOne)
  log('批量转指标', todo.length + ' 条')
  await persist()
  toast('已批量转入 ' + todo.length + ' 条')
}

export async function batchLink(rows: any[]) {
  if (!requireCan('business.link')) return
  const resolved: { r: any; id: string }[] = []
  let skipped = 0
  rows.forEach((r) => {
    const id = linkResolve(r)
    if (id && !store.s.hzLinks[String(r.row)]) resolved.push({ r, id })
    else skipped++
  })
  if (!resolved.length) { toast('没有可自动确定的关联（无唯一候选或已关联），请逐条确认', 'warning'); return }
  if (!await confirmAction('自动关联 ' + resolved.length + ' 条（原表 ID 可解析或唯一候选）' + (skipped ? '，跳过 ' + skipped + ' 条需人工确认' : '') + '。多候选一律不自动拍板。', '批量关联确认') || !requireCan('business.link')) return
  resolved.forEach((x) => linkOne(x.r, x.id))
  log('批量汇总关联', resolved.length + ' 条 · 跳过待人工 ' + skipped + ' 条')
  await persist()
  toast('已关联 ' + resolved.length + ' 条' + (skipped ? '，跳过 ' + skipped + ' 条请逐条确认' : ''))
}

export async function batchUnlink(rows: any[]) {
  if (!requireCan('business.link')) return
  const hit = rows.filter((r) => store.s.hzLinks[String(r.row)])
  if (!hit.length) { toast('所选行均未关联', 'warning'); return }
  if (!await confirmAction('取消 ' + hit.length + ' 条已确认的关联？关联动作由归口部门确认，取消会一并留痕。', '取消关联') || !requireCan('business.link')) return
  hit.forEach((r) => { delete store.s.hzLinks[String(r.row)] })
  log('批量取消关联', hit.length + ' 条')
  await persist()
  toast('已取消 ' + hit.length + ' 条关联')
}

export async function batchSetStatus(rows: any[], status: string) {
  if (!requireCan('indicator.edit')) return
  if (!rows.length) { toast('请先选择指标', 'warning'); return }
  const valid = rows.filter((i) => canTransitionIndicatorStatus(i.status, status))
  if (!valid.length) { toast('所选指标没有可执行的合法状态流转', 'warning'); return }
  if (valid.length < rows.length) { toast('有 ' + (rows.length - valid.length) + ' 个指标不允许从当前状态流转，已跳过', 'warning') }
  if (!await confirmAction('将 ' + valid.length + ' 个指标状态统一改为「' + status + '」？', '批量修改状态') || !requireCan('indicator.edit')) return
  valid.forEach((i) => { i.status = status })
  log('批量修改指标状态', valid.length + ' 个 → ' + status)
  await persist()
  toast(valid.length + ' 个指标状态已改为 ' + status)
}

export async function saveIndicatorGovernance(indicator: any, input: any) {
  if (!requireCan('indicator.edit') || !indicator) return false
  const nextVersion = Number(input.version)
  if (!Number.isInteger(nextVersion) || nextVersion < Number(indicator.version || 1)) {
    toast('版本号必须是当前版本或递增的整数', 'error')
    return false
  }
  if (nextVersion > Number(indicator.version || 1) && !String(input.reason || '').trim()) {
    toast('升级指标版本时必须填写变更原因', 'error')
    return false
  }
  if (nextVersion > Number(indicator.version || 1)) {
    if (!Array.isArray(indicator.changes)) indicator.changes = []
    indicator.changes.unshift({ from: indicator.version || 1, to: nextVersion, reason: String(input.reason).trim(), impact: String(input.impact || '').trim(), user: currentUser.value?.name || '', at: new Date().toISOString() })
  }
  indicator.version = nextVersion
  indicator.versionStatus = String(input.versionStatus || '当前')
  indicator.responsible = { business: String(input.business || ''), implementer: String(input.implementer || ''), technical: String(input.technical || ''), quality: String(input.quality || '') }
  log('更新指标治理属性', indicator.id + ' · v' + nextVersion)
  await persist()
  toast('指标治理属性已保存')
  return true
}

export async function batchRule(rows: any[], f: any) {
  if (!requireCan('business.rule')) return
  const todo = rows.filter((i) => i.status === '待裁定')
  if (!todo.length) { toast('所选问题单均已裁定', 'warning'); return }
  if (!await confirmAction('用同一份结论裁定 ' + todo.length + ' 张问题单？系统只登记结论与依据，业务口径仍由人确认。', '批量裁定') || !requireCan('business.rule')) return
  todo.forEach((i) => ruleOne(i, f))
  log('批量口径裁定', todo.length + ' 张 · ' + String(f.result).slice(0, 20))
  await persist()
  toast('已批量裁定 ' + todo.length + ' 张，G1 已自动复核')
}

export async function batchCloseGaps(rows: any[]) {
  if (!requireCan('gap.close')) return
  const todo = rows.filter((g) => !g.closed)
  if (!todo.length) { toast('所选缺口均已闭环', 'warning'); return }
  if (!await confirmAction('将 ' + todo.length + ' 项数据缺口标记为「已闭环」？', '批量闭环') || !requireCan('gap.close')) return
  todo.forEach(closeGapOne)
  log('批量缺口闭环', todo.length + ' 项')
  await persist()
  toast('已闭环 ' + todo.length + ' 项')
}

export async function reset() {
  if (!requireCan('ledger.reset')) return
  if (!await confirmAction('将清空本机的全部台账状态（补录定义、口径裁定、汇总关联、核对勾选、门控证据等），恢复为原始 Excel 数据基线。此操作不可撤销，建议先「导出快照」备份。', '重置台账', '确认重置') || !requireCan('ledger.reset')) return
  await api.clearState()
  store.s = seedState(store.data)
  store.s.ui.view = store.view
  await persist()
  toast('已恢复原始 Excel 数据基线')
}
