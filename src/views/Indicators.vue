<script setup lang="ts">
import { computed, ref } from 'vue'
import { store, can, requireCan, saveDefinition, log, persist, toast, batchSetStatus, upsertMappingForIndicator, saveIndicatorGovernance } from '../store'
import { defOf, defStats, baselineFacts, coverageOf, isQueryOnly } from '../core/rules.js'
import { accessUsers } from '../access'
import { useTable, match } from '../core/useTable'
import TableFooter from '../components/TableFooter.vue'
import DetailDrawer from '../components/DetailDrawer.vue'
import UnitSelect from '../components/UnitSelect.vue'
import { unitOptions } from '../core/unitOptions'

const S = computed(() => store.s)
const D = computed(() => store.data)
const defDlg = ref(false)
const mapDlg = ref(false)
const addDlg = ref(false)
const dlg = ref(false)
const cur = ref<any>(null)
const form = ref<any>({})
const addForm = ref<any>({})
const quick = computed({
  get: () => S.value.ui.indQuick || '全部',
  set: (v: string) => { S.value.ui.indQuick = v; void persist() }
})
const batchStatus = ref('已登记')
const governanceDlg = ref(false)

const ds = computed(() => defStats(S.value, D.value))
const f = computed(() => baselineFacts(D.value))
const unitOpts = computed(() => unitOptions(S.value.requirements, S.value.indicators))
const srcOpts = computed(() => ['全部来源类型', ...[...new Set(S.value.indicators.map((i: any) => i.source).filter(Boolean))].sort()])
const aggOpts = computed(() => ['全部聚合类型', ...[...new Set(S.value.indicators.map((i: any) => i.agg).filter(Boolean))].sort()])
const statusOpts = computed(() => ['全部状态', ...[...new Set(S.value.indicators.map((i: any) => i.status).filter(Boolean))].sort()])
const realIds = computed(() => D.value.idList.map((x: any) => x.id))
const list = computed(() => S.value.indicators.filter((i: any) => {
  if (S.value.ui.indSource !== '全部来源类型' && i.source !== S.value.ui.indSource) return false
  if (S.value.ui.indAgg !== '全部聚合类型' && i.agg !== S.value.ui.indAgg) return false
  if (S.value.ui.indStatus && S.value.ui.indStatus !== '全部状态' && i.status !== S.value.ui.indStatus) return false
  if (!match(S.value.ui.indQ, i.id, i.name, i.formula, i.explain, i.table, i.field, i.modules, i.sourceName)) return false
  if (quick.value === '公式待补' && i.formula) return false
  if (quick.value === '解释待补' && i.explain) return false
  if (quick.value === '完整度低于60%' && defOf(i).pct >= 60) return false
  if (quick.value === '含年累月' && !isQueryOnly(i)) return false
  return true
}))
const cols = [
  { label: '指标 ID', prop: 'id' }, { label: '名称', prop: 'name' },
  { label: '数据来源', prop: 'source' }, { label: '聚合', prop: 'agg' },
  { label: '周期', prop: 'cycle' }, { label: '组织维度', prop: 'org' },
  { label: '落表', prop: 'table' }, { label: '状态', prop: 'status' },
  { label: '单位', prop: 'unit' }, { label: '公式', prop: 'formula' },
  { label: '解释', prop: 'explain' }, { label: '重要性', prop: 'importance' },
  { label: '分子/分母', prop: (i: any) => (i.num || '') + ' / ' + (i.den || '') },
  { label: '目标字段', prop: 'field' }, { label: '定义完整度', prop: (i: any) => defOf(i).pct + '%' }
]
const tableRef = ref<any>(null)
const t = useTable(() => list.value, () => S.value.ui, cols, '指标台账-筛选结果.csv', tableRef)
const { page, size, maxPage, paged, range, targetCount, excludedCount, targets, allFiltered } = t

