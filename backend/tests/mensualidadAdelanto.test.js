jest.mock('../config/tenantBusinessConnection', () => ({
  getTenantBusinessConnection: jest.fn().mockResolvedValue({})
}));

jest.mock('../services/tenantModelService', () => ({
  getTenantModel: jest.fn()
}));

jest.mock('../models/Mensualidad', () => ({}));
jest.mock('../models/MensualidadEliminada', () => ({ findOne: jest.fn().mockResolvedValue(null) }));
jest.mock('../models/Alumno', () => ({}));
jest.mock('../models/Sede', () => ({}));
jest.mock('../models/Reposo', () => ({}));
jest.mock('../models/PagoDetalle', () => ({}));
jest.mock('../models/Representante', () => ({}));
jest.mock('../models/HistorialEstadoAlumno', () => ({}));
jest.mock('../services/paymentReceipt', () => ({
  guardarMensualidadConRecibo: (mensualidad, { session } = {}) => mensualidad.save(session ? { session } : undefined)
}));

const mongoose = require('mongoose');
const { getTenantModel } = require('../services/tenantModelService');
const mensualidadController = require('../controllers/mensualidadController');

function querySelectSort(value) {
  return {
    select: jest.fn().mockReturnValue({
      sort: jest.fn().mockResolvedValue(value)
    })
  };
}

function queryPopulate(value) {
  return {
    populate: jest.fn().mockResolvedValue(value)
  };
}

function querySort(value) {
  return {
    sort: jest.fn().mockResolvedValue(value)
  };
}

function querySelectSortArray(value) {
  return {
    select: jest.fn().mockReturnValue({
      sort: jest.fn().mockResolvedValue(value)
    })
  };
}

function querySelect(value) {
  return {
    select: jest.fn().mockResolvedValue(value)
  };
}

function querySortSelect(value) {
  return {
    sort: jest.fn().mockReturnValue({
      select: jest.fn().mockResolvedValue(value)
    })
  };
}

afterAll(async () => {
  try {
    await mongoose.disconnect();
  } catch {
    // noop
  }
});

describe('getBilleteras', () => {
  const sede = '507f1f77bcf86cd799439011';
  const alumnos = [
    { _id: 'a', nombres: 'Ana', apellidos: 'Perez', saldo_a_favor_mensualidades: 20 },
    { _id: 'b', nombres: 'Bea', apellidos: 'Perez', saldo_a_favor_mensualidades: 25 },
    { _id: 'c', nombres: 'Carla', apellidos: 'Perez', activo: false, saldo_a_favor_mensualidades: 5 },
    { _id: 'd', nombres: 'Dora', apellidos: 'Perez', saldo_a_favor_mensualidades: 8 },
    { _id: 'e', saldo_a_favor_mensualidades: 0.001 }
  ];
  const movimientos = {
    a: [
      { _id: 'a1', anio: 2026, mes: 1, saldo_a_favor_generado: 30, estatus: 'Pagado' },
      { _id: 'a2', anio: 2026, mes: 2, credito_aplicado: 10 }
    ],
    b: [
      { _id: 'b1', anio: 2026, mes: 1, saldo_a_favor_generado: 15, estatus: 'Pagado' },
      { _id: 'b2', anio: 2026, mes: 2, saldo_a_favor_generado: 20, estatus: 'En revision' },
      { _id: 'b3', anio: 2026, mes: 3, credito_aplicado: 10 }
    ],
    c: [{ _id: 'c1', saldo_a_favor_generado: 5, estatus: 'En revision' }],
    d: []
  };
  let findAlumnos;
  let findMensualidades;
  beforeEach(() => {
    findAlumnos = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        populate: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(alumnos) })
      })
    });
    findMensualidades = jest.fn(({ id_alumno }) => Promise.resolve(movimientos[id_alumno]));
    getTenantModel.mockImplementation((connection, name) => ({
      Alumno: { find: findAlumnos }, Mensualidad: { find: findMensualidades }
    }[name] || {}));
  });
  const respuesta = () => ({ json: jest.fn(), status: jest.fn().mockReturnThis() });

  test.each([{}, { id_sede: sede }])('consulta saldo vigente por tenant y sede sin excluir bajas ni duplicar cuotas: %j', async (query) => {
    const res = respuesta();
    await mensualidadController.getBilleteras({ tenantId: 'academia-qa', user: { rol: 'admin' }, query }, res);
    expect(findAlumnos).toHaveBeenCalledWith({
      saldo_a_favor_mensualidades: { $gt: 0 }, ...(query.id_sede ? { sede } : {})
    });
    expect(getTenantModel).toHaveBeenCalledWith({}, 'Alumno');
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ billeteras: [
      { alumno: alumnos[0], saldo_total: 20, saldo_disponible: 20, saldo_en_revision: 0 },
      { alumno: alumnos[3], saldo_total: 8, saldo_disponible: 8, saldo_en_revision: 0 },
      { alumno: alumnos[1], saldo_total: 25, saldo_disponible: 5, saldo_en_revision: 20 },
      { alumno: alumnos[2], saldo_total: 5, saldo_disponible: 0, saldo_en_revision: 5 }
    ] });
    expect(findMensualidades).toHaveBeenCalledTimes(4);
  });

  test('rechaza acceso de representantes aun con permisos y valida sede', async () => {
    const prohibido = respuesta();
    await mensualidadController.getBilleteras({ user: { rol: 'usuario' }, query: {} }, prohibido);
    expect(prohibido.status).toHaveBeenCalledWith(403);
    for (const id_sede of ['', 'invalida', [sede]]) {
      const res = respuesta();
      await mensualidadController.getBilleteras({ user: { rol: 'admin' }, query: { id_sede } }, res);
      expect(res.status).toHaveBeenCalledWith(400);
    }
    expect(findAlumnos).not.toHaveBeenCalled();
  });

  test('expone fallos de trazabilidad y no presenta billeteras incompletas como exitosas', async () => {
    findMensualidades.mockRejectedValue(new Error('Historial no disponible'));
    const res = respuesta();
    await mensualidadController.getBilleteras({ tenantId: 'qa', user: { rol: 'admin' }, query: {} }, res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Historial no disponible' });
  });
});

