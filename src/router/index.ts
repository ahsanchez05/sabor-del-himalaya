import { createRouter, createWebHistory } from 'vue-router'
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
router.afterEach((to) => {
  const titles: Record<string, string> = {
    home: 'Inicio',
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
