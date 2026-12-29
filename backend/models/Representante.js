const mongoose = require('mongoose');

const RepresentanteSchema = new mongoose.Schema({
  nombres: { type: String, required: true },
  apellidos: { type: String, required: true },
  cedula: { type: String, required: true, unique: true },
  // parentesco eliminado, ahora está en Alumno
  fecha_nacimiento: { type: Date },
  correo: { type: String },
  direccion: { type: String },
  telefono: { type: String },
  usuario: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  notificaciones_whatsapp: {
    type: new mongoose.Schema({
      autorizado: { type: Boolean, default: false },
      telefono: { type: String, default: '' },
      actualizado_en: { type: Date },
      historial: {
        type: [{
          _id: false,
          autorizado: { type: Boolean, required: true },
          fecha: { type: Date, required: true },
          usuario: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
          telefono: { type: String, default: '' }
        }],
        default: []
      }
    }, { _id: false }),
    select: false,
    default: undefined
  }
}, { timestamps: true });

RepresentanteSchema.pre('save', async function () {
  if (!this.isNew && (this.isModified('telefono') || this.isModified('usuario'))) {
    const actual = await this.constructor.findById(this._id)
      .select('+notificaciones_whatsapp').session(this.$session()).lean();
    this.$locals.whatsappWhereAnterior = this.$where;
    this.$where = {
      ...(this.$where || {}),
      'notificaciones_whatsapp.actualizado_en': actual?.notificaciones_whatsapp?.actualizado_en || null
    };
    this.set('notificaciones_whatsapp', {
      ...(actual?.notificaciones_whatsapp || {}),
      autorizado: false,
      telefono: '',
      actualizado_en: new Date()
    });
  }
});

function restaurarFiltroWhatsapp(documento) {
  if (Object.prototype.hasOwnProperty.call(documento.$locals, 'whatsappWhereAnterior')) {
    documento.$where = documento.$locals.whatsappWhereAnterior;
    delete documento.$locals.whatsappWhereAnterior;
  }
}

RepresentanteSchema.post('save', function () {
  restaurarFiltroWhatsapp(this);
});

RepresentanteSchema.post('save', function (error, documento, next) {
  restaurarFiltroWhatsapp(this);
  next(error);
});

RepresentanteSchema.pre(['updateOne', 'updateMany', 'findOneAndUpdate'], function () {
  const update = this.getUpdate();
  if (!update) return;
  if (Array.isArray(update)) throw new Error('No se permiten actualizaciones por pipeline de representantes.');
  const cambiaContacto = ['telefono', 'usuario'].some((campo) =>
    Object.prototype.hasOwnProperty.call(update, campo)
    || Object.prototype.hasOwnProperty.call(update.$set || {}, campo)
    || Object.prototype.hasOwnProperty.call(update.$unset || {}, campo));
  if (cambiaContacto && !Object.prototype.hasOwnProperty.call(update.$unset || {}, 'notificaciones_whatsapp')) {
    update.$set = {
      ...(update.$set || {}),
      'notificaciones_whatsapp.autorizado': false,
      'notificaciones_whatsapp.telefono': '',
      'notificaciones_whatsapp.actualizado_en': new Date()
    };
  }
});

module.exports = mongoose.model('Representante', RepresentanteSchema);
