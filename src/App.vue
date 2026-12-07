<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { store, init, go, reset, exportSnapshot, importSnapshot, can, requireCan, roleName, toast } from './store'
import { currentUser, currentRole, demoUsers, selectUser, isDemoSession } from './access'
import { api } from './data/api'
import AccessManagement from './views/AccessManagement.vue'
import { snapshotStats } from './core/rules.js'
import ExcelCheck from './components/ExcelCheck.vue'
import Dashboard from './views/Dashboard.vue'
import Requirements from './views/Requirements.vue'
import HzReqs from './views/HzReqs.vue'
import Batches from './views/Batches.vue'
import Issues from './views/Issues.vue'
import Indicators from './views/Indicators.vue'
import Mappings from './views/Mappings.vue'
import Assets from './views/Assets.vue'
import Checklist from './views/Checklist.vue'

const MENUS = [
  ['dashboard', '工作台'], ['requirements', '需求池'], ['hzreqs', '汇总需求'],
  ['batches', '批次管理'], ['issues', '口径裁定'], ['indicators', '指标与落表'],
  ['mappings', '落表映射'], ['assets', '数据接入'],
  ['checklist', '功能核对']
]
const VIEWS: any = { dashboard: Dashboard, requirements: Requirements, hzreqs: HzReqs, batches: Batches, issues: Issues, indicators: Indicators, mappings: Mappings, assets: Assets, checklist: Checklist, access: AccessManagement }
const canManage = computed(() => can('role.manage') || can('user.role.assign'))
const activeView = computed(() => store.view === 'access' && !canManage.value ? 'dashboard' : store.view)
const currentView = computed(() => VIEWS[activeView.value] || Dashboard)

const snapInput = ref<HTMLInputElement | null>(null)
const dataDlg = ref(false)
const EMPTY_STATS = { definitions: 0, hzLinks: 0, ruled: 0, issues: 0, gapsClosed: 0, gaps: 0, checked: 0, checkTotal: 47, reqHandled: 0, lastAction: '—' }
const stats = computed(() => store.s ? snapshotStats(store.s) : EMPTY_STATS)

onMounted(init)

function pickSnap() { if (requireCan('snapshot.import')) snapInput.value?.click() }
function navigate(view: string) {
  if (view === 'access') {
    if (canManage.value) store.view = view
    return
  }
  go(view)
}
async function onSnap(e: Event) {
  const el = e.target as HTMLInputElement
  const f = el.files?.[0]
  if (f) await importSnapshot(f)
  el.value = ''
}
async function doReset() { await reset() }
function gotoAssets() { dataDlg.value = false; go('assets') }
const username = ref('')
const password = ref('')
const loginError = ref('')
const signingIn = ref(false)

async function login() {
  if (signingIn.value) return
  signingIn.value = true
  loginError.value = ''
  try {
    await api.login(username.value, password.value)
    password.value = ''
    await init()
  } catch (error) {
    loginError.value = error instanceof Error ? error.message : '登录失败，请重试'
  } finally {
    signingIn.value = false
  }
}

async function logout() {
  try {
    await api.logout()
    window.location.reload()
  } catch (error) {
    toast(error instanceof Error ? error.message : '退出失败，请重试', 'error')
  }
}

const meta = computed(() => store.data?.meta || {})
</script>

