<script setup lang="ts">
import { computed, ref } from 'vue'
import { store, log, toast, jumpTo, persist, can } from '../store'
import { derivedStat, baselineFacts, coverageOf } from '../core/rules.js'
import { useTable, match, exportRows } from '../core/useTable'
import TableFooter from '../components/TableFooter.vue'

const S = computed(() => store.s)
const D = computed(() => store.data)
const dt = computed(() => derivedStat(S.value))
const f = computed(() => baselineFacts(D.value))
const noMapBatches = computed(() => Object.keys(D.value.hzBatches).filter((b) => !D.value.mapBatches[b]))
const covIds = computed<string[]>(() => [...new Set<string>(S.value.mappings.map((m: any) => String(m.id)))].slice(0, 5))
const batchOpts = computed(() => ['全部批次', ...Object.keys(D.value.mapBatches)])
const srcFilter = computed({
  get: () => S.value.ui.mapSrc || '全部',
  set: (v: string) => { S.value.ui.mapSrc = v; void persist() }
})
const dlg = ref(false)
const cur = ref<any>(null)
const editDlg = ref(false)
const editForm = ref<any>({})

const list = computed(() => S.value.mappings.filter((m: any) => {
  if (S.value.ui.mapBatch !== '全部批次' && m.batch !== S.value.ui.mapBatch) return false
  if (!match(S.value.ui.mapQ, m.id, m.name, m.targetTable, m.targetField, m.orgDims, m.batch, m.note)) return false
  if (srcFilter.value === '来源为空' && m.sourceTable !== '-') return false
  if (srcFilter.value === '待补源' && m.sourceTable !== '待补源') return false
  if (srcFilter.value === '仅派生' && m.type !== '派生') return false
  if (srcFilter.value === '有来源' && (m.sourceTable === '-' || m.sourceTable === '待补源' || !m.sourceTable)) return false
  return true
}))
const cols = [
  { label: '批次', prop: 'batch' }, { label: '指标 ID', prop: 'id' },
  { label: '名称', prop: 'name' }, { label: '类型', prop: 'type' },
  { label: '组织维度', prop: 'orgDims' }, { label: '目标层', prop: 'targetLevel' },
  { label: '目标表', prop: 'targetTable' }, { label: '目标字段', prop: 'targetField' },
  { label: '分子 ID', prop: 'numId' }, { label: '分母 ID', prop: 'denId' },
  { label: '来源表', prop: 'sourceTable' }, { label: '来源字段', prop: 'sourceField' },
  { label: '备注', prop: 'note' }, { label: '原表行', prop: 'row' }
]
const tableRef = ref<any>(null)
const t = useTable(() => list.value, () => S.value.ui, cols, '落表映射-筛选结果.csv', tableRef)
const { page, size, maxPage, paged, range, targetCount, excludedCount, targets, allFiltered } = t

const detailFields = computed(() => !cur.value ? [] : [
  { label: '复合业务主键', value: cur.value.id + ' + ' + cur.value.orgDims + ' + ' + cur.value.targetTable, mono: true, wide: true },
  { label: '指标 ID', value: cur.value.id, mono: true },
  { label: '类型', value: cur.value.type },
  { label: '指标名称', value: cur.value.name, wide: true },
  { label: '所属 HZ 批次', value: cur.value.batch, mono: true },
  { label: '组织维度', value: cur.value.orgDims },
  { label: '目标层', value: cur.value.targetLevel },
  { label: '目标表', value: cur.value.targetTable, mono: true },
  { label: '目标字段', value: cur.value.targetField, mono: true },
  { label: '分子 ID', value: cur.value.numId || '—', mono: true },
  { label: '分母 ID', value: cur.value.denId || '—', mono: true },
  { label: '来源表', value: cur.value.sourceTable || '—', mono: true },
  { label: '来源字段', value: cur.value.sourceField || '—', mono: true },
  { label: '备注（原表原文）', value: cur.value.note || '（空）', wide: true },
  { label: '原表位置', value: '指标-来源映射 第 ' + cur.value.row + ' 行', mono: true }
])

