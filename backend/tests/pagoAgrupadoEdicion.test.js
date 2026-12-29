process.env.JWT_SECRET_CURRENT = 'qa-grupos-conciliacion-secret';
jest.mock('../config/tenantBusinessConnection', () => ({ getTenantBusinessConnection: jest.fn().mockResolvedValue({}) }));
jest.mock('../services/conciliacionHistorial', () => ({
  pagosConfirmados: jest.fn().mockResolvedValue([]),
  serializarConfirmacion: jest.fn().mockResolvedValue(undefined),
  verificarConfirmacionManual: jest.fn().mockResolvedValue(undefined)
}));
jest.mock('../services/tenantModelService', () => ({ getTenantModel: jest.fn() }));
jest.mock('../models/PagoDetalle', () => ({}));
jest.mock('../models/Mensualidad', () => ({}));
jest.mock('../models/Alumno', () => ({}));
jest.mock('../models/PagoAgrupado', () => ({}));
jest.mock('../models/UniformePedido', () => ({}));
jest.mock('../services/paymentReceipt', () => ({
  guardarMensualidadConRecibo: (mensualidad, { session } = {}) => mensualidad.save(session ? { session } : undefined)
}));
jest.mock('../services/operacionService', () => ({ registrarOperacion: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../middleware/auth', () => ({ hasRequestPermission: jest.fn().mockReturnValue(true) }));
jest.mock('../services/paymentExchangeRate', () => ({ obtenerTasaPagoPorFecha: jest.fn() }));
jest.mock('../controllers/mensualidadController', () => ({
  aplicarRecargoMensualidadSegunConfig: jest.fn().mockResolvedValue(undefined),
  prepararRetiroRecargoAgrupado: (...args) => jest.requireActual('../controllers/mensualidadController').prepararRetiroRecargoAgrupado(...args)
}));

const { getTenantModel } = require('../services/tenantModelService');
const controller = require('../controllers/pagoDetalleController');
const conciliacion = require('../controllers/conciliacionController');
const { ejecutarConTransaccion } = require('../services/financeTransaction');
const { obtenerTasaPagoPorFecha } = require('../services/paymentExchangeRate');
const { hasRequestPermission } = require('../middleware/auth');
const ownership = require('../middleware/ownership');
const { identificarMovimiento, revisionRegistro, crearPrueba } = require('../services/conciliacionMovimiento');

const copiar = (value) => JSON.parse(JSON.stringify(value));
const fechaOriginal = '2026-10-06T12:00:00.000Z';
let datos;
let models;
let falloGuardado;
let antesDeTransaccion;

function documentar(modelo, value) {
  if (!value) return null;
  const documento = copiar(value);
  Object.defineProperties(documento, {
    increment: { value: () => { documento.__v = (documento.__v || 0) + 1; } },
    save: { value: jest.fn(async ({ session } = {}) => {
      if (falloGuardado === documento._id) throw new Error('Fallo simulado');
      documento.updatedAt = '2026-10-07T12:00:00.000Z';
      (session?.datos || datos)[modelo][documento._id] = copiar(documento);
      return documento;
    }) }
  });
  return documento;
}

function consulta(modelo, resolver) {
  let session;
  const query = {
    sort: () => query,
    select: () => query,
    lean: () => query,
    populate: () => query,
    session: (value) => { session = value; return query; },
    then: (resolve, reject) => Promise.resolve().then(() => {
      const value = resolver((session?.datos || datos)[modelo]);
      return Array.isArray(value) ? value.map((item) => documentar(modelo, item)) : documentar(modelo, value);
    }).then(resolve, reject)
  };
  return query;
}

beforeEach(() => {
  jest.clearAllMocks();
  hasRequestPermission.mockImplementation(jest.requireActual('../middleware/auth').hasRequestPermission);
  obtenerTasaPagoPorFecha.mockReset().mockResolvedValue({ tasa: 872.39, fecha_tasa: '2026-10-07', moneda: 'USD' });
  falloGuardado = null;
  antesDeTransaccion = null;
  const alumno = (id) => ({ _id: id, nombres: id, apellidos: 'Atleta', representante: 'r1', saldo_a_favor_mensualidades: 0 });
  datos = {
    PagoAgrupado: { g1: { _id: 'g1', codigo: 'PA-1', representante: 'r1', estado: 'En revision', cantidad_atletas: 2,
      monto_total: 28, monto_total_bs: 24427, tasa_aplicada: 872.39, fecha_pago: fechaOriginal,
      metodo_pago: 'Pago movil', referencia: '111111', updatedAt: fechaOriginal, __v: 0 } },
    PagoDetalle: {
      p1: { _id: 'p1', id_pago_agrupado: 'g1', id_mensualidad: 'm1', monto_pagado: 14, monto_pagado_bs: 12213.5 },
      p2: { _id: 'p2', id_pago_agrupado: 'g1', id_mensualidad: 'm2', monto_pagado: 14, monto_pagado_bs: 12213.5 }
    },
    Mensualidad: {
      m1: { _id: 'm1', id_alumno: alumno('a1'), monto_esperado: 14, estatus: 'En revision', saldo_a_favor_generado: 0, updatedAt: fechaOriginal },
      m2: { _id: 'm2', id_alumno: alumno('a2'), monto_esperado: 14, estatus: 'En revision', saldo_a_favor_generado: 0, updatedAt: fechaOriginal }
    },
    Alumno: { a1: alumno('a1'), a2: alumno('a2') },
    Representante: {}, TenantConfig: {}, UniformePedido: {}, PagoCampania: {}, MovimientoConciliado: {}
  };
  models = Object.fromEntries(Object.keys(datos).map((nombre) => [nombre, {
    findById: jest.fn((id) => consulta(nombre, (store) => store[id])),
    findOne: jest.fn((filter) => consulta(nombre, (store) => Object.values(store).find((value) =>
      Object.entries(filter).every(([key, expected]) => String(value[key]) === String(expected))))),
    find: jest.fn((filter) => consulta(nombre, (store) => Object.values(store).filter((value) =>
      Object.entries(filter).every(([key, expected]) => expected?.$in
        ? expected.$in.map(String).includes(String(value[key]?._id || value[key]))
        : (expected === null ? value[key] == null : String(value[key]?._id || value[key]) === String(expected)))))),
    create: jest.fn(async (value, { session } = {}) => {
      const store = (session?.datos || datos)[nombre];
      const crear = (item) => {
        const id = item._id || `${nombre}-${Object.keys(store).length + 1}`;
        store[id] = copiar({ ...item, _id: id });
        return documentar(nombre, store[id]);
      };
      return Array.isArray(value) ? value.map(crear) : crear(value);
    }),
    deleteMany: jest.fn((filter) => consulta(nombre, (store) => {
      for (const [id, value] of Object.entries(store)) {
        if (Object.entries(filter).every(([key, expected]) => String(value[key]) === String(expected))) delete store[id];
      }
      return null;
    }))
  }]));
  models.PagoAgrupado.db = { startSession: jest.fn(async () => {
    if (antesDeTransaccion) antesDeTransaccion();
    const session = {
      datos: copiar(datos),
      withTransaction: jest.fn(async (operacion) => { await operacion(); datos = session.datos; }),
      endSession: jest.fn().mockResolvedValue(undefined)
    };
    return session;
  }), db: { admin: () => ({ command: jest.fn().mockResolvedValue({ setName: 'test' }) }) } };
  models.MovimientoConciliado.init = jest.fn().mockResolvedValue(undefined);
  models.MovimientoConciliado.find = jest.fn((filter) => consulta('MovimientoConciliado', (store) =>
    Object.values(store).filter((value) => filter.$or
      ? filter.$or.some((condicion) => Object.entries(condicion).some(([key, esperado]) =>
        esperado.$in.some((id) => (Array.isArray(value[key]) ? value[key] : [value[key]]).includes(id))))
      : Object.entries(filter).every(([key, esperado]) => esperado?.$in
        ? esperado.$in.includes(value[key]) : value[key] === esperado))));
  getTenantModel.mockImplementation((connection, nombre) => models[nombre]);
});

function solicitud(overrides = {}) {
  return {
    params: { id: 'g1' }, tenantId: 'test', user: { id: 'admin', rol: 'admin' },
    body: { version: `0:${fechaOriginal}`, monto_total: 28, monto_total_bs: 24427.01,
      fecha_pago: '2026-10-07', metodo_pago: 'Pago movil', referencia: '262626', telefono_pago: '04125505924',
      cedula_titular: 'V-14750046', nota: 'Corregido',
      asignaciones: [{ id_pago: 'p1', monto_pagado: 14 }, { id_pago: 'p2', monto_pagado: 14 }], ...overrides }
  };
}

async function eliminarGrupo(overrides = {}, usuario) {
  const req = solicitud({ mensualidades: [
    { id_mensualidad: 'm1', version: `0:${fechaOriginal}` },
    { id_mensualidad: 'm2', version: `0:${fechaOriginal}` }
  ], ...overrides });
  if (usuario) req.user = usuario;
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.eliminarPagoAgrupado(req, res);
  return res;
}

test.each([
  { dia: 11, total: 35, totalBs: 31556.61, recargo: 0 },
  { dia: 16, total: 45, totalBs: 40572.78, recargo: 5 }
])('registro agrupado respeta limite personalizado 16 aunque el global sea 6 (dia $dia)', async ({ dia, total, totalBs, recargo }) => {
  datos.PagoDetalle = {};
  for (const [id, monto] of [['m1', 20], ['m2', 15]]) {
    Object.assign(datos.Mensualidad[id], { mes: 11, anio: 2026, monto_esperado: monto,
      monto_sin_recargo_usd: monto, estatus: 'Pendiente', recargo_aplicado_usd: 0 });
    Object.assign(datos.Mensualidad[id].id_alumno, { dia_limite_personalizado: 16,
      aplicar_recargo_mensualidad: true, tipo_mensualidad: 'normal' });
    models.Mensualidad.findById.mockImplementationOnce(() => {
      const query = consulta('Mensualidad', (store) => store[id]);
      query.populate = (path, seleccion) => {
        if (!seleccion) return query;
        return { then: (resolve, reject) => query.then((documento) => {
          const campos = new Set(['_id', ...seleccion.split(' ')]);
          documento.id_alumno = Object.fromEntries(Object.entries(documento.id_alumno)
            .filter(([campo]) => campos.has(campo)));
          return documento;
        }).then(resolve, reject) };
      };
      return query;
    });
  }
  const { aplicarRecargoMensualidadSegunConfig } = require('../controllers/mensualidadController');
  const aplicarRecargoReal = jest.requireActual('../controllers/mensualidadController').aplicarRecargoMensualidadSegunConfig;
  aplicarRecargoMensualidadSegunConfig.mockImplementation((mensualidad, opciones) => aplicarRecargoReal(mensualidad, {
    ...opciones, cobroConfig: { dia_vencimiento: 6, dias_gracia: 0, recargo_usd: 5 },
    fechaReferencia: new Date(`2026-11-${dia}T16:00:00.000Z`), persistir: false
  }));
  try {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await controller.registrarPagoAgrupado(solicitud({ monto_total: total.toFixed(2), monto_total_bs: totalBs.toFixed(2),
      fecha_pago: `2026-11-${dia}`, asignaciones: [
        { id_mensualidad: 'm1', credito_a_aplicar: 0 }, { id_mensualidad: 'm2', credito_a_aplicar: 0 }
      ] }), res);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ monto_total: total }));
    expect(res.status).toHaveBeenCalledWith(201);
    expect(datos.Mensualidad.m1.recargo_aplicado_usd).toBe(recargo);
    expect(datos.Mensualidad.m2.recargo_aplicado_usd).toBe(recargo);
  } finally {
    aplicarRecargoMensualidadSegunConfig.mockReset().mockResolvedValue(undefined);
  }
});

