const { randomUUID } = require('crypto');

const GLOBAL_LIMIT = 250;
const DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY_MS = 62 * DAY_MS;
const LEDGER_ID = 'recordatorios_whatsapp';

async function reservarEnvio(connection, { tenantId, representanteId, periodo, limite, fecha }) {
  tenantId = String(tenantId || '').trim().toLowerCase();
  if (!tenantId || tenantId === 'pruebas' || !representanteId || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(periodo)
      || !Number.isInteger(limite) || limite < 1 || limite > GLOBAL_LIMIT
      || (fecha !== undefined && (!(fecha instanceof Date) || Number.isNaN(fecha.getTime())))) {
    throw new Error('No se puede reservar el cupo de WhatsApp.');
  }
  const ledger = connection.collection('whatsapp_cupos');
  try {
    await ledger.updateOne({ _id: LEDGER_ID }, { $setOnInsert: { reservas: [] } }, { upsert: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
  }

  const reserva = { id: randomUUID(), tenantId, representanteId: String(representanteId) };
  const now = fecha === undefined ? '$$NOW' : { $literal: fecha };
  const currentPeriod = fecha === undefined
    ? { $dateToString: { date: now, format: '%Y-%m', timezone: 'America/Caracas' } }
    : { $literal: periodo };
  const recent = { $subtract: [now, DAY_MS] };
  const retained = { $subtract: [now, HISTORY_MS] };
  const newReservation = {
    $mergeObjects: [{ $literal: reserva }, { fecha: now, periodo: currentPeriod }]
  };
  const reservations = { $ifNull: ['$reservas', []] };
  const count = (condition) => ({
    $size: { $filter: { input: reservations, as: 'r', cond: condition } }
  });
  const result = await ledger.findOneAndUpdate(
    {
      _id: LEDGER_ID,
      $expr: {
        $and: [
          { $lt: [count({ $gt: ['$$r.fecha', recent] }), GLOBAL_LIMIT] },
          { $lt: [count({ $and: [
            { $gt: ['$$r.fecha', recent] }, { $eq: ['$$r.tenantId', { $literal: tenantId }] }
          ] }), limite] },
          { $eq: [count({ $and: [
            { $eq: ['$$r.tenantId', { $literal: tenantId }] },
            { $eq: ['$$r.representanteId', { $literal: String(representanteId) }] },
            { $eq: ['$$r.periodo', currentPeriod] }
          ] }), 0] }
        ]
      }
    },
    [{
      $set: {
        reservas: {
          $concatArrays: [
            { $filter: { input: reservations, as: 'r', cond: { $gte: ['$$r.fecha', retained] } } },
            [newReservation]
          ]
        },
        ultima_reserva: newReservation
      }
    }],
    { returnDocument: 'after', projection: { ultima_reserva: 1 } }
  );
  return result?.ultima_reserva || null;
}

async function obtenerConsumo(connection, tenantId, fecha) {
  const now = fecha === undefined ? '$$NOW' : { $literal: fecha };
  const recent = { $subtract: [now, DAY_MS] };
  const count = (condition) => ({
    $size: { $filter: { input: { $ifNull: ['$reservas', []] }, as: 'r', cond: condition } }
  });
  const [doc] = await connection.collection('whatsapp_cupos').aggregate([
    { $match: { _id: LEDGER_ID } },
    { $project: {
      global_24h: count({ $gt: ['$$r.fecha', recent] }),
      academia_24h: count({ $and: [
        { $gt: ['$$r.fecha', recent] }, { $eq: ['$$r.tenantId', { $literal: tenantId }] }
      ] })
    } }
  ]).toArray();
  return {
    global_24h: doc?.global_24h ?? 0,
    academia_24h: doc?.academia_24h ?? 0,
    limite_global_24h: GLOBAL_LIMIT
  };
}

async function obtenerReservasMes(connection, periodo) {
  const doc = await connection.collection('whatsapp_cupos').findOne(
    { _id: LEDGER_ID },
    { projection: { reservas: 1 } }
  );
  return (doc?.reservas || []).filter((item) => item.periodo === periodo);
}

module.exports = { GLOBAL_LIMIT, reservarEnvio, obtenerConsumo, obtenerReservasMes };
