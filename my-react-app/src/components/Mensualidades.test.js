import React from 'react';
import { render as renderComponent, screen, fireEvent, waitFor, within, configure } from '@testing-library/react';
import Mensualidades from './Mensualidades';
import { hasPermission } from '../utils/permissions';
import { exportToExcel } from '../utils/exportExcel';
import { MemoryRouter } from 'react-router-dom';
import { obtenerTasaOficialPorFecha } from '../utils/dolarHistorico';

const render = (component, entry = '/mensualidades') => renderComponent(
  <MemoryRouter initialEntries={[entry]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    {component}
  </MemoryRouter>
);

let mockSedeSeleccionada = null;
jest.mock('../context/SedeContext', () => ({ useSede: () => ({ sedeSeleccionada: mockSedeSeleccionada }) }));
jest.mock('../context/DolarContext', () => ({ useDolar: () => ({ dolar: { promedio: 872.39, moneda: 'USD' } }) }));
jest.mock('../utils/permissions', () => ({ hasPermission: jest.fn(() => true) }));
jest.mock('../utils/exportExcel', () => ({ exportToExcel: jest.fn() }));
jest.mock('../utils/dolarHistorico', () => ({ obtenerTasaOficialPorFecha: jest.fn().mockResolvedValue(872.39), obtenerTasaEuroOficialPorFecha: jest.fn().mockResolvedValue(900) }));

const fetchOriginal = global.fetch;
let transacciones;
let agrupado;
let errorRetiro;
let segundoRecargo;
let segundaVersion;
let estadoGrupo;

configure({ asyncUtilTimeout: 5000 });

beforeEach(() => {
  mockSedeSeleccionada = null;
  obtenerTasaOficialPorFecha.mockReset().mockResolvedValue(872.39);
  hasPermission.mockImplementation(jest.requireActual('../utils/permissions').hasPermission);
  transacciones = true;
  agrupado = true;
  errorRetiro = false;
  segundoRecargo = 4;
  segundaVersion = 'mensualidad-v2';
  estadoGrupo = 'En revision';
  localStorage.setItem('rol', 'admin');
  global.fetch = jest.fn(async (url, options = {}) => {
    const mensualidad = { _id: 'm1', id_alumno: { _id: 'a1', nombres: 'Ana', apellidos: 'Raga' },
      mes: new Date().getMonth() + 1, anio: new Date().getFullYear(), monto_esperado: 14, monto_base: 10,
      monto_sin_recargo_usd: 10, recargo_aplicado_usd: 4, monto_con_recargo_usd: 14, aplica_recargo: true,
      total_pagado: 14, saldo_a_favor_disponible: 0, pago_en_revision: false,
      fecha_aplicacion_recargo: '2026-10-01', estatus: 'En revision',
      ...(agrupado ? { pago_agrupado: { id: 'g1', codigo: 'PA-TEST', monto_total: 28, cantidad_atletas: 2, estado: estadoGrupo } } : {}) };
    let data;
    if (options.method === 'DELETE') return { ok: !errorRetiro, status: errorRetiro ? 409 : 200,
      json: async () => errorRetiro ? { error: 'El grupo cambio. Actualiza el detalle.' } : { mensualidades_actualizadas: 2 } };
    if (options.method === 'PATCH') {
      return { ok: !errorRetiro, status: errorRetiro ? 409 : 200, json: async () => errorRetiro
        ? { error: 'La mensualidad cambio. Actualiza la vista.' }
        : { mensualidad: { ...mensualidad, recargo_aplicado_usd: 0, monto_esperado: 10 },
          mensualidades: [{ ...mensualidad, recargo_aplicado_usd: 0, monto_esperado: 10 }],
          atletas_actualizadas: 2, saldo_a_favor_incrementado: 8 } };
    }
    if (url.includes('/api/pagos/agrupado/g1')) {
      data = { pago: { _id: 'g1', codigo: 'PA-TEST', estado: estadoGrupo, monto_total: 28, monto_total_bs: 24426.92 }, version: 'grupo-v1',
        transacciones_disponibles: transacciones,
        asignaciones: [
          { id_mensualidad: 'm1', alumno_nombre: 'Ana Raga', version_mensualidad: 'mensualidad-v1', monto_sin_recargo_usd: 10, recargo_aplicado_usd: 4 },
          { id_mensualidad: 'm2', alumno_nombre: 'Eva Raga', version_mensualidad: segundaVersion, monto_sin_recargo_usd: 10, recargo_aplicado_usd: segundoRecargo }
        ] };
    } else if (url.includes('/api/pagos/m1')) {
      data = [{ _id: 'p1', ...(agrupado ? { id_pago_agrupado: 'g1' } : {}), monto_pagado: 14, monto_pagado_bs: 12213.46,
        metodo_pago: 'Pago movil', fecha_pago: '2026-10-06', referencia: '262626' }];
    } else if (url.includes('/api/mensualidades')) data = [mensualidad];
    else data = [];
    return { ok: true, json: async () => data };
  });
});

afterEach(() => { global.fetch = fetchOriginal; localStorage.clear(); });

function prepararMensualidadEditable(recargo = 3) {
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => url.includes('/api/mensualidades') && !options.method
    ? { ok: true, json: async () => [{ _id: 'm1', id_alumno: { _id: 'a1', nombres: 'Ana', apellidos: 'Raga' },
      mes: new Date().getMonth() + 1, anio: new Date().getFullYear(), monto_base: 15,
      monto_esperado: 15 + recargo, monto_sin_recargo_usd: 15, recargo_aplicado_usd: recargo,
      monto_con_recargo_usd: 15 + recargo, estatus: 'Insolvente' }] }
    : original(url, options));
}

function configurarRolPersonalizado(gestion) {
  localStorage.setItem('rol', 'admin_dos');
  localStorage.setItem('usuario', JSON.stringify({
    permisos: ['mensualidades.view', ...(gestion ? ['mensualidades.manage'] : [])]
  }));
  hasPermission.mockImplementation(jest.requireActual('../utils/permissions').hasPermission);
}

test.each([false, true])('rol personalizado con gestion tiene acciones de mensualidad (movil=%s)', async (movil) => {
  configurarRolPersonalizado(true);
  prepararMensualidadEditable();
  const originalMatchMedia = window.matchMedia;
  window.matchMedia = jest.fn((query) => ({ matches: movil && query.includes('max-width'), media: query, onchange: null,
    addListener: jest.fn(), removeListener: jest.fn(), addEventListener: jest.fn(), removeEventListener: jest.fn(), dispatchEvent: jest.fn() }));
  try {
    render(<Mensualidades />);
    expect(await screen.findByRole('button', { name: 'Editar mensualidad', exact: true })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Eliminar mensualidad', exact: true })).toBeVisible();
    expect(within(screen.getByLabelText('Adelantar proximo mes')).getByRole('button')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Ajuste por sede' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Editar mensualidad', exact: true }));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Monto base sin recargo (USD)' }), { target: { value: '14' } });
    fireEvent.change(screen.getByRole('textbox', { name: /Nota del cambio/ }), { target: { value: 'Ajuste de base' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios', exact: true }));
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/mensualidades\/m1$/),
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ monto_sin_recargo_usd: 14, nota: 'Ajuste de base' }) })));
  } finally {
    window.matchMedia = originalMatchMedia;
  }
});

test.each([false, true])('rol personalizado con gestion retira recargos (agrupado=%s)', async (esAgrupado) => {
  configurarRolPersonalizado(true);
  agrupado = esAgrupado;
  await abrirRetiro();
  fireEvent.click(await screen.findByRole('button', { name: esAgrupado ? 'Retirar todos los recargos' : /^S.*retirar recargo$/ }));
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(
    expect.stringMatching(esAgrupado ? /\/api\/pagos\/agrupado\/g1\/retirar-recargos$/ : /\/api\/mensualidades\/m1$/),
    expect.objectContaining({ method: 'PATCH' })
  ));
});

test('rol personalizado de solo lectura no tiene acciones de gestion ni retiro de recargo', async () => {
  configurarRolPersonalizado(false);
  prepararMensualidadEditable();
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  expect(await screen.findByRole('group', { name: 'Desglose de recargo' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Editar mensualidad', exact: true })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Eliminar mensualidad', exact: true })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Adelantar proximo mes')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Ajuste por sede' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Retirar recargo/ })).not.toBeInTheDocument();
  expect(global.fetch.mock.calls.some(([, options]) => options?.method === 'PATCH' || options?.method === 'DELETE')).toBe(false);
});

test.each([[3, 17], [0, 14]])('editor separa la base del recargo de %s y anticipa el total %s', async (recargo, total) => {
  prepararMensualidadEditable(recargo);
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Editar mensualidad', exact: true }));
  const campo = screen.getByRole('spinbutton', { name: 'Monto base sin recargo (USD)' });
  expect(campo).toHaveValue(15);
  const alcance = screen.getByRole('note', { name: 'Alcance del ajuste' });
  expect(alcance).toHaveTextContent('Solo se modifica el monto base');
  expect(alcance).toHaveTextContent('Retirar recargo');
  expect(campo).toHaveAccessibleDescription('El recargo se conserva y se suma a la base. Para quitarlo, usa Retirar recargo en el detalle de la mensualidad.');
  const actual = screen.getByRole('group', { name: 'Desglose actual' });
  expect(actual).toHaveTextContent('Base actual');
  expect(actual).toHaveTextContent(`$${(15 + recargo).toFixed(2)} USD`);
  fireEvent.change(campo, { target: { value: '14' } });
  const preview = screen.getByRole('group', { name: 'Vista previa al guardar' });
  expect(within(preview).getByText('Total final').nextElementSibling).toHaveTextContent(`$${total.toFixed(2)} USD`);
  expect(within(preview).getByText('Recargo').nextElementSibling).toHaveTextContent(`$${recargo.toFixed(2)} USD`);
  fireEvent.change(screen.getByRole('textbox', { name: /Nota del cambio/ }), { target: { value: '  Ajuste de base  ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios', exact: true }));
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/mensualidades\/m1$/),
    expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ monto_sin_recargo_usd: 14, nota: 'Ajuste de base' }) })));
});

test('editor permite cerrar desde el titulo sin guardar y limpia el formulario', async () => {
  prepararMensualidadEditable();
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Editar mensualidad', exact: true }));
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Monto base sin recargo (USD)' }), { target: { value: '14' } });
  fireEvent.change(screen.getByRole('textbox', { name: /Nota del cambio/ }), { target: { value: 'Cambio sin guardar' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar edición de mensualidad' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(global.fetch.mock.calls.some(([, options]) => options?.method === 'PATCH')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Editar mensualidad', exact: true }));
  expect(screen.getByRole('spinbutton', { name: 'Monto base sin recargo (USD)' })).toHaveValue(15);
  expect(screen.getByRole('textbox', { name: /Nota del cambio/ })).toHaveValue('');
});

test('editor no presenta un total valido sin base y explica la exoneracion completa', async () => {
  prepararMensualidadEditable();
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Editar mensualidad', exact: true }));
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Monto base sin recargo (USD)' }), { target: { value: '' } });
  expect(screen.getByRole('button', { name: 'Guardar cambios', exact: true })).toBeDisabled();
  expect(screen.getByRole('group', { name: 'Vista previa al guardar' })).toHaveTextContent('Ingresa un monto base valido');
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Monto base sin recargo (USD)' }), { target: { value: '14' } });
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Estatus' }));
  fireEvent.click(screen.getByRole('option', { name: 'Exonerado', exact: true }));
  const preview = screen.getByRole('group', { name: 'Vista previa al guardar' });
  expect(within(preview).getByText('Total final').nextElementSibling).toHaveTextContent('$0.00 USD');
  expect(screen.getByRole('note', { name: 'Alcance del ajuste' })).toHaveTextContent('La exoneracion anula el monto base y el recargo');
});

test.each([false, true])('muestra en la confirmacion los pagos en conflicto (agrupado: %s)', async (esAgrupado) => {
  agrupado = esAgrupado;
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => (
    options.method === 'PATCH' && url.endsWith('/confirmar')
      ? { ok: false, status: 409, json: async () => ({ error: 'La referencia coincide con otro pago ya confirmado.',
        conflictos: [{ pago_id: 'p2', registro_tipo: 'mensualidades', alumno: 'Ángel Atleta',
          contexto: 'Mensualidades (confirmado previamente)' }] }) }
      : original(url, options)
  ));
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  fireEvent.click(await screen.findByRole('button', { name: esAgrupado ? 'Confirmar pago agrupado' : 'Confirmar mensualidad', exact: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Si, confirmar' }));
  const alerta = (await screen.findByText(/Ángel Atleta/)).closest('[role="alert"]');
  expect(alerta).toHaveTextContent('Ángel Atleta');
  expect(alerta).toHaveTextContent('Mensualidades (confirmado previamente)');
  expect(screen.getByRole('button', { name: 'Si, confirmar' })).toBeEnabled();
});

test('eliminacion definitiva exige motivo y lo envia al servidor', async () => {
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar mensualidad', exact: true }));
  const confirmar = screen.getByRole('button', { name: 'Eliminar', exact: true });
  expect(confirmar).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: /Motivo de eliminaci/ }), { target: { value: '  Cobro no corresponde  ' } });
  fireEvent.click(confirmar);
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/mensualidades\/m1$/),
    expect.objectContaining({ method: 'DELETE', body: JSON.stringify({ motivo: 'Cobro no corresponde' }),
      headers: expect.objectContaining({ 'Content-Type': 'application/json' }) })));
});

