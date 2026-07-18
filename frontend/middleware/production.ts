import { useAuthStore } from '~/stores/auth'
import { getHttpStatus } from '~/utils/app-error'

// Доступ: production (и admin для отладки)
export default defineNuxtRouteMiddleware(async () => {
  const auth = useAuthStore()
  auth.bootstrap()

  if (!auth.isAuthenticated) {
    return navigateTo('/login')
  }

  if (!auth.user) {
    try {
      await auth.ensureUser()
    } catch (e: any) {
      const code = getHttpStatus(e)
      if (code === 401) {
        return navigateTo('/login')
      }

      return
    }
  }

  if (auth.user?.role !== 'production' && auth.user?.role !== 'admin') {
    // магазины -> b2b, остальные -> главная
    if (auth.user?.role === 'store') return navigateTo('/b2b')
    if (auth.user?.role === 'manager') return navigateTo('/admin')
    return navigateTo('/')
  }
})
