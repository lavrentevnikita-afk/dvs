<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { useToast } from '~/composables/useToast'
import { resolveMediaUrl } from '~/utils/media-url'

definePageMeta({ layout: 'admin', middleware: ['admin'] })

const auth = useAuthStore()
auth.initFromStorage()

const config = useRuntimeConfig()
const apiBaseUrl = process.server ? (config as any).apiBaseUrl : (config.public as any).apiBaseUrl

const tab = ref<'categories' | 'products' | 'cities'>('products')

const loading = ref(false)
const error = ref<string | null>(null)

const { push: toast } = useToast()

const categories = ref<any[]>([])
const products = ref<any[]>([])
const productImages = ref<any[]>([])
const warehouses = ref<Array<{ code: string; name: string; regionCode?: string }>>([])
const cities = ref<Array<{ code: string; name: string; regionCode?: string }>>([])

const cityForm = ref<{ code: string; regionCode: string; name: string }>({ code: '', regionCode: '', name: '' })

const q = ref('')
const categoryId = ref<number | ''>('')
const issueFilter = ref<string>('')
const cityFilter = ref<string>('')
const kindFilter = ref<string>('')
const showArchived = ref(false)

// forms
const catForm = ref<{ id?: number; slug: string; name: string; description?: string; imageUrl?: string; parentId?: number | null; sortOrder?: number; isActive?: boolean }>(
  { slug: '', name: '', description: '', imageUrl: '', parentId: null, sortOrder: 0, isActive: true },
)

const roots = computed(() => categories.value.filter((c) => !c.parent))

const categoryOptions = computed(() => {
  // For products: prefer subcategories, but keep root categories available for legacy data.
  const byParent: Record<string, any[]> = {}
  for (const c of categories.value) {
    const pid = c.parent?.id ? String(c.parent.id) : 'root'
    byParent[pid] = byParent[pid] || []
    byParent[pid].push(c)
  }
  const out: Array<{ id: number; name: string; level: 0 | 1; isRoot: boolean }> = []
  const rootsSorted = [...(byParent['root'] || [])].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || String(a.name).localeCompare(String(b.name)))
  for (const r of rootsSorted) {
    out.push({ id: r.id, name: r.name, level: 0, isRoot: true })
    const kids = [...(byParent[String(r.id)] || [])].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || String(a.name).localeCompare(String(b.name)))
    for (const k of kids) {
      out.push({ id: k.id, name: k.name, level: 1, isRoot: false })
    }
  }
  return out
})

const categoryById = computed<Record<number, any>>(() => {
  const map: any = {}
  for (const c of categories.value) map[c.id] = c
  return map
})

const productForm = ref<any>({
  id: undefined,
  slug: '',
  name: '',
  article: '',
  price: '0.00',
  weight: '',
  categoryId: '',
  city: '',
  isAvailable: true,
  isActive: true,
  kind: 'finished',
  description: '',
})

const showProductModal = ref(false)
const showCloneModal = ref(false)
const cloneSourceProduct = ref<any>(null)

const cloneFields = ref<Record<string, boolean>>({
  name: true,
  price: true,
  weight: true,
  city: true,
  categoryId: true,
  isAvailable: true,
  kind: true,
  description: true,
  specs: true,
})
const cloneIncludeImages = ref(true)
const createMoreInModal = ref(false)

// modal tabs
const productModalTab = ref<'edit' | 'history'>('edit')

// preview modal (client template)
const showPreviewModal = ref(false)

// history
const historyLoading = ref(false)
const historyError = ref<string | null>(null)
const productHistory = ref<any[]>([])

// BOM (production recipe)
const bomLoading = ref(false)
const bomError = ref<string | null>(null)
const bomItems = ref<Array<{ componentProductId: number; qty: number }>>([])
const blanksLoading = ref(false)
const blanksQ = ref('')
const blankProducts = ref<any[]>([])

// ----------------------
// Inline editing in products table
// ----------------------
type EditableField = 'price' | 'categoryId' | 'isActive' | 'isAvailable'

const editingCell = ref<{ id: number; field: EditableField } | null>(null)
const editingValue = ref<any>('')
const editingOriginal = ref<any>(null)
const editingSaving = ref(false)
const ignoreNextBlur = ref(false)
const changedCells = ref<Record<string, boolean>>({})

function recomputeIssues(p: any) {
  const issues: string[] = []
  const priceNum = Number(p?.price)
  if (!p?.price || Number.isNaN(priceNum) || priceNum <= 0) issues.push('no_price')
  if (!p?.images || !Array.isArray(p.images) || p.images.length === 0) issues.push('no_image')
  if (!p?.category || !p?.category?.id) issues.push('no_category')
  p.issues = issues
}

function cellKey(id: number, field: EditableField) {
  return `${id}:${field}`
}

function markChanged(id: number, field: EditableField) {
  const key = cellKey(id, field)
  changedCells.value[key] = true
  if (process.client) {
    window.setTimeout(() => {
      const next = { ...changedCells.value }
      delete next[key]
      changedCells.value = next
    }, 900)
  }
}

function startEdit(p: any, field: EditableField) {
  if (!p?.id) return
  if (editingSaving.value) return

  editingCell.value = { id: p.id, field }

  if (field === 'price') {
    editingOriginal.value = String(p.price ?? '')
    editingValue.value = String(p.price ?? '')
  } else if (field === 'categoryId') {
    editingOriginal.value = p.category?.id ?? ''
    editingValue.value = p.category?.id ?? ''
  } else if (field === 'isActive') {
    editingOriginal.value = p.isActive !== false
    editingValue.value = p.isActive !== false
  } else if (field === 'isAvailable') {
    editingOriginal.value = !!p.isAvailable
    editingValue.value = !!p.isAvailable
  }
}

function cancelEdit() {
  editingCell.value = null
  editingValue.value = ''
  editingOriginal.value = null
}

function productById(id: number) {
  return products.value.find((x: any) => x.id === id)
}

