const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const { ejecutarConTransaccion } = require('../services/financeTransaction');
const { obtenerCoberturaMensualidad, ordenarPagos } = require('../services/monthlyPaymentCoverage');

const TENANT = 'monarca';
const ANIO = 2026;
const CANTIDAD = 30;
const CANTIDAD_PARCIAL = 28;
const OPERACION = 'monarca-pagos-2026-11-a-2026-10';
const JOURNAL = 'correcciones_pagos';
const EJSON = mongoose.mongo.BSON.EJSON;
const id = (valor) => String(valor);
const centavos = (valor) => Math.round(Number(valor) * 100);
const sinCredito = (valor) => valor === undefined || valor === null || valor === 0;
const consulta = (coleccion, filtro, session) => coleccion.find(filtro, { session }).sort({ _id: 1 }).toArray();

function validarTenant(tenant) {
  if (tenant?.tenantId !== TENANT || tenant.estado !== 'active' || !tenant.dbUri) {
    throw new Error('Solo se permite el tenant activo monarca con su dbUri explicita, sin fallback.');
  }
}

function huella(datos) {
  const ordenar = (valor) => Array.isArray(valor) ? valor.map(ordenar)
    : valor && typeof valor === 'object'
      ? Object.fromEntries(Object.keys(valor).sort().map((clave) => [clave, ordenar(valor[clave])])) : valor;
  return createHash('sha256').update(JSON.stringify(ordenar(EJSON.serialize(datos, { relaxed: false })))).digest('hex');
}

async function leerSnapshot(colecciones, session) {
  const origenes = await consulta(colecciones.Mensualidad, { mes: 11, anio: ANIO, estatus: 'Pagado' }, session);
  const alumnosIds = origenes.map((cuota) => cuota.id_alumno);
  const mensualidades = await consulta(colecciones.Mensualidad, { id_alumno: { $in: alumnosIds } }, session);
  const pagos = await consulta(colecciones.PagoDetalle, { id_mensualidad: { $in: mensualidades.map((cuota) => cuota._id) } }, session);
  const gruposIds = pagos.filter((pago) => pago.id_pago_agrupado).map((pago) => pago.id_pago_agrupado);
  return {
    origenes: origenes.map((cuota) => cuota._id),
    mensualidades,
    pagos,
    alumnos: await colecciones.Alumno.find({ _id: { $in: alumnosIds } }, { session,
      projection: { nombres: 1, apellidos: 1, saldo_a_favor_mensualidades: 1, updatedAt: 1, __v: 1 } }).sort({ _id: 1 }).toArray(),
    grupos: await consulta(colecciones.PagoAgrupado, { _id: { $in: gruposIds } }, session),
    detallesGrupos: await consulta(colecciones.PagoDetalle, { id_pago_agrupado: { $in: gruposIds } }, session),
    dependencias: await consulta(colecciones.Mensualidad, {
      'credito_origenes.id_mensualidad': { $in: mensualidades.filter((cuota) => cuota.anio === ANIO && [10, 11].includes(cuota.mes)).map((cuota) => cuota._id) }
    }, session)
  };
}

