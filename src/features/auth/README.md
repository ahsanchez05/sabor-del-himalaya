# Acceso — primer incremento del frontend

US-01 CA-01.1–01.3, US-02 CA-02.1–02.2 y US-03 CA-03.1; CU-01–04.
Referencias: docs/05_api_y_transacciones.md (Identidad y sesión), docs/06_seguridad.md,
docs/07_frontend_y_pantallas.md P1–P3 y referencias/pantallas/P1–P3.

Registro con datos obligatorios y contraseña de seis caracteres; activación con
`token_hash`/`type=signup` sin sesión operativa; login con Edge `login-username` y
roles consultados mediante `my_roles`. La metadata nunca concede permisos.
Las pantallas de carta, carrito y pedidos pertenecen a incrementos posteriores.

## Desarrollo

Copiar `.env.example` a `.env.local` y completar la URL y la clave publicable
(o anon heredada) del mismo entorno. No usar claves secretas ni service_role.
Ejecutar `pnpm dev` y abrir http://localhost:3000.

Para probar el correo local hacen falta el stack Supabase y su capturador de
correo. `site_url` debe coincidir con http://localhost:3000 para que el enlace
abra este frontend; el valor actual del repositorio debe revisarse si contiene
127.0.0.1. La plantilla debe enlazar a `/auth/callback?token_hash=…&type=signup`.
El SMTP y la plantilla equivalentes en la nube siguen pendientes.

## Comprobación

`pnpm test:unit --run` ejecuta validación, contratos de Auth con dobles y carreras
del estado de sesión. `pnpm test:e2e` prueba las pantallas contra respuestas
simuladas, sin enviar correos ni crear usuarios remotos. Estas pruebas no
sustituyen el recorrido completo con Auth y el correo del entorno elegido.
`pnpm build`, `pnpm exec eslint src e2e` y `pnpm exec oxlint src e2e` verifican
compilación y análisis estático. No se declara aceptación del PO/Calidad.
