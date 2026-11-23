# Registro de ejecución PS-13-02-v1-desktop-e1

- **Sprint / versión:** Sprint 2 / v1
- **Historia / criterio / prueba:** US-13 / CA13.2 / PS-13-02
- **Fecha / ejecutor:** 23/11/2026 / Alejandro
- **Entorno probado:** Vite local + Supabase local en Docker + Chromium (escritorio)
- **Datos iniciales:** Menú de hoy sin configurar
- **Pasos:** Abrir menú diario
- **Esperado:** Se muestra un aviso de que el menú no está disponible hoy
- **Obtenido:** La ejecución terminó en failed. Error: expect(locator).toBeVisible() failed Locator: getByText(/menú.*no.*disponible|no.*menú.*hoy/i) Expected: visible Error: strict mode violation: getByText(/menú.*no.*disponible|no.*menú.*hoy/i) resolved to 2 elements: 1) <h2 data-v-ca280271="" id="no-menu-title">Menú de hoy no disponible</h2> aka getByRole('heading', { name: 'Menú de hoy no disponible' }) 2) <p data-v-ca280271="">El restaurante todavía no ha configurado el menú …</p> aka getByText('El restaurante todavía no ha') Call log: - Expect "toBeVisible" getByText(/menú.*no.*disponible|no.*menú.*hoy/i) with timeout 5000ms - waiting for getByText(/menú.*no.*disponible|no.*menú.*hoy/i)
- **Resultado:** Fallida
- **Defecto:** Selector ambiguo del test: coincidía con encabezado y párrafo. Corregido usando el encabezado exacto; repetición superada en desktop-e2 y mobile-e1.
