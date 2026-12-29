# 🏔️ Sabor del Himalaya

**From menu to kitchen, in one app.**

A web ordering portal for the Sabor del Himalaya restaurant.
Browse the menu, place orders, and manage restaurant operations.

<p>
  <img src="https://img.shields.io/badge/Vue_3-35495E?style=flat-square&amp;logo=vuedotjs&amp;logoColor=4FC08D" alt="Vue 3" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&amp;logo=typescript&amp;logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&amp;logo=vite&amp;logoColor=white" alt="Vite" />
  <img src="https://img.shields.io/badge/Pinia-F7D336?style=flat-square&amp;logoColor=black" alt="Pinia" />
  <img src="https://img.shields.io/badge/Supabase-3ECF8E?style=flat-square&amp;logo=supabase&amp;logoColor=white" alt="Supabase" />
</p>

[Open the app on GitHub Pages](https://ahsanchez05.github.io/sabor-del-himalaya/) · [Local development](#local-development) · [Commands](#commands) · [Documentation](docs/) · [Production](#production)

---

## What's included

The project covers Sprints 1 and 2.

- Public à la carte menu and daily set menu with a starter, main course, dessert, and drink for **€15**.
- Account registration with email activation and username sign-in.
- À la carte orders, set menu orders, or a mix of both, with order tracking and the option to edit or cancel within 10 minutes.
- À la carte menu management, daily set menu configuration, and daily sales totals for the owner (`owner`).
- Order viewing and status updates for restaurant staff (`operator`).

Payments, tax invoices, delivery, and inventory management are outside the project scope.

## Local development

You need **Node.js `^22.18.0` or `>=24.12.0`** and **pnpm**.

```sh
pnpm install
```

Create a `.env.local` file in the project root with your Supabase connection settings.

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

Use only public keys in the frontend. Apply the migrations in `supabase/migrations/` to your backend and configure Auth, Storage, and the `login-username` function.

```sh
pnpm dev
```

The app will be available at **http://localhost:3000**. Restart Vite if you change the environment variables.

## Commands

| Command           | Purpose                           |
| ----------------- | --------------------------------- |
| `pnpm dev`        | Start the local frontend.         |
| `pnpm type-check` | Check types.                      |
| `pnpm test:unit`  | Run unit tests.                   |
| `pnpm test:e2e`   | Run system and integration tests. |
| `pnpm build`      | Check types and generate `dist/`. |
| `pnpm preview`    | Preview the build.                |
| `pnpm lint`       | Lint the code and apply fixes.     |
| `pnpm format`     | Format `src/`.                   |

## Project structure

```text
sabor-del-himalaya/
├── src/
│   ├── assets/                Images, fonts, and global styles
│   ├── views/                 Application screens
│   ├── components/            Shared components
│   ├── features/              Services and business logic
│   ├── stores/                Session, cart, and set menu draft
│   ├── composables/           Shared reactive logic
│   ├── router/                Routes and navigation
│   ├── lib/                   Supabase client
│   ├── App.vue                Root component
│   └── main.ts                Entry point
├── supabase/
│   ├── migrations/            Database schema, permissions, and functions
│   ├── functions/             login-username sign-in adapter
│   ├── templates/             Account activation email
│   ├── config.toml            Local configuration
│   └── seed.sql               Development data
├── test/
│   ├── sprint-1/              Sprint 1 tests and registro_ejecuciones/ logs
│   ├── sprint-2/              Sprint 2 tests and registro_ejecuciones/ logs
│   └── support/               Shared test utilities
└── e2e/
    └── run-local.mjs          Disposable test backend setup
```

Supabase handles authentication, data, and images. The server enforces permissions, prices, and order rules through row-level security (RLS) and atomic RPCs.

## Production

A push to `deploy` triggers the [deployment workflow](.github/workflows/deploy.yml), which runs the tests and builds the frontend before publishing it to [GitHub Pages](https://ahsanchez05.github.io/sabor-del-himalaya/).

The build uses the repository variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Supabase migrations and configuration are managed separately.

## Tests under version control

| Sprint   | Unit tests | System and integration tests              |
| -------- | ---------- | ----------------------------------------- |
| Sprint 1 | 24         | 18 system tests                           |
| Sprint 2 | 10         | 9 system tests and 10 integration checks  |

Tests and their Markdown logs are organized by sprint under `test/`. The logs retain failed runs and reruns.

Unit tests use a mock Supabase backend. System and integration tests run on desktop and mobile with a disposable local backend. They require **Docker Desktop** and Chromium.

```sh
pnpm exec playwright install chromium
pnpm test:unit
pnpm test:e2e
```

The test environment runs independently of the remote Supabase project. Formal project acceptance remains a separate step.

---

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

[Abrir la aplicación en GitHub Pages](https://ahsanchez05.github.io/sabor-del-himalaya/) · [Desarrollo local](#desarrollo-local) · [Comandos](#comandos) · [Documentación](#documentación) · [Producción](#producción)

---

## Qué incluye

El proyecto reúne los sprints 1 y 2:

- Carta pública y menú del día: entrante, principal, postre y bebida por **15 €**.
- Registro con activación por correo y acceso con usuario.
- Pedidos de carta, menús o ambos, con seguimiento y modificación o cancelación antes de 10 minutos.
- Gestión de carta, configuración del menú y facturación diaria para el dueño (`owner`).
- Consulta y cambio de estado de pedidos para el personal (`operator`).

No incluye pagos, facturas fiscales, reparto ni gestión de stock.

## Desarrollo local

Necesitas **Node.js `^22.18.0` o `>=24.12.0`** y **pnpm**.

```sh
pnpm install
```

Crea un archivo `.env.local` en la raíz con la conexión a tu backend Supabase:

```dotenv
VITE_SUPABASE_URL=https://TU_PROYECTO.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=TU_CLAVE_PUBLICABLE
```

Usa solo claves públicas en el frontend. El backend debe tener aplicadas las migraciones de `supabase/migrations/` y configurados Auth, Storage y la función `login-username`.

```sh
pnpm dev
```

La aplicación estará en **http://localhost:3000**. Reinicia Vite si cambias las variables de entorno.

## Comandos

| Comando           | Uso                                            |
| ----------------- | ---------------------------------------------- |
| `pnpm dev`        | Arrancar el frontend local.                    |
| `pnpm type-check` | Comprobar tipos.                               |
| `pnpm test:unit`  | Ejecutar las pruebas unitarias.                |
| `pnpm test:e2e`   | Ejecutar las pruebas de sistema e integración. |
| `pnpm build`      | Comprobar tipos y generar `dist/`.             |
| `pnpm preview`    | Previsualizar la compilación.                  |
| `pnpm lint`       | Analizar y corregir el código.                 |
| `pnpm format`     | Aplicar formato a `src/`.                      |

## Cómo está organizado

```text
sabor-del-himalaya/
├── src/
│   ├── assets/                Imágenes, fuentes y estilos globales
│   ├── views/                 Pantallas de la aplicación
│   ├── components/            Componentes compartidos
│   ├── features/              Servicios y lógica de negocio
│   ├── stores/                Sesión, carrito y borrador del menú
│   ├── composables/           Lógica reactiva compartida
│   ├── router/                Rutas y navegación
│   ├── lib/                   Cliente de Supabase
│   ├── App.vue                Componente raíz
│   └── main.ts                Punto de entrada
├── supabase/
│   ├── migrations/            Esquema, permisos y funciones de base de datos
│   ├── functions/             Adaptador de acceso login-username
│   ├── templates/             Correo de activación
│   ├── config.toml            Configuración local
│   └── seed.sql               Datos de desarrollo
├── test/
│   ├── sprint-1/              Tests y registro_ejecuciones/ del Sprint 1
│   ├── sprint-2/              Tests y registro_ejecuciones/ del Sprint 2
│   └── support/               Utilidades compartidas de pruebas
└── e2e/
    └── run-local.mjs          Preparación del backend desechable para pruebas
```

Supabase gestiona autenticación, datos e imágenes. Los permisos, precios y reglas de pedidos se validan en servidor mediante RLS y RPC atómicas.

## Producción

El frontend se publica en [GitHub Pages](https://ahsanchez05.github.io/sabor-del-himalaya/) mediante el [workflow de despliegue](.github/workflows/deploy.yml) al hacer push a `deploy`. El flujo ejecuta las pruebas y compila antes de publicar.

La compilación utiliza las variables `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` del repositorio. Las migraciones y la configuración de Supabase se gestionan por separado.

## Pruebas versionadas

| Sprint   | Unitarias | Sistema e integración                   |
| -------- | --------- | --------------------------------------- |
| Sprint 1 | 24 PU     | 18 PS                                   |
| Sprint 2 | 10 PU     | 9 PS y 10 comprobaciones de integración |

Los tests y sus registros Markdown están separados por sprint dentro de `test/`. Se conservan los fallos y las repeticiones.

Las unitarias usan Supabase simulado. Las pruebas de sistema e integración se ejecutan en escritorio y móvil con un backend local desechable; requieren **Docker Desktop** y Chromium:

```sh
pnpm exec playwright install chromium
pnpm test:unit
pnpm test:e2e
```

El entorno de pruebas no utiliza ni resetea el Supabase remoto. Superar estas pruebas no sustituye la aceptación formal del proyecto.
