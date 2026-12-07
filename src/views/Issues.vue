<script setup lang="ts">
import { computed, ref } from 'vue'
import { store, log, persist, toast, roleName, ruleOne, batchRule, confirmAction, jumpTo, can, requireCan } from '../store'
import { useTable, match } from '../core/useTable'
import TableFooter from '../components/TableFooter.vue'
import DetailDrawer from '../components/DetailDrawer.vue'

const S = computed(() => store.s)
const D = computed(() => store.data)
const ruleDlg = ref(false)
const viewDlg = ref(false)
const newDlg = ref(false)
const batchDlg = ref(false)
const dlg = ref(false)
const editDlg = ref(false)
const cur = ref<any>(null)
const form = ref<any>({})
const batchForm = ref<any>({})
const newForm = ref<any>({ desc: '', raiser: '销售处', batch: '', block: '否' })
const statusFilter = computed({
  get: () => S.value.ui.issueStatus || '全部',
  set: (v: string) => { S.value.ui.issueStatus = v; void persist() }
})

const openCount = computed(() => S.value.issues.filter((i: any) => i.status === '待裁定').length)
const list = computed(() => S.value.issues.filter((i: any) =>
  (statusFilter.value === '全部' || (statusFilter.value === '待裁定' ? i.status === '待裁定' : i.status === '已裁定')) &&
  match(S.value.ui.issueQ, i.id, i.ind, i.desc, i.raiser, i.batch, i.basis)
))
const cols = [
  { label: '问题编号', prop: 'id' }, { label: '关联指标', prop: 'ind' },
  { label: '问题描述（原表原文）', prop: 'desc' }, { label: '条数', prop: 'count' },
  { label: '业务域', prop: 'raiser' }, { label: '首条批次', prop: 'batch' },
  { label: '状态', prop: 'status' }, { label: '依据', prop: 'basis' }
]
const tableRef = ref<any>(null)
const t = useTable(() => list.value, () => S.value.ui, cols, '口径问题单-筛选结果.csv', tableRef)
const { page, size, maxPage, paged, range, targetCount, excludedCount, targets, allFiltered } = t

const detailFields = computed(() => !cur.value ? [] : [
  { label: '问题编号', value: cur.value.id, mono: true },
  { label: '状态', value: cur.value.status + (cur.value.block ? '（阻塞 G1）' : '') },
  { label: '问题描述（备注原文）', value: cur.value.desc, wide: true },
  { label: '关联指标', value: cur.value.ind, mono: true },
  { label: '同类条数', value: cur.value.count },
  { label: '业务域', value: cur.value.raiser },
  { label: '负责人 / 优先级', value: (cur.value.owner || '未分配') + ' / ' + (cur.value.priority || '普通') },
  { label: '计划完成时间', value: cur.value.dueAt || '未设置' },
  { label: '处理意见', value: cur.value.handling || '（尚未填写）', wide: true },
  { label: '首条批次', value: cur.value.batch, mono: true },
  { label: '依据（原表定位）', value: cur.value.basis, wide: true },
  { label: '涉及原表行', value: (cur.value.rows || []).join('、') || '—', mono: true },
  { label: '裁定结论', value: cur.value.ruling?.result || '（尚未裁定）', wide: true },
  { label: '依据材料', value: cur.value.ruling?.material || '（尚未裁定）', wide: true },
  { label: '裁定人 / 时间', value: cur.value.ruling ? (cur.value.ruling.who + ' / ' + cur.value.ruling.date) : '—' }
])

function resetFilters() { S.value.ui.issueQ = ''; statusFilter.value = '全部' }
function onRowClick(row: any, col: any) { if (col?.type !== 'selection') openDetail(row) }
function openDetail(i: any) { cur.value = i; dlg.value = true }
function openEdit(i: any) { cur.value = i; form.value = { owner: i.owner || '', priority: i.priority || '普通', dueAt: i.dueAt || '', handling: i.handling || '' }; editDlg.value = true }
async function saveEdit() {
  if (!requireCan('issue.edit') || !cur.value) return
  Object.assign(cur.value, form.value)
  log('维护口径问题单', cur.value.id)
  await persist()
  editDlg.value = false
  toast('问题单过程字段已保存')
}