async function patchProductInline(id: number, field: EditableField, value: any) {
  if (!auth.accessToken) return
  const p = productById(id)
  if (!p) return

  const original = editingOriginal.value
  const hasChanged = String(value) !== String(original)
  if (!hasChanged) {
    cancelEdit()
    return
  }

  const payload: any = {}
  if (field === 'price') payload.price = String(value).trim()
  if (field === 'categoryId') payload.categoryId = Number(value)
  if (field === 'isActive') payload.isActive = value === true
  if (field === 'isAvailable') payload.isAvailable = value === true

  editingSaving.value = true
  try {
    await $fetch<any>(`/api/admin/catalog/products/${id}`, {
      baseURL: apiBaseUrl,
      method: 'PATCH',
      headers: authHeaders(),
      body: payload,
    })

    // optimistic local update (keep list context)
    if (field === 'price') p.price = payload.price
    if (field === 'categoryId') {
      const c = categoryById.value?.[payload.categoryId]
      p.category = c ? { id: c.id, name: c.name, slug: c.slug } : null
    }
    if (field === 'isActive') p.isActive = payload.isActive
    if (field === 'isAvailable') p.isAvailable = payload.isAvailable

    recomputeIssues(p)

    markChanged(id, field)
    toast({ type: 'success', message: 'Ğ¡Ğ¾Ñ…Ñ€Ğ°Ğ½ĞµĞ½Ğ¾' })
    cancelEdit()
  } catch (e: any) {
    // rollback UI to original and show toast
    toast({ type: 'error', message: e?.data?.message || 'ĞĞµ ÑƒĞ´Ğ°Ğ»Ğ¾ÑÑŒ ÑĞ¾Ñ…Ñ€Ğ°Ğ½Ğ¸Ñ‚ÑŒ' })
    // ensure the cell shows original value when exiting edit mode
    if (field === 'price') p.price = String(original ?? p.price)
    if (field === 'categoryId') {
      const c = categoryById.value?.[Number(original)]
      p.category = c ? { id: c.id, name: c.name, slug: c.slug } : p.category
    }
    if (field === 'isActive') p.isActive = original === true
    if (field === 'isAvailable') p.isAvailable = original === true
    recomputeIssues(p)
    cancelEdit()
  } finally {
    editingSaving.value = false
  }
}

function saveEditClick() {
  if (!editingCell.value) return
  ignoreNextBlur.value = true
  patchProductInline(editingCell.value.id, editingCell.value.field, editingValue.value)
  if (process.client) window.setTimeout(() => (ignoreNextBlur.value = false), 50)
}

function cancelEditClick() {
  ignoreNextBlur.value = true
  cancelEdit()
  if (process.client) window.setTimeout(() => (ignoreNextBlur.value = false), 50)
}

function onEditBlur() {
  if (ignoreNextBlur.value) return
  if (!editingCell.value) return
  patchProductInline(editingCell.value.id, editingCell.value.field, editingValue.value)
}

function onEditKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter') {
    e.preventDefault()
    saveEditClick()
  }
  if (e.key === 'Escape') {
    e.preventDefault()
    cancelEditClick()
  }
}

// ----------------------
// Product specs schema (stored in Product.specs JSON)
// Ğ—Ğ°Ğ¿Ğ¾Ğ»Ğ½ÑĞµĞ¼ Ğ¼Ğ°ĞºÑĞ¸Ğ¼Ğ°Ğ»ÑŒĞ½Ğ¾ Ğ¿Ñ€Ğ¸Ğ±Ğ»Ğ¸Ğ¶ĞµĞ½Ğ½Ğ¾ Ğº Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€Ñƒ ÑĞ¾ ÑĞºÑ€Ğ¸Ğ½Ğ¾Ğ².
// ----------------------
type SpecField = {
  key: string
  label: string
  group: string
  placeholder?: string
  type?: 'text' | 'select'
  options?: string[]
}

