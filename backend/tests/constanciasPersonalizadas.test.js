const request = require('supertest');
const express = require('express');
const PDFDocument = require('pdfkit');
const jwt = require('jsonwebtoken');

const mockConfigs = {};
const mockEntrenadores = {};
const mockMensualidadFind = jest.fn(() => ({ select: () => ({ lean: async () => [] }) }));
const mockAlumno = {
  _id: 'alumno1', nombres: 'Ana', apellidos: 'Perez', cedula: '123',
  categoria: 'U17', sede: { _id: 'sede1', nombre: 'Centro' }
};
const mockCreateSolicitud = jest.fn(async (data) => data);

jest.mock('../config/secrets', () => ({
  getJwtVerificationSecrets: () => ['qa-constancias-secret']
}));
jest.mock('../config/tenantBusinessConnection', () => ({
  getTenantBusinessConnection: jest.fn(async (tenant) => tenant)
}));
jest.mock('../config/tenantCoreConnection', () => ({
  getTenantCoreConnection: jest.fn(async () => ({}))
}));
jest.mock('../models/TenantCore', () => ({
  getTenantCoreModel: () => ({
    findOne: () => ({ select: () => ({ lean: async () => null }) })
  })
}));
jest.mock('../services/tenantFallbackService', () => ({
  resolveRequestTenantId: (req) => req.tenant.tenantId
}));
jest.mock('../services/operacionService', () => ({
  registrarOperacion: jest.fn(async () => {})
}));
jest.mock('../services/tenantModelService', () => ({
  getTenantModel: (connection, name) => {
    const query = () => {
      const result = { lean: async () => mockConfigs[connection.tenantId] || null };
      result.select = () => result;
      return result;
    };
    if (name === 'TenantConfig') return {
      findOne: query,
      findOneAndUpdate: (_, update) => {
        mockConfigs[connection.tenantId] = {
          ...mockConfigs[connection.tenantId], ...update.$set
        };
        return query();
      }
    };
    if (name === 'Alumno') return {
      findById: () => ({ populate: () => ({ populate: async () => mockAlumno }) }),
      find: () => ({ select: () => ({ populate: () => ({ lean: async () => [mockAlumno] }) }) })
    };
    if (name === 'Mensualidad') return {
      find: mockMensualidadFind
    };
    if (name === 'Entrenador') return {
      find: () => ({
        select: () => ({
          sort: () => ({
            lean: async () => Object.values(mockEntrenadores[connection.tenantId] || {}).map(({ _id, nombre, apellido, cedula }) => ({ _id, nombre, apellido, cedula }))
          })
        })
      }),
      findById: (id) => ({
        select: () => ({
          populate: () => ({ lean: async () => mockEntrenadores[connection.tenantId]?.[id] || null })
        })
      })
    };
    if (name === 'ConstanciaSolicitud') return { create: mockCreateSolicitud };
    return {};
  }
}));

const configController = require('../controllers/configuracionController');
const constancias = require('../controllers/constanciaController');
const solicitudes = require('../controllers/constanciaSolicitudController');
const TenantConfig = require('../models/TenantConfig');
const ConstanciaSolicitud = require('../models/ConstanciaSolicitud');
const { normalizePersonalizados, normalizarTipoConstancia, getTemplateRequirements } = require('../services/constanciaTemplateService');
const { registrarOperacion } = require('../services/operacionService');

const app = express();
app.use(express.json());
app.use((req, res, next) => {
  req.tenant = { tenantId: req.headers['x-test-tenant'] || 'academia-a' };
  req.tenantId = req.tenant.tenantId;
  req.user = {
    id: '507f1f77bcf86cd799439011',
    rol: req.headers['x-test-role'] || 'admin',
    permisos: (req.headers['x-test-permissions'] || '').split(',').filter(Boolean)
  };
  next();
});
app.patch('/config', configController.patchConfiguracionAdmin);
app.get('/config', configController.getConfiguracionAdmin);
app.get('/formatos', constancias.getFormatosPersonalizados);
app.get('/tipos-disponibles', constancias.getTiposDisponibles);
app.get('/entrenadores', constancias.getEntrenadoresConstancias);
app.post('/pdf', constancias.generarConstancia);
app.post('/solicitudes', solicitudes.crearSolicitudConstancia);
app.use('/api/constancias', require('../routes/constancias'));

