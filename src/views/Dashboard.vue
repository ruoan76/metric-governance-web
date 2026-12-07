<script setup lang="ts">
import { computed, ref } from 'vue'
import { store, go, jumpTo } from '../store'
import { defStats, derivedStat, baselineFacts, STAGES } from '../core/rules.js'
import { match } from '../core/useTable'
import DetailDrawer from '../components/DetailDrawer.vue'

const S = computed(() => store.s)
const D = computed(() => store.data)
const ds = computed(() => defStats(S.value, D.value))
const dt = computed(() => derivedStat(S.value))
const f = computed(() => baselineFacts(D.value))
const openIssues = computed(() => S.value.issues.filter((i: any) => i.status === '待裁定').length)
const unmapped = computed(() => S.value.batches.filter((b: any) => b.type === 'HZ' && !b.mapped).length)
const unlinked = computed(() => D.value.summaryReqs.filter((r: any) => !S.value.hzLinks[String(r.row)]).length)
const batchQ = ref('')
const dlg = ref(false)
const cur = ref<any>(null)

const batchList = computed(() => S.value.batches.filter((b: any) => match(batchQ.value, b.no, b.type, b.domain, b.owner, b.status)))
const detailFields = computed(() => !cur.value ? [] : [
  { label: '批次编号', value: cur.value.no, mono: true },
  { label: '类型', value: cur.value.type + (cur.value.type === 'PQ' ? '（业务需求）' : '（汇总需求）') },
  { label: '业务域 / 模块', value: cur.value.domain, wide: true },
  { label: '归口（推断）', value: cur.value.owner, wide: true },
  { label: '需求条数', value: cur.value.reqCount },
  { label: '当前阶段', value: STAGES[Math.min(cur.value.stage, 9)] },
  { label: '映射行数', value: cur.value.mapped === null ? '—' : cur.value.mapped },
  { label: '状态说明', value: cur.value.status, wide: true }
])

function resetAll(v: string, patch: Record<string, any> = {}) {
  const clean: Record<string, any> = {
    reqBatch: '全部批次', reqModule: '全部模块', reqStatus: '全部状态', reqQ: '',
    indSource: '全部来源类型', indAgg: '全部聚合类型', indStatus: '全部状态', indQ: '', indQuick: '全部',
    mapBatch: '全部批次', mapQ: '', mapSrc: '全部',
    hzBatch: '全部批次', hzQ: '', hzOnlyUnlinked: false,
    issueQ: '', issueStatus: '全部', checkQ: '', checkGroup: '全部分组'
  }
  jumpTo(v, { ...clean, ...patch })
}
function openBatch(no: string) { S.value.ui.batch = no; go('batches') }
function openDetail(b: any) { cur.value = b; dlg.value = true }
function openAndGo(b: any) { dlg.value = false; openBatch(b.no) }
</script>