test.each([
  ['111111', '24427', 'match_total', true],
  ['111111', '24000', 'match_parcial', true],
  ['999999', '1', 'sin_coincidencia_sistema', true],
  ['111111', '24427', 'match_total', false]
])('conciliacion identifica atletas del grupo en %s/%s/%s (detalle=%s)', async (referencia, monto, categoria, conDetalle) => {
  const detalles = conDetalle ? [
    { _id: 'p1', id_pago_agrupado: 'g1', id_mensualidad: datos.Mensualidad.m1, monto_esperado_usd: 10, monto_esperado_bs: 8948.88 },
    { _id: 'p2', id_pago_agrupado: 'g1', id_mensualidad: datos.Mensualidad.m2, monto_esperado_usd: 10, monto_esperado_bs: 8948.88 },
    { _id: 'p1', id_pago_agrupado: 'g1', id_mensualidad: datos.Mensualidad.m1, monto_esperado_usd: 10, monto_esperado_bs: 8948.88 }
  ] : [];
  models.PagoDetalle.find
    .mockImplementationOnce(() => ({ select: jest.fn().mockResolvedValue([]) }))
    .mockImplementationOnce(() => ({ select: jest.fn().mockReturnValue({
      populate: jest.fn().mockResolvedValue(detalles)
    }) }));
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await conciliacion.previsualizarConciliacion({ tenantId: 'test', user: { id: 'admin', rol: 'admin' },
    query: { tipo_conciliacion: 'mensualidades', banco: '0102' },
    file: { originalname: 'estado.txt', buffer: Buffer.from(`Referencia;Monto;Fecha\n${referencia};${monto};${categoria === 'sin_coincidencia_sistema' ? '01/01/2025' : '06/10/2026'}`) }
  }, res);
  expect(res.status).not.toHaveBeenCalled();
  const respuesta = res.json.mock.calls[0][0];
  expect(respuesta[categoria][0].sistema).toMatchObject({
    pago_agrupado_id: 'g1', alumno: conDetalle ? 'a1 Atleta / a2 Atleta' : '2 atletas', contexto: 'Pago agrupado PA-1',
    monto_bs: 24427, monto_esperado_usd: conDetalle ? 20 : null, monto_esperado_bs: conDetalle ? 17897.76 : null
  });
  expect(models.PagoDetalle.find).toHaveBeenLastCalledWith({ id_pago_agrupado: { $in: ['g1'] } });
  expect(models.PagoDetalle.create).not.toHaveBeenCalled();
});

test.each([
  { caso: 'esperados guardados', usd: 10, bs: 8948.88, esperadoUsd: 20, esperadoBs: 17897.76 },
  { caso: 'historico sin esperados', esperadoUsd: 20, esperadoBs: null },
  { caso: 'esperados cero', usd: 0, bs: 0, esperadoUsd: 0, esperadoBs: 0 },
  { caso: 'importes invalidos', usd: 'invalido', bs: 'invalido', esperadoUsd: null, esperadoBs: null },
  { caso: 'cuota no disponible', sinCuota: true, esperadoUsd: null, esperadoBs: null },
  { caso: 'asignacion faltante', incompleto: true, usd: 10, bs: 8948.88, esperadoUsd: null, esperadoBs: null }
])('conciliacion no confunde transferencia de 2000 USD con esperado: $caso', async (opcion) => {
  datos.PagoAgrupado.g1.monto_total = 2000;
  datos.PagoAgrupado.g1.monto_total_bs = 1789775;
  const detalles = ['m1', 'm2'].map((id, indice) => ({
    _id: `p${indice + 1}`, id_pago_agrupado: 'g1',
    id_mensualidad: opcion.sinCuota ? null : { ...datos.Mensualidad[id], monto_esperado: 10 },
    monto_esperado_usd: opcion.usd, monto_esperado_bs: opcion.bs
  }));
  models.PagoDetalle.find
    .mockImplementationOnce(() => ({ select: jest.fn().mockResolvedValue([]) }))
    .mockImplementationOnce(() => ({ select: jest.fn().mockReturnValue({
      populate: jest.fn().mockResolvedValue(opcion.incompleto ? detalles.slice(0, 1) : detalles)
    }) }));
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await conciliacion.previsualizarConciliacion({ tenantId: 'test', user: { id: 'admin', rol: 'admin' },
    query: { tipo_conciliacion: 'mensualidades', banco: '0102' },
    file: { originalname: 'estado.txt', buffer: Buffer.from('Referencia;Monto;Fecha\n111111;17897.75;06/10/2026') }
  }, res);
  expect(res.status).not.toHaveBeenCalled();
  const respuesta = res.json.mock.calls[0][0];
  expect(respuesta.match_parcial[0].sistema).toMatchObject({
    monto_bs: 1789775, monto_esperado_usd: opcion.esperadoUsd, monto_esperado_bs: opcion.esperadoBs
  });
  expect(respuesta.pago_ids_confirmables).toEqual([]);
  expect(models.PagoDetalle.create).not.toHaveBeenCalled();
});

test('elimina el grupo completo y recalcula ambas atletas conservando pagos ajenos', async () => {
  datos.PagoDetalle.otro = { _id: 'otro', id_mensualidad: 'm1', monto_pagado: 2 };
  const res = await eliminarGrupo();
  expect(res.status).not.toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ mensualidades_actualizadas: 2 }));
  expect(datos.PagoAgrupado).toEqual({});
  expect(Object.keys(datos.PagoDetalle)).toEqual(['otro']);
  expect(datos.Mensualidad.m1.estatus).toBe('En revision');
  expect(datos.Mensualidad.m2.estatus).toBe('Pendiente');
  expect((await eliminarGrupo()).status).toHaveBeenCalledWith(404);
});

test('eliminar revierte los excedentes de todas las atletas', async () => {
  for (const id of ['m1', 'm2']) {
    datos.Mensualidad[id].monto_esperado = 10;
    datos.Mensualidad[id].saldo_a_favor_generado = 4;
  }
  datos.Alumno.a1.saldo_a_favor_mensualidades = 7;
  datos.Alumno.a2.saldo_a_favor_mensualidades = 4;
  expect((await eliminarGrupo()).status).not.toHaveBeenCalled();
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(3);
  expect(datos.Alumno.a2.saldo_a_favor_mensualidades).toBe(0);
});

test.each(['fallo segunda atleta', 'saldo consumido', 'version grupo', 'version mensualidad', 'asignacion faltante', 'sin permiso', 'sin transacciones'])('no elimina nada ante %s', async (caso) => {
  let body = {};
  let usuario;
  if (caso === 'fallo segunda atleta') falloGuardado = 'm2';
  if (caso === 'saldo consumido') {
    datos.Mensualidad.m2.saldo_a_favor_generado = 4;
    datos.Alumno.a2.saldo_a_favor_mensualidades = 0;
  }
  if (caso === 'version grupo') body = { version: 'antigua' };
  if (caso === 'version mensualidad') datos.Mensualidad.m2.__v = 1;
  if (caso === 'asignacion faltante') delete datos.PagoDetalle.p2;
  if (caso === 'sin permiso') usuario = { id: 'ajeno', rol: 'usuario' };
  if (caso === 'sin transacciones') models.PagoAgrupado.db.startSession = undefined;
  const originales = copiar(datos);
  expect((await eliminarGrupo(body, usuario)).status).toHaveBeenCalled();
  expect(datos).toEqual(originales);
});

async function editarSeptiembre(monto = 28.48) {
  const req = solicitud({ monto_pagado: monto, monto_pagado_bs: monto * 1000 });
  req.params = { id_pago: 'p1' };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.editarPago(req, res);
  return res;
}

function prepararEdicionSeptiembre() {
  delete datos.PagoDetalle.p1.id_pago_agrupado;
  datos.PagoDetalle.p1.monto_pagado = 24;
  Object.assign(datos.Mensualidad.m1, { mes: 9, anio: 2026, monto_esperado: 24 });
  datos.Mensualidad.oct = { _id: 'oct', id_alumno: 'a1', mes: 10, anio: 2026,
    monto_esperado: 20, estatus: 'Pendiente', saldo_a_favor_generado: 0 };
  models.PagoDetalle.db = models.PagoAgrupado.db;
}

function prepararDeudaBaja() {
  prepararEdicionSeptiembre();
  delete datos.PagoDetalle.p1;
  Object.assign(datos.Alumno.a1, { activo: false, dado_de_baja: true });
  Object.assign(datos.Mensualidad.m1, { mes: 8, monto_esperado: 18, estatus: 'Insolvente',
    id_alumno: copiar(datos.Alumno.a1) });
  Object.assign(datos.Mensualidad.oct, { mes: 9, monto_esperado: 18, estatus: 'Insolvente' });
}

async function registrarAbonoBaja(monto = 30) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.registrarPago(solicitud({ id_mensualidad: 'm1', credito_a_aplicar: '0',
    monto_pagado: monto, monto_pagado_bs: monto * 1000 }), res);
  return res;
}

test.each([5, 18, 30])('admin_dos con gestion registra %s conservando su rol y el origen administrativo', async (monto) => {
  prepararDeudaBaja();
  const req = solicitud({ id_mensualidad: 'm1', credito_a_aplicar: '0',
    monto_pagado: monto, monto_pagado_bs: monto * 1000 });
  req.user = { id: 'admin', rol: 'admin_dos', permisos: ['mensualidades.view', 'mensualidades.manage'] };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.registrarPago(req, res);
  expect(res.status).not.toHaveBeenCalled();
  const pagos = Object.values(datos.PagoDetalle).filter((pago) => pago.id_mensualidad === 'm1');
  expect(pagos).toHaveLength(1);
  expect(pagos[0]).toMatchObject({ monto_pagado: monto,
    registrado_por: { rol: 'admin_dos', origen: 'admin_portal' } });
  expect(datos.Mensualidad.m1.estatus).toBe(monto < 18 ? 'Abono' : 'Pagado');
  if (monto > 18) expect(datos.Mensualidad.oct).toMatchObject({ credito_aplicado: 12, monto_esperado: 6 });
});

