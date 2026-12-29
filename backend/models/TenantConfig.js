const mongoose = require('mongoose');

const PaymentMethodSchema = new mongoose.Schema({
  banco: { type: String, default: '' },
  codigo_banco: { type: String, default: '' },
  telefono: { type: String, default: '' },
  cedula: { type: String, default: '' },
  cuenta: { type: String, default: '' },
  titular: { type: String, default: '' }
}, { _id: false });

const AdditionalPaymentSchema = new mongoose.Schema({
  tipo: { type: String, enum: ['zelle', 'paypal', 'binance'], required: true },
  titular: { type: String, trim: true, required: true, maxlength: 150 },
  correo: { type: String, trim: true, required: true, maxlength: 254, match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
  banco: { type: String, trim: true, default: '', maxlength: 150 },
  identificador: { type: String, trim: true, default: '', maxlength: 100 },
  habilitado: { type: Boolean, default: true }
}, { _id: false });

const additionalPaymentsField = {
  type: [AdditionalPaymentSchema],
  default: [],
  validate: {
    validator: (metodos) => metodos.length <= 3 && new Set(metodos.map((metodo) => metodo.tipo)).size === metodos.length,
    message: 'Solo se permite una cuenta por metodo adicional.'
  }
};

const PaymentConceptSchema = new mongoose.Schema({
  usar_generales: { type: Boolean, default: true },
  adicionales: additionalPaymentsField,
  pago_movil: { type: PaymentMethodSchema, default: () => ({}) },
  transferencia: { type: PaymentMethodSchema, default: () => ({}) },
  deposito_usd: {
    instrucciones: { type: String, default: '' }
  }
}, { _id: false });

const PagosSchema = new mongoose.Schema({
  adicionales: additionalPaymentsField,
  pago_movil: { type: PaymentMethodSchema, default: () => ({}) },
  transferencia: { type: PaymentMethodSchema, default: () => ({}) },
  deposito_usd: {
    instrucciones: { type: String, default: '' }
  },
  por_concepto: {
    mensualidades: { type: PaymentConceptSchema, default: () => ({}) },
    uniformes: { type: PaymentConceptSchema, default: () => ({}) },
    campanias: { type: PaymentConceptSchema, default: () => ({}) }
  }
}, { _id: false });

const CobroSchema = new mongoose.Schema({
  dia_cobro: { type: Number, default: 1, min: 1, max: 31 },
  dia_vencimiento: { type: Number, default: 5, min: 1, max: 31 },
  dias_gracia: { type: Number, default: 0, min: 0, max: 31 },
  recargo_usd: { type: Number, default: 0, min: 0, max: 100000 },
  moneda: { type: String, enum: ['USD', 'EUR'], default: 'USD' }
}, { _id: false });

const CategoriaRangoSchema = new mongoose.Schema({
  etiqueta: { type: String, default: '' },
  anio_nacimiento_desde: { type: Number, min: 1900, max: 3000 },
  anio_nacimiento_hasta: { type: Number, min: 1900, max: 3000 },
  orden: { type: Number, default: 0, min: 0 }
}, { _id: false });

const CategoriasSchema = new mongoose.Schema({
  disciplina: { type: String, default: 'voleibol', trim: true, lowercase: true },
  modo_asignacion: { type: String, default: 'anio_nacimiento', enum: ['anio_nacimiento'] },
  fecha_corte: {
    mes: { type: Number, default: 12, min: 1, max: 12 },
    dia: { type: Number, default: 31, min: 1, max: 31 }
  },
  reglas: {
    type: [CategoriaRangoSchema],
    default: []
  }
}, { _id: false });

const ConstanciaTemplateSchema = new mongoose.Schema({
  titulo: { type: String, default: '' },
  destinatario: { type: String, default: '' },
  cuerpo: { type: String, default: '' },
  nota: { type: String, default: '' },
  cierre: { type: String, default: '' },
  lugarEmision: { type: String, default: '' }
}, { _id: false });

const RetiroPersonalizadoSchema = new mongoose.Schema({
  habilitado: { type: Boolean, default: false },
  incluir_logo_academia: { type: Boolean, default: false },
  institucion_nombre: { type: String, default: '' },
  subtitulo: { type: String, default: '' },
  logos: {
    type: [{ type: String }],
    default: [],
    validate: {
      validator: (arr) => Array.isArray(arr) && arr.length <= 3,
      message: 'Solo se permiten hasta 3 logos en retiro personalizado.'
    }
  },
  firmante: {
    nombre: { type: String, default: '' },
    cedula: { type: String, default: '' },
    telefono: { type: String, default: '' },
    cargo: { type: String, default: '' }
  },
  pie_direccion: { type: String, default: '' },
  pie_lema: { type: String, default: '' },
  template: { type: ConstanciaTemplateSchema, default: () => ({}) }
}, { _id: false });

const ConstanciaPersonalizadaSchema = new mongoose.Schema({
  id: { type: String, required: true, match: /^personalizado_[a-z0-9_-]+$/ },
  nombre: { type: String, required: true, trim: true },
  template: { type: ConstanciaTemplateSchema, default: () => ({}) }
}, { _id: false });

const ConstanciasSchema = new mongoose.Schema({
  no_disponibles_representantes: { type: [String], default: [] },
  institucion_nombre: { type: String, default: '' },
  subtitulo: { type: String, default: '' },
  membrete: {
    habilitado: { type: Boolean, default: false },
    imagen_url: { type: String, default: '' }
  },
  tipografia: {
    familia: { type: String, enum: ['arial', 'times_new_roman', 'courier'], default: 'arial' },
    tamano: { type: Number, min: 8, max: 16, default: 11 },
    cursiva: { type: Boolean, default: false }
  },
  logos: {
    type: [{ type: String }],
    default: [],
    validate: {
      validator: (arr) => Array.isArray(arr) && arr.length <= 3,
      message: 'Solo se permiten hasta 3 logos en constancias.'
    }
  },
  firmante: {
    nombre: { type: String, default: '' },
    cedula: { type: String, default: '' },
    telefono: { type: String, default: '' },
    cargo: { type: String, default: '' }
  },
  pie_direccion: { type: String, default: '' },
  pie_lema: { type: String, default: '' },
  templates: {
    simple: { type: ConstanciaTemplateSchema, default: () => ({}) },
    retiro: { type: ConstanciaTemplateSchema, default: () => ({}) },
    horario_entrenamiento: { type: ConstanciaTemplateSchema, default: () => ({}) },
    listado_alumnos: { type: ConstanciaTemplateSchema, default: () => ({}) },
    asistencia: { type: ConstanciaTemplateSchema, default: () => ({}) }
  },
  retiro_personalizado: { type: RetiroPersonalizadoSchema, default: () => ({}) },
  personalizados: { type: [ConstanciaPersonalizadaSchema], default: [] }
}, { _id: false });

const CumpleanosPresetSchema = new mongoose.Schema({
  nombre: { type: String, default: '' },
  layout: { type: String, default: 'neon' },
  formato: { type: String, enum: ['post', 'story'], default: 'post' },
  mensaje: { type: String, default: '' },
  elementos: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  colores: {
    fondo: { type: String, default: '#1a1a3e' },
    texto: { type: String, default: '#ffffff' },
    acento: { type: String, default: '#ec4899' },
    detalle: { type: String, default: '#7dd3fc' }
  }
}, { _id: false });

const PublicacionesSchema = new mongoose.Schema({
  cumpleanos: {
    ultimo_preset: { type: CumpleanosPresetSchema, default: () => ({}) },
    presets: {
      type: [CumpleanosPresetSchema],
      default: [],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length <= 12,
        message: 'Solo se permiten hasta 12 presets de cumpleaños por academia.'
      }
    }
  }
}, { _id: false });

