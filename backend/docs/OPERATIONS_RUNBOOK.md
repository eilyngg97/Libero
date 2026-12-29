# Operations Runbook

Fecha: 2026-03-06
Alcance: backup/retencion, monitoreo y rollback backend.

## Asistencias en la ficha del atleta

- La ficha administrativa muestra, por mes, los registros del atleta en listas guardadas de todas las sedes del tenant: presentes, ausentes, justificadas y sin marcar, ademas de las tres sesiones mas recientes. Las sesiones sin lista no se interpretan como ausencias.
- `GET /api/asistencias/alumno/:id?mes=AAAA-MM` requiere rol administrativo y permisos de alumnos y asistencias. Consulta unicamente al atleta solicitado. El indice `registros.alumno` y `fecha` permite localizar sus listas; con `autoIndex` habilitado, Mongoose lo crea al cargar el modelo del tenant. Si esta deshabilitado, gestionar el indice mediante el procedimiento operativo correspondiente. Desplegar y reiniciar el backend para cargar la ruta.

## Asignacion de entrenadores a grupos

- Los grupos guardan `entrenadores_ids` (IDs del modelo Entrenador del tenant) y `entrenadores_externos` (nombres informativos). El acceso del entrenador se verifica solo por ID, nunca por nombres, apellidos o texto externo. El servidor obtiene el perfil por su usuario autenticado y conserva la restriccion de sedes habilitadas.
- El selector devuelve objetos `{ _id, nombre }` y distingue homonimos por el sufijo de su ID. Seleccionar un registro otorga la asignacion; escribir un nombre libre lo agrega como externo sin acceso. Solo la administracion o roles no entrenadores con `asistencias.manage` pueden configurar los grupos.
- Los nombres mostrados en la configuracion se actualizan desde el catalogo por ID; los snapshots de asistencias anteriores conservan sus nombres historicos. El historial mensual y por rango aplica el mismo filtro de grupos asignados. No se modifica el historial del atleta.
- Si existen grupos antiguos sin IDs, antes de desplegar hacer backup y simular desde `backend`: `npm run asistencias:migrate:entrenadores:dry -- --tenant-id <id>`. Revisar las asignaciones y `revisionManual`. Para todas las academias activas, usar `--all-tenants` en lugar de `--tenant-id`. Sin grupos existentes no es necesario ejecutar la migracion.
- La migracion vincula solo coincidencias unicas de nombre completo dentro del tenant (ignorando mayusculas y espacios repetidos). Los homonimos y nombres sin coincidencia se conservan como externos sin acceso; los ambiguos se listan para seleccion manual. No busca por nombre parcial ni apellido aislado.
- Aplicar despues de revisar: `npm run asistencias:migrate:entrenadores -- --tenant-id <id>`. Es idempotente: omite grupos con `entrenadores_ids`, incluso si esta vacio. Si cambia un grupo durante la ejecucion, no lo sobrescribe y reporta conflicto.
- Coordinar backend, migracion y frontend en la misma ventana de despliegue: los grupos antiguos sin IDs no dan acceso al entrenador hasta migrarlos o asignarlos manualmente. Verificar el indice `{ entrenadores_ids: 1, sede: 1 }` en cada tenant y comprobar los accesos antes de habilitar el modulo.

### Pruebas de asistencias

- Backend desde la raiz en PowerShell: `$env:RUN_MONGO_ASISTENCIA_TESTS = '1'; npm --prefix backend test -- --runTestsByPath tests\asistencia.test.js tests\asistenciaEntrenadoresMigration.test.js`. Requiere MongoDB local en `127.0.0.1:27017`; crea y elimina exclusivamente bases temporales `libero_qa_asistencias_*`. Desactivar despues con `Remove-Item Env:RUN_MONGO_ASISTENCIA_TESTS`. No ejecutar contra produccion.
- Frontend desde la raiz: `npm --prefix my-react-app test -- --watchAll=false --runInBand --runTestsByPath src\components\Asistencias.test.js src\components\AlumnoAsistencias.test.js src\components\MiPerfilEntrenador.test.js`. Ejecutar sin compilacion concurrente.
- Las pruebas de Asistencias fijan el reloj sin reemplazar los temporizadores y limpian la cache de estilos de cada caso. Los dos flujos largos de integrantes tienen un limite de 15 segundos; el caso de paginacion conserva su limite de 40 segundos.

## Perfil de entrenador

- El telefono del perfil propio muestra la bandera de Venezuela y el prefijo fijo `+58`; se ingresan 10 digitos sin el cero nacional y se guarda en formato internacional. Los numeros existentes con prefijo `0` o `58` se adaptan al abrir el formulario.
- Los avisos del perfil aparecen arriba a la derecha con entrada desde la derecha, cierre manual y duracion de 6 segundos. Los errores de carga mantienen la opcion de reintentar.
- Al crear un entrenador, su usuario es el correo proporcionado o `<cedula>@entrenador.local` si no se proporciona; la contrasena inicial es la cedula. Se rechaza un correo ya asociado a otra cuenta, sin vincular cuentas ni cambiar contrasenas existentes.
- Al cambiar el correo desde el perfil propio o administracion se actualiza tambien el usuario de acceso de la cuenta completa, incluidos sus otros roles; desde el perfil propio se requiere la contrasena actual. Cambiar la cedula no cambia el usuario ni la contrasena. No se puede borrar el correo al editarlo.
- Correo y usuario se guardan en una transaccion obligatoria dentro del tenant. Requiere replica set o cluster sharded; si MongoDB no admite transacciones, responde `503` sin guardar cambios parciales. La edicion de cedula, fecha y otros datos no requiere transaccion.
- Desplegar y reiniciar el backend junto con el frontend. No se migran automaticamente las cuentas existentes; conservan sus credenciales hasta que se edite el correo.

## Foto de perfil del atleta

