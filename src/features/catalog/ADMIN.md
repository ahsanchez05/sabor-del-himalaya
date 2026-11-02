# Gestión de carta — US-04/05/06

CA-04.1/04.2, CA-05.1, CA-06.1; CU-05/06/07; P10/P11.
Contratos create_product/update_product/retire_product en docs/05_api_y_transacciones.md;
D06/D11, roles y RLS en docs/06_seguridad.md. La ampliación de fotos opcionales fue solicitada por Alejandro el 02/11/2026.

Solo owner ve la navegación y accede a las rutas de gestión; servidor/RPC conservan
la autorización. Las lecturas de gestión consultan también los roles propios vigentes
para retirar el formulario si se revoca owner durante la sesión. Se leen categorías completas y productos activos/retirados con
proyecciones explícitas y paginación. La consulta pública mantiene filtros activos.

Alta con nombre, categoría, descripción y precio; edición de descripción/precio y foto opcional.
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

## Foto opcional — ampliación del 02/11/2026

US-04/05/12, CA-04.1/04.2, CA-05.1 y CA-12.1: se añade foto opcional al
alta, edición y ficha; nombre/categoría siguen sin editarse. Se guarda `image_path`
relativa y se usan `create_product_with_image` / `update_product_with_image`.
Estas RPC comprueban owner confirmado, existencia y carpeta de la foto; delegan
las reglas de catálogo originales y guardan datos/foto en la misma transacción.
El control de versión se conserva; las RPC anteriores siguen siendo compatibles.

Storage: bucket `product-images` público, 5 MiB, JPEG/PNG/WebP. INSERT solo owner
confirmado en su carpeta UUID; SELECT de gestión solo owner. Sin UPDATE/DELETE:
las rutas son inmutables y no se sobrescriben archivos que puedan estar en uso.
La foto se decodifica, redimensiona a 1600 px y recodifica antes de subirla; sin
URLs externas, SVG ni metadatos originales. Una foto sigue siendo pública si ya
se compartió su URL, aunque después se retire el plato o se cambie su foto.

Storage y PostgreSQL no comparten transacción: se sube primero y se enlaza después.
Si el guardado queda incierto no se elimina el archivo ni se repite el alta. Una
subida no enlazada o sustituida puede quedar en Storage; su limpieza es una tarea
de gestión, nunca un borrado automático durante una respuesta incierta. Al cambiar
identidad se descartan subidas tardías. Conflictos conservan la foto ya subida para
revisar y reintentar con la versión actual, sin volver a subirla.

Cambios de backend aplicados desde dashboard; Alejandro los incorpora con db pull.
El pull debe incluir public/private/storage; no descarga bucket ni archivos. Para
local, configurar `storage.buckets.product-images` público, límite 5MiB y MIME
image/jpeg, image/png, image/webp, y crear/sincronizar el bucket antes de subir.
No se han escrito migraciones ni configuración de Supabase en el repo por el agente.

Validación: casos de fotos en e2e/catalog-admin.spec.ts (API simulada), unitarias
sobre fallos de subida, cambio de identidad y versión. Además, 20 comprobaciones
contra Auth/Storage/PostgreSQL local real y recorrido Vue real de alta con foto,
ficha pública y retirada de foto; no implican aceptación formal del equipo.