function resetFilters() {
  S.value.ui.mapBatch = '全部批次'
  S.value.ui.mapQ = ''
  srcFilter.value = '全部'
}
function onRowClick(row: any, col: any) { if (col?.type !== 'selection') openDetail(row) }
function openDetail(m: any) { cur.value = m; dlg.value = true }
function openEdit(m: any) { cur.value = m; editForm.value = { orgDims: m.orgDims, targetLevel: m.targetLevel, targetTable: m.targetTable, targetField: m.targetField, numId: m.numId, denId: m.denId, sourceTable: m.sourceTable, sourceField: m.sourceField, batch: m.batch, note: m.note || '' }; editDlg.value = true }
async function saveEdit() {
  if (!can('mapping.edit') || !cur.value) return
  const required = ['orgDims', 'targetTable', 'targetField', 'batch']
  if (required.some((key) => !String(editForm.value[key] || '').trim())) { toast('组织维度、目标表、目标字段和批次必填', 'error'); return }
  Object.assign(cur.value, editForm.value)
  log('维护落表映射', cur.value.id + ' · ' + cur.value.targetTable)
  await persist()
  editDlg.value = false
  toast('落表映射已保存')
}
function doExport() {
  if (!t.doExport()) { toast('当前筛选结果为空，无可导出数据', 'warning'); return }
  log('导出落表映射筛选结果', list.value.length + ' 行')
  toast('已导出 ' + list.value.length + ' 行（含复合主键三要素）')
}
function exportSelected() {
  if (!targets.value.length) { toast('请先选择要导出的行', 'warning'); return }
  exportRows(targets.value, cols, '落表映射-选中行.csv')
  log('导出落表映射选中行', targets.value.length + ' 行')
  toast('已导出选中的 ' + targets.value.length + ' 行')
}
function viewIndicator(m: any) { dlg.value = false; jumpTo('indicators', { indQ: m.id, indSource: '全部来源类型', indAgg: '全部聚合类型', indStatus: '全部状态' }) }
function showSourceGap() { srcFilter.value = '来源为空' }
</script>

