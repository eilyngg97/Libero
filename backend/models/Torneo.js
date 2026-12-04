const mongoose = require('mongoose');
const { validRosterColumns } = require('../services/rosterColumns');

const TorneoSchema = new mongoose.Schema({
  nombre: { type: String, required: true },
  modalidad: { type: String, enum: ['cancha', 'playa'], default: 'cancha' },
  descripcion: { type: String },
  columnas_roster: {
    type: [String],
    default: undefined,
    validate: { validator: validRosterColumns, message: 'Selecciona al menos una columna valida, sin repetir.' }
  },
  version_columnas_roster: { type: Number, default: 0, min: 0 },
  fecha_limite: { type: Date },
  convocados: [
    {
      alumno: { type: mongoose.Schema.Types.ObjectId, ref: 'Alumno', required: true },
      categoria_snapshot: { type: String }, // String exacto de la categoría al momento de convocar
      estado: { type: String, enum: ['pendiente', 'aceptado', 'rechazado'], default: 'pendiente' },
      respondido_en: { type: Date }
    }
  ],
  partidos: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Partido' }]
}, { timestamps: true });

module.exports = mongoose.model('Torneo', TorneoSchema);