test('eliminacion definitiva conserva motivo y muestra error si hay pagos vinculados', async () => {
  errorRetiro = true;
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar mensualidad', exact: true }));
  fireEvent.change(screen.getByRole('textbox', { name: /Motivo de eliminaci/ }), { target: { value: 'Cobro no corresponde' } });
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar', exact: true }));
  expect(await screen.findByText('El grupo cambio. Actualiza el detalle.')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: /Motivo de eliminaci/ })).toHaveValue('Cobro no corresponde');
});

test('archivo de eliminadas muestra motivo, responsable, periodo e identificador original', async () => {
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options) => url.includes('/mensualidades/eliminadas')
    ? { ok: true, json: async () => ({ pagina: 1, total: 1, registros: [{ _id: 'archivo-qa', alumno_nombre: 'Roberto QA',
      mes: 8, anio: 2026, motivo: 'Cobro no corresponde', actor_nombre: 'Administracion QA', actor_rol: 'admin',
      createdAt: '2026-11-03T15:00:00Z', mensualidad_original: { _id: 'cuota-agosto', monto_esperado: 20, estatus: 'Insolvente' } }] }) }
    : original(url, options));
  render(<Mensualidades />);
  fireEvent.click(screen.getByRole('button', { name: 'Mensualidades eliminadas' }));
  expect(await screen.findByText('Roberto QA')).toBeInTheDocument();
  expect(screen.getByText('Cobro no corresponde')).toBeInTheDocument();
  const registro = screen.getByRole('article', { name: 'Mensualidad eliminada de Roberto QA' });
  expect(within(registro).getByText('Agosto 2026')).toBeInTheDocument();
  expect(within(registro).getByText(/\$20.00/)).toBeInTheDocument();
  expect(within(registro).getByText('Estado anterior')).toBeInTheDocument();
  expect(screen.getByText(/Administracion QA/)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Referencia de auditoría'));
  expect(within(registro).getByText(/cuota-agosto/)).toBeInTheDocument();
  expect(within(registro).getByText(/archivo-qa/)).toBeInTheDocument();
});

test.each([['Octubre', '10'], ['Todos', null]])('archivo aplica el filtro de mes %s', async (opcion, mes) => {
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options) => url.includes('/mensualidades/eliminadas')
    ? { ok: true, json: async () => ({ pagina: 1, total: 0, registros: [] }) } : original(url, options));
  render(<Mensualidades />);
  await screen.findByRole('button', { name: 'Ver detalle' });
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Mes', exact: true }));
  fireEvent.click(await screen.findByRole('option', { name: opcion, exact: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Mensualidades eliminadas' }));
  expect(await screen.findByText('Sin mensualidades eliminadas')).toBeInTheDocument();
  const [url] = global.fetch.mock.calls.find(([ruta]) => ruta.includes('/mensualidades/eliminadas'));
  const params = new URLSearchParams(url.split('?')[1]);
  expect(params.get('mes')).toBe(mes);
  expect(within(screen.getByRole('dialog')).getAllByText(new RegExp(mes ? 'Octubre' : 'Todos los meses'))).toHaveLength(2);
});

test('archivo conserva mes al pasar de pagina y pagina desde uno al reabrir', async () => {
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options) => url.includes('/mensualidades/eliminadas')
    ? { ok: true, json: async () => ({ pagina: Number(new URLSearchParams(url.split('?')[1]).get('pagina')), total: 26, registros: [] }) }
    : original(url, options));
  render(<Mensualidades />);
  await screen.findByRole('button', { name: 'Ver detalle' });
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Mes', exact: true }));
  fireEvent.click(await screen.findByRole('option', { name: 'Octubre', exact: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Mensualidades eliminadas' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Página siguiente' }));
  await waitFor(() => expect(global.fetch.mock.calls.some(([ruta]) => ruta.includes('/eliminadas?pagina=2&mes=10'))).toBe(true));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Cerrar', exact: true })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar', exact: true }));
  fireEvent.click(await screen.findByRole('button', { name: 'Mensualidades eliminadas' }));
  await waitFor(() => expect(global.fetch.mock.calls.filter(([ruta]) => ruta.includes('/eliminadas?pagina=1&mes=10'))).toHaveLength(2));
});

test('archivo de eliminadas oculta el acceso sin permiso de gestion', async () => {
  hasPermission.mockReturnValue(false);
  render(<Mensualidades />);
  await screen.findByRole('button', { name: 'Ver detalle' });
  expect(screen.queryByRole('button', { name: 'Mensualidades eliminadas' })).not.toBeInTheDocument();
});

test('reporte de pagos utiliza el mes seleccionado y se deshabilita con Todos', async () => {
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options) => url.includes('/reporte-pagos?')
    ? { ok: true, json: async () => ({ cuotas_del_mes: [], pagos: [], habitos: [], periodos_habito: [], resumen: { pagos: 0 } }) }
    : original(url, options));
  render(<Mensualidades />);
  await screen.findByRole('button', { name: 'Ver detalle' });
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Mes', exact: true }));
  fireEvent.click(await screen.findByRole('option', { name: 'Octubre', exact: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Reporte de pagos', exact: true }));
  expect(await screen.findByText('No hay cuotas para esta selección.')).toBeInTheDocument();
  expect(global.fetch.mock.calls.find(([url]) => url.includes('/reporte-pagos?'))[0]).toContain('mes=10');
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar reporte' }));
  await screen.findByRole('button', { name: 'Reporte de pagos', exact: true });
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Mes', exact: true }));
  fireEvent.click(await screen.findByRole('option', { name: 'Todos', exact: true }));
  expect(screen.getByRole('button', { name: 'Reporte de pagos', exact: true })).toBeDisabled();
});

test('sin permiso de consulta no ofrece reporte de pagos', async () => {
  hasPermission.mockImplementation((permiso) => permiso !== 'mensualidades.view');
  render(<Mensualidades />);
  await screen.findByRole('button', { name: 'Ver detalle' });
  expect(screen.queryByRole('button', { name: 'Reporte de pagos', exact: true })).not.toBeInTheDocument();
});

test('abre por identificador el detalle de una mensualidad de otro periodo', async () => {
  mockSedeSeleccionada = { _id: 'otra-sede' };
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options) => url.includes('/api/mensualidades') && !options?.method
    ? { ok: true, json: async () => [
      { _id: 'm1', id_alumno: { _id: 'a1', nombres: 'Ana', apellidos: 'Raga' },
        mes: 2, anio: 2020, monto_esperado: 14, estatus: 'En revision' },
      { _id: 'm2', id_alumno: { _id: 'a2', nombres: 'Otra', apellidos: 'Persona' },
        mes: 2, anio: 2020, monto_esperado: 14, estatus: 'En revision' }
    ] } : original(url, options));
  render(<Mensualidades />, '/mensualidades?id_mensualidad=m1');
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(
    expect.stringMatching(/\/api\/pagos\/m1$/), expect.any(Object)));
  expect(await screen.findByText(/Detalle del pago -/)).toBeInTheDocument();
  expect(screen.getByText(/Mostrando la mensualidad solicitada/)).toBeInTheDocument();
  expect(screen.queryByText('Otra')).not.toBeInTheDocument();
  const [url] = global.fetch.mock.calls.find(([ruta]) => ruta.includes('/api/mensualidades'));
  expect(new URL(url, 'http://localhost').searchParams.get('id_mensualidad')).toBe('m1');
  expect(new URL(url, 'http://localhost').searchParams.has('mes')).toBe(false);
  expect(new URL(url, 'http://localhost').searchParams.has('id_sede')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: /Cerrar detalle/i }));
  await waitFor(() => expect(screen.queryByText(/Detalle del pago -/)).not.toBeInTheDocument());
});

test('avisa cuando la mensualidad solicitada ya no existe', async () => {
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options) => url.includes('/api/mensualidades') && !options?.method
    ? { ok: true, json: async () => [] } : original(url, options));
  render(<Mensualidades />, '/mensualidades?id_mensualidad=m1');
  expect(await screen.findByText(/No se encontró la mensualidad solicitada/)).toBeInTheDocument();
  expect(global.fetch.mock.calls.some(([url]) => url.includes('/api/pagos/m1'))).toBe(false);
});

test('desde billeteras filtra al alumno exacto y todos los meses, y permite limpiar la seleccion', async () => {
  const anio = new Date().getFullYear();
  const cuotas = [
    { _id: 'seleccionada-enero', id_alumno: { _id: 'a1', nombres: 'Ana', apellidos: 'Raga', categoria: 'Alumno seleccionado' },
      mes: 1, anio, monto_esperado: 10, estatus: 'Pendiente' },
    { _id: 'seleccionada-julio', id_alumno: { _id: 'a1', nombres: 'Ana', apellidos: 'Raga', categoria: 'Alumno seleccionado' },
      mes: 7, anio, monto_esperado: 10, estatus: 'Pendiente' },
    { _id: 'homonima', id_alumno: { _id: 'a2', nombres: 'Ana', apellidos: 'Raga', categoria: 'Alumna homonima' },
      mes: 3, anio, monto_esperado: 10, estatus: 'Pendiente' }
  ];
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options) => url.includes('/api/mensualidades')
    ? { ok: true, json: async () => cuotas } : original(url, options));
  render(<Mensualidades />, '/mensualidades?id_alumno=a1&alumno=Ana+Raga&mes=todos');
  expect(screen.getByRole('combobox', { name: 'Mes', exact: true })).toHaveTextContent('Todos');
  expect(screen.getByRole('textbox', { name: 'Alumno o código de pago' })).toHaveValue('Ana Raga');
  expect(await screen.findAllByText('Alumno seleccionado')).toHaveLength(2);
  expect(screen.queryByText('Alumna homonima')).not.toBeInTheDocument();
  expect(within(screen.getByRole('table')).getByText('Enero')).toBeInTheDocument();
  expect(within(screen.getByRole('table')).getByText('Julio')).toBeInTheDocument();
  const [url] = global.fetch.mock.calls.find(([ruta]) => ruta.includes('/api/mensualidades'));
  const params = new URL(url, 'http://localhost').searchParams;
  expect(params.get('id_alumno')).toBe('a1');
  expect(params.has('mes')).toBe(false);
  fireEvent.change(screen.getByRole('textbox', { name: 'Alumno o código de pago' }), { target: { value: '' } });
  expect(await screen.findByText('Alumna homonima')).toBeInTheDocument();
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(
    expect.stringMatching(/\/api\/mensualidades$/), expect.any(Object)));
});

test('desde el dashboard consulta revisiones de recargo de todos los meses y permite abrir su detalle', async () => {
  render(<Mensualidades />, '/mensualidades?revision_recargo=true');
  expect(screen.getByRole('checkbox', { name: 'Solicitudes de revisión de recargo.' })).toBeChecked();
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  expect(await screen.findByRole('button', { name: 'Retirar recargos del grupo' })).toBeInTheDocument();
  const [url] = global.fetch.mock.calls.find(([ruta]) => ruta.includes('/api/mensualidades'));
  expect(url).toContain('revision_recargo=true');
  expect(url).not.toContain('mes=');
});

test('activar revision de recargo limpia el mes y desactivarla recupera la consulta normal', async () => {
  render(<Mensualidades />);
  await screen.findByRole('button', { name: 'Ver detalle' });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Solicitudes de revisión de recargo.' }));
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(
    expect.stringMatching(/mensualidades\?revision_recargo=true$/), expect.any(Object)));
  global.fetch.mockClear();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Solicitudes de revisión de recargo.' }));
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(
    expect.stringMatching(/\/api\/mensualidades$/), expect.any(Object)));
});

test('separa total generado, ajustes, monto a pagar y saldo a favor en las columnas', async () => {
  render(<Mensualidades />);
  await screen.findByRole('button', { name: 'Ver detalle' });
  expect(screen.getAllByRole('columnheader').map((celda) => celda.textContent)).toEqual([
    'ALUMNO', 'CATEGORIA', 'MES', 'TOTAL GENERADO', 'AJUSTES APLICADOS',
    'MONTO A PAGAR', 'SALDO A FAVOR', 'ESTADO', 'ACCIONES'
  ]);
  const fila = screen.getByText('Ana Raga').closest('tr');
  const celdas = within(fila).getAllByRole('cell');
  expect(celdas[3]).toHaveTextContent('$14.00');
  expect(celdas[3]).toHaveTextContent('Base $10.00 + recargo $4.00');
  expect(celdas[4]).toHaveTextContent('Saldo a favor usado: $0.00');
  expect(celdas[5]).toHaveTextContent('$14.00');
  expect(celdas[6]).toHaveTextContent('No disponible');
});

