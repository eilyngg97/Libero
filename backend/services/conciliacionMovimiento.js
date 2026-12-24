const { createHash } = require('crypto');
const jwt = require('jsonwebtoken');
const { getJwtSigningSecret, getJwtVerificationSecrets } = require('../config/secrets');

const errorConciliacion = (message) => Object.assign(new Error(message), { status: 409 });

function identificarMovimiento({ referencia, fecha, monto_bs, formato, descripcion }) {
  const ref = String(referencia || '').replace(/\D/g, '');
  const fechaValida = /^\d{4}-\d{2}-\d{2}$/.test(fecha || '')
    && !Number.isNaN(Date.parse(`${fecha}T00:00:00Z`))
    && new Date(`${fecha}T00:00:00Z`).toISOString().slice(0, 10) === fecha;
  if (!fechaValida || !Number.isFinite(monto_bs) || monto_bs <= 0) return null;
  if (formato === 'provincial') {
    const texto = String(descripcion || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ').trim().toUpperCase();
    if (!texto || !/\d/.test(texto)) return null;
    return createHash('sha256').update(JSON.stringify(['provincial', fecha, texto, monto_bs])).digest('hex');
  }
  if (ref.length < 6) return null;
  return createHash('sha256').update(`${fecha}:${ref.slice(-6)}`).digest('hex');
}

function revisionRegistro({ id, referencia, fecha, monto, telefono, cedula, actualizado }) {
  return createHash('sha256').update(JSON.stringify({ id: String(id), referencia: String(referencia || '').replace(/\D/g, ''),
    fecha: fecha || '', monto, telefono: String(telefono || '').trim(), cedula: String(cedula || '').trim(),
    actualizado: actualizado ? new Date(actualizado).toISOString() : '' })).digest('hex');
}

function crearPrueba(datos) {
  return jwt.sign({ ...datos, finalidad: 'conciliacion-bancaria' }, getJwtSigningSecret(), { expiresIn: '1h' });
}

function verificarPrueba(token, { tenant, actor, tipo, pagoId }) {
  let datos;
  for (const secret of getJwtVerificationSecrets()) {
    try {
      datos = jwt.verify(token, secret, { algorithms: ['HS256'] });
      break;
    } catch (error) {
      if (!(error instanceof jwt.JsonWebTokenError)) throw error;
    }
  }
  if (!datos || datos.finalidad !== 'conciliacion-bancaria' || datos.tenant !== tenant || datos.actor !== actor
    || datos.tipo !== tipo || datos.pagoId !== pagoId || !datos.banco || !datos.revision
    || !Object.prototype.hasOwnProperty.call(datos, 'fechaSistema')
    || (datos.fechaSistema !== null && typeof datos.fechaSistema !== 'string')
    || identificarMovimiento(datos.movimiento || {}) !== datos.huella
    || (datos.claveReferencia && identificarMovimiento({ referencia: datos.referenciaSistema,
      fecha: datos.movimiento.fecha, monto_bs: datos.movimiento.monto_bs }) !== datos.claveReferencia)) {
    throw errorConciliacion('La conciliacion cambio o vencio. Procesa nuevamente el archivo.');
  }
  return datos;
}

module.exports = { identificarMovimiento, revisionRegistro, crearPrueba, verificarPrueba, errorConciliacion };