- `PATCH /api/alumnos/:id/foto` recibe solo el archivo `foto` y devuelve `{ foto: "/uploads/<tenant>/alumnos/<archivo>" }` despues de guardar la URL. Requiere autenticacion y la misma validacion de propiedad del atleta que su formulario. Los otros campos enviados se ignoran: no actualiza representante, datos personales ni mensualidades.
- Acepta JPG, PNG, WebP, GIF o AVIF de hasta 10 MB y verifica que el contenido sea una imagen. El portal convierte HEIC antes del recorte y envia una imagen compatible.
- Si el guardado no se confirma, devuelve un error y no anuncia exito. No elimina una subida despues de un error de escritura ambiguo, porque Mongo puede haber guardado la URL; tampoco borra la foto anterior.
- Desplegar backend antes del frontend para habilitar la nueva ruta. No requiere migraciones ni transacciones multidocumento.
- Prueba Mongo local: desde backend en PowerShell, `$env:RUN_MONGO_PROFILE_TESTS = '1'; npm test -- --runTestsByPath tests\fotoPerfil.mongo.test.js`. Usa una base y carpeta de imagenes temporales `libero-qa-foto-*` y las elimina al terminar. Desactivar despues con `Remove-Item Env:RUN_MONGO_PROFILE_TESTS`. No ejecutarla contra produccion.

## Consultas del formulario del atleta

- `GET /api/alumnos/categoria-sugerida` admite al representante autenticado (`usuario`), con o sin fecha de nacimiento. Solo consulta las categorias del tenant; no cambia atletas ni otorga permisos de gestion.
- Los demas roles conservan el requisito `alumnos.manage`; la previsualizacion y asignacion masiva siguen exigiendo ese permiso tambien al representante.
- Reiniciar el backend al desplegar esta correccion para cargar el permiso de consulta. La disponibilidad de franela conserva la autenticacion y el formulario envia el token.

## Guardado de reglas de categorias

- `PATCH /api/configuracion` combina los campos de categorias antes de validarlos. Las reglas nuevas reemplazan las anteriores, incluso si estas estaban vacias o eran invalidas.
- Si se omiten las reglas, conserva las existentes; si no hay reglas almacenadas, usa las predeterminadas. Una lista nueva vacia, rangos invertidos o solapados siguen devolviendo `400` sin guardar.
- Reiniciar el backend al desplegar. No requiere migraciones. Prueba desde backend: `npm test -- --runTestsByPath tests\categoriasConfig.test.js`.
- La pantalla de categorias muestra el resultado del guardado y la asignacion en una tarjeta superior derecha, con cierre manual o automatico a los seis segundos. Los errores de previsualizacion permanecen en el dialogo.

## Edicion de reposos

- Cambiar un reposo activo a `Indefinido` elimina su fecha final. Desde la fecha de inicio, las mensualidades no pagadas quedan `Exento por reposo` con monto esperado 0; las pagadas, incluso futuras, se conservan sin cambios ni devoluciones.
- La sincronizacion considera las cuotas existentes y crea la del mes inicial si falta. El generador mensual compartido aplica la exencion a las cuotas que se creen despues, mientras el periodo este cubierto por el reposo.
- Un reposo `Finalizado` mantiene su fecha final; los meses fuera del rango vuelven a calcularse segun la configuracion y los pagos del alumno.
- Editar guarda reposo, mensualidades y ajustes de saldo en una transaccion obligatoria. Un fallo revierte todos esos cambios. Requiere replica set o cluster sharded; sin soporte de transacciones devuelve `503`, sin fallback ni escrituras parciales.
- Prueba local Mongo: desde backend en PowerShell, `$env:RUN_MONGO_REPOSO_TESTS = '1'; npm test -- --runTestsByPath tests\reposos.mongo.test.js`. Usa solo una base temporal `libero_qa_reposo_*` en `127.0.0.1:27017`, replica set `rs0`, y la elimina al terminar. Desactivar despues con `Remove-Item Env:RUN_MONGO_REPOSO_TESTS`. No ejecutarla contra produccion.

## Exportacion de mensualidades

- El Excel de mensualidades incluye `Fecha de pago` para filas con estado `Pagado`. Usa la fecha mas reciente de los pagos registrados, o la fecha historica de la cuota si no hay detalle. Otros estados y cuotas sin fecha registrada dejan la celda vacia. Conserva los filtros aplicados antes de exportar. Desplegar y reiniciar el backend junto con el frontend para incluir las fechas de los detalles de pago.

## Eliminacion definitiva de mensualidades

- `DELETE /api/mensualidades/:id` requiere `mensualidades.manage` y un cuerpo JSON con `motivo` obligatorio (1-1000 caracteres sin espacios exteriores). La eliminacion es definitiva para ese alumno, mes y anio.
- Guarda en `MensualidadEliminada`, dentro de la base del tenant, la cuota original completa, nombre del alumno, sede, motivo, fecha e identidad/rol del responsable. No ofrece edicion, restauracion ni borrado del archivo desde la API.
- Solo elimina cuotas sin pagos ni creditos vinculados. Si hay pagos, credito aplicado u origenes de saldo a favor, responde `409` sin modificar nada; primero hay que resolver esos movimientos mediante sus operaciones financieras correspondientes.
- Archivo y borrado se confirman juntos en una transaccion obligatoria. Mongo standalone devuelve `503`; no deja una cuota borrada sin evidencia ni una cuota vigente bloqueada por una auditoria parcial.
- El generador compartido (cron, catch-up al iniciar y generacion manual) omite los periodos archivados y continua con los demas meses. El adelanto y el registro inicial rechazan un periodo eliminado. Un reingreso que incluya algun periodo eliminado se rechaza antes de crear cuotas.
- En Mensualidades, `Mensualidades eliminadas` respeta el mes y la sede seleccionados; `Todos` consulta todos los meses. El mes corresponde al periodo de la cuota, no a la fecha de eliminacion. Presenta monto, motivo y responsable por separado, con referencias de auditoria desplegables. `GET /api/mensualidades/eliminadas` requiere `mensualidades.manage`, admite `sede`, `id_alumno`, `mes` (entero 1-12, opcional) y `pagina`, y entrega hasta 25 registros por pagina. Filtra antes de paginar y contar.
- Las eliminaciones realizadas antes de este cambio no tienen marca historica y no quedan protegidas retroactivamente. No reconstruirlas suponiendo que todo mes faltante fue eliminado; contrastar respaldos y registros administrativos antes de cualquier migracion.
- Desplegar esta version en TODAS las instancias que generan cuotas, incluidos workers/cron externos, antes de usar la eliminacion definitiva. Volver a una version anterior que ignore el archivo puede regenerar los periodos excluidos. Respaldar tambien esta nueva coleccion y reiniciar los procesos backend al desplegar.
## Reporte de pagos y habito de pago

