const { getTenantBusinessConnection } = require('../config/tenantBusinessConnection');
const { getTenantModel } = require('../services/tenantModelService');
const { resolveRequestTenantId } = require('../services/tenantFallbackService');
const constanciaController = require('./constanciaController');
const { normalizarTipoConstancia, normalizePersonalizados, esTipoPersonalizado, getTemplateRequirements, disponibleParaRepresentantes } = require('../services/constanciaTemplateService');

const ESTADOS_VALIDOS = new Set(['pendiente', 'en_revision', 'completada', 'rechazada']);

function normalizarFechaISO(fechaRaw = '') {
  const value = String(fechaRaw || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  return value;
}

function normalizarPayloadSolicitud(body = {}, tipo = 'simple', requisitos = {}) {
  const payload = {
    asistenciaPara: String(body?.asistenciaPara || 'atleta').trim().toLowerCase() === 'representante' ? 'representante' : 'atleta',
    eventoFecha: String(body?.eventoFecha || '').trim(),
    eventoFechaHasta: String(body?.eventoFechaHasta || '').trim(),
    eventoHoraDesde: String(body?.eventoHoraDesde || '').trim(),
    eventoHoraHasta: String(body?.eventoHoraHasta || '').trim(),
    eventoMotivo: String(body?.eventoMotivo || '').trim(),
    asistenciaTiempo: String(body?.asistenciaTiempo || 'pasado').trim().toLowerCase() === 'futuro' ? 'futuro' : 'pasado',
    diasEntrenamiento: Array.isArray(body?.diasEntrenamiento)
      ? body.diasEntrenamiento.map((item) => String(item || '').trim()).filter(Boolean)
      : [],
    horaInicio: String(body?.horaInicio || '').trim(),
    horaFin: String(body?.horaFin || '').trim()
  };

  if (tipo === 'horario_entrenamiento' || requisitos.horario) {
    if (!payload.diasEntrenamiento.length || !payload.horaInicio || !payload.horaFin) {
      throw new Error('Debes indicar dias y horario para la constancia de entrenamiento.');
    }
  }

  if (tipo === 'asistencia' || requisitos.asistencia) {
    if (payload.eventoFecha && payload.eventoFechaHasta && payload.eventoFechaHasta < payload.eventoFecha) {
      throw new Error('La fecha hasta no puede ser anterior a la fecha desde.');
    }
  }

  return payload;
}

async function getTenantSolicitudModels(req) {
  const tenantConfig = req.tenant || { tenantId: req.tenantId };
  const connection = await getTenantBusinessConnection(tenantConfig);
  // Registrar modelos referenciados por populate en esta misma conexion.
  getTenantModel(connection, 'Alumno');
  getTenantModel(connection, 'User');
  return {
    ConstanciaSolicitud: getTenantModel(connection, 'ConstanciaSolicitud'),
    TenantConfig: getTenantModel(connection, 'TenantConfig')
  };
}

exports.crearSolicitudConstancia = async (req, res) => {
  try {
    const tenantId = String(resolveRequestTenantId(req) || '').trim().toLowerCase();
    const rol = String(req.user?.rol || '').trim().toLowerCase();
    if (!(tenantId === 'esporta' && rol === 'usuario')) {
      return res.status(403).json({ error: 'Este flujo de solicitudes aplica solo para usuarios del tenant Esporta.' });
    }
    if (req.body?.entrenadorId) {
      return res.status(403).json({ error: 'Los formatos con datos de entrenador debe emitirlos un administrador.' });
    }

    const tipo = normalizarTipoConstancia(req.body?.tipo);
    if (!tipo) return res.status(400).json({ error: 'Tipo de constancia invalido.' });
    if (tipo === 'retiro' || tipo === 'listado_alumnos') {
      return res.status(403).json({ error: 'Este tipo de constancia solo puede gestionarlo un administrador.' });
    }

    const fechaEmision = normalizarFechaISO(req.body?.fechaEmision);
    if (!fechaEmision) {
      return res.status(400).json({ error: 'Debes indicar una fecha de emision valida (YYYY-MM-DD).' });
    }

    const alumnoId = String(req.body?.alumnoId || '').trim();
    if (!alumnoId) {
      return res.status(400).json({ error: 'alumnoId requerido' });
    }

    const { ConstanciaSolicitud, TenantConfig } = await getTenantSolicitudModels(req);
    const config = await TenantConfig.findOne({ key: 'default' }).select('constancias').lean();
    if (!disponibleParaRepresentantes(config?.constancias, tipo)) {
      return res.status(403).json({ error: 'Este tipo de constancia no está disponible para representantes.' });
    }
    let tipoNombre = '';
    let requisitos = {};
    if (esTipoPersonalizado(tipo)) {
      const personalizado = normalizePersonalizados(config?.constancias?.personalizados).find((item) => item.id === tipo);
      if (!personalizado) return res.status(400).json({ error: 'El formato personalizado no existe en esta academia.' });
      requisitos = getTemplateRequirements(personalizado.template);
      if (requisitos.entrenador) {
        return res.status(403).json({ error: 'Los formatos con datos de entrenador debe emitirlos un administrador.' });
      }
      tipoNombre = personalizado.nombre;
    }
    const payload = normalizarPayloadSolicitud(req.body, tipo, requisitos);

    const solicitud = await ConstanciaSolicitud.create({
      alumno: alumnoId,
      solicitado_por: req.user?.id,
      tipo,
      tipo_nombre: tipoNombre,
      fecha_emision: fechaEmision,
      payload,
      estado: 'pendiente'
    });

    return res.status(201).json({ message: 'Solicitud de constancia registrada.', solicitud });
  } catch (err) {
    return res.status(400).json({ error: 'No se pudo registrar la solicitud.', detalle: err.message });
  }
};

exports.getMisSolicitudesConstancia = async (req, res) => {
  try {
    const { ConstanciaSolicitud } = await getTenantSolicitudModels(req);
    const filtro = { solicitado_por: req.user?.id };
    const alumnoId = String(req.query?.alumnoId || '').trim();
    if (alumnoId) {
      filtro.alumno = alumnoId;
    }

    const solicitudes = await ConstanciaSolicitud.find(filtro)
      .populate('alumno', 'nombres apellidos cedula categoria sede')
      .sort({ createdAt: -1 })
      .lean();

    return res.json(solicitudes);
  } catch (err) {
    return res.status(500).json({ error: 'No se pudieron cargar tus solicitudes de constancia.' });
  }
};

exports.getSolicitudesConstancia = async (req, res) => {
  try {
    const { ConstanciaSolicitud } = await getTenantSolicitudModels(req);
    const estado = String(req.query?.estado || '').trim().toLowerCase();
    const filtro = {};
    if (estado && ESTADOS_VALIDOS.has(estado)) {
      filtro.estado = estado;
    }

    const solicitudes = await ConstanciaSolicitud.find(filtro)
      .populate('alumno', 'nombres apellidos cedula categoria sede')
      .populate('solicitado_por', 'nombre email')
      .populate('atendido_por', 'nombre email')
      .sort({ createdAt: -1 })
      .lean();

    return res.json(solicitudes);
  } catch (err) {
    console.error('[constanciaSolicitudController.getSolicitudesConstancia] Error:', err);
    return res.status(500).json({ error: 'No se pudieron cargar las solicitudes de constancia.' });
  }
};

exports.actualizarSolicitudConstancia = async (req, res) => {
  try {
    const { ConstanciaSolicitud } = await getTenantSolicitudModels(req);
    const solicitud = await ConstanciaSolicitud.findById(req.params.id);
    if (!solicitud) {
      return res.status(404).json({ error: 'Solicitud no encontrada.' });
    }

    if (req.body?.estado !== undefined) {
      const estado = String(req.body.estado || '').trim().toLowerCase();
      if (!ESTADOS_VALIDOS.has(estado)) {
        return res.status(400).json({ error: 'Estado de solicitud invalido.' });
      }
      solicitud.estado = estado;
      solicitud.atendido_por = req.user?.id;
      solicitud.atendido_en = new Date();
    }

    if (req.body?.notaAdmin !== undefined) {
      solicitud.nota_admin = String(req.body.notaAdmin || '').trim();
      solicitud.atendido_por = req.user?.id;
      solicitud.atendido_en = new Date();
    }

    if (req.body?.fechaEmision !== undefined) {
      const fecha = normalizarFechaISO(req.body.fechaEmision);
      if (!fecha) {
        return res.status(400).json({ error: 'Fecha de emision invalida.' });
      }
      solicitud.fecha_emision = fecha;
    }

    const payloadActualizado = {
      ...solicitud.payload,
      ...(req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : {})
    };
    solicitud.payload = normalizarPayloadSolicitud(payloadActualizado, solicitud.tipo, {
      horario: Boolean(solicitud.payload?.horaInicio),
      asistencia: Boolean(solicitud.payload?.eventoFecha)
    });

    await solicitud.save();

    const solicitudActualizada = await ConstanciaSolicitud.findById(solicitud._id)
      .populate('alumno', 'nombres apellidos cedula categoria sede')
      .populate('solicitado_por', 'nombre email')
      .populate('atendido_por', 'nombre email')
      .lean();

    return res.json({ message: 'Solicitud actualizada.', solicitud: solicitudActualizada });
  } catch (err) {
    return res.status(400).json({ error: 'No se pudo actualizar la solicitud.', detalle: err.message });
  }
};

exports.generarConstanciaDesdeSolicitud = async (req, res) => {
  try {
    const { ConstanciaSolicitud } = await getTenantSolicitudModels(req);
    const solicitud = await ConstanciaSolicitud.findById(req.params.id);
    if (!solicitud) {
      return res.status(404).json({ error: 'Solicitud no encontrada.' });
    }

    req.body = {
      alumnoId: String(solicitud.alumno),
      alumnoIds: Array.isArray(solicitud.alumno_ids) ? solicitud.alumno_ids.map((id) => String(id)) : [],
      tipo: solicitud.tipo,
      fechaEmision: solicitud.fecha_emision,
      asistenciaPara: solicitud.payload?.asistenciaPara || 'atleta',
      eventoFecha: solicitud.payload?.eventoFecha || '',
      eventoFechaHasta: solicitud.payload?.eventoFechaHasta || '',
      eventoHoraDesde: solicitud.payload?.eventoHoraDesde || '',
      eventoHoraHasta: solicitud.payload?.eventoHoraHasta || '',
      eventoMotivo: solicitud.payload?.eventoMotivo || '',
      asistenciaTiempo: solicitud.payload?.asistenciaTiempo || 'pasado',
      diasEntrenamiento: Array.isArray(solicitud.payload?.diasEntrenamiento) ? solicitud.payload.diasEntrenamiento : [],
      horaInicio: solicitud.payload?.horaInicio || '',
      horaFin: solicitud.payload?.horaFin || ''
    };

    return constanciaController.generarConstancia(req, res);
  } catch (err) {
    return res.status(500).json({ error: 'No se pudo generar la constancia desde la solicitud.', detalle: err.message });
  }
};