describe('getDolaresPagadosPorSede', () => {
  const sede1 = '507f1f77bcf86cd799439011';
  const sede2 = '507f1f77bcf86cd799439012';
  const mensualidades = [
    { _id: 'm1', id_alumno: 'a1', mes: 12, anio: 2026, estatus: 'Pagado', monto_inscripcion: 10, monto_primera_mensualidad: 20, fecha_pago: new Date('2026-12-01T00:00:00Z') },
    { _id: 'm2', id_alumno: 'a1', mes: 12, anio: 2026, estatus: 'Abono', monto_esperado: 20 },
    { _id: 'm3', id_alumno: 'a1', mes: 12, anio: 2026, estatus: 'Pagado', monto_esperado: 11 },
    { _id: 'm4', id_alumno: 'a1', mes: 11, anio: 2026, estatus: 'Pagado', monto_esperado: 30 },
    { _id: 'm5', id_alumno: 'a1', mes: 12, anio: 2026, estatus: 'En revision', monto_esperado: 100 },
    { _id: 'm6', id_alumno: 'a2', mes: 12, anio: 2026, estatus: 'Pagado', monto_esperado: 12.34 },
    { _id: 'm7', id_alumno: 'a3', mes: 12, anio: 2026, estatus: 'Pagado', monto_esperado: 5.67 },
    { _id: 'm8', id_alumno: 'eliminado', mes: 12, anio: 2026, estatus: 'Pagado', monto_esperado: 6.01 }
  ];
  const pagos = [
    { id_mensualidad: 'm1', monto_pagado: 15, fecha_pago: new Date('2026-11-25T00:00:00Z') },
    { id_mensualidad: 'm1', monto_pagado: 15, fecha_pago: new Date('2027-01-03T00:00:00Z') },
    { id_mensualidad: 'm2', monto_pagado: 7, fecha_pago: new Date('2026-12-10T00:00:00Z') },
    { id_mensualidad: 'm4', monto_pagado: 30, fecha_pago: new Date('2026-12-11T00:00:00Z') },
    { id_mensualidad: 'm5', monto_pagado: 100, fecha_pago: new Date('2026-12-12T00:00:00Z') },
    { id_mensualidad: 'm6', monto_pagado: 12.34 },
    { id_mensualidad: 'm7', monto_pagado: 5.67, fecha_pago: new Date('2026-11-20T00:00:00Z') },
    { id_mensualidad: 'm8', monto_pagado: 6.01, fecha_pago: new Date('2027-01-03T00:00:00Z') }
  ];
  const query = (value) => ({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(value) }) });
  const enRango = (fecha, rango) => fecha && fecha >= rango.$gte && fecha < rango.$lt;
  let findMensualidades;
  let findPagos;

  beforeEach(() => {
    findMensualidades = jest.fn((filtro) => query(mensualidades.filter((item) => {
      if (filtro.mes) return item.mes === filtro.mes && item.anio === filtro.anio;
      if (filtro._id) return filtro._id.$in.includes(item._id);
      return enRango(item.fecha_pago, filtro.fecha_pago);
    })));
    findPagos = jest.fn((filtro) => query(pagos.filter((item) => {
      if (filtro.id_mensualidad) return filtro.id_mensualidad.$in.includes(item.id_mensualidad);
      return enRango(item.fecha_pago, filtro.$or[0].fecha_pago)
        || (!item.fecha_pago && enRango(item.createdAt, filtro.$or[1].createdAt));
    })));
    getTenantModel.mockImplementation((connection, name) => ({
      Mensualidad: { find: findMensualidades },
      PagoDetalle: { find: findPagos },
      Alumno: { find: jest.fn((filtro) => query([
        { _id: 'a1', sede: sede1, tipo_mensualidad: 'monto_sede' },
        { _id: 'a2', sede: sede2, tipo_mensualidad: 'media_beca' },
        { _id: 'a3', sede: sede1, tipo_mensualidad: 'beca_completa' }
      ].filter((item) => filtro._id.$in.includes(item._id) && (!filtro.sede || filtro.sede === item.sede)))) },
      Sede: { find: jest.fn((filtro) => query([
        { _id: sede1, nombre: 'Sede 1', costo: 20 },
        { _id: sede2, nombre: 'Sede 2', costo: 20 }
      ].filter((item) => filtro._id.$in.includes(item._id)))) }
    }[name] || {}));
  });

  test('suma por periodo pagos anticipados, posteriores y sin fecha, abonos y registros sin detalle', async () => {
    const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    await mensualidadController.getDolaresPagadosPorSede({
      tenantId: 'qa', query: { mes: '12', anio: '2026', criterio: 'periodo' }
    }, res);

    expect(findMensualidades).toHaveBeenCalledWith({ mes: 12, anio: 2026 });
    expect(findPagos).toHaveBeenCalledWith({ id_mensualidad: { $in: ['m1', 'm2', 'm3', 'm5', 'm6', 'm7', 'm8'] } });
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({
      mes: 12, anio: 2026, tipo: 'mensualidades', sedes: [
        { sedeId: sede1, sedeNombre: 'Sede 1', monto_pagado: 43.67 },
        { sedeId: sede2, sedeNombre: 'Sede 2', monto_pagado: 12.34 },
        { sedeId: null, sedeNombre: 'Sin sede', monto_pagado: 6.01 }
      ]
    });
  });

  test('conserva el criterio de fecha de pago por defecto', async () => {
    const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    await mensualidadController.getDolaresPagadosPorSede({
      tenantId: 'qa', query: { mes: '12', anio: '2026' }
    }, res);

    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({
      mes: 12, anio: 2026, tipo: 'mensualidades',
      sedes: [{ sedeId: sede1, sedeNombre: 'Sede 1', monto_pagado: 57 }]
    });
  });

  test('el reporte por tipo coincide con el dashboard por sede y en el total, incluyendo tipos desconocidos', async () => {
    const crearRespuesta = () => ({ json: jest.fn(), status: jest.fn().mockReturnThis() });
    const dashboard = crearRespuesta();
    const reporte = crearRespuesta();
    const reporteSede = crearRespuesta();
    const queryPeriodo = { mes: '12', anio: '2026' };
    await mensualidadController.getDolaresPagadosPorSede({
      tenantId: 'qa', query: { ...queryPeriodo, criterio: 'periodo' }
    }, dashboard);
    await mensualidadController.getResumenCobranzaPorTipoMensualidad({ tenantId: 'qa', query: queryPeriodo }, reporte);
    await mensualidadController.getResumenCobranzaPorTipoMensualidad({
      tenantId: 'qa', query: { ...queryPeriodo, id_sede: sede1 }
    }, reporteSede);

    expect(dashboard.status).not.toHaveBeenCalled();
    expect(reporte.status).not.toHaveBeenCalled();
    expect(reporteSede.status).not.toHaveBeenCalled();
    const sedes = dashboard.json.mock.calls[0][0].sedes;
    const total = reporte.json.mock.calls[0][0];
    const sede = reporteSede.json.mock.calls[0][0];
    expect(total.total.cobrado).toBe(62.02);
    expect(Math.round(total.total.cobrado * 100)).toBe(sedes.reduce((suma, item) => suma + Math.round(item.monto_pagado * 100), 0));
    expect(sede.total.cobrado).toBe(sedes.find((item) => item.sedeId === sede1).monto_pagado);
    expect(total.tipos.find((item) => item.tipo === 'otros').cobrado).toBe(11.68);
    expect(sede.tipos.find((item) => item.tipo === 'otros').cobrado).toBe(5.67);
  });

  test('rechaza un criterio desconocido', async () => {
    const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    await mensualidadController.getDolaresPagadosPorSede({
      tenantId: 'qa', query: { mes: '12', anio: '2026', criterio: 'otro' }
    }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(findPagos).not.toHaveBeenCalled();
  });
});