- Mensualidades > Reporte de pagos usa el mes seleccionado y la sede actual (o todas las sedes). Requiere un mes concreto; con Todos queda deshabilitado. Dentro del reporte se elige anio y un rango opcional de dias del mismo mes.
- `GET /api/mensualidades/reporte-pagos?mes=11&anio=2026&id_sede=...&desde=2026-11-01&hasta=2026-11-15` requiere autenticacion y `mensualidades.view`. El rol usuario no puede acceder al reporte colectivo. No admite meses futuros, fechas inexistentes, rangos invertidos ni dias fuera del mes.
- Consulta exclusivamente la base del tenant; no recalcula cuotas, aplica recargos, consume credito ni escribe documentos. Las fechas administrativas guardadas a medianoche UTC conservan su dia; los timestamps con hora se interpretan en Caracas. Ambos extremos del rango son inclusivos.
- El reporte abre en `Cuotas del mes`: incluye todas las cuotas del mes/anio y sede consultados, independientemente del rango de fechas de caja. Cuenta cuotas pagadas segun su estado vigente e identifica pagos anticipados, en el mes o posteriores usando el pago confirmado que completa la cuota, no el primer abono ni un sobrepago posterior. Las cuotas pagadas sin evidencia de fecha, incluidas las cubiertas con credito, cuentan como pagadas sin inventar una fecha. La respuesta incluye `cuotas_del_mes`; su Excel usa periodo, estado y fecha de cancelacion.
- `Dinero recibido` (antes `Pagos recibidos`) usa la fecha del pago, no el periodo de la cuota. Un pago en noviembre de la cuota de octubre aparece en noviembre e identifica octubre en su desglose. Agrupa por cabecera de PagoAgrupado y no duplica el importe por atleta. Si un grupo cubre varias sedes, solo suma las asignaciones de la sede consultada; el contador cuenta ese grupo una vez en la seleccion. Esta vista conserva sus importes y filtros; su Excel se identifica como dinero recibido.
- Ambos Excel colorean la celda `Estado`: verde para pagado/confirmado, rojo para insolvente/retrasado, amarillo para pendiente/en revision, azul para exonerado/becado/reposo y marron para abono.
- Separa importes confirmados y en revision segun el estado VIGENTE del grupo o la mensualidad; no pretende reconstruir la fecha historica de aprobacion. Rechazados/anulados y aplicaciones de credito sin transferencia no se cuentan como dinero recibido. Sin evidencia de confirmacion no clasifica un pago como confirmado.
- Habito usa todo el historial registrado de cuotas y pagos, sin limite de tres meses ni corte por el mes/anio/rango de recibidos. Incluye periodos antiguos, el actual y cancelaciones posteriores al mes consultado. Busca el primer pago acumulado que completa cada cuota con pagos confirmados y la tolerancia financiera existente (no el primer abono). Excluye cuotas de inscripcion/reingreso, exoneraciones, becas, reposos exentos y cuotas con credito aplicado/provisional, porque no hay una fecha completa verificable de transferencia para esas cuotas.
- Clasifica del 1 al 5, del 6 al 15, despues del 15, anticipado o en meses posteriores al periodo de la cuota. Siempre muestra la frecuencia maxima, aunque solo haya una cuota o una coincidencia. Con al menos dos cuotas analizadas, una mayoria estricta se presenta como Habito consistente; en los demas casos indica Mayor frecuencia. Cuando hay empate muestra todas las franjas empatadas con la etiqueta Mayor frecuencia (empate), sin elegir una arbitrariamente ni mostrar Sin franja predominante. Solo sin evidencia indica Sin cuotas completadas. La API conserva franja para consistencia y franja_frecuente para una ganadora unica; franjas_frecuentes contiene TODAS las franjas con frecuencia maxima, o un arreglo vacio sin evidencia. El frontend requiere este arreglo y filtra al alumno por cualquiera de sus franjas maximas. Excel usa la misma descripcion y cantidad de coincidencias por franja.
- La cobertura superior corresponde a la sede o conjunto de sedes, no al numero de cuotas de cada alumno. La evidencia individual muestra N cuotas analizadas y cuantas coinciden; en empates indica M por franja para no sumarlas ni confundirlas. En los detalles cada cancelacion incluye su franja. El selector de anio solo se muestra en recibidos; Excel de habitos se identifica como historial completo. Es una aproximacion basada en datos y montos actuales, no un pronostico ni un historial inmutable de importes anteriores.
- Los filtros locales de alumno/representante y estado o tendencia se aplican antes de paginar y exportar. Los contadores y montos de recibidos corresponden a los pagos filtrados. Excel exporta todos los resultados filtrados, no solo la pagina visible. Un fallo de consulta no se presenta como cero pagos; se bloquea la exportacion y se ofrece reintento.
- Desplegar frontend y reiniciar el backend para cargar la nueva ruta. No se requieren cambios manuales de datos ni jobs nuevos.

## Billeteras de alumnos

