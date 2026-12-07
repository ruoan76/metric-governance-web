<script setup lang="ts">
import { computed, ref } from 'vue'
import { store, requireCan, log, persist, toast, linkOne, unlinkOne, batchLink, batchUnlink, jumpTo, confirmAction, can } from '../store'
import { hzCandidates, baselineFacts } from '../core/rules.js'
import { useTable, match } from '../core/useTable'
import TableFooter from '../components/TableFooter.vue'
import DetailDrawer from '../components/DetailDrawer.vue'

const S = computed(() => store.s)
const D = computed(() => store.data)
const f = computed(() => baselineFacts(D.value))
const linkDlg = ref(false)
const linkRow = ref<any>(null)
const cands = ref<any[]>([])
const chosen = ref('')
const dlg = ref(false)
const cur = ref<any>(null)
const editDlg = ref(false)
const editForm = ref<any>({})
const displayRows = computed(() => D.value.summaryReqs.map((row: any) => ({ ...row, ...(S.value.hzEdits?.[String(row.row)] || {}) })))
const onlyUnlinked = computed({
  get: () => !!S.value.ui.hzOnlyUnlinked,
  set: (v: boolean) => { S.value.ui.hzOnlyUnlinked = v; void persist() }
})

const batchOpts = computed(() => ['全部批次', ...Object.keys(D.value.hzBatches)])
const list = computed(() => displayRows.value.filter((r: any) =>
  (S.value.ui.hzBatch === '全部批次' || r.batch === S.value.ui.hzBatch) &&
  (!onlyUnlinked.value || !S.value.hzLinks[String(r.row)]) &&
  match(S.value.ui.hzQ, r.name, r.id, r.note, r.domain, r.batch)
))
const linkedCount = computed(() => Object.keys(S.value.hzLinks).length)
const cols = [
  { label: '原表行', prop: 'row' }, { label: '指标 ID', prop: 'id' },
  { label: '数据需求名称', prop: 'name' }, { label: '业务域', prop: 'domain' },
  { label: 'HZ 批次', prop: 'batch' }, { label: '备注（真实待办原文）', prop: 'note' },
  { label: '已关联指标', prop: (r: any) => S.value.hzLinks[String(r.row)] || '' }
]
const tableRef = ref<any>(null)
const t = useTable(() => list.value, () => S.value.ui, cols, '汇总需求-筛选结果.csv', tableRef)
const { page, size, maxPage, paged, range, targetCount, excludedCount, targets, allFiltered } = t

const detailFields = computed(() => !cur.value ? [] : [
  { label: '原表行', value: '第 ' + cur.value.row + ' 行', mono: true },
  { label: '当前关联', value: S.value.hzLinks[String(cur.value.row)] || '未关联' },
  { label: '数据需求名称', value: cur.value.name, wide: true },
  { label: '原表指标 ID', value: cur.value.id || '（原表为空）', mono: true },
  { label: '业务域', value: cur.value.domain },
  { label: 'HZ 批次', value: cur.value.batch, mono: true },
  { label: '备注 / 待办原文', value: cur.value.note || '（原表为空，即无待办）', wide: true },
  { label: '候选指标数', value: hzCandidates(S.value, cur.value).length }
])

function resetFilters() {
  S.value.ui.hzBatch = '全部批次'
  S.value.ui.hzQ = ''
  onlyUnlinked.value = false
  void persist()
}
function onRowClick(row: any, col: any) { if (col?.type !== 'selection') openDetail(row) }
function openDetail(r: any) { cur.value = r; dlg.value = true }
function openEdit(r: any) {
  cur.value = r
  editForm.value = { name: r.name || '', domain: r.domain || '', batch: r.batch || '', note: r.note || '' }
  editDlg.value = true
}
async function saveEdit() {
  if (!requireCan('summary.edit') || !cur.value) return
  if (!String(editForm.value.name || '').trim() || !editForm.value.batch) { toast('名称和批次必填', 'error'); return }
  if (!S.value.hzEdits) S.value.hzEdits = {}
  S.value.hzEdits[String(cur.value.row)] = { ...editForm.value }
  log('维护汇总需求', '第 ' + cur.value.row + ' 行 · ' + editForm.value.name)
  await persist()
  editDlg.value = false
  toast('汇总需求已保存')
}

