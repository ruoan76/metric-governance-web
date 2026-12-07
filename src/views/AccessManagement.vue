<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { InputInstance } from 'element-plus'
import {
  accessConfig, accessUsers, can, canConfigure, isDemoSession, permissionGroups, roleIds, roles,
  createUser, saveRolePermissions, saveUserRoles, saveUserNames, type Permission, type Role, type RolePermissions, type UserRoles
} from '../access'
import { toast } from '../store'

const permissionDraft = ref<RolePermissions>(readPermissions())
const assignmentDraft = ref<UserRoles>({ ...accessConfig.value!.assignments })
const permissionReason = ref('')
const assignmentReason = ref('')
const nameReason = ref('')
const savingNames = ref(false)
const assignmentReasonInput = ref<InputInstance>()
const assignmentError = ref('')
const savingAssignments = ref(false)
const userDlg = ref(false)
const userForm = ref({ username: '', password: '', name: '', role: 'business' as Role, reason: '' })
const creatingUser = ref(false)
const nameDlg = ref(false)
const selectedUser = ref<any>(null)
const nameForm = ref({ name: '' })
const roleRows = computed(() => roleIds.map((role) => ({
  role,
  name: roles[role],
  users: accessUsers.value.filter((user: any) => user.active !== false && accessConfig.value?.assignments[user.id] === role).length,
  grants: accessConfig.value?.permissions[role].length ?? 0
})))
const permissionsChanged = computed(() => roleIds.some((role) => {
  const current = accessConfig.value!.permissions[role]
  const draft = permissionDraft.value[role]
  return current.length !== draft.length || draft.some((permission) => !current.includes(permission))
}))
const assignmentsChanged = computed(() => accessUsers.value.some((user: any) => assignmentDraft.value[user.id] !== accessConfig.value!.assignments[user.id]))
const hasAdmin = computed(() => accessUsers.value.some((user: any) => user.active !== false && assignmentDraft.value[user.id] === 'admin'))
const userRows = computed(() => [...accessUsers.value].sort((a: any, b: any) => roleIds.indexOf(assignmentDraft.value[a.id]) - roleIds.indexOf(assignmentDraft.value[b.id])))

watch(assignmentReason, () => { assignmentError.value = '' })
watch(assignmentsChanged, (changed) => { if (!changed) assignmentError.value = '' })

function readPermissions(): RolePermissions {
  const saved = accessConfig.value!.permissions
  return { business: [...saved.business], implementer: [...saved.implementer], admin: [...saved.admin] }
}

function togglePermission(role: Role, permission: Permission, enabled: boolean) {
  if (!can('role.manage') || !canConfigure(role, permission)) return
  const grants = permissionDraft.value[role]
  permissionDraft.value[role] = enabled ? [...grants, permission] : grants.filter((grant) => grant !== permission)
}

function setUserRole(userId: string, role: Role) {
  assignmentDraft.value = { ...assignmentDraft.value, [userId]: role }
}

async function savePermissions() {
  try {
    if (!await saveRolePermissions(permissionDraft.value, permissionReason.value)) return
    permissionDraft.value = readPermissions()
    permissionReason.value = ''
    toast('角色权限已保存')
  } catch (error) {
    toast(error instanceof Error ? error.message : '保存角色权限失败', 'error')
  }
}

async function saveAssignments() {
  if (!assignmentsChanged.value || !hasAdmin.value || savingAssignments.value) return
  if (!assignmentReason.value.trim()) {
    assignmentError.value = '请填写角色分配原因后保存'
    assignmentReasonInput.value?.focus()
    return
  }
  savingAssignments.value = true
  assignmentError.value = ''
  try {
    if (!await saveUserRoles(assignmentDraft.value, assignmentReason.value)) return
    assignmentDraft.value = { ...accessConfig.value!.assignments }
    assignmentReason.value = ''
    toast('用户角色已保存')
  } catch (error) {
    toast(error instanceof Error ? error.message : '保存用户角色失败', 'error')
  } finally {
    savingAssignments.value = false
  }
}

async function saveNames() {
  if (!selectedUser.value || savingNames.value) return
  const name = String(nameForm.value.name || '').trim()
  if (!name || name === selectedUser.value.name) { nameDlg.value = false; return }
  if (!nameReason.value.trim()) { toast('请填写名称变更原因', 'warning'); return }
  savingNames.value = true
  try {
    const names = Object.fromEntries(accessUsers.value.map((user: any) => [user.id, user.id === selectedUser.value.id ? name : user.name]))
    if (await saveUserNames(names, nameReason.value)) {
      nameReason.value = ''
      nameDlg.value = false
      toast('用户名称已保存')
    }
  } catch (error) {
    toast(error instanceof Error ? error.message : '保存用户名称失败', 'error')
  } finally { savingNames.value = false }
}

