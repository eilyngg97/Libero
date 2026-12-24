const { aplicarSession } = require('./financeTransaction');
const { getTenantModel } = require('./tenantModelService');
const { identificarMovimiento, errorConciliacion } = require('./conciliacionMovimiento');

function posiblePagoBancario(pago) {
  const metodo = String(pago.metodo_pago || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .trim().toLowerCase();
  return !['efectivo', 'zelle', 'paypal', 'binance'].includes(metodo);
}

async function pagosConfirmados(models, fechas, session) {
  const dias = fechas.map((fecha) => new Date(`${fecha}T00:00:00Z`).getTime()).filter(Number.isFinite);
  if (!dias.length) return [];
  const intervalos = [];
  for (const dia of [...new Set(dias)].sort((a, b) => a - b)) {
    const inicio = dia - 86400000;
    const fin = dia + 2 * 86400000;
    const anterior = intervalos[intervalos.length - 1];
    if (anterior && inicio <= anterior.fin) anterior.fin = Math.max(anterior.fin, fin);
    else intervalos.push({ inicio, fin });
  }
  const consultaFecha = (comoTexto = false) => {
    const rangos = intervalos.map(({ inicio, fin }) => ({
      fecha_pago: {
        $gte: comoTexto ? new Date(inicio).toISOString().slice(0, 10) : new Date(inicio),
        $lt: comoTexto ? new Date(fin).toISOString().slice(0, 10) : new Date(fin)
      }
    }));
    return rangos.length === 1 ? rangos[0] : { $or: rangos };
  };
  const PagoCampania = getTenantModel(models.connection, 'PagoCampania');
  const consultas = [
    () => aplicarSession(models.PagoDetalle.find({ ...consultaFecha(), id_pago_agrupado: null })
      .select('id_mensualidad metodo_pago referencia telefono_pago cedula_titular fecha_pago monto_pagado_bs verificacion_manual verificacion_historica verificacion_pendiente'), session).lean(),
    () => aplicarSession(models.PagoAgrupado.find({ estado: 'Conciliado', ...consultaFecha() })
      .select('metodo_pago referencia telefono_pago cedula_titular fecha_pago monto_total_bs'), session).lean(),
    () => aplicarSession(models.UniformePedido.find({ pagos_historial: { $elemMatch: consultaFecha() } })
      .select('pagos_historial'), session).lean(),
    () => aplicarSession(PagoCampania.find({ estado: 'confirmado', ...consultaFecha(true) })
      .select('metodo_pago referencia telefono_pago cedula_titular fecha_pago monto_pagado_bs agrupacion'), session).lean()
  ];
  const resultados = session ? [] : await Promise.all(consultas.map((consulta) => consulta()));
  if (session) {
    for (const consulta of consultas) resultados.push(await consulta());
  }
  const [detalles, grupos, pedidos, campanias] = resultados;
  const mensualidades = detalles.length
    ? await aplicarSession(models.Mensualidad.find({ _id: { $in: detalles.map((pago) => pago.id_mensualidad) },
      estatus: { $in: ['Pagado', 'Abono'] }, pago_en_revision: { $ne: true } }).select('_id'), session).lean() : [];
  const ids = new Set(mensualidades.map((item) => String(item._id)));
  const movimientos = detalles.length
    ? await aplicarSession(getTenantModel(models.connection, 'MovimientoConciliado').find({
      tipo_conciliacion: 'mensualidades', pago_id: { $in: detalles.map((pago) => String(pago._id)) }
    }).select('pago_id'), session).lean() : [];
  const conciliados = new Set(movimientos.map((movimiento) => movimiento.pago_id));
  const confirmados = detalles.filter((pago) => conciliados.has(String(pago._id))
    || (!pago.verificacion_pendiente && (ids.has(String(pago.id_mensualidad))
      || pago.verificacion_manual || pago.verificacion_historica)))
    .map((pago) => ({ ...pago, registro_tipo: 'mensualidades' }));
  confirmados.push(...grupos.map((pago) => ({ ...pago, registro_tipo: 'mensualidades',
    agrupado_mensualidad: true, monto_pagado_bs: pago.monto_total_bs })));
  for (const pedido of pedidos) {
    for (const pago of pedido.pagos_historial || []) {
      const fecha = new Date(pago.fecha_pago);
      if (!Number.isFinite(fecha.getTime()) || !intervalos.some(({ inicio, fin }) => fecha >= inicio && fecha < fin)) continue;
      confirmados.push({ ...pago, id_pedido_padre: pedido._id, registro_tipo: 'uniformes' });
    }
  }
  const gruposCampania = new Set();
  for (const pago of [...campanias].sort((a, b) => String(a._id).localeCompare(String(b._id)))) {
    if (pago.agrupacion?.id) {
      if (gruposCampania.has(pago.agrupacion.id)) continue;
      gruposCampania.add(pago.agrupacion.id);
    }
    confirmados.push({ ...pago, registro_tipo: 'campanias',
      monto_pagado_bs: pago.agrupacion?.monto_total_bs ?? pago.monto_pagado_bs });
  }
  return confirmados.filter(posiblePagoBancario).map((pago) => ({ ...pago, confirmado_previamente: true }));
}

async function serializarConfirmacion(connection, session) {
  if (!session) throw Object.assign(new Error('La confirmacion requiere una transaccion.'), { status: 503 });
  try {
    await connection.collection('conciliacion_locks').updateOne({ _id: 'confirmacion' },
      { $inc: { version: 1 } }, { upsert: true, session });
  } catch (error) {
    if (error.code === 11000) throw errorConciliacion('Otra confirmacion esta en curso. Intenta nuevamente.');
    throw error;
  }
}

function fechasCercanas(fecha) {
  const tiempo = new Date(`${fecha}T00:00:00Z`).getTime();
  if (!Number.isFinite(tiempo)) return [];
  return [-1, 0, 1].map((dia) => new Date(tiempo + dia * 86400000).toISOString().slice(0, 10));
}

async function verificarConfirmacionManual(models, pagos, session) {
  const comparables = pagos.map((pago) => {
    const fecha = pago.fecha_pago ? new Date(pago.fecha_pago) : null;
    return { ...pago, fecha_normalizada: fecha && !Number.isNaN(fecha.getTime()) ? fecha.toISOString().slice(0, 10) : '' };
  }).filter((pago) => posiblePagoBancario(pago) && pago.fecha_normalizada
    && String(pago.referencia || '').replace(/\D/g, '').length >= 6);
  if (!comparables.length) return;
  const anteriores = await pagosConfirmados(models, comparables.map((pago) => pago.fecha_normalizada), session);
  const MovimientoConciliado = getTenantModel(models.connection, 'MovimientoConciliado');
  const conflictos = new Map();
  const movimientos = new Map();
  for (const pago of comparables) {
    const referencia = String(pago.referencia).replace(/\D/g, '').slice(-6);
    const fechas = fechasCercanas(pago.fecha_normalizada);
    const duplicados = [...anteriores, ...comparables].filter((otro) => {
      const fechaOtro = otro.fecha_pago ? new Date(otro.fecha_pago) : null;
      const mismoPago = String(otro._id) === String(pago._id)
        && (!otro.registro_tipo || otro.registro_tipo === 'mensualidades');
      return !mismoPago
      && String(otro.referencia || '').replace(/\D/g, '').length >= 6
      && String(otro.referencia).replace(/\D/g, '').slice(-6) === referencia
      && fechaOtro && !Number.isNaN(fechaOtro.getTime()) && fechas.includes(fechaOtro.toISOString().slice(0, 10));
    });
    const claves = fechas.map((fecha) => identificarMovimiento({ referencia, fecha, monto_bs: 1 })).filter(Boolean);
    const usados = await aplicarSession(MovimientoConciliado.find({ $or: [
      { _id: { $in: claves } }, { identidades: { $in: claves } }
    ] }).select('tipo_conciliacion pago_id'), session).lean();
    for (const otro of duplicados) {
      const registro = otro.registro_tipo ? otro : { ...otro, registro_tipo: 'mensualidades',
        agrupado_mensualidad: !otro.id_mensualidad };
      conflictos.set(`${registro.registro_tipo}:${registro._id}`, registro);
    }
    for (const item of usados) {
      if (item.tipo_conciliacion !== 'mensualidades' || item.pago_id !== String(pago._id)) {
        movimientos.set(`${item.tipo_conciliacion}:${item.pago_id}`, item);
      }
    }
  }
  if (conflictos.size || movimientos.size) {
    const error = errorConciliacion('La referencia coincide con otro pago ya confirmado. Revisa el conflicto antes de continuar.');
    error.conflictos = [...conflictos.values()];
    error.movimientos = [...movimientos.values()];
    throw error;
  }
}

module.exports = { pagosConfirmados, serializarConfirmacion, verificarConfirmacionManual };
