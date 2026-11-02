# Confirmación y seguimiento — US-16/19

US-16 CA-16.1 (CU-13/P8) y US-19 CA-19.1 (CU-18/P9 y Mis pedidos).
Contratos: confirm_order, get_order_detail y list_my_orders en
`docs/05_api_y_transacciones.md`; RN04/05/10 en SDD; permisos en docs/06_seguridad.md.

La confirmación fija una petición inmutable con clave UUID en memoria, bloquea
doble clic y edición de líneas y la reutiliza si falla la red o se pierde la
respuesta. Las consultas de presupuesto se pausan hasta resolverla. Un error de
resultado incierto o conflicto de idempotencia no genera automáticamente otra
clave. QUOTE_CHANGED muestra el presupuesto validado, conserva el carrito y exige
un nuevo clic con otra clave. Solo el éxito autorizado vacía el carrito.

El intento sobrevive a la navegación interna; no se guarda en almacenamiento.
Mientras está sin resolver se avisa al recargar/cerrar la pestaña. Si se recarga
o cierra sesión hay que consultar Mis pedidos antes de comprar otra vez. El estado
privado y el intento se borran al cambiar de identidad, ignorando respuestas tardías.

Mis pedidos usa paginación por cursor; detalle y lista usan RPC y refresco visible
cada cinco segundos, navegación/foco y fechas Europe/Madrid. El progreso refleja
solo el estado persistido, con cancelación terminal aparte. Fallos de red conservan
datos con aviso; ausencia o pérdida de acceso los eliminan. Los guards organizan
navegación; permisos y propiedad siguen en Supabase. No hay escrituras directas.

Pruebas: src/stores/**tests**/cart.spec.ts (concurrencia, reintentos e identidad),
service.spec.ts (sobre RPC/respuestas), e2e/orders.spec.ts (API simulada a 390/1440).
No equivalen a aceptación ni a probar nuevamente transacciones reales de BD.
Edición/cancelación US-17 y operación del restaurante US-18 siguen para siguientes
incrementos, sin enlaces a pantallas aún sin implementar.
