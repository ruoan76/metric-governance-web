export function normalizeUnit(value: unknown): string {
  return String(value ?? '').trim()
}

export function unitOptions(requirements: any[], indicators: any[]): string[] {
  const values = new Set<string>()
  for (const item of [...requirements, ...indicators]) {
    const unit = normalizeUnit(item?.unit)
    if (unit && unit !== '—') values.add(unit)
  }
  return [...values].sort((left, right) => left.localeCompare(right, 'zh-CN'))
}
