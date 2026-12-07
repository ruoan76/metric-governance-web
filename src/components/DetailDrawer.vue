<script setup lang="ts">
/** 通用行详情抽屉：完整展示长文本（不被表格 tooltip 截断），操作按钮由调用方插槽提供 */
withDefaults(defineProps<{
  modelValue: boolean
  title: string
  subtitle?: string
  fields?: { label: string; value: any; mono?: boolean; wide?: boolean }[]
  tag?: string
}>(), { fields: () => [] })
const emit = defineEmits<{ (e: 'update:modelValue', v: boolean): void }>()
</script>

<template>
  <el-drawer
    :model-value="modelValue" size="600px" :show-close="true"
    :title="title" @update:model-value="(v: boolean) => emit('update:modelValue', v)">
    <div v-if="subtitle" class="drawer-sub">{{ subtitle }}</div>
    <div v-if="tag" class="drawer-tag"><el-tag size="small" type="primary" effect="plain">{{ tag }}</el-tag></div>

    <div class="drawer-fields">
      <div v-for="(f, i) in fields" :key="i" class="df" :class="{ wide: f.wide }">
        <div class="df-k">{{ f.label }}</div>
        <div class="df-v" :class="{ mono: f.mono }">{{ f.value === '' || f.value === null || f.value === undefined ? '—' : f.value }}</div>
      </div>
    </div>

    <div v-if="$slots.extra" class="drawer-extra"><slot name="extra" /></div>
    <div class="drawer-actions"><slot name="actions" /></div>
    <div class="drawer-note"><slot name="note">字段值照录真实基线，未做二次加工；本工具只登记、不执行 ETL。</slot></div>
  </el-drawer>
</template>