const detailFields = computed(() => !cur.value ? [] : [
  { label: '指标 ID', value: cur.value.id, mono: true },
  { label: '状态', value: cur.value.status },
  { label: '指标名称', value: cur.value.name, wide: true },
  { label: '单位', value: cur.value.unit },
  { label: '周期', value: cur.value.cycle },
  { label: '数据来源', value: cur.value.source },
  { label: '来源名称', value: cur.value.sourceName },
  { label: '汇总方式', value: cur.value.agg },
  { label: '重要性 / 级别', value: (cur.value.importance || '—') + ' / ' + (cur.value.level || '—') },
  { label: '组织维度', value: cur.value.org },
  { label: '其他维度', value: cur.value.other },
  { label: '来源模块（多选）', value: cur.value.modules, wide: true },
  { label: '指标公式（原表原文）', value: cur.value.formula || '（原表为空）', wide: true },
  { label: '指标解释（原表原文）', value: cur.value.explain || '（原表为空）', wide: true },
  { label: '分子 / 分母', value: (cur.value.num || '—') + ' / ' + (cur.value.den || '—'), mono: true },
  { label: '目标层 / 表', value: cur.value.target, mono: true },
  { label: '目标字段', value: cur.value.field, mono: true },
  { label: '脚本路径（仅登记）', value: cur.value.script, wide: true },
  { label: '备注', value: cur.value.note || '—', wide: true },
  { label: '原表位置', value: '指标梳理 第 ' + cur.value.row + ' 行', mono: true }
])
const kou = computed(() => cur.value ? (S.value.koujing[cur.value.id] || {}) : {})
const governanceForm = ref<any>({})
const users = computed(() => accessUsers.value || [])

function resetFilters() {
  Object.assign(S.value.ui, { indSource: '全部来源类型', indAgg: '全部聚合类型', indStatus: '全部状态', indQ: '' })
  quick.value = '全部'
  void persist()
}
function onRowClick(row: any, col: any) { if (col?.type !== 'selection') openDetail(row) }
function openDetail(i: any) { cur.value = i; dlg.value = true }
function openGovernance(i: any) {
  cur.value = i
  governanceForm.value = { version: i.version || 1, versionStatus: i.versionStatus || '当前', business: i.responsible?.business || '', implementer: i.responsible?.implementer || '', technical: i.responsible?.technical || '', quality: i.responsible?.quality || '', reason: '', impact: '' }
  governanceDlg.value = true
}
async function doGovernance() {
  if (await saveIndicatorGovernance(cur.value, governanceForm.value)) governanceDlg.value = false
}

function openDef(i: any) {
  cur.value = i
  const k = S.value.koujing[i.id] || {}
  form.value = { unit: i.unit === '—' ? '' : i.unit, formula: i.formula || '', explain: i.explain || '', importance: i.importance === '—' ? '' : i.importance, filter: k.filter || '', calc: k.calc || '', time: k.time || '', exclude: k.exclude || '' }
  defDlg.value = true
}
function doDef() {
  if (!requireCan('business.definition')) return
  void saveDefinition(cur.value, form.value)
  defDlg.value = false
}

function openMap(i: any) {
  cur.value = i
  form.value = { target: i.target, org: i.org, field: i.field, num: i.num, den: i.den, from: i.from, script: i.script === '未登记' || i.script === '未登记（本工具不执行 ETL）' ? '' : i.script, batch: i.batch, status: i.status, note: i.note === '主表已登记，来源映射无记录' ? '' : i.note }
  mapDlg.value = true
}
function doMap() {
  if (!requireCan('mapping.edit')) return
  const i = cur.value
  if (isQueryOnly(i) && form.value.target && form.value.target !== '—' && !/查询端|不落表/.test(form.value.note || '')) {
    toast('年累月为查询端窗口累计、不落表；如确需登记请在口径备注注明「查询端 / 不落表」', 'error')
    return
  }
  const table = String(form.value.target || '').indexOf('·') >= 0 ? String(form.value.target).split('·')[1].trim() : '—'
  const mode = upsertMappingForIndicator(i, form.value)
  if (!mode) return
  const { status, ...mapping } = form.value
  Object.assign(i, mapping, { table })
  if (can('indicator.edit')) i.status = status
  log('落表登记', i.id + ' ' + form.value.target + ' · 映射' + (mode === 'created' ? '新增' : '更新'))
  mapDlg.value = false
  void persist()
  toast(i.id + ' 指标卡与落表映射已保存（派生体检 / 交付单同步）')
}

