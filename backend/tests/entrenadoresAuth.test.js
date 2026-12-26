process.env.JWT_SECRET_CURRENT = 'test-secret';
process.env.MONGO_URI_CURRENT = process.env.MONGO_URI_CURRENT || 'mongodb://127.0.0.1:27017/libero_test';

const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

jest.mock('bcryptjs', () => ({
  compare: jest.fn(),
  hash: jest.fn()
}));

const mockUserModel = {
  findOne: jest.fn(),
  findById: jest.fn(),
  updateOne: jest.fn(),
  create: jest.fn()
};

const mockEntrenadorModel = {
  find: jest.fn(),
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
  findById: jest.fn(),
  findByIdAndUpdate: jest.fn(),
  findByIdAndDelete: jest.fn(),
  create: jest.fn()
};

const mockRoleModel = {
  find: jest.fn()
};

const mockRepresentanteModel = {
  findOne: jest.fn()
};

jest.mock('../config/tenantBusinessConnection', () => ({
  getTenantBusinessConnection: jest.fn().mockResolvedValue({})
}));

jest.mock('../services/operacionService', () => ({
  registrarOperacion: jest.fn().mockResolvedValue(null)
}));

jest.mock('../services/tenantModelService', () => ({
  getTenantModel: jest.fn((_, modelName) => {
    const map = {
      User: mockUserModel,
      Entrenador: mockEntrenadorModel,
      Role: mockRoleModel,
      Representante: mockRepresentanteModel
    };
    return map[modelName] || {};
  })
}));

const { app } = require('../app');
const { registrarOperacion } = require('../services/operacionService');

function makeToken(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET_CURRENT, { expiresIn: '1h' });
}

