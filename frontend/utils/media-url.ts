export function resolveMediaUrl(input: string | null | undefined, apiBaseUrl?: string): string {
  const value = String(input || '').trim()
  if (!value) return ''

  if (value.startsWith('data:') || value.startsWith('blob:')) return value

  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value)
      if (parsed.pathname.startsWith('/uploads/')) {
        return `${parsed.pathname}${parsed.search}${parsed.hash}`
      }
      return value
    } catch {
      return value
    }
  }

  if (value.startsWith('/uploads/')) return value
  if (value.startsWith('uploads/')) return `/${value}`

  if (value.startsWith('/')) {
    return apiBaseUrl ? `${apiBaseUrl}${value}` : value
  }

  return apiBaseUrl ? `${apiBaseUrl}/${value}` : value
}
