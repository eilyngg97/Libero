process.env.JWT_SECRET_CURRENT = 'birthday-reminder-test-secret';
const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');

const mockData = {};
const mockUpdate = jest.fn();
jest.mock('../config/tenantBusinessConnection', () => ({
  getTenantBusinessConnection: jest.fn(async (tenant) => tenant)
}));
jest.mock('../services/tenantFallbackService', () => ({
  resolveRequestTenantId: (req) => req.tenant.tenantId
}));
jest.mock('../services/tenantModelService', () => ({
  getTenantModel: (connection, name) => {
    const data = mockData[connection.tenantId];
    const query = (resolve) => ({
      select() { return this; },
      populate() { return this; },
      lean: async () => {
        if (data.failure === name) throw new Error('Fallo de consulta de prueba');
        return resolve();
      }
    });
    if (name === 'User') return {
      findById: (id) => query(() => data.users[id] ? { ...data.users[id] } : null),
      findOneAndUpdate: (filter, update, options) => {
        mockUpdate(filter, update, options);
        return query(() => {
          const user = data.users[filter._id];
          const limite = filter.$or.find((item) => item.recordatorio_cumpleanos_fecha.$lt)?.recordatorio_cumpleanos_fecha.$lt;
          if (!user || (user.recordatorio_cumpleanos_fecha !== undefined && !(user.recordatorio_cumpleanos_fecha < limite))) return null;
          Object.assign(user, update.$set);
          return { _id: filter._id };
        });
      }
    };
    return {
      find: (filter) => query(() => data[name].filter((person) =>
        Object.entries(filter).every(([key, condition]) => person[key] !== condition.$ne)))
    };
  }
}));

const app = express();
app.use((req, res, next) => {
  req.tenantId = req.headers['x-test-tenant'] || 'alfa';
  req.tenant = { tenantId: req.tenantId };
  next();
});
app.use('/cumpleaneros', require('../routes/cumpleaneros'));

function consultar({ id = 'admin1', rol = 'admin', tenantId = 'alfa', permisos = [] } = {}) {
  const token = jwt.sign({ id, rol, tenantId, permisos }, process.env.JWT_SECRET_CURRENT);
  return request(app).post('/cumpleaneros/recordatorio-dia')
    .set('Authorization', `Bearer ${token}`).set('x-test-tenant', tenantId);
}

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  jest.setSystemTime(new Date('2026-12-02T23:00:00Z'));
  mockUpdate.mockClear();
  for (const tenant of ['alfa', 'beta']) {
    mockData[tenant] = {
      users: { admin1: {}, admin2: {} },
      Alumno: [
        { _id: 'a1', nombres: 'Ana', apellidos: 'QA', fecha_nacimiento: '2010-12-02T00:00:00Z', sede: { nombre: 'Centro' }, cedula: 'privada' },
        { _id: 'a2', nombres: 'Luis', apellidos: 'QA', fecha_nacimiento: '2011-12-03T00:00:00Z' },
        { _id: 'a3', nombres: 'Baja', apellidos: 'QA', fecha_nacimiento: '2010-12-02T00:00:00Z', dado_de_baja: true },
        { _id: 'a4', nombres: 'Inactivo', apellidos: 'QA', fecha_nacimiento: '2010-12-02T00:00:00Z', activo: false }
      ],
      Entrenador: [
        { _id: 'e1', nombre: 'Pedro', apellido: 'QA', fecha_nacimiento: '1990-12-02T00:00:00Z', sedes_staff: [{ nombre: 'Norte' }], salario: 100 },
        { _id: 'e2', nombre: 'Inactivo', fecha_nacimiento: '1990-12-02T00:00:00Z', estado: 'inactivo' }
      ]
    };
  }
});
afterEach(() => jest.useRealTimers());

test.each(['admin', 'super_admin', 'admin_dos', 'coordinador'])('muestra cumpleaneros activos de hoy y registra el aviso para %s', async (rol) => {
  const result = await consultar({ rol, permisos: ['alumnos.view', 'entrenadores.view'] });
  expect(result.status).toBe(200);
  expect(result.body).toEqual({
    fecha: '2026-12-02', tenantId: 'alfa',
    cumpleaneros: [
      { id: 'a1', nombre: 'Ana QA', foto: '', sede: 'Centro', tipo: 'alumno' },
      { id: 'e1', nombre: 'Pedro QA', foto: '', sede: 'Norte', tipo: 'entrenador' }
    ]
  });
  expect(mockData.alfa.users.admin1.recordatorio_cumpleanos_fecha).toBe('2026-12-02');
});