const formato = {
  id: 'personalizado_entrenadores',
  nombre: 'Constancias entrenadores',
  template: {
    titulo: 'TITULO PERSONALIZADO', destinatario: 'DESTINATARIO PERSONALIZADO',
    cuerpo: 'CUERPO PERSONALIZADO {{alumno_nombre_completo}}', nota: 'NOTA PERSONALIZADA',
    lugarEmision: 'Ciudad personalizada', cierre: 'CIERRE PERSONALIZADO'
  }
};

test('deshabilita y rehabilita tipos para representantes sin modificar sus plantillas', async () => {
  const inicial = await request(app).patch('/config').send({ constancias: { personalizados: [formato] } });
  expect(inicial.status).toBe(200);
  expect(inicial.body.constancias.no_disponibles_representantes).toEqual([]);
  expect((await request(app).get('/tipos-disponibles').set('x-test-role', 'usuario')).body)
    .toEqual(expect.arrayContaining(['simple', formato.id]));

  const deshabilitada = await request(app).patch('/config').send({
    constancias: { no_disponibles_representantes: ['simple', formato.id] }
  });
  expect(deshabilitada.status).toBe(200);
  expect(deshabilitada.body.constancias.personalizados).toEqual([formato]);
  expect((await request(app).get('/formatos').set('x-test-role', 'usuario')).body).toEqual([]);
  expect((await request(app).get('/formatos')).body).toMatchObject([{ value: formato.id }]);
  const tiposUsuario = (await request(app).get('/tipos-disponibles').set('x-test-role', 'usuario')).body;
  expect(tiposUsuario).not.toContain('simple');
  expect(tiposUsuario).not.toContain(formato.id);
  expect((await request(app).get('/tipos-disponibles')).body).toEqual(expect.arrayContaining(['simple', formato.id]));
  for (const tipo of ['simple', formato.id]) {
    expect((await request(app).post('/pdf').set('x-test-role', 'usuario').send({ alumnoId: 'alumno1', tipo })).status).toBe(403);
    expect((await request(app).post('/pdf').send({ alumnoId: 'alumno1', tipo })).status).toBe(200);
  }
  const otroTenant = await request(app).get('/tipos-disponibles').set('x-test-role', 'usuario').set('x-test-tenant', 'academia-b');
  expect(otroTenant.body).toContain('simple');
  const rehabilitada = await request(app).patch('/config').send({ constancias: { no_disponibles_representantes: [] } });
  expect(rehabilitada.body.constancias.personalizados).toEqual([formato]);
  expect((await request(app).get('/formatos').set('x-test-role', 'usuario')).body).toMatchObject([{ value: formato.id }]);
  expect((await request(app).post('/pdf').set('x-test-role', 'usuario').send({ alumnoId: 'alumno1', tipo: 'simple' })).status).toBe(200);
}, 20000);

test('bloquea solicitudes directas de tipos deshabilitados y permite solicitarlos al rehabilitarlos', async () => {
  mockConfigs.esporta = { constancias: { personalizados: [formato], no_disponibles_representantes: ['simple', formato.id] } };
  for (const tipo of ['simple', formato.id]) {
    const result = await request(app).post('/solicitudes').set('x-test-tenant', 'esporta').set('x-test-role', 'usuario')
      .send({ tipo, alumnoId: 'alumno1', fechaEmision: '2026-11-10' });
    expect(result.status).toBe(403);
  }
  expect(mockCreateSolicitud).not.toHaveBeenCalled();
  mockConfigs.esporta.constancias.no_disponibles_representantes = [];
  expect((await request(app).post('/solicitudes').set('x-test-tenant', 'esporta').set('x-test-role', 'usuario')
    .send({ tipo: formato.id, alumnoId: 'alumno1', fechaEmision: '2026-11-10' })).status).toBe(201);
});

