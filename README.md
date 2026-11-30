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
