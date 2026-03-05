import { defineStore } from 'pinia'
import { useCookie, useRuntimeConfig } from '#app'

export interface StoreContext {
  discountPercent: number
  status?: string
  moderationNote?: string | null
}

export interface AuthUser {
  id: number
  name: string
  email: string
  role?: 'customer' | 'store' | 'manager' | 'production' | 'admin'
  phone?: string | null
  city?: string | null
  address?: string | null
  createdAt: string
}

interface AuthState {
  user: AuthUser | null
  accessToken: string | null
  initialized: boolean
  storeContext: StoreContext | null
}

const STORAGE_KEY = 'dvsouvenir_auth'
const TOKEN_STORAGE_KEY = 'dvsouvenir_auth_token'
const USER_STORAGE_KEY = 'dvsouvenir_auth_user'
const TOKEN_COOKIE_KEY = 'dvsouvenir_auth_token'

function getErrorCode(error: any): number {
  return Number(
    error?.status ||
    error?.statusCode ||
    error?.response?.status ||
    error?.data?.statusCode ||
    0
  )
}

export const useAuthStore = defineStore('auth', {
  state: (): AuthState => ({
    user: null,
    accessToken: null,
    initialized: false,
    storeContext: null,
  }),
  getters: {
    isAuthenticated: (state) => !!state.accessToken,
  },
  actions: {
    initFromStorage() {
      this.bootstrap()
    },

    bootstrap() {
      if (this.initialized) return

      const tokenCookie = useCookie<string | null>(TOKEN_COOKIE_KEY, {
        sameSite: 'lax',
        secure: false,
      })

      let restoredToken: string | null = tokenCookie.value ?? null
      let restoredUser: AuthUser | null = null

      if (process.client) {
        const rawToken = window.localStorage.getItem(TOKEN_STORAGE_KEY)
        const rawUser = window.localStorage.getItem(USER_STORAGE_KEY)

        if (!restoredToken && rawToken) {
          restoredToken = rawToken
        }

        if (rawUser) {
          try {
            restoredUser = JSON.parse(rawUser) as AuthUser
          } catch {
            restoredUser = null
          }
        }

        if (!restoredToken) {
          const raw = window.localStorage.getItem(STORAGE_KEY)
          if (raw) {
            try {
              const parsed = JSON.parse(raw) as {
                user?: AuthUser | null
                accessToken?: string | null
              }
              restoredToken = parsed.accessToken ?? null
              restoredUser = parsed.user ?? restoredUser
            } catch {
              // ignore broken legacy payload
            }
          }
        }
      }

      this.accessToken = restoredToken
      this.user = restoredUser

      if (this.accessToken) {
        tokenCookie.value = this.accessToken
      }

      this.initialized = true
    },

    persist() {
      const tokenCookie = useCookie<string | null>(TOKEN_COOKIE_KEY, {
        sameSite: 'lax',
        secure: false,
      })

      if (!this.accessToken) {
        tokenCookie.value = null
        if (process.client) {
          window.localStorage.removeItem(TOKEN_STORAGE_KEY)
          window.localStorage.removeItem(USER_STORAGE_KEY)
          window.localStorage.removeItem(STORAGE_KEY)
        }
        return
      }

      tokenCookie.value = this.accessToken

      if (process.client) {
        window.localStorage.setItem(TOKEN_STORAGE_KEY, this.accessToken)
        if (this.user) {
          window.localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(this.user))
        } else {
          window.localStorage.removeItem(USER_STORAGE_KEY)
        }

        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            user: this.user,
            accessToken: this.accessToken,
          })
        )
      }
    },

    setSession(payload: { user: AuthUser; accessToken: string }) {
      this.user = payload.user
      this.accessToken = payload.accessToken
      this.persist()
    },

    clearSession() {
      this.user = null
      this.accessToken = null
      this.storeContext = null
      this.persist()
    },

    async login(email: string, password: string) {
      const config = useRuntimeConfig()
      const apiBaseUrl = process.server
        ? (config as any).apiBaseUrl
        : (config.public as any).apiBaseUrl

      const { accessToken, user } = await $fetch<{
        accessToken: string
        user: AuthUser
      }>('/api/auth/login', {
        method: 'POST',
        baseURL: apiBaseUrl,
        body: { email, password },
      })

      this.setSession({ accessToken, user })

      if (user?.role === 'store') {
        try {
          await this.fetchStoreContext()
        } catch {
          // non-blocking
        }
      }
    },

    async register(name: string, email: string, password: string) {
      const config = useRuntimeConfig()
      const apiBaseUrl = process.server
        ? (config as any).apiBaseUrl
        : (config.public as any).apiBaseUrl

      const { accessToken, user } = await $fetch<{
        accessToken: string
        user: AuthUser
      }>('/api/auth/register', {
        method: 'POST',
        baseURL: apiBaseUrl,
        body: { name, email, password },
      })

      this.setSession({ accessToken, user })
    },

    async fetchMe() {
      if (!this.accessToken) return

      const config = useRuntimeConfig()
      const apiBaseUrl = process.server
        ? (config as any).apiBaseUrl
        : (config.public as any).apiBaseUrl

      const { user } = await $fetch<{ user: AuthUser }>('/api/auth/me', {
        baseURL: apiBaseUrl,
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
        },
      })

      this.user = user

      // Если это магазин — подтянем скидку/контекст магазина
      if (this.user?.role === 'store') {
        try {
          await this.fetchStoreContext()
        } catch {
          // не критично
        }
      } else {
        this.storeContext = null
      }

      this.persist()
    },

    async ensureUser(options?: { force?: boolean }) {
      this.bootstrap()

      if (!this.accessToken) {
        return false
      }

      if (!options?.force && this.user) {
        return true
      }

      try {
        await this.fetchMe()
        return !!this.user
      } catch (error: any) {
        const code = getErrorCode(error)
        if (code === 401) {
          this.clearSession()
        }
        throw error
      }
    },

    async fetchStoreContext() {
      if (!this.accessToken) return
      const config = useRuntimeConfig()
      const apiBaseUrl = process.server
        ? (config as any).apiBaseUrl
        : (config.public as any).apiBaseUrl

      const data = await $fetch<any>('/api/b2b/me', {
        baseURL: apiBaseUrl,
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
        },
      })

      const discountPercent = Number(data?.storeProfile?.discountPercent ?? 0)
      const status = data?.storeProfile?.status || 'lead'
      const moderationNote = data?.storeProfile?.moderationNote || null
      this.storeContext = { discountPercent, status, moderationNote }
    },

    logout() {
      this.clearSession()
    },
  },
})