test('rechaza configuraciones de disponibilidad invalidas', async () => {
  const result = await request(app).patch('/config').send({ constancias: { no_disponibles_representantes: ['invalido'] } });
  expect(result.status).toBe(400);
});

beforeEach(() => {
  for (const key of Object.keys(mockConfigs)) delete mockConfigs[key];
  for (const key of Object.keys(mockEntrenadores)) delete mockEntrenadores[key];
  jest.clearAllMocks();
});

test.each(['admin_dos', 'coordinador'])('habilita tipos administrativos, retiro y listado a %s por permiso', async (rol) => {
  mockConfigs['academia-a'] = {
    constancias: { personalizados: [formato], no_disponibles_representantes: ['simple', formato.id] }
  };
  const token = jwt.sign({ rol, tenantId: 'academia-a', permisos: ['constancias.manage'] }, 'qa-constancias-secret');
  const formatos = await request(app).get('/api/constancias/formatos-personalizados').set('Authorization', `Bearer ${token}`);
  expect(formatos.status).toBe(200);
  expect(formatos.body).toMatchObject([{ value: formato.id }]);
  const tipos = await request(app).get('/api/constancias/tipos-disponibles').set('Authorization', `Bearer ${token}`);
  expect(tipos.body).toEqual(expect.arrayContaining(['retiro', 'listado_alumnos', 'simple', formato.id]));
  mockMensualidadFind.mockReturnValueOnce({ select: () => ({ lean: async () => [{ estatus: 'Insolvente' }] }) });
  for (const tipo of ['retiro', 'listado_alumnos']) {
    const pdf = await request(app).post('/api/constancias').set('Authorization', `Bearer ${token}`)
      .send({ tipo, alumnoId: 'alumno1', alumnoIds: ['alumno1'], fechaEmision: '2026-10-15' });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toMatch(/application\/pdf/);
    expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');
  }
}, 15000);

test.each([
  ['admin_dos', 'constancias.view'],
  ['coordinador', 'constancias.view'],
  ['usuario', 'constancias.manage'],
  ['entrenador', 'constancias.manage']
])('no concede acciones administrativas a %s con %s', async (rol, permisos) => {
  mockConfigs['academia-a'] = {
    constancias: { personalizados: [formato], no_disponibles_representantes: [formato.id] }
  };
  expect((await request(app).get('/formatos').set('x-test-role', rol).set('x-test-permissions', permisos)).body).toEqual([]);
  const tipos = await request(app).get('/tipos-disponibles').set('x-test-role', rol).set('x-test-permissions', permisos);
  expect(tipos.body).not.toContain('retiro');
  expect(tipos.body).not.toContain('listado_alumnos');
  for (const body of [
    { tipo: 'retiro', alumnoId: 'alumno1' },
    { tipo: 'listado_alumnos', alumnoIds: ['alumno1'] },
    { tipo: 'simple', alumnoId: 'alumno1', entrenadorId: '507f1f77bcf86cd799439022' }
  ]) {
    expect((await request(app).post('/pdf').set('x-test-role', rol).set('x-test-permissions', permisos).send(body)).status).toBe(403);
  }
  const token = jwt.sign({ rol, tenantId: 'academia-a', permisos: permisos.split(',') }, 'qa-constancias-secret');
  expect((await request(app).get('/api/constancias/entrenadores').set('Authorization', `Bearer ${token}`)).status).toBe(403);
});

test('la seleccion de entrenadores exige una sesion autenticada', async () => {
  expect((await request(app).get('/api/constancias/entrenadores')).status).toBe(401);
});