function openRule(i: any) {
  if (i.status === '已裁定') { cur.value = i; viewDlg.value = true; return }
  cur.value = i
  form.value = { who: roleName(), result: '', material: i.basis, date: new Date().toISOString().slice(0, 10), impact: i.ind }
  ruleDlg.value = true
}
async function doRule() {
  if (!form.value.result || !form.value.material) { toast('裁定结论与依据材料必填', 'error'); return }
  if (!await confirmAction('确认登记该裁定？裁定后问题单状态变为「已裁定」，业务口径以本次登记为准。', '确认裁定')) return
  const i = cur.value
  if (!ruleOne(i, form.value)) return
  log('口径裁定', i.id + ' ' + String(form.value.result).slice(0, 20))
  ruleDlg.value = false
  void persist()
  toast(i.id + ' 已裁定，G1 已自动复核')
}
function openNew() {
  newForm.value = { desc: '', raiser: '销售处', batch: Object.keys(D.value.reqBatches)[0], block: '否' }
  newDlg.value = true
}
function doNew() {
  if (!requireCan('issue.create')) return
  if (!newForm.value.desc) { toast('问题描述必填', 'error'); return }
  const id = 'ISS-' + String(100 + S.value.issues.length).padStart(5, '0')
  S.value.issues.unshift({ id, ind: '（手工新建）', desc: newForm.value.desc, raiser: newForm.value.raiser, batch: newForm.value.batch, status: '待裁定', block: newForm.value.block === '是', basis: '手工新建 · 需补充原表依据', count: 1, rows: [] })
  log('新建问题单', id)
  newDlg.value = false
  void persist()
  toast('问题单 ' + id + ' 已建立')
}
function openBatch() {
  if (!targets.value.length) { toast('请先选择问题单', 'warning'); return }
  batchForm.value = { who: roleName(), result: '', material: '归口部门统一确认 · 详见会议纪要', date: new Date().toISOString().slice(0, 10), impact: '（见各单关联指标）' }
  batchDlg.value = true
}
async function doBatch() {
  if (!batchForm.value.result || !batchForm.value.material) { toast('裁定结论与依据材料必填', 'error'); return }
  batchDlg.value = false
  await batchRule(targets.value, batchForm.value)
  t.clearSel()
}
function doExport() {
  if (!t.doExport()) { toast('当前筛选结果为空，无可导出数据', 'warning'); return }
  log('导出问题单筛选结果', list.value.length + ' 张')
  toast('已导出 ' + list.value.length + ' 张问题单')
}
function closeAndRule() { dlg.value = false; openRule(cur.value) }
function closeAndView() { dlg.value = false; openRule(cur.value) }
function viewInd() {
  if (!cur.value?.ind || cur.value.ind.indexOf('（') >= 0) { toast('该问题单未关联具体指标', 'warning'); return }
  dlg.value = false
  jumpTo('indicators', { indQ: cur.value.ind, indSource: '全部来源类型', indAgg: '全部聚合类型', indStatus: '全部状态', indQuick: '全部' })
}
</script>

