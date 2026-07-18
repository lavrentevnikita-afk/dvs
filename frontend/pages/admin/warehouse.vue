<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { useAdminQuerySync, useDebouncedRef } from '~/composables/useAdminTableState'
import { useAdminListFetch } from '~/composables/useAdminListFetch'

definePageMeta({ layout: 'admin', middleware: ['admin'] })

const auth = useAuthStore()
auth.initFromStorage()

const config = useRuntimeConfig()
const apiBaseUrl = process.server ? (config as any).apiBaseUrl : (config.public as any).apiBaseUrl

type Tab = 'items' | 'movements' | 'inventory'
const route = useRoute()
const router = useRouter()

const tab = ref<Tab>((route.query.tab as Tab) || 'items')

// --- Items tab ---
const warehouse = ref<string>(String(route.query.warehouse || 'BLANKS').toUpperCase())
const deficitOnly = ref(false)
const withReservedOnly = ref(false)
const itemsPage = ref(1)
const itemsPerPage = ref(20)
const itemsTotal = ref(0)
const itemsTotalPages = computed(() => Math.max(1, Math.ceil(itemsTotal.value / Math.max(1, itemsPerPage.value))))
const categories = ref<Array<{ id: number; name: string }>>([])
const itemsSearch = ref('')
const itemsCategoryId = ref<number | ''>('')
const rowState = ref<Record<number, { receiveQty: number; actualQty: number }>>({})
const receiptModalOpen = ref(false)
const receiptProductId = ref<number | ''>('')
const receiptQty = ref<number>(0)
const receiptNote = ref<string>('')

const {
  loading,
  error,
  fetchList: fetchItemsList,
  clearCache: clearItemsCache,
} = useAdminListFetch<{ items: any[]; total: number }>({ cacheTimeMs: 30_000 })
const items = ref<any[]>([])

function row(pid: number) {
  if (!rowState.value[pid]) rowState.value[pid] = { receiveQty: 0, actualQty: 0 }
  return rowState.value[pid]
}

function syncRowState() {
  const next: Record<number, { receiveQty: number; actualQty: number }> = {}
  for (const it of items.value) {
    const pid = Number(it?.product?.id || 0)
    if (!pid) continue
    next[pid] = {
      receiveQty: Math.max(0, Number(rowState.value[pid]?.receiveQty || 0)),
      actualQty: Math.max(0, Number(it?.qty || 0)),
    }
  }
  rowState.value = next
}

async function loadCategories() {
  if (!auth.accessToken) return
  try {
    const res = await $fetch<any>('/api/admin/catalog/categories', {
      baseURL: apiBaseUrl,
      headers: { Authorization: `Bearer ${auth.accessToken}` },
    })
    const list = Array.isArray(res?.categories) ? res.categories : []
    categories.value = list.map((x: any) => ({ id: Number(x.id), name: String(x.name || '') })).filter((x: any) => x.id > 0)
  } catch {
    categories.value = []
  }
}

// --- Movements tab ---
const mWarehouse = ref<string>(String(route.query.warehouse || 'BLANKS').toUpperCase())
const dateFrom = ref<string>('')
const dateTo = ref<string>('')
const productId = ref<string>('')
const orderId = ref<string>('')
const workOrderId = ref<string>('')
const debouncedProductId = useDebouncedRef(productId, 350)
const debouncedOrderId = useDebouncedRef(orderId, 350)
const debouncedWorkOrderId = useDebouncedRef(workOrderId, 350)
const movementsLoading = ref(false)
const movementsError = ref<string | null>(null)
const movements = ref<any[]>([])
const movementsTotal = ref(0)
const movementsPage = ref(1)
const movementsPerPage = ref(20)
const movementsTotalPages = computed(() => Math.max(1, Math.ceil(movementsTotal.value / Math.max(1, movementsPerPage.value))))

const movementsCache = new Map<string, { movements: any[]; total: number }>()
let movementsAbortController: AbortController | null = null
let movementsRequestId = 0

// --- Inventory tab ---
const invWarehouse = ref<string>(String(route.query.warehouse || 'BLANKS').toUpperCase())
const invSessionId = ref<string>(String(route.query.inventoryId || ''))
const inv = ref<any | null>(null)
const invLines = ref<any[]>([])
const invWarnings = ref<any[]>([])
const invLoading = ref(false)
const invError = ref<string | null>(null)
const invSaveLoading = ref(false)
const invApplyLoading = ref(false)
const invToast = ref<string | null>(null)

function whLabel(code: string) {
  const c = String(code || '').toUpperCase()
  if (c === 'BLANKS') return 'Заготовки'
  if (c === 'FINISHED') return 'Готовая продукция'
  if (c === 'DEFECT') return 'Брак'
  return c
}

async function loadItems() {
  if (!auth.accessToken) return
  const key = [warehouse.value, deficitOnly.value ? '1' : '0', withReservedOnly.value ? '1' : '0', itemsPage.value, itemsPerPage.value].join('|')
  const result = await fetchItemsList({
    key,
    fetcher: async (signal) => {
      const res = await $fetch<any>('/api/admin/warehouse/items', {
        baseURL: apiBaseUrl,
        headers: { Authorization: `Bearer ${auth.accessToken}` },
        signal,
        query: {
          warehouse: warehouse.value,
          deficitOnly: deficitOnly.value ? '1' : undefined,
          withReservedOnly: withReservedOnly.value ? '1' : undefined,
          q: String(itemsSearch.value || '').trim() || undefined,
          categoryId: itemsCategoryId.value === '' ? undefined : itemsCategoryId.value,
          page: itemsPage.value,
          perPage: itemsPerPage.value,
        },
      })
      const rows = Array.isArray(res?.items) ? res.items : []
      const total = Number(res?.pagination?.total || rows.length || 0)
      return { items: rows, total }
    },
    getErrorMessage: (e) => e?.data?.message || 'Не удалось загрузить склад',
  })

  if (!result) return
  items.value = result.items
  itemsTotal.value = result.total
  syncRowState()
}

