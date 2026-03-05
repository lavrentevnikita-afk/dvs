export default defineNuxtPlugin(async () => {
  if (!process.client) return

  const host = window.location.hostname
  const isLocal = host === 'localhost' || host === '127.0.0.1'
  if (!isLocal) return

  if ('serviceWorker' in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations()
    await Promise.all(registrations.map((registration) => registration.unregister()))
  }

  if ('caches' in window) {
    const cacheKeys = await caches.keys()
    await Promise.all(cacheKeys.map((key) => caches.delete(key)))
  }
})