test('administracion distingue el saldo previsto del usado y el pendiente neto', async () => {
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => {
    const respuesta = await original(url, options);
    if (!url.includes('/api/mensualidades') || options.method) return respuesta;
    const [mensualidad] = await respuesta.json();
    return { ok: true, json: async () => [{ ...mensualidad, monto_base: 15, monto_esperado: 18,
      recargo_aplicado_usd: 3, credito_aplicado: 0, total_pagado: 0,
      credito_a_aplicar: 3, saldo_a_favor_disponible: 3, estatus: 'Insolvente' }] };
  });
  render(<Mensualidades />);
  await screen.findByRole('button', { name: 'Ver detalle' });
  const celdas = within(screen.getByText('Ana Raga').closest('tr')).getAllByRole('cell');
  expect(celdas[3]).toHaveTextContent('$18.00');
  expect(celdas[4]).toHaveTextContent('Saldo a favor usado: $0.00');
  expect(celdas[4]).toHaveTextContent('Saldo a favor previsto: $3.00 (sin aplicar)');
  expect(celdas[5]).toHaveTextContent('$18.00');
  expect(celdas[5]).toHaveTextContent('Pendiente tras saldo previsto: $15.00');
});

test.each([
  { monto_inscripcion: 25, monto_primera_mensualidad: 15 },
  { monto_reingreso: 25, monto_mensualidad_reingreso: 15 }
])('inscripciones conserva las columnas nuevas y muestra solo su concepto: %j', async (importes) => {
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => {
    const respuesta = await original(url, options);
    if (!url.includes('/api/mensualidades/inscripciones') || options.method) return respuesta;
    const [mensualidad] = await respuesta.json();
    return { ok: true, json: async () => [{ ...mensualidad, ...importes, monto_base: 40,
      monto_esperado: 35, recargo_aplicado_usd: 3, credito_aplicado: 5,
      ajuste_extraordinario: 3, saldo_a_favor_restante: 2, saldo_a_favor_provisional: 1 }] };
  });
  render(<Mensualidades viewMode="inscripciones" />, '/inscripciones');
  const abrirDetalle = await screen.findByRole('button', { name: 'Ver detalle mixto' });
  expect(screen.getAllByRole('columnheader').map(celda => celda.textContent)).toEqual([
    'ALUMNO', 'CATEGORIA', 'MES', 'TOTAL GENERADO', 'AJUSTES APLICADOS',
    'MONTO A PAGAR', 'SALDO A FAVOR', 'ESTADO', 'ACCIONES'
  ]);
  const celdas = within(screen.getByText('Ana Raga').closest('tr')).getAllByRole('cell');
  expect(celdas[3]).toHaveTextContent('$25.00');
  expect(celdas[3]).toHaveTextContent('Solo inscripción o reingreso, sin mensualidad.');
  expect(celdas[4]).toHaveTextContent('Consultar detalle');
  expect(celdas[5]).toHaveTextContent('$25.00');
  expect(celdas[3]).not.toHaveTextContent('$43.00');
  expect(celdas[5]).not.toHaveTextContent('$35.00');
  expect(celdas[6]).toHaveTextContent('$2.00');
  expect(celdas[6]).toHaveTextContent('En revisión: $1.00');
  expect(screen.queryByRole('button', { name: 'Editar mensualidad' })).not.toBeInTheDocument();
  fireEvent.click(abrirDetalle);
  const resumen = await screen.findByRole('group', { name: 'Resumen de la cuota' });
  expect(within(resumen).getByText('TOTAL GENERADO').nextElementSibling).toHaveTextContent('$43.00');
  expect(within(resumen).getByText('MONTO A PAGAR').nextElementSibling).toHaveTextContent('$35.00');
});

test('inscripciones en movil muestra solo su concepto y no inventa saldo restante', async () => {
  const originalMatchMedia = window.matchMedia;
  window.matchMedia = jest.fn((query) => ({ matches: query.includes('max-width'), media: query, onchange: null,
    addListener: jest.fn(), removeListener: jest.fn(), addEventListener: jest.fn(),
    removeEventListener: jest.fn(), dispatchEvent: jest.fn() }));
  try {
    const original = global.fetch.getMockImplementation();
    global.fetch.mockImplementation(async (url, options = {}) => {
      const respuesta = await original(url, options);
      if (!url.includes('/api/mensualidades/inscripciones') || options.method) return respuesta;
      const [mensualidad] = await respuesta.json();
      return { ok: true, json: async () => [{ ...mensualidad, monto_inscripcion: 25,
        monto_primera_mensualidad: 15, monto_base: 40, monto_esperado: 43,
        recargo_aplicado_usd: 3, saldo_a_favor_generado: 9 }] };
    });
    render(<Mensualidades viewMode="inscripciones" />, '/inscripciones');
    expect((await screen.findByText('Total generado:')).parentElement).toHaveTextContent('$25.00');
    expect(screen.getByText('Solo inscripción o reingreso, sin mensualidad.')).toBeVisible();
    expect(screen.getByText('Monto a pagar:').parentElement).toHaveTextContent('$25.00');
    expect(screen.queryByText(/\$43\.00/)).not.toBeInTheDocument();
    expect(screen.getByText('Saldo a favor restante tras esta cuota:').parentElement).toHaveTextContent('No disponible');
  } finally {
    window.matchMedia = originalMatchMedia;
  }
});

test('inscripciones informa importes invalidos en vez de mostrar un resumen incorrecto', async () => {
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => {
    const respuesta = await original(url, options);
    if (!url.includes('/api/mensualidades/inscripciones') || options.method) return respuesta;
    const [mensualidad] = await respuesta.json();
    return { ok: true, json: async () => [{ ...mensualidad, monto_inscripcion: 25, monto_esperado: null }] };
  });
  render(<Mensualidades viewMode="inscripciones" />, '/inscripciones');
  expect(await screen.findByRole('alert')).toHaveTextContent('No se puede calcular el resumen');
});

test.each([false, true])('muestra la cuota y advierte el saldo negativo en tabla y detalle (móvil: %s)', async (movil) => {
  const originalMatchMedia = window.matchMedia;
  if (movil) {
    window.matchMedia = jest.fn((query) => ({ matches: query.includes('max-width'), media: query, onchange: null,
      addListener: jest.fn(), removeListener: jest.fn(), addEventListener: jest.fn(),
      removeEventListener: jest.fn(), dispatchEvent: jest.fn() }));
  }
  try {
    const original = global.fetch.getMockImplementation();
    global.fetch.mockImplementation(async (url, options = {}) => {
      const respuesta = await original(url, options);
      if (!url.includes('/api/mensualidades') || options.method) return respuesta;
      const [mensualidad] = await respuesta.json();
      return { ok: true, json: async () => [{ ...mensualidad, saldo_a_favor_disponible: -3 }] };
    });
    render(<Mensualidades />);
    const nombre = await screen.findByText('Ana Raga');
    const listado = nombre.closest(movil ? '.MuiPaper-root' : 'tr');
    expect(listado).toHaveTextContent('$14.00');
    expect(within(listado).getByRole('alert')).toHaveTextContent('Saldo a favor disponible negativo (-3.00)');
    fireEvent.click(within(listado).getByRole('button', { name: 'Ver detalle' }));
    const resumen = await screen.findByRole('group', { name: 'Resumen de la cuota' });
    expect(within(resumen).getByText('TOTAL GENERADO').nextElementSibling).toHaveTextContent('$14.00');
    expect(within(resumen).getByText('MONTO A PAGAR').nextElementSibling).toHaveTextContent('$14.00');
    expect(within(resumen).getByRole('alert')).toHaveTextContent('Saldo a favor disponible negativo (-3.00)');
  } finally {
    window.matchMedia = originalMatchMedia;
  }
});

test('mensualidades en movil no convierte pagos desconocidos en cero deuda', async () => {
  const originalMatchMedia = window.matchMedia;
  window.matchMedia = jest.fn((query) => ({ matches: query.includes('max-width'), media: query, onchange: null,
    addListener: jest.fn(), removeListener: jest.fn(), addEventListener: jest.fn(),
    removeEventListener: jest.fn(), dispatchEvent: jest.fn() }));
  try {
    const original = global.fetch.getMockImplementation();
    global.fetch.mockImplementation(async (url, options = {}) => {
      const respuesta = await original(url, options);
      if (!url.includes('/api/mensualidades') || options.method) return respuesta;
      const [mensualidad] = await respuesta.json();
      return { ok: true, json: async () => [{ ...mensualidad, total_pagado: undefined }] };
    });
    render(<Mensualidades />);
    expect(await screen.findByText((_, element) => element.tagName === 'P'
      && element.textContent === 'Pagos aplicados: No disponible')).toBeVisible();
    expect(screen.getByText((_, element) => element.tagName === 'P'
      && element.textContent === 'Pendiente: No disponible')).toBeVisible();
  } finally {
    window.matchMedia = originalMatchMedia;
  }
});

test.each([
  [{ monto_inscripcion: 25, monto_primera_mensualidad: 15 }, 'Monto de inscripcion', 'Monto de primera mensualidad'],
  [{ monto_reingreso: 25, monto_mensualidad_reingreso: 15 }, 'Monto de reingreso', 'Monto de mensualidad de reingreso']
])('muestra la base mensual en tabla y el desglose de %j en detalle', async (importes, etiquetaCargo, etiquetaMensualidad) => {
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => {
    const respuesta = await original(url, options);
    if (!url.includes('/api/mensualidades') || options.method) return respuesta;
    const [mensualidad] = await respuesta.json();
    return { ok: true, json: async () => [{ ...mensualidad, ...importes, monto_base: 40,
      monto_esperado: 43, recargo_aplicado_usd: 3 }] };
  });
  render(<Mensualidades />);
  const abrirDetalle = await screen.findByRole('button', { name: 'Ver detalle' });
  const celdas = within(screen.getByText('Ana Raga').closest('tr')).getAllByRole('cell');
  expect(celdas[3].firstChild).toHaveTextContent('$15.00');
  expect(celdas[3]).toHaveTextContent('Base mensual registrada, sin inscripción o reingreso ni recargo.');
  expect(celdas[3]).not.toHaveTextContent('$40.00');
  expect(celdas[5]).toHaveTextContent('$15.00');
  expect(celdas[5]).not.toHaveTextContent('$43.00');
  fireEvent.click(abrirDetalle);
  const resumen = await screen.findByRole('group', { name: 'Resumen de la cuota' });
  expect(within(resumen).getByText('TOTAL GENERADO').nextElementSibling).toHaveTextContent('$43.00');
  expect(resumen).toHaveTextContent(importes.monto_inscripcion ? 'Inscripción: $25.00 USD' : 'Reingreso: $25.00 USD');
  expect(resumen).toHaveTextContent('Mensualidad: $15.00 USD');
  expect(resumen).toHaveTextContent('Recargo: $3.00');
  expect(screen.getByRole('group', { name: 'Desglose de recargo' })).toHaveTextContent('+$3.00 USD');
  const desglose = screen.getByRole('group', { name: 'Resumen de pagos' });
  expect(desglose).toHaveTextContent(importes.monto_inscripcion
    ? 'Desglose de inscripción y mensualidad' : 'Desglose de reingreso y mensualidad');
  expect(within(desglose).getByText(etiquetaCargo).nextElementSibling).toHaveTextContent('$25.00 USD');
  expect(within(desglose).getByText(etiquetaMensualidad).nextElementSibling).toHaveTextContent('$15.00 USD');
});

test('no inventa la base mensual si falta en una inscripcion', async () => {
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => {
    const respuesta = await original(url, options);
    if (!url.includes('/api/mensualidades') || options.method) return respuesta;
    const [mensualidad] = await respuesta.json();
    return { ok: true, json: async () => [{ ...mensualidad, monto_inscripcion: 25,
      monto_primera_mensualidad: null, monto_base: 40, monto_esperado: 40, recargo_aplicado_usd: 0 }] };
  });
  render(<Mensualidades />);
  const abrirDetalle = await screen.findByRole('button', { name: 'Ver detalle' });
  const celdas = within(screen.getByText('Ana Raga').closest('tr')).getAllByRole('cell');
  expect(celdas[3]).toHaveTextContent('No disponible');
  expect(celdas[5]).toHaveTextContent('No disponible');
  fireEvent.click(abrirDetalle);
  const resumen = await screen.findByRole('group', { name: 'Resumen de la cuota' });
  expect(resumen).toHaveTextContent('Inscripción: $25.00 USD');
  expect(resumen).toHaveTextContent('Mensualidad: No disponible');
  const desglose = await screen.findByRole('group', { name: 'Resumen de pagos' });
  expect(within(desglose).getByText('Monto de primera mensualidad').nextElementSibling).toHaveTextContent('No disponible');
});

