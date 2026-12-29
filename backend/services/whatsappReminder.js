const { getTenantBusinessConnection } = require('../config/tenantBusinessConnection');
const { getTenantCoreConnection } = require('../config/tenantCoreConnection');
const { getTenantModel } = require('./tenantModelService');
const { obtenerFechaCortePagoAlumnoMensualidad } = require('../controllers/mensualidadController');
const { GLOBAL_LIMIT, reservarEnvio, obtenerConsumo, obtenerReservasMes } = require('./whatsappQuota');
const {
  normalizarTelefonoVenezolano, periodoCaracas, getWhatsAppConfig, buildTemplatePayload, sendTemplate
} = require('./whatsappTemplate');

const ESTADOS = ['Pendiente', 'Insolvente'];

function assertTenantPermitido(tenantId) {
  if (!tenantId || String(tenantId).trim().toLowerCase() === 'pruebas') {
    throw new Error('Esta academia no esta habilitada para enviar mensajes de WhatsApp.');
  }
}

function preferenciaWhatsAppActiva(representante) {
  const preferencia = representante.notificaciones_whatsapp;
  if (!preferencia) return true;
  const telefono = normalizarTelefonoVenezolano(representante.telefono);
  return Boolean(telefono && preferencia.autorizado === true && preferencia.telefono === telefono);
}

function candidatoDesdeMensualidad(mensualidad) {
  const alumno = mensualidad?.id_alumno;
  const representante = alumno?.representante;
  const telefono = normalizarTelefonoVenezolano(representante?.telefono);
  if (!ESTADOS.includes(mensualidad?.estatus) || !alumno?._id || alumno.activo === false
      || alumno.dado_de_baja === true || !representante?._id || !telefono
      || !preferenciaWhatsAppActiva(representante)) return null;
  const vencimiento = obtenerFechaCortePagoAlumnoMensualidad(mensualidad, alumno);
  if (!vencimiento || Number.isNaN(vencimiento.getTime())) return null;
  return { mensualidad, alumno, representante, telefono, vencimiento };
}

function ordenarCandidatos(mensualidades) {
  const candidatos = mensualidades.map(candidatoDesdeMensualidad).filter(Boolean);
  candidatos.sort((a, b) => a.vencimiento - b.vencimiento
    || String(a.mensualidad._id).localeCompare(String(b.mensualidad._id)));
  const vistos = new Set();
  return candidatos.filter((candidato) => {
    const id = String(candidato.representante._id);
    if (vistos.has(id)) return false;
    vistos.add(id);
    return true;
  });
}

function queryMensualidades(Mensualidad, filter = {}) {
  return Mensualidad.find({ estatus: { $in: ESTADOS }, ...filter })
    .select('id_alumno estatus mes anio fecha_vencimiento').populate({
    path: 'id_alumno',
    select: 'nombres apellidos representante activo dado_de_baja dia_limite_personalizado',
    populate: {
      path: 'representante',
      select: 'nombres apellidos telefono +notificaciones_whatsapp'
    }
    }).lean();
}

async function cargarAcademia(tenant) {
  assertTenantPermitido(tenant?.tenantId);
  const connection = await getTenantBusinessConnection(tenant);
  const TenantConfig = getTenantModel(connection, 'TenantConfig');
  const config = await TenantConfig.findOne({ key: 'default' }).select('whatsapp').lean();
  const whatsapp = config?.whatsapp;
  if (!whatsapp?.habilitado || !Number.isInteger(whatsapp.limite_24h)
      || whatsapp.limite_24h < 1 || whatsapp.limite_24h > 250 || !whatsapp.url_portal) {
    throw new Error('La academia no tiene habilitado un cupo de WhatsApp valido.');
  }
  getTenantModel(connection, 'Alumno');
  getTenantModel(connection, 'Representante');
  return { tenant, connection, config: whatsapp, Mensualidad: getTenantModel(connection, 'Mensualidad') };
}

async function listarCandidatos(academia) {
  return ordenarCandidatos(await queryMensualidades(academia.Mensualidad));
}

