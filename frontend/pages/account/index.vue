<template>
  <section class="max-w-6xl mx-auto px-4 py-8 space-y-6">
    <div class="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
      <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div class="text-sm text-slate-500">Личный кабинет</div>
          <h1 class="mt-1 text-2xl font-semibold text-slate-900">{{ user?.name || 'Профиль' }}</h1>
          <p class="mt-1 text-sm text-slate-600">{{ user?.email || '—' }}</p>
        </div>
        <div class="flex items-center gap-2">
          <span
            class="inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold"
            :class="
              user?.role === 'store'
                ? 'border-amber-200 bg-amber-50 text-amber-800'
                : user?.role === 'manager'
                ? 'border-sky-200 bg-sky-50 text-sky-800'
                : 'border-slate-200 bg-slate-50 text-slate-700'
            "
          >
            {{ roleLabel }}
          </span>
          <NuxtLink
            v-if="user?.role === 'admin'"
            to="/admin"
            class="inline-flex items-center rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            Админ-панель
          </NuxtLink>
        </div>
      </div>
    </div>

    <div v-if="!user" class="rounded-2xl border border-slate-200 bg-white p-6">
      <p class="text-slate-700">Вы не авторизованы.</p>
      <NuxtLink
        to="/login"
        class="mt-4 inline-flex items-center rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
      >
        Войти
      </NuxtLink>
    </div>

    <template v-else>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <NuxtLink
          to="/account/orders"
          class="group rounded-2xl border border-slate-200 bg-white p-5 hover:border-slate-300 hover:shadow-sm transition"
        >
          <div class="flex items-center justify-between">
            <div>
              <div class="text-base font-semibold text-slate-900">Мои заказы</div>
              <div class="mt-1 text-sm text-slate-600">История покупок и статусы</div>
            </div>
            <div class="text-xl">📦</div>
          </div>
        </NuxtLink>

        <NuxtLink
          to="/account/profile"
          class="group rounded-2xl border border-slate-200 bg-white p-5 hover:border-slate-300 hover:shadow-sm transition"
        >
          <div class="flex items-center justify-between">
            <div>
              <div class="text-base font-semibold text-slate-900">Профиль</div>
              <div class="mt-1 text-sm text-slate-600">Редактировать данные аккаунта</div>
            </div>
            <div class="text-xl">👤</div>
          </div>
        </NuxtLink>
      </div>

      <div class="rounded-2xl border border-slate-200 bg-white p-6">
        <div class="text-base font-semibold text-slate-900">Информация о профиле</div>
        <div class="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div>
            <div class="text-slate-500">Имя</div>
            <div class="mt-1 font-medium text-slate-900">{{ user.name || '—' }}</div>
          </div>
          <div>
            <div class="text-slate-500">Email</div>
            <div class="mt-1 font-medium text-slate-900">{{ user.email || '—' }}</div>
          </div>
          <div v-if="user.phone">
            <div class="text-slate-500">Телефон</div>
            <div class="mt-1 font-medium text-slate-900">{{ user.phone }}</div>
          </div>
          <div v-if="user.city">
            <div class="text-slate-500">Город</div>
            <div class="mt-1 font-medium text-slate-900">{{ user.city }}</div>
          </div>
        </div>
      </div>

      <div v-if="ordersInTransit.length" class="rounded-2xl border border-blue-200 bg-blue-50/50 p-6">
        <div class="flex items-center justify-between gap-3">
          <div class="text-base font-semibold text-slate-900">Заказы в пути</div>
          <div class="text-sm text-blue-700">{{ ordersInTransit.length }} {{ pluralize(ordersInTransit.length, 'заказ', 'заказа', 'заказов') }}</div>
        </div>
        <div class="mt-4 space-y-3">
          <NuxtLink
            v-for="order in ordersInTransit"
            :key="order.id"
            :to="`/account/orders?id=${order.id}`"
            class="block rounded-xl border border-blue-100 bg-white p-4 hover:shadow-sm transition"
          >
            <div class="flex items-center justify-between gap-3">
              <div>
                <div class="font-semibold text-slate-900">Заказ #{{ order.id }}</div>
                <div class="mt-0.5 text-sm text-slate-600">{{ formatDate(order.createdAt) }}</div>
              </div>
              <div class="text-right">
                <div class="font-semibold text-slate-900">{{ formatMoney(order.totalPrice) }} ₽</div>
                <span class="mt-1 inline-flex items-center rounded-full px-2 py-1 text-xs font-medium" :class="statusClass(order.status)">
                  {{ statusLabel(order.status) }}
                </span>
              </div>
            </div>
          </NuxtLink>
        </div>
      </div>

      <div v-if="recentlyViewed.length" class="rounded-2xl border border-slate-200 bg-white p-6">
        <div class="flex items-center justify-between gap-3">
          <div class="text-base font-semibold text-slate-900">Вы смотрели</div>
          <NuxtLink to="/catalog" class="text-sm text-slate-700 hover:underline">Смотреть все</NuxtLink>
        </div>
        <div class="mt-4 flex gap-3 overflow-x-auto pb-1">
          <NuxtLink
            v-for="product in recentlyViewed.slice(0, 8)"
            :key="product.id"
            :to="`/product/${product.slug ?? product.id}`"
            class="w-28 shrink-0"
          >
            <div class="h-28 w-28 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
              <img
                v-if="product.imageUrl"
                :src="product.imageUrl"
                :alt="product.name"
                class="h-full w-full object-cover"
              />
              <div v-else class="flex h-full items-center justify-center text-xs text-slate-400">Фото</div>
            </div>
            <div class="mt-2 truncate text-sm text-slate-700">{{ product.name }}</div>
            <div class="text-sm font-semibold text-slate-900">{{ formatMoney(product.retailPrice) }} ₽</div>
          </NuxtLink>
        </div>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'