async function quickReceive(pid: number) {
  if (!auth.accessToken) return
  const qty = Number(row(pid).receiveQty || 0)
  if (!Number.isFinite(qty) || qty <= 0) return
  await $fetch('/api/ops/stocks/receive', {
    baseURL: apiBaseUrl,
    method: 'POST',
    headers: { Authorization: `Bearer ${auth.accessToken}` },
    body: {
      warehouse: warehouse.value,
      productId: pid,
      qty,
      note: 'admin_warehouse_quick_receive',
    },
  })
  row(pid).receiveQty = 0
  clearItemsCache()
  await loadItems()
}

async function quickSetActual(pid: number, currentQty: number) {
  if (!auth.accessToken) return
  const actual = Number(row(pid).actualQty || 0)
  if (!Number.isFinite(actual) || actual < 0) return
  const delta = actual - Number(currentQty || 0)
  if (!delta) return
  await $fetch('/api/ops/stocks/adjust', {
    baseURL: apiBaseUrl,
    method: 'POST',
    headers: { Authorization: `Bearer ${auth.accessToken}` },
    body: {
      warehouse: warehouse.value,
      productId: pid,
      qty: delta,
      note: 'admin_warehouse_set_actual',
    },
  })
  clearItemsCache()
  await loadItems()
}

function openReceiptModal() {
  receiptProductId.value = ''
  receiptQty.value = 0
  receiptNote.value = ''
  receiptModalOpen.value = true
}

async function submitReceiptModal() {
  if (!auth.accessToken) return
  const pid = Number(receiptProductId.value)
  const qty = Number(receiptQty.value || 0)
  if (!pid || !Number.isFinite(qty) || qty <= 0) return
  await $fetch('/api/ops/stocks/receive', {
    baseURL: apiBaseUrl,
    method: 'POST',
    headers: { Authorization: `Bearer ${auth.accessToken}` },
    body: {
      warehouse: warehouse.value,
      productId: pid,
      qty,
      note: String(receiptNote.value || '').trim() || 'admin_warehouse_modal_receive',
    },
  })
  receiptModalOpen.value = false
  clearItemsCache()
  await loadItems()
}

function typeLabel(t: string) {
  const tt = String(t || '').toLowerCase()
  if (tt === 'in') return 'Приход'
  if (tt === 'out') return 'Расход'
  if (tt === 'reserve') return 'Резерв'
  if (tt === 'unreserve') return 'Снятие резерва'
  if (tt === 'adjust') return 'Корректировка'
  if (tt === 'inventory_adjust') return 'Инвентаризация'
  return t
}

function typeBadgeClass(t: string) {
  const tt = String(t || '').toLowerCase()
  if (tt === 'in') return 'bg-green-50 border-green-200 text-green-800'
  if (tt === 'out') return 'bg-red-50 border-red-200 text-red-800'
  if (tt === 'reserve') return 'bg-blue-50 border-blue-200 text-blue-800'
  if (tt === 'unreserve') return 'bg-gray-50 border-gray-200 text-gray-800'
  if (tt === 'adjust') return 'bg-yellow-50 border-yellow-200 text-yellow-800'
  if (tt === 'inventory_adjust') return 'bg-purple-50 border-purple-200 text-purple-800'
  return 'bg-gray-50 border-gray-200 text-gray-800'
}

async function loadInventory(id: string) {
  if (!auth.accessToken) return
  if (!id) return
  invLoading.value = true
  invError.value = null
  invToast.value = null
  try {
    const res = await $fetch<any>(`/api/admin/inventory/${id}`, {
      baseURL: apiBaseUrl,
      headers: { Authorization: `Bearer ${auth.accessToken}` },
    })
    inv.value = res?.session || null
    invLines.value = Array.isArray(res?.lines) ? res.lines : []
    invWarnings.value = Array.isArray(res?.warnings) ? res.warnings : []
  } catch (e: any) {
    invError.value = e?.data?.message || 'Не удалось загрузить инвентаризацию'
  } finally {
    invLoading.value = false
  }
}

async function createInventory() {
  if (!auth.accessToken) return
  invLoading.value = true
  invError.value = null
  invToast.value = null
  try {
    const res = await $fetch<any>('/api/admin/inventory', {
      baseURL: apiBaseUrl,
      method: 'POST',
      headers: { Authorization: `Bearer ${auth.accessToken}` },
      body: { warehouse: invWarehouse.value },
    })
    const sid = String(res?.session?.id || '')
    if (!sid) throw new Error('no session id')
    invSessionId.value = sid
    inv.value = res?.session || null
    invLines.value = Array.isArray(res?.lines) ? res.lines : []
    invWarnings.value = Array.isArray(res?.warnings) ? res.warnings : []
    navigateTo({ path: '/admin/warehouse', query: { ...route.query, tab: 'inventory', warehouse: invWarehouse.value, inventoryId: sid } })
  } catch (e: any) {
    invError.value = e?.data?.message || 'Не удалось создать инвентаризацию'
  } finally {
    invLoading.value = false
  }
}

