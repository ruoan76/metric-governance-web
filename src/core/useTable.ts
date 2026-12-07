/**
 * 列表页通用能力：分页、选择、批量目标、CSV 导出、模糊匹配。
 * 一个 composable + 一个纯函数，不引第三方库；各视图只管自己的列与动作。
 */
import { computed, nextTick, ref, watch } from 'vue'
import { downloadText } from '../utils/download'

/** 不区分大小写、去首尾空格的包含匹配；空查询直接放行 */
export function match(q: any, ...vals: any[]) {
  const s = String(q ?? '').trim().toLowerCase()
  if (!s) return true
  return vals.some((v) => String(v ?? '').toLowerCase().indexOf(s) >= 0)
}

type ExportColumn = { label: string; prop: string | ((row: any) => unknown) }

function csvCell(v: any) {
  const s = String(v ?? '').replace(/\r?\n/g, ' ').replace(/"/g, '""')
  return '"' + s + '"'
}

/** 导出当前筛选结果（不是当前页），BOM 保证 Excel 中文不乱码 */
export function exportRows(rows: any[], cols: ExportColumn[], filename: string) {
  if (!rows.length) return false
  const lines = [cols.map((c) => csvCell(c.label)).join(',')]
  rows.forEach((r) => lines.push(cols.map((c) => csvCell(typeof c.prop === 'function' ? c.prop(r) : r[c.prop])).join(',')))
  downloadText(filename, lines.join('\r\n'))
  return true
}

export function useTable(getRows: () => any[], getUi: () => any, cols: ExportColumn[], filename: string, externalTableRef?: any) {
  const page = ref(1)
  const selected = ref<any[]>([])
  const allFiltered = ref(false)   // 批量动作扩展到「当前筛选结果全部」
  // 全选状态下被单独取消勾选的行（排除法），使「全选 434 条再排除 3 条」成立，
  // 否则用户取消一行会从 434 骤降到 19 条，极易误操作
  const excluded = ref<any[]>([])
  const silent = ref(false)        // 程序性勾选期间屏蔽 selection-change，避免把 allFiltered 打回 false
  const tableRef = externalTableRef || ref<any>(null)

  const rows = computed(() => getRows())
  const size = computed(() => {
    const v = getUi()?.pageSize
    return v === 0 ? 0 : (v || 20)
  })
  const maxPage = computed(() => (size.value === 0 ? 1 : Math.max(1, Math.ceil(rows.value.length / size.value))))
  const paged = computed(() => (size.value === 0 ? rows.value : rows.value.slice((page.value - 1) * size.value, page.value * size.value)))
  const range = computed(() => {
    if (!rows.value.length) return '0 条'
    if (size.value === 0) return '1 - ' + rows.value.length + ' 条'
    const a = (page.value - 1) * size.value + 1
    return a + ' - ' + Math.min(page.value * size.value, rows.value.length) + ' 条'
  })
  /** 批量动作真正作用的对象：全选筛选结果时为「全量 - 排除项」，否则为表格精确选中的行。
   *  与当前页无关 —— 分页只影响显示，不影响批量范围。 */
  const targets = computed(() => (allFiltered.value ? rows.value.filter((r) => !excluded.value.includes(r)) : selected.value))
  const targetCount = computed(() => targets.value.length)
  const excludedCount = computed(() => excluded.value.length)
  /** 精确选择时的提示用：用户在表头全选只勾了本页，要让他知道全量在哪 */
  const pageOnly = computed(() => !allFiltered.value && targetCount.value > 0 && targetCount.value === paged.value.length && rows.value.length > paged.value.length)

  // 筛选导致条数变化时回到第一页；翻页本身不改变 rows.length，不会被打断
  watch(() => rows.value.length, () => { page.value = 1 })
  watch(maxPage, (m) => { if (page.value > m) page.value = m })

  /** 筛选变化导致「行集合」变化时清空选择，避免旧筛选勾选的行被批量动作误伤。
   *  同一批行的状态变更（受理 / 裁定 / 补录）ID 不变，不会误清。 */
  watch(
    () => rows.value.map((r: any) => String(r?.id ?? r?.row ?? r?.code ?? '')).join('|'),
    () => { if (selected.value.length || excluded.value.length || allFiltered.value) clearSel() }
  )

  /** 程序性勾选：屏蔽 selection-change，避免被当成用户操作 */
  function programmatic(fn: () => void) {
    silent.value = true
    fn()
    nextTick(() => { silent.value = false })
  }
  /** 把本页所有行在表格里勾上，保持「看到的状态」与「作用范围」一致 */
  function syncPageSelection() {
    programmatic(() => {
      tableRef.value?.clearSelection?.()
      paged.value.forEach((r) => tableRef.value?.toggleRowSelection?.(r, true))
    })
    selected.value = paged.value.slice()
  }

  function onSelectionChange(v: any[]) {
    if (silent.value) return
    selected.value = v
    if (!allFiltered.value) return
    // 全选状态下用户动了勾选：本页未勾的记为排除，重新勾上的移出排除
    paged.value.forEach((r) => {
      const on = v.includes(r)
      const off = excluded.value.includes(r)
      if (on && off) excluded.value = excluded.value.filter((x) => x !== r)
      if (!on && !off) excluded.value = excluded.value.concat(r)
    })
  }
  function setPage(v: number) { page.value = v }
  function setSize(v: number) {
    getUi().pageSize = v
    page.value = 1
  }
  function clearSel() {
    allFiltered.value = false
    excluded.value = []
    selected.value = []
    programmatic(() => tableRef.value?.clearSelection?.())
  }
  function selectPage() {
    allFiltered.value = false
    excluded.value = []
    syncPageSelection()
  }
  function selectAllFiltered() {
    allFiltered.value = true
    excluded.value = []
    syncPageSelection()
  }
  // 全选状态下翻页 / 改每页条数，新页也保持全勾（否则会出现「第 2 页一条没选」的错觉）
  watch([() => page.value, () => size.value], () => { if (allFiltered.value) syncPageSelection() })

  function doExport() {
    const ok = exportRows(rows.value, cols, filename)
    return ok
  }
  return {
    page, size, maxPage, paged, rows, range, selected, allFiltered, excluded, targets, targetCount, excludedCount, pageOnly, tableRef,
    onSelectionChange, setPage, setSize, clearSel, selectPage, selectAllFiltered, doExport
  }
}