test('admin_dos sin gestion no obtiene privilegios para registrar abonos', async () => {
  prepararDeudaBaja();
  const originales = copiar(datos);
  const req = solicitud({ id_mensualidad: 'm1', monto_pagado: 5, monto_pagado_bs: 5000 });
  req.user = { id: 'admin', rol: 'admin_dos', permisos: ['mensualidades.view'] };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.registrarPago(req, res);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'Este alumno no tiene habilitado pago en cuotas' }));
  expect(datos).toEqual(originales);
});

test('admin_dos con gestion no registra abonos sin transacciones', async () => {
  prepararDeudaBaja();
  models.PagoAgrupado.db.startSession = undefined;
  const originales = copiar(datos);
  const req = solicitud({ id_mensualidad: 'm1', credito_a_aplicar: '0', monto_pagado: 5, monto_pagado_bs: 5000 });
  req.user = { id: 'admin', rol: 'admin_dos', permisos: ['mensualidades.manage'] };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.registrarPago(req, res);
  expect(res.status).toHaveBeenCalledWith(503);
  expect(datos).toEqual(originales);
});

test.each([false, true])('edicion de admin_dos aplica el permiso de gestion para abonos (gestion=%s)', async (gestion) => {
  prepararEdicionSeptiembre();
  datos.PagoDetalle.p1.monto_pagado = 5;
  datos.PagoDetalle.p1.verificacion_pendiente = true;
  datos.Mensualidad.m1.estatus = 'Abono';
  const originales = copiar(datos);
  const req = solicitud({ monto_pagado: 8, monto_pagado_bs: 8000 });
  req.params = { id_pago: 'p1' };
  req.user = { id: 'admin', rol: 'admin_dos', permisos: gestion ? ['mensualidades.manage'] : ['mensualidades.view'] };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.editarPago(req, res);
  if (gestion) {
    expect(res.status).not.toHaveBeenCalled();
    expect(datos.PagoDetalle.p1.monto_pagado).toBe(8);
  } else {
    expect(res.status).toHaveBeenCalledWith(400);
    expect(datos).toEqual(originales);
  }
});

test.each([false, true])('registro administrativo aplica 30 a deudas de 18 y 18 sin reactivar (baja=%s)', async (baja) => {
  prepararDeudaBaja();
  datos.Alumno.a1.activo = !baja;
  datos.Alumno.a1.dado_de_baja = baja;
  datos.Mensualidad.m1.id_alumno = copiar(datos.Alumno.a1);
  expect((await registrarAbonoBaja()).status).not.toHaveBeenCalled();
  expect(datos.Mensualidad.m1).toMatchObject({ estatus: 'Pagado', saldo_a_favor_generado: 12 });
  expect(datos.Mensualidad.oct).toMatchObject({ monto_esperado: 6, credito_aplicado: 12,
    estatus: 'Abono', credito_en_revision: 0 });
  expect(datos.Alumno.a1).toMatchObject({ saldo_a_favor_mensualidades: 0, activo: !baja, dado_de_baja: baja });
  const pagos = Object.values(datos.PagoDetalle).filter((pago) => pago.id_mensualidad === 'm1');
  expect(pagos).toHaveLength(1);
  expect(pagos[0].monto_pagado).toBe(30);
  expect(Object.values(datos.PagoDetalle).filter((pago) => pago.id_mensualidad === 'oct')).toHaveLength(0);
});

test.each([[48, 0, 6], [60, 6, 0]])('registro de baja reparte %s entre meses existentes y solo conserva sobrante real', async (monto, saldo, pendiente) => {
  prepararDeudaBaja();
  datos.Mensualidad.nov = { ...datos.Mensualidad.oct, _id: 'nov', mes: 10 };
  expect((await registrarAbonoBaja(monto)).status).not.toHaveBeenCalled();
  expect(datos.Mensualidad.oct).toMatchObject({ monto_esperado: 0, credito_aplicado: 18, estatus: 'Pagado' });
  expect(datos.Mensualidad.nov).toMatchObject({ monto_esperado: pendiente, credito_aplicado: 18 - pendiente,
    estatus: pendiente ? 'Abono' : 'Pagado' });
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(saldo);
  expect(Object.keys(datos.Mensualidad)).toHaveLength(4);
});

test('registro de baja respeta abonos previos en el mes siguiente', async () => {
  prepararDeudaBaja();
  datos.Mensualidad.oct.estatus = 'Abono';
  datos.PagoDetalle.abono = { _id: 'abono', id_mensualidad: 'oct', monto_pagado: 10 };
  expect((await registrarAbonoBaja()).status).not.toHaveBeenCalled();
  expect(datos.Mensualidad.oct).toMatchObject({ monto_esperado: 10, credito_aplicado: 8, estatus: 'Pagado' });
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(4);
  expect(datos.PagoDetalle.abono.monto_pagado).toBe(10);
});

test('fallo aplicando excedente de baja revierte el pago y todas las mensualidades', async () => {
  prepararDeudaBaja();
  falloGuardado = 'oct';
  const originales = copiar(datos);
  expect((await registrarAbonoBaja()).status).toHaveBeenCalledWith(500);
  expect(datos).toEqual(originales);
});

test('editar septiembre aplica el excedente a octubre ya generado sin duplicarlo al repetir', async () => {
  prepararEdicionSeptiembre();
  expect((await editarSeptiembre()).status).not.toHaveBeenCalled();
  expect(datos.Mensualidad.m1).toMatchObject({ estatus: 'En revision', saldo_a_favor_generado: 4.48 });
  expect(datos.Mensualidad.oct).toMatchObject({ monto_esperado: 15.52, credito_aplicado: 4.48, estatus: 'En revision',
    credito_en_revision: 4.48, credito_origenes: [{ id_mensualidad: 'm1', monto: 4.48 }] });
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(0);
  expect((await editarSeptiembre()).status).not.toHaveBeenCalled();
  expect(datos.Mensualidad.oct.credito_aplicado).toBe(4.48);
});

test('un fallo al recalcular octubre revierte tambien la edicion del pago de septiembre', async () => {
  prepararEdicionSeptiembre();
  falloGuardado = 'oct';
  const originales = copiar(datos);
  expect((await editarSeptiembre()).status).toHaveBeenCalledWith(500);
  expect(datos).toEqual(originales);
});

test('edicion distribuye excedentes cronologicamente entre cuotas existentes y conserva el sobrante', async () => {
  prepararEdicionSeptiembre();
  const octubre = datos.Mensualidad.oct;
  delete datos.Mensualidad.oct;
  datos.Mensualidad.ene = { ...octubre, _id: 'ene', mes: 1, anio: 2027 };
  datos.Mensualidad.nov = { ...octubre, _id: 'nov', mes: 11 };
  datos.Mensualidad.oct = octubre;
  expect((await editarSeptiembre(89)).status).not.toHaveBeenCalled();
  for (const id of ['oct', 'nov', 'ene']) {
    expect(datos.Mensualidad[id]).toMatchObject({ monto_esperado: 0, credito_aplicado: 20, estatus: 'En revision' });
  }
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(5);
  expect(Object.keys(datos.PagoDetalle)).toEqual(['p1', 'p2']);
});

test.each(['Pagado', 'En revision', 'Exonerado'])('edicion no aplica credito a octubre %s', async (estatus) => {
  prepararEdicionSeptiembre();
  datos.Mensualidad.oct.estatus = estatus;
  const original = copiar(datos.Mensualidad.oct);
  expect((await editarSeptiembre()).status).not.toHaveBeenCalled();
  expect(datos.Mensualidad.oct).toEqual(original);
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(4.48);
});

test('edicion respeta abonos de octubre y no genera excedentes ficticios', async () => {
  prepararEdicionSeptiembre();
  datos.Mensualidad.oct.estatus = 'Abono';
  datos.PagoDetalle.abono = { _id: 'abono', id_mensualidad: 'oct', monto_pagado: 18 };
  expect((await editarSeptiembre()).status).not.toHaveBeenCalled();
  expect(datos.Mensualidad.oct).toMatchObject({ monto_esperado: 18, credito_aplicado: 2, estatus: 'En revision', saldo_a_favor_generado: 0 });
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(2.48);
});

test('edicion aplica saldo de septiembre a octubre sin usarlo retroactivamente en agosto', async () => {
  prepararEdicionSeptiembre();
  datos.Mensualidad.ago = { ...datos.Mensualidad.oct, _id: 'ago', mes: 8 };
  expect((await editarSeptiembre()).status).not.toHaveBeenCalled();
  expect(datos.Mensualidad.oct).toMatchObject({ monto_esperado: 15.52, credito_aplicado: 4.48 });
  expect(datos.Mensualidad.ago.monto_esperado).toBe(20);
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(0);
});

test('edicion sin transacciones no guarda cambios', async () => {
  prepararEdicionSeptiembre();
  models.PagoDetalle.db.startSession = undefined;
  const originales = copiar(datos);
  expect((await editarSeptiembre()).status).toHaveBeenCalledWith(503);
  expect(datos).toEqual(originales);
});

test('reducir un excedente ya consumido revierte el credito aplicado', async () => {
  prepararEdicionSeptiembre();
  await editarSeptiembre();
  expect((await editarSeptiembre(24)).status).not.toHaveBeenCalled();
  expect(datos.Mensualidad.oct).toMatchObject({ monto_esperado: 20, credito_aplicado: 0 });
});

function prepararOctubreConCredito() {
  datos.Representante.r1 = { _id: 'r1', usuario: 'u1' };
  datos.Alumno.a1.saldo_a_favor_mensualidades = 1.03;
  datos.Alumno.a2.saldo_a_favor_mensualidades = 1.02;
  for (const [id, alumno] of [['oct1', 'a1'], ['oct2', 'a2']]) {
    datos.Mensualidad[id] = { _id: id, id_alumno: copiar(datos.Alumno[alumno]), mes: 10, anio: 2026,
      monto_base: 15, monto_esperado: 19, monto_sin_recargo_usd: 15, recargo_aplicado_usd: 4,
      saldo_a_favor_generado: 0, estatus: 'Insolvente', updatedAt: fechaOriginal };
  }
}

test('admin_dos conserva el saldo disponible al declarar credito cero', async () => {
  prepararOctubreConCredito();
  const req = solicitud({ id_mensualidad: 'oct1', credito_a_aplicar: '0',
    monto_pagado: 19, monto_pagado_bs: 19000 });
  req.user = { id: 'admin', rol: 'admin_dos', permisos: ['mensualidades.manage'] };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.registrarPago(req, res);
  expect(res.status).not.toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ credito_aplicado: 0 }));
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(1.03);
  expect(datos.Mensualidad.oct1.credito_aplicado || 0).toBe(0);
});

