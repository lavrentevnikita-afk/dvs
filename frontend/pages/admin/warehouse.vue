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
  if (c === 'BLANKS') return 'Ğ—Ğ°Ğ³Ğ¾Ñ‚Ğ¾Ğ²ĞºĞ¸'
  if (c === 'FINISHED') return 'Ğ“Ğ¾Ñ‚Ğ¾Ğ²Ğ°Ñ Ğ¿Ñ€Ğ¾Ğ´ÑƒĞºÑ†Ğ¸Ñ'
  if (c === 'DEFECT') return 'Ğ‘Ñ€Ğ°Ğº'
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
    getErrorMessage: (e) => e?.data?.message || 'ĞĞµ ÑƒĞ´Ğ°Ğ»Ğ¾ÑÑŒ Ğ·Ğ°Ğ³Ñ€ÑƒĞ·Ğ¸Ñ‚ÑŒ ÑĞºĞ»Ğ°Ğ´',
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
  if (tt === 'in') return 'ĞŸÑ€Ğ¸Ñ…Ğ¾Ğ´'
  if (tt === 'out') return 'Ğ Ğ°ÑÑ…Ğ¾Ğ´'
  if (tt === 'reserve') return 'Ğ ĞµĞ·ĞµÑ€Ğ²'
  if (tt === 'unreserve') return 'Ğ¡Ğ½ÑÑ‚Ğ¸Ğµ Ñ€ĞµĞ·ĞµÑ€Ğ²Ğ°'
  if (tt === 'adjust') return 'ĞšĞ¾Ñ€Ñ€ĞµĞºÑ‚Ğ¸Ñ€Ğ¾Ğ²ĞºĞ°'
  if (tt === 'inventory_adjust') return 'Ğ˜Ğ½Ğ²ĞµĞ½Ñ‚Ğ°Ñ€Ğ¸Ğ·Ğ°Ñ†Ğ¸Ñ'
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
    invError.value = e?.data?.message || 'ĞĞµ ÑƒĞ´Ğ°Ğ»Ğ¾ÑÑŒ Ğ·Ğ°Ğ³Ñ€ÑƒĞ·Ğ¸Ñ‚ÑŒ Ğ¸Ğ½Ğ²ĞµĞ½Ñ‚Ğ°Ñ€Ğ¸Ğ·Ğ°Ñ†Ğ¸Ñ'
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
    invError.value = e?.data?.message || 'ĞĞµ ÑƒĞ´Ğ°Ğ»Ğ¾ÑÑŒ ÑĞ¾Ğ·Ğ´Ğ°Ñ‚ÑŒ Ğ¸Ğ½Ğ²ĞµĞ½Ñ‚Ğ°Ñ€Ğ¸Ğ·Ğ°Ñ†Ğ¸Ñ'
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
    invToast.value = 'Ğ¡Ğ¾Ñ…Ñ€Ğ°Ğ½ĞµĞ½Ğ¾'
  } catch (e: any) {
    invError.value = e?.data?.message || 'ĞĞµ ÑƒĞ´Ğ°Ğ»Ğ¾ÑÑŒ ÑĞ¾Ñ…Ñ€Ğ°Ğ½Ğ¸Ñ‚ÑŒ Ñ„Ğ°ĞºÑ‚'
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
    invToast.value = res?.warnings?.length ? `ĞŸÑ€Ğ¸Ğ¼ĞµĞ½ĞµĞ½Ğ¾ (ĞµÑÑ‚ÑŒ Ğ¿Ñ€ĞµĞ´ÑƒĞ¿Ñ€ĞµĞ¶Ğ´ĞµĞ½Ğ¸Ñ: ${res.warnings.length})` : 'ĞŸÑ€Ğ¸Ğ¼ĞµĞ½ĞµĞ½Ğ¾'
    await loadInventory(invSessionId.value)
    // Ğ¾Ğ±Ğ½Ğ¾Ğ²Ğ¸Ğ¼ Ñ‚Ğ¾Ğ²Ğ°Ñ€Ñ‹, Ñ‡Ñ‚Ğ¾Ğ±Ñ‹ ÑÑ€Ğ°Ğ·Ñƒ Ğ²Ğ¸Ğ´ĞµÑ‚ÑŒ Ğ½Ğ¾Ğ²Ñ‹Ğ¹ Ğ¾ÑÑ‚Ğ°Ñ‚Ğ¾Ğº
    await loadItems()
  } catch (e: any) {
    invError.value = e?.data?.message || 'ĞĞµ ÑƒĞ´Ğ°Ğ»Ğ¾ÑÑŒ Ğ¿Ñ€Ğ¸Ğ¼ĞµĞ½Ğ¸Ñ‚ÑŒ Ğ¸Ğ½Ğ²ĞµĞ½Ñ‚Ğ°Ñ€Ğ¸Ğ·Ğ°Ñ†Ğ¸Ñ'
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
    movementsError.value = e?.data?.message || 'ĞĞµ ÑƒĞ´Ğ°Ğ»Ğ¾ÑÑŒ Ğ·Ğ°Ğ³Ñ€ÑƒĞ·Ğ¸Ñ‚ÑŒ Ğ´Ğ²Ğ¸Ğ¶ĞµĞ½Ğ¸Ñ'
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
    defaç½¶‰ËkºwµçEÑ”ø((€€€€ğ„´´5½Ù•µ•¹ÑÌQ…ˆ€´´ø(€€€€ñÑ•µÁ±…Ñ”Øµ•±Í”µ¥˜ô‰Ñ…ˆ€ôôô€µ½Ù•µ•¹ÑÌœˆø(€€€€€€ñ‘¥Ø±…ÍÌô‰ÍÑ¥­äÑ½À´ÈÀè´ÈÀˆø(€€€€€€€€ñ‘µ¥¹…Éø(€€€€€€€€ñ‘¥Ø±…ÍÌô‰™±•à™±•àµİÉ…À¥Ñ•µÌµ•¹…À´Ğˆø(€€€€€€€€€€ñ‘¥Øø(€€€€€€€€€€€€ñ±…‰•°±…ÍÌô‰‰±½¬Ñ•áĞµáÌÑ•áĞµÍ±…Ñ”´ÔÀÀµˆ´Ä™½¹Ğµµ•‘¥Õ´ÕÁÁ•É…Í”ÑÉ…­¥¹œµİ¥‘”ˆûB‡BëBïBÃBĞğ½±…‰•°ø(€€€€€€€€€€€€ñ‘µ¥¹M•±•Ğ€(€€€€€€€€€€€€€Øµµ½‘•°ô‰µ]…É•¡½ÕÍ”ˆ€(€€€€€€€€€€€€€¡…¹”ô‰½¹5½Ù•µ•¹ÑÍ]…É•¡½ÕÍ•¡…¹•ˆ(€€€€€€€€€€€€€€é½ÁÑ¥½¹Ìô‰l(€€€€€€€€€€€€€€€ìÙ…±Õ”è€	19-Lœ°±…‰•°è€ŸB_BÃBÏBûFBûBËBëBàœô°(€€€€€€€€€€€€€€€ìÙ…±Õ”è€%9%M!œ°±…‰•°è€ŸBOBûFBûBËBÃF<ƒBÿFBûBÓFBëFBãF<œô°(€€€€€€€€€€€€€€€ìÙ…±Õ”è€Pœ°±…‰•°è€ŸBGFBÃBèœô°(€€€€€€€€€€€€€tˆ(€€€€€€€€€€€€¼ø(€€€€€€€€€€ğ½‘¥Øø((€€€€€€€€€€ñ‘¥Øø(€€€€€€€€€€€€ñ±…‰•°±…ÍÌô‰‰±½¬Ñ•áĞµáÌÑ•áĞµÍ±…Ñ”´ÔÀÀµˆ´Ä™½¹Ğµµ•‘¥Õ´ÕÁÁ•É…Í”ÑÉ…­¥¹œµİ¥‘”ˆûBSBÃFBÀƒFğ½±…‰•°ø(€€€€€€€€€€€€ñ‘µ¥¹%¹ÁÕĞØµµ½‘•°ô‰‘…Ñ•É½´ˆÑåÁ”ô‰‘…Ñ”ˆ€¼ø(€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€ñ‘¥Øø(€€€€€€€€€€€€ñ±…‰•°±…ÍÌô‰‰±½¬Ñ•áĞµáÌÑ•áĞµÍ±…Ñ”´ÔÀÀµˆ´Ä™½¹Ğµµ•‘¥Õ´ÕÁÁ•É…Í”ÑÉ…­¥¹œµİ¥‘”ˆûBSBÃFBÀƒBÿBøğ½±…‰•°ø(€€€€€€€€€€€€ñ‘µ¥¹%¹ÁÕĞØµµ½‘•°ô‰‘…Ñ•Q¼ˆÑåÁ”ô‰‘…Ñ”ˆ€¼ø(€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€ñ‘¥Øø(€€€€€€€€€€€€ñ±…‰•°±…ÍÌô‰‰±½¬Ñ•áĞµáÌÑ•áĞµÍ±…Ñ”´ÔÀÀµˆ´Ä™½¹Ğµµ•‘¥Õ´ÕÁÁ•É…Í”ÑÉ…­¥¹œµİ¥‘”ˆùAÉ½‘ÕĞ%ğ½±…‰•°ø(€€€€€€€€€€€€ñ‘µ¥¹%¹ÁÕĞØµµ½‘•°ô‰ÁÉ½‘ÕÑ%ˆÁ±…•¡½±‘•Èô‹B÷BÃBÿFBãBóB×F €ÄÈˆ€¼ø(€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€ñ‘¥Øø(€€€€€€€€€€€€ñ±…‰•°±…ÍÌô‰‰±½¬Ñ•áĞµáÌÑ•áĞµÍ±…Ñ”´ÔÀÀµˆ´Ä™½¹Ğµµ•‘¥Õ´ÕÁÁ•É…Í”ÑÉ…­¥¹œµİ¥‘”ˆûB_BÃBëBÃBÜğ½±…‰•°ø(€€€€€€€€€€€€ñ‘µ¥¹%¹ÁÕĞØµµ½‘•°ô‰½É‘•É%ˆÁ±…•¡½±‘•ÈôˆŒˆ€¼ø(€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€ñ‘¥Øø(€€€€€€€€€€€€ñ±…‰•°±…ÍÌô‰‰±½¬Ñ•áĞµáÌÑ•áĞµÍ±…Ñ”´ÔÀÀµˆ´Ä™½¹Ğµµ•‘¥Õ´ÕÁÁ•É…Í”ÑÉ…­¥¹œµİ¥‘”ˆù]<ğ½±…‰•°ø(€€€€€€€€€€€€ñ‘µ¥¹%¹ÁÕĞØµµ½‘•°ô‰İ½É­=É‘•É%ˆÁ±…•¡½±‘•ÈôˆŒˆ€¼ø(€€€€€€€€€€ğ½‘¥Øø((€€€€€€€€€€ñ‘¥Øø(€€€€€€€€€€€€ñ±…‰•°±…ÍÌô‰‰±½¬Ñ•áĞµáÌÑ•áĞµÍ±…Ñ”´ÔÀÀµˆ´Ä™½¹Ğµµ•‘¥Õ´ÕÁÁ•É…Í”ÑÉ…­¥¹œµİ¥‘”ˆûBwBÀƒFFFBÃB÷BãFBÔğ½±…‰•°ø(€€€€€€€€€€€€ñ‘µ¥¹M•±•Ğ(€€€€€€€€€€€€€€éµ½‘•°µÙ…±Õ”ô‰µ½Ù•µ•¹ÑÍA•ÉA…”ˆ(€€€€€€€€€€€€€ÕÁ‘…Ñ”éµ½‘•±Y…±Õ”ô‰µ½Ù•µ•¹ÑÍA•ÉA…”€ô9Õµ‰•È ‘•Ù•¹Ğ¤ˆ(€€€€€€€€€€€€€€é½ÁÑ¥½¹Ìô‰l(€€€€€€€€€€€€€€€ìÙ…±Õ”è€ÈÀ°±…‰•°è€œÈÀœô°(€€€€€€€€€€€€€€€ìÙ…±Õ”è€ÔÀ°±…‰•°è€œÔÀœô°(€€€€€€€€€€€€€€€ìÙ…±Õ”è€ÄÀÀ°±…‰•°è€œÄÀÀœô°(€€€€€€€€€€€€€tˆ(€€€€€€€€€€€€¼ø(€€€€€€€€€€ğ½‘¥Øø((€€€€€€€€€€ñ‘µ¥¹	ÕÑÑ½¸±¥¬ô‰±½…‘5½Ù•µ•¹ÑÌ¡ì™½É”èÑÉÕ”ô¤ˆ€é±½…‘¥¹œô‰µ½Ù•µ•¹ÑÍ1½…‘¥¹œˆ±…ÍÌô‰µ°µ…ÕÑ¼ˆø(€€€€€€€€€€€ƒB{BÇB÷BûBËBãFF0(€€€€€€€€€€ğ½‘µ¥¹	ÕÑÑ½¸ø(€€€€€€€€ğ½‘¥Øø(€€€€€€€€ğ½‘µ¥¹…Éø(€€€€€€ğ½‘¥Øø((€€€€€€ñ‘¥ØØµ¥˜ô‰µ½Ù•µ•¹ÑÍÉÉ½Èˆ±…ÍÌô‰É½Õ¹‘•µá°‰½É‘•È‰½É‘•ÈµÉ•´ÈÀÀ‰œµÉ•´ÔÀÁà´ĞÁä´ÌÑ•áĞµÍ´Ñ•áĞµÉ•´ÜÀÀ™±•à¥Ñ•µÌµ•¹Ñ•È…À´Èˆø(€€€€€€€€ñÍÁ…¸ûŠv0ğ½ÍÁ…¸ø(€€€€€€€íìµ½Ù•µ•¹ÑÍÉÉ½Èõô(€€€€€€ğ½‘¥Øø((€€€€€€ñ‘µ¥¹…É€éÁ…‘‘¥¹œô‰™…±Í”ˆø(€€€€€€€€ñ‘¥ØØµ¥˜ô‰µ½Ù•µ•¹ÑÍ1½…‘¥¹œˆ±…ÍÌô‰Áà´ÔÁä´ÄÈÑ•áĞµ•¹Ñ•ÈÑ•áĞµÍ±…Ñ”´ÔÀÀˆø(€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰™±•à¥Ñ•µÌµ•¹Ñ•È©ÕÍÑ¥™äµ•¹Ñ•È…À´Ìˆø(€€€€€€€€€€€€ñÍÙœ±…ÍÌô‰…¹¥µ…Ñ”µÍÁ¥¸Ü´Ô ´Ôˆ™¥±°ô‰¹½¹”ˆÙ¥•İ	½àôˆÀ€À€ÈĞ€ÈĞˆø(€€€€€€€€€€€€€€ñ¥É±”±…ÍÌô‰½Á…¥Ñä´ÈÔˆàôˆÄÈˆäôˆÄÈˆÈôˆÄÀˆÍÑÉ½­”ô‰ÕÉÉ•¹Ñ½±½ÈˆÍÑÉ½­”µİ¥‘Ñ ôˆĞˆøğ½¥É±”ø(€€€€€€€€€€€€€€ñÁ…Ñ ±…ÍÌô‰½Á…¥Ñä´ÜÔˆ™¥±°ô‰ÕÉÉ•¹Ñ½±½Èˆô‰4Ğ€ÄÉ„à€à€À€ÀÄà´áXÁÔ¸ÌÜÌ€À€À€Ô¸ÌÜÌ€À€ÄÉ Ñèˆøğ½Á…Ñ ø(€€€€€€€€€€€€ğ½ÍÙœø(€€€€€€€€€€€€ñÍÁ…¸ûB_BÃBÏFFBßBëBÃŠ˜ğ½ÍÁ…¸ø(€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€ğ½‘¥Øø(€€€€€€€€ñ‘¥ØØµ•±Í”µ¥˜ô‰µ½Ù•µ•¹ÑÌ¹±•¹Ñ €ôôô€Àˆ±…ÍÌô‰Áà´ÔÁä´ÄÈÑ•áĞµ•¹Ñ•ÈÑ•áĞµÍ±…Ñ”´ÔÀÀˆø(€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞ´Ñá°µˆ´ÈˆûÂ~Rğ½‘¥Øø(€€€€€€€€€€ñ‘¥ØûBSBËBãBÛB×B÷BãF<ƒB÷BÔƒB÷BÃBçBÓB×B÷F,ğ½‘¥Øø(€€€€€€€€ğ½‘¥Øø((€€€€€€€€ñ‘¥ØØµ•±Í”±…ÍÌô‰‘¥Ù¥‘”µä‘¥Ù¥‘”µÍ±…Ñ”´ÄÀÀˆø(€€€€€€€€€€ñ‘¥ØØµ™½Èô‰´¥¸µ½Ù•µ•¹ÑÌˆ€é­•äô‰´¹¥ˆ±…ÍÌô‰Áà´ÔÁä´Ğ¡½Ù•Èé‰œµÍ±…Ñ”´ÔÀ¼ÜÀÑÉ…¹Í¥Ñ¥½¸µ½±½ÉÌˆø(€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰™±•à¥Ñ•µÌµÍÑ…ÉĞ©ÕÍÑ¥™äµ‰•Ñİ••¸…À´Ìˆø(€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰µ¥¸µÜ´Àˆø(€€€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰™±•à¥Ñ•µÌµ•¹Ñ•È…À´È™±•àµİÉ…Àˆø(€€€€€€€€€€€€€€€€€€ñÍÁ…¸±…ÍÌô‰¥¹±¥¹”µ™±•à¥Ñ•µÌµ•¹Ñ•ÈÁà´È¸ÔÁä´ÄÉ½Õ¹‘•µ±œ‰½É‘•ÈÑ•áĞµáÌ™½¹Ğµµ•‘¥Õ´ˆ€é±…ÍÌô‰ÑåÁ•	…‘•±…ÍÌ¡´¹ÑåÁ”¤ˆø(€€€€€€€€€€€€€€€€€€€íìÑåÁ•1…‰•°¡´¹ÑåÁ”¤õô(€€€€€€€€€€€€€€€€€€ğ½ÍÁ…¸ø(€€€€€€€€€€€€€€€€€€ñÍÁ…¸±…ÍÌô‰™½¹Ğµ‰½±Ñ•áĞµÍ±…Ñ”´äÀÀˆùíì´¹ÅÑäõôğ½ÍÁ…¸ø(€€€€€€€€€€€€€€€€€€ñÍÁ…¸±…ÍÌô‰Ñ•áĞµÍ±…Ñ”´ĞÀÀˆû
Üğ½ÍÁ…¸ø(€€€€€€€€€€€€€€€€€€ñÍÁ…¸±…ÍÌô‰™½¹Ğµµ•‘¥Õ´Ñ•áĞµÍ±…Ñ”´ÜÀÀÑÉÕ¹…Ñ”ˆùíì´¹ÁÉ½‘ÕĞü¹¹…µ”ñğ€ ÁÉ½‘ÕĞŒœ€¬´¹ÁÉ½‘ÕÑ%¤õôğ½ÍÁ…¸ø(€€€€€€€€€€€€€€€€€€ñÍÁ…¸Øµ¥˜ô‰´¹ÁÉ½‘ÕĞü¹…ÉÑ¥±”ˆ±…ÍÌô‰Ñ•áĞµáÌÑ•áĞµÍ±…Ñ”´ÔÀÀˆùM-Tèíì´¹ÁÉ½‘ÕĞ¹…ÉÑ¥±”õôğ½ÍÁ…¸ø(€€€€€€€€€€€€€€€€ğ½‘¥Øø((€€€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰µĞ´ÈÑ•áĞµáÌÑ•áĞµÍ±…Ñ”´ÔÀÀ™±•à™±•àµİÉ…À¥Ñ•µÌµ•¹Ñ•È…À´Èˆø(€€€€€€€€€€€€€€€€€€ñÍÁ…¸ùíì¹•Ü…Ñ”¡´¹É•…Ñ•‘Ğ¤¹Ñ½1½…±•MÑÉ¥¹œ ¤õôğ½ÍÁ…¸ø(€€€€€€€€€€€€€€€€€€ñÍÁ…¸±…ÍÌô‰Ñ•áĞµÍ±…Ñ”´ÌÀÀˆû
Üğ½ÍÁ…¸ø(€€€€€€€€€€€€€€€€€€ñÍÁ…¸ùíìİ¡1…‰•°¡´¹İ…É•¡½ÕÍ”¤õôğ½ÍÁ…¸ø(€€€€€€€€€€€€€€€€€€ñÑ•µÁ±…Ñ”Øµ¥˜ô‰´¹½É‘•É%ˆø(€€€€€€€€€€€€€€€€€€€€ñÍÁ…¸±…ÍÌô‰Ñ•áĞµÍ±…Ñ”´ÌÀÀˆû
Üğ½ÍÁ…¸ø(€€€€€€€€€€€€€€€€€€€€ñ9ÕáÑ1¥¹¬±…ÍÌô‰Ñ•áĞµÍ±…Ñ”´ÜÀÀ¡½Ù•ÈéÕ¹‘•É±¥¹”ˆ€éÑ¼ô‰ìÁ…Ñ è€œ½…‘µ¥¸½½É‘•ÉÌœ°ÅÕ•ÉäèìÄèMÑÉ¥¹œ¡´¹½É‘•É%¤ôôˆø(€€€€€€€€€€€€€€€€€€€€€ƒB_BÃBëBÃBÜ€íì´¹½É‘•É%õô(€€€€€€€€€€€€€€€€€€€€ğ½9ÕáÑ1¥¹¬ø(€€€€€€€€€€€€€€€€€€ğ½Ñ•µÁ±…Ñ”ø(€€€€€€€€€€€€€€€€€€ñÑ•µÁ±…Ñ”Øµ¥˜ô‰´¹İ½É­=É‘•É%ˆø(€€€€€€€€€€€€€€€€€€€€ñÍÁ…¸±…ÍÌô‰Ñ•áĞµÍ±…Ñ”´ÌÀÀˆû
Üğ½ÍÁ…¸ø(€€€€€€€€€€€€€€€€€€€€ñ9ÕáÑ1¥¹¬±…ÍÌô‰Ñ•áĞµÍ±…Ñ”´ÜÀÀ¡½Ù•ÈéÕ¹‘•É±¥¹”ˆ€éÑ¼ô‰ìÁ…Ñ è€œ½…‘µ¥¸½ÁÉ½‘ÕÑ¥½¸œ°ÅÕ•ÉäèìÄèMÑÉ¥¹œ¡´¹İ½É­=É‘•É%¤ôôˆø(€€€€€€€€€€€€€€€€€€€€€]<€íì´¹İ½É­=É‘•É%õô(€€€€€€€€€€€€€€€€€€€€ğ½9ÕáÑ1¥¹¬ø(€€€€€€€€€€€€€€€€€€ğ½Ñ•µÁ±…Ñ”ø(€€€€€€€€€€€€€€€€€€ñÑ•µÁ±…Ñ”Øµ¥˜ô‰´¹ÕÍ•Èˆø(€€€€€€€€€€€€€€€€€€€€ñÍÁ…¸±…ÍÌô‰Ñ•áĞµÍ±…Ñ”´ÌÀÀˆû
Üğ½ÍÁ…¸ø(€€€€€€€€€€€€€€€€€€€€ñÍÁ…¸ù‰äíì´¹ÕÍ•Èü¹¹…µ”ñğ´¹ÕÍ•Èü¹•µ…¥°õôğ½ÍÁ…¸ø(€€€€€€€€€€€€€€€€€€ğ½Ñ•µÁ±…Ñ”ø(€€€€€€€€€€€€€€€€€€ñÑ•µÁ±…Ñ”Øµ¥˜ô‰´¹¹½Ñ”ˆø(€€€€€€€€€€€€€€€€€€€€ñÍÁ…¸±…ÍÌô‰Ñ•áĞµÍ±…Ñ”´ÌÀÀˆû
Üğ½ÍÁ…¸ø(€€€€€€€€€€€€€€€€€€€€ñÍÁ…¸±…ÍÌô‰ÑÉÕ¹…Ñ”ˆùíì´¹¹½Ñ”õôğ½ÍÁ…¸ø(€€€€€€€€€€€€€€€€€€ğ½Ñ•µÁ±…Ñ”ø(€€€€€€€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€€€€€ğ½‘¥Øø((€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞµáÌÑ•áĞµÍ±…Ñ”´ĞÀÀİ¡¥Ñ•ÍÁ…”µ¹½İÉ…Àˆøíì´¹¥õôğ½‘¥Øø(€€€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€ğ½‘¥Øø(€€€€€€ğ½‘µ¥¹…Éø((€€€€€€ñ‘µ¥¹…ÉØµ¥˜ô‰µ½Ù•µ•¹ÑÍQ½Ñ…±A…•Ì€ø€Äˆø(€€€€€€€€ñ‘µ¥¹A…¥¹…Ñ¥½¸(€€€€€€€€€Øµµ½‘•°éÁ…”ô‰µ½Ù•µ•¹ÑÍA…”ˆ(€€€€€€€€€€éÑ½Ñ…°µÁ…•Ìô‰µ½Ù•µ•¹ÑÍQ½Ñ…±A…•Ìˆ(€€€€€€€€€€éÑ½Ñ…°µ¥Ñ•µÌô‰µ½Ù•µ•¹ÑÍQ½Ñ…°ˆ(€€€€€€€€€€éÁ•ÈµÁ…”ô‰µ½Ù•µ•¹ÑÍA•ÉA…”ˆ(€€€€€€€€¼ø(€€€€€€ğ½‘µ¥¹…Éø(€€€€ğ½Ñ•µÁ±…Ñ”ø((€€€€ğ„´´%¹Ù•¹Ñ½ÉäQ…ˆ€´´ø(€€€€ñÑ•µÁ±…Ñ”Øµ•±Í”ø(€€€€€€ñ‘¥Ø±…ÍÌô‰ÍÑ¥­äÑ½À´ÈÀè´ÈÀˆø(€€€€€€€€ñ‘µ¥¹…Éø(€€€€€€€€ñ‘¥Ø±…ÍÌô‰™±•à™±•àµİÉ…À¥Ñ•µÌµ•¹…À´Ğˆø(€€€€€€€€€€ñ‘¥Øø(€€€€€€€€€€€€ñ±…‰•°±…ÍÌô‰‰±½¬Ñ•áĞµáÌÑ•áĞµÍ±…Ñ”´ÔÀÀµˆ´Ä™½¹Ğµµ•‘¥Õ´ÕÁÁ•É…Í”ÑÉ…­¥¹œµİ¥‘”ˆûB‡BëBïBÃBĞğ½±…‰•°ø(€€€€€€€€€€€€ñ‘µ¥¹M•±•Ğ€(€€€€€€€€€€€€€Øµµ½‘•°ô‰¥¹Ù]…É•¡½ÕÍ”ˆ€(€€€€€€€€€€€€€¡…¹”ô‰½¹%¹Ù]…É•¡½ÕÍ•¡…¹•ˆ(€€€€€€€€€€€€€€é½ÁÑ¥½¹Ìô‰l(€€€€€€€€€€€€€€€ìÙ…±Õ”è€	19-Lœ°±…‰•°è€ŸB_BÃBÏBûFBûBËBëBàœô°(€€€€€€€€€€€€€€€ìÙ…±Õ”è€%9%M!œ°±…‰•°è€ŸBOBûFBûBËBÃF<ƒBÿFBûBÓFBëFBãF<œô°(€€€€€€€€€€€€€€€ìÙ…±Õ”è€Pœ°±…‰•°è€ŸBGFBÃBèœô°(€€€€€€€€€€€€€tˆ(€€€€€€€€€€€€¼ø(€€€€€€€€€€ğ½‘¥Øø((€€€€€€€€€€ñ‘µ¥¹	ÕÑÑ½¸Ù…É¥…¹Ğô‰ÁÉ¥µ…Éäˆ±¥¬ô‰É•…Ñ•%¹Ù•¹Ñ½Éäˆ€é±½…‘¥¹œô‰¥¹Ù1½…‘¥¹œˆø(€€€€€€€€€€€ƒB‡BûBßBÓBÃFF0ƒBãB÷BËB×B÷FBÃFBãBßBÃFBãF8(€€€€€€€€€€ğ½‘µ¥¹	ÕÑÑ½¸ø((€€€€€€€€€€ñ‘µ¥¹	ÕÑÑ½¸Øµ¥˜ô‰¥¹ÙM•ÍÍ¥½¹%ˆ±¥¬ô‰±½…‘%¹Ù•¹Ñ½Éä¡¥¹ÙM•ÍÍ¥½¹%¤ˆ€é±½…‘¥¹œô‰¥¹Ù1½…‘¥¹œˆø(€€€€€€€€€€€ƒB{BÇB÷BûBËBãFF0(€€€€€€€€€€ğ½‘µ¥¹	ÕÑÑ½¸ø((€€€€€€€€€€ñ‘¥ØØµ¥˜ô‰¥¹Øˆ±…ÍÌô‰µ°µ…ÕÑ¼™±•à¥Ñ•µÌµ•¹Ñ•È…À´ÈÑ•áĞµÍ´Ñ•áĞµÍ±…Ñ”´ØÀÀ‰œµÍ±…Ñ”´ÄÀÀÁà´ÌÁä´ÈÉ½Õ¹‘•µá°ˆø(€€€€€€€€€€€€ñÍÁ…¸ûB‡B×FFBãF<€íì¥¹Ø¹¥õôğ½ÍÁ…¸ø(€€€€€€€€€€€€ñ‘µ¥¹MÑ…ÑÕÍ	…‘”€éÍÑ…ÑÕÌô‰¥¹Ø¹ÍÑ…ÑÕÌˆ€éµ…Àô‰ì‘É…™Ğèì±…‰•°è€ŸBŸB×FB÷BûBËBãBèœ°½±½Èè€…µ‰•Èœô°…ÁÁ±¥•èì±…‰•°è€ŸBFBãBóB×B÷B×B÷Bøœ°½±½Èè€É••¸œôôˆ€¼ø(€€€€€€€€€€€€ñÍÁ…¸ùíìİ¡1…‰•°¡¥¹Ø¹İ…É•¡½ÕÍ”ü¹½‘”¤õôğ½ÍÁ…¸ø(€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€ğ½‘¥Øø(€€€€€€€€ğ½‘µ¥¹…Éø(€€€€€€ğ½‘¥Øø((€€€€€€ñ‘¥ØØµ¥˜ô‰¥¹ÙQ½…ÍĞˆ±…ÍÌô‰É½Õ¹‘•µá°‰½É‘•È‰½É‘•ÈµÉ••¸´ÈÀÀ‰œµÉ••¸´ÔÀÁà´ĞÁä´ÌÑ•áĞµÍ´Ñ•áĞµÉ••¸´ÜÀÀ™±•à¥Ñ•µÌµ•¹Ñ•È…À´Èˆø(€€€€€€€€ñÍÁ…¸ûŠrğ½ÍÁ…¸ø(€€€€€€€íì¥¹ÙQ½…ÍĞõô(€€€€€€ğ½‘¥Øø(€€€€€€ñ‘¥ØØµ¥˜ô‰¥¹ÙÉÉ½Èˆ±…ÍÌô‰É½Õ¹‘•µá°‰½É‘•È‰½É‘•ÈµÉ•´ÈÀÀ‰œµÉ•´ÔÀÁà´ĞÁä´ÌÑ•áĞµÍ´Ñ•áĞµÉ•´ÜÀÀ™±•à¥Ñ•µÌµ•¹Ñ•È…À´Èˆø(€€€€€€€€ñÍÁ…¸ûŠv0ğ½ÍÁ…¸ø(€€€€€€€íì¥¹ÙÉÉ½Èõô(€€€€€€ğ½‘¥Øø((€€€€€€ñ‘¥ØØµ¥˜ô‰¥¹Ù]…É¹¥¹Ì¹±•¹Ñ ˆ±…ÍÌô‰É½Õ¹‘•µá°‰½É‘•È‰½É‘•Èµ…µ‰•È´ÈÀÀ‰œµ…µ‰•È´ÔÀÁà´ĞÁä´ÌÑ•áĞµÍ´Ñ•áĞµ…µ‰•È´ÜÀÀ™±•à¥Ñ•µÌµ•¹Ñ•È…À´Èˆø(€€€€€€€€ñÍÁ…¸ûŠjƒ¾â<ğ½ÍÁ…¸ø(€€€€€€€ƒBWFFF0ƒBÿBûBßBãFBãBà°ƒBÏBÓBÔ€ñˆûB“BÃBëF€™±ĞìƒBƒB×BßB×FBÈğ½ˆøèíì¥¹Ù]…É¹¥¹Ì¹±•¹Ñ õô(€€€€€€ğ½‘¥Øø((€€€€€€ñ‘µ¥¹…É€éÁ…‘‘¥¹œô‰™…±Í”ˆø(€€€€€€€€ñ‘¥ØØµ¥˜ô‰¥¹Ù1½…‘¥¹œˆ±…ÍÌô‰Áà´ÔÁä´ÄÈÑ•áĞµ•¹Ñ•ÈÑ•áĞµÍ±…Ñ”´ÔÀÀˆø(€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰™±•à¥Ñ•µÌµ•¹Ñ•È©ÕÍÑ¥™äµ•¹Ñ•È…À´Ìˆø(€€€€€€€€€€€€ñÍÙœ±…ÍÌô‰…¹¥µ…Ñ”µÍÁ¥¸Ü´Ô ´Ôˆ™¥±°ô‰¹½¹”ˆÙ¥•İ	½àôˆÀ€À€ÈĞ€ÈĞˆø(€€€€€€€€€€€€€€ñ¥É±”±…ÍÌô‰½Á…¥Ñä´ÈÔˆàôˆÄÈˆäôˆÄÈˆÈôˆÄÀˆÍÑÉ½­”ô‰ÕÉÉ•¹Ñ½±½ÈˆÍÑÉ½­”µİ¥‘Ñ ôˆĞˆøğ½¥É±”ø(€€€€€€€€€€€€€€ñÁ…Ñ ±…ÍÌô‰½Á…¥Ñä´ÜÔˆ™¥±°ô‰ÕÉÉ•¹Ñ½±½Èˆô‰4Ğ€ÄÉ„à€à€À€ÀÄà´áXÁÔ¸ÌÜÌ€À€À€Ô¸ÌÜÌ€À€ÄÉ Ñèˆøğ½Á…Ñ ø(€€€€€€€€€€€€ğ½ÍÙœø(€€€€€€€€€€€€ñÍÁ…¸ûB_BÃBÏFFBßBëBÃŠ˜ğ½ÍÁ…¸ø(€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€ğ½‘¥Øø(€€€€€€€€ñ‘¥ØØµ•±Í”µ¥˜ôˆ…¥¹ÙM•ÍÍ¥½¹%ˆ±…ÍÌô‰Áà´ÔÁä´ÄÈÑ•áĞµ•¹Ñ•ÈÑ•áĞµÍ±…Ñ”´ÔÀÀˆø(€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞ´Ñá°µˆ´ÈˆûÂ~N(ğ½‘¥Øø(€€€€€€€€€€ñ‘¥ØûB‡BûBßBÓBÃBäƒFB×FFBãF8ƒBãB÷BËB×B÷FBÃFBãBßBÃFBãBàƒŠPƒFBãFFB×BóBÀƒFBÓB×BïBÃB×FÍ¹…ÁÍ¡½ĞƒBûFFBÃFBëBûBÈğ½‘¥Øø(€€€€€€€€ğ½‘¥Øø(€€€€€€€€ñ‘¥ØØµ•±Í”ø(€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰¡¥‘‘•¸µé‰±½¬½Ù•É™±½Üµàµ…ÕÑ¼ˆø(€€€€€€€€€€€€ñÑ…‰±”±…ÍÌô‰Üµ™Õ±°Ñ•áĞµÍ´ˆø(€€€€€€€€€€€€ñÑ¡•…±…ÍÌô‰‰œµÍ±…Ñ”´ÔÀÑ•áĞµáÌÑ•áĞµÍ±…Ñ”´ØÀÀÕÁÁ•É…Í”ÑÉ…­¥¹œµİ¥‘”ˆø(€€€€€€€€€€€€€€ñÑÈø(€€€€€€€€€€€€€€€€ñÑ ±…ÍÌô‰Ñ•áĞµ±•™ĞÁà´ÔÁä´Ì¸Ô™½¹ĞµÍ•µ¥‰½±ˆûB‹BûBËBÃF ğ½Ñ ø(€€€€€€€€€€€€€€€€ñÑ ±…ÍÌô‰Ñ•áĞµÉ¥¡ĞÁà´ÔÁä´Ì¸Ô™½¹ĞµÍ•µ¥‰½±ˆûB‡BãFFB×BóBÀğ½Ñ ø(€€€€€€€€€€€€€€€€ñÑ ±…ÍÌô‰Ñ•áĞµÉ¥¡ĞÁà´ÔÁä´Ì¸Ô™½¹ĞµÍ•µ¥‰½±ˆûBƒB×BßB×FBÈğ½Ñ ø(€€€€€€€€€€€€€€€€ñÑ ±…ÍÌô‰Ñ•áĞµÉ¥¡ĞÁà´ÔÁä´Ì¸Ô™½¹ĞµÍ•µ¥‰½±ˆûB“BÃBëFğ½Ñ ø(€€€€€€€€€€€€€€€€ñÑ ±…ÍÌô‰Ñ•áĞµÉ¥¡ĞÁà´ÔÁä´Ì¸Ô™½¹ĞµÍ•µ¥‰½±ˆû:Pğ½Ñ ø(€€€€€€€€€€€€€€ğ½ÑÈø(€€€€€€€€€€€€ğ½Ñ¡•…ø(€€€€€€€€€€€€ñÑ‰½‘äø(€€€€€€€€€€€€€€ñÑÈØµ¥˜ô‰¥¹Ù1¥¹•Ì¹±•¹Ñ €ôôô€Àˆø(€€€€€€€€€€€€€€€€ñÑ±…ÍÌô‰Áà´ÔÁä´ÄÈÑ•áĞµ•¹Ñ•ÈÑ•áĞµÍ±…Ñ”´ÔÀÀˆ½±ÍÁ…¸ôˆÔˆø(€€€€€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞ´Ñá°µˆ´ÈˆûÂ~N(ğ½‘¥Øø(€€€€€€€€€€€€€€€€€€ñ‘¥ØûBwB×FƒBÿBûBßBãFBãBäğ½‘¥Øø(€€€€€€€€€€€€€€€€ğ½Ñø(€€€€€€€€€€€€€€ğ½ÑÈø(€€€€€€€€€€€€€€ñÑÈ(€€€€€€€€€€€€€€€Øµ™½Èô‰°¥¸¥¹Ù1¥¹•Ìˆ(€€€€€€€€€€€€€€€€é­•äô‰°¹¥ˆ(€€€€€€€€€€€€€€€±…ÍÌô‰‰½É‘•ÈµĞ‰½É‘•ÈµÍ±…Ñ”´ÄÀÀ¡½Ù•Èé‰œµÍ±…Ñ”´ÔÀ¼ÜÀÑÉ…¹Í¥Ñ¥½¸µ½±½ÉÌˆ(€€€€€€€€€€€€€€€€é±…ÍÌô‰°¹İ…É¹¥¹…Ñ1•ÍÍQ¡…¹I•Í•ÉÙ•€ü€‰œµ…µ‰•È´ÔÀ¼ÔÀœ€è€œœˆ(€€€€€€€€€€€€€€ø(€€€€€€€€€€€€€€€€ñÑ±…ÍÌô‰Áà´ÔÁä´Ğˆø(€€€€€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰™½¹ĞµÍ•µ¥‰½±Ñ•áĞµÍ±…Ñ”´äÀÀˆùíì°¹ÁÉ½‘ÕĞü¹¹…µ”ñğ€ ÁÉ½‘ÕĞŒœ€¬°¹ÁÉ½‘ÕÑ%¤õôğ½‘¥Øø(€€€€€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞµáÌÑ•áĞµÍ±…Ñ”´ÔÀÀˆù%èíì°¹ÁÉ½‘ÕÑ%õôƒ
ÜM-Tèíì°¹ÁÉ½‘ÕĞü¹Í­Ôõôğ½‘¥Øø(€€€€€€€€€€€€€€€€ğ½Ñø(€€€€€€€€€€€€€€€€ñÑ±…ÍÌô‰Áà´ÔÁä´ĞÑ•áĞµÉ¥¡Ğ™½¹Ğµµ•‘¥Õ´Ñ•áĞµÍ±…Ñ”´ÜÀÀˆùíì°¹ÍåÍÑ•µEÑäõôğ½Ñø(€€€€€€€€€€€€€€€€ñÑ±…ÍÌô‰Áà´ÔÁä´ĞÑ•áĞµÉ¥¡ĞÑ•áĞµ…µ‰•È´ØÀÀ™½¹Ğµµ•‘¥Õ´ˆùíì°¹É•Í•ÉÙ•õôğ½Ñø(€€€€€€€€€€€€€€€€ñÑ±…ÍÌô‰Áà´ÔÁä´ĞÑ•áĞµÉ¥¡Ğˆø(€€€€€€€€€€€€€€€€€€ñ¥¹ÁÕĞ(€€€€€€€€€€€€€€€€€€€Øµµ½‘•°¹¹Õµ‰•Èô‰°¹™…ÑEÑäˆ(€€€€€€€€€€€€€€€€€€€ÑåÁ”ô‰¹Õµ‰•Èˆ(€€€€€€€€€€€€€€€€€€€µ¥¸ôˆÀˆ(€€€€€€€€€€€€€€€€€€€±…ÍÌô‰‰½É‘•È‰½É‘•ÈµÍ±…Ñ”´ÈÀÀÉ½Õ¹‘•µ±œÁà´ÌÁä´ÈÜ´ÈĞÑ•áĞµÉ¥¡ĞÍ¡…‘½ÜµÍ´™½ÕÌéÉ¥¹œ´È™½ÕÌéÉ¥¹œµÍ±…Ñ”´ÈÀÀ™½ÕÌé‰½É‘•ÈµÍ±…Ñ”´ĞÀÀÑÉ…¹Í¥Ñ¥½¸µ…±°ˆ(€€€€€€€€€€€€€€€€€€€€é‘¥Í…‰±•ô‰¥¹Øü¹ÍÑ…ÑÕÌ€„ôô€‘É…™Ğœˆ(€€€€€€€€€€€€€€€€€€¼ø(€€€€€€€€€€€€€€€€ğ½Ñø(€€€€€€€€€€€€€€€€ñÑ±…ÍÌô‰Áà´ÔÁä´ĞÑ•áĞµÉ¥¡Ğ™½¹Ğµ‰½±ˆ€é±…ÍÌô‰9Õµ‰•È¡°¹‘•±Ñ„¤€ğ€À€ü€Ñ•áĞµÉ•´ØÀÀœ€è€Ñ•áĞµ•µ•É…±´ØÀÀœˆø(€€€€€€€€€€€€€€€€€íì°¹™…ÑEÑä€ôô¹Õ±°€ü€ŸŠPœ€è°¹‘•±Ñ„õô(€€€€€€€€€€€€€€€€ğ½Ñø(€€€€€€€€€€€€€€ğ½ÑÈø(€€€€€€€€€€€€ğ½Ñ‰½‘äø(€€€€€€€€€€€€ğ½Ñ…‰±”ø(€€€€€€€€€€ğ½‘¥Øø((€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰µé¡¥‘‘•¸‘¥Ù¥‘”µä‘¥Ù¥‘”µÍ±…Ñ”´ÄÀÀˆø(€€€€€€€€€€€€ñ‘¥ØØµ¥˜ô‰¥¹Ù1¥¹•Ì¹±•¹Ñ €ôôô€Àˆ±…ÍÌô‰Áà´ÔÁä´ÄÈÑ•áĞµ•¹Ñ•ÈÑ•áĞµÍ±…Ñ”´ÔÀÀˆø(€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞ´Ñá°µˆ´ÈˆûÂ~N(ğ½‘¥Øø(€€€€€€€€€€€€€€ñ‘¥ØûBwB×FƒBÿBûBßBãFBãBäğ½‘¥Øø(€€€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€€€ñ‘¥Ø(€€€€€€€€€€€€€Øµ™½Èô‰°¥¸¥¹Ù1¥¹•Ìˆ(€€€€€€€€€€€€€€é­•äô‰°¹¥ˆ(€€€€€€€€€€€€€±…ÍÌô‰À´ĞÍÁ…”µä´Èˆ(€€€€€€€€€€€€€€é±…ÍÌô‰°¹İ…É¹¥¹…Ñ1•ÍÍQ¡…¹I•Í•ÉÙ•€ü€‰œµ…µ‰•È´ÔÀ¼ÔÀœ€è€œœˆ(€€€€€€€€€€€€ø(€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰™½¹ĞµÍ•µ¥‰½±Ñ•áĞµÍ±…Ñ”´äÀÀˆùíì°¹ÁÉ½‘ÕĞü¹¹…µ”ñğ€ ÁÉ½‘ÕĞŒœ€¬°¹ÁÉ½‘ÕÑ%¤õôğ½‘¥Øø(€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞµáÌÑ•áĞµÍ±…Ñ”´ÔÀÀˆù%èíì°¹ÁÉ½‘ÕÑ%õôƒ
ÜM-Tèíì°¹ÁÉ½‘ÕĞü¹Í­Ôñğ€ŸŠPœõôğ½‘¥Øø(€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰É¥É¥µ½±Ì´Ì…À´ÈÑ•áĞµÍ´ˆø(€€€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰É½Õ¹‘•µá°‰½É‘•È‰½É‘•ÈµÍ±…Ñ”´ÈÀÀ‰œµÍ±…Ñ”´ÔÀÁà´ÈÁä´ÈÑ•áĞµ•¹Ñ•Èˆø(€€€€€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞµlÄÅÁátÕÁÁ•É…Í”ÑÉ…­¥¹œµİ¥‘”Ñ•áĞµÍ±…Ñ”´ÔÀÀˆûB‡BãFFB×BóBÀğ½‘¥Øø(€€€€€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰™½¹ĞµÍ•µ¥‰½±Ñ•áĞµÍ±…Ñ”´äÀÀˆùíì°¹ÍåÍÑ•µEÑäõôğ½‘¥Øø(€€€€€€€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰É½Õ¹‘•µá°‰½É‘•È‰½É‘•Èµ…µ‰•È´ÈÀÀ‰œµ…µ‰•È´ÔÀ¼ÔÀÁà´ÈÁä´ÈÑ•áĞµ•¹Ñ•Èˆø(€€€€€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞµlÄÅÁátÕÁÁ•É…Í”ÑÉ…­¥¹œµİ¥‘”Ñ•áĞµ…µ‰•È´ÜÀÀˆûBƒB×BßB×FBÈğ½‘¥Øø(€€€€€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰™½¹ĞµÍ•µ¥‰½±Ñ•áĞµ…µ‰•È´ÜÀÀˆùíì°¹É•Í•ÉÙ•õôğ½‘¥Øø(€€€€€€€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰É½Õ¹‘•µá°‰½É‘•È‰½É‘•ÈµÍ±…Ñ”´ÈÀÀ‰œµÍ±…Ñ”´ÔÀÁà´ÈÁä´ÈÑ•áĞµ•¹Ñ•Èˆø(€€€€€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞµlÄÅÁátÕÁÁ•É…Í”ÑÉ…­¥¹œµİ¥‘”Ñ•áĞµÍ±…Ñ”´ÔÀÀˆû:Pğ½‘¥Øø(€€€€€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰™½¹Ğµ‰½±ˆ€é±…ÍÌô‰9Õµ‰•È¡°¹‘•±Ñ„¤€ğ€À€ü€Ñ•áĞµÉ•´ØÀÀœ€è€Ñ•áĞµ•µ•É…±´ØÀÀœˆø(€€€€€€€€€€€€€€€€€€€íì°¹™…ÑEÑä€ôô¹Õ±°€ü€ŸŠPœ€è°¹‘•±Ñ„õô(€€€€€€€€€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€€€€€ñ‘¥Øø(€€€€€€€€€€€€€€€€ñ±…‰•°±…ÍÌô‰‰±½¬Ñ•áĞµlÄÅÁátÕÁÁ•É…Í”ÑÉ…­¥¹œµİ¥‘”Ñ•áĞµÍ±…Ñ”´ÔÀÀµˆ´ÄˆûB“BÃBëFğ½±…‰•°ø(€€€€€€€€€€€€€€€€ñ¥¹ÁÕĞ(€€€€€€€€€€€€€€€€€Øµµ½‘•°¹¹Õµ‰•Èô‰°¹™…ÑEÑäˆ(€€€€€€€€€€€€€€€€€ÑåÁ”ô‰¹Õµ‰•Èˆ(€€€€€€€€€€€€€€€€€µ¥¸ôˆÀˆ(€€€€€€€€€€€€€€€€€±…ÍÌô‰‰½É‘•È‰½É‘•ÈµÍ±…Ñ”´ÈÀÀÉ½Õ¹‘•µ±œÁà´ÌÁä´ÈÜµ™Õ±°Ñ•áĞµÉ¥¡ĞÍ¡…‘½ÜµÍ´™½ÕÌéÉ¥¹œ´È™½ÕÌéÉ¥¹œµÍ±…Ñ”´ÈÀÀ™½ÕÌé‰½É‘•ÈµÍ±…Ñ”´ĞÀÀÑÉ…¹Í¥Ñ¥½¸µ…±°ˆ(€€€€€€€€€€€€€€€€€€é‘¥Í…‰±•ô‰¥¹Øü¹ÍÑ…ÑÕÌ€„ôô€‘É…™Ğœˆ(€€€€€€€€€€€€€€€€¼ø(€€€€€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€ğ½‘¥Øø(€€€€€€ğ½‘µ¥¹…Éø((€€€€€€ñ‘¥ØØµ¥˜ô‰¥¹ÙM•ÍÍ¥½¹%ˆ±…ÍÌô‰™±•à¥Ñ•µÌµ•¹Ñ•È…À´Ìˆø(€€€€€€€€ñ‘µ¥¹	ÕÑÑ½¸±¥¬ô‰Í…Ù•%¹Ù•¹Ñ½Éå…ÑÌˆ€é±½…‘¥¹œô‰¥¹ÙM…Ù•1½…‘¥¹œˆ€é‘¥Í…‰±•ô‰¥¹Øü¹ÍÑ…ÑÕÌ€„ôô€‘É…™Ğœˆø(€€€€€€€€€ƒÂ~JøƒB‡BûFFBÃB÷BãFF0ƒFBÃBëF(€€€€€€€€ğ½‘µ¥¹	ÕÑÑ½¸ø((€€€€€€€€ñ‘µ¥¹	ÕÑÑ½¸€(€€€€€€€€€Ù…É¥…¹Ğô‰ÁÉ¥µ…Éäˆ(€€€€€€€€€±¥¬ô‰…ÁÁ±å%¹Ù•¹Ñ½Éäˆ€(€€€€€€€€€€é±½…‘¥¹œô‰¥¹ÙÁÁ±å1½…‘¥¹œˆ€(€€€€€€€€€€é‘¥Í…‰±•ô‰¥¹Øü¹ÍÑ…ÑÕÌ€„ôô€‘É…™Ğœˆ(€€€€€€€€ø(€€€€€€€€€ƒŠrƒBFBãBóB×B÷BãFF0ƒFBÃFFBûBÛBÓB×B÷BãF<(€€€€€€€€ğ½‘µ¥¹	ÕÑÑ½¸ø((€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞµáÌÑ•áĞµÍ±…Ñ”´ÔÀÀˆø(€€€€€€€€€ƒBsBÃFFB×F èƒFBûBßBÓBÃFF0ƒŠHƒFBËB×FBãFF0ƒFBÃBëFƒŠHƒBÿFBãBóB×B÷BãFF0¸ƒBSBËBãBÛB×B÷BãF<ƒBÿBãF#FFFF<ƒBëBÃBè€ñˆù¥¹Ù•¹Ñ½Éå}…‘©ÕÍĞğ½ˆø¸(€€€€€€€€ğ½‘¥Øø(€€€€€€ğ½‘¥Øø(€€€€ğ½Ñ•µÁ±…Ñ”ø(€€ğ½Í•Ñ¥½¸ø(ğ½Ñ•µÁ±…Ñ”ø