async function saveInventoryFacts() {
  if (!auth.accessToken) return
  if (!invSessionId.value) return
  invSaveLoading.value = true
  invError.value = null
  invToast.value = null
  try {
    const payloadLines = invLines.value.map((l: any) => ({
      productId: l.productId,
      factQty: l.factQty === '' || l.factQty == null ? null : Number(l.factQty),
    }))
    const res = await $fetch<any>(`/api/admin/inventory/${invSessionId.value}/lines`, {
      baseURL: apiBaseUrl,
      method: 'PUT',
      headers: { Authorization: `Bearer ${auth.accessToken}` },
      body: { lines: payloadLines },
    })
    inv.value = res?.session || null
    invLines.value = Array.isArray(res?.lines) ? res.lines : []
    invWarnings.value = Array.isArray(res?.warnings) ? res.warnings : []
    invToast.value = 'Сохранено'
  } catch (e: any) {
    invError.value = e?.data?.message || 'Не удалось сохранить факт'
  } finally {
    invSaveLoading.value = false
  }
}

async function applyInventory() {
  if (!auth.accessToken) return
  if (!invSessionId.value) return
  invApplyLoading.value = true
  invError.value = null
  invToast.value = null
  try {
    const res = await $fetch<any>(`/api/admin/inventory/${invSessionId.value}/apply`, {
      baseURL: apiBaseUrl,
      method: 'POST',
      headers: { Authorization: `Bearer ${auth.accessToken}` },
    })
    invToast.value = res?.warnings?.length ? `Применено (есть предупреждения: ${res.warnings.length})` : 'Применено'
    await loadInventory(invSessionId.value)
    // обновим товары, чтобы сразу видеть новый остаток
    await loadItems()
  } catch (e: any) {
    invError.value = e?.data?.message || 'Не удалось применить инвентаризацию'
  } finally {
    invApplyLoading.value = false
  }
}

async function loadMovements(options?: { force?: boolean }) {
  if (!auth.accessToken) return
  const force = options?.force ?? false
  const cacheKey = [
    mWarehouse.value,
    dateFrom.value,
    dateTo.value,
    debouncedProductId.value,
    debouncedOrderId.value,
    debouncedWorkOrderId.value,
    movementsPage.value,
    movementsPerPage.value,
  ].join('|')

  const cached = !force ? movementsCache.get(cacheKey) : undefined
  if (cached) {
    movements.value = cached.movements
    movementsTotal.value = cached.total
  } else {
    movementsLoading.value = true
  }

  if (movementsAbortController) movementsAbortController.abort()
  movementsAbortController = new AbortController()
  const requestId = ++movementsRequestId

  movementsError.value = null
  try {
    const res = await $fetch<any>('/api/admin/warehouse/movements', {
      baseURL: apiBaseUrl,
      headers: { Authorization: `Bearer ${auth.accessToken}` },
      signal: movementsAbortController.signal,
      query: {
        warehouse: mWarehouse.value,
        ...(debouncedProductId.value ? { productId: debouncedProductId.value } : {}),
        ...(debouncedOrderId.value ? { orderId: debouncedOrderId.value } : {}),
        ...(debouncedWorkOrderId.value ? { workOrderId: debouncedWorkOrderId.value } : {}),
        ...(dateFrom.value ? { dateFrom: dateFrom.value } : {}),
        ...(dateTo.value ? { dateTo: dateTo.value } : {}),
        page: movementsPage.value,
        perPage: movementsPerPage.value,
      },
    })
    if (requestId !== movementsRequestId) return
    movements.value = Array.isArray(res?.movements) ? res.movements : []
    movementsTotal.value = Number(res?.pagination?.total || movements.value.length || 0)
    movementsCache.set(cacheKey, { movements: movements.value, total: movementsTotal.value })
  } catch (e: any) {
    if (e?.name === 'AbortError') return
    movementsError.value = e?.data?.message || 'Не удалось загрузить движения'
  } finally {
    if (requestId === movementsRequestId) movementsLoading.value = false
  }
}

useAdminQuerySync(route, router, {
  tab: {
    ref: tab,
    defaultValue: 'items' as Tab,
    parse: (raw) => (['items', 'movements', 'inventory'].includes(String(raw || '')) ? (raw as Tab) : 'items'),
  },
  warehouse: {
    ref: warehouse,
    defaultValue: 'BLANKS',
    parse: (raw) => {
      const value = String(raw || '').toUpperCase()
      return ['BLANKS', 'FINISHED', 'DEFECT'].includes(value) ? value : 'BLANKS'
    },
  },
  inventoryId: {
    ref: invSessionId,
    defaultValue: '',
  },
  deficit: {
    ref: deficitOnly,
    defaultValue: false,
    parse: (raw) => String(raw || '').toLowerCase() === '1' || String(raw || '').toLowerCase() === 'true',
  },
  reserved: {
    ref: withReservedOnly,
    defaultValue: false,
    parse: (raw) => String(raw || '').toLowerCase() === '1' || String(raw || '').toLowerCase() === 'true',
  },
  dateFrom: {
    ref: dateFrom,
    defaultValue: '',
  },
  dateTo: {
    ref: dateTo,
    defaultValue: '',
  },
  productId: {
    ref: productId,
    defaultValue: '',
  },
  orderId: {
    ref: orderId,
    defaultValue: '',
  },
  workOrderId: {
    ref: workOrderId,
    defaultValue: '',
  },
  itemsPage: {
    ref: itemsPage,
    defaultValue: 1,
    parse: (raw) => {
      const value = Number(raw || 1)
      return Number.isFinite(value) && value > 0 ? Math.floor(value) : 1
    },
    serialize: (value) => (value > 1 ? String(value) : undefined),
  },
  itemsPerPage: {
    ref: itemsPerPage,
    defaultValue: 20,
    parse: (raw) => {
      const value = Number(raw || 20)
      return Number.isFinite(value) && value > 0 ? Math.floor(value) : 20
    },
    serialize: (value) => (value !== 20 ? String(value) : undefined),
  },
  movementsPage: {
    ref: movementsPage,
    defaultValue: 1,
    parse: (raw) => {
      const value = Number(raw || 1)
      return Number.isFinite(value) && value > 0 ? Math.floor(value) : 1
    },
    serialize: (value) => (value > 1 ? String(value) : undefined),
  },
  movementsPerPage: {
    ref: movementsPerPage,
    defaultValue: 20,
    parse: (raw) => {
      const value = Number(raw || 20)
      return Number.isFinite(value) && value > 0 ? Math.floor(value) : 20
    },
    serialize: (value) => (value !== 20 ? String(value) : undefined),
  },
})

