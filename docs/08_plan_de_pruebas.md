> Actualización 11/11/2026: la fuente del alcance automatizado es `test/registro_ejecuciones/`, no el catálogo histórico de este documento. Los resultados automatizados se guardan en `test/evidencias/`; los registros de Pedro conservan sus resultados manuales. Las referencias inferiores a `pruebas/*.csv`, implementación futura y estados iniciales pertenecen al diseño original; esos CSV no existen en el checkout actual. No se han implementado casos ajenos al registro.

# Plan de pruebas del Sprint 1

## Objetivo y estado

Verificar todos los criterios C1 de PBv1, las decisiones adoptadas y los riesgos de Vue/Supabase. El catálogo histórico de diseño contiene 57 casos especificados. Desde el 11/11/2026 la suite implementada se limita, por petición de Alejandro, a los 42 casos de `test/registro_ejecuciones/` (24 PU y 18 PS). Véase `README.md` para ejecución, trazabilidad y límites. El catálogo inferior conserva propuestas de diseño con otra numeración; no acredita implementación ni ejecución de los casos adicionales. Los criterios CA son identificadores de trazabilidad añadidos al backlog sin cambiar su contenido; CA-15.1 se divide por sprint y conserva pendiente la parte de menús.

## Niveles y herramientas previstas

Unitarias: Vitest y Vue Test Utils para validadores, componentes, stores y servicios con entradas controladas. Integración: Supabase local real y pgTAP para grants/RLS/funciones/constraints, más cliente SDK para Auth, Edge y concurrencia. Sistema: Playwright con frontend y Supabase reales; no sustituir estas pruebas por mocks de la API. Aceptación: escenarios observables por US, revisados con PO y Calidad. La elección de herramientas es propuesta para el código futuro.

