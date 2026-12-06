const { getTenantModel } = require('./tenantModelService');
const { hasRequestPermission } = require('../middleware/auth');
const mongoose = require('mongoose');

async function detallesConflictosExternos(req, models, pagos, tipoSeleccionado) {
  const detalles = new Map();
  const key = (pago) => `${pago.registro_tipo}:${pago._id}`;
  const nombre = (alumno) => `${alumno?.nombres || ''} ${alumno?.apellidos || ''}`.trim();
  const agregar = (pago, alumno, contexto) => {
    const fecha = pago.fecha_pago ? new Date(pago.fecha_pago) : null;
    detalles.set(key(pago), {
      pago_id: String(pago._id), registro_tipo: pago.registro_tipo, alumno: alumno || 'Nombre no disponible',
      contexto: pago.confirmado_previamente ? `${contexto} (confirmado previamente)` : contexto,
      referencia: pago.referencia, monto_bs: pago.monto_pagado_bs,
      fecha: fecha && !Number.isNaN(fecha.getTime()) ? fecha.toISOString().slice(0, 10) : null
    });
  };
  const mensuales = pagos.filter((pago) => pago.registro_tipo === 'mensualidades');
  if (mensuales.length && (tipoSeleccionado === 'mensualidades' || hasRequestPermission(req, 'mensualidades.view'))) {
    const individuales = mensuales.filter((pago) => !pago.agrupado_mensualidad);
    const grupos = mensuales.filter((pago) => pago.agrupado_mensualidad);
    const registros = await models.PagoDetalle.find({ $or: [
      { _id: { $in: individuales.map((pago) => pago._id) } },
      { id_pago_agrupado: { $in: grupos.map((pago) => pago._id) } }
    ] }).select('_id id_pago_agrupado id_mensualidad')
      .populate({ path: 'id_mensualidad', select: 'id_alumno',
        populate: { path: 'id_alumno', select: 'nombres apellidos' } }).lean();
    for (const pago of mensuales) {
      const asociados = registros.filter((registro) => pago.agrupado_mensualidad
        ? String(registro.id_pago_agrupado) === String(pago._id) : String(registro._id) === String(pago._id));
      agregar(pago, [...new Set(asociados.map((registro) => nombre(registro.id_mensualidad?.id_alumno)).filter(Boolean))].join(' / '),
        pago.agrupado_mensualidad ? 'Mensualidades: pago agrupado' : 'Mensualidades');
    }
  }
  const uniformes = pagos.filter((pago) => pago.registro_tipo === 'uniformes');
  if (uniformes.length && hasRequestPermission(req, 'solicitudes_uniformes.view')) {
    const pedidos = await models.UniformePedido.find({ _id: { $in: uniformes.map((pago) => pago.id_pedido_padre || pago._id) } })
      .select('alumno prenda').populate('alumno', 'nombres apellidos').lean();
    for (const pago of uniformes) {
      const pedido = pedidos.find((item) => String(item._id) === String(pago.id_pedido_padre || pago._id));
      agregar(pago, nombre(pedido?.alumno), pedido?.prenda ? `Uniformes: ${pedido.prenda}` : 'Uniformes');
    }
  }
  const campanias = pagos.filter((pago) => pago.registro_tipo === 'campanias');
  if (campanias.length && ['admin', 'super_admin'].includes(req.user?.rol)) {
    getTenantModel(models.connection, 'CampaniaCobro');
    getTenantModel(models.connection, 'CargoCampania');
    const PagoCampania = getTenantModel(models.connection, 'PagoCampania');
    const registros = await PagoCampania.find({ estado: { $in: ['en_revision', 'confirmado'] }, $or: [
      { _id: { $in: campanias.map((pago) => pago._id) } },
      { 'agrupacion.id': { $in: campanias.map((pago) => pago.agrupacion?.id).filter(Boolean) } }
    ] }).select('campania cargo agrupacion')
      .populate('campania', 'nombre').populate('cargo', 'nombres apellidos tipo_cobro nombre_representante atletas_cubiertos').lean();
    for (const pago of campanias) {
      const asociados = registros.filter((registro) => pago.agrupacion?.id
        ? registro.agrupacion?.id === pago.agrupacion.id : String(registro._id) === String(pago._id));
      const nombres = asociados.map(({ cargo }) => cargo?.tipo_cobro === 'representante'
        ? `${cargo.nombre_representante || ''} (cubre: ${(cargo.atletas_cubiertos || []).map(nombre).filter(Boolean).join(', ')})`
        : nombre(cargo)).filter(Boolean);
      const conceptos = [...new Set(asociados.map((registro) => registro.campania?.nombre).filter(Boolean))].join(' / ');
      agregar(pago, [...new Set(nombres)].join(' / '), conceptos ? `Cobros adicionales: ${conceptos}` : 'Cobros adicionales');
    }
  }
  return detalles;
}

async function respuestaConflictoManual(req, models, conflictos, movimientos = []) {
  const registros = [...conflictos];
  const faltantes = movimientos.filter((item) =>
    !registros.some((pago) => pago.registro_tipo === item.tipo_conciliacion && String(pago._id) === item.pago_id));
  const idsMensuales = faltantes
    .filter((item) => item.tipo_conciliacion === 'mensualidades' && mongoose.isValidObjectId(item.pago_id))
    .map((item) => item.pago_id);
  const grupos = idsMensuales.length
    ? await models.PagoAgrupado.find({ _id: { $in: idsMensuales } }).select('_id').lean() : [];
  const idsCampania = faltantes
    .filter((item) => item.tipo_conciliacion === 'campanias' && mongoose.isValidObjectId(item.pago_id))
    .map((item) => item.pago_id);
  const campanias = idsCampania.length
    ? await getTenantModel(models.connection, 'PagoCampania').find({ _id: { $in: idsCampania } }).select('agrupacion').lean() : [];
  for (const item of faltantes) {
    if (!mongoose.isValidObjectId(item.pago_id)) continue;
    registros.push({ _id: item.pago_id, registro_tipo: item.tipo_conciliacion, confirmado_previamente: true,
      agrupado_mensualidad: grupos.some((grupo) => String(grupo._id) === item.pago_id),
      agrupacion: campanias.find((pago) => String(pago._id) === item.pago_id)?.agrupacion });
  }
  const detalles = await detallesConflictosExternos(req, models, registros, 'mensualidades');
  const resultado = [];
  for (const pago of registros) {
    const detalle = detalles.get(`${pago.registro_tipo}:${pago._id}`);
    if (detalle) resultado.push(detalle);
    else if (!resultado.some((item) => item.restringido)) {
      resultado.push({ restringido: true, alumno: 'Pago de otro concepto (sin acceso a sus detalles)' });
    }
  }
  if (faltantes.length && registros.length < conflictos.length + faltantes.length) {
    resultado.push({ alumno: 'No se pudo identificar el pago conciliado.' });
  }
  return resultado;
}

module.exports = { detallesConflictosExternos, respuestaConflictoManual };
