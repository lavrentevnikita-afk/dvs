<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useAuthStore } from '~/stores/auth'
import { useCityStore } from '~/stores/city'
import { useToast } from '~/composables/useToast'

definePageMeta({
  middleware: 'auth',
})

const authStore = useAuthStore()
authStore.initFromStorage()

const cityStore = useCityStore()
const config = useRuntimeConfig()
const toast = useToast()

const profileForm = ref({
  name: authStore.user?.name || '',
  email: authStore.user?.email || '',
  phone: authStore.user?.phone || '',
  city: authStore.user?.city || '',
  address: authStore.user?.address || '',
})

const selectedCityCode = ref('')

const cityOptions = computed(() => cityStore.cities || [])

function cityLabel(city: any) {
  const shortName = String(city?.shortName || city?.name || '').trim()
  const fullName = String(city?.fullName || city?.name || '').trim()
  if (shortName && fullName && shortName !== fullName) return `${shortName} — ${fullName}`
  return shortName || fullName || String(city?.code || '')
}

const passwordForm = ref({
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
})

const updatingProfile = ref(false)
const changingPassword = ref(false)

function resolveUserFromResponse(payload: any) {
  return payload?.user ?? payload
}

async function syncCitySelectionFromProfile() {
  await cityStore.init()
  const candidate = profileForm.value.city || authStore.user?.city || cityStore.code || ''
  const resolved = cityStore.resolveCity(candidate)
  selectedCityCode.value = resolved?.code || ''
}

const updateProfile = async () => {
  updatingProfile.value = true
  try {
    const payload = await $fetch('/api/auth/profile', {
      method: 'PATCH',
      baseURL: config.public.apiBaseUrl,
      headers: {
        Authorization: `Bearer ${authStore.accessToken}`,
      },
      body: {
        ...profileForm.value,
        city: selectedCityCode.value || null,
      },
    })

    const updatedUser = resolveUserFromResponse(payload) as any
    authStore.user = updatedUser

    const nextCityCode = selectedCityCode.value || updatedUser?.city || null
    await cityStore.setCity(nextCityCode)

    profileForm.value.city = nextCityCode || ''

    toast.success('Профиль успешно обновлен')
  } catch (err: any) {
    toast.error(err?.data?.message || 'Ошибка обновления профиля')
  } finally {
    updatingProfile.value = false
  }
}

const changePassword = async () => {
  if (passwordForm.value.newPassword !== passwordForm.value.confirmPassword) {
    toast.error('Пароли не совпадают')
    return
  }

  changingPassword.value = true
  try {
    await $fetch('/api/auth/change-password', {
      method: 'POST',
      baseURL: config.public.apiBaseUrl,
      headers: {
        Authorization: `Bearer ${authStore.accessToken}`,
      },
      body: {
        currentPassword: passwordForm.value.currentPassword,
        newPassword: passwordForm.value.newPassword,
      },
    })

    toast.success('Пароль успешно изменен')
    passwordForm.value = {
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
    }
  } catch (err: any) {
    toast.error(err?.data?.message || 'Ошибка изменения пароля')
  } finally {
    changingPassword.value = false
  }
}

watch(
  () => authStore.user,
  async (user) => {
    profileForm.value = {
      name: user?.name || '',
      email: user?.email || '',
      phone: user?.phone || '',
      city: user?.city || '',
      address: user?.address || '',
    }
    await syncCitySelectionFromProfile()
  },
  { immediate: true },
)

onMounted(async () => {
  await syncCitySelectionFromProfile()
})

useHead({
  title: 'Редактирование профиля',
})
</script>

<template>
  <section class="max-w-5xl mx-auto px-4 py-8 space-y-6">
    <nav class="flex items-center gap-2 text-sm text-slate-500">
      <NuxtLink to="/account" class="hover:text-slate-900 transition">Личный кабинет</NuxtLink>
      <span>→</span>
      <span class="text-slate-900">Редактирование профиля</span>
    </nav>

    <h1 class="text-2xl sm:text-3xl font-semibold text-slate-900">Редактирование профиля</h1>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div class="bg-white rounded-2xl border border-slate-200 p-6">
        <h2 class="text-lg font-semibold mb-4">Основная информация</h2>
        <form @submit.prevent="updateProfile" class="space-y-4">
          <BaseInput
            v-model="profileForm.name"
            type="text"
            label="Имя"
            placeholder="Ваше имя"
          />

          <BaseInput
            v-model="profileForm.email"
            type="email"
            label="Email"
            placeholder="your@email.com"
          />

          <BaseInput
            v-model="profileForm.phone"
            type="tel"
            label="Телефон"
            placeholder="+7 (999) 123-45-67"
          />

          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">Город</label>
            <select
              v-model="selectedCityCode"
              class="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white focus:ring-2 focus:ring-primary focus:border-transparent"
            >
              <option value="">Не выбран</option>
              <option v-for="city in cityOptions" :key="city.code" :value="city.code">
                {{ cityLabel(city) }}
              </option>
            </select>
            <p class="mt-1 text-xs text-slate-500">
              Выбранный город используется в хедере и влияет на доступность товаров.
            </p>
          </div>

          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">Адрес доставки</label>
            <textarea
              v-model="profileForm.address"
              rows="3"
              class="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
              placeholder="Улица, дом, квартира"
            />
          </div>

          <BaseButton
            type="submit"
            variant="primary"
            size="lg"
            :loading="updatingProfile"
            :disabled="updatingProfile"
            full-width
          >
            {{ updatingProfile ? 'Сохранение...' : 'Сохранить изменения' }}
          </BaseButton>
        </form>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200 p-6">
        <h2 class="text-lg font-semibold mb-4">Смена пароля</h2>
        <form @submit.prevent="changePassword" class="space-y-4">
          <BaseInput
            v-model="passwordForm.currentPassword"
            type="password"
            label="Текущий пароль"
            placeholder="••••••••"
          />

          <BaseInput
            v-model="passwordForm.newPassword"
            type="password"
            label="Новый пароль"
            placeholder="••••••••"
            hint="Минимум 8 символов, заглавные и строчные буквы, цифры"
          />

          <BaseInput
            v-model="passwordForm.confirmPassword"
            type="password"
            label="Подтвердите новый пароль"
            placeholder="••••••••"
          />

          <BaseButton
            type="submit"
            variant="primary"
            size="lg"
            :loading="changingPassword"
            :disabled="changingPassword || !passwordForm.currentPassword || !passwordForm.newPassword || passwordForm.newPassword !== passwordForm.confirmPassword"
            full-width
          >
            {{ changingPassword ? 'Изменение...' : 'Изменить пароль' }}
          </BaseButton>
        </form>
      </div>
    </div>
  </section>
</template>
