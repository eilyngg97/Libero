import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TablaAlumnos from './TablaAlumnos';

jest.mock('../context/SedeContext', () => ({ useSede: () => ({ sedeSeleccionada: null }) }));
jest.mock('../hooks/useTenantCategorias', () => ({
  __esModule: true,
  default: () => ({ categorias: ['U9', 'U13'] })
}));
jest.mock('@mui/material/useMediaQuery', () => ({ __esModule: true, default: () => false }));
jest.mock('../utils/exportExcel', () => ({ exportToExcel: jest.fn() }));
jest.mock('jspdf', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('jspdf-autotable', () => ({ __esModule: true, default: jest.fn() }));

const fetchOriginal = global.fetch;
const nombres = ['Ana', 'Berta', 'Carla', 'Diego', 'Elena', 'Fabio', 'Gina'];
const franelas = ['10', '2', null, 0, '100', 2, ''];

beforeEach(() => {
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => [...nombres].reverse().map((nombre) => {
      const indice = nombres.indexOf(nombre);
      return {
        _id: `alumno-${indice}`,
        nombres: nombre,
        apellidos: 'Prueba',
        numero_franela: franelas[indice],
        categoria: indice % 2 ? 'U9' : 'U13',
        fecha_nacimiento: '2015-01-01',
        sexo: 'Femenino',
        tipo_mensualidad: 'monto_sede',
        solvencia_mensualidades: 'solvente'
      };
    })
  }));
});

afterEach(() => { global.fetch = fetchOriginal; });

async function renderAlumnos() {
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <TablaAlumnos />
    </MemoryRouter>
  );
  await screen.findByText('Ana Prueba', { exact: true });
}

function nombresVisibles() {
  return within(screen.getByRole('table')).getAllByRole('row').slice(1).map((fila) => (
    within(fila).getByText(/^(Ana|Berta|Carla|Diego|Elena|Fabio|Gina) Prueba$/).textContent
  ));
}

test('mantiene el orden alfabetico inicial y permite invertirlo', async () => {
  await renderAlumnos();
  expect(nombresVisibles()).toEqual(['Ana Prueba', 'Berta Prueba', 'Carla Prueba', 'Diego Prueba', 'Elena Prueba']);
  expect(screen.getByRole('columnheader', { name: 'ALUMNO' })).toHaveAttribute('aria-sort', 'ascending');
  fireEvent.click(screen.getByRole('button', { name: 'Ordenar por alumno descendente' }));
  expect(nombresVisibles()).toEqual(['Gina Prueba', 'Fabio Prueba', 'Elena Prueba', 'Diego Prueba', 'Carla Prueba']);
  expect(screen.getByRole('columnheader', { name: 'ALUMNO' })).toHaveAttribute('aria-sort', 'descending');
});

