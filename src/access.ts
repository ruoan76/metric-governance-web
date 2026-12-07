import { computed, readonly, shallowRef } from 'vue'
import { api } from './data/api'

export const roles = {
  business: '业务归口方',
  implementer: '数据治理实施方',
  admin: '超级管理员'
} as const
export type Role = keyof typeof roles
export const roleIds = Object.keys(roles) as Role[]

export const permissionGroups = [
  { name: '需求与业务口径', items: {
    'requirement.create': '新增需求', 'requirement.edit': '维护需求字段', 'requirement.import': '导入需求', 'summary.edit': '维护汇总需求',
    'requirement.accept': '受理需求', 'requirement.merge': '标记同义归并',
    'requirement.convert': '需求转指标', 'business.definition': '补录业务定义',
    'business.rule': '裁定业务口径', 'business.link': '确认或取消汇总关联',
    'issue.create': '新建问题单', 'issue.edit': '维护问题单'
  } },
  { name: '技术登记与核对', items: {
    'indicator.edit': '新增指标或修改指标状态', 'mapping.edit': '登记落表、来源和脚本',
    'gap.close': '标记缺口闭环', 'gate.submit': '登记门控证据',
    'checklist.edit': '填写功能核对结果'
  } },
  { name: '流程与数据管理', items: {
    'batch.create': '新建批次', 'gate.confirm': '确认发布门控',
    'batch.task': '维护阶段任务与负责人',
    'batch.advance': '推进批次', 'batch.publish': '发布批次', 'batch.archive': '归档批次',
    'snapshot.export': '导出快照', 'snapshot.import': '覆盖导入快照',
    'ledger.reset': '重置台账', 'audit.view': '查看业务审计',
    'role.manage': '维护角色权限', 'user.role.assign': '分配用户角色'
  } }
] as const

type PermissionKey<T> = T extends { items: infer Items } ? keyof Items : never
export type Permission = PermissionKey<(typeof permissionGroups)[number]>
export type RolePermissions = Record<Role, Permission[]>

export const permissionLabels = Object.assign({}, ...permissionGroups.map((group) => group.items)) as Record<Permission, string>
const permissionIds = Object.keys(permissionLabels) as Permission[]
const management: Permission[] = ['role.manage', 'user.role.assign']
const adminOnly: Permission[] = ['gate.confirm', 'batch.advance', 'batch.publish', 'batch.archive', 'snapshot.import', 'ledger.reset', ...management]
const common: Permission[] = ['snapshot.export', 'audit.view']

export function canConfigure(role: Role, permission: Permission) {
  if (management.includes(permission)) return false
  if (adminOnly.includes(permission)) return role === 'admin'
  if (role === 'admin') return true
  return true
}

export const demoUsers = [
  { id: 'business-demo', name: '业务人员（演示）', initialRole: 'business' },
  { id: 'implementation-demo', name: '实施人员（演示）', initialRole: 'implementer' },
  { id: 'release-demo', name: '超级管理员（演示）', initialRole: 'admin' }
] as const
export type UserRoles = Record<string, Role>

interface AccessAudit {
  actor: string
  role: Role
  at: string
  reason: string
  changes: { target: string; before: string; after: string }[]
  action: '权限调整' | '角色分配' | '用户信息'
}

interface AccessConfig {
  permissions: RolePermissions
  assignments: Record<string, Role>
  users: { id: string; name: string; username?: string; active: boolean }[]
  audit: AccessAudit[]
  version: number
}

const defaults: RolePermissions = {
  business: ['requirement.create', 'requirement.edit', 'requirement.import', 'requirement.accept', 'requirement.merge', 'summary.edit',
    'business.definition', 'business.rule', 'business.link', 'issue.create', 'issue.edit', 'batch.task', 'checklist.edit', ...common],
  implementer: ['requirement.import', 'requirement.convert', 'indicator.edit', 'mapping.edit',
    'gap.close', 'gate.submit', 'batch.create', 'batch.task', 'checklist.edit', ...common],
  admin: permissionIds
}

const config = shallowRef<AccessConfig>()
const userId = shallowRef<string>('implementation-demo')
const session = shallowRef<any>(null)
export const accessConfig = readonly(config)
export const accessUsers = computed(() => session.value?.demo ? demoUsers : (config.value?.users || []))
export const currentUser = computed(() => demoUsers.find((user) => user.id === userId.value) || session.value?.user)
export const currentRole = computed(() => config.value?.assignments[userId.value] || session.value?.user?.roles?.[0])
export const isDemoSession = computed(() => session.value?.demo === true)

function normalize(permissions: RolePermissions): RolePermissions {
  return Object.fromEntries(roleIds.map((role) => [role, permissionIds.filter((permission) =>
    (role === 'admin' && management.includes(permission)) ||
    (canConfigure(role, permission) && permissions[role].includes(permission))
  )])) as RolePermissions
}