async function registrarConCredito(agrupado = false, credito = 1.03) {
  const req = solicitud();
  req.user = { id: 'u1', rol: 'usuario' };
  req.body = agrupado ? { monto_total: 35.95, monto_total_bs: 31415.52, fecha_pago: '2026-10-07', metodo_pago: 'Pago movil', referencia: '262626',
    asignaciones: [{ id_mensualidad: 'oct1', credito_a_aplicar: credito }, { id_mensualidad: 'oct2', credito_a_aplicar: 1.02 }] }
    : { id_mensualidad: 'oct1', credito_a_aplicar: credito, monto_pagado: 17.97, monto_pagado_bs: 15703.39, fecha_pago: '2026-10-07', metodo_pago: 'Pago movil', referencia: '262626' };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller[agrupado ? 'registrarPagoAgrupado' : 'registrarPago'](req, res);
  return res;
}

test('registrar pago agrupado no acepta el usuario directo de atletas de otro representante', async () => {
  prepararOctubreConCredito();
  datos.Representante.r1.usuario = 'otro';
  for (const mensualidad of [datos.Mensualidad.oct1, datos.Mensualidad.oct2]) mensualidad.id_alumno.usuario = 'u1';
  const originales = copiar(datos);

  expect((await registrarConCredito(true)).status).toHaveBeenCalledWith(403);
  expect(datos).toEqual(originales);
  expect(models.PagoDetalle.create).not.toHaveBeenCalled();
  expect(models.PagoAgrupado.create).not.toHaveBeenCalled();
});

test('el usuario directo registra un pago individual aunque el representante sea otra cuenta', async () => {
  prepararOctubreConCredito();
  datos.Representante.r1.usuario = 'otro';
  datos.Mensualidad.oct1.id_alumno.usuario = 'u1';
  const res = await registrarConCredito();
  expect(res.status).not.toHaveBeenCalled();
  expect(Object.values(datos.PagoDetalle).filter((pago) => pago.id_mensualidad === 'oct1')).toHaveLength(1);
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(0);
});

test('el usuario directo aplica credito a su propia mensualidad', async () => {
  prepararOctubreConCredito();
  datos.Representante.r1.usuario = 'otro';
  datos.Mensualidad.oct1.id_alumno.usuario = 'u1';
  datos.Alumno.a1.saldo_a_favor_mensualidades = 19;
  datos.Mensualidad.oct1.id_alumno.saldo_a_favor_mensualidades = 19;
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.aplicarCreditoSinTransferencia({
    ...solicitud({ id_mensualidad: 'oct1', credito_a_aplicar: 19 }), user: { id: 'u1', rol: 'usuario' }
  }, res);
  expect(res.status).not.toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ credito_aplicado: 19, restante: 0 }));
});

test('el pago individual revalida el usuario directo dentro de la transaccion', async () => {
  prepararOctubreConCredito();
  datos.Representante.r1.usuario = 'otro';
  datos.Mensualidad.oct1.id_alumno.usuario = 'u1';
  antesDeTransaccion = () => { datos.Mensualidad.oct1.id_alumno.usuario = 'otro'; };
  expect((await registrarConCredito()).status).toHaveBeenCalledWith(403);
  expect(models.PagoDetalle.create).not.toHaveBeenCalled();
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(1.03);
});

test.each([
  ['ensureMensualidadOwnershipFromBody', { body: { id_mensualidad: 'm1' } }],
  ['ensureMensualidadOwnershipFromParam', { params: { id_mensualidad: 'm1' } }],
  ['ensurePagoOwnershipFromParam', { params: { id_pago: 'p1' } }]
])('%s autoriza al usuario directo de la atleta', async (metodo, datosReq) => {
  datos.Representante.r1 = { _id: 'r1', usuario: 'otro' };
  datos.Mensualidad.m1.id_alumno.usuario = 'u1';
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const next = jest.fn();
  await ownership[metodo]()({ ...datosReq, user: { id: 'u1', rol: 'usuario' } }, res, next);
  expect(res.status).not.toHaveBeenCalled();
  expect(next).toHaveBeenCalledTimes(1);
});

