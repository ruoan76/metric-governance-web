<script setup lang="ts">
/** 列表页统一页脚：结果计数、重置筛选、导出、每页条数、分页、批量操作条 */
const props = withDefaults(defineProps<{
  page: number; maxPage: number; size: number; total: number; range: string
  targetCount: number; allFiltered: boolean; excludedCount?: number; canReset?: boolean
}>(), { canReset: true, excludedCount: 0 })
const emit = defineEmits<{
  (e: 'update:page', v: number): void
  (e: 'update:size', v: number): void
  (e: 'clear'): void
  (e: 'export'): void
  (e: 'reset'): void
  (e: 'selectPage'): void
  (e: 'selectAllFiltered'): void
}>()
const SIZES = [
  { label: '20 条/页', value: 20 }, { label: '50 条/页', value: 50 },
  { label: '100 条/页', value: 100 }, { label: '全部显示', value: 0 }
]
</script>

<template>
  <div class="table-tools">
    <div class="tt-left">
      <span>共 <b>{{ total }}</b> 条 · 当前 {{ range }}</span>
      <el-button v-if="canReset" size="small" link @click="emit('reset')">重置筛选</el-button>
      <el-button size="small" link type="primary" @click="emit('export')">导出当前结果 CSV</el-button>
    </div>
    <div class="tt-right">
      <el-select :model-value="size" size="small" style="width:112px" @change="(v: number) => emit('update:size', v)">
        <el-option v-for="s in SIZES" :key="s.value" :label="s.label" :value="s.value" />
      </el-select>
      <el-pagination
        v-if="size > 0 && total > size"
        :current-page="page" :page-size="size" :total="total" :pager-count="7"
        layout="prev, pager, next, jumper" size="small" background
        @current-change="(v: number) => emit('update:page', v)" />
    </div>
  </div>

  <div class="batch-bar" :class="{ idle: !targetCount }">
    <template v-if="targetCount">
      <el-tag size="small" type="primary" effect="dark">
        {{ allFiltered && !excludedCount ? '已选全部 ' + total + ' 条' : '已选 ' + targetCount + ' 条' }}
      </el-tag>
      <span class="muted" v-if="allFiltered && excludedCount">从全部 {{ total }} 条中排除 {{ excludedCount }} 条</span>
      <span class="muted" v-else-if="allFiltered">跨页生效</span>
      <span class="muted" v-else-if="targetCount < total">共 {{ total }} 条，剩余 {{ total - targetCount }} 条未勾选</span>
      <el-button size="small" link @click="emit('selectPage')">仅选本页</el-button>
      <el-button v-if="!allFiltered" size="small" link type="primary" @click="emit('selectAllFiltered')">扩展到全部筛选结果（{{ total }} 条）</el-button>
      <el-button size="small" link @click="emit('clear')">清空选择</el-button>
    </template>
    <template v-else>
      <span class="muted">批量操作：勾选行左侧复选框（表头全选只勾本页），或</span>
      <el-button size="small" link type="primary" @click="emit('selectAllFiltered')">一键选中当前筛选全部 {{ total }} 条</el-button>
    </template>
    <span class="spacer"></span>
    <slot name="actions" />
  </div>
</template>