export async function initAccess() {
  session.value = await api.loadSession()
  const mayViewAdminConfig = session.value.demo || ['role.manage', 'user.role.assign'].some((permission) => session.value.permissions.includes(permission))
  const saved = mayViewAdminConfig ? await api.loadAccess() as AccessConfig : null
  const assignments = saved?.assignments ?? Object.fromEntries(demoUsers.map((user) => [user.id, user.initialRole])) as UserRoles
  if ((saved && (!Object.values(assignments).every((role) => roleIds.includes(role)) || !Object.values(assignments).includes('admin'))) ||
      (saved && (!roleIds.every((role) => Array.isArray(saved.permissions?.[role])) || !Array.isArray(saved.audit)))) {
    throw new Error('数据库角色权限配置不完整')
  }
  config.value = { ...saved, assignments, permissions: normalize(saved?.permissions ?? defaults), users: saved?.users ?? [], audit: saved?.audit ?? [], version: saved?.version ?? 0 }
  userId.value = session.value.user.id
}

export async function selectUser(id: string) {
  const next = demoUsers.find((user) => user.id === id)
  if (!next || next.id === userId.value) return
  if (!session.value?.demo) return
  await api.selectDemoUser(next.id)
  await initAccess()
}

export function can(permission: Permission) {
  const role = currentRole.value
  if (session.value && !session.value.demo) return session.value.permissions.includes(permission)
  return !!role && config.value?.permissions[role].includes(permission) === true
}

export async function saveRolePermissions(permissions: RolePermissions, reason: string) {
  if (!can('role.manage')) throw new Error('当前用户无权维护角色权限')
  const next = normalize(permissions)
  const expectedVersion = config.value!.version
  const changes = roleIds.flatMap((role) => {
    const before = config.value!.permissions[role]
    return permissionIds.flatMap((permission) => {
      const wasGranted = before.includes(permission)
      const granted = next[role].includes(permission)
      return wasGranted === granted ? [] : [{
        target: roles[role] + ' · ' + permissionLabels[permission],
        before: wasGranted ? '已授予' : '未授予', after: granted ? '已授予' : '未授予'
      }]
    })
  })
  return commit({ permissions: next }, '权限调整', reason, changes, expectedVersion)
}

export async function saveUserRoles(assignments: UserRoles, reason: string) {
  if (!can('user.role.assign')) throw new Error('当前用户无权分配角色')
  const users = accessUsers.value.filter((user: any) => user.active !== false)
  if (!users.every((user: any) => roleIds.includes(assignments[user.id])) || Object.keys(assignments).length !== users.length) throw new Error('请选择有效角色')
  if (!users.some((user: any) => assignments[user.id] === 'admin')) throw new Error('至少保留一位超级管理员')
  const next = Object.fromEntries(users.map((user: any) => [user.id, assignments[user.id]])) as UserRoles
  const changes = users.flatMap((user: any) => {
    const before = config.value!.assignments[user.id]
    return before === next[user.id] ? [] : [{ target: user.name, before: roles[before], after: roles[next[user.id]] }]
  })
  return commit({ assignments: next }, '角色分配', reason, changes, config.value!.version)
}

export async function saveUserNames(names: Record<string, string>, reason: string) {
  if (!can('user.role.assign')) throw new Error('当前用户无权修改用户名称')
  const users = accessUsers.value.filter((user: any) => user.active !== false)
  const changes = users.flatMap((user: any) => {
    const next = String(names[user.id] || '').trim()
    if (!next || next === user.name) return []
    return [{ target: user.name, before: user.name, after: next }]
  })
  if (!changes.length) return false
  if (!reason.trim()) throw new Error('请填写名称变更原因')
  await api.saveAccess({
    action: '用户信息',
    reason: reason.trim(),
    expectedVersion: config.value!.version,
    users: users.map((user: any) => ({ id: user.id, name: String(names[user.id] || '').trim() }))
  })
  await initAccess()
  return true
}

export async function createUser(input: { username: string; password: string; name: string; role: Role; reason: string }) {
  if (!can('user.role.assign')) throw new Error('当前用户无权创建用户')
  await api.createUser(input)
  await initAccess()
}


async function commit(patch: Partial<AccessConfig>, action: AccessAudit['action'], reason: string, changes: AccessAudit['changes'], expectedVersion: number) {
  if (!changes.length) return false
  if (!reason.trim()) throw new Error('请填写变更原因')
  await api.saveAccess({
    action,
    reason: reason.trim(),
    expectedVersion,
    permissions: patch.permissions ?? config.value!.permissions,
    assignments: patch.assignments ?? config.value!.assignments
  })
  await initAccess()
  return true
}