function construirPlan(snapshot, baseDatos, ahora = new Date(), { soloElegibles = false } = {}) {
  const conflictos = [];
  const bloqueos = [];
  const filas = [];
  const movimientos = [];
  const origenes = snapshot.origenes.map((origenId) => snapshot.mensualidades.find((cuota) => id(cuota._id) === id(origenId)));
  if (origenes.length !== CANTIDAD) bloqueos.push(`Se esperaban exactamente ${CANTIDAD} mensualidades Pagado de noviembre; hay ${origenes.length}.`);
  if (new Set(origenes.map((cuota) => id(cuota?.id_alumno))).size !== origenes.length) bloqueos.push('Hay alumnos duplicados en noviembre.');
  if (snapshot.dependencias.length) bloqueos.push('Hay mensualidades con creditos originados en octubre/noviembre; requieren revision individual.');
  for (const origen of origenes) {
    if (!origen || origen.mes !== 11 || origen.anio !== ANIO || origen.estatus !== 'Pagado') {
      bloqueos.push('El snapshot contiene un origen fuera del periodo autorizado.');
      continue;
    }
    const alumno = snapshot.alumnos.find((item) => id(item._id) === id(origen.id_alumno));
    const destinos = snapshot.mensualidades.filter((cuota) => id(cuota.id_alumno) === id(origen.id_alumno) && cuota.mes === 10 && cuota.anio === ANIO);
    const destino = destinos[0];
    const pagos = snapshot.pagos.filter((pago) => id(pago.id_mensualidad) === id(origen._id));
    const motivos = [];
    if (!alumno) motivos.push('alumno inexistente');
    if (!sinCredito(alumno?.saldo_a_favor_mensualidades)) motivos.push('alumno con saldo a favor');
    if (destinos.length !== 1) motivos.push('debe existir exactamente una mensualidad de octubre');
    if (destino && !['Pendiente', 'Insolvente', 'Retrasado'].includes(destino.estatus)) motivos.push('octubre no esta pendiente o insolvente');
    if (destino && snapshot.pagos.some((pago) => id(pago.id_mensualidad) === id(destino._id))) motivos.push('octubre ya tiene pagos');
    if (!pagos.length || pagos.some((pago) => typeof pago.monto_pagado !== 'number' || !Number.isFinite(pago.monto_pagado)
      || pago.monto_pagado <= 0 || !Number.isFinite(new Date(pago.fecha_pago).getTime()))) motivos.push('pagos ausentes o invalidos');
    for (const cuota of [origen, destino].filter(Boolean)) {
      if (typeof cuota.monto_esperado !== 'number' || !Number.isFinite(cuota.monto_esperado) || cuota.monto_esperado <= 0) motivos.push('importe de mensualidad invalido');
      if (cuota.pago_en_revision || ['credito_aplicado', 'credito_en_revision', 'saldo_a_favor_generado', 'saldo_a_favor_restante']
        .some((campo) => !sinCredito(cuota[campo])) || cuota.credito_origenes?.length) motivos.push('mensualidad con revision o saldo a favor');
      if (cuota.es_inscripcion || cuota.tipo_registro_inicial || [cuota.monto_inscripcion, cuota.monto_reingreso, cuota.monto_primera_mensualidad, cuota.monto_mensualidad_reingreso]
        .some((monto) => !sinCredito(monto))) motivos.push('incluye inscripcion o reingreso');
    }
    if (!origen.fecha_vencimiento || !Number.isFinite(new Date(origen.fecha_vencimiento).getTime())
      || new Date(origen.fecha_vencimiento) >= ahora) motivos.push('noviembre aun no esta vencido o no tiene fecha valida');
    const coberturaOrigen = obtenerCoberturaMensualidad(origen.monto_esperado, pagos);
    const coberturaDestino = obtenerCoberturaMensualidad(destino?.monto_esperado, pagos);
    if (!coberturaOrigen.cubreEsperadoConTolerancia) motivos.push('los detalles no justifican el estado Pagado de noviembre');
    if (centavos(coberturaOrigen.totalPagado) > centavos(origen.monto_esperado)
      || destino && centavos(coberturaDestino.totalPagado) > centavos(destino.monto_esperado)) motivos.push('el traslado generaria o retiraria saldo a favor');
    const estadoOctubre = destino ? (coberturaDestino.cubreEsperadoConTolerancia ? 'Pagado' : 'Abono') : null;
    filas.push({
      alumno: id(origen.id_alumno), nombre: alumno ? `${alumno.nombres} ${alumno.apellidos || ''}`.trim() : '',
      noviembre: id(origen._id), octubre: destino ? id(destino._id) : null,
      pagos: pagos.map((pago) => id(pago._id)), totalPagado: coberturaOrigen.totalPagado,
      montoOctubre: destino?.monto_esperado ?? null, recargoOctubre: destino?.recargo_aplicado_usd || 0,
      estadoOctubre, estadoNoviembre: 'Insolvente', conflictos: motivos
    });
    conflictos.push(...motivos.map((motivo) => `${origen._id}: ${motivo}`));
    if (!motivos.length) movimientos.push({ origen, destino, pagos, estadoOctubre });
  }
  const pagosMovidos = movimientos.flatMap((item) => item.pagos);
  const idsMovidos = new Set(pagosMovidos.map((pago) => id(pago._id)));
  const gruposIds = new Set(pagosMovidos.filter((pago) => pago.id_pago_agrupado).map((pago) => id(pago.id_pago_agrupado)));
  for (const grupoId of gruposIds) {
    const grupo = snapshot.grupos.find((item) => id(item._id) === grupoId);
    const detalles = snapshot.detallesGrupos.filter((pago) => id(pago.id_pago_agrupado) === grupoId);
    if (!grupo || grupo.estado !== 'Conciliado' || detalles.length !== grupo.cantidad_atletas
      || detalles.some((pago) => !idsMovidos.has(id(pago._id)))
      || new Set(detalles.map((pago) => id(pago.id_mensualidad))).size !== detalles.length
      || centavos(grupo.monto_total) !== detalles.reduce((total, pago) => total + centavos(pago.monto_pagado), 0)
      || centavos(grupo.monto_total_bs) !== detalles.reduce((total, pago) => total + centavos(pago.monto_pagado_bs), 0)) {
      bloqueos.push(`${grupoId}: grupo incompleto, no conciliado o con importes inconsistentes; no se modificara parcialmente.`);
    }
  }
  if (soloElegibles && movimientos.length !== CANTIDAD_PARCIAL) {
    bloqueos.push(`El modo parcial exige exactamente ${CANTIDAD_PARCIAL} mensualidades elegibles y 2 excluidas; hay ${movimientos.length} elegibles.`);
  }
  const excluidas = filas.filter((fila) => fila.conflictos.length)
    .map((fila) => ({ mensualidad: fila.noviembre, motivos: fila.conflictos }));
  return { operacion: OPERACION, tenantId: TENANT, baseDatos, soloElegibles, huella: huella({ baseDatos, snapshot, soloElegibles }),
    mensualidades: origenes.length, elegibles: movimientos.length, excluidas, bloqueos,
    detalles: pagosMovidos.length, grupos: gruposIds.size, filas, conflictos: [...bloqueos, ...conflictos], movimientos };
}

