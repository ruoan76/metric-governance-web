<script setup lang="ts">
import { computed, ref } from 'vue'
import { store, can, requireCan, log, persist, toast, acceptOne, toIndicatorOne, batchAccept, batchToIndicator, jumpTo, nextReqNo } from '../store'
import { useTable, match } from '../core/useTable'
import TableFooter from '../components/TableFooter.vue'
import DetailDrawer from '../components/DetailDrawer.vue'
import ReqImport from '../components/ReqImport.vue'
import UnitSelect from '../components/UnitSelect.vue'
import { unitOptions, normalizeUnit } from '../core/unitOptions'
import { can as hasPermission } from '../access'

const S = computed(() => store.s)
const D = computed(() => store.data)
const showSyn = ref(false)
const synQ = ref('')
const synAll = ref(false)
const addDlg = ref(false)
const form = ref<any>({})
const dlg = ref(false)
const cur = ref<any>(null)
const editDlg = ref(false)

const batchOpts = computed(() => ['全部批次', ...Object.keys(D.value.reqBatches)])
const moduleOpts = computed(() => ['全部模块', ...Object.keys(D.value.reqModules)])
const unitOpts = computed(() => unitOptions(S.value.requirements, S.value.indicators))
const list = computed(() => S.value.requirements.filter((r: any) =>
  (S.value.ui.reqBatch === '全部批次' || r.batch === S.value.ui.reqBatch) &&
  (S.value.ui.reqModule === '全部模块' || r.module === S.value.ui.reqModule) &&
  (S.value.ui.reqStatus === '全部状态' || r.status === S.value.ui.reqStatus) &&
  match(S.value.ui.reqQ, r.id, r.name, r.note, r.formula, r.unit, r.cycle)
))
const synList = computed(() => {
  const arr = S.value.synPairs.filter((p: any) => match(synQ.value, p.std, p.b, p.a))
  return synAll.value ? arr : arr.slice(0, 30)
})
const cols = [
  { label: '编号', prop: 'id' }, { label: '指标需求名称', prop: 'name' },
  { label: '模块', prop: 'module' }, { label: '批次', prop: 'batch' },
  { label: '单位', prop: 'unit' }, { label: '计算公式', prop: 'formula' },
  { label: '周期', prop: 'cycle' }, { label: '组织维度', prop: 'dims' },
  { label: '备注', prop: 'note' }, { label: '状态', prop: 'status' },
  { label: '关联指标', prop: 'indicator' }
]
const tableRef = ref<any>(null)
const t = useTable(() => list.value, () => S.value.ui, cols, '需求池-筛选结果.csv', tableRef)
const { page, size, maxPage, paged, range, targetCount, excludedCount, targets, allFiltered } = t

const detailFields = computed(() => !cur.value ? [] : [
  { label: '编号', value: cur.value.id, mono: true },
  { label: '状态', value: cur.value.status },
  { label: '指标需求名称', value: cur.value.name, wide: true },
  { label: '来源模块', value: cur.value.module },
  { label: '所属批次', value: cur.value.batch, mono: true },
  { label: '单位', value: cur.value.unit },
  { label: '周期', value: cur.value.cycle },
  { label: '计算公式（原表原文）', value: cur.value.formula || '（原表为空）', wide: true },
  { label: '指标解释', value: cur.value.explain || '（原表为空）', wide: true },
  { label: '组织维度', value: cur.value.dims },
  { label: '备注 / 待办原文', value: cur.value.note || '（原表为空）', wide: true },
  { label: '原表位置', value: '模块指标需求 第 ' + cur.value.row + ' 行', mono: true },
  { label: '已关联指标', value: cur.value.indicator || '尚未转入指标', mono: true }
])

