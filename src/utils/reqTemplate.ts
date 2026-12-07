/**
 * 需求池批量提报：模板生成 + 导入校验。
 *
 * 两条硬约束来自项目既有口径：
 * 1. 模板不含「编号」列 —— REQ-NNNN 由导出脚本按原表行号生成（仅定位），
 *    新增需求用 REQN- 过程编号由系统分配，禁止人工手写实体编号。
 * 2. 批次必须是真实批次实体（reqBatches），编造的批次会破坏批次门控与交付单统计，一律阻断；
 *    模块允许新值但只给警告 —— 真实数据里模块口径在演进，不能把新模块挡在门外。
 *
 * 周期 / 组织维度的校验刻意做成「软提示」：真实 V1.4 里存在「自然天」「省、市」
 * 「品规*（省公司、市公司）」这类自由写法，硬卡枚举会把存量写法判成错误。
 */
import { readAllSheets, writeWorkbook } from './excel'

export interface ReqField {
  key: string
  label: string
  aliases: string[]
  width: number
  hint: string
}

/** 模板列定义（顺序即导出列序，导入时按表头名匹配，不依赖顺序） */
export const REQ_FIELDS: ReqField[] = [
  { key: 'name', label: '指标需求名称 *', aliases: ['指标需求名称', '指标名称', '需求名称'], width: 30, hint: '必填。一条需求一行，名称写完整口径，不要用简称。' },
  { key: 'module', label: '来源模块 *', aliases: ['来源模块', '模块', '业务模块'], width: 14, hint: '必填。见「可选值」页；填新模块会给出警告，不阻断。' },
  { key: 'batch', label: '所属批次 *', aliases: ['所属批次', '批次', '需求批次'], width: 20, hint: '必填。必须与真实批次实体完全一致，编造的批次会被拒绝。' },
  { key: 'unit', label: '单位', aliases: ['单位', '计量单位'], width: 8, hint: '如 万元、%、箱、元/箱。' },
  { key: 'formula', label: '计算公式', aliases: ['计算公式', '公式', '计算口径'], width: 44, hint: '写分子/分母或加减关系，便于后续转指标时直接沿用。' },
  { key: 'explain', label: '指标解释', aliases: ['指标解释', '解释', '指标说明'], width: 44, hint: '一句话说明这个指标衡量什么。' },
  { key: 'cycle', label: '统计周期', aliases: ['统计周期', '周期'], width: 20, hint: '多个用「、」分隔，如 自然月、年累月。' },
  { key: 'dims', label: '组织维度', aliases: ['组织维度', '维度', '统计维度'], width: 24, hint: '多个用「、」分隔，如 省公司、市公司。' },
  { key: 'tag', label: '指标标签', aliases: ['指标标签', '标签'], width: 18, hint: '如 4+X、行业4+X指标；没有可留空。' },
  { key: 'note', label: '备注 / 待办', aliases: ['备注 / 待办', '备注', '待办', '备注/待办'], width: 34, hint: '提报时的补充说明、待确认事项。' }
]