test('ordena franelas numericamente antes de paginar, conserva cero y deja vacios al final', async () => {
  await renderAlumnos();
  fireEvent.click(screen.getByRole('button', { name: 'Ordenar por franela ascendente' }));
  expect(nombresVisibles()).toEqual(['Diego Prueba', 'Berta Prueba', 'Fabio Prueba', 'Ana Prueba', 'Elena Prueba']);
  const filaDiego = screen.getByRole('row', { name: /Diego Prueba/ });
  expect(within(filaDiego).getByRole('cell', { name: '0', exact: true })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Ordenar por franela descendente' }));
  expect(nombresVisibles()).toEqual(['Elena Prueba', 'Ana Prueba', 'Berta Prueba', 'Fabio Prueba', 'Diego Prueba']);
  fireEvent.click(screen.getByRole('button', { name: /next page/i }));
  expect(nombresVisibles()).toEqual(['Carla Prueba', 'Gina Prueba']);
  fireEvent.click(screen.getByRole('button', { name: 'Ordenar por franela ascendente' }));
  expect(nombresVisibles()).toEqual(['Diego Prueba', 'Berta Prueba', 'Fabio Prueba', 'Ana Prueba', 'Elena Prueba']);
});

test('ofrece orden en todas las columnas de datos y compara categorias en orden natural', async () => {
  await renderAlumnos();
  expect(screen.getAllByRole('button', { name: /^Ordenar por/ })).toHaveLength(6);
  fireEvent.click(screen.getByRole('button', { name: /Ordenar por categor.* ascendente/ }));
  expect(nombresVisibles()).toEqual(['Berta Prueba', 'Diego Prueba', 'Fabio Prueba', 'Ana Prueba', 'Carla Prueba']);
});

function prepararSaldoReingreso(credito, deudaAnterior = 0, error = false) {
  const alumno = { _id: 'alumno-0', nombres: 'Ana', apellidos: 'Prueba', activo: false, dado_de_baja: true,
    tipo_mensualidad: 'monto_personalizado', monto_personalizado_valor: 18, saldo_a_favor_mensualidades: credito,
    solvencia_mensualidades: 'solvente' };
  const anterior = new Date();
  anterior.setMonth(anterior.getMonth() - 1, 1);
  global.fetch = jest.fn(async (url, opciones) => {
    if (url.includes('/api/mensualidades')) return { ok: !error, json: async () => error
      ? { error: 'No se pudo consultar el credito' }
      : [{ _id: 'anterior', mes: anterior.getMonth() + 1, anio: anterior.getFullYear(),
        estatus: 'Pagado', saldo_a_favor_disponible: credito, credito_a_aplicar: deudaAnterior }] };
    if (opciones?.method === 'PATCH') return { ok: true, json: async () => ({
      alumno: { ...alumno, activo: true, dado_de_baja: false, saldo_a_favor_mensualidades: 0 }
    }) };
    return { ok: true, json: async () => [alumno] };
  });
}

test.each([[6, 0, 6, 18], [50, 0, 24, 0], [12, 8, 4, 20]])(
  'reingreso muestra credito y saldo neto sin contarlo como nuevo pago (%s, deuda previa=%s)',
  async (credito, deuda, aplicado, pendiente) => {
    prepararSaldoReingreso(credito, deuda);
    await renderAlumnos();
    fireEvent.click(screen.getByRole('button', { name: 'reingresar con cobro' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar reingreso' })).toBeEnabled());
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Monto de reingreso (USD)' }), { target: { value: '6' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Primera mensualidad (USD)' }), { target: { value: '18' } });
    expect(screen.getByText('Saldo a favor a aplicar USD').nextElementSibling).toHaveTextContent(`$${aplicado.toFixed(2)}`);
    expect(screen.getByText('Saldo USD').nextElementSibling).toHaveTextContent(`$${pendiente.toFixed(2)}`);
    expect(screen.getByText('Pagado USD').nextElementSibling).toHaveTextContent('$0.00');
    fireEvent.click(screen.getByRole('button', { name: 'Registrar reingreso' }));
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/alumnos/alumno-0/reactivar'), expect.objectContaining({ method: 'PATCH' })
    ));
    const [, peticion] = global.fetch.mock.calls.find(([, opciones]) => opciones?.method === 'PATCH');
    expect(peticion.body.get('monto_pagado')).toBe('');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'reingresar con cobro' })).not.toBeInTheDocument());
    const tarjeta = await screen.findByRole('status', { name: 'Reingreso registrado' });
    expect(tarjeta.closest('.MuiSnackbar-anchorOriginTopRight')).not.toBeNull();
    expect(within(tarjeta).getByText(/Debes reasignar el nro de franela/)).toBeInTheDocument();
    fireEvent.click(within(tarjeta).getByRole('button', { name: 'Cerrar notificacion' }));
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Reingreso registrado' })).not.toBeInTheDocument());
    expect(screen.getByText('Ana Prueba', { exact: true })).toBeInTheDocument();
  }
);

test('no permite reingresar si falla la consulta del saldo a favor', async () => {
  prepararSaldoReingreso(6, 0, true);
  await renderAlumnos();
  fireEvent.click(screen.getByRole('button', { name: 'reingresar con cobro' }));
  expect(await screen.findByText('No se pudo consultar el credito')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Registrar reingreso' })).toBeDisabled();
  expect(screen.getByText('Saldo USD').nextElementSibling).toHaveTextContent('Sin consultar');
});