test.each(['admin', 'admin_dos'])('no se repite el mismo dia y cada usuario y academia recibe su propio aviso como %s', async (rol) => {
  const permisos = ['alumnos.view', 'entrenadores.view'];
  expect((await consultar({ rol, permisos })).body.cumpleaneros).toHaveLength(2);
  expect((await consultar({ rol, permisos })).body.cumpleaneros).toEqual([]);
  expect((await consultar({ id: 'admin2', rol, permisos })).body.cumpleaneros).toHaveLength(2);
  expect((await consultar({ tenantId: 'beta', rol, permisos })).body.cumpleaneros).toHaveLength(2);
});

test('solo una consulta simultanea registra y devuelve el aviso', async () => {
  const responses = await Promise.all([consultar(), consultar()]);
  expect(responses.map((res) => res.body.cumpleaneros.length).sort()).toEqual([0, 2]);
  expect(mockUpdate.mock.calls[0][0]).toMatchObject({
    _id: 'admin1', $or: [{ recordatorio_cumpleanos_fecha: { $exists: false } }, { recordatorio_cumpleanos_fecha: { $lt: '2026-12-02' } }]
  });
});

test('usa el dia de Caracas y los cumpleaños como fechas de calendario, y vuelve a avisar al dia siguiente', async () => {
  jest.setSystemTime(new Date('2026-12-03T02:00:00Z'));
  expect((await consultar()).body).toMatchObject({ fecha: '2026-12-02', cumpleaneros: [expect.objectContaining({ id: 'a1' }), expect.objectContaining({ id: 'e1' })] });
  jest.setSystemTime(new Date('2026-12-03T04:01:00Z'));
  expect((await consultar()).body).toMatchObject({ fecha: '2026-12-03', cumpleaneros: [expect.objectContaining({ id: 'a2' })] });
});

test('si no hay cumpleaños no muestra ni consume el recordatorio', async () => {
  mockData.alfa.Alumno = [];
  mockData.alfa.Entrenador = [];
  expect((await consultar()).body.cumpleaneros).toEqual([]);
  expect(mockUpdate).not.toHaveBeenCalled();
});

test('informa los errores de consulta sin consumir el aviso', async () => {
  const logger = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    mockData.alfa.failure = 'Alumno';
    const result = await consultar();
    expect(result.status).toBe(500);
    expect(result.body.error).toMatch(/No se pudo consultar/);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(logger).toHaveBeenCalled();
  } finally {
    logger.mockRestore();
  }
});

test.each(['usuario', 'entrenador', 'staff'])('rechaza consultas de %s', async (rol) => {
  expect((await consultar({ rol })).status).toBe(403);
  expect(mockUpdate).not.toHaveBeenCalled();
});

test.each([
  ['admin_dos', []],
  ['admin_dos', ['alumnos.view']],
  ['coordinador', ['entrenadores.view']],
  ['usuario', ['alumnos.view', 'entrenadores.view']],
  ['entrenador', ['alumnos.view', 'entrenadores.view']]
])('rechaza consultas de %s con permisos insuficientes o perfil restringido: %j', async (rol, permisos) => {
  const result = await consultar({ rol, permisos });
  expect(result.status).toBe(403);
  expect(result.body.cumpleaneros).toBeUndefined();
  expect(mockUpdate).not.toHaveBeenCalled();
  expect(mockData.alfa.users.admin1.recordatorio_cumpleanos_fecha).toBeUndefined();
});

test('un rol personalizado no puede consumir ni consultar el aviso de otra academia', async () => {
  const token = jwt.sign({
    id: 'admin1', rol: 'admin_dos', tenantId: 'alfa', permisos: ['alumnos.view', 'entrenadores.view']
  }, process.env.JWT_SECRET_CURRENT);
  const result = await request(app).post('/cumpleaneros/recordatorio-dia')
    .set('Authorization', `Bearer ${token}`).set('x-test-tenant', 'beta');
  expect(result.status).toBe(403);
  expect(result.body.cumpleaneros).toBeUndefined();
  expect(mockUpdate).not.toHaveBeenCalled();
});

test('requiere autenticacion y no acepta usuarios inexistentes', async () => {
  expect((await request(app).post('/cumpleaneros/recordatorio-dia')).status).toBe(401);
  expect((await consultar({ id: 'inexistente' })).status).toBe(404);
});