function openAdd() {
  addForm.value = { id: '', name: '', source: Object.keys(D.value.indSource)[0], agg: Object.keys(D.value.indAgg)[0], cycle: D.value.enums.cycle[0].value, org: '省公司、市公司' }
  addDlg.value = true
}
function doAdd() {
  if (!requireCan('indicator.edit')) return
  if (!addForm.value.id || !addForm.value.name) { toast('指标 ID 与名称必填', 'error'); return }
  if (!realIds.value.includes(addForm.value.id)) { toast('指标 ID 不在真实 ID 清单中，禁止手写编号', 'error'); return }
  if (S.value.indicators.some((i: any) => i.id === addForm.value.id)) { toast('指标 ID 已存在', 'error'); return }
  S.value.indicators.unshift({ id: addForm.value.id, name: addForm.value.name, row: '新增', line: '—', unit: '—', cycle: addForm.value.cycle, org: addForm.value.org, other: '—', formula: '', explain: '', level: '—', source: addForm.value.source, sourceName: '—', importance: '—', agg: addForm.value.agg, modules: '—', sourceType: '新增', status: '草稿', target: '—', table: '—', field: '—', num: '—', den: '—', from: '—', script: '未登记', batch: '—', note: '手工新增', mapCount: 0, responsible: { business: '', implementer: '', technical: '', quality: '' }, version: 1, versionStatus: '当前', changes: [] })
  log('新增指标', addForm.value.id)
  addDlg.value = false
  void persist()
  toast('指标 ' + addForm.value.id + ' 已建立')
}
function doExport() {
  if (!t.doExport()) { toast('当前筛选结果为空，无可导出数据', 'warning'); return }
  log('导出指标台账筛选结果', list.value.length + ' 个')
  toast('已导出 ' + list.value.length + ' 个指标（含完整度与公式口径）')
}
function closeAndDef(i: any) { dlg.value = false; openDef(i) }
function closeAndMap(i: any) { dlg.value = false; openMap(i) }
function applyBatchStatus() { batchSetStatus(targets.value, batchStatus.value) }
</script>

