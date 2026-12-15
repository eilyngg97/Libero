const mongoose = require('mongoose');

const PagoDetalleSchema = new mongoose.Schema({
  id_mensualidad: { type: mongoose.Schema.Types.ObjectId, ref: 'Mensualidad', required: true },
  id_pago_agrupado: { type: mongoose.Schema.Types.ObjectId, ref: 'PagoAgrupado', default: null },
  concepto: { type: String },
  origen: { type: String },
  conceptos_detalle: [{
    tipo: { type: String },
    monto_esperado_usd: { type: Number },
    monto_pagado_usd: { type: Number },
    monto_esperado_bs: { type: Number },
    monto_pagado_bs: { type: Number }
  }],
  monto_pagado: { type: Number, required: true },
  monto_pagado_bs: { type: Number },
  monto_original_usd: { type: Number },
  monto_original_bs: { type: Number },
  monto_aplicado_usd: { type: Number },
  monto_aplicado_bs: { type: Number },
  monto_esperado_usd: { type: Number },
  monto_esperado_bs: { type: Number },
  nota: { type: String, default: '' },
  solicita_revision_recargo: { type: Boolean, default: false },
  fecha_pago: { type: Date, required: true },
  metodo_pago: { type: String, required: true },
  referencia: { type: String },
  telefono_pago: { type: String, default: '' },
  cedula_titular: { type: String, default: '' },
  comprobante_url: { type: String },
  verificacion_manual: {
    type: new mongoose.Schema({
      actor: { type: String, required: true },
      fecha: { type: Date, required: true }
    }, { _id: false }),
    default: undefined
  },
  verificacion_historica: { type: Boolean, default: undefined },
  verificacion_pendiente: { type: Boolean, default: undefined },
  registrado_por: {
    id_usuario: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    nombre: { type: String, default: '' },
    rol: { type: String, default: '' },
    origen: { type: String, default: '' }
  }
}, { timestamps: true });

PagoDetalleSchema.index({ id_pago_agrupado: 1 });
PagoDetalleSchema.index({ fecha_pago: 1 });

module.exports = mongoose.model('PagoDetalle', PagoDetalleSchema);