function normHeader(h: any): string {
  return String(h ?? '')
    .replace(/[*＊]/g, '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\s+/g, '')
    .trim()
}

function normText(v: any): string {
  return String(v ?? '').replace(/\u3000/g, ' ').replace(/\s+/g, ' ').trim()
}

/** 多值统一分隔符为「、」，便于与既有数据写法对齐 */
function normList(v: any): string {
  return normText(v).replace(/[,，;；/]/g, '、').replace(/、+/g, '、')
}

function splitList(v: string): string[] {
  return v ? v.split('、').map((x) => x.trim()).filter(Boolean) : []
}

/** 生成并下载「需求批量提报模板」 */
export function downloadReqTemplate(DATA: any) {
  const modules = Object.keys(DATA.reqModules || {})
  const batches = Object.keys(DATA.reqBatches || {})
  const cycles = (DATA.enums?.cycle || []).map((x: any) => x.value)
  const orgs = (DATA.enums?.org || []).map((x: any) => x.value)

  const main: any[][] = [REQ_FIELDS.map((f) => f.label)]

  const options: any[][] = [['类别', '可选值', '说明']]
  modules.forEach((m) => options.push(['来源模块', m, '现有模块（共 ' + modules.length + ' 个）']))
  batches.forEach((b) => options.push(['所属批次', b, '真实批次实体，' + (DATA.reqBatches[b] || 0) + ' 条需求']))
  cycles.forEach((c) => options.push(['统计周期', c, (DATA.enums.cycle.find((x: any) => x.value === c) || {}).desc || '']))
  orgs.forEach((o) => options.push(['组织维度', o, (DATA.enums.org.find((x: any) => x.value === o) || {}).desc || '']))

  const guide: any[][] = [
    ['需求批量提报 · 填写说明'],
    [''],
    ['1', '只填第一个 sheet「需求提报」，一行一条需求；整行为空的会被自动跳过。'],
    ['2', '没有「编号」列是故意的：REQ-NNNN 按原表行号生成仅用于定位，新增需求由系统分配 REQN- 过程编号，禁止手写实体编号。'],
    ['3', '指标需求名称、来源模块、所属批次为必填；其余可留空，导入后仍可在台账里补录。'],
    ['4', '所属批次必须与「可选值」页的批次完全一致；编造的批次会破坏批次门控与交付单统计，导入时直接拒绝。'],
    ['5', '来源模块填了清单外的新模块，只给警告不阻断，导入后请到实时清单确认归口。'],
    ['6', '统计周期、组织维度多个值用「、」分隔；非标准写法（如「自然天」「省、市」）只提示、不拒绝——存量数据本来就这么写。'],
    ['7', '与现有需求「名称 + 模块 + 批次」完全相同的行会被自动跳过，不会产生重复台账。'],
    ['8', '本工具只登记台账，不执行计算、不写指标值。导入的需求状态为「待受理」，可再用批量受理 / 批量转指标推进。'],
    [''],
    ['填写示例（仅示意，不要复制到需求提报表）'],
    ['指标需求名称', '来源模块', '所属批次', '单位', '计算公式', '指标解释', '统计周期', '组织维度', '指标标签', '备注 / 待办'],
    ['示例：重点品牌单箱销售额', '经济运行', batches[0] || '', '元/箱', '重点品牌销售额/重点品牌销量', '反映重点品牌单箱结构水平', '自然月、年累月', '省公司、市公司', '4+X', '如需市级拆分请注明']
  ]

  writeWorkbook('需求批量提报模板.xlsx', [
    { name: '需求提报', matrix: main, cols: REQ_FIELDS.map((f) => f.width), autofilter: false },
    { name: '可选值', matrix: options, cols: [14, 26, 60] },
    { name: '填写说明', matrix: guide, cols: [18, 26, 26, 26, 26, 26, 26, 26, 26, 26], autofilter: false }
  ])
}

export interface ReqRowResult {
  line: number                    // Excel 行号（含表头，从 2 开始是数据）
  name: string
  module: string
  batch: string
  verdict: 'ok' | 'skip' | 'error'
  issues: string[]
  data: any
}

export interface ReqParseResult {
  fileName: string
  sheet: string
  total: number                 // 有效数据行（整行为空的已剔除）
  ok: ReqRowResult[]
  skip: ReqRowResult[]
  error: ReqRowResult[]
  missingCols: string[]
  warnings: number              // 仅警告但可导入的行数
}

/** 解析并校验用户提报的 Excel */
export async function parseReqFile(file: File, DATA: any, S: any): Promise<ReqParseResult> {
  const { sheets, sheetNames } = await readAllSheets(file)
  const target = sheetNames.find((n) => /需求提报|需求|提报/.test(n)) || sheetNames[0]
  const matrix = sheets[target] || []

  // 表头行：第一个非空行
  const headIdx = matrix.findIndex((r) => r.some((c) => normText(c)))
  const header = headIdx >= 0 ? matrix[headIdx].map(normHeader) : []

  // 列映射：每个字段找最匹配的表头
  const colOf: Record<string, number> = {}
  const missingCols: string[] = []
  REQ_FIELDS.forEach((f) => {
    let idx = header.findIndex((h) => h === normHeader(f.label))
    if (idx < 0) idx = header.findIndex((h) => f.aliases.some((a) => h === normHeader(a)))
    if (idx < 0) idx = header.findIndex((h) => f.aliases.some((a) => h.indexOf(normHeader(a)) >= 0))
    if (idx >= 0) colOf[f.key] = idx
    else if (f.key === 'name' || f.key === 'module' || f.key === 'batch') missingCols.push(f.label)
  })

  const modules = new Set(Object.keys(DATA.reqModules || {}))
  const batches = new Set(Object.keys(DATA.reqBatches || {}))
  const cycles = new Set((DATA.enums?.cycle || []).map((x: any) => x.value))

  // 现有台账的重复键
  const seen = new Set<string>()
  ;(S?.requirements || []).forEach((r: any) => {
    if (r.name) seen.add([normText(r.name), normText(r.module), normText(r.batch)].join('|'))
  })

  const ok: ReqRowResult[] = []
  const skip: ReqRowResult[] = []
  const error: ReqRowResult[] = []
  let warnings = 0

  const rows = matrix.slice(headIdx + 1)
  rows.forEach((raw, i) => {
    const line = headIdx + 2 + i
    const get = (k: string) => (colOf[k] === undefined ? '' : raw[colOf[k]])
    const name = normText(get('name'))
    const module = normText(get('module'))
    const batch = normText(get('batch')).toUpperCase()
    // 整行空 → 跳过，不计入统计
    if (!name && !module && !batch && !normText(get('formula')) && !normText(get('note'))) return

    const issues: string[] = []
    let verdict: ReqRowResult['verdict'] = 'ok'

    if (!name) { issues.push('指标需求名称必填'); verdict = 'error' }
    if (!module) { issues.push('来源模块必填'); verdict = 'error' }
    if (!batch) { issues.push('所属批次必填'); verdict = 'error' }
    else if (!batches.has(batch)) { issues.push('批次「' + batch + '」不是真实批次实体'); verdict = 'error' }

    // 软提示：不阻断
    if (module && !modules.has(module)) issues.push('模块「' + module + '」不在现有清单，导入后需确认归口')
    const cycleRaw = normList(get('cycle'))
    const badCycle = splitList(cycleRaw).filter((c) => !cycles.has(c))
    if (badCycle.length) issues.push('周期「' + badCycle.join('、') + '」不在标准枚举，建议对齐')

    const data = {
      row: '导入',
      name,
      module,
      batch,
      unit: normText(get('unit')),
      formula: normText(get('formula')),
      explain: normText(get('explain')),
      cycle: cycleRaw,
      dims: normList(get('dims')),
      tag: normText(get('tag')),
      note: normText(get('note'))
    }

    const result: ReqRowResult = { line, name, module, batch, verdict, issues, data }

    if (verdict !== 'error') {
      const key = [name, module, batch].join('|')
      if (seen.has(key)) {
        result.verdict = 'skip'
        result.issues = ['与已有需求完全同名同模块同批次，将跳过']
      } else {
        seen.add(key)
      }
    }

    if (result.verdict === 'error') error.push(result)
    else if (result.verdict === 'skip') skip.push(result)
    else { ok.push(result); if (issues.length) warnings++ }
  })

  return { fileName: file.name, sheet: target, total: rows.length ? ok.length + skip.length + error.length : 0, ok, skip, error, missingCols, warnings }
}
