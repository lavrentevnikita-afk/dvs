import { computed, ref, watch, type Ref } from 'vue'
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router'

type QueryValue = string | number | boolean | null | undefined

type QueryField<T> = {
  ref: Ref<T>
  defaultValue: T
  parse?: (raw: string | undefined) => T
  serialize?: (value: T) => string | undefined
}

function normalizeQueryValue(value: QueryValue): string | undefined {
  if (value === null || typeof value === 'undefined') return undefined
  if (typeof value === 'boolean') return value ? '1' : undefined
  const text = String(value).trim()
  return text ? text : undefined
}

function readQueryRaw(route: RouteLocationNormalizedLoaded, key: string): string | undefined {
  const raw = route.query[key]
  if (Array.isArray(raw)) {
    const value = raw[raw.length - 1]
    return value == null ? undefined : String(value)
  }
  if (typeof raw === 'undefined' || raw === null) return undefined
  return String(raw)
}

export function useDebouncedRef<T>(source: Ref<T>, delay = 300) {
  const debounced = ref(source.value) as Ref<T>
  let timer: ReturnType<typeof setTimeout> | undefined

  watch(source, (value) => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      debounced.value = value
    }, delay)
  })

  return debounced
}

export function useAdminPagination<T>(rows: Readonly<Ref<T[]>>, options?: { initialPage?: number; initialPerPage?: number }) {
  const page = ref(options?.initialPage ?? 1)
  const perPage = ref(options?.initialPerPage ?? 20)

  const totalItems = computed(() => rows.value.length)
  const totalPages = computed(() => Math.max(1, Math.ceil(totalItems.value / Math.max(1, perPage.value))))

  const paginatedRows = computed(() => {
    const safePage = Math.min(Math.max(1, page.value), totalPages.value)
    const start = (safePage - 1) * perPage.value
    return rows.value.slice(start, start + perPage.value)
  })

  watch([totalPages, page], () => {
    if (page.value > totalPages.value) page.value = totalPages.value
    if (page.value < 1) page.value = 1
  })

  return {
    page,
    perPage,
    totalItems,
    totalPages,
    paginatedRows,
  }
}

export function useAdminTableState<T>(
  rows: Readonly<Ref<T[]>>,
  options?: { searchRef?: Ref<string>; searchDelay?: number; initialPage?: number; initialPerPage?: number },
) {
  const pagination = useAdminPagination(rows, {
    initialPage: options?.initialPage,
    initialPerPage: options?.initialPerPage,
  })

  const debouncedSearch = options?.searchRef ? useDebouncedRef(options.searchRef, options.searchDelay ?? 300) : null

  return {
    ...pagination,
    debouncedSearch,
  }
}

export function useAdminQuerySync(
  route: RouteLocationNormalizedLoaded,
  router: Router,
  fields: Record<string, QueryField<any>>,
) {
  const syncingFromRoute = ref(false)

  const applyRouteToRefs = () => {
    syncingFromRoute.value = true
    for (const [key, field] of Object.entries(fields)) {
      const raw = readQueryRaw(route, key)
      if (typeof raw === 'undefined') {
        field.ref.value = field.defaultValue
        continue
      }
      field.ref.value = field.parse ? field.parse(raw) : (raw as any)
    }
    syncingFromRoute.value = false
  }

  const syncRefsToRoute = async () => {
    if (syncingFromRoute.value) return

    const nextQuery: Record<string, any> = { ...route.query }
    let changed = false

    for (const [key, field] of Object.entries(fields)) {
      const serialized = field.serialize ? field.serialize(field.ref.value) : normalizeQueryValue(field.ref.value)
      const current = readQueryRaw(route, key)

      if (typeof serialized === 'undefined') {
        if (typeof current !== 'undefined') {
          delete nextQuery[key]
          changed = true
        }
        continue
      }

      if (current !== serialized) {
        nextQuery[key] = serialized
        changed = true
      }
    }

    if (changed) await router.replace({ query: nextQuery })
  }

  watch(
    () => route.query,
    () => {
      applyRouteToRefs()
    },
    { immediate: true },
  )

  watch(
    Object.values(fields).map((field) => field.ref),
    () => {
      syncRefsToRoute()
    },
  )

  return {
    syncingFromRoute,
  }
}