<template>
  <div class="page-head">
    <h2>落表映射</h2>
    <span class="desc">{{ S.mappings.length }} 行 · 基线 {{ f.mappings }} 行 · 仅 {{ f.mapBatches }} / {{ f.hzBatches }} 个 HZ 批次 · 原子 {{ f.atomMapping }} / 派生 {{ f.derMapping }}</span>
  </div>

  <div class="notice warn">复合主键 = <b>指标 ID + 组织维度 + 目标表</b>。同一 ID 在不同组织维度 / 目标表下各占一行，单按 ID 查重会误判（6 组「重复」实为合法）。<b>点击任意行查看完整映射与主键</b>。</div>

  <div class="card">
    <h3>派生体检 <span class="hint">把「来源为空」拆成可处理的三类缺口</span></h3>
    <div class="defcard">
      <div class="dc">派生映射<b>{{ dt.total }}</b></div>
      <div class="dc">来源表待补<b>{{ dt.noSource }}</b></div>
      <div class="dc">分母限定引用待标记<b>{{ dt.samePeriod }}</b></div>
      <div class="dc">引用目标不存在<b>{{ dt.broken }}</b></div>
      <div class="dc">目标层 ADS<b>{{ dt.ads }}</b></div>
    </div>
    <div class="muted" style="font-size:11.5px">分子 / 分母 ID 均非空。分母带限定词 {{ f.denLimit }} 条：<span class="mono">xxx(同期)</span> {{ f.denSame }} 条、<span class="mono">xxx(全省)</span> {{ f.denProv }} 条，属时间 / 组织引用而非新指标 ID，需显式标记。
      <el-button size="small" link type="primary" @click="showSourceGap">一键筛出 {{ dt.noSource }} 条来源为空</el-button></div>
  </div>

  <div class="card">
    <h3>维度覆盖 <span class="hint">同一指标省 / 市 / 县 × 目标表</span></h3>
    <div class="mini-list">
      <div v-for="id in covIds" :key="id"><span class="mono t">{{ id }}</span><span class="t">{{ coverageOf(S, id) }}</span></div>
    </div>
  </div>

  <div class="filters">
    <el-select v-model="S.ui.mapBatch" size="small" style="width:210px"><el-option v-for="x in batchOpts" :key="x" :label="x" :value="x" /></el-select>
    <el-select v-model="srcFilter" size="small" style="width:140px">
      <el-option v-for="x in ['全部', '来源为空', '待补源', '有来源', '仅派生']" :key="x" :label="x === '全部' ? '全部来源状态' : x" :value="x" />
    </el-select>
    <el-input v-model="S.ui.mapQ" size="small" placeholder="搜索指标ID / 名称 / 目标表 / 字段" style="width:260px" clearable />
    <span class="muted">当前 {{ list.length }} 行</span>
    <el-button size="small" @click="resetFilters">重置</el-button>
  </div>

  <div class="card">
    <el-table
      ref="tableRef" :data="paged" size="small" stripe row-key="row"
      row-class-name="clickable-row" @row-click="onRowClick"
      @selection-change="t.onSelectionChange">
      <el-table-column type="selection" width="42" reserve-selection />
      <el-table-column prop="batch" label="批次" width="165" class-name="mono" />
      <el-table-column prop="id" label="指标 ID" width="200" class-name="mono" show-overflow-tooltip />
      <el-table-column prop="name" label="名称" min-width="140" show-overflow-tooltip />
      <el-table-column prop="type" label="类型" width="75" />
      <el-table-column prop="orgDims" label="组织维度" width="135" show-overflow-tooltip />
      <el-table-column prop="targetLevel" label="层" width="65" />
      <el-table-column prop="targetTable" label="目标表" width="160" class-name="mono" show-overflow-tooltip />
      <el-table-column prop="targetField" label="目标字段" width="170" class-name="mono" show-overflow-tooltip />
      <el-table-column label="来源" width="100">
        <template #default="{ row }"><el-tag size="small" :type="row.sourceTable === '-' ? 'danger' : row.sourceTable === '待补源' ? 'warning' : 'success'">{{ row.sourceTable === '-' ? '来源为空' : row.sourceTable === '待补源' ? '待补源' : '有来源' }}</el-tag></template>
      </el-table-column>
      <el-table-column label="操作" width="140" fixed="right">
        <template #default="{ row }"><el-button size="small" link type="primary" @click.stop="openDetail(row)">查看</el-button><el-button size="small" link :disabled="!can('mapping.edit')" @click.stop="openEdit(row)">维护</el-button></template>
      </el-table-column>
      <template #empty>
        <div class="empty-box"><span class="t">当前筛选条件下没有映射行</span><el-button size="small" @click="resetFilters">重置筛选</el-button></div>
      </template>
    </el-table>

    <TableFooter
      :page="page" :max-page="maxPage" :size="size" :total="list.length" :range="range"
      :target-count="targetCount" :all-filtered="allFiltered" :excluded-count="excludedCount"
      @update:page="t.setPage" @update:size="t.setSize"
      @clear="t.clearSel" @export="doExport" @reset="resetFilters"
      @select-page="t.selectPage" @select-all-filtered="t.selectAllFiltered">
      <template #actions><el-button size="small" type="primary" :disabled="!targetCount" @click="exportSelected">导出选中行</el-button></template>
    </TableFooter>
  </div>

  <div class="card">
    <h3>无映射的 HZ 批次 <span class="hint">真实缺口，需显式标识</span></h3>
    <div class="mini-list">
      <div v-for="b in noMapBatches" :key="b"><el-tag size="small" type="danger">无映射</el-tag><span class="mono t">{{ b }}</span><span class="t">{{ D.hzBatches[b] }} 条数据需求</span></div>
    </div>
  </div>

  <div v-if="dlg && cur" class="mapping-detail-mask" @click.self="dlg = false">
    <aside class="mapping-detail-panel" role="dialog" aria-modal="true" aria-label="落表映射明细">
      <header class="mapping-detail-head"><div><h3>{{ cur.name || '落表映射明细' }}</h3><p>指标-来源映射 第 {{ cur.row || '' }} 行 · 字段照录原表</p></div><button type="button" class="mapping-detail-close" aria-label="关闭" @click="dlg = false">×</button></header>
      <div class="mapping-detail-body">
        <div v-for="(field, index) in detailFields" :key="index" class="mapping-detail-field" :class="{ wide: field.wide }"><div class="mapping-detail-label">{{ field.label }}</div><div class="mapping-detail-value" :class="{ mono: field.mono }">{{ field.value === '' || field.value === null || field.value === undefined ? '—' : field.value }}</div></div>
      </div>
      <footer class="mapping-detail-actions"><el-button size="small" :disabled="!can('mapping.edit')" @click="dlg = false; openEdit(cur)">维护映射</el-button><el-button size="small" type="primary" @click="viewIndicator(cur)">查看指标定义卡</el-button><span class="spacer"></span><el-button size="small" @click="dlg = false">关闭</el-button></footer>
      <div class="mapping-detail-note">指标卡登记落表映射会同步写入本台账。来源为空或待补源仍需归口部门确认。</div>
    </aside>
  </div>

  <el-dialog v-model="editDlg" :title="'维护落表映射 · ' + (cur?.id || '')" width="680px">
    <div class="notice info">原表行号和指标 ID 不可修改。复合键为指标 ID + 组织维度 + 目标表，保存时由服务端校验唯一性。</div>
    <el-form label-width="120px" size="small">
      <el-form-item label="组织维度"><el-input v-model="editForm.orgDims" /></el-form-item>
      <el-form-item label="目标层"><el-input v-model="editForm.targetLevel" /></el-form-item>
      <el-form-item label="目标表"><el-input v-model="editForm.targetTable" /></el-form-item>
      <el-form-item label="目标字段"><el-input v-model="editForm.targetField" /></el-form-item>
      <el-form-item label="分子 ID"><el-input v-model="editForm.numId" /></el-form-item>
      <el-form-item label="分母 ID"><el-input v-model="editForm.denId" /></el-form-item>
      <el-form-item label="来源表"><el-input v-model="editForm.sourceTable" /></el-form-item>
      <el-form-item label="来源字段"><el-input v-model="editForm.sourceField" /></el-form-item>
      <el-form-item label="所属批次"><el-input v-model="editForm.batch" /></el-form-item>
      <el-form-item label="备注"><el-input v-model="editForm.note" type="textarea" :rows="2" /></el-form-item>
    </el-form>
    <template #footer><el-button @click="editDlg = false">取消</el-button><el-button type="primary" :disabled="!can('mapping.edit')" @click="saveEdit">保存维护</el-button></template>
  </el-dialog>
