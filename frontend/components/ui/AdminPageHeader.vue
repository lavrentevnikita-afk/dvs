<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  title: string
  description?: string
  icon?: string
  showBreadcrumbs?: boolean
}>(), {
  showBreadcrumbs: true,
})

const route = useRoute()

const labelByPath: Record<string, string> = {
  '/admin': 'Дэшборд',
  '/admin/orders': 'Заказы',
  '/admin/in-work': 'В работе',
  '/admin/shipments': 'Отгрузки',
  '/admin/warehouse': 'Склад',
  '/admin/stores': 'Магазины',
  '/admin/analytics': 'Аналитика',
  '/admin/catalog': 'Каталог',
  '/admin/production': 'Производство',
  '/admin/settings': 'Настройки',
  '/admin/db': 'DB Viewer',
  '/admin/promo': 'Промо',
}

function fallbackLabel(segment: string): string {
  return decodeURIComponent(segment)
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, (match) => match.toUpperCase())
}

const breadcrumbs = computed(() => {
  const path = route.path
  if (!path.startsWith('/admin')) return []

  const chunks = path.split('/').filter(Boolean)
  const items: Array<{ to: string; label: string; isCurrent: boolean }> = []

  let fullPath = ''
  for (let index = 0; index < chunks.length; index += 1) {
    fullPath += `/${chunks[index]}`
    const label = labelByPath[fullPath] || fallbackLabel(chunks[index])
    items.push({ to: fullPath, label, isCurrent: index === chunks.length - 1 })
  }

  if (items.length) {
    items[items.length - 1] = {
      ...items[items.length - 1],
      label: props.title || items[items.length - 1].label,
    }
  }

  return items
})
</script>

<template>
  <div class="flex flex-col gap-3">
    <nav v-if="showBreadcrumbs && breadcrumbs.length" class="flex items-center gap-1 text-xs text-slate-500 overflow-x-auto">
      <template v-for="(crumb, index) in breadcrumbs" :key="crumb.to">
        <NuxtLink
          v-if="!crumb.isCurrent"
          :to="crumb.to"
          class="hover:text-slate-700 whitespace-nowrap"
        >
          {{ crumb.label }}
        </NuxtLink>
        <span v-else class="text-slate-700 font-medium whitespace-nowrap">{{ crumb.label }}</span>
        <span v-if="index < breadcrumbs.length - 1" class="text-slate-300 px-1">/</span>
      </template>
    </nav>

    <div class="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
    <div>
      <div class="flex items-center gap-3">
        <div v-if="icon" class="w-10 h-10 rounded-xl bg-gradient-to-br from-slate-100 to-slate-200 border border-slate-200 flex items-center justify-center text-xl shadow-sm">
          {{ icon }}
        </div>
        <div>
          <h1 class="text-2xl font-bold text-slate-900">{{ title }}</h1>
          <p v-if="description" class="text-sm text-slate-500 mt-0.5">{{ description }}</p>
        </div>
      </div>
    </div>
    <div class="flex items-center gap-2">
      <slot name="actions" />
    </div>
    </div>
  </div>
</template>