<template>
  <main v-if="store.loginRequired" class="login-page">
    <form class="card login-card" @submit.prevent="login">
      <h1>指标治理台账</h1>
      <label for="login-username">账号</label>
      <el-input id="login-username" v-model="username" name="username" autocomplete="username" maxlength="64" required />
      <label for="login-password">密码</label>
      <el-input id="login-password" v-model="password" name="password" type="password" autocomplete="current-password" maxlength="256" required />
      <div v-if="loginError" class="notice err" role="alert">{{ loginError }}</div>
      <el-button type="primary" native-type="submit" :loading="signingIn" :disabled="!username.trim() || !password">登录</el-button>
    </form>
  </main>
  <div v-else-if="store.error" class="fatal">台账初始化失败：{{ store.error }}</div>
  <div v-else-if="!store.ready" class="fatal">正在加载真实数据基线…</div>

  <div v-else class="app">
    <header class="topbar">
      <h1>指标治理台账</h1>
      <el-tag size="small" type="success" effect="plain">数据接入：PostgreSQL</el-tag>
      <span class="src">{{ meta.source?.join(' / ') }}</span>
      <span class="spacer"></span>
      <el-select v-if="isDemoSession" :model-value="currentUser?.id" size="small" style="width:160px" aria-label="切换演示用户" @change="selectUser">
        <el-option v-for="user in demoUsers" :key="user.id" :label="user.name" :value="user.id" />
      </el-select>
      <span v-if="!isDemoSession">{{ currentUser?.name }}</span>
      <span class="role-hint">{{ roleName() }}</span>
      <el-button v-if="!isDemoSession" size="small" @click="logout">退出</el-button>
      <el-button size="small" @click="dataDlg = true" title="导出 / 导入快照、校验 Excel、重置台账">数据管理</el-button>
      <input ref="snapInput" type="file" accept=".json" style="display:none" @change="onSnap" />
    </header>

    <div class="body">
      <aside class="side">
        <el-menu :default-active="activeView" @select="navigate">
          <el-menu-item v-for="m in MENUS" :key="m[0]" :index="m[0]">{{ m[1] }}</el-menu-item>
          <el-menu-item-group v-if="canManage" title="系统管理">
            <el-menu-item index="access">角色与权限</el-menu-item>
          </el-menu-item-group>
        </el-menu>
        <div style="padding:12px;font-size:11px;color:#86909c;line-height:1.6">
          指标治理内部工具 · PostgreSQL API<br />台账状态保存在数据库
        </div>
      </aside>
      <main class="main"><component :is="currentView" :key="currentUser?.id + '-' + currentRole" /></main>
    </div>

    <el-dialog v-model="dataDlg" title="数据管理 · 台账状态保全" width="680px">
      <div class="notice info">
        台账状态保存在 PostgreSQL。快照记录补录、裁定、关联、门控、核对等过程字段与新增实体；
        导入时按当前基线重建原始数据，旧快照不会覆盖现行基线。业务结果导出请用各业务页的「导出筛选结果 / 交付单」。
        当前数据来源：{{ meta.source?.join(' / ') }}
      </div>

      <h3 class="dm-h">本次将导出的台账状态</h3>
      <div class="dm-grid">
        <div class="dm-c">定义补录 / 口径要素<b>{{ stats.definitions }}</b></div>
        <div class="dm-c">汇总需求关联<b>{{ stats.hzLinks }}</b></div>
        <div class="dm-c">口径裁定<b>{{ stats.ruled }} / {{ stats.issues }}</b></div>
        <div class="dm-c">数据缺口闭环<b>{{ stats.gapsClosed }} / {{ stats.gaps }}</b></div>
        <div class="dm-c">功能核对已确认<b>{{ stats.checked }} / {{ stats.checkTotal }}</b></div>
        <div class="dm-c">需求已受理 / 转指标<b>{{ stats.reqHandled }}</b></div>
        <div class="dm-c">最后业务操作<b class="dm-small">{{ stats.lastAction }}</b></div>
      </div>

      <h3 class="dm-h">操作</h3>
      <div class="dm-rows">
        <div class="dm-row">
          <div class="dm-x">
            <div class="dm-t">导出快照</div>
            <div class="dm-d">整份状态 + 基线元信息 + 上述摘要，生成 JSON 文件；用于备份、共享、迁移到后端</div>
          </div>
          <el-button size="small" type="primary" :disabled="!can('snapshot.export')" @click="exportSnapshot">导出快照</el-button>
        </div>
        <div class="dm-row">
          <div class="dm-x">
            <div class="dm-t">导入快照</div>
            <div class="dm-d">读取他人共享或备份的 JSON，覆盖前二次确认；仅认本工具导出的格式</div>
          </div>
          <el-button size="small" :disabled="!can('snapshot.import')" @click="pickSnap">选择 JSON</el-button>
        </div>
        <div class="dm-row">
          <div class="dm-x">
            <div class="dm-t">校验 Excel</div>
            <div class="dm-d">解析原始 Excel 输出校验摘要（含无表头待办列）；只校验、不写库、不写入台账</div>
          </div>
          <ExcelCheck label="选择 Excel" @opened="dataDlg = false" />
        </div>
        <div class="dm-row danger">
          <div class="dm-x">
            <div class="dm-t">重置台账</div>
            <div class="dm-d">清空本机全部状态，恢复原始基线；不可撤销，建议先导出快照</div>
          </div>
          <el-button size="small" type="danger" plain :disabled="!can('ledger.reset')" @click="doReset">重置台账</el-button>
        </div>
      </div>

      <template #footer>
        <div class="dm-footer">
          <el-button size="small" link type="primary" @click="gotoAssets">Excel 校验主入口见「数据接入」页 →</el-button>
          <span class="spacer"></span>
          <el-button size="small" @click="dataDlg = false">关闭</el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>