watch(warehouse, (value) => {
  mWarehouse.value = value
  invWarehouse.value = value
})

watch([deficitOnly, withReservedOnly, warehouse], () => {
  if (tab.value !== 'items') return
  const shouldReloadDirectly = itemsPage.value === 1
  itemsPage.value = 1
  clearItemsCache()
  if (shouldReloadDirectly) loadItems()
})

watch([itemsPage, itemsPerPage], async () => {
  if (tab.value !== 'items') return
  await loadItems()
})

watch([dateFrom, dateTo, debouncedProductId, debouncedOrderId, debouncedWorkOrderId, mWarehouse], () => {
  if (tab.value !== 'movements') return
  const shouldReloadDirectly = movementsPage.value === 1
  movementsPage.value = 1
  if (shouldReloadDirectly) loadMovements()
})

watch([movementsPage, movementsPerPage], async () => {
  if (tab.value !== 'movements') return
  await loadMovements()
})

watch([warehouse, tab], async () => {
  if (tab.value === 'items') await loadItems()
})

watch([mWarehouse, tab], async () => {
  if (tab.value === 'movements') await loadMovements()
})

onMounted(async () => {
  // normalize
  if (!['BLANKS', 'FINISHED', 'DEFECT'].includes(warehouse.value)) warehouse.value = 'BLANKS'
  if (!['BLANKS', 'FINISHED', 'DEFECT'].includes(mWarehouse.value)) mWarehouse.value = 'BLANKS'
  if (!['BLANKS', 'FINISHED', 'DEFECT'].includes(invWarehouse.value)) invWarehouse.value = 'BLANKS'
  if (!['items', 'movements', 'inventory'].includes(tab.value)) tab.value = 'items'
  await loadCategories()
  if (tab.value === 'items') await loadItems()
  if (tab.value === 'movements') await loadMovements()
  if (tab.value === 'inventory' && invSessionId.value) await loadInventory(invSessionId.value)
})

function setTab(t: Tab) {
  tab.value = t
  if (t === 'movements') mWarehouse.value = warehouse.value
  if (t === 'inventory') invWarehouse.value = warehouse.value
}

function onWarehouseChanged() {
  mWarehouse.value = warehouse.value
  invWarehouse.value = warehouse.value
  clearItemsCache()
}

function onMovementsWarehouseChanged() {
  warehouse.value = mWarehouse.value
  invWarehouse.value = mWarehouse.value
}

function onInvWarehouseChanged() {
  warehouse.value = invWarehouse.value
  mWarehouse.value = invWarehouse.value
}
</script>

