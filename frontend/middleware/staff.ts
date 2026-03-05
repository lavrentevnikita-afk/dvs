import { useAuthStore } from '~/stores/auth'

// Доступ: manager и admin
export default defineNuxtRouteMiddleware(async () => {
  const auth = useAuthStore()
  auth.bootstrap()

  const getErrorCode = (error: any) =>
    Number(error?.status || error?.statusCode || error?.response?.status || error?.data?.statusCode || 0)

  if (!auth.isAuthenticated) {
    return navigateTo('/login')
  }

  if (!auth.user) {
    try {
      await auth.ensureUser()
    } catch (e: any) {
      const code = getErrorCode(e)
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