test.each(['sin representante', 'representante inexistente', 'representante sin usuario', 'usuario sin id'])(
  'el registro agrupado no autoriza por usuario directo cuando hay %s', async (caso) => {
    prepararOctubreConCredito();
    for (const mensualidad of [datos.Mensualidad.oct1, datos.Mensualidad.oct2]) mensualidad.id_alumno.usuario = 'u1';
    if (caso === 'sin representante') datos.Mensualidad.oct1.id_alumno.representante = null;
    if (caso === 'representante inexistente') delete datos.Representante.r1;
    if (caso === 'representante sin usuario' || caso === 'usuario sin id') delete datos.Representante.r1.usuario;
    const originales = copiar(datos);
    const req = solicitud({ monto_total: 35.95, monto_total_bs: 31415.52,
      asignaciones: [{ id_mensualidad: 'oct1' }, { id_mensualidad: 'oct2' }] });
    req.user = { rol: 'usuario', ...(caso === 'usuario sin id' ? {} : { id: 'u1' }) };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await controller.registrarPagoAgrupado(req, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(datos).toEqual(originales);
  }
);

test.each([
  ['ensureMensualidadOwnershipFromBody', { body: { id_mensualidad: 'm1' } }],
  ['ensureMensualidadOwnershipFromParam', { params: { id_mensualidad: 'm1' } }],
  ['ensurePagoOwnershipFromParam', { params: { id_pago: 'p1' } }],
  ['ensurePagoAgrupadoOwnershipFromParam', { params: { id: 'g1' } }]
])('%s permite al representante real sin usuario directo en la atleta', async (metodo, datosReq) => {
  datos.Representante.r1 = { _id: 'r1', usuario: 'u1' };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const next = jest.fn();
  await ownership[metodo]()({ ...datosReq, user: { id: 'u1', rol: 'usuario' } }, res, next);
  expect(res.status).not.toHaveBeenCalled();
  expect(next).toHaveBeenCalledTimes(1);
});

test('la validacion comprueba en base de datos incluso un representante poblado', async () => {
  datos.Representante.r1 = { _id: 'r1', usuario: 'otro' };
  datos.Mensualidad.m1.id_alumno.representante = { _id: 'r1', usuario: 'u1' };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const next = jest.fn();
  await ownership.ensureMensualidadOwnershipFromBody()({
    body: { id_mensualidad: 'm1' }, user: { id: 'u1', rol: 'usuario' }
  }, res, next);
  expect(res.status).toHaveBeenCalledWith(403);
  expect(next).not.toHaveBeenCalled();
});

test('el registro agrupado revalida al representante aunque ambas atletas tengan usuario directo', async () => {
  prepararOctubreConCredito();
  for (const mensualidad of [datos.Mensualidad.oct1, datos.Mensualidad.oct2]) mensualidad.id_alumno.usuario = 'u1';
  antesDeTransaccion = () => { datos.Representante.r1.usuario = 'otro'; };
  expect((await registrarConCredito(true)).status).toHaveBeenCalledWith(409);
  expect(Object.keys(datos.PagoAgrupado)).toEqual(['g1']);
  expect(Object.keys(datos.PagoDetalle)).toEqual(['p1', 'p2']);
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(1.03);
  expect(datos.Alumno.a2.saldo_a_favor_mensualidades).toBe(1.02);
});

test('el registro agrupado rechaza un cambio de representante entre validacion y guardado', async () => {
  prepararOctubreConCredito();
  datos.Representante.r2 = { _id: 'r2', usuario: 'u1' };
  antesDeTransaccion = () => { datos.Mensualidad.oct2.id_alumno.representante = 'r2'; };
  expect((await registrarConCredito(true)).status).toHaveBeenCalledWith(409);
  expect(Object.keys(datos.PagoAgrupado)).toEqual(['g1']);
  expect(Object.keys(datos.PagoDetalle)).toEqual(['p1', 'p2']);
});

test('el registro agrupado no mezcla fichas de representante aunque pertenezcan al mismo usuario', async () => {
  prepararOctubreConCredito();
  datos.Representante.r2 = { _id: 'r2', usuario: 'u1' };
  datos.Mensualidad.oct2.id_alumno.representante = 'r2';
  const originales = copiar(datos);
  const res = await registrarConCredito(true);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(res.json).toHaveBeenCalledWith({ error: 'Todas las atletas deben pertenecer al mismo representante' });
  expect(datos).toEqual(originales);
});

test('pago de octubre consume 1.03 de credito y registra solo 17.97 de transferencia', async () => {
  prepararOctubreConCredito();
  const res = await registrarConCredito();
  expect(res.status).not.toHaveBeenCalled();
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(0);
  expect(datos.Mensualidad.oct1).toMatchObject({ credito_aplicado: 1.03, monto_esperado: 17.97, estatus: 'En revision', saldo_a_favor_generado: 0 });
  const pagos = Object.values(datos.PagoDetalle).filter((item) => item.id_mensualidad === 'oct1');
  expect(pagos).toHaveLength(1);
  expect(pagos[0].monto_pagado).toBe(17.97);
  expect(datos.Alumno.a2.saldo_a_favor_mensualidades).toBe(1.02);
});

test('pago agrupado consume el credito de cada atleta y conserva transferencia neta', async () => {
  prepararOctubreConCredito();
  expect((await registrarConCredito(true)).status).toHaveBeenCalledWith(201);
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(0);
  expect(datos.Alumno.a2.saldo_a_favor_mensualidades).toBe(0);
  expect(datos.Mensualidad.oct1.credito_aplicado).toBe(1.03);
  expect(datos.Mensualidad.oct2.credito_aplicado).toBe(1.02);
  const grupo = Object.values(datos.PagoAgrupado).find((item) => item._id !== 'g1');
  expect(grupo.monto_total).toBe(35.95);
  const pagos = Object.values(datos.PagoDetalle).filter((item) => item.id_pago_agrupado === grupo._id);
  expect(pagos.map((item) => item.monto_pagado)).toEqual([17.97, 17.98]);
});

test.each([
  [80.05, 70100, 201],
  [80.12, 70157.12, 201],
  [81, 8100, 201],
  [79.01, 7901, 201],
  [79, 7900, 201],
  [81.01, 8101, 201],
  [91.13, 80000, 201],
  [78.99, 7899, 400]
])('registro agrupado aplica tolerancia Bs 100 solo por debajo (%s USD, %s Bs)', async (montoTotal, montoTotalBs, status) => {
  prepararOctubreConCredito();
  for (const alumno of Object.values(datos.Alumno)) alumno.saldo_a_favor_mensualidades = 0;
  for (const id of ['oct1', 'oct2']) {
    datos.Mensualidad[id].id_alumno.saldo_a_favor_mensualidades = 0;
    datos.Mensualidad[id].monto_esperado = 40;
  }
  const originales = copiar(datos);
  const req = solicitud({ monto_total: montoTotal, monto_total_bs: montoTotalBs,
    asignaciones: [{ id_mensualidad: 'oct1' }, { id_mensualidad: 'oct2' }] });
  req.user = { id: 'u1', rol: 'usuario' };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.registrarPagoAgrupado(req, res);
  expect(res.status).toHaveBeenCalledWith(status);
  if (status === 400) {
    expect(datos).toEqual(originales);
    expect(res.json).toHaveBeenCalledWith({ error: expect.stringContaining('tolerancia Bs 100') });
    return;
  }
  const grupo = Object.values(datos.PagoAgrupado).find((item) => item._id !== 'g1');
  expect(grupo).toMatchObject({ monto_total: montoTotal, monto_total_bs: montoTotalBs });
  const pagos = Object.values(datos.PagoDetalle).filter((item) => item.id_pago_agrupado === grupo._id);
  expect(Math.round(pagos.reduce((total, item) => total + item.monto_pagado, 0) * 100)).toBe(Math.round(montoTotal * 100));
  for (const [index, pago] of pagos.entries()) {
    expect(pago.monto_esperado_usd).toBe(40);
    expect(datos.Alumno[`a${index + 1}`].saldo_a_favor_mensualidades).toBe(Number(Math.max(0, pago.monto_pagado - 40).toFixed(2)));
    expect(datos.Mensualidad[`oct${index + 1}`].estatus).toBe('En revision');
  }
  expect(Math.round(pagos.reduce((total, item) => total + item.monto_pagado_bs, 0) * 100)).toBe(Math.round(montoTotalBs * 100));
  grupo.estado = 'En revision';
  expect((await confirmar([grupo._id])).status).not.toHaveBeenCalled();
  for (const id of ['oct1', 'oct2']) expect(datos.Mensualidad[id].estatus).toBe('Pagado');
});

test('un excedente individual del usuario se guarda completo y genera saldo a favor', async () => {
  prepararOctubreConCredito();
  const req = solicitud({ id_mensualidad: 'oct1', credito_a_aplicar: 1.03,
    monto_pagado: 25, monto_pagado_bs: 25000 });
  req.user = { id: 'u1', rol: 'usuario' };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.registrarPago(req, res);
  expect(res.status).not.toHaveBeenCalled();
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(7.03);
  expect(datos.Mensualidad.oct1).toMatchObject({ estatus: 'En revision', saldo_a_favor_generado: 7.03 });
});

test('el fallo de la segunda atleta revierte el registro agrupado con excedente', async () => {
  prepararOctubreConCredito();
  const originales = copiar(datos);
  const req = solicitud({ monto_total: 50, monto_total_bs: 50000,
    asignaciones: [{ id_mensualidad: 'oct1', credito_a_aplicar: 1.03 }, { id_mensualidad: 'oct2', credito_a_aplicar: 1.02 }] });
  falloGuardado = 'oct2';
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.registrarPagoAgrupado(req, res);
  expect(res.status).toHaveBeenCalledWith(500);
  expect(datos).toEqual(originales);
});

test.each([false, true])('registro con excedente sin transacciones no guarda cambios (agrupado=%s)', async (agrupado) => {
  prepararOctubreConCredito();
  models.PagoAgrupado.db.startSession = undefined;
  const originales = copiar(datos);
  const req = solicitud(agrupado ? { monto_total: 50, monto_total_bs: 50000,
    asignaciones: [{ id_mensualidad: 'oct1' }, { id_mensualidad: 'oct2' }] }
    : { id_mensualidad: 'oct1', monto_pagado: 25, monto_pagado_bs: 25000 });
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller[agrupado ? 'registrarPagoAgrupado' : 'registrarPago'](req, res);
  expect(res.status).toHaveBeenCalledWith(503);
  expect(datos).toEqual(originales);
});

test.each(['sin sesiones', 'standalone'])('registro agrupado sin credito ni excedente exige transacciones (%s)', async (caso) => {
  prepararOctubreConCredito();
  for (const alumno of Object.values(datos.Alumno)) alumno.saldo_a_favor_mensualidades = 0;
  for (const id of ['oct1', 'oct2']) datos.Mensualidad[id].id_alumno.saldo_a_favor_mensualidades = 0;
  if (caso === 'sin sesiones') models.PagoAgrupado.db.startSession = undefined;
  else models.PagoAgrupado.db.startSession.mockResolvedValue({
    withTransaction: jest.fn().mockRejectedValue(new Error('Transaction numbers are only allowed on a replica set member or mongos')),
    endSession: jest.fn().mockResolvedValue(undefined)
  });
  const originales = copiar(datos);
  const req = solicitud({ monto_total: 38, monto_total_bs: 38000,
    asignaciones: [{ id_mensualidad: 'oct1', credito_a_aplicar: 0 }, { id_mensualidad: 'oct2', credito_a_aplicar: 0 }] });
  req.user = { id: 'u1', rol: 'usuario' };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.registrarPagoAgrupado(req, res);
  expect(res.status).toHaveBeenCalledWith(503);
  expect(res.json).toHaveBeenCalledWith({ error: expect.stringContaining('No se guardaron cambios') });
  expect(datos).toEqual(originales);
  expect(models.PagoAgrupado.create).not.toHaveBeenCalled();
  expect(models.PagoDetalle.create).not.toHaveBeenCalled();
});

test.each([[16.97, 1697, true], [16.96, 1696, false], [25, 2500, true]])('registro individual tolera solo faltantes hasta Bs 100 (%s USD)', async (monto, montoBs, aceptado) => {
  prepararOctubreConCredito();
  const req = solicitud({ id_mensualidad: 'oct1', monto_pagado: monto, monto_pagado_bs: montoBs });
  req.user = { id: 'u1', rol: 'usuario' };
  const originales = copiar(datos);
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.registrarPago(req, res);
  if (!aceptado) {
    expect(res.status).toHaveBeenCalledWith(400);
    expect(datos).toEqual(originales);
    return;
  }
  expect(res.status).not.toHaveBeenCalled();
  expect(datos.Mensualidad.oct1.estatus).toBe('En revision');
});

test('registro agrupado reparte un excedente con deudas desiguales sin perder centavos', async () => {
  prepararOctubreConCredito();
  datos.Mensualidad.oct2.monto_esperado = 37;
  const req = solicitud({ monto_total: 80, monto_total_bs: 70100,
    asignaciones: [{ id_mensualidad: 'oct1' }, { id_mensualidad: 'oct2' }] });
  req.user = { id: 'u1', rol: 'usuario' };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.registrarPagoAgrupado(req, res);
  expect(res.status).toHaveBeenCalledWith(201);
  const grupo = Object.values(datos.PagoAgrupado).find((item) => item._id !== 'g1');
  const pagos = Object.values(datos.PagoDetalle).filter((item) => item.id_pago_agrupado === grupo._id);
  expect(pagos.map((item) => item.monto_pagado)).toEqual([26.65, 53.35]);
  expect(Math.round(pagos.reduce((suma, item) => suma + item.monto_pagado_bs, 0) * 100)).toBe(7010000);
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(8.68);
  expect(datos.Alumno.a2.saldo_a_favor_mensualidades).toBe(17.37);
});

test.each([false, true])('un fallo guardando octubre revierte credito y transferencia (agrupado=%s)', async (agrupado) => {
  prepararOctubreConCredito();
  const originales = copiar(datos);
  falloGuardado = agrupado ? 'oct2' : 'oct1';
  expect((await registrarConCredito(agrupado)).status).toHaveBeenCalledWith(500);
  expect(datos).toEqual(originales);
});

test('un credito desactualizado rechaza el pago sin consumir ni registrar dinero', async () => {
  prepararOctubreConCredito();
  const originales = copiar(datos);
  expect((await registrarConCredito(false, 2)).status).toHaveBeenCalledWith(409);
  expect(datos).toEqual(originales);
});

test('dos solicitudes con el mismo credito no lo gastan dos veces', async () => {
  prepararOctubreConCredito();
  await registrarConCredito();
  const guardados = copiar(datos);
  expect((await registrarConCredito()).status).toHaveBeenCalledWith(409);
  expect(datos).toEqual(guardados);
});

test('una cuota cubierta totalmente por credito no crea una transferencia bancaria', async () => {
  prepararOctubreConCredito();
  datos.Alumno.a1.saldo_a_favor_mensualidades = 20;
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.aplicarCreditoSinTransferencia({ ...solicitud(), body: { id_mensualidad: 'oct1', credito_a_aplicar: 19 } }, res);
  expect(res.status).not.toHaveBeenCalled();
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(1);
  expect(datos.Mensualidad.oct1).toMatchObject({ credito_aplicado: 19, monto_esperado: 0, estatus: 'Pagado' });
  expect(Object.keys(datos.PagoDetalle)).toHaveLength(2);
});

async function editar(req = solicitud()) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.editarPagoAgrupado(req, res);
  return res;
}

test('actualiza cabecera, todos los detalles y mensualidades, con reparto exacto de centavos e historial', async () => {
  const res = await editar();
  expect(res.status).not.toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ mensualidades_actualizadas: 2 }));
  const grupo = datos.PagoAgrupado.g1;
  expect(grupo.ediciones).toHaveLength(1);
  expect(grupo.ediciones[0].antes.referencia).toBe('111111');
  expect(grupo.__v).toBe(1);
  const detalles = Object.values(datos.PagoDetalle);
  expect(Math.round(detalles.reduce((total, detalle) => total + detalle.monto_pagado_bs, 0) * 100)).toBe(2442701);
  for (const detalle of detalles) {
    expect(detalle).toMatchObject({ referencia: '262626', telefono_pago: '4125505924', cedula_titular: 'V-14750046', nota: 'Corregido' });
    expect(detalle.monto_original_bs).toBe(detalle.monto_pagado_bs);
    expect(detalle.monto_aplicado_bs).toBe(detalle.monto_pagado_bs);
  }
  expect(datos.Mensualidad.m1.estatus).toBe('En revision');
  expect(datos.Mensualidad.m2.estatus).toBe('En revision');
});

test('no permite cambiar arbitrariamente la proporcion original aunque cubra los saldos', async () => {
  datos.Mensualidad.m1.monto_esperado = 15;
  datos.Mensualidad.m2.monto_esperado = 13;
  const originales = copiar(datos);
  const res = await editar(solicitud({ asignaciones: [{ id_pago: 'p1', monto_pagado: 15 }, { id_pago: 'p2', monto_pagado: 13 }] }));
  expect(res.status).toHaveBeenCalledWith(409);
  expect(datos).toEqual(originales);
});