test.each([
  [{ es_inscripcion: true, monto_inscripcion: 25, monto_primera_mensualidad: 15 }, 'Inscripción'],
  [{ tipo_registro_inicial: 'reingreso', monto_reingreso: 25, monto_mensualidad_reingreso: 15 }, 'Reingreso'],
  [{ monto_inscripcion: 25, monto_primera_mensualidad: 15 }, 'Inscripción']
])('muestra el desglose de %s y oculta el recargo inexistente', async (datos, concepto) => {
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => {
    const respuesta = await original(url, options);
    if (!url.includes('/api/mensualidades') || options.method) return respuesta;
    const [mensualidad] = await respuesta.json();
    return { ok: true, json: async () => [{ ...mensualidad, ...datos, monto_base: 40, monto_esperado: 40,
      recargo_aplicado_usd: 0, aplica_recargo: false, fecha_aplicacion_recargo: null }] };
  });
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  const resumen = await screen.findByRole('group', { name: 'Resumen de la cuota' });
  expect(within(resumen).getByText('TOTAL GENERADO').nextElementSibling).toHaveTextContent('$40.00');
  expect(resumen).toHaveTextContent(`${concepto}: $25.00 USD`);
  expect(resumen).toHaveTextContent('Mensualidad: $15.00 USD');
  expect(resumen).not.toHaveTextContent('Recargo: $0.00');
  expect(screen.queryByRole('group', { name: 'Desglose de recargo' })).not.toBeInTheDocument();
  expect(screen.getByText('No hay recargo registrado para esta cuota.')).toBeVisible();
});

test('en movil muestra solo la base mensual de un reingreso', async () => {
  const originalMatchMedia = window.matchMedia;
  window.matchMedia = jest.fn((query) => ({ matches: query.includes('max-width'), media: query, onchange: null,
    addListener: jest.fn(), removeListener: jest.fn(), addEventListener: jest.fn(),
    removeEventListener: jest.fn(), dispatchEvent: jest.fn() }));
  try {
    const original = global.fetch.getMockImplementation();
    global.fetch.mockImplementation(async (url, options = {}) => {
      const respuesta = await original(url, options);
      if (!url.includes('/api/mensualidades') || options.method) return respuesta;
      const [mensualidad] = await respuesta.json();
      return { ok: true, json: async () => [{ ...mensualidad, monto_reingreso: 25,
        monto_mensualidad_reingreso: 15, monto_base: 40, monto_esperado: 40, recargo_aplicado_usd: 0 }] };
    });
    render(<Mensualidades />);
    expect((await screen.findByText('Total generado:')).parentElement).toHaveTextContent('$15.00');
    expect(screen.getByText('Sin inscripción o reingreso ni recargo.')).toBeVisible();
    expect(screen.getByText('Monto a pagar:').parentElement).toHaveTextContent('$15.00');
    expect(screen.queryByText(/\$40\.00/)).not.toBeInTheDocument();
  } finally {
    window.matchMedia = originalMatchMedia;
  }
});

function prepararResumenFinanciero({ descuento = 0, pagado = 0, credito = 12, disponible = 0, previsto = 0, revision = 0 } = {}) {
  agrupado = false;
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => {
    if (url.includes('/api/pagos/m1') && !options.method) {
      return { ok: true, json: async () => pagado > 0 ? [{ _id: 'p1', monto_pagado: pagado,
        monto_pagado_bs: pagado * 872.39, metodo_pago: 'Efectivo', fecha_pago: '2026-12-11' }] : [] };
    }
    const respuesta = await original(url, options);
    if (!url.includes('/api/mensualidades') || options.method) return respuesta;
    const [mensualidad] = await respuesta.json();
    return { ok: true, json: async () => [{ ...mensualidad, monto_base: 15,
      monto_esperado: 18 - descuento - credito, recargo_aplicado_usd: 3, ajuste_extraordinario: descuento,
      credito_aplicado: credito, total_pagado: pagado, estatus: revision > 0 ? 'En revision' : 'Abono',
      credito_en_revision: revision, pago_en_revision: false, saldo_a_favor_disponible: disponible,
      credito_a_aplicar: previsto, saldo_pendiente: Math.max(0, 18 - descuento - credito - pagado - previsto),
      historial_ediciones: [{ nota: 'Motivo registrado', fecha: '2026-12-01' }] }] };
  });
}

test('muestra el monto a pagar y el total registrado cuando hay excedente', async () => {
  prepararResumenFinanciero({ pagado: 10 });
  render(<Mensualidades />);
  await screen.findByRole('button', { name: 'Ver detalle' });
  const celdas = within(screen.getByText('Ana Raga').closest('tr')).getAllByRole('cell');
  expect(celdas[5].firstChild).toHaveTextContent('$6.00');
  expect(celdas[5]).toHaveTextContent('Total registrado: $10.00');
});

test('muestra cero a pagar cuando el saldo a favor cubre toda la cuota', async () => {
  prepararResumenFinanciero({ credito: 18 });
  render(<Mensualidades />);
  await screen.findByRole('button', { name: 'Ver detalle' });
  const celdas = within(screen.getByText('Ana Raga').closest('tr')).getAllByRole('cell');
  expect(celdas[5]).toHaveTextContent('$0.00');
});

test.each([[12, '$12.00'], [0, '$0.00'], [undefined, 'No disponible']])(
  'muestra el saldo historico restante %s sin confundirlo con el saldo actual o generado',
  async (restante, esperado) => {
    prepararResumenFinanciero({ disponible: 7 });
    const original = global.fetch.getMockImplementation();
    global.fetch.mockImplementation(async (url, options = {}) => {
      const respuesta = await original(url, options);
      if (!url.includes('/api/mensualidades') || options.method) return respuesta;
      const [mensualidad] = await respuesta.json();
      return { ok: true, json: async () => [{ ...mensualidad, saldo_a_favor_restante: restante,
        saldo_a_favor_generado: 50 }] };
    });
    render(<Mensualidades />);
    await screen.findByRole('button', { name: 'Ver detalle' });
    const celdas = within(screen.getByText('Ana Raga').closest('tr')).getAllByRole('cell');
    expect(celdas[6]).toHaveTextContent(esperado);
  }
);

test('en movil muestra el saldo usado sin signo negativo y el saldo restante de la cuota', async () => {
  const originalMatchMedia = window.matchMedia;
  window.matchMedia = jest.fn((query) => ({ matches: query.includes('max-width'), media: query, onchange: null,
    addListener: jest.fn(), removeListener: jest.fn(), addEventListener: jest.fn(),
    removeEventListener: jest.fn(), dispatchEvent: jest.fn() }));
  try {
    prepararResumenFinanciero({ disponible: 7 });
    const original = global.fetch.getMockImplementation();
    global.fetch.mockImplementation(async (url, options = {}) => {
      const respuesta = await original(url, options);
      if (!url.includes('/api/mensualidades') || options.method) return respuesta;
      const [mensualidad] = await respuesta.json();
      return { ok: true, json: async () => [{ ...mensualidad, saldo_a_favor_restante: 12,
        saldo_a_favor_provisional: 5 }] };
    });
    render(<Mensualidades />);
    expect((await screen.findByText(/Saldo a favor usado:/)).parentElement).toHaveTextContent('$12.00 (descontado de la cuota)');
    expect(screen.getByText(/Monto a pagar:/).parentElement).toHaveTextContent('$6.00');
    expect(screen.getByText(/Saldo a favor restante tras esta cuota:/).parentElement).toHaveTextContent('$12.00');
    expect(screen.getByText(/Saldo restante en revisión:/)).toHaveTextContent('$5.00');
  } finally {
    window.matchMedia = originalMatchMedia;
  }
});

test.each([[0, 0], [2, 1], [0, 6]])('card y tabla con descuento %s y pago %s', async (descuento, pagado) => {
  prepararResumenFinanciero({ descuento, pagado });
  render(<Mensualidades />);
  const abrirDetalle = await screen.findByRole('button', { name: 'Ver detalle' });
  const celdas = within(within(screen.getByRole('table')).getByText('Ana Raga').closest('tr')).getAllByRole('cell');
  fireEvent.click(abrirDetalle);
  const resumen = await screen.findByRole('group', { name: 'Resumen de la cuota' });
  const importe = titulo => within(resumen).getByText(titulo, { exact: true }).nextElementSibling;
  expect(importe('TOTAL GENERADO')).toHaveTextContent('$18.00');
  expect(resumen).toHaveTextContent('Base: $15.00 · Recargo: $3.00');
  expect(importe('SALDO A FAVOR APLICADO')).toHaveTextContent('$12.00');
  expect(importe('MONTO A PAGAR')).toHaveTextContent(`$${(6 - descuento).toFixed(2)}`);
  expect(resumen.textContent.indexOf('TOTAL GENERADO')).toBeLessThan(resumen.textContent.indexOf('SALDO A FAVOR APLICADO'));
  expect(resumen.textContent.indexOf('SALDO A FAVOR APLICADO')).toBeLessThan(resumen.textContent.indexOf('MONTO A PAGAR'));
  if (descuento > 0) expect(resumen).toHaveTextContent('Reducción: −$2.00');
  expect(screen.queryByRole('group', { name: 'Resumen financiero de la mensualidad' })).not.toBeInTheDocument();
  expect(celdas[3]).toHaveTextContent('$18.00');
  expect(celdas[4]).toHaveTextContent('Saldo a favor usado: $12.00');
  expect(celdas[4]).toHaveTextContent('Descontado de la cuota');
  expect(celdas[5].firstChild).toHaveTextContent(`$${(6 - descuento).toFixed(2)}`);
  const informacion = screen.getByRole('button', { name: 'Información adicional' });
  expect(informacion).toHaveAttribute('aria-expanded', 'true');
  expect(within(screen.getByRole('group', { name: 'Desglose de recargo' })).getByRole('button', { name: 'Retirar recargo', exact: true })).toBeVisible();
  expect(screen.getByText('Motivo registrado')).toBeVisible();
});

test('muestra el card de la cuota sin ajustes ni recargo', async () => {
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => {
    const respuesta = await original(url, options);
    if (!url.includes('/api/mensualidades') || options.method) return respuesta;
    const [mensualidad] = await respuesta.json();
    return { ok: true, json: async () => [{ ...mensualidad, monto_base: 15, monto_esperado: 15,
      credito_aplicado: 0, recargo_aplicado_usd: 0, ajuste_extraordinario: 0 }] };
  });
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  const resumen = await screen.findByRole('group', { name: 'Resumen de la cuota' });
  expect(resumen).toHaveTextContent('Base: $15.00 · Recargo: $0.00');
  expect(within(resumen).getByText('SALDO A FAVOR APLICADO').nextElementSibling).toHaveTextContent('$0.00');
  expect(within(resumen).getByText('MONTO A PAGAR').nextElementSibling).toHaveTextContent('$15.00');
});

test('informacion adicional se abre al entrar y al reabrir el detalle', async () => {
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  const informacion = await screen.findByRole('button', { name: 'Información adicional' });
  expect(informacion).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(informacion);
  expect(informacion).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(screen.getByRole('button', { name: /Cerrar detalle/i }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: 'Ver detalle' }));
  expect(await screen.findByRole('button', { name: 'Información adicional' })).toHaveAttribute('aria-expanded', 'true');
});

test.each([[0, 6], [2, 4]])('desglose de recargo separa base, saldo y total con descuento %s', async (descuento, total) => {
  prepararResumenFinanciero({ descuento, pagado: 1 });
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  const desglose = await screen.findByRole('group', { name: 'Desglose de recargo' });
  expect(within(desglose).getByRole('button', { name: 'Retirar recargo', exact: true })).toBeVisible();
  expect(within(desglose).getByText('Regla usada:')).toBeVisible();
  expect(within(desglose).getByText('Global')).toBeVisible();
  expect(within(desglose).getByText(/Fecha aplicada:/)).not.toHaveTextContent('No aplicado');
  expect(within(desglose).getByText('Monto base (sin recargo)').nextElementSibling).toHaveTextContent('$15.00 USD');
  expect(within(desglose).getByText('Recargo aplicado').nextElementSibling).toHaveTextContent('+$3.00 USD');
  expect(within(desglose).getByText('Total con recargo (antes de ajustes)').nextElementSibling).toHaveTextContent('$18.00 USD');
  expect(within(desglose).getByText('Saldo a favor aplicado').nextElementSibling).toHaveTextContent(/^\$12\.00 USD$/);
  expect(desglose).toHaveTextContent('El saldo a favor aplicado se descuenta de la cuota.');
  expect(within(desglose).getByText('Monto a pagar').nextElementSibling).toHaveTextContent(`$${total.toFixed(2)} USD`);
  if (descuento) expect(within(desglose).getByText('Descuento o reducción').nextElementSibling).toHaveTextContent('−$2.00 USD');
  expect(desglose).toHaveTextContent('antes de descontar pagos registrados');
});

test('desglose de recargo no inventa la base cuando no es verificable', async () => {
  prepararResumenFinanciero();
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => {
    const respuesta = await original(url, options);
    if (!url.includes('/api/mensualidades') || options.method) return respuesta;
    const [mensualidad] = await respuesta.json();
    return { ok: true, json: async () => [{ ...mensualidad, monto_base: undefined }] };
  });
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  const desglose = await screen.findByRole('group', { name: 'Desglose de recargo' });
  expect(within(desglose).getByText('Monto base (sin recargo)').nextElementSibling).toHaveTextContent('No disponible');
  expect(within(screen.getByRole('dialog')).getAllByText(/no se conserva un desglose original verificable/)).toHaveLength(1);
});