describe('getMensualidadesEliminadas', () => {
  test.each([{ mes: '10' }, { mes: '10', anio: '2027' }, { anio: '2027' }, {}])('filtra antes de paginar y contar: %j', async (query) => {
    const lean = jest.fn().mockResolvedValue([]);
    const limit = jest.fn().mockReturnValue({ lean });
    const skip = jest.fn().mockReturnValue({ limit });
    const sort = jest.fn().mockReturnValue({ skip });
    const archivo = { find: jest.fn().mockReturnValue({ sort }), countDocuments: jest.fn().mockResolvedValue(0) };
    getTenantModel.mockImplementation((connection, name) => ({
      Mensualidad: { db: { model: jest.fn() } }, MensualidadEliminada: archivo
    }[name] || {}));
    const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    await mensualidadController.getMensualidadesEliminadas({ tenantId: 'qa', query: { ...query, pagina: '2' } }, res);
    const esperado = { ...(query.mes ? { mes: 10 } : {}), ...(query.anio ? { anio: 2027 } : {}) };
    expect(archivo.find).toHaveBeenCalledWith(esperado);
    expect(archivo.countDocuments).toHaveBeenCalledWith(esperado);
    expect(skip).toHaveBeenCalledWith(25);
    expect(res.json).toHaveBeenCalledWith({ registros: [], total: 0, pagina: 2 });
  });

  test.each(['0', '13', 'octubre', '1.5'])('rechaza mes invalido %s', async (mes) => {
    getTenantModel.mockReturnValue({});
    const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    await mensualidadController.getMensualidadesEliminadas({ tenantId: 'qa', query: { mes } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  test.each(['1999', '10000', 'futuro', '2027.5'])('rechaza año invalido %s', async (anio) => {
    getTenantModel.mockReturnValue({});
    const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    await mensualidadController.getMensualidadesEliminadas({ tenantId: 'qa', query: { anio } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });
});

describe('getRevisionesRecargo', () => {
  test('consulta solicitudes con recargo vigente de cualquier periodo, excluyendo mensualidades pagadas', async () => {
    const pendientes = [{ _id: 'm1', mes: 9, anio: 2025, recargo_aplicado_usd: 3 }];
    const lean = jest.fn().mockResolvedValue(pendientes);
    const populate = jest.fn().mockReturnValue({ lean });
    const select = jest.fn().mockReturnValue({ populate });
    const find = jest.fn().mockReturnValue({ select });
    const distinct = jest.fn().mockResolvedValue(['m1', 'm2']);
    getTenantModel.mockImplementation((connection, name) => ({
      Mensualidad: { find }, PagoDetalle: { distinct }
    }[name] || {}));
    const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    await mensualidadController.getRevisionesRecargo({ tenantId: 'academia-qa' }, res);
    expect(distinct).toHaveBeenCalledWith('id_mensualidad', { solicita_revision_recargo: true });
    expect(find).toHaveBeenCalledWith({
      _id: { $in: ['m1', 'm2'] },
      recargo_aplicado_usd: { $gt: 0 },
      estatus: { $ne: 'Pagado' }
    });
    expect(res.json).toHaveBeenCalledWith(pendientes);
    expect(res.status).not.toHaveBeenCalled();
  });

  test.each([true, false])('el listado aplica la exclusion de pagadas solo al filtrar revision: %s', async (filtrar) => {
    const find = jest.fn().mockReturnValue(queryPopulate([]));
    const distinct = jest.fn().mockResolvedValue(['m1', 'm-pagada']);
    getTenantModel.mockImplementation((connection, name) => ({
      Mensualidad: { find }, PagoDetalle: { distinct }
    }[name] || {}));
    const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    await mensualidadController.getMensualidades({
      tenantId: 'academia-qa',
      user: { rol: 'admin' },
      query: filtrar ? { revision_recargo: 'true' } : {}
    }, res);
    expect(find).toHaveBeenCalledWith(filtrar ? {
      _id: { $in: ['m1', 'm-pagada'] },
      recargo_aplicado_usd: { $gt: 0 },
      estatus: { $ne: 'Pagado' }
    } : {});
    expect(res.json).toHaveBeenCalledWith([]);
    expect(res.status).not.toHaveBeenCalled();
  });

  test('el filtro de mensualidad identifica una cuota sin anular el filtro de revision', async () => {
    const id = '507f1f77bcf86cd799439011';
    const find = jest.fn().mockReturnValue(queryPopulate([]));
    const distinct = jest.fn().mockResolvedValue([id]);
    getTenantModel.mockImplementation((connection, name) => ({
      Mensualidad: { find }, PagoDetalle: { distinct }
    }[name] || {}));
    const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    await mensualidadController.getMensualidades({
      tenantId: 'academia-qa', user: { rol: 'admin' },
      query: { id_mensualidad: id, revision_recargo: 'true' }
    }, res);
    expect(find).toHaveBeenCalledWith(expect.objectContaining({
      _id: { $in: [id] }, $and: [{ _id: id }], recargo_aplicado_usd: { $gt: 0 }
    }));
    expect(res.json).toHaveBeenCalledWith([]);
  });

  test('rechaza un identificador de mensualidad invalido', async () => {
    const find = jest.fn();
    getTenantModel.mockImplementation((connection, name) => name === 'Mensualidad' ? { find } : {});
    const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    await mensualidadController.getMensualidades({
      tenantId: 'academia-qa', user: { rol: 'admin' }, query: { id_mensualidad: 'invalido' }
    }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(find).not.toHaveBeenCalled();
  });

  test('el identificador no omite la restriccion de mensualidades propias del usuario', async () => {
    const id = '507f1f77bcf86cd799439011';
    const find = jest.fn().mockReturnValue(queryPopulate([]));
    getTenantModel.mockImplementation((connection, name) => ({
      Mensualidad: { find },
      Representante: { find: jest.fn().mockReturnValue(querySelect([])) },
      Alumno: { find: jest.fn().mockReturnValue(querySelect([{ _id: 'alumno-propio' }])) }
    }[name] || {}));
    const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    await mensualidadController.getMensualidades({
      tenantId: 'academia-qa', user: { rol: 'usuario', id: 'usuario' }, query: { id_mensualidad: id }
    }, res);
    expect(find).toHaveBeenCalledWith({ _id: id, id_alumno: { $in: ['alumno-propio'] } });
    expect(res.json).toHaveBeenCalledWith([]);
  });

  test('expone errores de consulta sin devolver un falso cero de pendientes', async () => {
    getTenantModel.mockImplementation((connection, name) => name === 'PagoDetalle'
      ? { distinct: jest.fn().mockRejectedValue(new Error('Consulta no disponible')) } : {});
    const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    await mensualidadController.getRevisionesRecargo({ tenantId: 'academia-qa' }, res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Consulta no disponible' });
  });
});

describe('adelantarMensualidadSiguiente', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test.each([0, 136])('adelanta desde la ultima mensualidad y conserva revision con saldo provisional %s', async (saldo) => {
    const alumnoDoc = {
      _id: 'a1',
      activo: true,
      dado_de_baja: false,
      tipo_mensualidad: 'monto_personalizado',
      monto_personalizado_valor: 100,
      sede: 's1',
      saldo_a_favor_mensualidades: saldo,
      save: jest.fn().mockResolvedValue(true)
    };

    const mensualidadCreada = { _id: 'm-junio' };
    const mensualidadPopulada = {
      _id: 'm-junio',
      id_alumno: alumnoDoc,
      mes: 6,
      anio: 2026,
      monto_esperado: 100,
      estatus: 'Pendiente'
    };

    const TenantAlumno = {
      findById: jest.fn().mockResolvedValue(alumnoDoc)
    };

    const TenantMensualidad = {
      db: { startSession: jest.fn().mockResolvedValue({ withTransaction: async (callback) => callback(),
        endSession: jest.fn().mockResolvedValue(undefined) }) },
      find: jest.fn().mockResolvedValue(saldo > 0 ? [{ _id: 'm-origen', mes: 5, anio: 2026,
        estatus: 'En revision', saldo_a_favor_generado: saldo, credito_aplicado: 0 }] : []),
      findOne: jest.fn().mockImplementation((filtro) => {
        if (filtro?.monto_esperado) return Promise.resolve(null);
        if (filtro?.estatus) {
          return querySelectSort({ mes: 5, anio: 2026 });
        }
        return queryPopulate(null);
      }),
      create: jest.fn().mockResolvedValue(mensualidadCreada),
      findById: jest.fn().mockReturnValue(queryPopulate(mensualidadPopulada))
    };

    const TenantSede = {
      findById: jest.fn().mockReturnValue(querySelect({ _id: 's1', costo: 100 }))
    };

    const TenantReposo = {
      findOne: jest.fn().mockReturnValue(querySort(null)),
      find: jest.fn().mockReturnValue(querySelectSortArray([]))
    };

    const TenantConfig = {
      findOne: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue({
            cobro: {
              dia_cobro: 1,
              dia_vencimiento: 5,
              dias_gracia: 0,
              recargo_usd: 0
            }
          })
        })
      })
    };

    getTenantModel.mockImplementation((connection, modelName) => {
      const models = {
        Alumno: TenantAlumno,
        Mensualidad: TenantMensualidad,
        PagoDetalle: {},
        Sede: TenantSede,
        Reposo: TenantReposo,
        Representante: {},
        TenantConfig
      };

      return models[modelName];
    });

    const req = {
      body: { id_alumno: 'a1' },
      tenantId: 'pruebas'
    };

    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };

    await mensualidadController.adelantarMensualidadSiguiente(req, res);

    expect(TenantMensualidad.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        id_alumno: 'a1',
        estatus: {
          $in: expect.arrayContaining(['Pagado', 'En revision'])
        }
      })
    );

    const esperado = expect.objectContaining({
        id_alumno: 'a1',
        mes: 6,
        anio: 2026,
        ...(saldo > 0 ? { estatus: 'En revision', credito_aplicado: 100, saldo_a_favor_restante: 36 } : {})
      });
    if (saldo > 0) expect(TenantMensualidad.create).toHaveBeenCalledWith([esperado], { session: expect.any(Object) });
    else expect(TenantMensualidad.create).toHaveBeenCalledWith(esperado);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        creada: true,
        mensualidad: expect.objectContaining({ mes: 6, anio: 2026 })
      })
    );
  });
});