test('50000 Bs se convierten con tasa de fecha, crean excedente propio y conservan todos los centavos', async () => {
  obtenerTasaPagoPorFecha.mockResolvedValue({ tasa: 873.867, fecha_tasa: '2026-10-07', moneda: 'USD' });
  for (const mensualidad of Object.values(datos.Mensualidad)) mensualidad.monto_esperado = 19;
  const res = await editar(solicitud({ monto_total: 57.22, monto_total_bs: 50000,
    asignaciones: [{ id_pago: 'p1', monto_pagado: 28.61 }, { id_pago: 'p2', monto_pagado: 28.61 }] }));
  expect(res.status).not.toHaveBeenCalled();
  expect(datos.PagoAgrupado.g1).toMatchObject({ monto_total: 57.22, monto_total_bs: 50000, tasa_aplicada: 873.867 });
  for (const detalle of Object.values(datos.PagoDetalle)) expect(detalle).toMatchObject({ monto_pagado: 28.61, monto_pagado_bs: 25000, monto_esperado_bs: 16603.47 });
  for (const alumno of Object.values(datos.Alumno)) expect(alumno.saldo_a_favor_mensualidades).toBe(9.61);
  expect(datos.PagoAgrupado.g1.ediciones[0].despues.fecha_tasa).toBe('2026-10-07');
});

test.each([false, true])('edicion agrupada recalcula octubre de cada atleta atomicamente (fallo=%s)', async (fallo) => {
  obtenerTasaPagoPorFecha.mockResolvedValue({ tasa: 1000, fecha_tasa: '2026-10-07', moneda: 'USD' });
  for (const [id, alumno] of [['m1', 'a1'], ['m2', 'a2']]) {
    Object.assign(datos.Mensualidad[id], { mes: 9, anio: 2026, monto_esperado: 24 });
    datos.Mensualidad[`oct-${alumno}`] = { _id: `oct-${alumno}`, id_alumno: alumno,
      mes: 10, anio: 2026, monto_esperado: 20, estatus: 'Pendiente', saldo_a_favor_generado: 0 };
  }
  const originales = copiar(datos);
  if (fallo) falloGuardado = 'oct-a2';
  const res = await editar(solicitud({ monto_total: 56.96, monto_total_bs: 56960,
    asignaciones: [{ id_pago: 'p1', monto_pagado: 28.48 }, { id_pago: 'p2', monto_pagado: 28.48 }] }));
  if (fallo) {
    expect(res.status).toHaveBeenCalledWith(500);
    expect(datos).toEqual(originales);
  } else {
    expect(res.status).not.toHaveBeenCalled();
    for (const alumno of ['a1', 'a2']) {
      expect(datos.Mensualidad[`oct-${alumno}`]).toMatchObject({ monto_esperado: 15.52, credito_aplicado: 4.48 });
      expect(datos.Alumno[alumno].saldo_a_favor_mensualidades).toBe(0);
    }
  }
});

test('rechaza 50000 Bs declarados como 38 USD sin alterar registros', async () => {
  obtenerTasaPagoPorFecha.mockResolvedValue({ tasa: 873.87, fecha_tasa: '2026-10-07', moneda: 'USD' });
  const originales = copiar(datos);
  const res = await editar(solicitud({ monto_total: 38, monto_total_bs: 50000,
    asignaciones: [{ id_pago: 'p1', monto_pagado: 19 }, { id_pago: 'p2', monto_pagado: 19 }], tasa_aplicada: 1315.79 }));
  expect(res.status).toHaveBeenCalledWith(400);
  expect(datos).toEqual(originales);
});

test('conserva proporciones desiguales y centavos en moneda y Bs', async () => {
  obtenerTasaPagoPorFecha.mockResolvedValue({ tasa: 873.87, fecha_tasa: '2026-10-07', moneda: 'USD' });
  datos.PagoDetalle.p1.monto_pagado = 15;
  datos.PagoDetalle.p2.monto_pagado = 13;
  const res = await editar(solicitud({ monto_total: 57.22, monto_total_bs: 50000,
    asignaciones: [{ id_pago: 'p1', monto_pagado: 30.65 }, { id_pago: 'p2', monto_pagado: 26.57 }] }));
  expect(res.status).not.toHaveBeenCalled();
  expect(datos.PagoDetalle.p1).toMatchObject({ monto_pagado: 30.65, monto_pagado_bs: 26785.71 });
  expect(datos.PagoDetalle.p2).toMatchObject({ monto_pagado: 26.57, monto_pagado_bs: 23214.29 });
});

test('un fallo en la segunda atleta revierte la conversion y todos los excedentes', async () => {
  obtenerTasaPagoPorFecha.mockResolvedValue({ tasa: 873.87, fecha_tasa: '2026-10-07', moneda: 'USD' });
  const originales = copiar(datos);
  falloGuardado = 'm2';
  expect((await editar(solicitud({ monto_total: 57.22, monto_total_bs: 50000,
    asignaciones: [{ id_pago: 'p1', monto_pagado: 28.61 }, { id_pago: 'p2', monto_pagado: 28.61 }] }))).status).toHaveBeenCalledWith(500);
  expect(datos).toEqual(originales);
});

test('consulta la tasa segun la fecha seleccionada y la moneda del tenant', async () => {
  datos.TenantConfig.config = { _id: 'config', key: 'default', cobro: { moneda: 'EUR' } };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.getTasaPagoAgrupado({ ...solicitud(), query: { fecha: '2026-10-06' } }, res);
  expect(res.status).not.toHaveBeenCalled();
  expect(obtenerTasaPagoPorFecha).toHaveBeenCalledWith('2026-10-06', 'EUR');
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ fecha_pago: '2026-10-06', tasa: 872.39 }));
});

test('no modifica registros si no se puede verificar la tasa historica', async () => {
  obtenerTasaPagoPorFecha.mockRejectedValue(Object.assign(new Error('Sin tasa'), { status: 503 }));
  const originales = copiar(datos);
  expect((await editar()).status).toHaveBeenCalledWith(503);
  expect(datos).toEqual(originales);
});

test('el usuario propietario consulta el total real y edita todas las asignaciones', async () => {
  datos.Representante.r1 = { _id: 'r1', usuario: 'u1' };
  const req = { ...solicitud(), user: { id: 'u1', rol: 'usuario' } };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.getPagoAgrupado(req, res);
  expect(res.status).not.toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
    pago: expect.objectContaining({ monto_total: 28, monto_total_bs: 24427 }),
    asignaciones: expect.arrayContaining([expect.objectContaining({ id_pago: 'p1' }), expect.objectContaining({ id_pago: 'p2' })])
  }));
  expect((await editar(req)).status).not.toHaveBeenCalled();
  expect(datos.PagoAgrupado.g1.ediciones[0].usuario).toBe('u1');
  expect(datos.PagoDetalle.p2.referencia).toBe('262626');
});

test('el usuario no puede consultar ni editar un grupo ajeno', async () => {
  datos.Representante.r1 = { _id: 'r1', usuario: 'otro' };
  const originales = copiar(datos);
  const req = { ...solicitud(), user: { id: 'u1', rol: 'usuario' } };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.getPagoAgrupado(req, res);
  expect(res.status).toHaveBeenCalledWith(403);
  expect((await editar(req)).status).toHaveBeenCalledWith(403);
  expect(datos).toEqual(originales);
});

test('no acepta como propietario un token y representante sin usuario vinculado', async () => {
  datos.Representante.r1 = { _id: 'r1' };
  const originales = copiar(datos);
  const req = { ...solicitud(), user: { rol: 'usuario' } };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.getPagoAgrupado(req, res);
  expect(res.status).toHaveBeenCalledWith(403);
  expect((await editar(req)).status).toHaveBeenCalledWith(403);
  expect(datos).toEqual(originales);
});

test('revalida la propiedad dentro de la transaccion antes de modificar el grupo', async () => {
  datos.Representante.r1 = { _id: 'r1', usuario: 'u1' };
  antesDeTransaccion = () => { datos.Representante.r1.usuario = 'otro'; };
  const grupoOriginal = copiar(datos.PagoAgrupado);
  const detallesOriginales = copiar(datos.PagoDetalle);
  expect((await editar({ ...solicitud(), user: { id: 'u1', rol: 'usuario' } })).status).toHaveBeenCalledWith(403);
  expect(datos.PagoAgrupado).toEqual(grupoOriginal);
  expect(datos.PagoDetalle).toEqual(detallesOriginales);
});

test('el usuario no recibe el desglose si una mensualidad pertenece a otra familia', async () => {
  datos.Representante.r1 = { _id: 'r1', usuario: 'u1' };
  datos.Representante.r2 = { _id: 'r2', usuario: 'otro' };
  datos.Mensualidad.m2.id_alumno.representante = 'r2';
  const originales = copiar(datos);
  const req = { ...solicitud(), user: { id: 'u1', rol: 'usuario' } };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.getPagoAgrupado(req, res);
  expect(res.status).toHaveBeenCalledWith(403);
  expect((await editar(req)).status).toHaveBeenCalledWith(409);
  expect(datos).toEqual(originales);
});

test('el usuario directo de una atleta no permite consultar asignaciones de otra familia', async () => {
  datos.Representante.r1 = { _id: 'r1', usuario: 'u1' };
  datos.Representante.r2 = { _id: 'r2', usuario: 'otro' };
  Object.assign(datos.Mensualidad.m2.id_alumno, { representante: 'r2', usuario: 'u1' });
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.getPagoAgrupado({ ...solicitud(), user: { id: 'u1', rol: 'usuario' } }, res);
  expect(res.status).toHaveBeenCalledWith(403);
  expect(res.json).not.toHaveBeenCalledWith(expect.objectContaining({ asignaciones: expect.anything() }));
});

test('consultar un grupo exige el mismo representante en todas sus asignaciones', async () => {
  datos.Representante.r1 = { _id: 'r1', usuario: 'u1' };
  datos.Representante.r2 = { _id: 'r2', usuario: 'u1' };
  datos.Mensualidad.m2.id_alumno.representante = 'r2';
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.getPagoAgrupado({ ...solicitud(), user: { id: 'u1', rol: 'usuario' } }, res);
  expect(res.status).toHaveBeenCalledWith(409);
});

test('el propietario no puede editar un grupo conciliado', async () => {
  datos.Representante.r1 = { _id: 'r1', usuario: 'u1' };
  datos.PagoAgrupado.g1.estado = 'Conciliado';
  const originales = copiar(datos);
  expect((await editar({ ...solicitud(), user: { id: 'u1', rol: 'usuario' } })).status).toHaveBeenCalledWith(409);
  expect(datos).toEqual(originales);
});

test('conserva la transferencia y el credito al editar un grupo con recargo retirado', async () => {
  datos.Mensualidad.m1.monto_esperado = 10;
  datos.Mensualidad.m1.saldo_a_favor_generado = 4;
  datos.Alumno.a1.saldo_a_favor_mensualidades = 4;
  const res = await editar();
  expect(res.status).not.toHaveBeenCalled();
  expect(datos.PagoAgrupado.g1.monto_total).toBe(28);
  expect(datos.PagoDetalle.p1.monto_pagado).toBe(14);
  expect(datos.PagoDetalle.p1.monto_esperado_usd).toBe(10);
  expect(datos.Mensualidad.m1.saldo_a_favor_generado).toBe(4);
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(4);
});