<template>
  <div class="page-head">
    <h2>指标与落表</h2>
    <span class="desc">{{ S.indicators.length }} 个命名指标 · {{ f.indicatorsWithId }} 带 ID · {{ f.indicatorNoId }} 个 ID 空</span>
    <div class="actions"><el-button size="small" type="primary" :disabled="!can('indicator.edit')" @click="openAdd">+ 新增指标</el-button></div>
  </div>

  <div class="card">
    <h3>定义完整度 <span class="hint">指标治理的核心资产，补录后即时重算并留痕</span></h3>
    <div class="defcard">
      <div class="dc">公式待补<b>{{ ds.formula }}</b></div>
      <div class="dc">解释待补<b>{{ ds.explain }}</b></div>
      <div class="dc">完整度 ≥80%<b>{{ ds.good }}</b></div>
      <div class="dc">命名指标<b>{{ ds.total }}</b></div>
    </div>
    <div class="muted" style="font-size:11.5px">按 {{ ds.total }} 个命名指标统计；按 {{ ds.rawTotal }} 条原始行（含 1 条无名空行）为公式 {{ ds.rawFormula }} / 解释 {{ ds.rawExplain }}。点击指标行可查看完整定义卡与口径四要素。</div>
  </div>

  <div class="filters">
    <el-select v-model="S.ui.indSource" size="small" style="width:160px"><el-option v-for="x in srcOpts" :key="x" :label="x" :value="x" /></el-select>
    <el-select v-model="S.ui.indAgg" size="small" style="width:145px"><el-option v-for="x in aggOpts" :key="x" :label="x" :value="x" /></el-select>
    <el-select v-model="S.ui.indStatus" size="small" style="width:130px"><el-option v-for="x in statusOpts" :key="x" :label="x" :value="x" /></el-select>
    <el-select v-model="quick" size="small" style="width:165px">
      <el-option v-for="x in ['全部', '公式待补', '解释待补', '完整度低于60%', '含年累月']" :key="x" :label="x === '全部' ? '全部指标' : x" :value="x" />
    </el-select>
    <el-input v-model="S.ui.indQ" size="small" placeholder="搜索 ID / 名称 / 公式 / 落表 / 模块" style="width:250px" clearable />
    <el-button size="small" @click="resetFilters">重置</el-button>
  </div>

  <div class="card">
    <el-table
      ref="tableRef" :data="paged" size="small" stripe row-key="id"
      row-class-name="clickable-row" @row-click="onRowClick"
      @selection-change="t.onSelectionChange">
      <el-table-column type="selection" width="42" reserve-selection />
      <el-table-column prop="id" label="指标 ID" width="210" class-name="mono" show-overflow-tooltip />
      <el-table-column prop="name" label="名称" min-width="150" show-overflow-tooltip />
      <el-table-column prop="source" label="数据来源" width="105" />
      <el-table-column prop="agg" label="聚合" width="75" />
      <el-table-column prop="cycle" label="周期" width="130" show-overflow-tooltip />
      <el-table-column prop="org" label="组织维度" width="150" show-overflow-tooltip />
      <el-table-column prop="table" label="落表" width="150" class-name="mono" show-overflow-tooltip />
      <el-table-column prop="status" label="状态" width="90" />
      <el-table-column label="操作" width="220" fixed="right" class-name="indicator-action-cell">
        <template #default="{ row }">
          <div class="indicator-actions">
            <el-button size="small" link type="primary" @click.stop="openDetail(row)">定义卡</el-button>
            <el-button size="small" link :disabled="!can('business.definition')" @click.stop="openDef(row)">补录</el-button>
            <el-button size="small" link :disabled="!can('indicator.edit')" @click.stop="openGovernance(row)">治理</el-button>
          </div>
        </template>
      </el-table-column>
      <template #empty>
        <div class="empty-box"><span class="t">当前筛选条件下没有指标</span><el-button size="small" @click="resetFilters">重置筛选</el-button></div>
      </template>
    </el-table>

    <TableFooter
      :page="page" :max-page="maxPage" :size="size" :total="list.length" :range="range"
      :target-count="targetCount" :all-filtered="allFiltered" :excluded-count="excludedCount"
      @update:page="t.setPage" @update:size="t.setSize"
      @clear="t.clearSel" @export="doExport" @reset="resetFilters"
      @select-page="t.selectPage" @select-all-filtered="t.selectAllFiltered">
      <template #actions>
        <el-select v-model="batchStatus" size="small" style="width:120px" :disabled="!targetCount">
          <el-option v-for="x in ['草稿', '待审核', '待补源', '已登记', '变更中', '已停用']" :key="x" :label="x" :value="x" />
        </el-select>
        <el-button size="small" type="primary" :disabled="!targetCount || !can('indicator.edit')" @click="applyBatchStatus">批量改状态</el-button>
      </template>
    </TableFooter>
  </div>

  <DetailDrawer v-model="dlg" :title="cur?.name || '指标定义卡'" :subtitle="(cur?.id || '') + ' · 指标梳理 第 ' + (cur?.row || '') + ' 行'" :fields="detailFields">
    <template #extra>
      <div class="defcard" v-if="cur">
        <div class="dc">定义完整度<b>{{ defOf(cur).pct }}%</b><div class="meter" :class="{ low: defOf(cur).pct < 60 }"><i :style="{ width: defOf(cur).pct + '%' }"></i></div></div>
        <div class="dc">待补字段<b style="font-size:11.5px">{{ defOf(cur).missing.join('、') || '无' }}</b></div>
        <div class="dc">维度覆盖<b style="font-size:11.5px">{{ coverageOf(S, cur.id) }}</b></div>
        <div class="dc">周期口径<b style="font-size:11.5px">{{ isQueryOnly(cur) ? '含年累月 · 查询端累计不落表' : (cur.cycle || '—') }}</b></div>
      </div>
      <div class="kou" v-if="cur">
        <div v-for="(lab, k) in { filter: '① 过滤条件', calc: '② 换算规则', time: '③ 时间口径', exclude: '④ 排除项' }" :key="k"><b>{{ lab }}：</b>{{ kou[k] || '—' }}</div>
      </div>
    </template>
    <template #actions>
      <el-button size="small" :disabled="!can('business.definition')" @click="closeAndDef(cur)">补录定义 / 口径四要素</el-button>
      <el-button size="small" :disabled="!can('indicator.edit')" @click="dlg = false; openGovernance(cur)">责任人 / 版本</el-button>
      <el-button size="small" type="primary" :disabled="!can('mapping.edit')" @click="closeAndMap(cur)">登记落表映射</el-button>
      <span class="spacer"></span>
      <el-button size="small" @click="dlg = false">关闭</el-button>
    </template>
  </DetailDrawer>

  <el-dialog v-model="governanceDlg" :title="'指标治理属性 · ' + (cur?.id || '')" width="650px">
    <el-form label-width="130px" size="small">
      <el-form-item label="当前版本"><el-input-number v-model="governanceForm.version" :min="cur?.version || 1" /></el-form-item>
      <el-form-item label="版本状态"><el-select v-model="governanceForm.versionStatus"><el-option label="当前" value="当前" /><el-option label="历史" value="历史" /><el-option label="待生效" value="待生效" /></el-select></el-form-item>
      <el-form-item v-for="item in [{ key: 'business', label: '业务负责人' }, { key: 'implementer', label: '数据负责人' }, { key: 'technical', label: '技术负责人' }, { key: 'quality', label: '质量负责人' }]" :key="item.key" :label="item.label"><el-select v-model="governanceForm[item.key]" filterable clearable style="width:100%"><el-option v-for="user in users" :key="user.id" :label="user.name" :value="user.id" /></el-select></el-form-item>
      <el-form-item label="变更原因"><el-input v-model="governanceForm.reason" type="textarea" :rows="2" placeholder="升级版本时必填" /></el-form-item>
      <el-form-item label="影响范围"><el-input v-model="governanceForm.impact" type="textarea" :rows="2" placeholder="关联批次、报表或下游应用" /></el-form-item>
    </el-form>
    <div v-if="cur?.changes?.length" class="mini-list"><div v-for="change in cur.changes.slice(0, 5)" :key="change.at">v{{ change.from }} → v{{ change.to }} · {{ change.reason }} <span class="muted">{{ change.user }} · {{ new Date(change.at).toLocaleString('zh-CN', { hour12: false }) }}</span></div></div>
    <template #footer><el-button @click="governanceDlg = false">取消</el-button><el-button type="primary" :disabled="!can('indicator.edit')" @click="doGovernance">保存治理属性</el-button></template>
  </el-dialog>

  <el-dialog v-model="defDlg" :title="'定义补录与口径要素 · ' + (cur?.id || '')" width="660px">
    <el-form label-width="120px" size="small">
      <el-form-item label="单位"><UnitSelect v-model="form.unit" :options="unitOpts" /></el-form-item>
      <el-form-item label="指标公式"><el-input v-model="form.formula" type="textarea" :rows="2" placeholder="原表口径优先照录" /></el-form-item>
      <el-form-item label="指标解释"><el-input v-model="form.explain" type="textarea" :rows="2" /></el-form-item>
      <el-form-item label="重要性"><el-select v-model="form.importance" style="width:100%"><el-option v-for="x in ['', '一级指标', '二级指标', '三级指标']" :key="x" :label="x || '（空）'" :value="x" /></el-select></el-form-item>
      <el-form-item label="① 过滤条件"><el-input v-model="form.filter" placeholder="如 is_main=1、price_type_code=01" /></el-form-item>
      <el-form-item label="② 换算规则"><el-input v-model="form.calc" placeholder="如 万支÷5=箱" /></el-form-item>
      <el-form-item label="③ 时间口径"><el-input v-model="form.time" placeholder="自然月 / 年累月不落表" /></el-form-item>
      <el-form-item label="④ 排除项"><el-input v-model="form.exclude" placeholder="如不含雪茄、罚没烟口径" /></el-form-item>
    </el-form>
    <template #footer><el-button @click="defDlg = false">取消</el-button><el-button type="primary" :disabled="!can('business.definition')" @click="doDef">保存并留痕</el-button></template>
  </el-dialog>

  <el-dialog v-model="mapDlg" :title="'落表映射登记 · ' + (cur?.id || '')" width="620px">
    <div v-if="cur && isQueryOnly(cur)" class="notice err">该指标周期含「年累月」，按口径为查询端窗口累计、<b>不落表</b>；如确需登记，请在口径备注注明「查询端 / 不落表」。</div>
    <el-form label-width="140px" size="small">
      <el-form-item label="目标层 / 表"><el-input v-model="form.target" placeholder="DWS · tdws_sal_prov_m" /></el-form-item>
      <el-form-item label="组织维度（主键之一）"><el-input v-model="form.org" /></el-form-item>
      <el-form-item label="目标字段"><el-input v-model="form.field" /></el-form-item>
      <el-form-item label="分子 / 分母 ID"><el-input v-model="form.num" /><el-input v-model="form.den" style="margin-top:4px" /></el-form-item>
      <el-form-item label="来源表"><el-input v-model="form.from" /></el-form-item>
      <el-form-item label="脚本路径（仅登记）"><el-input v-model="form.script" /></el-form-item>
      <el-form-item label="所属 HZ 批次"><el-input v-model="form.batch" /></el-form-item>
      <el-form-item label="状态" v-if="can('indicator.edit')"><el-select v-model="form.status" style="width:100%"><el-option v-for="x in ['草稿', '待审核', '待补源', '已登记', '变更中', '已停用']" :key="x" :label="x" :value="x" /></el-select></el-form-item>
      <el-form-item label="口径备注"><el-input v-model="form.note" type="textarea" :rows="2" /></el-form-item>
    </el-form>
    <template #footer><el-button @click="mapDlg = false">取消</el-button><el-button type="primary" :disabled="!can('mapping.edit')" @click="doMap">保存</el-button></template>
  </el-dialog>

  <el-dialog v-model="addDlg" title="新增指标（ID 必须取自真实 ID 清单）" width="560px">
    <div class="notice info">指标 ID 从基线 <span class="mono">idList</span>（{{ D.idList.length }} 个真实 ID）中选取，禁止手工编写不存在的编号。</div>
    <el-form label-width="110px" size="small">
      <el-form-item label="指标 ID"><el-select v-model="addForm.id" filterable style="width:100%"><el-option v-for="x in realIds" :key="x" :label="x" :value="x" /></el-select></el-form-item>
      <el-form-item label="指标名称"><el-input v-model="addForm.name" /></el-form-item>
      <el-form-item label="数据来源"><el-select v-model="addForm.source" style="width:100%"><el-option v-for="x in Object.keys(D.indSource)" :key="x" :label="x" :value="x" /></el-select></el-form-item>
      <el-form-item label="汇总方式"><el-select v-model="addForm.agg" style="width:100%"><el-option v-for="x in Object.keys(D.indAgg)" :key="x" :label="x" :value="x" /></el-select></el-form-item>
      <el-form-item label="周期"><el-select v-model="addForm.cycle" style="width:100%"><el-option v-for="x in D.enums.cycle" :key="x.value" :label="x.value" :value="x.value" /></el-select></el-form-item>
      <el-form-item label="组织维度"><el-input v-model="addForm.org" /></el-form-item>
    </el-form>
    <template #footer><el-button @click="addDlg = false">取消</el-button><el-button type="primary" :disabled="!can('indicator.edit')" @click="doAdd">建立</el-button></template>
  </el-dialog>
</template>
