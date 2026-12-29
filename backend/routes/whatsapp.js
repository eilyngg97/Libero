const express = require('express');
const mongoose = require('mongoose');
const { createHmac } = require('crypto');
const { authMiddleware, rolMiddleware, superAdminMiddleware, permisoMiddleware } = require('../middleware/auth');
const { getJwtSigningSecret } = require('../config/secrets');
const { getTenantBusinessConnection } = require('../config/tenantBusinessConnection');
const { getTenantCoreConnection } = require('../config/tenantCoreConnection');
const { getTenantModel } = require('../services/tenantModelService');
const { normalizarTelefonoVenezolano, getWhatsAppConfig } = require('../services/whatsappTemplate');
const { obtenerConsumo } = require('../services/whatsappQuota');
const {
  assertTenantPermitido, preferenciaWhatsAppActiva, cargarAcademia, listarCandidatos, enviarCandidato
} = require('../services/whatsappReminder');

const router = express.Router();

router.use(authMiddleware, (req, res, next) => {
  if (process.env.MULTI_TENANT_MODE === 'true' && !req.authTokenTenantId) {
    return res.status(401).json({ error: 'Inicia sesion nuevamente para validar tu academia.' });
  }
  return next();
});

async function getModels(req) {
  const connection = await getTenantBusinessConnection(req.tenant || { tenantId: req.tenantId });
  return {
    Representante: getTenantModel(connection, 'Representante'),
    TenantConfig: getTenantModel(connection, 'TenantConfig')
  };
}

async function getRepresentante(Representante, userId) {
  const representantes = await Representante.find({ usuario: userId })
    .select('+notificaciones_whatsapp').limit(2).lean();
  if (representantes.length > 1) {
    const error = new Error('Hay mas de un representante asociado a esta cuenta.');
    error.status = 409;
    throw error;
  }
  return representantes[0] || null;
}

function telefonoEnmascarado(telefono) {
  return telefono ? `+58 ******${telefono.slice(-4)}` : null;
}

function revisionTelefono(representante, telefono) {
  if (!telefono) return null;
  return createHmac('sha256', getJwtSigningSecret())
    .update(`whatsapp-telefono-v1:${representante._id}:${telefono}`)
    .digest('hex');
}

router.get('/consentimiento', rolMiddleware('usuario'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const { Representante } = await getModels(req);
    const representante = await getRepresentante(Representante, req.user.id);
    if (!representante) return res.status(404).json({ error: 'No se encontro el representante.' });
    const telefono = normalizarTelefonoVenezolano(representante.telefono);
    return res.json({
      autorizado: preferenciaWhatsAppActiva(representante),
      telefono: telefonoEnmascarado(telefono),
      revision_telefono: revisionTelefono(representante, telefono)
    });
  } catch (error) {
    console.error('[WhatsApp] Error consultando consentimiento:', error.message);
    return res.status(error.status || 500).json({ error: error.status ? error.message : 'No se pudo consultar la autorizacion.' });
  }
});

router.put('/telefono', rolMiddleware('usuario'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (typeof req.body?.telefono !== 'string' || req.body.telefono.length > 32) {
    return res.status(400).json({ error: 'Indica un numero de telefono valido.' });
  }
  const telefono = normalizarTelefonoVenezolano(req.body.telefono);
  if (!telefono) {
    return res.status(422).json({ error: 'Ingresa un numero movil venezolano valido.' });
  }
  try {
    const { Representante } = await getModels(req);
    const representante = await getRepresentante(Representante, req.user.id);
    if (!representante) return res.status(404).json({ error: 'No se encontro el representante.' });
    const telefonoContacto = `+${telefono}`;
    if (representante.telefono === telefonoContacto) {
      return res.json({ autorizado: preferenciaWhatsAppActiva(representante), telefono: telefonoEnmascarado(telefono),
        revision_telefono: revisionTelefono(representante, telefono) });
    }
    const resultado = await Representante.updateOne(
      { _id: representante._id, usuario: req.user.id, telefono: representante.telefono ?? null },
      { $set: { telefono: telefonoContacto } }
    );
    if (!resultado.matchedCount) {
      return res.status(409).json({ error: 'El telefono cambio. Recarga la pagina antes de actualizarlo.' });
    }
    return res.json({ autorizado: false, telefono: telefonoEnmascarado(telefono),
      revision_telefono: revisionTelefono(representante, telefono) });
  } catch (error) {
    console.error('[WhatsApp] Error actualizando telefono:', error.message);
    return res.status(error.status || 500).json({ error: error.status ? error.message : 'No se pudo guardar el telefono.' });
  }
});

