<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '~/stores/auth'

definePageMeta({
  layout: false
})

const email = ref('')
const password = ref('')
const loading = ref(false)
const errorMessage = ref('')

const router = useRouter()
const authStore = useAuthStore()

const onSubmit = async () => {
  loading.value = true
  errorMessage.value = ''

  try {
    // логинимся через Pinia-store (он сам сходит на /api/auth/login)
    await authStore.login(email.value, password.value)

    // Определим роль и отправим пользователя в правильный кабинет
    try {
      await authStore.ensureUser({ force: true })
    } catch {
      // если не удалось подтянуть профиль — пусть уйдёт в /account (там разрулим)
    }

    const role = authStore.user?.role
    if (role === 'admin') {
      await router.push('/admin')
      return
    }
    if (role === 'store') {
      await router.push('/')
      return
    }
    if (role === 'manager') {
      await router.push('/admin')
      return
    }

    if (role === 'production') {
      await router.push('/production')
      return
    }

    // после успешного входа — в личный кабинет
    await router.push('/account')
  } catch (err: any) {
    console.error(err)
    errorMessage.value =
      err?.data?.message || 'Неверный email или пароль.'
  } finally {
    loading.value = false
  }
}
</script>


<template>
  <main class="min-h-screen bg-gray-50 flex items-center justify-center px-4">
    <div class="w-full max-w-md">
      <div class="flex justify-center -mt-46 mb-20">
        <img src="/logo.svg" alt="Дальневосточный Сувенир" class="h-20 w-auto" />
      </div>

      <section class="bg-white rounded-card shadow-sm p-6">
      <h1 class="text-xl font-semibold mb-5">Вход</h1>

      <form class="space-y-4" @submit.prevent="onSubmit">
        <BaseInput
          v-model="email"
          type="email"
          label="Email"
          :required="true"
        />

        <BaseInput
          v-model="password"
          type="password"
          label="Пароль"
          :required="true"
        />

        <p v-if="errorMessage" class="text-sm text-red-600">
          {{ errorMessage }}
        </p>

        <BaseButton
          type="submit"
          variant="primary"
          size="lg"
          :loading="loading"
          :disabled="loading"
          full-width
        >
          {{ loading ? 'Входим...' : 'Войти' }}
        </BaseButton>
      </form>
      </section>
    </div>
  </main>
</template>