const SPEC_FIELDS: SpecField[] = [
  // ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸
  { group: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', key: 'ĞĞ°Ğ±Ğ¾Ñ€', label: 'ĞĞ°Ğ±Ğ¾Ñ€', type: 'select', options: ['Ğ”Ğ°', 'ĞĞµÑ‚'] },
  { group: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', key: 'Ğ¦Ğ²ĞµÑ‚', label: 'Ğ¦Ğ²ĞµÑ‚', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: Ğ¡ĞµÑ€Ñ‹Ğ¹' },
  { group: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', key: 'ĞĞ°Ğ·Ğ²Ğ°Ğ½Ğ¸Ğµ Ğ±Ğ»Ğ¾ĞºĞ° Ñ†Ğ²ĞµÑ‚Ğ°', label: 'ĞĞ°Ğ·Ğ²Ğ°Ğ½Ğ¸Ğµ Ğ±Ğ»Ğ¾ĞºĞ° Ñ†Ğ²ĞµÑ‚Ğ°', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: Ğ¦Ğ²ĞµÑ‚ ĞºĞ¾Ñ€Ğ¿ÑƒÑĞ°' },
  { group: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', key: 'ĞĞ±ÑŠÑ‘Ğ¼, Ğ»', label: 'ĞĞ±ÑŠÑ‘Ğ¼, Ğ»', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: 0.43' },
  { group: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', key: 'ĞĞ±ÑŠÑ‘Ğ¼, Ğ¼Ğ»', label: 'ĞĞ±ÑŠÑ‘Ğ¼, Ğ¼Ğ»', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: 430' },
  { group: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', key: 'Ğ’Ğ¸Ğ´ ÑƒĞ¿Ğ°ĞºĞ¾Ğ²ĞºĞ¸', label: 'Ğ’Ğ¸Ğ´ ÑƒĞ¿Ğ°ĞºĞ¾Ğ²ĞºĞ¸', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: ĞŸĞ°ĞºĞµÑ‚' },
  { group: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', key: 'Ğ Ğ¸ÑÑƒĞ½Ğ¾Ğº', label: 'Ğ Ğ¸ÑÑƒĞ½Ğ¾Ğº', type: 'select', options: ['Ğ”Ğ°', 'ĞĞµÑ‚'] },
  { group: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', key: 'ĞšÑ€Ñ‹ÑˆĞºĞ°', label: 'ĞšÑ€Ñ‹ÑˆĞºĞ°', type: 'select', options: ['Ğ”Ğ°', 'ĞĞµÑ‚'] },
  { group: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', key: 'ĞœĞ°Ñ‚ĞµÑ€Ğ¸Ğ°Ğ» ĞºÑ€Ñ‹ÑˆĞºĞ¸', label: 'ĞœĞ°Ñ‚ĞµÑ€Ğ¸Ğ°Ğ» ĞºÑ€Ñ‹ÑˆĞºĞ¸', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: Ğ–ĞµÑÑ‚ÑŒ / Ğ”ĞµÑ€ĞµĞ²Ğ¾' },
  { group: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', key: 'ĞœĞ°Ñ‚ĞµÑ€Ğ¸Ğ°Ğ»', label: 'ĞœĞ°Ñ‚ĞµÑ€Ğ¸Ğ°Ğ»', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: Ğ–ĞµÑÑ‚ÑŒ' },
  { group: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', key: 'Ğ“ĞµÑ€Ğ¼ĞµÑ‚Ğ¸Ñ‡Ğ½Ğ°Ñ ĞºÑ€Ñ‹ÑˆĞºĞ°', label: 'Ğ“ĞµÑ€Ğ¼ĞµÑ‚Ğ¸Ñ‡Ğ½Ğ°Ñ ĞºÑ€Ñ‹ÑˆĞºĞ°', type: 'select', options: ['Ğ”Ğ°', 'ĞĞµÑ‚'] },
  { group: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', key: 'Ğ”Ğ»Ñ Ğ´ĞµÑ‚ĞµĞ¹ Ğ´Ğ¾ 3 Ğ»ĞµÑ‚', label: 'Ğ”Ğ»Ñ Ğ´ĞµÑ‚ĞµĞ¹ Ğ´Ğ¾ 3 Ğ»ĞµÑ‚', type: 'select', options: ['Ğ”Ğ°', 'ĞĞµÑ‚'] },
  { group: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', key: 'ĞœĞ¾Ğ¶Ğ½Ğ¾ Ğ¼Ñ‹Ñ‚ÑŒ Ğ² Ğ¿Ğ¾ÑÑƒĞ´Ğ¾Ğ¼Ğ¾ĞµÑ‡Ğ½Ğ¾Ğ¹ Ğ¼Ğ°ÑˆĞ¸Ğ½Ğµ', label: 'ĞœĞ¾Ğ¶Ğ½Ğ¾ Ğ¼Ñ‹Ñ‚ÑŒ Ğ² Ğ¿Ğ¾ÑÑƒĞ´Ğ¾Ğ¼Ğ¾ĞµÑ‡Ğ½Ğ¾Ğ¹ Ğ¼Ğ°ÑˆĞ¸Ğ½Ğµ', type: 'select', options: ['Ğ”Ğ°', 'ĞĞµÑ‚'] },
  { group: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', key: 'ĞœĞ¾Ğ¶Ğ½Ğ¾ Ğ¸ÑĞ¿Ğ¾Ğ»ÑŒĞ·Ğ¾Ğ²Ğ°Ñ‚ÑŒ Ğ² Ğ¡Ğ’Ğ§-Ğ¿ĞµÑ‡Ğ¸', label: 'ĞœĞ¾Ğ¶Ğ½Ğ¾ Ğ¸ÑĞ¿Ğ¾Ğ»ÑŒĞ·Ğ¾Ğ²Ğ°Ñ‚ÑŒ Ğ² Ğ¡Ğ’Ğ§-Ğ¿ĞµÑ‡Ğ¸', type: 'select', options: ['Ğ”Ğ°', 'ĞĞµÑ‚'] },
  { group: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', key: 'Ğ¢ĞµĞºÑÑ‚ÑƒÑ€Ğ°', label: 'Ğ¢ĞµĞºÑÑ‚ÑƒÑ€Ğ°', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: Ğ¡ Ñ€ĞµĞ»ÑŒĞµÑ„Ğ¾Ğ¼' },
  { group: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', key: 'ĞĞ°Ğ·Ğ½Ğ°Ñ‡ĞµĞ½Ğ¸Ğµ', label: 'ĞĞ°Ğ·Ğ½Ğ°Ñ‡ĞµĞ½Ğ¸Ğµ', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: Ğ”Ğ»Ñ ÑÑ‹Ğ¿ÑƒÑ‡Ğ¸Ñ…' },
  { group: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', key: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸ Ñ‚Ğ¾Ğ²Ğ°Ñ€Ğ°', label: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: Ğ‘ĞµĞ· Ğ¾ÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚ĞµĞ¹' },

  // Ğ“Ğ°Ğ±Ğ°Ñ€Ğ¸Ñ‚Ñ‹ Ğ¸ Ğ²ĞµÑ
  { group: 'Ğ“Ğ°Ğ±Ğ°Ñ€Ğ¸Ñ‚Ñ‹ Ğ¸ Ğ²ĞµÑ', key: 'Ğ Ğ°Ğ·Ğ¼ĞµÑ€ (Ğ” Ã— Ğ¨ Ã— Ğ’, ÑĞ¼)', label: 'Ğ Ğ°Ğ·Ğ¼ĞµÑ€ (Ğ” Ã— Ğ¨ Ã— Ğ’, ÑĞ¼)', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: 11,5 Ã— 11,5 Ã— 7,3' },
  { group: 'Ğ“Ğ°Ğ±Ğ°Ñ€Ğ¸Ñ‚Ñ‹ Ğ¸ Ğ²ĞµÑ', key: 'Ğ’ĞµÑ Ğ±Ñ€ÑƒÑ‚Ñ‚Ğ¾, Ğ³', label: 'Ğ’ĞµÑ Ğ±Ñ€ÑƒÑ‚Ñ‚Ğ¾, Ğ³', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: 75' },

  // Ğ£Ğ¿Ğ°ĞºĞ¾Ğ²ĞºĞ° Ğ¸ Ñ„Ğ°ÑĞ¾Ğ²ĞºĞ°
  { group: 'Ğ£Ğ¿Ğ°ĞºĞ¾Ğ²ĞºĞ° Ğ¸ Ñ„Ğ°ÑĞ¾Ğ²ĞºĞ°', key: 'Ğ’ Ğ±Ğ¾ĞºÑĞµ', label: 'Ğ’ Ğ±Ğ¾ĞºÑĞµ', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: 96 ÑˆÑ‚' },
  { group: 'Ğ£Ğ¿Ğ°ĞºĞ¾Ğ²ĞºĞ° Ğ¸ Ñ„Ğ°ÑĞ¾Ğ²ĞºĞ°', key: 'Ğ¤Ğ°ÑĞ¾Ğ²ĞºĞ°', label: 'Ğ¤Ğ°ÑĞ¾Ğ²ĞºĞ°', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: Ğ¿Ğ¾ 1 ÑˆÑ‚.' },
  { group: 'Ğ£Ğ¿Ğ°ĞºĞ¾Ğ²ĞºĞ° Ğ¸ Ñ„Ğ°ÑĞ¾Ğ²ĞºĞ°', key: 'Ğ˜Ğ½Ğ´Ğ¸Ğ²Ğ¸Ğ´ÑƒĞ°Ğ»ÑŒĞ½Ğ°Ñ ÑƒĞ¿Ğ°ĞºĞ¾Ğ²ĞºĞ°', label: 'Ğ˜Ğ½Ğ´Ğ¸Ğ²Ğ¸Ğ´ÑƒĞ°Ğ»ÑŒĞ½Ğ°Ñ ÑƒĞ¿Ğ°ĞºĞ¾Ğ²ĞºĞ°', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: ĞŸĞ°ĞºĞµÑ‚' },
  { group: 'Ğ£Ğ¿Ğ°ĞºĞ¾Ğ²ĞºĞ° Ğ¸ Ñ„Ğ°ÑĞ¾Ğ²ĞºĞ°', key: 'Ğ Ğ°Ğ·Ğ¼ĞµÑ€ ÑƒĞ¿Ğ°ĞºĞ¾Ğ²ĞºĞ¸ (Ğ” Ã— Ğ¨ Ã— Ğ’, ÑĞ¼)', label: 'Ğ Ğ°Ğ·Ğ¼ĞµÑ€ ÑƒĞ¿Ğ°ĞºĞ¾Ğ²ĞºĞ¸ (Ğ” Ã— Ğ¨ Ã— Ğ’, ÑĞ¼)', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: 11,5 Ã— 7,3 Ã— 7,3' },

  // ĞĞ±Ñ‰Ğ¸Ğµ
  { group: 'ĞĞ±Ñ‰Ğ¸Ğµ', key: 'Ğ¡ĞµÑ€Ñ‚Ğ¸Ñ„Ğ¸ĞºĞ°Ñ‚', label: 'Ğ¡ĞµÑ€Ñ‚Ğ¸Ñ„Ğ¸ĞºĞ°Ñ‚', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: ĞĞµ Ğ¿Ğ¾Ğ´Ğ»ĞµĞ¶Ğ¸Ñ‚ ÑĞµÑ€Ñ‚Ğ¸Ñ„Ğ¸ĞºĞ°Ñ†Ğ¸Ğ¸' },
  { group: 'ĞĞ±Ñ‰Ğ¸Ğµ', key: 'Ğ¡Ñ‚Ñ€Ğ°Ğ½Ğ° Ğ¿Ñ€Ğ¾Ğ¸Ğ·Ğ²Ğ¾Ğ´Ğ¸Ñ‚ĞµĞ»ÑŒ', label: 'Ğ¡Ñ‚Ñ€Ğ°Ğ½Ğ° Ğ¿Ñ€Ğ¾Ğ¸Ğ·Ğ²Ğ¾Ğ´Ğ¸Ñ‚ĞµĞ»ÑŒ', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: ĞšĞ¸Ñ‚Ğ°Ğ¹' },
  { group: 'ĞĞ±Ñ‰Ğ¸Ğµ', key: 'Ğ¡Ğ¾ÑÑ‚Ğ°Ğ²', label: 'Ğ¡Ğ¾ÑÑ‚Ğ°Ğ²', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: Ğ–ĞµÑÑ‚ÑŒ' },
  { group: 'ĞĞ±Ñ‰Ğ¸Ğµ', key: 'Ğ¡ĞµÑ€Ğ¸Ñ', label: 'Ğ¡ĞµÑ€Ğ¸Ñ', placeholder: 'Ğ½Ğ°Ğ¿Ñ€Ğ¸Ğ¼ĞµÑ€: ĞŸĞ¾ÑÑƒĞ´Ğ° Ğ¸Ğ· Ğ¶ĞµÑÑ‚Ğ¸ "Ğ Ğ¾Ğ¼Ğ±"' },
]

const specForm = ref<Record<string, string>>({})

function resetSpecForm() {
  const next: Record<string, string> = {}
  for (const f of SPEC_FIELDS) next[f.key] = ''
  specForm.value = next
}

const fileUploading = ref<Record<number, boolean>>({})

async function uploadCategoryImage(e: Event) {
  if (!auth.accessToken) return
  const input = e.target as HTMLInputElement
  const file = input?.files?.[0]
  if (!file) return
  error.value = null
  try {
    const fd = new FormData()
    fd.append('file', file)
    const res = await $fetch<any>('/api/admin/media/upload', {
      baseURL: apiBaseUrl,
      method: 'POST',
      headers: authHeaders(),
      query: { folder: 'categories' },
      body: fd,
    })
    if (res?.url) catForm.value.imageUrl = String(res.url)
  } catch (e: any) {
    error.value = e?.data?.message || 'ĞĞµ ÑƒĞ´Ğ°Ğ»Ğ¾ÑÑŒ Ğ·Ğ°Ğ³Ñ€ÑƒĞ·Ğ¸Ñ‚ÑŒ ĞºĞ°Ñ€Ñ‚Ğ¸Ğ½ĞºÑƒ ĞºĞ°Ñ‚ĞµĞ³Ğ¾Ñ€Ğ¸Ğ¸'
  } finally {
    // allow re-upload same file
    if (input) input.value = ''
  }
}

// Ğ°Ğ²Ñ‚Ğ¾Ğ³ĞµĞ½ĞµÑ€Ğ°Ñ†Ğ¸Ñ Ğ°Ñ€Ñ‚Ğ¸ĞºÑƒĞ»Ğ° (preview next-article)
const lastAutoArticle = ref<string>('')
const lastAutoKind = ref<'blank' | 'finished' | ''>('')

function articleRegionByCity(city?: string | null) {
  const code = String(city || '').trim().toUpperCase()
  if (!code) return '00'
  const cityRow = cities.value.find((c) => String(c.code || '').toUpperCase() === code)
  const fromCity = String(cityRow?.regionCode || '').trim()
  if (fromCity) return Û];öÚ$z{-®éÜj×w&÷W"6Æ73Ò'&÷VæFVB×†Â&r×v†—FR&÷&FW"&÷&FW"Öw&’Ó#Ó2#à¢ÆF—b6Æ73Ò'FW‡B×6ÒföçBÖÖVF—VÒÖ"Ó"#ç·²w&÷W×ÓÂöF—cà¢ÆF—b6Æ73Ò&w&–Bw&–BÖ6öÇ2Ó6Ó¦w&–BÖ6öÇ2Ó"vÓ"#à¢ÇFV×ÆFRbÖf÷#Ò&b–â5T5ôd”TÄE2æf–ÇFW"‚‡‚’Óâ‚æw&÷WÓÓÒw&÷W’"¦¶W“Ò&bæ¶W’#à¢ÆF—b6Æ73Ò'76R×’Ó#à¢ÆF—b6Æ73Ò'FW‡BÕ³…ÒFW‡BÖw&’Óc#ç·²bæÆ&VÂ×ÓÂöF—cà¢Ç6VÆV7BbÖ–cÒ&bçG—RÓÓÒw6VÆV7Br"bÖÖöFVÃÒ'7V4f÷&Õ¶bæ¶W•Ò"6Æ73Ò'rÖgVÆÂ‚Ó2’Ó"&÷VæFVB×†Â&÷&FW"&÷&FW"Öw&’Ó#&r×v†—FRFW‡B×6Ò#à¢Æ÷F–öâfÇVSÒ"#î(	CÂö÷F–öãà¢Æ÷F–öâbÖf÷#Ò&÷B–â†bæ÷F–öç2ÇÂµÒ’"¦¶W“Ò&÷B"§fÇVSÒ&÷B#ç·²÷B×ÓÂö÷F–öãà¢Â÷6VÆV7Cà¢Æ–çWBbÖVÇ6RbÖÖöFVÃÒ'7V4f÷&Õ¶bæ¶W•Ò"6Æ73Ò'rÖgVÆÂ‚Ó2’Ó"&÷VæFVB×†Â&÷&FW"&÷&FW"Öw&’Ó#FW‡B×6Ò"§Æ6V†öÆFW#Ò&bçÆ6V†öÆFW"ÇÂrr"óà¢ÂöF—cà¢Â÷FV×ÆFSà¢ÂöF—cà¢ÂöF—cà¢ÂöF—cà¢ÂöF—cà ¢ÆF—bbÖVÇ6R6Æ73Ò&Ö‚Ö‚Õ³sWf…Ò÷fW&fÆ÷r×’ÖWFòÓB#à¢ÆF—bbÖ–cÒ&†—7F÷'”W'&÷""6Æ73Ò'&÷VæFVB×†Â&÷&FW"&÷&FW"ÖÖ&W"Ó#&rÖÖ&W"ÓS‚ÓB’Ó2FW‡B×6ÒFW‡BÖÖ&W"Óƒ#à¢·²†—7F÷'”W'&÷"×Ğ¢ÂöF—cà¢ÆF—bbÖVÇ6RÖ–cÒ&†—7F÷'”ÆöF–ær"6Æ73Ò'FW‡B×6ÒFW‡BÖw&’ÓS#í	}==}­-í(
cÂöF—cà¢ÆF—bbÖVÇ6Sà¢ÆF—bbÖ–cÒ"&öGV7D†—7F÷'’æÆVæwF‚"6Æ73Ò'FW‡B×6ÒFW‡BÖw&’ÓS#í	ıí­İ]"}Í]İ]İ’ãÂöF—cà¢ÆF—bbÖVÇ6R6Æ73Ò'76R×’Ó"#à¢ÆF—`¢bÖf÷#Ò&Wb–â&öGV7D†—7F÷'’ ¢¦¶W“Ò&Wbæ–B ¢6Æ73Ò'&÷VæFVBÓ'†Â&÷&FW"&÷&FW"Öw&’Ó#&r×v†—FRÓ2 ¢à¢ÆF—b6Æ73Ò&fÆW‚fÆW‚×w&—FV×2Ö6VçFW"§W7F–g’Ö&WGvVVâvÓ"#à¢ÆF—b6Æ73Ò'FW‡B×‡2FW‡BÖw&’ÓS#à¢·²æWrFFR†Wbæ7&VFVDB’çFôÆö6ÆU7G&–ær‚’×Ğ¢Ç7âbÖ–cÒ&WbçW6W""6Æ73Ò'FW‡BÖw&’Óc#ì+r·²WbçW6W"ææÖR×ÓÂ÷7ãà¢ÂöF—cà¢ÆF—b6Æ73Ò'FW‡BÕ³…Ò‚Ó"’ÓãR&÷VæFVBÖgVÆÂ&÷&FW"&÷&FW"Öw&’Ó#&rÖw&’ÓSFW‡BÖw&’Óc#à¢·²Wbæ7F–öâ×Ğ¢ÂöF—cà¢ÂöF—cà¢ÆF—b6Æ73Ò&×BÓ"FW‡B×6Ò"bÖ–cÒ&WcòæÖWFòæf–VÆB#à¢ÆF—b6Æ73Ò&föçBÖÖVF—VÒFW‡BÖw&’Óƒ#ç·²d”TÄEôÄ$TÅ5¶WbæÖWFæf–VÆEÒÇÂWbæÖWFæf–VÆB×ÓÂöF—cà¢ÆF—b6Æ73Ò&×BÓFW‡B×‡2FW‡BÖw&’Óc'&V²ÖÆÂ#à¢Ç7â6Æ73Ò'FW‡BÖw&’ÓS#ç·²f÷&ÖD†—7F÷'•fÇVR†WbæÖWFæg&öÒ’×ÓÂ÷7ãà¢Ç7â6Æ73Ò&×‚Ó#î(i#Â÷7ãà¢Ç7â6Æ73Ò'FW‡BÖw&’Ó“#ç·²f÷&ÖD†—7F÷'•fÇVR†WbæÖWFçFò’×ÓÂ÷7ãà¢ÂöF—cà¢ÂöF—cà¢ÆF—b6Æ73Ò&×BÓ"FW‡B×6Ò"bÖVÇ6Sà¢ÆF—b6Æ73Ò'FW‡B×‡2FW‡BÖw&’Óc'&V²ÖÆÂ#ç·²¥4ôâç7G&–æv–g’†WbæÖWFÇÂ·Ò’×ÓÂöF—cà¢ÂöF—cà¢ÂöF—cà¢ÂöF—cà¢ÂöF—cà¢ÂöF—cà ¢ÆF—bbÖ–cÒ'&öGV7DÖöFÅF"ÓÓÒvVF—Br"6Æ73Ò'ÓB&÷&FW"×B&÷&FW"Öw&’Ó#à¢Æ'WGFöâ6Æ73Ò'rÖgVÆÂ‚Ó2’Ó"&÷VæFVB×†Â&r×6·’ÓcFW‡B×v†—FRFW‡B×6Ò†÷fW#¦÷6—G’Ó“"6Æ–6³Ò'6fU&öGV7B#à¢
í]İ-À¢Âö'WGFöãà¢ÂöF—cà¢ÂöF—cà¢ÂöF—cà ¢ÂÒÒ&Wf–WrÖöFÂ†–ç6–FRFÖ–âÂæòæf–vF–öâ’ÒÓà¢ÆF—bbÖ–cÒ'6†÷u&Wf–WtÖöFÂ"6Æ73Ò&f—†VB–ç6WBÓ¢Õ³#ÒfÆW‚—FV×2Ö6VçFW"§W7F–g’Ö6VçFW"ÓB#à¢ÆF—b6Æ73Ò&'6öÇWFR–ç6WBÓ&rÖ&Æ6²óC"6Æ–6³Ò'6†÷u&Wf–WtÖöFÂÒfÇ6R#ãÂöF—cà¢ÆF—b6Æ73Ò'&VÆF—fRrÖgVÆÂÖ‚×rÓW†Â&÷VæFVBÓ'†Â&÷&FW"&÷&FW"Öw&’Ó#&r×v†—FR6†F÷r×†Â÷fW&fÆ÷rÖ†–FFVâ#à¢ÆF—b6Æ73Ò&fÆW‚—FV×2×7F'B§W7F–g’Ö&WGvVVâvÓ2ÓB&÷&FW"Ö"&÷&FW"Öw&’Ó#à¢ÆF—cà¢ÆF—b6Æ73Ò'FW‡B×6ÒföçB×6VÖ–&öÆBfÆW‚—FV×2Ö6VçFW"vÓ"#à¢	ı]MıíÍí- ¢Ç7â6Æ73Ò'FW‡BÕ³…Ò‚Ó"’ÓãR&÷VæFVBÖgVÆÂ&÷&FW"&÷&FW"Öw&’Ó#&rÖw&’ÓSFW‡BÖw&’Óc#í}]İí-£Â÷7ãà¢ÂöF—cà¢ÆF—b6Æ73Ò'FW‡B×‡2FW‡BÖw&’ÓS#í
]İM]r-]­=RMİİ½RMíÍ²MmRİ]í]İİİ½R’ãÂöF—cà¢ÂöF—cà¢Æ'WGFöâ6Æ73Ò'‚Ó"ãR’ÓãR&÷VæFVB×†Â&÷&FW"&÷&FW"Öw&’Ó#†÷fW#¦&rÖw&’ÓFW‡B×‡2"G—SÒ&'WGFöâ"6Æ–6³Ò'6†÷u&Wf–WtÖöFÂÒfÇ6R#í	}­½-ÃÂö'WGFöãà¢ÂöF—cà ¢ÆF—b6Æ73Ò&Ö‚Ö‚Õ³sWf…Ò÷fW&fÆ÷r×’ÖWFòÓB"bÖ–cÒ'&Wf–WtG&gB#à¢ÆF—b6Æ73Ò&w&–Bw&–BÖ6öÇ2ÓÆs¦w&–BÖ6öÇ2Ó"vÓb#à¢ÆF—cà¢Å&öGV7DvÆÆW'’¦–ÖvW3Ò'&Wf–WtG&gBæ–ÖvW2ÇÂµÒ"¦ÇCÒ'&Wf–WtG&gBææÖR"óà¢ÂöF—cà¢ÆF—b6Æ73Ò'76R×’ÓB#à¢Æƒ"6Æ73Ò'FW‡BÓ'†ÂföçB×6VÖ–&öÆB#ç·²&Wf–WtG&gBææÖR×ÓÂöƒ#à¢ÆF—b6Æ73Ò'FW‡B×6ÒFW‡BÖw&’ÓS#í	-­=³¢·²&Wf–WtG&gBæ'F–6ÆRÇÂ~(	Br×ÓÂöF—cà¢ÆF—b6Æ73Ò&fÆW‚—FV×2Ö6VçFW"vÓ2#à¢Å&öGV7Df–Æ&–Æ—G”&FvR¦—4f–Æ&ÆSÒ"&Wf–WtG&gBæ—4f–Æ&ÆR"óà¢Ç7âbÖ–cÒ"&Wf–WtG&gBæ—47F—fR"6Æ73Ò'FW‡BÕ³…Ò‚Ó"’ÓãR&÷VæFVBÖgVÆÂ&÷&FW"&÷&FW"ÖÖ&W"Ó#&rÖÖ&W"ÓSFW‡BÖÖ&W"Óƒ#íİRíı=½­í-ÓÂ÷7ãà¢ÂöF—cà ¢Å&öGV7E&–6T&Æö6°¢§&WF–Å&–6SÒ'&Wf–WtG&gBç&WF–Å&–6Róò&Wf–WtG&gBç&–6Róò ¢§v†öÆW6ÆU&–6SÒ'&Wf–WtG&gBçv†öÆW6ÆU&–6RóòçVÆÂ ¢óà ¢ÆF—bbÖ–cÒ'&Wf–WtG&gBæFW67&—F–öâ"6Æ73Ò'&÷6R&÷6R×6ÒÖ‚×rÖæöæR#à¢Ç6Æ73Ò'v†—FW76R×&R×w&#ç·²&Wf–WtG&gBæFW67&—F–öâ×ÓÂ÷à¢ÂöF—cà¢ÂöF—cà¢ÂöF—cà¢ÂöF—cà ¢ÆF—bbÖVÇ6R6Æ73Ò'ÓBFW‡B×6ÒFW‡BÖw&’ÓS#í	İR=M½íÂí-ÂMİİ½Rı]MıíÍí-ãÂöF—cà¢ÂöF—cà¢ÂöF—cà ¢ÂÒÒ6FVv÷&–W2ÒÓà¢ÆF—bbÖ–cÒ'F"ÓÓÒv6FVv÷&–W2r"6Æ73Ò&w&–Bw&–BÖ6öÇ2ÓÆs¦w&–BÖ6öÇ2Õ³3ƒ…óg%ÒvÓB#à¢ÆF—b6Æ73Ò'&÷VæFVBÓ'†Â&÷&FW"&÷&FW"Öw&’Ó#&r×v†—FRÓB#à¢ÆF—b6Æ73Ò&fÆW‚—FV×2×7F'B§W7F–g’Ö&WGvVVâvÓ2#à¢ÆF—cà¢ÆF—b6Æ73Ò'FW‡B×6ÒföçB×6VÖ–&öÆB#ç·²6Df÷&Òæ–Bò}
]M­-í--Â­-]=íâr¢}	İí-ò­-]=íòr×ÓÂöF—cà¢ÆF—b6Æ73Ò'FW‡B×‡2FW‡BÖw&’ÓS#í
=M½]İR½í­=]-òÂ]½‚-İ=-‚]-Â-í-²ãÂöF—cà¢ÂöF—cà¢Æ'WGFöâ6Æ73Ò'‚Ó"ãR’ÓãR&÷VæFVB×†Â&÷&FW"&÷&FW"Öw&’Ó#†÷fW#¦&rÖw&’ÓFW‡B×‡2"6Æ–6³Ò'&W6WD6Df÷&Ò#à¢
í¢Âö'WGFöãà¢ÂöF—cà ¢ÆF—b6Æ73Ò&×BÓB76R×’Ó2#à¢Æ–çWBbÖÖöFVÃÒ&6Df÷&Òç6ÇVr"6Æ73Ò'‚Ó2’Ó"&÷VæFVB×†Â&÷&FW"&÷&FW"Öw&’Ó#FW‡B×6Ò"Æ6V†öÆFW#Ò'6ÇVr"óà¢Æ–çWBbÖÖöFVÃÒ&6Df÷&ÒææÖR"6Æ73Ò'‚Ó2’Ó"&÷VæFVB×†Â&÷&FW"&÷&FW"Öw&’Ó#FW‡B×6Ò"Æ6V†öÆFW#Ò-İ}-İR"óà ¢ÆF—b6Æ73Ò'&÷VæFVB×†Â&÷&FW"&÷&FW"Öw&’Ó#Ó2#à¢ÆF—b6Æ73Ò&fÆW‚—FV×2Ö6VçFW"§W7F–g’Ö&WGvVVâvÓ2#à¢ÆF—cà¢ÆF—b6Æ73Ò'FW‡B×‡2föçB×6VÖ–&öÆBFW‡BÖw&’Ós#í	­-İ­­-]=íƒÂöF—cà¢ÆF—b6Æ73Ò'FW‡BÕ³…ÒFW‡BÖw&’ÓS#í	}==m]-ò½í­½Íİâ"&6¶VæB÷WÆöG2÷7FF–2ö6FVv÷&–W3ÂöF—cà¢ÂöF—cà¢Æ–çWBG—SÒ&f–ÆR"66WCÒ&–ÖvRò¢"6Æ73Ò'FW‡B×‡2"6†ævSÒ'WÆöD6FVv÷'”–ÖvR"óà¢ÂöF—cà¢ÆF—b6Æ73Ò&×BÓ"fÆW‚—FV×2Ö6VçFW"vÓ2#à¢ÆF—b6Æ73Ò&‚Ó"rÓ#&÷VæFVB×†Â&÷&FW"&÷&FW"Öw&’Ó#&rÖw&’ÓS÷fW&fÆ÷rÖ†–FFVâ#à¢Æ–ÖrbÖ–cÒ&6Df÷&Òæ–ÖvUW&Â"§7&3Ò&–ÖvUW&Â†6Df÷&Òæ–ÖvUW&Â’"6Æ73Ò&‚ÖgVÆÂrÖgVÆÂö&¦V7BÖ6÷fW""óà¢ÂöF—cà¢Æ–çWBbÖÖöFVÃÒ&6Df÷&Òæ–ÖvUW&Â"6Æ73Ò&fÆW‚Ó‚Ó2’Ó"&÷VæFVB×†Â&÷&FW"&÷&FW"Öw&’Ó#FW‡B×‡2"Æ6V†öÆFW#Ò"÷WÆöG2÷7FF–2ö6FVv÷&–W2òâââ"óà¢ÂöF—cà¢ÂöF—cà¢Ç6VÆV7BbÖÖöFVÃÒ&6Df÷&Òç&VçD–B"6Æ73Ò'‚Ó2’Ó"&÷VæFVB×†Â&÷&FW"&÷&FW"Öw&’Ó#&r×v†—FRFW‡B×6Ò#à¢Æ÷F–öâ§fÇVSÒ&çVÆÂ#í
íM-]½Í­ò­-]=íó¢İ]"­íİ]-ò“Âö÷F–öãà¢Æ÷F–öâbÖf÷#Ò'"–â&ö÷G2"¦¶W“Ò'"æ–B"§fÇVSÒ'"æ–B#í
íM-]½Ã¢·²"ææÖR×ÓÂö÷F–öãà¢Â÷6VÆV7Cà ¢ÆF—b6Æ73Ò&w&–Bw&–BÖ6öÇ2Ó"vÓ"#à¢Æ–çWBbÖÖöFVÂæçVÖ&W#Ò&6Df÷&Òç6÷'D÷&FW""G—SÒ&çVÖ&W""6Æ73Ò'‚Ó2’Ó"&÷VæFVB×†Â&÷&FW"&÷&FW"Öw&’Ó#FW‡B×6Ò"Æ6V†öÆFW#Ò-ıíıMí¢"óà¢ÆÆ&VÂ6Æ73Ò&fÆW‚—FV×2Ö6VçFW"vÓ"FW‡B×6Ò‚Ó2’Ó"&÷VæFVB×†Â&÷&FW"&÷&FW"Öw&’Ó##à¢Æ–çWBG—SÒ&6†V6¶&÷‚"bÖÖöFVÃÒ&6Df÷&Òæ—47F—fR"óà¢Ç7ãí	­--İÂ÷7ãà¢ÂöÆ&VÃà¢ÂöF—cà¢ÇFW‡F&VbÖÖöFVÃÒ&6Df÷&ÒæFW67&—F–öâ"6Æ73Ò'‚Ó2’Ó"&÷VæFVB×†Â&÷&FW"&÷&FW"Öw&’Ó#FW‡B×6ÒÖ–âÖ‚Õ³“…Ò"Æ6V†öÆFW#Ò-íıİR"óà¢Æ'WGFöâ6Æ73Ò'rÖgVÆÂ‚Ó2’Ó"&÷VæFVB×†Â&r×6·’ÓcFW‡B×v†—FRFW‡B×6Ò†÷fW#¦÷6—G’Ó“"6Æ–6³Ò'6fT6FVv÷'’#à¢
í]İ-À¢Âö'WGFöãà¢ÂöF—cà¢ÂöF—cà ¢ÆF—b6Æ73Ò'&÷VæFVBÓ'†Â&÷&FW"&÷&FW"Öw&’Ó#&r×v†—FR÷fW&fÆ÷rÖ†–FFVâ#à¢ÆF—b6Æ73Ò&÷fW&fÆ÷r×‚ÖWFò#à¢ÇF&ÆR6Æ73Ò'rÖgVÆÂFW‡B×6Ò#à¢ÇF†VB6Æ73Ò&&rÖw&’ÓSFW‡B×‡2FW‡BÖw&’Óc#à¢ÇG#à¢ÇF‚6Æ73Ò'FW‡BÖÆVgB‚ÓB’Ó2#í	­-]=íóÂ÷Fƒà¢ÇF‚6Æ73Ò'FW‡BÖÆVgB‚ÓB’Ó2#å6ÇVsÂ÷Fƒà¢ÇF‚6Æ73Ò'FW‡B×&–v‡B‚ÓB’Ó2#í	M]--óÂ÷Fƒà¢Â÷G#à¢Â÷F†VCà¢ÇF&öG“à¢ÇG"bÖf÷#Ò&÷B–â6FVv÷'”÷F–öç2"¦¶W“Ò&÷Bæ–B"6Æ73Ò&&÷&FW"×B&÷&FW"Öw&’Ó#à¢ÇFB6Æ73Ò'‚ÓB’Ó2#à¢ÆF—b6Æ73Ò&föçBÖÖVF—VÒ"¦6Æ73Ò&÷BæÆWfVÂÓÓÒòwÂÓBFW‡BÖw&’Ó“r¢rr#à¢·²÷BæÆWfVÂÓÓÒò~(k2r¢rr×Ò·²6FVv÷'”'”–E¶÷Bæ–EÓòææÖR×Ğ¢ÂöF—cà¢ÆF—b6Æ73Ò'FW‡B×‡2FW‡BÖw&’ÓS"bÖ–cÒ&6FVv÷'”'”–E¶÷Bæ–EÓòç&VçB#à¢	ıíM­-]=íó¢·²6FVv÷'”'”–E¶÷Bæ–EÓòç&VçCòææÖR×Ğ¢ÂöF—cà¢ÆF—b6Æ73Ò'FW‡B×‡2FW‡BÖw&’ÓS"bÖ–cÒ&6FVv÷'”'”–E¶÷Bæ–EÓòæFW67&—F–öâ#ç·²6FVv÷'”'”–E¶÷Bæ–EÓòæFW67&—F–öâ×ÓÂöF—cà¢ÆF—b6Æ73Ò'FW‡BÕ³…ÒFW‡BÖw&’ÓC"bÖ–cÒ&6FVv÷'”'”–E¶÷Bæ–EÓòæ—47F—fRÓÓÒfÇ6R#íİ]­--İÂöF—cà¢Â÷FCà¢ÇFB6Æ73Ò'‚ÓB’Ó2föçBÖÖöæòFW‡B×‡2FW‡BÖw&’Óc#ç·²6FVv÷'”'”–E¶÷Bæ–EÓòç6ÇVr×ÓÂ÷FCà¢ÇFB6Æ73Ò'‚ÓB’Ó2FW‡B×&–v‡B#à¢ÆF—b6Æ73Ò&–æÆ–æRÖfÆW‚vÓ"#à¢Æ'WGFöâ6Æ73Ò'‚Ó2’Ó"&÷VæFVB×†Â&÷&FW"&÷&FW"Öw&’Ó#†÷fW#¦&rÖw&’ÓFW‡B×‡2"6Æ–6³Ò&VF—D6FVv÷'’†6FVv÷'”'”–E¶÷Bæ–EÒ’#à¢
]M­-í--À¢Âö'WGFöãà¢Æ'WGFöâ6Æ73Ò'‚Ó2’Ó"&÷VæFVB×†Â&÷&FW"&÷&FW"×&VBÓ#FW‡B×&VBÓs†÷fW#¦&r×&VBÓSFW‡B×‡2"6Æ–6³Ò&FVÆWFT6FVv÷'’†÷Bæ–B’#à¢
=M½-À¢Âö'WGFöãà¢ÂöF—cà¢Â÷FCà¢Â÷G#à ¢ÇG"bÖ–cÒ&6FVv÷&–W2æÆVæwF‚ÓÓÒ"6Æ73Ò&&÷&FW"×B&÷&FW"Öw&’Ó#à¢ÇFB6öÇ7ãÒ#2"6Æ73Ò'‚ÓB’Ó‚FW‡BÖ6VçFW"FW‡BÖw&’ÓS#í	­-]=í’İ]#Â÷FCà¢Â÷G#à¢Â÷F&öG“à¢Â÷F&ÆSà¢ÂöF—cà¢ÂöF—cà¢ÂöF—cà ¢ÂÒÒ6—F–W2ÒÓà¢ÆF—bbÖ–cÒ'F"ÓÓÒv6—F–W2r"6Æ73Ò&w&–Bw&–BÖ6öÇ2ÓÆs¦w&–BÖ6öÇ2Õ³3ƒ…óg%ÒvÓB#à¢ÆF—b6Æ73Ò'&÷VæFVBÓ'†Â&÷&FW"&÷&FW"Öw&’Ó#&r×v†—FRÓB#à¢ÆF—b6Æ73Ò&fÆW‚—FV×2×7F'B§W7F–g’Ö&WGvVVâvÓ2#à¢ÆF—cà¢ÆF—b6Æ73Ò'FW‡B×6ÒföçB×6VÖ–&öÆB#í	=ííMÂöF—cà¢ÆF—b6Æ73Ò'FW‡B×‡2FW‡BÖw&’ÓS#í
İ-‚=ííMıí½Í}=í-ò"-½íR=ííM‚"ıí½R*½=ííL+²2-í-ãÂöF—cà¢ÂöF—cà¢ÂöF—cà ¢ÆF—b6Æ73Ò&×BÓB76R×’Ó"#à¢ÆF—b6Æ73Ò&w&–Bw&–BÖ6öÇ2Ó2vÓ"#à¢Æ–çWBbÖÖöFVÃÒ&6—G”f÷&Òæ6öFR"6Æ73Ò'‚Ó2’Ó"&÷VæFVB×†Â&÷&FW"&÷&FW"Öw&’Ó#FW‡B×6Ò"Æ6V†öÆFW#Ò$$•""óà¢Æ–çWBbÖÖöFVÃÒ&6—G”f÷&Òç&Vv–öä6öFR"6Æ73Ò'‚Ó2’Ó"&÷VæFVB×†Â&÷&FW"&÷&FW"Öw&’Ó#FW‡B×6Ò"Æ6V†öÆFW#Ò#s’"óà¢Æ–çWBbÖÖöFVÃÒ&6—G”f÷&ÒææÖR"6Æ73Ò'‚Ó2’Ó"&÷VæFVB×†Â&÷&FW"&÷&FW"Öw&’Ó#FW‡B×6Ò"Æ6V†öÆFW#Ò-	íMmÒ"óà¢ÂöF—cà¢Æ'WGFöâ6Æ73Ò'rÖgVÆÂ‚Ó2’Ó"&÷VæFVB×†Â&r×6·’ÓcFW‡B×v†—FRFW‡B×6Ò†÷fW#¦÷6—G’Ó“"6Æ–6³Ò'6fT6—G’#à¢	Mí--Âòíİí--À¢Âö'WGFöãà¢ÆF—b6Æ73Ò'FW‡BÕ³…ÒFW‡BÖw&’ÓS#í	--İRİ=m]ÒÍİÍ=ÂíMÒ=ííB]½‚=M½-Â-R(	B=M]"í}MÒM]Mí½-İ½’’ãÂöF—cà¢ÂöF—cà¢ÂöF—cà ¢ÆF—b6Æ73Ò'&÷VæFVBÓ'†Â&÷&FW"&÷&FW"Öw&’Ó#&r×v†—FR÷fW&fÆ÷rÖ†–FFVâ#à¢ÆF—b6Æ73Ò&÷fW&fÆ÷r×‚ÖWFò#à¢ÇF&ÆR6Æ73Ò'rÖgVÆÂFW‡B×6Ò#à¢ÇF†VB6Æ73Ò&&rÖw&’ÓSFW‡B×‡2FW‡BÖw&’Óc#à¢ÇG#à¢ÇF‚6Æ73Ò'FW‡BÖÆVgB‚ÓB’Ó2#í	­íCÂ÷Fƒà¢ÇF‚6Æ73Ò'FW‡BÖÆVgB‚ÓB’Ó2#í
]=íÓÂ÷Fƒà¢ÇF‚6Æ73Ò'FW‡BÖÆVgB‚ÓB’Ó2#í	İ}-İSÂ÷Fƒà¢ÇF‚6Æ73Ò'FW‡B×&–v‡B‚ÓB’Ó2#í	M]--óÂ÷Fƒà¢Â÷G#à¢Â÷F†VCà¢ÇF&öG“à¢ÇG"bÖf÷#Ò&2–â6—F–W2"¦¶W“Ò&2æ6öFR"6Æ73Ò&&÷&FW"×B&÷&FW"Öw&’Ó#à¢ÇFB6Æ73Ò'‚ÓB’Ó2föçBÖÖöæòFW‡B×‡2FW‡BÖw&’Óc#ç·²2æ6öFR×ÓÂ÷FCà¢ÇFB6Æ73Ò'‚ÓB’Ó2föçBÖÖöæòFW‡B×‡2FW‡BÖw&’Óc#ç·²2ç&Vv–öä6öFRÇÂrr×ÓÂ÷FCà¢ÇFB6Æ73Ò'‚ÓB’Ó2#à¢ÆF—b6Æ73Ò&föçBÖÖVF—VÒ#ç·²2ææÖRÇÂ2æ6öFR×ÓÂöF—cà¢Â÷FCà¢ÇFB6Æ73Ò'‚ÓB’Ó2FW‡B×&–v‡B#à¢Æ'WGFöâ6Æ73Ò'‚Ó2’Ó"&÷VæFVB×†Â&÷&FW"&÷&FW"×&VBÓ#FW‡B×&VBÓs†÷fW#¦&r×&VBÓSFW‡B×‡2"6Æ–6³Ò&FVÆWFT6—G’†2æ6öFR’#à¢
=M½-À¢Âö'WGFöãà¢Â÷FCà¢Â÷G#à ¢ÇG"bÖ–cÒ&6—F–W2æÆVæwF‚ÓÓÒ"6Æ73Ò&&÷&FW"×B&÷&FW"Öw&’Ó#à¢ÇFB6öÇ7ãÒ#B"6Æ73Ò'‚ÓB’Ó‚FW‡BÖ6VçFW"FW‡BÖw&’ÓS#í	=ííMí"İ]#Â÷FCà¢Â÷G#à¢Â÷F&öG“à¢Â÷F&ÆSà¢ÂöF—cà¢ÂöF—cà¢ÂöF—cà¢Â÷6V7F–öããÂ÷FV×ÆFSà 