test.each(['Exento por reposo', 'Exonerado', 'Becado'])(
  'muestra %s sin repetir importes historicos desconocidos',
  async (estatus) => {
    agrupado = false;
    const original = global.fetch.getMockImplementation();
    global.fetch.mockImplementation(async (url, options = {}) => {
      if (url.includes('/api/pagos/m1')) return { ok: true, json: async () => [] };
      const respuesta = await original(url, options);
      if (!url.includes('/api/mensualidades') || options.method) return respuesta;
      const [mensualidad] = await respuesta.json();
      return { ok: true, json: async () => [{ ...mensualidad, estatus, monto_esperado: 0,
        recargo_aplicado_usd: 0, fecha_aplicacion_recargo: null, total_pagado: 0 }] };
    });
    render(<Mensualidades />);
    const abrirDetalle = await screen.findByRole('button', { name: 'Ver detalle' });
    const celdas = within(screen.getByText('Ana Raga').closest('tr')).getAllByRole('cell');
    expect(celdas[3]).toHaveTextContent('No disponible');
    expect(celdas[4]).not.toHaveTextContent('Exención:');
    expect(celdas[5]).toHaveTextContent('$0.00');
    fireEvent.click(abrirDetalle);
    const dialogo = await screen.findByRole('dialog');
    const resumen = within(dialogo).getByRole('group', { name: 'Resumen de la cuota' });
    expect(resumen).toHaveTextContent(estatus);
    expect(within(resumen).getByText('MONTO A PAGAR').nextElementSibling).toHaveTextContent('$0.00');
    expect(resumen).not.toHaveTextContent('Base: No disponible');
    expect(resumen).not.toHaveTextContent('Exoneración o exención: No disponible');
    expect(within(dialogo).getAllByText('El importe anterior de esta cuota exenta no está disponible.')).toHaveLength(1);
    expect(within(dialogo).queryByRole('group', { name: 'Desglose de recargo' })).not.toBeInTheDocument();
    expect(within(dialogo).getByText('No hay recargo vigente para esta cuota.')).toBeVisible();
  }
);

test('conserva el desglose historico verificable de una cuota exenta', async () => {
  agrupado = false;
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => {
    if (url.includes('/api/pagos/m1')) return { ok: true, json: async () => [] };
    const respuesta = await original(url, options);
    if (!url.includes('/api/mensualidades') || options.method) return respuesta;
    const [mensualidad] = await respuesta.json();
    return { ok: true, json: async () => [{ ...mensualidad, estatus: 'Exento por reposo',
      monto_base: 15, monto_esperado: 0, credito_aplicado: 12, recargo_aplicado_usd: 0,
      historial_ediciones: [{ anterior: { monto_esperado: 6, ajuste_extraordinario: 0 },
        nuevo: { estatus: 'Exento por reposo', monto_esperado: 0 } }] }] };
  });
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  const resumen = await screen.findByRole('group', { name: 'Resumen de la cuota' });
  expect(resumen).toHaveTextContent('Base: $15.00 · Recargo: $3.00');
  expect(resumen).toHaveTextContent('Exoneración o exención: $6.00');
  expect(screen.getByRole('group', { name: 'Desglose de recargo' })).toHaveTextContent('$18.00');
});

test('card distingue el saldo previsto y la revision del credito realmente aplicado', async () => {
  prepararResumenFinanciero({ credito: 2, revision: 2, disponible: 12, previsto: 12 });
  render(<Mensualidades />);
  const abrirDetalle = await screen.findByRole('button', { name: 'Ver detalle' });
  fireEvent.click(abrirDetalle);
  const resumen = await screen.findByRole('group', { name: 'Resumen de la cuota' });
  expect(within(resumen).getByText('SALDO A FAVOR APLICADO').nextElementSibling).toHaveTextContent('$2.00');
  expect(within(resumen).getByText('MONTO A PAGAR').nextElementSibling).toHaveTextContent('$16.00');
  expect(resumen).toHaveTextContent('Saldo previsto sin aplicar: $12.00');
  expect(resumen).toHaveTextContent('Del saldo aplicado, $2.00 está en revisión');
});

test('informa el fallo de pagos sin ocultar el monto de la cuota', async () => {
  prepararResumenFinanciero({ pagado: 2 });
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => url.includes('/api/pagos/m1')
    ? { ok: false, json: async () => ({ error: 'No se pudieron consultar los pagos.' }) }
    : original(url, options));
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  const resumen = await screen.findByRole('group', { name: 'Resumen de la cuota' });
  expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('No se pudieron consultar los pagos');
  expect(within(resumen).getByText('MONTO A PAGAR').nextElementSibling).toHaveTextContent('$6.00');
  expect(screen.queryByText('No hay información de pago registrada.')).not.toBeInTheDocument();
});

test.each([
  [{ monto_base: 10, monto_esperado: 14, recargo_aplicado_usd: 4 }, [10, 4, 14, 0, 14]],
  [{ monto_base: 10, monto_esperado: 10, recargo_aplicado_usd: 0 }, [10, 0, 10, 0, 10]],
  [{ monto_base: 15.52, monto_esperado: 19.52, recargo_aplicado_usd: 4 }, [15.52, 4, 19.52, 0, 19.52]],
  [{ monto_base: 15, monto_esperado: 6, recargo_aplicado_usd: 3, credito_aplicado: 12 }, [15, 3, 18, 12, 6]],
  [{ monto_base: 15, monto_esperado: 4, recargo_aplicado_usd: 3, credito_aplicado: 12, ajuste_extraordinario: 2 }, [15, 3, 18, 12, 4]],
  [{ monto_base: null, monto_esperado: 6, recargo_aplicado_usd: 3, credito_aplicado: 12 }, ['No disponible', 'No disponible', 18, 12, 6]],
  [{ monto_base: 15, monto_esperado: 0, recargo_aplicado_usd: 3, estatus: 'Exonerado' }, ['No disponible', 'No disponible', 'No disponible', 0, 0]]
])('exporta el desglose financiero de %j', async (importes, esperados) => {
  exportToExcel.mockClear();
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => {
    const respuesta = await original(url, options);
    if (!url.includes('/api/mensualidades')) return respuesta;
    const [mensualidad] = await respuesta.json();
    return { ok: true, json: async () => [{ ...mensualidad, ...importes }] };
  });
  render(<Mensualidades />);
  await screen.findByRole('button', { name: 'Ver detalle' });
  fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Aplicar' }));
  await waitFor(() => expect(exportToExcel).toHaveBeenCalledTimes(1));
  const [filas, , encabezados, opciones] = exportToExcel.mock.calls[0];
  expect(encabezados).toEqual([
    'Alumno', 'Representante', 'Categoria', 'Sede', 'Mes', 'Anio', 'Monto base', 'Recargo', 'Total generado',
    'Saldo a favor aplicado', 'Monto a pagar', 'Estado', 'Fecha de pago'
  ]);
  const columnasImporte = ['Monto base', 'Recargo', 'Total generado', 'Saldo a favor aplicado', 'Monto a pagar'];
  expect(columnasImporte.map(columna => filas[0][columna])).toEqual(esperados);
  expect(opciones.numberColumns).toEqual(columnasImporte);
  expect(opciones.numberFormat).toBe('#,##0.00');
});

test.each([
  ['inscripciones', { monto_inscripcion: 25, monto_primera_mensualidad: 15 }, 25],
  ['mensualidades', { monto_inscripcion: 25, monto_primera_mensualidad: 15 }, 15],
  ['inscripciones', { monto_reingreso: 25, monto_mensualidad_reingreso: 15 }, 25],
  ['mensualidades', { monto_reingreso: 25, monto_mensualidad_reingreso: 15 }, 15],
  ['mensualidades', { monto_inscripcion: 25, monto_primera_mensualidad: null }, 'No disponible']
])('Excel de %s conserva solo su concepto de %j', async (viewMode, importes, esperado) => {
  exportToExcel.mockClear();
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => {
    const respuesta = await original(url, options);
    if (!url.includes('/api/mensualidades') || options.method) return respuesta;
    const [mensualidad] = await respuesta.json();
    return { ok: true, json: async () => [{ ...mensualidad, ...importes,
      monto_base: 40, monto_esperado: 35, credito_aplicado: 5,
      ajuste_extraordinario: 3, recargo_aplicado_usd: 3 }] };
  });
  render(<Mensualidades viewMode={viewMode} />, `/${viewMode}`);
  await screen.findByRole('button', { name: viewMode === 'inscripciones' ? 'Ver detalle mixto' : 'Ver detalle' });
  fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Aplicar' }));
  await waitFor(() => expect(exportToExcel).toHaveBeenCalledTimes(1));
  const [filas] = exportToExcel.mock.calls[0];
  expect(filas[0]).toMatchObject({
    'Monto base': esperado, 'Total generado': esperado, 'Monto a pagar': esperado,
    Recargo: 'Consultar detalle', 'Saldo a favor aplicado': 'Consultar detalle'
  });
});

test('avisa y marca los importes no disponibles al exportar una mensualidad invalida', async () => {
  exportToExcel.mockClear();
  const alertMock = jest.spyOn(window, 'alert').mockImplementation(() => {});
  try {
    const original = global.fetch.getMockImplementation();
    global.fetch.mockImplementation(async (url, options = {}) => {
      const respuesta = await original(url, options);
      if (!url.includes('/api/mensualidades')) return respuesta;
      const [mensualidad] = await respuesta.json();
      return { ok: true, json: async () => [{ ...mensualidad, monto_esperado: null }] };
    });
    render(<Mensualidades />);
    await screen.findByRole('button', { name: 'Ver detalle' });
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar' }));
    await waitFor(() => expect(exportToExcel).toHaveBeenCalledTimes(1));
    expect(alertMock).toHaveBeenCalledWith(expect.stringContaining('No se pudieron calcular los importes de 1'));
    const [filas] = exportToExcel.mock.calls[0];
    expect(filas[0]).toMatchObject({
      'Monto base': 'No disponible', Recargo: 'No disponible', 'Total generado': 'No disponible',
      'Saldo a favor aplicado': 'No disponible', 'Monto a pagar': 'No disponible'
    });
  } finally {
    alertMock.mockRestore();
  }
});

test.each([
  ['Pagado', '2026-10-06T00:00:00.000Z', '2026-10-01', '06 oct 2026'],
  ['Pagado', null, '2026-10-01', '01 oct 2026'],
  ['Pagado', null, null, ''],
  ['Abono', '2026-10-06', '2026-10-01', ''],
  ['En revision', '2026-10-06', '2026-10-01', '']
])('exporta fecha de pago solo para %s: %s / %s', async (estatus, ultimaFecha, fechaLegacy, esperado) => {
  exportToExcel.mockClear();
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => {
    const respuesta = await original(url, options);
    if (!url.includes('/api/mensualidades')) return respuesta;
    const [mensualidad] = await respuesta.json();
    return { ok: true, json: async () => [{ ...mensualidad, estatus,
      fecha_ultimo_pago: ultimaFecha, fecha_pago: fechaLegacy }] };
  });
  render(<Mensualidades />);
  await screen.findByRole('button', { name: 'Ver detalle' });
  if (estatus === 'Pagado') {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Estado', exact: true }));
    fireEvent.click(await screen.findByRole('option', { name: 'Pagado', exact: true }));
  }
  fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Aplicar' }));
  await waitFor(() => expect(exportToExcel).toHaveBeenCalledTimes(1));
  const [filas, , encabezados] = exportToExcel.mock.calls[0];
  expect(encabezados).toContain('Fecha de pago');
  expect(filas).toHaveLength(1);
  expect(filas[0]).toMatchObject({ Estado: estatus, 'Fecha de pago': esperado });
});

