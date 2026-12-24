import { obtenerResumenFinancieroMensualidad } from './monthlyFinancialSummary';

const cuota = (datos = {}) => ({ monto_base: 15, monto_esperado: 6, credito_aplicado: 12,
  recargo_aplicado_usd: 3, ajuste_extraordinario: 0, total_pagado: 0, ...datos });

test.each([
  [{}, { totalGenerado: 18, montoBase: 15, recargo: 3, creditoAplicado: 12, importeNeto: 6, pendiente: 6 }],
  [{ credito_aplicado: 16, monto_esperado: 2, recargo_aplicado_usd: 2 }, { totalGenerado: 18, montoBase: 15, recargo: 3, pendiente: 2 }],
  [{ credito_aplicado: 18, monto_esperado: 0, recargo_aplicado_usd: 0 }, { totalGenerado: 18, montoBase: 15, recargo: 3, pendiente: 0 }],
  [{ ajuste_extraordinario: 2, monto_esperado: 4, total_pagado: 1 }, { totalGenerado: 18, reduccion: 2, creditoAplicado: 12, importeNeto: 4, pagosAplicados: 1, pendiente: 3 }],
  [{ credito_aplicado: 0, ajuste_extraordinario: -2, monto_esperado: 20 }, { totalGenerado: 18, aumento: 2, importeNeto: 20, pendiente: 20 }],
  [{ monto_esperado: 3, recargo_aplicado_usd: 0 }, { totalGenerado: 15, recargo: 0, pendiente: 3 }],
  [{ total_pagado: 6 }, { totalGenerado: 18, importeNeto: 6, pagosAplicados: 6, pendiente: 0 }],
  [{ credito_aplicado: 0, monto_esperado: 18, total_pagado: 30 }, { totalGenerado: 18, pagosRegistrados: 30, pagosAplicados: 18, excedente: 12, pendiente: 0 }]
])('reconstruye cargos y aplicaciones sin duplicar creditos: %j', (datos, esperado) => {
  expect(obtenerResumenFinancieroMensualidad(cuota(datos))).toMatchObject({ ...esperado, error: '' });
});

test('no descuenta creditos disponibles o proyectados como si ya estuvieran aplicados', () => {
  expect(obtenerResumenFinancieroMensualidad(cuota({ monto_esperado: 18, credito_aplicado: 0,
    saldo_pendiente: 6, saldo_a_favor_disponible: 12, credito_a_aplicar: 12 }))).toMatchObject({
    totalGenerado: 18, creditoAplicado: 0, creditoDisponible: 12, creditoPrevisto: 12, pendiente: 18,
    pendienteTrasCreditoPrevisto: 6
  });
});

test('mantiene los importes de la cuota y advierte el saldo disponible negativo sin aplicarlo', () => {
  const datos = cuota({ saldo_a_favor_disponible: -3, credito_a_aplicar: 2 });
  const resumen = obtenerResumenFinancieroMensualidad(datos);
  expect(resumen).toMatchObject({
    error: '', totalGenerado: 18, creditoAplicado: 12, importeNeto: 6, pendiente: 6,
    creditoDisponible: null, creditoPrevisto: null, pendienteTrasCreditoPrevisto: null
  });
  expect(resumen.advertenciaSaldo).toMatch(/saldo a favor disponible negativo \(-3\.00\)/i);
  expect(datos.saldo_a_favor_disponible).toBe(-3);
});

test('conserva la identificacion de credito y pagos en revision sin convertirlos en confirmados', () => {
  expect(obtenerResumenFinancieroMensualidad(cuota({ credito_en_revision: 12,
    pago_en_revision: true, total_pagado: 2 }))).toMatchObject({
    creditoAplicado: 12, creditoEnRevision: 12, pagosEnRevision: true, pagosAplicados: 2, pendiente: 4
  });
});

test('identifica diferencias de una cuota cerrada sin mostrarlas como credito o nueva deuda', () => {
  expect(obtenerResumenFinancieroMensualidad(cuota({ estatus: 'Pagado', total_pagado: 5.98 }))).toMatchObject({
    importeNeto: 6, pagosAplicados: 5.98, creditoAplicado: 12, diferenciaCierre: 0.02, pendiente: 0
  });
});

test('usa el snapshot anterior verificable para desglosar una exoneracion con recargo y credito', () => {
  expect(obtenerResumenFinancieroMensualidad(cuota({ estatus: 'Exonerado', monto_esperado: 0,
    recargo_aplicado_usd: 0, ajuste_extraordinario: 3,
    historial_ediciones: [{ anterior: { monto_esperado: 6, ajuste_extraordinario: 0 },
      nuevo: { estatus: 'Exonerado', monto_esperado: 0 } }] }))).toMatchObject({
    totalGenerado: 18, montoBase: 15, recargo: 3, exoneracion: 6, reduccion: 0, creditoAplicado: 12, pendiente: 0
  });
});

test('no inventa el importe anterior de una cuota exenta sin snapshot', () => {
  const resumen = obtenerResumenFinancieroMensualidad(cuota({ estatus: 'Becado',
    monto_esperado: 0, credito_aplicado: 0, recargo_aplicado_usd: 0 }));
  expect(resumen).toMatchObject({ totalGenerado: null, exoneracion: null, importeNeto: 0, pendiente: 0 });
  expect(resumen.aviso).toMatch(/importe anterior.*no está disponible/i);
});

test('muestra totales verificables sin inventar componentes historicos ausentes', () => {
  const resumen = obtenerResumenFinancieroMensualidad(cuota({ monto_base: undefined }));
  expect(resumen).toMatchObject({ totalGenerado: 18, montoBase: null, recargo: null, pendiente: 6 });
  expect(resumen.aviso).toMatch(/no se conserva/i);
});

test('los pagos consultados actualizan la cuota y excluyen el excedente de su cobertura', () => {
  expect(obtenerResumenFinancieroMensualidad(cuota({ total_pagado: 0 }),
    [{ monto_pagado: 4 }, { monto_pagado: 5 }])).toMatchObject({
    pagosRegistrados: 9, pagosAplicados: 6, excedente: 3, pendiente: 0
  });
  expect(obtenerResumenFinancieroMensualidad(cuota({ total_pagado: undefined }))).toMatchObject({
    pagosAplicados: null, pendiente: null
  });
});

test.each([{ monto_esperado: undefined }, { credito_aplicado: -1 },
  { ajuste_extraordinario: 'invalido' }, { credito_en_revision: 13 }])('informa importes invalidos sin devolver un resumen exitoso: %j', datos => {
  expect(obtenerResumenFinancieroMensualidad(cuota(datos)).error).toMatch(/No se puede calcular/);
});
