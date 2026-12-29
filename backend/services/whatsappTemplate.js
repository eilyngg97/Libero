const TEMPLATE_NAME = 'recordatorio_mensual';

function normalizarTelefonoVenezolano(value) {
  const raw = String(value || '').trim();
  if (!/^\+?[\d\s().-]+$/.test(raw)) return null;
  const digits = raw.replace(/[^\d]/g, '');
  const normalized = digits.startsWith('0') ? `58${digits.slice(1)}`
    : (!raw.startsWith('+') && /^4(?:12|14|16|24|26)\d{7}$/.test(digits) ? `58${digits}` : digits);
  return /^584(?:12|14|16|24|26)\d{7}$/.test(normalized) ? normalized : null;
}

function periodoCaracas(fecha = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit'
  }).formatToParts(fecha);
  const get = (type) => parts.find((part) => part.type === type).value;
  return `${get('year')}-${get('month')}`;
}

function getWhatsAppConfig(env = process.env) {
  const phoneId = String(env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const token = String(env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const apiVersion = String(env.WHATSAPP_API_VERSION || '').trim();
  const language = String(env.WHATSAPP_TEMPLATE_LANGUAGE || '').trim();
  if (env.WHATSAPP_SEND_ENABLED !== 'true') {
    throw new Error('Los envios reales de WhatsApp estan desactivados.');
  }
  if (!/^\d+$/.test(phoneId) || !token || !/^v\d+\.\d+$/.test(apiVersion) || !/^[a-z]{2}(?:_[A-Z]{2})?$/.test(language)) {
    throw new Error('La configuracion de WhatsApp esta incompleta o es invalida.');
  }
  return { phoneId, token, apiVersion, language };
}

function buildTemplatePayload({ telefono, representante, academia, atleta, mes, anio, urlPortal, language }) {
  const normalized = normalizarTelefonoVenezolano(telefono);
  const month = Number(mes);
  const year = Number(anio);
  if (!normalized || !Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 1900) {
    throw new Error('Los datos del recordatorio no son validos.');
  }
  const fields = {
    nombre_representante: representante,
    nombre_academia: academia,
    nombre_atleta: atleta,
    mes_mensualidad: `${new Intl.DateTimeFormat('es-VE', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)))} ${year}`,
    url_portal: urlPortal
  };
  if (Object.values(fields).some((value) => typeof value !== 'string' || !value.trim() || /[\r\n\t]/.test(value))) {
    throw new Error('Faltan datos validos para la plantilla de WhatsApp.');
  }
  let url;
  try { url = new URL(urlPortal); } catch (_) { throw new Error('La URL del portal no es valida.'); }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('La URL del portal debe usar HTTPS.');
  }
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: normalized,
    type: 'template',
    template: {
      name: TEMPLATE_NAME,
      language: { code: language },
      components: [{
        type: 'body',
        parameters: Object.entries(fields).map(([parameter_name, text]) => ({
          type: 'text', parameter_name, text: text.trim()
        }))
      }]
    }
  };
}

async function sendTemplate(payload, config, fetchImpl = global.fetch) {
  const response = await fetchImpl(
    `https://graph.facebook.com/${config.apiVersion}/${config.phoneId}/messages`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000)
    }
  );
  const data = await response.json();
  if (!response.ok) {
    const error = new Error('Meta rechazo el mensaje de WhatsApp.');
    error.metaCode = Number.isInteger(data?.error?.code) ? data.error.code : null;
    error.isDefinitive = response.status >= 400 && response.status < 500 && response.status !== 408;
    throw error;
  }
  const id = data?.messages?.[0]?.id;
  if (typeof id !== 'string' || !id.trim()) {
    throw new Error('Meta no devolvio un identificador de mensaje.');
  }
  return id;
}

module.exports = {
  TEMPLATE_NAME, normalizarTelefonoVenezolano, periodoCaracas, getWhatsAppConfig,
  buildTemplatePayload, sendTemplate
};
