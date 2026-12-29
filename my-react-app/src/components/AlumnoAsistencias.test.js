import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AlumnoAsistencias from './AlumnoAsistencias';
import AlumnoDetalle from './AlumnoDetalle';

jest.mock('./AlumnoDocumentos', () => () => null);

const originalFetch = global.fetch;
const respuesta = (body, ok = true) => ({ ok, json: async () => body });
const mesDe = url => new URL(url, 'http://localhost').searchParams.get('mes');

beforeEach(() => {
  localStorage.setItem('token', 'token');
});

afterEach(() => {
  global.fetch = originalFetch;
  localStorage.clear();
});

test('muestra los estados reales y los últimos registros del atleta', async () => {
  global.fetch = jest.fn(async url => respuesta({
    mes: mesDe(url), total: 2, presentes: 1, ausentes: 0, justificados: 0, sin_marcar: 1,
    recientes: [
      { fecha: `${mesDe(url)}-20`, grupo: 'Iniciación', hora_inicio: '16:00', estado: 'presente' },
      { fecha: `${mesDe(url)}-19`, grupo: 'Avanzados', hora_inicio: '08:00', estado: '' }
    ]
  }));
  render(<AlumnoAsistencias alumnoId="atleta-1" />);
  const seccion = screen.getByRole('region', { name: 'Asistencias' });
  expect(await within(seccion).findByText('Últimos registros')).toBeInTheDocument();
  for (const titulo of ['Presentes', 'Ausentes', 'Justificadas']) {
    expect(within(seccion).getByText(titulo)).toBeInTheDocument();
  }
  expect(within(within(seccion).getByText('Presentes').parentElement).getByText('1')).toBeInTheDocument();
  expect(within(within(seccion).getByText('Ausentes').parentElement).getByText('0')).toBeInTheDocument();
  expect(within(seccion).getByText('Iniciación')).toBeInTheDocument();
  expect(within(seccion).getByText('Presente')).toBeInTheDocument();
  expect(within(seccion).getAllByText('Sin marcar')).toHaveLength(2);
  expect(within(seccion).getByText(/las clases sin lista no se cuentan/i)).toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledWith(
    expect.stringMatching(/\/api\/asistencias\/alumno\/atleta-1\?mes=\d{4}-\d{2}/),
    expect.objectContaining({ headers: { Authorization: 'Bearer token' } })
  );
});

test('rechaza respuestas inconsistentes en lugar de mostrar cifras falsas', async () => {
  global.fetch = jest.fn(async url => respuesta({
    mes: mesDe(url), total: 1, presentes: 0, ausentes: 0, justificados: 0, sin_marcar: 0, recientes: []
  }));
  render(<AlumnoAsistencias alumnoId="atleta-1" />);
  expect(await screen.findByText('No se pudo interpretar el resumen de asistencias.')).toBeInTheDocument();
  expect(screen.queryByText(/No hay registros de asistencia/)).not.toBeInTheDocument();
});

test('muestra tres registros recientes y conserva los contadores de todo el mes', async () => {
  global.fetch = jest.fn(async url => respuesta({
    mes: mesDe(url), total: 8, presentes: 8, ausentes: 0, justificados: 0, sin_marcar: 0,
    recientes: [20, 19, 18].map(dia => ({
      fecha: `${mesDe(url)}-${dia}`, grupo: 'Grupo', hora_inicio: '16:00', estado: 'presente'
    }))
  }));
  render(<AlumnoAsistencias alumnoId="atleta-1" />);
  expect(await screen.findByText('Últimos registros')).toBeInTheDocument();
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
  expect(within(screen.getByText('Presentes').parentElement).getByText('8')).toBeInTheDocument();
});

