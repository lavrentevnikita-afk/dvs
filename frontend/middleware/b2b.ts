import { useAuthStore } from '~/stores/auth'

export default defineNuxtRouteMiddleware(async () => {
  const auth = useAuthStore()
  auth.bootstrap()

  const getErrorCode = (error: any) =>
    Number(error?.status || error?.statusCode || error?.response?.status || error?.data?.statusCode || 0)

  if (!auth.isAuthenticated) {
    return navigateTo('/login')
  }

  // подтянем актуального юзера (роль), если его нет в состоянии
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

  // Жёсткое разделение layout-ов:
  // - B2B: только store
  // - Staff (admin/manager) живут в /admin
  if (auth.user?.role === 'admin' || auth.user?.role === 'manager') {
    return navigateTo('/admin')
  }

  if (auth.user?.role !== 'store') {
    // не магазин — не пускаем в B2B
    return navigateTo('/')
  }
  // store — разрешаем доступ
})
