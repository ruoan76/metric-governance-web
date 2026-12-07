<script setup lang="ts">
import { computed, ref } from 'vue'
import { store, can, requireCan, exportChecklist, persist, toast, confirmAction, log } from '../store'
import { FUNC_ITEMS } from '../core/rules.js'
import { useTable, match, exportRows } from '../core/useTable'
import TableFooter from '../components/TableFooter.vue'
import DetailDrawer from '../components/DetailDrawer.vue'

const S = computed(() => store.s)
const items = computed(() => FUNC_ITEMS.map((f) => ({ code: f[0], group: f[1], name: f[2], path: f[3], status: f[4] })))
const done = computed(() => Object.keys(S.value.checks).filter((k) => S.value.checks[k] === '确认').length)
const groupOpts = computed(() => ['全部分组', ...new Set(items.value.map((i) => i.group))])
const dlg = ref(false)
const cur = ref<any>(null)

const list = computed(() => items.value.filter((i) =>
  (!S.value.ui.checkGroup || S.value.ui.checkGroup === '全部分组' || i.group === S.value.ui.checkGroup) &&
  match(S.value.ui.checkQ, i.code, i.group, i.name, i.path, S.value.checks[i.code + '_note'])
))
const cols = [
  { label: '编号', prop: 'code' }, { label: '分组', prop: 'group' },
  { label: '功能点', prop: 'name' }, { label: '原型路径', prop: 'path' },
  { label: '状态', prop: 'status' },
  { label: '确认结果', prop: (r: any) => S.value.checks[r.code] || '待讨论' },
  { label: '调整意见', prop: (r: any) => S.value.checks[r.code + '_note'] || '' }
]
const tableRef = ref<any>(null)
const t = useTable(() => list.value, () => S.value.ui, cols, '功能需求核对结果.csv', tableRef)
const { page, size, maxPage, paged, range, targetCount, excludedCount, targets, allFiltered } = t

const detailFields = computed(() => !cur.value ? [] : [
  { label: '编号', value: cur.value.code, mono: true },
  { label: '确认结果', value: S.value.checks[cur.value.code] || '待讨论' },
  { label: '功能点', value: cur.value.name, wide: true },
  { label: '所属分组', value: cur.value.group },
  { label: '实现状态', value: cur.value.status },
  { label: '角色门禁说明', value: cur.value.code === 'H1' ? '三方角色的权限可在系统管理中维护，并作用于前端业务操作' : '—', wide: true },
  { label: '原型路径 / 入口', value: cur.value.path, wide: true },
  { label: '调整意见', value: S.value.checks[cur.value.code + '_note'] || '（未填写）', wide: true }
])

function resetFilters() { S.value.ui.checkQ = ''; S.value.ui.checkGroup = '全部分组' }
function onRowClick(row: any, col: any) { if (col?.type !== 'selection') openDetail(row) }
function openDetail(r: any) { cur.value = r; dlg.value = true }
function mark(code: string, checked: any) {
  if (!requireCan('checklist.edit')) return false
  S.value.checks[code] = checked ? '确认' : '待讨论'
  void persist()
  return true
}
function saveNote(code: string, value: string) {
  if (!requireCan('checklist.edit')) return
  S.value.checks[code + '_note'] = value
  void persist()
}
function markOne(code: string, v: boolean) {
  if (!mark(code, v)) return
  toast(code + (v ? ' 已确认保留' : ' 已置为待讨论'))
}
async function markBatch(v: boolean) {
  if (!requireCan('checklist.edit')) return
  const selected = targets.value.slice()
  if (!targets.value.length) { toast('请先选择要操作的功能点', 'warning'); return }
  const word = v ? '确认保留' : '置为待讨论'
  if (!await confirmAction('将选中的 ' + selected.length + ' 项功能点统一' + word + '？已有备注会保留。', '批量' + word) || !requireCan('checklist.edit')) return
  selected.forEach((r) => { S.value.checks[r.code] = v ? '确认' : '待讨论' })
  log('批量功能核对', selected.length + ' 项 → ' + word)
  void persist()
  toast(selected.length + ' 项已' + word)
  t.clearSel()
}
async function markAll(v: boolean) {
  if (!requireCan('checklist.edit')) return
  const word = v ? '确认保留' : '置为待讨论'
  if (!await confirmAction('将全部 ' + items.value.length + ' 项功能点统一' + word + '？此操作覆盖所有已有勾选（备注保留）。', '全部' + word) || !requireCan('checklist.edit')) return
  items.value.forEach((r) => { S.value.checks[r.code] = v ? '确认' : '待讨论' })
  log('全量功能核对', items.value.length + ' 项 → ' + word)
  void persist()
  toast('全部 ' + items.value.length + ' 项已' + word)
}
function doExport() {
  if (!t.doExport()) { toast('当前筛选结果为空，无可导出数据', 'warning'); return }
  log('导出功能核对筛选结果', list.value.length + ' 项')
  toast('已导出 ' + list.value.length + ' 项（含确认结果与调整意见）')
}
function exportSelected() {
  if (!targets.value.length) { toast('请先选择要导出的行', 'warning'); return }
  exportRows(targets.value, cols, '功能核对-选中项.csv')
  toast('已导出选中的 ' + targets.value.length + ' 项')
}
</script>