async function enviarCandidato(academia, candidato, { origen = 'automatico', actorId = null } = {}) {
  assertTenantPermitido(academia.tenant.tenantId);
  const providerConfig = getWhatsAppConfig();
  academia = await cargarAcademia(academia.tenant);
  const actual = ordenarCandidatos(await queryMensualidades(academia.Mensualidad, {
    _id: candidato.mensualidad._id
  }))[0];
  if (!actual || String(actual.representante._id) !== String(candidato.representante._id)) {
    throw new Error('El recordatorio ya no cumple las condiciones de envio.');
  }
  const payload = buildTemplatePayload({
    telefono: actual.telefono,
    representante: `${actual.representante.nombres || ''} ${actual.representante.apellidos || ''}`.trim(),
    academia: String(academia.tenant.branding?.displayName || academia.tenant.nombre || '').trim(),
    atleta: `${actual.alumno.nombres || ''} ${actual.alumno.apellidos || ''}`.trim(),
    mes: actual.mensualidad.mes,
    anio: actual.mensualidad.anio,
    urlPortal: academia.config.url_portal,
    language: providerConfig.language
  });
  const core = await getTenantCoreConnection();
  const reserva = await reservarEnvio(core, {
    tenantId: academia.tenant.tenantId,
    representanteId: actual.representante._id,
    periodo: periodoCaracas(),
    limite: academia.config.limite_24h
  });
  if (!reserva) return { estado: 'sin_cupo_o_ya_enviado' };

  const logs = core.collection('whatsapp_envios');
  const registro = {
    _id: reserva.id,
    tenantId: academia.tenant.tenantId,
    representanteId: String(actual.representante._id),
    alumnoId: String(actual.alumno._id),
    mensualidadId: String(actual.mensualidad._id),
    periodo: reserva.periodo,
    fecha: reserva.fecha,
    origen,
    actorId: actorId ? String(actorId) : null,
    estado: 'reservado'
  };
  await logs.insertOne(registro);

  try {
    const verificado = ordenarCandidatos(await queryMensualidades(academia.Mensualidad, {
      _id: actual.mensualidad._id
    }))[0];
    if (!verificado || String(verificado.representante._id) !== registro.representanteId
        || verificado.telefono !== actual.telefono) {
      await logs.updateOne({ _id: registro._id }, { $set: { estado: 'cancelado', actualizadoEn: new Date() } });
      return { estado: 'cancelado', id: registro._id };
    }
    const messageId = await sendTemplate(payload, providerConfig);
    await logs.updateOne({ _id: registro._id }, {
      $set: { estado: 'aceptado', metaMessageId: messageId, actualizadoEn: new Date() }
    });
    return { estado: 'aceptado', id: registro._id, metaMessageId: messageId };
  } catch (error) {
    const estado = error.isDefinitive ? 'rechazado' : 'desconocido';
    await logs.updateOne({ _id: registro._id }, {
      $set: { estado, codigoMeta: error.metaCode || null, actualizadoEn: new Date() }
    });
    console.error(`[WhatsApp] Fallo de envio para tenant ${academia.tenant.tenantId}; estado=${estado}`);
    throw new Error(`No se pudo confirmar el envio de WhatsApp; estado=${estado}.`);
  }
}

async function procesarRecordatorios(tenants) {
  getWhatsAppConfig();
  const core = await getTenantCoreConnection();
  const reservas = await obtenerReservasMes(core, periodoCaracas());
  const yaReservados = new Set(reservas.map((item) => `${item.tenantId}:${item.representanteId}`));
  const academias = [];
  for (const tenant of tenants) {
    if (String(tenant.tenantId || '').trim().toLowerCase() === 'pruebas') continue;
    try {
      const academia = await cargarAcademia(tenant);
      academia.candidatos = (await listarCandidatos(academia)).filter((item) =>
        !yaReservados.has(`${tenant.tenantId}:${item.representante._id}`));
      academias.push(academia);
    } catch (error) {
      console.error(`[WhatsApp] Academia ${tenant.tenantId}: ${error.message}`);
    }
  }
  let enviados = 0;
  let cuposAgotados = false;
  let restantes = true;
  while (restantes) {
    restantes = false;
    for (const academia of academias) {
      const candidato = academia.candidatos.shift();
      if (!candidato) continue;
      restantes = true;
      try {
        const consumo = await obtenerConsumo(core, academia.tenant.tenantId);
        if (consumo.global_24h >= GLOBAL_LIMIT) return { enviados, cuposAgotados: true };
        if (consumo.academia_24h >= academia.config.limite_24h) {
          academia.candidatos = [];
          cuposAgotados = true;
          continue;
        }
        const resultado = await enviarCandidato(academia, candidato);
        if (resultado.estado === 'aceptado') enviados += 1;
      } catch (error) {
        console.error(`[WhatsApp] No se proceso un recordatorio de ${academia.tenant.tenantId}: ${error.message}`);
      }
    }
  }
  return { enviados, cuposAgotados };
}

module.exports = {
  assertTenantPermitido, preferenciaWhatsAppActiva, candidatoDesdeMensualidad, ordenarCandidatos, cargarAcademia,
  listarCandidatos, enviarCandidato, procesarRecordatorios
};
