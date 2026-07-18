import { getHttpStatus } from '~/utils/app-error'

export default defineNuxtRouteMiddleware(async () => {
  const authStore = useAuthStore()
  authStore.bootstrap()

  if (!authStore.accessToken) {
    return navigateTo('/login')
  }

  if (!authStore.user) {
    try {
      await authStore.ensureUser()
    } catch (e: any) {
      const code = getHttpStatus(e)
      if (code === 401) {
        return navigateTo('/login')
      }

      // transient network/backend failure: keep session state untouched
      return
    }
  }
})
