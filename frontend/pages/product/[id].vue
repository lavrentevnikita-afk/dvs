import { ref, computed, watch, onMounted } from 'vue'
import { useAuthStore } from '~/stores/auth'
import { useCartStore } from '~/stores/cart'
import { useCityStore } from '~/stores/city'
import { useRecentlyViewed } from '~/composables/useRecentlyViewed'
import { useRecentlyViewedCategories } from '~/composables/useRecentlyViewedCategories'
import { useAsyncData, useNuxtData, useRuntimeConfig } from '#app'
import { useToast } from '~/composables/useToast'
<script setup lang="ts">
import { computed, ref, watch, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'
import { useCityStore } from '@/stores/city'
import { useRecentlyViewed } from '@/composables/useRecentlyViewed'
import { useRecentlyViewedCategories } from '@/composables/useRecentlyViewedCategories'
import { useAsyncData, useNuxtData, useRuntimeConfig } from '#app'
import { useToast } from '@/composables/useToast'

const route = useRoute()
const auth = useAuthStore()
auth.initFromStorage()
const config = useRuntimeConfig()
const apiBaseUrl = process.server
  ? config.apiBaseUrl
  : config.public.apiBaseUrl

const cartStore = useCartStore()
cartStore.initFromStorage()
const { add: addRecentlyViewed } = useRecentlyViewed()
const { add: addRecentCategory } = useRecentlyViewedCategories()

const cityStore = useCityStore()
onMounted(() => cityStore.init())

const id = computed(() => Number(route.params.id))

const { data, pending, error } = await useAsyncData(
  'product',
  () =>
    $fetch(`/api/catalog/products/${id.value}`, {
      baseURL: apiBaseUrl,
      query: cityStore.code ? { city: cityStore.code } : undefined
    }),
  { watch: [id, () => cityStore.code] }
)

const product = computed(() => data.value?.product ?? null)

// Breadcrumbs: full path like other catalog pages (ĞšĞ°Ñ‚Ğ°Ğ»Ğ¾Ğ³ / Ğ Ğ¾Ğ´Ğ¸Ñ‚ĞµĞ»ÑŒ / ĞŸĞ¾Ğ´ĞºĞ°Ñ‚ĞµĞ³Ğ¾Ñ€Ğ¸Ñ / Ğ¢Ğ¾Ğ²Ğ°Ñ€)
// IMPORTANT: product payload may not include full parent chain, so we additionally fetch
// category info (with breadcrumbs) from the categories endpoint.
const catSlug = computed(() => String((product.value as any)?.category?.slug || ''))

const { data: catInfo } = await useAsyncData(
  'product_catinfo',
  () =>
    catSlug.value
      ? $fetch<any>(`/api/catalog/categories/${encodeURIComponent(catSlug.value)}`,
          { baseURL: apiBaseUrl }
        )
      : null,
  { watch: [catSlug] }
)

const breadcrumbs = computed(() => {
  const apiCrumbs = Array.isArray((catInfo.value as any)?.breadcrumbs) ? (catInfo.value as any).breadcrumbs : null
  if (apiCrumbs && apiCrumbs.length) return apiCrumbs

  // Fallback: build from product.category parent chain (if present)
  const out: Array<{ slug: string; name: string }> = []
  const seen = new Set<any>()
  let cur: any = (product.value as any)?.category
  let guard = 0
  while (cur && guard < 10) {
    guard += 1
    if (seen.has(cur)) break
    seen.add(cur)
    if (cur.slug && cur.name) out.unshift({ slug: String(cur.slug), name: String(cur.name) })
    cur = cur.parent
  }
  return out
})

// Pricing mode: in B2B area show wholesale first
const priceMode = computed(() =>
  (route.path.startsWith('/b2b') || auth.user?.role === 'store') ? 'b2b' : 'retail'
)

const retailPrice = computed(() => product.value?.retailPrice ?? product.value?.price)
const wholesalePrice = computed(() => {
  if (priceMode.value === 'b2b' && (product.value as any)?.priceInfo?.final != null) return (product.value as any).priceInfo.final
  const direct = product.value?.wholesalePrice ?? null
  return direct
})

const images = computed(() => product.value?.images ?? [])


// ĞĞ¾Ğ²Ñ‹Ğ¹ Ğ±Ğ»Ğ¾Ğº: Ğ²Ñ‹Ñ‡Ğ¸ÑĞ»ÑĞµĞ¼ Ğ¾ÑÑ‚Ğ°Ñ‚ĞºĞ¸ Ğ¸ ÑÑ‚Ğ°Ñ‚ÑƒÑÑ‹
const finishedQty = computed(() => {
  // ĞÑÑ‚Ğ°Ñ‚Ğ¾Ğº Ğ³Ğ¾Ñ‚Ğ¾Ğ²Ğ¾Ğ¹ Ğ¿Ñ€Ğ¾Ğ´ÑƒĞºÑ†Ğ¸Ğ¸ (ĞµÑĞ»Ğ¸ ĞµÑÑ‚ÑŒ)
  return (product.value as any)?.finishedQty ?? null
})
const isAvailable = computed(() => !!(finishedQty.value && finishedQty.value > 0))
const availabilityStatus = computed(() => {
  const status = (product.value as any)?.availabilityStatus as any
  if (status === 'in_stock') return 'in_stock'
  if (status === 'preorder') return 'preorder'
  if (status === 'expected') return 'expected'
  return null
})
const canOrder = computed(() => {
  const v = (product.value as any)?.canOrder
  if (typeof v === 'boolean') return v
  // fallback for old API
  return isAvailable.value
})

// Ğ”Ğ»Ñ Ğ¾Ñ‚Ğ¾Ğ±Ñ€Ğ°Ğ¶ĞµĞ½Ğ¸Ñ Ñ‚ĞµĞºÑÑ‚Ğ° ÑÑ‚Ğ°Ñ‚ÑƒÑĞ°
const availabilityText = computed(() => {
  if (availabilityStatus.value === 'in_stock') {
    return finishedQty.value > 0 ? `Ğ’ Ğ½Ğ°Ğ»Ğ¸Ñ‡Ğ¸Ğ¸: ${finishedQty.value} ÑˆÑ‚.` : 'Ğ’ Ğ½Ğ°Ğ»Ğ¸Ñ‡Ğ¸Ğ¸';
  }
  if (availabilityStatus.value === 'preorder') {
    return 'ĞŸĞ¾Ğ´ Ğ·Ğ°ĞºĞ°Ğ·';
  }
  if (availabilityStatus.value === 'expected') {
    return 'ĞĞ¶Ğ¸Ğ´Ğ°ĞµĞ¼ Ğ¿Ğ¾ÑÑ‚ÑƒĞ¿Ğ»ĞµĞ½Ğ¸Ñ';
  }
  return ''
})

// --- Reviews summary (stored locally in browser, see ProductReviewsBasic)
// IMPORTANT: these refs must be declared BEFORE any immediate watchers that can call loadReviewSummary(),
// otherwise we can hit TDZ errors on client hydration.
const reviewCount = ref(0)
const reviewAvg = ref(0)
const questionsCount = computed(() => {
  // reserved for future API field
  const v = (product.value as any)?.questionsCount
  return Number.isFinite(Number(v)) ? Number(v) : 0
})

function loadReviewSummary() {
  if (!process.client) return
  try {
    const key = `reviews:${product.value?.id ?? ''}`
    const raw = window.localStorage.getItem(key)
    const list = raw ? JSON.parse(raw) : []
    const arr = Array.isArray(list) ? list : []
    reviewCount.value = arr.length
    if (!arr.length) {
      reviewAvg.value = 0
      return
    }
    const sum = arr.reduce((acc: number, r: any) => acc + (Number(r?.rating) || 0), 0)
    reviewAvg.value = Math.round((sum / arr.length) * 10) / 10
  } catch {
    reviewCount.value = 0
    reviewAvg.value = 0
  }
}

const displayedRating = computed(() => {
  const api = Number((product.value as any)?.rating)
  if (Number.isFinite(api) && api > 0) return Math.round(api * 10) / 10
  return reviewAvg.value
})

const displayedReviewCount = computed(() => {
  const api = Number((product.value as any)?.reviewsCount)
  if (Number.isFinite(api) && api > 0) return Math.trunc(api)
  return reviewCount.value
})

const availabilityHint = computed(() => {
  // legacy fallback only (if backend doesn't provide availabilityStatus yet)
  const specs = (product.value as any)?.specs
  return (specs?.['ĞĞ°Ğ»Ğ¸Ñ‡Ğ¸Ğµ'] ?? specs?.availability ?? null) as string | null
})

watch(
  product,
  (p) => {
    if (!process.client || !p) return
    addRecentlyViewed({
      id: p.id,
      slug: p.slug ?? null,
      name: p.name,
      retailPrice: String(p.retailPrice ?? p.price),
      wholesalePrice: p.wholesalePrice ?? null,
      imageUrl: images.value[0]?.url ?? null,
      categoryName: p.category?.name ?? null,
    })

    // remember categories the user looked at (for homepage recommendations)
    if (p.category?.slug) {
      addRecentCategory(p.category.slug, p.category?.name)
    }

    loadReviewSummary()
  },
  { immediate: true }
)

// Similar products by category
const similar = ref<any[]>([])
const similarPending = ref(false)

// Recommended products from other categories
const recommended = ref<any[]>([])
const recommendedPending = ref(false)

watch(
  () => ({ categorySlug: product.value?.category?.slug, cityCode: cityStore.code }),
  async ({ categorySlug, cityCode }) => {
    if (!categorySlug || !product.value) {
      similar.value = []
      return
    }
    similarPending.value = true
    try {
      const res = await $fetch<any>('/api/catalog/products', {
        baseURL: apiBaseUrl,
        query: {
          category: categorySlug,
          sort: 'popularity',
          limit: '8',
          page: '1',
          ...(cityCode ? { city: cityCode } : {}),
        },
      })
      const items = Array.isArray(res?.products) ? res.products : []
      similar.value = items.filter((x: any) => x?.id !== product.value?.id).slice(0, 6)
    } catch {
      similar.value = []
    } finally {
      similarPending.value = false
    }
  },
  { immediate: true }
)

watch(
  () => ({
    productId: product.value?.id,
    categorySlug: product.value?.category?.slug,
    cityCode: cityStore.code,
  }),
  async (ctx) => {
    if (!ctx.productId) {
      recommended.value = []
      return
    }
    recommendedPending.value = true
    try {
      // take a wider slice and filter client-side to ensure different categories
      const res = await $fetch<any>('/api/catalog/products', {
        baseURL: apiBaseUrl,
        query: {
          sort: 'popularity',
          limit: '24',
          page: '1',
          ...(ctx.cityCode ? { city: ctx.cityCode } : {}),
        },
      })
      const items = Array.isArray(res?.products) ? res.products : []
      const filtered = items
        .filter((x: any) => x?.id !== ctx.productId)
        .filter((x: any) => {
          const slug = x?.category?.slug
          return ctx.categorySlug ? slug && slug !== ctx.categorySlug : true
        })
      recommended.value = filtered.slice(0, 4)
    } catch {
      recommended.value = []
    } finally {
      recommendedPending.value = false
    }
  },
  { immediate: true }
)

const addingToCart = ref(false)
const addError = ref<string | null>(null)

const qty = ref(1)

const { push: pushToast } = useToast()

const reviewsElId = computed(() => `reviews_${id.value}`)
const detailsElId = computed(() => `details_${id.value}`)

function scrollToReviews() {
  if (!process.client) return
  const el = document.getElementById(reviewsElId.value)
  if (!el) return
  el.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function scrollToDetails(tab: 'description' | 'specs') {
  detailsTab.value = tab
  if (!process.client) return
  requestAnimationFrame(() => {
    const el = document.getElementById(detailsElId.value)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

const detailsTab = ref<'description' | 'specs'>('description')

const descExpanded = ref(false)
const descriptionText = computed(() => {
  const t = String(product.value?.description ?? '').trim()
  return t
})
const descriptionNeedsClamp = computed(() => descriptionText.value.length > 420)
const descriptionShown = computed(() => {
  if (!descriptionText.value) return ''
  if (descExpanded.value) return descriptionText.value
  return descriptionNeedsClamp.value ? `${descriptionText.value.slice(0, 420).trim()}â€¦` : descriptionText.value
})

const descriptionPreview = computed(() => {
  const d = String(product.value?.description ?? '').trim()
  if (!d) return ''
  return d.length > 420 ? `${d.slice(0, 420)}â€¦` : d
})

const inCartItem = computed(() => cartStore.items.find((i) => i.product.id === (product.value?.id ?? -1)) || null)
const inCartQty = computed(() => inCartItem.value?.quantity ?? 0)

// --- Specs presentation (like marketplace card with modal "Ğ¥Ğ°Ñ€Ğ°ĞºÑ‚ĞµÑ€Ğ¸ÑÑ‚Ğ¸ĞºĞ¸")
type SpecGroup = { title: string; keys: Array<{ key: string; label: string }> }

const SPEC_GROUPS: SpecGroup[] = [
  {
    title: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸',
    keys: [
      { key: 'ĞĞ°Ğ±Ğ¾Ñ€', label: 'ĞĞ°Ğ±Ğ¾Ñ€' },
      { key: 'Ğ¦Ğ²ĞµÑ‚', label: 'Ğ¦Ğ²ĞµÑ‚' },
      { key: 'ĞĞ±ÑŠÑ‘Ğ¼, Ğ»', label: 'ĞĞ±ÑŠÑ‘Ğ¼, Ğ»' },
      { key: 'ĞĞ±ÑŠÑ‘Ğ¼, Ğ¼Ğ»', label: 'ĞĞ±ÑŠÑ‘Ğ¼, Ğ¼Ğ»' },
      { key: 'Ğ’Ğ¸Ğ´ ÑƒĞ¿Ğ°ĞºĞ¾Ğ²ĞºĞ¸', label: 'Ğ’Ğ¸Ğ´ ÑƒĞ¿Ğ°ĞºĞ¾Ğ²ĞºĞ¸' },
      { key: 'Ğ Ğ¸ÑÑƒĞ½Ğ¾Ğº', label: 'Ğ Ğ¸ÑÑƒĞ½Ğ¾Ğº' },
      { key: 'ĞšÑ€Ñ‹ÑˆĞºĞ°', label: 'ĞšÑ€Ñ‹ÑˆĞºĞ°' },
      { key: 'ĞœĞ°Ñ‚ĞµÑ€Ğ¸Ğ°Ğ» ĞºÑ€Ñ‹ÑˆĞºĞ¸', label: 'ĞœĞ°Ñ‚ĞµÑ€Ğ¸Ğ°Ğ» ĞºÑ€Ñ‹ÑˆĞºĞ¸' },
      { key: 'ĞœĞ°Ñ‚ĞµÑ€Ğ¸Ğ°Ğ»', label: 'ĞœĞ°Ñ‚ĞµÑ€Ğ¸Ğ°Ğ»' },
      { key: 'Ğ“ĞµÑ€Ğ¼ĞµÑ‚Ğ¸Ñ‡Ğ½Ğ°Ñ ĞºÑ€Ñ‹ÑˆĞºĞ°', label: 'Ğ“ĞµÑ€Ğ¼ĞµÑ‚Ğ¸Ñ‡Ğ½Ğ°Ñ ĞºÑ€Ñ‹ÑˆĞºĞ°' },
      { key: 'Ğ”Ğ»Ñ Ğ´ĞµÑ‚ĞµĞ¹ Ğ´Ğ¾ 3 Ğ»ĞµÑ‚', label: 'Ğ”Ğ»Ñ Ğ´ĞµÑ‚ĞµĞ¹ Ğ´Ğ¾ 3 Ğ»ĞµÑ‚' },
      { key: 'ĞœĞ¾Ğ¶Ğ½Ğ¾ Ğ¼Ñ‹Ñ‚ÑŒ Ğ² Ğ¿Ğ¾ÑÑƒĞ´Ğ¾Ğ¼Ğ¾ĞµÑ‡Ğ½Ğ¾Ğ¹ Ğ¼Ğ°ÑˆĞ¸Ğ½Ğµ', label: 'ĞœĞ¾Ğ¶Ğ½Ğ¾ Ğ¼Ñ‹Ñ‚ÑŒ Ğ² Ğ¿Ğ¾ÑÑƒĞ´Ğ¾Ğ¼Ğ¾ĞµÑ‡Ğ½Ğ¾Ğ¹ Ğ¼Ğ°ÑˆĞ¸Ğ½Ğµ' },
      { key: 'ĞœĞ¾Ğ¶Ğ½Ğ¾ Ğ¸ÑĞ¿Ğ¾Ğ»ÑŒĞ·Ğ¾Ğ²Ğ°Ñ‚ÑŒ Ğ² Ğ¡Ğ’Ğ§-Ğ¿ĞµÑ‡Ğ¸', label: 'ĞœĞ¾Ğ¶Ğ½Ğ¾ Ğ¸ÑĞ¿Ğ¾Ğ»ÑŒĞ·Ğ¾Ğ²Ğ°Ñ‚ÑŒ Ğ² Ğ¡Ğ’Ğ§-Ğ¿ĞµÑ‡Ğ¸' },
      { key: 'Ğ¢ĞµĞºÑÑ‚ÑƒÑ€Ğ°', label: 'Ğ¢ĞµĞºÑÑ‚ÑƒÑ€Ğ°' },
      { key: 'ĞĞ°Ğ·Ğ½Ğ°Ñ‡ĞµĞ½Ğ¸Ğµ', label: 'ĞĞ°Ğ·Ğ½Ğ°Ñ‡ĞµĞ½Ğ¸Ğµ' },
      { key: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸ Ñ‚Ğ¾Ğ²Ğ°Ñ€Ğ°', label: 'ĞÑĞ¾Ğ±ĞµĞ½Ğ½Ğ¾ÑÑ‚Ğ¸' },
    ],
  },
  {
    title: 'Ğ“Ğ°Ğ±Ğ°Ñ€Ğ¸Ñ‚Ñ‹ Ğ¸ Ğ²ĞµÑ',
    keys: [
      { key: 'Ğ Ğ°Ğ·Ğ¼ĞµÑ€ (Ğ” Ã— Ğ¨ Ã— Ğ’, ÑĞ¼)', label: 'Ğ Ğ°Ğ·Ğ¼ĞµÑ€ (Ğ” Ã— Ğ¨ Ã— Ğ’, ÑĞ¼)' },
      { key: 'Ğ’ĞµÑ Ğ±Ñ€ÑƒÑ‚Ñ‚Ğ¾, Ğ³', label: 'Ğ’ĞµÑ Ğ±Ñ€ÑƒÑ‚Ñ‚Ğ¾, Ğ³' },
      // Ğ¿Ğ¾ĞºĞ°Ğ·Ñ‹Ğ²Ğ°ĞµĞ¼ ÑĞ¸ÑÑ‚ĞµĞ¼Ğ½Ñ‹Ğ¹ Ğ²ĞµÑ Ñ‚Ğ¾Ğ¶Ğµ, ĞµÑĞ»Ğ¸ Ğ·Ğ°Ğ´Ğ°Ğ½
      { key: '__weight', label: 'Ğ’ĞµÑ (ÑĞ»ÑƒĞ¶ĞµĞ±Ğ½Ñ‹Ğ¹), ĞºĞ³' },
    ],
  },
  {
    title: 'Ğ£Ğ¿Ğ°ĞºĞ¾Ğ²ĞºĞ° Ğ¸ Ñ„Ğ°ÑĞ¾Ğ²ĞºĞ°',
    keys: [
      { key: 'Ğ’ Ğ±Ğ¾ĞºÑĞµ', label: 'Ğ’ Ğ±Ğ¾ĞºÑĞµ' },
      { key: 'Ğ¤Ğ°ÑĞ¾Ğ²ĞºĞ°', label: 'Ğ¤Ğ°ÑĞ¾Ğ²ĞºĞ°' },
      { key: 'Ğ˜Ğ½Ğ´Ğ¸Ğ²Ğ¸Ğ´ÑƒĞ°Ğ»ÑŒĞ½Ğ°Ñ ÑƒĞ¿Ğ°ĞºĞ¾Ğ²ĞºĞ°', label: 'Ğ˜Ğ½Ğ´Ğ¸Ğ²Ğ¸Ğ´ÑƒĞ°Ğ»ÑŒĞ½Ğ°Ñ ÑƒĞ¿Ğ°ĞºĞ¾Ğ²ĞºĞ°' },
      { key: 'Ğ Ğ°Ğ·Ğ¼ĞµÑ€ ÑƒĞ¿Ğ°ĞºĞ¾Ğ²ĞºĞ¸ (Ğ” Ã— Ğ¨ Ã— Ğ’, ÑĞ¼)', label: 'Ğ Ğ°Ğ·Ğ¼ĞµÑ€ ÑƒĞ¿Ğ°ĞºĞ¾Ğ²ĞºĞ¸ (Ğ” Ã— Ğ¨ Ã— Ğ’, ÑĞ¼)' },
    ],
  },
  {
    title: 'ĞĞ±Ñ‰Ğ¸Ğµ',
    keys: [
      { key: '__article', label: 'ĞÑ€Ñ‚Ğ¸ĞºÑƒĞ»' },
      { key: 'Ğ¡ĞµÑ€Ñ‚Ğ¸Ñ„Ğ¸ĞºĞ°Ñ‚', label: 'Ğ¡ĞµÑ€Ñ‚Ğ¸Ñ„Ğ¸ĞºĞ°Ñ‚' },
      { key: 'Ğ¡Ñ‚Ñ€Ğ°Ğ½Ğ° Ğ¿Ñ€Ğ¾Ğ¸Ğ·Ğ²Ğ¾Ğ´Ğ¸Ñ‚ĞµĞ»ÑŒ', label: 'Ğ¡Ñ‚Ñ€Ğ°Ğ½Ğ° Ğ¿Ñ€Ğ¾Ğ¸Ğ·Ğ²Ğ¾Ğ´Ğ¸Ñ‚ĞµĞ»ÑŒ' },
      { key: 'Ğ¡Ğ¾ÑÑ‚Ğ°Ğ²', label: 'Ğ¡Ğ¾ÑÑ‚Ğ°Ğ²' },
      { key: 'Ğ¡ĞµÑ€Ğ¸Ñ', label: 'Ğ¡ĞµÑ€Ğ¸Ñ' },
    ],
  },
]

const specsModalOpen = ref(false)



function safeStr(v: any) {
  const s = String(v ?? '').trim()
  return s ? s : null
}

function formatWeight(kg?: number | null) {
  if (kg === null || kg === undefined || Number.isNaN(Number(kg))) return null
  const n = Number(kg)
  if (n < 1) return `${Math.round(n * 1000)} Ğ³`
  return `${n} ĞºĞ³`
}

const specsData = computed<Record<string, string>>(() => {
  const out: Record<string, string> = {}
  const s = (product.value as any)?.specs
  if (s && typeof s === 'object') {
    for (const [k, v] of Object.entries(s)) {
      const val = safeStr(v)
      if (val) out[k] = val
    }
  }
  // inject system fields
  const w = formatWeight((product.value as any)?.weight)
  if (w) out['__weight'] = w
  const art = safeStr((product.value as any)?.article)
  if (art) out['__article'] = art
  return out
})

const colorSpecTitle = computed(() => {
  const custom = safeStr(specsData.value['ĞĞ°Ğ·Ğ²Ğ°Ğ½Ğ¸Ğµ Ğ±Ğ»Ğ¾ĞºĞ° Ñ†Ğ²ĞµÑ‚Ğ°'])
  return custom || 'Ğ¦Ğ²ĞµÑ‚'
})

const groupedSpecs = computed(() => {
  const out: Array<{ title: string; rows: Array<{ label: string; value: string }> }> = []
  const s = specsData.value
  for (const g of SPEC_GROUPS) {
    const rows = g.keys
     ×]õ¶‰ËkºwµçAì(€¥˜€ …ÁÉ½‘ÕĞ¹Ù…±Õ”¤É•ÑÕÉ¸(€…ÉÑMÑ½É”¹É•µ½Ù•%Ñ•´¡ÁÉ½‘ÕĞ¹Ù…±Õ”¹¥¤(€ÁÕÍ¡Q½…ÍĞ¡ì(€€€ÑåÁ”è€¥¹™¼œ°(€€€Ñ¥Ñ±”è€ŸBBÓBÃBïB×B÷BøƒBãBÜƒBëBûFBßBãB÷F,œ°(€€€µ•ÍÍ…”èÁÉ½‘ÕĞ¹Ù…±Õ”¹¹…µ”°(€ô¤)ô()™Õ¹Ñ¥½¸ÍÑ…É¥±°¡¥‘àè¹Õµ‰•È¤ì(€€¼¼¥‘àè€Ä¸¸Ô(€½¹ÍĞÈ€ô5…Ñ ¹µ…à À°5…Ñ ¹µ¥¸ Ô°9Õµ‰•È¡‘¥ÍÁ±…å•‘I…Ñ¥¹œ¹Ù…±Õ”¤ñğ€À¤¤(€½¹ÍĞ™Õ±°€ôÈ€´€¡¥‘à€´€Ä¤(€É•ÑÕÉ¸5…Ñ ¹µ…à À°5…Ñ ¹µ¥¸ Ä°™Õ±°¤¤)ô(ğ½ÍÉ¥ÁĞø((ñÑ•µÁ±…Ñ”ø(€€ñÍ•Ñ¥½¸Øµ¥˜ô‰Á•¹‘¥¹œˆ±…ÍÌô‰Ñ•áĞµÍ´Ñ•áĞµÉ…ä´ÔÀÀˆø(€€€ƒB_BÃBÏFFBßBëBÀƒFBûBËBÃFBÀ¸¸¸(€€ğ½Í•Ñ¥½¸ø((€€ñÍ•Ñ¥½¸Øµ•±Í”µ¥˜ô‰•ÉÉ½Èñğ€…ÁÉ½‘ÕĞˆ±…ÍÌô‰Ñ•áĞµÍ´Ñ•áĞµÉ…ä´ÔÀÀˆø(€€€ƒB‹BûBËBÃF ƒB÷BÔƒB÷BÃBçBÓB×Bô(€€ğ½Í•Ñ¥½¸ø((€€ñÍ•Ñ¥½¸Øµ•±Í”±…ÍÌô‰ÍÁ…”µä´Ğˆø(€€€€ğ„´´ƒB—BïB×BÇB÷F/BÔƒBëFBûF#BëBàèƒBëBÃBèƒB÷BÀƒBÓFFBÏBãFƒFFFBÃB÷BãFBÃFƒBëBÃFBÃBïBûBÏBÀ€´´ø(€€€€ñ¹…Ø±…ÍÌô‰Ñ•áĞµáÌÑ•áĞµÉ…ä´ÔÀÀˆø(€€€€€€ñ9ÕáÑ1¥¹¬Ñ¼ôˆ½…Ñ…±½œˆ±…ÍÌô‰¡½Ù•ÈéÑ•áĞµÍ±…Ñ”´äÀÀˆûBkBÃFBÃBïBûBÌğ½9ÕáÑ1¥¹¬ø(€€€€€€ñÑ•µÁ±…Ñ”Øµ™½Èô‰‰Œ¥¸‰É•…‘ÉÕµ‰Ìˆ€é­•äô‰‰Œ¹Í±Õœˆø(€€€€€€€€ñÍÁ…¸±…ÍÌô‰µà´Äˆø¼ğ½ÍÁ…¸ø(€€€€€€€€ñ9ÕáÑ1¥¹¬€éÑ¼ô‰€½…Ñ…±½œ¼‘í‰Œ¹Í±Õõ€ˆ±…ÍÌô‰¡½Ù•ÈéÑ•áĞµÍ±…Ñ”´äÀÀˆø(€€€€€€€€€íì‰Œ¹¹…µ”õô(€€€€€€€€ğ½9ÕáÑ1¥¹¬ø(€€€€€€ğ½Ñ•µÁ±…Ñ”ø(€€€€€€ñÍÁ…¸Øµ¥˜ô‰ÁÉ½‘ÕĞü¹¹…µ”ˆ±…ÍÌô‰µà´Äˆø¼ğ½ÍÁ…¸ø(€€€€€€ñÍÁ…¸Øµ¥˜ô‰ÁÉ½‘ÕĞü¹¹…µ”ˆ±…ÍÌô‰Ñ•áĞµÉ…ä´äÀÀ™½¹Ğµµ•‘¥Õ´ˆø(€€€€€€€íìÁÉ½‘ÕĞ¹¹…µ”õô(€€€€€€ğ½ÍÁ…¸ø(€€€€ğ½¹…Øø((€€€€ñ‘¥Ø±…ÍÌô‰É¥…À´Ø±œéÉ¥µ½±Ìµmµ¥¹µ…à À°Ä¸ÄÕ™È¥}µ¥¹µ…à À°Å™È¥|ÌĞÁÁát¥Ñ•µÌµÍÑ…ÉĞˆø(€€€€€€ğ„´´ƒBOBÃBïB×FB×F<ƒBãBßBûBÇFBÃBÛB×B÷BãBä€´´ø(€€€€€€ñAÉ½‘ÕÑ…±±•Éä€é¥µ…•Ìô‰¥µ…•Ìˆ€é…±Ğô‰ÁÉ½‘ÕĞ¹¹…µ”ˆ€¼ø((€€€€€€ğ„´´ƒB{FB÷BûBËB÷BÃF<ƒBãB÷FBûFBóBÃFBãF<€´´ø(€€€€€€ñ‘¥Ø±…ÍÌô‰ÍÁ…”µä´Ğˆø(€€€€€€€€ñ¡•…‘•È±…ÍÌô‰ÍÁ…”µä´Èˆø(€€€€€€€€€€ñ Ä±…ÍÌô‰Ñ•áĞµá°™½¹ĞµÍ•µ¥‰½±±•…‘¥¹œµÍ¹Õœˆø(€€€€€€€€€€€íìÁÉ½‘ÕĞ¹¹…µ”õô(€€€€€€€€€€ğ½ Äø((€€€€€€€€€€ğ„´´I…Ñ¥¹œ€¼É•Ù¥•İÌ±¥­”µ…É­•ÑÁ±…”€´´ø(€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰™±•à™±•àµİÉ…À¥Ñ•µÌµ•¹Ñ•È…À´ÌÑ•áĞµÍ´ˆø(€€€€€€€€€€€€ñ‰ÕÑÑ½¸ÑåÁ”ô‰‰ÕÑÑ½¸ˆ±…ÍÌô‰¥¹±¥¹”µ™±•à¥Ñ•µÌµ•¹Ñ•È…À´Èˆ±¥¬ô‰ÍÉ½±±Q½I•Ù¥•İÌˆø(€€€€€€€€€€€€€€ñÍÁ…¸±…ÍÌô‰¥¹±¥¹”µ™±•à¥Ñ•µÌµ•¹Ñ•È…À´À¸Ôˆø(€€€€€€€€€€€€€€€€ñÍÁ…¸Øµ™½Èô‰¤¥¸€Ôˆ€é­•äô‰¤ˆ±…ÍÌô‰É•±…Ñ¥Ù”¥¹±¥¹”µ™±•àˆø(€€€€€€€€€€€€€€€€€€ñÍÙœİ¥‘Ñ ôˆÄØˆ¡•¥¡ĞôˆÄØˆÙ¥•İ	½àôˆÀ€À€ÈÀ€ÈÀˆ±…ÍÌô‰‰±½¬ˆø(€€€€€€€€€€€€€€€€€€€€ñ‘•™Ìø(€€€€€€€€€€€€€€€€€€€€€€ñ±¥¹•…ÉÉ…‘¥•¹Ğ€é¥ô‰|‘íÁÉ½‘ÕĞ¹¥‘õ|‘í¥õ€ˆàÄôˆÀˆäÄôˆÀˆàÈôˆÄˆäÈôˆÀˆø(€€€€€€€€€€€€€€€€€€€€€€€€ñÍÑ½À½™™Í•ĞôˆÀ”ˆÍÑ½Àµ½±½Èôˆ™…ŒÄÔˆ€¼ø(€€€€€€€€€€€€€€€€€€€€€€€€ñÍÑ½À€é½™™Í•Ğô‰€‘íÍÑ…É¥±°¡¤¤€¨€ÄÀÁô•€ˆÍÑ½Àµ½±½Èôˆ™…ŒÄÔˆ€¼ø(€€€€€€€€€€€€€€€€€€€€€€€€ñÍÑ½À€é½™™Í•Ğô‰€‘íÍÑ…É¥±°¡¤¤€¨€ÄÀÁô•€ˆÍÑ½Àµ½±½Èôˆ”Õ”İ•ˆˆ€¼ø(€€€€€€€€€€€€€€€€€€€€€€€€ñÍÑ½À½™™Í•ĞôˆÄÀÀ”ˆÍÑ½Àµ½±½Èôˆ”Õ”İ•ˆˆ€¼ø(€€€€€€€€€€€€€€€€€€€€€€ğ½±¥¹•…ÉÉ…‘¥•¹Ğø(€€€€€€€€€€€€€€€€€€€€ğ½‘•™Ìø(€€€€€€€€€€€€€€€€€€€€ñÁ…Ñ (€€€€€€€€€€€€€€€€€€€€€€é™¥±°ô‰ÕÉ° |‘íÁÉ½‘ÕĞ¹¥‘õ|‘í¥ô¥€ˆ(€€€€€€€€€€€€€€€€€€€€€ô‰4ÄÀ€Ä¸Õ°È¸ĞÜ€Ô¸ÀÄ€Ô¸ÔÌ¸à´Ğ€Ì¸ä¸äĞ€Ô¸Õ0ÄÀ€ÄĞ¸å°´Ğ¸äĞ€È¸Ø¸äĞ´Ô¸Ô´Ğ´Ì¸ä€Ô¸ÔÌ´¸á0ÄÀ€Ä¸Õèˆ(€€€€€€€€€€€€€€€€€€€€¼ø(€€€€€€€€€€€€€€€€€€ğ½ÍÙœø(€€€€€€€€€€€€€€€€ğ½ÍÁ…¸ø(€€€€€€€€€€€€€€ğ½ÍÁ…¸ø(€€€€€€€€€€€€€€ñÍÁ…¸±…ÍÌô‰™½¹ĞµÍ•µ¥‰½±Ñ•áĞµÉ…ä´äÀÀˆùíì‘¥ÍÁ±…å•‘I…Ñ¥¹œñğ€Àõôğ½ÍÁ…¸ø(€€€€€€€€€€€€ğ½‰ÕÑÑ½¸ø((€€€€€€€€€€€€ñ‰ÕÑÑ½¸ÑåÁ”ô‰‰ÕÑÑ½¸ˆ±…ÍÌô‰Ñ•áĞµáÌÑ•áĞµÉ…ä´ÔÀÀ¡½Ù•ÈéÑ•áĞµÍ±…Ñ”´äÀÀˆ±¥¬ô‰ÍÉ½±±Q½I•Ù¥•İÌˆø(€€€€€€€€€€€€€íì‘¥ÍÁ±…å•‘I•Ù¥•İ½Õ¹ĞõôƒBûFBßF/BËBûBÈ(€€€€€€€€€€€€ğ½‰ÕÑÑ½¸ø(€€€€€€€€€€€€ñÍÁ…¸±…ÍÌô‰Ñ•áĞµáÌÑ•áĞµÉ…ä´ÔÀÀˆùíìÅÕ•ÍÑ¥½¹Í½Õ¹ĞõôƒBËBûBÿFBûFBÀğ½ÍÁ…¸ø(€€€€€€€€€€ğ½‘¥Øø((€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰™±•à™±•àµİÉ…À¥Ñ•µÌµ•¹Ñ•È…À´ÈÑ•áĞµáÌÑ•áĞµÉ…ä´ÔÀÀˆø(€€€€€€€€€€€€ñÍÁ…¸ûBCFFèíìÁÉ½‘ÕĞ¹…ÉÑ¥±”õôğ½ÍÁ…¸ø(€€€€€€€€€€€€ñÍÁ…¸Øµ¥˜ô‰ÁÉ½‘ÕĞ¹…Ñ•½Éäˆû
ÜíìÁÉ½‘ÕĞ¹…Ñ•½Éä¹¹…µ”õôğ½ÍÁ…¸ø(€€€€€€€€€€€€ñÍÁ…¸Øµ¥˜ô‰ÍÁ•Í…Ñ…lŸB›BËB×Ftˆû
ÜíìÍÁ•Í…Ñ…lŸB›BËB×Ftõôğ½ÍÁ…¸ø(€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€ğ½¡•…‘•Èø((€€€€€€€€ğ„´´EÕ¥¬ÍÁ•Ì€£BëBÃBèƒB÷BÀƒBóBÃFBëB×FBÿBïB×BçFBÔ¤€´´ø(€€€€€€€€ñ‘¥ØØµ¥˜ô‰ÅÕ¥­MÁ•Ì¹±•¹Ñ ˆ±…ÍÌô‰É½Õ¹‘•´Éá°‰½É‘•È‰½É‘•ÈµÉ…ä´ÈÀÀ‰œµİ¡¥Ñ”ˆø(€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Áà´ĞÁä´Ì‰½É‘•Èµˆ‰½É‘•ÈµÉ…ä´ÄÀÀ™±•à¥Ñ•µÌµ•¹Ñ•È©ÕÍÑ¥™äµ‰•Ñİ••¸ˆø(€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞµÍ´™½¹ĞµÍ•µ¥‰½±ˆûB—BÃFBÃBëFB×FBãFFBãBëBàğ½‘¥Øø(€€€€€€€€€€€€ñ‰ÕÑÑ½¸(€€€€€€€€€€€€€Øµ¥˜ô‰É½ÕÁ•‘MÁ•Ì¹±•¹Ñ ˆ(€€€€€€€€€€€€€ÑåÁ”ô‰‰ÕÑÑ½¸ˆ(€€€€€€€€€€€€€±…ÍÌô‰Ñ•áĞµáÌÑ•áĞµÍ­ä´ÜÀÀ¡½Ù•ÈéÕ¹‘•É±¥¹”ˆ(€€€€€€€€€€€€€±¥¬ô‰ÍÉ½±±Q½•Ñ…¥±Ì ÍÁ•Ìœ¤ˆ(€€€€€€€€€€€€ø(€€€€€€€€€€€€€ƒBKFBÔƒFBÃFBÃBëFB×FBãFFBãBëBà(€€€€€€€€€€€€ğ½‰ÕÑÑ½¸ø(€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Áà´ĞÁä´Èˆø(€€€€€€€€€€€€ñ‘¥ØØµ™½Èô‰É½Ü¥¸ÅÕ¥­MÁ•Ìˆ€é­•äô‰É½Ü¹­•äˆ±…ÍÌô‰É¥É¥µ½±Ì´È…À´ÌÁä´ÈÑ•áĞµÍ´‰½É‘•Èµˆ‰½É‘•ÈµÉ…ä´ÄÀÀ±…ÍĞé‰½É‘•Èµˆ´Àˆø(€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞµÉ…ä´ÔÀÀˆùíìÉ½Ü¹±…‰•°õôğ½‘¥Øø(€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞµÉ¥¡Ğ™½¹Ğµµ•‘¥Õ´Ñ•áĞµÉ…ä´äÀÀˆùíìÉ½Ü¹Ù…±Õ”õôğ½‘¥Øø(€€€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€ğ½‘¥Øø((€€€€€€€€ğ„´´•ÍÉ¥ÁÑ¥½¸µ½Ù•‰•±½Ü€¡Ñ…‰Ì±¥­”½¸µ…É­•ÑÁ±…”¤€´´ø(€€€€€€ğ½‘¥Øø((€€€€€€ğ„´´AÉ¥”€¼‰Õä…É€¡ÍÑ¥­ä½¸‘•Í­Ñ½À¤€´´ø(€€€€€€ñ…Í¥‘”±…ÍÌô‰±œéÍÑ¥­ä±œéÑ½À´Ğˆø(€€€€€€€€ñ‘¥Ø±…ÍÌô‰É½Õ¹‘•´Éá°‰½É‘•È‰½É‘•ÈµÉ…ä´ÈÀÀ‰œµİ¡¥Ñ”À´ĞÍÁ…”µä´Ìˆø(€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰™±•à¥Ñ•µÌµ•¹Ñ•È©ÕÍÑ¥™äµ‰•Ñİ••¸…À´Ìˆø(€€€€€€€€€€€€ñAÉ½‘ÕÑAÉ¥•	±½¬(€€€€€€€€€€€€€€éÉ•Ñ…¥°µÁÉ¥”ô‰É•Ñ…¥±AÉ¥”ˆ(€€€€€€€€€€€€€€éİ¡½±•Í…±”µÁÉ¥”ô‰İ¡½±•Í…±•AÉ¥”ˆ(€€€€€€€€€€€€€€éµ½‘”ô‰ÁÉ¥•5½‘”ˆ(€€€€€€€€€€€€¼ø(€€€€€€€€€€€€ñAÉ½‘ÕÑÙ…¥±…‰¥±¥Ñå	…‘”(€€€€€€€€€€€€€€éÍÑ…ÑÕÌô‰…Ù…¥±…‰¥±¥ÑåMÑ…ÑÕÌˆ(€€€€€€€€€€€€€€é…¸µ½É‘•Èô‰…¹=É‘•Èˆ(€€€€€€€€€€€€€€é¥Ìµ…Ù…¥±…‰±”ô‰¥ÍÙ…¥±…‰±”ˆ(€€€€€€€€€€€€€€é¡¥¹Ğô‰…Ù…¥±…‰¥±¥Ñå!¥¹Ğˆ(€€€€€€€€€€€€€€é™¥¹¥Í¡•µÅÑäô‰™¥¹¥Í¡•‘EÑäˆ(€€€€€€€€€€€€¼ø(€€€€€€€€€€ğ½‘¥Øø((€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰™±•à™±•àµİÉ…À¥Ñ•µÌµ•¹Ñ•È…À´Ìˆø(€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰¥¹±¥¹”µ™±•à¥Ñ•µÌµ•¹Ñ•ÈÉ½Õ¹‘•µ™Õ±°‰½É‘•È‰½É‘•ÈµÉ…ä´ÈÀÀ‰œµİ¡¥Ñ”½Ù•É™±½Üµ¡¥‘‘•¸ˆø(€€€€€€€€€€€€€€ñ‰ÕÑÑ½¸(€€€€€€€€€€€€€€€ÑåÁ”ô‰‰ÕÑÑ½¸ˆ(€€€€€€€€€€€€€€€±…ÍÌô‰Áà´ĞÁä´ÈÑ•áĞµÍ´¡½Ù•Èé‰œµÉ…ä´ÔÀ‘¥Í…‰±•é½Á…¥Ñä´ØÀˆ(€€€€€€€€€€€€€€€€é‘¥Í…‰±•ôˆ……¹=É‘•Èˆ(€€€€€€€€€€€€€€€±¥¬ô‰‘•EÑäˆ(€€€€€€€€€€€€€€ø(€€€€€€€€€€€€€€€€´(€€€€€€€€€€€€€€ğ½‰ÕÑÑ½¸ø(€€€€€€€€€€€€€€ñ¥¹ÁÕĞ(€€€€€€€€€€€€€€€±…ÍÌô‰Ü´ÄĞÑ•áĞµ•¹Ñ•ÈÑ•áĞµÍ´Áä´È½ÕÑ±¥¹”µ¹½¹”ˆ(€€€€€€€€€€€€€€€€éÙ…±Õ”ô‰¥¹…ÉÑEÑä€ø€À€ü¥¹…ÉÑEÑä€èÅÑäˆ(€€€€€€€€€€€€€€€É•…‘½¹±ä(€€€€€€€€€€€€€€¼ø(€€€€€€€€€€€€€€ñ‰ÕÑÑ½¸(€€€€€€€€€€€€€€€ÑåÁ”ô‰‰ÕÑÑ½¸ˆ(€€€€€€€€€€€€€€€±…ÍÌô‰Áà´ĞÁä´ÈÑ•áĞµÍ´¡½Ù•Èé‰œµÉ…ä´ÔÀ‘¥Í…‰±•é½Á…¥Ñä´ØÀˆ(€€€€€€€€€€€€€€€€é‘¥Í…‰±•ôˆ……¹=É‘•Èˆ(€€€€€€€€€€€€€€€±¥¬ô‰¥¹EÑäˆ(€€€€€€€€€€€€€€ø(€€€€€€€€€€€€€€€€¬(€€€€€€€€€€€€€€ğ½‰ÕÑÑ½¸ø(€€€€€€€€€€€€ğ½‘¥Øø(((€€€€€€€€€€€€ñ‰ÕÑÑ½¸(€€€€€€€€€€€€€Øµ¥˜ô‰¥¹…ÉÑEÑä€ôôô€À€˜˜…¹=É‘•Èˆ(€€€€€€€€€€€€€ÑåÁ”ô‰‰ÕÑÑ½¸ˆ(€€€€€€€€€€€€€±…ÍÌô‰™±•à´Ä¥¹±¥¹”µ™±•à¥Ñ•µÌµ•¹Ñ•È©ÕÍÑ¥™äµ•¹Ñ•ÈÉ½Õ¹‘•µá°‰œµÍ±…Ñ”´äÀÀÁà´ØÁä´ÈÑ•áĞµÍ´™½¹Ğµµ•‘¥Õ´Ñ•áĞµİ¡¥Ñ”¡½Ù•Èé‰œµÍ±…Ñ”´àÀÀˆ(€€€€€€€€€€€€€±¥¬ô‰…‘‘Q½…ÉĞˆ(€€€€€€€€€€€€ø(€€€€€€€€€€€€€€ñÍÁ…¸Øµ¥˜ô‰…‘‘¥¹Q½…ÉĞˆûBSBûBÇBÃBËBïF?B×Bğ¸¸¸ğ½ÍÁ…¸ø(€€€€€€€€€€€€€€ñÍÁ…¸Øµ•±Í”ûBSBûBÇBÃBËBãFF0ƒBÈƒBëBûFBßBãB÷Fğ½ÍÁ…¸ø(€€€€€€€€€€€€ğ½‰ÕÑÑ½¸ø(€€€€€€€€€€€€ñ‰ÕÑÑ½¸(€€€€€€€€€€€€€Øµ•±Í”µ¥˜ô‰¥¹…ÉÑEÑä€ôôô€À€˜˜€……¹=É‘•Èˆ(€€€€€€€€€€€€€ÑåÁ”ô‰‰ÕÑÑ½¸ˆ(€€€€€€€€€€€€€±…ÍÌô‰™±•à´Ä¥¹±¥¹”µ™±•à¥Ñ•µÌµ•¹Ñ•È©ÕÍÑ¥™äµ•¹Ñ•ÈÉ½Õ¹‘•µá°‰œµÉ…ä´ÌÀÀÁà´ØÁä´ÈÑ•áĞµÍ´™½¹Ğµµ•‘¥Õ´Ñ•áĞµÉ…ä´ÔÀÀÕÉÍ½Èµ‘•™…Õ±ĞÍ•±•Ğµ¹½¹”ˆ(€€€€€€€€€€€€€‘¥Í…‰±•(€€€€€€€€€€€€€Ñ…‰¥¹‘•àôˆ´Äˆ(€€€€€€€€€€€€ø(€€€€€€€€€€€€€ƒB{BÛBãBÓBÃB×BğƒBÿBûFFFBÿBïB×B÷BãF<(€€€€€€€€€€€€ğ½‰ÕÑÑ½¸ø((€€€€€€€€€€€€ñ‰ÕÑÑ½¸(€€€€€€€€€€€€€Øµ•±Í”(€€€€€€€€€€€€€ÑåÁ”ô‰‰ÕÑÑ½¸ˆ(€€€€€€€€€€€€€±…ÍÌô‰™±•à´Ä¥¹±¥¹”µ™±•à¥Ñ•µÌµ•¹Ñ•È©ÕÍÑ¥™äµ•¹Ñ•ÈÉ½Õ¹‘•µá°‰½É‘•È‰½É‘•ÈµÉ•´ÈÀÀÑ•áĞµÉ•´ÜÀÀÁà´ØÁä´ÈÑ•áĞµÍ´™½¹Ğµµ•‘¥Õ´¡½Ù•Èé‰œµÉ•´ÔÀˆ(€€€€€€€€€€€€€±¥¬ô‰É•µ½Ù•É½µ…ÉĞˆ(€€€€€€€€€€€€ø(€€€€€€€€€€€€€ƒÂ~^DƒBBÓBÃBïBãFF0(€€€€€€€€€€€€ğ½‰ÕÑÑ½¸ø(€€€€€€€€€€ğ½‘¥Øø((€€€€€€€€€€ñÀØµ¥˜ô‰…‘‘ÉÉ½Èˆ±…ÍÌô‰Ñ•áĞµáÌÑ•áĞµÉ•´ÔÀÀˆø(€€€€€€€€€€€íì…‘‘ÉÉ½Èõô(€€€€€€€€€€ğ½Àø((€€€€€€€€€€ñ‘¥ØØµ¥˜ô‰ÍÁ•Í…Ñ…l}}İ•¥¡Ğtˆ±…ÍÌô‰Ñ•áĞµáÌÑ•áĞµÉ…ä´ÔÀÀˆø(€€€€€€€€€€€ƒBKB×FèíìÍÁ•Í…Ñ…l}}İ•¥¡Ğtõô(€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€ğ½‘¥Øø(€€€€€€ğ½…Í¥‘”ø(€€€€ğ½‘¥Øø((€€€€ğ„´´•Ñ…¥±ÌÑ…‰Ì€£B{BÿBãFBÃB÷BãBÔ€¼ƒB—BÃFBÃBëFB×FBãFFBãBëBà¤±¥­”½¸µ…É­•ÑÁ±…”€´´ø(€€€€ñÍ•Ñ¥½¸€é¥ô‰‘•Ñ…¥±Í±%ˆ±…ÍÌô‰É½Õ¹‘•´Éá°‰½É‘•È‰½É‘•ÈµÉ…ä´ÈÀÀ‰œµİ¡¥Ñ”ÍÉ½±°µµĞ´ÈĞˆø(€€€€€€ñ‘¥Ø±…ÍÌô‰™±•à¥Ñ•µÌµ•¹Ñ•È…À´ØÁà´ĞÁĞ´Ğ‰½É‘•Èµˆ‰½É‘•ÈµÉ…ä´ÄÀÀˆø(€€€€€€€€ñ‰ÕÑÑ½¸(€€€€€€€€€ÑåÁ”ô‰‰ÕÑÑ½¸ˆ(€€€€€€€€€±…ÍÌô‰É•±…Ñ¥Ù”Áˆ´ÌÑ•áĞµÍ´™½¹Ğµµ•‘¥Õ´ˆ(€€€€€€€€€€é±…ÍÌô‰‘•Ñ…¥±ÍQ…ˆ€ôôô€‘•ÍÉ¥ÁÑ¥½¸œ€ü€Ñ•áĞµÍ±…Ñ”´äÀÀœ€è€Ñ•áĞµÉ…ä´ÔÀÀ¡½Ù•ÈéÑ•áĞµÍ±…Ñ”´äÀÀœˆ(€€€€€€€€€±¥¬ô‰‘•Ñ…¥±ÍQ…ˆ€ô€‘•ÍÉ¥ÁÑ¥½¸œˆ(€€€€€€€€ø(€€€€€€€€€ƒB{BÿBãFBÃB÷BãBÔ(€€€€€€€€€€ñÍÁ…¸(€€€€€€€€€€€Øµ¥˜ô‰‘•Ñ…¥±ÍQ…ˆ€ôôô€‘•ÍÉ¥ÁÑ¥½¸œˆ(€€€€€€€€€€€±…ÍÌô‰…‰Í½±ÕÑ”±•™Ğ´ÀÉ¥¡Ğ´À€µ‰½ÑÑ½´µÁà ´À¸Ô‰œµÍ­ä´ØÀÀˆ(€€€€€€€€€€¼ø(€€€€€€€€ğ½‰ÕÑÑ½¸ø((€€€€€€€€ñ‰ÕÑÑ½¸(€€€€€€€€€ÑåÁ”ô‰‰ÕÑÑ½¸ˆ(€€€€€€€€€±…ÍÌô‰É•±…Ñ¥Ù”Áˆ´ÌÑ•áĞµÍ´™½¹Ğµµ•‘¥Õ´ˆ(€€€€€€€€€€é±…ÍÌô‰‘•Ñ…¥±ÍQ…ˆ€ôôô€ÍÁ•Ìœ€ü€Ñ•áĞµÍ±…Ñ”´äÀÀœ€è€Ñ•áĞµÉ…ä´ÔÀÀ¡½Ù•ÈéÑ•áĞµÍ±…Ñ”´äÀÀœˆ(€€€€€€€€€±¥¬ô‰‘•Ñ…¥±ÍQ…ˆ€ô€ÍÁ•Ìœˆ(€€€€€€€€ø(€€€€€€€€€ƒB—BÃFBÃBëFB×FBãFFBãBëBà(€€€€€€€€€€ñÍÁ…¸(€€€€€€€€€€€Øµ¥˜ô‰‘•Ñ…¥±ÍQ…ˆ€ôôô€ÍÁ•Ìœˆ(€€€€€€€€€€€±…ÍÌô‰…‰Í½±ÕÑ”±•™Ğ´ÀÉ¥¡Ğ´À€µ‰½ÑÑ½´µÁà ´À¸Ô‰œµÍ­ä´ØÀÀˆ(€€€€€€€€€€¼ø(€€€€€€€€ğ½‰ÕÑÑ½¸ø(€€€€€€ğ½‘¥Øø((€€€€€€ñ‘¥Ø±…ÍÌô‰À´Ğˆø(€€€€€€€€ñ‘¥ØØµ¥˜ô‰‘•Ñ…¥±ÍQ…ˆ€ôôô€‘•ÍÉ¥ÁÑ¥½¸œˆ±…ÍÌô‰ÍÁ…”µä´Ìˆø(€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞµÍ´Ñ•áĞµÉ…ä´àÀÀİ¡¥Ñ•ÍÁ…”µÁÉ”µ±¥¹”±•…‘¥¹œµÉ•±…á•ˆø(€€€€€€€€€€€€ñÑ•µÁ±…Ñ”Øµ¥˜ô‰‘•ÍÉ¥ÁÑ¥½¹Q•áĞˆø(€€€€€€€€€€€€€íì‘•ÍÉ¥ÁÑ¥½¹M¡½İ¸õô(€€€€€€€€€€€€ğ½Ñ•µÁ±…Ñ”ø(€€€€€€€€€€€€ñÑ•µÁ±…Ñ”Øµ•±Í”ø(€€€€€€€€€€€€€€ñÍÁ…¸±…ÍÌô‰Ñ•áĞµÉ…ä´ÔÀÀˆûB{BÿBãFBÃB÷BãBÔƒBûFFFFFFBËFB×Fğ½ÍÁ…¸ø(€€€€€€€€€€€€ğ½Ñ•µÁ±…Ñ”ø(€€€€€€€€€€ğ½‘¥Øø((€€€€€€€€€€ñ‰ÕÑÑ½¸(€€€€€€€€€€€Øµ¥˜ô‰‘•ÍÉ¥ÁÑ¥½¹Q•áĞ€˜˜‘•ÍÉ¥ÁÑ¥½¹9••‘Í±…µÀˆ(€€€€€€€€€€€ÑåÁ”ô‰‰ÕÑÑ½¸ˆ(€€€€€€€€€€€±…ÍÌô‰Ñ•áĞµÍ´Ñ•áĞµÍ­ä´ÜÀÀ¡½Ù•ÈéÕ¹‘•É±¥¹”ˆ(€€€€€€€€€€€±¥¬ô‰‘•ÍáÁ…¹‘•€ô€…‘•ÍáÁ…¹‘•ˆ(€€€€€€€€€€ø(€€€€€€€€€€€íì‘•ÍáÁ…¹‘•€ü€ŸB‡BËB×FB÷FFF0œ€è€ŸBBûBëBÃBßBÃFF0ƒBÿBûBïB÷BûFFF3F8œõô(€€€€€€€€€€ğ½‰ÕÑÑ½¸ø(€€€€€€€€ğ½‘¥Øø((€€€€€€€€ñ‘¥ØØµ•±Í”±…ÍÌô‰ÍÁ…”µä´Øˆø(€€€€€€€€€€ñ‘¥ØØµ™½Èô‰œ¥¸É½ÕÁ•‘MÁ•Ìˆ€é­•äô‰œ¹Ñ¥Ñ±”ˆ±…ÍÌô‰ÍÁ…”µä´Èˆø(€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞµÍ´™½¹ĞµÍ•µ¥‰½±Ñ•áĞµÉ…ä´äÀÀˆùíìœ¹Ñ¥Ñ±”õôğ½‘¥Øø(€€€€€€€€€€€€ñ‘°±…ÍÌô‰‘¥Ù¥‘”µä‘¥Ù¥‘”µÉ…ä´ÄÀÀÉ½Õ¹‘•µá°‰½É‘•È‰½É‘•ÈµÉ…ä´ÈÀÀ‰œµİ¡¥Ñ”ˆø(€€€€€€€€€€€€€€ñ‘¥ØØµ™½Èô‰É½Ü¥¸œ¹É½İÌˆ€é­•äô‰É½Ü¹±…‰•°ˆ±…ÍÌô‰É¥É¥µ½±Ì´È…À´ÌÁà´ÌÁä´ÈÑ•áĞµÍ´ˆø(€€€€€€€€€€€€€€€€ñ‘Ğ±…ÍÌô‰Ñ•áĞµÉ…ä´ÔÀÀˆùíìÉ½Ü¹±…‰•°õôğ½‘Ğø(€€€€€€€€€€€€€€€€ñ‘±…ÍÌô‰™½¹Ğµµ•‘¥Õ´Ñ•áĞµÉ…ä´äÀÀÑ•áĞµÉ¥¡ĞˆùíìÉ½Ü¹Ù…±Õ”õôğ½‘ø(€€€€€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€€€ğ½‘°ø(€€€€€€€€€€ğ½‘¥Øø((€€€€€€€€€€ñ‘¥ØØµ¥˜ôˆ…É½ÕÁ•‘MÁ•Ì¹±•¹Ñ ˆ±…ÍÌô‰Ñ•áĞµÍ´Ñ•áĞµÉ…ä´ÔÀÀˆûB—BÃFBÃBëFB×FBãFFBãBëBàƒB÷BÔƒBßBÃBÿBûBïB÷B×B÷F,¸ğ½‘¥Øø(€€€€€€€€ğ½‘¥Øø(€€€€€€ğ½‘¥Øø(€€€€ğ½Í•Ñ¥½¸ø((€€€€ğ„´´5½‘…°è™Õ±°ÍÁ•Ì€´´ø(€€€€ñQ•±•Á½ÉĞÑ¼ô‰‰½‘äˆø(€€€€€€ñ‘¥ØØµ¥˜ô‰ÍÁ•Í5½‘…±=Á•¸ˆ±…ÍÌô‰™¥á•¥¹Í•Ğ´Àè´ÔÀˆø(€€€€€€€€ñ‘¥Ø±…ÍÌô‰…‰Í½±ÕÑ”¥¹Í•Ğ´À‰œµ‰±…¬¼ĞÀˆ±¥¬ô‰ÍÁ•Í5½‘…±=Á•¸€ô™…±Í”ˆ€¼ø(€€€€€€€€ñ‘¥Ø±…ÍÌô‰…‰Í½±ÕÑ”¥¹Í•Ğ´À™±•à¥Ñ•µÌµ•¹Ñ•È©ÕÍÑ¥™äµ•¹Ñ•ÈÀ´Ğˆø(€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Üµ™Õ±°µ…àµÜ´Íá°µ…àµ µlàÕÙ¡t½Ù•É™±½Üµ¡¥‘‘•¸É½Õ¹‘•´Éá°‰œµİ¡¥Ñ”Í¡…‘½Üµá°ˆø(€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰™±•à¥Ñ•µÌµ•¹Ñ•È©ÕÍÑ¥™äµ‰•Ñİ••¸…À´ÌÀ´Ğ‰½É‘•Èµˆ‰½É‘•ÈµÉ…ä´ÄÀÀˆø(€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞµ‰…Í”™½¹ĞµÍ•µ¥‰½±ˆûB—BÃFBÃBëFB×FBãFFBãBëBàƒFBûBËBÃFBÀğ½‘¥Øø(€€€€€€€€€€€€€€ñ‰ÕÑÑ½¸±…ÍÌô‰Áà´ÈÁä´ÄÉ½Õ¹‘•µ±œ¡½Ù•Èé‰œµÉ…ä´ÄÀÀˆ±¥¬ô‰ÍÁ•Í5½‘…±=Á•¸€ô™…±Í”ˆûŠrTğ½‰ÕÑÑ½¸ø(€€€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰À´Ğ½Ù•É™±½Üµ…ÕÑ¼µ…àµ µm…±Œ àÕÙ ´ØÑÁà¥tÍÁ…”µä´Øˆø(€€€€€€€€€€€€€€ñ‘¥ØØµ™½Èô‰œ¥¸É½ÕÁ•‘MÁ•Ìˆ€é­•äô‰œ¹Ñ¥Ñ±”ˆ±…ÍÌô‰ÍÁ…”µä´Èˆø(€€€€€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞµÍ´™½¹ĞµÍ•µ¥‰½±ˆùíìœ¹Ñ¥Ñ±”õôğ½‘¥Øø(€€€€€€€€€€€€€€€€ñ‘°±…ÍÌô‰‘¥Ù¥‘”µä‘¥Ù¥‘”µÉ…ä´ÄÀÀÉ½Õ¹‘•µá°‰½É‘•È‰½É‘•ÈµÉ…ä´ÈÀÀ‰œµİ¡¥Ñ”ˆø(€€€€€€€€€€€€€€€€€€ñ‘¥ØØµ™½Èô‰É½Ü¥¸œ¹É½İÌˆ€é­•äô‰É½Ü¹±…‰•°ˆ±…ÍÌô‰É¥É¥µ½±Ì´È…À´ÌÁà´ÌÁä´ÈÑ•áĞµÍ´ˆø(€€€€€€€€€€€€€€€€€€€€ñ‘Ğ±…ÍÌô‰Ñ•áĞµÉ…ä´ÔÀÀˆùíìÉ½Ü¹±…‰•°õôğ½‘Ğø(€€€€€€€€€€€€€€€€€€€€ñ‘±…ÍÌô‰™½¹Ğµµ•‘¥Õ´Ñ•áĞµÉ…ä´äÀÀÑ•áĞµÉ¥¡ĞˆùíìÉ½Ü¹Ù…±Õ”õôğ½‘ø(€€€€€€€€€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€€€€€€€ğ½‘°ø(€€€€€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€€€€€ñ‘¥ØØµ¥˜ôˆ…É½ÕÁ•‘MÁ•Ì¹±•¹Ñ ˆ±…ÍÌô‰Ñ•áĞµÍ´Ñ•áĞµÉ…ä´ÔÀÀˆûB—BÃFBÃBëFB×FBãFFBãBëBàƒB÷BÔƒBßBÃBÿBûBïB÷B×B÷F,¸ğ½‘¥Øø(€€€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€ğ½‘¥Øø(€€€€€€ğ½‘¥Øø(€€€€ğ½Q•±•Á½ÉĞø((€€€€ğ„´´I•½µµ•¹‘…Ñ¥½¹Ì€´´ø(€€€€ñÍ•Ñ¥½¸±…ÍÌô‰ÍÁ…”µä´ÌˆØµ¥˜ô‰Í¥µ¥±…ÉA•¹‘¥¹œñğÍ¥µ¥±…È¹±•¹Ñ ˆø(€€€€€€ñ È±…ÍÌô‰Ñ•áĞµ‰…Í”™½¹ĞµÍ•µ¥‰½±ˆûBBûFBûBÛBãBÔƒFBûBËBÃFF,ğ½ Èø((€€€€€€ñ‘¥ØØµ¥˜ô‰Í¥µ¥±…ÉA•¹‘¥¹œˆ±…ÍÌô‰É¥…À´ÌÉ¥µ½±Ì´ÈµéÉ¥µ½±Ì´Ì±œéÉ¥µ½±Ì´Øˆø(€€€€€€€€ñAÉ½‘ÕÑ…É‘M­•±•Ñ½¸Øµ™½Èô‰¸¥¸€Øˆ€é­•äô‰¸ˆ€¼ø(€€€€€€ğ½‘¥Øø((€€€€€€ñ‘¥ØØµ•±Í”±…ÍÌô‰É¥…À´ÌÉ¥µ½±Ì´ÈµéÉ¥µ½±Ì´Ì±œéÉ¥µ½±Ì´Øˆø(€€€€€€€€ñAÉ½‘ÕÑ…ÉØµ™½Èô‰À¥¸Í¥µ¥±…Èˆ€é­•äô‰À¹¥ˆ€éÁÉ½‘ÕĞô‰Àˆ€éµ½‘”ô‰ÁÉ¥•5½‘”ˆ€éÁÉ•™•Ñ ô‰ÑÉÕ”ˆ€¼ø(€€€€€€ğ½‘¥Øø(€€€€ğ½Í•Ñ¥½¸ø((€€€€ğ„´´±Í¼É•½µµ•¹€¡½Ñ¡•È…Ñ•½É¥•Ì¤€´´ø(€€€€ñÍ•Ñ¥½¸±…ÍÌô‰ÍÁ…”µä´ÌˆØµ¥˜ô‰É•½µµ•¹‘•‘A•¹‘¥¹œñğÉ•½µµ•¹‘•¹±•¹Ñ ˆø(€€€€€€ñ È±…ÍÌô‰Ñ•áĞµ‰…Í”™½¹ĞµÍ•µ¥‰½±ˆûB‹BÃBëBÛBÔƒFB×BëBûBóB×B÷BÓFB×Bğğ½ Èø((€€€€€€ñ‘¥ØØµ¥˜ô‰É•½µµ•¹‘•‘A•¹‘¥¹œˆ±…ÍÌô‰É¥…À´ÌÉ¥µ½±Ì´ÈµéÉ¥µ½±Ì´Ì±œéÉ¥µ½±Ì´Ğˆø(€€€€€€€€ñAÉ½‘ÕÑ…É‘M­•±•Ñ½¸Øµ™½Èô‰¸¥¸€Ğˆ€é­•äô‰¸ˆ€¼ø(€€€€€€ğ½‘¥Øø((€€€€€€ñ‘¥ØØµ•±Í”±…ÍÌô‰É¥…À´ÌÉ¥µ½±Ì´ÈµéÉ¥µ½±Ì´Ì±œéÉ¥µ½±Ì´Ğˆø(€€€€€€€€ñAÉ½‘ÕÑ…ÉØµ™½Èô‰À¥¸É•½µµ•¹‘•ˆ€é­•äô‰À¹¥ˆ€éÁÉ½‘ÕĞô‰Àˆ€éµ½‘”ô‰ÁÉ¥•5½‘”ˆ€éÁÉ•™•Ñ ô‰ÑÉÕ”ˆ€¼ø(€€€€€€ğ½‘¥Øø(€€€€ğ½Í•Ñ¥½¸ø((€€€€ğ„´´I•Ù¥•İÌ€´´ø(€€€€ñÍ•Ñ¥½¸€é¥ô‰É•Ù¥•İÍ±%ˆ±…ÍÌô‰ÍÉ½±°µµĞ´ÈĞˆø(€€€€€€ñAÉ½‘ÕÑI•Ù¥•İÍ	…Í¥Œ€éÁÉ½‘ÕĞµ¥ô‰ÁÉ½‘ÕĞ¹¥ˆ€éÁÉ½‘ÕĞµ¹…µ”ô‰ÁÉ½‘ÕĞ¹¹…µ”ˆ€¼ø(€€€€ğ½Í•Ñ¥½¸ø((€€€€ğ„´´5½‰¥±”ÍÑ¥­ä‰Õä‰…È€´´ø(€€€€ñ±¥•¹Ñ=¹±äø(€€€€€€ñ‘¥Ø±…ÍÌô‰±œé¡¥‘‘•¸™¥á•‰½ÑÑ½´´À±•™Ğ´ÀÉ¥¡Ğ´Àè´ĞÀ‰½É‘•ÈµĞ‰½É‘•ÈµÉ…ä´ÈÀÀ‰œµİ¡¥Ñ”¼äÔ‰…­‘É½Àµ‰±ÕÈˆø(€€€€€€€€ñ‘¥Ø±…ÍÌô‰µ…àµÜ´Ùá°µàµ…ÕÑ¼Áà´ĞÁä´Ì™±•à¥Ñ•µÌµ•¹Ñ•È…À´Ìˆø(€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰µ¥¸µÜ´Àˆø(€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞµáÌÑ•áĞµÉ…ä´ÔÀÀˆûB›B×B÷BÀğ½‘¥Øø(€€€€€€€€€€€€ñ‘¥Ø±…ÍÌô‰Ñ•áĞµ‰…Í”™½¹ĞµÍ•µ¥‰½±Ñ•áĞµÍ±…Ñ”´äÀÀ±•…‘¥¹œ´Ôˆø(€€€€€€€€€€€€€íìÁÉ¥•5½‘”€ôôô€ˆÉˆœ€˜˜İ¡½±•Í…±•AÉ¥”€üİ¡½±•Í…±•AÉ¥”€èÉ•Ñ…¥±AÉ¥”õôƒŠ
ô(€€€€€€€€€€€€ğ½‘¥Øø(€€€€€€€€€€ğ½‘¥Øø((€€€€€€€€€€ñ‰ÕÑÑ½¸(€€€€€€€€€€€Øµ¥˜ô‰¥¹…ÉÑEÑä€ôôô€Àˆ(€€€€€€€€€€€ÑåÁ”ô‰‰ÕÑÑ½¸ˆ(€€€€€€€€€€€±…ÍÌô‰µ°µ…ÕÑ¼¥¹±¥¹”µ™±•à¥Ñ•µÌµ•¹Ñ•È©ÕÍÑ¥™äµ•¹Ñ•ÈÉ½Õ¹‘•µá°‰œµÍ±…Ñ”´äÀÀÁà´ÔÁä´ÈÑ•áĞµÍ´™½¹Ğµµ•‘¥Õ´Ñ•áĞµİ¡¥Ñ”‘¥Í…‰±•é½Á…¥Ñä´ØÀ‘¥Í…‰±•éÕÉÍ½Èµ¹½Ğµ…±±½İ•ˆ(€€€€€€€€€€€€é‘¥Í…‰±•ôˆ……¹=É‘•Èñğ…‘‘¥¹Q½…ÉĞˆ(€€€€€€€€€€€±¥¬ô‰…‘‘Q½…ÉĞˆ(€€€€€€€€€€ø(€€€€€€€€€€€íì…¹=É‘•È€ü€ŸBHƒBëBûFBßBãB÷Fœ€è€ŸB{BÛBãBÓBÃB×BğƒBÿBûFFFBÿBïB×B÷BãBÔœõô(€€€€€€€€€€ğ½‰ÕÑÑ½¸ø((€€€€€€€€€€ñ‰ÕÑÑ½¸(€€€€€€€€€€€Øµ•±Í”(€€€€€€€€€€€ÑåÁ”ô‰‰ÕÑÑ½¸ˆ(€€€€€€€€€€€±…ÍÌô‰µ°µ…ÕÑ¼¥¹±¥¹”µ™±•à¥Ñ•µÌµ•¹Ñ•È©ÕÍÑ¥™äµ•¹Ñ•ÈÉ½Õ¹‘•µá°‰½É‘•È‰½É‘•ÈµÉ•´ÈÀÀÑ•áĞµÉ•´ÜÀÀÁà´ÔÁä´ÈÑ•áĞµÍ´™½¹Ğµµ•‘¥Õ´¡½Ù•Èé‰œµÉ•´ÔÀˆ(€€€€€€€€€€€±¥¬ô‰É•µ½Ù•É½µ…ÉĞˆ(€€€€€€€€€€ø(€€€€€€€€€€€ƒBBÓBÃBïBãFF0€¡íì¥¹…ÉÑEÑäõô¤(€€€€€€€€€€ğ½‰ÕÑÑ½¸ø(€€€€€€€€ğ½‘¥Øø(€€€€€€ğ½‘¥Øø(€€€€€€ñ‘¥Ø±…ÍÌô‰±œé¡¥‘‘•¸ ´ÄØˆ€¼ø(€€€€ğ½±¥•¹Ñ=¹±äø(€€ğ½Í•Ñ¥½¸ø(ğ½Ñ•µÁ±…Ñ”ø