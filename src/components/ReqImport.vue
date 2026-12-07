<script setup lang="ts">
import { computed, ref } from 'vue'
import { store, can, requireCan, log, toast, importRequirements } from '../store'
import { downloadReqTemplate, parseReqFile, type ReqParseResult, type ReqRowResult } from '../utils/reqTemplate'
import { downloadText } from '../utils/download'

const D = computed(() => store.data)
const S = computed(() => store.s)
const input = ref<HTMLInputElement | null>(null)
const dlg = ref(false)
const result = ref<ReqParseResult | null>(null)
const busy = ref(false)

const rows = computed<ReqRowResult[]>(() => {
  if (!result.value) return []
  return [...result.value.error, ...result.value.skip, ...result.value.ok].sort((a, b) => a.line - b.line)
})
const canImport = computed(() => !!result.value && !result.value.missingCols.length && result.value.ok.length > 0)

function pick() { if (requireCan('requirement.import')) input.value?.click() }

async function onChange(e: Event) {
  const el = e.target as HTMLInputElement
  const f = el.files?.[0]
  if (!f || !requireCan('requirement.import')) return
  busy.value = true
  try {
    result.value = await parseReqFile(f, D.value, S.value)
    dlg.value = true
    log('需求提报导入校验', f.name + ' · 可导入 ' + result.value.ok.length + ' / 跳过 ' + result.value.skip.length + ' / 需修正 ' + result.value.error.length)
  } catch (err: any) {
    toast('解析失败：' + err.message, 'error')
  } finally {
    busy.value = false
    el.value = ''
  }
}

function verdictTag(v: string) {
  return v === 'ok' ? { t: 'success', s: '可导入' } : v === 'skip' ? { t: 'info', s: '将跳过' } : { t: 'danger', s: '需修正' }
}

function exportIssues() {
  if (!result.value) return
  const bad = rows.value.filter((r) => r.verdict !== 'ok')
  if (!bad.length) { toast('没有需要修正或跳过的行', 'warning'); return }
  const csv = ['Excel 行号,指标需求名称,来源模块,所属批次,结论,问题'].concat(
    bad.map((r) => [r.line, r.name, r.module, r.batch, verdictTag(r.verdict).s, r.issues.join('；')]
      .map((x) => '"' + String(x ?? '').replace(/"/g, '""') + '"').join(','))
  ).join('\n')
  downloadText('需求导入问题清单.csv', csv)
  toast('已导出 ' + bad.length + ' 行问题清单')
}

async function doImport() {
  if (!result.value || !canImport.value) return
  const items = result.value.ok.map((r) => r.data)
  const n = await importRequirements(items, {
    file: result.value.fileName,
    skipped: result.value.skip.length,
    failed: result.value.error.length
  })
  if (n) {
    // 导入的批次可能分散，不重置筛选会出现「导完了看不到」
    Object.assign(S.value.ui, { reqBatch: '全部批次', reqModule: '全部模块', reqStatus: '全部状态', reqQ: '' })
    dlg.value = false
    toast('已导入 ' + n + ' 条，已重置筛选以显示新记录')
  }
}
</script>

<template>
  <el-button v-if="can('requirement.import')" size="small" @click="downloadReqTemplate(D)">下载模板</el-button>
  <el-button size="small" :loading="busy" :disabled="!can('requirement.import')" @click="pick">导入提报</el-button>
  <input ref="input" class="req-import-file" type="file" accept=".xls,.xlsx" style="display:none" @change="onChange" />

  <el-dialog v-model="dlg" title="需求批量提报 · 导入校验" width="900px" append-to-body>
    <template v-if="result">
      <div v-if="result.missingCols.length" class="notice warn" style="margin:0 0 12px">
        缺少必需列：<b>{{ result.missingCols.join('、') }}</b>。请用「下载模板」重新填写，不要改动必需列表头名称。
      </div>

      <div class="import-bar">
        <span class="ib"><i class="dot ok"></i>可导入 <b>{{ result.ok.length }}</b></span>
        <span class="ib"><i class="dot skip"></i>跳过重复 <b>{{ result.skip.length }}</b></span>
        <span class="ib"><i class="dot err"></i>需修正 <b>{{ result.error.length }}</b></span>
        <span class="ib muted">共 {{ result.total }} 行 · Sheet「{{ result.sheet }}」</span>
        <span v-if="result.warnings" class="ib warn-txt">{{ result.warnings }} 行含非阻断提示</span>
        <span class="spacer"></span>
        <el-button size="small" @click="exportIssues">导出问题清单</el-button>
      </div>

      <el-table :data="rows" size="small" stripe max-height="330" style="width:100%">
        <el-table-column prop="line" label="行号" width="62" class-name="mono" />
        <el-table-column label="结论" width="88">
          <template #default="{ row }">
            <el-tag size="small" :type="verdictTag(row.verdict).t as any">{{ verdictTag(row.verdict).s }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="name" label="指标需求名称" min-width="180" show-overflow-tooltip />
        <el-table-column prop="module" label="模块" width="98" />
        <el-table-column prop="batch" label="批次" width="160" class-name="mono" />
        <el-table-column label="说明" min-width="220">
          <template #default="{ row }">
            <span :class="row.verdict === 'error' ? 'err-txt' : 'muted'">{{ row.issues.join('；') || '—' }}</span>
          </template>
        </el-table-column>
        <template #empty><div class="muted">文件里没有可识别的数据行</div></template>
      </el-table>

      <div class="notice info" style="margin:10px 0 0">
        编号由系统分配（<span class="mono">REQN-</span> 过程编号），模板故意不含编号列；导入后状态为「待受理」，可再用批量受理 / 批量转指标推进。
        <b>只导入「可导入」的行</b>，跳过与需修正的不会写入。
      </div>
    </template>

    <template #footer>
      <el-button @click="dlg = false">取消</el-button>
      <el-button type="primary" :disabled="!canImport || !can('requirement.import')" @click="doImport">
        确认导入 {{ result?.ok.length || 0 }} 条
      </el-button>
    </template>
  </el-dialog>
</template>
