import { defineNuxtRouteMiddleware, navigateTo } from '#app'
import { useAuthStore } from '~/stores/auth'
import { getHttpStatus } from '~/utils/app-error'

export default defineNuxtRouteMiddleware(async (to) => {
  // Не защищаем страницу логина
  if (to.path === '/login') return

  const authStore = useAuthStore()
  authStore.bootstrap()

  if (!authStore.accessToken) {
    return
  }

  if (!authStore.user) {
    try {
      await authStore.ensureUser()
    } catch (error: any) {
      const code = getHttpStatus(error)
      if (code === 401) {
        return navigateTo('/login')
      }
    }
  }
})
