import { useAuthStore } from '@/stores/auth'

export default defineNuxtPlugin(async () => {
  const auth = useAuthStore()
  auth.bootstrap()

  if (!auth.accessToken || auth.user) return

  try {
    await auth.ensureUser()
  } catch {
    // no-op: keep token, route guards will decide access per-page
  }
})