function openLink(r: any) {
  if (!requireCan('business.link')) return
  linkRow.value = r
  cands.value = hzCandidates(S.value, r)
  chosen.value = S.value.hzLinks[String(r.row)] || cands.value[0]?.id || ''
  linkDlg.value = true
}
function doLink() {
  if (!chosen.value) { toast('请先选择或检索一个真实指标 ID', 'error'); return }
  const hit = S.value.indicators.find((i: any) => i.id === chosen.value)
  if (!hit) { toast('指标 ID 不存在，禁止手写编号', 'error'); return }
  if (!linkOne(linkRow.value, chosen.value)) return
  log('汇总需求关联', '汇总第 ' + linkRow.value.row + ' 行 → ' + chosen.value)
  linkDlg.value = false
  void persist()
  toast('已关联：' + chosen.value)
}
async function doUnlink(r: any) {
  if (!await confirmAction('取消第 ' + r.row + ' 行已确认的关联？取消会一并留痕。', '取消关联')) return
  if (!unlinkOne(r)) return
  log('取消汇总关联', '第 ' + r.row + ' 行')
  void persist()
  toast('已取消关联')
}
function closeAndLink(r: any) { dlg.value = false; openLink(r) }
function viewIndicator(r: any) {
  const id = S.value.hzLinks[String(r.row)] || r.id
  if (!id) { toast('该行没有可查看的指标 ID', 'warning'); return }
  dlg.value = false
  jumpTo('indicators', { indQ: id, indSource: '全部来源类型', indAgg: '全部聚合类型', indStatus: '全部状态' })
}
function doExport() {
  if (!t.doExport()) { toast('当前筛选结果为空，无可导出数据', 'warning'); return }
  log('导出汇总需求筛选结果', list.value.length + ' 条')
  toast('已导出 ' + list.value.length + ' 条（含已关联指标列）')
}
</script>

