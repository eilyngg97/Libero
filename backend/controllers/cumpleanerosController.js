const { getTenantBusinessConnection } = require('../config/tenantBusinessConnection');
const { getTenantModel } = require('../services/tenantModelService');
const { resolveRequestTenantId } = require('../services/tenantFallbackService');

const FILTRO_ALUMNOS_ACTIVOS = { activo: { $ne: false }, dado_de_baja: { $ne: true } };
const FILTRO_ENTRENADORES_ACTIVOS = { estado: { $ne: 'inactivo' } };

async function getTenantCumpleanerosModels(req) {
  const tenantConfig = req.tenant || { tenantId: req.tenantId };
  const connection = await getTenantBusinessConnection(tenantConfig);
  return {
    Alumno: getTenantModel(connection, 'Alumno'),
    Entrenador: getTenantModel(connection, 'Entrenador'),
    User: getTenantModel(connection, 'User')
  };
}

exports.getCumpleanerosMes = async (req, res) => {
  try {
    const { Alumno, Entrenador } = await getTenantCumpleanerosModels(req);
    const now = new Date();
    const mesActual = now.getUTCMonth() + 1;
    const [alumnos, entrenadores] = await Promise.all([
      Alumno.find(FILTRO_ALUMNOS_ACTIVOS).populate('sede'),
      Entrenador.find(FILTRO_ENTRENADORES_ACTIVOS).populate('sedes_staff')
    ]);

    const cumpleEsteMes = (persona) => {
      if (!persona.fecha_nacimiento) return false;
      const fecha = new Date(persona.fecha_nacimiento);
      return (fecha.getUTCMonth() + 1) === mesActual;
    };

    const cumpleaneros = alumnos.filter(cumpleEsteMes).map((alumno) => ({
      ...alumno.toObject(),
      tipo: 'alumno'
    }));
    const cumpleanerosEntrenadores = entrenadores.filter(cumpleEsteMes).map((entrenador) => ({
      ...entrenador.toObject(),
      nombres: entrenador.nombre,
      apellidos: entrenador.apellido,
      sede: entrenador.sedes_staff?.[0] || null,
      tipo: 'entrenador'
    }));

    res.json([...cumpleaneros, ...cumpleanerosEntrenadores]);
  } catch (err) {
    res.status(500).json({ error: 'Error al obtener cumpleaños del mes' });
  }
};

exports.getRecordatorioDia = async (req, res) => {
  try {
    const rol = String(req.user?.rol || '').trim().toLowerCase();
    if (rol === 'usuario' || rol === 'entrenador') {
      return res.status(403).json({ error: 'Este perfil no tiene acceso al recordatorio administrativo de cumpleaños.' });
    }
    const { Alumno, Entrenador, User } = await getTenantCumpleanerosModels(req);
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en', {
      timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
    const fecha = `${parts.year}-${parts.month}-${parts.day}`;
    const tenantId = resolveRequestTenantId(req);
    const vacio = { fecha, tenantId, cumpleaneros: [] };
    const user = await User.findById(req.user.id).select('recordatorio_cumpleanos_fecha').lean();
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado.' });
    if (user.recordatorio_cumpleanos_fecha >= fecha) return res.json(vacio);

    const [alumnos, entrenadores] = await Promise.all([
      Alumno.find(FILTRO_ALUMNOS_ACTIVOS).select('nombres apellidos foto fecha_nacimiento sede').populate('sede', 'nombre').lean(),
      Entrenador.find(FILTRO_ENTRENADORES_ACTIVOS).select('nombre apellido foto fecha_nacimiento sedes_staff').populate('sedes_staff', 'nombre').lean()
    ]);
    const cumpleHoy = (persona) => {
      if (!persona.fecha_nacimiento) return false;
      const nacimiento = new Date(persona.fecha_nacimiento);
      return nacimiento.getUTCMonth() + 1 === Number(parts.month) && nacimiento.getUTCDate() === Number(parts.day);
    };
    const cumpleaneros = [
      ...alumnos.filter(cumpleHoy).map((alumno) => ({
        id: String(alumno._id), nombre: `${alumno.nombres} ${alumno.apellidos}`.trim(),
        foto: alumno.foto || '', sede: alumno.sede?.nombre || '', tipo: 'alumno'
      })),
      ...entrenadores.filter(cumpleHoy).map((entrenador) => ({
        id: String(entrenador._id), nombre: `${entrenador.nombre} ${entrenador.apellido || ''}`.trim(),
        foto: entrenador.foto || '', sede: entrenador.sedes_staff?.[0]?.nombre || '', tipo: 'entrenador'
      }))
    ];
    if (!cumpleaneros.length) return res.json(vacio);

    const registrado = await User.findOneAndUpdate({
      _id: req.user.id,
      $or: [
        { recordatorio_cumpleanos_fecha: { $exists: false } },
        { recordatorio_cumpleanos_fecha: { $lt: fecha } }
      ]
    }, { $set: { recordatorio_cumpleanos_fecha: fecha } }, { new: true }).select('_id').lean();
    return res.json(registrado ? { fecha, tenantId, cumpleaneros } : vacio);
  } catch (err) {
    console.error('[cumpleaneros.getRecordatorioDia]', err);
    return res.status(500).json({ error: 'No se pudo consultar el recordatorio de cumpleaños.' });
  }
};
