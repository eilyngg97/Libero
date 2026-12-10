const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../config/secrets', () => ({ getJwtVerificationSecrets: () => ['wrapped-test-only'] }));
jest.mock('../config/tenantBusinessConnection', () => ({
  getTenantBusinessConnection: jest.fn(async (tenant) => ({ tenantId: tenant.tenantId }))
}));
jest.mock('../services/tenantModelService', () => ({ getTenantModel: jest.fn() }));

const { getTenantModel } = require('../services/tenantModelService');
const { getTenantBusinessConnection } = require('../config/tenantBusinessConnection');
const app = express();
app.use((req, res, next) => {
  req.tenantId = req.headers['x-test-tenant'] || 'academia-a';
  req.tenant = { tenantId: req.tenantId, branding: { displayName: req.tenantId } };
  next();
});
app.use('/api/wrapped', require('../routes/wrapped'));

function token(tenantId = 'academia-a', permisos = ['dashboard.stats']) {
  return `Bearer ${jwt.sign({ tenantId, rol: 'staff', permisos }, 'wrapped-test-only')}`;
}

let alumnos;
let torneos;
let operaciones;
beforeEach(() => {
  jest.clearAllMocks();
  alumnos = { countDocuments: jest.fn().mockResolvedValue(275) };
  torneos = { countDocuments: jest.fn().mockResolvedValue(4) };
  operaciones = { countDocuments: jest.fn(async ({ tipo }) => tipo === 'descarga_roster' ? 42 : 17) };
  getTenantModel.mockImplementation((connection, name) => ({ Alumno: alumnos, Torneo: torneos, Operacion: operaciones }[name]));
});

test('resume cifras del anio y cuenta constancias generadas sin filtrar por actor', async () => {
  const res = await request(app).get('/api/wrapped?anio=2025').set('Authorization', token());
  expect(res.status).toBe(200);
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.body).toEqual({
    anio: 2025,
    generadoEn: expect.any(String),
    academia: { nombre: 'academia-a', logoUrl: null },
    atletasActivos: 275,
    torneosCreados: 4, constanciasGeneradas: 17, rostersDescargados: 42
  });
  const periodo = { $gte: new Date('2025-01-01T00:00:00.000Z'), $lt: new Date('2026-01-01T00:00:00.000Z') };
  expect(alumnos.countDocuments).toHaveBeenCalledWith({ activo: { $ne: false }, dado_de_baja: { $ne: true } });
  expect(torneos.countDocuments).toHaveBeenCalledWith({ createdAt: periodo });
  expect(operaciones.countDocuments).toHaveBeenCalledWith({
    tipo: 'generacion_constancia', createdAt: periodo
  });
  expect(operaciones.countDocuments).toHaveBeenCalledWith({
    tipo: 'descarga_roster', createdAt: periodo
  });
});

test('sin atletas activos ni registros anuales devuelve ceros', async () => {
  alumnos.countDocuments.mockResolvedValue(0);
  torneos.countDocuments.mockResolvedValue(0);
  operaciones.countDocuments.mockResolvedValue(0);
  const res = await request(app).get('/api/wrapped?anio=2025').set('Authorization', token());
  expect(res.body.atletasActivos).toBe(0);
  expect(res.body.constanciasGeneradas).toBe(0);
  expect(res.body.rostersDescargados).toBe(0);
});

test('el anio en curso usa la fecha de corte y no cuenta registros futuros', async () => {
  const before = Date.now();
  const actual = new Date().getUTCFullYear();
  const res = await request(app).get(`/api/wrapped?anio=${actual}`).set('Authorization', token());
  const periodo = torneos.countDocuments.mock.calls[0][0].createdAt;
  expect(periodo.$gte).toEqual(new Date(Date.UTC(actual, 0, 1)));
  expect(periodo.$lt.getTime()).toBeGreaterThanOrEqual(before);
  expect(periodo.$lt.toISOString()).toBe(res.body.generadoEn);
  expect(periodo.$lt.getTime()).toBeLessThanOrEqual(Date.now());
  expect(operaciones.countDocuments).toHaveBeenCalledWith({ tipo: 'generacion_constancia', createdAt: periodo });
  expect(operaciones.countDocuments).toHaveBeenCalledWith({ tipo: 'descarga_roster', createdAt: periodo });
});

test.each(['', 'abc', '2025.5', '1999', '9999'])('rechaza el anio invalido %s antes de consultar', async (anio) => {
  const res = await request(app).get(`/api/wrapped?anio=${anio}`).set('Authorization', token());
  expect(res.status).toBe(400);
  expect(getTenantBusinessConnection).not.toHaveBeenCalled();
});

test('requiere autenticacion, permiso de estadisticas y tenant coincidente', async () => {
  expect((await request(app).get('/api/wrapped')).status).toBe(401);
  expect((await request(app).get('/api/wrapped').set('Authorization', token('academia-a', []))).status).toBe(403);
  expect((await request(app).get('/api/wrapped').set('Authorization', token('academia-b'))).status).toBe(403);
  expect(getTenantBusinessConnection).not.toHaveBeenCalled();
});

test('usa exclusivamente los modelos de la academia solicitada', async () => {
  await request(app).get('/api/wrapped?anio=2025').set('x-test-tenant', 'academia-b').set('Authorization', token('academia-b'));
  expect(getTenantBusinessConnection).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'academia-b' }));
  expect(getTenantModel.mock.calls.every(([connection]) => connection.tenantId === 'academia-b')).toBe(true);
});

test('un fallo de consulta devuelve error, no un resumen con ceros', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  alumnos.countDocuments.mockRejectedValue(new Error('database unavailable'));
  const res = await request(app).get('/api/wrapped?anio=2025').set('Authorization', token());
  expect(res.status).toBe(500);
  expect(res.body.error).toBeTruthy();
  expect(res.body.atletasActivos).toBeUndefined();
  expect(log).toHaveBeenCalled();
  log.mockRestore();
});