function validarAprobacion(reporte, plan) {
  if (reporte.operacion !== OPERACION || reporte.tenantId !== TENANT || reporte.baseDatos !== plan.baseDatos
    || reporte.soloElegibles !== plan.soloElegibles
    || reporte.huella !== huella({ baseDatos: reporte.baseDatos, snapshot: reporte.snapshot, soloElegibles: reporte.soloElegibles })
    || reporte.huella !== plan.huella) throw new Error('El lote cambio o el reporte no corresponde a Monarca. Genera otra vista previa.');
  if (plan.bloqueos.length || (!plan.soloElegibles && plan.conflictos.length)) throw new Error(`Lote bloqueado: ${plan.conflictos.join('; ')}`);
}

function valoresHistorial(cuota, estatus = cuota.estatus) {
  return { monto_esperado: cuota.monto_esperado, estatus, ajuste_extraordinario: cuota.ajuste_extraordinario,
    ajuste_descripcion: cuota.ajuste_descripcion, saldo_a_favor_generado: cuota.saldo_a_favor_generado };
}

async function aplicar(colecciones, journal, plan, session, fecha, actor) {
  for (const movimiento of plan.movimientos) {
    const { origen, destino, pagos, estadoOctubre } = movimiento;
    for (const pago of pagos) {
      const resultado = await colecciones.PagoDetalle.updateOne({ _id: pago._id, id_mensualidad: origen._id },
        { $set: { id_mensualidad: destino._id, updatedAt: fecha } }, { session });
      if (resultado.modifiedCount !== 1) throw new Error('Un pago cambio durante el traslado.');
    }
    const ultimo = ordenarPagos(pagos).at(-1);
    for (const [cuota, estatus] of [[origen, 'Insolvente'], [destino, estadoOctubre]]) {
      const nota = `${OPERACION}. ${actor}. Pagos: ${pagos.map((pago) => pago._id).join(', ')}. Origen: ${origen._id}; destino: ${destino._id}. Se conservan importes, fechas y recargos.`;
      const update = {
        $set: { estatus, pago_en_revision: false, updatedAt: fecha },
        $push: { historial_ediciones: { _id: new mongoose.Types.ObjectId(), fecha, accion: 'reasignacion_pago_mes',
          nota, actor_nombre: actor, actor_rol: 'operador_servidor', anterior: valoresHistorial(cuota), nuevo: valoresHistorial(cuota, estatus) } }
      };
      if (cuota === origen) {
        update.$unset = { fecha_pago: '', metodo_pago: '', referencia: '', comprobante_url: '' };
      } else {
        for (const campo of ['fecha_pago', 'metodo_pago', 'referencia', 'comprobante_url']) {
          if (ultimo[campo] !== undefined) update.$set[campo] = ultimo[campo];
        }
      }
      const resultado = await colecciones.Mensualidad.updateOne({ _id: cuota._id, estatus: cuota.estatus }, update, { session });
      if (resultado.modifiedCount !== 1) throw new Error('Una mensualidad cambio durante el traslado.');
    }
  }
  const grupos = new Set(plan.movimientos.flatMap((item) => item.pagos).filter((pago) => pago.id_pago_agrupado).map((pago) => id(pago.id_pago_agrupado)));
  for (const grupoId of grupos) {
    const asignaciones = plan.movimientos.flatMap(({ origen, destino, pagos }) => pagos
      .filter((pago) => id(pago.id_pago_agrupado) === grupoId)
      .map((pago) => ({ pago: pago._id, origen: origen._id, destino: destino._id })));
    const resultado = await colecciones.PagoAgrupado.updateOne({ _id: new mongoose.Types.ObjectId(grupoId), estado: 'Conciliado' },
      { $set: { updatedAt: fecha }, $push: { ediciones: { _id: new mongoose.Types.ObjectId(), fecha,
        antes: { accion: OPERACION, actor, asignaciones: asignaciones.map(({ pago, origen }) => ({ pago, id_mensualidad: origen })) },
        despues: { accion: OPERACION, actor, asignaciones: asignaciones.map(({ pago, destino }) => ({ pago, id_mensualidad: destino })) } } } }, { session });
    if (resultado.modifiedCount !== 1) throw new Error('Un pago agrupado cambio durante el traslado.');
  }
  await journal.insertOne({ _id: OPERACION, tenantId: TENANT, huella: plan.huella, fecha, actor,
    soloElegibles: plan.soloElegibles, mensualidadesEvaluadas: plan.mensualidades,
    mensualidades: plan.movimientos.length, excluidas: plan.excluidas,
    detalles: plan.detalles, grupos: plan.grupos }, { session });
}