test.each(['Todos', 'Pagado'])('Excel ordena por fecha de pago ascendente sin alterar la tabla con estado %s', async (estado) => {
  exportToExcel.mockClear();
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => {
    const respuesta = await original(url, options);
    if (!url.includes('/api/mensualidades')) return respuesta;
    const [mensualidad] = await respuesta.json();
    const registros = [
      { nombre: 'Ana', estatus: 'Pagado', fecha_ultimo_pago: '2026-11-15', fecha_pago: '2026-10-01' },
      { nombre: 'Bea', estatus: 'Pagado', fecha_pago: '2026-10-23' },
      { nombre: 'Caro', estatus: 'Pagado', fecha_ultimo_pago: '2026-11-05T00:00:00.000Z' },
      { nombre: 'Dani', estatus: 'Pagado', fecha_ultimo_pago: '2026-10-06' },
      { nombre: 'Eva', estatus: 'Pagado', fecha_ultimo_pago: '2025-12-31' },
      { nombre: 'Fabi', estatus: 'Pagado', fecha_ultimo_pago: '2026-10-06' },
      { nombre: 'Gaby', estatus: 'Pagado' },
      { nombre: 'Hana', estatus: 'Abono', fecha_ultimo_pago: '2025-01-01' }
    ];
    return { ok: true, json: async () => registros.map(({ nombre, ...pago }, index) => ({
      ...mensualidad, ...pago, _id: `m${index}`,
      id_alumno: { _id: `a${index}`, nombres: nombre, apellidos: 'Prueba' }
    })) };
  });
  render(<Mensualidades />);
  await screen.findByText('Hana Prueba');
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Estado', exact: true }));
  fireEvent.click(await screen.findByRole('option', { name: estado, exact: true }));
  const nombresTabla = () => screen.getAllByText(/^(Ana|Bea|Caro|Dani|Eva|Fabi|Gaby|Hana) Prueba$/)
    .map((nombre) => nombre.textContent.match(/(Ana|Bea|Caro|Dani|Eva|Fabi|Gaby|Hana) Prueba$/)[0]);
  const tablaAntes = nombresTabla();
  expect(tablaAntes).toEqual(
    ['Ana', 'Bea', 'Caro', 'Dani', 'Eva', 'Fabi', 'Gaby', ...(estado === 'Todos' ? ['Hana'] : [])].map((nombre) => `${nombre} Prueba`)
  );
  fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Aplicar' }));
  await waitFor(() => expect(exportToExcel).toHaveBeenCalledTimes(1));
  const [filas] = exportToExcel.mock.calls[0];
  expect(filas.map((fila) => [fila.Alumno, fila['Fecha de pago']])).toEqual([
    ['Eva Prueba', '31 dic 2025'],
    ['Dani Prueba', '06 oct 2026'],
    ['Fabi Prueba', '06 oct 2026'],
    ['Bea Prueba', '23 oct 2026'],
    ['Caro Prueba', '05 nov 2026'],
    ['Ana Prueba', '15 nov 2026'],
    ['Gaby Prueba', ''],
    ...(estado === 'Todos' ? [['Hana Prueba', '']] : [])
  ]);
  expect(nombresTabla()).toEqual(tablaAntes);
});

test.each(['Zelle', 'PayPal', 'Binance'])('detalle de %s muestra el monto real en divisa y no cero Bs', async (metodo) => {
  agrupado = false;
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => url.includes('/api/pagos/m1')
    ? { ok: true, json: async () => [{ _id: 'p1', monto_pagado: 24, monto_pagado_bs: 0,
      monto_esperado_usd: 24, metodo_pago: metodo, fecha_pago: '2026-10-21', referencia: 'TX-DIVISA-2026' }] }
    : original(url, options));
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  expect(await screen.findByRole('group', { name: 'Monto pagado (USD)' })).toHaveTextContent('$24.00 USD');
  expect(screen.getByRole('group', { name: 'Monto esperado (USD)' })).toHaveTextContent('$24.00 USD');
  expect(screen.queryByRole('group', { name: 'Monto pagado (Bs)' })).not.toBeInTheDocument();
  expect(screen.getByText('No aplica', { exact: true })).toBeInTheDocument();
});

test.each(['admin', 'admin_dos'])('registro administrativo de %s envia pago completo sin aplicar el saldo a favor disponible', async (rol) => {
  if (rol === 'admin_dos') configurarRolPersonalizado(true);
  agrupado = false;
  const fetchPrevio = global.fetch;
  global.fetch = jest.fn(async (url, options = {}) => {
    if (options.method === 'POST') return { ok: true, json: async () => ({ estatus: 'Pagado', credito_aplicado: 0 }) };
    if (url.includes('/api/pagos/m1')) return { ok: true, json: async () => [] };
    const respuesta = await fetchPrevio(url, options);
    if (!url.includes('/api/mensualidades')) return respuesta;
    const [mensualidad] = await respuesta.json();
    return { ok: true, json: async () => [{ ...mensualidad, estatus: 'Pendiente',
      credito_a_aplicar: 1.03, saldo_a_favor_disponible: 1.03, saldo_pendiente: 12.97 }] };
  });
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Registrar pago' }));
  await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'Monto a pagar' })).toBeEnabled());
  expect(screen.getByRole('spinbutton', { name: 'Monto a pagar' })).toHaveValue(14);
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /todo de pago$/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'Efectivo' }));
  fireEvent.click(screen.getByRole('button', { name: 'Registrar', exact: true }));
  await waitFor(() => expect(global.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(true));
  const [, options] = global.fetch.mock.calls.find(([, request]) => request?.method === 'POST');
  expect(options.body.get('credito_a_aplicar')).toBe('0');
  expect(options.body.get('monto_pagado')).toBe('14');
  expect(options.body.get('id_mensualidad')).toBe('m1');
});

function prepararRegistroAdministrativo() {
  agrupado = false;
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => {
    if (options.method === 'POST') return { ok: true, json: async () => ({ estatus: 'Pagado' }) };
    if (url.includes('/api/pagos/m1')) return { ok: true, json: async () => [] };
    const respuesta = await original(url, options);
    if (!url.includes('/api/mensualidades')) return respuesta;
    const [mensualidad] = await respuesta.json();
    return { ok: true, json: async () => [{ ...mensualidad, estatus: 'Pendiente' }] };
  });
}

async function seleccionarMonedaMonto(moneda) {
  const selector = screen.getByRole('combobox', { name: 'Moneda del monto' });
  await waitFor(() => expect(selector).not.toHaveAttribute('aria-disabled', 'true'));
  fireEvent.mouseDown(selector);
  fireEvent.click(await screen.findByRole('option', { name: moneda, exact: true }));
}

test.each(['admin', 'super_admin', 'admin_dos'])('registro administrativo de %s convierte Bs sin perder el importe al alternar monedas y omite telefono', async (rol) => {
  prepararRegistroAdministrativo();
  if (rol === 'admin_dos') configurarRolPersonalizado(true);
  else localStorage.setItem('rol', rol);
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Registrar pago' }));
  await seleccionarMonedaMonto('Bs');
  const monto = screen.getByRole('spinbutton', { name: 'Monto a pagar' });
  expect(monto).toHaveValue(12213.46);
  expect(screen.queryByLabelText('Telefono de pago')).not.toBeInTheDocument();
  fireEvent.change(monto, { target: { value: '100.01' } });
  await seleccionarMonedaMonto('USD');
  expect(monto).toHaveValue(0.11);
  await seleccionarMonedaMonto('Bs');
  expect(monto).toHaveValue(100.01);
  fireEvent.change(screen.getByLabelText('Referencia (mínimo 6 últimos dígitos)'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Registrar', exact: true }));
  await waitFor(() => expect(global.fetch.mock.calls.some(([, request]) => request?.method === 'POST')).toBe(true));
  const [, options] = global.fetch.mock.calls.find(([, request]) => request?.method === 'POST');
  expect(Number(options.body.get('monto_pagado'))).toBeCloseTo(100.01 / 872.39, 10);
  expect(options.body.get('monto_pagado_bs')).toBe('100.01');
  expect(options.body.get('telefono_pago')).toBeNull();
  expect(options.body.get('credito_a_aplicar')).toBe('0');
});

test.each([5, 30])('rol personalizado registra un monto editable de %s sin limitarlo al pendiente', async (monto) => {
  prepararRegistroAdministrativo();
  configurarRolPersonalizado(true);
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Registrar pago' }));
  const campo = screen.getByRole('spinbutton', { name: 'Monto a pagar' });
  await waitFor(() => expect(campo).toBeEnabled());
  expect(campo).not.toHaveAttribute('max');
  fireEvent.change(campo, { target: { value: String(monto) } });
  fireEvent.change(screen.getByLabelText('Referencia (mínimo 6 últimos dígitos)'), { target: { value: '123456' } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar', exact: true })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Registrar', exact: true }));
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/pagos$/),
    expect.objectContaining({ method: 'POST' })));
  const [, options] = global.fetch.mock.calls.find(([, request]) => request?.method === 'POST');
  expect(options.body.get('monto_pagado')).toBe(String(monto));
  expect(options.body.get('credito_a_aplicar')).toBe('0');
  expect(options.body.get('telefono_pago')).toBeNull();
});

test('registro administrativo actualiza la conversion al cambiar la fecha y bloquea el envio mientras carga', async () => {
  prepararRegistroAdministrativo();
  let resolverTasa;
  obtenerTasaOficialPorFecha.mockImplementation(fecha => fecha === '2026-11-12'
    ? new Promise(resolve => { resolverTasa = resolve; })
    : Promise.resolve(500));
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Registrar pago' }));
  await seleccionarMonedaMonto('Bs');
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Monto a pagar' }), { target: { value: '1000' } });
  fireEvent.change(screen.getByLabelText('¿Cuándo se realizó el pago?'), { target: { value: '2026-11-12' } });
  const registrar = screen.getByRole('button', { name: 'Registrar', exact: true });
  expect(registrar).toBeDisabled();
  await waitFor(() => expect(resolverTasa).toBeDefined());
  resolverTasa(1000);
  await waitFor(() => expect(registrar).toBeEnabled());
  expect(screen.getByRole('spinbutton', { name: 'Monto a pagar' })).toHaveValue(1000);
  expect(screen.getByText('Equivalente en USD: 1.00 USD')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Referencia (mínimo 6 últimos dígitos)'), { target: { value: '123456' } });
  fireEvent.click(registrar);
  await waitFor(() => expect(global.fetch.mock.calls.some(([, request]) => request?.method === 'POST')).toBe(true));
  const [, options] = global.fetch.mock.calls.find(([, request]) => request?.method === 'POST');
  expect(options.body.get('monto_pagado')).toBe('1');
  expect(options.body.get('monto_pagado_bs')).toBe('1000.00');
  expect(options.body.get('monto_esperado_bs')).toBe('14000.00');
  expect(options.body.get('fecha_pago')).toBe('2026-11-12');
});

test.each([
  ['admin', 'invalida'], ['admin', 'fallida'],
  ['admin_dos', 'invalida'], ['admin_dos', 'fallida']
])('registro administrativo de %s muestra una tasa %s y no envia el pago', async (rol, tipo) => {
  prepararRegistroAdministrativo();
  if (rol === 'admin_dos') configurarRolPersonalizado(true);
  if (tipo === 'invalida') obtenerTasaOficialPorFecha.mockResolvedValue(0);
  else obtenerTasaOficialPorFecha.mockRejectedValue(new Error('No se pudo consultar la tasa.'));
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Registrar pago' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/tasa/);
  expect(screen.getByRole('button', { name: 'Registrar', exact: true })).toBeDisabled();
  expect(screen.getByRole('combobox', { name: 'Moneda del monto' })).toHaveAttribute('aria-disabled', 'true');
  expect(global.fetch.mock.calls.some(([, request]) => request?.method === 'POST')).toBe(false);
});

test.each(['representante', 'admin_dos'])('registro de %s sin gestion conserva telefono y el monto en divisa sin selector', async (rol) => {
  prepararRegistroAdministrativo();
  if (rol === 'admin_dos') configurarRolPersonalizado(false);
  else localStorage.setItem('rol', rol);
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Registrar pago' }));
  expect(screen.getByLabelText('Telefono de pago')).toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: 'Moneda del monto' })).not.toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Monto a pagar' })).toHaveValue('14');
});

test.each(['Zelle', 'PayPal', 'Binance'])('registro administrativo con proveedor %s conserva referencia y no inventa monto en Bs', async (nombre) => {
  agrupado = false;
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => {
    if (options.method === 'POST') return { ok: true, json: async () => ({ estatus: 'Pagado', credito_aplicado: 0 }) };
    if (url.includes('/api/pagos/m1')) return { ok: true, json: async () => [] };
    const respuesta = await original(url, options);
    if (!url.includes('/api/mensualidades')) return respuesta;
    const [mensualidad] = await respuesta.json();
    return { ok: true, json: async () => [{ ...mensualidad, estatus: 'Pendiente' }] };
  });
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Registrar pago' }));
  await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'Monto a pagar' })).toBeEnabled());
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /todo de pago$/ }));
  fireEvent.click(await screen.findByRole('option', { name: nombre }));
  fireEvent.change(screen.getByLabelText('Referencia'), { target: { value: 'TX-ABC-2026' } });
  fireEvent.click(screen.getByRole('button', { name: 'Registrar', exact: true }));
  await waitFor(() => expect(global.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(true));
  const [, options] = global.fetch.mock.calls.find(([, params]) => params?.method === 'POST');
  expect(options.body.get('metodo_pago')).toBe(nombre);
  expect(options.body.get('referencia')).toBe('TX-ABC-2026');
  expect(options.body.get('monto_pagado')).toBe('14');
  expect(options.body.get('monto_pagado_bs')).toBeNull();
  expect(options.body.get('monto_esperado_bs')).toBeNull();
  expect(options.body.get('credito_a_aplicar')).toBe('0');
});

