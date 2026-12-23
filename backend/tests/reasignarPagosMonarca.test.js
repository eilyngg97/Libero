const mongoose = require('mongoose');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { validarTenant, construirPlan, validarAprobacion, corregir, parseArgs, huella } = require('../scripts/reasignar_pagos_monarca_octubre');
const { getTenantModel } = require('../services/tenantModelService');

const tenant = { tenantId: 'monarca', estado: 'active', dbUri: 'mongodb://127.0.0.1/solo-qa' };
const ahora = new Date('2026-12-01T12:00:00Z');
const objectId = () => new mongoose.Types.ObjectId();

function fixture() {
  const snapshot = { origenes: [], mensualidades: [], pagos: [], alumnos: [], grupos: [], detallesGrupos: [], dependencias: [] };
  for (let indice = 0; indice < 30; indice += 1) {
    const alumno = { _id: objectId(), nombres: `QA ${indice}`, apellidos: 'Monarca', saldo_a_favor_mensualidades: 0 };
    const octubre = { _id: objectId(), id_alumno: alumno._id, mes: 10, anio: 2026,
      monto_esperado: 15, estatus: 'Insolvente', fecha_vencimiento: new Date('2026-10-05'),
      monto_sin_recargo_usd: 10, recargo_aplicado_usd: 5, aplica_recargo: true, monto_con_recargo_usd: 15 };
    const noviembre = { ...octubre, _id: objectId(), mes: 11, estatus: 'Pagado', fecha_vencimiento: new Date('2026-11-05') };
    snapshot.alumnos.push(alumno);
    snapshot.mensualidades.push(octubre, noviembre);
    snapshot.origenes.push(noviembre._id);
    snapshot.pagos.push({ _id: objectId(), id_mensualidad: noviembre._id, monto_pagado: 15, monto_pagado_bs: 1500,
      fecha_pago: new Date('2026-10-25'), metodo_pago: 'Transferencia', referencia: `QA-${indice}`,
      comprobante_url: `/uploads/monarca/comprobantes/qa-${indice}.jpg`, nota: 'Conservar',
      monto_esperado_usd: 15, monto_esperado_bs: 1500, monto_original_usd: 15, monto_aplicado_usd: 15 });
  }
  const grupo = { _id: objectId(), codigo: 'QA-MONARCA', estado: 'Conciliado', cantidad_atletas: 2,
    monto_total: 30, monto_total_bs: 3000, tasa_aplicada: 100, fecha_pago: new Date('2026-10-25'), metodo_pago: 'Transferencia' };
  snapshot.grupos.push(grupo);
  snapshot.pagos.slice(0, 2).forEach((pago) => { pago.id_pago_agrupado = grupo._id; });
  snapshot.detallesGrupos = snapshot.pagos.slice(0, 2);
  return snapshot;
}