function resetFilters() {
  Object.assign(S.value.ui, { reqBatch: '全部批次', reqModule: '全部模块', reqStatus: '全部状态', reqQ: '' })
  void persist()
}
function onRowClick(row: any, col: any) { if (col?.type !== 'selection') openDetail(row) }
function openDetail(r: any) { cur.value = r; dlg.value = true }
function openEdit(r: any) {
  cur.value = r
  form.value = { name: r.name || '', module: r.module || '', batch: r.batch || '', unit: normalizeUnit(r.unit), formula: r.formula || '', explain: r.explain || '', cycle: r.cycle || '', dims: r.dims || '', tag: r.tag || '', note: r.note || '' }
  editDlg.value = true
}
async function saveEdit() {
  if (!requireCan('requirement.edit') || !cur.value) return
  if (!String(form.value.name || '').trim() || !form.value.batch) { toast('需求名称和批次必填', 'error'); return }
  const before = { ...cur.value }
  form.value.unit = normalizeUnit(form.value.unit)
  Object.assign(cur.value, form.value)
  log('维护需求字段', cur.value.id + ' · ' + cur.value.name)
  try {
    await persist()
    editDlg.value = false
    toast('需求字段已保存')
  } catch (error) {
    Object.assign(cur.value, before)
    toast(error instanceof Error ? error.message : '需求字段保存失败', 'error')
  }
}

function acceptReq(r: any) {
  if (r.status !== '待受理') { toast(r.id + ' 当前状态为「' + r.status + '」，无需重复受理', 'warning'); return }
  if (!acceptOne(r)) return
  log('需求受理', r.id + ' ' + r.name)
  void persist()
  toast(r.id + ' 已受理')
}
function toIndicator(r: any) {
  const id = toIndicatorOne(r)
  if (!id) return
  log('需求转指标', r.id + ' → ' + id)
  void persist()
  toast('已转入指标台账：' + id + '（过程编号，真实指标 ID 待归口确认）')
}
function openAdd() {
  form.value = { name: '', module: Object.keys(D.value.reqModules)[0], batch: Object.keys(D.value.reqBatches)[0], unit: '', formula: '', cycle: '自然月、年累月', dims: '省公司、市公司', note: '' }
  addDlg.value = true
}
function doAdd() {
  if (!requireCan('requirement.create')) return
  if (!form.value.name) { toast('指标名称必填', 'error'); return }
  const id = nextReqNo()
  S.value.requirements.unshift({ id, row: '新增', name: form.value.name, module: form.value.module, batch: form.value.batch, unit: normalizeUnit(form.value.unit), formula: form.value.formula, explain: '', cycle: form.value.cycle, dims: form.value.dims, tag: '', note: form.value.note, status: '待受理', indicator: '', syn: '' })
  log('新增需求', id + ' ' + form.value.name)
  addDlg.value = false
  void persist()
  toast('需求 ' + id + ' 已建立（过程编号，非原表实体）')
}
function mergeSyn(p: any) {
  if (!requireCan('requirement.merge')) return
  p.status = '已归并'
  log('同义归并', p.std + ' ← ' + p.b)
  void persist()
  toast('已标记归并：' + p.std)
}
function doExport() {
  if (!t.doExport()) { toast('当前筛选结果为空，无可导出数据', 'warning'); return }
  log('导出需求池筛选结果', list.value.length + ' 条')
  toast('已导出 ' + list.value.length + ' 条（当前筛选全量，非仅本页）')
}
function viewIndicator(r: any) {
  if (!r.indicator) { toast('该需求尚未关联指标', 'warning'); return }
  dlg.value = false
  jumpTo('indicators', { indQ: r.indicator, indSource: '全部来源类型', indAgg: '全部聚合类型', indStatus: '全部状态' })
}
</script>