definePageMeta({
  middleware: 'auth'
})

const authStore = useAuthStore()
authStore.initFromStorage()
const config = useRuntimeConfig()

const user = computed(() => authStore.user)

const roleLabel = computed(() => {
  const role = user.value?.role
  if (role === 'store') return 'Магазин'
  if (role === 'manager') return 'Менеджер'
  if (role === 'admin') return 'Администратор'
  return 'Розница'
})

// Заказы пользователя
const orders = ref<any[]>([])
const loadingOrders = ref(false)

async function loadOrders() {
  if (!authStore.accessToken) return
  loadingOrders.value = true
  try {
    const res = await $fetch<any>('/api/orders/my', {
      baseURL: config.public.apiBaseUrl,
      headers: { Authorization: `Bearer ${authStore.accessToken}` },
      query: { limit: 20 },
    })
    orders.value = res?.orders || []
  } catch {
    orders.value = []
  } finally {
    loadingOrders.value = false
  }
}

// Заказы в пути (статусы: processing, ready, shipped)
const ordersInTransit = computed(() => {
  return orders.value.filter(o => ['processing', 'ready', 'shipped', 'in_work'].includes(o.status))
})

// История просмотров (из composable)
const { items: recentlyViewed, load: loadRecentlyViewed } = useRecentlyViewed()

// Helpers
function pluralize(n: number, one: string, few: string, many: string) {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few
  return many
}

function formatDate(d: string) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('ru-RU')
}

function formatMoney(v: any) {
  return Number(v || 0).toLocaleString('ru-RU')
}

function statusLabel(s: string) {
  const map: Record<string, string> = {
    new: 'Новый',
    processing: 'В обработке',
    in_work: 'В работе',
    ready: 'Готов',
    shipped: 'Отправлен',
    delivered: 'Доставлен',
    cancelled: 'Отменён',
  }
  return map[s] || s
}

function statusClass(s: string) {
  if (s === 'delivered') return 'bg-green-100 text-green-800'
  if (s === 'shipped') return 'bg-blue-100 text-blue-800'
  if (s === 'cancelled') return 'bg-red-100 text-red-800'
  return 'bg-slate-100 text-slate-700'
}

onMounted(() => {
  loadOrders()
  loadRecentlyViewed()
})
</script>