<template>
  <div class="page-head">
    <h2>汇总需求台账</h2>
    <span class="desc">{{ f.summaryReqs }} 条 · {{ f.hzBatches }} 个 HZ 批次 · 已关联 {{ linkedCount }} 条</span>
  </div>

  <div class="notice warn">
    汇总需求是「业务需求 → 指标 → 落表」的桥梁：汇总 ∩ 指标 221 / 228，而需求 ∩ 汇总仅 139。
    本页做候选匹配与关联确认，<b>关联动作由归口部门确认，系统只留痕</b>；批量关联只自动处理可确定的 ID，多候选不拍板。
  </div>

  <div class="filters">
    <el-select v-model="S.ui.hzBatch" size="small" style="width:220px"><el-option v-for="x in batchOpts" :key="x" :label="x" :value="x" /></el-select>
    <el-input v-model="S.ui.hzQ" size="small" placeholder="搜索名称 / 指标ID / 备注原文（不区分大小写）" style="width:290px" clearable />
    <el-checkbox v-model="onlyUnlinked" size="small">仅看未关联</el-checkbox>
    <span class="muted">当前 {{ list.length }} 条</span>
    <el-button size="small" @click="resetFilters">重置</el-button>
  </div>

  <div class="card">
    <el-table
      ref="tableRef" :data="paged" size="small" stripe row-key="row"
      row-class-name="clickable-row" @row-click="onRowClick"
      @selection-change="t.onSelectionChange">
      <el-table-column type="selection" width="42" reserve-selection />
      <el-table-column prop="row" label="原表行" width="80" class-name="mono" />
      <el-table-column prop="id" label="指标 ID" width="205" class-name="mono" show-overflow-tooltip />
      <el-table-column prop="name" label="数据需求名称" min-width="180" show-overflow-tooltip />
      <el-table-column prop="domain" label="业务域" width="100" />
      <el-table-column prop="batch" label="HZ 批次" width="165" class-name="mono" />
      <el-table-column prop="note" label="备注（真实待办原文）" min-width="160" show-overflow-tooltip />
      <el-table-column label="关联" width="250" fixed="right">
        <template #default="{ row }">
          <template v-if="S.hzLinks[String(row.row)]">
            <el-tag size="small" type="success" >{{ S.hzLinks[String(row.row)] }}</el-tag>
            <el-button size="small" link @click.stop="openDetail(row)">明细</el-button>
          </template>
            <el-button v-else size="small" link type="primary" :disabled="!can('business.link')" @click.stop="openLink(row)">确认关联</el-button>
            <el-button size="small" link :disabled="!can('summary.edit')" @click.stop="openEdit(row)">维护</el-button>
        </template>
      </el-table-column>
      <template #empty>
        <div class="empty-box"><span class="t">当前筛选条件下没有汇总需求</span><el-button size="small" @click="resetFilters">重置筛选</el-button></div>
      </template>
    </el-table>

    <TableFooter
      :page="page" :max-page="maxPage" :size="size" :total="list.length" :range="range"
      :target-count="targetCount" :all-filtered="allFiltered" :excluded-count="excludedCount"
      @update:page="t.setPage" @update:size="t.setSize"
      @clear="t.clearSel" @export="doExport" @reset="resetFilters"
      @select-page="t.selectPage" @select-all-filtered="t.selectAllFiltered">
      <template #actions>
        <el-button size="small" type="primary" :disabled="!targetCount || !can('business.link')" @click="batchLink(targets)">批量自动关联</el-button>
        <el-button size="small" :disabled="!targetCount || !can('business.link')" @click="batchUnlink(targets)">批量取消关联</el-button>
      </template>
    </TableFooter>
    <div class="muted" style="margin-top:4px;font-size:11.5px">点击任意行查看完整备注原文；已关联的行点标签可直接修改关联。</div>
  </div>

  <DetailDrawer v-model="dlg" :title="cur?.name || '汇总需求明细'" :subtitle="'数据需求（汇总用）第 ' + (cur?.row || '') + ' 行 · 字段照录原表'" :fields="detailFields">
    <template #actions>
      <el-button size="small" :disabled="!can('summary.edit')" @click="dlg = false; openEdit(cur)">维护字段</el-button>
      <el-button size="small" type="primary" :disabled="!can('business.link')" @click="closeAndLink(cur)">{{ S.hzLinks[String(cur?.row)] ? '修改关联' : '确认关联' }}</el-button>
      <el-button v-if="S.hzLinks[String(cur?.row)]" size="small" :disabled="!can('business.link')" @click="doUnlink(cur)">取消关联</el-button>
      <el-button size="small" @click="viewIndicator(cur)">查看关联指标</el-button>
      <span class="spacer"></span>
      <el-button size="small" @click="dlg = false">关闭</el-button>
    </template>
    <template #note>备注列空值即原表无待办；非空者已自动生成口径问题单。关联动作由归口部门确认，系统只留痕。</template>
  </DetailDrawer>

  <el-dialog v-model="editDlg" :title="'维护汇总需求 · 第 ' + (cur?.row || '') + ' 行'" width="620px">
    <div class="notice info">原表行号和指标关联由流程动作管理。本入口维护名称、业务域、批次和备注。</div>
    <el-form label-width="110px" size="small">
      <el-form-item label="需求名称"><el-input v-model="editForm.name" /></el-form-item>
      <el-form-item label="业务域"><el-input v-model="editForm.domain" /></el-form-item>
      <el-form-item label="HZ 批次"><el-select v-model="editForm.batch" filterable style="width:100%"><el-option v-for="x in Object.keys(D.hzBatches)" :key="x" :label="x" :value="x" /></el-select></el-form-item>
      <el-form-item label="备注 / 待办"><el-input v-model="editForm.note" type="textarea" :rows="3" /></el-form-item>
    </el-form>
    <template #footer><el-button @click="editDlg = false">取消</el-button><el-button type="primary" :disabled="!can('summary.edit')" @click="saveEdit">保存维护</el-button></template>
  </el-dialog>

  <el-dialog v-model="linkDlg" title="需求 - 汇总 - 指标 关联确认" width="620px">
    <div v-if="linkRow" class="notice info">
      汇总需求第 {{ linkRow.row }} 行：<b>{{ linkRow.name }}</b>（{{ linkRow.batch }}）<br />
      原表指标 ID：{{ linkRow.id || '（空）' }}　备注：{{ linkRow.note || '（空）' }}
    </div>
    <div style="font-size:12px;margin-bottom:8px">候选指标（按 ID / 名称精确或包含匹配，共 {{ cands.length }} 个）：</div>
    <div class="mini-list" style="margin-bottom:12px;max-height:220px;overflow:auto">
      <div v-for="c in cands" :key="c.id"><span class="mono t">{{ c.id }}</span><span class="t">{{ c.name }}</span></div>
      <div v-if="!cands.length" class="muted">无候选，请在下方检索真实指标 ID</div>
    </div>
    <el-select v-model="chosen" filterable size="small" placeholder="选择 / 检索真实指标 ID" style="width:100%">
      <el-option v-for="i in S.indicators" :key="i.id" :label="i.id + ' · ' + i.name" :value="i.id" />
    </el-select>
    <template #footer><el-button @click="linkDlg = false">取消</el-button><el-button type="primary" :disabled="!can('business.link')" @click="doLink">确认关联并留痕</el-button></template>
  </el-dialog>
</template>