const RosterTemplateLogoSchema = new mongoose.Schema({
  url: { type: String, required: true, trim: true },
  x: { type: Number, min: 0, max: 1, default: 0.04 },
  y: { type: Number, min: 0, max: 1, default: 0.025 },
  width: { type: Number, min: 0.03, max: 0.5, default: 0.12 },
  height: { type: Number, min: 0.02, max: 0.3, default: 0.08 },
  zIndex: { type: Number, default: 1 }
}, { _id: true });

const RosterTemplateSchema = new mongoose.Schema({
  header_title: { type: String, default: '' },
  texto_institucional: { type: String, default: '' },
  equipo_label: { type: String, default: '' },
  club_label: { type: String, default: '' },
  categoria_label: { type: String, default: '' },
  entrenador_principal_label: { type: String, default: '' },
  asistente_label: { type: String, default: '' },
  logos: {
    type: [RosterTemplateLogoSchema],
    default: [],
    validate: {
      validator: (arr) => Array.isArray(arr) && arr.length <= 4,
      message: 'Solo se permiten hasta 4 logos en membrete de roster.'
    }
  }
}, { _id: false });

const RostersSchema = new mongoose.Schema({
  template: { type: RosterTemplateSchema, default: () => ({}) }
}, { _id: false });

const WhatsAppSchema = new mongoose.Schema({
  habilitado: { type: Boolean, default: false },
  limite_24h: { type: Number, min: 1, max: 250, default: null },
  url_portal: { type: String, trim: true, default: '' }
}, { _id: false });

const TenantConfigSchema = new mongoose.Schema({
  key: { type: String, default: 'default', unique: true },
  recibos: {
    nombre_oficial: { type: String, trim: true, maxlength: 180, default: '' },
    rif: { type: String, trim: true, maxlength: 40, default: '' }
  },
  pagos: { type: PagosSchema, default: () => ({}) },
  cobro: { type: CobroSchema, default: () => ({}) },
  categorias: { type: CategoriasSchema, default: () => ({}) },
  constancias: { type: ConstanciasSchema, default: () => ({}) },
  publicaciones: { type: PublicacionesSchema, default: () => ({}) },
  rosters: { type: RostersSchema, default: () => ({}) },
  whatsapp: { type: WhatsAppSchema, default: () => ({}) },
  requisitos_recaudos: {
    type: [{ type: String, trim: true }],
    default: []
  },
  updated_by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

module.exports = mongoose.model('TenantConfig', TenantConfigSchema);
