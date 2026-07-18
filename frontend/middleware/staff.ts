import { useAuthStore } from '~/stores/auth'
import { getHttpStatus } from '~/utils/app-error'

// Доступ: manager и admin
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

  if (auth.user?.role !== 'manager' && auth.user?.role !== 'admin') {
    return navigateTo('/b2b')
  }
})