- Acceso administrativo: Sedes > seleccionar sede o Todas las sedes > Billeteras / Saldos a favor. La pantalla `/billeteras` requiere `mensualidades.view`; hereda la sede del panel, sin selector propio. Permite buscar por alumno/documento y filtrar por baja. Solo muestra todas las sedes cuando esa es la seleccion de entrada.
- `GET /api/mensualidades/billeteras?id_sede=...` requiere autenticacion y `mensualidades.view`, rechaza al rol usuario y consulta solo la base del tenant. Incluye alumnos de baja y alumnos sin cuotas en el periodo actual, siempre que tengan saldo positivo.
- Devuelve `billeteras` sin consultar el listado de sedes ni exigir acceso al modulo de gestion de sedes.
- Cada alumno aparece una sola vez. `saldo_total` corresponde al saldo actual de billetera; `saldo_en_revision` usa los origenes provisionales de la trazabilidad compartida y `saldo_disponible` excluye esa parte. No suma saldos historicos de cuotas ni resta proyecciones de credito aun no aplicadas.
- Los contadores e importes corresponden a todos los resultados filtrados, no solo a la pagina visible. Un alumno con todo su saldo en revision sigue visible con disponible cero. En Billeteras y saldos, Ver movimientos abre Pagos de mensualidades con el alumno seleccionado por identificador y Mes en Todos; conserva la sede y el filtro de anio predeterminado. Al editar o limpiar el buscador de alumno se elimina la seleccion exacta. No incluye un historial global de movimientos de billetera.
- Es una consulta sin escrituras: no genera cuotas ni modifica pagos, credito o recargos. Desplegar frontend y reiniciar backend; no requiere migraciones.

## Resumen financiero de mensualidades

- La consulta de inscripciones reconstruye el saldo historico restante y su parte en revision con la misma trazabilidad de mensualidades, usando todos los periodos del alumno aunque la tabla este filtrada por mes. No sustituye ese saldo por la billetera actual ni por el saldo generado, no consume credito y no guarda documentos. Conserva los importes separados de inscripcion o reingreso y mensualidad. Reiniciar el backend para cargar esta correccion; no requiere migraciones.
- Ambas tablas comparten Total generado, Ajustes aplicados, Monto a pagar y Saldo a favor; las tarjetas moviles muestran tambien pagos aplicados y pendiente, o No disponible si falta su evidencia. Cada tabla y su Excel muestran solo su concepto en cuotas mixtas; los ajustes, credito y neto conjuntos se consultan en el detalle. El Excel incluye base, recargo, total generado, saldo aplicado y monto a pagar. La regla del recargo, motivos e historial de notas quedan en Informacion adicional y se conserva la accion de retirar recargo.
- El total generado antes de ajustes se reconstruye en centavos a partir de `monto_esperado + credito_aplicado + ajuste_extraordinario`. Las reducciones se restan y los aumentos se suman. No se consulta la tarifa actual para reconstruir cargos historicos. Cuando la base registrada permite verificar el desglose, se recupera tambien el recargo consumido total o parcialmente por credito.
- El importe neto es `monto_esperado`; el pendiente resta los pagos de la cuota, sin descontar nuevamente `credito_aplicado`. Los pagos aplicados se limitan al importe neto y los excedentes se identifican aparte. `credito_a_aplicar` es una proyeccion: no se muestra como saldo aplicado ni reduce el pendiente real. El saldo disponible del alumno es independiente del saldo aplicado.
- Los creditos y pagos en revision se identifican expresamente. Los registros sin desglose original verificable no muestran componentes inventados. En cuotas exentas se usa el ultimo snapshot anterior cuando corresponde al estado vigente; si falta, se indica que el importe anterior no esta disponible.
- Las cuotas que ya figuran Pagadas no se presentan como una nueva deuda por diferencias de cierre (por ejemplo, tolerancia de pago). La diferencia se muestra aparte, sin convertirla en credito ni en pago ficticio. Los remanentes historicos en revision de una cuota quedan en Informacion adicional y no se confunden con el saldo disponible actual del alumno.
- Es un cambio de presentacion: no modifica deuda, pagos, billeteras ni recargos persistidos. Desplegar frontend; no requiere migracion. Validacion: `npm test -- --watchAll=false --runInBand --runTestsByPath src\utils\monthlyFinancialSummary.test.js src\components\Mensualidades.test.js --testTimeout=15000`.

## Moneda del registro administrativo de pagos

- Administradores y superadministradores seleccionan USD (o EUR si es la moneda configurada) o Bs desde el mismo campo de monto. El equivalente usa la tasa de la fecha del pago. Cambiar de moneda no redondea el importe original; al escribir en Bs se conserva ese importe en `monto_pagado_bs` y se convierte a la divisa para `monto_pagado`.
- No se muestra ni se solicita telefono en registros administrativos nuevos. La edicion conserva el telefono previamente registrado; el formulario de otros roles no cambia.
- Mientras se consulta la tasa, o si falla o no es valida, no se permite registrar pagos que requieren conversion. Zelle, PayPal y Binance mantienen sus importes en divisa y no generan montos ficticios en Bs. Desplegar el frontend; no requiere cambios de contrato del backend ni migraciones.

## Abonos administrativos con excedente

- Al registrar un pago individual desde administracion, el excedente se aplica a las mensualidades posteriores existentes en orden cronologico, tanto para atletas activos como de baja. No reactiva al atleta ni genera cuotas nuevas. Por ejemplo, pagar 30 sobre agosto con deuda de 18 aplica 12 a septiembre con deuda de 18 y deja 6 pendientes.
- Respeta los abonos ya registrados y solo conserva saldo a favor cuando termina de cubrir las deudas posteriores elegibles. Las cuotas parcialmente cubiertas con credito confirmado quedan en `Abono`; las cubiertas totalmente, en `Pagado`. Los creditos provisionales conservan su revision.
- El pago y la aplicacion del credito se guardan en la misma transaccion obligatoria; un error revierte ambos. Requiere MongoDB con replica set. Se conserva un solo detalle por el dinero recibido, sin crear transferencias ficticias en los meses siguientes.
- Reiniciar backend al desplegar. Los saldos existentes se recuperan mediante la sincronizacion descrita a continuacion. Pruebas desde backend: `npm test -- --runTestsByPath tests\pagoAgrupadoEdicion.test.js tests\monthlyCredit.test.js tests\monthlyPaymentCoverage.test.js`. Para validar persistencia local: `$env:RUN_MONGO_CREDIT_TESTS = '1'; npm test -- --runTestsByPath tests\monthlyCredit.mongo.test.js`; usa una base temporal `libero_qa_credit_*` en `127.0.0.1:27017`, replica set `rs0`, y la elimina al terminar. No ejecutar contra produccion.