La guía oficial de Vue recomienda Vitest y Vue Test Utils para pruebas de componentes; las interacciones de navegador requieren comprobación adicional [Testing Vue](https://vuejs.org/guide/scaling-up/testing.html). Las pruebas de autorización deben usar tokens de cada identidad: una prueba bajo service_role no valida RLS.

## Entornos y fixtures

Local desechable para migraciones y suite automática. Integración/CI con stack aislado por ejecución, sin base de datos compartida de demostración. Demo con datos ficticios y SMTP apropiado para PA/PS de correo real. El ZIP no contiene usuarios reales, credenciales ni proyectos remotos.

Fixtures propuestos: visitante; cliente A confirmado; cliente B confirmado; cliente C sin confirmar; owner; operator. Productos: Pollo tikka 1250, Paneer tikka 1100, Brocheta mixta 1400, Samosa vegetal 500 y Lassi mango 300 céntimos. Son ejemplos de pantalla, no carta definitiva. Una categoría vacía y un producto retirado sirven para negativas. Pedidos recibidos a t0, a 599.999 s, a 600.000 s, en preparación, entregado y cancelado.

El total de referencia principal es 2×1250 + 300 = 2800 céntimos. El ejemplo P8 de 30,50 € contiene menú y no debe usarse como esperado de C1.

## Tiempo y concurrencia de forma determinista

No esperar diez minutos en cada prueba ni cambiar reloj global de producción. En BD local el harness puede crear fixtures con confirmed_at controlado mediante conexión administrativa solo de tests, o usar un proveedor de reloj sustituible exclusivamente en un esquema de test sin grants públicos. No publicar una RPC para falsificar tiempo/propietario. La implementación productiva usa reloj real de BD.

Para la carrera crítica mantener bloqueo en sesión 1, iniciar mutación en sesión 2, hacer vencer plazo en datos/harness y liberar; comprobar que sesión 2 toma tiempo después de esperar. Repetir con bloqueo de catálogo adicional. En concurrencia registrar resultado de ambas transacciones y snapshot final; deben equivaler a un orden válido de ejecución.

## Criterios de entrada

Historia y decisión aplicables claras; migraciones reproducibles; fixtures controlados; identidades aisladas; configuración de correo correcta; versión/commit identificados. Las pruebas de negocio pendientes de decisión se pueden especificar con el esperado propuesto, pero no se ejecutan para dar aceptación definitiva hasta que ese esperado se acuerde.

## Ejecución y evidencias

1. Elegir casos de la historia y de riesgos transversales en `pruebas/trazabilidad.csv`.
2. Registrar entorno, commit y ejecutor; preparar datos sin mezclar cuentas.
3. Ejecutar pasos, comparar esperado y real y guardar captura/salida redacted en la estructura de evidencias.
4. Anotar fecha UTC y resultado en `registro_ejecuciones.csv`: PASA, FALLA, BLOQUEADO o NO EJECUTADO. No reutilizar un PASA de otro commit como evidencia actual sin justificar regresión.
5. Si falla, crear defecto real con reproducción, impacto y enlace a evidencia. Corregir y volver a probar; mantener histórico de ejecuciones añadiendo filas, no borrando fallos anteriores.

## Criterios de salida

Todos los CA aplicables a C1 tienen al menos una aceptación ejecutada y satisfactoria; pasan casos de seguridad, dinero, ventana y atomicidad. Cero defectos críticos/altos abiertos que permitan fuga de datos, elevación de rol, corrupción o incumplimiento del flujo central. Defectos menores solo pueden quedar con acuerdo del PO/Calidad documentado, sin declarar aprobado lo no ejecutado. Revisión visual y recorrido del sistema completos; informe de pruebas enlaza evidencias al commit candidato.

## Responsabilidades

Desarrollo prepara y mantiene unitarias/integración, casos ligados al diseño, datos de prueba y correcciones; registra defectos y resultados reales de su trabajo. Calidad modera inspecciones, revisa cobertura y verifica criterios de calidad según su plan oficial cuando se aporte. PO valida aceptación de negocio y aclara D02/D03/D08. Cambios gestiona la entrega COD y el tag tras las comprobaciones requeridas por F05. No se sustituyen sus firmas por este documento.

## Cobertura y límites

La matriz enlaza los 22 criterios C1 con los casos; una fila adicional mantiene CA-15.1-C2 diferido. No hay métricas de cobertura de código porque no existe implementación. La meta propuesta es cubrir todas las ramas de las reglas críticas de dinero, permisos, tiempo y transiciones; un porcentaje global no sustituye esos casos. No se ha hecho pentest, carga ni auditoría de una aplicación desplegada.

## Catálogo de casos

El CSV `pruebas/casos_prueba.csv` contiene precondiciones, pasos y resultado esperado de cada caso y es la fuente editable. La siguiente relación se incluye también en el PDF de pruebas para facilitar revisión.

### PU-01 Unitaria US-01

**Criterios:** CA-01.1. **Prioridad:** Alta.

**Precondiciones y datos:** P1 aislada con Auth simulado

**Pasos:** Omitir cada campo obligatorio por separado; correo mal formado; username inválido. Enviar formulario.

**Resultado esperado:** Error en el campo; no invocar alta. Contraseña no se recorta.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PU-02 Unitaria US-02

**Criterios:** CA-02.2. **Prioridad:** Alta.

**Precondiciones y datos:** Callback aislado con respuestas Auth controladas

**Pasos:** Probar token ausente, inválido, caducado y usado. Mantener una sesión previa como dato adverso.

**Resultado esperado:** Ningún estado de éxito por sesión previa; mensaje de enlace inválido y sin activar por cuenta propia.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PU-03 Unitaria US-03

**Criterios:** CA-03.1. **Prioridad:** Alta.

**Precondiciones y datos:** LoginView y servicio aislados

**Pasos:** Simular credenciales inválidas, 429 y error de red; después éxito con roles propios.

**Resultado esperado:** No navegar en fallos; mensaje seguro y sin email; éxito instala sesión una sola vez.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PU-04 Unitaria US-04

**Criterios:** CA-04.2. **Prioridad:** Alta.

**Precondiciones y datos:** Formulario de producto aislado

**Pasos:** Probar precio 0, negativo, 12,345, fuera de máximo y campos en blanco; después 12,50.

**Resultado esperado:** Rechazos sin llamada; 12,50 se convierte exactamente a 1250 céntimos.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PU-05 Unitaria US-05

**Criterios:** CA-05.1. **Prioridad:** Alta.

**Precondiciones y datos:** Modo edición de P11 aislado

**Pasos:** Abrir producto; intentar editar nombre/categoría; guardar descripción/precio nuevos.

**Resultado esperado:** Nombre/categoría solo lectura; payload contiene campos permitidos y expected_version.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PU-06 Unitaria US-06

**Criterios:** CA-06.1. **Prioridad:** Alta.

**Precondiciones y datos:** P10 con servicio simulado

**Pasos:** Pulsar Retirar, cancelar diálogo y después confirmar con éxito del servicio.

**Resultado esperado:** Cancelar no llama servicio; confirmar una vez refresca la lista; histórico local no se reescribe.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PU-10 Unitaria US-10

**Criterios:** CA-10.1. **Prioridad:** Alta.

**Precondiciones y datos:** HomeView con categorías controladas

**Pasos:** Renderizar 3 categorías, luego cero y luego error.

**Resultado esperado:** Tarjetas sin recuento; sin enlace Menú C1; vacío/error legibles.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PU-11 Unitaria US-11

**Criterios:** CA-11.1. **Prioridad:** Alta.

**Precondiciones y datos:** CategoryView con datos de servicio controlados

**Pasos:** Cambiar categoryId mientras una consulta anterior termina después.

**Resultado esperado:** Solo se presenta la categoría actual; respuesta tardía anterior no sobrescribe.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PU-12 Unitaria US-12

**Criterios:** CA-12.1. **Prioridad:** Alta.

**Precondiciones y datos:** ProductDetailView aislada

**Pasos:** Mostrar nombre, descripción y 1250 céntimos; después producto no disponible.

**Resultado esperado:** 12,50 €; texto correcto; no permitir añadir el retirado.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PU-15 Unitaria US-15

**Criterios:** CA-15.1-C1;CA-15.2. **Prioridad:** Alta.

**Precondiciones y datos:** Carrito en memoria vacío

**Pasos:** Añadir 2×1250 y 1×300; fusionar dos entradas del mismo producto; probar 0, fracción y >99.

**Resultado esperado:** Total preliminar 2800 céntimos; una línea por producto; cantidades inválidas rechazadas.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PU-16 Unitaria US-16

**Criterios:** CA-16.1. **Prioridad:** Alta.

**Precondiciones y datos:** P8 con presupuesto simulado

**Pasos:** Cambiar cantidades después de presupuestar; pulsar confirmar antes de recotizar; después doble clic al enviar.

**Resultado esperado:** Fingerprint anterior inválido; botón bloqueado hasta revisión; una clave por intento lógico.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PU-17 Unitaria US-17

**Criterios:** CA-17.1;CA-17.2. **Prioridad:** Alta.

**Precondiciones y datos:** Reloj de presentación controlado; no se pretende validar backend

**Pasos:** Renderizar tiempos 599999 ms, 600000 ms y posterior; simular cambio de hora local y refetch.

**Resultado esperado:** Presentación coherente; vencido deshabilita; server_now de refetch corrige deriva; servidor sigue siendo autoridad.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PU-18 Unitaria US-18

**Criterios:** CA-18.2;CA-18.3. **Prioridad:** Alta.

**Precondiciones y datos:** Panel de restaurante aislado

**Pasos:** Recibido antes/después de plazo, preparación, entregado y cancelado.

**Resultado esperado:** Solo mostrar transiciones de D03; terminales sin acciones; enviar expected_version.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PU-19 Unitaria US-19

**Criterios:** CA-19.1. **Prioridad:** Alta.

**Precondiciones y datos:** Vista de seguimiento y temporizadores controlados

**Pasos:** Avanzar estado del servicio; ocultar pestaña; volver a foco; desmontar vista.

**Resultado esperado:** Refetch al foco y ≤5 s visible; detener intervalos ocultos/desmontados; no actualizar estado por tiempo transcurrido.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-01A Aceptación US-01

**Criterios:** CA-01.1;CA-01.2;CA-01.3. **Prioridad:** Alta.

**Precondiciones y datos:** Correo de prueba nuevo y capturador local operativo

**Pasos:** Completar P1 con datos válidos; revisar P2 y buzón de prueba.

**Resultado esperado:** Perfil y cuenta pendientes; correo contiene asunto y enlace único; mensaje de solicitud de envío; sin acceso operativo antes de activar.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-01B Aceptación US-01

**Criterios:** CA-01.1. **Prioridad:** Alta.

**Precondiciones y datos:** Sin sesión; usuarios controlados

**Pasos:** Enviar registro con cada campo obligatorio vacío y con username repetido.

**Resultado esperado:** Errores claros sin alta incompleta ni privilegios; no exponer el correo asociado a otro usuario.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-02A Aceptación US-02

**Criterios:** CA-02.1. **Prioridad:** Alta.

**Precondiciones y datos:** Cuenta pendiente con correo capturado

**Pasos:** Abrir enlace en otro navegador; confirmar; iniciar sesión con usuario/contraseña.

**Resultado esperado:** Cuenta confirmada; login válido; navegación coherente P2→P3.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-02B Aceptación US-02

**Criterios:** CA-02.2. **Prioridad:** Alta.

**Precondiciones y datos:** Token usado y token manipulado disponibles

**Pasos:** Abrir enlace ya usado y otro alterado; verificar también expiración en configuración local de prueba.

**Resultado esperado:** Aviso de enlace inválido/usado/caducado; no cambia otra cuenta ni concede acceso.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-03A Aceptación US-03

**Criterios:** CA-03.1. **Prioridad:** Alta.

**Precondiciones y datos:** Cliente A confirmado y B sin confirmar

**Pasos:** Entrar con username de A y password correcto; luego incorrecto, inexistente y B.

**Resultado esperado:** Solo A correcto obtiene acceso; el resto se deniega sin revelar email ni motivo de existencia.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-04A Aceptación US-04

**Criterios:** CA-04.1. **Prioridad:** Alta.

**Precondiciones y datos:** Owner confirmado y categoría existente

**Pasos:** Crear producto de 12,50 € en P11; abrir categoría pública.

**Resultado esperado:** Producto guardado con categoría y precio correcto, visible en intervalo D12.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-04B Aceptación US-04

**Criterios:** CA-04.2. **Prioridad:** Alta.

**Precondiciones y datos:** Owner confirmado

**Pasos:** Intentar alta sin nombre, descripción, precio o categoría.

**Resultado esperado:** Mensaje por dato obligatorio y ningún producto parcial.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-05A Aceptación US-05

**Criterios:** CA-05.1. **Prioridad:** Alta.

**Precondiciones y datos:** Producto activo y dos vistas abiertas

**Pasos:** Cambiar descripción y precio desde owner; consultar portal como cliente sin caché antigua.

**Resultado esperado:** Cambios visibles ≤5 s en red disponible; pedidos existentes conservan sus snapshots.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-06A Aceptación US-06

**Criterios:** CA-06.1. **Prioridad:** Alta.

**Precondiciones y datos:** Producto activo con pedido histórico

**Pasos:** Retirar desde P10; consultar P5 y URL directa P6; abrir pedido anterior.

**Resultado esperado:** Fuera de carta pública; enlace directo no permite comprar; pedido anterior conserva nombre/precio.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-10A Aceptación US-10

**Criterios:** CA-10.1. **Prioridad:** Alta.

**Precondiciones y datos:** Categorías con productos activos y una categoría vacía

**Pasos:** Abrir P4 como visitante.

**Resultado esperado:** Categorías actuales visibles sin contadores; categoría sin activos no se ofrece como carta.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-11A Aceptación US-11

**Criterios:** CA-11.1. **Prioridad:** Alta.

**Precondiciones y datos:** Una categoría con 2 activos, 1 retirado y otro de distinta categoría

**Pasos:** Seleccionar categoría y recorrer lista.

**Resultado esperado:** Exactamente los 2 activos correctos, con nombres/precios; no mezcla otra categoría.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-12A Aceptación US-12

**Criterios:** CA-12.1. **Prioridad:** Alta.

**Precondiciones y datos:** Producto activo con datos conocidos

**Pasos:** Abrir P6 desde P5.

**Resultado esperado:** Nombre, descripción y precio idénticos a catálogo autorizado.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-15A Aceptación US-15

**Criterios:** CA-15.1-C1;CA-15.2. **Prioridad:** Alta.

**Precondiciones y datos:** Cliente A confirmado; Pollo tikka 1250 y Lassi 300

**Pasos:** Añadir 2 Pollos y 1 Lassi; revisar carrito.

**Resultado esperado:** Productos independientes combinados; cantidades 2/1; total 2800. No se declara completada mezcla con menús.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-16A Aceptación US-16

**Criterios:** CA-16.1. **Prioridad:** Alta.

**Precondiciones y datos:** Carrito anterior con presupuesto vigente

**Pasos:** Revisar productos, cantidades, 28,00 € y dirección; confirmar una vez.

**Resultado esperado:** Antes de confirmar se ve resumen; después existe un pedido recibido de 2800, líneas correctas, confirmado y con plazo de 10 minutos.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-16B Aceptación US-16

**Criterios:** CA-16.1. **Prioridad:** Alta.

**Precondiciones y datos:** Carrito presupuestado; owner cambia precio

**Pasos:** Confirmar con fingerprint anterior; revisar nuevo presupuesto y reconfirmar conscientemente.

**Resultado esperado:** Primer intento no crea pedido; se informa cambio; solo la nueva confirmación crea compra al importe revisado.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-17A Aceptación US-17

**Criterios:** CA-17.1. **Prioridad:** Alta.

**Precondiciones y datos:** Pedido A confirmado a t0; reloj BD de prueba controlado

**Pasos:** A t0+599.999 s modificar de 2 a 1 Pollo; revisar detalle.

**Resultado esperado:** Cambio permitido, total actualizado, misma fecha de confirmación; sin coste añadido.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-17B Aceptación US-17

**Criterios:** CA-17.1. **Prioridad:** Alta.

**Precondiciones y datos:** Otro pedido A recibido y editable

**Pasos:** Cancelar a t0+599.999 s y revisar cliente/restaurante.

**Resultado esperado:** Cancelado terminal; deja de figurar activo; snapshot conservado y sin recargo.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-17C Aceptación US-17

**Criterios:** CA-17.2. **Prioridad:** Alta.

**Precondiciones y datos:** Dos pedidos con confirmed_at de prueba fijado en BD

**Pasos:** A t0+600.000 s y t0+600.001 s intentar modificar y cancelar en ambos.

**Resultado esperado:** Ambas acciones rechazadas en cada frontera; mensaje de plazo; ningún dato alterado.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-18A Aceptación US-18

**Criterios:** CA-18.1. **Prioridad:** Alta.

**Precondiciones y datos:** Owner/operator y varios pedidos

**Pasos:** Abrir P13, seleccionar detalle y revisar productos, cantidades, total, nombre y dirección.

**Resultado esperado:** Toda la información operativa correcta; cliente normal no accede al panel/datos globales.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-18B Aceptación US-18

**Criterios:** CA-18.2. **Prioridad:** Alta.

**Precondiciones y datos:** Pedido recibido con ventana terminada y cliente en P9

**Pasos:** Restaurante marca en preparación; cliente refresca o espera polling.

**Resultado esperado:** Estado persistido y visible al cliente ≤5 s con red disponible; evento registra actor/versión.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-18C Aceptación US-18

**Criterios:** CA-18.3. **Prioridad:** Alta.

**Precondiciones y datos:** Pedido en preparación

**Pasos:** Marcar entregado y volver a consultar; intentar retroceder.

**Resultado esperado:** Entregado persistido y terminal; retroceso rechazado.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PA-19A Aceptación US-19

**Criterios:** CA-19.1. **Prioridad:** Alta.

**Precondiciones y datos:** Cliente con varios pedidos de distinto estado

**Pasos:** Abrir Mis pedidos y cada detalle, actualizar estado desde restaurante y volver a consultar.

**Resultado esperado:** Solo propios y estado actual en cada consulta, incluido cancelado como terminal separado.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PI-01 Integración US-01

**Criterios:** CA-01.1;CA-01.2. **Prioridad:** Alta.

**Precondiciones y datos:** Supabase local vacío y trigger instalado

**Pasos:** Forzar fallo del trigger de perfil en entorno local, después reintentar sin fallo; probar dos altas simultáneas mismo username.

**Resultado esperado:** Fallo revierte identidad/perfil/rol; carrera deja una sola cuenta/perfil con username; no quedan huérfanos.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PI-02 Integración US-01;US-03

**Criterios:** CA-03.1. **Prioridad:** Alta.

**Precondiciones y datos:** Cliente nuevo; clientes SDK aislados

**Pasos:** Registrar con metadata role=owner y confirmed=true; intentar modificar metadata y roles por API.

**Resultado esperado:** Rol sigue customer; email pendiente; sin privilegios ni writes directos a roles.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PI-03 Integración US-03

**Criterios:** CA-03.1. **Prioridad:** Alta.

**Precondiciones y datos:** Adaptador real con límites técnicos

**Pasos:** Enviar intentos desde varias instancias simuladas y distintos usernames/IP fiables hasta umbrales.

**Resultado esperado:** Contador compartido atómico; 429 al superar límites; sin credenciales/correos en respuesta o logs; CORS no permite origen ajeno.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PI-04 Integración US-04;US-05;US-06

**Criterios:** CA-04.1;CA-05.1;CA-06.1. **Prioridad:** Alta.

**Precondiciones y datos:** Owner, operator, cliente y anon

**Pasos:** Invocar create/update/retire con cada identidad y escribir directamente products con authenticated.

**Resultado esperado:** Solo RPC de owner muta; operator/cliente/anon denegados; DML directo denegado incluso owner del negocio.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PI-05 Integración US-16

**Criterios:** CA-16.1. **Prioridad:** Alta.

**Precondiciones y datos:** Carrito válido y precio real 1250

**Pasos:** Enviar total/precio/customer_id manipulados o campos desconocidos a confirmación.

**Resultado esperado:** Payload desconocido rechazado o ignorado sin efecto según validador documentado; precio/propietario siempre del servidor y total correcto.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PI-06 Integración US-16

**Criterios:** CA-16.1. **Prioridad:** Alta.

**Precondiciones y datos:** Supabase local con punto de fallo de prueba

**Pasos:** Provocar error al crear segunda línea/evento de confirmación.

**Resultado esperado:** Rollback de cabecera, todas las líneas y evento; cero pedidos parciales. El fallo artificial existe solo en harness de tests local.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PI-07 Integración US-16

**Criterios:** CA-16.1. **Prioridad:** Alta.

**Precondiciones y datos:** Misma cuenta, clave y petición válida

**Pasos:** Lanzar dos confirmaciones concurrentes; repetir tras retirar el producto y tras editar pedido; reutilizar clave con otros items.

**Resultado esperado:** Un único pedido; reintentos mismo hash recuperan pedido actual; contenido distinto produce IDEMPOTENCY_CONFLICT.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PI-08 Integración US-16;US-17;US-19

**Criterios:** CA-17.1;CA-19.1. **Prioridad:** Alta.

**Precondiciones y datos:** Clientes A/B confirmados, cada uno con pedido

**Pasos:** A consulta/edita/cancela pedido de B y consulta items/events por Data API; después B consulta propio.

**Resultado esperado:** A no obtiene filas ni altera B; NOT_FOUND en detalle ajeno; B recibe contenido real esperado.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PI-09 Integración US-17

**Criterios:** CA-17.1;CA-17.2. **Prioridad:** Alta.

**Precondiciones y datos:** BD local con reloj de prueba inyectable solo en harness o fixtures/locks controlados

**Pasos:** A inicia edición antes de plazo pero espera bloqueo hasta después de 600 s; repetir espera en catálogo antes de escritura.

**Resultado esperado:** Rechazo por plazo al tomar/revalidar reloj; no usar hora de inicio de transacción como tiempo válido.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PI-10 Integración US-17;US-18

**Criterios:** CA-17.1;CA-18.2. **Prioridad:** Alta.

**Precondiciones y datos:** Mismo pedido y versión; dos sesiones

**Pasos:** Competir edición/cancelación y transición de preparación cerca del límite; competir dos ediciones.

**Resultado esperado:** Resultado serializable a reglas: una versión ganadora; la otra conflicto o plazo/estado inválido; sin edición después de preparar.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PI-11 Integración US-05;US-17

**Criterios:** CA-05.1;CA-17.1. **Prioridad:** Alta.

**Precondiciones y datos:** Pedido con 2 unidades a 1250; catálogo pasa a 1400 y luego retirado

**Pasos:** Editar a 1 unidad; intentar subir a 3 tras retirada; añadir otro producto nuevo activo.

**Resultado esperado:** Mantiene 1250 para existente; retirada permite reducir pero rechaza aumentar; nuevo toma precio actual; total exacto.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PI-12 Integración US-18

**Criterios:** CA-18.2;CA-18.3. **Prioridad:** Alta.

**Precondiciones y datos:** Operator, cliente y pedidos en todos los estados

**Pasos:** Invocar transiciones antes/a partir de plazo, salto a entregado, retrocesos y cancelados.

**Resultado esperado:** Solo staff y transiciones permitidas; recibido no prepara a 599.999 s, sí a 600 s; terminales sin cambios.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PI-13 Integración US-01;US-06;US-19

**Criterios:** CA-06.1;CA-19.1. **Prioridad:** Alta.

**Precondiciones y datos:** Matriz de roles y tablas sembradas

**Pasos:** Ejecutar select y DML directo por tabla con anon, A, B, owner y operator; incluir vistas y helpers.

**Resultado esperado:** Coincide con matriz de seguridad; comprobar filas permitidas positivas y ausencias/rechazos; ninguna vista/helper permite bypass.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PI-14 Integración US-16;US-17

**Criterios:** CA-16.1;CA-17.1. **Prioridad:** Alta.

**Precondiciones y datos:** Catálogo y pedido controlados

**Pasos:** Probar enteros límite, cantidades repetidas fusionadas, negativo, fracción, 0 líneas, 101 productos y total sobre máximo.

**Resultado esperado:** Validación servidor rechaza fuera de rango; no overflow, redondeos ni cambios parciales.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PI-15 Integración US-05;US-18

**Criterios:** CA-05.1;CA-18.2. **Prioridad:** Alta.

**Precondiciones y datos:** Versiones conocidas de producto/pedido

**Pasos:** Enviar update con versión antigua; repetir después de pérdida de respuesta y recargar.

**Resultado esperado:** Conflicto explícito, recarga muestra dato actual; no sobrescribe cambios confirmados.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PS-01 Sistema US-01;US-02;US-03;US-10;US-11;US-12;US-15;US-16;US-18;US-19

**Criterios:** CA-01.2;CA-02.1;CA-16.1;CA-18.3;CA-19.1. **Prioridad:** Alta.

**Precondiciones y datos:** Stack local real, correo capturado y cuenta restaurante

**Pasos:** Registrar→activar→login→categoría→producto→carrito→confirmar→preparar después de plazo→entregar→seguir.

**Resultado esperado:** Flujo completo sin mocks de API; cliente y restaurante comparten el mismo estado persistido.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PS-02 Sistema US-03;US-17;US-19

**Criterios:** CA-03.1;CA-17.2;CA-19.1. **Prioridad:** Alta.

**Precondiciones y datos:** Sesión A con carrito y pedido

**Pasos:** Caducar sesión durante edición; recuperar foco; salir; entrar con B; abrir URL de A y manipular reloj navegador.

**Resultado esperado:** No mutar sin sesión; datos/carrito A borrados; B sin acceso; reloj local no cambia plazo servidor.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PS-03 Sistema US-16;US-17

**Criterios:** CA-16.1;CA-17.1. **Prioridad:** Alta.

**Precondiciones y datos:** Carrito revisado y red interceptable

**Pasos:** Cortar respuesta después del commit de confirmación; reintentar con misma clave. Cortar respuesta de edición y recargar.

**Resultado esperado:** Una compra; carrito se conserva hasta resolver; edición se reconcilia con versión actual sin sobrescribir.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PS-04 Sistema US-01;US-04;US-15;US-16;US-17;US-18

**Criterios:** CA-01.1;CA-04.2;CA-16.1;CA-17.2;CA-18.1. **Prioridad:** Alta.

**Precondiciones y datos:** Datos ficticios y vistas a 390/1440 px

**Pasos:** Recorrer pantallas S1 con teclado; probar errores, vacío, carga y diálogos; comparar referencias.

**Resultado esperado:** Sin controles cortados; etiquetas/foco/errores legibles; no contadores P4 ni enlaces S2; P15 no muestra estado contradictorio.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PS-05 Sistema US-01;US-02

**Criterios:** CA-01.2;CA-02.1. **Prioridad:** Alta.

**Precondiciones y datos:** Entorno demo, SMTP y destinatario autorizado de prueba

**Pasos:** Registrar y activar con correo real de prueba, verificando origen/URL de retorno y enlace en otro dispositivo.

**Resultado esperado:** Correo realmente recibido y activación correcta; distinguir de capturador local. Sin SMTP configurado el caso queda BLOQUEADO, no aprobado.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.


### PS-06 Sistema US-03;US-18;US-19

**Criterios:** CA-03.1;CA-18.1;CA-19.1. **Prioridad:** Alta.

**Precondiciones y datos:** Build candidata de demo sin datos personales reales

**Pasos:** Inspeccionar bundle/configuración y logs de fallos; navegar origen no permitido y llamadas directas; verificar rutas privadas.

**Resultado esperado:** Sin secretos/credenciales/PII en bundle/logs; sin acceso indebido; errores de servidor no revelan detalles SQL.

**Resultado real, fecha y evidencia:** sin ejecutar; registrar en CSV.
