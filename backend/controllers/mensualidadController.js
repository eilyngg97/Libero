const Mensualidad = require('../models/Mensualidad');
const MensualidadEliminada = require('../models/MensualidadEliminada');
const Alumno = require('../models/Alumno');
const Sede = require('../models/Sede');
const Reposo = require('../models/Reposo');
const PagoDetalle = require('../models/PagoDetalle');
const TenantConfig = require('../models/TenantConfig');
const PagoAgrupado = require('../models/PagoAgrupado');
const Representante = require('../models/Representante');
const HistorialEstadoAlumno = require('../models/HistorialEstadoAlumno');
const mongoose = require('mongoose');
const { getTenantBusinessConnection } = require('../config/tenantBusinessConnection');
const { getTenantModel } = require('../services/tenantModelService');
const { resolveRequestTenantId } = require('../services/tenantFallbackService');

const { obtenerCoberturaMensualidad } = require('../services/monthlyPaymentCoverage');
const { cotizarCreditosAlumno, proyectarCreditoMensualidades, obtenerTrazabilidadCredito, tomarCredito,
  actualizarRevisionCredito, sincronizarCreditoAlumno, aplicarCreditoPendienteAlumno,
  completarTrazabilidadCreditoMensualidades } = require('../services/monthlyCredit');
const { aplicarSession, ejecutarConTransaccion } = require('../services/financeTransaction');
const { guardarMensualidadConRecibo } = require('../services/paymentReceipt');
const { serializarConfirmacion, verificarConfirmacionManual } = require('../services/conciliacionHistorial');
const { respuestaConflictoManual } = require('../services/conciliacionConflictos');
const SALDO_A_FAVOR_CONSUMIDO_ERROR = 'El saldo a favor de esta mensualidad ya fue consumido en meses posteriores.';

function esErrorSaldoAFavorConsumido(err) {
  return String(err?.message || '').trim() === SALDO_A_FAVOR_CONSUMIDO_ERROR;
}

async function getTenantMensualidadModels(req) {
  const tenantConfig = req.tenant || { tenantId: req.tenantId };
  const connection = await getTenantBusinessConnection(tenantConfig);

  const TenantRepresentante = getTenantModel(connection, 'Representante');
  const TenantAlumno = getTenantModel(connection, 'Alumno');
  const TenantMensualidad = getTenantModel(connection, 'Mensualidad');
  const TenantPagoDetalle = getTenantModel(connection, 'PagoDetalle');
  const TenantPagoAgrupado = getTenantModel(connection, 'PagoAgrupado');
  const TenantSede = getTenantModel(connection, 'Sede');
  const TenantReposo = getTenantModel(connection, 'Reposo');
  const TenantConfigModel = getTenantModel(connection, 'TenantConfig');
  const TenantHistorialEstadoAlumno = getTenantModel(connection, 'HistorialEstadoAlumno');

  return {
    Representante: TenantRepresentante,
    Alumno: TenantAlumno,
    Mensualidad: TenantMensualidad,
    PagoDetalle: TenantPagoDetalle,
    PagoAgrupado: TenantPagoAgrupado,
    Sede: TenantSede,
    Reposo: TenantReposo,
    TenantConfig: TenantConfigModel,
    HistorialEstadoAlumno: TenantHistorialEstadoAlumno,
    connection
  };
}

function resolveMensualidadModels(models = {}) {
  return {
    Representante: models.Representante || Representante,
    Alumno: models.Alumno || Alumno,
    Mensualidad: models.Mensualidad || Mensualidad,
    PagoDetalle: models.PagoDetalle || PagoDetalle,
    PagoAgrupado: models.PagoAgrupado || PagoAgrupado,
    Sede: models.Sede || Sede,
    Reposo: models.Reposo || Reposo,
    TenantConfig: models.TenantConfig || TenantConfig,
    HistorialEstadoAlumno: models.HistorialEstadoAlumno || HistorialEstadoAlumno
  };
}

function obtenerModeloEliminadas(models = {}) {
  if (models.MensualidadEliminada) return models.MensualidadEliminada;
  const connection = (models.Mensualidad || Mensualidad).db;
  return connection?.model ? getTenantModel(connection, 'MensualidadEliminada') : MensualidadEliminada;
}

function normalizarDiaMes(valor, fallback) {
  const numero = Number(valor);
  if (!Number.isInteger(numero) || numero < 1 || numero > 31) {
    return fallback;
  }
  return numero;
}

function normalizarConfigCobro(rawCobro = {}) {
  return {
    dia_cobro: normalizarDiaMes(rawCobro?.dia_cobro, 1),
    dia_vencimiento: normalizarDiaMes(rawCobro?.dia_vencimiento, 5),
    dias_gracia: Math.max(0, Math.min(31, Number(rawCobro?.dias_gracia) || 0)),
    recargo_usd: redondearMonto(Math.max(0, Number(rawCobro?.recargo_usd) || 0))
  };
}

async function obtenerConfigCobro(models = {}) {
  const { TenantConfig: TenantConfigModel } = resolveMensualidadModels(models);
  const config = await TenantConfigModel.findOne({ key: 'default' }).select('cobro').lean();
  return normalizarConfigCobro(config?.cobro || {});
}

function construirFechaPeriodoConDia(mes, anio, dia, { finDelDia = false } = {}) {
  const ultimoDiaMes = new Date(anio, mes, 0).getDate();
  const diaAjustado = Math.min(Math.max(1, Number(dia) || 1), ultimoDiaMes);
  const CARACAS_OFFSET_UTC_HOURS = 4;

  return new Date(Date.UTC(
    anio,
    mes - 1,
    diaAjustado,
    (finDelDia ? 23 : 0) + CARACAS_OFFSET_UTC_HOURS,
    finDelDia ? 59 : 0,
    finDelDia ? 59 : 0,
    finDelDia ? 999 : 0
  ));
}

function formatearFechaZonaCaracas(fecha) {
  if (!(fecha instanceof Date) || Number.isNaN(fecha.getTime())) {
    return 'fecha no disponible';
  }

  return new Intl.DateTimeFormat('es-VE', {
    timeZone: 'America/Caracas',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(fecha);
}

function redondearMonto(valor) {
  return Number((Number(valor) || 0).toFixed(2));
}

function normalizarMontoOpcional(valor) {
  if (valor === undefined || valor === null || valor === '') return undefined;
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return undefined;
  return redondearMonto(numero);
}

function normalizarNotaEdicion(valor) {
  return String(valor || '').trim();
}

function construirSnapshotEdicionMensualidad(mensualidad) {
  return {
    monto_esperado: redondearMonto(mensualidad?.monto_esperado || 0),
    estatus: String(mensualidad?.estatus || ''),
    ajuste_extraordinario: redondearMonto(mensualidad?.ajuste_extraordinario || 0),
    ajuste_descripcion: String(mensualidad?.ajuste_descripcion || ''),
    saldo_a_favor_generado: redondearMonto(mensualidad?.saldo_a_favor_generado || 0),
    bloqueo_recargo_automatico: mensualidad?.bloqueo_recargo_automatico === true
  };
}

function registrarHistorialEdicionMensualidad(mensualidad, req, { accion, nota, anterior, nuevo }) {
  mensualidad.historial_ediciones = Array.isArray(mensualidad.historial_ediciones)
    ? mensualidad.historial_ediciones
    : [];

  mensualidad.historial_ediciones.push({
    fecha: new Date(),
    accion: accion || 'edicion_manual',
    nota,
    actor_id: req.user?.id || undefined,
    actor_nombre: req.user?.nombre || req.user?.email || '',
    actor_rol: req.user?.rol || '',
    anterior,
    nuevo
  });
}

function normalizarFechaOpcional(valor) {
  if (!valor) return undefined;
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return undefined;
  return fecha;
}

function aplicarMontoEsperadoManual(mensualidad, monto, req, nota, bloquearRecargo) {
  const montoBase = obtenerMontoBaseMensualidad(mensualidad);
  const credito = redondearMonto(mensualidad.credito_aplicado || 0);
  mensualidad.monto_base = montoBase;
  mensualidad.ajuste_extraordinario = redondearMonto(montoBase - credito - monto);
  mensualidad.monto_esperado = monto;
  mensualidad.monto_sin_recargo_usd = monto;
  mensualidad.recargo_aplicado_usd = 0;
  mensualidad.monto_con_recargo_usd = monto;
  mensualidad.aplica_recargo = false;
  mensualidad.fecha_aplicacion_recargo = null;
  mensualidad.ajuste_descripcion = 'Ajuste manual individual de mensualidad';
  mensualidad.ajuste_fecha = new Date();
  if (bloquearRecargo) {
    mensualidad.bloqueo_recargo_automatico = true;
    mensualidad.bloqueo_recargo_automatico_fecha = new Date();
    mensualidad.bloqueo_recargo_automatico_actor_id = req.user?.id || null;
    mensualidad.bloqueo_recargo_automatico_nota = nota;
  }
}

exports.prepararRetiroRecargoAgrupado = (mensualidad, req) => {
  const anterior = construirSnapshotEdicionMensualidad(mensualidad);
  const nota = normalizarNotaEdicion(req.body?.nota) || 'Retiro de recargo de mensualidad con pago agrupado';
  aplicarMontoEsperadoManual(mensualidad, redondearMonto(mensualidad.monto_sin_recargo_usd), req, nota, true);
  return () => registrarHistorialEdicionMensualidad(mensualidad, req, {
    accion: 'retiro_manual_recargo', nota, anterior, nuevo: construirSnapshotEdicionMensualidad(mensualidad)
  });
};

function resolveTenantId(req) {
  return resolveRequestTenantId(req);
}

function getPeriodoZonaCaracas(fechaBase = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit'
  }).formatToParts(fechaBase);

  const monthPart = parts.find((part) => part.type === 'month');
  const yearPart = parts.find((part) => part.type === 'year');

  return {
    mes: Number(monthPart?.value || fechaBase.getUTCMonth() + 1),
    anio: Number(yearPart?.value || fechaBase.getUTCFullYear())
  };
}

function buildPeriodoMatchStage(mes, anio) {
  return {
    $match: {
      $expr: {
        $and: [
          {
            $eq: [
              { $convert: { input: '$mes', to: 'int', onError: null, onNull: null } },
              mes
            ]
          },
          {
            $eq: [
              { $convert: { input: '$anio', to: 'int', onError: null, onNull: null } },
              anio
            ]
          }
        ]
      }
    }
  };
}

function obtenerPeriodoDesdeFecha(fecha, periodoFallback = getPeriodoZonaCaracas()) {
  if (!(fecha instanceof Date) || Number.isNaN(fecha.getTime())) {
    return periodoFallback;
  }

  return {
    mes: fecha.getUTCMonth() + 1,
    anio: fecha.getUTCFullYear()
  };
}

function obtenerPeriodoInicioCobroAlumno(alumno, periodoFallback = getPeriodoZonaCaracas()) {
  const fechaInicioCobro = alumno?.fecha_inicio_cobro;
  if (fechaInicioCobro instanceof Date && !Number.isNaN(fechaInicioCobro.getTime())) {
    return obtenerPeriodoDesdeFecha(fechaInicioCobro, periodoFallback);
  }

  const fechaInscripcion = alumno?.fecha_inscripcion;
  if (fechaInscripcion instanceof Date && !Number.isNaN(fechaInscripcion.getTime())) {
    return obtenerPeriodoDesdeFecha(fechaInscripcion, periodoFallback);
  }

  return periodoFallback;
}

function obtenerPeriodoInscripcionAlumno(alumno) {
  const fechaInscripcion = alumno?.fecha_inscripcion;
  if (!(fechaInscripcion instanceof Date) || Number.isNaN(fechaInscripcion.getTime())) {
    return null;
  }

  return {
    mes: fechaInscripcion.getUTCMonth() + 1,
    anio: fechaInscripcion.getUTCFullYear()
  };
}

function esPeriodoInscripcionAlumno(alumno, periodo) {
  const periodoInscripcion = obtenerPeriodoInscripcionAlumno(alumno);
  if (!periodoInscripcion || !periodo) return false;

  return (
    Number(periodo?.mes) === Number(periodoInscripcion.mes) &&
    Number(periodo?.anio) === Number(periodoInscripcion.anio)
  );
}

function compararPeriodos(a, b) {
  if (a.anio !== b.anio) return a.anio - b.anio;
  return a.mes - b.mes;
}

function listarPeriodosEntrePeriodos(inicio, fin) {
  if (!inicio || !fin || compararPeriodos(inicio, fin) > 0) {
    return [];
  }

  const cursor = new Date(Date.UTC(inicio.anio, inicio.mes - 1, 1, 12, 0, 0));
  const finDate = new Date(Date.UTC(fin.anio, fin.mes - 1, 1, 12, 0, 0));
  const periodos = [];

  while (cursor <= finDate) {
    periodos.push({
      mes: cursor.getUTCMonth() + 1,
      anio: cursor.getUTCFullYear()
    });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }

  return periodos;
}

function obtenerPeriodoMasReciente(base, candidato) {
  if (!base) return candidato;
  if (!candidato) return base;
  return compararPeriodos(candidato, base) > 0 ? candidato : base;
}

async function obtenerPeriodoInicioGeneracionAlumno(alumno, models = {}, periodoFallback = getPeriodoZonaCaracas()) {
  const periodoInicioCobro = obtenerPeriodoInicioCobroAlumno(alumno, periodoFallback);
  const { HistorialEstadoAlumno: HistorialEstadoAlumnoModel } = resolveMensualidadModels(models);

  if (!alumno?._id || !HistorialEstadoAlumnoModel || typeof HistorialEstadoAlumnoModel.findOne !== 'function') {
    return periodoInicioCobro;
  }

  const consultaUltimoReingreso = HistorialEstadoAlumnoModel.findOne({
    id_alumno: alumno._id,
    tipo_movimiento: 'REINGRESO'
  }).sort({ fecha_evento: -1, createdAt: -1 });

  const ultimoReingreso = typeof consultaUltimoReingreso?.select === 'function'
    ? await consultaUltimoReingreso.select('fecha_evento')
    : await Promise.resolve(consultaUltimoReingreso);

  const fechaReingreso = ultimoReingreso?.fecha_evento instanceof Date
    ? ultimoReingreso.fecha_evento
    : (ultimoReingreso?.fecha_evento ? new Date(ultimoReingreso.fecha_evento) : null);

  if (!fechaReingreso || Number.isNaN(fechaReingreso.getTime())) {
    return periodoInicioCobro;
  }

  const periodoReingreso = obtenerPeriodoDesdeFecha(fechaReingreso, periodoInicioCobro);
  return obtenerPeriodoMasReciente(periodoInicioCobro, periodoReingreso);
}

function obtenerFechaVencimientoPeriodo(mes, anio, diaVencimiento = 5) {
  return construirFechaPeriodoConDia(mes, anio, diaVencimiento, { finDelDia: true });
}

function obtenerFechaRecargoPeriodo(mes, anio, cobroConfig) {
  const fechaVencimiento = construirFechaPeriodoConDia(mes, anio, cobroConfig?.dia_vencimiento);
  const fechaRecargo = new Date(fechaVencimiento);
  fechaRecargo.setUTCDate(fechaRecargo.getUTCDate() + (Number(cobroConfig?.dias_gracia) || 0));
  return fechaRecargo;
}

function obtenerFechaRecargoAlumnoPeriodo(mes, anio, cobroConfig, alumno) {
  const diaPersonalizado = normalizarDiaMes(alumno?.dia_limite_personalizado, null);
  if (diaPersonalizado) {
    return construirFechaPeriodoConDia(mes, anio, diaPersonalizado);
  }

  return obtenerFechaRecargoPeriodo(mes, anio, cobroConfig);
}

function obtenerInicioDiaZonaCaracas(fecha) {
  const fechaValida = fecha instanceof Date ? fecha : new Date(fecha);
  if (Number.isNaN(fechaValida.getTime())) return null;

  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric'
  }).formatToParts(fechaValida);
  const obtenerParte = (tipo) => Number(partes.find((parte) => parte.type === tipo)?.value);

  return construirFechaPeriodoConDia(
    obtenerParte('month'),
    obtenerParte('year'),
    obtenerParte('day')
  );
}

function obtenerFechaCortePagoAlumnoMensualidad(mensualidad, alumno = null) {
  const diaPersonalizado = normalizarDiaMes(
    alumno?.dia_limite_personalizado ?? mensualidad?.id_alumno?.dia_limite_personalizado,
    null
  );
  const mesPeriodo = Number(mensualidad?.mes);
  const anioPeriodo = Number(mensualidad?.anio);

  if (
    diaPersonalizado &&
    Number.isInteger(mesPeriodo) &&
    mesPeriodo >= 1 &&
    mesPeriodo <= 12 &&
    Number.isInteger(anioPeriodo) &&
    anioPeriodo > 1900
  ) {
    return construirFechaPeriodoConDia(mesPeriodo, anioPeriodo, diaPersonalizado);
  }

  const fechaVencimiento = mensualidad?.fecha_vencimiento ? new Date(mensualidad.fecha_vencimiento) : null;
  if (!fechaVencimiento || Number.isNaN(fechaVencimiento.getTime())) {
    return null;
  }

  return obtenerInicioDiaZonaCaracas(fechaVencimiento);
}

async function obtenerFechaCortePagoAlumnoMensualidadAsync(mensualidad, models = {}) {
  const fechaDesdeDocumento = obtenerFechaCortePagoAlumnoMensualidad(mensualidad, mensualidad?.id_alumno);
  if (fechaDesdeDocumento) {
    return fechaDesdeDocumento;
  }

  try {
    const alumno = await obtenerAlumnoParaRecargo(mensualidad, models);
    return obtenerFechaCortePagoAlumnoMensualidad(mensualidad, alumno);
  } catch (_error) {
    return obtenerFechaCortePagoAlumnoMensualidad(mensualidad, null);
  }
}

function obtenerEstatusPendientePorVencimiento(fechaVencimiento) {
  const inicioDiaVencimiento = obtenerInicioDiaZonaCaracas(fechaVencimiento);
  return inicioDiaVencimiento && inicioDiaVencimiento <= new Date() ? 'Insolvente' : 'Pendiente';
}

function esEstatusInsolvente(estatus) {
  const normalizado = String(estatus || '').toLowerCase();
  return normalizado === 'retrasado' || normalizado === 'insolvente';
}