test('cambiar de mes consulta ese período y distingue la ausencia de registros', async () => {
  global.fetch = jest.fn(async url => respuesta(mesDe(url) === '2020-10'
    ? { mes: '2020-10', total: 0, presentes: 0, ausentes: 0, justificados: 0, sin_marcar: 0, recientes: [] }
    : { mes: mesDe(url), total: 1, presentes: 1, ausentes: 0, justificados: 0, sin_marcar: 0, recientes: [{ fecha: `${mesDe(url)}-01`, grupo: 'Grupo', hora_inicio: '', estado: 'presente' }] }));
  render(<AlumnoAsistencias alumnoId="atleta-1" />);
  expect(await screen.findByText('Últimos registros')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Mes'), { target: { value: '2020-10' } });
  expect(await screen.findByText(/No hay registros de asistencia/)).toBeInTheDocument();
  expect(screen.queryByText('Últimos registros')).not.toBeInTheDocument();
  expect(global.fetch).toHaveBeenLastCalledWith(expect.stringContaining('?mes=2020-10'), expect.any(Object));
});

test('muestra errores sin presentarlos como cero y permite reintentar', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce(respuesta({ error: 'Consulta no disponible' }, false))
    .mockImplementationOnce(async url => respuesta({ mes: mesDe(url), total: 0, presentes: 0, ausentes: 0, justificados: 0, sin_marcar: 0, recientes: [] }));
  render(<AlumnoAsistencias alumnoId="atleta-1" />);
  expect(await screen.findByText('Consulta no disponible')).toBeInTheDocument();
  expect(screen.queryByText(/No hay registros de asistencia/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByText(/No hay registros de asistencia/)).toBeInTheDocument();
});

test.each(['admin', 'super_admin', 'admin_dos', 'coordinador'])('la ficha de %s con permisos consulta la asistencia del atleta mostrado', async rol => {
  localStorage.setItem('rol', rol);
  localStorage.setItem('usuario', JSON.stringify({ permisos: ['asistencias.view', 'alumnos.view'] }));
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  global.fetch = jest.fn(async url => {
    if (url.includes('/api/alumnos/')) return respuesta({ _id: 'atleta-1', nombres: 'Ana', apellidos: 'Pérez', activo: true });
    if (url.includes('/api/asistencias/alumno/')) return respuesta({ mes: mesDe(url), total: 0, presentes: 0, ausentes: 0, justificados: 0, sin_marcar: 0, recientes: [] });
    throw new Error(`Consulta inesperada: ${url}`);
  });
  render(<MemoryRouter initialEntries={['/alumno/atleta-1']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Routes><Route path="/alumno/:id" element={<AlumnoDetalle />} /></Routes>
  </MemoryRouter>);
  expect(await screen.findByText('Ana Pérez')).toBeInTheDocument();
  expect(await screen.findByText(/No hay registros de asistencia/)).toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/asistencias/alumno/atleta-1?mes='), expect.any(Object));
  log.mockRestore();
});

test.each([
  ['admin_dos', '', ['asistencias.view']],
  ['admin_dos', '', ['alumnos.view']],
  ['admin_dos', '', []],
  ['entrenador', '', ['asistencias.view', 'alumnos.view']],
  ['usuario', '', ['asistencias.view', 'alumnos.view']],
  ['admin', 'entrenador', ['asistencias.view', 'alumnos.view']]
])('no consulta el resumen sin acceso administrativo: rol=%s perfil activo=%s permisos=%j', async (rol, rolActivo, permisos) => {
  localStorage.setItem('rol', rol);
  if (rolActivo) localStorage.setItem('rolActivo', rolActivo);
  localStorage.setItem('usuario', JSON.stringify({ permisos }));
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  global.fetch = jest.fn(async () => respuesta({ _id: 'atleta-1', nombres: 'Ana', apellidos: 'Pérez', activo: true }));
  render(<MemoryRouter initialEntries={['/alumno/atleta-1']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Routes><Route path="/alumno/:id" element={<AlumnoDetalle />} /></Routes>
  </MemoryRouter>);
  expect(await screen.findByText('Ana Pérez')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Asistencias' })).not.toBeInTheDocument();
  expect(global.fetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/asistencias/alumno/'), expect.any(Object));
  log.mockRestore();
});
