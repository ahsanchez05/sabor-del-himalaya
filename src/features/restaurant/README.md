# Pedidos del restaurante — US-18

CA-18.1/18.2/18.3; CU-16/17; P13. Contratos list_restaurant_orders,
get_order_detail y set_order_status en docs/05_api_y_transacciones.md;
RN05/07/09/10, D03/D09/D12 y roles/RLS en docs/06_seguridad.md.

Owner y operator acceden a lista paginada, filtro por estado y detalle completo:
productos/cantidades/importes históricos, nombre y dirección de entrega. No hay
edición de líneas del cliente, cancelación operativa, menús ni facturación.

Solo recibido → en_preparacion → entregado. Para preparar se requiere una lectura
cuyo server_now haya alcanzado editable_until; Date.now no habilita acciones. El
servidor decide de nuevo después del bloqueo, sin cambiar estados automáticamente.
Cancelado y entregado no ofrecen transición. Las escrituras solo envían id, versión
y estado a RPC, con bloqueo de doble clic. No se recalculan importes ni snapshots.

Una versión distinta o respuesta perdida recarga el detalle y pide revisión expresa;
no repite automáticamente la escritura. Lista/detalle refrescan cada 5 s visibles,
al entrar y al foco. Filtro/cursor/selección e identidad invalidan lecturas pendientes.
Los fallos de red marcan datos como desactualizados y bloquean acciones. Un rechazo
de acceso retira todo el panel; el detalle comprueba también roles propios vigentes.
Los guards son presentación; la autorización continúa en Supabase.

Pruebas: **tests**/panel.spec.ts, **tests**/service.spec.ts y e2e/restaurant.spec.ts
(API simulada, 390/1440 px). No equivalen a aceptación ni ejecución contra BD real.
No se modifica configuración ni migraciones de Supabase.