describe('protecciones de la reasignacion de pagos Monarca', () => {
  test.each([
    { ...tenant, tenantId: 'otra-academia' }, { ...tenant, estado: 'suspended' }, { ...tenant, dbUri: '' }, undefined
  ])('rechaza tenants ajenos o sin conexion explicita: %j', (config) => {
    expect(() => validarTenant(config)).toThrow('Solo se permite');
  });

  test('exige tenant, reporte y confirmacion explicitos y rechaza opciones desconocidas', () => {
    expect(() => parseArgs(['--tenant-id=otro', '--reporte=qa.ejson'])).toThrow();
    expect(() => parseArgs(['--tenant-id=monarca', '--reporte=qa.ejson', '--apply'])).toThrow();
    expect(() => parseArgs(['--all-tenants'])).toThrow();
    expect(() => parseArgs(['--tenant-id=monarca', '--tenant-id=monarca', '--reporte=qa.ejson'])).toThrow('duplicado');
    expect(parseArgs(['--tenant-id=monarca', '--reporte=qa.ejson'])).toMatchObject({ apply: false });
    expect(parseArgs(['--tenant-id=monarca', '--reporte=qa.ejson', '--solo-elegibles'])).toMatchObject({ soloElegibles: true });
  });

  test('selecciona 30 mensualidades, conserva grupo completo y admite varios detalles por cuota', () => {
    const datos = fixture();
    datos.pagos[3].monto_pagado = 5;
    datos.pagos[3].monto_pagado_bs = 500;
    datos.pagos.push({ ...datos.pagos[3], _id: objectId(), monto_pagado: 10, monto_pagado_bs: 1000 });
    const plan = construirPlan(datos, 'qa', ahora);
    expect(plan).toMatchObject({ mensualidades: 30, detalles: 31, grupos: 1, conflictos: [] });
    expect(plan.filas.every((fila) => fila.estadoOctubre === 'Pagado' && fila.estadoNoviembre === 'Insolvente')).toBe(true);
  });

  test('no perdona diferencias ni recargos: octubre queda en Abono si falta dinero', () => {
    const datos = fixture();
    datos.mensualidades[0].monto_esperado = 20;
    const plan = construirPlan(datos, 'qa', ahora);
    expect(plan.conflictos).toEqual([]);
    expect(plan.filas[0]).toMatchObject({ totalPagado: 15, montoOctubre: 20, estadoOctubre: 'Abono' });
  });

  test.each([
    ['cantidad distinta', (datos) => datos.origenes.pop(), 'exactamente 30'],
    ['octubre ausente', (datos) => datos.mensualidades.shift(), 'exactamente una'],
    ['octubre pagado', (datos) => { datos.mensualidades[0].estatus = 'Pagado'; }, 'octubre no esta'],
    ['pago previo en octubre', (datos) => datos.pagos.push({ ...datos.pagos[0], _id: objectId(), id_mensualidad: datos.mensualidades[0]._id }), 'octubre ya tiene pagos'],
    ['origen sin detalles', (datos) => { datos.pagos = datos.pagos.filter((pago) => !pago._id.equals(datos.pagos[2]._id)); }, 'ausentes o invalidos'],
    ['saldo consumido', (datos) => datos.dependencias.push({ _id: objectId() }), 'creditos originados'],
    ['credito aplicado', (datos) => { datos.mensualidades[0].credito_aplicado = 1; }, 'revision o saldo'],
    ['saldo del alumno', (datos) => { datos.alumnos[0].saldo_a_favor_mensualidades = 1; }, 'alumno con saldo'],
    ['inscripcion', (datos) => { datos.mensualidades[0].es_inscripcion = true; }, 'inscripcion'],
    ['pago en revision', (datos) => { datos.mensualidades[1].pago_en_revision = true; }, 'revision o saldo'],
    ['pago insuficiente en noviembre', (datos) => { datos.pagos[2].monto_pagado = 1; }, 'no justifican'],
    ['saldo nuevo en octubre', (datos) => { datos.mensualidades[0].monto_esperado = 10; }, 'generaria o retiraria'],
    ['grupo parcial', (datos) => datos.detallesGrupos.push({ ...datos.pagos[0], _id: objectId(), id_mensualidad: objectId() }), 'grupo incompleto'],
    ['grupo no conciliado', (datos) => { datos.grupos[0].estado = 'En revision'; }, 'grupo incompleto']
  ])('bloquea todo el lote ante %s', (_, modificar, mensaje) => {
    const datos = fixture();
    modificar(datos);
    expect(construirPlan(datos, 'qa', ahora).conflictos.join('; ')).toContain(mensaje);
  });

  test('rechaza reportes alterados, otra base de datos o datos que cambiaron', () => {
    const snapshot = fixture();
    const plan = construirPlan(snapshot, 'qa', ahora);
    const reporte = { ...plan, snapshot };
    expect(() => validarAprobacion(reporte, plan)).not.toThrow();
    expect(() => validarAprobacion({ ...reporte, baseDatos: 'otra' }, plan)).toThrow('lote cambio');
    snapshot.pagos[0].monto_pagado = 1;
    expect(() => validarAprobacion(reporte, plan)).toThrow('lote cambio');
  });

  test('el modo parcial exige 28 elegibles y un reporte nuevo para ese modo', () => {
    const snapshot = fixture();
    snapshot.mensualidades[57].es_inscripcion = true;
    snapshot.mensualidades[59].es_inscripcion = true;
    const completo = construirPlan(snapshot, 'qa', ahora);
    const parcial = construirPlan(snapshot, 'qa', ahora, { soloElegibles: true });
    expect(parcial).toMatchObject({ elegibles: 28, bloqueos: [], soloElegibles: true });
    expect(parcial.excluidas).toHaveLength(2);
    expect(() => validarAprobacion({ ...completo, snapshot }, completo)).toThrow('Lote bloqueado');
    expect(() => validarAprobacion({ ...completo, snapshot }, parcial)).toThrow('lote cambio');
    expect(() => validarAprobacion({ ...parcial, snapshot }, parcial)).not.toThrow();
    snapshot.mensualidades[57].es_inscripcion = false;
    expect(construirPlan(snapshot, 'qa', ahora, { soloElegibles: true }).bloqueos.join('; ')).toContain('exactamente 28');
  });

  test('la vista previa no presenta octubre como Pagado cuando la mensualidad no existe', () => {
    const snapshot = fixture();
    snapshot.mensualidades.shift();
    expect(construirPlan(snapshot, 'qa', ahora).filas[0]).toMatchObject({ octubre: null, montoOctubre: null, estadoOctubre: null });
  });
});

