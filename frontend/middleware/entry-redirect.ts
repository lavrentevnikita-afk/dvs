import { useAuthStore } from '~/stores/auth'
import { getHttpStatus } from '~/utils/app-error'

export default defineNuxtRouteMiddleware(async () => {
  const auth = useAuthStore()
  auth.bootstrap()

  if (!auth.accessToken) return

  if (!auth.user) {
    try {
      await auth.ensureUser()
    } catch (e: any) {
      const code = getHttpStatus(e)
      if (code === 401) {
        return
      }

      return
    }
  }

  const role = auth.user?.role
  if (role === 'admin' || role === 'manager') return navigateTo('/admin')
  if (role === 'production') return navigateTo('/admin/production')
  if (role === 'store') return navigateTo('/b2b')
})
