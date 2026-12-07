<script setup lang="ts">
const props = defineProps<{
  modelValue: string
  options: string[]
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

function updateUnit(value: string | undefined) {
  emit('update:modelValue', value?.trim() ?? '')
}
</script>

<template>
  <el-select
    :model-value="props.modelValue"
    filterable
    allow-create
    default-first-option
    clearable
    reserve-keyword
    no-match-text="未找到现有单位，可按回车新增"
    placeholder="搜索或输入单位"
    style="width:100%"
    @update:model-value="updateUnit">
    <el-option v-for="unit in props.options" :key="unit" :label="unit" :value="unit" />
  </el-select>
</template>