test.each([
  [{}, 'estuvo presente', ['el dia', 'desde las', 'hasta las']],
  [{ eventoFecha: '2026-11-10' }, 'el dia 10/11/2026', ['desde las', 'hasta las']],
  [{ eventoFecha: '2026-11-10', eventoFechaHasta: '2026-11-12' }, 'desde el dia 10/11/2026 hasta el dia 12/11/2026', ['desde las']],
  [{ eventoFechaHasta: '2026-11-12' }, 'hasta el dia 12/11/2026', ['desde las']],
  [{ eventoHoraDesde: '10:00', eventoHoraHasta: '14:00' }, 'desde las 10:00 AM hasta las 2:00 PM', ['el dia']],
  [{ eventoHoraDesde: '10:00' }, 'desde las 10:00 AM', ['hasta las']],
  [{ eventoHoraHasta: '14:00' }, 'hasta las 2:00 PM', ['desde las']]
])('asistencia admite fechas y horas opcionales: %j', async (datos, esperado, ausentes) => {
  const textSpy = jest.spyOn(PDFDocument.prototype, 'text');
  try {
    const result = await request(app).post('/pdf').send({ tipo: 'asistencia', alumnoId: 'alumno1', ...datos });
    expect(result.status).toBe(200);
    const text = textSpy.mock.calls.map(([value]) => value).join(' ').replace(/\s+/g, ' ');
    expect(text).toContain(esperado);
    for (const fragmento of ausentes) expect(text).not.toContain(fragmento);
  } finally {
    textSpy.mockRestore();
  }
});