test.each([
  [{ monto_total: 29 }, 400],
  [{ monto_total: Infinity }, 400],
  [{ monto_total_bs: NaN }, 400],
  [{ monto_total_bs: 1.001 }, 400],
  [{ fecha_pago: '2026-02-30' }, 400],
  [{ referencia: 'abc123' }, 400],
  [{ version: 'vieja' }, 409],
  [{ asignaciones: [{ id_pago: 'p1', monto_pagado: 14 }, { id_pago: 'ajeno', monto_pagado: 14 }] }, 409],
  [{ asignaciones: [{ id_pago: 'p1', monto_pagado: 14 }, { id_pago: 'p1', monto_pagado: 14 }] }, 400],
  [{ asignaciones: [{ id_pago: 'p1', monto_pagado: 13 }, { id_pago: 'p2', monto_pagado: 15 }] }, 409]
])('rechaza datos inconsistentes sin cambiar registros: %j', async (body, status) => {
  const originales = copiar(datos);
  const res = await editar(solicitud(body));
  expect(res.status).toHaveBeenCalledWith(status);
  expect(datos).toEqual(originales);
});

test.each(['Rechazado', 'Anulado'])('no modifica un grupo %s', async (estado) => {
  datos.PagoAgrupado.g1.estado = estado;
  const originales = copiar(datos);
  expect((await editar()).status).toHaveBeenCalledWith(409);
  expect(datos).toEqual(originales);
});

test('no encuentra ni modifica un grupo de otro tenant', async () => {
  delete datos.PagoAgrupado.g1;
  const originales = copiar(datos);
  expect((await editar()).status).toHaveBeenCalledWith(404);
  expect(datos).toEqual(originales);
});

test('rollback si falla el segundo detalle despues de guardar la cabecera y el primero', async () => {
  const originales = copiar(datos);
  falloGuardado = 'p2';
  expect((await editar()).status).toHaveBeenCalledWith(500);
  expect(datos).toEqual(originales);
});

test('rollback si falla la ultima mensualidad despues de guardar los detalles', async () => {
  const originales = copiar(datos);
  falloGuardado = 'm2';
  expect((await editar()).status).toHaveBeenCalledWith(500);
  expect(datos).toEqual(originales);
});

test('rollback si el saldo a favor previo ya se consumio', async () => {
  datos.Mensualidad.m1.saldo_a_favor_generado = 1;
  const originales = copiar(datos);
  const res = await editar();
  expect(res.status).toHaveBeenCalledWith(500);
  expect(res.json.mock.calls[0][0].error).toMatch(/consumido/);
  expect(datos).toEqual(originales);
});

test('sin soporte de sesiones no hace ningun cambio', async () => {
  delete models.PagoAgrupado.db;
  const originales = copiar(datos);
  expect((await editar()).status).toHaveBeenCalledWith(503);
  expect(datos).toEqual(originales);
});

test('Mongo standalone no activa el fallback de una operacion obligatoria', async () => {
  const operacion = jest.fn();
  const session = { withTransaction: jest.fn().mockRejectedValue(new Error('Transaction numbers are only allowed on a replica set member or mongos')),
    endSession: jest.fn().mockResolvedValue(undefined) };
  const Model = { db: { startSession: jest.fn().mockResolvedValue(session) } };
  await expect(ejecutarConTransaccion(Model, operacion, { obligatoria: true })).rejects.toMatchObject({ status: 503 });
  expect(operacion).not.toHaveBeenCalled();
  expect(session.endSession).toHaveBeenCalledTimes(1);
});

test('un error de limpieza de sesion no enmascara un commit confirmado', async () => {
  const session = { withTransaction: jest.fn(async (operacion) => operacion()),
    endSession: jest.fn().mockRejectedValue(new Error('Fallo al cerrar sesion')) };
  const Model = { db: { startSession: jest.fn().mockResolvedValue(session) } };
  await expect(ejecutarConTransaccion(Model, async () => 'guardado', { obligatoria: true })).resolves.toBe('guardado');
  expect(session.endSession).toHaveBeenCalledTimes(1);
});

test('consulta todas las asignaciones, la version y la capacidad transaccional', async () => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.getPagoAgrupado(solicitud(), res);
  expect(res.status).not.toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
    version: `0:${fechaOriginal}`, transacciones_disponibles: true,
    asignaciones: expect.arrayContaining([expect.objectContaining({ id_pago: 'p1', monto_pendiente: 14 })])
  }));
});

test('una segunda edicion con la version anterior no sobrescribe la primera', async () => {
  await editar();
  const guardados = copiar(datos);
  expect((await editar(solicitud({ referencia: '999999' }))).status).toHaveBeenCalledWith(409);
  expect(datos).toEqual(guardados);
});

async function confirmar(pagoIds = ['g1']) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const pruebas = pagoIds.map((id, index) => {
    const grupo = datos.PagoAgrupado[id];
    const pago = grupo || datos.PagoDetalle[id];
    const fechaSistema = pago.fecha_pago ? new Date(pago.fecha_pago).toISOString().slice(0, 10) : null;
    const monto = grupo ? pago.monto_total_bs : (pago.monto_pagado_bs ?? null);
    const movimiento = { referencia: String(111111 + index), fecha: '2026-10-06', monto_bs: monto > 0 ? monto : 1 };
    const prueba = crearPrueba({ tenant: 'test', actor: 'admin', tipo: 'mensualidades', pagoId: id,
      banco: '0102', movimiento, huella: identificarMovimiento(movimiento), fechaSistema,
      revision: revisionRegistro({ id, referencia: pago.referencia, fecha: fechaSistema, monto,
        telefono: pago.telefono_pago, cedula: pago.cedula_titular, actualizado: pago.updatedAt }) });
    return { pago_id: id, prueba };
  });
  await conciliacion.confirmarMatchTotal({ ...solicitud(), body: {
    pago_ids: pagoIds, tipo_conciliacion: 'mensualidades', pruebas
  } }, res);
  return res;
}

function agregarPagoIndividual() {
  datos.Mensualidad.m3 = { ...copiar(datos.Mensualidad.m2), _id: 'm3' };
  datos.PagoDetalle.p3 = { _id: 'p3', id_mensualidad: 'm3', id_pago_agrupado: null, monto_pagado: 14 };
}

test('confirmacion individual sin transacciones no cambia estados ni emite recibos', async () => {
  agregarPagoIndividual();
  models.PagoAgrupado.db.startSession = undefined;
  const grupo = copiar(datos.PagoAgrupado.g1);
  const res = await confirmar(['p3']);
  expect(res.status).toHaveBeenCalledWith(503);
  expect(datos.Mensualidad.m3.estatus).toBe('En revision');
  expect(datos.PagoAgrupado.g1).toEqual(grupo);
  expect(datos.Mensualidad.m1.estatus).toBe('En revision');
  expect(datos.Mensualidad.m2.estatus).toBe('En revision');
});

test('confirmacion individual tambien conserva la tolerancia aplicada al registrar', async () => {
  agregarPagoIndividual();
  Object.assign(datos.PagoDetalle.p3, { monto_pagado: 13, monto_pagado_bs: 1300 });
  expect((await confirmar(['p3'])).status).not.toHaveBeenCalled();
  expect(datos.Mensualidad.m3.estatus).toBe('Pagado');
});

test.each(['exito', 'fallo intermedio', 'sin sesiones'])('confirmacion mixta usa una sola transaccion para individuales y agrupados (%s)', async (caso) => {
  agregarPagoIndividual();
  const originales = copiar(datos);
  if (caso === 'sin sesiones') models.PagoAgrupado.db.startSession = undefined;
  if (caso === 'fallo intermedio') falloGuardado = 'm2';
  const res = await confirmar(['p3', 'g1']);
  if (caso === 'exito') {
    expect(res.status).not.toHaveBeenCalled();
    expect(datos.PagoAgrupado.g1.estado).toBe('Conciliado');
    expect(['m1', 'm2', 'm3'].every((id) => datos.Mensualidad[id].estatus === 'Pagado')).toBe(true);
    expect(models.PagoAgrupado.db.startSession).toHaveBeenCalledTimes(1);
  } else {
    expect(res.status).toHaveBeenCalledWith(caso === 'sin sesiones' ? 503 : 500);
    expect(datos).toEqual(originales);
  }
});

test.each(['sin sesiones', 'standalone'])('confirmacion agrupada exige transacciones (%s)', async (caso) => {
  if (caso === 'sin sesiones') models.PagoAgrupado.db.startSession = undefined;
  else models.PagoAgrupado.db.startSession.mockResolvedValue({
    withTransaction: jest.fn().mockRejectedValue(new Error('Transaction numbers are only allowed on a replica set member or mongos')),
    endSession: jest.fn().mockResolvedValue(undefined)
  });
  const originales = copiar(datos);
  const res = await confirmar();
  expect(res.status).toHaveBeenCalledWith(503);
  expect(datos).toEqual(originales);
});

test('confirmacion atomica del grupo y todas sus mensualidades', async () => {
  expect((await confirmar()).status).not.toHaveBeenCalled();
  expect(datos.PagoAgrupado.g1.estado).toBe('Conciliado');
  expect(datos.Mensualidad.m1.estatus).toBe('Pagado');
  expect(datos.Mensualidad.m2.estatus).toBe('Pagado');
});

test.each([
  [13, 1299.87, 'Pagado'],
  [13, 1300, 'Pagado'],
  [13, 1300.13, 'Abono'],
  [13, undefined, 'Abono'],
  [0, 10000, 'Pendiente']
])('confirmacion respeta cobertura real y tolerancia sin inventar saldos (%s, %s Bs)', async (monto, montoBs, estatus) => {
  Object.assign(datos.PagoDetalle.p1, { monto_pagado: monto, monto_pagado_bs: montoBs });
  const saldos = copiar(datos.Alumno);
  const pagos = copiar(datos.PagoDetalle);
  expect((await confirmar()).status).not.toHaveBeenCalled();
  expect(datos.Mensualidad.m1.estatus).toBe(estatus);
  expect(datos.Mensualidad.m2.estatus).toBe('Pagado');
  expect(datos.Alumno).toEqual(saldos);
  expect(datos.PagoDetalle).toEqual(pagos);
  expect(datos.Mensualidad.m1.monto_esperado).toBe(14);
  expect(datos.Mensualidad.m1.saldo_a_favor_generado).toBe(0);
});

test('confirmacion revierte cabecera y primera mensualidad si falla la segunda', async () => {
  const originales = copiar(datos);
  falloGuardado = 'm2';
  expect((await confirmar()).status).toHaveBeenCalledWith(500);
  expect(datos).toEqual(originales);
});

test('confirmacion detecta una edicion entre la lectura del grupo y la transaccion', async () => {
  antesDeTransaccion = () => { datos.PagoAgrupado.g1.__v = 1; };
  expect((await confirmar()).status).toHaveBeenCalledWith(409);
  expect(datos.PagoAgrupado.g1.estado).toBe('En revision');
  expect(datos.Mensualidad.m1.estatus).toBe('En revision');
});

