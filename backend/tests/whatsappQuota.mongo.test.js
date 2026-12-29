const mongoose = require('mongoose');
const { reservarEnvio, obtenerConsumo } = require('../services/whatsappQuota');

const suite = process.env.RUN_MONGO_WHATSAPP_TESTS === '1' ? describe : describe.skip;

suite('cupos WhatsApp atomicos en base temporal', () => {
  let connection;
  const dbName = `libero_qa_whatsapp_${Date.now()}_${process.pid}`;
  const fecha = new Date('2026-12-01T13:00:00Z');
  jest.setTimeout(60000);

  beforeAll(async () => {
    const port = process.env.MONGO_TEST_PORT || '27017';
    connection = await mongoose.createConnection(`mongodb://127.0.0.1:${port}/${dbName}`, {
      serverSelectionTimeoutMS: 5000
    }).asPromise();
  });
  afterAll(async () => {
    if (connection) {
      try { await connection.dropDatabase(); } finally { await connection.close(); }
    }
  });
  beforeEach(async () => {
    await connection.collection('whatsapp_cupos').deleteMany({});
  });

  test('no supera 250 con reservas simultaneas y libera al cumplirse 24 horas', async () => {
    const results = await Promise.all(Array.from({ length: 270 }, (_, i) => reservarEnvio(connection, {
      tenantId: 'alfa', representanteId: `rep-${i}`, periodo: '2026-12', limite: 250, fecha
    })));
    expect(results.filter(Boolean)).toHaveLength(250);
    expect(await obtenerConsumo(connection, 'alfa', fecha)).toMatchObject({ global_24h: 250, academia_24h: 250 });
    expect(await reservarEnvio(connection, {
      tenantId: 'beta', representanteId: 'otro', periodo: '2026-12', limite: 250, fecha
    })).toBeNull();
    const siguiente = new Date(fecha.getTime() + 24 * 60 * 60 * 1000);
    expect(await reservarEnvio(connection, {
      tenantId: 'beta', representanteId: 'otro', periodo: '2026-12', limite: 250, fecha: siguiente
    })).not.toBeNull();
  });

  test('respeta cupos individuales y evita duplicados mensuales', async () => {
    const reserve = (tenantId, representanteId, periodo = '2026-12') => reservarEnvio(connection, {
      tenantId, representanteId, periodo, limite: 2, fecha
    });
    expect(await reserve('alfa', 'uno')).not.toBeNull();
    expect(await reserve('alfa', 'uno')).toBeNull();
    expect(await reserve('alfa', 'dos')).not.toBeNull();
    expect(await reserve('alfa', 'tres')).toBeNull();
    expect(await reserve('beta', 'uno')).not.toBeNull();
    await expect(reserve('pruebas', 'otro')).rejects.toThrow();
  });
});