test('filtra por codigo agrupado completo o parcial y conserva la busqueda por alumno', async () => {
  const fetchPrevio = global.fetch;
  global.fetch = jest.fn(async (url, options) => {
    const respuesta = await fetchPrevio(url, options);
    if (!url.includes('/api/mensualidades')) return respuesta;
    const [original] = await respuesta.json();
    return { ok: true, json: async () => [
      original,
      { ...original, _id: 'm2', id_alumno: { _id: 'a2', nombres: 'Eva', apellidos: 'Raga' } },
      { ...original, _id: 'm3', id_alumno: { _id: 'a3', nombres: 'Luis', apellidos: 'Perez' },
        pago_agrupado: { ...original.pago_agrupado, id: 'g2', codigo: 'PA-OTRO' } },
      { ...original, _id: 'm4', id_alumno: { _id: 'a4', nombres: 'Maria', apellidos: 'Lopez' }, pago_agrupado: null }
    ] };
  });
  render(<Mensualidades />);
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Ver detalle' })).toHaveLength(4));
  const buscador = screen.getByRole('textbox', { name: 'Alumno o código de pago' });
  for (const codigo of [' PA-test ', 'test']) {
    fireEvent.change(buscador, { target: { value: codigo } });
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Ver detalle' })).toHaveLength(2));
    expect(screen.getByText('Ana Raga')).toBeInTheDocument();
    expect(screen.getByText('Eva Raga')).toBeInTheDocument();
    expect(screen.queryByText('Luis Perez')).not.toBeInTheDocument();
    expect(screen.queryByText('Maria Lopez')).not.toBeInTheDocument();
  }
  fireEvent.change(buscador, { target: { value: 'Raga Ana' } });
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Ver detalle' })).toHaveLength(1));
  expect(screen.getByText('Ana Raga')).toBeInTheDocument();
  fireEvent.change(buscador, { target: { value: 'PA-INEXISTENTE' } });
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Ver detalle' })).not.toBeInTheDocument());
  fireEvent.change(buscador, { target: { value: '' } });
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Ver detalle' })).toHaveLength(4));
});

test('filtra alumnos activos y de baja con criterios historicos y combina los demas filtros', async () => {
  const fetchPrevio = global.fetch;
  global.fetch = jest.fn(async (url, options) => {
    const respuesta = await fetchPrevio(url, options);
    if (!url.includes('/api/mensualidades')) return respuesta;
    const [original] = await respuesta.json();
    const alumnos = [
      { nombres: 'Activa', activo: true },
      { nombres: 'Historica' },
      { nombres: 'Retirada', dado_de_baja: true, activo: true },
      { nombres: 'Inactiva', activo: false },
      { nombres: 'Estado baja', estado: 'baja' },
      { nombres: 'Estado inactivo', estado: ' Inactivo ' }
    ];
    return { ok: true, json: async () => alumnos.map((alumno, index) => ({ ...original,
      _id: `m${index}`, id_alumno: { ...alumno, _id: `a${index}`, apellidos: 'Raga' },
      estatus: alumno.dado_de_baja ? 'Pagado' : 'En revision'
    })) };
  });
  render(<Mensualidades />);
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Ver detalle' })).toHaveLength(6));
  const filtro = screen.getByRole('combobox', { name: 'Estado del alumno' });
  fireEvent.mouseDown(filtro);
  fireEvent.click(await screen.findByRole('option', { name: 'Activos' }));
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Ver detalle' })).toHaveLength(2));
  expect(screen.getByText('Activa Raga')).toBeInTheDocument();
  expect(screen.getByText('Historica Raga')).toBeInTheDocument();
  fireEvent.mouseDown(filtro);
  fireEvent.click(await screen.findByRole('option', { name: 'De baja' }));
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Ver detalle' })).toHaveLength(4));
  expect(screen.queryByText('Activa Raga')).not.toBeInTheDocument();
  expect(screen.queryByText('Historica Raga')).not.toBeInTheDocument();
  const buscador = screen.getByRole('textbox', { name: 'Alumno o código de pago' });
  fireEvent.change(buscador, { target: { value: 'Retirada' } });
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Ver detalle' })).toHaveLength(1));
  expect(screen.getByText('Retirada Raga')).toBeInTheDocument();
  fireEvent.change(buscador, { target: { value: '' } });
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Estado', exact: true }));
  fireEvent.click(await screen.findByRole('option', { name: 'Pagado' }));
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Ver detalle' })).toHaveLength(1));
  expect(screen.getByText('Retirada Raga')).toBeInTheDocument();
  fireEvent.mouseDown(filtro);
  fireEvent.click(await screen.findByRole('option', { name: 'Todos' }));
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Estado', exact: true }));
  fireEvent.click(await screen.findByRole('option', { name: 'Todos' }));
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Ver detalle' })).toHaveLength(6));
});

async function abrirRetiro() {
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Retirar recargo/ }));
}

test.each(['Eliminar pago agrupado', 'Eliminar grupo desde historial'])('admin elimina todo el grupo desde %s', async (boton) => {
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  fireEvent.click(await screen.findByRole('button', { name: boton }));
  const confirmacion = await screen.findByRole('dialog', { name: 'Eliminar pago agrupado' });
  expect(await within(confirmacion).findByText(/Ana Raga/)).toBeInTheDocument();
  expect(within(confirmacion).getByText(/Eva Raga/)).toBeInTheDocument();
  expect(within(confirmacion).getByText('Bs 24426.92 / $28.00 USD')).toBeInTheDocument();
  expect(global.fetch.mock.calls.some(([, opciones]) => opciones?.method === 'DELETE')).toBe(false);
  fireEvent.click(within(confirmacion).getByRole('button', { name: 'Eliminar pago agrupado' }));
  expect(await screen.findByText('Pago agrupado eliminado para todos los atletas.')).toBeInTheDocument();
  const solicitudes = global.fetch.mock.calls.filter(([, opciones]) => opciones?.method === 'DELETE');
  expect(solicitudes).toHaveLength(1);
  expect(solicitudes[0][0]).toContain('/api/pagos/agrupado/g1');
  expect(JSON.parse(solicitudes[0][1].body)).toEqual({ version: 'grupo-v1', mensualidades: [
    { id_mensualidad: 'm1', version: 'mensualidad-v1' }, { id_mensualidad: 'm2', version: 'mensualidad-v2' }
  ] });
});

test('cancelar eliminacion del grupo no elimina ninguna asignacion', async () => {
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar grupo desde historial' }));
  const confirmacion = await screen.findByRole('dialog', { name: 'Eliminar pago agrupado' });
  await within(confirmacion).findByText(/Eva Raga/);
  fireEvent.click(within(confirmacion).getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Eliminar pago agrupado' })).not.toBeInTheDocument());
  expect(global.fetch.mock.calls.some(([, opciones]) => opciones?.method === 'DELETE')).toBe(false);
});

test('el conflicto de eliminacion queda en el dialogo y no reintenta individualmente', async () => {
  errorRetiro = true;
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar pago agrupado' }));
  const confirmacion = await screen.findByRole('dialog', { name: 'Eliminar pago agrupado' });
  await within(confirmacion).findByText(/Eva Raga/);
  fireEvent.click(within(confirmacion).getByRole('button', { name: 'Eliminar pago agrupado' }));
  expect(await within(confirmacion).findByRole('alert')).toHaveTextContent('El grupo cambio. Actualiza el detalle.');
  expect(global.fetch.mock.calls.filter(([, opciones]) => opciones?.method === 'DELETE')).toHaveLength(1);
});

test.each(['sin transacciones', 'sin version'])('no elimina grupo %s ni ofrece ruta individual', async (caso) => {
  if (caso === 'sin transacciones') transacciones = false;
  else segundaVersion = undefined;
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar pago agrupado' }));
  const confirmacion = await screen.findByRole('dialog', { name: 'Eliminar pago agrupado' });
  await within(confirmacion).findByRole('alert');
  expect(within(confirmacion).getByRole('button', { name: 'Eliminar pago agrupado' })).toBeDisabled();
  expect(global.fetch.mock.calls.some(([, opciones]) => opciones?.method === 'DELETE')).toBe(false);
});

test('admin puede eliminar un grupo conciliado desde el detalle y el historial', async () => {
  estadoGrupo = 'Conciliado';
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  await screen.findByText('Último Pago Registrado');
  expect(screen.getByRole('button', { name: 'Eliminar pago agrupado' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Eliminar grupo desde historial' })).toBeInTheDocument();
});

test('el historial muestra el estado individual de cada pago', async () => {
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options) => {
    if (url.includes('/api/pagos/m1')) return { ok: true, json: async () => [
      { _id: 'p1', metodo_pago: 'Pago movil', monto_pagado: 10, estado_verificacion: 'conciliado' },
      { _id: 'p2', metodo_pago: 'Transferencia', monto_pagado: 4, estado_verificacion: 'pendiente' }
    ] };
    return original(url, options);
  });
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  expect(await screen.findByText('Conciliado')).toBeInTheDocument();
  expect(screen.getByText('Pendiente de verificación')).toBeInTheDocument();
});

test('confirma manualmente solo el pago seleccionado y actualiza el historial', async () => {
  agrupado = false;
  const original = global.fetch.getMockImplementation();
  let confirmado = false;
  global.fetch.mockImplementation(async (url, options = {}) => {
    if (url.endsWith('/api/pagos/p1/confirmar')) {
      confirmado = true;
      return { ok: true, json: async () => ({ mensualidad: { _id: 'm1', estatus: 'En revision' } }) };
    }
    if (url.includes('/api/pagos/m1')) return { ok: true, json: async () => [
      { _id: 'p1', metodo_pago: 'Pago movil', referencia: '262626', monto_pagado: 10,
        estado_verificacion: confirmado ? 'confirmado_manual' : 'pendiente', revision_confirmacion: 'revision-p1' },
      { _id: 'p2', metodo_pago: 'Transferencia', referencia: '999999', monto_pagado: 4,
        estado_verificacion: 'pendiente', revision_confirmacion: 'revision-p2' }
    ] };
    return original(url, options);
  });
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Confirmar pago #1' }));
  const dialogo = screen.getByRole('dialog', { name: 'Confirmar pago individual' });
  expect(dialogo).toHaveTextContent('Método: Pago movil');
  expect(dialogo).toHaveTextContent('Referencia: 262626');
  expect(dialogo).toHaveTextContent('$10.00 USD');
  expect(dialogo).toHaveTextContent('Los demás pagos pendientes no se confirmarán');
  fireEvent.click(within(dialogo).getByRole('button', { name: 'Confirmar manualmente' }));
  expect(await screen.findByText('Confirmado manualmente')).toBeInTheDocument();
  expect(screen.getByText('Pendiente de verificación')).toBeInTheDocument();
  const [url, options] = global.fetch.mock.calls.find(([ruta]) => ruta.endsWith('/api/pagos/p1/confirmar'));
  expect(url).toContain('/api/pagos/p1/confirmar');
  expect(JSON.parse(options.body)).toEqual({ revision: 'revision-p1' });
});

test('cancelar la confirmacion individual no confirma el pago', async () => {
  agrupado = false;
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options) => url.includes('/api/pagos/m1')
    ? { ok: true, json: async () => [{ _id: 'p1', metodo_pago: 'Pago movil', referencia: '262626',
      monto_pagado: 10, estado_verificacion: 'pendiente', revision_confirmacion: 'revision-p1' }] }
    : original(url, options));
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Confirmar pago #1' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Confirmar pago individual' })).getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Confirmar pago individual' })).not.toBeInTheDocument());
  expect(global.fetch.mock.calls.some(([url]) => url.endsWith('/api/pagos/p1/confirmar'))).toBe(false);
  expect(screen.getByText('Pendiente de verificación')).toBeInTheDocument();
});

test.each([true, false])('no ofrece confirmacion individual para grupos y respeta permisos (gestion=%s)', async (permisoGestion) => {
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options) => url.includes('/api/pagos/m1')
    ? { ok: true, json: async () => [
      { _id: 'p1', id_pago_agrupado: 'g1', metodo_pago: 'Pago movil', monto_pagado: 10, estado_verificacion: 'pendiente' },
      { _id: 'p2', metodo_pago: 'Pago movil', monto_pagado: 4, estado_verificacion: 'pendiente' }
    ] } : original(url, options));
  hasPermission.mockImplementation((permiso) => permiso !== 'mensualidades.manage' || permisoGestion);
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  await screen.findAllByText('Pendiente de verificación');
  expect(screen.queryByRole('button', { name: 'Confirmar pago #1' })).not.toBeInTheDocument();
  if (permisoGestion) expect(screen.getByRole('button', { name: 'Confirmar pago #2' })).toBeInTheDocument();
  else expect(screen.queryByRole('button', { name: /Confirmar pago #/ })).not.toBeInTheDocument();
});

test('mantiene el dialogo abierto e informa conflictos al confirmar un pago individual', async () => {
  agrupado = false;
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options) => {
    if (url.endsWith('/api/pagos/p1/confirmar')) return { ok: false, json: async () => ({
      error: 'La referencia coincide con otro pago.', conflictos: [{ alumno: 'Ángel Atleta', contexto: 'Mensualidad' }]
    }) };
    if (url.includes('/api/pagos/m1')) return { ok: true, json: async () => [
      { _id: 'p1', metodo_pago: 'Pago movil', referencia: '262626', monto_pagado: 10,
        estado_verificacion: 'pendiente', revision_confirmacion: 'revision-p1' }
    ] };
    return original(url, options);
  });
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Confirmar pago #1' }));
  const dialogo = screen.getByRole('dialog', { name: 'Confirmar pago individual' });
  fireEvent.click(within(dialogo).getByRole('button', { name: 'Confirmar manualmente' }));
  const alerta = (await within(dialogo).findByText('La referencia coincide con otro pago.')).closest('[role="alert"]');
  expect(alerta).toHaveTextContent('La referencia coincide con otro pago.');
  expect(alerta).toHaveTextContent('Ángel Atleta');
  expect(within(dialogo).getByRole('button', { name: 'Confirmar manualmente' })).toBeEnabled();
});