function openNameEditor(user: any) {
  selectedUser.value = user
  nameForm.value = { name: user.name }
  nameReason.value = ''
  nameDlg.value = true
}

async function submitUser() {
  if (creatingUser.value) return
  creatingUser.value = true
  try {
    await createUser(userForm.value)
    assignmentDraft.value = { ...accessConfig.value!.assignments }
    userDlg.value = false
    userForm.value = { username: '', password: '', name: '', role: 'business', reason: '' }
    toast('账号已创建并分配角色')
  } catch (error) {
    toast(error instanceof Error ? error.message : '创建用户失败', 'error')
  } finally {
    creatingUser.value = false
  }
}

function localTime(at: string) { return new Date(at).toLocaleString('zh-CN', { hour12: false }) }
</script>

<template>
  <div class="page-head"><h2>角色与权限</h2></div>

  <div class="card">
    <h3>角色概览</h3>
    <el-table :data="roleRows" size="small" row-key="role">
      <el-table-column prop="name" label="角色" min-width="180" />
      <el-table-column prop="users" label="用户数" width="120" />
      <el-table-column prop="grants" label="权限数" width="120" />
    </el-table>
  </div>

  <el-tabs>
    <el-tab-pane v-if="can('role.manage')" label="权限配置">
      <div class="card">
        <p class="muted access-note">保存后，使用该角色的用户立即按新权限操作。灰色选项由系统固定。</p>
        <form @submit.prevent="savePermissions">
          <div class="access-table-wrap">
            <table class="access-table" aria-label="角色权限矩阵">
              <thead>
                <tr>
                  <th scope="col">权限</th>
                  <th v-for="role in roleIds" :key="role" scope="col">{{ roles[role] }}</th>
                </tr>
              </thead>
              <tbody v-for="group in permissionGroups" :key="group.name">
                <tr class="access-group"><th scope="rowgroup" colspan="4">{{ group.name }}</th></tr>
                <tr v-for="(label, permission) in group.items" :key="permission">
                  <th scope="row">{{ label }}</th>
                  <td v-for="role in roleIds" :key="role">
                    <el-checkbox
                      :model-value="permissionDraft[role].includes(permission)"
                      :disabled="!canConfigure(role, permission)"
                      :aria-label="roles[role] + ' ' + label"
                      @change="(value) => togglePermission(role, permission, value === true)" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="access-save">
            <el-input v-model="permissionReason" placeholder="填写权限变更原因" aria-label="权限变更原因" maxlength="200" />
            <el-button type="primary" native-type="submit" :disabled="!permissionsChanged || !permissionReason.trim()">保存权限</el-button>
          </div>
        </form>
      </div>
    </el-tab-pane>

    <el-tab-pane v-if="can('user.role.assign')" label="用户与角色">
      <div class="card">
          <p class="muted access-note">每个用户分配一个角色，至少保留一位超级管理员。</p>
        <div class="user-toolbar">
          <div><div class="section-title">用户角色分配</div><div class="muted">显示名称用于系统展示，登录账号用于身份认证，角色决定可执行的业务动作。</div></div>
          <el-button v-if="!isDemoSession" size="small" type="primary" :disabled="savingAssignments" @click="userDlg = true">创建账号</el-button>
        </div>
        <form @submit.prevent="saveAssignments">
          <el-table :data="userRows" size="small" row-key="id" class="user-table">
            <el-table-column label="显示名称" min-width="220"><template #default="{ row }"><span class="user-name">{{ row.name }}</span></template></el-table-column>
            <el-table-column v-if="!isDemoSession" prop="username" label="登录账号" width="170" />
            <el-table-column label="角色" min-width="190">
              <template #default="{ row }">
                <el-select :model-value="assignmentDraft[row.id]" size="small" :aria-label="row.name + '角色'" :disabled="row.active === false || savingAssignments" @change="setUserRole(row.id, $event as Role)">
                  <el-option v-for="role in roleIds" :key="role" :label="roles[role]" :value="role" />
                </el-select>
              </template>
            </el-table-column>
            <el-table-column label="状态" width="100"><template #default="{ row }"><el-tag size="small" :type="row.active === false ? 'info' : 'success'">{{ row.active === false ? '已停用' : '启用' }}</el-tag></template></el-table-column>
            <el-table-column v-if="!isDemoSession" label="操作" width="90" fixed="right"><template #default="{ row }"><el-button size="small" link type="primary" @click="openNameEditor(row)">编辑名称</el-button></template></el-table-column>
          </el-table>
          <p v-if="!hasAdmin" class="access-error" role="alert">至少保留一位超级管理员</p>
          <div class="access-save">
            <el-input ref="assignmentReasonInput" v-model="assignmentReason" placeholder="角色分配原因（必填）"
              aria-label="角色分配原因" :aria-invalid="Boolean(assignmentError)"
              :aria-describedby="assignmentError ? 'assignment-reason-error' : undefined"
              :disabled="savingAssignments" maxlength="200" />
            <el-button type="primary" native-type="submit" :loading="savingAssignments" :disabled="!assignmentsChanged || !hasAdmin">保存用户角色</el-button>
          </div>
          <p v-if="assignmentError" id="assignment-reason-error" class="access-error" role="alert">{{ assignmentError }}</p>
          <p v-else-if="assignmentsChanged && hasAdmin && !savingAssignments" class="muted access-pending">角色变更待保存</p>
        </form>
      </div>
    </el-tab-pane>

    <el-tab-pane label="权限变更记录">
      <div class="card">
        <el-table :data="accessConfig?.audit ?? []" size="small" empty-text="暂无权限变更">
          <el-table-column label="操作时间" width="165">
            <template #default="{ row }">{{ localTime(row.at) }}</template>
          </el-table-column>
          <el-table-column label="操作人" min-width="145">
            <template #default="{ row }">{{ row.actor }}<br /><span class="muted">{{ roles[row.role] || row.role }}</span></template>
          </el-table-column>
          <el-table-column prop="action" label="操作" width="90" />
          <el-table-column label="变更前后" min-width="220">
            <template #default="{ row }">
              <div v-for="change in row.changes" :key="change.target">{{ change.target }}　{{ change.before }} → {{ change.after }}</div>
            </template>
          </el-table-column>
          <el-table-column prop="reason" label="变更原因" min-width="140" />
        </el-table>
      </div>
    </el-tab-pane>
  </el-tabs>

  <el-dialog v-model="userDlg" title="创建账号" width="560px" @closed="userForm.password = ''">
    <el-form label-width="130px" size="small">
      <el-form-item label="登录账号"><el-input v-model="userForm.username" placeholder="3–64 个字母、数字、点、下划线或连字符" maxlength="64" /></el-form-item>
      <el-form-item label="初始密码"><el-input v-model="userForm.password" type="password" autocomplete="new-password" placeholder="至少 10 个字符" maxlength="256" /></el-form-item>
      <el-form-item label="显示姓名"><el-input v-model="userForm.name" maxlength="120" /></el-form-item>
      <el-form-item label="初始角色"><el-select v-model="userForm.role" style="width:100%"><el-option v-for="role in roleIds" :key="role" :label="roles[role]" :value="role" /></el-select></el-form-item>
      <el-form-item label="授权原因"><el-input v-model="userForm.reason" type="textarea" :rows="2" maxlength="200" /></el-form-item>
    </el-form>
    <template #footer><el-button @click="userDlg = false">取消</el-button><el-button type="primary" :loading="creatingUser" :disabled="!userForm.username.trim() || userForm.password.length < 10 || !userForm.name.trim() || !userForm.reason.trim()" @click="submitUser">创建并分配角色</el-button></template>
  </el-dialog>

  <el-dialog v-model="nameDlg" title="编辑用户显示名称" width="500px">
    <div class="name-dialog-note">登录账号保持不变，显示名称会用于页面、审计和责任人记录。</div>
    <el-form label-width="100px" size="small">
      <el-form-item label="登录账号"><span class="mono">{{ selectedUser?.username || '演示账号' }}</span></el-form-item>
      <el-form-item label="显示名称"><el-input v-model="nameForm.name" maxlength="120" /></el-form-item>
      <el-form-item label="变更原因"><el-input v-model="nameReason" type="textarea" :rows="2" maxlength="200" placeholder="请输入名称调整原因" /></el-form-item>
    </el-form>
    <template #footer><el-button @click="nameDlg = false">取消</el-button><el-button type="primary" :loading="savingNames" :disabled="!nameForm.name.trim() || !nameReason.trim()" @click="saveNames">保存名称</el-button></template>
  </el-dialog>
</template>

<style scoped>
.access-note { margin: 0 0 12px; }
.access-table-wrap { overflow: auto; }
.access-table { width: 100%; min-width: 580px; border-collapse: collapse; font-size: 13px; }
.access-table th, .access-table td { padding: 4px 12px; border-bottom: 1px solid #ebeef5; }
.access-table thead th { background: #f5f7fa; padding-block: 8px; }
.access-table th:first-child { text-align: left; }
.access-table tbody th[scope="row"] { font-weight: 400; }
.access-table td { text-align: center; width: 21%; }
.access-group { background: #f5f7fa; }
.access-save { display: flex; gap: 10px; margin-top: 14px; max-width: 560px; }
.access-error { color: var(--el-color-danger); margin: 10px 0 0; }
.access-pending { margin: 10px 0 0; }
.user-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.section-title { font-size: 14px; font-weight: 600; margin-bottom: 4px; }
.user-name { font-weight: 500; color: #1d2129; }
.user-table :deep(.el-select) { width: 100%; max-width: 240px; }
.name-dialog-note { color: #86909c; font-size: 12px; line-height: 1.6; margin-bottom: 14px; }
</style>
