process.env.JWT_SECRET_CURRENT = 'qa-credit-conciliacion-secret';
jest.mock('../config/tenantBusinessConnection', () => ({ getTenantBusinessConnection: jest.fn() }));
jest.mock('../services/operacionService', () => ({ registrarOperacion: jest.fn().mockResolvedValue(undefined) }));

const mongoose = require('mongoose');
const { getTenantBusinessConnection } = require('../config/tenantBusinessConnection');
const { getTenantModel } = require('../services/tenantModelService');
const controller = require('../controllers/pagoDetalleController');
const conciliacion = require('../controllers/conciliacionController');
const mensualidades = require('../controllers/mensualidadController');
const { getReportePagos } = require('../controllers/paymentReportController');
const { obtenerTrazabilidadCredito } = require('../services/monthlyCredit');
const { identificarMovimiento, revisionRegistro, crearPrueba } = require('../services/conciliacionMovimiento');

const suite = process.env.RUN_MONGO_CREDIT_TESTS === '1' ? describe : describe.skip;

suite('credito mensual con transacciones Mongo reales en base temporal', () => {
  let connection;
  let models;
  let alumnoIds;
  let octubreIds;
  let usuarioId;
  jest.setTimeout(30000);

  beforeAll(async () => {
    const dbName = `libero_qa_credit_${Date.now()}_${process.pid}`;
    const port = process.env.MONGO_TEST_PORT || process.env.MONGO_CREDIT_TEST_PORT || '27017';
    connection = await mongoose.createConnection(`mongodb://127.0.0.1:${port}/${dbName}?replicaSet=rs0`, {
      serverSelectionTimeoutMS: 5000
    }).asPromise();
    models = Object.fromEntries(['Alumno', 'Representante', 'Mensualidad', 'PagoDetalle', 'PagoAgrupado', 'MovimientoConciliado',
      'TenantConfig', 'Sede', 'Reposo', 'MensualidadEliminada', 'HistorialEstadoAlumno'].map((nombre) => [nombre, getTenantModel(connection, nombre)]));
    await Promise.all(Object.values(models).map((model) => model.init()));
    getTenantBusinessConnection.mockResolvedValue(connection);
  });

  afterAll(async () => {
    if (connection) {
      try { await connection.dropDatabase(); } finally { await connection.close(); }
    }
  });

  beforeEach(async () => {
    await Promise.all(Object.values(models).map((model) => model.deleteMany({})));
    usuarioId = new mongoose.Types.ObjectId();
    const representante = await models.Representante.create({ nombres: 'QA', apellidos: 'Credito', cedula: 'QA-TEMP', usuario: usuarioId });
    alumnoIds = [];
    octubreIds = [];
    for (const credito of [1.03, 1.02]) {
      const alumno = await models.Alumno.create({ nombres: 'QA', apellidos: String(credito),
        fecha_inicio_cobro: new Date('2026-09-01'), sede: new mongoose.Types.ObjectId(),
        representante: representante._id, saldo_a_favor_mensualidades: credito });
      alumnoIds.push(alumno._id);
      const septiembre = await models.Mensualidad.create({ id_alumno: alumno._id, mes: 9, anio: 2026,
        monto_base: 15, monto_esperado: 19, fecha_vencimiento: new Date('2026-09-05'),
        saldo_a_favor_generado: credito, estatus: 'Pagado', bloqueo_recargo_automatico: true });
      await models.PagoDetalle.create({ id_mensualidad: septiembre._id, monto_pagado: Number((19 + credito).toFixed(2)),
        fecha_pago: new Date('2026-09-07'), metodo_pago: 'QA' });
      const octubre = await models.Mensualidad.create({ id_alumno: alumno._id, mes: 10, anio: 2026,
        monto_base: 15, monto_esperado: 19, monto_sin_recargo_usd: 15, recargo_aplicado_usd: 4,
        monto_con_recargo_usd: 19, aplica_recargo: true, bloqueo_recargo_automatico: true,
        fecha_vencimiento: new Date('2026-10-05'), estatus: 'Insolvente' });
      octubreIds.push(octubre._id);
    }
  });

  async function registrar(agrupado = true, sinCredito = false, cambios = {}) {
    const body = agrupado ? { monto_total: sinCredito ? 38 : 35.95, monto_total_bs: sinCredito ? 38000 : 31415.52,
      asignaciones: octubreIds.map((id, index) => ({ id_mensualidad: String(id), credito_a_aplicar: sinCredito ? 0 : (index ? 1.02 : 1.03) })) }
      : { id_mensualidad: String(octubreIds[0]), monto_pagado: 17.97, monto_pagado_bs: 15703.39, credito_a_aplicar: 1.03 };
    Object.assign(body, { fecha_pago: '2026-10-07', metodo_pago: 'Pago movil', referencia: 'QA-262626' }, cambios);
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await controller[agrupado ? 'registrarPagoAgrupado' : 'registrarPago']({ tenantId: 'qa-credit',
      user: { id: String(usuarioId), rol: 'usuario' }, body }, res);
    return res;
  }

  async function prepararSinCredito() {
    await models.Alumno.updateMany({ _id: { $in: alumnoIds } }, { $set: { saldo_a_favor_mensualidades: 0 } });
    await models.Mensualidad.updateMany({ id_alumno: { $in: alumnoIds }, mes: 9 }, { $set: { saldo_a_favor_generado: 0 } });
    await models.PagoDetalle.updateMany({ id_mensualidad: { $nin: octubreIds } }, { $set: { monto_pagado: 19 } });
  }

  async function prepararExcedenteProvisional() {
    const alumno = await models.Alumno.create({ nombres: 'QA', apellidos: 'Provisional',
      fecha_inicio_cobro: new Date('2026-10-01'), fecha_inscripcion: new Date('2026-10-01'),
      sede: new mongoose.Types.ObjectId(), tipo_mensualidad: 'monto_personalizado',
      monto_personalizado_valor: 20, aplicar_recargo_mensualidad: false, saldo_a_favor_mensualidades: 36 });
    const origen = await models.Mensualidad.create({ id_alumno: alumno._id, mes: 10, anio: 2026,
      monto_base: 24, monto_esperado: 24, monto_sin_recargo_usd: 24, monto_con_recargo_usd: 24,
      fecha_vencimiento: new Date('2026-10-05'), saldo_a_favor_generado: 36,
      estatus: 'En revision', pago_en_revision: true, bloqueo_recargo_automatico: true });
    const pago = await models.PagoDetalle.create({ id_mensualidad: origen._id, monto_pagado: 60, monto_pagado_bs: 6000,
      fecha_pago: new Date('2026-10-07'), metodo_pago: 'Pago movil', referencia: '262626' });
    return { alumno, origen, pago };
  }

  function respuesta() { return { status: jest.fn().mockReturnThis(), json: jest.fn() }; }

  test.each([
    [0, false, 'inscripcion'],
    [8, false, 'inscripcion'],
    [8, true, 'inscripcion'],
    [8, false, 'reingreso']
  ])('inscripciones reconstruye saldo historico sin escrituras (saldo=%s, provisional=%s, tipo=%s)', async (generado, provisional, tipo) => {
    const origen = await models.Mensualidad.findOne({ id_alumno: alumnoIds[0], mes: 9 });
    const aplicado = generado > 0 ? 5 : 0;
    const importes = tipo === 'inscripcion'
      ? { monto_inscripcion: 25, monto_primera_mensualidad: 15 }
      : { monto_reingreso: 25, monto_mensualidad_reingreso: 15 };
    await models.Mensualidad.updateOne({ _id: origen._id }, {
      $set: { ...importes, monto_base: 40, monto_esperado: 40, saldo_a_favor_generado: generado,
        pago_en_revision: provisional, estatus: provisional ? 'En revision' : 'Pagado' },
      $unset: { saldo_a_favor_restante: '', saldo_a_favor_provisional: '' }
    });
    await models.PagoDetalle.updateOne({ id_mensualidad: origen._id }, { $set: { monto_pagado: 40 + generado } });
    await models.Mensualidad.updateOne({ _id: octubreIds[0] }, { $set: {
      credito_aplicado: aplicado, credito_en_revision: provisional ? aplicado : 0,
      monto_esperado: 19 - aplicado, monto_sin_recargo_usd: 15 - aplicado,
      monto_con_recargo_usd: 19 - aplicado, estatus: provisional ? 'En revision' : 'Abono'
    } });
    await models.Alumno.updateOne({ _id: alumnoIds[0] }, {
      $set: { saldo_a_favor_mensualidades: generado - aplicado }
    });
    const antes = {
      alumno: await models.Alumno.findById(alumnoIds[0]).lean(),
      cuotas: await models.Mensualidad.find({ id_alumno: alumnoIds[0] }).sort('_id').lean(),
      pagos: await models.PagoDetalle.find({ id_mensualidad: { $in: [origen._id, octubreIds[0]] } }).sort('_id').lean()
    };
    const req = { tenantId: 'qa-credit', user: { rol: 'admin' },
      query: { id_alumno: String(alumnoIds[0]), mes: '9', anio: '2026' } };
    const res = respuesta();
    await mensualidades.getInscripciones(req, res);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith([expect.objectContaining({
      _id: origen._id, saldo_a_favor_restante: generado,
      saldo_a_favor_provisional: provisional ? generado : 0,
      monto_inscripcion_visual: 25, monto_mensualidad_visual: 15,
      monto_esperado: 40, total_pagado: 40 + generado
    })]);
    const consultaMensualidades = respuesta();
    await mensualidades.getMensualidades(req, consultaMensualidades);
    expect(consultaMensualidades.status).not.toHaveBeenCalled();
    expect(consultaMensualidades.json.mock.calls[0][0][0].saldo_a_favor_restante).toBe(generado);
    await mensualidades.getInscripciones(req, respuesta());
    expect(await models.Alumno.findById(alumnoIds[0]).lean()).toEqual(antes.alumno);
    expect(await models.Mensualidad.find({ id_alumno: alumnoIds[0] }).sort('_id').lean()).toEqual(antes.cuotas);
    expect(await models.PagoDetalle.find({ id_mensualidad: { $in: [origen._id, octubreIds[0]] } }).sort('_id').lean()).toEqual(antes.pagos);
  });

  test.each([3, 19, 22])('sincronizacion automatica aplica saldo existente %s a una cuota insolvente sin duplicarlo', async saldo => {
    const origen = await models.Mensualidad.findOne({ id_alumno: alumnoIds[0], mes: 9 });
    origen.saldo_a_favor_generado = saldo;
    origen.pago_en_revision = false;
    await origen.save();
    await models.PagoDetalle.updateOne({ id_mensualidad: origen._id }, { $set: { monto_pagado: 19 + saldo } });
    await models.Alumno.updateOne({ _id: alumnoIds[0] }, { $set: { saldo_a_favor_mensualidades: saldo } });
    const numeroPagos = await models.PagoDetalle.countDocuments({});
    await mensualidades.aplicarSaldosPendientesCore({ models });
    const credito = Math.min(19, saldo);
    expect(await models.Mensualidad.findById(octubreIds[0])).toMatchObject({
      credito_aplicado: credito, monto_esperado: 19 - credito, credito_en_revision: 0,
      estatus: saldo >= 19 ? 'Pagado' : 'Abono', saldo_a_favor_restante: Math.max(0, saldo - 19),
      credito_origenes: [expect.objectContaining({ id_mensualidad: origen._id, monto: credito })]
    });
    expect((await models.Alumno.findById(alumnoIds[0])).saldo_a_favor_mensualidades).toBe(Math.max(0, saldo - 19));
    expect(await mensualidades.aplicarSaldosPendientesCore({ models })).toBe(0);
    expect((await models.Mensualidad.findById(octubreIds[0])).credito_aplicado).toBe(credito);
    expect(await models.PagoDetalle.countDocuments({})).toBe(numeroPagos);
  });

  test('saldo de septiembre no paga agosto ni una exoneracion y respeta abonos de octubre', async () => {
    const agosto = await models.Mensualidad.create({ id_alumno: alumnoIds[0], mes: 8, anio: 2026,
      monto_esperado: 10, monto_base: 10, estatus: 'Insolvente', bloqueo_recargo_automatico: true,
      fecha_vencimiento: new Date('2026-08-05') });
    const exenta = await models.Mensualidad.create({ id_alumno: alumnoIds[0], mes: 11, anio: 2026,
      monto_esperado: 0, estatus: 'Exonerado', fecha_vencimiento: new Date('2026-11-05') });
    await models.PagoDetalle.create({ id_mensualidad: octubreIds[0], monto_pagado: 18.50,
      fecha_pago: new Date('2026-10-07'), metodo_pago: 'QA' });
    await models.Mensualidad.updateOne({ _id: octubreIds[0] }, { $set: { estatus: 'Abono', pago_en_revision: false } });
    await mensualidades.aplicarSaldosPendientesCore({ models });
    expect(await models.Mensualidad.findById(octubreIds[0])).toMatchObject({
      credito_aplicado: 0.50, monto_esperado: 18.50, saldo_a_favor_generado: 0, estatus: 'Pagado' });
    expect((await models.Alumno.findById(alumnoIds[0])).saldo_a_favor_mensualidades).toBe(0.53);
    expect(await models.Mensualidad.findById(agosto._id)).toMatchObject({ monto_esperado: 10, credito_aplicado: 0 });
    expect(await models.Mensualidad.findById(exenta._id)).toMatchObject({ estatus: 'Exonerado', credito_aplicado: 0 });
  });

  test('confirmar el origen aplica saldo a octubre existente y elimina la revision del credito', async () => {
    const origen = await models.Mensualidad.findOne({ id_alumno: alumnoIds[0], mes: 9 });
    origen.estatus = 'En revision';
    origen.pago_en_revision = true;
    await origen.save();
    const res = respuesta();
    await mensualidades.confirmarMensualidad({ tenantId: 'qa-credit', params: { id: String(origen._id) },
      user: { id: String(usuarioId), rol: 'admin' } }, res);
    expect(res.status).not.toHaveBeenCalled();
    expect(await models.Mensualidad.findById(octubreIds[0])).toMatchObject({
      monto_esperado: 17.97, credito_aplicado: 1.03, credito_en_revision: 0, estatus: 'Abono' });
    expect((await models.Alumno.findById(alumnoIds[0])).saldo_a_favor_mensualidades).toBe(0);
  });

  test('un fallo al guardar la cuota revierte tambien el consumo automatico de la billetera', async () => {
    const antes = await models.Mensualidad.findById(octubreIds[0]).lean();
    const saldo = (await models.Alumno.findById(alumnoIds[0])).saldo_a_favor_mensualidades;
    const guardar = models.Mensualidad.prototype.save;
    const spy = jest.spyOn(models.Mensualidad.prototype, 'save').mockImplementation(function (options) {
      if (String(this._id) === String(octubreIds[0])) return Promise.reject(new Error('QA fallo credito automatico'));
      return guardar.call(this, options);
    });
    try {
      await expect(mensualidades.aplicarSaldosPendientesCore({ models })).rejects.toThrow('QA fallo credito automatico');
      expect(await models.Mensualidad.findById(octubreIds[0]).lean()).toEqual(antes);
      expect((await models.Alumno.findById(alumnoIds[0])).saldo_a_favor_mensualidades).toBe(saldo);
    } finally {
      spy.mockRestore();
    }
  });

  test.each([false, true])('completa credito historico sin origenes sin perder lo ya aplicado (provisional=%s)', async provisional => {
    const origen = await models.Mensualidad.findOne({ id_alumno: alumnoIds[0], mes: 9 });
    origen.saldo_a_favor_generado = 5;
    origen.pago_en_revision = provisional;
    origen.estatus = provisional ? 'En revision' : 'Pagado';
    await origen.save();
    await models.PagoDetalle.updateOne({ id_mensualidad: origen._id }, { $set: { monto_pagado: 24 } });
    await models.Alumno.updateOne({ _id: alumnoIds[0] }, { $set: { saldo_a_favor_mensualidades: 4 } });
    await models.Mensualidad.updateOne({ _id: octubreIds[0] }, { $set: {
      credito_aplicado: 1, credito_en_revision: provisional ? 1 : 0, monto_esperado: 18,
      monto_sin_recargo_usd: 14, monto_con_recargo_usd: 18, credito_origenes: [],
      estatus: provisional ? 'En revision' : 'Abono', pago_en_revision: false
    } });
    await mensualidades.aplicarSaldosPendientesCore({ models });
    const cuota = await models.Mensualidad.findById(octubreIds[0]);
    expect(cuota).toMatchObject({ credito_aplicado: 5, monto_esperado: 14,
      credito_en_revision: provisional ? 5 : 0, estatus: provisional ? 'En revision' : 'Abono' });
    expect(cuota.credito_origenes.reduce((total, fuente) => total + fuente.monto, 0)).toBe(5);
    expect(cuota.credito_origenes.every(fuente => String(fuente.id_mensualidad) === String(origen._id))).toBe(true);
    const historial = await obtenerTrazabilidadCredito(alumnoIds[0], models, { saldoActual: 0 });
    expect(historial.disponibles.reduce((total, fuente) => total + fuente.disponible, 0)).toBe(0);
  });

  test('dos sincronizaciones concurrentes no consumen dos veces el saldo', async () => {
    await Promise.all([
      mensualidades.aplicarSaldosPendientesCore({ models }),
      mensualidades.aplicarSaldosPendientesCore({ models })
    ]);
    const cuota = await models.Mensualidad.findById(octubreIds[0]);
    expect(cuota).toMatchObject({ credito_aplicado: 1.03, monto_esperado: 17.97 });
    expect(cuota.historial_ediciones.filter(item => item.accion === 'aplicacion_saldo_a_favor')).toHaveLength(1);
    expect((await models.Alumno.findById(alumnoIds[0])).saldo_a_favor_mensualidades).toBe(0);
  });

  test('distribuye el saldo entre cuotas en orden de periodo y conserva el sobrante real', async () => {
    const origen = await models.Mensualidad.findOne({ id_alumno: alumnoIds[0], mes: 9 });
    origen.saldo_a_favor_generado = 30;
    origen.pago_en_revision = false;
    await origen.save();
    await models.PagoDetalle.updateOne({ id_mensualidad: origen._id }, { $set: { monto_pagado: 49 } });
    await models.Alumno.updateOne({ _id: alumnoIds[0] }, { $set: { saldo_a_favor_mensualidades: 30 } });
    const enero = await models.Mensualidad.create({ id_alumno: alumnoIds[0], mes: 1, anio: 2027,
      monto_base: 15, monto_esperado: 15, estatus: 'Pendiente', bloqueo_recargo_automatico: true,
      fecha_vencimiento: new Date('2027-01-05') });
    const noviembre = await models.Mensualidad.create({ id_alumno: alumnoIds[0], mes: 11, anio: 2026,
      monto_base: 15, monto_esperado: 15, estatus: 'Insolvente', bloqueo_recargo_automatico: true,
      fecha_vencimiento: new Date('2026-11-05') });
    await mensualidades.aplicarSaldosPendientesCore({ models });
    expect(await models.Mensualidad.findById(octubreIds[0])).toMatchObject({
      credito_aplicado: 19, monto_esperado: 0, estatus: 'Pagado' });
    expect(await models.Mensualidad.findById(noviembre._id)).toMatchObject({
      credito_aplicado: 11, monto_esperado: 4, estatus: 'Abono' });
    expect(await models.Mensualidad.findById(enero._id)).toMatchObject({
      credito_aplicado: 0, monto_esperado: 15, estatus: 'Pendiente' });
    expect((await models.Alumno.findById(alumnoIds[0])).saldo_a_favor_mensualidades).toBe(0);
  });

  test('sin soporte de transacciones rechaza la sincronizacion sin consumir saldo', async () => {
    const antes = await models.Mensualidad.findById(octubreIds[0]).lean();
    const saldo = (await models.Alumno.findById(alumnoIds[0])).saldo_a_favor_mensualidades;
    const inicio = jest.spyOn(models.Mensualidad.db, 'startSession').mockResolvedValue({
      withTransaction: async () => { throw new Error('Transaction numbers are only allowed on a replica set member or mongos'); },
      endSession: jest.fn().mockResolvedValue(undefined)
    });
    try {
      await expect(mensualidades.aplicarSaldosPendientesCore({ models })).rejects.toMatchObject({ status: 503 });
      expect(await models.Mensualidad.findById(octubreIds[0]).lean()).toEqual(antes);
      expect((await models.Alumno.findById(alumnoIds[0])).saldo_a_favor_mensualidades).toBe(saldo);
    } finally {
      inicio.mockRestore();
    }
  });

  test.each([[14, 3, 17], [14, 0, 14], [0, 3, 3]])(
    'editar base %s mantiene recargo %s y guarda total %s sin reaplicar la tarifa vigente',
    async (base, recargo, total) => {
      const fechaRecargo = new Date('2026-10-06T12:00:00Z');
      await models.Mensualidad.updateOne({ _id: octubreIds[0] }, { $set: { monto_base: 15,
        monto_esperado: 15 + recargo, monto_sin_recargo_usd: 15, recargo_aplicado_usd: recargo,
        monto_con_recargo_usd: 15 + recargo, aplica_recargo: recargo > 0,
        fecha_aplicacion_recargo: recargo ? fechaRecargo : null, bloqueo_recargo_automatico: recargo === 0 } });
      const res = respuesta();
      await mensualidades.editarMensualidadIndividual({ tenantId: 'qa-credit',
        params: { id: String(octubreIds[0]) }, user: { id: String(usuarioId), rol: 'admin' },
        body: { monto_sin_recargo_usd: base, nota: 'Ajuste de base sin alterar recargo' } }, res);
      expect(res.status).not.toHaveBeenCalled();
      let cuota = await models.Mensualidad.findById(octubreIds[0]);
      expect(cuota.toObject()).toMatchObject({ monto_base: 15, monto_sin_recargo_usd: base,
        ajuste_extraordinario: 15 - base, recargo_aplicado_usd: recargo,
        monto_esperado: total, monto_con_recargo_usd: total, aplica_recargo: recargo > 0 });
      expect(cuota.historial_ediciones.at(-1).nuevo.monto_esperado).toBe(total);
      if (recargo) {
        expect(cuota.fecha_aplicacion_recargo).toEqual(fechaRecargo);
        await mensualidades.aplicarRecargoMensualidadSegunConfig(cuota, { models,
          cobroConfig: { dia_cobro: 1, dia_vencimiento: 5, dias_gracia: 0, recargo_usd: 9 },
          fechaReferencia: new Date('2026-12-11T12:00:00Z') });
        cuota = await models.Mensualidad.findById(octubreIds[0]);
        expect(cuota.recargo_aplicado_usd).toBe(recargo);
        expect(cuota.monto_esperado).toBe(total);
      }
    }
  );

  test.each([{ monto_sin_recargo_usd: -1 }, { monto_sin_recargo_usd: 'invalido' },
    { monto_sin_recargo_usd: 14, monto_esperado: 17 }])('editor rechaza importes invalidos o ambiguos sin cambios: %j', async (cambio) => {
    const antes = await models.Mensualidad.findById(octubreIds[0]).lean();
    const res = respuesta();
    await mensualidades.editarMensualidadIndividual({ tenantId: 'qa-credit',
      params: { id: String(octubreIds[0]) }, user: { id: String(usuarioId), rol: 'admin' },
      body: { ...cambio, nota: 'Prueba validacion' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(await models.Mensualidad.findById(octubreIds[0]).lean()).toEqual(antes);
  });

  test.each([[true, 30, 6, 18, 0], [false, 30, 6, 18, 0], [true, 48, 0, 6, 0], [true, 60, 0, 0, 6]])(
    'abono administrativo persiste el reparto sin cambiar la baja (baja=%s, pago=%s)',
    async (baja, monto, pendienteSeptiembre, pendienteOctubre, saldo) => {
      const alumno = await models.Alumno.create({ nombres: 'QA', apellidos: 'Deuda',
        fecha_inicio_cobro: new Date('2026-08-01'), fecha_inscripcion: new Date('2026-08-01'),
        sede: new mongoose.Types.ObjectId(), activo: !baja, dado_de_baja: baja,
        tipo_mensualidad: 'monto_personalizado', monto_personalizado_valor: 18,
        aplicar_recargo_mensualidad: false });
      const cuotas = [];
      for (const mes of [8, 9, 10]) {
        cuotas.push(await models.Mensualidad.create({ id_alumno: alumno._id, mes, anio: 2026,
          monto_base: 18, monto_esperado: 18, monto_sin_recargo_usd: 18, monto_con_recargo_usd: 18,
          fecha_vencimiento: new Date(`2026-${String(mes).padStart(2, '0')}-05`),
          estatus: 'Insolvente', bloqueo_recargo_automatico: true }));
      }
      const res = respuesta();
      await controller.registrarPago({ tenantId: 'qa-credit', user: { id: String(usuarioId), rol: 'admin' },
        body: { id_mensualidad: String(cuotas[0]._id), credito_a_aplicar: '0',
          monto_pagado: monto, fecha_pago: '2026-10-20', metodo_pago: 'Efectivo' } }, res);
      expect(res.status).not.toHaveBeenCalled();
      expect(await models.Alumno.findById(alumno._id)).toMatchObject({
        activo: !baja, dado_de_baja: baja, saldo_a_favor_mensualidades: saldo });
      expect(await models.Mensualidad.findById(cuotas[0]._id)).toMatchObject({
        estatus: 'Pagado', saldo_a_favor_generado: monto - 18 });
      expect(await models.Mensualidad.findById(cuotas[1]._id)).toMatchObject({
        monto_esperado: pendienteSeptiembre, credito_aplicado: 18 - pendienteSeptiembre,
        estatus: pendienteSeptiembre ? 'Abono' : 'Pagado' });
      expect(await models.Mensualidad.findById(cuotas[2]._id)).toMatchObject({
        monto_esperado: pendienteOctubre, credito_aplicado: 18 - pendienteOctubre,
        estatus: pendienteOctubre === 18 ? 'Insolvente' : (pendienteOctubre ? 'Abono' : 'Pagado') });
      expect(await models.Mensualidad.countDocuments({ id_alumno: alumno._id })).toBe(3);
      const pagos = await models.PagoDetalle.find({ id_mensualidad: { $in: cuotas.map((cuota) => cuota._id) } });
      expect(pagos).toHaveLength(1);
      expect(pagos[0].monto_pagado).toBe(monto);
      const consulta = respuesta();
      await mensualidades.getMensualidades({ tenantId: 'qa-credit', user: { rol: 'admin' },
        query: { id_alumno: String(alumno._id), mes: '9', anio: '2026' } }, consulta);
      expect(consulta.status).not.toHaveBeenCalled();
      expect(consulta.json).toHaveBeenCalledWith([expect.objectContaining({
        saldo_pendiente: pendienteSeptiembre, credito_aplicado: 18 - pendienteSeptiembre,
        saldo_a_favor_disponible: saldo })]);
    }
  );

  async function confirmarConciliacion(pago, res, agrupado = false) {
    const fecha = new Date(pago.fecha_pago).toISOString().slice(0, 10);
    const monto = agrupado ? pago.monto_total_bs : pago.monto_pagado_bs;
    const movimiento = { referencia: pago.referencia, fecha, monto_bs: monto };
    const huella = identificarMovimiento(movimiento);
    const pagoId = String(pago._id);
    const prueba = crearPrueba({ tenant: 'qa-credit', actor: String(usuarioId), tipo: 'mensualidades',
      pagoId, banco: '0102', movimiento, huella, claveReferencia: huella, referenciaSistema: pago.referencia,
      fechaSistema: fecha, revision: revisionRegistro({ id: pago._id, referencia: pago.referencia,
        fecha, monto, telefono: pago.telefono_pago, cedula: pago.cedula_titular, actualizado: pago.updatedAt }) });
    await conciliacion.confirmarMatchTotal({ tenantId: 'qa-credit', user: { id: String(usuarioId), rol: 'admin' },
      body: { tipo_conciliacion: 'mensualidades', pago_ids: [pagoId], pruebas: [{ pago_id: pagoId, prueba }] } }, res);
  }

  async function prepararReingresoConSaldo(credito, provisional = false) {
    const partes = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas', year: 'numeric', month: '2-digit' })
      .formatToParts(new Date());
    const anio = Number(partes.find((parte) => parte.type === 'year').value);
    const mes = Number(partes.find((parte) => parte.type === 'month').value);
    const fechaOrigen = new Date(Date.UTC(anio, mes - 3, 1));
    const fechaReingreso = new Date(Date.UTC(anio, mes - 2, 1));
    const alumno = await models.Alumno.create({ nombres: 'QA', apellidos: 'Reingreso',
      fecha_inicio_cobro: fechaOrigen, fecha_inscripcion: fechaOrigen, sede: new mongoose.Types.ObjectId(),
      tipo_mensualidad: 'monto_personalizado', monto_personalizado_valor: 18, aplicar_recargo_mensualidad: false,
      activo: false, dado_de_baja: true, saldo_a_favor_mensualidades: credito });
    const origen = await models.Mensualidad.create({ id_alumno: alumno._id, mes: fechaOrigen.getUTCMonth() + 1,
      anio: fechaOrigen.getUTCFullYear(), monto_base: 18, monto_esperado: 18, saldo_a_favor_generado: credito,
      fecha_vencimiento: fechaOrigen, estatus: provisional ? 'En revision' : 'Pagado', pago_en_revision: provisional });
    await models.PagoDetalle.create({ id_mensualidad: origen._id, monto_pagado: 18 + credito,
      fecha_pago: fechaOrigen, metodo_pago: 'Efectivo' });
    return { alumno, origen, req: { tenantId: 'qa-credit', params: { id: String(alumno._id) },
      user: { id: String(usuarioId), rol: 'admin' }, body: { fecha_reingreso: fechaReingreso.toISOString().slice(0, 10),
        monto_reingreso: 6, monto_primera_mensualidad: 18 } } };
  }

  test.each([[0, false], [6, false], [24, false], [50, false], [6, true]])(
    'reingreso consume saldo previo una sola vez y conserva origenes (credito=%s, provisional=%s)',
    async (credito, provisional) => {
      const { alumno, origen, req } = await prepararReingresoConSaldo(credito, provisional);
      const res = respuesta();
      await require('../controllers/alumnoController').reactivarAlumno(req, res);
      expect(res.status).not.toHaveBeenCalled();
      const generadas = await models.Mensualidad.find({ id_alumno: alumno._id, _id: { $ne: origen._id } }).sort({ anio: 1, mes: 1 }).lean();
      expect(generadas).toHaveLength(2);
      const creditoPrimero = Math.min(24, credito);
      const creditoSegundo = Math.min(18, Math.max(0, credito - 24));
      for (const [index, aplicado] of [creditoPrimero, creditoSegundo].entries()) {
        expect(generadas[index]).toMatchObject({ credito_aplicado: aplicado,
          monto_esperado: (index === 0 ? 24 : 18) - aplicado, credito_en_revision: provisional ? aplicado : 0 });
        if (aplicado) {
          expect(generadas[index].estatus).toBe(provisional ? 'En revision'
            : (generadas[index].monto_esperado > 0 ? 'Abono' : 'Pagado'));
          expect(String(generadas[index].credito_origenes[0].id_mensualidad)).toBe(String(origen._id));
        }
      }
      expect(await models.Alumno.findById(alumno._id).lean()).toMatchObject({ activo: true, dado_de_baja: false,
        saldo_a_favor_mensualidades: Math.max(0, credito - 42) });
      expect(await models.PagoDetalle.countDocuments({ id_mensualidad: { $in: generadas.map((cuota) => cuota._id) } })).toBe(0);
      const repetida = respuesta();
      await require('../controllers/alumnoController').reactivarAlumno(req, repetida);
      expect(repetida.status).toHaveBeenCalledWith(400);
      expect(await models.Mensualidad.countDocuments({ id_alumno: alumno._id })).toBe(3);
    }
  );

  test.each([[18, false, 6], [50, false, 6], [18, true, 6], [18, false, 24]])('reingreso combina credito con %s de dinero real sin perder importes (provisional=%s, credito=%s)', async (monto, provisional, credito) => {
    const { alumno, origen, req } = await prepararReingresoConSaldo(credito, provisional);
    Object.assign(req.body, { monto_pagado: monto, monto_pagado_bs: monto * 1000, metodo_pago: 'Efectivo' });
    const res = respuesta();
    await require('../controllers/alumnoController').reactivarAlumno(req, res);
    expect(res.status).not.toHaveBeenCalled();
    const cuotas = await models.Mensualidad.find({ id_alumno: alumno._id, _id: { $ne: origen._id } }).sort({ anio: 1, mes: 1 }).lean();
    expect(cuotas[0]).toMatchObject({ credito_aplicado: credito, monto_esperado: 24 - credito,
      estatus: provisional ? 'En revision' : 'Pagado' });
    if (credito === 24) {
      expect(cuotas[0].fecha_pago).toBeUndefined();
      expect(await models.PagoDetalle.countDocuments({ id_mensualidad: cuotas[0]._id })).toBe(0);
    }
    const pagos = await models.PagoDetalle.find({ id_mensualidad: { $in: cuotas.map((cuota) => cuota._id) } });
    expect(pagos.reduce((suma, pago) => suma + pago.monto_pagado, 0)).toBe(monto);
    expect(pagos.reduce((suma, pago) => suma + pago.monto_pagado_bs, 0)).toBe(monto * 1000);
    expect((await models.Alumno.findById(alumno._id)).saldo_a_favor_mensualidades).toBe(Math.max(0, monto - (42 - credito)));
  });

  test('fallo en reingreso revierte credito, cuotas, pagos y reactivacion', async () => {
    const { alumno, req } = await prepararReingresoConSaldo(6);
    Object.assign(req.body, { monto_pagado: 18, metodo_pago: 'Efectivo' });
    const historial = getTenantModel(connection, 'HistorialEstadoAlumno');
    const fallo = jest.spyOn(historial, 'create').mockRejectedValueOnce(new Error('QA fallo historial reingreso'));
    const res = respuesta();
    try { await require('../controllers/alumnoController').reactivarAlumno(req, res); }
    finally { fallo.mockRestore(); }
    expect(res.status).toHaveBeenCalledWith(400);
    expect(await models.Alumno.findById(alumno._id).lean()).toMatchObject({
      activo: false, dado_de_baja: true, saldo_a_favor_mensualidades: 6 });
    const cuotas = await models.Mensualidad.find({ id_alumno: alumno._id });
    expect(cuotas).toHaveLength(1);
    expect(await models.PagoDetalle.countDocuments({ id_mensualidad: cuotas[0]._id })).toBe(1);
    expect(await historial.countDocuments({ id_alumno: alumno._id })).toBe(0);
  });

  test('reingreso aplica primero el credito a la deuda anterior sin duplicarlo en las cuotas nuevas', async () => {
    const { alumno, origen, req } = await prepararReingresoConSaldo(12);
    const fechaDeuda = new Date(`${req.body.fecha_reingreso}T12:00:00Z`);
    fechaDeuda.setUTCMonth(fechaDeuda.getUTCMonth() - 1);
    const fechaOrigen = new Date(fechaDeuda);
    fechaOrigen.setUTCMonth(fechaOrigen.getUTCMonth() - 1);
    origen.mes = fechaOrigen.getUTCMonth() + 1;
    origen.anio = fechaOrigen.getUTCFullYear();
    await origen.save();
    const deuda = await models.Mensualidad.create({ id_alumno: alumno._id, mes: fechaDeuda.getUTCMonth() + 1,
      anio: fechaDeuda.getUTCFullYear(), monto_base: 18, monto_esperado: 18,
      fecha_vencimiento: fechaDeuda, estatus: 'Abono' });
    await models.PagoDetalle.create({ id_mensualidad: deuda._id, monto_pagado: 10, fecha_pago: fechaDeuda, metodo_pago: 'Efectivo' });
    const res = respuesta();
    await require('../controllers/alumnoController').reactivarAlumno(req, res);
    expect(res.status).not.toHaveBeenCalled();
    expect(await models.Mensualidad.findById(deuda._id).lean()).toMatchObject({
      estatus: 'Pagado', credito_aplicado: 8, monto_esperado: 10 });
    const primera = await models.Mensualidad.findOne({ id_alumno: alumno._id, tipo_registro_inicial: 'reingreso' }).lean();
    expect(primera).toMatchObject({ credito_aplicado: 4, monto_esperado: 20, estatus: 'Abono' });
    expect((await models.Alumno.findById(alumno._id)).saldo_a_favor_mensualidades).toBe(0);
  });

  test('reingreso sin transacciones no consume saldo ni reactiva al atleta', async () => {
    const { alumno, req } = await prepararReingresoConSaldo(6);
    const sesion = jest.spyOn(connection, 'startSession').mockResolvedValueOnce({
      withTransaction: jest.fn().mockRejectedValue(new Error('Standalone servers do not support transactions')),
      endSession: jest.fn().mockResolvedValue(undefined)
    });
    const res = respuesta();
    try { await require('../controllers/alumnoController').reactivarAlumno(req, res); }
    finally { sesion.mockRestore(); }
    expect(res.status).toHaveBeenCalledWith(503);
    expect(await models.Alumno.findById(alumno._id).lean()).toMatchObject({
      activo: false, dado_de_baja: true, saldo_a_favor_mensualidades: 6 });
    expect(await models.Mensualidad.countDocuments({ id_alumno: alumno._id })).toBe(1);
  });

  async function prepararReingresoConDeuda(monto, abonoPrevio = 0, segundaDeuda = false) {
    const { alumno, origen, req } = await prepararReingresoConSaldo(0);
    const fechaActual = new Date();
    const partes = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas', year: 'numeric', month: '2-digit' })
      .formatToParts(fechaActual);
    const anio = Number(partes.find((parte) => parte.type === 'year').value);
    const mes = Number(partes.find((parte) => parte.type === 'month').value);
    const fechaDeuda = new Date(Date.UTC(anio, mes - 5, 1));
    origen.mes = fechaDeuda.getUTCMonth() + 1;
    origen.anio = fechaDeuda.getUTCFullYear();
    origen.estatus = abonoPrevio > 0 ? 'Abono' : 'Insolvente';
    await origen.save();
    await models.PagoDetalle.deleteMany({ id_mensualidad: origen._id });
    if (abonoPrevio > 0) await models.PagoDetalle.create({ id_mensualidad: origen._id,
      monto_pagado: abonoPrevio, fecha_pago: fechaDeuda, metodo_pago: 'Efectivo' });
    let siguiente;
    if (segundaDeuda) {
      const fechaSegunda = new Date(Date.UTC(anio, mes - 4, 1));
      siguiente = await models.Mensualidad.create({ id_alumno: alumno._id, mes: fechaSegunda.getUTCMonth() + 1,
        anio: fechaSegunda.getUTCFullYear(), monto_base: 18, monto_esperado: 18, fecha_vencimiento: fechaSegunda,
        estatus: 'Insolvente' });
    }
    Object.assign(req.body, { fecha_reingreso: `${anio}-${String(mes).padStart(2, '0')}-01`,
      monto_reingreso: 0, monto_primera_mensualidad: 15, monto_pagado: monto,
      monto_pagado_bs: Number((monto * 100.13).toFixed(2)), metodo_pago: 'Efectivo' });
    return { alumno, deuda: origen, siguiente, req };
  }

  test.each([[20, 0, false, 13, null, 0], [20, 10, false, 3, null, 0],
    [40, 0, false, 0, null, 7], [40, 0, true, 0, 11, 0]])(
    'excedente nuevo de reingreso cubre deudas anteriores antes de quedar en billetera (%s, abono=%s, varias=%s)',
    async (monto, abonoPrevio, varias, pendiente, pendienteSegunda, saldo) => {
      const { alumno, deuda, siguiente, req } = await prepararReingresoConDeuda(monto, abonoPrevio, varias);
      const res = respuesta();
      await require('../controllers/alumnoController').reactivarAlumno(req, res);
      expect(res.status).not.toHaveBeenCalled();
      const reingreso = await models.Mensualidad.findOne({ id_alumno: alumno._id, tipo_registro_inicial: 'reingreso' }).lean();
      expect(reingreso).toMatchObject({ monto_esperado: 15, saldo_a_favor_generado: 0, estatus: 'Pagado' });
      expect(await models.Mensualidad.findById(deuda._id).lean()).toMatchObject({
        estatus: pendiente > 0 ? 'Abono' : 'Pagado' });
      const pagosDeuda = await models.PagoDetalle.find({ id_mensualidad: deuda._id }).lean();
      const totalDeuda = pagosDeuda.reduce((total, pago) => total + pago.monto_pagado, 0);
      expect(Math.max(0, 18 - totalDeuda)).toBe(pendiente);
      if (siguiente) {
        const pagosSegunda = await models.PagoDetalle.find({ id_mensualidad: siguiente._id }).lean();
        expect(18 - pagosSegunda.reduce((total, pago) => total + pago.monto_pagado, 0)).toBe(pendienteSegunda);
      }
      const nuevos = await models.PagoDetalle.find({ origen: 'reactivacion',
        id_mensualidad: { $in: [deuda._id, siguiente?._id, reingreso._id].filter(Boolean) } }).lean();
      expect(nuevos.reduce((total, pago) => total + pago.monto_pagado, 0)).toBe(monto);
      expect(Math.round(nuevos.reduce((total, pago) => total + pago.monto_pagado_bs, 0) * 100)).toBe(Math.round(req.body.monto_pagado_bs * 100));
      expect((await models.Alumno.findById(alumno._id)).saldo_a_favor_mensualidades).toBe(saldo);
      expect((await obtenerTrazabilidadCredito(alumno._id, models, { saldoActual: saldo })).disponibles
        .reduce((total, fuente) => total + fuente.disponible, 0)).toBe(saldo * 100);
    }
  );

  test('fallo abonando deuda anterior revierte tambien el nuevo reingreso y el dinero recibido', async () => {
    const { alumno, deuda, req } = await prepararReingresoConDeuda(20);
    const original = models.Mensualidad.prototype.save;
    const fallo = jest.spyOn(models.Mensualidad.prototype, 'save').mockImplementation(function (...args) {
      if (String(this._id) === String(deuda._id)) throw new Error('QA fallo al abonar deuda anterior');
      return original.apply(this, args);
    });
    const res = respuesta();
    try { await require('../controllers/alumnoController').reactivarAlumno(req, res); }
    finally { fallo.mockRestore(); }
    expect(res.status).toHaveBeenCalledWith(400);
    expect(await models.Alumno.findById(alumno._id).lean()).toMatchObject({
      activo: false, dado_de_baja: true, saldo_a_favor_mensualidades: 0 });
    expect(await models.Mensualidad.countDocuments({ id_alumno: alumno._id })).toBe(1);
    expect(await models.PagoDetalle.countDocuments({ id_mensualidad: deuda._id })).toBe(0);
  });

  test('cuota inicial de reingreso no admite mora ni ajustes masivos; las siguientes mantienen su regla normal', async () => {
    const { alumno, origen, req } = await prepararReingresoConSaldo(6);
    const sede = await models.Sede.create({ nombre: 'QA Reingreso', direccion: 'QA', costo: 18, usar_recargo_global: true });
    await models.Alumno.updateOne({ _id: alumno._id }, { $set: {
      sede: sede._id, tipo_mensualidad: 'monto_sede', aplicar_recargo_mensualidad: true } });
    const res = respuesta();
    await require('../controllers/alumnoController').reactivarAlumno(req, res);
    expect(res.status).not.toHaveBeenCalled();
    const cuotas = await models.Mensualidad.find({ id_alumno: alumno._id, _id: { $ne: origen._id } }).sort({ anio: 1, mes: 1 });
    const preview = respuesta();
    await mensualidades.previewRecargoExtraordinarioSede({ tenantId: 'qa-credit',
      body: { id_sede: String(sede._id), mes: cuotas[0].mes, anio: cuotas[0].anio, nuevo_recargo_usd: 5 } }, preview);
    expect(preview.status).not.toHaveBeenCalled();
    expect(preview.json).toHaveBeenCalledWith(expect.objectContaining({ mensualidades_actualizables: 0, mensualidades_omitidas: 1,
      omitidas_detalle: [expect.objectContaining({ motivo_code: 'NO_APLICABLE_REINGRESO' })] }));
    for (const cuota of cuotas) {
      await mensualidades.aplicarRecargoMensualidadSegunConfig(cuota, { models,
        cobroConfig: { dia_cobro: 1, dia_vencimiento: 5, dias_gracia: 0, recargo_usd: 5 },
        fechaReferencia: new Date(Date.UTC(cuota.anio, cuota.mes - 1, 15, 12)) });
    }
    expect(await models.Mensualidad.findById(cuotas[0]._id).lean()).toMatchObject({
      tipo_registro_inicial: 'reingreso', monto_esperado: 18, credito_aplicado: 6,
      monto_sin_recargo_usd: 18, monto_con_recargo_usd: 18, recargo_aplicado_usd: 0, aplica_recargo: false });
    expect(await models.Mensualidad.findById(cuotas[1]._id).lean()).toMatchObject({
      monto_esperado: 23, monto_sin_recargo_usd: 18, monto_con_recargo_usd: 23, recargo_aplicado_usd: 5, aplica_recargo: true });
    const consulta = respuesta();
    await mensualidades.getMensualidades({ tenantId: 'qa-credit', user: { rol: 'admin' },
      query: { id_alumno: String(alumno._id), mes: String(cuotas[0].mes), anio: String(cuotas[0].anio) } }, consulta);
    expect(consulta.status).not.toHaveBeenCalled();
    expect(consulta.json).toHaveBeenCalledWith([expect.objectContaining({ monto_esperado: 18, recargo_aplicado_usd: 0 })]);
  });

  async function eliminarCuota(id, motivo = 'No corresponde el cobro de este periodo') {
    const res = respuesta();
    await mensualidades.eliminarMensualidad({ tenantId: 'qa-credit', params: { id: String(id) },
      user: { id: String(usuarioId), nombre: 'Administracion QA', rol: 'admin' }, body: { motivo } }, res);
    return res;
  }

  test('eliminacion_definitiva conserva auditoria y omite el mes sin bloquear los siguientes', async () => {
    await prepararSinCredito();
    const original = await models.Mensualidad.findById(octubreIds[0]).lean();
    const res = await eliminarCuota(octubreIds[0]);
    expect(res.status).not.toHaveBeenCalled();
    expect(await models.Mensualidad.findById(octubreIds[0])).toBeNull();
    const archivo = await models.MensualidadEliminada.findOne({ id_alumno: alumnoIds[0], mes: 10 });
    expect(archivo).toMatchObject({ motivo: 'No corresponde el cobro de este periodo', actor_nombre: 'Administracion QA',
      mes: 10, anio: 2026, mensualidad_original: { monto_esperado: original.monto_esperado, estatus: original.estatus } });
    expect(String(archivo.actor_id)).toBe(String(usuarioId));
    const alumno = await models.Alumno.findById(alumnoIds[0]);
    alumno.tipo_mensualidad = 'monto_personalizado';
    alumno.monto_personalizado_valor = 25;
    alumno.aplicar_recargo_mensualidad = false;
    const opciones = { models, periodoInicio: { mes: 10, anio: 2026 }, periodoFin: { mes: 11, anio: 2026 } };
    await mensualidades.generarMensualidadesPendientesAlumno(alumno, opciones);
    await mensualidades.generarMensualidadesPendientesAlumno(alumno, opciones);
    expect(await models.Mensualidad.countDocuments({ id_alumno: alumno._id, mes: 10, anio: 2026 })).toBe(0);
    expect(await models.Mensualidad.countDocuments({ id_alumno: alumno._id, mes: 11, anio: 2026 })).toBe(1);
    const historial = respuesta();
    await mensualidades.getMensualidadesEliminadas({ tenantId: 'qa-credit', query: { id_alumno: String(alumno._id) } }, historial);
    expect(historial.json).toHaveBeenCalledWith(expect.objectContaining({ total: 1,
      registros: [expect.objectContaining({ motivo: archivo.motivo, alumno_nombre: 'QA 1.03' })] }));
  });

  test('eliminacion_definitiva requiere motivo y no borra nada si falta', async () => {
    const res = await eliminarCuota(octubreIds[0], '   ');
    expect(res.status).toHaveBeenCalledWith(400);
    expect(await models.Mensualidad.findById(octubreIds[0])).not.toBeNull();
    expect(await models.MensualidadEliminada.countDocuments()).toBe(0);
  });

  test('eliminacion_definitiva bloquea adelantar otra vez el mismo periodo', async () => {
    await prepararSinCredito();
    const alumno = await models.Alumno.findById(alumnoIds[0]);
    alumno.tipo_mensualidad = 'monto_personalizado';
    alumno.monto_personalizado_valor = 20;
    await alumno.save();
    await eliminarCuota(octubreIds[0]);
    const res = respuesta();
    await mensualidades.adelantarMensualidadSiguiente({ tenantId: 'qa-credit', body: { id_alumno: String(alumno._id) } }, res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(await models.Mensualidad.countDocuments({ id_alumno: alumno._id, mes: 10 })).toBe(0);
  });

  test('eliminacion_definitiva bloquea reingreso sin cuotas parciales', async () => {
    await eliminarCuota(octubreIds[0]);
    await models.Alumno.updateOne({ _id: alumnoIds[0] }, { $set: { activo: false, dado_de_baja: true } });
    const res = respuesta();
    await require('../controllers/alumnoController').reactivarAlumno({ tenantId: 'qa-credit', params: { id: String(alumnoIds[0]) },
      user: { id: String(usuarioId), rol: 'admin' }, body: { fecha_reingreso: '2026-10-01',
        monto_reingreso: 0, monto_primera_mensualidad: 20 } }, res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ error: expect.stringContaining('eliminado definitivamente') });
    expect(await models.Mensualidad.countDocuments({ id_alumno: alumnoIds[0] })).toBe(1);
    expect((await models.Alumno.findById(alumnoIds[0])).activo).toBe(false);
  });

  test('eliminacion_definitiva usa la conexion tenant y no la base global', async () => {
    await eliminarCuota(octubreIds[0]);
    const nombreOtraBase = `${connection.name}_otra`;
    const otra = connection.useDb(nombreOtraBase, { useCache: true });
    try {
      const ArchivoOtra = getTenantModel(otra, 'MensualidadEliminada');
      await ArchivoOtra.init();
      expect(await ArchivoOtra.countDocuments({ id_alumno: alumnoIds[0] })).toBe(0);
      getTenantBusinessConnection.mockResolvedValueOnce(otra);
      const res = respuesta();
      await mensualidades.getMensualidadesEliminadas({ tenantId: 'qa-otra', query: {} }, res);
      expect(res.json).toHaveBeenCalledWith({ registros: [], total: 0, pagina: 1 });
    } finally {
      await otra.dropDatabase();
      await connection.removeDb(nombreOtraBase);
    }
  });

  test('eliminacion_definitiva concurrente guarda solo una auditoria', async () => {
    const respuestas = await Promise.all([eliminarCuota(octubreIds[0]), eliminarCuota(octubreIds[0])]);
    expect(respuestas.filter((res) => res.status.mock.calls.length === 0)).toHaveLength(1);
    expect(await models.MensualidadEliminada.countDocuments({ id_alumno: alumnoIds[0], mes: 10 })).toBe(1);
    expect(await models.Mensualidad.findById(octubreIds[0])).toBeNull();
  });

  test.each(['pagos', 'credito_aplicado', 'saldo_a_favor_generado'])('eliminacion_definitiva rechaza %s vinculados', async (tipo) => {
    if (tipo === 'pagos') {
      await models.PagoDetalle.create({ id_mensualidad: octubreIds[0], monto_pagado: 1,
        fecha_pago: new Date(), metodo_pago: 'QA' });
    } else {
      await models.Mensualidad.updateOne({ _id: octubreIds[0] }, { $set: { [tipo]: 1 } });
    }
    const res = await eliminarCuota(octubreIds[0]);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(await models.Mensualidad.findById(octubreIds[0])).not.toBeNull();
    expect(await models.MensualidadEliminada.countDocuments()).toBe(0);
  });

  test('eliminacion_definitiva revierte el archivo si falla el borrado y permite reintentar', async () => {
    const borrar = jest.spyOn(models.Mensualidad.prototype, 'deleteOne').mockRejectedValueOnce(new Error('Fallo QA'));
    try {
      const res = await eliminarCuota(octubreIds[0]);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(await models.Mensualidad.findById(octubreIds[0])).not.toBeNull();
      expect(await models.MensualidadEliminada.countDocuments()).toBe(0);
    } finally { borrar.mockRestore(); }
    const reintento = await eliminarCuota(octubreIds[0]);
    expect(reintento.status).not.toHaveBeenCalled();
    expect(await models.MensualidadEliminada.countDocuments()).toBe(1);
  });

  test('reporte_pagos consulta grupos entre sedes sin duplicar transferencia ni modificar saldos', async () => {
    const sedes = await models.Sede.create([{ nombre: 'QA Primera', direccion: 'QA', costo: 19 },
      { nombre: 'QA Segunda', direccion: 'QA', costo: 19 }]);
    await models.Alumno.updateOne({ _id: alumnoIds[0] }, { $set: { sede: sedes[0]._id } });
    await models.Alumno.updateOne({ _id: alumnoIds[1] }, { $set: { sede: sedes[1]._id } });
    const representante = await models.Representante.findOne({ usuario: usuarioId });
    const grupo = await models.PagoAgrupado.create({ codigo: 'PA-QA-REPORTE', representante: representante._id,
      monto_total: 38, monto_total_bs: 38000, tasa_aplicada: 1000, fecha_pago: new Date('2026-10-15'),
      metodo_pago: 'Transferencia', estado: 'Conciliado', cantidad_atletas: 2 });
    await models.PagoDetalle.create(octubreIds.map((id_mensualidad) => ({ id_mensualidad,
      id_pago_agrupado: grupo._id, monto_pagado: 19, fecha_pago: new Date('2026-10-15'), metodo_pago: 'Transferencia' })));
    const antes = await models.Alumno.find({ _id: { $in: alumnoIds } }).lean();
    const res = respuesta();
    await getReportePagos({ tenantId: 'qa-credit', user: { rol: 'admin' }, query: { mes: '10', anio: '2026' } }, res);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ resumen: expect.objectContaining({ pagos: 1,
      alumnos: 2, total_confirmado: 38 }), pagos: [expect.objectContaining({ codigo: grupo.codigo, monto: 38 })] }));
    const porSede = respuesta();
    await getReportePagos({ tenantId: 'qa-credit', user: { rol: 'admin' }, query: { mes: '10', anio: '2026',
      id_sede: String(sedes[0]._id), desde: '2026-10-15', hasta: '2026-10-15' } }, porSede);
    expect(porSede.json).toHaveBeenCalledWith(expect.objectContaining({ resumen: expect.objectContaining({ pagos: 1,
      alumnos: 1, total_confirmado: 19 }) }));
    const despues = await models.Alumno.find({ _id: { $in: alumnoIds } }).lean();
    expect(despues).toEqual(antes);
    expect(await models.PagoDetalle.countDocuments({ id_pago_agrupado: grupo._id })).toBe(2);
  });

  test('reporte_pagos estima con todas las cuotas registradas sin limitarse al mes de recibidos', async () => {
    const sede = await models.Sede.create({ nombre: 'QA Historial', direccion: 'QA', costo: 19 });
    await models.Alumno.updateOne({ _id: alumnoIds[0] }, { $set: { sede: sede._id } });
    for (const [mes, anio] of [[1, 2025], [2, 2025], [1, 2026], [11, 2026]]) {
      const fecha = `${anio}-${String(mes).padStart(2, '0')}-03`;
      const historica = await models.Mensualidad.create({ id_alumno: alumnoIds[0], mes, anio,
        monto_base: 19, monto_esperado: 19, fecha_vencimiento: new Date(fecha),
        estatus: 'Pagado', pago_en_revision: false });
      await models.PagoDetalle.create({ id_mensualidad: historica._id, monto_pagado: 19,
        fecha_pago: new Date(fecha), metodo_pago: 'QA' });
    }
    const antes = await models.Mensualidad.find({ id_alumno: alumnoIds[0] }).lean();
    const res = respuesta();
    await getReportePagos({ tenantId: 'qa-credit', user: { rol: 'admin' }, query: {
      mes: '10', anio: '2026', id_sede: String(sede._id) } }, res);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      resumen: expect.objectContaining({ pagos: 0 }),
      habitos: [expect.objectContaining({ franja: '1_5', coincidencias: 4, meses_observados: 5 })],
      periodos_habito: [{ mes: 1, anio: 2025 }, { mes: 2, anio: 2025 }, { mes: 1, anio: 2026 },
        { mes: 9, anio: 2026 }, { mes: 11, anio: 2026 }]
    }));
    expect(await models.Mensualidad.find({ id_alumno: alumnoIds[0] }).lean()).toEqual(antes);
  });

  test('reporte_pagos no consulta datos de otra conexion tenant', async () => {
    const otra = mongoose.createConnection();
    const port = process.env.MONGO_TEST_PORT || process.env.MONGO_CREDIT_TEST_PORT || '27017';
    await otra.openUri(`mongodb://127.0.0.1:${port}/${connection.name}_reporte_otra?replicaSet=rs0`);
    try {
      getTenantBusinessConnection.mockResolvedValueOnce(otra);
      const res = respuesta();
      await getReportePagos({ tenantId: 'qa-otra', user: { rol: 'admin' }, query: { mes: '9', anio: '2026' } }, res);
      expect(res.status).not.toHaveBeenCalled();
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ resumen: expect.objectContaining({ pagos: 0, alumnos: 0 }),
        pagos: [], habitos: [] }));
    } finally { await otra.dropDatabase(); await otra.close(); }
  });

  test.each(['Zelle', 'PayPal', 'Binance'])('proveedor %s registra y edita pago individual sin inventar importes en bolivares', async (metodo) => {
    const registrado = await registrar(false, false, { metodo_pago: metodo, monto_pagado_bs: undefined, referencia: 'TX-ABC-2026' });
    expect(registrado.status).not.toHaveBeenCalled();
    const pago = await models.PagoDetalle.findOne({ id_mensualidad: octubreIds[0] });
    expect(pago).toMatchObject({ metodo_pago: metodo, referencia: 'TX-ABC-2026', monto_pagado: 17.97 });
    expect(pago.monto_pagado_bs).toBeNull();
    expect(pago.monto_original_bs).toBeNull();
    const editado = respuesta();
    await controller.editarPago({ tenantId: 'qa-credit', params: { id_pago: String(pago._id) },
      user: { id: String(usuarioId), rol: 'usuario' }, body: { monto_pagado: 17.97, monto_pagado_bs: '',
        metodo_pago: metodo, referencia: 'TX-CORREGIDA-2026', fecha_pago: '2026-10-07' } }, editado);
    expect(editado.status).not.toHaveBeenCalled();
    const actualizado = await models.PagoDetalle.findById(pago._id);
    expect(actualizado).toMatchObject({ metodo_pago: metodo, referencia: 'TX-CORREGIDA-2026', monto_pagado: 17.97 });
    expect(actualizado.monto_pagado_bs).toBeNull();
    expect(await models.PagoDetalle.countDocuments({ id_mensualidad: octubreIds[0] })).toBe(1);
    expect((await models.Mensualidad.findById(octubreIds[0])).credito_aplicado).toBe(1.03);
  });

  test.each([['admin', false], ['admin', true], ['super_admin', false], ['super_admin', true]])('pago administrativo separado conserva saldo y queda pagado (%s, provisional=%s)', async (rol, provisional) => {
    const origen = await models.Mensualidad.findOne({ id_alumno: alumnoIds[0], mes: 9 });
    origen.estatus = provisional ? 'En revision' : 'Pagado';
    origen.pago_en_revision = provisional;
    await origen.save();
    const res = respuesta();
    await controller.registrarPago({ tenantId: 'qa-credit', user: { id: String(usuarioId), rol },
      body: { id_mensualidad: String(octubreIds[0]), credito_a_aplicar: '0', monto_pagado: 19,
        fecha_pago: '2026-10-20', metodo_pago: 'Efectivo' } }, res);
    expect(res.status).not.toHaveBeenCalled();
    expect(await models.Mensualidad.findById(octubreIds[0])).toMatchObject({ monto_esperado: 19,
      credito_aplicado: 0, credito_en_revision: 0, estatus: 'Pagado', pago_en_revision: false,
      saldo_a_favor_generado: 0 });
    expect((await models.Alumno.findById(alumnoIds[0])).saldo_a_favor_mensualidades).toBe(1.03);
    expect((await models.Mensualidad.findById(origen._id)).estatus).toBe(provisional ? 'En revision' : 'Pagado');
  });

  test('pago administrativo que solicita credito provisional sigue en revision', async () => {
    await models.Mensualidad.updateOne({ id_alumno: alumnoIds[0], mes: 9 },
      { $set: { estatus: 'En revision', pago_en_revision: true } });
    const res = respuesta();
    await controller.registrarPago({ tenantId: 'qa-credit', user: { id: String(usuarioId), rol: 'admin' },
      body: { id_mensualidad: String(octubreIds[0]), credito_a_aplicar: 1.03, monto_pagado: 17.97,
        fecha_pago: '2026-10-20', metodo_pago: 'Efectivo' } }, res);
    expect(res.status).not.toHaveBeenCalled();
    expect(await models.Mensualidad.findById(octubreIds[0])).toMatchObject({ credito_aplicado: 1.03,
      credito_en_revision: 1.03, estatus: 'En revision', pago_en_revision: false });
    expect((await models.Alumno.findById(alumnoIds[0])).saldo_a_favor_mensualidades).toBe(0);
  });

  async function generarNoviembre(alumno, via = 'cron') {
    if (via === 'boton') {
      const res = respuesta();
      await mensualidades.adelantarMensualidadSiguiente({ tenantId: 'qa-credit', body: { id_alumno: String(alumno._id) } }, res);
      expect(res.status).toHaveBeenCalledWith(201);
    } else {
      await mensualidades.generarMensualidadesPendientesAlumno(alumno, { models,
        periodoInicio: { mes: 11, anio: 2026 }, periodoFin: { mes: 11, anio: 2026 } });
    }
    return models.Mensualidad.findOne({ id_alumno: alumno._id, mes: 11 });
  }

  test('representante paga restante de diciembre adelantado con credito provisional de 0.04 sin duplicarlo', async () => {
    const { alumno, origen, pago } = await prepararExcedenteProvisional();
    alumno.representante = (await models.Representante.findOne({ usuario: usuarioId }))._id;
    alumno.saldo_a_favor_mensualidades = 0.04;
    await alumno.save();
    origen.mes = 11;
    origen.saldo_a_favor_generado = 0.04;
    await origen.save();
    pago.monto_pagado = 24.04;
    await pago.save();
    const adelantada = respuesta();
    await mensualidades.adelantarMensualidadSiguiente({ tenantId: 'qa-credit', body: { id_alumno: String(alumno._id) } }, adelantada);
    expect(adelantada.status).toHaveBeenCalledWith(201);
    const diciembre = await models.Mensualidad.findOne({ id_alumno: alumno._id, mes: 12, anio: 2026 });
    expect(diciembre).toMatchObject({ estatus: 'En revision', credito_aplicado: 0.04,
      credito_en_revision: 0.04, monto_esperado: 19.96 });
    const req = { tenantId: 'qa-credit', user: { id: String(usuarioId), rol: 'usuario' },
      body: { id_mensualidad: String(diciembre._id), monto_pagado: 19.96, monto_pagado_bs: 19960,
        credito_a_aplicar: 0, fecha_pago: '2026-12-01', metodo_pago: 'Pago movil', referencia: 'QA-191996' } };
    const res = respuesta();
    await controller.registrarPago(req, res);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ total_pagado: 19.96, restante: 0, estatus: 'En revision' }));
    expect(await models.Mensualidad.findById(diciembre._id)).toMatchObject({ monto_esperado: 19.96,
      credito_aplicado: 0.04, credito_en_revision: 0.04, saldo_a_favor_generado: 0, estatus: 'En revision' });
    expect((await models.Alumno.findById(alumno._id)).saldo_a_favor_mensualidades).toBe(0);
    expect(await models.PagoDetalle.countDocuments({ id_mensualidad: diciembre._id })).toBe(1);
    const duplicado = respuesta();
    await controller.registrarPago(req, duplicado);
    expect(duplicado.status).toHaveBeenCalledWith(400);
    expect(await models.PagoDetalle.countDocuments({ id_mensualidad: diciembre._id })).toBe(1);
  });

  test.each(['cron', 'boton'])('saldo provisional conserva revision y remanente historico por %s', async (via) => {
    const { alumno, origen } = await prepararExcedenteProvisional();
    const noviembre = await generarNoviembre(alumno, via);
    expect(noviembre).toMatchObject({ estatus: 'En revision', credito_aplicado: 20,
      credito_en_revision: 20, monto_esperado: 0, saldo_a_favor_restante: 16 });
    expect(String(noviembre.credito_origenes[0].id_mensualidad)).toBe(String(origen._id));
    const vigente = await models.Alumno.findById(alumno._id);
    expect(vigente.saldo_a_favor_mensualidades).toBe(16);
    await mensualidades.generarMensualidadesPendientesAlumno(vigente, { models,
      periodoInicio: { mes: 12, anio: 2026 }, periodoFin: { mes: 12, anio: 2026 } });
    const diciembre = await models.Mensualidad.findOne({ id_alumno: alumno._id, mes: 12 });
    expect(diciembre).toMatchObject({ credito_aplicado: 16, credito_en_revision: 16,
      monto_esperado: 4, estatus: 'En revision', saldo_a_favor_restante: 0 });
    const historial = await obtenerTrazabilidadCredito(alumno._id, models);
    expect(historial.movimientos.get(String(noviembre._id)).saldo_a_favor_restante).toBe(16);
    const res = respuesta();
    await mensualidades.getMensualidades({ tenantId: 'qa-credit', user: { rol: 'admin' },
      query: { id_alumno: String(alumno._id), mes: '11', anio: '2026' } }, res);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0]).toEqual([expect.objectContaining({ saldo_a_favor_restante: 16,
      saldo_a_favor_provisional: 16, credito_en_revision: 20 })]);
  });

  test.each(['manual', 'conciliacion'])('aprobar saldo provisional desde %s confirma las cuotas dependientes', async (via) => {
    const { alumno, origen, pago } = await prepararExcedenteProvisional();
    const noviembre = await generarNoviembre(alumno);
    const bloqueada = respuesta();
    await mensualidades.confirmarMensualidad({ tenantId: 'qa-credit', params: { id: String(noviembre._id) } }, bloqueada);
    expect(bloqueada.status).toHaveBeenCalledWith(409);
    const res = respuesta();
    if (via === 'manual') {
      await mensualidades.confirmarMensualidad({ tenantId: 'qa-credit', user: { id: 'qa', rol: 'admin' },
        params: { id: String(origen._id) } }, res);
    } else {
      await confirmarConciliacion(pago, res);
    }
    expect(res.status).not.toHaveBeenCalled();
    expect(await models.Mensualidad.findById(noviembre._id)).toMatchObject({ estatus: 'Pagado', credito_en_revision: 0 });
    expect((await models.Alumno.findById(alumno._id)).saldo_a_favor_mensualidades).toBe(16);
  });

  test('confirmar un pago individual libera el credito provisional en cuotas posteriores', async () => {
    const { alumno, origen, pago } = await prepararExcedenteProvisional();
    const noviembre = await generarNoviembre(alumno);
    const listado = respuesta();
    await controller.getPagosPorMensualidad({ tenantId: 'qa-credit', params: { id_mensualidad: String(origen._id) } }, listado);
    const revision = listado.json.mock.calls[0][0].find((item) => String(item._id) === String(pago._id)).revision_confirmacion;
    const res = respuesta();
    await controller.confirmarPagoIndividual({ tenantId: 'qa-credit', user: { id: 'qa', rol: 'admin' },
      params: { id_pago: String(pago._id) }, body: { revision } }, res);
    expect(res.status).not.toHaveBeenCalled();
    expect(await models.Mensualidad.findById(noviembre._id)).toMatchObject({ estatus: 'Pagado', credito_en_revision: 0 });
    expect((await models.Alumno.findById(alumno._id)).saldo_a_favor_mensualidades).toBe(16);
  });

  test.each([false, true])('eliminar saldo provisional revierte credito sin borrar cuotas y es atomico (fallo=%s)', async (fallo) => {
    const { alumno, origen, pago } = await prepararExcedenteProvisional();
    const noviembre = await generarNoviembre(alumno);
    const anterior = await models.Mensualidad.findById(noviembre._id).lean();
    const original = models.Mensualidad.prototype.save;
    const spy = jest.spyOn(models.Mensualidad.prototype, 'save').mockImplementation(function (...args) {
      if (fallo && String(this._id) === String(noviembre._id)) return Promise.reject(new Error('QA fallo al retirar credito'));
      return original.apply(this, args);
    });
    const res = respuesta();
    try {
      await controller.eliminarPago({ tenantId: 'qa-credit', user: { rol: 'admin' }, params: { id_pago: String(pago._id) } }, res);
    } finally { spy.mockRestore(); }
    if (fallo) {
      expect(res.status).toHaveBeenCalledWith(500);
      expect(await models.PagoDetalle.findById(pago._id)).not.toBeNull();
      expect(await models.Mensualidad.findById(noviembre._id).lean()).toEqual(anterior);
      expect((await models.Alumno.findById(alumno._id)).saldo_a_favor_mensualidades).toBe(16);
    } else {
      expect(res.status).not.toHaveBeenCalled();
      expect(await models.PagoDetalle.findById(pago._id)).toBeNull();
      expect(await models.Mensualidad.findById(noviembre._id)).toMatchObject({ credito_aplicado: 0,
        credito_en_revision: 0, monto_esperado: 20 });
      expect((await models.Mensualidad.findById(noviembre._id)).estatus).not.toBe('Pagado');
      expect((await models.Mensualidad.findById(origen._id)).saldo_a_favor_generado).toBe(0);
      expect((await models.Alumno.findById(alumno._id)).saldo_a_favor_mensualidades).toBe(0);
    }
  });

  test('rechazar saldo provisional consumido en dos meses restituye ambas deudas sin duplicar saldo', async () => {
    const { alumno, pago } = await prepararExcedenteProvisional();
    await generarNoviembre(alumno);
    const vigente = await models.Alumno.findById(alumno._id);
    await mensualidades.generarMensualidadesPendientesAlumno(vigente, { models,
      periodoInicio: { mes: 12, anio: 2026 }, periodoFin: { mes: 12, anio: 2026 } });
    const res = respuesta();
    await controller.eliminarPago({ tenantId: 'qa-credit', user: { rol: 'admin' }, params: { id_pago: String(pago._id) } }, res);
    expect(res.status).not.toHaveBeenCalled();
    const posteriores = await models.Mensualidad.find({ id_alumno: alumno._id, mes: { $in: [11, 12] } });
    expect(posteriores).toHaveLength(2);
    expect(posteriores.every((cuota) => cuota.credito_aplicado === 0 && cuota.monto_esperado === 20
      && cuota.estatus !== 'Pagado' && cuota.estatus !== 'En revision')).toBe(true);
    expect((await models.Alumno.findById(alumno._id)).saldo_a_favor_mensualidades).toBe(0);
  });

  test('generacion con saldo provisional revierte consumo si falla la creacion y no duplica en concurrencia', async () => {
    const { alumno } = await prepararExcedenteProvisional();
    const crear = jest.spyOn(models.Mensualidad, 'create').mockRejectedValueOnce(new Error('QA fallo al crear cuota'));
    try { await expect(generarNoviembre(alumno)).rejects.toThrow('QA fallo al crear cuota'); }
    finally { crear.mockRestore(); }
    expect((await models.Alumno.findById(alumno._id)).saldo_a_favor_mensualidades).toBe(36);
    expect(await models.Mensualidad.countDocuments({ id_alumno: alumno._id, mes: 11 })).toBe(0);
    const otro = await models.Alumno.findById(alumno._id);
    await Promise.all([generarNoviembre(alumno), generarNoviembre(otro)]);
    expect(await models.Mensualidad.countDocuments({ id_alumno: alumno._id, mes: 11 })).toBe(1);
    expect((await models.Alumno.findById(alumno._id)).saldo_a_favor_mensualidades).toBe(16);
  });

  test.each(['confirmar', 'rechazar'])('pago agrupado con saldo provisional consumido permite %s sin perder trazabilidad', async (accion) => {
    const { alumno, origen, pago } = await prepararExcedenteProvisional();
    const noviembre = await generarNoviembre(alumno);
    const otroPago = await models.PagoDetalle.findOne({ id_mensualidad: { $nin: octubreIds } });
    const grupo = await models.PagoAgrupado.create({ codigo: 'QA-PROVISIONAL', monto_total: 80.03,
      monto_total_bs: 8003, tasa_aplicada: 100, cantidad_atletas: 2, fecha_pago: new Date(),
      metodo_pago: 'Pago movil', referencia: '262626' });
    pago.id_pago_agrupado = grupo._id;
    await pago.save();
    otroPago.id_pago_agrupado = grupo._id;
    await otroPago.save();
    const res = respuesta();
    if (accion === 'confirmar') {
      await conciliacion.confirmarMatchTotal({ tenantId: 'qa-credit', user: { id: String(usuarioId), rol: 'admin' },
        confirmacionManualAgrupada: true, body: { tipo_conciliacion: 'mensualidades', pago_ids: [String(grupo._id)] } }, res);
    } else {
      await conciliacion.rechazarPagoAgrupado({ tenantId: 'qa-credit', user: { id: String(usuarioId), rol: 'admin' },
        params: { id: String(grupo._id) }, body: { motivo: 'QA sin transferencia' } }, res);
    }
    expect(res.json.mock.calls[0][0]).not.toHaveProperty('error');
    expect(res.status).not.toHaveBeenCalled();
    expect(await models.Mensualidad.findById(noviembre._id)).toMatchObject(accion === 'confirmar'
      ? { estatus: 'Pagado', credito_aplicado: 20, credito_en_revision: 0 }
      : { credito_aplicado: 0, credito_en_revision: 0, monto_esperado: 20 });
    expect((await models.Mensualidad.findById(origen._id)).estatus).not.toBe('En revision');
  });

  test.each([
    [true, 99.99], [true, 100], [true, 100.01],
    [false, 99.99], [false, 100], [false, 100.01]
  ])('registro y confirmacion reales respetan Bs 100 por transferencia (sin credito=%s, faltante=%s Bs)', async (sinCredito, faltanteBs) => {
    if (sinCredito) await prepararSinCredito();
    const anteriores = await models.Mensualidad.find({ _id: { $in: octubreIds } }).sort({ _id: 1 }).lean();
    const alumnosAnteriores = await models.Alumno.find({ _id: { $in: alumnoIds } }).sort({ _id: 1 }).lean();
    const monto = sinCredito ? 37 : 34.95;
    const montoBs = Number((monto * faltanteBs).toFixed(2));
    const registro = await registrar(true, sinCredito, { monto_total: monto, monto_total_bs: montoBs });
    if (faltanteBs > 100) {
      expect(registro.status).toHaveBeenCalledWith(400);
      expect(await models.PagoAgrupado.countDocuments()).toBe(0);
      expect(await models.PagoDetalle.countDocuments({ id_mensualidad: { $in: octubreIds } })).toBe(0);
      expect(await models.Mensualidad.find({ _id: { $in: octubreIds } }).sort({ _id: 1 }).lean()).toEqual(anteriores);
      expect(await models.Alumno.find({ _id: { $in: alumnoIds } }).sort({ _id: 1 }).lean()).toEqual(alumnosAnteriores);
      return;
    }
    expect(registro.status).toHaveBeenCalledWith(201);
    const grupo = await models.PagoAgrupado.findOne().lean();
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await confirmarConciliacion(grupo, res, true);
    expect(res.status).not.toHaveBeenCalled();
    expect((await models.PagoAgrupado.findById(grupo._id)).estado).toBe('Conciliado');
    const cuotas = await models.Mensualidad.find({ _id: { $in: octubreIds } }).lean();
    expect(cuotas.every((cuota) => cuota.estatus === 'Pagado' && cuota.saldo_a_favor_generado === 0)).toBe(true);
    expect(Number(cuotas.reduce((total, cuota) => total + cuota.credito_aplicado, 0).toFixed(2))).toBe(sinCredito ? 0 : 2.05);
    const pagos = await models.PagoDetalle.find({ id_pago_agrupado: grupo._id }).lean();
    expect(Number(pagos.reduce((total, pago) => total + pago.monto_pagado, 0).toFixed(2))).toBe(monto);
    expect(Number(pagos.reduce((total, pago) => total + pago.monto_pagado_bs, 0).toFixed(2))).toBe(montoBs);
    const alumnos = await models.Alumno.find({ _id: { $in: alumnoIds } }).lean();
    expect(alumnos.every((alumno) => alumno.saldo_a_favor_mensualidades === 0)).toBe(true);
  });

  test('grupo sin credito ni excedente registra cabecera, dos asignaciones y ambas mensualidades', async () => {
    await prepararSinCredito();
    expect((await registrar(true, true)).status).toHaveBeenCalledWith(201);
    const grupo = await models.PagoAgrupado.findOne().lean();
    expect(grupo).toMatchObject({ monto_total: 38, monto_total_bs: 38000, cantidad_atletas: 2, estado: 'En revision' });
    const pagos = await models.PagoDetalle.find({ id_pago_agrupado: grupo._id }).lean();
    expect(pagos).toHaveLength(2);
    expect(pagos.reduce((total, pago) => total + pago.monto_pagado, 0)).toBe(38);
    const cuotas = await models.Mensualidad.find({ _id: { $in: octubreIds } }).lean();
    expect(cuotas.every((cuota) => cuota.estatus === 'En revision' && cuota.credito_aplicado === 0)).toBe(true);
  });

  test.each(['segunda asignacion', 'segunda mensualidad'])('registro sin credito revierte todo ante fallo en %s', async (caso) => {
    await prepararSinCredito();
    let spy;
    if (caso === 'segunda asignacion') {
      const original = models.PagoDetalle.create;
      let llamadas = 0;
      spy = jest.spyOn(models.PagoDetalle, 'create').mockImplementation(function (...args) {
        llamadas += 1;
        if (llamadas === 2) return Promise.reject(new Error('QA fallo segunda asignacion'));
        return original.apply(this, args);
      });
    } else {
      const original = models.Mensualidad.prototype.save;
      spy = jest.spyOn(models.Mensualidad.prototype, 'save').mockImplementation(function (...args) {
        if (String(this._id) === String(octubreIds[1])) return Promise.reject(new Error('QA fallo segunda mensualidad'));
        return original.apply(this, args);
      });
    }
    try { expect((await registrar(true, true)).status).toHaveBeenCalledWith(500); } finally { spy.mockRestore(); }
    expect(await models.PagoAgrupado.countDocuments()).toBe(0);
    expect(await models.PagoDetalle.countDocuments({ id_mensualidad: { $in: octubreIds } })).toBe(0);
    const cuotas = await models.Mensualidad.find({ _id: { $in: octubreIds } }).lean();
    expect(cuotas.every((cuota) => cuota.estatus === 'Insolvente' && cuota.credito_aplicado === 0)).toBe(true);
    const alumnos = await models.Alumno.find({ _id: { $in: alumnoIds } }).lean();
    expect(alumnos.every((alumno) => alumno.saldo_a_favor_mensualidades === 0)).toBe(true);
  });

  test('solicitudes agrupadas concurrentes sin credito solo registran una transferencia', async () => {
    await prepararSinCredito();
    const resultados = await Promise.all([registrar(true, true), registrar(true, true)]);
    expect(resultados.filter((res) => res.status.mock.calls.some(([status]) => status === 201))).toHaveLength(1);
    expect(resultados.filter((res) => res.status.mock.calls.some(([status]) => [400, 409].includes(status)))).toHaveLength(1);
    expect(await models.PagoAgrupado.countDocuments()).toBe(1);
    expect(await models.PagoDetalle.countDocuments({ id_mensualidad: { $in: octubreIds } })).toBe(2);
  });

  test.each([false, true])('confirmacion real guarda todo el grupo o revierte si falla una mensualidad (fallo=%s)', async (fallo) => {
    expect((await registrar()).status).toHaveBeenCalledWith(201);
    const grupo = await models.PagoAgrupado.findOne().lean();
    const anteriores = await models.Mensualidad.find({ _id: { $in: octubreIds } }).sort({ _id: 1 }).lean();
    const original = models.Mensualidad.prototype.save;
    const spy = jest.spyOn(models.Mensualidad.prototype, 'save').mockImplementation(function (...args) {
      if (fallo && String(this._id) === String(octubreIds[1])) return Promise.reject(new Error('QA fallo al confirmar segunda mensualidad'));
      return original.apply(this, args);
    });
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    try {
      await confirmarConciliacion(grupo, res, true);
    } finally { spy.mockRestore(); }
    const vigente = await models.PagoAgrupado.findById(grupo._id).lean();
    const cuotas = await models.Mensualidad.find({ _id: { $in: octubreIds } }).sort({ _id: 1 }).lean();
    if (fallo) {
      expect(res.status).toHaveBeenCalledWith(500);
      expect(vigente).toEqual(grupo);
      expect(cuotas).toEqual(anteriores);
    } else {
      expect(res.status).not.toHaveBeenCalled();
      expect(vigente.estado).toBe('Conciliado');
      expect(cuotas.every((cuota) => cuota.estatus === 'Pagado')).toBe(true);
    }
    expect(await models.PagoDetalle.countDocuments({ id_pago_agrupado: grupo._id })).toBe(2);
  });

  test('grupo consume creditos, conserva efectivo y no duplica credito en reintento', async () => {
    const res = await registrar();
    expect(res.status).toHaveBeenCalledWith(201);
    const alumnos = await models.Alumno.find({ _id: { $in: alumnoIds } }).sort({ _id: 1 }).lean();
    expect(alumnos.map((alumno) => alumno.saldo_a_favor_mensualidades)).toEqual([0, 0]);
    const cuotas = await models.Mensualidad.find({ _id: { $in: octubreIds } }).sort({ _id: 1 }).lean();
    expect(cuotas.map((cuota) => cuota.credito_aplicado)).toEqual([1.03, 1.02]);
    expect(cuotas.map((cuota) => cuota.monto_esperado)).toEqual([17.97, 17.98]);
    expect((await models.PagoAgrupado.findOne().lean()).monto_total).toBe(35.95);
    const pagos = await models.PagoDetalle.find({ id_mensualidad: { $in: octubreIds } }).sort({ id_mensualidad: 1 }).lean();
    expect(pagos.map((pago) => pago.monto_pagado)).toEqual([17.97, 17.98]);
    expect((await registrar()).status).toHaveBeenCalledWith(400);
    expect(await models.PagoAgrupado.countDocuments()).toBe(1);
  });

  test('fallo real del guardado de la segunda cuota revierte grupo, efectivo y ambos saldos', async () => {
    const original = models.Mensualidad.prototype.save;
    const spy = jest.spyOn(models.Mensualidad.prototype, 'save').mockImplementation(function (...args) {
      if (String(this._id) === String(octubreIds[1])) return Promise.reject(new Error('QA fallo segunda cuota'));
      return original.apply(this, args);
    });
    try { expect((await registrar()).status).toHaveBeenCalledWith(500); } finally { spy.mockRestore(); }
    expect(await models.PagoAgrupado.countDocuments()).toBe(0);
    expect(await models.PagoDetalle.countDocuments({ id_mensualidad: { $in: octubreIds } })).toBe(0);
    const alumnos = await models.Alumno.find({ _id: { $in: alumnoIds } }).sort({ _id: 1 }).lean();
    expect(alumnos.map((alumno) => alumno.saldo_a_favor_mensualidades)).toEqual([1.03, 1.02]);
    const cuotas = await models.Mensualidad.find({ _id: { $in: octubreIds } }).lean();
    expect(cuotas.every((cuota) => cuota.credito_aplicado === 0 && cuota.monto_esperado === 19)).toBe(true);
  });

  test('solicitudes individuales concurrentes solo registran y consumen una vez', async () => {
    const resultados = await Promise.all([registrar(false), registrar(false)]);
    expect(resultados.filter((res) => !res.status.mock.calls.length)).toHaveLength(1);
    expect(resultados.some((res) => res.status.mock.calls.some(([status]) => status === 409))).toBe(true);
    expect(await models.PagoDetalle.countDocuments({ id_mensualidad: octubreIds[0] })).toBe(1);
    expect((await models.Alumno.findById(alumnoIds[0]).lean()).saldo_a_favor_mensualidades).toBe(0);
    expect((await models.Mensualidad.findById(octubreIds[0]).lean()).credito_aplicado).toBe(1.03);
  });

  test('solicitudes agrupadas concurrentes solo crean una transferencia y consumen el credito una vez', async () => {
    const resultados = await Promise.all([registrar(), registrar()]);
    expect(resultados.filter((res) => res.status.mock.calls.some(([status]) => status === 201))).toHaveLength(1);
    expect(await models.PagoAgrupado.countDocuments()).toBe(1);
    expect(await models.PagoDetalle.countDocuments({ id_mensualidad: { $in: octubreIds } })).toBe(2);
    const alumnos = await models.Alumno.find({ _id: { $in: alumnoIds } }).lean();
    expect(alumnos.every((alumno) => alumno.saldo_a_favor_mensualidades === 0)).toBe(true);
  });

  test('usuario directo no registra un grupo si no es el usuario del representante real', async () => {
    await models.Alumno.updateMany({ _id: { $in: alumnoIds } }, { $set: { usuario: usuarioId } });
    await models.Representante.updateOne({ usuario: usuarioId }, { $set: { usuario: new mongoose.Types.ObjectId() } });
    const res = await registrar();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(await models.PagoAgrupado.countDocuments()).toBe(0);
    expect(await models.PagoDetalle.countDocuments({ id_mensualidad: { $in: octubreIds } })).toBe(0);
    const alumnos = await models.Alumno.find({ _id: { $in: alumnoIds } }).sort({ _id: 1 }).lean();
    expect(alumnos.map((alumno) => alumno.saldo_a_favor_mensualidades)).toEqual([1.03, 1.02]);
    const cuotas = await models.Mensualidad.find({ _id: { $in: octubreIds } }).lean();
    expect(cuotas.every((cuota) => cuota.estatus === 'Insolvente' && cuota.credito_aplicado === 0)).toBe(true);
  });
});