## Aplicacion automatica de saldo a cuotas existentes

- Los excedentes nuevos de pagos individuales y agrupados se aplican a las cuotas posteriores ya generadas, en orden cronologico. Confirmar un pago de origen tambien aplica la billetera pendiente. Respeta abonos, cuotas pagadas o exentas y la revision del credito; no crea pagos ficticios ni genera cuotas nuevas.
- El saldo originado en una cuota no se aplica a un periodo anterior. Las aplicaciones anteriores se conservan. Las cuotas cubiertas totalmente quedan Pagadas y las parcialmente cubiertas con credito confirmado quedan en Abono; si dependen de un origen provisional, quedan En revision.
- Antes de completar un credito historico sin origenes guardados, reconstruye la aplicacion anterior con la trazabilidad compartida. Conserva tanto el importe anterior como el nuevo y su revision. La confirmacion prepara los recargos de las cuotas elegibles con la configuracion de su propio tenant.
- Los saldos existentes se procesan al iniciar el backend y en la tarea diaria de mensualidades, por tenant, incluidos atletas de baja. Requiere que los jobs programados esten habilitados. Cada alumno se procesa en una transaccion obligatoria: cuota, billetera, historial y recibo se guardan juntos; un fallo revierte el consumo de ese alumno y se registra como error del job. Consultar tablas o billeteras no consume saldo.
- El portal muestra Total generado, saldo aplicado o previsto y A transferir. Administracion conserva los importes efectivos y distingue el saldo previsto sin aplicar y el pendiente tras esa prevision. Una prevision no se descuenta nuevamente del credito ya aplicado. Inscripciones y mensualidades siguen mostrando por separado sus propios conceptos; el total mixto permanece en el detalle.
- Desplegar frontend y reiniciar backend con Mongo replica set. Pruebas reales: `$env:RUN_MONGO_CREDIT_TESTS = '1'; npm test -- --runTestsByPath tests\monthlyCredit.mongo.test.js`. `MONGO_CREDIT_TEST_PORT` permite usar otro puerto local para una instancia temporal aislada; nunca ejecutar estas pruebas contra produccion.

### Validacion aislada de integraciones Mongo

- Las ocho suites con integracion Mongo (credito, recibos, conciliacion, reposos, foto, campanias y scripts de correccion) aceptan `MONGO_TEST_PORT` para usar una instancia local temporal distinta de la aplicacion. Credito conserva `MONGO_CREDIT_TEST_PORT` como alternativa; el puerto comun tiene prioridad. Sin estas variables mantienen el puerto local 27017.
- Iniciar una replica temporal `rs0` y configurar su puerto antes de activar `RUN_MONGO_CREDIT_TESTS`, `RUN_MONGO_RECEIPT_TESTS`, `RUN_MONGO_REPOSO_TESTS`, `RUN_MONGO_PROFILE_TESTS` y `RUN_MONGO_CAMPANIA_TESTS`. Las suites crean y eliminan bases propias. No usar un servidor compartido o de produccion; detener y limpiar solo la instancia temporal al terminar.

## Saldo a favor al reingresar un atleta

- El reingreso aplica automaticamente la billetera existente, primero a deudas anteriores y luego al cobro combinado de reingreso y primera mensualidad y a los meses siguientes generados, en orden cronologico. Conserva cualquier sobrante real y la trazabilidad del credito; un origen en revision no se convierte en saldo confirmado.
- El formulario muestra el credito previsto para el primer periodo y su saldo neto, separado del dinero nuevo recibido. Bloquea el registro si no puede consultar las mensualidades y el saldo. El importe definitivo se calcula en el backend con el saldo vigente, no con valores enviados por el navegador.
- Al confirmar el reingreso, muestra la tarjeta de exito en la esquina superior derecha con entrada lateral, cierre manual y cierre automatico a los seis segundos. Conserva el recordatorio de reasignar la franela.
- La cuota marcada `tipo_registro_inicial: reingreso` no lleva recargo, aunque el reingreso sea posterior al dia limite de pago. La excluyen el calculo automatico compartido (consulta, pagos y cron) y los ajustes masivos de recargo por sede. Los periodos siguientes conservan las reglas normales de mora.
- Los recargos ya guardados no se eliminan automaticamente: retirarlos desde el detalle de la mensualidad mediante `Retirar recargo`, que recalcula los importes conservando los pagos y la auditoria. La nueva regla impide volver a cargarlos en esa cuota inicial.
- El dinero nuevo se distribuye despues del credito: cubre primero la cuota inicial del reingreso y el excedente abona las deudas pendientes del atleta en orden cronologico, incluidas las anteriores a la baja y las siguientes cuotas generadas. Respeta los abonos previos. Solo genera saldo a favor si ya no quedan deudas elegibles.
- La distribucion conserva el importe completo en USD y Bs mediante detalles de pago por cuota, todos con origen `reactivacion` y registrados en el historial del reingreso. Los abonos a deudas anteriores se identifican con el concepto `Abono deuda anterior por reingreso`. No aplica ficticiamente credito originado en un mes posterior sobre un mes anterior. Aplicar solo la billetera existente no crea pagos ficticios.
- Reactivacion, consumo del credito, mensualidades, pagos e historial se confirman juntos en una transaccion obligatoria. Mongo standalone devuelve `503` sin cambios; cualquier fallo revierte la operacion completa. Desplegar frontend y reiniciar backend. No requiere migraciones ni corrige reingresos ya registrados.
- Pruebas de persistencia y rollback: suite local `tests\monthlyCredit.mongo.test.js` con `RUN_MONGO_CREDIT_TESTS=1`. Pruebas del resumen: desde frontend, `npm test -- --watchAll=false --runInBand --runTestsByPath src\components\TablaAlumnos.test.js`.