test.each([
  [{}, 'estuvo presente en amistoso.'],
  [{ eventoHoraDesde: '10:00' }, 'estuvo presente en amistoso desde las 10:00 AM.'],
  [{ eventoHoraHasta: '14:00' }, 'estuvo presente en amistoso hasta las 2:00 PM.'],
  [{ eventoFecha: '2026-11-10', eventoFechaHasta: '2026-11-12', asistenciaTiempo: 'futuro' }, 'estara presente en amistoso desde el dia 10/11/2026 hasta el dia 12/11/2026.'],
  [{ eventoFecha: '2026-11-10', eventoFechaHasta: '2026-11-10', eventoHoraDesde: '10:00', eventoHoraHasta: '14:00' }, 'estuvo presente en amistoso el dia 10/11/2026 desde las 10:00 AM hasta las 2:00 PM.']
])('adapta plantilla guardada con dos puntos y comas: %j', async (datos, esperado) => {
  mockConfigs['academia-a'] = { constancias: { templates: { asistencia: {
    cuerpo: '{{asistencia_nombre}} estuvo presente en {{asistencia_motivo_evento}} el dia: {{asistencia_dia_evento}}, desde las {{asistencia_hora_desde}}, hasta las {{asistencia_hora_hasta}}.'
  } } } };
  const textSpy = jest.spyOn(PDFDocument.prototype, 'text');
  try {
    const result = await request(app).post('/pdf').send({ tipo: 'asistencia', alumnoId: 'alumno1', eventoMotivo: 'amistoso', ...datos });
    expect(result.status).toBe(200);
    const texto = textSpy.mock.calls.map(([value]) => value).join(' ').replace(/\s+/g, ' ').replace(/\s+([,.])/g, '$1');
    expect(texto).toContain(esperado);
    expect(texto).not.toMatch(/,\s*\.|{{/);
  } finally {
    textSpy.mockRestore();
  }
});

test.each([{}, { eventoFecha: '2026-11-10', eventoFechaHasta: '2026-11-12' }])('solicitudes conservan fechas opcionales sin exigir horas: %j', async (datos) => {
  const result = await request(app).post('/solicitudes')
    .set('x-test-tenant', 'esporta').set('x-test-role', 'usuario')
    .send({ tipo: 'asistencia', alumnoId: 'alumno1', fechaEmision: '2026-11-10', ...datos });
  expect(result.status).toBe(201);
  const doc = new ConstanciaSolicitud({ ...result.body.solicitud, alumno: '507f1f77bcf86cd799439012' });
  expect(doc.validateSync()).toBeUndefined();
  expect(doc.payload.eventoFechaHasta).toBe(datos.eventoFechaHasta || '');
  expect(doc.payload.eventoHoraDesde).toBe('');
  expect(doc.payload.eventoHoraHasta).toBe('');
});

test('rechaza fechas invertidas tanto en PDF como en solicitudes', async () => {
  const body = { tipo: 'asistencia', alumnoId: 'alumno1', fechaEmision: '2026-11-10', eventoFecha: '2026-11-12', eventoFechaHasta: '2026-11-10' };
  expect((await request(app).post('/pdf').send(body)).status).toBe(400);
  expect((await request(app).post('/solicitudes').set('x-test-tenant', 'esporta').set('x-test-role', 'usuario').send(body)).status).toBe(400);
});

test('guarda y recarga los seis campos, conserva los cinco defaults y permite renombrar', async () => {
  const saved = await request(app).patch('/config').send({ constancias: { personalizados: [formato] } });
  expect(saved.status).toBe(200);
  expect(saved.body.constancias.personalizados).toEqual([formato]);
  expect(Object.keys(saved.body.constancias.templates)).toHaveLength(5);
  const loaded = await request(app).get('/config');
  expect(loaded.body.constancias.personalizados).toEqual([formato]);
  await request(app).patch('/config').send({ constancias: { subtitulo: 'Academia' } });
  expect(mockConfigs['academia-a'].constancias.personalizados).toEqual([formato]);
  const renamed = { ...formato, nombre: 'Nuevo nombre' };
  await request(app).patch('/config').send({ constancias: { personalizados: [renamed] } });
  const options = await request(app).get('/formatos');
  expect(options.body).toMatchObject([{ value: formato.id, label: 'Nuevo nombre', requisitos: { alumno: true, entrenador: false } }]);
});

test('el esquema persiste formatos personalizados sin agregar ids a los desplegables', () => {
  const doc = new TenantConfig({ constancias: { personalizados: [formato], no_disponibles_representantes: ['simple', formato.id] } });
  expect(doc.validateSync()).toBeUndefined();
  expect(doc.toObject().constancias.personalizados).toEqual([formato]);
  expect(doc.toObject().constancias.no_disponibles_representantes).toEqual(['simple', formato.id]);
  expect(new TenantConfig().toObject().constancias.no_disponibles_representantes).toEqual([]);
});

test('elimina solo el formato indicado del tenant actual y bloquea su emision posterior', async () => {
  const otroFormato = { ...formato, id: 'personalizado_otro', nombre: 'Otro formato' };
  mockConfigs['academia-a'] = { constancias: { personalizados: [formato, otroFormato] } };
  mockConfigs['academia-b'] = { constancias: { personalizados: [formato] } };
  const result = await request(app).patch('/config').send({ constancias: { personalizados: [otroFormato] } });
  expect(result.status).toBe(200);
  expect(result.body.constancias.personalizados).toEqual([otroFormato]);
  expect(Object.keys(result.body.constancias.templates)).toHaveLength(5);
  expect((await request(app).get('/config')).body.constancias.personalizados).toEqual([otroFormato]);
  expect((await request(app).get('/formatos')).body).toMatchObject([{ value: otroFormato.id, label: otroFormato.nombre }]);
  expect((await request(app).get('/formatos').set('x-test-tenant', 'academia-b')).body)
    .toMatchObject([{ value: formato.id, label: formato.nombre }]);
  expect((await request(app).post('/pdf').send({ alumnoId: 'alumno1', tipo: formato.id })).status).toBe(400);
  expect(mockConfigs['academia-b'].constancias.personalizados).toEqual([formato]);
  const empty = await request(app).patch('/config').send({ constancias: { personalizados: [] } });
  expect(empty.status).toBe(200);
  expect((await request(app).get('/formatos')).body).toEqual([]);
});

test.each([
  [{ ...formato, nombre: ' ' }],
  [{ ...formato, id: 'simple' }],
  [formato, formato],
  [{ ...formato, template: { cuerpo: {} } }]
])('rechaza formatos invalidos sin guardarlos: %j', async (...items) => {
  const result = await request(app).patch('/config').send({ constancias: { personalizados: items } });
  expect(result.status).toBe(400);
  expect(mockConfigs['academia-a']).toBeUndefined();
});

test('aisla listados y emision por tenant y rechaza tipos desconocidos', async () => {
  mockConfigs['academia-a'] = { constancias: { personalizados: [formato] } };
  expect((await request(app).get('/formatos')).body).toHaveLength(1);
  expect((await request(app).get('/formatos').set('x-test-tenant', 'academia-b')).body).toEqual([]);
  const result = await request(app).post('/pdf').set('x-test-tenant', 'academia-b')
    .send({ alumnoId: 'alumno1', tipo: formato.id });
  expect(result.status).toBe(400);
  expect(result.body.error).toMatch(/no existe/);
  expect((await request(app).post('/pdf').send({ tipo: 'inexistente' })).status).toBe(400);
});

test('genera un PDF usando los seis campos y registra el nombre personalizado', async () => {
  mockConfigs['academia-a'] = { constancias: { personalizados: [formato] } };
  const textSpy = jest.spyOn(PDFDocument.prototype, 'text');
  try {
    const result = await request(app).post('/pdf')
      .send({ alumnoId: 'alumno1', tipo: formato.id, fechaEmision: '2026-10-15' });
    expect(result.status).toBe(200);
    expect(result.headers['content-type']).toMatch(/application\/pdf/);
    expect(result.body.subarray(0, 4).toString()).toBe('%PDF');
    const text = textSpy.mock.calls.map(([value]) => value).join(' ');
    for (const value of ['TITULO PERSONALIZADO', 'DESTINATARIO PERSONALIZADO', 'CUERPO PERSONALIZADO', 'ANA PEREZ', 'NOTA PERSONALIZADA', 'Ciudad personalizada', 'CIERRE PERSONALIZADO']) {
      expect(text).toContain(value);
    }
    expect(registrarOperacion).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ nombre: formato.nombre }));
  } finally {
    textSpy.mockRestore();
  }
});