function normalizarEstatusKey(estatus) {
  return String(estatus || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function construirRegistradoPorAdmin(req) {
  const rol = String(req?.user?.rol || '').trim().toLowerCase();
  const nombre = String(
    req?.user?.nombre
    || req?.user?.usuario
    || req?.user?.email
    || req?.user?.correo
    || ''
  ).trim();

  return {
    id_usuario: req?.user?.id || req?.user?._id || undefined,
    nombre,
    rol: rol || 'admin',
    origen: 'admin_portal'
  };
}

function esEstatusIngresoConfirmado(estatus) {
  const normalizado = normalizarEstatusKey(estatus);
  return normalizado === 'pagado' || normalizado === 'abono';
}

function obtenerComponentesMensualidad(mensualidad = {}) {
  const montoInscripcion = Number(mensualidad?.monto_inscripcion);
  const montoReingreso = Number(mensualidad?.monto_reingreso);
  const montoPrimeraMensualidad = Number(mensualidad?.monto_primera_mensualidad);
  const montoMensualidadReingreso = Number(mensualidad?.monto_mensualidad_reingreso);
  const montoEsperado = Number(mensualidad?.monto_esperado);

  const componenteInscripcion = Number.isFinite(montoInscripcion) && montoInscripcion > 0
    ? redondearMonto(montoInscripcion)
    : (Number.isFinite(montoReingreso) && montoReingreso > 0 ? redondearMonto(montoReingreso) : 0);

  let componenteMensualidad = 0;
  if (Number.isFinite(montoPrimeraMensualidad) && montoPrimeraMensualidad >= 0) {
    componenteMensualidad = redondearMonto(montoPrimeraMensualidad);
  } else if (Number.isFinite(montoMensualidadReingreso) && montoMensualidadReingreso >= 0) {
    componenteMensualidad = redondearMonto(montoMensualidadReingreso);
  } else if (Number.isFinite(montoEsperado) && montoEsperado >= 0) {
    componenteMensualidad = redondearMonto(montoEsperado);
  }

  const esMixto = componenteInscripcion > 0 && componenteMensualidad > 0;

  return {
    componenteInscripcion,
    componenteMensualidad,
    esMixto
  };
}

function distribuirPagoPorConcepto(totalPagado, componentes = {}) {
  const total = redondearMonto(totalPagado || 0);
  const componenteInscripcion = redondearMonto(componentes.componenteInscripcion || 0);
  const pagadoInscripcion = redondearMonto(Math.min(total, Math.max(0, componenteInscripcion)));
  const pagadoMensualidad = redondearMonto(Math.max(0, total - pagadoInscripcion));

  return {
    pagadoInscripcion,
    pagadoMensualidad,
    pagadoTotal: total
  };
}

function calcularCobrosPorMensualidad(mensualidades, pagos) {
  const mensualidadMap = new Map(mensualidades.map((item) => [String(item._id), item]));
  const cobros = new Map();
  const pagosOrdenados = [...pagos].sort((a, b) => {
    const fechaA = new Date(a.fecha_pago || a.createdAt || 0).getTime() || 0;
    const fechaB = new Date(b.fecha_pago || b.createdAt || 0).getTime() || 0;
    return fechaA - fechaB;
  });

  for (const pago of pagosOrdenados) {
    const id = String(pago.id_mensualidad || '');
    const mensualidad = mensualidadMap.get(id);
    if (!mensualidad || !esEstatusIngresoConfirmado(mensualidad.estatus)) continue;

    const componentes = obtenerComponentesMensualidad(mensualidad);
    const cobro = cobros.get(id) || { inscripciones: 0, mensualidades: 0, total: 0 };
    const monto = redondearMonto(Number(pago.monto_pagado) || 0);
    const saldoInscripcion = Math.max(0, componentes.componenteInscripcion - cobro.inscripciones);
    const inscripcion = redondearMonto(Math.min(monto, saldoInscripcion));
    cobro.inscripciones = redondearMonto(cobro.inscripciones + inscripcion);
    cobro.mensualidades = redondearMonto(cobro.mensualidades + Math.max(0, monto - inscripcion));
    cobro.total = redondearMonto(cobro.total + monto);
    cobros.set(id, cobro);
  }

  for (const mensualidad of mensualidades) {
    const id = String(mensualidad._id);
    if (cobros.has(id) || !esEstatusIngresoConfirmado(mensualidad.estatus)) continue;
    const componentes = obtenerComponentesMensualidad(mensualidad);
    const total = redondearMonto(componentes.componenteInscripcion + componentes.componenteMensualidad);
    cobros.set(id, {
      inscripciones: componentes.componenteInscripcion,
      mensualidades: componentes.componenteMensualidad,
      total: total > 0 ? total : redondearMonto(Number(mensualidad.monto_esperado) || 0)
    });
  }
  return cobros;
}

function esTipoMensualidadBecaCompleta(tipoMensualidad) {
  return String(tipoMensualidad || '').toLowerCase() === 'beca_completa';
}

function normalizarTipoMensualidadParaResumen(tipoMensualidad) {
  const key = String(tipoMensualidad || '').trim().toLowerCase();
  if (!key || key === 'monto_sede') return 'monto_sede';
  if (key === 'media_beca') return 'media_beca';
  if (key === 'monto_personalizado') return 'monto_personalizado';
  return null;
}

async function obtenerTipoMensualidadAlumnoDesdeMensualidad(mensualidad, models = {}) {
  const { Alumno: AlumnoModel } = resolveMensualidadModels(models);
  const tipoDesdePopulate = mensualidad?.id_alumno?.tipo_mensualidad;
  if (tipoDesdePopulate !== undefined) {
    return tipoDesdePopulate;
  }

  const alumnoId = mensualidad?.id_alumno?._id || mensualidad?.id_alumno;
  if (!alumnoId) return null;

  if (!AlumnoModel || typeof AlumnoModel.findById !== 'function') {
    return null;
  }

  const consultaAlumno = AlumnoModel.findById(alumnoId);
  if (!consultaAlumno) return null;

  let alumno;
  if (typeof consultaAlumno.select === 'function') {
    const consultaSeleccionada = consultaAlumno.select('tipo_mensualidad');
    alumno = typeof consultaSeleccionada?.lean === 'function'
      ? await consultaSeleccionada.lean()
      : await consultaSeleccionada;
  } else if (typeof consultaAlumno.lean === 'function') {
    alumno = await consultaAlumno.lean();
  } else {
    alumno = await Promise.resolve(consultaAlumno);
  }

  return alumno?.tipo_mensualidad || null;
}

function obtenerMontoBaseMensualidad(mensualidad) {
  if (mensualidad?.monto_base !== undefined && mensualidad?.monto_base !== null) {
    return redondearMonto(mensualidad.monto_base);
  }

  return redondearMonto(
    (Number(mensualidad?.monto_esperado) || 0) +
    (Number(mensualidad?.credito_aplicado) || 0) +
    (Number(mensualidad?.ajuste_extraordinario) || 0)
  );
}

async function obtenerAlumnoParaRecargo(mensualidad, models = {}) {
  const { Alumno: AlumnoModel } = resolveMensualidadModels(models);
  const alumnoPopulate = mensualidad?.id_alumno;
  if (alumnoPopulate && typeof alumnoPopulate === 'object' && alumnoPopulate._id) {
    return alumnoPopulate;
  }
  const alumnoId = alumnoPopulate?._id || alumnoPopulate || mensualidad?.id_alumno;
  if (!alumnoId) return null;
  if (!AlumnoModel || typeof AlumnoModel.findById !== 'function') {
    return null;
  }

  const consultaAlumno = AlumnoModel.findById(alumnoId);
  if (!consultaAlumno) return null;

  if (typeof consultaAlumno.select === 'function') {
    const consultaSeleccionada = consultaAlumno
      .select('tipo_mensualidad aplicar_recargo_mensualidad dia_limite_personalizado fecha_inicio_cobro fecha_inscripcion sede');
    return typeof consultaSeleccionada?.lean === 'function'
      ? consultaSeleccionada.lean()
      : consultaSeleccionada;
  }

  if (typeof consultaAlumno.lean === 'function') {
    return consultaAlumno.lean();
  }

  return Promise.resolve(consultaAlumno);
}

function normalizarMontoSedeRecargo(sede) {
  if (!sede) return null;

  const tieneFlagGlobal = sede.usar_recargo_global !== undefined && sede.usar_recargo_global !== null;
  const recargoSede = Number(sede.recargo_usd);
  const recargoSedeValido = Number.isFinite(recargoSede) ? redondearMonto(Math.max(0, recargoSede)) : null;

  if (tieneFlagGlobal) {
    return sede.usar_recargo_global === true ? null : recargoSedeValido;
  }

  if (recargoSedeValido !== null && recargoSedeValido > 0) {
    return recargoSedeValido;
  }

  return null;
}

async function obtenerRecargoEfectivoAlumno(alumno, models = {}, configCobroBase = null) {
  const configCobro = configCobroBase || await obtenerConfigCobro(models);
  const { Sede: SedeModel } = resolveMensualidadModels(models);

  if (!alumno) {
    return { recargoUsd: configCobro.recargo_usd, configCobro, sede: null, usaGlobal: true };
  }

  const sedePopulate = alumno?.sede;
  let sede = null;

  if (sedePopulate && typeof sedePopulate === 'object' && sedePopulate._id) {
    sede = sedePopulate;
  } else {
    const sedeId = sedePopulate?._id || sedePopulate;
    if (sedeId && SedeModel && typeof SedeModel.findById === 'function') {
      const consultaSede = SedeModel.findById(sedeId).select('recargo_usd usar_recargo_global');
      sede = typeof consultaSede?.lean === 'function'
        ? await consultaSede.lean()
        : await consultaSede;
    }
  }

  const recargoSede = normalizarMontoSedeRecargo(sede);
  if (recargoSede !== null) {
    return { recargoUsd: recargoSede, configCobro, sede, usaGlobal: false };
  }

  return { recargoUsd: configCobro.recargo_usd, configCobro, sede, usaGlobal: true };
}

function calcularSnapshotRecargo({
  montoSinRecargo,
  recargoUsd,
  aplicaRecargo
}) {
  const base = redondearMonto(Math.max(0, Number(montoSinRecargo) || 0));
  const recargo = aplicaRecargo ? redondearMonto(Math.max(0, Number(recargoUsd) || 0)) : 0;
  const total = redondearMonto(base + recargo);

  return {
    montoSinRecargoUsd: base,
    recargoAplicadoUsd: recargo,
    montoConRecargoUsd: total,
    montoEsperado: total
  };
}

async function aplicarRecargoMensualidadSegunConfig(
  mensualidad,
  {
    models = {},
    cobroConfig,
    fechaReferencia = new Date(),
    persistir = true
  } = {}
) {
  if (!mensualidad) {
    return { aplicado: false };
  }

  const configCobro = cobroConfig || await obtenerConfigCobro(models);
  const alumno = await obtenerAlumnoParaRecargo(mensualidad, models);
  const recargoEfectivo = await obtenerRecargoEfectivoAlumno(alumno, models, configCobro);
  const recargoUsdEfectivo = Number(recargoEfectivo.recargoUsd) || 0;

  if (mensualidad.es_inscripcion || mensualidad.tipo_registro_inicial === 'reingreso') {
    return {
      aplicado: false,
      configCobro,
      fechaRecargo: null
    };
  }

  const esPeriodoInscripcion = esPeriodoInscripcionAlumno(alumno, {
    mes: mensualidad?.mes,
    anio: mensualidad?.anio
  });

  if (esPeriodoInscripcion) {
    return {
      aplicado: false,
      configCobro,
      fechaRecargo: null
    };
  }

  const aplicaRecargoAlumno = alumno?.aplicar_recargo_mensualidad !== false;
  const esBecado = esTipoMensualidadBecaCompleta(alumno?.tipo_mensualidad);
  const estatusActual = String(mensualidad.estatus || '').toLowerCase();
  const recargoBloqueadoManual = mensualidad?.bloqueo_recargo_automatico === true;

  const elegibleEstatus = ['pendiente', 'insolvente', 'retrasado', 'abono'];
  const montoActual = redondearMonto(mensualidad.monto_esperado || 0);
  const montoSinRecargoActual = redondearMonto(
    mensualidad.monto_sin_recargo_usd !== undefined && mensualidad.monto_sin_recargo_usd !== null
      ? mensualidad.monto_sin_recargo_usd
      : montoActual
  );

  const fechaRecargo = obtenerFechaRecargoAlumnoPeriodo(mensualidad.mes, mensualidad.anio, configCobro, alumno);
  const correspondePorFecha = fechaReferencia >= fechaRecargo;
  const correspondeRecargo =
    aplicaRecargoAlumno &&
    !esBecado &&
    !recargoBloqueadoManual &&
    elegibleEstatus.includes(estatusActual) &&
    montoSinRecargoActual > 0 &&
    recargoUsdEfectivo > 0 &&
    correspondePorFecha;

  if (!correspondeRecargo) {
    return {
      aplicado: false,
      configCobro,
      fechaRecargo
    };
  }

  const snapshot = calcularSnapshotRecargo({
    montoSinRecargo: montoSinRecargoActual,
    recargoUsd: recargoUsdEfectivo,
    aplicaRecargo: true
  });

  if (Number(mensualidad.recargo_aplicado_usd || 0) > 0) {
    const estadoActualizado = estatusActual === 'pendiente';
    if (estadoActualizado) {
      mensualidad.estatus = 'Insolvente';
      if (persistir) {
        await mensualidad.save();
      }
    }

    return {
      aplicado: false,
      estadoActualizado,
      configCobro,
      fechaRecargo,
      snapshot
    };
  }

  mensualidad.aplica_recargo = true;
  mensualidad.monto_sin_recargo_usd = snapshot.montoSinRecargoUsd;
  mensualidad.recargo_aplicado_usd = snapshot.recargoAplicadoUsd;
  mensualidad.monto_con_recargo_usd = snapshot.montoConRecargoUsd;
  mensualidad.monto_esperado = snapshot.montoEsperado;
  mensualidad.fecha_aplicacion_recargo = new Date();
  mensualidad.estatus = estatusActual === 'pendiente' ? 'Insolvente' : mensualidad.estatus;

  if (persistir) {
    await mensualidad.save();
  }

  return {
    aplicado: true,
    configCobro,
    fechaRecargo,
    snapshot
  };
}

async function resolverMontoBaseAlumno(alumno, models = {}) {
  const { Sede: SedeModel } = resolveMensualidadModels(models);
  const tipoMensualidad = String(alumno?.tipo_mensualidad || '').toLowerCase();
  if (tipoMensualidad === 'monto_sede' || tipoMensualidad === 'media_beca' || !tipoMensualidad) {
    const sedeId = alumno.sede && alumno.sede._id ? alumno.sede._id : alumno.sede;
    const sede = await SedeModel.findById(sedeId);
    const costoSede = redondearMonto(sede && sede.costo ? sede.costo : 0);
    if (tipoMensualidad === 'media_beca') {
      return redondearMonto(costoSede / 2);
    }
    return costoSede;
  }

  if (alumno.tipo_mensualidad === 'monto_personalizado') {
    return redondearMonto(alumno.monto_personalizado_valor || 0);
  }

  return 0;
}

async function consumirSaldoAFavor(alumno, montoBase, periodo, models, session) {
  const saldoDisponible = redondearMonto(alumno?.saldo_a_favor_mensualidades || 0);
  if (saldoDisponible <= 0 || montoBase <= 0) {
    return { creditoAplicado: 0, montoEsperado: redondearMonto(montoBase) };
  }

  const { Mensualidad: MensualidadModel } = resolveMensualidadModels(models);
  const anteriorPendiente = await aplicarSession(MensualidadModel.findOne({ id_alumno: alumno._id,
    estatus: { $in: ['Pendiente', 'Retrasado', 'Insolvente', 'Abono'] }, monto_esperado: { $gt: 0 },
    $or: [{ anio: { $lt: periodo.anio } }, { anio: periodo.anio, mes: { $lt: periodo.mes } }] }), session);
  if (anteriorPendiente) return { creditoAplicado: 0, montoEsperado: redondearMonto(montoBase) };

  const creditoAplicado = redondearMonto(Math.min(saldoDisponible, montoBase));
  const trazabilidad = await obtenerTrazabilidadCredito(alumno._id, resolveMensualidadModels(models), { session, saldoActual: saldoDisponible });
  const origenes = tomarCredito(trazabilidad.disponibles, creditoAplicado);
  alumno.saldo_a_favor_mensualidades = redondearMonto(saldoDisponible - creditoAplicado);
  await alumno.save(session ? { session } : undefined);

  return {
    creditoAplicado,
    origenes,
    creditoEnRevision: redondearMonto(origenes.reduce((total, origen) => total + (origen.provisional ? origen.monto : 0), 0)),
    montoEsperado: redondearMonto(montoBase - creditoAplicado)
  };
}

async function crearMensualidadParaPeriodo(
  alumno,
  periodo,
  opciones = {}
) {
  const {
    models = {},
    cobroConfig,
    montoBaseManual,
    estatusManual,
    fechaVencimientoManual,
    crearPagoSiPagado = false,
    referenciaPago = 'primera-mensualidad',
    metadataInscripcion,
    esInscripcion = false,
    session
  } = opciones;
  const {
    Mensualidad: MensualidadModel,
    PagoDetalle: PagoDetalleModel
  } = resolveMensualidadModels(models);

  if (!session && (Number(alumno.saldo_a_favor_mensualidades) > 0 || estatusManual === 'Pagado')) {
    const resultado = await ejecutarConTransaccion(MensualidadModel, async (sesion) => {
      const vigente = await aplicarSession(resolveMensualidadModels(models).Alumno.findById(alumno._id), sesion);
      if (!vigente) throw Object.assign(new Error('Alumno no encontrado'), { status: 404 });
      const generado = await crearMensualidadParaPeriodo(vigente, periodo, { ...opciones, session: sesion });
      return { generado, saldo: vigente.saldo_a_favor_mensualidades };
    }, { obligatoria: true });
    alumno.saldo_a_favor_mensualidades = resultado.saldo;
    return resultado.generado;
  }

  const configCobro = cobroConfig || await obtenerConfigCobro(models);

  const consultaExistente = aplicarSession(MensualidadModel.findOne({
    id_alumno: alumno._id,
    mes: periodo.mes,
    anio: periodo.anio
  }), session);
  const existente = typeof consultaExistente?.populate === 'function'
    ? await consultaExistente.populate('id_alumno')
    : await Promise.resolve(consultaExistente);

  if (existente) {
    return { mensualidad: existente, creada: false, pagoRegistrado: false };
  }

  const eliminada = await aplicarSession(obtenerModeloEliminadas(models).findOne({
    id_alumno: alumno._id, mes: periodo.mes, anio: periodo.anio
  }), session);
  if (eliminada) {
    return { mensualidad: null, creada: false, pagoRegistrado: false, eliminada: true };
  }

  const fechaVencimiento = fechaVencimientoManual || obtenerFechaVencimientoPeriodo(periodo.mes, periodo.anio, configCobro?.dia_vencimiento);
  const tieneMontoManual = montoBaseManual !== undefined && montoBaseManual !== null;
  const montoBaseOriginal = tieneMontoManual
    ? redondearMonto(montoBaseManual)
    : await resolverMontoBaseAlumno(alumno, models);
  let montoBase = montoBaseOriginal;

  let monto = montoBase;
  let creditoAplicado = 0;
  let creditoOrigenes = [];
  let creditoEnRevision = 0;
  let estatus = estatusManual || obtenerEstatusPendientePorVencimiento(fechaVencimiento);

  const reglaReposo = await obtenerReglaReposoParaPeriodo(alumno._id, periodo.mes, periodo.anio, models);
  if (reglaReposo.tipo === 'EXENTO_POR_REPOSO') {
    monto = 0;
    estatus = 'Exento por reposo';
  } else if (reglaReposo.tipo === 'PRORRATEO_PARCIAL') {
    montoBase = redondearMonto(
      Number.isFinite(Number(reglaReposo.montoPersonalizado))
        ? reglaReposo.montoPersonalizado
        : montoBaseOriginal
    );
    const credito = await consumirSaldoAFavor(alumno, montoBase, periodo, models, session);
    creditoAplicado = credito.creditoAplicado;
    creditoOrigenes = credito.origenes || [];
    creditoEnRevision = credito.creditoEnRevision || 0;
    monto = credito.montoEsperado;
  } else if (esTipoMensualidadBecaCompleta(alumno.tipo_mensualidad)) {
    monto = 0;
    estatus = 'Becado';
  } else {
    const credito = await consumirSaldoAFavor(alumno, montoBase, periodo, models, session);
    creditoAplicado = credito.creditoAplicado;
    creditoOrigenes = credito.origenes || [];
    creditoEnRevision = credito.creditoEnRevision || 0;
    monto = credito.montoEsperado;
  }

  if (
    creditoAplicado > 0 &&
    estatus !== 'Exento por reposo' &&
    estatus !== 'Becado'
  ) {
    estatus = creditoEnRevision > 0 ? 'En revision' : (monto <= 0 ? 'Pagado' : 'Abono');
  }

  const recargoEfectivo = await obtenerRecargoEfectivoAlumno(alumno, models, configCobro);
  const recargoUsdEfectivo = Number(recargoEfectivo.recargoUsd) || 0;

  let aplicaRecargo = false;
  if (!esInscripcion) {
    const aplicaRecargoAlumno = alumno?.aplicar_recargo_mensualidad !== false;
    const fechaRecargo = obtenerFechaRecargoAlumnoPeriodo(periodo.mes, periodo.anio, configCobro, alumno);
    aplicaRecargo =
      aplicaRecargoAlumno &&
      !esTipoMensualidadBecaCompleta(alumno?.tipo_mensualidad) &&
      monto > 0 &&
      new Date() >= fechaRecargo;
  }
  const snapshotRecargo = calcularSnapshotRecargo({
    montoSinRecargo: monto,
    recargoUsd: recargoUsdEfectivo,
    aplicaRecargo
  });

  const datosMensualidad = {
    id_alumno: alumno._id,
    mes: periodo.mes,
    anio: periodo.anio,
    monto_base: montoBase,
    credito_aplicado: creditoAplicado,
    credito_origenes: creditoOrigenes,
    credito_en_revision: creditoEnRevision,
    pago_en_revision: estatus === 'En revision' && creditoEnRevision <= 0,
    saldo_a_favor_restante: redondearMonto(alumno.saldo_a_favor_mensualidades),
    ajuste_extraordinario: 0,
    saldo_a_favor_generado: 0,
    aplica_recargo: snapshotRecargo.recargoAplicadoUsd > 0,
    monto_sin_recargo_usd: snapshotRecargo.montoSinRecargoUsd,
    recargo_aplicado_usd: snapshotRecargo.recargoAplicadoUsd,
    monto_con_recargo_usd: snapshotRecargo.montoConRecargoUsd,
    fecha_aplicacion_recargo: snapshotRecargo.recargoAplicadoUsd > 0 ? new Date() : undefined,
    monto_esperado: snapshotRecargo.montoEsperado,
    fecha_vencimiento: fechaVencimiento,
    estatus: estatus === 'Pagado' ? 'Pendiente' : estatus,
    ...(esInscripcion ? { es_inscripcion: true } : {}),
    ...(metadataInscripcion && {
      monto_inscripcion: metadataInscripcion.montoInscripcion,
      monto_primera_mensualidad: metadataInscripcion.montoPrimeraMensualidad,
      monto_equivalente_bs: metadataInscripcion.montoEquivalenteBs,
      fecha_pago: metadataInscripcion.fechaPago,
      metodo_pago: metadataInscripcion.metodoPago,
      referencia: metadataInscripcion.referencia,
      comprobante_url: metadataInscripcion.comprobanteUrl
    })
  };
  const resultadoCreacion = session
    ? await MensualidadModel.create([datosMensualidad], { session })
    : await MensualidadModel.create(datosMensualidad);
  const mensualidad = Array.isArray(resultadoCreacion) ? resultadoCreacion[0] : resultadoCreacion;

  let pagoRegistrado = false;
  const estatusNormalizado = String(estatus || '').toLowerCase();
  if (
    crearPagoSiPagado &&
    (estatusNormalizado === 'pagado' || estatusNormalizado === 'abono') &&
    snapshotRecargo.montoEsperado > 0
  ) {
    const montoPagoInicial = estatusNormalizado === 'pagado'
      ? snapshotRecargo.montoEsperado
      : redondearMonto(metadataInscripcion?.montoPagadoUsd || 0);

    if (montoPagoInicial > 0) {
    const datosPagoInicial = {
      id_mensualidad: mensualidad._id,
      monto_pagado: montoPagoInicial,
      monto_pagado_bs: metadataInscripcion?.montoPagadoBs,
      monto_esperado_usd: snapshotRecargo.montoEsperado,
      monto_esperado_bs: metadataInscripcion?.montoEsperadoBs,
      fecha_pago: metadataInscripcion?.fechaPago || new Date(),
      metodo_pago: metadataInscripcion?.metodoPago || 'Registro inicial admin',
      referencia: metadataInscripcion?.referencia || referenciaPago,
      comprobante_url: metadataInscripcion?.comprobanteUrl,
      registrado_por: metadataInscripcion?.registradoPor
    };
    if (session) await PagoDetalleModel.create([datosPagoInicial], { session });
    else await PagoDetalleModel.create(datosPagoInicial);
    pagoRegistrado = true;
    }
  }

  if (estatus === 'Pagado') {
    mensualidad.estatus = estatus;
    await guardarMensualidadConRecibo(mensualidad, { session });
  }
  const consultaMensualidadCreada = aplicarSession(MensualidadModel.findById(mensualidad._id), session);
  const mensualidadPopulada = typeof consultaMensualidadCreada?.populate === 'function'
    ? await consultaMensualidadCreada.populate('id_alumno')
    : await Promise.resolve(consultaMensualidadCreada || mensualidad);
  return { mensualidad: mensualidadPopulada, creada: true, pagoRegistrado };
}

async function generarMensualidadesPendientesAlumno(
  alumno,
  {
    models = {},
    cobroConfig,
    periodoInicio,
    periodoFin,
    overridePeriodoActual,
    crearPagoSiPagado = false,
    referenciaPago = 'primera-mensualidad',
    esInscripcionOverride,
    session
  } = {}
) {
  const periodoActual = periodoFin || getPeriodoZonaCaracas();
  const periodoInicial = periodoInicio
    || await obtenerPeriodoInicioGeneracionAlumno(alumno, models, periodoActual);
  const periodos = listarPeriodosEntrePeriodos(periodoInicial, periodoActual);
  const resultados = [];

  for (const periodo of periodos) {
    const esPeriodoOverride =
      overridePeriodoActual &&
      periodo.mes === overridePeriodoActual.mes &&
      periodo.anio === overridePeriodoActual.anio;
    const esInscripcion = typeof esInscripcionOverride === 'boolean'
      ? esInscripcionOverride
      : esPeriodoInscripcionAlumno(alumno, periodo);

    resultados.push(
      await crearMensualidadParaPeriodo(alumno, periodo, {
        models,
        cobroConfig,
        montoBaseManual: esPeriodoOverride ? overridePeriodoActual.montoBaseManual : undefined,
        estatusManual: esPeriodoOverride ? overridePeriodoActual.estatusManual : undefined,
        fechaVencimientoManual: esPeriodoOverride ? overridePeriodoActual.fechaVencimientoManual : undefined,
        metadataInscripcion: esPeriodoOverride ? overridePeriodoActual.metadataInscripcion : undefined,
        crearPagoSiPagado: esPeriodoOverride ? crearPagoSiPagado : false,
        referenciaPago,
        esInscripcion,
        session
      })
    );
  }

  return resultados;
}

async function distribuirPagoInicialEntreMensualidades(
  resultados,
  {
    alumno,
    models = {},
    montoPagadoUsd,
    montoPagadoBs,
    metadataInscripcion,
    registradoPor,
    referenciaPago = 'primera-mensualidad'
  } = {}
) {
  const { PagoDetalle: PagoDetalleModel, Alumno: AlumnoModel } = resolveMensualidadModels(models);
  const mensualidades = resultados
    .map((resultado) => resultado?.mensualidad)
    .filter(Boolean)
    .sort((a, b) => Number(a.anio) - Number(b.anio) || Number(a.mes) - Number(b.mes));
  const totalPagadoUsd = redondearMonto(montoPagadoUsd || 0);
  const totalPagadoBs = redondearMonto(montoPagadoBs || 0);
  const tasaPago = totalPagadoUsd > 0 && totalPagadoBs > 0
    ? totalPagadoBs / totalPagadoUsd
    : 0;
  let restanteUsd = totalPagadoUsd;
  let totalAsignadoUsd = 0;
  let ultimaMensualidadConPago = null;
  let esPrimeraAsignacion = true;

  for (const mensualidad of mensualidades) {
    const montoEsperado = redondearMonto(mensualidad.monto_esperado || 0);
    const montoAsignado = redondearMonto(Math.min(restanteUsd, montoEsperado));
    if (montoAsignado <= 0) continue;

    const montoAsignadoBs = tasaPago > 0 ? redondearMonto(montoAsignado * tasaPago) : undefined;
    await PagoDetalleModel.create({
      id_mensualidad: mensualidad._id,
      monto_pagado: montoAsignado,
      monto_pagado_bs: montoAsignadoBs,
      monto_original_usd: esPrimeraAsignacion ? totalPagadoUsd : montoAsignado,
      monto_original_bs: esPrimeraAsignacion && totalPagadoBs > 0 ? totalPagadoBs : montoAsignadoBs,
      monto_aplicado_usd: montoAsignado,
      monto_aplicado_bs: montoAsignadoBs,
      monto_esperado_usd: montoEsperado,
      monto_esperado_bs: tasaPago > 0 ? redondearMonto(montoEsperado * tasaPago) : metadataInscripcion?.montoEsperadoBs,
      fecha_pago: metadataInscripcion?.fechaPago || new Date(),
      metodo_pago: metadataInscripcion?.metodoPago || 'Registro inicial admin',
      referencia: metadataInscripcion?.referencia || referenciaPago,
      comprobante_url: metadataInscripcion?.comprobanteUrl,
      registrado_por: metadataInscripcion?.registradoPor || registradoPor
    });

    await recalcularMensualidadPorPagos(mensualidad, {
      models,
      actorRol: 'admin',
      omitirRecargoAutomatico: true
    });

    restanteUsd = redondearMonto(restanteUsd - montoAsignado);
    totalAsignadoUsd = redondearMonto(totalAsignadoUsd + montoAsignado);
    ultimaMensualidadConPago = mensualidad;
    esPrimeraAsignacion = false;
  }

  const saldoAFavor = redondearMonto(Math.max(0, totalPagadoUsd - totalAsignadoUsd));
  if (saldoAFavor > 0 && alumno && AlumnoModel) {
    const saldoActual = redondearMonto(alumno.saldo_a_favor_mensualidades || 0);
    alumno.saldo_a_favor_mensualidades = redondearMonto(saldoActual + saldoAFavor);
    await alumno.save();

    if (ultimaMensualidadConPago) {
      ultimaMensualidadConPago.saldo_a_favor_generado = redondearMonto(
        (ultimaMensualidadConPago.saldo_a_favor_generado || 0) + saldoAFavor
      );
      await ultimaMensualidadConPago.save();
    }
  }

  return { saldoAFavor, totalAsignadoUsd };
}

async function recalcularMensualidadPorPagos(
  mensualidad,
  {
    models = {},
    actorRol = 'admin',
    estatusAnterior = null,
    preservarPagadoSinPagos = false,
    preservarInsolventeSinPagosCuandoMontoCero = false,
    omitirRecargoAutomatico = false
  } = {}
) {
  const {
    PagoDetalle: PagoDetalleModel,
    Alumno: AlumnoModel
  } = resolveMensualidadModels(models);

  if (!omitirRecargoAutomatico) {
    await aplicarRecargoMensualidadSegunConfig(mensualidad, {
      models,
      persistir: false
    });
  }

  const pagos = await PagoDetalleModel.find({ id_mensualidad: mensualidad._id });
  const tienePagosRegistrados = pagos.length > 0;
  const { totalPagado, montoEsperado, cubreEsperadoConTolerancia } = obtenerCoberturaMensualidad(mensualidad.monto_esperado, pagos);
  const saldoGeneradoPrevio = redondearMonto(mensualidad.saldo_a_favor_generado || 0);
  const saldoGeneradoNuevo = redondearMonto(Math.max(0, totalPagado - montoEsperado));
  const deltaSaldo = redondearMonto(saldoGeneradoNuevo - saldoGeneradoPrevio);

  if (deltaSaldo !== 0) {
    const alumnoId = mensualidad.id_alumno?._id || mensualidad.id_alumno;
    let alumnoDoc = null;
    if (AlumnoModel && typeof AlumnoModel.findById === 'function' && alumnoId) {
      const consultaAlumno = AlumnoModel.findById(alumnoId);
      if (consultaAlumno) {
        if (typeof consultaAlumno.select === 'function') {
          alumnoDoc = await consultaAlumno.select('saldo_a_favor_mensualidades');
        } else {
          alumnoDoc = await Promise.resolve(consultaAlumno);
        }
      }
    }
    if (alumnoDoc) {
      const saldoActual = redondearMonto(alumnoDoc.saldo_a_favor_mensualidades || 0);
      const saldoResultante = redondearMonto(saldoActual + deltaSaldo);

      if (saldoResultante < 0) {
        throw new Error(SALDO_A_FAVOR_CONSUMIDO_ERROR);
      }

      alumnoDoc.saldo_a_favor_mensualidades = saldoResultante;
      if (typeof alumnoDoc.save === 'function') {
        await alumnoDoc.save();
      } else if (AlumnoModel && typeof AlumnoModel.findByIdAndUpdate === 'function') {
        await AlumnoModel.findByIdAndUpdate(alumnoId, {
          $set: { saldo_a_favor_mensualidades: saldoResultante }
        });
      }
    }
  }

  mensualidad.saldo_a_favor_generado = saldoGeneradoNuevo;

  const requiereRevisionPagoCompleto = (mensualidad.pago_en_revision
    ?? (estatusAnterior === 'En revision')) || actorRol === 'usuario';
  mensualidad.pago_en_revision = totalPagado > 0 && (requiereRevisionPagoCompleto || actorRol === 'usuario');
  const estatusAnteriorNormalizado = String(estatusAnterior || '').toLowerCase();
  const fechaCortePago = await obtenerFechaCortePagoAlumnoMensualidadAsync(mensualidad, models);
  const estaVencida = fechaCortePago ? fechaCortePago <= new Date() : false;
  const debePreservarPagadoManual =
    preservarPagadoSinPagos &&
    !tienePagosRegistrados &&
    totalPagado <= 0 &&
    estatusAnteriorNormalizado === 'pagado';

  const debePreservarInsolventeSinPagos =
    preservarInsolventeSinPagosCuandoMontoCero &&
    !tienePagosRegistrados &&
    totalPagado <= 0 &&
    montoEsperado <= 0 &&
    esEstatusInsolvente(estatusAnteriorNormalizado);

  const estatusActualNormalizado = String(mensualidad.estatus || '').toLowerCase();
  const tipoMensualidadAlumno = await obtenerTipoMensualidadAlumnoDesdeMensualidad(mensualidad, models);
  const esBecado = esTipoMensualidadBecaCompleta(tipoMensualidadAlumno);

  if (debePreservarPagadoManual) {
    mensualidad.estatus = 'Pagado';
  } else if (debePreservarInsolventeSinPagos) {
    mensualidad.estatus = 'Insolvente';
  } else if (esBecado && estatusActualNormalizado !== 'exento por reposo') {
    mensualidad.estatus = 'Becado';
  } else
  if (montoEsperado <= 0) {
    mensualidad.estatus = requiereRevisionPagoCompleto && totalPagado > 0 ? 'En revision' : 'Pagado';
  } else if (totalPagado <= 0) {
    mensualidad.estatus = estaVencida ? 'Insolvente' : 'Pendiente';
  } else if (cubreEsperadoConTolerancia) {
    mensualidad.estatus = requiereRevisionPagoCompleto ? 'En revision' : 'Pagado';
  } else {
    mensualidad.estatus = 'Abono';
  }

  await actualizarRevisionCredito(mensualidad, resolveMensualidadModels(models));
  if (mensualidad.credito_en_revision > 0) mensualidad.estatus = 'En revision';
  await guardarMensualidadConRecibo(mensualidad);

  return {
    totalPagado,
    restante: cubreEsperadoConTolerancia
      ? 0
      : redondearMonto(Math.max(0, montoEsperado - totalPagado)),
    estatus: mensualidad.estatus,
    saldoAFavorGenerado: saldoGeneradoNuevo
  };
}

async function obtenerReglaReposoParaPeriodo(alumnoId, mes, anio, models = {}) {
  const { Reposo: ReposoModel } = resolveMensualidadModels(models);
  const inicioMes = new Date(Date.UTC(anio, mes - 1, 1, 0, 0, 0, 0));
  const finMes = new Date(Date.UTC(anio, mes, 0, 23, 59, 59, 999));

  const reposoIndefinido = await ReposoModel.findOne({
    id_alumno: alumnoId,
    estado: { $ne: 'Inactivo' },
    tipo: 'Indefinido',
    fecha_inicio: { $lte: finMes },
    $or: [
      { fecha_fin: null },
      { fecha_fin: { $gte: inicioMes } }
    ]
  }).sort({ fecha_inicio: -1 });

  if (reposoIndefinido) {
    return { tipo: 'EXENTO_POR_REPOSO', montoPersonalizado: null };
  }

  const reposoTotal = await ReposoModel.findOne({
    id_alumno: alumnoId,
    estado: { $ne: 'Inactivo' },
    tipo: 'Total',
    $or: [
      {
        fecha_fin: { $ne: null, $gte: inicioMes },
        fecha_inicio: { $lte: finMes }
      },
      {
        fecha_fin: null,
        fecha_inicio: { $gte: inicioMes, $lte: finMes }
      }
    ]
  }).sort({ fecha_inicio: -1 });

  if (reposoTotal) {
    return { tipo: 'EXENTO_POR_REPOSO', montoPersonalizado: null };
  }

  const repososParcialesConsulta = ReposoModel.find({
    id_alumno: alumnoId,
    estado: { $ne: 'Inactivo' },
    tipo: 'Parcial',
    modalidad_cobro_parcial: 'Prorrateado',
    fecha_inicio: { $lte: finMes },
    $or: [
      { fecha_fin: null },
      { fecha_fin: { $gte: inicioMes } }
    ]
  }).select('fecha_inicio fecha_fin monto_parcial_personalizado');

  const repososParcialesProrrateados = typeof repososParcialesConsulta?.sort === 'function'
    ? await repososParcialesConsulta.sort({ fecha_inicio: -1, createdAt: -1 })
    : (typeof repososParcialesConsulta?.lean === 'function'
      ? await repososParcialesConsulta.lean()
      : await Promise.resolve(repososParcialesConsulta));

  if (!repososParcialesProrrateados.length) {
    return { tipo: 'NORMAL', montoPersonalizado: null };
  }

  const reposoConMontoPersonalizado = repososParcialesProrrateados.find((reposo) =>
    Number.isFinite(Number(reposo?.monto_parcial_personalizado))
  );

  if (!reposoConMontoPersonalizado) {
    return { tipo: 'NORMAL', montoPersonalizado: null };
  }

  return {
    tipo: 'PRORRATEO_PARCIAL',
    montoPersonalizado: redondearMonto(reposoConMontoPersonalizado.monto_parcial_personalizado)
  };
}

async function obtenerObjetivoAjustePorSede({ id_sede, mesNumero, anioNumero, tipo = 'mensualidades' }, models = {}) {
  const {
    Alumno: AlumnoModel,
    Mensualidad: MensualidadModel
  } = resolveMensualidadModels(models);

  const filtroAlumnos = {
    sede: id_sede,
    activo: { $ne: false },
    dado_de_baja: { $ne: true }
  };

  if (tipo !== 'inscripciones') {
    filtroAlumnos.$or = [
      { tipo_mensualidad: 'monto_sede' },
      { tipo_mensualidad: 'media_beca' },
      { tipo_mensualidad: 'monto_personalizado' },
      { tipo_mensualidad: { $exists: false } }
    ];
  }

  const alumnos = await AlumnoModel.find(filtroAlumnos).select('_id nombres apellidos cedula saldo_a_favor_mensualidades');

  if (alumnos.length === 0) {
    return { alumnos: [], mensualidades: [] };
  }

  const mensualidadesBase = await MensualidadModel.find({
    id_alumno: { $in: alumnos.map((alumno) => alumno._id) },
    mes: mesNumero,
    anio: anioNumero
  });

  const mensualidades = tipo === 'inscripciones'
    ? mensualidadesBase.filter((mensualidad) => {
      const componentes = obtenerComponentesMensualidad(mensualidad);
      return Number(componentes?.componenteInscripcion || 0) > 0;
    })
    : mensualidadesBase;

  return { alumnos, mensualidades };
}

async function obtenerObjetivoRecargoPorSede({ id_sede, mesNumero, anioNumero }, models = {}) {
  const {
    Alumno: AlumnoModel,
    Mensualidad: MensualidadModel
  } = resolveMensualidadModels(models);

  const filtroAlumnos = {
    sede: id_sede,
    activo: { $ne: false },
    dado_de_baja: { $ne: true }
  };

  filtroAlumnos.$or = [
    { tipo_mensualidad: 'monto_sede' },
    { tipo_mensualidad: 'media_beca' },
    { tipo_mensualidad: 'monto_personalizado' },
    { tipo_mensualidad: { $exists: false } }
  ];

  const alumnos = await AlumnoModel.find(filtroAlumnos).select('_id nombres apellidos cedula saldo_a_favor_mensualidades');

  if (alumnos.length === 0) {
    return { alumnos: [], mensualidades: [] };
  }

  const mensualidades = await MensualidadModel.find({
    id_alumno: { $in: alumnos.map((alumno) => alumno._id) },
    mes: mesNumero,
    anio: anioNumero
  }).populate({
    path: 'id_alumno',
    select: 'nombres apellidos cedula tipo_mensualidad aplicar_recargo_mensualidad dia_limite_personalizado fecha_inscripcion'
  });

  return { alumnos, mensualidades };
}

function obtenerMotivoOmitirAjusteSede(mensualidad) {
  const estatusActual = String(mensualidad?.estatus || '').toLowerCase();
  if (estatusActual === 'exonerado') {
    return {
      code: 'NO_APLICABLE_EXONERADO',
      message: 'Mensualidad exonerada'
    };
  }

  if (estatusActual === 'exento por reposo') {
    return {
      code: 'NO_APLICABLE_REPOSO',
      message: 'Mensualidad exenta por reposo'
    };
  }

  const montoBase = obtenerMontoBaseMensualidad(mensualidad);
  if (montoBase <= 0) {
    return {
      code: 'NO_APLICABLE_MONTO_BASE_CERO',
      message: 'Monto base no ajustable'
    };
  }

  return null;
}

function obtenerMontoSinRecargoMensualidad(mensualidad) {
  const tieneRecargoPrevio = Number(mensualidad?.recargo_aplicado_usd || 0) > 0 || mensualidad?.aplica_recargo === true || !!mensualidad?.fecha_aplicacion_recargo;
  const valorExplcito = Number(mensualidad?.monto_sin_recargo_usd);
  if (tieneRecargoPrevio && Number.isFinite(valorExplcito)) {
    return redondearMonto(Math.max(0, valorExplcito));
  }

  const montoEsperado = redondearMonto(mensualidad?.monto_esperado || 0);
  const recargoActual = redondearMonto(mensualidad?.recargo_aplicado_usd || 0);
  return redondearMonto(Math.max(0, montoEsperado - recargoActual));
}

function obtenerMotivoOmitirRecargoSede(mensualidad, { configCobro = null, fechaReferencia = new Date() } = {}) {
  if (mensualidad?.tipo_registro_inicial === 'reingreso') {
    return {
      code: 'NO_APLICABLE_REINGRESO',
      message: 'Mensualidad inicial de reingreso no lleva recargo'
    };
  }

  if (mensualidad?.es_inscripcion === true) {
    return {
      code: 'NO_APLICABLE_INSCRIPCION',
      message: 'Mensualidad de inscripción no lleva recargo'
    };
  }

  const alumno = mensualidad?.id_alumno;
  if (alumno?.aplicar_recargo_mensualidad === false) {
    return {
      code: 'NO_APLICABLE_ALUMNO_DESACTIVADO',
      message: 'Alumno con recargo desactivado'
    };
  }

  if (esTipoMensualidadBecaCompleta(alumno?.tipo_mensualidad)) {
    return {
      code: 'NO_APLICABLE_BECA_COMPLETA',
      message: 'Alumno con beca completa'
    };
  }

  const estatusActual = String(mensualidad?.estatus || '').toLowerCase();
  if (!['pendiente', 'insolvente', 'abono'].includes(estatusActual)) {
    return {
      code: 'NO_APLICABLE_ESTATUS',
      message: 'Mensualidad con estatus no ajustable'
    };
  }
  if (mensualidad?.bloqueo_recargo_automatico === true) {
    return {
      code: 'NO_APLICABLE_BLOQUEO',
      message: 'Recargo bloqueado manualmente'
    };
  }

  const montoSinRecargo = obtenerMontoSinRecargoMensualidad(mensualidad);
  if (montoSinRecargo <= 0) {
    return {
      code: 'NO_APLICABLE_MONTO_BASE_CERO',
      message: 'Monto base no ajustable'
    };
  }

  if (configCobro) {
    const fechaRecargo = obtenerFechaRecargoAlumnoPeriodo(
      Number(mensualidad?.mes),
      Number(mensualidad?.anio),
      configCobro,
      alumno
    );

    if (fechaRecargo && fechaReferencia < fechaRecargo) {
      const diaLimitePersonalizado = normalizarDiaMes(alumno?.dia_limite_personalizado, null);
      const aplicaDesde = formatearFechaZonaCaracas(fechaRecargo);
      const evaluadaEn = formatearFechaZonaCaracas(fechaReferencia);
      const detalleRegla = diaLimitePersonalizado
        ? `según día límite personalizado del alumno (${diaLimitePersonalizado})`
        : 'según configuración general de cobro';

      return {
        code: 'NO_APLICABLE_FECHA_NO_CORRESPONDE',
        message: `Aún no corresponde aplicar recargo: aplica desde ${aplicaDesde} ${detalleRegla}. Fecha evaluada: ${evaluadaEn}.`
      };
    }
  }

  return null;
}

function construirDetalleActualizableRecargoSede(mensualidad, nuevoRecargo) {
  const alumnoRef = mensualidad?.id_alumno;
  const alumnoId = String(alumnoRef?._id || alumnoRef || '');
  const nombres = String(alumnoRef?.nombres || '').trim();
  const apellidos = String(alumnoRef?.apellidos || '').trim();
  const nombreCompleto = `${nombres} ${apellidos}`.trim();
  const recargoActual = redondearMonto(mensualidad?.recargo_aplicado_usd || 0);
  const recargoNuevo = redondearMonto(Math.max(0, Number(nuevoRecargo) || 0));

  return {
    mensualidad_id: String(mensualidad?._id || ''),
    alumno_id: alumnoId,
    alumno_nombre: nombreCompleto || 'Alumno sin nombre',
    alumno_cedula: String(alumnoRef?.cedula || '').trim(),
    estatus: String(mensualidad?.estatus || ''),
    recargo_anterior_usd: recargoActual,
    recargo_nuevo_usd: recargoNuevo,
    delta_recargo_usd: redondearMonto(recargoNuevo - recargoActual)
  };
}

function construirDetalleOmitidaRecargoSede(mensualidad, motivo) {
  const alumnoRef = mensualidad?.id_alumno;
  const alumnoId = String(alumnoRef?._id || alumnoRef || '');
  const nombres = String(alumnoRef?.nombres || '').trim();
  const apellidos = String(alumnoRef?.apellidos || '').trim();
  const nombreCompleto = `${nombres} ${apellidos}`.trim();

  return {
    mensualidad_id: String(mensualidad?._id || ''),
    alumno_id: alumnoId,
    alumno_nombre: nombreCompleto || 'Alumno sin nombre',
    alumno_cedula: String(alumnoRef?.cedula || '').trim(),
    estatus: String(mensualidad?.estatus || ''),
    motivo_code: String(motivo?.code || ''),
    motivo: String(motivo?.message || 'Omitida por regla de negocio')
  };
}

function generarVistaPreviaRecargoSede(mensualidades, nuevoRecargo, options = {}) {
  let actualizables = 0;
  let omitidas = 0;
  let sinCambio = 0;
  let recargoActualTotal = 0;
  let recargoNuevoTotal = 0;
  const actualizablesDetalle = [];
  const omitidasDetalle = [];

  for (const mensualidad of mensualidades) {
    const motivoOmitida = obtenerMotivoOmitirRecargoSede(mensualidad, options);
    if (motivoOmitida) {
      omitidas += 1;
      omitidasDetalle.push(construirDetalleOmitidaRecargoSede(mensualidad, motivoOmitida));
      continue;
    }

    const recargoActual = redondearMonto(mensualidad?.recargo_aplicado_usd || 0);
    const recargoNuevo = redondearMonto(Math.max(0, Number(nuevoRecargo) || 0));
    recargoActualTotal = redondearMonto(recargoActualTotal + recargoActual);
    recargoNuevoTotal = redondearMonto(recargoNuevoTotal + recargoNuevo);

    if (recargoActual === recargoNuevo) {
      sinCambio += 1;
      continue;
    }

    actualizablesDetalle.push(construirDetalleActualizableRecargoSede(mensualidad, recargoNuevo));
    actualizables += 1;
  }

  return {
    mensualidades_actualizables: actualizables,
    mensualidades_omitidas: omitidas,
    mensualidades_sin_cambio: sinCambio,
    actualizables_detalle: actualizablesDetalle,
    omitidas_detalle: omitidasDetalle,
    recargo_actual_total: recargoActualTotal,
    recargo_nuevo_total: recargoNuevoTotal,
    delta_total_recargo: redondearMonto(recargoNuevoTotal - recargoActualTotal)
  };
}

async function aplicarRecargoPorSedeCore({ id_sede, mesNumero, anioNumero, nuevoRecargo, descripcion }, models = {}, req = null) {
  const {
    Mensualidad: MensualidadModel
  } = resolveMensualidadModels(models);

  const { alumnos, mensualidades } = await obtenerObjetivoRecargoPorSede({ id_sede, mesNumero, anioNumero }, models);
  const configCobro = await obtenerConfigCobro(models);
  const opcionesElegibilidad = { configCobro, fechaReferencia: new Date() };
  const preview = generarVistaPreviaRecargoSede(mensualidades, nuevoRecargo, opcionesElegibilidad);

  let actualizadas = 0;
  let omitidasNoAplicables = 0;
  const omitidasDetalle = [];
  const recargoNormalizado = redondearMonto(Math.max(0, Number(nuevoRecargo) || 0));

  const alumnoMap = new Map(alumnos.map((alumno) => [String(alumno._id), alumno]));

  for (const mensualidad of mensualidades) {
    const motivoNoAplicable = obtenerMotivoOmitirRecargoSede(mensualidad, opcionesElegibilidad);
    if (motivoNoAplicable) {
      omitidasNoAplicables += 1;
      const alumnoRef = mensualidad?.id_alumno;
      const alumnoId = String(alumnoRef?._id || alumnoRef || '');
      const alumnoInfo = alumnoMap.get(alumnoId);
      omitidasDetalle.push({
        mensualidad_id: String(mensualidad?._id || ''),
        alumno_id: alumnoId,
        alumno_nombre: `${String(alumnoRef?.nombres || alumnoInfo?.nombres || '').trim()} ${String(alumnoRef?.apellidos || alumnoInfo?.apellidos || '').trim()}`.trim() || 'Alumno sin nombre',
        alumno_cedula: String(alumnoRef?.cedula || alumnoInfo?.cedula || ''),
        estatus: String(mensualidad?.estatus || ''),
        motivo_code: String(motivoNoAplicable?.code || ''),
        motivo: String(motivoNoAplicable?.message || 'Omitida por regla de negocio')
      });
      continue;
    }

    const snapshotAnterior = {
      monto_esperado: redondearMonto(mensualidad.monto_esperado || 0),
      estatus: String(mensualidad.estatus || ''),
      ajuste_extraordinario: redondearMonto(mensualidad.ajuste_extraordinario || 0),
      ajuste_descripcion: String(mensualidad.ajuste_descripcion || ''),
      saldo_a_favor_generado: redondearMonto(mensualidad.saldo_a_favor_generado || 0)
    };

    const recargoActual = redondearMonto(mensualidad?.recargo_aplicado_usd || 0);
    const montoSinRecargo = obtenerMontoSinRecargoMensualidad(mensualidad);

    mensualidad.aplica_recargo = recargoNormalizado > 0;
    mensualidad.monto_sin_recargo_usd = montoSinRecargo;
    mensualidad.recargo_aplicado_usd = recargoNormalizado;
    mensualidad.monto_con_recargo_usd = redondearMonto(montoSinRecargo + recargoNormalizado);
    mensualidad.monto_esperado = mensualidad.monto_con_recargo_usd;
    mensualidad.fecha_aplicacion_recargo = recargoNormalizado > 0 ? new Date() : null;
    mensualidad.ajuste_descripcion = descripcion ? String(descripcion).trim() : 'Ajuste de recargo por sede';

    try {
      registrarHistorialEdicionMensualidad(mensualidad, req || {}, {
        accion: 'ajuste_recargo_sede',
        nota: mensualidad.ajuste_descripcion,
        anterior: snapshotAnterior,
        nuevo: {
          monto_esperado: mensualidad.monto_esperado,
          estatus: String(mensualidad.estatus || ''),
          ajuste_extraordinario: redondearMonto(mensualidad.ajuste_extraordinario || 0),
          ajuste_descripcion: mensualidad.ajuste_descripcion,
          saldo_a_favor_generado: redondearMonto(mensualidad.saldo_a_favor_generado || 0)
        }
      });
    } catch {
      // No bloquea la aplicación si el historial no puede serializarse.
    }

    const resultado = await recalcularMensualidadPorPagos(mensualidad, {
      models,
      actorRol: 'admin',
      estatusAnterior: mensualidad.estatus,
      preservarPagadoSinPagos: true,
      preservarInsolventeSinPagosCuandoMontoCero: true,
      omitirRecargoAutomatico: true
    });

    if (Number(resultado?.totalPagado || 0) >= 0 || recargoActual !== recargoNormalizado) {
      actualizadas += 1;
    }
  }

  return {
    alumnos,
    mensualidades,
    preview,
    actualizadas,
    omitidasNoAplicables,
    omitidasDetalle
  };
}

function construirDetalleOmitidaAjusteSede(mensualidad, alumnoMap, motivo) {
  const alumnoRef = mensualidad?.id_alumno;
  const alumnoId = String(alumnoRef?._id || alumnoRef || '');
  const alumnoInfo = alumnoMap.get(alumnoId);
  const nombres = String(alumnoRef?.nombres || alumnoInfo?.nombres || '').trim();
  const apellidos = String(alumnoRef?.apellidos || alumnoInfo?.apellidos || '').trim();
  const nombreCompleto = `${nombres} ${apellidos}`.trim();

  return {
    mensualidad_id: String(mensualidad?._id || ''),
    alumno_id: alumnoId,
    alumno_nombre: nombreCompleto || 'Alumno sin nombre',
    alumno_cedula: String(alumnoRef?.cedula || alumnoInfo?.cedula || ''),
    estatus: String(mensualidad?.estatus || ''),
    motivo_code: String(motivo?.code || ''),
    motivo: String(motivo?.message || 'Omitida por regla de negocio')
  };
}

function esMensualidadOmitidaAjusteSede(mensualidad) {
  return Boolean(obtenerMotivoOmitirAjusteSede(mensualidad));
}

function generarVistaPreviaAjusteSede(mensualidades, nuevoMonto) {
  let actualizables = 0;
  let omitidas = 0;
  let aumentos = 0;
  let reducciones = 0;
  let sinCambio = 0;

  for (const mensualidad of mensualidades) {
    if (esMensualidadOmitidaAjusteSede(mensualidad)) {
      omitidas += 1;
      continue;
    }

    const montoBase = obtenerMontoBaseMensualidad(mensualidad);
    const montoActual = redondearMonto(
      Math.max(0, montoBase - (Number(mensualidad.ajuste_extraordinario) || 0))
    );
    if (nuevoMonto > montoActual) aumentos += 1;
    else if (nuevoMonto < montoActual) reducciones += 1;
    else sinCambio += 1;

    actualizables += 1;
  }

  return {
    mensualidades_actualizables: actualizables,
    mensualidades_omitidas: omitidas,
    mensualidades_con_aumento: aumentos,
    mensualidades_con_reduccion: reducciones,
    mensualidades_sin_cambio: sinCambio,
    mensualidades_no_compatibles: 0,
    monto_base_minimo_compatible: null
  };
}

async function generarMensualidadesMesCore(options = {}) {
  const { Alumno: AlumnoModel } = resolveMensualidadModels(options.models);
  const periodoActual = getPeriodoZonaCaracas();
  const configCobro = await obtenerConfigCobro(options.models);
  const alumnos = await AlumnoModel.find({
    activo: { $ne: false },
    dado_de_baja: { $ne: true }
  });
  let creadas = 0;

  for (const alumno of alumnos) {
    try {
      const resultados = await generarMensualidadesPendientesAlumno(alumno, {
        models: options.models,
        cobroConfig: configCobro,
        periodoFin: periodoActual
      });
      creadas += resultados.filter((resultado) => resultado.creada).length;
    } catch (err) {
      console.error('Alumno omitido en generacion de mensualidades:', {
        alumnoId: alumno?._id,
        activo: alumno?.activo,
        dado_de_baja: alumno?.dado_de_baja,
        fecha_inicio_cobro: alumno?.fecha_inicio_cobro,
        fecha_inscripcion: alumno?.fecha_inscripcion,
        message: err?.message
      });
    }
  }

  return creadas;
}

async function aplicarSaldosPendientesCore({ models = {} } = {}) {
  const modelos = resolveMensualidadModels(models);
  const alumnos = await modelos.Alumno.find({ saldo_a_favor_mensualidades: { $gt: 0 } }).select('_id');
  let aplicadas = 0;
  for (const alumno of alumnos) {
    aplicadas += await ejecutarConTransaccion(modelos.Mensualidad, session =>
      aplicarCreditoPendienteAlumno(alumno._id, modelos, {
        session,
        prepararMensualidad: item => aplicarRecargoMensualidadSegunConfig(item, { models: modelos, persistir: false })
      }), { obligatoria: true });
  }
  return aplicadas;
}

function obtenerMesSiguiente(fechaBase = new Date()) {
  const base = new Date(fechaBase);
  const siguiente = new Date(base.getFullYear(), base.getMonth() + 1, 1);
  return {
    mes: siguiente.getMonth() + 1,
    anio: siguiente.getFullYear()
  };
}

function obtenerPeriodoSiguiente(periodoBase) {
  const mesBase = Number(periodoBase?.mes);
  const anioBase = Number(periodoBase?.anio);

  if (!Number.isInteger(mesBase) || !Number.isInteger(anioBase)) {
    return obtenerMesSiguiente(new Date());
  }

  const siguiente = new Date(anioBase, mesBase, 1);
  return {
    mes: siguiente.getMonth() + 1,
    anio: siguiente.getFullYear()
  };
}

async function obtenerPeriodoAdelantoDesdeUltimaMensualidad(idAlumno, MensualidadModel = Mensualidad) {
  const estadosLiquidados = ['Pagado', 'En revision', 'Exonerado', 'Exento por reposo', 'Becado'];
  const ultimaMensualidadLiquidada = await MensualidadModel.findOne({
    id_alumno: idAlumno,
    estatus: { $in: estadosLiquidados }
  })
    .select('mes anio')
    .sort({ anio: -1, mes: -1, createdAt: -1 });

  if (!ultimaMensualidadLiquidada) {
    return obtenerMesSiguiente(new Date());
  }

  return obtenerPeriodoSiguiente(ultimaMensualidadLiquidada);
}

async function actualizarRetrasadosCore({ force = false, models = {} } = {}) {
  const {
    Mensualidad: MensualidadModel
  } = resolveMensualidadModels(models);

  const hoy = new Date();
  const candidatasInsolvencia = await MensualidadModel.find({
    estatus: { $in: ['Pendiente', 'Insolvente'] },
    monto_esperado: { $gt: 0 }
  })
    .select('_id id_alumno fecha_vencimiento mes anio estatus')
    .populate({
      path: 'id_alumno',
      select: 'dia_limite_personalizado'
    });

  const idsInsolventes = candidatasInsolvencia
    .filter((mensualidad) => {
      if (String(mensualidad?.estatus || '').toLowerCase() !== 'pendiente') return false;
      const fechaCortePago = obtenerFechaCortePagoAlumnoMensualidad(mensualidad, mensualidad?.id_alumno);
      return fechaCortePago ? fechaCortePago <= hoy : false;
    })
    .map((mensualidad) => mensualidad._id);

  const idsPendientes = candidatasInsolvencia
    .filter((mensualidad) => {
      if (String(mensualidad?.estatus || '').toLowerCase() !== 'insolvente') return false;
      const fechaCortePago = obtenerFechaCortePagoAlumnoMensualidad(mensualidad, mensualidad?.id_alumno);
      return fechaCortePago ? fechaCortePago > hoy : false;
    })
    .map((mensualidad) => mensualidad._id);

  let mensualidadesInsolventes = 0;
  if (idsInsolventes.length > 0) {
    const result = await MensualidadModel.updateMany(
      { _id: { $in: idsInsolventes } },
      { $set: { estatus: 'Insolvente' } }
    );
    mensualidadesInsolventes = result.modifiedCount || 0;
  }

  let mensualidadesRegresadasPendiente = 0;
  if (idsPendientes.length > 0) {
    const resultPendiente = await MensualidadModel.updateMany(
      { _id: { $in: idsPendientes } },
      { $set: { estatus: 'Pendiente' } }
    );
    mensualidadesRegresadasPendiente = resultPendiente.modifiedCount || 0;
  }

  const candidatasRecargo = await MensualidadModel.find({
    estatus: { $in: ['Pendiente', 'Insolvente', 'Retrasado', 'Abono'] },
    bloqueo_recargo_automatico: { $ne: true },
    monto_esperado: { $gt: 0 },
    $or: [
      { recargo_aplicado_usd: { $exists: false } },
      { recargo_aplicado_usd: { $lte: 0 } },
      { estatus: 'Pendiente', recargo_aplicado_usd: { $gt: 0 } }
    ]
  }).populate({
    path: 'id_alumno',
    select: 'tipo_mensualidad aplicar_recargo_mensualidad dia_limite_personalizado sede',
    populate: {
      path: 'sede',
      select: 'recargo_usd usar_recargo_global'
    }
  });

  let recargosAplicados = 0;
  for (const mensualidad of candidatasRecargo) {
    const resultado = await aplicarRecargoMensualidadSegunConfig(mensualidad, {
      models,
      fechaReferencia: hoy,
      persistir: true
    });
    if (resultado.aplicado || resultado.estadoActualizado) {
      recargosAplicados += 1;
    }
  }

  return mensualidadesInsolventes + mensualidadesRegresadasPendiente + recargosAplicados;
}

// Registrar la primera mensualidad manualmente
exports.registrarPrimeraMensualidad = async (req, res) => {
  try {
    const {
      Alumno: TenantAlumno,
      Mensualidad: TenantMensualidad,
      PagoDetalle: TenantPagoDetalle,
      PagoAgrupado: TenantPagoAgrupado,
      Sede: TenantSede,
      Reposo: TenantReposo,
      TenantConfig: TenantConfigModel
    } = await getTenantMensualidadModels(req);
    const {
      es_registro_alumno,
      id_alumno,
      monto_esperado,
      monto_inscripcion,
      monto_primera_mensualidad,
      monto_equivalente_bs,
      monto_esperado_bs,
      monto_pagado,
      monto_pagado_bs,
      fecha_vencimiento,
      fecha_pago,
      metodo_pago,
      referencia,
      estatus
    } = req.body;

    const esRegistroAlumno = es_registro_alumno === true || String(es_registro_alumno || '').toLowerCase() === 'true';
    const montoEsperadoBase = normalizarMontoOpcional(monto_esperado);
    const montoInscripcionNormalizado = normalizarMontoOpcional(monto_inscripcion);
    const montoPrimeraMensualidadNormalizado = normalizarMontoOpcional(monto_primera_mensualidad);
    const montoEquivalenteBsNormalizado = normalizarMontoOpcional(monto_equivalente_bs);
    const montoEsperadoBsBase = normalizarMontoOpcional(monto_esperado_bs);

    const tieneComponentesRegistro =
      montoInscripcionNormalizado !== undefined || montoPrimeraMensualidadNormalizado !== undefined;

    // Si llegan componentes de inscripción/reingreso, priorizamos su suma sobre monto_esperado
    // para evitar inconsistencias cuando el cliente envía ambos valores.
    const montoEsperado = (esRegistroAlumno || tieneComponentesRegistro)
      ? redondearMonto((montoInscripcionNormalizado || 0) + (montoPrimeraMensualidadNormalizado || 0))
      : montoEsperadoBase;

    const montoEsperadoBsNormalizado = (esRegistroAlumno || tieneComponentesRegistro)
      ? (montoEquivalenteBsNormalizado ?? montoEsperadoBsBase)
      : montoEsperadoBsBase;

    if (!id_alumno || (!monto_esperado && !tieneComponentesRegistro)) {
      return res.status(400).json({ error: 'Faltan datos requeridos' });
    }
    if (!Number.isFinite(montoEsperado) || montoEsperado <= 0) {
      return res.status(400).json({ error: 'monto_esperado invalido' });
    }
    const alumno = await TenantAlumno.findById(id_alumno);
    if (!alumno) {
      return res.status(404).json({ error: 'Alumno no encontrado' });
    }
    if (alumno.activo === false || alumno.dado_de_baja === true) {
      return res.status(400).json({ error: 'No se puede registrar mensualidades para un alumno inactivo o dado de baja' });
    }

    const comprobanteUrl = req.file
      ? `/uploads/${resolveTenantId(req)}/comprobantes/${req.file.filename}`
      : undefined;
    const montoPagadoUsd = normalizarMontoOpcional(monto_pagado);
    if (alumno.habilitar_pago_cuotas === true) {
      if (!Number.isFinite(montoPagadoUsd) || montoPagadoUsd <= 0) {
        return res.status(400).json({ error: 'monto_pagado es requerido para pagos en cuotas' });
      }
    }

    const estatusSolicitado = String(estatus || '').trim();
    const estatusPrimeraMensualidad = alumno.habilitar_pago_cuotas === true
      ? 'Pendiente'
      : (estatusSolicitado || undefined);

    const metadataInscripcion = {
      montoInscripcion: montoInscripcionNormalizado,
      montoPrimeraMensualidad: montoPrimeraMensualidadNormalizado,
      montoEquivalenteBs: montoEquivalenteBsNormalizado,
      montoEsperadoBs: montoEsperadoBsNormalizado,
      montoPagadoUsd,
      montoPagadoBs: normalizarMontoOpcional(monto_pagado_bs),
      fechaPago: normalizarFechaOpcional(fecha_pago),
      metodoPago: metodo_pago ? String(metodo_pago).trim() : undefined,
      referencia: referencia ? String(referencia).trim() : undefined,
      comprobanteUrl,
      registradoPor: construirRegistradoPorAdmin(req)
    };

    const periodoActual = getPeriodoZonaCaracas();
    const periodoInicioCobro = obtenerPeriodoInicioCobroAlumno(alumno, periodoActual);
    // Regla: la inscripcion y su pago deben registrarse en el mes de inicio de cobro.
    const periodoObjetivo = periodoInicioCobro;
    const periodoEliminado = await obtenerModeloEliminadas({ Mensualidad: TenantMensualidad }).findOne({
      id_alumno: alumno._id, mes: periodoObjetivo.mes, anio: periodoObjetivo.anio
    });
    if (periodoEliminado) {
      return res.status(409).json({ error: 'El periodo inicial fue eliminado definitivamente y no puede volver a generarse.' });
    }
    // Para no dejar huecos, generamos mensualidades hasta el periodo mas reciente entre
    // inicio de cobro y periodo actual.
    const periodoFinGeneracion = compararPeriodos(periodoInicioCobro, periodoActual) > 0
      ? periodoInicioCobro
      : periodoActual;
    const configCobro = await obtenerConfigCobro({ TenantConfig: TenantConfigModel });
    const resultados = await generarMensualidadesPendientesAlumno(alumno, {
      models: {
        Alumno: TenantAlumno,
        Mensualidad: TenantMensualidad,
        PagoDetalle: TenantPagoDetalle,
        Sede: TenantSede,
        Reposo: TenantReposo,
        TenantConfig: TenantConfigModel
      },
      cobroConfig: configCobro,
      periodoFin: periodoFinGeneracion,
      overridePeriodoActual: {
        mes: periodoObjetivo.mes,
        anio: periodoObjetivo.anio,
        montoBaseManual: montoEsperado,
        estatusManual: estatusPrimeraMensualidad,
        fechaVencimientoManual: fecha_vencimiento,
        metadataInscripcion
      },
      crearPagoSiPagado: alumno.habilitar_pago_cuotas !== true,
      referenciaPago: 'primera-mensualidad'
    });

    if (alumno.habilitar_pago_cuotas === true) {
      await distribuirPagoInicialEntreMensualidades(resultados, {
        alumno,
        models: {
          Alumno: TenantAlumno,
          Mensualidad: TenantMensualidad,
          PagoDetalle: TenantPagoDetalle,
          Sede: TenantSede,
          Reposo: TenantReposo,
          TenantConfig: TenantConfigModel
        },
        montoPagadoUsd,
        montoPagadoBs: normalizarMontoOpcional(monto_pagado_bs),
        metadataInscripcion,
        referenciaPago: 'primera-mensualidad'
      });
    }

    const creadas = resultados.filter((resultado) => resultado.creada).length;
    const mensualidadObjetivo = resultados.find(
      (resultado) =>
        resultado.mensualidad &&
        resultado.mensualidad.mes === periodoObjetivo.mes &&
        resultado.mensualidad.anio === periodoObjetivo.anio
    );

    const mensualidadRespuesta = mensualidadObjetivo?.mensualidad
      || resultados.find((resultado) => resultado?.mensualidad)?.mensualidad
      || null;

    if (!mensualidadRespuesta) {
      return res.status(500).json({
        error: 'No se pudo generar ni localizar la mensualidad objetivo para el alumno.'
      });
    }

    return res.json({
      message: `Mensualidades procesadas: ${creadas}`,
      mensualidad: mensualidadRespuesta,
      mensualidades_creadas: creadas,
      mensualidades: resultados.map((resultado) => resultado.mensualidad).filter(Boolean)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Generar mensualidades automáticamente para todos los alumnos activos
exports.generarMensualidadesMes = async (req, res) => {
  try {
    const tenantModels = await getTenantMensualidadModels(req);
    const creadas = await generarMensualidadesMesCore({ models: tenantModels });
    res.json({ message: `Mensualidades generadas: ${creadas}` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.adelantarMensualidadSiguiente = async (req, res) => {
  try {
    const {
      Alumno: TenantAlumno,
      Mensualidad: TenantMensualidad,
      Sede: TenantSede,
      Reposo: TenantReposo,
      TenantConfig: TenantConfigModel
    } = await getTenantMensualidadModels(req);
    const { id_alumno } = req.body;
    if (!id_alumno) {
      return res.status(400).json({ error: 'id_alumno es requerido' });
    }

    const alumno = await TenantAlumno.findById(id_alumno);
    if (!alumno) {
      return res.status(404).json({ error: 'Alumno no encontrado' });
    }

    if (alumno.activo === false || alumno.dado_de_baja === true) {
      return res.status(400).json({ error: 'No se puede adelantar mensualidad para un alumno inactivo o dado de baja' });
    }

    if (esTipoMensualidadBecaCompleta(alumno.tipo_mensualidad)) {
      return res.status(400).json({ error: 'No se puede adelantar mensualidad para alumnos con beca completa' });
    }

    const { mes, anio } = await obtenerPeriodoAdelantoDesdeUltimaMensualidad(id_alumno, TenantMensualidad);
    const existente = await TenantMensualidad.findOne({ id_alumno, mes, anio }).populate('id_alumno');
    if (existente) {
      return res.json({
        message: 'La mensualidad del mes siguiente ya existe',
        mensualidad: existente,
        creada: false
      });
    }

    const configCobro = await obtenerConfigCobro({ TenantConfig: TenantConfigModel });
    const { mensualidad: mensualidadPopulada } = await crearMensualidadParaPeriodo(
      alumno,
      { mes, anio },
      {
        models: {
          Alumno: TenantAlumno,
          Mensualidad: TenantMensualidad,
          Sede: TenantSede,
          Reposo: TenantReposo,
          TenantConfig: TenantConfigModel
        },
        cobroConfig: configCobro
      }
    );

    if (!mensualidadPopulada) {
      return res.status(409).json({ error: 'Este periodo fue eliminado definitivamente y no puede volver a generarse.' });
    }

    return res.status(201).json({
      message: 'Mensualidad del mes siguiente creada correctamente',
      mensualidad: mensualidadPopulada,
      creada: true
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

// Actualizar mensualidades vencidas a Insolvente y aplicar recargo cuando corresponda.
exports.actualizarRetrasados = async (req, res) => {
  try {
    const tenantModels = await getTenantMensualidadModels(req);
    const actualizadas = await actualizarRetrasadosCore({ models: tenantModels });
    if (!actualizadas) return res.json({ message: 'No hubo mensualidades pendientes por actualizar.' });
    res.json({ message: `Mensualidades ajustadas (insolvente/recargo): ${actualizadas}` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.generarMensualidadesMesCore = generarMensualidadesMesCore;
exports.actualizarRetrasadosCore = actualizarRetrasadosCore;
exports.aplicarSaldosPendientesCore = aplicarSaldosPendientesCore;
exports.obtenerFechaCortePagoAlumnoMensualidad = obtenerFechaCortePagoAlumnoMensualidad;
exports.generarMensualidadesPendientesAlumno = generarMensualidadesPendientesAlumno;
exports.aplicarRecargoMensualidadSegunConfig = aplicarRecargoMensualidadSegunConfig;

exports.previewAjusteExtraordinarioSede = async (req, res) => {
  try {
    const tenantModels = await getTenantMensualidadModels(req);
    const { id_sede, mes, anio, nuevo_monto, tipo } = req.body;

    if (!id_sede || !mes || !anio || nuevo_monto === undefined || nuevo_monto === null || nuevo_monto === '') {
      return res.status(400).json({ error: 'id_sede, mes, anio y nuevo_monto son requeridos' });
    }

    const mesNumero = Number(mes);
    const anioNumero = Number(anio);
    const nuevoMonto = redondearMonto(nuevo_monto);
    const tipoAjuste = String(tipo || 'mensualidades').toLowerCase();

    if (!Number.isInteger(mesNumero) || mesNumero < 1 || mesNumero > 12) {
      return res.status(400).json({ error: 'Mes inválido' });
    }

    if (!Number.isInteger(anioNumero) || anioNumero < 2000) {
      return res.status(400).json({ error: 'Año inválido' });
    }

    if (nuevoMonto < 0) {
      return res.status(400).json({ error: 'El nuevo monto no puede ser negativo' });
    }

    if (!['mensualidades', 'inscripciones'].includes(tipoAjuste)) {
      return res.status(400).json({ error: 'Tipo de ajuste inválido. Usa mensualidades o inscripciones.' });
    }

    const { alumnos, mensualidades } = await obtenerObjetivoAjustePorSede({ id_sede, mesNumero, anioNumero, tipo: tipoAjuste }, tenantModels);

    if (alumnos.length === 0) {
      return res.status(404).json({
        error: tipoAjuste === 'inscripciones'
          ? 'No hay alumnos activos en esta sede'
          : 'No hay alumnos activos con monto por sede en esta sede'
      });
    }

    if (mensualidades.length === 0) {
      return res.status(404).json({
        error: tipoAjuste === 'inscripciones'
          ? 'No hay inscripciones generadas para esa sede en el periodo indicado'
          : 'No hay mensualidades generadas para esa sede en el periodo indicado'
      });
    }

    const preview = generarVistaPreviaAjusteSede(mensualidades, nuevoMonto);

    return res.json({
      message: 'Vista previa generada correctamente',
      total_mensualidades_evaluadas: mensualidades.length,
      ...preview,
      nuevo_monto: nuevoMonto,
      mes: mesNumero,
      anio: anioNumero,
      tipo: tipoAjuste
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.previewRecargoExtraordinarioSede = async (req, res) => {
  try {
    const tenantModels = await getTenantMensualidadModels(req);
    const { id_sede, mes, anio, nuevo_recargo_usd } = req.body;

    if (!id_sede || !mes || !anio || nuevo_recargo_usd === undefined || nuevo_recargo_usd === null || nuevo_recargo_usd === '') {
      return res.status(400).json({ error: 'id_sede, mes, anio y nuevo_recargo_usd son requeridos' });
    }

    const mesNumero = Number(mes);
    const anioNumero = Number(anio);
    const nuevoRecargo = redondearMonto(nuevo_recargo_usd);

    if (!Number.isInteger(mesNumero) || mesNumero < 1 || mesNumero > 12) {
      return res.status(400).json({ error: 'Mes inválido' });
    }

    if (!Number.isInteger(anioNumero) || anioNumero < 2000) {
      return res.status(400).json({ error: 'Año inválido' });
    }

    if (nuevoRecargo < 0) {
      return res.status(400).json({ error: 'El nuevo recargo no puede ser negativo' });
    }

    const { alumnos, mensualidades } = await obtenerObjetivoRecargoPorSede({ id_sede, mesNumero, anioNumero }, tenantModels);
    if (alumnos.length === 0) {
      return res.status(404).json({ error: 'No hay alumnos activos con monto por sede en esta sede' });
    }

    if (mensualidades.length === 0) {
      return res.status(404).json({ error: 'No hay mensualidades generadas para esa sede en el periodo indicado' });
    }

    const configCobro = await obtenerConfigCobro(tenantModels);
    const preview = generarVistaPreviaRecargoSede(mensualidades, nuevoRecargo, {
      configCobro,
      fechaReferencia: new Date()
    });

    return res.json({
      message: 'Vista previa de recargo generada correctamente',
      total_mensualidades_evaluadas: mensualidades.length,
      ...preview,
      nuevo_recargo_usd: nuevoRecargo,
      mes: mesNumero,
      anio: anioNumero
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.aplicarRecargoExtraordinarioSede = async (req, res) => {
  try {
    const tenantModels = await getTenantMensualidadModels(req);
    const { id_sede, mes, anio, nuevo_recargo_usd, descripcion } = req.body;

    if (!id_sede || !mes || !anio || nuevo_recargo_usd === undefined || nuevo_recargo_usd === null || nuevo_recargo_usd === '') {
      return res.status(400).json({ error: 'id_sede, mes, anio y nuevo_recargo_usd son requeridos' });
    }

    const mesNumero = Number(mes);
    const anioNumero = Number(anio);
    const nuevoRecargo = redondearMonto(nuevo_recargo_usd);

    if (!Number.isInteger(mesNumero) || mesNumero < 1 || mesNumero > 12) {
      return res.status(400).json({ error: 'Mes inválido' });
    }

    if (!Number.isInteger(anioNumero) || anioNumero < 2000) {
      return res.status(400).json({ error: 'Año inválido' });
    }

    if (nuevoRecargo < 0) {
      return res.status(400).json({ error: 'El nuevo recargo no puede ser negativo' });
    }

    const resultado = await aplicarRecargoPorSedeCore(
      {
        id_sede,
        mesNumero,
        anioNumero,
        nuevoRecargo,
        descripcion
      },
      tenantModels,
      req
    );

    if (resultado.alumnos.length === 0) {
      return res.status(404).json({ error: 'No hay alumnos activos con monto por sede en esta sede' });
    }

    if (resultado.mensualidades.length === 0) {
      return res.status(404).json({ error: 'No hay mensualidades generadas para esa sede en el periodo indicado' });
    }

    return res.json({
      message: 'Recargo por sede aplicado correctamente',
      mensualidades_actualizadas: resultado.actualizadas,
      mensualidades_omitidas_no_aplicables: resultado.omitidasNoAplicables,
      mensualidades_omitidas_detalle: resultado.omitidasDetalle,
      resumen_ajuste: {
        procesadas_total: resultado.preview.mensualidades_actualizables + resultado.preview.mensualidades_omitidas + resultado.preview.mensualidades_sin_cambio,
        correctas: resultado.actualizadas,
        omitidas_total: resultado.omitidasNoAplicables,
        omitidas_no_aplicables: resultado.omitidasNoAplicables,
        omitidas_conflicto_saldo: 0,
        omitidas_detalle: resultado.omitidasDetalle,
        delta_total_recargo: resultado.preview.delta_total_recargo
      },
      nuevo_recargo_usd: nuevoRecargo,
      mes: mesNumero,
      anio: anioNumero
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.aplicarAjusteExtraordinarioSede = async (req, res) => {
  try {
    const tenantModels = await getTenantMensualidadModels(req);
    const { id_sede, mes, anio, nuevo_monto, descripcion, tipo } = req.body;

    if (!id_sede || !mes || !anio || nuevo_monto === undefined || nuevo_monto === null || nuevo_monto === '') {
      return res.status(400).json({ error: 'id_sede, mes, anio y nuevo_monto son requeridos' });
    }

    const mesNumero = Number(mes);
    const anioNumero = Number(anio);
    const nuevoMonto = redondearMonto(nuevo_monto);
    const tipoAjuste = String(tipo || 'mensualidades').toLowerCase();

    if (!Number.isInteger(mesNumero) || mesNumero < 1 || mesNumero > 12) {
      return res.status(400).json({ error: 'Mes inválido' });
    }

    if (!Number.isInteger(anioNumero) || anioNumero < 2000) {
      return res.status(400).json({ error: 'Año inválido' });
    }

    if (nuevoMonto < 0) {
      return res.status(400).json({ error: 'El nuevo monto no puede ser negativo' });
    }

    if (!String(descripcion || '').trim()) {
      return res.status(400).json({ error: 'El motivo del ajuste es requerido' });
    }

    if (!['mensualidades', 'inscripciones'].includes(tipoAjuste)) {
      return res.status(400).json({ error: 'Tipo de ajuste inválido. Usa mensualidades o inscripciones.' });
    }

    const { alumnos, mensualidades } = await obtenerObjetivoAjustePorSede({ id_sede, mesNumero, anioNumero, tipo: tipoAjuste }, tenantModels);

    if (alumnos.length === 0) {
      return res.status(404).json({
        error: tipoAjuste === 'inscripciones'
          ? 'No hay alumnos activos en esta sede'
          : 'No hay alumnos activos con monto por sede en esta sede'
      });
    }

    const alumnoMap = new Map(alumnos.map((alumno) => [String(alumno._id), alumno]));

    if (mensualidades.length === 0) {
      return res.status(404).json({
        error: tipoAjuste === 'inscripciones'
          ? 'No hay inscripciones generadas para esa sede en el periodo indicado'
          : 'No hay mensualidades generadas para esa sede en el periodo indicado'
      });
    }

    const preview = generarVistaPreviaAjusteSede(mensualidades, nuevoMonto);

    let actualizadas = 0;
    let omitidasNoAplicables = 0;
    let omitidasConflictoSaldo = 0;
    let saldoTotalGenerado = 0;
    let alumnosConSaldoAFavor = 0;
    const omitidasDetalle = [];

    for (const mensualidad of mensualidades) {
      const motivoNoAplicable = obtenerMotivoOmitirAjusteSede(mensualidad);
      if (motivoNoAplicable) {
        omitidasNoAplicables += 1;
        omitidasDetalle.push(
          construirDetalleOmitidaAjusteSede(mensualidad, alumnoMap, motivoNoAplicable)
        );
        continue;
      }

      const montoBase = obtenerMontoBaseMensualidad(mensualidad);

      mensualidad.monto_base = montoBase;
      mensualidad.ajuste_extraordinario = redondearMonto(montoBase - nuevoMonto);
      mensualidad.ajuste_descripcion = descripcion ? String(descripcion).trim() : 'Ajuste extraordinario por sede';
      mensualidad.ajuste_fecha = new Date();
      const montoAjustadoSinRecargo = redondearMonto(
        Math.max(0, montoBase - (Number(mensualidad.credito_aplicado) || 0) - mensualidad.ajuste_extraordinario)
      );
      const recargoAplicadoActual = redondearMonto(mensualidad.recargo_aplicado_usd || 0);
      mensualidad.monto_sin_recargo_usd = montoAjustadoSinRecargo;
      mensualidad.monto_con_recargo_usd = redondearMonto(montoAjustadoSinRecargo + recargoAplicadoActual);
      mensualidad.monto_esperado = mensualidad.monto_con_recargo_usd;

      let resultado;
      try {
        resultado = await recalcularMensualidadPorPagos(mensualidad, {
          models: tenantModels,
          actorRol: 'admin',
          estatusAnterior: mensualidad.estatus,
          preservarPagadoSinPagos: true,
          preservarInsolventeSinPagosCuandoMontoCero: true
        });
      } catch (errorAjuste) {
        if (esErrorSaldoAFavorConsumido(errorAjuste)) {
          omitidasConflictoSaldo += 1;
          omitidasDetalle.push(
            construirDetalleOmitidaAjusteSede(mensualidad, alumnoMap, {
              code: 'SALDO_A_FAVOR_CONSUMIDO',
              message: 'Saldo a favor consumido en meses posteriores'
            })
          );
          continue;
        }
        throw errorAjuste;
      }

      actualizadas += 1;
      saldoTotalGenerado = redondearMonto(saldoTotalGenerado + resultado.saldoAFavorGenerado);

      if (resultado.saldoAFavorGenerado > 0) {
        const alumno = alumnoMap.get(String(mensualidad.id_alumno));
        if (alumno) {
          alumnosConSaldoAFavor += 1;
          alumnoMap.delete(String(mensualidad.id_alumno));
        }
      }
    }

    const omitidasTotales = omitidasNoAplicables + omitidasConflictoSaldo;
    const fueParcial = omitidasTotales > 0;

    res.json({
      message: fueParcial
        ? 'Ajuste extraordinario aplicado parcialmente'
        : 'Ajuste extraordinario aplicado correctamente',
      mensualidades_actualizadas: actualizadas,
      mensualidades_omitidas: omitidasTotales,
      mensualidades_omitidas_no_aplicables: omitidasNoAplicables,
      mensualidades_omitidas_conflicto_saldo: omitidasConflictoSaldo,
      mensualidades_omitidas_detalle: omitidasDetalle,
      alumnos_con_saldo_a_favor: alumnosConSaldoAFavor,
      saldo_total_generado: saldoTotalGenerado,
      nuevo_monto: nuevoMonto,
      mes: mesNumero,
      anio: anioNumero,
      tipo: tipoAjuste,
      resumen_ajuste: {
        procesadas_total: mensualidades.length,
        correctas: actualizadas,
        con_aumento: preview.mensualidades_con_aumento,
        con_reduccion: preview.mensualidades_con_reduccion,
        sin_cambio: preview.mensualidades_sin_cambio,
        omitidas_total: omitidasTotales,
        omitidas_no_aplicables: omitidasNoAplicables,
        omitidas_conflicto_saldo: omitidasConflictoSaldo,
        omitidas_detalle: omitidasDetalle
      }
    });
  } catch (err) {
    if (esErrorSaldoAFavorConsumido(err)) {
      return res.status(409).json({
        error: err.message,
        code: 'SALDO_A_FAVOR_CONSUMIDO'
      });
    }

    res.status(500).json({ error: err.message });
  }
};

async function obtenerFiltroRevisionRecargo(models) {
  const mensualidadIds = await models.PagoDetalle.distinct('id_mensualidad', { solicita_revision_recargo: true });
  return {
    _id: { $in: mensualidadIds },
    recargo_aplicado_usd: { $gt: 0 },
    estatus: { $ne: 'Pagado' }
  };
}

exports.getRevisionesRecargo = async (req, res) => {
  try {
    const models = await getTenantMensualidadModels(req);
    const filtro = await obtenerFiltroRevisionRecargo(models);
    const mensualidades = await models.Mensualidad.find(filtro)
      .select('_id id_alumno mes anio recargo_aplicado_usd')
      .populate({ path: 'id_alumno', select: 'nombres apellidos sede', populate: { path: 'sede', select: 'nombre' } })
      .lean();
    res.json(mensualidades);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.getBilleteras = async (req, res) => {
  if (req.user?.rol === 'usuario') {
    return res.status(403).json({ error: 'No tienes permiso para consultar las billeteras de alumnos.' });
  }
  const sede = req.query.id_sede;
  if (sede !== undefined && (typeof sede !== 'string' || !mongoose.isValidObjectId(sede))) {
    return res.status(400).json({ error: 'Sede invalida.' });
  }

  try {
    const models = await getTenantMensualidadModels(req);
    const filtro = { saldo_a_favor_mensualidades: { $gt: 0 } };
    if (sede) filtro.sede = sede;
    const alumnos = await models.Alumno.find(filtro)
      .select('nombres apellidos cedula sede categoria activo dado_de_baja estado tipo_mensualidad dia_limite_personalizado saldo_a_favor_mensualidades')
      .populate('sede', 'nombre')
      .lean();
    const billeteras = [];
    for (const alumno of alumnos) {
      const saldoCentavos = Math.round(Number(alumno.saldo_a_favor_mensualidades) * 100);
      if (!Number.isSafeInteger(saldoCentavos) || saldoCentavos < 0) {
        throw new Error('Un alumno tiene un saldo de billetera invalido.');
      }
      if (saldoCentavos === 0) continue;
      const trazabilidad = await obtenerTrazabilidadCredito(alumno._id, models, {
        saldoActual: saldoCentavos / 100
      });
      const revisionCentavos = Math.min(saldoCentavos, trazabilidad.disponibles.reduce((total, fuente) => (
        total + (fuente.provisional ? Math.max(0, fuente.disponible) : 0)
      ), 0));
      billeteras.push({
        alumno,
        saldo_total: saldoCentavos / 100,
        saldo_disponible: (saldoCentavos - revisionCentavos) / 100,
        saldo_en_revision: revisionCentavos / 100
      });
    }
    billeteras.sort((a, b) => b.saldo_disponible - a.saldo_disponible
      || b.saldo_total - a.saldo_total
      || `${a.alumno.nombres} ${a.alumno.apellidos}`.localeCompare(`${b.alumno.nombres} ${b.alumno.apellidos}`, 'es'));
    return res.json({ billeteras });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

// Consultar mensualidades (por sede, alumno, mes, año)
exports.getMensualidades = async (req, res) => {
  try {
    const tenantModels = await getTenantMensualidadModels(req);
    const {
      Representante: TenantRepresentante,
      Alumno: TenantAlumno,
      Mensualidad: TenantMensualidad,
      PagoDetalle: TenantPagoDetalle,
      PagoAgrupado: TenantPagoAgrupado
    } = tenantModels;

    const filtro = req.query.revision_recargo === 'true' && req.user?.rol !== 'usuario'
      ? await obtenerFiltroRevisionRecargo(tenantModels)
      : {};
    let ownedAlumnoIds = null;

    if (req.user?.rol === 'usuario') {
      const representantes = await TenantRepresentante.find({ usuario: req.user.id }).select('_id');
      const representanteIds = representantes.map((r) => r._id);
      const filtroPropio = [{ usuario: req.user.id }];
      if (representanteIds.length > 0) {
        filtroPropio.push({ representante: { $in: representanteIds } });
      }

      const alumnosPropios = await TenantAlumno.find({ $or: filtroPropio }).select('_id');
      ownedAlumnoIds = alumnosPropios.map((a) => String(a._id));
      if (ownedAlumnoIds.length === 0) {
        return res.json([]);
      }
    }

    if (req.query.id_mensualidad) {
      if (!mongoose.isValidObjectId(req.query.id_mensualidad)) {
        return res.status(400).json({ error: 'id_mensualidad invalido' });
      }
      if (filtro._id) filtro.$and = [{ _id: req.query.id_mensualidad }];
      else filtro._id = req.query.id_mensualidad;
    }
    if (req.query.id_alumno) filtro.id_alumno = req.query.id_alumno;
    if (req.query.mes) filtro.mes = Number(req.query.mes);
    if (req.query.anio) filtro.anio = Number(req.query.anio);
    // Si se quiere filtrar por sede, buscar alumnos de esa sede
      if (req.query.id_sede) {
        console.log('Tipo de req.query.id_sede:', typeof req.query.id_sede, 'Valor:', req.query.id_sede);
        const mongoose = require('mongoose');
        let idSede;
        try {
          idSede = new mongoose.Types.ObjectId(req.query.id_sede);
        } catch (e) {
          console.log('Error al convertir id_sede:', e);
          return res.status(400).json({ error: 'id_sede inválido' });
        }
        const alumnos = await TenantAlumno.find({ sede: idSede });
        filtro.id_alumno = { $in: alumnos.map(a => a._id) };
      }

    if (ownedAlumnoIds) {
      if (!filtro.id_alumno) {
        filtro.id_alumno = { $in: ownedAlumnoIds };
      } else if (typeof filtro.id_alumno === 'string') {
        if (!ownedAlumnoIds.includes(String(filtro.id_alumno))) {
          return res.json([]);
        }
      } else if (filtro.id_alumno.$in) {
        const permitidos = filtro.id_alumno.$in
          .map((id) => String(id))
          .filter((id) => ownedAlumnoIds.includes(id));

        if (permitidos.length === 0) {
          return res.json([]);
        }
        filtro.id_alumno = { $in: permitidos };
      }
    }

    const mensualidades = await TenantMensualidad.find(filtro).populate({
      path: 'id_alumno',
      populate: [
        { path: 'representante', select: 'nombres apellidos' },
        { path: 'sede', select: 'nombre recargo_usd usar_recargo_global' }
      ]
    });

    const candidatasRecargo = mensualidades.filter((mensualidad) => (
      ['pendiente', 'insolvente', 'retrasado', 'abono'].includes(String(mensualidad.estatus || '').toLowerCase()) &&
      mensualidad.bloqueo_recargo_automatico !== true &&
      Number(mensualidad.monto_esperado || 0) > 0 &&
      (
        Number(mensualidad.recargo_aplicado_usd || 0) <= 0 ||
        String(mensualidad.estatus || '').toLowerCase() === 'pendiente'
      )
    ));

    if (candidatasRecargo.length > 0) {
      const cobroConfig = await obtenerConfigCobro(tenantModels);
      const fechaReferencia = new Date();
      for (const mensualidad of candidatasRecargo) {
        await aplicarRecargoMensualidadSegunConfig(mensualidad, {
          models: tenantModels,
          cobroConfig,
          fechaReferencia,
          persistir: true
        });
      }
    }

    const mensualidadIds = mensualidades.map((m) => m._id);
    const pagosPorMensualidad = mensualidadIds.length > 0
      ? await TenantPagoDetalle.aggregate([
          { $match: { id_mensualidad: { $in: mensualidadIds } } },
          {
            $group: {
              _id: '$id_mensualidad',
              total_pagado: { $sum: { $ifNull: ['$monto_pagado', 0] } },
              fecha_ultimo_pago: { $max: '$fecha_pago' }
            }
          }
        ])
      : [];

    const totalPagadoMap = new Map(
      pagosPorMensualidad.map((item) => [String(item._id), redondearMonto(item.total_pagado)])
    );
    const fechaUltimoPagoMap = new Map(
      pagosPorMensualidad.map((item) => [String(item._id), item.fecha_ultimo_pago])
    );

    const detallesAgrupados = mensualidadIds.length > 0
      ? await TenantPagoDetalle.find({
          id_mensualidad: { $in: mensualidadIds },
          id_pago_agrupado: { $ne: null }
        }).select('id_mensualidad id_pago_agrupado')
      : [];
    const pagoAgrupadoIds = [...new Set(detallesAgrupados.map((detalle) => String(detalle.id_pago_agrupado)).filter(Boolean))];
    const pagosAgrupados = pagoAgrupadoIds.length > 0
      ? await TenantPagoAgrupado.find({ _id: { $in: pagoAgrupadoIds } })
        .select('_id codigo monto_total cantidad_atletas estado')
      : [];
    const pagoAgrupadoMap = new Map(pagosAgrupados.map((pago) => [String(pago._id), pago]));
    const pagoAgrupadoPorMensualidad = new Map();

    for (const detalle of detallesAgrupados) {
      const pago = pagoAgrupadoMap.get(String(detalle.id_pago_agrupado));
      if (!pago) continue;
      pagoAgrupadoPorMensualidad.set(String(detalle.id_mensualidad), {
        id: String(pago._id),
        codigo: pago.codigo,
        monto_total: Number(pago.monto_total) || 0,
        cantidad_atletas: Number(pago.cantidad_atletas) || 0,
        estado: pago.estado
      });
    }

    // Compatibilidad: data histórica con "Retrasado" se expone como "Insolvente".
    const mensualidadesCompat = mensualidades.map((m) => {
      const raw = m.toObject ? m.toObject() : m;
      const totalPagado = totalPagadoMap.get(String(raw._id)) || 0;
      const saldoPendiente = redondearMonto(Math.max(0, (Number(raw.monto_esperado) || 0) - totalPagado));
      const componentes = obtenerComponentesMensualidad(raw);

      raw.total_pagado = totalPagado;
      raw.fecha_ultimo_pago = String(raw.estatus || '').toLowerCase() === 'pagado'
        ? (fechaUltimoPagoMap.get(String(raw._id)) || raw.fecha_pago || null)
        : null;
      raw.saldo_pendiente = saldoPendiente;
      raw.monto_total = redondearMonto(raw.monto_esperado || 0);
      raw.monto_mensualidad_visual = componentes.componenteMensualidad;
      raw.monto_inscripcion_visual = componentes.componenteInscripcion;
      raw.es_pago_mixto = componentes.esMixto;
      raw.pago_agrupado = pagoAgrupadoPorMensualidad.get(String(raw._id)) || null;

      if (esEstatusInsolvente(raw.estatus)) {
        raw.estatus = 'Insolvente';
      }
      return raw;
    });

    await completarTrazabilidadCreditoMensualidades(mensualidadesCompat, tenantModels);
    const alumnosConSaldo = new Map(mensualidades.map((item) => [String(item.id_alumno?._id), item.id_alumno])
      .filter(([, alumno]) => Number(alumno?.saldo_a_favor_mensualidades) > 0));
    const cotizaciones = new Map();
    for (const [id] of alumnosConSaldo) {
      cotizaciones.set(id, await cotizarCreditosAlumno(id, tenantModels, {
        prepararMensualidad: (mensualidad) => aplicarRecargoMensualidadSegunConfig(mensualidad, { models: tenantModels, persistir: false })
      }));
    }
    const base = proyectarCreditoMensualidades(mensualidadesCompat, new Map());
    res.json(base.map((mensualidad) => {
      const cotizacion = cotizaciones.get(String(mensualidad.id_alumno?._id));
      const proyeccion = cotizacion?.proyecciones.get(String(mensualidad._id));
      return proyeccion ? { ...mensualidad, saldo_pendiente: proyeccion.saldo_pendiente,
        saldo_pendiente_antes_credito: proyeccion.saldo_pendiente_antes_credito,
        credito_a_aplicar: proyeccion.credito_a_aplicar, credito_disponible: proyeccion.credito_disponible,
        saldo_a_favor_disponible: cotizacion.saldo } : { ...mensualidad,
        saldo_a_favor_disponible: cotizacion?.saldo ?? Number(mensualidad.id_alumno?.saldo_a_favor_mensualidades || 0) };
    }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.getInscripciones = async (req, res) => {
  try {
    const tenantModels = await getTenantMensualidadModels(req);
    const {
      Representante: TenantRepresentante,
      Alumno: TenantAlumno,
      Mensualidad: TenantMensualidad,
      PagoDetalle: TenantPagoDetalle
    } = tenantModels;

    const filtro = {};
    let ownedAlumnoIds = null;

    if (req.user?.rol === 'usuario') {
      const representantes = await TenantRepresentante.find({ usuario: req.user.id }).select('_id');
      const representanteIds = representantes.map((r) => r._id);
      const filtroPropio = [{ usuario: req.user.id }];
      if (representanteIds.length > 0) {
        filtroPropio.push({ representante: { $in: representanteIds } });
      }

      const alumnosPropios = await TenantAlumno.find({ $or: filtroPropio }).select('_id');
      ownedAlumnoIds = alumnosPropios.map((a) => String(a._id));
      if (ownedAlumnoIds.length === 0) {
        return res.json([]);
      }
    }

    if (req.query.id_alumno) filtro.id_alumno = req.query.id_alumno;
    if (req.query.mes) filtro.mes = Number(req.query.mes);
    if (req.query.anio) filtro.anio = Number(req.query.anio);
    if (req.query.id_sede) {
      let idSede;
      try {
        idSede = new mongoose.Types.ObjectId(req.query.id_sede);
      } catch (_) {
        return res.status(400).json({ error: 'id_sede inválido' });
      }
      const alumnos = await TenantAlumno.find({ sede: idSede });
      filtro.id_alumno = { $in: alumnos.map((a) => a._id) };
    }

    if (ownedAlumnoIds) {
      if (!filtro.id_alumno) {
        filtro.id_alumno = { $in: ownedAlumnoIds };
      } else if (typeof filtro.id_alumno === 'string') {
        if (!ownedAlumnoIds.includes(String(filtro.id_alumno))) {
          return res.json([]);
        }
      } else if (filtro.id_alumno.$in) {
        const permitidos = filtro.id_alumno.$in
          .map((id) => String(id))
          .filter((id) => ownedAlumnoIds.includes(id));

        if (permitidos.length === 0) {
          return res.json([]);
        }
        filtro.id_alumno = { $in: permitidos };
      }
    }

    const mensualidades = await TenantMensualidad.find(filtro).populate({
      path: 'id_alumno',
      populate: [
        { path: 'representante', select: 'nombres apellidos' },
        { path: 'sede', select: 'nombre' }
      ]
    });

    const mensualidadIds = mensualidades.map((m) => m._id);
    const pagosPorMensualidad = mensualidadIds.length > 0
      ? await TenantPagoDetalle.aggregate([
          { $match: { id_mensualidad: { $in: mensualidadIds } } },
          {
            $group: {
              _id: '$id_mensualidad',
              total_pagado: { $sum: { $ifNull: ['$monto_pagado', 0] } }
            }
          }
        ])
      : [];

    const totalPagadoMap = new Map(
      pagosPorMensualidad.map((item) => [String(item._id), redondearMonto(item.total_pagado)])
    );

    const inscripciones = mensualidades
      .map((m) => {
        const raw = m.toObject ? m.toObject() : m;
        const totalPagado = totalPagadoMap.get(String(raw._id)) || 0;
        const componentes = obtenerComponentesMensualidad(raw);
        const reparto = distribuirPagoPorConcepto(totalPagado, componentes);

        raw.total_pagado = totalPagado;
        raw.total_pagado_inscripcion = reparto.pagadoInscripcion;
        raw.total_pagado_mensualidad = reparto.pagadoMensualidad;
        raw.monto_mensualidad_visual = componentes.componenteMensualidad;
        raw.monto_inscripcion_visual = componentes.componenteInscripcion;
        raw.es_pago_mixto = componentes.esMixto;
        raw.monto_total = redondearMonto(raw.monto_esperado || 0);
        raw.saldo_pendiente = redondearMonto(Math.max(0, (Number(raw.monto_esperado) || 0) - totalPagado));

        if (esEstatusInsolvente(raw.estatus)) {
          raw.estatus = 'Insolvente';
        }

        return raw;
      })
      .filter((m) => Number(m.monto_inscripcion_visual || 0) > 0);

    await completarTrazabilidadCreditoMensualidades(inscripciones, tenantModels);
    return res.json(inscripciones);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

// Confirmar mensualidad en revisión
exports.confirmarMensualidad = async (req, res) => {
  let models;
  try {
    models = await getTenantMensualidadModels(req);
    models.UniformePedido = getTenantModel(models.connection, 'UniformePedido');
    const mensualidad = await ejecutarConTransaccion(models.Mensualidad, async (session) => {
      await serializarConfirmacion(models.connection, session);
      const actual = await aplicarSession(models.Mensualidad.findById(req.params.id), session);
      if (!actual) throw Object.assign(new Error('Mensualidad no encontrada'), { status: 404 });
      const pagos = await aplicarSession(models.PagoDetalle.find({ id_mensualidad: actual._id })
        .select('_id id_mensualidad id_pago_agrupado metodo_pago referencia fecha_pago monto_pagado monto_pagado_bs createdAt'), session).lean();
      const grupos = await aplicarSession(models.PagoAgrupado.find({
        _id: { $in: pagos.map((pago) => pago.id_pago_agrupado).filter(Boolean) }
      }).select('_id metodo_pago referencia fecha_pago estado'), session).lean();
      await verificarConfirmacionManual(models, [...pagos.filter((pago) => !pago.id_pago_agrupado), ...grupos], session);
      if (pagos.some((pago) => pago.id_pago_agrupado)
        && grupos.some((grupo) => grupo.estado === 'En revision')) {
        throw Object.assign(new Error('Confirma primero el pago agrupado desde su detalle.'), { status: 409 });
      }
      await actualizarRevisionCredito(actual, models, { session });
      if (actual.credito_en_revision > 0) {
        throw Object.assign(new Error('El credito aplicado depende de un pago que sigue en revision. Confirma primero el pago de origen.'), { status: 409 });
      }
      actual.pago_en_revision = false;
      const { totalPagado, cubreEsperadoConTolerancia } = obtenerCoberturaMensualidad(actual.monto_esperado, pagos);
      actual.estatus = Number(actual.monto_esperado) <= 0 || cubreEsperadoConTolerancia
        ? 'Pagado' : (totalPagado > 0 ? 'Abono' : 'Pendiente');
      await aplicarSession(models.PagoDetalle.updateMany({
        _id: { $in: pagos.filter((pago) => !pago.id_pago_agrupado).map((pago) => pago._id) }
      }, { $set: { verificacion_manual: { actor: String(req.user.id), fecha: new Date() } },
        $unset: { verificacion_pendiente: 1 } }), session);
      await guardarMensualidadConRecibo(actual, { session });
      await sincronizarCreditoAlumno(actual.id_alumno?._id || actual.id_alumno, models, {
        session, aplicarDisponible: true, actor: req.user,
        prepararMensualidad: item => aplicarRecargoMensualidadSegunConfig(item, { models, persistir: false })
      });
      return actual;
    }, { obligatoria: true });
    res.json({ message: 'Mensualidad confirmada', mensualidad });
  } catch (err) {
    if (err.conflictos) {
      try {
        const conflictos = await respuestaConflictoManual(req, models, err.conflictos, err.movimientos);
        return res.status(err.status).json({ error: err.message, conflictos });
      } catch (detalleError) {
        console.error('Error al consultar el detalle del conflicto de confirmacion:', detalleError);
        return res.status(500).json({ error: 'No se pudo consultar el detalle del conflicto. No se confirmó el pago.' });
      }
    }
    return res.status(err.status || 500).json({ error: err.message });
  }
};

// Editar una mensualidad individual sin afectar periodos anteriores o posteriores.
exports.editarMensualidadIndividual = async (req, res) => {
  try {
    const tenantModels = await getTenantMensualidadModels(req);
    const {
      Mensualidad: TenantMensualidad,
      Alumno: TenantAlumno,
      PagoDetalle: TenantPagoDetalle
    } = tenantModels;

    const mensualidad = await TenantMensualidad.findById(req.params.id);
    if (!mensualidad) {
      return res.status(404).json({ error: 'Mensualidad no encontrada' });
    }

    const editaMontoSinRecargo = req.body?.monto_sin_recargo_usd !== undefined;
    if (editaMontoSinRecargo && req.body?.monto_esperado !== undefined) {
      return res.status(400).json({ error: 'Envia solo monto_sin_recargo_usd o monto_esperado, no ambos' });
    }
    const montoEsperadoInput = editaMontoSinRecargo ? req.body.monto_sin_recargo_usd : req.body?.monto_esperado;
    const estatusInput = req.body?.estatus;
    const notaEdicion = normalizarNotaEdicion(req.body?.nota);
    const bloquearRecargoAutomatico = req.body?.bloquear_recargo_automatico === true;
    if (editaMontoSinRecargo && bloquearRecargoAutomatico) {
      return res.status(400).json({ error: 'La edicion del monto base no permite retirar o bloquear el recargo' });
    }

    const montoEsperadoNormalizado = normalizarMontoOpcional(montoEsperadoInput);
    const estatusNormalizado = typeof estatusInput === 'string' ? estatusInput.trim().toLowerCase() : '';
    const snapshotAnterior = construirSnapshotEdicionMensualidad(mensualidad);

    if (
      montoEsperadoInput !== undefined &&
      montoEsperadoInput !== null &&
      montoEsperadoInput !== '' &&
      montoEsperadoNormalizado === undefined
    ) {
      return res.status(400).json({ error: `${editaMontoSinRecargo ? 'monto_sin_recargo_usd' : 'monto_esperado'} inválido` });
    }

    if (
      montoEsperadoNormalizado === undefined &&
      !estatusNormalizado
    ) {
      return res.status(400).json({ error: 'Debes enviar monto_esperado o estatus para editar' });
    }

    if (!notaEdicion) {
      return res.status(400).json({ error: 'Debes indicar una nota con el motivo del cambio' });
    }

    if (montoEsperadoNormalizado !== undefined) {
      const consultaPagos = TenantPagoDetalle.find({ id_mensualidad: mensualidad._id });
      const pagos = await (typeof consultaPagos?.select === 'function' ? consultaPagos.select('id_pago_agrupado') : consultaPagos);
      if (pagos.some((pago) => pago.id_pago_agrupado)) {
        return res.status(409).json({ error: 'El monto de una mensualidad con pago agrupado debe modificarse desde la operacion agrupada segura.' });
      }
    }

    if (montoEsperadoNormalizado !== undefined) {
      if (montoEsperadoNormalizado < 0) {
        return res.status(400).json({ error: 'El monto_esperado no puede ser negativo' });
      }

      const recargoAnterior = {
        recargo_aplicado_usd: mensualidad.recargo_aplicado_usd,
        aplica_recargo: mensualidad.aplica_recargo,
        fecha_aplicacion_recargo: mensualidad.fecha_aplicacion_recargo
      };
      aplicarMontoEsperadoManual(mensualidad, montoEsperadoNormalizado, req, notaEdicion, bloquearRecargoAutomatico);
      if (editaMontoSinRecargo) {
        Object.assign(mensualidad, recargoAnterior);
        mensualidad.monto_esperado = redondearMonto(montoEsperadoNormalizado + (Number(recargoAnterior.recargo_aplicado_usd) || 0));
        mensualidad.monto_con_recargo_usd = mensualidad.monto_esperado;
      }
    }

    if (estatusNormalizado === 'exonerado') {
      const pagos = await TenantPagoDetalle.find({ id_mensualidad: mensualidad._id }).select('monto_pagado');
      const totalPagado = redondearMonto(
        pagos.reduce((acc, pago) => acc + (Number(pago.monto_pagado) || 0), 0)
      );
      const saldoGeneradoPrevio = redondearMonto(mensualidad.saldo_a_favor_generado || 0);
      const saldoGeneradoNuevo = redondearMonto(Math.max(0, totalPagado));
      const deltaSaldo = redondearMonto(saldoGeneradoNuevo - saldoGeneradoPrevio);

      if (deltaSaldo !== 0) {
        const alumnoId = mensualidad.id_alumno?._id || mensualidad.id_alumno;
        const alumnoDoc = await TenantAlumno.findById(alumnoId).select('saldo_a_favor_mensualidades');
        if (alumnoDoc) {
          const saldoActual = redondearMonto(alumnoDoc.saldo_a_favor_mensualidades || 0);
          const saldoResultante = redondearMonto(saldoActual + deltaSaldo);
          if (saldoResultante < 0) {
            return res.status(400).json({
              error: 'No se puede exonerar porque el saldo a favor previo de esta mensualidad ya fue consumido.'
            });
          }
          await TenantAlumno.findByIdAndUpdate(alumnoId, {
            $set: { saldo_a_favor_mensualidades: saldoResultante }
          });
        }
      }

      const montoBaseActual = obtenerMontoBaseMensualidad(mensualidad);
      const creditoAplicado = redondearMonto(mensualidad.credito_aplicado || 0);

      mensualidad.monto_base = montoBaseActual;
      mensualidad.ajuste_extraordinario = redondearMonto(montoBaseActual - creditoAplicado);
      mensualidad.monto_esperado = 0;
      mensualidad.monto_sin_recargo_usd = 0;
      mensualidad.recargo_aplicado_usd = 0;
      mensualidad.monto_con_recargo_usd = 0;
      mensualidad.aplica_recargo = false;
      mensualidad.saldo_a_favor_generado = saldoGeneradoNuevo;
      mensualidad.fecha_aplicacion_recargo = null;
      mensualidad.estatus = 'Exonerado';
      mensualidad.ajuste_descripcion = 'Exoneracion manual individual de mensualidad';
      mensualidad.ajuste_fecha = new Date();
      registrarHistorialEdicionMensualidad(mensualidad, req, {
        accion: 'exoneracion_manual',
        nota: notaEdicion,
        anterior: snapshotAnterior,
        nuevo: construirSnapshotEdicionMensualidad(mensualidad)
      });
      await mensualidad.save();

      return res.json({
        message: 'Mensualidad exonerada correctamente',
        saldo_a_favor_generado: saldoGeneradoNuevo,
        mensualidad
      });
    }

    if (estatusNormalizado && estatusNormalizado !== 'exonerado') {
      return res.status(400).json({ error: 'El único cambio manual de estatus permitido es a Exonerado' });
    }

    const resultado = await recalcularMensualidadPorPagos(mensualidad, {
      models: tenantModels,
      actorRol: req.user?.rol || 'admin',
      estatusAnterior: mensualidad.estatus,
      preservarPagadoSinPagos: true,
      preservarInsolventeSinPagosCuandoMontoCero: true,
      omitirRecargoAutomatico: montoEsperadoNormalizado !== undefined
    });

    registrarHistorialEdicionMensualidad(mensualidad, req, {
      accion: bloquearRecargoAutomatico ? 'retiro_manual_recargo' : 'edicion_manual',
      nota: notaEdicion,
      anterior: snapshotAnterior,
      nuevo: construirSnapshotEdicionMensualidad(mensualidad)
    });
    await mensualidad.save();

    return res.json({
      message: 'Mensualidad actualizada correctamente',
      mensualidad,
      resumen: resultado
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.eliminarMensualidad = async (req, res) => {
  try {
    const motivo = typeof req.body?.motivo === 'string' ? req.body.motivo.trim() : '';
    if (!motivo || motivo.length > 1000) {
      return res.status(400).json({ error: 'Escribe un motivo de eliminacion de hasta 1000 caracteres.' });
    }
    const models = await getTenantMensualidadModels(req);
    const Archivo = obtenerModeloEliminadas(models);
    await Archivo.init();
    const registro = await ejecutarConTransaccion(models.Mensualidad, async (session) => {
      const mensualidad = await aplicarSession(models.Mensualidad.findById(req.params.id), session);
      if (!mensualidad) throw Object.assign(new Error('Mensualidad no encontrada'), { status: 404 });
      const pagos = await aplicarSession(models.PagoDetalle.find({ id_mensualidad: mensualidad._id }), session);
      if (pagos.length || Number(mensualidad.credito_aplicado) > 0
        || Number(mensualidad.saldo_a_favor_generado) > 0 || mensualidad.credito_origenes?.length) {
        throw Object.assign(new Error('La mensualidad tiene pagos o creditos vinculados. Debes resolverlos antes de eliminarla.'), { status: 409 });
      }
      const alumno = await aplicarSession(models.Alumno.findById(mensualidad.id_alumno), session);
      if (!alumno) throw Object.assign(new Error('Alumno no encontrado'), { status: 404 });
      const [archivo] = await Archivo.create([{
        id_alumno: mensualidad.id_alumno,
        mes: mensualidad.mes,
        anio: mensualidad.anio,
        motivo,
        actor_id: req.user.id,
        actor_nombre: req.user.nombre || req.user.email || '',
        actor_rol: req.user.rol || '',
        alumno_nombre: `${alumno.nombres || ''} ${alumno.apellidos || ''}`.trim(),
        sede: alumno.sede,
        mensualidad_original: mensualidad.toObject()
      }], { session });
      await mensualidad.deleteOne({ session });
      return archivo;
    }, { obligatoria: true });

    res.json({ message: 'Mensualidad eliminada definitivamente. Se conservo el registro de auditoria.', registro });
  } catch (err) {
    res.status(err.status || (err.code === 11000 ? 409 : 500)).json({ error: err.message });
  }
};

exports.getMensualidadesEliminadas = async (req, res) => {
  try {
    const models = await getTenantMensualidadModels(req);
    const filtro = {};
    if (req.query.mes !== undefined && req.query.mes !== '') {
      const mes = Number(req.query.mes);
      if (!Number.isInteger(mes) || mes < 1 || mes > 12) {
        return res.status(400).json({ error: 'mes invalido' });
      }
      filtro.mes = mes;
    }
    if (req.query.anio !== undefined && req.query.anio !== '') {
      const anio = Number(req.query.anio);
      if (!Number.isInteger(anio) || anio < 2000 || anio > 9999) {
        return res.status(400).json({ error: 'anio invalido' });
      }
      filtro.anio = anio;
    }
    for (const campo of ['id_alumno', 'sede']) {
      if (req.query[campo]) {
        if (!mongoose.isValidObjectId(req.query[campo])) return res.status(400).json({ error: `${campo} invalido` });
        filtro[campo] = req.query[campo];
      }
    }
    const pagina = Math.max(1, Number.parseInt(req.query.pagina, 10) || 1);
    const Archivo = obtenerModeloEliminadas(models);
    const [registros, total] = await Promise.all([
      Archivo.find(filtro).sort({ createdAt: -1, _id: -1 }).skip((pagina - 1) * 25).limit(25).lean(),
      Archivo.countDocuments(filtro)
    ]);
    res.json({ registros, total, pagina });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Resumen de mensualidades por sede (mes en curso por defecto)
exports.getResumenMensualidadesPorSede = async (req, res) => {
  try {
    const { Mensualidad: TenantMensualidad } = await getTenantMensualidadModels(req);
    const hoy = new Date();
    const mes = req.query.mes ? Number(req.query.mes) : hoy.getMonth() + 1;
    const anio = req.query.anio ? Number(req.query.anio) : hoy.getFullYear();

    const pipeline = [
      buildPeriodoMatchStage(mes, anio),
      {
        $lookup: {
          from: 'alumnos',
          localField: 'id_alumno',
          foreignField: '_id',
          as: 'alumno'
        }
      },
      { $unwind: '$alumno' },
      {
        $lookup: {
          from: 'sedes',
          localField: 'alumno.sede',
          foreignField: '_id',
          as: 'sede'
        }
      },
      { $unwind: { path: '$sede', preserveNullAndEmptyArrays: true } },
      {
        $group: {
          _id: {
            sedeId: '$sede._id',
            sedeNombre: '$sede.nombre',
            estatus: '$estatus'
          },
          count: { $sum: 1 }
        }
      },
      {
        $group: {
          _id: { sedeId: '$_id.sedeId', sedeNombre: '$_id.sedeNombre' },
          estatuses: { $push: { estatus: '$_id.estatus', count: '$count' } },
          total: { $sum: '$count' }
        }
      },
      {
        $project: {
          _id: 0,
          sedeId: '$_id.sedeId',
          sedeNombre: '$_id.sedeNombre',
          estatuses: 1,
          total: 1
        }
      }
    ];

    const data = await TenantMensualidad.aggregate(pipeline);
    const estados = ['pagado', 'pendiente', 'insolvente', 'retrasado', 'en revision', 'exonerado', 'abono', 'exento por reposo', 'becado'];
    const resultado = data.map(item => {
      const conteos = {};
      estados.forEach(e => { conteos[e] = 0; });
      item.estatuses.forEach(e => {
        const key = normalizarEstatusKey(e.estatus);
        if (conteos[key] !== undefined) conteos[key] = e.count;
      });

      // Compatibilidad: sumar data histórica "retrasado" al bucket "insolvente".
      conteos.insolvente = (conteos.insolvente || 0) + (conteos.retrasado || 0);

      return {
        sedeId: item.sedeId,
        sedeNombre: item.sedeNombre || 'Sin sede',
        total: item.total,
        ...conteos
      };
    });

    res.json({ mes, anio, sedes: resultado });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Dolares pagados por sede para el mes/anio seleccionado
exports.getDolaresPagadosPorSede = async (req, res) => {
  try {
    const {
      PagoDetalle: TenantPagoDetalle,
      Mensualidad: TenantMensualidad,
      Alumno: TenantAlumno,
      Sede: TenantSede
    } = await getTenantMensualidadModels(req);
    const hoy = new Date();
    const mes = req.query.mes ? Number(req.query.mes) : hoy.getMonth() + 1;
    const anio = req.query.anio ? Number(req.query.anio) : hoy.getFullYear();
    const tipo = String(req.query.tipo || 'mensualidades').trim().toLowerCase();
    const criterio = String(req.query.criterio || 'fecha_pago').trim().toLowerCase();

    if (!Number.isInteger(mes) || mes < 1 || mes > 12) {
      return res.status(400).json({ error: 'Mes inválido' });
    }
    if (!Number.isInteger(anio) || anio < 2000) {
      return res.status(400).json({ error: 'Año inválido' });
    }
    if (!['total', 'mensualidades', 'inscripciones'].includes(tipo)) {
      return res.status(400).json({ error: 'Tipo inválido. Usa total, mensualidades o inscripciones.' });
    }
    if (!['fecha_pago', 'periodo'].includes(criterio)) {
      return res.status(400).json({ error: 'Criterio inválido. Usa fecha_pago o periodo.' });
    }

    const inicioMes = new Date(Date.UTC(anio, mes - 1, 1, 0, 0, 0, 0));
    const finMes = new Date(Date.UTC(anio, mes, 1, 0, 0, 0, 0));

    const mensualidadesPeriodo = criterio === 'periodo'
      ? await TenantMensualidad.find({ mes, anio })
        .select('_id id_alumno estatus fecha_pago monto_esperado monto_inscripcion monto_reingreso monto_primera_mensualidad monto_mensualidad_reingreso')
        .lean()
      : null;
    const filtroPagos = criterio === 'periodo' ? {
      id_mensualidad: { $in: mensualidadesPeriodo.map((item) => item._id) }
    } : {
      $or: [
        { fecha_pago: { $gte: inicioMes, $lt: finMes } },
        {
          fecha_pago: { $in: [null, undefined] },
          createdAt: { $gte: inicioMes, $lt: finMes }
        }
      ]
    };
    const pagos = await TenantPagoDetalle.find(filtroPagos)
      .select('id_mensualidad monto_pagado fecha_pago createdAt')
      .lean();

    const mensualidadIdsPagos = Array.from(
      new Set(pagos.map((pago) => String(pago.id_mensualidad || '')).filter(Boolean))
    );

    const mensualidadesPagos = criterio === 'periodo' ? mensualidadesPeriodo : mensualidadIdsPagos.length > 0
      ? await TenantMensualidad.find({ _id: { $in: mensualidadIdsPagos } })
        .select('_id id_alumno estatus monto_esperado monto_inscripcion monto_reingreso monto_primera_mensualidad monto_mensualidad_reingreso')
        .lean()
      : [];

    const mensualidadMap = new Map(
      mensualidadesPagos.map((mensualidad) => [String(mensualidad._id), mensualidad])
    );

    const alumnoIdsPagos = Array.from(
      new Set(mensualidadesPagos.map((item) => String(item.id_alumno || '')).filter(Boolean))
    );

    let alumnoToSede = new Map();
    if (alumnoIdsPagos.length > 0) {
      const alumnos = await TenantAlumno
        .find({ _id: { $in: alumnoIdsPagos } })
        .select('_id sede')
        .lean();
      alumnoToSede = new Map(alumnos.map((alumno) => [String(alumno._id), String(alumno.sede || '')]));
    }

    const pagosOrdenados = (criterio === 'periodo' ? [] : pagos)
      .map((pago) => {
        const fechaReferencia = pago?.fecha_pago ? new Date(pago.fecha_pago) : new Date(pago.createdAt || 0);
        return { ...pago, __fechaReferencia: fechaReferencia };
      })
      .filter((pago) => criterio === 'periodo' || !Number.isNaN(pago.__fechaReferencia.getTime()))
      .sort((a, b) => (a.__fechaReferencia.getTime() || 0) - (b.__fechaReferencia.getTime() || 0));

    const acumuladoSede = new Map();
    const idsMensualidadesConPago = new Set();
    const saldoInscripcionPorMensualidad = new Map();

    if (criterio === 'periodo') {
      const cobros = calcularCobrosPorMensualidad(mensualidadesPeriodo, pagos);
      for (const mensualidad of mensualidadesPeriodo) {
        const cobro = cobros.get(String(mensualidad._id));
        if (!cobro) continue;
        const sedeId = alumnoToSede.get(String(mensualidad.id_alumno || '')) || '';
        acumuladoSede.set(sedeId, redondearMonto((acumuladoSede.get(sedeId) || 0) + cobro[tipo]));
      }
    }

    for (const pago of pagosOrdenados) {
      const mensualidadId = String(pago.id_mensualidad || '');
      const mensualidad = mensualidadMap.get(mensualidadId);
      if (!mensualidad) continue;
      if (!esEstatusIngresoConfirmado(mensualidad.estatus)) continue;

      const sedeId = alumnoToSede.get(String(mensualidad.id_alumno || '')) || '';
      const montoPagado = redondearMonto(Number(pago?.monto_pagado) || 0);
      const componentes = obtenerComponentesMensualidad(mensualidad);
      const saldoInscripcionActual = saldoInscripcionPorMensualidad.has(mensualidadId)
        ? Number(saldoInscripcionPorMensualidad.get(mensualidadId) || 0)
        : Number(componentes.componenteInscripcion || 0);
      const montoInscripcionPago = redondearMonto(Math.min(montoPagado, Math.max(0, saldoInscripcionActual)));
      const montoMensualidadPago = redondearMonto(Math.max(0, montoPagado - montoInscripcionPago));

      saldoInscripcionPorMensualidad.set(
        mensualidadId,
        redondearMonto(Math.max(0, saldoInscripcionActual - montoInscripcionPago))
      );

      const valor = tipo === 'inscripciones'
        ? montoInscripcionPago
        : (tipo === 'total' ? montoPagado : montoMensualidadPago);

      const previo = acumuladoSede.get(sedeId) || 0;
      acumuladoSede.set(sedeId, redondearMonto(previo + valor));
      idsMensualidadesConPago.add(mensualidadId);
    }

    const mensualidadesLegacy = criterio === 'periodo' ? [] : await TenantMensualidad.find({
      fecha_pago: { $gte: inicioMes, $lt: finMes }
    })
      .select('_id id_alumno estatus fecha_pago monto_esperado monto_inscripcion monto_reingreso monto_primera_mensualidad monto_mensualidad_reingreso')
      .lean();

    const alumnoIdsLegacy = Array.from(
      new Set(mensualidadesLegacy.map((item) => String(item.id_alumno || '')).filter(Boolean))
    );

    if (alumnoIdsLegacy.length > 0) {
      const alumnosLegacy = await TenantAlumno
        .find({ _id: { $in: alumnoIdsLegacy } })
        .select('_id sede')
        .lean();
      for (const alumno of alumnosLegacy) {
        if (!alumnoToSede.has(String(alumno._id))) {
          alumnoToSede.set(String(alumno._id), String(alumno.sede || ''));
        }
      }
    }

    for (const mensualidad of mensualidadesLegacy) {
      const mensualidadId = String(mensualidad._id || '');
      if (idsMensualidadesConPago.has(mensualidadId)) continue;
      if (!esEstatusIngresoConfirmado(mensualidad.estatus)) continue;

      const sedeId = alumnoToSede.get(String(mensualidad.id_alumno || '')) || '';
      const componentes = obtenerComponentesMensualidad(mensualidad);
      const totalComponentes = redondearMonto(componentes.componenteInscripcion + componentes.componenteMensualidad);
      const totalLegacy = totalComponentes > 0
        ? totalComponentes
        : redondearMonto(Number(mensualidad?.monto_esperado) || 0);

      const valor = tipo === 'inscripciones'
        ? componentes.componenteInscripcion
        : (tipo === 'total' ? totalLegacy : componentes.componenteMensualidad);

      const previo = acumuladoSede.get(sedeId) || 0;
      acumuladoSede.set(sedeId, redondearMonto(previo + valor));
    }

    const sedeIds = [...acumuladoSede.keys()].filter(Boolean);
    const sedesDocs = sedeIds.length > 0
      ? await TenantSede.find({ _id: { $in: sedeIds } }).select('_id nombre').lean()
      : [];
    const nombreSedeMap = new Map(sedesDocs.map((sede) => [String(sede._id), sede.nombre || 'Sin sede']));

    const sedes = [...acumuladoSede.entries()]
      .map(([sedeId, monto]) => ({
        sedeId: sedeId || null,
        sedeNombre: nombreSedeMap.get(sedeId) || 'Sin sede',
        monto_pagado: redondearMonto(monto)
      }))
      .sort((a, b) => String(a.sedeNombre || '').localeCompare(String(b.sedeNombre || ''), 'es', { sensitivity: 'base' }));

    return res.json({ mes, anio, tipo, sedes });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.getResumenCobranzaPorTipoMensualidad = async (req, res) => {
  try {
    const {
      PagoDetalle: TenantPagoDetalle,
      Mensualidad: TenantMensualidad,
      Alumno: TenantAlumno,
      Sede: TenantSede
    } = await getTenantMensualidadModels(req);

    const hoy = new Date();
    const mes = req.query.mes ? Number(req.query.mes) : hoy.getMonth() + 1;
    const anio = req.query.anio ? Number(req.query.anio) : hoy.getFullYear();
    const idSede = String(req.query.id_sede || '').trim();

    if (!Number.isInteger(mes) || mes < 1 || mes > 12) {
      return res.status(400).json({ error: 'Mes inválido' });
    }

    if (!Number.isInteger(anio) || anio < 2000) {
      return res.status(400).json({ error: 'Año inválido' });
    }

    if (idSede && idSede !== 'all' && !mongoose.Types.ObjectId.isValid(idSede)) {
      return res.status(400).json({ error: 'Sede inválida' });
    }

    const tiposMeta = {
      monto_sede: { tipo: 'monto_sede', label: 'Monto sede' },
      media_beca: { tipo: 'media_beca', label: 'Media beca (50%)' },
      monto_personalizado: { tipo: 'monto_personalizado', label: 'Monto personalizado' }
    };

    const acumulado = {
      monto_sede: { ...tiposMeta.monto_sede, esperado: 0, cobrado: 0, teoricoBase: 0, alumnosSet: new Set() },
      media_beca: { ...tiposMeta.media_beca, esperado: 0, cobrado: 0, teoricoBase: 0, alumnosSet: new Set() },
      monto_personalizado: { ...tiposMeta.monto_personalizado, esperado: 0, cobrado: 0, teoricoBase: 0, alumnosSet: new Set() }
    };

    const mensualidades = await TenantMensualidad.find({
      mes,
      anio
    })
      .select('_id id_alumno estatus monto_esperado monto_inscripcion monto_reingreso monto_primera_mensualidad monto_mensualidad_reingreso fecha_pago')
      .lean();

    if (!Array.isArray(mensualidades) || mensualidades.length === 0) {
      return res.json({
        mes,
        anio,
        id_sede: idSede || 'all',
        tipos: Object.values(tiposMeta).map((item) => ({
          ...item,
          alumnos: 0,
          teorico_base: 0,
          esperado: 0,
          cobrado: 0,
          pendiente: 0,
          cumplimiento: 0,
          desviacion_operativa: 0
        })),
        total: {
          alumnos: 0,
          teorico_base: 0,
          esperado: 0,
          cobrado: 0,
          pendiente: 0,
          cumplimiento: 0,
          desviacion_operativa: 0
        }
      });
    }

    const alumnoIds = Array.from(new Set(mensualidades.map((item) => String(item.id_alumno || '')).filter(Boolean)));
    const filtroAlumnos = { _id: { $in: alumnoIds } };
    if (idSede && idSede !== 'all') {
      filtroAlumnos.sede = idSede;
    }

    const alumnos = await TenantAlumno.find(filtroAlumnos)
      .select('_id tipo_mensualidad sede monto_personalizado_valor')
      .lean();

    const sedeIds = Array.from(
      new Set(alumnos.map((alumno) => String(alumno?.sede || '')).filter(Boolean))
    );
    const sedes = sedeIds.length > 0
      ? await TenantSede.find({ _id: { $in: sedeIds } }).select('_id costo').lean()
      : [];
    const sedeCostoMap = new Map(
      sedes.map((sede) => [String(sede._id), redondearMonto(sede?.costo || 0)])
    );

    const alumnoMap = new Map(
      alumnos.map((alumno) => {
        const tipo = normalizarTipoMensualidadParaResumen(alumno.tipo_mensualidad);
        const costoSede = redondearMonto(sedeCostoMap.get(String(alumno?.sede || '')) || 0);
        let tarifaBaseActual = 0;

        if (tipo === 'monto_sede') {
          tarifaBaseActual = costoSede;
        } else if (tipo === 'media_beca') {
          tarifaBaseActual = redondearMonto(costoSede / 2);
        } else if (tipo === 'monto_personalizado') {
          tarifaBaseActual = redondearMonto(alumno?.monto_personalizado_valor || 0);
        }

        return [
          String(alumno._id),
          {
            tipo,
            tarifaBaseActual
          }
        ];
      })
    );

    const mensualidadMap = new Map();
    for (const mensualidad of mensualidades) {
      const alumnoId = String(mensualidad.id_alumno || '');
      const alumnoInfo = alumnoMap.get(alumnoId);
      if (!alumnoInfo && idSede && idSede !== 'all') continue;
      const tipo = alumnoInfo?.tipo || 'otros';
      if (!acumulado[tipo]) {
        tiposMeta[tipo] = { tipo, label: 'Otros o sin clasificar' };
        acumulado[tipo] = { ...tiposMeta[tipo], esperado: 0, cobrado: 0, teoricoBase: 0, alumnosSet: new Set() };
      }

      mensualidadMap.set(String(mensualidad._id), { ...mensualidad, __tipo: tipo });
      if (alumnoId) acumulado[tipo].alumnosSet.add(alumnoId);
      acumulado[tipo].teoricoBase = redondearMonto(
        acumulado[tipo].teoricoBase + redondearMonto(alumnoInfo?.tarifaBaseActual || 0)
      );

      const componentes = obtenerComponentesMensualidad(mensualidad);
      acumulado[tipo].esperado = redondearMonto(
        acumulado[tipo].esperado + redondearMonto(componentes.componenteMensualidad || 0)
      );
    }

    const mensualidadIds = Array.from(mensualidadMap.keys());
    const pagos = mensualidadIds.length > 0
      ? await TenantPagoDetalle.find({ id_mensualidad: { $in: mensualidadIds } })
        .select('id_mensualidad monto_pagado fecha_pago createdAt')
        .lean()
      : [];

    const cobros = calcularCobrosPorMensualidad([...mensualidadMap.values()], pagos);
    for (const mensualidad of mensualidadMap.values()) {
      const cobro = cobros.get(String(mensualidad._id));
      if (!cobro) continue;
      const item = acumulado[mensualidad.__tipo];
      item.cobrado = redondearMonto(item.cobrado + cobro.mensualidades);
    }

    const tipos = Object.keys(tiposMeta).map((key) => {
      const item = acumulado[key];
      const teoricoBase = redondearMonto(item.teoricoBase || 0);
      const esperado = redondearMonto(item.esperado || 0);
      const cobrado = redondearMonto(item.cobrado || 0);
      const pendiente = redondearMonto(Math.max(0, esperado - cobrado));
      const cumplimiento = esperado > 0 ? redondearMonto((cobrado / esperado) * 100) : 0;
      const desviacionOperativa = redondearMonto(esperado - teoricoBase);

      return {
        tipo: item.tipo,
        label: item.label,
        alumnos: item.alumnosSet.size,
        teorico_base: teoricoBase,
        esperado,
        cobrado,
        pendiente,
        cumplimiento,
        desviacion_operativa: desviacionOperativa
      };
    });

    const total = tipos.reduce((acc, item) => {
      acc.alumnos += Number(item.alumnos || 0);
      acc.teorico_base = redondearMonto(acc.teorico_base + Number(item.teorico_base || 0));
      acc.esperado = redondearMonto(acc.esperado + Number(item.esperado || 0));
      acc.cobrado = redondearMonto(acc.cobrado + Number(item.cobrado || 0));
      return acc;
    }, { alumnos: 0, teorico_base: 0, esperado: 0, cobrado: 0 });

    total.pendiente = redondearMonto(Math.max(0, total.esperado - total.cobrado));
    total.cumplimiento = total.esperado > 0 ? redondearMonto((total.cobrado / total.esperado) * 100) : 0;
    total.desviacion_operativa = redondearMonto(total.esperado - total.teorico_base);

    return res.json({
      mes,
      anio,
      id_sede: idSede || 'all',
      tipos,
      total
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

// Ingresos totales por mes para el anio seleccionado
exports.getIngresosPorMes = async (req, res) => {
  try {
    const {
      PagoDetalle: TenantPagoDetalle,
      Mensualidad: TenantMensualidad,
      Alumno: TenantAlumno
    } = await getTenantMensualidadModels(req);
    const hoy = new Date();
    const anio = req.query.anio ? Number(req.query.anio) : hoy.getFullYear();
    const tipo = String(req.query.tipo || 'total').trim().toLowerCase();

    if (!Number.isInteger(anio) || anio < 2000) {
      return res.status(400).json({ error: 'Año inválido' });
    }

    if (!['total', 'mensualidades', 'inscripciones'].includes(tipo)) {
      return res.status(400).json({ error: 'Tipo inválido. Usa total, mensualidades o inscripciones.' });
    }

    const idSede = String(req.query.id_sede || '').trim();
    if (idSede && idSede !== 'all' && !mongoose.Types.ObjectId.isValid(idSede)) {
      return res.status(400).json({ error: 'Sede inválida' });
    }

    const inicioAnio = new Date(Date.UTC(anio, 0, 1, 0, 0, 0, 0));
    const finAnio = new Date(Date.UTC(anio + 1, 0, 1, 0, 0, 0, 0));

    const pagos = await TenantPagoDetalle.find({
      $or: [
        { fecha_pago: { $gte: inicioAnio, $lt: finAnio } },
        {
          fecha_pago: { $in: [null, undefined] },
          createdAt: { $gte: inicioAnio, $lt: finAnio }
        }
      ]
    })
      .select('id_mensualidad monto_pagado fecha_pago createdAt')
      .lean();

    const mensualidadIdsPagos = Array.from(
      new Set(pagos.map((pago) => String(pago.id_mensualidad || '')).filter(Boolean))
    );

    const mensualidadesPagos = mensualidadIdsPagos.length > 0
      ? await TenantMensualidad.find({ _id: { $in: mensualidadIdsPagos } })
        .select('_id id_alumno estatus monto_esperado monto_inscripcion monto_reingreso monto_primera_mensualidad monto_mensualidad_reingreso')
        .lean()
      : [];

    const mensualidadMap = new Map(
      mensualidadesPagos.map((mensualidad) => [String(mensualidad._id), mensualidad])
    );

    let alumnoIds = Array.from(
      new Set(mensualidadesPagos.map((item) => String(item.id_alumno || '')).filter(Boolean))
    );

    let alumnosMap = new Map();
    if (alumnoIds.length > 0) {
      const alumnos = await TenantAlumno
        .find({ _id: { $in: alumnoIds } })
        .select('_id sede')
        .lean();
      alumnosMap = new Map(alumnos.map((alumno) => [String(alumno._id), String(alumno.sede || '')]));
    }

    const sedeFiltro = idSede && idSede !== 'all' ? String(idSede) : null;
    const acumuladoMes = new Map();
    const idsMensualidadesConPago = new Set();
    const saldoInscripcionPorMensualidad = new Map();

    const pagosOrdenados = pagos
      .map((pago) => {
        const fechaReferencia = pago?.fecha_pago ? new Date(pago.fecha_pago) : new Date(pago.createdAt || 0);
        return {
          ...pago,
          __fechaReferencia: fechaReferencia
        };
      })
      .filter((pago) => !Number.isNaN(pago.__fechaReferencia?.getTime?.()))
      .sort((a, b) => a.__fechaReferencia.getTime() - b.__fechaReferencia.getTime());

    for (const pago of pagosOrdenados) {
      const mensualidadId = String(pago.id_mensualidad || '');
      const mensualidad = mensualidadMap.get(mensualidadId);
      if (!mensualidad) continue;
      if (!esEstatusIngresoConfirmado(mensualidad.estatus)) continue;

      const alumnoId = String(mensualidad.id_alumno || '');
      const sedeAlumno = alumnosMap.get(alumnoId) || '';
      if (sedeFiltro && sedeAlumno !== sedeFiltro) continue;

      const fechaReferencia = pago.__fechaReferencia;
      const mes = fechaReferencia.getUTCMonth() + 1;
      if (mes < 1 || mes > 12) continue;

      const montoPagado = redondearMonto(Number(pago?.monto_pagado) || 0);
      const componentes = obtenerComponentesMensualidad(mensualidad);
      const saldoInscripcionActual = saldoInscripcionPorMensualidad.has(mensualidadId)
        ? Number(saldoInscripcionPorMensualidad.get(mensualidadId) || 0)
        : Number(componentes.componenteInscripcion || 0);
      const montoInscripcionPago = redondearMonto(Math.min(montoPagado, Math.max(0, saldoInscripcionActual)));
      const montoMensualidadPago = redondearMonto(Math.max(0, montoPagado - montoInscripcionPago));
      saldoInscripcionPorMensualidad.set(
        mensualidadId,
        redondearMonto(Math.max(0, saldoInscripcionActual - montoInscripcionPago))
      );

      const monto = tipo === 'mensualidades'
        ? montoMensualidadPago
        : (tipo === 'inscripciones' ? montoInscripcionPago : montoPagado);

      const previo = acumuladoMes.get(mes) || 0;
      acumuladoMes.set(mes, redondearMonto(previo + monto));
      idsMensualidadesConPago.add(mensualidadId);
    }

    const mensualidadesLegacy = await TenantMensualidad.find({
      fecha_pago: { $gte: inicioAnio, $lt: finAnio }
    })
      .select('_id id_alumno estatus fecha_pago monto_esperado monto_inscripcion monto_reingreso monto_primera_mensualidad monto_mensualidad_reingreso')
      .lean();

    const alumnoIdsLegacy = Array.from(
      new Set(mensualidadesLegacy.map((item) => String(item.id_alumno || '')).filter(Boolean))
    );

    if (alumnoIdsLegacy.length > 0) {
      const alumnosLegacy = await TenantAlumno
        .find({ _id: { $in: alumnoIdsLegacy } })
        .select('_id sede')
        .lean();
      for (const alumno of alumnosLegacy) {
        if (!alumnosMap.has(String(alumno._id))) {
          alumnosMap.set(String(alumno._id), String(alumno.sede || ''));
        }
      }
    }

    for (const mensualidad of mensualidadesLegacy) {
      const mensualidadId = String(mensualidad._id || '');
      if (idsMensualidadesConPago.has(mensualidadId)) continue;
      if (!esEstatusIngresoConfirmado(mensualidad.estatus)) continue;

      const alumnoId = String(mensualidad.id_alumno || '');
      const sedeAlumno = alumnosMap.get(alumnoId) || '';
      if (sedeFiltro && sedeAlumno !== sedeFiltro) continue;

      const fechaPagoLegacy = new Date(mensualidad.fecha_pago || 0);
      if (Number.isNaN(fechaPagoLegacy.getTime())) continue;
      const mes = fechaPagoLegacy.getUTCMonth() + 1;
      if (mes < 1 || mes > 12) continue;

      const componentes = obtenerComponentesMensualidad(mensualidad);
      const totalComponentes = redondearMonto(componentes.componenteInscripcion + componentes.componenteMensualidad);
      const totalLegacy = totalComponentes > 0
        ? totalComponentes
        : redondearMonto(Number(mensualidad?.monto_esperado) || 0);

      const monto = tipo === 'mensualidades'
        ? componentes.componenteMensualidad
        : (tipo === 'inscripciones' ? componentes.componenteInscripcion : totalLegacy);

      const previo = acumuladoMes.get(mes) || 0;
      acumuladoMes.set(mes, redondearMonto(previo + monto));
    }

    const meses = Array.from({ length: 12 }, (_, index) => {
      const mes = index + 1;
      return {
        mes,
        total_pagado: redondearMonto(acumuladoMes.get(mes) || 0)
      };
    });

    const totalAnual = redondearMonto(
      meses.reduce((acc, item) => acc + (Number(item.total_pagado) || 0), 0)
    );

    return res.json({ anio, tipo, meses, total_anual: totalAnual });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

// Ingresos totales por sede para el anio seleccionado
exports.getIngresosPorSede = async (req, res) => {
  try {
    const {
      PagoDetalle: TenantPagoDetalle,
      Mensualidad: TenantMensualidad,
      Alumno: TenantAlumno,
      Sede: TenantSede
    } = await getTenantMensualidadModels(req);
    const hoy = new Date();
    const anio = req.query.anio ? Number(req.query.anio) : hoy.getFullYear();

    if (!Number.isInteger(anio) || anio < 2000) {
      return res.status(400).json({ error: 'Año inválido' });
    }

    const inicioAnio = new Date(Date.UTC(anio, 0, 1, 0, 0, 0, 0));
    const finAnio = new Date(Date.UTC(anio + 1, 0, 1, 0, 0, 0, 0));

    const pagos = await TenantPagoDetalle.find({
      $or: [
        { fecha_pago: { $gte: inicioAnio, $lt: finAnio } },
        {
          fecha_pago: { $in: [null, undefined] },
          createdAt: { $gte: inicioAnio, $lt: finAnio }
        }
      ]
    }).select('id_mensualidad monto_pagado').lean();

    if (pagos.length === 0) {
      return res.json({ anio, sedes: [], total_anual: 0 });
    }

    const mensualidadIds = Array.from(
      new Set(pagos.map((pago) => String(pago.id_mensualidad)).filter(Boolean))
    );

    const mensualidades = await TenantMensualidad.find({
      _id: { $in: mensualidadIds }
    }).select('_id id_alumno').lean();

    const mensualidadToAlumno = new Map(
      mensualidades.map((item) => [String(item._id), String(item.id_alumno || '')])
    );

    const alumnoIds = Array.from(
      new Set(mensualidades.map((item) => String(item.id_alumno || '')).filter(Boolean))
    );

    const alumnos = await TenantAlumno.find({
      _id: { $in: alumnoIds }
    }).select('_id sede').lean();

    const alumnoToSede = new Map(
      alumnos.map((item) => [String(item._id), String(item.sede || '')])
    );

    const sedeIds = Array.from(
      new Set(alumnos.map((item) => String(item.sede || '')).filter(Boolean))
    );

    const sedesDocs = await TenantSede.find({
      _id: { $in: sedeIds }
    }).select('_id nombre').lean();

    const sedeNombreMap = new Map(
      sedesDocs.map((item) => [String(item._id), item.nombre || 'Sin sede'])
    );

    const acumuladoPorSede = new Map();
    for (const pago of pagos) {
      const mensualidadId = String(pago.id_mensualidad || '');
      const alumnoId = mensualidadToAlumno.get(mensualidadId);
      const sedeId = alumnoToSede.get(String(alumnoId || ''));
      const key = sedeId || 'sin-sede';
      const nombre = sedeId ? (sedeNombreMap.get(sedeId) || 'Sin sede') : 'Sin sede';
      const monto = redondearMonto(pago.monto_pagado || 0);

      const previo = acumuladoPorSede.get(key) || { sedeId: sedeId || null, sedeNombre: nombre, total_pagado: 0 };
      previo.total_pagado = redondearMonto(previo.total_pagado + monto);
      acumuladoPorSede.set(key, previo);
    }

    const sedes = Array.from(acumuladoPorSede.values()).sort((a, b) => b.total_pagado - a.total_pagado);
    const totalAnual = redondearMonto(sedes.reduce((acc, item) => acc + (Number(item.total_pagado) || 0), 0));

    return res.json({ anio, sedes, total_anual: totalAnual });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
