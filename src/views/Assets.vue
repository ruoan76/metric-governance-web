<script setup lang="ts">
import { computed, ref } from 'vue'
import { store, can, requireCan, log, persist, toast, closeGapOne, batchCloseGaps, confirmAction } from '../store'
import { baselineFacts } from '../core/rules.js'
import DetailDrawer from '../components/DetailDrawer.vue'
import ExcelCheck from '../components/ExcelCheck.vue'

const S = computed(() => store.s)
const D = computed(() => store.data)
const f = computed(() => baselineFacts(D.value))
const openGaps = computed(() => S.value.gaps.filter((g: any) => !g.closed).length)
const originDlg = ref(false)
const originText = ref('')
const dlg = ref(false)
const cur = ref<any>(null)
const selGaps = ref<any[]>([])

const detailFields = computed(() => !cur.value ? [] : [
  { label: '历史资产', value: cur.value.name, wide: true },
  { label: '版本范围', value: cur.value.ver },
  { label: '接入状态', value: cur.value.imported ? '已导入' : '待关联' },
  { label: '规模（原表）', value: cur.value.scale, wide: true },
  { label: '原件定位', value: cur.value.origin, wide: true }
])

function showOrigin(a: any) {
  originText.value = a.origin
  originDlg.value = true
  log('查看原件', a.name)
  void persist()
}
function openDetail(a: any) { cur.value = a; dlg.value = true }
function closeGap(g: any) { if (!requireCan('gap.close') || !closeGapOne(g)) return; log('缺口闭环', g.id + ' ' + g.text); void persist(); toast('缺口已标记闭环') }
async function doCloseGap(g: any) {
  if (!await confirmAction('将缺口「' + g.text + '」标记为已闭环？', '缺口闭环')) return
  closeGap(g)
}
async function doBatchClose() {
  if (!selGaps.value.length) { toast('请先勾选要闭环的缺口', 'warning'); return }
  await batchCloseGaps(selGaps.value)
  selGaps.value = []
}
function toggleAllGaps(v: any) {
  selGaps.value = v ? S.value.gaps.filter((g: any) => !g.closed).slice() : []
}
function toggleGap(g: any, v: any) {
  selGaps.value = v ? [...selGaps.value, g] : selGaps.value.filter((x) => x !== g)
}
function closeAndOrigin() { dlg.value = false; showOrigin(cur.value) }
</script>

<template>
  <div class="page-head">
    <h2>数据接入</h2>
    <span class="desc">六类历史资产 · 真实枚举 · 数据缺口闭环</span>
    <div class="actions"><ExcelCheck v-if="can('requirement.import')" /></div>
  </div>

  <div class="notice info">
    湖仓数据<b>只读接入</b>，本工具不落指标值、不执行 ETL。历史迁移源是文件资产；
    用本页「校验 Excel」解析原始表并输出校验摘要（<b>只校验、不写库、不写入台账</b>）。
    <b>点击资产行查看完整规模与原件定位</b>。
  </div>

  <div class="card">
    <h3>历史资产清单 <span class="hint">规模均取自原表</span></h3>
    <el-table :data="S.assets" size="small" stripe row-class-name="clickable-row" @row-click="openDetail">
      <el-table-column prop="name" label="资产" min-width="185" />
      <el-table-column prop="ver" label="版本范围" width="125" />
      <el-table-column prop="scale" label="规模" min-width="220" show-overflow-tooltip />
      <el-table-column label="状态" width="95">
        <template #default="{ row }"><el-tag size="small" :type="row.imported ? 'success' : 'warning'">{{ row.imported ? '已导入' : '待关联' }}</el-tag></template>
      </el-table-column>
      <el-table-column label="原件" width="95"><template #default="{ row }"><el-button size="small" link @click.stop="showOrigin(row)">查看原件</el-button></template></el-table-column>
    </el-table>
  </div>

  <div class="card">
    <h3>导入校验规则 <span class="hint">枚举照抄原表，不做二次加工</span></h3>
    <div class="mini-list">
      <div><el-tag size="small">周期</el-tag><span class="t">{{ D.enums.cycle.length }} 类：{{ D.enums.cycle.map((x: any) => x.value).join('、') }}</span></div>
      <div><el-tag size="small">组织维度</el-tag><span class="t">{{ D.enums.org.length }} 类：{{ D.enums.org.map((x: any) => x.value).join('、') }}</span></div>
      <div><el-tag size="small">其他维度</el-tag><span class="t">{{ D.enums.other.length }} 类（含雪茄烟 10 类细分）</span></div>
      <div><el-tag size="small" type="warning">累计口径</el-tag><span class="t">年累月 = 查询端窗口累计，<b>不落表</b>；{{ f.yearIndicators }} / {{ f.indicators }} 指标含年累月，{{ f.mappings }} 条映射中 {{ f.yearInMapping }} 条</span></div>
      <div><el-tag size="small">复合主键</el-tag><span class="t">指标 ID + 组织维度 + 目标表</span></div>
      <div><el-tag size="small" type="warning">待办列</el-tag><span class="t">V1.4 第 10 列无表头（「手动录入分值」{{ f.manualScore }} 条），必须用 header:1 二维数组解析，按对象模式会整列丢失</span></div>
    </div>
  </div>

  <div class="card">
    <h3>已知数据缺口 <span class="hint">剩余 {{ openGaps }} 项 · 勾选后可批量闭环</span></h3>
    <div class="filters" style="margin-bottom:8px">
      <el-checkbox :model-value="selGaps.length > 0 && selGaps.length === openGaps" :indeterminate="selGaps.length > 0 && selGaps.length < openGaps" size="small" @change="toggleAllGaps">全选未闭环</el-checkbox>
      <span class="muted">已选 {{ selGaps.length }} 项</span>
      <el-button size="small" type="primary" :disabled="!selGaps.length || !can('gap.close')" @click="doBatchClose">批量闭环</el-button>
      <el-button size="small" :disabled="!selGaps.length" @click="selGaps = []">清空选择</el-button>
    </div>
    <div class="mini-list">
      <div v-for="(g, i) in S.gaps" :key="i">
        <el-checkbox :model-value="selGaps.includes(g)" :disabled="g.closed || !can('gap.close')" size="small" @change="(v: any) => toggleGap(g, v)" />
        <el-tag size="small" :type="g.closed ? 'success' : 'danger'">{{ g.id }}</el-tag>
        <span class="t">{{ g.text }}</span>
        <el-button v-if="!g.closed" size="small" link type="primary" :disabled="!can('gap.close')" @click="doCloseGap(g)">标记闭环</el-button>
        <el-tag v-else size="small" type="success">已闭环</el-tag>
      </div>
    </div>
  </div>

  <DetailDrawer v-model="dlg" :title="cur?.name || '历史资产明细'" subtitle="字段照录原表，不做二次加工" :fields="detailFields">
    <template #actions>
      <el-button size="small" type="primary" @click="closeAndOrigin">查看原件定位</el-button>
      <span class="spacer"></span>
      <el-button size="small" @click="dlg = false">关闭</el-button>
    </template>
  </DetailDrawer>

  <el-dialog v-model="originDlg" title="原件定位（可复制）" width="560px">
    <pre class="pre" style="max-height:260px">{{ originText }}</pre>
    <template #footer><el-button @click="originDlg = false">关闭</el-button></template>
  </el-dialog>
</template>
