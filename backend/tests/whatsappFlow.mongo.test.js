process.env.JWT_SECRET_CURRENT = 'whatsapp-flow-test-secret';
process.env.MULTI_TENANT_MODE = 'true';
jest.mock('../config/tenantBusinessConnection', () => ({ getTenantBusinessConnection: jest.fn() }));
jest.mock('../config/tenantCoreConnection', () => ({ getTenantCoreConnection: jest.fn() }));

const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const { getTenantBusinessConnection } = require('../config/tenantBusinessConnection');
const { getTenantCoreConnection } = require('../config/tenantCoreConnection');
const { getTenantModel } = require('../services/tenantModelService');
const { cargarAcademia, listarCandidatos, procesarRecordatorios } = require('../services/whatsappReminder');

const suite = process.env.RUN_MONGO_WHATSAPP_TESTS === '1' ? describe : describe.skip;

suite('consentimiento y envios WhatsApp con proveedor simulado', () => {
  const dbName = `libero_qa_whatsapp_flow_${Date.now()}_${process.pid}`;
  const userId = new mongoose.Types.ObjectId();
  const adminId = new mongoose.Types.ObjectId();
  const originalFetch = global.fetch;
  let connection;
  let connectionBeta;
  let models;
  let modelsBeta;
  let representante;
  let app;
  jest.setTimeout(30000);

  const token = (rol = 'usuario', tenantId = 'alfa') => jwt.sign({
    id: String(rol === 'usuario' ? userId : adminId), rol, ...(tenantId ? { tenantId } : {})
  }, process.env.JWT_SECRET_CURRENT);
  const api = (method, path, rol = 'usuario', tenant = 'alfa', tokenTenant = tenant) => request(app)[method](path)
    .set('x-test-tenant', tenant).set('Authorization', `Bearer ${token(rol, tokenTenant)}`);
  const autorizar = async (tenant = 'alfa') => {
    const consulta = await api('get', '/whatsapp/consentimiento', 'usuario', tenant);
    return api('put', '/whatsapp/consentimiento', 'usuario', tenant)
      .send({ autorizado: true, revision_telefono: consulta.body.revision_telefono });
  };

  beforeAll(async () => {
    const port = process.env.MONGO_TEST_PORT || '27017';
    connection = await mongoose.createConnection(`mongodb://127.0.0.1:${port}/${dbName}`, {
      serverSelectionTimeoutMS: 5000
    }).asPromise();
    connectionBeta = await mongoose.createConnection(`mongodb://127.0.0.1:${port}/${dbName}_beta`, {
      serverSelectionTimeoutMS: 5000
    }).asPromise();
    getTenantBusinessConnection.mockImplementation(async (tenant) => tenant.tenantId === 'beta' ? connectionBeta : connection);
    getTenantCoreConnection.mockResolvedValue(connection);
    models = Object.fromEntries(['Representante', 'Alumno', 'Mensualidad', 'TenantConfig']
      .map((name) => [name, getTenantModel(connection, name)]));
    modelsBeta = Object.fromEntries(['Representante', 'Alumno', 'Mensualidad', 'TenantConfig']
      .map((name) => [name, getTenantModel(connectionBeta, name)]));
    app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.tenantId = req.headers['x-test-tenant'] || 'alfa';
      req.tenant = { tenantId: req.tenantId, nombre: 'Academia Alfa' };
      next();
    });
    app.use('/whatsapp', require('../routes/whatsapp'));
  });
  afterAll(async () => {
    global.fetch = originalFetch;
    if (connection) {
      try { await connection.dropDatabase(); } finally { await connection.close(); }
    }
    if (connectionBeta) {
      try { await connectionBeta.dropDatabase(); } finally { await connectionBeta.close(); }
    }
  });
  beforeEach(async () => {
    await Promise.all(Object.values(models).map((model) => model.deleteMany({})));
    await Promise.all(Object.values(modelsBeta).map((model) => model.deleteMany({})));
    await connection.collection('whatsapp_cupos').deleteMany({});
    await connection.collection('whatsapp_envios').deleteMany({});
    delete process.env.WHATSAPP_SEND_ENABLED;
    global.fetch = jest.fn();
    representante = await models.Representante.create({
      nombres: 'Ana', apellidos: 'Perez', cedula: 'test-1', telefono: '04141234567', usuario: userId
    });
  });
  afterEach(() => {
    delete process.env.WHATSAPP_SEND_ENABLED;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.WHATSAPP_API_VERSION;
    delete process.env.WHATSAPP_TEMPLATE_LANGUAGE;
  });

  test('activa la preferencia por defecto y la invalida si cambia el telefono', async () => {
    const initial = await api('get', '/whatsapp/consentimiento');
    expect(initial.status).toBe(200);
    expect(initial.body).toEqual({ autorizado: true, telefono: '+58 ******4567', revision_telefono: expect.any(String) });
    expect((await autorizar()).body.autorizado).toBe(true);
    const stored = await models.Representante.findById(representante._id).select('+notificaciones_whatsapp').lean();
    expect(stored.notificaciones_whatsapp).toMatchObject({
      autorizado: true, telefono: '584141234567', historial: [{ autorizado: true }]
    });
    expect((await models.Representante.findById(representante._id).lean()).notificaciones_whatsapp).toBeUndefined();
    await models.Representante.updateOne({ _id: representante._id }, { $set: { telefono: '04161234567' } });
    expect((await api('get', '/whatsapp/consentimiento')).body.autorizado).toBe(false);
    await models.Representante.updateOne({ _id: representante._id }, { $set: { telefono: '04141234567' } });
    expect((await api('get', '/whatsapp/consentimiento')).body.autorizado).toBe(false);
    expect((await api('put', '/whatsapp/consentimiento').send({ autorizado: false })).body.autorizado).toBe(false);
    const revoked = await models.Representante.findById(representante._id).select('+notificaciones_whatsapp').lean();
    expect(revoked.notificaciones_whatsapp.historial).toHaveLength(2);
  });

  test('respeta la desactivacion explicita, incluso despues de volver a consultar', async () => {
    expect((await api('get', '/whatsapp/consentimiento')).body.autorizado).toBe(true);
    expect((await api('put', '/whatsapp/consentimiento').send({ autorizado: false })).body.autorizado).toBe(false);
    expect((await api('get', '/whatsapp/consentimiento')).body.autorizado).toBe(false);
    const stored = await models.Representante.findById(representante._id).select('+notificaciones_whatsapp').lean();
    expect(stored.notificaciones_whatsapp.historial).toMatchObject([{ autorizado: false }]);
  });

  test('un cambio de telefono guardado con save invalida el consentimiento y conserva la auditoria', async () => {
    await autorizar();
    const doc = await models.Representante.findById(representante._id);
    doc.telefono = '04161234567';
    await doc.save();
    const actual = await models.Representante.findById(representante._id).select('+notificaciones_whatsapp').lean();
    expect(actual.notificaciones_whatsapp.autorizado).toBe(false);
    expect(actual.notificaciones_whatsapp.historial).toHaveLength(1);
    doc.nombres = 'Ana Actualizada';
    await doc.save();
    doc.telefono = '04141234567';
    await doc.save();
    expect((await api('get', '/whatsapp/consentimiento')).body.autorizado).toBe(false);
  });

  test('un cambio de cuenta no transfiere el consentimiento previo', async () => {
    await autorizar();
    await models.Representante.updateOne({ _id: representante._id }, { $set: { usuario: new mongoose.Types.ObjectId() } });
    await models.Representante.updateOne({ _id: representante._id }, { $set: { usuario: userId } });
    expect((await api('get', '/whatsapp/consentimiento')).body.autorizado).toBe(false);
  });

  test('el representante actualiza su teléfono, agrega el código y vuelve a autorizar expresamente', async () => {
    await autorizar();
    const invalid = await api('put', '/whatsapp/telefono').send({ telefono: '123' });
    expect(invalid.status).toBe(422);
    expect((await api('get', '/whatsapp/consentimiento')).body.autorizado).toBe(true);

    const changed = await api('put', '/whatsapp/telefono').send({ telefono: '416 123 4567' });
    expect(changed.status).toBe(200);
    expect(changed.body).toEqual({ autorizado: false, telefono: '+58 ******4567', revision_telefono: expect.any(String) });
    const stored = await models.Representante.findById(representante._id).select('+notificaciones_whatsapp').lean();
    expect(stored.telefono).toBe('+584161234567');
    expect(stored.notificaciones_whatsapp.autorizado).toBe(false);
    expect(stored.notificaciones_whatsapp.historial).toHaveLength(1);
    expect((await api('get', '/whatsapp/consentimiento')).body.autorizado).toBe(false);
    expect((await autorizar()).body.autorizado).toBe(true);
    const same = await api('put', '/whatsapp/telefono').send({ telefono: '+58 416 123 4567' });
    expect(same.body.autorizado).toBe(true);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('no autoriza un teléfono distinto aunque tenga los mismos cuatro dígitos finales', async () => {
    const initial = await api('get', '/whatsapp/consentimiento');
    const changed = await api('put', '/whatsapp/telefono').send({ telefono: '04161234567' });
    expect(changed.body.telefono).toBe(initial.body.telefono);
    expect(changed.body.revision_telefono).not.toBe(initial.body.revision_telefono);
    const stale = await api('put', '/whatsapp/consentimiento')
      .send({ autorizado: true, revision_telefono: initial.body.revision_telefono });
    expect(stale.status).toBe(409);
    expect((await api('get', '/whatsapp/consentimiento')).body.autorizado).toBe(false);
    expect((await autorizar()).body.autorizado).toBe(true);
  });

  test('un teléfono ausente se puede agregar sin autorizar mensajes y exige acceso de su propietario', async () => {
    await models.Representante.updateOne({ _id: representante._id }, { $unset: { telefono: '' } });
    expect((await api('put', '/whatsapp/telefono', 'admin').send({ telefono: '04141234567' })).status).toBe(403);
    expect((await api('put', '/whatsapp/telefono', 'usuario', 'alfa', 'beta').send({ telefono: '04141234567' })).status).toBe(403);
    const result = await api('put', '/whatsapp/telefono').send({ telefono: '0414 123 4567' });
    expect(result.body).toEqual({ autorizado: false, telefono: '+58 ******4567', revision_telefono: expect.any(String) });
    expect((await models.Representante.findById(representante._id)).telefono).toBe('+584141234567');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('rechaza telefono invalido, token sin academia o de otra academia y evita envios desactivados', async () => {
    await models.Representante.updateOne({ _id: representante._id }, { $set: { telefono: '123' } });
    expect((await api('put', '/whatsapp/consentimiento').send({ autorizado: true })).status).toBe(422);
    expect((await api('get', '/whatsapp/consentimiento', 'usuario', 'alfa', null)).status).toBe(401);
    expect((await api('get', '/whatsapp/consentimiento', 'usuario', 'alfa', 'beta')).status).toBe(403);
    expect((await api('post', `/whatsapp/recordatorios/${representante._id}`, 'admin')).status).toBe(503);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('solo super_admin configura el cupo y pruebas permanece bloqueada', async () => {
    const config = { habilitado: true, limite_24h: 2, url_portal: 'https://alfa.example' };
    expect((await api('put', '/whatsapp/configuracion', 'admin').send(config)).status).toBe(403);
    expect((await api('put', '/whatsapp/configuracion', 'super_admin', 'pruebas').send(config)).status).toBe(403);
    expect((await api('put', '/whatsapp/configuracion', 'super_admin').send(config)).status).toBe(200);
    const response = await api('get', '/whatsapp/configuracion', 'super_admin');
    expect(response.body.configuracion).toMatchObject(config);
    expect(response.body.envios_reales_habilitados).toBe(false);
  });

  test('el consentimiento es independiente entre bases de academias', async () => {
    await modelsBeta.Representante.create({
      nombres: 'Bea', apellidos: 'Perez', cedula: 'test-2', telefono: '04261234567', usuario: userId
    });
    await api('put', '/whatsapp/consentimiento', 'usuario', 'alfa').send({ autorizado: false });
    expect((await api('get', '/whatsapp/consentimiento', 'usuario', 'alfa')).body.autorizado).toBe(false);
    const beta = await api('get', '/whatsapp/consentimiento', 'usuario', 'beta');
    expect(beta.body).toEqual({ autorizado: true, telefono: '+58 ******4567', revision_telefono: expect.any(String) });
  });

  test('selecciona la cuota mas antigua y evita duplicados concurrentes con Meta simulada', async () => {
    process.env.WHATSAPP_SEND_ENABLED = 'true';
    process.env.WHATSAPP_PHONE_NUMBER_ID = '123';
    process.env.WHATSAPP_ACCESS_TOKEN = 'fake';
    process.env.WHATSAPP_API_VERSION = 'v22.0';
    process.env.WHATSAPP_TEMPLATE_LANGUAGE = 'es';
    global.fetch.mockResolvedValue({ ok: true, json: async () => ({ messages: [{ id: 'wamid.fake' }] }) });
    await autorizar();
    await api('put', '/whatsapp/configuracion', 'super_admin')
      .send({ habilitado: true, limite_24h: 2, url_portal: 'https://alfa.example' });
    for (const [nombre, dia] of [['Posterior', 20], ['Anterior', 5]]) {
      const alumno = await models.Alumno.create({
        nombres: nombre, apellidos: 'Perez', fecha_inicio_cobro: new Date('2026-01-01'),
        sede: new mongoose.Types.ObjectId(), representante: representante._id, dia_limite_personalizado: dia
      });
      await models.Mensualidad.create({
        id_alumno: alumno._id, mes: 12, anio: 2026, monto_esperado: 10,
        fecha_vencimiento: new Date('2026-12-25'), estatus: 'Pendiente'
      });
    }
    const academia = await cargarAcademia({ tenantId: 'alfa', nombre: 'Academia Alfa' });
    expect((await listarCandidatos(academia))[0].alumno.nombres).toBe('Anterior');
    const results = await Promise.all([
      api('post', `/whatsapp/recordatorios/${representante._id}`, 'admin'),
      api('post', `/whatsapp/recordatorios/${representante._id}`, 'admin')
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([202, 409]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(payload.template.components[0].parameters.find((p) => p.parameter_name === 'nombre_atleta').text)
      .toBe('Anterior Perez');
    const logs = await api('get', '/whatsapp/envios', 'admin');
    expect(logs.body.envios).toHaveLength(1);
    expect(logs.body.envios[0]).toMatchObject({ tenantId: 'alfa', estado: 'aceptado', metaMessageId: 'wamid.fake' });
    expect((await api('get', '/whatsapp/envios', 'admin', 'beta')).body.envios).toHaveLength(0);
    expect((await api('post', `/whatsapp/recordatorios/${representante._id}`, 'admin', 'pruebas')).status).toBe(403);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  test('una respuesta de red incierta queda registrada y no se reintenta', async () => {
    process.env.WHATSAPP_SEND_ENABLED = 'true';
    process.env.WHATSAPP_PHONE_NUMBER_ID = '123';
    process.env.WHATSAPP_ACCESS_TOKEN = 'fake';
    process.env.WHATSAPP_API_VERSION = 'v22.0';
    process.env.WHATSAPP_TEMPLATE_LANGUAGE = 'es';
    global.fetch.mockRejectedValue(new Error('timeout simulado'));
    await autorizar();
    await api('put', '/whatsapp/configuracion', 'super_admin')
      .send({ habilitado: true, limite_24h: 2, url_portal: 'https://alfa.example' });
    const alumno = await models.Alumno.create({
      nombres: 'Atleta', apellidos: 'Perez', fecha_inicio_cobro: new Date('2026-01-01'),
      sede: new mongoose.Types.ObjectId(), representante: representante._id
    });
    await models.Mensualidad.create({
      id_alumno: alumno._id, mes: 12, anio: 2026, monto_esperado: 10,
      fecha_vencimiento: new Date('2026-12-05'), estatus: 'Insolvente'
    });
    const logger = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await api('post', `/whatsapp/recordatorios/${representante._id}`, 'admin')).status).toBe(503);
      expect((await api('post', `/whatsapp/recordatorios/${representante._id}`, 'admin')).status).toBe(409);
      expect(global.fetch).toHaveBeenCalledTimes(1);
      const logs = await api('get', '/whatsapp/envios', 'admin');
      expect(logs.body.envios[0].estado).toBe('desconocido');
    } finally { logger.mockRestore(); }
  });

  test('el procesamiento reparte turnos entre academias y excluye pruebas', async () => {
    process.env.WHATSAPP_SEND_ENABLED = 'true';
    process.env.WHATSAPP_PHONE_NUMBER_ID = '123';
    process.env.WHATSAPP_ACCESS_TOKEN = 'fake';
    process.env.WHATSAPP_API_VERSION = 'v22.0';
    process.env.WHATSAPP_TEMPLATE_LANGUAGE = 'es';
    global.fetch.mockResolvedValue({ ok: true, json: async () => ({ messages: [{ id: 'wamid.fake' }] }) });
    await modelsBeta.Representante.create({
      nombres: 'Bea', apellidos: 'Perez', cedula: 'test-2', telefono: '04261234567', usuario: userId
    });
    for (const [tenant, tenantModels] of [['alfa', models], ['beta', modelsBeta]]) {
      await autorizar(tenant);
      await api('put', '/whatsapp/configuracion', 'super_admin', tenant)
        .send({ habilitado: true, limite_24h: 1, url_portal: 'https://academia.example' });
      const rep = await tenantModels.Representante.findOne({ usuario: userId });
      for (const mes of [10, 11]) {
        const alumno = await tenantModels.Alumno.create({
          nombres: `Atleta${mes}`, apellidos: 'Perez', fecha_inicio_cobro: new Date('2026-01-01'),
          sede: new mongoose.Types.ObjectId(), representante: rep._id
        });
        await tenantModels.Mensualidad.create({
          id_alumno: alumno._id, mes, anio: 2026, monto_esperado: 10,
          fecha_vencimiento: new Date(`2026-${mes}-05`), estatus: 'Insolvente'
        });
      }
    }
    getTenantBusinessConnection.mockClear();
    const resultado = await procesarRecordatorios([
      { tenantId: 'alfa', nombre: 'Alfa' },
      { tenantId: 'beta', nombre: 'Beta' },
      { tenantId: 'pruebas', nombre: 'Pruebas' }
    ]);
    expect(resultado.enviados).toBe(2);
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(global.fetch.mock.calls.map((call) => JSON.parse(call[1].body).template.components[0].parameters
      .find((parameter) => parameter.parameter_name === 'nombre_academia').text)).toEqual(['Alfa', 'Beta']);
    expect(getTenantBusinessConnection.mock.calls.some(([tenant]) => tenant.tenantId === 'pruebas')).toBe(false);
  });
});