describe('registrarPrimeraMensualidad', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-07-30T12:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('crea de inmediato la mensualidad del mes de inicio de cobro futuro y prioriza monto de inscripcion+primera mensualidad', async () => {
    const alumnoDoc = {
      _id: 'a2',
      activo: true,
      dado_de_baja: false,
      tipo_mensualidad: 'monto_sede',
      fecha_inscripcion: new Date('2026-08-01T12:00:00.000Z'),
      fecha_inicio_cobro: new Date('2026-08-01T12:00:00.000Z'),
      sede: 's1',
      saldo_a_favor_mensualidades: 0,
      save: jest.fn().mockResolvedValue(true)
    };

    const mensualidadCreada = { _id: 'm-ago' };
    const mensualidadPopulada = {
      _id: 'm-ago',
      id_alumno: alumnoDoc,
      mes: 8,
      anio: 2026,
      estatus: 'Pendiente',
      es_inscripcion: true
    };

    const TenantAlumno = {
      findById: jest.fn().mockResolvedValue(alumnoDoc)
    };

    const TenantMensualidad = {
      findOne: jest.fn().mockReturnValue(queryPopulate(null)),
      create: jest.fn().mockResolvedValue(mensualidadCreada),
      findById: jest.fn().mockReturnValue(queryPopulate(mensualidadPopulada))
    };

    const TenantSede = {
      findById: jest.fn().mockReturnValue(querySelect({ _id: 's1', costo: 100 }))
    };

    const TenantReposo = {
      findOne: jest.fn().mockReturnValue(querySort(null)),
      find: jest.fn().mockReturnValue(querySelectSortArray([]))
    };

    const TenantConfig = {
      findOne: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue({
            cobro: {
              dia_cobro: 1,
              dia_vencimiento: 5,
              dias_gracia: 0,
              recargo_usd: 0
            }
          })
        })
      })
    };

    getTenantModel.mockImplementation((connection, modelName) => {
      const models = {
        Alumno: TenantAlumno,
        Mensualidad: TenantMensualidad,
        PagoDetalle: { create: jest.fn() },
        Sede: TenantSede,
        Reposo: TenantReposo,
        Representante: {},
        TenantConfig
      };
      return models[modelName];
    });

    const req = {
      tenantId: 'pruebas',
      body: {
        es_registro_alumno: 'true',
        id_alumno: 'a2',
        monto_esperado: 20,
        monto_inscripcion: 15,
        monto_primera_mensualidad: 25,
        estatus: 'Pendiente'
      }
    };

    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };

    await mensualidadController.registrarPrimeraMensualidad(req, res);

    expect(res.status).not.toHaveBeenCalledWith(500);

    expect(TenantMensualidad.create).toHaveBeenCalledWith(
      expect.objectContaining({
        id_alumno: 'a2',
        mes: 8,
        anio: 2026,
        monto_base: 40,
        monto_sin_recargo_usd: 40,
        monto_esperado: 40,
        es_inscripcion: true
      })
    );

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        mensualidad: expect.objectContaining({ mes: 8, anio: 2026 })
      })
    );
  });

  test('cuando inicio de cobro es julio y hoy es agosto, aplica inscripcion/pago en julio y no en agosto', async () => {
    jest.setSystemTime(new Date('2026-08-01T12:00:00.000Z'));

    const alumnoDoc = {
      _id: 'a3',
      activo: true,
      dado_de_baja: false,
      tipo_mensualidad: 'monto_sede',
      fecha_inscripcion: new Date('2026-07-01T12:00:00.000Z'),
      fecha_inicio_cobro: new Date('2026-07-01T12:00:00.000Z'),
      sede: 's1',
      saldo_a_favor_mensualidades: 0,
      save: jest.fn().mockResolvedValue(true)
    };

    const mensualidadesPopuladas = {
      'm-jul': {
        _id: 'm-jul',
        id_alumno: alumnoDoc,
        mes: 7,
        anio: 2026,
        estatus: 'Pagado',
        es_inscripcion: true
      },
      'm-ago': {
        _id: 'm-ago',
        id_alumno: alumnoDoc,
        mes: 8,
        anio: 2026,
        estatus: 'Pendiente',
        es_inscripcion: false
      }
    };

    const TenantAlumno = {
      findById: jest.fn().mockResolvedValue(alumnoDoc)
    };

    const session = { withTransaction: async (callback) => callback(), endSession: jest.fn().mockResolvedValue(undefined) };
    const TenantMensualidad = {
      db: { startSession: jest.fn().mockResolvedValue(session) },
      findOne: jest.fn().mockReturnValue(queryPopulate(null)),
      create: jest
        .fn()
        .mockResolvedValueOnce({ _id: 'm-jul', save: jest.fn().mockResolvedValue(true) })
        .mockResolvedValueOnce({ _id: 'm-ago' }),
      findById: jest.fn().mockImplementation((id) => queryPopulate(mensualidadesPopuladas[id]))
    };

    const TenantSede = {
      findById: jest.fn().mockReturnValue(querySelect({ _id: 's1', costo: 30 }))
    };

    const TenantReposo = {
      findOne: jest.fn().mockReturnValue(querySort(null)),
      find: jest.fn().mockReturnValue(querySelectSortArray([]))
    };

    const TenantConfig = {
      findOne: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue({
            cobro: {
              dia_cobro: 1,
              dia_vencimiento: 5,
              dias_gracia: 0,
              recargo_usd: 0
            }
          })
        })
      })
    };

    const PagoDetalleModel = { create: jest.fn() };

    getTenantModel.mockImplementation((connection, modelName) => {
      const models = {
        Alumno: TenantAlumno,
        Mensualidad: TenantMensualidad,
        PagoDetalle: PagoDetalleModel,
        Sede: TenantSede,
        Reposo: TenantReposo,
        Representante: {},
        TenantConfig
      };
      return models[modelName];
    });

    const req = {
      tenantId: 'pruebas',
      body: {
        es_registro_alumno: 'true',
        id_alumno: 'a3',
        monto_esperado: 20,
        monto_inscripcion: 15,
        monto_primera_mensualidad: 25,
        monto_pagado: 40,
        fecha_pago: '2026-07-02',
        metodo_pago: 'Transferencia',
        referencia: '701278',
        estatus: 'Pagado'
      }
    };

    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };

    await mensualidadController.registrarPrimeraMensualidad(req, res);

    expect(res.status).not.toHaveBeenCalledWith(500);

    expect(TenantMensualidad.create).toHaveBeenCalledTimes(2);
    expect(TenantMensualidad.create).toHaveBeenNthCalledWith(
      1,
      [expect.objectContaining({
        id_alumno: 'a3',
        mes: 7,
        anio: 2026,
        monto_base: 40,
        monto_esperado: 40,
        estatus: 'Pendiente',
        es_inscripcion: true,
        monto_inscripcion: 15,
        monto_primera_mensualidad: 25,
        referencia: '701278'
      })],
      { session }
    );
    expect(TenantMensualidad.create).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        id_alumno: 'a3',
        mes: 8,
        anio: 2026,
        monto_base: 0,
        monto_esperado: 0
      })
    );

    expect(PagoDetalleModel.create).toHaveBeenCalledWith(
      [expect.objectContaining({
        referencia: '701278',
        monto_pagado: 40
      })],
      { session }
    );

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        mensualidad: expect.objectContaining({ mes: 7, anio: 2026 })
      })
    );
  });
});