async function verificar(colecciones, plan, snapshot, session) {
  for (const { origen, destino, pagos, estadoOctubre } of plan.movimientos) {
    const noviembre = await colecciones.Mensualidad.findOne({ _id: origen._id }, { session });
    const octubre = await colecciones.Mensualidad.findOne({ _id: destino._id }, { session });
    const pagosOctubre = await consulta(colecciones.PagoDetalle, { id_mensualidad: destino._id }, session);
    if (noviembre?.estatus !== 'Insolvente' || octubre?.estatus !== estadoOctubre
      || noviembre.monto_esperado !== origen.monto_esperado || octubre.monto_esperado !== destino.monto_esperado
      || await colecciones.PagoDetalle.countDocuments({ id_mensualidad: origen._id }, { session })
      || pagosOctubre.length !== pagos.length) throw new Error('Fallo la verificacion de mensualidades. No confirmar el lote.');
    for (const pago of pagos) {
      const actual = pagosOctubre.find((item) => id(item._id) === id(pago._id));
      const normalizar = ({ id_mensualidad, updatedAt, ...resto }) => resto;
      if (!actual || huella(normalizar(actual)) !== huella(normalizar(pago))) throw new Error('Un pago perdio datos durante el traslado.');
    }
    const idsExcluidos = new Set(plan.excluidas.map((fila) => fila.mensualidad));
    const alumnosExcluidos = snapshot.mensualidades.filter((cuota) => idsExcluidos.has(id(cuota._id))).map((cuota) => cuota.id_alumno);
    if (alumnosExcluidos.length) {
      const idsAlumnos = new Set(alumnosExcluidos.map(id));
      const cuotasAnteriores = snapshot.mensualidades.filter((cuota) => idsAlumnos.has(id(cuota.id_alumno)));
      const cuotasActuales = await consulta(colecciones.Mensualidad, { id_alumno: { $in: alumnosExcluidos } }, session);
      const idsCuotas = new Set(cuotasAnteriores.map((cuota) => id(cuota._id)));
      const pagosAnteriores = snapshot.pagos.filter((pago) => idsCuotas.has(id(pago.id_mensualidad)));
      const pagosActuales = await consulta(colecciones.PagoDetalle, { id_mensualidad: { $in: cuotasAnteriores.map((cuota) => cuota._id) } }, session);
      if (huella(cuotasAnteriores) !== huella(cuotasActuales) || huella(pagosAnteriores) !== huella(pagosActuales)) {
        throw new Error('Una mensualidad excluida o sus pagos cambiaron. Se revierte todo el lote.');
      }
    }
  }
}

