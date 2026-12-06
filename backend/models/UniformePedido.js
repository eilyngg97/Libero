const mongoose = require('mongoose');

const UniformePedidoSchema = new mongoose.Schema({
  alumno: { type: mongoose.Schema.Types.ObjectId, ref: 'Alumno', required: true },
  sede: { type: mongoose.Schema.Types.ObjectId, ref: 'Sede', required: false },
  uniforme: { type: mongoose.Schema.Types.ObjectId, ref: 'Uniforme', required: false },
  prenda: { type: String, required: true },
  moneda: { type: String, enum: ['USD', 'EUR'], default: 'USD' },
  nombre_personalizado: { type: String, trim: true },
  numero_franela: { type: String, trim: true },
  numero_franela_primera_eleccion: { type: Boolean, default: null },
  precio: { type: Number, default: 0 },
  talla: { type: String, required: true },
  genero_precio_variante: { type: String, enum: ['masculino', 'femenino', 'mixto'], required: false },
  metodo_cobranza: { type: String, enum: ['pago_completo', 'dos_partes_50'], default: 'pago_completo' },
  regla_cobranza: { type: String, enum: ['obligatoria', 'flexible'], default: 'obligatoria' },
  apertura_segunda_cuota: { type: String, enum: ['libre', 'bajo_solicitud'], default: 'bajo_solicitud' },
  segunda_parte_habilitada: { type: Boolean, default: false },
  monto_primera_parte_objetivo: { type: Number, default: 0 },
  estado: {
    type: String,
    enum: ['pendiente', 'esperando_pago', 'abono', 'pago_en_revision', 'verificado', 'entregado', 'cancelado'],
    default: 'pendiente'
  },
  monto_pagado: { type: Number, default: 0 },
  monto_pagado_bs: { type: Number, default: 0 },
  monto_ultimo_pago: { type: Number, default: 0 },
  monto_ultimo_pago_bs: { type: Number, default: 0 },
  saldo_pendiente: { type: Number, default: 0 },
  metodo_pago: { type: String },
  referencia: { type: String },
  telefono_pago: { type: String },
  cedula_titular: { type: String },
  nota: { type: String, trim: true, default: '' },
  comprobante_url: { type: String },
  fecha_pago: { type: Date },
  pagos_historial: {
    type: [
      {
        monto_pagado: { type: Number, required: true },
        monto_pagado_bs: { type: Number, default: 0 },
        metodo_pago: { type: String },
        referencia: { type: String },
        telefono_pago: { type: String },
        cedula_titular: { type: String },
        nota: { type: String, trim: true, default: '' },
        comprobante_url: { type: String },
        fecha_pago: { type: Date }
      }
    ],
    default: []
  },
  solicitado_por: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

UniformePedidoSchema.index({ 'pagos_historial.fecha_pago': 1 });

module.exports = mongoose.model('UniformePedido', UniformePedidoSchema);
