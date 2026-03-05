<script setup lang="ts">
import { computed, ref } from 'vue'
import { navigateTo, useRuntimeConfig } from 'nuxt/app'
import { useCartStore } from '../stores/cart'
import { useAuthStore } from '../stores/auth'

const props = defineProps<{
  order: {
    id: number
    totalPrice: string
    discountPercent: number
    status: string
    items: Array<{
      productId: number
      name: string
      quantity: number
      price: string
    }>
    createdAt: string
  }
}>()

const cartStore = useCartStore()
const authStore = useAuthStore()
const config = useRuntimeConfig()

const localStatus = ref(props.order.status)
const confirming = ref(false)

const statuses: Record<string, string> = {
  new: 'Новый',
  processing: 'В обработке',
  ready: 'Готов',
  shipped: 'Отгружен',
  delivered: 'Доставлен',
  cancelled: 'Отменен',
}

const variants: Record<string, string> = {
  new: 'info',
  processing: 'warning',
  ready: 'success',
  shipped: 'info',
  delivered: 'success',
  cancelled: 'danger',
}

const statusText = computed(() => statuses[localStatus.value] || localStatus.value)
const statusVariant = computed(() => variants[localStatus.value] || 'neutral')

const formattedDate = computed(() => {
  if (!props.order.createdAt) return ''
  const date = new Date(props.order.createdAt)
  return date.toLocaleDateString('ru-RU', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
})

const formattedPrice = computed(() => {
  if (!props.order.totalPrice) return ''
  return Number(props.order.totalPrice).toLocaleString('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
})

const itemsPreview = computed(() => {
  const items = props.order.items || []
  if (items.length === 0) return 'Нет товаров'
  const first2 = items.slice(0, 2)
  const names = first2.map((item) => `${item.name} (${item.quantity} шт.) — ${item.price} ₽`)
  if (items.length > 2) return `${names.join(', ')} и еще ${items.length - 2}...`
  return names.join(', ')
})

const goToOrderDetails = () => navigateTo(`/order/${props.order.id}`)

const confirmReceived = async () => {
  if (confirming.value) return
  confirming.value = true
  try {
    const response = await fetch(`${(config.public as any).apiBaseUrl}/api/orders/${props.order.id}/confirm-received`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${authStore.accessToken}`,
        'Content-Type': 'application/json',
      },
    })
    if (!response.ok) throw new Error('Ошибка подтверждения получения заказа')

    const orderResp = await fetch(`${(config.public as any).apiBaseUrl}/api/orders/${props.order.id}`, {
      headers: {
        Authorization: `Bearer ${authStore.accessToken}`,
        'Content-Type': 'application/json',
      },
    })

    if (orderResp.ok) {
      const updatedOrder = await orderResp.json()
      localStatus.value = updatedOrder.status || 'delivered'
    } else {
      localStatus.value = 'delivered'
    }
  } catch {
    alert('Не удалось подтвердить получение заказа')
  } finally {
    confirming.value = false
  }
}

const repeatOrder = () => {
  for (const item of props.order.items || []) {
    cartStore.addItem(
      {
        id: item.productId,
        name: item.name,
        price: Number(item.price),
      },
      item.quantity,
    )
  }
  navigateTo('/cart')
}
</script>

<template>
  <div class="rounded-xl border border-slate-200 bg-white p-4 transition-shadow hover:shadow-md md:p-6">
    <div class="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
      <div class="flex-1">
        <div class="mb-2 flex items-center gap-3">
          <h3 class="text-base font-semibold md:text-lg">Заказ #{{ props.order.id }}</h3>
          <BaseBadge :variant="statusVariant" size="sm">{{ statusText }}</BaseBadge>
        </div>
        <p class="text-sm text-gray-600">{{ formattedDate }}</p>
        <p class="mt-3 text-sm text-gray-700">{{ itemsPreview }}</p>
      </div>

      <div class="flex flex-col gap-3 md:items-end">
        <div class="text-left md:text-right">
          <p class="text-xl font-bold text-gray-900 md:text-2xl">{{ formattedPrice }} ₽</p>
          <p v-if="props.order.discountPercent > 0" class="text-sm text-green-600">
            Скидка {{ props.order.discountPercent }}%
          </p>
        </div>

        <div class="flex flex-wrap gap-2">
          <BaseButton @click="goToOrderDetails" size="sm">Подробнее</BaseButton>
          <BaseButton
            v-if="localStatus === 'shipped' && !confirming"
            @click="confirmReceived"
            variant="success"
            size="sm"
          >
            Подтвердить получение
          </BaseButton>
          <BaseButton @click="repeatOrder" variant="secondary" size="sm">Повторить заказ</BaseButton>
          <span v-if="confirming" class="ml-1 self-center text-sm text-green-600">Подтверждение...</span>
        </div>
      </div>
    </div>
  </div>
</template>