</template>

<style scoped>
.mapping-detail-mask { position: fixed; inset: 0; z-index: 3000; background: rgba(0, 0, 0, .42); }
.mapping-detail-panel { position: absolute; top: 0; right: 0; bottom: 0; width: min(600px, 92vw); display: flex; flex-direction: column; background: #fff; box-shadow: -8px 0 24px rgba(0, 0, 0, .16); }
.mapping-detail-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 20px 22px 14px; border-bottom: 1px solid #e5e6eb; }
.mapping-detail-head h3 { margin: 0; font-size: 17px; font-weight: 600; }
.mapping-detail-head p { margin: 7px 0 0; color: #86909c; font-size: 12px; }
.mapping-detail-close { border: 0; background: transparent; color: #86909c; cursor: pointer; font-size: 24px; line-height: 1; padding: 0 2px; }
.mapping-detail-body { flex: 1; overflow: auto; padding: 18px 22px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 14px; align-content: start; }
.mapping-detail-field { min-width: 0; padding: 9px 11px; border-radius: 5px; background: #f7f8fa; }
.mapping-detail-field.wide { grid-column: 1 / -1; }
.mapping-detail-label { margin-bottom: 4px; color: #86909c; font-size: 11px; }
.mapping-detail-value { color: #1f2329; font-size: 12.5px; line-height: 1.65; white-space: pre-wrap; word-break: break-word; }
.mapping-detail-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 14px 22px; border-top: 1px solid #e5e6eb; }
.mapping-detail-actions .spacer { flex: 1; }
.mapping-detail-note { padding: 0 22px 16px; color: #86909c; font-size: 11.5px; line-height: 1.7; }
@media (max-width: 640px) { .mapping-detail-body { grid-template-columns: 1fr; } .mapping-detail-field.wide { grid-column: auto; } }
</style>