## Edicion individual del monto base de una mensualidad

- El editor separa base, recargo y total actuales. El campo editable comienza con la base sin recargo, no con el total. La vista previa muestra base nueva + recargo conservado = total final de la cuota, antes de descontar pagos registrados. Ejemplo: base 15 + recargo 3 = total 18; editar la base a 14 deja total 17.
- El frontend envia `monto_sin_recargo_usd` a `PATCH /api/mensualidades/:id`. El backend conserva el importe y fecha del recargo ya aplicado, incluso si la tarifa global cambio, y recalcula total, ajustes, pagos y auditoria. No acepta este campo junto con `monto_esperado` ni con `bloquear_recargo_automatico: true`.
- Los clientes anteriores y `Retirar recargo` conservan la semantica de `monto_esperado`. Las cuotas con pago agrupado siguen bloqueadas para cambios individuales de importe. Exonerar conserva su comportamiento: base y recargo quedan en cero.
- Desplegar primero backend y luego frontend. No requiere migraciones. Pruebas del editor: `src\components\Mensualidades.test.js`; persistencia del desglose: suite local Mongo `tests\monthlyCredit.mongo.test.js`.

## 1) Backup MongoDB y retencion

### Requisitos
- `mongodump` y `mongorestore` instalados en el host.
- Variables en entorno:
  - `MONGO_URI_CURRENT` o `MONGO_URI`
  - `BACKUP_DIR` (default `./backups`)
  - `BACKUP_RETENTION_DAYS` (default `14`)

### Backup manual
```bash
npm run backup:mongo
```

### Restore manual
- Restaura el ultimo backup disponible:
```bash
npm run restore:mongo
```

- Restaura desde ruta especifica:
```bash
node scripts/mongoRestore.js ./backups/mongo-YYYYMMDD-HHMMSS
```

### Politica recomendada
- Frecuencia: diario (minimo).
- Retencion: 14-30 dias segun capacidad.
- Verificacion: prueba de restore en staging al menos 1 vez por semana.

## 2) Monitoreo y logs

### Cobertura implementada
- Latencia por request:
  - warning automatico para requests lentos (`MONITOR_LATENCY_WARN_MS`, default 1500ms).
- Errores 5xx:
  - log estructurado con metodo, ruta, status y duracion.
- Error handler global:
  - captura errores no controlados y responde 500.
- Health endpoint:
  - `GET /health` con `status`, `uptime_seconds`, y memoria (`rss`, `heap_used`, `heap_total`).

### Alertas recomendadas
- Error rate 5xx > 1% por 5 min.
- p95 latencia > 1500ms por 10 min.
- RSS > 80% del limite de memoria del contenedor/host.

## 3) Checklist de rollback

### Precondiciones
- Tener release anterior identificada (tag/commit/imagen).
- Tener backup reciente y verificable.

### Procedimiento
1. Confirmar incidente y ventana de rollback.
2. Detener despliegues en curso.
3. Revertir backend a version anterior (imagen/tag previo).
4. Si hubo cambios de datos incompatibles, restaurar backup:
   - `npm run restore:mongo` o ruta especifica.
5. Validar endpoints criticos:
   - `/health`
   - login
   - lectura alumnos
   - pagos
6. Comunicar estado y abrir analisis post-mortem.

### Criterio de exito
- API estable, 5xx en niveles normales.
- Flujo critico funcional.
- Datos consistentes segun muestreo funcional.

## 4) Edicion segura de pagos agrupados

- Las solicitudes de revision de recargo del dashboard y del filtro `revision_recargo=true` excluyen mensualidades con estatus `Pagado`, aunque conserven recargo y una solicitud historica en el detalle de pago. No se borra esa marca del historial ni se restringe el periodo; el listado general sigue mostrando las mensualidades pagadas.
- Para registrar pagos individuales o aplicar saldo a favor, el rol `usuario` debe estar vinculado directamente al atleta mediante `alumno.usuario` o al representante de ese atleta. Para pagos agrupados sigue siendo obligatorio estar vinculado al representante de cada atleta. Una cuenta sin el vinculo requerido recibe `403`, sin registrar pagos ni consumir credito. Los roles internos conservan sus controles de permisos.
- Un pago agrupado exige el mismo registro de representante en todas las atletas; no basta con que distintas fichas de representante tengan el mismo usuario. El registro revalida ese vinculo antes de crear la transferencia, y la consulta y edicion conservan la pertenencia al representante original del grupo. No se reasignan atletas ni representantes automaticamente.
- Consulta y edicion admiten al rol `usuario` solo si el representante del grupo pertenece a su cuenta, dentro del tenant de la peticion. Otros roles requieren `mensualidades.manage`. La edicion exige un grupo `En revision`; un usuario puede consultar su grupo conciliado, pero no modificarlo.
- La propiedad se verifica antes de aceptar un comprobante y se revalida junto a todas las mensualidades dentro de la transaccion. Un grupo ajeno devuelve `403`, sin revelar el desglose ni guardar cambios.
- En `Mis pagos`, el detalle presenta el total realmente transferido en Bs y moneda configurada, la distribucion por atleta y el importe asignado al alumno actual. `Editar pago agrupado` abre el editor completo; las asignaciones agrupadas no ofrecen eliminacion individual. El retiro de recargos sigue reservado a `mensualidades.manage`.
- `GET /api/pagos/agrupado/:id` entrega cabecera, todas las asignaciones, `version` y `transacciones_disponibles`.
- `GET /api/pagos/agrupado/:id/tasa?fecha=YYYY-MM-DD` tiene la misma proteccion de propiedad/permisos. Entrega `tasa`, `fecha_pago`, `fecha_tasa` y `moneda` (USD/EUR segun configuracion del tenant). Usa el historico oficial de DolarAPI; si no hay publicacion ese dia, toma la ultima anterior, nunca una posterior. Sin tasa verificable devuelve `503`, sin inventar una tasa ni usar la actual como fallback.
- `PATCH /api/pagos/agrupado/:id` recibe los datos comunes, `monto_total`, `monto_total_bs`, la `version` consultada y `asignaciones` (JSON con `id_pago` y `monto_pagado`). El comprobante es opcional: JPG, PNG, WebP o PDF, maximo 10 MB.
- Cambiar Bs o fecha recalcula el equivalente por atleta y el total convertido; los equivalentes son de solo lectura. Mantiene la proporcion de las asignaciones originales, repartiendo centavos de forma determinista tanto en Bs como en moneda configurada. El servidor consulta y verifica la tasa, el total convertido y todas las proporciones; no acepta una tasa deducida de Bs/USD enviados por el cliente.
- No permite agregar/quitar atletas ni mensualidades. Cada asignacion convertida debe cubrir el saldo vigente. Un exceso respaldado por los Bs transferidos y la tasa oficial genera saldo propio de cada atleta; una reduccion falla si implica recuperar saldo que ya fue consumido. No se pueden inventar excedentes manipulando asignaciones o tasas. La suma de asignaciones y el reparto en Bs conservan todos los centavos.
- Conserva la precision de la tasa oficial en `tasa_aplicada` y en el calculo del importe esperado en Bs. El historial registra tasa, fecha de publicacion y moneda. Ejemplo: 50000 Bs a 873.867 Bs/USD equivalen a 57.22 USD; con reparto original igual, cada atleta recibe 28.61 USD. Si cada cuota es 19 USD, el excedente es 9.61 USD por atleta.
- Cabecera, detalles, mensualidades, saldos e historial `ediciones` se guardan en una unica transaccion. Un fallo revierte todos los cambios; una version desactualizada devuelve `409` y exige recargar el editor.
- Los comprobantes anteriores se conservan porque forman parte del historial. Si falla la edicion, se elimina el archivo nuevo y se conserva el anterior.

