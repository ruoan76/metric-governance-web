<script setup lang="ts">
import { ref } from 'vue'
import { readExcel, summaryText } from '../utils/excel'
import { log, persist, toast } from '../store'

withDefaults(defineProps<{ label?: string; size?: string }>(), {
  label: '校验 Excel',
  size: 'small'
})
const emit = defineEmits<{ (e: 'opened'): void }>()

const input = ref<HTMLInputElement | null>(null)
const dlg = ref(false)
const summary = ref('')

function pick() { input.value?.click() }
async function onChange(e: Event) {
  const el = e.target as HTMLInputElement
  const f = el.files?.[0]
  if (!f) return
  try {
    const s = await readExcel(f)
    summary.value = summaryText(s)
    emit('opened')
    dlg.value = true
    log('Excel 导入校验', f.name + ' · ' + s.rows + '行×' + s.cols + '列 · 无表头待办列 ' + (s.headerlessCol || '无'))
    void persist()
  } catch (err: any) {
    toast('解析失败：' + err.message, 'error')
  }
  el.value = ''
}
</script>

<template>
  <el-button :size="size" @click="pick">{{ label }}</el-button>
  <input ref="input" type="file" accept=".xls,.xlsx" style="display:none" @change="onChange" />
  <el-dialog v-model="dlg" title="Excel 导入校验摘要（只登记，不写库、不执行 ETL）" width="760px" append-to-body>
    <pre class="pre">{{ summary }}</pre>
    <div class="notice info" style="margin:8px 0 0">
      本次仅做解析校验，<b>未写入台账</b>；台账基线由 PostgreSQL 提供。
      校验规则与历史资产见「数据接入」页。
    </div>
    <template #footer><el-button type="primary" @click="dlg = false">知道了</el-button></template>
  </el-dialog>
</template>