<template>
  <div class="page-head">
    <h2>功能需求核对</h2>
    <span class="desc">{{ items.length }} 项 · 逐条确认功能是否必要、描述是否准确</span>
    <div class="actions">
      <el-button size="small" @click="exportChecklist">导出文本核对结果</el-button>
      <el-button size="small" type="primary" :disabled="!can('checklist.edit')" @click="markAll(true)">全部确认</el-button>
    </div>
  </div>

  <div class="check-bar">
    <span class="count">已确认 {{ done }} / {{ items.length }}</span>
    <span class="muted">勾选表示确认保留；备注写明调整意见。本表用于确认功能完整性，不是验收清单。点击行可查看完整说明。</span>
  </div>

  <div class="filters">
    <el-select v-model="S.ui.checkGroup" size="small" style="width:150px"><el-option v-for="x in groupOpts" :key="x" :label="x" :value="x" /></el-select>
    <el-input v-model="S.ui.checkQ" size="small" placeholder="搜索编号 / 功能点 / 路径 / 备注" style="width:270px" clearable />
    <span class="muted">当前 {{ list.length }} 项</span>
    <el-button size="small" @click="resetFilters">重置</el-button>
    <el-button size="small" :disabled="!can('checklist.edit')" @click="markAll(false)">全部取消</el-button>
  </div>

  <div class="card">
    <el-table
      ref="tableRef" :data="paged" size="small" stripe row-key="code"
      row-class-name="clickable-row" @row-click="onRowClick"
      @selection-change="t.onSelectionChange">
      <el-table-column type="selection" width="42" reserve-selection />
      <el-table-column prop="code" label="编号" width="68" class-name="mono" />
      <el-table-column prop="group" label="分组" width="105" />
      <el-table-column prop="name" label="功能点" min-width="215" />
      <el-table-column prop="path" label="原型路径" min-width="185" show-overflow-tooltip />
      <el-table-column prop="status" label="状态" width="75"><template #default="{ row }"><el-tag size="small" type="success">{{ row.status }}</el-tag></template></el-table-column>
      <el-table-column label="确认" width="68" align="center">
        <template #default="{ row }"><el-checkbox :disabled="!can('checklist.edit')" :model-value="S.checks[row.code] === '确认'" @click.stop @change="(v: any) => mark(row.code, v)" /></template>
      </el-table-column>
      <el-table-column label="调整意见" min-width="165">
        <template #default="{ row }"><el-input :model-value="S.checks[row.code + '_note'] || ''" :disabled="!can('checklist.edit')" size="small" placeholder="备注" @click.stop @change="(value: string) => saveNote(row.code, value)" /></template>
      </el-table-column>
      <template #empty>
        <div class="empty-box"><span class="t">当前筛选条件下没有功能点</span><el-button size="small" @click="resetFilters">重置筛选</el-button></div>
      </template>
    </el-table>

    <TableFooter
      :page="page" :max-page="maxPage" :size="size" :total="list.length" :range="range"
      :target-count="targetCount" :all-filtered="allFiltered" :excluded-count="excludedCount"
      @update:page="t.setPage" @update:size="t.setSize"
      @clear="t.clearSel" @export="doExport" @reset="resetFilters"
      @select-page="t.selectPage" @select-all-filtered="t.selectAllFiltered">
      <template #actions>
        <el-button size="small" type="primary" :disabled="!targetCount || !can('checklist.edit')" @click="markBatch(true)">批量确认</el-button>
        <el-button size="small" :disabled="!targetCount || !can('checklist.edit')" @click="markBatch(false)">批量待讨论</el-button>
        <el-button size="small" :disabled="!targetCount" @click="exportSelected">导出选中</el-button>
      </template>
    </TableFooter>
  </div>

  <div class="notice info">权限配置由超级管理员在「系统管理 → 角色与权限」维护，配置和变更记录保存在 PostgreSQL。顶部演示账号用于核对三方分工，生产登录身份需要接入真实认证。</div>

  <DetailDrawer v-model="dlg" :title="cur?.code + ' · ' + (cur?.name || '')" subtitle="功能点详情 · 用于确认描述是否准确、是否必要" :fields="detailFields">
    <template #actions>
      <el-button size="small" type="primary" :disabled="!can('checklist.edit')" @click="markOne(cur.code, true)">确认保留</el-button>
      <el-button size="small" :disabled="!can('checklist.edit')" @click="markOne(cur.code, false)">置为待讨论</el-button>
      <span class="spacer"></span>
      <el-button size="small" @click="dlg = false">关闭</el-button>
    </template>
    <template #note>调整意见会随快照导出，可用于与客户逐条对齐；本表不是验收清单。</template>
  </DetailDrawer>
</template>