### Requisito de MongoDB

El registro, la confirmacion, la edicion, la eliminacion, el retiro de recargo y el rechazo de pagos agrupados no usan fallback sin transacciones: necesitan un replica set (incluso de un solo nodo) o un cluster sharded. Esto incluye registros sin credito ni excedente. En standalone o sin soporte de sesiones devuelven `503`, sin modificar pagos, mensualidades ni saldos. Si una confirmacion mezcla pagos individuales con agrupados, todo el lote usa la misma transaccion obligatoria. Las confirmaciones exclusivamente individuales conservan su comportamiento anterior.

El registro guarda cabecera, detalles, consumo de credito y estados de las mensualidades en una sola transaccion. No intenta compensar errores borrando o restaurando documentos por separado. Un fallo intermedio revierte todos los cambios; si el comprobante era nuevo, se elimina el archivo de la solicitud fallida. La confirmacion tambien revierte la cabecera y todas las mensualidades si falla cualquiera de ellas.

Antes de habilitar en un entorno:

1. Realizar un backup verificado y acordar la ventana de mantenimiento.
2. Configurar e inicializar el replica set segun la instalacion del servidor, conservando autenticacion y aislamiento de red. No exponer MongoDB publicamente.
3. Ajustar las URI de las bases de cada tenant con el replica set correspondiente y reiniciar el backend.
4. Comprobar que `db.adminCommand({ hello: 1 })` informa `setName` y que el GET del grupo devuelve `transacciones_disponibles: true`.
5. En staging, registrar un grupo sin credito ni excedente, confirmarlo y editar otro grupo de prueba. Verificar el total de cada cabecera contra la suma de sus detalles, estados, historial y conciliacion como una sola transferencia.
6. Probar una version desactualizada y fallos intermedios en la segunda asignacion y la segunda mensualidad; no debe quedar ninguna escritura parcial. En un entorno de prueba sin transacciones, registro y confirmacion deben devolver `503`.

La conversion de standalone a replica set no se realiza automaticamente desde la aplicacion.

### Tolerancia al confirmar mensualidades

- El registro agrupado conserva el limite de faltante de Bs 100 para toda la transferencia, no Bs 100 adicionales por atleta. Un faltante mayor se rechaza sin registrar pagos ni consumir credito.
- La confirmacion manual del grupo y la conciliacion bancaria usan la misma regla de cobertura que los recalculos de mensualidades: un pago aceptado dentro de la tolerancia no pasa a `Abono` por exigir despues igualdad exacta.
- La tasa de referencia se obtiene del ultimo pago con importes positivos y finitos en divisa y Bs, ordenado por `fecha_pago` y `createdAt`. Sin una tasa verificable desde los pagos no se perdona un faltante. No se usa la tasa del dia.
- El faltante se compara en Bs, a precision de centavos, sin redondear primero la tolerancia a centavos de USD/EUR. Esto evita aceptar un faltante superior al limite por un segundo redondeo. Los recalculos y el rechazo del grupo aplican la misma regla a los pagos que permanecen.
- La tolerancia solo determina cobertura y estado: no aumenta el monto recibido, no reduce el monto esperado ni genera saldo a favor ficticio. El saldo a favor sigue dependiendo exclusivamente del exceso real.

### Carga completa del portal antes de pagar