describe('Modulo entrenadores y auth por roles', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    delete mockEntrenadorModel.db;
    mockEntrenadorModel.findOne.mockReturnValue(perfilQuery({ _id: 'e1', usuario: 'u1', cedula: '123', correo: 'ana@test.com' }));
  });

  function mockRoleCatalog(roleDocs) {
    mockRoleModel.find.mockReturnValue({
      select: jest.fn().mockResolvedValue(roleDocs)
    });
  }

  function perfilQuery(value) {
    return { select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(value) };
  }

  function prepararTransaccion({ duplicado, usuarioDuplicado, errorUsuario, claveCorrecta = true } = {}) {
    const estado = {
      entrenador: { _id: 'e1', usuario: 'u1', cedula: '123', correo: 'ana@test.com', nombre: 'Ana', fecha_nacimiento: '1990-01-01' },
      usuario: { _id: 'u1', email: '123', password: 'hash-anterior' }
    };
    const session = {
      withTransaction: jest.fn(async operacion => {
        session.datos = JSON.parse(JSON.stringify(estado));
        await operacion();
        Object.assign(estado, session.datos);
      }),
      endSession: jest.fn().mockResolvedValue()
    };
    const query = value => ({ select: jest.fn().mockReturnThis(), session: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(value) });
    mockEntrenadorModel.db = { startSession: jest.fn().mockResolvedValue(session) };
    mockEntrenadorModel.findOne.mockImplementation(filtro => query(filtro.usuario ? (session.datos || estado).entrenador : duplicado || null));
    mockUserModel.findById.mockImplementation(() => query(session.datos.usuario));
    mockUserModel.findOne.mockImplementation(() => query(usuarioDuplicado || null));
    mockEntrenadorModel.findOneAndUpdate.mockImplementation((filtro, cambios) => {
      Object.assign(session.datos.entrenador, cambios.$set);
      return perfilQuery(session.datos.entrenador);
    });
    mockUserModel.updateOne.mockImplementation(async (filtro, cambios) => {
      if (errorUsuario) throw errorUsuario;
      Object.assign(session.datos.usuario, cambios.$set);
      return { matchedCount: 1 };
    });
    bcrypt.compare.mockResolvedValue(claveCorrecta);
    return { estado, session };
  }

  const actualizarPerfil = body => request(app).patch('/api/entrenadores/mi-perfil')
    .set('Authorization', `Bearer ${makeToken({ id: 'u1', rol: 'entrenador' })}`).send(body);

  test('GET mi-perfil devuelve solo datos propios permitidos del entrenador autenticado', async () => {
    mockEntrenadorModel.findOne.mockReturnValue(perfilQuery({
      nombre: 'Ana', apellido: 'Coach', cedula: '123', correo: 'ana@test.com',
      certificaciones: ['/uploads/academia/entrenadores/curso.pdf'],
      pago_config: { monto_base_usd: 100 }, contratos: ['/contrato.pdf']
    }));
    const response = await request(app).get('/api/entrenadores/mi-perfil')
      .set('Authorization', `Bearer ${makeToken({ id: 'u1', rol: 'entrenador' })}`);

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(mockEntrenadorModel.findOne).toHaveBeenCalledWith({ usuario: 'u1' });
    expect(response.body.perfil).toMatchObject({ nombre: 'Ana', correo: 'ana@test.com', certificaciones: ['/uploads/academia/entrenadores/certificaciones/curso.pdf'] });
    expect(response.body.perfil).not.toHaveProperty('pago_config');
    expect(response.body.perfil).not.toHaveProperty('contratos');
  });

  test('PATCH mi-perfil conserva el acceso cuando el correo no cambia', async () => {
    mockEntrenadorModel.findOneAndUpdate.mockReturnValue(perfilQuery({ nombre: 'Ana', telefono: '123', correo: 'ana@test.com', direccion: 'Centro' }));
    const response = await request(app).patch('/api/entrenadores/mi-perfil')
      .set('Authorization', `Bearer ${makeToken({ id: 'u1', rol: 'entrenador' })}`)
      .send({ telefono: ' 123 ', correo: ' Ana@Test.com ', direccion: ' Centro ' });
    expect(response.status).toBe(200);
    expect(mockEntrenadorModel.findOneAndUpdate).toHaveBeenCalledWith(
      { usuario: 'u1' },
      { $set: { telefono: '123', correo: 'ana@test.com', direccion: 'Centro' } },
      { new: true, runValidators: true }
    );
    expect(response.body.perfil.telefono).toBe('123');
    expect(mockUserModel.updateOne).not.toHaveBeenCalled();
  });

  test.each([
    [{ especialidad: 'Otro' }, 400],
    [{ usuario: 'otro', telefono: '123' }, 400],
    [{ correo: 'correo-invalido' }, 400],
    [{ telefono: 123 }, 400],
    [{ cedula: '   ' }, 400],
    [{ correo: '' }, 400],
    [{ correo: 'nuevo@test.com' }, 400],
    [{ clave_actual: 'anterior' }, 400],
    [{ fecha_nacimiento: '2025-02-29' }, 400],
    [{ fecha_nacimiento: '2999-01-01' }, 400],
    [{ fecha_nacimiento: '01-01-1990' }, 400],
    [{ direccion: 'a'.repeat(501) }, 400]
  ])('PATCH mi-perfil rechaza datos no autorizados o inválidos %j', async (body, status) => {
    const response = await request(app).patch('/api/entrenadores/mi-perfil')
      .set('Authorization', `Bearer ${makeToken({ id: 'u1', rol: 'entrenador' })}`).send(body);
    expect(response.status).toBe(status);
    expect(mockEntrenadorModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  test('actualiza fecha sin transacción conservando el día indicado', async () => {
    mockEntrenadorModel.findOneAndUpdate.mockReturnValue(perfilQuery({ fecha_nacimiento: '2000-02-29T00:00:00.000Z' }));
    const response = await actualizarPerfil({ fecha_nacimiento: '2000-02-29' });
    expect(response.status).toBe(200);
    expect(mockEntrenadorModel.findOneAndUpdate).toHaveBeenCalledWith(
      { usuario: 'u1' }, { $set: { fecha_nacimiento: '2000-02-29' } }, { new: true, runValidators: true }
    );
    expect(response.body.perfil.fecha_nacimiento).toBe('2000-02-29T00:00:00.000Z');
  });

  test('cambiar cédula no cambia correo, acceso ni contraseña', async () => {
    mockEntrenadorModel.findOne
      .mockReturnValueOnce(perfilQuery({ _id: 'e1', usuario: 'u1', cedula: '123', correo: '123@entrenador.local' }))
      .mockReturnValueOnce(perfilQuery(null));
    mockEntrenadorModel.findOneAndUpdate.mockReturnValue(perfilQuery({ cedula: '456', telefono: '456' }));
    const response = await actualizarPerfil({ cedula: '456', telefono: '456' });
    expect(response.status).toBe(200);
    expect(mockEntrenadorModel.findOneAndUpdate).toHaveBeenCalledWith(
      { usuario: 'u1' }, { $set: { cedula: '456', telefono: '456' } }, { new: true, runValidators: true }
    );
    expect(mockUserModel.updateOne).not.toHaveBeenCalled();
  });

  test('actualiza correo y acceso juntos sin cambiar contraseña', async () => {
    const { estado, session } = prepararTransaccion();
    const response = await actualizarPerfil({ correo: ' NUEVO@Test.com ', fecha_nacimiento: '2000-02-29', clave_actual: 'anterior' });
    expect(response.status).toBe(200);
    expect(estado.entrenador).toMatchObject({ correo: 'nuevo@test.com', fecha_nacimiento: '2000-02-29' });
    expect(estado.usuario).toMatchObject({ email: 'nuevo@test.com', password: 'hash-anterior' });
    expect(mockEntrenadorModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'e1', usuario: 'u1' },
      { $set: { correo: 'nuevo@test.com', fecha_nacimiento: '2000-02-29' } },
      expect.objectContaining({ session, runValidators: true })
    );
    expect(mockUserModel.updateOne).toHaveBeenCalledWith({ _id: 'u1' }, { $set: { email: 'nuevo@test.com' } }, expect.objectContaining({ session }));
    expect(session.endSession).toHaveBeenCalled();
  });

  test('rechaza una cédula duplicada aunque se cambie junto con el correo', async () => {
    const { estado } = prepararTransaccion({ duplicado: { _id: 'otro' } });
    const response = await actualizarPerfil({ cedula: '456', correo: 'nuevo@test.com', clave_actual: 'anterior' });
    expect(response.status).toBe(409);
    expect(estado.entrenador).toMatchObject({ cedula: '123', correo: 'ana@test.com' });
    expect(estado.usuario.email).toBe('123');
  });

  test.each([
    [{ claveCorrecta: false }, /contraseña actual/i, 400],
    [{ usuarioDuplicado: { _id: 'otro' } }, /otra cuenta/i, 409],
    [{ errorUsuario: { code: 11000, keyPattern: { email: 1 } } }, /cuenta con ese correo/i, 409],
    [{ errorUsuario: { code: 20, message: 'Transaction numbers are only allowed on a replica set member or mongos' } }, /actualización segura/i, 503]
  ])('rechaza conflictos de correo sin guardar cambios parciales %#', async (opciones, mensaje, status) => {
    const { estado, session } = prepararTransaccion(opciones);
    const response = await actualizarPerfil({ correo: 'nuevo@test.com', clave_actual: 'anterior' });
    expect(response.status).toBe(status);
    expect(response.body.error).toMatch(mensaje);
    expect(estado.entrenador.cedula).toBe('123');
    expect(estado.entrenador.correo).toBe('ana@test.com');
    expect(estado.usuario.email).toBe('123');
    expect(session.endSession).toHaveBeenCalled();
  });

  test('sin soporte de transacciones rechaza correo pero permite actualizar otros datos', async () => {
    const response = await actualizarPerfil({ correo: 'nuevo@test.com', clave_actual: 'anterior' });
    expect(response.status).toBe(503);
    expect(mockEntrenadorModel.findOneAndUpdate).not.toHaveBeenCalled();
    mockEntrenadorModel.findOneAndUpdate.mockReturnValue(perfilQuery({ telefono: '123' }));
    expect((await actualizarPerfil({ telefono: '123' })).status).toBe(200);
  });

  test('mi-perfil exige rol entrenador y notifica cuando no hay perfil vinculado', async () => {
    const admin = await request(app).get('/api/entrenadores/mi-perfil')
      .set('Authorization', `Bearer ${makeToken({ id: 'u1', rol: 'admin' })}`);
    expect(admin.status).toBe(403);
    mockEntrenadorModel.findOne.mockReturnValue(perfilQuery(null));
    const entrenador = await request(app).get('/api/entrenadores/mi-perfil')
      .set('Authorization', `Bearer ${makeToken({ id: 'u1', rol: 'entrenador' })}`);
    expect(entrenador.status).toBe(404);
  });

  test.each(['get', 'patch'])('mi-perfil %s rechaza una sesión sin usuario', async method => {
    const response = await request(app)[method]('/api/entrenadores/mi-perfil')
      .set('Authorization', `Bearer ${makeToken({ rol: 'entrenador' })}`)
      .send(method === 'patch' ? { telefono: '123' } : undefined);
    expect(response.status).toBe(401);
    expect(mockEntrenadorModel.findOne).not.toHaveBeenCalled();
    expect(mockEntrenadorModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  test('el entrenador debe confirmar su contraseña actual para cambiarla', async () => {
    const user = { password: 'hash-anterior', save: jest.fn().mockResolvedValue() };
    mockUserModel.findById.mockResolvedValue(user);
    bcrypt.compare.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    bcrypt.hash.mockResolvedValue('hash-nuevo');
    const token = makeToken({ id: 'u1', rol: 'entrenador' });
    const payload = { clave_actual: 'anterior', clave_nueva: 'nueva-clave', confirmar_clave_nueva: 'nueva-clave' };
    const rechazada = await request(app).patch('/api/configuracion/cambiar-clave')
      .set('Authorization', `Bearer ${token}`).send(payload);
    expect(rechazada.status).toBe(400);
    expect(user.save).not.toHaveBeenCalled();
    const aceptada = await request(app).patch('/api/configuracion/cambiar-clave')
      .set('Authorization', `Bearer ${token}`).send(payload);
    expect(aceptada.status).toBe(200);
    expect(user.password).toBe('hash-nuevo');
    expect(user.save).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['Coach@Test.com', 'coach@test.com'],
    ['', '12345678@entrenador.local']
  ])('crea entrenador con correo indicado o automático como usuario', async (correo, usuarioEsperado) => {
    const token = makeToken({ id: 'admin1', rol: 'admin' });

    mockEntrenadorModel.findOne.mockResolvedValue(null);
    mockUserModel.findOne.mockResolvedValue(null);
    bcrypt.hash.mockResolvedValue('hashed-pass');
    mockUserModel.create.mockResolvedValue({
      _id: 'u-entrenador',
      email: usuarioEsperado,
      rol: 'entrenador',
      roles: ['entrenador']
    });
    mockEntrenadorModel.create.mockResolvedValue({ _id: 'e1', nombre: 'Ana', apellido: 'Coach' });

    const response = await request(app)
      .post('/api/entrenadores')
      .set('Authorization', `Bearer ${token}`)
      .send({
        nombre: 'Ana',
        apellido: 'Coach',
        cedula: '12345678',
        correo,
        pago_config: {
          monto_base_usd: 300,
          frecuencia_pago: 'quincenal',
          metodos: ['pago_movil']
        }
      });

    expect(response.status).toBe(201);
    expect(response.body?.entrenador?._id).toBe('e1');
    expect(response.body?.usuario?.email).toBe(usuarioEsperado);
    expect(bcrypt.hash).toHaveBeenCalledWith('12345678', 10);
    expect(mockUserModel.create).toHaveBeenCalledWith(expect.objectContaining({
      email: usuarioEsperado,
      rol: 'entrenador',
      roles: ['entrenador']
    }));
    expect(mockEntrenadorModel.create).toHaveBeenCalledWith(expect.objectContaining({
      usuario: 'u-entrenador', correo: usuarioEsperado
    }));
  });

  test('rechaza correo de acceso ocupado sin crear ni vincular cuentas', async () => {
    mockEntrenadorModel.findOne.mockResolvedValue(null);
    mockUserModel.findOne.mockResolvedValue({ _id: 'otro' });
    const response = await request(app).post('/api/entrenadores')
      .set('Authorization', `Bearer ${makeToken({ id: 'admin1', rol: 'admin' })}`)
      .send({ nombre: 'Ana', apellido: 'Coach', cedula: '12345678', correo: 'otro@test.com' });
    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/otra cuenta/i);
    expect(mockUserModel.create).not.toHaveBeenCalled();
    expect(mockEntrenadorModel.create).not.toHaveBeenCalled();
  });

  test.each(['', 'coach@test.com'])('el entrenador nuevo inicia sesión con su correo y no con su cédula', async correo => {
    let usuario;
    mockEntrenadorModel.findOne.mockResolvedValue(null);
    mockUserModel.findOne.mockImplementation(async ({ email }) => email && usuario?.email === email ? usuario : null);
    mockUserModel.create.mockImplementation(async datos => {
      usuario = { _id: 'u-entrenador', ...datos };
      return usuario;
    });
    mockEntrenadorModel.create.mockResolvedValue({ _id: 'e1', nombre: 'Ana', apellido: 'Coach' });
    mockRepresentanteModel.findOne.mockReturnValue({ select: jest.fn().mockResolvedValue(null) });
    mockRoleCatalog([{ _id: 'r-entrenador', slug: 'entrenador', nombre: 'Entrenador', permisos: [], activo: true }]);
    bcrypt.hash.mockResolvedValue('hashed-pass');
    bcrypt.compare.mockResolvedValue(true);
    const creado = await request(app).post('/api/entrenadores')
      .set('Authorization', `Bearer ${makeToken({ id: 'admin1', rol: 'admin' })}`)
      .send({ nombre: 'Ana', apellido: 'Coach', cedula: '12345678', correo });
    expect(creado.status).toBe(201);
    const login = await request(app).post('/api/auth/login').send({ email: usuario.email, password: '12345678' });
    expect(login.status).toBe(200);
    expect(bcrypt.compare).toHaveBeenCalledWith('12345678', 'hashed-pass');
    const loginMayusculas = await request(app).post('/api/auth/login').send({ email: usuario.email.toUpperCase(), password: '12345678' });
    expect(loginMayusculas.status).toBe(200);
    const cedula = await request(app).post('/api/auth/login').send({ email: '12345678', password: '12345678' });
    expect(cedula.status).toBe(400);
  });

  test('administración actualiza correo y usuario de acceso conjuntamente', async () => {
    const { estado, session } = prepararTransaccion();
    mockEntrenadorModel.findById.mockReturnValue(perfilQuery(estado.entrenador));
    const response = await request(app).patch('/api/entrenadores/507f1f77bcf86cd799439011')
      .set('Authorization', `Bearer ${makeToken({ id: 'admin1', rol: 'admin' })}`)
      .send({ correo: 'Nuevo@Test.com' });
    expect(response.status).toBe(200);
    expect(estado.entrenador.correo).toBe('nuevo@test.com');
    expect(estado.usuario.email).toBe('nuevo@test.com');
    expect(estado.usuario.password).toBe('hash-anterior');
    expect(session.endSession).toHaveBeenCalled();
  });

  test('administración rechaza borrar correo y cuentas de correo duplicadas', async () => {
    const { estado } = prepararTransaccion({ usuarioDuplicado: { _id: 'otro' } });
    mockEntrenadorModel.findById.mockReturnValue(perfilQuery(estado.entrenador));
    const admin = `Bearer ${makeToken({ id: 'admin1', rol: 'admin' })}`;
    expect((await request(app).patch('/api/entrenadores/507f1f77bcf86cd799439011').set('Authorization', admin).send({ correo: '' })).status).toBe(400);
    expect((await request(app).patch('/api/entrenadores/507f1f77bcf86cd799439011').set('Authorization', admin).send({ correo: 'otro@test.com' })).status).toBe(409);
    expect(estado.entrenador.correo).toBe('ana@test.com');
    expect(estado.usuario.email).toBe('123');
  });

  test('POST /api/entrenadores responde 409 por cedula duplicada', async () => {
    const token = makeToken({ id: 'admin1', rol: 'admin' });

    mockEntrenadorModel.findOne.mockResolvedValue({ _id: 'existente' });

    const response = await request(app)
      .post('/api/entrenadores')
      .set('Authorization', `Bearer ${token}`)
      .send({ nombre: 'Ana', apellido: 'Coach', cedula: '12345678' });

    expect(response.status).toBe(409);
    expect(response.body?.error).toMatch(/cedula/i);
  });

  test('PATCH /api/entrenadores/:id/estado valida estado invalido', async () => {
    const token = makeToken({ id: 'admin1', rol: 'admin' });

    const response = await request(app)
      .patch('/api/entrenadores/507f1f77bcf86cd799439011/estado')
      .set('Authorization', `Bearer ${token}`)
      .send({ estado: 'pausado' });

    expect(response.status).toBe(400);
    expect(response.body?.error).toMatch(/estado invalido/i);
  });

  test('PATCH /api/entrenadores/:id/estado actualiza a inactivo', async () => {
    const token = makeToken({ id: 'admin1', rol: 'admin' });

    mockEntrenadorModel.findByIdAndUpdate.mockReturnValue({
      lean: jest.fn().mockResolvedValue({
        _id: '507f1f77bcf86cd799439011',
        estado: 'inactivo'
      })
    });

    const response = await request(app)
      .patch('/api/entrenadores/507f1f77bcf86cd799439011/estado')
      .set('Authorization', `Bearer ${token}`)
      .send({ estado: 'inactivo' });

    expect(response.status).toBe(200);
    expect(response.body?.entrenador?.estado).toBe('inactivo');
  });

  test('POST /api/entrenadores/:id/pagos exige monto equivalente en Bs cuando moneda es USD', async () => {
    const token = makeToken({ id: 'admin1', rol: 'admin' });

    mockEntrenadorModel.findById.mockResolvedValue({
      _id: '507f1f77bcf86cd799439011',
      pago_config: { monto_base_usd: 200, frecuencia_pago: 'quincenal' },
      pagos_nomina: [],
      save: jest.fn().mockResolvedValue(true)
    });

    const response = await request(app)
      .post('/api/entrenadores/507f1f77bcf86cd799439011/pagos')
      .set('Authorization', `Bearer ${token}`)
      .send({
        moneda: 'USD',
        tasa_bcv: 120,
        monto_base: 100,
        bono_ajuste: 0,
        deduccion: 0,
        monto_total_usd: 100,
        metodo_pago: 'transferencia'
      });

    expect(response.status).toBe(400);
    expect(response.body?.error).toMatch(/equivalente en Bs/i);
  });

  test('POST /api/entrenadores/:id/pagos registra pago nomina con USD y VES', async () => {
    const token = makeToken({ id: 'admin1', rol: 'admin' });

    const save = jest.fn().mockResolvedValue(true);
    const doc = {
      _id: '507f1f77bcf86cd799439011',
      pago_config: { monto_base_usd: 200, frecuencia_pago: 'quincenal' },
      pagos_nomina: [],
      save
    };
    mockEntrenadorModel.findById.mockResolvedValue(doc);

    const response = await request(app)
      .post('/api/entrenadores/507f1f77bcf86cd799439011/pagos')
      .set('Authorization', `Bearer ${token}`)
      .send({
        moneda: 'USD',
        tasa_bcv: 120,
        monto_base: 100,
        bono_ajuste: 10,
        deduccion: 0,
        monto_total_usd: 110,
        monto_total_ves: 13200,
        metodo_pago: 'transferencia',
        referencia: 'NOM-001',
        periodo: 'Julio 2026',
        periodo_clave: '2026-07-q2'
      });

    expect(response.status).toBe(201);
    expect(response.body?.pago?.monto_total_usd).toBe(110);
    expect(response.body?.pago?.monto_total_ves).toBe(13200);
    expect(save).toHaveBeenCalled();
  });

  test('POST /api/entrenadores/:id/pagos conserva salario base historico del mes', async () => {
    const token = makeToken({ id: 'admin1', rol: 'admin' });
    const save = jest.fn().mockResolvedValue(true);
    const doc = {
      _id: '507f1f77bcf86cd799439011',
      pago_config: { monto_base_usd: 600, frecuencia_pago: 'abonos' },
      pagos_nomina: [{
        fecha_pago: new Date('2026-08-15T12:00:00.000Z'),
        periodo: 'Abono 1',
        periodo_clave: '2026-08',
        frecuencia_pago: 'abonos',
        monto_base_mensual_usd: 300,
        monto_base_pago_usd: 100
      }],
      save
    };
    mockEntrenadorModel.findById.mockResolvedValue(doc);

    const response = await request(app)
      .post('/api/entrenadores/507f1f77bcf86cd799439011/pagos')
      .set('Authorization', `Bearer ${token}`)
      .send({
        moneda: 'USD',
        tasa_bcv: 120,
        monto_base: 200,
        monto_base_usd: 200,
        monto_base_ves: 24000,
        monto_total_usd: 200,
        monto_total_ves: 24000,
        metodo_pago: 'transferencia',
        periodo: 'Abono 2',
        periodo_clave: '2026-08',
        periodo_mes_clave: '2026-08'
      });

    expect(response.status).toBe(201);
    expect(response.body?.pago?.monto_base_mensual_usd).toBe(300);
    expect(save).toHaveBeenCalled();
  });

  test('GET /api/entrenadores/actividades-pendientes-nomina solo incluye pendientes', async () => {
    const token = makeToken({ id: 'admin1', rol: 'admin' });

    const entrenadores = [
      {
        _id: 'e1',
        nombre: 'Ana',
        apellido: 'Coach',
        estado: 'activo',
        fecha_ingreso: '2025-01-01T00:00:00.000Z',
        pago_config: { monto_base_usd: 200, frecuencia_pago: 'quincenal' },
        pagos_nomina: []
      },
      {
        _id: 'e2',
        nombre: 'Luis',
        apellido: 'Coach',
        estado: 'inactivo',
        fecha_ingreso: '2025-01-01T00:00:00.000Z',
        pago_config: { monto_base_usd: 200, frecuencia_pago: 'quincenal' },
        pagos_nomina: [{ periodo_clave: '2026-07-q2' }]
      }
    ];

    mockEntrenadorModel.find.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(entrenadores)
      })
    });

    const response = await request(app)
      .get('/api/entrenadores/actividades-pendientes-nomina?fecha=2026-07-30')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body?.actividades)).toBe(true);
    expect(response.body.actividades.some((item) => item.entrenadorId === 'e1')).toBe(true);
  });

  test('POST /api/auth/login retorna seleccion de rol cuando usuario tiene multiples roles', async () => {
    mockUserModel.findOne.mockResolvedValue({
      _id: 'u1',
      nombre: 'Usuario Multi',
      email: 'multi@test.com',
      password: 'hashed',
      rol: 'admin',
      roles: ['admin', 'entrenador'],
      roleId: 'r-admin',
      roleIds: ['r-admin', 'r-entrenador']
    });
    bcrypt.compare.mockResolvedValue(true);
    mockRepresentanteModel.findOne.mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: 'rep1' })
    });
    mockRoleCatalog([
      { _id: 'r-admin', slug: 'admin', nombre: 'Administrador', permisos: ['dashboard.view'], activo: true },
      { _id: 'r-entrenador', slug: 'entrenador', nombre: 'Entrenador', permisos: ['entrenadores.view'], activo: true }
    ]);

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: 'multi@test.com', password: '123456' });

    expect(response.status).toBe(200);
    expect(response.body?.requiereSeleccionRol).toBe(true);
    expect(Array.isArray(response.body?.user?.roles)).toBe(true);
    expect(response.body.user.roles).toEqual(expect.arrayContaining(['admin', 'entrenador']));
    expect(Array.isArray(response.body?.rolesDisponibles)).toBe(true);
    expect(response.body.rolesDisponibles).toHaveLength(2);
    expect(registrarOperacion).toHaveBeenCalledWith(expect.any(Object), {
      tipo: 'inicio_sesion',
      nombre: 'Inicio de sesion',
      detalle: 'Inicio de sesion exitoso.'
    }, { id: 'u1', nombre: 'Usuario Multi' });
  });

  test('POST /api/auth/select-role activa rol solicitado si esta asignado', async () => {
    const token = makeToken({ id: 'u1', rol: 'admin' });

    mockUserModel.findById.mockResolvedValue({
      _id: 'u1',
      nombre: 'Usuario Multi',
      email: 'multi@test.com',
      rol: 'admin',
      roles: ['admin', 'entrenador'],
      roleId: 'r-admin',
      roleIds: ['r-admin', 'r-entrenador']
    });
    mockRepresentanteModel.findOne.mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: 'rep1' })
    });
    mockRoleCatalog([
      { _id: 'r-admin', slug: 'admin', nombre: 'Administrador', permisos: ['dashboard.view'], activo: true },
      { _id: 'r-entrenador', slug: 'entrenador', nombre: 'Entrenador', permisos: ['entrenadores.view'], activo: true }
    ]);

    const response = await request(app)
      .post('/api/auth/select-role')
      .set('Authorization', `Bearer ${token}`)
      .send({ rolActivo: 'entrenador' });

    expect(response.status).toBe(200);
    expect(response.body?.user?.rolActivo).toBe('entrenador');
    expect(response.body?.requiereSeleccionRol).toBe(false);
  });
});