test('solicitudes Esporta admiten formatos propios y conservan su nombre', async () => {
  mockConfigs.esporta = { constancias: { personalizados: [formato] } };
  const result = await request(app).post('/solicitudes')
    .set('x-test-tenant', 'esporta').set('x-test-role', 'usuario')
    .send({ alumnoId: 'alumno1', tipo: formato.id, fechaEmision: '2026-10-15' });
  expect(result.status).toBe(201);
  expect(result.body.solicitud).toMatchObject({ tipo: formato.id, tipo_nombre: formato.nombre });
  const doc = new ConstanciaSolicitud({
    ...result.body.solicitud,
    alumno: '507f1f77bcf86cd799439012'
  });
  expect(doc.validateSync()).toBeUndefined();
  delete mockConfigs.esporta;
  const missing = await request(app).post('/solicitudes')
    .set('x-test-tenant', 'esporta').set('x-test-role', 'usuario')
    .send({ alumnoId: 'alumno1', tipo: formato.id, fechaEmision: '2026-10-15' });
  expect(missing.status).toBe(400);
});

test('normaliza solo tipos permitidos y no comparte objetos entre formatos', () => {
  expect(normalizarTipoConstancia('horario')).toBe('horario_entrenamiento');
  expect(normalizarTipoConstancia()).toBe('simple');
  expect(normalizarTipoConstancia('otro')).toBe('');
  expect(normalizePersonalizados()).toEqual([]);
  expect(() => normalizePersonalizados({})).toThrow(/lista/);
  const normalized = normalizePersonalizados([formato]);
  normalized[0].template.titulo = 'Cambio';
  expect(formato.template.titulo).toBe('TITULO PERSONALIZADO');
});

