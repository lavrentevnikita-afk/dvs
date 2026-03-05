
<template>
  <span
    class="w-10 h-10 flex items-center justify-center rounded-xl border transition-all"
    :class="active
      ? 'bg-slate-900 border-slate-900 shadow-sm'
      : 'bg-white border-gray-200 group-hover:bg-gray-50 group-hover:border-gray-300'"
  >
    <img
      :src="iconSrc"
      alt="icon"
      class="w-5 h-5 object-contain transition-all"
      :class="active ? 'brightness-0 invert opacity-100' : 'opacity-80 group-hover:opacity-100'"
      width="20"
      height="20"
      loading="lazy"
      decoding="async"
    />
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
const props = withDefaults(defineProps<{ icon: string; active?: boolean }>(), {
  active: false,
})

const iconMap: Record<string, string> = {
  dashboard: '/icons/admin-dashboard.svg',
  catalog: '/icons/admin-catalog.svg',
  orders: '/icons/admin-orders.svg',
  inwork: '/icons/admin-inwork.svg',
  shipments: '/icons/admin-shipments.svg',
  warehouse: '/icons/admin-warehouse.svg',
  stores: '/icons/admin-stores.svg',
  analytics: '/icons/admin-analytics.svg',
  production: '/icons/admin-production.svg',
  settings: '/icons/admin-settings.svg',
  'quick-order': '/icons/admin-quick-order.svg',
}

const iconSrc = computed(() => iconMap[props.icon] || '/icons/admin-dashboard.svg')
const active = computed(() => props.active)
</script>
