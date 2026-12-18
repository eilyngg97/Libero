const { aplicarSession } = require('./financeTransaction');

async function userRepresentsAlumno(userId, alumno, RepresentanteModel, session) {
  const representanteId = alumno?.representante?._id || alumno?.representante;
  if (!userId || !representanteId) return false;
  const representante = await aplicarSession(RepresentanteModel.findById(representanteId).select('usuario'), session);
  return Boolean(representante?.usuario && String(representante.usuario) === String(userId));
}

async function userOwnsAlumno(userId, alumno, RepresentanteModel, session) {
  if (!userId || !alumno) return false;
  if (alumno.usuario && String(alumno.usuario) === String(userId)) return true;
  return userRepresentsAlumno(userId, alumno, RepresentanteModel, session);
}

module.exports = { userOwnsAlumno, userRepresentsAlumno };
