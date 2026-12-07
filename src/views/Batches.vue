<script setup lang="ts">
import { computed, ref } from 'vue'
import { store, advanceBatch, batchAdvancePermission, confirmReleaseGate, requireCan, userCan, exportBatch, log, persist, toast, go, confirmAction, can, updateBatchTask, assignBatchResponsibility, addBatchHandoff } from '../store'
import { STAGES, g1Check, g2Check, g3Check, gatePassed, baselineFacts, taskSummary, ROLE_NAMES, createStageTasks } from '../core/rules.js'
import { accessUsers } from '../access'

const S = computed(() => store.s)
const D = computed(() => store.data)
const f = computed(() => baselineFacts(D.value))
const gateDlg = ref(false)
const newDlg = ref(false)
const gateForm = ref<any>({})
const gateBatchNo = ref('')
const newForm = ref<any>({ type: 'PQ', domain: '经济运行', owner: '运行调控处' })
const handoffNote = ref('')

const b = computed(() => S.value.batches.find((x: any) => x.no === S.value.ui.batch) || S.value.batches[0])
const g1 = computed(() => g1Check(S.value, b.value))
const g2 = computed(() => g2Check(b.value))
const g3 = computed(() => g3Check(b.value))
const advancePermission = computed(() => batchAdvancePermission(b.value.stage))
const canAdvance = computed(() => b.value.stage < 9 && can(advancePermission.value) && gatePassed(S.value, b.value))
const advanceLabel = computed(() => b.value.stage === 7 ? '发布批次' : b.value.stage === 8 ? '归档批次' : '推进到「' + STAGES[b.value.stage + 1] + '」')
const related = computed(() => S.value.batches.filter((x: any) => x.no !== b.value.no && ((b.value.type === 'PQ' && x.type === 'HZ') || (b.value.type === 'HZ' && x.type === 'PQ'))).slice(0, 3))
const currentTasks = computed(() => (b.value.tasks || []).filter((task: any) => task.stage === b.value.stage))
const currentTaskSummary = computed(() => taskSummary(b.value, b.value.stage))
const assignees = computed(() => accessUsers.value || [])
const responsibleNames = computed(() => Object.entries(b.value.responsible || {}).map(([role, id]) => {
  const user = assignees.value.find((item: any) => item.id === id)
  return ROLE_NAMES[role as keyof typeof ROLE_NAMES] + '：' + (user?.name || '未分配')
}).join(' · '))

function openGate() {
  gateBatchNo.value = b.value.no
  gateForm.value = { ...b.value.evidence, g3: b.value.signs.g3 || '', business: b.value.signs.business || '', technical: b.value.signs.technical || '' }
  gateDlg.value = true
}
function saveGate() {
  if (!requireCan('gate.submit')) return
  const batch = S.value.batches.find((item: any) => item.no === gateBatchNo.value)
  if (!batch || batch.stage >= 8) return
  const evidence = Object.fromEntries(['script', 'param', 'part', 'material', 'testBatch', 'testAt', 'testResult', 'qualityResult', 'rollback'].map((key) => [key, String(gateForm.value[key] ?? '').trim()]))
  const signs = { g3: String(gateForm.value.g3 ?? '').trim(), business: String(gateForm.value.business ?? '').trim(), technical: String(gateForm.value.technical ?? '').trim() }
  if (!Object.keys(evidence).every((key) => evidence[key] === (batch.evidence[key] || '')) || Object.keys(signs).some((key) => signs[key] !== (batch.signs[key] || ''))) {
    delete batch.gateApproval
  }
  batch.evidence = evidence
  Object.assign(batch.signs, signs)
  log('门控证据登记', batch.no)
  gateDlg.value = false
  void persist()
  toast('证据已登记')
}
function doNew() {
  if (!requireCan('batch.create')) return
  const d = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  let no = newForm.value.type + '-' + d + '-001'
  let n = 1
  while (S.value.batches.some((x: any) => x.no === no)) { n++; no = newForm.value.type + '-' + d + '-' + String(n).padStart(3, '0') }
  S.value.batches.push({ no, type: newForm.value.type, domain: newForm.value.domain, owner: newForm.value.owner, responsible: { business: '', implementer: '', admin: '' }, reqCount: 0, stage: 0, status: '计划中', mapped: 0, evidence: {}, signs: {}, tasks: createStageTasks(), handoff: [] })
  S.value.ui.batch = no
  log('新建批次', no + '（系统生成过程编号）')
  newDlg.value = false
  void persist()
  toast('批次 ' + no + ' 已建立')
}
function jump(no: string) { S.value.ui.batch = no; go('batches') }
function taskAssignee(task: any) {
  const user = assignees.value.find((item: any) => item.id === task.assigneeId)
  return user?.name || '未分配'
}
async function saveTask(task: any) {
  await updateBatchTask(b.value.no, task.id, task)
}
async function saveResponsibility() {
  await assignBatchResponsibility(b.value.no, b.value.responsible || {})
}
async function saveHandoff() {
  if (!handoffNote.value.trim()) return
  if (await addBatchHandoff(b.value.no, handoffNote.value)) handoffNote.value = ''
}
async function doAdvance() {
  if (!canAdvance.value) return
  const { no, stage } = b.value
  if (!await confirmAction('将批次 ' + no + ' 推进到「' + STAGES[stage + 1] + '」？阶段推进会写入操作审计。', advanceLabel.value)) return
  if (!userCan(advancePermission.value)) return
  await advanceBatch(no, stage)
}
function stepBatch(delta: number) {
  const arr = S.value.batches
  const i = arr.findIndex((x: any) => x.no === b.value.no)
  const n = Math.min(arr.length - 1, Math.max(0, i + delta))
  if (n !== i) jump(arr[n].no)
}
const batchIndex = computed(() => S.value.batches.findIndex((x: any) => x.no === b.value.no) + 1)
</script>

