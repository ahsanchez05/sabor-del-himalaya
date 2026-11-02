# Carrito y presupuesto — US-15/16

US-15 CA-15.1-C1 y CA-15.2; US-16 CA-16.1, revisión previa a confirmar.
CU-11/12, P6 y primera parte de P8. Contrato `quote_order(items)` en
`docs/05_api_y_transacciones.md`; D07/08/10/11 y permisos en `docs/06_seguridad.md`.

Carrito en memoria por identidad; nunca se guarda en localStorage. Se vacía al
cerrar sesión o cambiar de usuario y descarta respuestas pendientes de esa cuenta.
Se fusionan productos repetidos y se validan 1–99 unidades y hasta 100 productos.
El guard solo organiza navegación; Supabase sigue validando identidad y permisos.

La RPC recibe únicamente ids/cantidades. El nombre, dirección y todos los importes
mostrados en P8 proceden de su presupuesto. Cambiar líneas invalida los importes;
un fallo conserva la selección y permite reintentar, sin afirmar éxito. El carrito
visible solicita presupuesto al entrar, al foco y cada cinco segundos; los cambios
de presupuesto se anuncian para revisión. No hay menús ni recargos.

Pruebas: `src/stores/__tests__/cart.spec.ts` (límites, aislamiento y carreras),
`src/features/cart/__tests__/service.spec.ts` (sobre RPC e integridad de respuesta)
y `e2e/cart.spec.ts` (interfaz con API simulada, 390/1440 px).
La creación idempotente del pedido y su seguimiento se implementan en el siguiente
incremento; este bloque no ejecuta `confirm_order` ni declara DoD global de US-16.
US-15 mantiene pendiente la combinación con menús de C2.