<template>
  <div class="page-head">
    <h2>工作台</h2>
    <span class="desc">真实数据基线 · 指标治理台账（独立内部工具，不执行 ETL）</span>
  </div>

  <div class="notice info">
    数据来源为两个 Excel 原样导出：{{ D.meta.source?.join(' / ') }}。
    基线和台账状态现由 PostgreSQL 提供。<b>点击统计卡可直接跳转到对应台账</b>。
  </div>

  <div class="stat-grid">
    <div class="stat clickable" @click="resetAll('indicators')"><div class="k">命名指标</div><div class="v">{{ S.indicators.length }}</div><div class="s">{{ f.indicatorsWithId }} 带 ID · {{ f.indicatorNoId }} 个 ID 空</div><div class="go">查看指标台账 →</div></div>
    <div class="stat clickable" @click="resetAll('requirements')"><div class="k">业务需求（PQ）</div><div class="v">{{ D.requirements.length }}</div><div class="s">{{ Object.keys(D.reqBatches).length }} 个批次</div><div class="go">查看需求池 →</div></div>
    <div class="stat clickable" @click="resetAll('hzreqs')"><div class="k">汇总需求（HZ）</div><div class="v">{{ D.summaryReqs.length }}</div><div class="s">{{ Object.keys(D.hzBatches).length }} 个批次</div><div class="go">查看汇总台账 →</div></div>
    <div class="stat clickable" @click="resetAll('mappings')"><div class="k">落表映射</div><div class="v">{{ S.mappings.length }}</div><div class="s">仅 {{ f.mapBatches }} / {{ f.hzBatches }} 个 HZ 批次有映射</div><div class="go">查看映射清单 →</div></div>
    <div class="stat clickable" @click="resetAll('issues', { issueStatus: '待裁定' })"><div class="k">待裁定问题单</div><div class="v">{{ openIssues }}</div><div class="s">来自汇总需求备注原文</div><div class="go">去裁定 →</div></div>
    <div class="stat clickable" @click="resetAll('mappings')"><div class="k">无映射 HZ 批次</div><div class="v">{{ unmapped }}</div><div class="s">需显式标识，非遗漏</div><div class="go">查看缺口 →</div></div>
  </div>

  <div class="card">
    <h3>今日待办 <span class="hint">一键直达带筛选上下文的台账</span></h3>
    <div class="todo-bar">
      <el-button size="small" @click="resetAll('indicators', { indQuick: '公式待补' })">公式待补 {{ ds.formula }} 个</el-button>
      <el-button size="small" @click="resetAll('indicators', { indQuick: '解释待补' })">解释待补 {{ ds.explain }} 个</el-button>
      <el-button size="small" @click="resetAll('mappings', { mapSrc: '来源为空' })">派生来源为空 {{ dt.noSource }} 条</el-button>
      <el-button size="small" @click="resetAll('hzreqs', { hzOnlyUnlinked: true })">未关联汇总 {{ unlinked }} 条</el-button>
      <el-button size="small" type="primary" @click="resetAll('issues', { issueStatus: '待裁定' })">待裁定 {{ openIssues }} 项</el-button>
    </div>
  </div>

  <div class="card">
    <h3>定义完整度 <span class="hint">指标治理的核心资产，不只是流程节点</span></h3>
    <div class="defcard">
      <div class="dc">命名指标<b>{{ ds.total }}</b></div>
      <div class="dc">公式待补<b>{{ ds.formula }}</b></div>
      <div class="dc">解释待补<b>{{ ds.explain }}</b></div>
      <div class="dc">完整度 ≥80%<b>{{ ds.good }}</b></div>
    </div>
    <div class="muted" style="font-size:11.5px">
      完整度按单位、公式、解释、周期、组织维度、数据来源、重要性七项计算；补录后即时重算并留痕。
      统计口径：{{ ds.total }} 个命名指标（公式待补 {{ ds.formula }} / 解释待补 {{ ds.explain }}）；
      按 {{ ds.rawTotal }} 条原始行（含 1 条无名空行）为 {{ ds.rawFormula }} / {{ ds.rawExplain }}，与评审意见口径一致。
    </div>
  </div>

  <div class="card">
    <h3>派生体检 <span class="hint">把「来源为空」拆成可处理的三类缺口</span></h3>
    <div class="defcard">
      <div class="dc">派生映射<b>{{ dt.total }}</b></div>
      <div class="dc">来源表待补<b>{{ dt.noSource }}</b></div>
      <div class="dc">分母限定引用待标记<b>{{ dt.samePeriod }}</b></div>
      <div class="dc">引用目标不存在<b>{{ dt.broken }}</b></div>
    </div>
    <div class="muted" style="font-size:11.5px">
      分母限定词真值 {{ f.denLimit }} 条（同期 {{ f.denSame }} / 全省 {{ f.denProv }}），剔除限定词后引用目标全部存在；
      {{ f.yearIndicators }} / {{ f.indicators }} 指标含年累月，而 {{ f.mappings }} 条映射中 {{ f.yearInMapping }} 条 —— 年累月为查询端窗口累计、不落表。
    </div>
  </div>

  <div class="card">
    <h3>批次看板 <span class="hint">点击行查看批次明细，或点「打开」进入门控</span></h3>
    <div class="filters">
      <el-input v-model="batchQ" size="small" placeholder="搜索批次编号 / 类型 / 业务域 / 归口 / 状态" style="width:300px" clearable />
      <span class="muted">{{ batchList.length }} / {{ S.batches.length }} 个批次</span>
    </div>
    <el-table :data="batchList" size="small" stripe row-class-name="clickable-row" @row-click="openDetail">
      <el-table-column prop="no" label="批次编号" width="185" class-name="mono" />
      <el-table-column prop="type" label="类型" width="65" />
      <el-table-column prop="domain" label="业务域" min-width="145" show-overflow-tooltip />
      <el-table-column prop="owner" label="归口（推断）" min-width="145" show-overflow-tooltip />
      <el-table-column prop="reqCount" label="需求条数" width="85" />
      <el-table-column label="阶段" width="105"><template #default="{ row }">{{ STAGES[Math.min(row.stage, 9)] }}</template></el-table-column>
      <el-table-column prop="status" label="状态" min-width="170" show-overflow-tooltip />
      <el-table-column label="操作" width="70" fixed="right"><template #default="{ row }"><el-button size="small" link type="primary" @click.stop="openBatch(row.no)">打开</el-button></template></el-table-column>
      <template #empty><div class="empty-box"><span class="t">没有匹配的批次</span><el-button size="small" @click="batchQ = ''">清空搜索</el-button></div></template>
    </el-table>
  </div>

  <DetailDrawer v-model="dlg" :title="cur?.no || '批次明细'" subtitle="批次为系统过程字段，非原表数据" :fields="detailFields">
    <template #actions>
      <el-button size="small" type="primary" @click="openAndGo(cur)">进入批次门控</el-button>
      <span class="spacer"></span>
      <el-button size="small" @click="dlg = false">关闭</el-button>
    </template>
    <template #note>PQ / HZ 双轨并存，不可合并；阶段、归口、状态说明均为过程推断，原表无对应字段。</template>
  </DetailDrawer>
</template>