describe('variables de entrenadores', () => {
  const entrenadorId = '507f1f77bcf86cd799439022';
  const entrenador = {
    _id: entrenadorId, nombre: 'Luis', apellido: 'Gomez', cedula: '12345678',
    telefono: '04121234567', correo: 'luis@example.test', direccion: 'Direccion de prueba',
    especialidad: 'Voleibol', fecha_nacimiento: '1990-01-15T12:00:00Z',
    fecha_ingreso: '2020-02-20T12:00:00Z', sedes_staff: [{ nombre: 'Sede del entrenador' }],
    pago_config: { monto_base_usd: 999 }
  };
  const formatoEntrenador = {
    ...formato,
    template: {
      titulo: 'CONSTANCIA {{entrenador_nombre}}',
      destinatario: '{{entrenador_apellido}}',
      cuerpo: '{{entrenador_nombre_completo}} {{entrenador_cedula}} {{entrenador_telefono}} {{entrenador_correo}} {{entrenador_direccion}} {{entrenador_especialidad}} {{entrenador_fecha_nacimiento}} {{entrenador_fecha_ingreso}}',
      nota: 'Nota {{entrenador_nombre}}',
      lugarEmision: '{{entrenador_especialidad}}',
      cierre: 'Cierre {{entrenador_apellido}}'
    }
  };

  beforeEach(() => {
    mockConfigs['academia-a'] = { constancias: { personalizados: [formatoEntrenador] } };
    mockEntrenadores['academia-a'] = { [entrenadorId]: entrenador };
  });

  test('lista solo datos basicos del tenant actual y restringe acceso administrativo', async () => {
    const result = await request(app).get('/entrenadores');
    expect(result.status).toBe(200);
    expect(result.body).toEqual([{ _id: entrenadorId, nombre: 'Luis', apellido: 'Gomez', cedula: '12345678' }]);
    expect((await request(app).get('/entrenadores').set('x-test-tenant', 'academia-b')).body).toEqual([]);
    expect((await request(app).get('/entrenadores').set('x-test-role', 'usuario')).status).toBe(403);
  });

  test.each(['admin', 'super_admin', 'admin_dos', 'coordinador'])('emite para entrenador sin alumno como %s por permiso sin consultar deudas', async (rol) => {
    const textSpy = jest.spyOn(PDFDocument.prototype, 'text');
    try {
      const token = jwt.sign({ rol, tenantId: 'academia-a', permisos: ['constancias.manage'] }, 'qa-constancias-secret');
      const listado = await request(app).get('/api/constancias/entrenadores').set('Authorization', `Bearer ${token}`);
      expect(listado.status).toBe(200);
      expect(listado.body).toEqual([{ _id: entrenadorId, nombre: 'Luis', apellido: 'Gomez', cedula: '12345678' }]);
      const otroTenant = await request(app).get('/api/constancias/entrenadores').set('x-test-tenant', 'academia-b')
        .set('Authorization', `Bearer ${token}`);
      expect(otroTenant.status).toBe(403);
      const result = await request(app).post('/api/constancias').set('Authorization', `Bearer ${token}`)
        .send({ tipo: formato.id, entrenadorId, fechaEmision: '2026-10-15' });
      expect(result.status).toBe(200);
      expect(result.headers['content-type']).toMatch(/application\/pdf/);
      const text = textSpy.mock.calls.map(([value]) => value).join(' ');
      for (const value of ['CONSTANCIA LUIS', 'GOMEZ', 'LUIS GOMEZ', '12345678', '04121234567', 'luis@example.test', 'Direccion de prueba', 'Voleibol', '15/01/1990', '20/02/2020', 'Nota LUIS', 'Cierre GOMEZ', 'SEDE DEL ENTRENADOR']) {
        expect(text).toContain(value);
      }
      expect(text).not.toMatch(/{{entrenador_/);
      expect(mockMensualidadFind).not.toHaveBeenCalled();
      expect(registrarOperacion).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
        entidad_tipo: 'Entrenador', entidad_id: entrenadorId,
        metadata: expect.objectContaining({ alumno_id: null, entrenador_id: entrenadorId })
      }));
    } finally {
      textSpy.mockRestore();
    }
  });

  test('requiere alumno y entrenador si el formato usa ambas clases de variables', async () => {
    mockConfigs['academia-a'].constancias.personalizados[0] = {
      ...formatoEntrenador,
      template: { ...formatoEntrenador.template, cuerpo: '{{alumno_nombre_completo}} con {{entrenador_nombre_completo}}' }
    };
    const missingTrainer = await request(app).post('/pdf').send({ tipo: formato.id, alumnoId: 'alumno1' });
    expect(missingTrainer.status).toBe(400);
    expect(missingTrainer.body.error).toMatch(/Selecciona un entrenador/);
    const missingAlumno = await request(app).post('/pdf').send({ tipo: formato.id, entrenadorId });
    expect(missingAlumno.status).toBe(400);
    expect(missingAlumno.body.error).toMatch(/alumno/);
    const textSpy = jest.spyOn(PDFDocument.prototype, 'text');
    try {
      const result = await request(app).post('/pdf').send({ tipo: formato.id, entrenadorId, alumnoId: 'alumno1' });
      expect(result.status).toBe(200);
      const text = textSpy.mock.calls.map(([value]) => value).join(' ');
      expect(text).toContain('ANA PEREZ');
      expect(text).toContain('LUIS GOMEZ');
    } finally {
      textSpy.mockRestore();
    }
  });

  test('rechaza entrenador ajeno, ID invalido, acceso de usuario y solicitudes de usuarios', async () => {
    mockConfigs['academia-b'] = mockConfigs['academia-a'];
    const otherTenant = await request(app).post('/pdf').set('x-test-tenant', 'academia-b').send({ tipo: formato.id, entrenadorId });
    expect(otherTenant.status).toBe(404);
    expect(otherTenant.body.error).toMatch(/esta academia/);
    expect((await request(app).post('/pdf').send({ tipo: formato.id, entrenadorId: 'invalido' })).status).toBe(400);
    expect((await request(app).post('/pdf').set('x-test-role', 'usuario')
      .send({ tipo: formato.id, alumnoId: 'alumno1', entrenadorId })).status).toBe(403);
    mockConfigs.esporta = mockConfigs['academia-a'];
    expect((await request(app).post('/solicitudes').set('x-test-role', 'usuario').set('x-test-tenant', 'esporta')
      .send({ tipo: formato.id, alumnoId: 'alumno1', fechaEmision: '2026-10-15' })).status).toBe(403);
  });

  test('detecta variables en cualquier campo con espacios y entrega requisitos al selector', async () => {
    expect(getTemplateRequirements({
      titulo: '{{ entrenador_nombre }}', nota: '{{ alumno_cedula }}',
      cierre: '{{asistencia_tiempo}} {{ horario_resumen }}'
    })).toEqual({ alumno: true, entrenador: true, asistencia: true, horario: true });
    const result = await request(app).get('/formatos');
    expect(result.body[0].requisitos).toEqual({ alumno: false, entrenador: true, asistencia: false, horario: false });
  });

  test('completa horario y asistencia en formatos personalizados y valida datos faltantes', async () => {
    mockConfigs['academia-a'].constancias.personalizados[0] = {
      ...formatoEntrenador,
      template: {
        ...formatoEntrenador.template,
        cuerpo: '{{entrenador_nombre_completo}} {{horario_resumen}} {{asistencia_persona_label}} {{asistencia_nombre}} {{asistencia_dia_evento}} {{asistencia_hora_desde}} {{asistencia_hora_hasta}} {{asistencia_motivo_evento}}'
      }
    };
    const body = {
      tipo: formato.id, entrenadorId, fechaEmision: '2026-10-15',
      diasEntrenamiento: ['Lunes'], horaInicio: '14:00', horaFin: '16:00',
      eventoFecha: '2026-10-15', eventoHoraDesde: '14:00', eventoHoraHasta: '16:00', eventoMotivo: 'Capacitacion'
    };
    expect((await request(app).post('/pdf').send({ ...body, horaInicio: '' })).status).toBe(400);
    expect((await request(app).post('/pdf').send({ ...body, eventoFecha: '', eventoHoraDesde: '', eventoHoraHasta: '' })).status).toBe(200);
    const textSpy = jest.spyOn(PDFDocument.prototype, 'text');
    try {
      const result = await request(app).post('/pdf').send(body);
      expect(result.status).toBe(200);
      const text = textSpy.mock.calls.map(([value]) => value).join(' ');
      for (const value of ['LUIS GOMEZ', 'Lunes de 2:00 PM a 4:00 PM', 'el/la entrenador(a)', 'Capacitacion']) {
        expect(text).toContain(value);
      }
      expect(text).not.toMatch(/{{/);
    } finally {
      textSpy.mockRestore();
    }
  });
});