async function guardarArchivo(archivo, datos) {
  await fs.writeFile(archivo, EJSON.stringify(datos, { relaxed: false }), { flag: 'wx', mode: 0o600 });
}

async function corregir(models, { tenant, apply = false, soloElegibles = false, reporte, confirmar, actor, guardarRespaldo } = {}) {
  validarTenant(tenant);
  const connection = models.Mensualidad.db;
  const colecciones = Object.fromEntries(['Mensualidad', 'PagoDetalle', 'PagoAgrupado', 'Alumno']
    .map((nombre) => [nombre, connection.db.collection(models[nombre].collection.name)]));
  const journal = connection.db.collection(JOURNAL);
  if (await journal.findOne({ _id: OPERACION })) throw new Error('Esta correccion ya fue aplicada. No se repetiran los traslados.');
  if (!apply) {
    const snapshot = await leerSnapshot(colecciones);
    return { ...construirPlan(snapshot, connection.name, new Date(), { soloElegibles }), snapshot, soloLectura: true };
  }
  if (!reporte || confirmar !== reporte.huella || !/^[a-f0-9]{64}$/.test(confirmar || '') || !actor?.trim() || typeof guardarRespaldo !== 'function') {
    throw new Error('Aplicar exige la huella exacta del reporte, --actor y un respaldo persistente.');
  }
  const resultado = await ejecutarConTransaccion(models.Mensualidad, async (session) => {
    if (await journal.findOne({ _id: OPERACION }, { session })) throw new Error('Esta correccion ya fue aplicada.');
    const snapshot = await leerSnapshot(colecciones, session);
    const plan = construirPlan(snapshot, connection.name, new Date(), { soloElegibles });
    validarAprobacion(reporte, plan);
    const fecha = new Date();
    const respaldo = await guardarRespaldo({ operacion: OPERACION, tenantId: TENANT, baseDatos: connection.name,
      huella: plan.huella, fecha, actor, snapshot });
    if (typeof respaldo !== 'string' || !respaldo) throw new Error('No se pudo verificar la ubicacion del respaldo.');
    await aplicar(colecciones, journal, plan, session, fecha, actor);
    await verificar(colecciones, plan, snapshot, session);
    return { ...plan, respaldo };
  }, { obligatoria: true });
  const registro = await journal.findOne({ _id: OPERACION, huella: resultado.huella });
  if (!registro) throw new Error('No se pudo verificar el commit. Revisa el journal antes de reintentar.');
  return resultado;
}

