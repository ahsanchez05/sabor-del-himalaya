import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'home', component: () => import('@/views/HomeView.vue') },
    {
      path: '/carta/:categoryId',
      name: 'category',
      component: () => import('@/views/CategoryView.vue'),
    },
    {
      path: '/platos/:productId',
      name: 'product',
      component: () => import('@/views/ProductDetailView.vue'),
    },
    {
      path: '/carrito',
      name: 'cart',
      component: () => import('@/views/CartView.vue'),
      meta: { requiresCustomer: true },
    },
    {
      path: '/pedidos',
      name: 'my-orders',
      component: () => import('@/views/MyOrdersView.vue'),
      meta: { requiresSession: true },
    },
    {
      path: '/pedidos/:orderId/cambios',
      name: 'order-changes',
      component: () => import('@/views/OrderChangeView.vue'),
      meta: { requiresCustomer: true },
    },
    {
      path: '/pedidos/:orderId',
      name: 'order-detail',
      component: () => import('@/views/OrderTrackingView.vue'),
      meta: { requiresSession: true },
    },
    { path: '/registro', name: 'register', component: () => import('@/views/RegisterView.vue') },
    { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue') },
    {
      path: '/activacion',
      name: 'activation',
      component: () => import('@/views/ActivationView.vue'),
    },
    {
      path: '/auth/callback',
      name: 'callback',
      component: () => import('@/views/ActivationView.vue'),
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: () => import('@/views/NotFoundView.vue'),
    },
  ],
  scrollBehavior: () => ({ top: 0 }),
})
router.beforeEach(async (to) => {
  if (!to.meta.requiresCustomer && !to.meta.requiresSession) return
  const auth = useAuthStore()
  await auth.initialize()
  if (!auth.signedIn || (to.meta.requiresCustomer && !auth.roles.includes('customer')))
    return { name: 'login' }
})
router.afterEach((to) => {
  const titles: Record<string, string> = {
    home: 'Inicio',
    cart: 'Carrito',
    'my-orders': 'Mis pedidos',
    'order-detail': 'Seguimiento del pedido',
    'order-changes': 'Modificar o cancelar pedido',
    category: 'Categoría',
    product: 'Detalle del plato',
    register: 'Crear cuenta',
    login: 'Iniciar sesión',
    activation: 'Activa tu cuenta',
    callback: 'Activa tu cuenta',
  }
  document.title = `${titles[String(to.name)] ?? 'Página no encontrada'} · Sabor del Himalaya`
})
export default router