- El dashboard y el registro agrupado comprueban las respuestas HTTP y el formato de los datos de representante, ambas listas de atletas y mensualidades. Un error de red, acceso, JSON o datos invalidos no se interpreta como una lista vacia ni como ausencia de deuda.
- Mientras falta una consulta o existe un error, no se muestra un total familiar parcial ni se ofrece continuar con el pago agrupado. En el dashboard, las fichas ya identificadas se mantienen con `Pagos no disponibles`, sin indicar `Al dia` ni habilitar pagos con informacion incompleta.
- El aviso identifica la consulta afectada, incluyendo el nombre de la atleta cuando falla su mensualidad. `Reintentar` recarga todas las fuentes; no conserva una seleccion parcial. Las consultas anteriores se cancelan al salir o volver a intentar.
- Una respuesta correcta sin representante (`200` con `null`) o con listas vacias sigue siendo un estado valido, no un error. Una lista de mensualidades vacia se muestra como `Sin mensualidades`, no como deuda pagada.
- La carga compartida no modifica la regla de propiedad: el grupo solo incluye atletas del mismo representante; las asociaciones directas al usuario no sustituyen ese vinculo.
- En staging, simular un fallo de mensualidades en la tercera atleta teniendo otras dos con deuda: no debe permitirse pagar solo las dos cargadas como si fueran toda la familia. Restaurar el servicio, reintentar y comprobar que el total y las asignaciones incluyen las tres.

### Retiro de recargos de todo el grupo

- `PATCH /api/pagos/agrupado/:id/retirar-recargos` requiere `mensualidades.manage`, `version` del grupo y `mensualidades`: todas las asignaciones del GET con `{ id_mensualidad, version }` (version tomada de `version_mensualidad`). Admite grupos `En revision` y `Conciliado`.
- Retira todos los recargos vigentes de las mensualidades vinculadas al grupo, no solo el de la atleta cuya ficha se abrio. Las mensualidades sin recargo permanecen intactas. La confirmacion enumera las atletas afectadas.
- Conserva el total transferido, su equivalente en Bs y los importes pagados de todas las atletas. El excedente incrementa el saldo a favor propio de cada atleta, sin duplicarlo.
- Actualiza todas las mensualidades afectadas, sus saldos, importes esperados de los detalles e historial del grupo en una transaccion obligatoria. Una version desactualizada de cualquier mensualidad, una lista parcial, un recargo invalido o un fallo de guardado revierte/bloquea todo el retiro.
- La respuesta incluye `mensualidades`, `mensualidades_actualizadas`, `atletas_actualizadas`, `recargo_retirado` y el total `saldo_a_favor_incrementado`. Si ya no hay recargos, devuelve `409` sin generar nuevos saldos ni historial.
- La ruta anterior `/agrupado/:id/mensualidades/:id_mensualidad/retirar-recargo` conserva la comprobacion de pertenencia de la mensualidad, pero tiene el mismo alcance grupal y exige las versiones de todas. No permite un retiro individual.
- El endpoint individual de mensualidades rechaza cambios de monto esperado cuando existe una asignacion agrupada. No debe utilizarse como alternativa al endpoint seguro.
- La edicion posterior del grupo permite conservar el excedente existente. Reducirlo solo es posible si el credito no fue consumido.
- Rechazar el grupo revierte tambien los saldos generados. Si un saldo ya fue utilizado, devuelve `409` y conserva el grupo, detalles y mensualidades completos.

## 5) Credito en mensualidades ya creadas

- `GET /api/mensualidades` calcula el credito disponible contra todas las deudas pagables de cada atleta, de la mas antigua a la mas reciente, incluso cuando se filtra un mes. No consume credito ni crea pagos al consultar. Devuelve `credito_a_aplicar`, `saldo_pendiente_antes_credito`, `saldo_pendiente` neto y `saldo_a_favor_disponible` vigente.
- Un excedente nuevo de septiembre reduce inmediatamente el importe cotizado de octubre aunque octubre ya existiera. Ejemplo: cuota de 19 USD y creditos de 1.03 / 1.02 USD producen restantes de 17.97 / 17.98 USD y una transferencia agrupada de 35.95 USD.
- El registro individual y agrupado consume el credito dentro de la misma transaccion que el pago y la mensualidad. El cliente confirma `credito_a_aplicar` por mensualidad; si cambio, el servidor devuelve `409` sin gastar saldo ni registrar dinero. Cuando hay credito no admite fallback standalone: requiere replica set y devuelve `503` si no hay transacciones.
- El credito reduce la deuda y se audita en `credito_aplicado` e historial de la mensualidad; no incrementa efectivo transferido ni genera un `PagoDetalle` ficticio. El saldo visible sigue disponible hasta confirmar su consumo.
- Si el credito cubre toda la cuota, `POST /api/pagos/credito` recibe `{ id_mensualidad, credito_a_aplicar }` y permite al propietario cubrirla sin transferencia. El pago agrupado solo selecciona cuotas con transferencia positiva; una cuota cubierta totalmente se resuelve desde su detalle.
- Crear una cuota futura no consume credito mientras exista una deuda pagable anterior. Consultar nuevamente o volver a enfocar Mis pagos obtiene los importes vigentes. Un saldo consumido no puede recuperarse reduciendo el excedente del pago origen.
- Prueba Mongo optativa: en PowerShell, establecer `$env:RUN_MONGO_CREDIT_TESTS = '1'` y ejecutar desde backend `npx jest --config '{\"testEnvironment\":\"node\"}' --runInBand --runTestsByPath tests/monthlyCredit.mongo.test.js`. Usa exclusivamente una base temporal `libero_qa_credit_*` en `127.0.0.1:27017` con replica set `rs0` y la elimina al terminar. Verifica efectivo, rollback al fallar la segunda cuota y solicitudes concurrentes. Desactivar despues con `Remove-Item Env:RUN_MONGO_CREDIT_TESTS`. No ejecutarla contra produccion.

## 6) Historial de pagos de entrenadores

- En el detalle del entrenador, la pestaña Historial inicia filtrada por el mes actual. El mes corresponde al periodo contable del pago; si no tiene periodo valido, se usa su fecha de pago.
- El selector conserva los otros meses con pagos y la opcion Todos los meses. Limpiar filtros muestra todos los meses y periodos. El mes actual sigue disponible aunque no tenga registros.
- Cada pago con un adjunto guardado muestra Ver comprobante, que abre una ventana dentro del historial con la imagen o PDF y los datos del pago. Al cerrar se conservan los filtros. Si la imagen no carga se muestra un error para reintentar. Los pagos sin adjunto no muestran este boton.
