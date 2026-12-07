/** 极简下载工具：不引第三方库，Blob + a[download] 即可 */

function save(filename: string, content: string, mime: string, bom = false) {
  const blob = new Blob([bom ? '\ufeff' + content : content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 文本交付单 / 核对结果（带 BOM，Excel 打开中文不乱码） */
export function downloadText(filename: string, text: string) {
  save(filename, text, 'text/plain;charset=utf-8', true)
}

/** JSON 数据快照（不带 BOM，保证可被 JSON.parse） */
export function downloadJson(filename: string, data: any) {
  save(filename, JSON.stringify(data, null, 2), 'application/json;charset=utf-8', false)
}