<template>
  <section class="space-y-6">
    <!-- Header -->
    <AdminPageHeader 
      title="Склад" 
      description="Остатки, движения и инвентаризация" 
      icon="📦"
    />

    <!-- Tabs -->
    <div class="flex items-center gap-1 p-1 rounded-xl bg-slate-100 w-full sm:w-fit overflow-x-auto">
      <button
        class="px-4 py-2 rounded-lg text-sm font-medium transition-all"
        :class="tab === 'items' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'"
        @click="setTab('items')"
      >
        Товары
      </button>
      <button
        class="px-4 py-2 rounded-lg text-sm font-medium transition-all"
        :class="tab === 'movements' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'"
        @click="setTab('movements')"
      >
        Движения
      </button>
    </div>

    <!-- Items Tab -->
    <template v-if="tab === 'items'">
      <div class="sticky top-20 z-20">
        <AdminCard>
        <div class="flex flex-wrap items-end gap-4">
          <div class="flex-1 min-w-[220px]">
            <label class="block text-xs text-slate-500 mb-1 font-medium uppercase tracking-wide">Поиск</label>
            <AdminInput v-model="itemsSearch" placeholder="Название или артикул" @keydown.enter="clearItemsCache(); loadItems()" />
          </div>

          <div class="min-w-[200px]">
            <label class="block text-xs text-slate-500 mb-1 font-medium uppercase tracking-wide">Категория</label>
            <AdminSelect
              v-model="itemsCategoryId"
              :options="[{ value: '', label: 'Все категории' }, ...categories.map(c => ({ value: c.id, label: c.name }))]"
              @update:modelValue="clearItemsCache(); loadItems()"
            />
          </div>

          <div class="flex-1 min-w-[200px]">
            <label class="block text-xs text-slate-500 mb-1 font-medium uppercase tracking-wide">Склад</label>
            <AdminSelect 
              v-model="warehouse" 
              @change="onWarehouseChanged"
              :options="[
                { value: 'BLANKS', label: 'Заготовки' },
                { value: 'FINISHED', label: 'Готовая продукция' },
                { value: 'DEFECT', label: 'Брак' },
              ]"
            />
          </div>

          <label class="flex items-center gap-2 text-sm select-none px-4 py-2.5 rounded-xl border border-slate-200 bg-white shadow-sm cursor-pointer hover:bg-slate-50 transition-colors">
            <input v-model="deficitOnly" type="checkbox" class="rounded border-slate-300 text-slate-900 focus:ring-slate-500" />
            <span class="text-slate-700">Дефицит</span>
          </label>
          <label class="flex items-center gap-2 text-sm select-none px-4 py-2.5 rounded-xl border border-slate-200 bg-white shadow-sm cursor-pointer hover:bg-slate-50 transition-colors">
            <input v-model="withReservedOnly" type="checkbox" class="rounded border-slate-300 text-slate-900 focus:ring-slate-500" />
            <span class="text-slate-700">С резервом</span>
          </label>

          <div>
            <label class="block text-xs text-slate-500 mb-1 font-medium uppercase tracking-wide">На странице</label>
            <AdminSelect
              :model-value="itemsPerPage"
              @update:modelValue="itemsPerPage = Number($event)"
              :options="[
                { value: 20, label: '20' },
                { value: 50, label: '50' },
                { value: 100, label: '100' },
              ]"
            />
          </div>

          <AdminButton @click="clearItemsCache(); loadItems()" :loading="loading" class="ml-auto">
            Обновить
          </AdminButton>
          <AdminButton variant="primary" @click="openReceiptModal">
            Приход
          </AdminButton>
        </div>
        </AdminCard>
      </div>

      <div v-if="error" class="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center gap-2">
        <span>❌</span>
        {{ error }}
      </div>

      <AdminCard :padding="false">
        <div class="hidden md:block overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="bg-slate-50 text-xs text-slate-600 uppercase tracking-wide">
              <tr>
                <th class="text-left px-5 py-3.5 font-semibold">Товар</th>
                <th class="text-left px-5 py-3.5 font-semibold">SKU</th>
                <th class="text-left px-5 py-3.5 font-semibold">Тип</th>
                <th class="text-right px-5 py-3.5 font-semibold">Кол-во</th>
                <th class="text-right px-5 py-3.5 font-semibold">Резерв</th>
                <th class="text-right px-5 py-3.5 font-semibold">Свободно</th>
                <th class="text-right px-5 py-3.5 font-semibold">Приход</th>
                <th class="text-right px-5 py-3.5 font-semibold">Факт</th>
                <th v-if="warehouse === 'BLANKS'" class="text-left px-5 py-3.5 font-semibold">Закупка</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="loading">
                <td class="px-5 py-12 text-center text-slate-500" :colspan="warehouse === 'BLANKS' ? 9 : 8">
                  <div class="flex items-center justify-center gap-3">
                    <svg class="animate-spin w-5 h-5" fill="none" viewBox="0 0 24 24">
                      <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                      <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
                    </svg>
                    <span>Загрузка…</span>
                  </div>
                </td>
              </tr>
              <tr v-else-if="items.length === 0">
                <td class="px-5 py-12 text-center text-slate-500" :colspan="warehouse === 'BLANKS' ? 9 : 8">
                  <div class="text-4xl mb-2">📦</div>
                  <div>Товары не найдены</div>
                </td>
              </tr>
              <tr v-for="it in items" :key="it.product.id" class="border-t border-slate-100 hover:bg-slate-50/70 transition-colors">
                <td class="px-5 py-4">
                  <div class="font-semibold text-slate-900">{{ it.product.name }}</div>
                  <div class="text-xs text-slate-500">ID: {{ it.product.id }} · {{ whLabel(warehouse) }}</div>
                </td>
                <td class="px-5 py-4 text-slate-600">{{ it.product.sku }}</td>
                <td class="px-5 py-4 text-slate-600">{{ it.product.kind }}</td>
                <td class="px-5 py-4 text-right font-medium text-slate-900">{{ it.qty }}</td>
                <td class="px-5 py-4 text-right text-amber-600 font-medium">{{ it.reserved }}</td>
                <td class="px-5 py-4 text-right font-bold text-slate-900">{{ it.free }}</td>
                <td class="px-5 py-4">
                  <div class="flex items-center justify-end gap-2">
                    <input
                      v-model.number="row(it.product.id).receiveQty"
                      type="number"
                      min="0"
                      class="w-20 border border-slate-200 rounded-lg px-2 py-1 text-right"
                    />
                    <button
                      class="px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs"
                      @click="quickReceive(it.product.id)"
                    >
                      +
                    </button>
                  </div>
                </td>
                <td class="px-5 py-4">
                  <div class="flex items-center justify-end gap-2">
                    <input
                      v-model.number="row(it.product.id).actualQty"
                      type="number"
                      min="0"
                      class="w-20 border border-slate-200 rounded-lg px-2 py-1 text-right"
                    />
                    <button
                      class="px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs"
                      @click="quickSetActual(it.product.id, it.qty)"
                    >
                      ОК
                    </button>
                  </div>
                </td>
                <td v-if="warehouse === 'BLANKS'" class="px-5 py-4">
                  <AdminStatusBadge 
                    :status="it.purchaseNeeded ? 'deficit' : 'ok'" 
                    :map="{ 
                      deficit: { label: 'Нужно', color: 'amber' }, 
                      ok: { label: 'Ок', color: 'green' } 
                    }"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="md:hidden divide-y divide-slate-100">
          <div v-if="loading" class="px-5 py-12 text-center text-slate-500">
            <div class="flex items-center justify-center gap-3">
              <svg class="animate-spin w-5 h-5" fill="none" viewBox="0 0 24 24">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
              </svg>
              <span>Загрузка…</span>
            </div>
          </div>
          <div v-else-if="items.length === 0" class="px-5 py-12 text-center text-slate-500">
            <div class="text-4xl mb-2">📦</div>
            <div>Товары не найдены</div>
          </div>
          <div v-for="it in items" :key="it.product.id" class="p-4 space-y-2">
            <div class="font-semibold text-slate-900">{{ it.product.name }}</div>
            <div class="text-xs text-slate-500">ID: {{ it.product.id }} · SKU: {{ it.product.sku || '—' }}</div>
            <div class="text-xs text-slate-500">{{ whLabel(warehouse) }} · {{ it.product.kind || '—' }}</div>
            <div class="grid grid-cols-3 gap-2 text-sm">
              <div class="rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-center">
                <div class="text-[11px] uppercase tracking-wide text-slate-500">Кол-во</div>
                <div class="font-semibold text-slate-900">{{ it.qty }}</div>
              </div>
              <div class="rounded-xl border border-amber-200 bg-amber-50/50 px-2 py-2 text-center">
                <div class="text-[11px] uppercase tracking-wide text-amber-700">Резерв</div>
                <div class="font-semibold text-amber-700">{{ it.reserved }}</div>
              </div>
              <div class="rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-center">
                <div class="text-[11px] uppercase tracking-wide text-slate-500">Свободно</div>
                <div class="font-bold text-slate-900">{{ it.free }}</div>
              </div>
            </div>
            <div v-if="warehouse === 'BLANKS'" class="pt-1">
              <AdminStatusBadge 
                :status="it.purchaseNeeded ? 'deficit' : 'ok'" 
                :map="{ 
                  deficit: { label: 'Нужно', color: 'amber' }, 
                  ok: { label: 'Ок', color: 'green' } 
                }"
              />
            </div>
          </div>
        </div>
      </AdminCard>

      <AdminCard v-if="itemsTotalPages > 1">
        <AdminPagination
          v-model:page="itemsPage"
          :total-pages="itemsTotalPages"
          :total-items="itemsTotal"
          :per-page="itemsPerPage"
        />
      </AdminCard>

      <div v-if="receiptModalOpen" class="fixed inset-0 z-[1200] flex items-center justify-center p-4">
        <div class="absolute inset-0 bg-black/30" @click="receiptModalOpen = false"></div>
        <div class="relative w-full max-w-md rounded-2xl border border-gray-200 bg-white shadow-xl p-4 space-y-3">
          <div class="text-sm font-semibold">Приход</div>
          <div class="text-xs text-gray-500">Выберите товар и количество, чтобы добавить остаток на текущий склад.</div>

          <AdminSelect
            v-model="receiptProductId"
            :options="items.map(it => ({ value: it.product.id, label: `${it.product.name} (${it.product.sku || '—'})` }))"
          />

          <AdminInput v-model="receiptQty" type="number" placeholder="Количество" />
          <AdminInput v-model="receiptNote" placeholder="Комментарий (необязательно)" />

          <div class="flex items-center justify-end gap-2">
            <AdminButton @click="receiptModalOpen = false">Отмена</AdminButton>
            <AdminButton variant="primary" @click="submitReceiptModal">Провести</AdminButton>
          </div>
        </div>
      </div>
    </template>

    <!-- Movements Tab -->
    <template v-else-if="tab === 'movements'">
      <div class="sticky top-20 z-20">
        <AdminCard>
        <div class="flex flex-wrap items-end gap-4">
          <div>
            <label class="block text-xs text-slate-500 mb-1 font-medium uppercase tracking-wide">Склад</label>
            <AdminSelect 
              v-model="mWarehouse" 
              @change="onMovementsWarehouseChanged"
              :options="[
                { value: 'BLANKS', label: 'Заготовки' },
                { value: 'FINISHED', label: 'Готовая продукция' },
                { value: 'DEFECT', label: 'Брак' },
              ]"
            />
          </div>

          <div>
            <label class="block text-xs text-slate-500 mb-1 font-medium uppercase tracking-wide">Дата с</label>
            <AdminInput v-model="dateFrom" type="date" />
          </div>
          <div>
            <label class="block text-xs text-slate-500 mb-1 font-medium uppercase tracking-wide">Дата по</label>
            <AdminInput v-model="dateTo" type="date" />
          </div>
          <div>
            <label class="block text-xs text-slate-500 mb-1 font-medium uppercase tracking-wide">Product ID</label>
            <AdminInput v-model="productId" placeholder="например 12" />
          </div>
          <div>
            <label class="block text-xs text-slate-500 mb-1 font-medium uppercase tracking-wide">Заказ</label>
            <AdminInput v-model="orderId" placeholder="#" />
          </div>
          <div>
            <label class="block text-xs text-slate-500 mb-1 font-medium uppercase tracking-wide">WO</label>
            <AdminInput v-model="workOrderId" placeholder="#" />
          </div>

          <div>
            <label class="block text-xs text-slate-500 mb-1 font-medium uppercase tracking-wide">На странице</label>
            <AdminSelect
              :model-value="movementsPerPage"
              @update:modelValue="movementsPerPage = Number($event)"
              :options="[
                { value: 20, label: '20' },
                { value: 50, label: '50' },
                { value: 100, label: '100' },
              ]"
            />
          </div>

          <AdminButton @click="loadMovements({ force: true })" :loading="movementsLoading" class="ml-auto">
            Обновить
          </AdminButton>
        </div>
        </AdminCard>
      </div>

      <div v-if="movementsError" class="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center gap-2">
        <span>❌</span>
        {{ movementsError }}
      </div>

      <AdminCard :padding="false">
        <div v-if="movementsLoading" class="px-5 py-12 text-center text-slate-500">
          <div class="flex items-center justify-center gap-3">
            <svg class="animate-spin w-5 h-5" fill="none" viewBox="0 0 24 24">
              <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
              <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
            </svg>
            <span>Загрузка…</span>
          </div>
        </div>
        <div v-else-if="movements.length === 0" class="px-5 py-12 text-center text-slate-500">
          <div class="text-4xl mb-2">🔄</div>
          <div>Движения не найдены</div>
        </div>

        <div v-else class="divide-y divide-slate-100">
          <div v-for="m in movements" :key="m.id" class="px-5 py-4 hover:bg-slate-50/70 transition-colors">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="inline-flex items-center px-2.5 py-1 rounded-lg border text-xs font-medium" :class="typeBadgeClass(m.type)">
                    {{ typeLabel(m.type) }}
                  </span>
                  <span class="font-bold text-slate-900">{{ m.qty }}</span>
                  <span class="text-slate-400">·</span>
                  <span class="font-medium text-slate-700 truncate">{{ m.product?.name || ('product#' + m.productId) }}</span>
                  <span v-if="m.product?.article" class="text-xs text-slate-500">SKU: {{ m.product.article }}</span>
                </div>

                <div class="mt-2 text-xs text-slate-500 flex flex-wrap items-center gap-2">
                  <span>{{ new Date(m.createdAt).toLocaleString() }}</span>
                  <span class="text-slate-300">·</span>
                  <span>{{ whLabel(m.warehouse) }}</span>
                  <template v-if="m.orderId">
                    <span class="text-slate-300">·</span>
                    <NuxtLink class="text-slate-700 hover:underline" :to="{ path: '/admin/orders', query: { q: String(m.orderId) } }">
                      Заказ #{{ m.orderId }}
                    </NuxtLink>
                  </template>
                  <template v-if="m.workOrderId">
                    <span class="text-slate-300">·</span>
                    <NuxtLink class="text-slate-700 hover:underline" :to="{ path: '/admin/production', query: { q: String(m.workOrderId) } }">
                      WO #{{ m.workOrderId }}
                    </NuxtLink>
                  </template>
                  <template v-if="m.user">
                    <span class="text-slate-300">·</span>
                    <span>by {{ m.user?.name || m.user?.email }}</span>
                  </template>
                  <template v-if="m.note">
                    <span class="text-slate-300">·</span>
                    <span class="truncate">{{ m.note }}</span>
                  </template>
                </div>
              </div>

              <div class="text-xs text-slate-400 whitespace-nowrap">#{{ m.id }}</div>
            </div>
          </div>
        </div>
      </AdminCard>

      <AdminCard v-if="movementsTotalPages > 1">
        <AdminPagination
          v-model:page="movementsPage"
          :total-pages="movementsTotalPages"
          :total-items="movementsTotal"
          :per-page="movementsPerPage"
        />
      </AdminCard>
    </template>

    <!-- Inventory Tab -->
    <template v-else>
      <div class="sticky top-20 z-20">
        <AdminCard>
        <div class="flex flex-wrap items-end gap-4">
          <div>
            <label class="block text-xs text-slate-500 mb-1 font-medium uppercase tracking-wide">Склад</label>
            <AdminSelect 
              v-model="invWarehouse" 
              @change="onInvWarehouseChanged"
              :options="[
                { value: 'BLANKS', label: 'Заготовки' },
                { value: 'FINISHED', label: 'Готовая продукция' },
                { value: 'DEFECT', label: 'Брак' },
              ]"
            />
          </div>

          <AdminButton variant="primary" @click="createInventory" :loading="invLoading">
            Создать инвентаризацию
          </AdminButton>

          <AdminButton v-if="invSessionId" @click="loadInventory(invSessionId)" :loading="invLoading">
            Обновить
          </AdminButton>

          <div v-if="inv" class="ml-auto flex items-center gap-2 text-sm text-slate-600 bg-slate-100 px-3 py-2 rounded-xl">
            <span>Сессия #{{ inv.id }}</span>
            <AdminStatusBadge :status="inv.status" :map="{ draft: { label: 'Черновик', color: 'amber' }, applied: { label: 'Применено', color: 'green' } }" />
            <span>{{ whLabel(inv.warehouse?.code) }}</span>
          </div>
        </div>
        </AdminCard>
      </div>

      <div v-if="invToast" class="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700 flex items-center gap-2">
        <span>✅</span>
        {{ invToast }}
      </div>
      <div v-if="invError" class="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center gap-2">
        <span>❌</span>
        {{ invError }}
      </div>

      <div v-if="invWarnings.length" class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700 flex items-center gap-2">
        <span>⚠️</span>
        Есть позиции, где <b>Факт &lt; Резерв</b>: {{ invWarnings.length }}
      </div>

      <AdminCard :padding="false">
        <div v-if="invLoading" class="px-5 py-12 text-center text-slate-500">
          <div class="flex items-center justify-center gap-3">
            <svg class="animate-spin w-5 h-5" fill="none" viewBox="0 0 24 24">
              <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
              <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
            </svg>
            <span>Загрузка…</span>
          </div>
        </div>
        <div v-else-if="!invSessionId" class="px-5 py-12 text-center text-slate-500">
          <div class="text-4xl mb-2">📊</div>
          <div>Создай сессию инвентаризации — система сделает snapshot остатков</div>
        </div>
        <div v-else>
          <div class="hidden md:block overflow-x-auto">
            <table class="w-full text-sm">
            <thead class="bg-slate-50 text-xs text-slate-600 uppercase tracking-wide">
              <tr>
                <th class="text-left px-5 py-3.5 font-semibold">Товар</th>
                <th class="text-right px-5 py-3.5 font-semibold">Система</th>
                <th class="text-right px-5 py-3.5 font-semibold">Резерв</th>
                <th class="text-right px-5 py-3.5 font-semibold">Факт</th>
                <th class="text-right px-5 py-3.5 font-semibold">Δ</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="invLines.length === 0">
                <td class="px-5 py-12 text-center text-slate-500" colspan="5">
                  <div class="text-4xl mb-2">📊</div>
                  <div>Нет позиций</div>
                </td>
              </tr>
              <tr
                v-for="l in invLines"
                :key="l.id"
                class="border-t border-slate-100 hover:bg-slate-50/70 transition-colors"
                :class="l.warningFactLessThanReserved ? 'bg-amber-50/50' : ''"
              >
                <td class="px-5 py-4">
                  <div class="font-semibold text-slate-900">{{ l.product?.name || ('product#' + l.productId) }}</div>
                  <div class="text-xs text-slate-500">ID: {{ l.productId }} · SKU: {{ l.product?.sku }}</div>
                </td>
                <td class="px-5 py-4 text-right font-medium text-slate-700">{{ l.systemQty }}</td>
                <td class="px-5 py-4 text-right text-amber-600 font-medium">{{ l.reserved }}</td>
                <td class="px-5 py-4 text-right">
                  <input
                    v-model.number="l.factQty"
                    type="number"
                    min="0"
                    class="border border-slate-200 rounded-lg px-3 py-2 w-24 text-right shadow-sm focus:ring-2 focus:ring-slate-200 focus:border-slate-400 transition-all"
                    :disabled="inv?.status !== 'draft'"
                  />
                </td>
                <td class="px-5 py-4 text-right font-bold" :class="Number(l.delta) < 0 ? 'text-red-600' : 'text-emerald-600'">
                  {{ l.factQty == null ? '—' : l.delta }}
                </td>
              </tr>
            </tbody>
            </table>
          </div>

          <div class="md:hidden divide-y divide-slate-100">
            <div v-if="invLines.length === 0" class="px-5 py-12 text-center text-slate-500">
              <div class="text-4xl mb-2">📊</div>
              <div>Нет позиций</div>
            </div>
            <div
              v-for="l in invLines"
              :key="l.id"
              class="p-4 space-y-2"
              :class="l.warningFactLessThanReserved ? 'bg-amber-50/50' : ''"
            >
              <div class="font-semibold text-slate-900">{{ l.product?.name || ('product#' + l.productId) }}</div>
              <div class="text-xs text-slate-500">ID: {{ l.productId }} · SKU: {{ l.product?.sku || '—' }}</div>
              <div class="grid grid-cols-3 gap-2 text-sm">
                <div class="rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-center">
                  <div class="text-[11px] uppercase tracking-wide text-slate-500">Система</div>
                  <div class="font-semibold text-slate-900">{{ l.systemQty }}</div>
                </div>
                <div class="rounded-xl border border-amber-200 bg-amber-50/50 px-2 py-2 text-center">
                  <div class="text-[11px] uppercase tracking-wide text-amber-700">Резерв</div>
                  <div class="font-semibold text-amber-700">{{ l.reserved }}</div>
                </div>
                <div class="rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-center">
                  <div class="text-[11px] uppercase tracking-wide text-slate-500">Δ</div>
                  <div class="font-bold" :class="Number(l.delta) < 0 ? 'text-red-600' : 'text-emerald-600'">
                    {{ l.factQty == null ? '—' : l.delta }}
                  </div>
                </div>
              </div>
              <div>
                <label class="block text-[11px] uppercase tracking-wide text-slate-500 mb-1">Факт</label>
                <input
                  v-model.number="l.factQty"
                  type="number"
                  min="0"
                  class="border border-slate-200 rounded-lg px-3 py-2 w-full text-right shadow-sm focus:ring-2 focus:ring-slate-200 focus:border-slate-400 transition-all"
                  :disabled="inv?.status !== 'draft'"
                />
              </div>
            </div>
          </div>
        </div>
      </AdminCard>

      <div v-if="invSessionId" class="flex items-center gap-3">
        <AdminButton @click="saveInventoryFacts" :loading="invSaveLoading" :disabled="inv?.status !== 'draft'">
          💾 Сохранить факт
        </AdminButton>

        <AdminButton 
          variant="primary"
          @click="applyInventory" 
          :loading="invApplyLoading" 
          :disabled="inv?.status !== 'draft'"
        >
          ✅ Применить расхождения
        </AdminButton>

        <div class="text-xs text-slate-500">
          Мастер: создать → сверить факт → применить. Движения пишутся как <b>inventory_adjust</b>.
        </div>
      </div>
    </template>
  </section>
</template>
