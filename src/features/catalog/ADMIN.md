# Gestión de carta — US-04/05/06

CA-04.1/04.2, CA-05.1, CA-06.1; CU-05/06/07; P10/P11.
Contratos create_product/update_product/retire_product en docs/05_api_y_transacciones.md;
D06/D11, roles y RLS en docs/06_seguridad.md. No hay cambios de BD/configuración.

Solo owner ve la navegación y accede a las rutas de gestión; servidor/RPC conservan
la autorización. Las lecturas de gestión consultan también los roles propios vigentes
para retirar el formulario si se revoca owner durante la sesión. Se leen categorías completas y productos activos/retirados con
proyecciones explícitas y paginación. La consulta pública mantiene filtros activos.

Alta con nombre, categoría, descripción y precio; edición solo descripción/precio.
Estado de solo lectura; baja lógica desde el listado con confirmación de intención.
No hay reactivar ni CRUD de categorías. Los precios aceptan coma o punto decimal,
sin miles/exponentes, y se convierten a céntimos enteros dentro de D11.

Conflictos de versión recargan el estado actual y conservan la propuesta; guardar
requiere revisión explícita. No hay reintentos automáticos de escrituras. Alta con
resultado incierto conserva datos y bloquea repetir hasta revisar la carta. Una
retirada incierta recarga el listado antes de permitir otra intención de retirada.
Navegación/foco y polling visible cada 5 s vuelven a consultar; no existe caché pública
persistente que deba invalidarse. Cambiar identidad/rol borra los formularios.

Pruebas: **tests**/product-editor.spec.ts, **tests**/admin-service.spec.ts y
e2e/catalog-admin.spec.ts con API simulada a 390/1440. No equivalen a aceptación
ni a una ejecución contra el proyecto real de Supabase.
