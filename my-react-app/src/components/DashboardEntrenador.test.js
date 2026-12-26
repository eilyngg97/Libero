import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SedeProvider } from '../context/SedeContext';
import { BackNavigationButton } from '../App';
import DashboardEntrenador from './DashboardEntrenador';
import EntrenadorMisGrupos from './EntrenadorMisGrupos';

const fecha = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());
const dia = new Date(`${fecha}T12:00:00Z`).getUTCDay();
const grupo = {
  _id: 'grupo-a', sede: 'sede-a', nombre: 'Iniciación',
  activo: true, dias: [dia], hora_inicio: '16:00', hora_fin: '17:30',
  categorias: ['U13'], total: 1
};
const sede = { _id: 'sede-a', nombre: 'Sede Central' };
const originalFetch = global.fetch;

function montar() {
  return render(
    <MemoryRouter initialEntries={['/dashboard-entrenador']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <SedeProvider>
        <BackNavigationButton />
        <Routes>
          <Route path="/dashboard-entrenador" element={<DashboardEntrenador />} />
          <Route path="/mis-grupos" element={<EntrenadorMisGrupos />} />
        </Routes>
      </SedeProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('usuario', JSON.stringify({ nombre: 'Ana Pérez', rol: 'entrenador' }));
  localStorage.setItem('token', 'token');
});

afterEach(() => {
  global.fetch = originalFetch;
  jest.restoreAllMocks();
  localStorage.clear();
});

test('saluda y muestra solo las clases activas de hoy, ordenadas por horario', async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      grupos: [
        grupo,
        { ...grupo, _id: 'grupo-b', nombre: 'Temprano', hora_inicio: '08:00' },
        { ...grupo, _id: 'grupo-c', nombre: 'Otro día', dias: [(dia + 1) % 7] },
        { ...grupo, _id: 'grupo-d', nombre: 'Inactivo', activo: false }
      ],
      sedes: [sede]
    })
  });
  montar();
  expect(screen.getByRole('heading', { name: '¡Bienvenido, Ana Pérez!' })).toBeInTheDocument();
  expect(await screen.findAllByRole('article')).toHaveLength(2);
  expect(screen.getAllByRole('article').map(item => item.getAttribute('aria-label'))).toEqual(['Clase Temprano', 'Clase Iniciación']);
  expect(screen.queryByText('Otro día')).not.toBeInTheDocument();
  expect(screen.queryByText('Inactivo')).not.toBeInTheDocument();
  expect(screen.getAllByText('Sede Central')).toHaveLength(2);
});

test('muestra el estado vacío y permite reintentar un error de carga', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Error al consultar' }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ grupos: [], sedes: [] }) });
  montar();
  expect(await screen.findByText('Error al consultar')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByText('No tienes clases programadas para hoy.')).toBeInTheDocument();
});

test('abre directamente la lista de asistencia de la clase y sede seleccionadas', async () => {
  const otraSede = { _id: 'sede-b', nombre: 'Sede Norte' };
  const otraClase = { ...grupo, _id: 'grupo-b', sede: otraSede._id, nombre: 'Avanzados' };
  global.fetch = jest.fn(async (url, options = {}) => {
    if (url.includes('/grupos')) return { ok: true, json: async () => ({ grupos: [grupo, otraClase], sedes: [sede, otraSede], categorias: ['U13'], entrenadores: [] }) };
    if (url.includes('/sesiones')) return { ok: true, json: async () => ({ sesiones: [{ ...otraClase, grupo: otraClase._id, fecha, presentes: 0, tomada: false }], hoy: fecha }) };
    if (url.includes('/lista/')) {
      if (options.method === 'PUT') return { ok: true, json: async () => ({}) };
      expect(url).toContain(`/lista/grupo-b?fecha=${fecha}&sede=sede-b`);
      return { ok: true, json: async () => ({ ...otraClase, grupo: otraClase._id, fecha, registros: [{ alumno: 'alumno-a', nombre: 'Pérez, Luis', categoria: 'U13', estado: '', observacion: '' }] }) };
    }
    throw new Error(`Consulta inesperada: ${url} ${options.method || 'GET'}`);
  });
  montar();
  const clase = await screen.findByRole('article', { name: 'Clase Avanzados' });
  fireEvent.click(within(clase).getByRole('button', { name: 'Pasar asistencia' }));
  const dialogo = await screen.findByRole('dialog');
  expect(within(dialogo).getByText('Pérez, Luis')).toBeInTheDocument();
  fireEvent.click(within(dialogo).getByRole('button', { name: 'Todos presentes' }));
  fireEvent.click(within(dialogo).getByRole('button', { name: /Guardar asistencia/i }));
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(
    expect.stringContaining('/lista/grupo-b?sede=sede-b'),
    expect.objectContaining({ method: 'PUT', body: expect.stringContaining('"estado":"presente"') })
  ));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getAllByRole('button', { name: 'Volver' })).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Volver a mis grupos' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
  expect(await screen.findByRole('heading', { name: 'Mis grupos' })).toBeInTheDocument();
  expect(screen.getByRole('article', { name: 'Grupo Avanzados' })).toBeInTheDocument();
});

test('el botón general vuelve a la lista al abrir asistencia desde Mis grupos', async () => {
  global.fetch = jest.fn(async url => {
    if (url.includes('/grupos')) return { ok: true, json: async () => ({ grupos: [grupo], sedes: [sede], categorias: ['U13'], entrenadores: [] }) };
    if (url.includes('/sesiones')) return { ok: true, json: async () => ({ sesiones: [], hoy: fecha }) };
    throw new Error(`Consulta inesperada: ${url}`);
  });
  montar();
  fireEvent.click(await screen.findByRole('button', { name: 'Ver mis grupos' }));
  const tarjeta = await screen.findByRole('article', { name: 'Grupo Iniciación' });
  fireEvent.click(within(tarjeta).getByRole('button', { name: 'Asistencia' }));
  expect(await screen.findByRole('heading', { name: 'Asistencias' })).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Volver' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
  expect(await screen.findByRole('heading', { name: 'Mis grupos' })).toBeInTheDocument();
  expect(screen.getByRole('article', { name: 'Grupo Iniciación' })).toBeInTheDocument();
});