const suite = process.env.RUN_MONGO_CREDIT_TESTS === '1' ? describe : describe.skip;

suite('reasignacion Monarca en Mongo temporal aislado', () => {
  const port = process.env.MONGO_TEST_PORT || '27017';
  let connection;
  let models;
  let datos;
  let colecciones;
  jest.setTimeout(30000);

  beforeAll(async () => {
    connection = await mongoose.createConnection(`mongodb://127.0.0.1:${port}/libero_qa_monarca_${Date.now()}_${process.pid}?replicaSet=rs0`,
      { serverSelectionTimeoutMS: 3000 }).asPromise();
    models = Object.fromEntries(['Mensualidad', 'PagoDetalle', 'PagoAgrupado', 'Alumno'].map((nombre) => [nombre, getTenantModel(connection, nombre)]));
    await Promise.all(Object.values(models).map((model) => model.init()));
    colecciones = Object.fromEntries(Object.entries(models).map(([nombre, model]) => [nombre, connection.db.collection(model.collection.name)]));
    await connection.db.createCollection('correcciones_pagos');
  });

  afterAll(async () => {
    if (connection) {
      try { await connection.dropDatabase(); } finally { await connection.close(); }
    }
  });

  beforeEach(async () => {
    datos = fixture();
    for (const collection of Object.values(colecciones)) await collection.deleteMany({});
    await connection.db.collection('correcciones_pagos').deleteMany({});
    for (const [nombre, items] of Object.entries({ Mensualidad: datos.mensualidades, PagoDetalle: datos.pagos,
      Alumno: datos.alumnos, PagoAgrupado: datos.grupos })) await colecciones[nombre].insertMany(items);
  });

  const snapshotBD = async () => huella(await Promise.all([...Object.values(colecciones), connection.db.collection('correcciones_pagos')]
    .map((collection) => collection.find({}).sort({ _id: 1 }).toArray())));
  const vistaPrevia = (soloElegibles = false) => corregir(models, { tenant, soloElegibles });
  const aplicar = (reporte, guardarRespaldo = jest.fn().mockResolvedValue('respaldo-qa.ejson'), soloElegibles = false) =>
    corregir(models, { tenant, apply: true, soloElegibles, reporte, confirmar: reporte?.huella, actor: 'operador-QA', guardarRespaldo });

  async function prepararDosExcluidas() {
    await colecciones.Mensualidad.updateMany({ _id: { $in: datos.origenes.slice(-2) } }, { $set: { es_inscripcion: true } });
    await colecciones.Mensualidad.deleteOne({ _id: datos.mensualidades[58]._id });
  }

  test('la vista previa no escribe y selecciona solo noviembre Pagado de 2026', async () => {
    await colecciones.Mensualidad.insertMany([
      { ...datos.mensualidades[0], _id: objectId(), id_alumno: objectId(), mes: 11, estatus: 'En revision' },
      { ...datos.mensualidades[0], _id: objectId(), id_alumno: objectId(), mes: 11, anio: 2025, estatus: 'Pagado' }
    ]);
    const antes = await snapshotBD();
    expect(await vistaPrevia()).toMatchObject({ soloLectura: true, mensualidades: 30, detalles: 30, grupos: 1, conflictos: [] });
    expect(await snapshotBD()).toBe(antes);
  });

  test('aplica los 30 casos, conserva importes/comprobantes, deja noviembre insolvente y audita el grupo', async () => {
    const reporte = await vistaPrevia();
    const antes = await snapshotBD();
    const respaldo = jest.fn(async () => { expect(await snapshotBD()).toBe(antes); return 'respaldo-qa.ejson'; });
    expect(await aplicar(reporte, respaldo)).toMatchObject({ mensualidades: 30, detalles: 30, grupos: 1 });
    expect(respaldo).toHaveBeenCalledTimes(1);
    expect(await colecciones.Mensualidad.countDocuments({ mes: 11, estatus: 'Insolvente', pago_en_revision: false })).toBe(30);
    expect(await colecciones.Mensualidad.countDocuments({ mes: 10, estatus: 'Pagado', 'historial_ediciones.accion': 'reasignacion_pago_mes' })).toBe(30);
    expect(await colecciones.PagoDetalle.countDocuments({})).toBe(30);
    for (const anterior of datos.pagos) {
      const actual = await colecciones.PagoDetalle.findOne({ _id: anterior._id });
      const esperado = datos.mensualidades.find((cuota) => cuota.mes === 10
        && cuota.id_alumno.equals(datos.mensualidades.find((item) => item._id.equals(anterior.id_mensualidad)).id_alumno));
      expect(actual.id_mensualidad).toEqual(esperado._id);
      expect(actual).toEqual({ ...anterior, id_mensualidad: esperado._id, updatedAt: expect.any(Date) });
    }
    const grupo = await colecciones.PagoAgrupado.findOne({ _id: datos.grupos[0]._id });
    expect(grupo).toMatchObject({ monto_total: 30, monto_total_bs: 3000, estado: 'Conciliado', cantidad_atletas: 2 });
    expect(grupo.ediciones).toHaveLength(1);
    expect(grupo.ediciones[0].despues.asignaciones).toHaveLength(2);
    for (const cuota of await colecciones.Mensualidad.find({}).toArray()) {
      expect(cuota).toMatchObject({ monto_esperado: 15, recargo_aplicado_usd: 5, aplica_recargo: true });
    }
    expect(await colecciones.Alumno.find({}).sort({ _id: 1 }).toArray()).toEqual([...datos.alumnos].sort((a, b) => String(a._id).localeCompare(String(b._id))));
    expect(await connection.db.collection('correcciones_pagos').countDocuments({})).toBe(1);
    const despues = await snapshotBD();
    await expect(aplicar(reporte)).rejects.toThrow('ya fue aplicada');
    expect(await snapshotBD()).toBe(despues);
  });

  test('un fallo del respaldo impide toda escritura', async () => {
    const reporte = await vistaPrevia();
    const antes = await snapshotBD();
    await expect(aplicar(reporte, async () => { throw new Error('Disco sin espacio'); })).rejects.toThrow('Disco sin espacio');
    expect(await snapshotBD()).toBe(antes);
  });

  test.each([false, true])('el CLI persiste reporte y respaldo EJSON antes de confirmar; modo parcial=%s', async (soloElegibles) => {
    if (soloElegibles) await prepararDosExcluidas();
    const directorio = await fs.mkdtemp(path.join(os.tmpdir(), 'libero-qa-monarca-'));
    const core = await mongoose.createConnection(`mongodb://127.0.0.1:${port}/${connection.name}_core?replicaSet=rs0`,
      { serverSelectionTimeoutMS: 3000 }).asPromise();
    try {
      await core.db.collection('tenants').insertOne({ tenantId: 'monarca', estado: 'active', nombre: 'Solo QA',
        domains: ['monarca.qa.invalid'], dbUri: `mongodb://127.0.0.1:${port}/${connection.name}?replicaSet=rs0` });
      const reportePath = path.join(directorio, 'vista-previa.ejson');
      const scriptPath = path.join(__dirname, '..', 'scripts', 'reasignar_pagos_monarca_octubre.js');
      const ejecutar = (extra = []) => spawnSync(process.execPath, [scriptPath, '--tenant-id=monarca', `--reporte=${reportePath}`,
        ...(soloElegibles ? ['--solo-elegibles'] : []), ...extra],
        { encoding: 'utf8', timeout: 20000, env: { ...process.env,
          CORE_MONGO_URI_CURRENT: `mongodb://127.0.0.1:${port}/${core.name}?replicaSet=rs0` } });
      const antes = await snapshotBD();
      const simulacion = ejecutar();
      expect({ status: simulacion.status, stderr: simulacion.stderr }).toEqual({ status: 0, stderr: '' });
      expect(await snapshotBD()).toBe(antes);
      const reporte = mongoose.mongo.BSON.EJSON.parse(await fs.readFile(reportePath, 'utf8'));
      expect(reporte).toMatchObject({ tenantId: 'monarca', mensualidades: 30, elegibles: soloElegibles ? 28 : 30, bloqueos: [] });
      expect(reporte.excluidas).toHaveLength(soloElegibles ? 2 : 0);
      const aplicacion = ejecutar(['--apply', `--confirmar=${reporte.huella}`, '--actor=operador-QA']);
      expect({ status: aplicacion.status, stderr: aplicacion.stderr }).toEqual({ status: 0, stderr: '' });
      const archivos = await fs.readdir(directorio);
      const respaldoPath = archivos.find((nombre) => nombre.startsWith('respaldo-'));
      expect(respaldoPath).toBeDefined();
      const respaldo = mongoose.mongo.BSON.EJSON.parse(await fs.readFile(path.join(directorio, respaldoPath), 'utf8'));
      expect(respaldo.huella).toBe(reporte.huella);
      expect(huella(respaldo.snapshot)).toBe(huella(reporte.snapshot));
      expect(await colecciones.Mensualidad.countDocuments({ mes: 11, estatus: 'Insolvente' })).toBe(soloElegibles ? 28 : 30);
      expect(await colecciones.Mensualidad.countDocuments({ mes: 10, estatus: 'Pagado' })).toBe(soloElegibles ? 28 : 30);
      const resumen = JSON.parse(aplicacion.stdout.trim().split('\n').at(-1));
      expect(resumen).toMatchObject({ aplicado: true, aplicadas: soloElegibles ? 28 : 30, bloqueos: [] });
      if (process.platform !== 'win32') {
        expect((await fs.stat(reportePath)).mode & 0o777).toBe(0o600);
        expect((await fs.stat(path.join(directorio, respaldoPath))).mode & 0o777).toBe(0o600);
      }
    } finally {
      try { await core.dropDatabase(); } finally { await core.close(); }
      for (const nombre of await fs.readdir(directorio)) await fs.unlink(path.join(directorio, nombre));
      await fs.rmdir(directorio);
    }
  });

  test('traslada solo las 28 elegibles y conserva intactos todos los registros de las dos excluidas', async () => {
    await prepararDosExcluidas();
    const alumnosIds = datos.alumnos.slice(-2).map((alumno) => alumno._id);
    const cuotas = await colecciones.Mensualidad.find({ id_alumno: { $in: alumnosIds } }).sort({ _id: 1 }).toArray();
    const pagos = await colecciones.PagoDetalle.find({ id_mensualidad: { $in: cuotas.map((cuota) => cuota._id) } }).sort({ _id: 1 }).toArray();
    const reporte = await vistaPrevia(true);
    expect(reporte).toMatchObject({ mensualidades: 30, elegibles: 28, detalles: 28, grupos: 1, bloqueos: [] });
    const resultado = await aplicar(reporte, jest.fn().mockResolvedValue('respaldo-parcial.ejson'), true);
    expect(resultado.excluidas).toHaveLength(2);
    expect(await colecciones.Mensualidad.find({ id_alumno: { $in: alumnosIds } }).sort({ _id: 1 }).toArray()).toEqual(cuotas);
    expect(await colecciones.PagoDetalle.find({ id_mensualidad: { $in: cuotas.map((cuota) => cuota._id) } }).sort({ _id: 1 }).toArray()).toEqual(pagos);
    expect(await colecciones.Mensualidad.countDocuments({ mes: 11, estatus: 'Pagado' })).toBe(2);
    expect(await colecciones.Mensualidad.countDocuments({ mes: 11, estatus: 'Insolvente' })).toBe(28);
    expect(await colecciones.Mensualidad.countDocuments({ mes: 10, estatus: 'Pagado' })).toBe(28);
    const registro = await connection.db.collection('correcciones_pagos').findOne({});
    expect(registro).toMatchObject({ soloElegibles: true, mensualidadesEvaluadas: 30, mensualidades: 28, detalles: 28 });
    expect(registro.excluidas).toEqual(reporte.excluidas);
    await expect(aplicar(reporte, jest.fn(), true)).rejects.toThrow('ya fue aplicada');
  });

  test('el modo parcial tampoco divide un pago agrupado si uno de sus miembros esta excluido', async () => {
    await prepararDosExcluidas();
    await colecciones.Mensualidad.updateOne({ _id: datos.origenes[28] }, { $unset: { es_inscripcion: '' } });
    await colecciones.Mensualidad.updateOne({ _id: datos.origenes[0] }, { $set: { es_inscripcion: true } });
    const reporte = await vistaPrevia(true);
    expect(reporte.elegibles).toBe(28);
    expect(reporte.bloqueos.join('; ')).toContain('grupo incompleto');
    const antes = await snapshotBD();
    const respaldo = jest.fn();
    await expect(aplicar(reporte, respaldo, true)).rejects.toThrow('grupo incompleto');
    expect(respaldo).not.toHaveBeenCalled();
    expect(await snapshotBD()).toBe(antes);
  });

  test('un cambio posterior a la vista previa bloquea el lote antes de respaldar o escribir', async () => {
    const reporte = await vistaPrevia();
    await colecciones.PagoDetalle.updateOne({ _id: datos.pagos[0]._id }, { $set: { nota: 'Cambio concurrente' } });
    const antes = await snapshotBD();
    const respaldo = jest.fn();
    await expect(aplicar(reporte, respaldo)).rejects.toThrow('lote cambio');
    expect(respaldo).not.toHaveBeenCalled();
    expect(await snapshotBD()).toBe(antes);
  });

  test('un fallo despues de mover el primer pago revierte el lote completo', async () => {
    await connection.db.command({ collMod: colecciones.Mensualidad.collectionName,
      validator: { $or: [{ mes: 11 }, { estatus: { $ne: 'Pagado' } }] }, validationLevel: 'strict' });
    try {
      const reporte = await vistaPrevia();
      const antes = await snapshotBD();
      await expect(aplicar(reporte)).rejects.toThrow('validation');
      expect(await snapshotBD()).toBe(antes);
    } finally {
      await connection.db.command({ collMod: colecciones.Mensualidad.collectionName, validator: {} });
    }
  });

  test('apply sin reporte no simula exito y una cantidad distinta bloquea todo el lote', async () => {
    await expect(aplicar(null)).rejects.toThrow('exige la huella');
    await colecciones.Mensualidad.deleteOne({ _id: datos.origenes[29] });
    const reporte = await vistaPrevia();
    const antes = await snapshotBD();
    await expect(aplicar(reporte)).rejects.toThrow('exactamente 30');
    expect(await snapshotBD()).toBe(antes);
  });
});