router.put('/consentimiento', rolMiddleware('usuario'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (typeof req.body?.autorizado !== 'boolean') {
    return res.status(400).json({ error: 'Indica si autorizas los mensajes de WhatsApp.' });
  }
  try {
    const { Representante } = await getModels(req);
    const representante = await getRepresentante(Representante, req.user.id);
    if (!representante) return res.status(404).json({ error: 'No se encontro el representante.' });
    const telefono = normalizarTelefonoVenezolano(representante.telefono);
    if (req.body.autorizado && !telefono) {
      return res.status(422).json({ error: 'El telefono registrado no es un movil venezolano valido. Actualizalo antes de autorizar.' });
    }
    if (req.body.autorizado && req.body.revision_telefono !== revisionTelefono(representante, telefono)) {
      return res.status(409).json({ error: 'El telefono cambio. Consulta el numero antes de autorizar.' });
    }
    const fecha = new Date();
    const actualizacion = await Representante.updateOne(
      { _id: representante._id, usuario: req.user.id, telefono: representante.telefono ?? null },
      {
        $set: {
          'notificaciones_whatsapp.autorizado': req.body.autorizado,
          'notificaciones_whatsapp.telefono': req.body.autorizado ? telefono : '',
          'notificaciones_whatsapp.actualizado_en': fecha
        },
        $push: {
          'notificaciones_whatsapp.historial': {
            autorizado: req.body.autorizado, fecha, usuario: req.user.id,
            telefono: req.body.autorizado ? telefono : ''
          }
        }
      }
    );
    if (!actualizacion.matchedCount) {
      return res.status(409).json({ error: 'El telefono cambio. Recarga la pagina antes de autorizar.' });
    }
    return res.json({ autorizado: req.body.autorizado });
  } catch (error) {
    console.error('[WhatsApp] Error actualizando consentimiento:', error.message);
    return res.status(error.status || 500).json({ error: error.status ? error.message : 'No se pudo guardar la autorizacion.' });
  }
});

router.get('/configuracion', superAdminMiddleware, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const { TenantConfig } = await getModels(req);
    const config = await TenantConfig.findOne({ key: 'default' }).select('whatsapp').lean();
    const core = await getTenantCoreConnection();
    const consumo = await obtenerConsumo(core, req.tenantId);
    return res.json({
      configuracion: config?.whatsapp || { habilitado: false, limite_24h: null, url_portal: '' },
      consumo,
      envios_reales_habilitados: process.env.WHATSAPP_SEND_ENABLED === 'true',
      academia_excluida: String(req.tenantId || '').trim().toLowerCase() === 'pruebas'
    });
  } catch (error) {
    console.error('[WhatsApp] Error consultando configuracion:', error.message);
    return res.status(500).json({ error: 'No se pudo consultar la configuracion de WhatsApp.' });
  }
});

router.put('/configuracion', superAdminMiddleware, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { habilitado, limite_24h: limite, url_portal: portal } = req.body || {};
  if (typeof habilitado !== 'boolean'
      || (limite !== null && (!Number.isInteger(limite) || limite < 1 || limite > 250))
      || typeof portal !== 'string') {
    return res.status(400).json({ error: 'La configuracion de WhatsApp no es valida.' });
  }
  const urlPortal = portal.trim();
  if (urlPortal) {
    try {
      const url = new URL(urlPortal);
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
        return res.status(400).json({ error: 'La URL del portal debe ser publica, usar HTTPS y no incluir credenciales ni parametros.' });
      }
    } catch (_) {
      return res.status(400).json({ error: 'La URL del portal no es valida.' });
    }
  }
  if (habilitado && (!limite || !urlPortal)) {
    return res.status(400).json({ error: 'Para habilitar la academia configura su cupo y URL del portal.' });
  }
  try {
    if (String(req.tenantId || '').trim().toLowerCase() === 'pruebas') {
      return res.status(403).json({ error: 'Esta academia no puede enviar mensajes de WhatsApp.' });
    }
    assertTenantPermitido(req.tenantId);
    const { TenantConfig } = await getModels(req);
    const config = await TenantConfig.findOneAndUpdate(
      { key: 'default' },
      { $set: { whatsapp: { habilitado, limite_24h: limite, url_portal: urlPortal }, updated_by: req.user.id } },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    ).select('whatsapp').lean();
    return res.json({ configuracion: config.whatsapp });
  } catch (error) {
    console.error('[WhatsApp] Error actualizando configuracion:', error.message);
    return res.status(500).json({ error: 'No se pudo guardar la configuracion de WhatsApp.' });
  }
});

router.get('/envios', permisoMiddleware('mensualidades.manage'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const core = await getTenantCoreConnection();
    const envios = await core.collection('whatsapp_envios')
      .find({ tenantId: req.tenantId }).sort({ fecha: -1 }).limit(50).toArray();
    return res.json({ envios });
  } catch (error) {
    console.error('[WhatsApp] Error consultando envios:', error.message);
    return res.status(500).json({ error: 'No se pudieron consultar los envios de WhatsApp.' });
  }
});

router.post('/recordatorios/:representanteId', permisoMiddleware('mensualidades.manage'), async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.representanteId)) {
    return res.status(400).json({ error: 'El representante no es valido.' });
  }
  if (process.env.WHATSAPP_SEND_ENABLED !== 'true') {
    return res.status(503).json({ error: 'Los envios reales de WhatsApp estan desactivados.' });
  }
  try {
    if (String(req.tenantId || '').trim().toLowerCase() === 'pruebas') {
      return res.status(403).json({ error: 'Esta academia no puede enviar mensajes de WhatsApp.' });
    }
    assertTenantPermitido(req.tenantId);
    getWhatsAppConfig();
    const academia = await cargarAcademia(req.tenant || { tenantId: req.tenantId });
    const candidatos = await listarCandidatos(academia);
    const candidato = candidatos.find((item) => String(item.representante._id) === req.params.representanteId);
    if (!candidato) {
      return res.status(409).json({ error: 'No hay mensualidades elegibles con autorizacion de WhatsApp vigente.' });
    }
    const resultado = await enviarCandidato(academia, candidato, { origen: 'manual', actorId: req.user.id });
    if (resultado.estado !== 'aceptado') return res.status(409).json(resultado);
    return res.status(202).json(resultado);
  } catch (error) {
    console.error('[WhatsApp] Error en recordatorio manual:', error.message);
    return res.status(503).json({ error: 'No se pudo enviar el recordatorio; revisa la configuracion y el registro de envios.' });
  }
});

module.exports = router;