test('rechazo revierte eliminacion de asignaciones y estado del grupo si falla una mensualidad', async () => {
  const originales = copiar(datos);
  falloGuardado = 'm2';
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await conciliacion.rechazarPagoAgrupado(solicitud(), res);
  expect(res.status).toHaveBeenCalledWith(500);
  expect(datos).toEqual(originales);
});

test.each([[1300, 'Pagado'], [1300.13, 'Abono']])('rechazo recalcula pagos restantes con la misma tolerancia (%s Bs)', async (montoBs, estatus) => {
  datos.PagoDetalle.otro = { _id: 'otro', id_mensualidad: 'm1', monto_pagado: 13, monto_pagado_bs: montoBs };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await conciliacion.rechazarPagoAgrupado(solicitud(), res);
  expect(res.status).not.toHaveBeenCalled();
  expect(datos.Mensualidad.m1.estatus).toBe(estatus);
  expect(datos.Mensualidad.m1.saldo_a_favor_generado).toBe(0);
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(0);
  expect(Object.keys(datos.PagoDetalle)).toEqual(['otro']);
});

function prepararRecargo(id = 'm1') {
  Object.assign(datos.Mensualidad[id], { monto_base: 10, monto_sin_recargo_usd: 10,
    recargo_aplicado_usd: 4, monto_con_recargo_usd: 14, aplica_recargo: true });
}

async function retirar(overrides = {}, idMensualidad = 'm1') {
  const req = solicitud({ mensualidades: [
    { id_mensualidad: 'm1', version: `0:${fechaOriginal}` },
    { id_mensualidad: 'm2', version: `0:${fechaOriginal}` }
  ], ...overrides });
  if (idMensualidad) req.params.id_mensualidad = idMensualidad;
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await controller.retirarRecargoPagoAgrupado(req, res);
  return res;
}

test.each(['En revision', 'Conciliado'])('retira recargo en grupo %s sin cambiar transferencia ni asignaciones', async (estado) => {
  prepararRecargo();
  datos.PagoAgrupado.g1.estado = estado;
  datos.Mensualidad.m1.estatus = estado === 'Conciliado' ? 'Pagado' : 'En revision';
  const res = await retirar();
  expect(res.status).not.toHaveBeenCalled();
  expect(datos.PagoAgrupado.g1).toMatchObject({ monto_total: 28, monto_total_bs: 24427, estado, __v: 1 });
  expect(datos.PagoDetalle.p1).toMatchObject({ monto_pagado: 14, monto_pagado_bs: 12213.5, monto_esperado_usd: 10 });
  expect(datos.PagoDetalle.p2.monto_pagado).toBe(14);
  expect(datos.Mensualidad.m1).toMatchObject({ monto_esperado: 10, recargo_aplicado_usd: 0,
    bloqueo_recargo_automatico: true, saldo_a_favor_generado: 4 });
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(4);
  expect(datos.Alumno.a2.saldo_a_favor_mensualidades).toBe(0);
  expect(datos.Mensualidad.m1.historial_ediciones[0].accion).toBe('retiro_manual_recargo');
  expect(datos.PagoAgrupado.g1.ediciones).toHaveLength(1);
});

test.each(['En revision', 'Conciliado'])('retira los recargos de todas las atletas del grupo %s', async (estado) => {
  prepararRecargo('m1');
  prepararRecargo('m2');
  datos.PagoAgrupado.g1.estado = estado;
  const estatus = estado === 'Conciliado' ? 'Pagado' : 'En revision';
  datos.Mensualidad.m1.estatus = estatus;
  datos.Mensualidad.m2.estatus = estatus;
  const res = await retirar();
  expect(res.status).not.toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ mensualidades_actualizadas: 2,
    atletas_actualizadas: 2, recargo_retirado: 8, saldo_a_favor_incrementado: 8 }));
  for (const [idMensualidad, idAlumno, idPago] of [['m1', 'a1', 'p1'], ['m2', 'a2', 'p2']]) {
    expect(datos.Mensualidad[idMensualidad]).toMatchObject({ monto_esperado: 10, recargo_aplicado_usd: 0,
      bloqueo_recargo_automatico: true, saldo_a_favor_generado: 4, estatus });
    expect(datos.Mensualidad[idMensualidad].historial_ediciones).toHaveLength(1);
    expect(datos.Alumno[idAlumno].saldo_a_favor_mensualidades).toBe(4);
    expect(datos.PagoDetalle[idPago]).toMatchObject({ monto_pagado: 14, monto_pagado_bs: 12213.5, monto_esperado_usd: 10 });
  }
  expect(datos.PagoAgrupado.g1).toMatchObject({ monto_total: 28, monto_total_bs: 24427, estado });
  expect(datos.PagoAgrupado.g1.ediciones).toHaveLength(1);
  expect(datos.PagoAgrupado.g1.ediciones[0].despues.mensualidades).toHaveLength(2);
});

test.each(['a2', 'm2', 'p2', 'g1'])('fallo en %s revierte los recargos y saldos de todas las atletas', async (id) => {
  prepararRecargo('m1');
  prepararRecargo('m2');
  const originales = copiar(datos);
  falloGuardado = id;
  expect((await retirar()).status).toHaveBeenCalledWith(500);
  expect(datos).toEqual(originales);
});

test('cambio concurrente en otra atleta bloquea el retiro completo', async () => {
  prepararRecargo('m1');
  prepararRecargo('m2');
  datos.Mensualidad.m2.updatedAt = '2026-10-07T00:00:00.000Z';
  const originales = copiar(datos);
  expect((await retirar()).status).toHaveBeenCalledWith(409);
  expect(datos).toEqual(originales);
});

test('confirmacion parcial no permite retirar recargos de una sola atleta', async () => {
  prepararRecargo('m1');
  prepararRecargo('m2');
  const originales = copiar(datos);
  expect((await retirar({ mensualidades: [{ id_mensualidad: 'm1', version: `0:${fechaOriginal}` }] })).status).toHaveBeenCalledWith(409);
  expect(datos).toEqual(originales);
});

test('recargo invalido en otra atleta no permite retirar el de la primera', async () => {
  prepararRecargo('m1');
  prepararRecargo('m2');
  datos.Mensualidad.m2.recargo_aplicado_usd = 5;
  const originales = copiar(datos);
  expect((await retirar()).status).toHaveBeenCalledWith(409);
  expect(datos).toEqual(originales);
});

test('las atletas sin recargo permanecen intactas', async () => {
  prepararRecargo('m1');
  const mensualidadOriginal = copiar(datos.Mensualidad.m2);
  const detalleOriginal = copiar(datos.PagoDetalle.p2);
  const alumnoOriginal = copiar(datos.Alumno.a2);
  expect((await retirar()).status).not.toHaveBeenCalled();
  expect(datos.Mensualidad.m2).toEqual(mensualidadOriginal);
  expect(datos.PagoDetalle.p2).toEqual(detalleOriginal);
  expect(datos.Alumno.a2).toEqual(alumnoOriginal);
});

test('la operacion grupal no necesita seleccionar una mensualidad', async () => {
  prepararRecargo('m1');
  prepararRecargo('m2');
  expect((await retirar({}, null)).status).not.toHaveBeenCalled();
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(4);
  expect(datos.Alumno.a2.saldo_a_favor_mensualidades).toBe(4);
});

test('repetir el retiro de todo el grupo con versiones actuales no duplica saldos', async () => {
  prepararRecargo('m1');
  prepararRecargo('m2');
  await retirar();
  const guardados = copiar(datos);
  expect((await retirar({ version: `1:${datos.PagoAgrupado.g1.updatedAt}`, mensualidades: [
    { id_mensualidad: 'm1', version: `0:${datos.Mensualidad.m1.updatedAt}` },
    { id_mensualidad: 'm2', version: `0:${datos.Mensualidad.m2.updatedAt}` }
  ] })).status).toHaveBeenCalledWith(409);
  expect(datos).toEqual(guardados);
});

test('repetir el retiro no duplica el saldo ni el historial', async () => {
  prepararRecargo();
  await retirar();
  const guardados = copiar(datos);
  expect((await retirar()).status).toHaveBeenCalledWith(409);
  expect((await retirar({ version: `1:${datos.PagoAgrupado.g1.updatedAt}` })).status).toHaveBeenCalledWith(409);
  expect(datos).toEqual(guardados);
});

test.each(['g1', 'p1', 'm1', 'a1'])('rollback del retiro si falla guardado de %s', async (id) => {
  prepararRecargo();
  const originales = copiar(datos);
  falloGuardado = id;
  expect((await retirar()).status).toHaveBeenCalledWith(500);
  expect(datos).toEqual(originales);
});

test('retiro rechaza mensualidad ajena al grupo sin modificar nada', async () => {
  prepararRecargo();
  delete datos.PagoDetalle.p1;
  const originales = copiar(datos);
  expect((await retirar()).status).toHaveBeenCalledWith(404);
  expect(datos).toEqual(originales);
});

test('retiro sin transacciones no genera credito ni elimina recargo', async () => {
  prepararRecargo();
  delete models.PagoAgrupado.db;
  const originales = copiar(datos);
  expect((await retirar()).status).toHaveBeenCalledWith(503);
  expect(datos).toEqual(originales);
});

test('retiro con mensualidad modificada despues de abrir confirmacion no cambia registros', async () => {
  prepararRecargo();
  datos.Mensualidad.m1.updatedAt = '2026-10-07T00:00:00.000Z';
  const originales = copiar(datos);
  expect((await retirar()).status).toHaveBeenCalledWith(409);
  expect(datos).toEqual(originales);
});

test('editar despues del retiro conserva el credito sin duplicarlo', async () => {
  prepararRecargo();
  await retirar();
  const res = await editar(solicitud({ version: `1:${datos.PagoAgrupado.g1.updatedAt}` }));
  expect(res.status).not.toHaveBeenCalled();
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(4);
  expect(datos.PagoAgrupado.g1.monto_total).toBe(28);
});

test('rechazar despues del retiro elimina credito y asignaciones juntos', async () => {
  prepararRecargo();
  await retirar();
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await conciliacion.rechazarPagoAgrupado(solicitud(), res);
  expect(res.status).not.toHaveBeenCalled();
  expect(datos.PagoAgrupado.g1.estado).toBe('Rechazado');
  expect(Object.keys(datos.PagoDetalle)).toHaveLength(0);
  expect(datos.Alumno.a1.saldo_a_favor_mensualidades).toBe(0);
  expect(datos.Mensualidad.m1.saldo_a_favor_generado).toBe(0);
});

test('rechazar un credito consumido revierte todo', async () => {
  prepararRecargo();
  await retirar();
  datos.Alumno.a1.saldo_a_favor_mensualidades = 0;
  const originales = copiar(datos);
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await conciliacion.rechazarPagoAgrupado(solicitud(), res);
  expect(res.status).toHaveBeenCalledWith(409);
  expect(datos).toEqual(originales);
});