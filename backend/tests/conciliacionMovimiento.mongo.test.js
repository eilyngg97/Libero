process.env.JWT_SECRET_CURRENT = 'qa-conciliacion-movimiento-secret';
jest.mock('../config/tenantBusinessConnection', () => ({ getTenantBusinessConnection: jest.fn() }));
jest.mock('../services/operacionService', () => ({ registrarOperacion: jest.fn().mockResolvedValue(undefined) }));

const mongoose = require('mongoose');
const XLSX = require('xlsx');
const { getTenantBusinessConnection } = require('../config/tenantBusinessConnection');
const { getTenantModel } = require('../services/tenantModelService');
const conciliacion = require('../controllers/conciliacionController');
const mensualidadesController = require('../controllers/mensualidadController');
const { identificarMovimiento, crearPrueba } = require('../services/conciliacionMovimiento');

const suite = process.env.RUN_MONGO_CREDIT_TESTS === '1' ? describe : describe.skip;

suite('movimientos conciliados en Mongo aislado', () => {
  let connection;
  let models;
  let alumno;
  const actor = { id: '110000000000000000000001', rol: 'admin' };
  const archivo = (filas = [['262626', 14032.23, '06/12/2026']]) => {
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([['Referencia', 'Monto', 'Fecha'], ...filas]), 'Estado');
    return { originalname: 'banco.xlsx', buffer: XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }) };
  };
  const archivoProvincial = (filas = [['06/12/2026', 'CR./REC 0105 V012345678', 14032.23, 200000]]) => {
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([['Fecha', 'Descripcion', 'Monto', 'Saldo'], ...filas]), 'Estado');
    return { originalname: 'provincial.xlsx', buffer: XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }) };
  };
  const respuesta = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });
  const previsualizar = async (tipo = 'mensualidades', file = archivo(), banco = '0102', usuario = actor) => {
    const res = respuesta();
    await conciliacion.previsualizarConciliacion({ tenantId: 'qa', user: usuario,
      query: { tipo_conciliacion: tipo, banco }, file }, res);
    return { status: res.status.mock.calls[0]?.[0] || 200, body: res.json.mock.calls[0][0] };
  };
  const confirmar = async (preview, tipo = 'mensualidades') => {
    const filas = preview.match_total;
    const res = respuesta();
    await conciliacion.confirmarMatchTotal({ tenantId: 'qa', user: actor, body: {
      tipo_conciliacion: tipo, pago_ids: filas.map((fila) => fila.sistema.pago_id),
      pruebas: filas.map((fila) => ({ pago_id: fila.sistema.pago_id, prueba: fila.prueba })),
      ...(tipo === 'campanias' ? { revisiones: filas.map((fila) => ({
        pago_id: fila.sistema.pago_id, revision: fila.sistema.revision_pago })) } : {})
    } }, res);
    return { status: res.status.mock.calls[0]?.[0] || 200, body: res.json.mock.calls[0][0] };
  };
  const confirmarManual = async (cuota, usuario = actor) => {
    const res = respuesta();
    await mensualidadesController.confirmarMensualidad({ tenantId: 'qa', user: usuario,
      params: { id: String(cuota._id) } }, res);
    return { status: res.status.mock.calls[0]?.[0] || 200, body: res.json.mock.calls[0][0] };
  };
  const mensualidad = async (mes = 10, atleta = alumno) => {
    const cuota = await models.Mensualidad.create({ id_alumno: atleta._id, mes, anio: 2026,
      monto_esperado: 20, fecha_vencimiento: new Date('2026-10-05'), estatus: 'En revision', pago_en_revision: true });
    const pago = await models.PagoDetalle.create({ id_mensualidad: cuota._id, monto_pagado: 15,
      monto_pagado_bs: 14032.23, fecha_pago: new Date('2026-12-06T12:00:00Z'), metodo_pago: 'Pago movil', referencia: '262626' });
    return { cuota, pago };
  };
  beforeAll(async () => {
    const nombre = `libero_qa_movimiento_${Date.now()}_${process.pid}`;
    connection = await mongoose.createConnection(`mongodb://127.0.0.1:27017/${nombre}?replicaSet=rs0`,
      { serverSelectionTimeoutMS: 5000 }).asPromise();
    models = Object.fromEntries(['Alumno', 'Mensualidad', 'PagoDetalle', 'PagoAgrupado', 'UniformePedido', 'MovimientoConciliado']
      .map((nombreModelo) => [nombreModelo, getTenantModel(connection, nombreModelo)]));
    await Promise.all(Object.values(models).map((model) => model.init()));
    getTenantBusinessConnection.mockResolvedValue(connection);
  });
  beforeEach(async () => {
    await Promise.all(Object.values(models).map((model) => model.deleteMany({})));
    await connection.collection('conciliacion_locks').deleteOne({ _id: 'confirmacion' });
    alumno = await models.Alumno.create({ nombres: 'QA', apellidos: 'Atleta', sede: new mongoose.Types.ObjectId(),
      fecha_inicio_cobro: new Date('2026-01-01') });
  });
  afterAll(async () => {
    if (connection) {
      try { await connection.dropDatabase(); } finally { await connection.close(); }
    }
  });

  test('bloquea pagos duplicados antes de confirmar y no guarda un movimiento', async () => {
    const otra = await models.Alumno.create({ nombres: 'Segunda', apellidos: 'Atleta', sede: alumno.sede,
      fecha_inicio_cobro: new Date('2026-01-01') });
    const primero = await mensualidad(10);
    const segundo = await mensualidad(11, otra);
    const preview = await previsualizar();
    expect(preview.status).toBe(200);
    expect(preview.body.match_total).toHaveLength(0);
    expect(preview.body.movimientos_bloqueados).toHaveLength(2);
    expect(preview.body.summary).toMatchObject({ movimientos_bloqueados: 2, sin_coincidencia_sistema: 0 });
    expect(preview.body.pago_ids_confirmables).toHaveLength(0);
    expect(preview.body.movimientos_bloqueados).toEqual(expect.arrayContaining([
      expect.objectContaining({ sistema: expect.objectContaining({ pago_id: String(primero.pago._id), alumno: 'QA Atleta' }),
        conflicto_con: [expect.objectContaining({ pago_id: String(segundo.pago._id), alumno: 'Segunda Atleta', referencia: '262626' })] }),
      expect.objectContaining({ sistema: expect.objectContaining({ pago_id: String(segundo.pago._id), alumno: 'Segunda Atleta' }),
        conflicto_con: [expect.objectContaining({ pago_id: String(primero.pago._id), alumno: 'QA Atleta', referencia: '262626' })] })
    ]));
    expect(preview.body.movimientos_bloqueados.every((fila) => !fila.prueba)).toBe(true);
    expect(await models.MovimientoConciliado.countDocuments()).toBe(0);
  });

  test('bloquea referencias duplicadas aunque los montos reportados sean diferentes', async () => {
    await mensualidad(10);
    const duplicado = await mensualidad(11);
    await models.PagoDetalle.updateOne({ _id: duplicado.pago._id }, { $set: { monto_pagado_bs: 10000 } });
    const preview = await previsualizar();
    expect(preview.body.match_total).toHaveLength(0);
    expect(preview.body.movimientos_bloqueados[0].motivo).toMatch(/Varios pagos/);
    expect(preview.body.movimientos_bloqueados).toHaveLength(2);
    expect(preview.body.sin_coincidencia_sistema).toHaveLength(0);
  });

  test('un pago confirmado manualmente bloquea el mismo movimiento en otro atleta', async () => {
    const otra = await models.Alumno.create({ nombres: 'Segunda', apellidos: 'Atleta', sede: alumno.sede,
      fecha_inicio_cobro: new Date('2026-01-01') });
    const primero = await mensualidad(10);
    const segundo = await mensualidad(11, otra);
    expect((await confirmarManual(primero.cuota)).status).toBe(200);
    expect((await models.Mensualidad.findById(primero.cuota._id)).estatus).toBe('Pagado');
    const preview = await previsualizar();
    expect(preview.status).toBe(200);
    expect(preview.body.match_total).toHaveLength(0);
    expect(preview.body.pago_ids_confirmables).toHaveLength(0);
    expect(preview.body.movimientos_bloqueados).toEqual([
      expect.objectContaining({ sistema: expect.objectContaining({ pago_id: String(segundo.pago._id) }),
        motivo: expect.stringMatching(/confirmado previamente/),
        conflicto_con: [expect.objectContaining({ pago_id: String(primero.pago._id), alumno: 'QA Atleta',
          contexto: 'Mensualidades (confirmado previamente)' })] })
    ]);
    expect(await models.MovimientoConciliado.countDocuments()).toBe(0);
  });

  test('bloquea un pago confirmado con la misma fecha reportada aunque el banco indique otra fecha', async () => {
    const primero = await mensualidad(10);
    const segundo = await mensualidad(11);
    expect((await confirmarManual(primero.cuota)).status).toBe(200);
    const preview = await previsualizar('mensualidades', archivo([['262626', 14032.23, '12/06/2026']]), '0134');
    expect(preview.body.match_total).toHaveLength(0);
    expect(preview.body.movimientos_bloqueados).toEqual([
      expect.objectContaining({ sistema: expect.objectContaining({ pago_id: String(segundo.pago._id) }),
        conflicto_con: [expect.objectContaining({ pago_id: String(primero.pago._id) })] })
    ]);
  });

  test('rechaza una vista anterior cuando el pago confirmado comparte la fecha reportada pero no la del banco', async () => {
    const primero = await mensualidad(10);
    const preview = await previsualizar('mensualidades', archivo([['262626', 14032.23, '12/06/2026']]), '0134');
    expect(preview.body.match_total).toHaveLength(1);
    const segundo = await mensualidad(11);
    expect((await confirmarManual(segundo.cuota)).status).toBe(200);
    expect((await confirmar(preview.body)).status).toBe(409);
    expect((await models.Mensualidad.findById(primero.cuota._id)).estatus).toBe('En revision');
    expect(await models.MovimientoConciliado.countDocuments()).toBe(0);
  });

  test('rechaza pruebas anteriores que no incluyen la fecha reportada', async () => {
    const primero = await mensualidad(10);
    const preview = await previsualizar();
    const fila = preview.body.match_total[0];
    const datos = require('jsonwebtoken').decode(fila.prueba);
    delete datos.fechaSistema;
    delete datos.iat;
    delete datos.exp;
    fila.prueba = crearPrueba(datos);
    expect((await confirmar(preview.body)).status).toBe(409);
    expect((await models.Mensualidad.findById(primero.cuota._id)).estatus).toBe('En revision');
    expect(await models.MovimientoConciliado.countDocuments()).toBe(0);
  });

  test('impide confirmar manualmente dos pagos con la misma referencia y fecha', async () => {
    const primero = await mensualidad(10);
    const otra = await models.Alumno.create({ nombres: 'Segunda', apellidos: 'Atleta', sede: alumno.sede,
      fecha_inicio_cobro: new Date('2026-01-01') });
    const segundo = await mensualidad(11, otra);
    expect((await confirmarManual(primero.cuota)).status).toBe(200);
    expect(await confirmarManual(segundo.cuota)).toMatchObject({ status: 409,
      body: { error: expect.stringMatching(/otro pago ya confirmado/),
        conflictos: [expect.objectContaining({ pago_id: String(primero.pago._id), alumno: 'QA Atleta',
          contexto: 'Mensualidades (confirmado previamente)' })] } });
    expect((await models.Mensualidad.findById(segundo.cuota._id)).estatus).toBe('En revision');
  });

  test('el detalle de confirmacion manual respeta el permiso para ver pagos de uniformes', async () => {
    const actual = await mensualidad(10);
    const otra = await models.Alumno.create({ nombres: 'Privada', apellidos: 'Atleta', sede: alumno.sede,
      fecha_inicio_cobro: new Date('2026-01-01') });
    await models.UniformePedido.create({ alumno: otra._id, prenda: 'Franela privada', talla: 'M', precio: 20,
      estado: 'verificado', pagos_historial: [{ monto_pagado: 15, metodo_pago: 'Pago movil', referencia: '262626',
        fecha_pago: new Date('2026-12-06T12:00:00Z') }] });
    const sinPermiso = await confirmarManual(actual.cuota, { ...actor, rol: 'asistente', permisos: ['mensualidades.manage'] });
    expect(sinPermiso).toMatchObject({ status: 409, body: { conflictos: [{ restringido: true }] } });
    expect(JSON.stringify(sinPermiso.body)).not.toContain('Privada');
    const conPermiso = await confirmarManual(actual.cuota, { ...actor, rol: 'asistente',
      permisos: ['mensualidades.manage', 'solicitudes_uniformes.view'] });
    expect(conPermiso.body.conflictos).toEqual([
      expect.objectContaining({ alumno: 'Privada Atleta', contexto: 'Uniformes: Franela privada (confirmado previamente)' })
    ]);
  });

  test('rechaza una vista previa anterior a una confirmacion manual duplicada', async () => {
    const primero = await mensualidad(10);
    const preview = await previsualizar();
    expect(preview.body.match_total).toHaveLength(1);
    const segundo = await mensualidad(11);
    expect((await confirmarManual(segundo.cuota)).status).toBe(200);
    expect((await confirmar(preview.body)).status).toBe(409);
    expect((await models.Mensualidad.findById(primero.cuota._id)).estatus).toBe('En revision');
    expect(await models.MovimientoConciliado.countDocuments()).toBe(0);
  });

  test('una confirmacion manual y una bancaria simultaneas no aprueban dos pagos', async () => {
    const primero = await mensualidad(10);
    const preview = await previsualizar();
    const segundo = await mensualidad(11);
    const resultados = await Promise.all([confirmarManual(segundo.cuota), confirmar(preview.body)]);
    expect(resultados.map((resultado) => resultado.status).sort()).toEqual([200, 409]);
    expect(await models.Mensualidad.countDocuments({ _id: { $in: [primero.cuota._id, segundo.cuota._id] },
      estatus: { $in: ['Pagado', 'Abono'] } })).toBe(1);
  });

  test('una referencia historica en fecha distinta no bloquea un nuevo movimiento', async () => {
    const anterior = await mensualidad(10);
    await models.PagoDetalle.updateOne({ _id: anterior.pago._id }, { $set: { fecha_pago: new Date('2026-11-01T12:00:00Z') } });
    expect((await confirmarManual(anterior.cuota)).status).toBe(200);
    await mensualidad(11);
    expect((await previsualizar()).body.match_total).toHaveLength(1);
  });

  test('Provincial detecta un pago confirmado manualmente por cedula aunque cambie la referencia', async () => {
    const primero = await mensualidad(10);
    await models.PagoDetalle.updateOne({ _id: primero.pago._id }, { $set: { cedula_titular: '12345678' } });
    expect((await confirmarManual(primero.cuota)).status).toBe(200);
    const segundo = await mensualidad(11);
    await models.PagoDetalle.updateOne({ _id: segundo.pago._id },
      { $set: { referencia: '333333', cedula_titular: '12345678' } });
    const preview = await previsualizar('mensualidades', archivoProvincial(), '0108');
    expect(preview.body.match_total).toHaveLength(0);
    expect(preview.body.movimientos_bloqueados[0].conflicto_con).toEqual([
      expect.objectContaining({ pago_id: String(primero.pago._id), contexto: 'Mensualidades (confirmado previamente)' })
    ]);
  });

  test('detecta un pago historico de uniforme y respeta sus permisos', async () => {
    await mensualidad();
    const otra = await models.Alumno.create({ nombres: 'Privada', apellidos: 'Atleta', sede: alumno.sede,
      fecha_inicio_cobro: new Date('2026-01-01') });
    await models.UniformePedido.create({ alumno: otra._id, prenda: 'Franela privada', talla: 'M', precio: 20,
      estado: 'verificado', pagos_historial: [{ monto_pagado: 15, monto_pagado_bs: 14032.23, referencia: '262626',
        fecha_pago: new Date('2026-12-06T12:00:00Z') }] });
    const admin = await previsualizar();
    expect(admin.body.movimientos_bloqueados[0].conflicto_con).toEqual([
      expect.objectContaining({ alumno: 'Privada Atleta', contexto: 'Uniformes: Franela privada (confirmado previamente)' })
    ]);
    const usuario = { id: actor.id, rol: 'asistente', permisos: ['conciliacion.manage'] };
    const restringido = await previsualizar('mensualidades', archivo(), '0102', usuario);
    expect(restringido.body.movimientos_bloqueados[0].conflicto_con).toEqual([
      { restringido: true, alumno: 'Pago de otro concepto (sin acceso a sus detalles)' }
    ]);
    expect(JSON.stringify(restringido.body)).not.toContain('Privada');
  });

  test('un pago historico no bancario no bloquea la misma referencia bancaria', async () => {
    await mensualidad();
    await models.UniformePedido.create({ alumno: alumno._id, prenda: 'Franela', talla: 'M', precio: 20,
      estado: 'verificado', pagos_historial: [{ monto_pagado: 15, metodo_pago: 'Zelle', referencia: '262626',
        fecha_pago: new Date('2026-12-06T12:00:00Z') }] });
    expect((await previsualizar()).body.match_total).toHaveLength(1);
  });

  test('consulta el historial de uniformes cuando las fechas bancaria y reportada estan separadas', async () => {
    await mensualidad();
    await models.UniformePedido.create({ alumno: alumno._id, prenda: 'Franela', talla: 'M', precio: 20,
      estado: 'verificado', pagos_historial: [{ monto_pagado: 15, metodo_pago: 'Pago movil', referencia: '262626',
        fecha_pago: new Date('2026-12-06T12:00:00Z') }] });
    const preview = await previsualizar('mensualidades', archivo([['262626', 14032.23, '12/06/2026']]), '0134');
    expect(preview.body.match_total).toHaveLength(0);
    expect(preview.body.movimientos_bloqueados[0].conflicto_con).toEqual([
      expect.objectContaining({ contexto: 'Uniformes: Franela (confirmado previamente)' })
    ]);
  });

  test('muestra cada uno de tres reportes en conflicto una sola vez', async () => {
    const pagos = await Promise.all([mensualidad(10), mensualidad(11), mensualidad(12)]);
    const preview = await previsualizar('mensualidades', archivo([
      ['262626', 14032.23, '06/12/2026'], ['262626', 14032.23, '06/12/2026']
    ]));
    expect(preview.body.movimientos_bloqueados).toHaveLength(3);
    expect(new Set(preview.body.movimientos_bloqueados.map((fila) => fila.sistema.pago_id)))
      .toEqual(new Set(pagos.map(({ pago }) => String(pago._id))));
    expect(preview.body.movimientos_bloqueados.every((fila) => fila.conflicto_con.length === 2)).toBe(true);
    expect(preview.body.match_total).toHaveLength(0);
    expect(preview.body.match_parcial).toHaveLength(0);
    expect(preview.body.sin_coincidencia_sistema).toHaveLength(0);
    expect(preview.body.pago_ids_confirmables).toHaveLength(0);
  });

  test('impide reutilizar el movimiento en otro atleta, banco o importacion', async () => {
    await mensualidad(10);
    const primera = await previsualizar();
    expect(primera.body.match_total).toHaveLength(1);
    expect((await confirmar(primera.body)).body.registros_actualizados).toBe(1);
    expect((await confirmar(primera.body)).body.registros_actualizados).toBe(0);
    await mensualidad(11);
    const repetida = await previsualizar('mensualidades', archivo(), '0134');
    expect(repetida.body.match_total).toHaveLength(0);
    expect(repetida.body.movimientos_bloqueados[0].motivo).toMatch(/ya fue conciliado/);
    expect(await models.MovimientoConciliado.countDocuments()).toBe(1);
  });

  test('bloquea referencias reportadas simultaneamente en conceptos distintos', async () => {
    await mensualidad();
    const pedido = await models.UniformePedido.create({ alumno: alumno._id, prenda: 'Franela', talla: 'M', precio: 20,
      estado: 'pago_en_revision', monto_ultimo_pago: 15, monto_ultimo_pago_bs: 14032.23,
      referencia: '262626', fecha_pago: new Date('2026-12-06T12:00:00Z') });
    const mensual = await previsualizar();
    const uniforme = await previsualizar('uniformes');
    expect(mensual.body.match_total).toHaveLength(0);
    expect(uniforme.body.match_total).toHaveLength(0);
    expect(mensual.body.movimientos_bloqueados[0].motivo).toMatch(/Varios pagos/);
    expect(uniforme.body.movimientos_bloqueados[0].motivo).toMatch(/Varios pagos/);
    expect(mensual.body.movimientos_bloqueados[0].conflicto_con).toEqual([
      expect.objectContaining({ pago_id: String(pedido._id), alumno: 'QA Atleta', contexto: 'Uniformes: Franela' })
    ]);
    expect(uniforme.body.movimientos_bloqueados[0].conflicto_con).toEqual([
      expect.objectContaining({ alumno: 'QA Atleta', contexto: 'Mensualidades' })
    ]);
    expect(await models.MovimientoConciliado.countDocuments()).toBe(0);
  });

  test('no revela detalles de otros conceptos sin permiso', async () => {
    await mensualidad();
    const otra = await models.Alumno.create({ nombres: 'Privada', apellidos: 'Atleta', sede: alumno.sede,
      fecha_inicio_cobro: new Date('2026-01-01') });
    const pedido = await models.UniformePedido.create({ alumno: otra._id, prenda: 'Privada', talla: 'M', precio: 20,
      estado: 'pago_en_revision', monto_ultimo_pago: 15, monto_ultimo_pago_bs: 14032.23,
      referencia: '262626', fecha_pago: new Date('2026-12-06T12:00:00Z') });
    const usuario = { id: actor.id, rol: 'asistente', permisos: ['conciliacion.manage'] };
    const preview = await previsualizar('mensualidades', archivo(), '0102', usuario);
    expect(preview.body.movimientos_bloqueados[0].conflicto_con).toEqual([
      { restringido: true, alumno: 'Pago de otro concepto (sin acceso a sus detalles)' }
    ]);
    expect(JSON.stringify(preview.body)).not.toContain('Privada');
    expect(JSON.stringify(preview.body)).not.toContain(String(pedido._id));
    expect(preview.body.pago_ids_confirmables).toHaveLength(0);
  });

  test('confirmaciones simultaneas no consumen el movimiento mas de una vez', async () => {
    await mensualidad();
    const preview = await previsualizar();
    const resultados = await Promise.all([confirmar(preview.body), confirmar(preview.body)]);
    expect(resultados.some((resultado) => resultado.status === 200)).toBe(true);
    expect(await models.MovimientoConciliado.countDocuments()).toBe(1);
    expect(resultados.reduce((total, resultado) => total + (resultado.body.registros_actualizados || 0), 0)).toBe(1);
  });

  test('no confirma sin prueba ni cuando el pago cambio tras la previsualizacion', async () => {
    const { pago } = await mensualidad();
    const preview = await previsualizar();
    const res = respuesta();
    await conciliacion.confirmarMatchTotal({ tenantId: 'qa', user: actor,
      body: { tipo_conciliacion: 'mensualidades', pago_ids: [String(pago._id)] } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    await models.PagoDetalle.updateOne({ _id: pago._id }, { $set: { referencia: '999999' } });
    expect((await confirmar(preview.body)).status).toBe(409);
    expect(await models.MovimientoConciliado.countDocuments()).toBe(0);
  });

  test('rechaza una prueba alterada', async () => {
    await mensualidad();
    const preview = await previsualizar();
    preview.body.match_total[0].prueba += 'alterada';
    expect((await confirmar(preview.body)).status).toBe(409);
    expect(await models.MovimientoConciliado.countDocuments()).toBe(0);
  });

  test('rechaza pruebas vencidas o usadas por otro administrador', async () => {
    await mensualidad();
    const preview = await previsualizar();
    const fila = preview.body.match_total[0];
    const jwt = require('jsonwebtoken');
    const datos = jwt.verify(fila.prueba, process.env.JWT_SECRET_CURRENT);
    delete datos.iat;
    delete datos.exp;
    const vencida = jwt.sign(datos, process.env.JWT_SECRET_CURRENT, { expiresIn: -1 });
    const res = respuesta();
    await conciliacion.confirmarMatchTotal({ tenantId: 'qa', user: { ...actor, id: '110000000000000000000002' },
      body: { tipo_conciliacion: 'mensualidades', pago_ids: [fila.sistema.pago_id],
        pruebas: [{ pago_id: fila.sistema.pago_id, prueba: fila.prueba }] } }, res);
    expect(res.status).toHaveBeenCalledWith(409);
    fila.prueba = vencida;
    expect((await confirmar(preview.body)).status).toBe(409);
    expect(await models.MovimientoConciliado.countDocuments()).toBe(0);
  });

  test('bloquea filas bancarias sin identidad suficiente o indistinguibles', async () => {
    await mensualidad();
    const sinFecha = await previsualizar('mensualidades', archivo([['262626', 14032.23, '']]));
    expect(sinFecha.body.movimientos_bloqueados[0].motivo).toMatch(/fecha/);
    const repetido = await previsualizar('mensualidades', archivo([
      ['262626', 14032.23, '06/12/2026'], ['262626', 14032.23, '06/12/2026']
    ]));
    expect(repetido.body.match_total).toHaveLength(0);
    expect(repetido.body.movimientos_bloqueados[0].motivo).toMatch(/indistinguibles/);
  });

  test('un pago agrupado consume un solo movimiento para dos atletas', async () => {
    const otro = await models.Alumno.create({ nombres: 'QA', apellidos: 'Hermana', sede: alumno.sede,
      fecha_inicio_cobro: new Date('2026-01-01') });
    const cuotas = await models.Mensualidad.create([alumno, otro].map((atleta) => ({
      id_alumno: atleta._id, mes: 10, anio: 2026, monto_esperado: 20,
      fecha_vencimiento: new Date('2026-10-05'), estatus: 'En revision', pago_en_revision: true
    })));
    const grupo = await models.PagoAgrupado.create({ codigo: 'QA-GRUPO', monto_total: 15, monto_total_bs: 14032.23,
      tasa_aplicada: 935.48, fecha_pago: new Date('2026-12-06T12:00:00Z'), metodo_pago: 'Pago movil',
      referencia: '262626', cantidad_atletas: 2, estado: 'En revision' });
    await models.PagoDetalle.create(cuotas.map((cuota) => ({ id_mensualidad: cuota._id, id_pago_agrupado: grupo._id,
      monto_pagado: 7.5, monto_pagado_bs: 7016.12, fecha_pago: grupo.fecha_pago, metodo_pago: 'Pago movil', referencia: '262626' })));
    const preview = await previsualizar();
    expect(preview.body.match_total).toHaveLength(1);
    expect(preview.body.match_total[0].sistema.pago_agrupado_id).toBe(String(grupo._id));
    const confirmado = await confirmar(preview.body);
    expect(confirmado).toMatchObject({ status: 200, body: { registros_actualizados: 2 } });
    expect(await models.MovimientoConciliado.countDocuments()).toBe(1);
    expect((await models.PagoAgrupado.findById(grupo._id)).estado).toBe('Conciliado');
    expect(await models.Mensualidad.countDocuments({ _id: { $in: cuotas.map((item) => item._id) }, estatus: 'Abono' })).toBe(2);
  });

  test('muestra a todos los atletas de un pago agrupado en conflicto con otro concepto', async () => {
    const otro = await models.Alumno.create({ nombres: 'Segunda', apellidos: 'Atleta', sede: alumno.sede,
      fecha_inicio_cobro: new Date('2026-01-01') });
    const cuotas = await models.Mensualidad.create([alumno, otro].map((atleta) => ({
      id_alumno: atleta._id, mes: 10, anio: 2026, monto_esperado: 20,
      fecha_vencimiento: new Date('2026-10-05'), estatus: 'En revision', pago_en_revision: true
    })));
    const grupo = await models.PagoAgrupado.create({ codigo: 'QA-GRUPO', monto_total: 15, monto_total_bs: 14032.23,
      tasa_aplicada: 935.48, fecha_pago: new Date('2026-12-06T12:00:00Z'), metodo_pago: 'Pago movil',
      referencia: '262626', cantidad_atletas: 2, estado: 'En revision' });
    await models.PagoDetalle.create(cuotas.map((cuota) => ({ id_mensualidad: cuota._id, id_pago_agrupado: grupo._id,
      monto_pagado: 7.5, monto_pagado_bs: 7016.12, fecha_pago: grupo.fecha_pago, metodo_pago: 'Pago movil', referencia: '262626' })));
    await models.UniformePedido.create({ alumno: alumno._id, prenda: 'Franela', talla: 'M', precio: 20,
      estado: 'pago_en_revision', monto_ultimo_pago: 15, monto_ultimo_pago_bs: 14032.23,
      referencia: '262626', fecha_pago: new Date('2026-12-06T12:00:00Z') });
    const preview = await previsualizar('uniformes');
    expect(preview.body.movimientos_bloqueados[0].conflicto_con).toEqual([
      expect.objectContaining({ pago_id: String(grupo._id), contexto: 'Mensualidades: pago agrupado',
        alumno: expect.stringMatching(/QA Atleta.*Segunda Atleta|Segunda Atleta.*QA Atleta/) })
    ]);
    expect(preview.body.pago_ids_confirmables).toHaveLength(0);
  });

  test('un pago agrupado confirmado manualmente sigue bloqueando reportes duplicados', async () => {
    const otro = await models.Alumno.create({ nombres: 'Segunda', apellidos: 'Atleta', sede: alumno.sede,
      fecha_inicio_cobro: new Date('2026-01-01') });
    const cuotas = await models.Mensualidad.create([alumno, otro].map((atleta) => ({
      id_alumno: atleta._id, mes: 10, anio: 2026, monto_esperado: 20,
      fecha_vencimiento: new Date('2026-10-05'), estatus: 'En revision', pago_en_revision: true
    })));
    const grupo = await models.PagoAgrupado.create({ codigo: 'QA-MANUAL', monto_total: 15, monto_total_bs: 14032.23,
      tasa_aplicada: 935.48, fecha_pago: new Date('2026-12-06T12:00:00Z'), metodo_pago: 'Pago movil',
      referencia: '262626', cantidad_atletas: 2, estado: 'En revision' });
    await models.PagoDetalle.create(cuotas.map((cuota) => ({ id_mensualidad: cuota._id, id_pago_agrupado: grupo._id,
      monto_pagado: 7.5, monto_pagado_bs: 7016.12, fecha_pago: grupo.fecha_pago, metodo_pago: 'Pago movil', referencia: '262626' })));
    const res = respuesta();
    await conciliacion.confirmarMatchTotal({ tenantId: 'qa', user: actor, confirmacionManualAgrupada: true,
      body: { tipo_conciliacion: 'mensualidades', pago_ids: [String(grupo._id)] } }, res);
    expect(res.status.mock.calls[0]?.[0] || 200).toBe(200);
    await mensualidad(11);
    const otroPago = await models.Mensualidad.findOne({ id_alumno: alumno._id, mes: 11 });
    expect((await confirmarManual(otroPago)).body.conflictos).toEqual([
      expect.objectContaining({ pago_id: String(grupo._id), contexto: 'Mensualidades: pago agrupado (confirmado previamente)',
        alumno: expect.stringMatching(/QA Atleta.*Segunda Atleta|Segunda Atleta.*QA Atleta/) })
    ]);
    const preview = await previsualizar();
    expect(preview.body.match_total).toHaveLength(0);
    expect(preview.body.movimientos_bloqueados[0].conflicto_con).toEqual([
      expect.objectContaining({ pago_id: String(grupo._id), contexto: 'Mensualidades: pago agrupado (confirmado previamente)',
        alumno: expect.stringMatching(/QA Atleta.*Segunda Atleta|Segunda Atleta.*QA Atleta/) })
    ]);
  });

  test('al confirmar un grupo manualmente indica el pago confirmado que causa el conflicto', async () => {
    const confirmado = await mensualidad(10);
    expect((await confirmarManual(confirmado.cuota)).status).toBe(200);
    const grupo = await models.PagoAgrupado.create({ codigo: 'QA-CONFLICTO', monto_total: 15, monto_total_bs: 14032.23,
      tasa_aplicada: 935.48, fecha_pago: new Date('2026-12-06T12:00:00Z'), metodo_pago: 'Pago movil',
      referencia: '262626', cantidad_atletas: 2, estado: 'En revision' });
    const respuestaGrupo = respuesta();
    await conciliacion.confirmarMatchTotal({ tenantId: 'qa', user: actor, confirmacionManualAgrupada: true,
      body: { tipo_conciliacion: 'mensualidades', pago_ids: [String(grupo._id)] } }, respuestaGrupo);
    expect(respuestaGrupo.status).toHaveBeenCalledWith(409);
    expect(respuestaGrupo.json).toHaveBeenCalledWith(expect.objectContaining({
      conflictos: [expect.objectContaining({ pago_id: String(confirmado.pago._id), alumno: 'QA Atleta' })]
    }));
    expect((await models.PagoAgrupado.findById(grupo._id)).estado).toBe('En revision');
  });

  test('Provincial concilia una coincidencia unica y no reutiliza la fila con otra referencia', async () => {
    const primero = await mensualidad(10);
    await models.PagoDetalle.updateOne({ _id: primero.pago._id }, { $set: { cedula_titular: '12345678' } });
    const preview = await previsualizar('mensualidades', archivoProvincial(), '0108');
    expect(preview.body.match_total).toHaveLength(1);
    expect(preview.body.match_total[0].match_por).toBe('cedula');
    expect((await confirmar(preview.body)).status).toBe(200);
    const segundo = await mensualidad(11);
    await models.PagoDetalle.updateOne({ _id: segundo.pago._id },
      { $set: { cedula_titular: '12345678', referencia: '333333' } });
    const repetida = await previsualizar('mensualidades', archivoProvincial([
      ['06/12/2026', 'CR./REC 0105 V012345678', 14032.23, 100000]
    ]), '0108');
    expect(repetida.body.match_total).toHaveLength(0);
    expect(repetida.body.movimientos_bloqueados[0].motivo).toMatch(/ya fue conciliado/);
    expect(await models.MovimientoConciliado.countDocuments()).toBe(1);
  });

  test('Provincial tambien identifica al pagador por telefono', async () => {
    const { pago } = await mensualidad();
    await models.PagoDetalle.updateOne({ _id: pago._id }, { $set: { telefono_pago: '4123456789' } });
    const preview = await previsualizar('mensualidades', archivoProvincial([
      ['06/12/2026', 'DR OB 04123456789 102BAN', 14032.23, 200000]
    ]), '0108');
    expect(preview.body.match_total).toHaveLength(1);
    expect(preview.body.match_total[0].match_por).toBe('telefono');
    expect((await confirmar(preview.body)).status).toBe(200);
  });

  test('Provincial bloquea movimientos identicos aunque el saldo sea diferente', async () => {
    const { pago } = await mensualidad();
    await models.PagoDetalle.updateOne({ _id: pago._id }, { $set: { cedula_titular: '12345678' } });
    const preview = await previsualizar('mensualidades', archivoProvincial([
      ['06/12/2026', 'CR./REC 0105 V012345678', 14032.23, 200000],
      ['06/12/2026', 'CR./REC 0105 V012345678', 14032.23, 185967.77]
    ]), '0108');
    expect(preview.body.match_total).toHaveLength(0);
    expect(preview.body.movimientos_bloqueados[0].motivo).toMatch(/indistinguibles/);
  });

  test('Provincial bloquea dos reportes del mismo pagador aunque tengan referencias diferentes', async () => {
    const primero = await mensualidad(10);
    const segundo = await mensualidad(11);
    await models.PagoDetalle.updateMany({ _id: { $in: [primero.pago._id, segundo.pago._id] } },
      { $set: { cedula_titular: '12345678' } });
    await models.PagoDetalle.updateOne({ _id: segundo.pago._id }, { $set: { referencia: '333333' } });
    const preview = await previsualizar('mensualidades', archivoProvincial(), '0108');
    expect(preview.body.match_total).toHaveLength(0);
    expect(preview.body.movimientos_bloqueados[0].motivo).toMatch(/Varios pagos/);
    expect(preview.body.movimientos_bloqueados).toHaveLength(2);
    expect(preview.body.movimientos_bloqueados.map((fila) => fila.sistema.pago_id))
      .toEqual(expect.arrayContaining([String(primero.pago._id), String(segundo.pago._id)]));
    expect(preview.body.movimientos_bloqueados.every((fila) => fila.conflicto_con.length === 1)).toBe(true);
    expect(preview.body.sin_coincidencia_sistema).toHaveLength(0);
    expect(preview.body.pago_ids_confirmables).toHaveLength(0);
  });

  test('Provincial bloquea varias filas posibles aunque sus descripciones sean distintas', async () => {
    const { pago } = await mensualidad();
    await models.PagoDetalle.updateOne({ _id: pago._id }, { $set: { cedula_titular: '12345678' } });
    const preview = await previsualizar('mensualidades', archivoProvincial([
      ['06/12/2026', 'CR./REC 0105 V012345678', 14032.23, 200000],
      ['06/12/2026', 'CR./REC 0134 V012345678', 14032.23, 185967.77]
    ]), '0108');
    expect(preview.body.match_total).toHaveLength(0);
    expect(preview.body.movimientos_bloqueados[0].motivo).toMatch(/varios movimientos/);
  });

  test('Provincial bloquea pagos del mismo pagador en otro concepto', async () => {
    const { pago } = await mensualidad();
    await models.PagoDetalle.updateOne({ _id: pago._id }, { $set: { cedula_titular: '12345678' } });
    const pedido = await models.UniformePedido.create({ alumno: alumno._id, prenda: 'Franela', talla: 'M', precio: 20,
      estado: 'pago_en_revision', monto_ultimo_pago: 15, monto_ultimo_pago_bs: 14032.23,
      referencia: '333333', cedula_titular: '12345678', fecha_pago: new Date('2026-12-06T12:00:00Z') });
    const preview = await previsualizar('mensualidades', archivoProvincial(), '0108');
    expect(preview.body.match_total).toHaveLength(0);
    expect(preview.body.movimientos_bloqueados[0].motivo).toMatch(/Varios pagos/);
    expect(preview.body.movimientos_bloqueados[0].conflicto_con).toEqual([
      expect.objectContaining({ pago_id: String(pedido._id), alumno: 'QA Atleta', contexto: 'Uniformes: Franela' })
    ]);
  });

  test('Provincial no confirma cuando falta la fecha del pago reportado', async () => {
    const { pago } = await mensualidad();
    await models.PagoDetalle.updateOne({ _id: pago._id }, { $set: { cedula_titular: '12345678' },
      $unset: { fecha_pago: '' } });
    const preview = await previsualizar('mensualidades', archivoProvincial(), '0108');
    expect(preview.body.match_total).toHaveLength(0);
    expect(preview.body.movimientos_bloqueados[0].motivo).toMatch(/fecha valida/);
  });

  test.each(['0108', '0102'])('bloquea referencia usada al conciliar primero con banco %s', async (primeroBanco) => {
    const primero = await mensualidad(10);
    await models.PagoDetalle.updateOne({ _id: primero.pago._id }, { $set: { cedula_titular: '12345678' } });
    const primeroArchivo = primeroBanco === '0108' ? archivoProvincial() : archivo();
    const preview = await previsualizar('mensualidades', primeroArchivo, primeroBanco);
    expect(preview.body.match_total).toHaveLength(1);
    expect((await confirmar(preview.body)).status).toBe(200);
    const segundo = await mensualidad(11);
    await models.PagoDetalle.updateOne({ _id: segundo.pago._id }, { $set: { cedula_titular: '12345678' } });
    const otroBanco = primeroBanco === '0108' ? '0102' : '0108';
    const otroArchivo = otroBanco === '0108' ? archivoProvincial() : archivo();
    const repetida = await previsualizar('mensualidades', otroArchivo, otroBanco);
    expect(repetida.body.match_total).toHaveLength(0);
    expect(repetida.body.movimientos_bloqueados[0].motivo).toMatch(/ya fue conciliado/);
  });

  test('Provincial respeta movimientos guardados antes del indice de identidades', async () => {
    const { pago } = await mensualidad();
    await models.PagoDetalle.updateOne({ _id: pago._id }, { $set: { cedula_titular: '12345678' } });
    const movimiento = { referencia: '262626', fecha: '2026-12-06', monto_bs: 14032.23 };
    await models.MovimientoConciliado.collection.insertOne({ _id: identificarMovimiento(movimiento),
      banco: '0102', ...movimiento, tipo_conciliacion: 'mensualidades', pago_id: 'pago-anterior',
      confirmado_por: actor.id, confirmado_en: new Date() });
    const preview = await previsualizar('mensualidades', archivoProvincial(), '0108');
    expect(preview.body.match_total).toHaveLength(0);
    expect(preview.body.movimientos_bloqueados[0].motivo).toMatch(/ya fue conciliado/);
  });

  test('dos bancos no pueden confirmar simultaneamente la misma referencia', async () => {
    const { pago } = await mensualidad();
    await models.PagoDetalle.updateOne({ _id: pago._id }, { $set: { cedula_titular: '12345678' } });
    const provincial = await previsualizar('mensualidades', archivoProvincial(), '0108');
    const otro = await previsualizar();
    expect(provincial.body.match_total).toHaveLength(1);
    expect(otro.body.match_total).toHaveLength(1);
    const resultados = await Promise.all([confirmar(provincial.body), confirmar(otro.body)]);
    expect(resultados.some((resultado) => resultado.status === 200)).toBe(true);
    expect(resultados.reduce((total, resultado) => total + (resultado.body.registros_actualizados || 0), 0)).toBe(1);
    expect(await models.MovimientoConciliado.countDocuments()).toBe(1);
  });

  test('el indice impide carreras entre la referencia bancaria y una referencia reportada', async () => {
    const { pago } = await mensualidad();
    await models.PagoDetalle.updateOne({ _id: pago._id }, { $set: { referencia: '333333' } });
    const otro = await previsualizar();
    expect(otro.body.match_parcial).toHaveLength(1);
    await models.UniformePedido.create({ alumno: alumno._id, prenda: 'Franela', talla: 'M', precio: 20,
      estado: 'pago_en_revision', monto_ultimo_pago: 15, monto_ultimo_pago_bs: 14032.23,
      referencia: '262626', cedula_titular: '12345678', fecha_pago: new Date('2026-12-06T12:00:00Z') });
    const provincial = await previsualizar('uniformes', archivoProvincial(), '0108');
    expect(provincial.body.match_total).toHaveLength(1);
    const resultados = await Promise.all([
      confirmar({ match_total: otro.body.match_parcial }),
      confirmar(provincial.body, 'uniformes')
    ]);
    expect(resultados.map((resultado) => resultado.status).sort()).toEqual([200, 409]);
    expect(await models.MovimientoConciliado.countDocuments()).toBe(1);
  });
});