<template>
  <div class="page-head">
    <h2>批次管理</h2>
    <span class="desc">{{ f.pqBatches }} 个 PQ + {{ f.hzBatches }} 个 HZ · 双轨并存不可合并</span>
    <div class="actions">
      <el-button size="small" @click="exportBatch">导出交付单</el-button>
      <el-button size="small" :disabled="!can('gate.submit') || b.stage >= 8" @click="openGate">登记门控证据</el-button>
      <el-button size="small" type="primary" :disabled="!can('batch.create')" @click="newDlg = true">+ 新建批次</el-button>
    </div>
  </div>

  <div class="filters">
    <span>当前批次</span>
    <el-button size="small" :disabled="batchIndex <= 1" @click="stepBatch(-1)">上一个</el-button>
    <el-select v-model="S.ui.batch" size="small" filterable style="width:230px">
      <el-option v-for="x in S.batches" :key="x.no" :label="x.no + '（' + x.type + '）'" :value="x.no" />
    </el-select>
    <el-button size="small" :disabled="batchIndex >= S.batches.length" @click="stepBatch(1)">下一个</el-button>
    <el-tag size="small" :type="b.type === 'PQ' ? 'primary' : 'warning'">{{ b.type }}</el-tag>
    <span class="muted">第 {{ batchIndex }} / {{ S.batches.length }} 个 · {{ b.domain }} · 归口推断 {{ b.owner }} · {{ b.reqCount }} 条需求</span>
    <span class="muted">{{ responsibleNames }}</span>
  </div>

  <div v-if="b.type === 'HZ' && !b.mapped" class="notice err">该 HZ 批次<b>尚无来源映射</b>（{{ f.hzBatches }} 个 HZ 批次中仅 {{ f.mapBatches }} 个有映射），属真实缺口，需显式标识而非默认已落表。</div>
  <div v-else-if="b.type === 'HZ'" class="notice ok">已登记来源映射 {{ b.mapped }} 行。</div>

  <div class="card">
    <h3>阶段时间线 <span class="hint">阶段为系统过程字段，非原表数据</span></h3>
    <div style="display:flex;flex-wrap:wrap;gap:6px">
      <div v-for="(st, i) in STAGES" :key="i" class="mini-list" style="flex:0 0 auto;width:96px">
        <el-tag size="small" :type="i < b.stage ? 'success' : i === b.stage ? 'primary' : 'info'" effect="plain" style="width:100%;text-align:center">
          {{ i < b.stage ? '✓ ' : '' }}{{ i + 1 }} {{ st }}
        </el-tag>
      </div>
    </div>
    <div style="margin-top:12px;display:flex;align-items:center;gap:12px">
      <el-button v-if="b.stage < 9" size="small" type="primary" :disabled="!canAdvance" @click="doAdvance">{{ advanceLabel }}</el-button>
      <span class="muted">{{ b.stage >= 9 ? '已归档' : !can(advancePermission) ? '当前角色无此阶段操作权限' : !gatePassed(S, b) ? '当前门控未完成' : '' }}</span>
    </div>
  </div>

  <div class="card">
    <h3>当前阶段任务 <span class="hint">完成必需任务后才能推进阶段</span></h3>
    <div class="filters" style="margin-bottom:8px">
      <el-tag size="small" :type="currentTaskSummary.done ? 'success' : 'warning'">已完成 {{ currentTaskSummary.completed }} / {{ currentTaskSummary.required }}</el-tag>
      <el-tag v-if="currentTaskSummary.blocked" size="small" type="danger">阻塞 {{ currentTaskSummary.blocked }}</el-tag>
    </div>
    <el-table :data="currentTasks" size="small" row-key="id">
      <el-table-column prop="title" label="任务" min-width="270" />
      <el-table-column label="责任角色" width="135"><template #default="{ row }">{{ ROLE_NAMES[row.role] }}</template></el-table-column>
      <el-table-column label="负责人" width="180">
        <template #default="{ row }">
          <el-select v-model="row.assigneeId" size="small" :disabled="!can('batch.task')" placeholder="选择负责人" @change="saveTask(row)">
            <el-option v-for="user in assignees" :key="user.id" :label="user.name" :value="user.id" />
          </el-select>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="145">
        <template #default="{ row }"><el-select v-model="row.status" size="small" :disabled="!can('batch.task')" @change="saveTask(row)"><el-option v-for="x in ['未开始', '进行中', '待确认', '已完成', '阻塞', '已驳回']" :key="x" :label="x" :value="x" /></el-select></template>
      </el-table-column>
      <el-table-column label="证据 / 说明" min-width="230">
        <template #default="{ row }"><el-input v-model="row.evidence" size="small" :disabled="!can('batch.task')" placeholder="填写证据位置或完成说明" @change="saveTask(row)" /></template>
      </el-table-column>
    </el-table>
    <div v-if="!currentTasks.length" class="muted">当前阶段没有任务模板。</div>
  </div>

  <div class="card">
    <h3>批次责任人与阶段交接</h3>
    <div class="filters">
      <span>业务负责人</span><el-select v-model="b.responsible.business" size="small" style="width:180px" :disabled="!can('batch.task')"><el-option v-for="user in assignees" :key="user.id" :label="user.name" :value="user.id" /></el-select>
      <span>实施负责人</span><el-select v-model="b.responsible.implementer" size="small" style="width:180px" :disabled="!can('batch.task')"><el-option v-for="user in assignees" :key="user.id" :label="user.name" :value="user.id" /></el-select>
      <span>发布负责人</span><el-select v-model="b.responsible.admin" size="small" style="width:180px" :disabled="!can('batch.task')"><el-option v-for="user in assignees" :key="user.id" :label="user.name" :value="user.id" /></el-select>
      <el-button size="small" type="primary" :disabled="!can('batch.task')" @click="saveResponsibility">保存负责人</el-button>
    </div>
    <div class="filters">
      <el-input v-model="handoffNote" size="small" style="width:430px" :disabled="!can('batch.task')" placeholder="填写阶段交接说明、遗留事项或风险" />
      <el-button size="small" :disabled="!can('batch.task') || !handoffNote.trim()" @click="saveHandoff">登记交接</el-button>
    </div>
    <div v-if="b.handoff?.length" class="mini-list">
      <div v-for="item in b.handoff.slice(0, 5)" :key="item.at"><b>{{ item.stageName }}</b> · {{ item.note }} <span class="muted">{{ item.user }} · {{ new Date(item.at).toLocaleString('zh-CN', { hour12: false }) }}</span></div>
    </div>
  </div>

  <div class="card">
    <h3>G1 / G2 / G3 门控 <span class="hint">复合主键 = 指标 ID + 组织维度 + 目标表</span></h3>
    <div v-for="g in [{ n: 'G1 设计门控', o: g1 }, { n: 'G2 开发门控', o: g2 }, { n: 'G3 发布门控', o: g3 }]" :key="g.n" style="margin-bottom:12px">
      <div style="font-weight:600;margin-bottom:5px">{{ g.n }} <el-tag size="small" :type="g.o.ok ? 'success' : 'danger'">{{ g.o.ok ? '通过' : '未通过' }}</el-tag></div>
      <div class="mini-list">
        <div v-for="(it, k) in g.o.items" :key="k">
          <el-tag size="small" :type="it.ok ? 'success' : it.ok === false ? 'danger' : 'info'">{{ it.ok ? '通过' : '提示' }}</el-tag>
          <span class="t">{{ it.text }}</span>
        </div>
      </div>
    </div>
    <div v-if="b.stage >= 7" style="margin-bottom:8px;display:flex;gap:10px;align-items:center">
      <el-tag v-if="b.gateApproval" size="small" type="success">发布门控已确认 · {{ b.gateApproval.user }}</el-tag>
      <template v-else-if="b.stage === 7">
        <el-button size="small" :disabled="!can('gate.confirm') || !g2.ok || !g3.ok" @click="confirmReleaseGate(b.no)">确认发布门控</el-button>
        <span class="muted">证据和签认齐备后，由有权确认的用户核对。</span>
      </template>
    </div>
    <div class="muted" style="font-size:11.5px">完整度与派生引用为提示项，一期不阻塞 G1；年累月落表条数应为 0。</div>
  </div>

  <div class="card">
    <h3>PQ / HZ 关联批次 <span class="hint">多对多映射，点击跳转</span></h3>
    <div class="mini-list">
      <div v-for="x in related" :key="x.no"><span class="mono t">{{ x.no }}</span><span class="t">{{ x.domain }}</span><el-button size="small" link @click="jump(x.no)">打开</el-button></div>
    </div>
  </div>

  <el-dialog v-model="gateDlg" title="门控证据与签认登记" width="600px">
    <el-form label-width="170px" size="small">
      <el-form-item label="G2 · 脚本路径与版本"><el-input v-model="gateForm.script" placeholder="按真实脚本库路径填写（仅登记）" /></el-form-item>
      <el-form-item label="G2 · 作业参数化说明"><el-input v-model="gateForm.param" /></el-form-item>
      <el-form-item label="G2 · 分区与幂等策略"><el-input v-model="gateForm.part" /></el-form-item>
      <el-form-item label="G3 · 完整性检查证据"><el-input v-model="gateForm.material" /></el-form-item>
      <el-form-item label="G2 · 测试批次"><el-input v-model="gateForm.testBatch" /></el-form-item>
      <el-form-item label="G2 · 测试执行时间"><el-input v-model="gateForm.testAt" placeholder="YYYY-MM-DD HH:mm" /></el-form-item>
      <el-form-item label="G2 · 测试结果"><el-select v-model="gateForm.testResult" style="width:100%"><el-option label="通过" value="通过" /><el-option label="未通过" value="未通过" /></el-select></el-form-item>
      <el-form-item label="G3 · 数据质量结果"><el-input v-model="gateForm.qualityResult" /></el-form-item>
      <el-form-item label="G3 · 回滚依据 / 责任人"><el-input v-model="gateForm.rollback" /></el-form-item>
      <el-form-item label="G3 · 业务负责人"><el-input v-model="gateForm.business" /></el-form-item>
      <el-form-item label="G3 · 技术负责人"><el-input v-model="gateForm.technical" /></el-form-item>
      <el-form-item label="G3 · 超级管理员"><el-input v-model="gateForm.g3" /></el-form-item>
    </el-form>
    <template #footer><el-button @click="gateDlg = false">取消</el-button><el-button type="primary" :disabled="!can('gate.submit')" @click="saveGate">保存并重算门控</el-button></template>
  </el-dialog>

  <el-dialog v-model="newDlg" title="新建批次（编号由系统生成，不手写）" width="480px">
    <el-form label-width="110px" size="small">
      <el-form-item label="批次类型"><el-select v-model="newForm.type" style="width:100%"><el-option label="PQ（业务需求）" value="PQ" /><el-option label="HZ（汇总需求）" value="HZ" /></el-select></el-form-item>
      <el-form-item label="业务域 / 模块"><el-select v-model="newForm.domain" style="width:100%"><el-option v-for="x in ['经济运行', '绩效考核', '战略管理', '对追达创', '绩效管理', '营销']" :key="x" :label="x" :value="x" /></el-select></el-form-item>
      <el-form-item label="负责人（推断）"><el-select v-model="newForm.owner" style="width:100%"><el-option v-for="x in ['运行调控处', '人事处', '综合计划处', '销售处', '企管处']" :key="x" :label="x" :value="x" /></el-select></el-form-item>
    </el-form>
    <template #footer><el-button @click="newDlg = false">取消</el-button><el-button type="primary" :disabled="!can('batch.create')" @click="doNew">建立</el-button></template>
  </el-dialog>
</template>
