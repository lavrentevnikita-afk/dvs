import { ref } from 'vue'

type CacheEntry<T> = {
  data: T
  timestamp: number
}

type FetchListParams<T> = {
  key: string
  fetcher: (signal: AbortSignal) => Promise<T>
  force?: boolean
  getErrorMessage?: (error: any) => string
}

export function useAdminListFetch<T>(options?: { cacheTimeMs?: number }) {
  const cacheTimeMs = options?.cacheTimeMs ?? 30_000
  const loading = ref(false)
  const error = ref<string | null>(null)

  const cache = new Map<string, CacheEntry<T>>()
  let abortController: AbortController | null = null
  let requestId = 0

  async function fetchList(params: FetchListParams<T>): Promise<T | null> {
    const force = params.force ?? false
    const cached = cache.get(params.key)
    const now = Date.now()

    if (!force && cached && now - cached.timestamp <= cacheTimeMs) {
      error.value = null
      return cached.data
    }

    if (abortController) abortController.abort()
    abortController = new AbortController()
    const currentRequestId = ++requestId

    loading.value = true
    error.value = null

    try {
      const data = await params.fetcher(abortController.signal)
      if (currentRequestId !== requestId) return null
      cache.set(params.key, { data, timestamp: Date.now() })
      return data
    } catch (e: any) {
      if (e?.name === 'AbortError') return null
      if (currentRequestId === requestId) {
        error.value = params.getErrorMessage ? params.getErrorMessage(e) : (e?.data?.message || 'Не удалось загрузить данные')
      }
      return null
    } finally {
      if (currentRequestId === requestId) loading.value = false
    }
  }

  function clearCache() {
    cache.clear()
  }

  return {
    loading,
    error,
    fetchList,
    clearCache,
  }
}
