# Consulta pública de carta

US-10 CA-10.1 (CU-08/P4), US-11 CA-11.1 (CU-09/P5), US-12 CA-12.1
(CU-10/P6). Contrato: docs/05_api_y_transacciones.md, «Lecturas de catálogo»;
permisos: docs/06_seguridad.md; interfaz: docs/07_frontend_y_pantallas.md.

Categorías con productos activos, listado por categoría y detalle público.
Proyecciones explícitas y filtros de actividad también para sesiones owner.
Paginación del catálogo para no truncarlo al límite de Data API. Las respuestas
sin acceso se tratan como no disponibles, sin afirmar si existen filas ocultas.

D12: refresco cada cinco segundos con la pestaña visible, al navegar y al foco;
peticiones anteriores abortadas e ignoradas. Tras fallo de red se conservan datos
con aviso; una respuesta de ausencia elimina el detalle anterior.

Las pruebas en e2e/catalog.spec.ts usan Data API simulada a 390/1440 px.
Las pruebas de useVisibleQuery verifican carreras, pausa y descarte del detalle.
No sustituyen la aceptación ni una ejecución contra el catálogo del proyecto.
Cantidad, carrito y añadir productos se describen en [US-15/16](../cart/README.md).
