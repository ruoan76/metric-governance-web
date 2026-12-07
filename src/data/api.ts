/**
 * PostgreSQL API 接入层。基线由后端从 governance_catalog 读取，
 * 台账状态和角色权限由后端保存。
 */

export interface DataApi {
  loadBaseline(): Promise<any>
  loadState(): Promise<any | null>
  saveState(state: Record<string, unknown>): Promise<any>
  clearState(): Promise<any>
  replaceState(state: any): Promise<any>
  loadSnapshot(): Promise<any>
  login(username: string, password: string): Promise<void>
  logout(): Promise<void>
  loadSession(): Promise<any>
  loadAccess(): Promise<any>
  createUser(input: any): Promise<any>
  selectDemoUser(userId: string): Promise<void>
  saveAccess(input: any): Promise<any>
}

let csrfToken = ''
let stateVersion = 0

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.method && init.method !== 'GET' && csrfToken ? { 'X-CSRF-Token': csrfToken } : {}), ...init?.headers }
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new ApiError(res.status, body?.detail || `数据库 API 请求失败：HTTP ${res.status}`)
  }
  if (res.status === 204) return undefined as T
  return res.json()
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export const api: DataApi = {
  loadBaseline: () => request('/api/baseline'),
  loadState: async () => {
    const result = await request<any>('/api/state')
    stateVersion = result.recordVersion
    return result.state
  },
  saveState: async (changes) => {
    changes = Object.fromEntries(Object.entries(changes).filter(([key]) => !['audit', 'assets', 'role', 'overrides'].includes(key)))
    const result = await request<any>('/api/state/changes', { method: 'PUT', body: JSON.stringify({ changes, expectedVersion: stateVersion }) })
    stateVersion = result.recordVersion
    return result
  },
  clearState: async () => { const result = await request<any>('/api/state/snapshot', { method: 'DELETE', body: JSON.stringify({ expectedVersion: stateVersion }) }); stateVersion = result.recordVersion; return result },
  replaceState: async (state) => { const result = await request<any>('/api/state/snapshot', { method: 'PUT', body: JSON.stringify({ state, expectedVersion: stateVersion }) }); stateVersion = result.recordVersion; return result },
  loadSnapshot: async () => (await request<any>('/api/state/snapshot')).state,
  login: (username, password) => request('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  loadSession: async () => {
    const session = await request<any>('/api/session')
    csrfToken = session.csrfToken || ''
    return session
  },
  loadAccess: () => request('/api/access'),
  createUser: (input) => request('/api/admin/users', { method: 'POST', body: JSON.stringify(input) }),
  selectDemoUser: (userId) => request('/api/dev/session', { method: 'POST', body: JSON.stringify({ userId }) }),
  saveAccess: (input) => request('/api/access', { method: 'PUT', body: JSON.stringify(input) })
}

/** 导出整份状态快照（多人共享 / 版本回溯 / 迁移到后端时导入） */
export function snapshotOf(state: any, meta: any) {
  return {
    format: 'metric-governance-snapshot@1',
    exportedAt: new Date().toISOString(),
    baseline: meta,
    state
  }
}
