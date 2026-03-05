import { useAuthStore } from '~/stores/auth'

export default defineNuxtRouteMiddleware(async () => {
  const auth = useAuthStore()
  auth.bootstrap()

  const getErrorCode = (error: any) =>
    Number(error?.status || error?.statusCode || error?.response?.status || error?.data?.statusCode || 0)

  if (!auth.accessToken) return

  if (!auth.user) {
    try {
      await auth.ensureUser()
    } catch (e: any) {
      const code = getErrorCode(e)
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
