const User = require('../models/User');
const Role = require('../models/Role');
const Sede = require('../models/Sede');
const Representante = require('../models/Representante');
const Alumno = require('../models/Alumno');
const Reposo = require('../models/Reposo');
const Mensualidad = require('../models/Mensualidad');
const MensualidadEliminada = require('../models/MensualidadEliminada');
const PagoDetalle = require('../models/PagoDetalle');
const ReciboCounter = require('../models/ReciboCounter');
const PagoAgrupado = require('../models/PagoAgrupado');
const Aspirante = require('../models/Aspirante');
const Uniforme = require('../models/Uniforme');
const UniformePedido = require('../models/UniformePedido');
const TenantConfig = require('../models/TenantConfig');
const LandingAtletaFoto = require('../models/LandingAtletaFoto');
const Entrenador = require('../models/Entrenador');
const HistorialEstadoAlumno = require('../models/HistorialEstadoAlumno');
const Recaudo = require('../models/Recaudo');
const EgresoCategoria = require('../models/EgresoCategoria');
const Egreso = require('../models/Egreso');
const Operacion = require('../models/Operacion');
const TerminoCondicion = require('../models/TerminoCondicion');
const TerminoAceptacion = require('../models/TerminoAceptacion');
const ConstanciaSolicitud = require('../models/ConstanciaSolicitud');
const Torneo = require('../models/Torneo');
const Partido = require('../models/Partido');
const Roster = require('../models/Roster');
const GrupoEntrenamiento = require('../models/GrupoEntrenamiento');
const Asistencia = require('../models/Asistencia');
const CampaniaCobro = require('../models/CampaniaCobro');
const CargoCampania = require('../models/CargoCampania');
const PagoCampania = require('../models/PagoCampania');
const MovimientoConciliado = require('../models/MovimientoConciliado');

const modelSchemaMap = {
  User: User.schema,
  Role: Role.schema,
  Sede: Sede.schema,
  Representante: Representante.schema,
  Alumno: Alumno.schema,
  Reposo: Reposo.schema,
  Mensualidad: Mensualidad.schema,
  MensualidadEliminada: MensualidadEliminada.schema,
  PagoDetalle: PagoDetalle.schema,
  ReciboCounter: ReciboCounter.schema,
  PagoAgrupado: PagoAgrupado.schema,
  Aspirante: Aspirante.schema,
  Uniforme: Uniforme.schema,
  UniformePedido: UniformePedido.schema,
  TenantConfig: TenantConfig.schema,
  LandingAtletaFoto: LandingAtletaFoto.schema,
  Entrenador: Entrenador.schema,
  HistorialEstadoAlumno: HistorialEstadoAlumno.schema,
  Recaudo: Recaudo.schema,
  EgresoCategoria: EgresoCategoria.schema,
  Egreso: Egreso.schema,
  Operacion: Operacion.schema,
  TerminoCondicion: TerminoCondicion.schema,
  TerminoAceptacion: TerminoAceptacion.schema,
  ConstanciaSolicitud: ConstanciaSolicitud.schema,
  Torneo: Torneo.schema,
  Partido: Partido.schema,
  Roster: Roster.schema,
  GrupoEntrenamiento: GrupoEntrenamiento.schema,
  Asistencia: Asistencia.schema,
  CampaniaCobro: CampaniaCobro.schema,
  CargoCampania: CargoCampania.schema,
  PagoCampania: PagoCampania.schema,
  MovimientoConciliado: MovimientoConciliado.schema
};

function getTenantModel(connection, modelName) {
  const schema = modelSchemaMap[modelName];
  if (!schema) {
    throw new Error(`Modelo tenant no registrado: ${modelName}`);
  }
  return connection.models[modelName] || connection.model(modelName, schema);
}

module.exports = {
  getTenantModel
};
