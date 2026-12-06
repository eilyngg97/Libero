const mongoose = require('mongoose');

const MovimientoConciliadoSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  banco: { type: String, required: true },
  referencia: { type: String, default: '' },
  identidades: { type: [String], default: undefined },
  fecha: { type: String, required: true },
  monto_bs: { type: Number, required: true },
  tipo_conciliacion: { type: String, required: true },
  pago_id: { type: String, required: true },
  confirmado_por: { type: String, required: true },
  confirmado_en: { type: Date, required: true }
}, { versionKey: false });

MovimientoConciliadoSchema.index({ identidades: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model('MovimientoConciliado', MovimientoConciliadoSchema);
