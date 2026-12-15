const { aplicarSession } = require('./financeTransaction');
const { getTenantModel } = require('./tenantModelService');

function estadoVerificacionPago(pago, { movimientos = new Set(), grupos = new Map(), mensualidad } = {}) {
  const id = String(pago.id_pago_agrupado || pago._id);
  if (movimientos.has(id)) return 'conciliado';
  if (pago.id_pago_agrupado) {
    const grupo = grupos.get(id);
    if (grupo?.estado !== 'Conciliado') return 'pendiente';
    return grupo.verificacion_manual ? 'confirmado_manual' : 'historico';
  }
  if (pago.verificacion_pendiente) return 'pendiente';
  if (pago.verificacion_manual) return 'confirmado_manual';
  if (pago.verificacion_historica) return 'historico';
  if (mensualidad && !mensualidad.pago_en_revision
    && ['Pagado', 'Abono'].includes(mensualidad.estatus)) return 'historico';
  return 'pendiente';
}

async function estadosVerificacion(pagos, models, { session, mensualidad, mensualidades } = {}) {
  const ids = [...new Set(pagos.map((pago) => String(pago.id_pago_agrupado || pago._id)))];
  if (!ids.length) return new Map();
  const MovimientoConciliado = getTenantModel(models.connection, 'MovimientoConciliado');
  const movimientos = await aplicarSession(MovimientoConciliado.find({
    tipo_conciliacion: 'mensualidades', pago_id: { $in: ids }
  }).select('pago_id'), session).lean();
  const idsGrupos = [...new Set(pagos.filter((pago) => pago.id_pago_agrupado)
    .map((pago) => String(pago.id_pago_agrupado)))];
  const grupos = idsGrupos.length ? await aplicarSession(models.PagoAgrupado.find({
    _id: { $in: idsGrupos }
  }).select('_id estado verificacion_manual'), session).lean() : [];
  const contexto = {
    movimientos: new Set(movimientos.map((movimiento) => movimiento.pago_id)),
    grupos: new Map(grupos.map((grupo) => [String(grupo._id), grupo])),
    mensualidad
  };
  return new Map(pagos.map((pago) => [String(pago._id), estadoVerificacionPago(pago, {
    ...contexto, mensualidad: mensualidad || mensualidades?.get(String(pago.id_mensualidad))
  })]));
}

module.exports = { estadoVerificacionPago, estadosVerificacion };
