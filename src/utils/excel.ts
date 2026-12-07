/**
 * Excel 客户端解析 —— 沿用 apps/front 的 ImportDialog.vue 写法。
 * 关键点：header:1 二维数组模式能保留 V1.4「第 10 列无表头」的待办列
 *（按对象模式解析会整列丢掉「手动录入分值」28 条）；raw:false 保留原表文本，
 * 避免 `% ，最高为100`、公式长文本被转成数字。
 */
import * as XLSX from '@lambo-design/xlsx'

export interface ImportSummary {
  fileName: string
  sheetNames: string[]
  sheet: string
  rows: number
  cols: number
  headers: string[]
  headerlessCol: number   // 1-based；0 表示未发现无表头列
  headerlessFilled: number
  preview: any[][]
  matrix: any[][]
}

export async function readExcel(file: File): Promise<ImportSummary> {
  const buf = await file.arrayBuffer()
  const wb = XLSX.read(buf, { type: 'array', raw: false })
  const sheet = wb.Sheets[wb.SheetNames[0]]
  const matrix: any[][] = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    defval: '',
    raw: false
  }) as any[][]

  const headers = (matrix[0] || []).map((x) => String(x ?? '').trim())
  const cols = matrix.slice(0, 40).reduce((m, r) => Math.max(m, r.length), headers.length)

  // 无表头列：首行该列为空，但其后若干行有值（真实 V1.4 的第 10 列待办）
  let headerlessCol = 0
  let headerlessFilled = 0
  for (let c = 0; c < cols; c++) {
    if (headers[c]) continue
    const filled = matrix.slice(1).filter((r) => String(r[c] ?? '').trim() !== '').length
    if (filled > headerlessFilled) {
      headerlessCol = c + 1
      headerlessFilled = filled
    }
  }

  return {
    fileName: file.name,
    sheetNames: wb.SheetNames,
    sheet: wb.SheetNames[0],
    rows: matrix.length,
    cols,
    headers,
    headerlessCol,
    headerlessFilled,
    preview: matrix.slice(0, 6),
    matrix
  }
}

/** 按表头名称取列，不依赖固定列序 */
export function columnByName(s: ImportSummary, name: string): number {
  return s.headers.findIndex((h) => h === name || h.indexOf(name) >= 0)
}

/**
 * 读全部 sheet 的二维矩阵 —— 用于「需求提报模板」这类多 sheet 文件。
 * 模板把「需求提报」放第一个，但用户可能调整顺序、只保留一个 sheet，
 * 所以按名称找目标 sheet，找不到再回落到第一个。
 */
export function readAllSheets(file: File): Promise<{ sheetNames: string[]; sheets: Record<string, any[][]> }> {
  return file.arrayBuffer().then((buf) => {
    const wb = XLSX.read(buf, { type: 'array', raw: false })
    const sheets: Record<string, any[][]> = {}
    wb.SheetNames.forEach((n) => {
      sheets[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '', raw: false }) as any[][]
    })
    return { sheetNames: wb.SheetNames, sheets }
  })
}

/** 生成并下载一个 .xlsx 工作簿（模板下载用；浏览器端直接触发下载） */
export function writeWorkbook(filename: string, sheets: { name: string; matrix: any[][]; cols?: number[]; autofilter?: boolean }[]) {
  const wb = XLSX.utils.book_new()
  sheets.forEach((s) => {
    const ws = XLSX.utils.aoa_to_sheet(s.matrix)
    if (s.cols) ws['!cols'] = s.cols.map((w) => ({ wch: w }))
    if (s.autofilter !== false && s.matrix.length > 1) {
      const width = s.matrix[0].length
      ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: s.matrix.length - 1, c: width - 1 } }) }
    }
    XLSX.utils.book_append_sheet(wb, ws, s.name)
  })
  XLSX.writeFile(wb, filename)
}

/** 导入校验摘要（文本，可直接展示 / 随交付单导出） */
export function summaryText(s: ImportSummary): string {
  const lines = [
    '指标治理台账 · 导入校验摘要',
    '文件：' + s.fileName + '　Sheet：' + s.sheet + '（共 ' + s.sheetNames.length + ' 个）',
    '规模：' + s.rows + ' 行 × ' + s.cols + ' 列',
    '表头命中：' + s.headers.filter(Boolean).length + ' / ' + s.cols + ' 列',
    s.headerlessCol
      ? '无表头待办列：第 ' + s.headerlessCol + ' 列，非空 ' + s.headerlessFilled + ' 条（已保留，未整列丢弃）'
      : '无表头待办列：未发现',
    '',
    '前 5 行预览：'
  ]
  s.preview.forEach((r, i) => lines.push('  ' + (i + 1) + ' | ' + r.slice(0, 12).map((x) => String(x ?? '').slice(0, 18)).join(' | ')))
  lines.push('', '说明：本工具只做台账登记，导入不写库、不执行 ETL。')
  return lines.join('\n')
}