describe('generarMensualidadesMesCore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-08-14T12:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('no genera mensualidades entre baja y reingreso durante catch-up', async () => {
    const alumnoDoc = {
      _id: 'a-reingreso',
      activo: true,
      dado_de_baja: false,
      tipo_mensualidad: 'monto_sede',
      fecha_inicio_cobro: new Date('2026-02-01T12:00:00.000Z'),
      sede: 's1',
      saldo_a_favor_mensualidades: 0,
      save: jest.fn().mockResolvedValue(true)
    };

    const TenantAlumno = {
      find: jest.fn().mockResolvedValue([alumnoDoc])
    };

    const TenantMensualidad = {
      findOne: jest.fn().mockReturnValue(queryPopulate(null)),
      create: jest.fn().mockResolvedValue({ _id: 'm-ago' }),
      findById: jest.fn().mockReturnValue(queryPopulate({
        _id: 'm-ago',
        id_alumno: alumnoDoc,
        mes: 8,
        anio: 2026,
        estatus: 'Pendiente',
        monto_esperado: 100
      }))
    };

    const TenantSede = {
      findById: jest.fn().mockReturnValue(querySelect({ _id: 's1', costo: 100 }))
    };

    const TenantReposo = {
      findOne: jest.fn().mockReturnValue(querySort(null)),
      find: jest.fn().mockReturnValue(querySelectSortArray([]))
    };

    const TenantConfig = {
      findOne: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue({
            cobro: {
              dia_cobro: 1,
              dia_vencimiento: 5,
              dias_gracia: 0,
              recargo_usd: 0
            }
          })
        })
      })
    };

    const TenantHistorialEstadoAlumno = {
      findOne: jest.fn().mockReturnValue(
        querySortSelect({ fecha_evento: new Date('2026-08-01T12:00:00.000Z') })
      )
    };

    const creadas = await mensualidadController.generarMensualidadesMesCore({
      models: {
        Alumno: TenantAlumno,
        Mensualidad: TenantMensualidad,
        PagoDetalle: {},
        Sede: TenantSede,
        Reposo: TenantReposo,
        TenantConfig,
        HistorialEstadoAlumno: TenantHistorialEstadoAlumno
      }
    });

    expect(creadas).toBe(1);
    expect(TenantMensualidad.create).toHaveBeenCalledTimes(1);
    expect(TenantMensualidad.create).toHaveBeenCalledWith(
      expect.objectContaining({
        id_alumno: 'a-reingreso',
        mes: 8,
        anio: 2026
      })
    );
  });
});