<template>
  <div class="page-head">
    <h2>需求池</h2>
    <span class="desc">{{ D.requirements.length }} 条业务需求 · 当前筛选 {{ list.length }} 条</span>
    <div class="actions">
      <ReqImport v-if="hasPermission('requirement.import')" />
      <el-button size="small" @click="showSyn = !showSyn">查重 / 同义候选</el-button>
      <el-button size="small" type="primary" :disabled="!can('requirement.create')" @click="openAdd">+ 新增需求</el-button>
    </div>
  </div>

  <div class="notice info">需求条目原表无编号，<span class="mono">REQ-行号</span> 由导出脚本按行号生成，仅供定位；手工新增与批量导入统一用 <span class="mono">REQN-</span> 过程编号，不冒充原表实体。<b>批量提报请先「下载模板」，一次可导入多条</b>；点击任意行可查看完整明细（公式、备注不再被截断）。</div>

  <div class="filters">
    <el-select v-model="S.ui.reqBatch" size="small" style="width:200px"><el-option v-for="x in batchOpts" :key="x" :label="x" :value="x" /></el-select>
    <el-select v-model="S.ui.reqModule" size="small" style="width:150px"><el-option v-for="x in moduleOpts" :key="x" :label="x" :value="x" /></el-select>
    <el-select v-model="S.ui.reqStatus" size="small" style="width:140px">
      <el-option v-for="x in ['全部状态', '待受理', '已受理', '已转指标']" :key="x" :label="x" :value="x" />
    </el-select>
    <el-input v-model="S.ui.reqQ" size="small" placeholder="搜索编号 / 名称 / 公式 / 备注（不区分大小写）" style="width:290px" clearable />
    <el-button size="small" @click="resetFilters">重置</el-button>
  </div>

  <div v-if="showSyn" class="card">
    <h3>同义候选与别名检索 <span class="hint">真实同义清单 {{ S.synPairs.length }} 条，可按标准名或别名检索</span></h3>
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
      <el-input v-model="synQ" size="small" placeholder="输入标准名或别名" style="width:260px" clearable />
      <span class="muted">匹配 {{ synList.length }} / {{ S.synPairs.length }} 条</span>
      <el-button size="small" link type="primary" @click="synAll = !synAll">{{ synAll ? '仅看前 30 条' : '显示全部 ' + S.synPairs.length + ' 条' }}</el-button>
    </div>
    <div class="mini-list" style="max-height:330px;overflow:auto">
      <div v-for="(p, i) in synList" :key="i">
        <el-tag size="small" :type="p.status === '已归并' ? 'success' : 'info'">{{ p.status }}</el-tag>
        <span class="t"><b>{{ p.std }}</b>　<span class="muted">{{ p.b || '（无别名）' }}</span></span>
        <el-button size="small" link :disabled="!can('requirement.merge')" @click="mergeSyn(p)">标记归并</el-button>
      </div>
      <div v-if="!synList.length" class="muted">没有匹配的同义词</div>
    </div>
  </div>

  <div class="card">
    <el-table
      ref="tableRef" :data="paged" size="small" stripe row-key="id"
      row-class-name="clickable-row" @row-click="onRowClick"
      @selection-change="t.onSelectionChange">
      <el-table-column type="selection" width="42" reserve-selection />
      <el-table-column prop="id" label="编号" width="220" class-name="mono req-id-cell" show-overflow-tooltip />
      <el-table-column prop="name" label="指标需求名称" min-width="190" show-overflow-tooltip />
      <el-table-column prop="module" label="模块" width="110" />
      <el-table-column prop="batch" label="批次" width="175" class-name="mono" />
      <el-table-column prop="unit" label="单位" width="70" />
      <el-table-column prop="formula" label="计算公式" min-width="200" show-overflow-tooltip />
      <el-table-column prop="status" label="状态" width="100" />
      <el-table-column label="操作" width="230" fixed="right">
        <template #default="{ row }">
          <el-button size="small" link @click.stop="openDetail(row)">明细</el-button>
          <el-button size="small" link :disabled="!can('requirement.edit')" @click.stop="openEdit(row)">维护</el-button>
          <el-button size="small" link :disabled="!can('requirement.accept') || row.status !== '待受理'" @click.stop="acceptReq(row)">受理</el-button>
          <el-button size="small" link type="primary" :disabled="!can('requirement.convert') || row.status === '待受理' || row.status === '已转指标'" @click.stop="toIndicator(row)">转指标</el-button>
        </template>
      </el-table-column>
      <template #empty>
        <div class="empty-box"><span class="t">当前筛选条件下没有需求</span><el-button size="small" @click="resetFilters">重置筛选</el-button></div>
      </template>
    </el-table>

    <TableFooter
      :page="page" :max-page="maxPage" :size="size" :total="list.length" :range="range"
      :target-count="targetCount" :all-filtered="allFiltered" :excluded-count="excludedCount"
      @update:page="t.setPage" @update:size="t.setSize"
      @clear="t.clearSel" @export="doExport" @reset="resetFilters"
      @select-page="t.selectPage" @select-all-filtered="t.selectAllFiltered">
      <template #actions>
        <el-button size="small" type="primary" :disabled="!targetCount || !can('requirement.accept')" @click="batchAccept(targets)">批量受理</el-button>
        <el-button size="small" type="primary" :disabled="!targetCount || !can('requirement.convert')" @click="batchToIndicator(targets)">批量转指标</el-button>
      </template>
    </TableFooter>
    <div class="muted" style="margin-top:4px;font-size:11.5px">转指标时若已有同名指标直接复用，不新建重复实体；导出的是当前筛选全量，不受分页影响。</div>
  </div>

  <DetailDrawer v-model="dlg" :title="cur?.name || '需求明细'" :subtitle="'编号 ' + (cur?.id || '') + ' · 字段照录原表，完整展示不被截断'" :fields="detailFields">
    <template #actions>
      <el-button size="small" :disabled="!can('requirement.edit')" @click="dlg = false; openEdit(cur)">维护字段</el-button>
      <el-button size="small" :disabled="!can('requirement.accept') || cur?.status !== '待受理'" @click="acceptReq(cur)">受理此需求</el-button>
      <el-button size="small" type="primary" :disabled="!can('requirement.convert') || cur?.status === '待受理' || cur?.status === '已转指标'" @click="toIndicator(cur)">转入指标台账</el-button>
      <el-button size="small" @click="viewIndicator(cur)">查看关联指标</el-button>
      <span class="spacer"></span>
      <el-button size="small" @click="dlg = false">关闭</el-button>
    </template>
  </DetailDrawer>

  <el-dialog v-model="editDlg" :title="'维护需求字段 · ' + (cur?.id || '')" width="680px">
    <div class="notice info">可维护需求业务字段。编号、原表行号、状态流转和指标关联由对应业务动作管理。</div>
    <el-form label-width="110px" size="small">
      <el-form-item label="指标需求名称"><el-input v-model="form.name" /></el-form-item>
      <el-form-item label="模块"><el-select v-model="form.module" filterable style="width:100%"><el-option v-for="x in Object.keys(D.reqModules)" :key="x" :label="x" :value="x" /></el-select></el-form-item>
      <el-form-item label="批次"><el-select v-model="form.batch" filterable style="width:100%"><el-option v-for="x in Object.keys(D.reqBatches)" :key="x" :label="x" :value="x" /></el-select></el-form-item>
      <el-form-item label="单位"><UnitSelect v-model="form.unit" :options="unitOpts" /></el-form-item>
      <el-form-item label="计算公式"><el-input v-model="form.formula" type="textarea" :rows="2" /></el-form-item>
      <el-form-item label="指标解释"><el-input v-model="form.explain" type="textarea" :rows="2" /></el-form-item>
      <el-form-item label="周期"><el-input v-model="form.cycle" /></el-form-item>
      <el-form-item label="组织维度"><el-input v-model="form.dims" /></el-form-item>
      <el-form-item label="标签"><el-input v-model="form.tag" /></el-form-item>
      <el-form-item label="备注 / 待办"><el-input v-model="form.note" type="textarea" :rows="3" /></el-form-item>
    </el-form>
    <template #footer><el-button @click="editDlg = false">取消</el-button><el-button type="primary" :disabled="!can('requirement.edit')" @click="saveEdit">保存维护</el-button></template>
  </el-dialog>

  <el-dialog v-model="addDlg" title="新增需求（字段对齐真实表）" width="560px">
    <el-form label-width="110px" size="small">
      <el-form-item label="指标需求名称"><el-input v-model="form.name" /></el-form-item>
      <el-form-item label="模块"><el-select v-model="form.module" style="width:100%"><el-option v-for="x in Object.keys(D.reqModules)" :key="x" :label="x" :value="x" /></el-select></el-form-item>
      <el-form-item label="批次"><el-select v-model="form.batch" style="width:100%"><el-option v-for="x in Object.keys(D.reqBatches)" :key="x" :label="x" :value="x" /></el-select></el-form-item>
      <el-form-item label="单位"><UnitSelect v-model="form.unit" :options="unitOpts" /></el-form-item>
      <el-form-item label="计算公式"><el-input v-model="form.formula" type="textarea" :rows="2" /></el-form-item>
      <el-form-item label="周期"><el-input v-model="form.cycle" /></el-form-item>
      <el-form-item label="组织维度"><el-input v-model="form.dims" /></el-form-item>
      <el-form-item label="备注"><el-input v-model="form.note" /></el-form-item>
    </el-form>
    <template #footer><el-button @click="addDlg = false">取消</el-button><el-button type="primary" :disabled="!can('requirement.create')" @click="doAdd">建立</el-button></template>
  </el-dialog>
</template>
