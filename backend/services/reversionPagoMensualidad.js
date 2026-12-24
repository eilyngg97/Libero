const { aplicarSession } = require('./financeTransaction');
const { getTenantModel } = require('./tenantModelService');

async function liberarMovimientoPago(models, pagoId, actor, motivo, session) {
  const Movimiento = getTenantModel(models.connection, 'MovimientoConciliado');
  const movimientos = await aplicarSession(Movimiento.find({
    tipo_conciliacion: 'mensualidades', pago_id: String(pagoId)
  }), session).lean();
  if (!movimientos.length) return;
  await models.connection.collection('conciliaciones_revertidas').insertOne({
    pago_id: String(pagoId), movimientos, actor: String(actor), motivo, fecha: new Date()
  }, { session });
  await aplicarSession(Movimiento.deleteMany({ _id: { $in: movimientos.map((item) => item._id) } }), session);
}

async function anularReciboMensualidad(models, mensualidad, actor, motivo, session) {
  if (!mensualidad.recibo) return;
  const recibo = mensualidad.recibo.toObject ? mensualidad.recibo.toObject() : mensualidad.recibo;
  await models.connection.collection('recibos_anulados').insertOne({
    mensualidad_id: mensualidad._id, recibo, actor: String(actor), motivo, fecha: new Date()
  }, { session });
  mensualidad.recibo = undefined;
}

module.exports = { liberarMovimientoPago, anularReciboMensualidad };