test('sin permiso de gestion no ofrece eliminacion del grupo en ninguna ubicacion', async () => {
  hasPermission.mockImplementation((permiso) => permiso !== 'mensualidades.manage');
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  await screen.findByText('Último Pago Registrado');
  expect(screen.queryByRole('button', { name: 'Eliminar pago agrupado' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Eliminar grupo desde historial' })).not.toBeInTheDocument();
});

test('el pago individual ofrece eliminacion superior y conserva la ruta individual', async () => {
  agrupado = false;
  render(<Mensualidades />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar pago' }));
  const confirmacion = await screen.findByRole('dialog', { name: 'Eliminar pago' });
  fireEvent.click(within(confirmacion).getByRole('button', { name: 'Eliminar pago' }));
  expect(await screen.findByText('Pago eliminado correctamente')).toBeInTheDocument();
  const [url] = global.fetch.mock.calls.find(([, opciones]) => opciones?.method === 'DELETE');
  expect(url).toContain('/api/pagos/p1');
  expect(global.fetch.mock.calls.some(([ruta]) => ruta.includes('/api/pagos/agrupado/'))).toBe(false);
});

test('retiro agrupado consulta versiones y envia una sola operacion segura', async () => {
  await abrirRetiro();
  expect(await screen.findByText(/La transferencia PA-TEST se conserva/)).toBeInTheDocument();
  expect(screen.getByText(/retirara los recargos de 2 mensualidades/)).toBeInTheDocument();
  expect(screen.getByText('Eva Raga')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retirar todos los recargos' }));
  await waitFor(() => expect(global.fetch.mock.calls.some(([, options]) => options?.method === 'PATCH')).toBe(true));
  const solicitudes = global.fetch.mock.calls.filter(([, options]) => options?.method === 'PATCH');
  expect(solicitudes).toHaveLength(1);
  expect(solicitudes[0][0]).toContain('/api/pagos/agrupado/g1/retirar-recargos');
  expect(JSON.parse(solicitudes[0][1].body)).toMatchObject({ version: 'grupo-v1', mensualidades: [
    { id_mensualidad: 'm1', version: 'mensualidad-v1' }, { id_mensualidad: 'm2', version: 'mensualidad-v2' }
  ] });
  expect(JSON.parse(solicitudes[0][1].body)).not.toHaveProperty('monto_esperado');
  expect(await screen.findByText(/Recargos retirados de 2 atletas/)).toHaveTextContent('Saldo a favor adicional total: $8.00 USD');
});

test('retiro agrupado no envia cambios cuando no hay transacciones', async () => {
  transacciones = false;
  await abrirRetiro();
  expect(await screen.findByText('El retiro seguro requiere MongoDB con transacciones.')).toBeInTheDocument();
  expect(global.fetch.mock.calls.some(([, options]) => options?.method === 'PATCH')).toBe(false);
});

test('grupo mixto muestra solo las atletas con recargo pero confirma las versiones de todas', async () => {
  segundoRecargo = 0;
  await abrirRetiro();
  expect(await screen.findByText(/retirara los recargos de 1 mensualidad de/)).toBeInTheDocument();
  expect(screen.queryByText('Eva Raga')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retirar todos los recargos' }));
  await waitFor(() => expect(global.fetch.mock.calls.some(([, options]) => options?.method === 'PATCH')).toBe(true));
  const [, options] = global.fetch.mock.calls.find(([, options]) => options?.method === 'PATCH');
  expect(JSON.parse(options.body).mensualidades).toHaveLength(2);
});

test('no abre confirmacion ni retira recargos si falta la version de otra atleta', async () => {
  segundaVersion = undefined;
  await abrirRetiro();
  expect(await screen.findByText('Debes actualizar las versiones de todas las mensualidades del grupo.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Retirar todos los recargos' })).not.toBeInTheDocument();
  expect(global.fetch.mock.calls.some(([, options]) => options?.method === 'PATCH')).toBe(false);
});

test('conflicto de version muestra error sin reintentar por la ruta individual', async () => {
  errorRetiro = true;
  await abrirRetiro();
  await screen.findByText(/La transferencia PA-TEST se conserva/);
  fireEvent.click(screen.getByRole('button', { name: 'Retirar todos los recargos' }));
  expect(await screen.findByText('La mensualidad cambio. Actualiza la vista.')).toBeInTheDocument();
  const solicitudes = global.fetch.mock.calls.filter(([, options]) => options?.method === 'PATCH');
  expect(solicitudes).toHaveLength(1);
  expect(solicitudes[0][0]).toContain('/api/pagos/agrupado/g1/');
});

test.each([false, true])('conserva el atleta en el titulo al retirar recargo con respuesta sin poblar (agrupado=%s)', async (esAgrupado) => {
  agrupado = esAgrupado;
  const original = global.fetch.getMockImplementation();
  let retirado = false;
  global.fetch.mockImplementation(async (url, options = {}) => {
    if (retirado && url.includes('/api/mensualidades') && !options.method) {
      return { ok: true, json: async () => [] };
    }
    const respuesta = await original(url, options);
    if (options.method !== 'PATCH') return respuesta;
    retirado = true;
    const data = await respuesta.json();
    return { ...respuesta, json: async () => ({ ...data,
      mensualidad: { ...data.mensualidad, id_alumno: 'a1' },
      mensualidades: data.mensualidades.map((mensualidad) => ({ ...mensualidad, id_alumno: 'a1' }))
    }) };
  });
  render(<Mensualidades />, '/mensualidades?revision_recargo=true');
  fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle' }));
  expect(await screen.findByRole('heading', { name: /Detalle del pago/ })).toHaveTextContent('Ana');
  fireEvent.click(await screen.findByRole('button', { name: /^Retirar recargo/ }));
  fireEvent.click(await screen.findByRole('button', { name: esAgrupado ? 'Retirar todos los recargos' : /^S.*retirar recargo$/ }, { timeout: 5000 }));
  await screen.findByText(esAgrupado ? /Recargos retirados de 2 atletas/ : /Recargo retirado y mensualidad recalculada correctamente/);
  const titulo = await screen.findByRole('heading', { name: /Detalle del pago/ });
  expect(titulo).toHaveTextContent('Ana');
  expect(titulo).toHaveTextContent('Raga');
});

test('pago individual conserva su ruta de retiro actual', async () => {
  agrupado = false;
  await abrirRetiro();
  fireEvent.click(await screen.findByRole('button', { name: /^S.*retirar recargo$/ }));
  await waitFor(() => expect(global.fetch.mock.calls.some(([, options]) => options?.method === 'PATCH')).toBe(true));
  const [url, options] = global.fetch.mock.calls.find(([, options]) => options?.method === 'PATCH');
  expect(url).toContain('/api/mensualidades/m1');
  expect(JSON.parse(options.body)).toMatchObject({ monto_esperado: 10, bloquear_recargo_automatico: true });
});

test('separa el saldo disponible del alumno y el remanente historico en revision de la cuota', async () => {
  const fetchPrevio = global.fetch;
  global.fetch = jest.fn(async (url, options) => {
    const respuesta = await fetchPrevio(url, options);
    if (!url.includes('/api/mensualidades')) return respuesta;
    const [original] = await respuesta.json();
    return { ok: true, json: async () => [{ ...original, credito_aplicado: 20,
      saldo_a_favor_generado: 0, saldo_a_favor_restante: 16, saldo_a_favor_provisional: 16,
      saldo_a_favor_disponible: 16 }] };
  });
  render(<Mensualidades />);
  await screen.findByRole('button', { name: 'Ver detalle' });
  const celdas = within(screen.getByText('Ana Raga').closest('tr')).getAllByRole('cell');
  expect(celdas[4]).toHaveTextContent('Saldo a favor usado: $20.00');
  expect(celdas[6]).toHaveTextContent('$16.00');
  expect(celdas[6]).toHaveTextContent('En revisión: $16.00');
  fireEvent.click(screen.getByRole('button', { name: 'Ver detalle' }));
  expect(await screen.findByText('Saldo histórico en revisión de esta cuota: $16.00 USD')).toBeVisible();
});

test.each([0, 4])('solo permite registrar la diferencia pendiente de una cuota con credito provisional (%s)', async (pendiente) => {
  const fetchPrevio = global.fetch;
  global.fetch = jest.fn(async (url, options) => {
    const respuesta = await fetchPrevio(url, options);
    if (!url.includes('/api/mensualidades')) return respuesta;
    const [original] = await respuesta.json();
    return { ok: true, json: async () => [{ ...original, credito_aplicado: 16,
      credito_en_revision: 16, saldo_pendiente: pendiente, saldo_pendiente_antes_credito: pendiente }] };
  });
  render(<Mensualidades />);
  await screen.findByRole('button', { name: 'Ver detalle' });
  if (pendiente > 0) expect(screen.getByRole('button', { name: 'Registrar pago' })).toBeInTheDocument();
  else expect(screen.queryByRole('button', { name: 'Registrar pago' })).not.toBeInTheDocument();
});

test('filtro de año separa cuotas del mismo mes y permite consultar todos los años', async () => {
  const actual = new Date().getFullYear();
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options = {}) => {
    const respuesta = await original(url, options);
    if (!url.includes('/api/mensualidades')) return respuesta;
    const [cuota] = await respuesta.json();
    return { ok: true, json: async () => [cuota, { ...cuota, _id: 'futura', anio: String(actual + 1),
      id_alumno: { _id: 'futuro', nombres: 'Atleta', apellidos: 'Futuro' } }] };
  });
  render(<Mensualidades />);
  await screen.findByText('Ana Raga');
  expect(screen.queryByText('Atleta Futuro')).not.toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Año', exact: true })).toHaveTextContent(String(actual));
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Año', exact: true }));
  fireEvent.click(await screen.findByRole('option', { name: String(actual + 1), exact: true }));
  expect(await screen.findByText('Atleta Futuro')).toBeInTheDocument();
  expect(screen.queryByText('Ana Raga')).not.toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Año', exact: true }));
  fireEvent.click(await screen.findByRole('option', { name: 'Todos', exact: true }));
  expect(await screen.findByText('Ana Raga')).toBeInTheDocument();
  expect(screen.getByText('Atleta Futuro')).toBeInTheDocument();
});

test('reporte abre el año futuro seleccionado y se bloquea con todos los años', async () => {
  const futuro = new Date().getFullYear() + 1;
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options) => url.includes('/reporte-pagos?')
    ? { ok: true, json: async () => ({ cuotas_del_mes: [], pagos: [], habitos: [], periodos_habito: [], resumen: { pagos: 0 } }) }
    : original(url, options));
  render(<Mensualidades />);
  await screen.findByRole('button', { name: 'Ver detalle' });
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Año', exact: true }));
  fireEvent.click(await screen.findByRole('option', { name: String(futuro), exact: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Reporte de pagos', exact: true }));
  expect(await screen.findByText('No hay cuotas para esta selección.')).toBeInTheDocument();
  const [url] = global.fetch.mock.calls.find(([ruta]) => ruta.includes('/reporte-pagos?'));
  const params = new URLSearchParams(url.split('?')[1]);
  expect(params.get('anio')).toBe(String(futuro));
  expect(params.get('desde')).toMatch(new RegExp(`^${futuro}-`));
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar reporte' }));
  await screen.findByRole('button', { name: 'Reporte de pagos', exact: true });
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Año', exact: true }));
  fireEvent.click(await screen.findByRole('option', { name: 'Todos', exact: true }));
  expect(screen.getByRole('button', { name: 'Reporte de pagos', exact: true })).toBeDisabled();
});

test('archivo de eliminadas consulta el año seleccionado', async () => {
  const futuro = new Date().getFullYear() + 1;
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options) => url.includes('/mensualidades/eliminadas')
    ? { ok: true, json: async () => ({ pagina: 1, total: 0, registros: [] }) }
    : original(url, options));
  render(<Mensualidades />);
  await screen.findByRole('button', { name: 'Ver detalle' });
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Año', exact: true }));
  fireEvent.click(await screen.findByRole('option', { name: String(futuro), exact: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Mensualidades eliminadas' }));
  expect(await screen.findByText('Sin mensualidades eliminadas')).toBeInTheDocument();
  const [url] = global.fetch.mock.calls.find(([ruta]) => ruta.includes('/mensualidades/eliminadas'));
  expect(new URLSearchParams(url.split('?')[1]).get('anio')).toBe(String(futuro));
});