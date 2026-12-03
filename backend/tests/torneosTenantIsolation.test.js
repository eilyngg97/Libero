const express = require('express');
const request = require('supertest');

const mockTournamentModels = {
  academiaA: { find: jest.fn() },
  academiaB: { find: jest.fn() }
};
const mockRosterExists = jest.fn();

jest.mock('../middleware/auth', () => ({
  authMiddleware: (req, res, next) => next(),
  permisoMiddleware: () => (req, res, next) => next(),
  rolMiddleware: () => (req, res, next) => next()
}));

jest.mock('../config/tenantBusinessConnection', () => ({
  getTenantBusinessConnection: jest.fn(async (tenant) => ({ tenantId: tenant.tenantId }))
}));

jest.mock('../services/tenantModelService', () => ({
  getTenantModel: jest.fn((connection, modelName) => {
    if (modelName === 'Torneo') return mockTournamentModels[connection.tenantId];
    if (modelName === 'Alumno') return { find: async () => [] };
    if (modelName === 'Roster') return { exists: mockRosterExists };
    return {};
  })
}));

const tournamentRouter = require('../routes/torneos');

function tournamentQuery(result) {
  return {
    populate() { return this; },
    sort: jest.fn().mockResolvedValue(result)
  };
}

describe('Aislamiento tenant de torneos', () => {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.tenantId = req.headers['x-test-tenant'];
    req.tenant = { tenantId: req.tenantId };
    next();
  });
  app.use('/api/torneos', tournamentRouter);

  beforeEach(() => {
    jest.clearAllMocks();
    mockTournamentModels.academiaA.find.mockReturnValue(tournamentQuery([{ _id: 'a1', nombre: 'Torneo A' }]));
    mockTournamentModels.academiaB.find.mockReturnValue(tournamentQuery([{ _id: 'b1', nombre: 'Torneo B' }]));
  });

  test('cada tenant lista solamente sus torneos', async () => {
    const responseA = await request(app).get('/api/torneos').set('x-test-tenant', 'academiaA');
    const responseB = await request(app).get('/api/torneos').set('x-test-tenant', 'academiaB');

    expect(responseA.status).toBe(200);
    expect(responseA.body).toEqual([{ _id: 'a1', nombre: 'Torneo A' }]);
    expect(responseB.status).toBe(200);
    expect(responseB.body).toEqual([{ _id: 'b1', nombre: 'Torneo B' }]);
    expect(mockTournamentModels.academiaA.find).toHaveBeenCalledTimes(1);
    expect(mockTournamentModels.academiaB.find).toHaveBeenCalledTimes(1);
  });

  test.each([undefined, 'cancha', 'playa'])('guarda la modalidad %s y mantiene cancha por defecto', async (modalidad) => {
    mockTournamentModels.academiaA.create = jest.fn(async (data) => data);
    const res = await request(app).post('/api/torneos').set('x-test-tenant', 'academiaA').send({ nombre: 'Torneo QA', modalidad });
    expect(res.status).toBe(201);
    expect(res.body.modalidad).toBe(modalidad || 'cancha');
  });

  test('rechaza una modalidad desconocida', async () => {
    const res = await request(app).post('/api/torneos').set('x-test-tenant', 'academiaA').send({ nombre: 'QA', modalidad: 'otra' });
    expect(res.status).toBe(400);
  });

  test('no permite cambiar la modalidad si el torneo ya tiene equipos', async () => {
    mockTournamentModels.academiaA.findById = jest.fn(async () => ({ _id: 'a1', modalidad: 'cancha' }));
    mockTournamentModels.academiaA.findByIdAndUpdate = jest.fn();
    mockRosterExists.mockResolvedValue(true);
    const res = await request(app).put('/api/torneos/a1').set('x-test-tenant', 'academiaA').send({ modalidad: 'playa' });
    expect(res.status).toBe(409);
    expect(mockTournamentModels.academiaA.findByIdAndUpdate).not.toHaveBeenCalled();
  });
});