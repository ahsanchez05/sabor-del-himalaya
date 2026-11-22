import { createRouter, createWebHistory, createWebHashHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
const router = createRouter({
  history:
    import.meta.env.MODE === 'github-pages'
      ? createWebHashHistory(import.meta.env.BASE_URL)
      : createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'home', component: () => import('@/views/HomeView.vue') },
    { path: '/menu', name: 'daily-menu', component: () => import('@/views/DailyMenuView.vue') },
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
    {
      path: '/restaurante/pedidos',
      name: 'restaurant-orders',
      component: () => import('@/views/RestaurantOrdersView.vue'),
      meta: { requiresStaff: true },
    },
    {
      path: '/restaurante/facturacion',
      name: 'daily-revenue',
      component: () => import('@/views/DailyRevenueView.vue'),
      meta: { requiresOwner: true },
    },
    {
      path: '/restaurante/menu',
      name: 'daily-menu-admin',
      component: () => import('@/views/DailyMenuAdminView.vue'),
      meta: { requiresOwner: true },
    },
    {
      path: '/restaurante/menu/nuevo',
      name: 'menu-product-new',
      component: () => import('@/views/ProductFormView.vue'),
      meta: { requiresOwner: true },
    },
    {
      path: '/restaurante/carta',
      name: 'catalog-admin',
      component: () => import('@/views/CatalogAdminView.vue'),
      meta: { requiresOwner: true },
    },
    {
      path: '/restaurante/carta/nuevo',
      name: 'product-new',
      component: () => import('@/views/ProductFormView.vue'),
      meta: { requiresOwner: true },
    },
    {
      path: '/restaurante/carta/:productId/editar',
      name: 'product-edit',
      component: () => import('@/views/ProductFormView.vue'),
      meta: { requiresOwner: true },
    },
    {
      path: '/sin-permiso',
      name: 'forbidden',
      component: () => import('@/views/ForbiddenView.vue'),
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
  if (
    !to.meta.requiresCustomer &&
    !to.meta.requiresSession &&
    !to.meta.requiresOwner &&
    !to.meta.requiresStaff
  )
    return
  const auth = useAuthStore()
  await auth.initialize()
  if (!auth.signedIn || (to.meta.requiresCustomer && !auth.roles.includes('customer')))
    return { name: 'login' }
  if (to.meta.requiresOwner && !auth.roles.includes('owner')) return { name: 'forbidden' }
  if (to.meta.requiresStaff && !auth.roles.some((role) => role === 'owner' || role === 'operator'))
    return { name: 'forbidden' }
})
router.afterEach((to) => {
  const titles: Record<string, string> = {
    home: 'Inicio',
    'daily-menu': 'Menú del día',
    'catalog-admin': 'Gestión de carta',
    'daily-menu-admin': 'Configurar menú',
    'daily-revenue': 'Facturación',
    'restaurant-orders': 'Pedidos del restaurante',
    'product-new': 'Alta de producto',
    'menu-product-new': 'Nuevo plato para el menú',
    'product-edit': 'Edición de producto',
    forbidden: 'Acceso no permitido',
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
