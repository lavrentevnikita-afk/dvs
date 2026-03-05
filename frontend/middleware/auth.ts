export default defineNuxtRouteMiddleware(async (to, from) => {
  const authStore = useAuthStore()
  authStore.bootstrap()

  const getErrorCode = (error: any) =>
    Number(error?.status || error?.statusCode || error?.response?.status || error?.data?.statusCode || 0)

  if (!authStore.accessToken) {
    return navigateTo('/login')
  }

  if (!authStore.user) {
    try {
      await authStore.ensureUser()
    } catch (e: any) {
      const code = getErrorCode(e)
      if (code === 401) {
        return navigateTo('/login')
      }

      // transient network/backend failure: keep session state untouched
      return
    }
  }
})
