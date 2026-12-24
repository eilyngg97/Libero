import React from 'react';
import { act, render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import Dashboard from './Dashboard';
import DashboardOperativo from './DashboardOperativo';
import { useSede } from '../context/SedeContext';
import { hasPermission } from '../utils/permissions';

jest.mock('../context/SedeContext', () => ({ useSede: jest.fn() }));
jest.mock('../context/DolarContext', () => ({ useDolar: () => ({ dolar: { promedio: 100, moneda: 'USD' } }) }));
jest.mock('../utils/permissions', () => ({ hasPermission: jest.fn() }));
jest.mock('../utils/exportExcel', () => ({ exportToExcel: jest.fn() }));
jest.mock('recharts', () => ({
  ...jest.requireActual('recharts'), ResponsiveContainer: () => null
}));

const fetchOriginal = global.fetch;
let solicitudes;
let falloConsulta;
let setSedeSeleccionada;

function Destino() {
  const location = useLocation();
  return <div>Destino: {location.pathname}{location.search}</div>;
}

const renderDashboard = (operativo = false) => render(
  <MemoryRouter initialEntries={['/dashboard']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Routes>
      <Route path="/dashboard" element={operativo ? <DashboardOperativo /> : <Dashboard />} />
      <Route path="/mensualidades" element={<Destino />} />
      <Route path="/estadisticas/wrapped" element={<Destino />} />
    </Routes>
  </MemoryRouter>
);

beforeEach(() => {
  solicitudes = [
    { _id: 'm1', mes: 9, anio: 2025, id_alumno: { sede: { _id: 's1', nombre: 'Centro' } } },
    { _id: 'm2', mes: 10, anio: 2026, id_alumno: { sede: { _id: 's1', nombre: 'Centro' } } },
    { _id: 'm3', mes: 8, anio: 2026, id_alumno: { sede: { _id: 's2', nombre: 'Norte' } } }
  ];
  falloConsulta = false;
  setSedeSeleccionada = jest.fn();
  useSede.mockReturnValue({ setSedeSeleccionada });
  hasPermission.mockReturnValue(true);
  global.fetch = jest.fn(async (url) => {
    if (url.includes('/api/mensualidades/revisiones-recargo')) {
      return { ok: !falloConsulta, json: async () => falloConsulta ? { error: 'Error de consulta' } : solicitudes };
    }
    return { ok: true, json: async () => [] };
  });
});

afterEach(() => { global.fetch = fetchOriginal; });

function controlarConsultasRecargo() {
  const consultas = [];
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation((url, options) => {
    if (!url.includes('/api/mensualidades/revisiones-recargo')) return original(url, options);
    return new Promise((resolve, reject) => consultas.push({ resolve, reject }));
  });
  return consultas;
}

test.each([false, true])('el dashboard operativo=%s abre Wrapped desde la tarjeta y conserva el orden de pendientes', async (operativo) => {
  renderDashboard(operativo);
  const card = screen.getByRole('region', { name: 'Un año que vale la pena contar.' });
  if (!operativo) {
    const pendientes = screen.getByRole('heading', { name: 'Actividades pendientes' });
    expect(card.compareDocumentPosition(pendientes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
  const link = within(card).getByRole('link', { name: 'Ver mi Wrapped' });
  expect(link).toHaveAttribute('href', '/estadisticas/wrapped');
  fireEvent.click(link);
  expect(await screen.findByText('Destino: /estadisticas/wrapped')).toBeInTheDocument();
});

test.each([false, true])('el dashboard operativo=%s no ofrece Wrapped sin permiso de estadisticas', async (operativo) => {
  hasPermission.mockImplementation((permission) => permission !== 'dashboard.stats');
  renderDashboard(operativo);
  await waitFor(() => expect(global.fetch).toHaveBeenCalled());
  expect(screen.queryByRole('link', { name: 'Ver mi Wrapped' })).not.toBeInTheDocument();
});

test.each([false, true])('el dashboard operativo=%s muestra los cumpleaños por fecha ascendente sin cambiar el día por zona horaria', async (operativo) => {
  const fetchAnterior = global.fetch.getMockImplementation();
  global.fetch.mockImplementation((url, options) => {
    if (url.includes('/api/cumpleaneros/mes')) {
      return Promise.resolve({
        ok: true,
        json: async () => [
          { _id: 'b4', nombres: 'Atleta', apellidos: 'Cuatro', fecha_nacimiento: '1990-12-04T00:00:00.000Z' },
          { _id: 'b3', nombres: 'Atleta', apellidos: 'Tres', fecha_nacimiento: '2010-12-03T23:00:00.000Z' }
        ]
      });
    }
    return fetchAnterior(url, options);
  });

  renderDashboard(operativo);
  const atletaTres = await screen.findByText('Atleta Tres');
  const atletaCuatro = screen.getByText('Atleta Cuatro');
  expect(atletaTres.closest('li').compareDocumentPosition(atletaCuatro.closest('li')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(atletaCuatro.closest('li')).toHaveTextContent('04');
});

test.each(['datos', 'error'])('ignora una respuesta antigua de %s despues de recibir cero pendientes recientes', async (resultado) => {
  const consultas = controlarConsultasRecargo();
  renderDashboard();
  const tarjeta = within(screen.getByRole('region', { name: 'Solicitudes de revisión de recargo.' }));
  await waitFor(() => expect(consultas).toHaveLength(1));
  fireEvent.focus(window);
  expect(consultas).toHaveLength(2);
  await act(async () => consultas[1].resolve({ ok: true, json: async () => [] }));
  expect(tarjeta.getByText('0', { exact: true })).toBeInTheDocument();
  await act(async () => {
    if (resultado === 'error') consultas[0].reject(new Error('Consulta antigua fallida'));
    else consultas[0].resolve({ ok: true, json: async () => solicitudes });
  });
  expect(tarjeta.getByText('0', { exact: true })).toBeInTheDocument();
  expect(tarjeta.queryByRole('alert')).not.toBeInTheDocument();
  expect(tarjeta.queryByRole('button', { name: 'Centro 2' })).not.toBeInTheDocument();
});

test('una consulta antigua no termina la carga de la consulta mas reciente', async () => {
  const consultas = controlarConsultasRecargo();
  renderDashboard();
  const tarjeta = within(screen.getByRole('region', { name: 'Solicitudes de revisión de recargo.' }));
  await waitFor(() => expect(consultas).toHaveLength(1));
  fireEvent.focus(window);
  expect(consultas).toHaveLength(2);
  await act(async () => consultas[0].resolve({ ok: true, json: async () => solicitudes }));
  expect(tarjeta.getByRole('status')).toHaveTextContent('Cargando solicitudes...');
  expect(tarjeta.queryByText('Solicitudes pendientes:')).not.toBeInTheDocument();
  await act(async () => consultas[1].resolve({ ok: true, json: async () => [] }));
  expect(tarjeta.getByText('0', { exact: true })).toBeInTheDocument();
});

test('muestra pendientes de todos los meses por sede y abre todas las solicitudes', async () => {
  renderDashboard();
  const tarjeta = within(screen.getByRole('region', { name: 'Solicitudes de revisión de recargo.' }));
  expect(await tarjeta.findByRole('button', { name: 'Centro 2' })).toBeInTheDocument();
  expect(tarjeta.getByRole('button', { name: 'Norte 1' })).toBeInTheDocument();
  expect(tarjeta.getByText('3', { exact: true })).toBeInTheDocument();
  fireEvent.click(tarjeta.getByRole('button', { name: 'Ver solicitudes de recargo' }));
  expect(setSedeSeleccionada).toHaveBeenCalledWith(null);
  expect(await screen.findByText('Destino: /mensualidades?revision_recargo=true')).toBeInTheDocument();
});

test('abrir una sede conserva su seleccion para la lista filtrada', async () => {
  renderDashboard();
  fireEvent.click(await screen.findByRole('button', { name: 'Centro 2' }));
  expect(setSedeSeleccionada).toHaveBeenCalledWith({ _id: 's1', nombre: 'Centro' });
  expect(await screen.findByText('Destino: /mensualidades?revision_recargo=true')).toBeInTheDocument();
});

test('muestra cero cuando no hay solicitudes y actualiza al volver a la ventana', async () => {
  renderDashboard();
  const tarjeta = within(screen.getByRole('region', { name: 'Solicitudes de revisión de recargo.' }));
  await tarjeta.findByRole('button', { name: 'Centro 2' });
  solicitudes = [];
  fireEvent.focus(window);
  expect(await tarjeta.findByText('Sin solicitudes de revisión de recargo.')).toBeInTheDocument();
  expect(tarjeta.getByText('0', { exact: true })).toBeInTheDocument();
});

test('un fallo no se presenta como cero solicitudes', async () => {
  falloConsulta = true;
  renderDashboard();
  const tarjeta = within(screen.getByRole('region', { name: 'Solicitudes de revisión de recargo.' }));
  expect(await tarjeta.findByRole('alert')).toHaveTextContent('No se pudieron cargar las solicitudes.');
  expect(tarjeta.queryByText('0', { exact: true })).not.toBeInTheDocument();
});

test('sin permiso de mensualidades no consulta ni muestra solicitudes', async () => {
  hasPermission.mockImplementation((permission) => permission !== 'mensualidades.view');
  renderDashboard();
  await waitFor(() => expect(global.fetch).toHaveBeenCalled());
  expect(screen.queryByRole('region', { name: 'Solicitudes de revisión de recargo.' })).not.toBeInTheDocument();
  expect(global.fetch.mock.calls.some(([url]) => url.includes('/revisiones-recargo'))).toBe(false);
});