function parseArgs(argv) {
  const args = { apply: false, soloElegibles: false };
  for (const token of argv) {
    if (token === '--apply') args.apply = true;
    else if (token === '--solo-elegibles') args.soloElegibles = true;
    else if (token === '--help') args.help = true;
    else {
      const match = /^--(tenant-id|reporte|confirmar|actor)=(.+)$/.exec(token);
      if (!match) throw new Error(`Argumento no reconocido: ${token}`);
      if (args[match[1]] !== undefined) throw new Error(`Argumento duplicado: ${match[1]}`);
      args[match[1]] = match[2];
    }
  }
  if (args.help) return args;
  if (args['tenant-id'] !== TENANT || !args.reporte) throw new Error('Exige --tenant-id=monarca y --reporte=<archivo.ejson>.');
  if (args.apply && (!args.confirmar || !args.actor)) throw new Error('--apply exige --confirmar=<huella> y --actor=<operador>.');
  if (!args.apply && (args.confirmar || args.actor)) throw new Error('--confirmar y --actor solo se usan con --apply.');
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(`Correccion exclusiva de Monarca: noviembre 2026 Pagado -> octubre 2026, exactamente 30 mensualidades.
Ejecutar en el backend del servidor con sus variables de produccion. No compartir el .env.
Vista previa (sin escrituras en Mongo): node scripts/reasignar_pagos_monarca_octubre.js --tenant-id=monarca --reporte=<archivo-nuevo.ejson>
Aplicar: node scripts/reasignar_pagos_monarca_octubre.js --tenant-id=monarca --reporte=<archivo-revisado.ejson> --apply --confirmar=<huella> --actor=<operador>
Para dejar los 2 casos bloqueados intactos: agregar --solo-elegibles TANTO a la nueva vista previa COMO al aplicar.
Ese modo exige exactamente 28 mensualidades elegibles de las 30 y nunca divide un pago agrupado.
Antes de aplicar: respaldar la BD del tenant y pausar portal y procesos de escritura/cron.
El reporte contiene datos financieros: guardarlo fuera del repositorio y no compartirlo publicamente.
Se crea otro respaldo EJSON antes de escribir. No se tocan comprobantes ni fechas reales.
No se modifican importes ni recargos. Octubre puede quedar en Abono si el pago no cubre su deuda.
Sin --solo-elegibles, cualquier conflicto bloquea TODO el lote.
En modo parcial se excluyen los casos con conflictos, pero grupos incompletos, dependencias de credito,
una cantidad diferente de 28 elegibles o cambios desde la vista previa siguen bloqueando TODO el lote.
La salida muestra elegibles, excluidas y aplicadas por separado. Se exige un reporte nuevo para el modo parcial.
La correccion solo se ejecuta una vez; el journal conserva las excluidas para su revision posterior.
Si el commit falla o su resultado es incierto, revisar correcciones_pagos antes de reintentar.
No restaurar el respaldo sobre datos que hayan cambiado despues de esta operacion.`);
    return;
  }
  require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  const { getTenantCoreConnection } = require('../config/tenantCoreConnection');
  const { getTenantCoreModel } = require('../models/TenantCore');
  const { getTenantBusinessConnection } = require('../config/tenantBusinessConnection');
  const { getTenantModel } = require('../services/tenantModelService');
  const core = await getTenantCoreConnection();
  const tenant = await getTenantCoreModel(core).findOne({ tenantId: TENANT, estado: 'active' }).lean();
  validarTenant(tenant);
  const connection = await getTenantBusinessConnection(tenant);
  const models = Object.fromEntries(['Mensualidad', 'PagoDetalle', 'PagoAgrupado', 'Alumno']
    .map((nombre) => [nombre, getTenantModel(connection, nombre)]));
  const archivo = path.resolve(args.reporte);
  const reporte = args.apply ? EJSON.parse(await fs.readFile(archivo, 'utf8')) : null;
  const resultado = await corregir(models, { tenant, apply: args.apply, soloElegibles: args.soloElegibles, reporte, confirmar: args.confirmar, actor: args.actor,
    guardarRespaldo: async (datos) => {
      const destino = path.join(path.dirname(archivo), `respaldo-${OPERACION}-${randomUUID()}.ejson`);
      await guardarArchivo(destino, datos);
      return destino;
    } });
  if (!args.apply) {
    const { movimientos, ...resumen } = resultado;
    await guardarArchivo(archivo, resumen);
    console.log(`Vista previa guardada: ${archivo}`);
  }
  console.table(resultado.filas.map(({ nombre, noviembre, totalPagado, montoOctubre, estadoOctubre, conflictos }) => ({
    nombre, noviembre, totalPagado, montoOctubre, estadoOctubre, conflictos: conflictos.join('; ')
  })));
  console.log(JSON.stringify({ aplicado: args.apply, soloElegibles: resultado.soloElegibles,
    mensualidades: resultado.mensualidades, elegibles: resultado.elegibles, excluidas: resultado.excluidas,
    aplicadas: args.apply ? resultado.movimientos.length : 0, detalles: resultado.detalles,
    grupos: resultado.grupos, bloqueos: resultado.bloqueos, conflictos: resultado.conflictos, huella: resultado.huella, respaldo: resultado.respaldo }));
  if (resultado.bloqueos.length || (!resultado.soloElegibles && resultado.conflictos.length)) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((error) => { console.error('Correccion detenida:', error.message); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());
}

module.exports = { validarTenant, huella, construirPlan, validarAprobacion, corregir, parseArgs };