<template>
  <div class="page-head">
    <h2>口径裁定</h2>
    <span class="desc">{{ S.issues.length }} 类问题单 · {{ openCount }} 项待裁定</span>
    <div class="actions"><el-button size="small" type="primary" :disabled="!can('issue.create')" @click="openNew">+ 新建问题单</el-button></div>
  </div>

  <div class="notice info">
    问题单来自「数据需求（汇总用）」备注列的<b>真实待办原文</b>，非虚构示例。方法论明确「AI 不拍板业务口径」，
    系统只登记、流转、留痕；裁定后对应批次的 G1 门控自动复核。<b>点击行查看完整依据与裁定书</b>。
  </div>

  <div class="filters">
    <el-select v-model="statusFilter" size="small" style="width:140px">
      <el-option v-for="x in ['全部', '待裁定', '已裁定']" :key="x" :label="x === '全部' ? '全部状态' : x" :value="x" />
    </el-select>
    <el-input v-model="S.ui.issueQ" size="small" placeholder="搜索编号 / 指标 / 描述 / 批次" style="width:260px" clearable />
    <span class="muted">当前 {{ list.length }} 张</span>
    <el-button size="small" @click="resetFilters">重置</el-button>
  </div>

  <div class="card">
    <el-table
      ref="tableRef" :data="paged" size="small" stripe row-key="id"
      row-class-name="clickable-row" @row-click="onRowClick"
      @selection-change="t.onSelectionChange">
      <el-table-column type="selection" width="42" reserve-selection />
      <el-table-column prop="id" label="问题编号" width="105" class-name="mono" />
      <el-table-column prop="ind" label="关联指标" width="200" class-name="mono" show-overflow-tooltip />
      <el-table-column prop="desc" label="问题描述（原表原文）" min-width="190" />
      <el-table-column prop="count" label="条数" width="70" />
      <el-table-column prop="raiser" label="业务域" width="100" />
      <el-table-column prop="batch" label="首条批次" width="165" class-name="mono" />
      <el-table-column label="状态" width="110">
        <template #default="{ row }"><el-tag size="small" :type="row.status === '已裁定' ? 'success' : row.block ? 'danger' : 'warning'">{{ row.status === '已裁定' ? '已裁定' : row.block ? '阻塞 G1' : '待裁定' }}</el-tag></template>
      </el-table-column>
      <el-table-column label="操作" width="150" fixed="right">
        <template #default="{ row }"><el-button size="small" link type="primary" :disabled="row.status !== '已裁定' && !can('business.rule')" @click.stop="openRule(row)">{{ row.status === '已裁定' ? '查看' : '裁定' }}</el-button><el-button size="small" link :disabled="!can('issue.edit')" @click.stop="openEdit(row)">维护</el-button></template>
      </el-table-column>
      <template #empty>
        <div class="empty-box"><span class="t">当前筛选条件下没有问题单</span><el-button size="small" @click="resetFilters">重置筛选</el-button></div>
      </template>
    </el-table>

    <TableFooter
      :page="page" :max-page="maxPage" :size="size" :total="list.length" :range="range"
      :target-count="targetCount" :all-filtered="allFiltered" :excluded-count="excludedCount"
      @update:page="t.setPage" @update:size="t.setSize"
      @clear="t.clearSel" @export="doExport" @reset="resetFilters"
      @select-page="t.selectPage" @select-all-filtered="t.selectAllFiltered">
      <template #actions><el-button size="small" type="primary" :disabled="!targetCount || !can('business.rule')" @click="openBatch">批量裁定（统一结论）</el-button></template>
    </TableFooter>
  </div>

  <DetailDrawer v-model="dlg" :title="cur?.id + ' · ' + (cur?.desc || '')" subtitle="问题单详情 · 依据定位到原表 sheet 与行号" :fields="detailFields">
    <template #actions>
      <el-button size="small" :disabled="!can('issue.edit')" @click="dlg = false; openEdit(cur)">维护过程</el-button>
      <el-button v-if="cur?.status === '待裁定'" size="small" type="primary" :disabled="!can('business.rule')" @click="closeAndRule">裁定此单</el-button>
      <el-button v-else size="small" @click="closeAndView">查看裁定书</el-button>
      <el-button size="small" @click="viewInd">查看关联指标</el-button>
      <span class="spacer"></span>
      <el-button size="small" @click="dlg = false">关闭</el-button>
    </template>
    <template #note>裁定书由人填写、系统登记；批量裁定仅适用于结论一致的一组问题单，结论不同的请逐条裁定。</template>
  </DetailDrawer>

  <el-dialog v-model="editDlg" :title="'维护问题单 · ' + (cur?.id || '')" width="620px">
    <div class="notice info">来源描述、关联指标和原表定位保持不变。本入口维护负责人、优先级、期限和处理意见。</div>
    <el-form label-width="120px" size="small">
      <el-form-item label="负责人"><el-input v-model="form.owner" /></el-form-item>
      <el-form-item label="优先级"><el-select v-model="form.priority" style="width:100%"><el-option v-for="x in ['低', '普通', '高', '紧急']" :key="x" :label="x" :value="x" /></el-select></el-form-item>
      <el-form-item label="计划完成时间"><el-date-picker v-model="form.dueAt" type="date" value-format="YYYY-MM-DD" style="width:100%" /></el-form-item>
      <el-form-item label="处理意见"><el-input v-model="form.handling" type="textarea" :rows="4" /></el-form-item>
    </el-form>
    <template #footer><el-button @click="editDlg = false">取消</el-button><el-button type="primary" :disabled="!can('issue.edit')" @click="saveEdit">保存维护</el-button></template>
  </el-dialog>

  <el-dialog v-model="ruleDlg" :title="'裁定问题单 · ' + (cur?.id || '')" width="620px">
    <div class="notice warn" style="margin-bottom:10px">{{ cur?.basis }}</div>
    <el-form label-width="110px" size="small">
      <el-form-item label="裁定人"><el-input v-model="form.who" /></el-form-item>
      <el-form-item label="裁定结论"><el-input v-model="form.result" type="textarea" :rows="3" placeholder="写明采纳的定义与排除的规则" /></el-form-item>
      <el-form-item label="依据材料"><el-input v-model="form.material" type="textarea" :rows="2" /></el-form-item>
      <el-form-item label="确认时间"><el-input v-model="form.date" /></el-form-item>
      <el-form-item label="影响指标"><el-input v-model="form.impact" /></el-form-item>
    </el-form>
    <template #footer><el-button @click="ruleDlg = false">取消</el-button><el-button type="primary" :disabled="!can('business.rule')" @click="doRule">确认裁定并留痕</el-button></template>
  </el-dialog>

  <el-dialog v-model="batchDlg" title="批量裁定（同一份结论应用到所选待裁定问题单）" width="620px">
    <div class="notice warn">将用同一份结论裁定所选问题单中<b>待裁定</b>的部分，已裁定的会跳过。结论不同的请取消后逐条裁定。</div>
    <el-form label-width="110px" size="small">
      <el-form-item label="裁定人"><el-input v-model="batchForm.who" /></el-form-item>
      <el-form-item label="裁定结论"><el-input v-model="batchForm.result" type="textarea" :rows="3" placeholder="写明采纳的定义与排除的规则" /></el-form-item>
      <el-form-item label="依据材料"><el-input v-model="batchForm.material" type="textarea" :rows="2" /></el-form-item>
      <el-form-item label="确认时间"><el-input v-model="batchForm.date" /></el-form-item>
    </el-form>
    <template #footer><el-button @click="batchDlg = false">取消</el-button><el-button type="primary" :disabled="!can('business.rule')" @click="doBatch">批量裁定并留痕</el-button></template>
  </el-dialog>

  <el-dialog v-model="viewDlg" :title="'裁定书 · ' + (cur?.id || '')" width="560px">
    <pre class="pre">{{ cur?.ruling ? ('裁定人：' + cur.ruling.who + '\n结论：' + cur.ruling.result + '\n依据：' + cur.ruling.material + '\n时间：' + cur.ruling.date + '\n影响指标：' + cur.ruling.impact) : '' }}</pre>
  </el-dialog>

  <el-dialog v-model="newDlg" title="新建问题单" width="520px">
    <el-form label-width="110px" size="small">
      <el-form-item label="问题描述"><el-input v-model="newForm.desc" type="textarea" :rows="3" /></el-form-item>
      <el-form-item label="提出人"><el-select v-model="newForm.raiser" style="width:100%"><el-option v-for="x in ['销售处', '财务处', '专卖处', '信息中心', '人事处']" :key="x" :label="x" :value="x" /></el-select></el-form-item>
      <el-form-item label="所属批次"><el-select v-model="newForm.batch" style="width:100%"><el-option v-for="x in Object.keys(D.reqBatches)" :key="x" :label="x" :value="x" /></el-select></el-form-item>
      <el-form-item label="是否阻塞 G1"><el-select v-model="newForm.block" style="width:100%"><el-option label="否" value="否" /><el-option label="是" value="是" /></el-select></el-form-item>
    </el-form>
    <template #footer><el-button @click="newDlg = false">取消</el-button><el-button type="primary" :disabled="!can('issue.create')" @click="doNew">建立</el-button></template>
  </el-dialog>
</template>
