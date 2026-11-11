# 🏔️ Sabor del Himalaya

**De la carta a la cocina, en una sola aplicación.**

Portal web de pedidos para el restaurante Sabor del Himalaya.
Carta pública, pedidos de clientes y gestión del restaurante.

<p>
  <img src="https://img.shields.io/badge/Vue_3-35495E?style=flat-square&amp;logo=vuedotjs&amp;logoColor=4FC08D" alt="Vue 3" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&amp;logo=typescript&amp;logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&amp;logo=vite&amp;logoColor=white" alt="Vite" />
  <img src="https://img.shields.io/badge/Pinia-F7D336?style=flat-square&amp;logoColor=black" alt="Pinia" />
  <img src="https://img.shields.io/badge/Supabase-3ECF8E?style=flat-square&amp;logo=supabase&amp;logoColor=white" alt="Supabase" />
</p>

[Desarrollo local](#desarrollo-local) · [Comandos](#comandos) · [Documentación](#documentación) · [Producción](#producción)

---

## Qué incluye

| Para quién            | Funcionalidades                                                                                                      |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Visitante             | Consultar categorías, productos, precios y fotos de la carta.                                                        |
| Cliente               | Registrarse, activar la cuenta por correo, acceder con usuario, preparar el carrito, confirmar y seguir sus pedidos. |
| Dueño (`owner`)       | Crear productos, editar descripción, precio y foto opcional, retirar productos y gestionar pedidos.                  |
| Personal (`operator`) | Consultar pedidos y avanzar su estado, sin editar la carta.                                                          |

Los clientes pueden **modificar o cancelar un pedido durante los primeros 10 minutos** desde su confirmación. Al cumplirse el plazo, el restaurante puede iniciar la preparación. Los estados avanzan de **Recibido → En preparación → Entregado**; la cancelación es terminal.

**Alcance actual: primer ciclo (C1 / Sprint 1).** El menú diario y la facturación quedan para C2. La combinación de carta con menús de US-15 sigue pendiente. No se incluyen pagos, seguimiento de repartidores ni gestión de stock.

## Desarrollo local

El frontend se ejecuta con Vite en **[localhost:3000](http://localhost:3000)** y se conecta al proyecto Supabase indicado en `.env.local`. La URL configurada determina si utiliza un backend local o el proyecto alojado en Supabase.

### Puesta en marcha

Con **Node.js `^22.18.0` o `>=24.12.0`** y pnpm, desde la raíz del repositorio:

```sh
pnpm install
```

La conexión se configura en `.env.local`, en la raíz:

```dotenv
VITE_SUPABASE_URL=https://TU_PROYECTO.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=TU_CLAVE_PUBLICABLE
```

`.env.local` está ignorado por Git. Las variables `VITE_*` se incorporan al navegador: usa únicamente la clave publicable o la clave `anon` heredada. Las claves secretas y `service_role` pertenecen al servidor.

Para arrancar:

```sh
pnpm dev
```

Reinicia Vite si cambias las variables de entorno.

### Servicios del backend

Supabase concentra la autenticación, los datos y las imágenes. El frontend utiliza estos servicios tanto en desarrollo como en producción:

- **Auth:** confirmación de correo habilitada, origen y redirecciones acordes al frontend, y enlace de activación a `/auth/callback`. Se incluye una [plantilla de correo](supabase/templates/confirmation.html).
- **Login:** `ALLOWED_ORIGINS` de la Edge Function debe permitir el origen del frontend (declarada en Supabase).
- **Fotos:** bucket público `product-images`, con límite de 5 MiB y formatos JPEG, PNG y WebP.
- **Cuentas internas:** roles `owner` y `operator` asignados por un responsable autorizado; el registro público no concede estos permisos.

La [configuración del backend local](supabase/config.toml) está en `supabase/`. Auth usa actualmente `http://127.0.0.1:3000`, mientras que Vite se abre normalmente en `http://localhost:3000`. El origen, las redirecciones y CORS deben coincidir con la dirección utilizada para que funcionen activación y acceso.

## Comandos

| Comando                                 | Para qué sirve                                                    |
| --------------------------------------- | ----------------------------------------------------------------- |
| `pnpm dev`                              | Desarrollo con recarga automática en el puerto 3000.              |
| `pnpm type-check`                       | Comprobación de tipos de TypeScript y Vue.                        |
| `pnpm lint`                             | Análisis con Oxlint y ESLint; **aplica correcciones**.            |
| `pnpm build`                            | Comprobación de tipos y compilación para GitHub Pages en `dist/`. |
| `pnpm preview`                          | Vista previa local de la compilación en `/sabor-del-himalaya/`.   |

## Cómo está organizado

```text
sabor-del-himalaya/
├── src/
│   ├── assets/                Imágenes, fuentes y estilos globales
│   ├── views/                 Pantallas de la aplicación
│   ├── components/            Controles y componentes compartidos
│   ├── features/              lógica de negocio: auth, catalog, cart, orders y restaurant
│   ├── stores/                Estado de sesión y carrito con Pinia
│   ├── composables/           Lógica reactiva compartida
│   ├── router/                Rutas y guards de navegación
│   ├── lib/                   Cliente y configuración de Supabase
│   ├── App.vue                Componente raíz de la aplicación
│   └── main.ts                Punto de entrada y arranque de Vite
└── supabase/
    ├── migrations/            Esquema, permisos y funciones de base de datos
    ├── functions/             Adaptador de acceso login-username
    ├── config.toml            Configuración de Supabase local
    ├── seed.sql               Datos de prueba para desarrollo
    └── templates/             Plantilla de activación por correo
```

El frontend utiliza Vue Router para la navegación y Pinia para sesión y carrito. Supabase aporta Auth, PostgreSQL, Storage y la Data API. Las operaciones de pedidos pasan por **RPC atómicas**: el servidor comprueba identidad, propiedad, precios, versión y plazo. La confirmación utiliza una clave de idempotencia para evitar pedidos duplicados por reintentos.

Los permisos se aplican en servidor mediante grants, RLS y comprobaciones en las RPC. Los guards del router organizan el acceso a las pantallas; la autorización efectiva reside en Supabase.


## Producción

El frontend se publica en **GitHub Pages** y se conecta al backend alojado en **Supabase**. El código estático se sirve bajo `/sabor-del-himalaya/`, con rutas hash como:

`https://ahsanchez05.github.io/sabor-del-himalaya/#/login`

### Despliegue desde `deploy`

El [workflow](.github/workflows/deploy.yml) se activa al hacer **push a la rama `deploy`**. También admite ejecución manual desde GitHub Actions seleccionando esa rama; el job de publicación está limitado a `deploy`.

El flujo instala dependencias, ejecuta los 24 PU y los 18 PS en escritorio y móvil, comprueba tipos, compila y publica `dist/` en GitHub Pages. Instala Chromium y sus dependencias de sistema antes de los PS; el runner de pruebas arranca Supabase local desechable mediante Docker en el ejecutor Ubuntu. Si falla una prueba, no se compila ni se despliega. Las pruebas no requieren credenciales del Supabase remoto. Utiliza Node 24 y pnpm 12.15.0.

### Configuración del entorno

GitHub Pages utiliza **GitHub Actions** como fuente de despliegue. La compilación toma estas variables del repositorio:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Se incorporan al frontend durante la compilación; tras cambiarlas hay que volver a desplegar. Supabase debe permitir el origen publicado en Auth y en `ALLOWED_ORIGINS`, con un enlace de activación compatible con `/sabor-del-himalaya/#/auth/callback`.

El workflow publica el frontend. Los cambios de base de datos, la Edge Function y la configuración de Auth y Storage se gestionan por separado en Supabase.

## Pruebas versionadas

La suite reproduce exclusivamente los 42 casos de `test/registro_ejecuciones/`: 24 PU (`pnpm test:unit`) y 18 PS (`pnpm test:e2e`, repetidos en escritorio y móvil). Los PU usan dobles de servicios; los PS arrancan un Supabase y correo locales. Docker Desktop debe estar activo. No se incluyen los casos adicionales del plan histórico de diseño.

Los casos están en `test/registro.spec.ts` (PU) y `e2e/registro.spec.ts` (PS); cada título identifica su registro original. Los resultados manuales originales se conservan sin cambios. La evidencia automatizada está en [test/evidencias/2026-11-11.md](test/evidencias/2026-11-11.md).

Para ejecutar: `pnpm install --frozen-lockfile`, `pnpm test:unit` y `pnpm test:e2e`. Los PS requieren Docker Desktop y Chromium (`pnpm exec playwright install chromium`). El runner crea un Supabase desechable en puertos 554xx, copia las migraciones y elimina sus contenedores al finalizar; no resetea la BD de desarrollo. Las fixtures administrativas solo preparan identidades y fechas de pedidos en ese entorno. Las operaciones probadas utilizan Auth/RPC reales. Los PU con dobles comprueban contratos de frontend, no la persistencia ni la entrega de correo. No se declara cobertura de los casos adicionales de seguridad, idempotencia, atomicidad o concurrencia del diseño.
