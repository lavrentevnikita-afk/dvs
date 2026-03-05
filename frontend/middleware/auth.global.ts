import { defineNuxtRouteMiddleware, navigateTo } from '#app'
import { useAuthStore } from '~/stores/auth'

function getErrorCode(error: any): number {
  return Number(
    error?.status ||
    error?.statusCode ||
    error?.response?.status ||
    error?.data?.statusCode ||
    0
  )
}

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
      const code = getErrorCode(error)
      if (code === 401) {
        return navigateTo('/login')
      }
    }
  }
})
