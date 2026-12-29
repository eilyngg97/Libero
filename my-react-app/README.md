# Getting Started with Create React App

This project was bootstrapped with [Create React App](https://github.com/facebook/create-react-app).

## Acciones de mensualidades por permiso

Los roles personalizados con `mensualidades.manage` pueden editar y eliminar
mensualidades, adelantar el proximo mes, ajustar importes por sede y retirar
recargos individuales o agrupados, con las mismas restricciones de estado
que el administrador. Estas acciones no dependen del nombre del rol ni
conceden permisos de tienda o solicitudes de uniformes.
Para un administrador sin uniformes, mantener desactivados `tienda.view`,
`tienda.manage`, `solicitudes_uniformes.view` y `solicitudes_uniformes.manage`.
Tras cambiar permisos, cerrar sesion e iniciar nuevamente para renovar el token.

El formulario de registro de pago tambien usa `mensualidades.manage`: permite
editar el monto en divisa o Bs, registrar abonos y excedentes, y exige una tasa
valida para pagos en Bs. El backend aplica el mismo permiso al registrar y
editar pagos, sin consumir saldo a favor cuando se declara credito cero.
Los representantes conservan las restricciones de pago de cada alumno.
Esta correccion requiere desplegar frontend y backend; los registros
administrativos siguen requiriendo MongoDB con transacciones.

## Mi perfil por permiso

Los roles personalizados, incluido `admin_dos`, pueden abrir **Mi perfil** y
consultar la facturacion de su academia con `configuracion.view` (**Ver
configuracion**). El menu, la ruta y la consulta del backend usan ese permiso;
no hace falta `configuracion.manage` ni permisos de uniformes.
Admin y super_admin conservan su acceso y el perfil activo de entrenador
sigue mostrando su pantalla propia. Esta correccion requiere desplegar
frontend y backend; tras cambiar permisos, renovar la sesion.

## Dominio principal y acceso por academia

`https://apex.com.ve/` y `https://www.apex.com.ve/` muestran la landing publica
de APEX sin consultar ni validar un tenant. `/login` en esos dominios redirige
a `/`; el boton **Iniciar sesion** permite elegir el subdominio de la academia.
Cada academia conserva su login en `https://<academia>.apex.com.ve/login`,
con validacion del host e identidad obtenida del backend.
La landing de Villasport y la vista local de APEX en `/apex` se mantienen.

El hero presenta el texto a la izquierda y el mockup `apex-hero-devices.png` a la
derecha, con luces magenta y naranja. En movil se apilan texto e imagen. El mockup
se carga sin espera diferida y es independiente de la imagen de la seccion Plataforma.
Los botones de demostracion e informacion conservan sus acciones.

La franja **Academias que ya crecen con APEX** conserva los logos y la cinta
animada dentro de una tarjeta oscura. El titulo aparece a la izquierda en
escritorio y encima de los logos en pantallas pequenas.

En `#apex-plataforma`, el texto y los beneficios se muestran a la izquierda de la
tableta con gestion de alumnos (`apex-students-tablet.png`) en escritorio; en tablet y movil, el texto aparece primero
y la imagen debajo. **Descubrir APEX** enlaza a las soluciones de la misma pagina.

Las soluciones conservan sus textos en tarjetas compactas con iconos circulares
a la izquierda y una flecha que abre el detalle existente. La cuadricula pasa de
tres columnas a dos en tablet y a una en movil.

Las imagenes de la tableta, Rosters y equipo aparecen suavemente una sola vez al
entrar en pantalla. En dispositivos con cursor, los mockups resaltan y las tarjetas
del equipo se elevan al pasar sobre ellos. Estos efectos se desactivan con la
preferencia de movimiento reducido del dispositivo.

La landing de APEX incluye una seccion de testimonios entre el equipo y las
preguntas frecuentes, adaptada a escritorio y movil. Por ahora muestra nombres
y comentarios ficticios, identificados como contenido de ejemplo. Para sustituirlos
por testimonios reales, actualizar `testimonials` en
`src/components/apex/ApexLandingPage.js` y retirar el aviso de ejemplo solo cuando
todos los testimonios hayan sido reemplazados.

Para publicar esta correccion, ejecutar `npm run build` y desplegar el contenido
de `build` en el directorio que sirve Nginx. No requiere cambiar el backend,
las bases de datos ni `DEFAULT_TENANT_DOMAINS`: las rutas publicas anteriores
no dependen de ese fallback. Las demas rutas conservan su comportamiento.
Validar en el navegador ambos dominios principales, su `/login` y el login
de una academia; `curl` del HTML no verifica las redirecciones del router.

## APEX Wrapped de la academia

Disponible desde la tarjeta **APEX Wrapped** del dashboard, antes de
**Actividades pendientes** (`/estadisticas/wrapped`), para quienes tienen
`dashboard.stats`. En el dashboard operativo aparece al inicio de la columna
derecha con el mismo permiso. Ya no se muestra en el menu de Estadisticas.
Requiere desplegar tambien el backend:
`GET /api/wrapped?anio=2026` esta autenticado y consulta los modelos del tenant.
No modifica datos ni publica enlaces de acceso a la academia.

La vista muestra automaticamente el anio actual, sin selector de anio. Las cinco historias
usan solo datos agregados: atletas activos actualmente, torneos por
`createdAt` y constancias generadas segun las operaciones de tipo
`generacion_constancia` registradas durante el anio. Incluye las generaciones de
administradores y usuarios, sin filtrar por actor. Cada generacion registrada cuenta
una vez, incluso si se vuelve a generar una constancia para el mismo atleta.
No se cuentan solicitudes ni clics en Descargar, ni se reconstruyen generaciones
anteriores al registro de operaciones. La cuarta historia y el resumen final usan
esta misma metrica.
La segunda historia y el resumen muestran los atletas que la academia esta formando
actualmente: `activo != false` y `dado_de_baja != true`, igual que el conteo por sede.
No se filtran por fecha de inscripcion ni por fecha de alta en APEX; incluye a los
atletas anteriores a la adopcion del sistema. Es un conteo actual al corte, no
inscripciones nuevas ni una distribucion mensual o un crecimiento historico.
La historia de torneos conserva los torneos creados y agrega los rosters descargados:
cuenta las operaciones `descarga_roster` del anio, tanto PDF como DOC, sin filtrar
por actor o por anio de creacion del torneo/roster. Cada descarga registrada cuenta,
incluidas las descargas repetidas del mismo roster; no es un conteo de documentos
unicos. El resumen final incluye tambien esta cifra.
No se infieren victorias, partidos jugados, asistencia ni crecimiento porcentual.
Los registros eliminados o sin fecha no se reconstruyen; no es una foto historica
inmutable. El resumen cubre toda la academia, independientemente de la sede elegida.

Las historias tienen navegacion manual, reproduccion opcional y respetan movimiento
reducido. **Preparar para WhatsApp** genera la historia visible como PNG
1080x1920 sin controles; el dialogo permite descargarla y, si el navegador admite
compartir archivos, abrir el menu nativo para compartir. El usuario elige
WhatsApp/Mi estado, o sube la descarga manualmente. Las animaciones son del visor:
la exportacion es una imagen, no un video. No incluye datos financieros ni
identificadores o nombres de atletas. Un error de consulta no se presenta como ceros.

Pruebas: en `backend`, `npm test -- --runTestsByPath tests\wrapped.test.js`;
en `my-react-app`, `npm test -- --watchAll=false --runInBand --runTestsByPath
src\components\apex\AcademyWrapped.test.js`.

## Excel de cargos de campanas

### Permisos de cobros adicionales

El modulo usa `cobros_adicionales.view` (consultar campanas, cargos e historiales)
y `cobros_adicionales.manage` (crear, editar, publicar, cerrar, ajustar cargos
y gestionar o confirmar pagos). Los roles personalizados, como `admin_dos`,
pueden usar estas acciones sin cambiar su nombre de rol; la auditoria conserva
el rol real. Con solo lectura no se muestran acciones de gestion.

La conciliacion conserva el requisito `conciliacion.manage`: para consultar
cobros adicionales exige ademas `cobros_adicionales.view`, y para confirmarlos
exige `cobros_adicionales.manage`. Los permisos de mensualidades o uniformes no
conceden acceso a este modulo. Los representantes conservan su portal y solo
pueden reportar o corregir sus propios pagos, sin efectivo ni confirmacion;
el perfil entrenador no recibe acceso administrativo.

Requiere desplegar backend y frontend. En **Usuarios, roles y permisos**, activar
ambos permisos para el rol que gestionara cobros y renovar su sesion.
No se agregan automaticamente a roles personalizados ni se habilitan uniformes.

En **Cobros adicionales > Cargos de la campana**, **Descargar Excel** genera un
archivo `.xlsx` con todos los resultados de los filtros activos (busqueda de atleta,
sede, condicion, estado y tipo de cobro), no solo la pagina visible.
Incluye importes y saldos como numeros, moneda, nota interna y estado visible.
La columna Estado conserva colores de fondo y texto: pagado/cubierto en verde,
pendiente en naranja, en revision en amarillo, abono en marron, no aplica en azul
y retirado en gris.
Los cobros por representante incluyen responsable y atletas cubiertos, sin
duplicar el importe por cada atleta. Sin coincidencias, la descarga se deshabilita;
si falla, se muestra un error y se permite reintentar. Solo requiere desplegar el frontend.

## Inicio de sesion

El login presenta la identidad APEX junto al nombre, logo y lema de la academia
obtenidos de `/api/tenant/context`. En pantallas pequenas los paneles se apilan
para conservar el formulario completo, sin desplazamiento horizontal.
La autenticacion, seleccion de perfil y redirecciones existentes se mantienen.

No se muestra un enlace al sitio web de la academia mientras esta en construccion.
No se muestra la opcion de recuperar contrasena. El enlace de soporte muestra
instrucciones para contactar a su administracion; no envia correos ni ejecuta un restablecimiento
automatico. El rediseno solo requiere actualizar el frontend.

## Edicion de datos del atleta: representante y administrador

- Al aplicar el recorte, la foto de perfil se guarda automaticamente mediante `PATCH /api/alumnos/:id/foto`, sin enviar los otros datos del formulario. La foto anterior sigue visible hasta que el servidor confirma la nueva URL. Se muestran `Subiendo foto...`, un aviso lateral `Foto de perfil actualizada` arriba a la derecha (se cierra automaticamente o con la equis), o un error junto a la foto con `Reintentar`.
- Los demas datos, la cedula y los documentos conservan el guardado manual. En moviles, `Guardar cambios` permanece fijo abajo, con espacio para la zona segura y para que no tape el final del formulario.
- La navegacion interna, incluido Volver y cerrar sesion, muestra `Guardar` y `Salir sin guardar` cuando hay cambios pendientes. La equis superior cierra el aviso y permite seguir editando sin perder los cambios; se deshabilita mientras se guarda. Guardar espera la respuesta del servidor; un fallo conserva el formulario. Cerrar sesion no elimina las credenciales hasta que se acepta la salida.
- Las tres mejoras se aplican al representante (`usuario`) y al administrador (`admin`, `administrador`, `super_admin`). El router de datos de React Router permite el bloqueo sin interceptar enlaces ni modificar el historial manualmente. Las rutas y permisos existentes se mantienen.
- El panel del representante carga el atleta desde el ID de la URL, incluso al volver del formulario o recargar sin datos de navegacion. Consulta los datos actuales del servidor para mostrar la foto guardada; mientras carga o si falla, no muestra acciones del atleta y ofrece reintento ante un error.
- El representante puede consultar las categorias sugeridas sin permisos de gestion; la seleccion manual de categoria y division requiere `alumnos.manage`. Los roles personalizados, incluido `admin_dos`, pueden usarla y editar cuotas, pago extendido y recargo mensual con ese permiso. El backend conserva sus cambios de division, valida los valores y rechaza ediciones administrativas sin permiso. La categoria manual tambien esta disponible al crear alumnos; el cambio de fecha de nacimiento conserva el calculo automatico cuando no se selecciona una categoria manual.
- El perfil activo determina el acceso. Los representantes conservan la edicion de sus propios alumnos y sus campos restringidos; los roles personalizados con gestion reciben tambien los avisos de cambios pendientes y el guardado de foto. Para seleccionar otra sede se requiere ademas `sedes.view`. No se conceden permisos de uniformes. Desplegar frontend y backend y renovar la sesion tras cambiar permisos.
- El selector de franela conserva el numero actual mientras carga la disponibilidad, sin declararlo libre si aparece ocupado.
- Al recargar o cerrar una pestaña se solicita el aviso nativo del navegador: no admite botones ni texto personalizados. Safari/iOS puede omitir `beforeunload` al cerrar la app o cambiar de aplicacion; no se puede garantizar ese aviso en esos casos. La foto ya confirmada permanece guardada.
- Pruebas: `npm test -- --watch=false --runInBand --runTestsByPath src\components\AlumnoEditar.test.js src\App.test.js src\components\Login.test.js`. Validar tambien en dispositivos Android/Chrome e iOS/Safari: recorte, subida lenta/error/reintento, recarga, navegacion con datos pendientes y boton fijo con teclado abierto.

## Torneos de playa y numeración de franelas

- Al crear un torneo se selecciona **Cancha** o **Playa**. Los torneos existentes
  siguen funcionando como Cancha. La modalidad no se puede cambiar si ya hay equipos.
- Cada equipo de Playa se crea como **Dupla (2)**, **Trío (3)** o **Cuarteto (4)**.
  El límite incluye tanto alumnos de la academia como atletas a préstamo.
- Al agregar atletas se asigna el primer número libre entre 1 y el tamaño del equipo,
  conservando los números de quienes ya estaban convocados.
- El listado de atletas disponibles permite filtrar por **Sede**, junto con los
  demás filtros, sin ocultar atletas ya convocados. **Sede** aparece después de
  **Categorías**; ambos permiten marcar varias opciones a la vez con casillas.
  Desmarcar todas las sedes o usar **Limpiar filtros** vuelve a mostrarlas todas;
  también aplica a los equipos de Cancha.
- En la convocatoria y en el editor del documento, **Franelas de playa** permite
  intercambiar números y guardarlos juntos. Los números se almacenan en el roster,
  nunca en la ficha del alumno, y se utilizan en la vista previa, PDF y DOC.
- El DOC incluye un párrafo espaciador de 10 pt entre los datos del entrenador/
  asistentes y la tabla, sin depender de márgenes que Word o WPS puedan ignorar.
- El backend rechaza duplicados, números fuera de rango y equipos que exceden su
  capacidad. Para oficializar o finalizar se exige el equipo completo y numerado.
  Para retirar atletas de un equipo oficial primero debe pasarse a borrador.
- Los guardados concurrentes del roster se verifican por versión y notifican
  el conflicto, para evitar que dos ediciones sobrescriban datos o excedan el cupo.

## Columnas de roster por torneo

En el editor de cualquier roster, **Columnas del torneo** permite mostrar,
ocultar y ordenar las ocho columnas existentes arrastrando el icono de puntos
con el raton o el dedo. Con teclado, enfoca ese icono, pulsa Espacio para
seleccionar, usa las flechas para mover y pulsa Espacio para soltar o Escape
para cancelar.
La vista previa se actualiza al instante y redistribuye el ancho disponible.
Debe quedar al menos una columna visible; ocultar una columna no elimina datos.

**Guardar columnas del torneo** aplica el formato a todos los equipos actuales
y futuros de ese torneo, sin modificar otros torneos. **Guardar cambios** y las
descargas DOC/PDF tambien guardan primero los cambios pendientes de columnas.
**Restablecer formato original** recupera las ocho columnas en su orden inicial
y requiere guardar para aplicarlo.

El formato se almacena en el torneo, no en cada roster. Los torneos antiguos
mantienen las columnas originales hasta que se configure otro formato.
Los cambios requieren `rosters.manage`; una version desactualizada se rechaza
sin sobrescribir ni descartar el borrador. Recarga el editor para ver cambios
realizados desde otro equipo. Esta funcion requiere actualizar el backend.

## Recordatorio de cumpleaños

Al entrar al portal con `alumnos.view` y `entrenadores.view` (**Ver alumnos**
y **Ver entrenadores**), un diálogo centrado recuerda los
cumpleaños del día de atletas activos y entrenadores activos de la academia.
Admin y super_admin conservan su acceso; los roles personalizados, incluido
`admin_dos`, reciben el mismo aviso con ambos permisos, sin permisos de gestion
ni de uniformes. El frontend y el backend exigen ambos permisos. Los perfiles
activos de representante y entrenador siguen excluidos del aviso administrativo.
Solo aparece si hay cumpleañeros. Se registra una vez al día en la cuenta de
cada usuario, por academia, y no se repite al iniciar sesión desde otro equipo.
El día se calcula en America/Caracas; la confirmación es atómica para evitar
avisos duplicados entre sesiones simultáneas.
El diálogo usa el fondo oscuro y los acentos degradados del inicio de sesión;
se puede cerrar con la X, Entendido, Escape o al pulsar fuera de la tarjeta.
Esta correccion requiere desplegar frontend y backend y renovar la sesion
tras modificar permisos.

## Formatos de constancias por academia

En Configuraciones > Constancias, los cinco formatos predeterminados se mantienen.
Para crear uno adicional, escribe su nombre y pulsa **Agregar formato**. El nuevo
desplegable permite cambiar su nombre y editar titulo, destinatario, cuerpo, nota,
lugar de emision y cierre. Pulsa **Guardar configuracion de constancias** para
persistir los cambios.

En cada formato, **Disponible para representantes** permite ocultarlo y bloquear
su emisión o solicitud por representantes sin borrar su configuración ni afectar
las constancias emitidas. Guarda la configuración para aplicar el cambio; el
administrador y los roles con `constancias.manage` siguen viendo y emitiendo el formato. Los formatos existentes y
nuevos están disponibles por defecto, salvo retiro y listado de alumnos, que
requieren `constancias.manage` para su emision administrativa.

Los roles personalizados, incluido `admin_dos`, usan **Gestionar constancias**
(`constancias.manage`) para emitir retiros, listados, formatos administrativos
y constancias con entrenador, modificar la fecha de emision y conservar las
mismas reglas de solvencia que admin. La busqueda administrativa de alumnos
activos y retirados tambien exige `alumnos.view` y envia el token de la sesion.
Seleccionar entrenadores desde constancias no concede acceso al modulo de
entrenadores ni a su nomina. Los perfiles activos de representante y entrenador
no reciben estas capacidades administrativas; se conservan la propiedad del
alumno, la disponibilidad para representantes y el flujo de solicitudes Esporta.
No se conceden permisos de uniformes. Esta correccion requiere desplegar frontend
y backend; renovar la sesion tras modificar permisos.

Al salir de la configuración de constancias con cambios pendientes, se muestra
el mismo aviso de alumnos: **Guardar**, **Salir sin guardar** o cerrar el aviso
para seguir editando. Si el guardado falla, se conserva la edición y se muestra
el error. Al cerrar o recargar la página se usa la confirmación del navegador.

Los formatos nuevos incluyen este cierre predeterminado, que sigue siendo editable:
"Esta constancia no será válida ni tendrá efecto legal alguno si carece de la firma
autógrafa y el sello húmedo de la institución/academia." Los cierres ya guardados
se conservan.

Para eliminar un formato personalizado, pulsa el icono de papelera situado dentro
de su cabecera, a la derecha, y confirma. No hace falta abrirlo. Todos los items
conservan el mismo ancho.
La eliminacion se guarda de inmediato junto con los demas
cambios pendientes de constancias y solo afecta al tenant actual. Los cinco
formatos predeterminados no tienen esta opcion. Los formatos eliminados dejan de
estar disponibles para nuevas emisiones y para generar solicitudes anteriores
que los usen; los PDF ya descargados no se modifican.

Cada formato pertenece exclusivamente al tenant actual y aparece en el selector de
emision de constancias de esa academia, incluyendo el flujo de solicitudes de
Esporta. Usa el membrete, logos, tipografia y firmante generales.
Las variables se muestran agrupadas en Alumnos, Entrenadores, Horario y
listado, y Asistencia, siempre visibles en el editor.
Las variables generales de formatos anteriores siguen funcionando, pero no se
muestran en la ayuda visual.

Los administradores y los roles con `constancias.manage` pueden seleccionar un
entrenador al emitir una constancia.
Las variables `entrenador_nombre`, `entrenador_apellido`,
`entrenador_nombre_completo`, `entrenador_cedula`, `entrenador_telefono`,
`entrenador_correo`, `entrenador_direccion`, `entrenador_especialidad`,
`entrenador_fecha_nacimiento` y `entrenador_fecha_ingreso` se completan con los datos
de ese entrenador, exclusivamente del tenant actual. No se exponen datos de nomina.

Un formato personalizado puede emitirse para un alumno, un entrenador o ambos.
Si el texto usa variables de alumno o entrenador, se exige la seleccion
correspondiente. Las variables de horario o asistencia habilitan sus campos al
emitir un formato personalizado. `cantidad_alumnos` indica el total del listado,
uno en una constancia individual de alumno, o cero si solo hay entrenador.
Las variables se sustituyen en titulo, destinatario, cuerpo, nota, lugar de emision
y cierre. Los formatos predeterminados siguen requiriendo alumnos y los usuarios
no administrativos no pueden consultar ni emitir datos de entrenadores.
Las restricciones actuales de acceso y solvencia siguen aplicandose a alumnos.
No es necesario migrar los datos existentes.

## Importar atletas desde Excel

En **Importar Excel**, la columna opcional `FECHA INICIO COBRO` permite indicar
la fecha de cada atleta, como fecha de Excel, `DD/MM/AAAA` o `AAAA-MM-DD`.
Por ejemplo, usa `01/12/2026` en todas las filas que deban comenzar a pagar en
diciembre de 2026. La fecha debe pertenecer al anio actual; las fechas invalidas
se reportan por fila tanto en la vista previa como al importar.

Si la columna no existe o la celda esta vacia, se conserva el dia 1 del mes
actual. La mensualidad inicial se crea solo para el mes de inicio indicado,
sin generar meses anteriores. La sede se selecciona antes de importar.
Este cambio requiere actualizar el backend.

## Control de asistencias

El historial de asistencias en la ficha del alumno requiere `asistencias.view`
y `alumnos.view`, tanto en la interfaz como en `GET /api/asistencias/alumno/:id`.
Los roles personalizados, como `admin_dos`, pueden consultarlo con ambos
permisos; no necesitan llamarse `admin`. Los perfiles activos de representante
y entrenador siguen sin acceso a este resumen administrativo. Los entrenadores
conservan su historial limitado a los grupos asignados. No requiere
`asistencias.manage` ni concede permisos de uniformes.
Para aplicar esta correccion, desplegar frontend y backend.

La vista de sesiones organiza las tarjetas junto al resumen del dia en
escritorio y las apila en pantallas pequenas, usando el azul marino del portal
en la hora, el borde y la accion principal. La cabecera, las pestanas y la barra
de fecha usan fondos blancos y bordes neutros; el naranja queda en iconos,
texto e indicador de pestana, con tonos oscuros para mantener el contraste.
Se conservan el calendario, las flechas y Hoy.

La pestana de grupos muestra tarjetas con acento naranja para grupos activos,
dias y horario separados, categorias, integrantes, cancha y entrenadores.
En escritorio se distribuyen en dos columnas y en movil se apilan. Los grupos
inactivos siguen visibles, con indicador y borde neutros. Nuevo grupo y la
tarjeta Crear otro grupo abren el mismo formulario compacto con cabecera azul
marino, etiquetas sobre los campos y guardado naranja. En escritorio, las horas
y los selectores de categorias y entrenadores se organizan en dos columnas;
en movil se apilan. Se conservan varios entrenadores, nombres externos y el
acceso a Editar integrantes del grupo;
ambas acciones y la edicion requieren permiso de gestion.

El conteo de integrantes requiere el backend actualizado: `/api/asistencias/grupos`
devuelve `total` por grupo usando los mismos filtros de sede, atletas activos,
categorias, adicionales y excluidos que pasar lista. Si falta ese dato, se
muestra "Integrantes no disponibles", no un cero supuesto.

El historial mantiene esa misma linea visual: filtros compactos con etiquetas
superiores, tarjeta de deportistas con acento naranja y calendario con cabecera
azul marino. La seleccion de un deportista se destaca en naranja en la tabla y
en las tarjetas moviles. En escritorio, cualquier celda de la fila abre el
calendario del deportista; el boton de su nombre conserva el acceso por teclado.
Se conservan filtros, paginacion, estados, porcentajes,
exportacion Excel/PDF y apertura de la lista al pulsar un dia registrado.

El resumen suma convocatorias por sesion, no deportistas unicos. Los registros
pendientes incluyen las listas sin tomar y los alumnos sin marcar de listas
parciales; las ausencias y justificaciones ya registradas no son pendientes.
Si una lista guardada llega sin conteo ni registros, se indica "No disponible"
en lugar de asumir que esta completa.

En escritorio, el modal de pasar lista mantiene visibles el resumen, la busqueda
y las acciones de guardado mientras se desplazan las tarjetas de atletas. Los
conteos corresponden al grupo completo, incluso al buscar. Cada tarjeta permite
cambiar el estado y agregar una nota; el pie indica si hay cambios sin guardar.

La vista movil conserva la cuadricula por categoria, el cambio de estado al
tocar cada avatar y las observaciones al pulsar el nombre. Se mantienen los
permisos de edicion y la confirmacion antes de descartar cambios.

## Available Scripts

In the project directory, you can run:

### `npm start`

Runs the app in the development mode.\
Open [http://localhost:3000](http://localhost:3000) to view it in your browser.

The start script keeps Webpack's development cache in the operating system's
temporary directory, isolated by project and Node version. This avoids loading
stale or conflicted cache packs from synced folders such as OneDrive. No manual
cache cleanup or extra command-line flags are needed.

The page will reload when you make changes.\
You may also see any lint errors in the console.

### `npm test`

Launches the test runner in the interactive watch mode.\
See the section about [running tests](https://facebook.github.io/create-react-app/docs/running-tests) for more information.

### `npm run build`

Builds the app for production to the `build` folder.\
It correctly bundles React in production mode and optimizes the build for the best performance.

The build is minified and the filenames include the hashes.\
Your app is ready to be deployed!

See the section about [deployment](https://facebook.github.io/create-react-app/docs/deployment) for more information.

### `npm run eject`

**Note: this is a one-way operation. Once you `eject`, you can't go back!**

If you aren't satisfied with the build tool and configuration choices, you can `eject` at any time. This command will remove the single build dependency from your project.

Instead, it will copy all the configuration files and the transitive dependencies (webpack, Babel, ESLint, etc) right into your project so you have full control over them. All of the commands except `eject` will still work, but they will point to the copied scripts so you can tweak them. At this point you're on your own.

You don't have to ever use `eject`. The curated feature set is suitable for small and middle deployments, and you shouldn't feel obligated to use this feature. However we understand that this tool wouldn't be useful if you couldn't customize it when you are ready for it.

## Learn More

You can learn more in the [Create React App documentation](https://facebook.github.io/create-react-app/docs/getting-started).

To learn React, check out the [React documentation](https://reactjs.org/).

### Code Splitting

This section has moved here: [https://facebook.github.io/create-react-app/docs/code-splitting](https://facebook.github.io/create-react-app/docs/code-splitting)

### Analyzing the Bundle Size

This section has moved here: [https://facebook.github.io/create-react-app/docs/analyzing-the-bundle-size](https://facebook.github.io/create-react-app/docs/analyzing-the-bundle-size)

### Making a Progressive Web App

This section has moved here: [https://facebook.github.io/create-react-app/docs/making-a-progressive-web-app](https://facebook.github.io/create-react-app/docs/making-a-progressive-web-app)

### Advanced Configuration

This section has moved here: [https://facebook.github.io/create-react-app/docs/advanced-configuration](https://facebook.github.io/create-react-app/docs/advanced-configuration)

### Deployment

This section has moved here: [https://facebook.github.io/create-react-app/docs/deployment](https://facebook.github.io/create-react-app/docs/deployment)

### `npm run build` fails to minify

This section has moved here: [https://facebook.github.io/create-react-app/docs/troubleshooting#npm-run-build-fails-to-minify](https://facebook.github.io/create-react-app/docs/troubleshooting#npm-run-build-fails-to-minify)
