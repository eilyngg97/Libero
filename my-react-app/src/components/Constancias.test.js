import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Constancias from './Constancias';

test('representantes solo ven los tipos disponibles devueltos por el backend', async () => {
  const originalFetch = global.fetch;
  global.fetch = jest.fn(async (url) => ({
    ok: true,
    json: async () => url.endsWith('/tipos-disponibles') ? ['asistencia'] : []
  }));
  localStorage.setItem('rol', 'usuario');
  try {
    render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Constancias /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Tipo de constancia' })).toHaveTextContent('Constancia de asistencia'));
    fireEvent.mouseDown(screen.getByLabelText('Tipo de constancia'));
    expect(screen.queryByRole('option', { name: 'Constancia simple' })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Constancia de asistencia' })).toBeInTheDocument();
  } finally {
    global.fetch = originalFetch;
    localStorage.clear();
  }
});

test('genera asistencia con fechas y horas opcionales y envia el rango seleccionado', async () => {
  const originalFetch = global.fetch;
  const originalCreateObjectURL = URL.createObjectURL;
  global.fetch = jest.fn(async (url, options = {}) => options.method === 'POST'
    ? { ok: true, blob: async () => new Blob(['%PDF']) }
    : { ok: true, json: async () => [] });
  URL.createObjectURL = jest.fn(() => 'blob:constancia-prueba');
  localStorage.setItem('rol', 'admin');
  try {
    render(
      <MemoryRouter initialEntries={[{ pathname: '/constancias', state: { alumno: { _id: 'alumno1', nombres: 'Ana', apellidos: 'Perez', sede: { nombre: 'Centro' } } } }]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Constancias />
      </MemoryRouter>
    );
    fireEvent.mouseDown(screen.getByLabelText('Tipo de constancia'));
    fireEvent.click(await screen.findByRole('option', { name: 'Constancia de asistencia' }));
    const desde = screen.getByLabelText('Fecha desde (opcional)');
    const hasta = screen.getByLabelText('Fecha hasta (opcional)');
    const generar = screen.getByRole('button', { name: 'Generar PDF' });
    expect(screen.getByLabelText('Hora desde (opcional)')).toHaveValue('');
    expect(screen.getByLabelText('Hora hasta (opcional)')).toHaveValue('');
    fireEvent.change(desde, { target: { value: '' } });
    expect(generar).toBeEnabled();
    fireEvent.click(generar);
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(1));
    const firstPost = global.fetch.mock.calls.find(([, options]) => options?.method === 'POST');
    expect(JSON.parse(firstPost[1].body)).toMatchObject({ eventoFecha: '', eventoFechaHasta: '', eventoHoraDesde: '', eventoHoraHasta: '' });
    fireEvent.change(desde, { target: { value: '2026-11-10' } });
    fireEvent.change(hasta, { target: { value: '2026-11-09' } });
    expect(generar).toBeDisabled();
    fireEvent.change(hasta, { target: { value: '2026-11-12' } });
    expect(generar).toBeEnabled();
    fireEvent.click(generar);
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(2));
    const posts = global.fetch.mock.calls.filter(([, options]) => options?.method === 'POST');
    expect(JSON.parse(posts[1][1].body)).toMatchObject({ eventoFecha: '2026-11-10', eventoFechaHasta: '2026-11-12', eventoHoraDesde: '', eventoHoraHasta: '' });
  } finally {
    global.fetch = originalFetch;
    URL.createObjectURL = originalCreateObjectURL;
    localStorage.clear();
  }
}, 15000);

test('incluye los formatos del tenant en el selector de emision junto a los predeterminados', async () => {
  const originalFetch = global.fetch;
  global.fetch = jest.fn(async (url) => ({
    ok: true,
    json: async () => url.endsWith('/api/constancias/entrenadores')
      ? []
      : [{ value: 'personalizado_equipo', label: 'Constancias del equipo' }]
  }));
  localStorage.setItem('rol', 'admin');
  try {
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Constancias />
      </MemoryRouter>
    );
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/constancias/formatos-personalizados'),
      expect.any(Object)
    ));
    fireEvent.mouseDown(screen.getByLabelText('Tipo de constancia'));
    const customOption = await screen.findByRole('option', { name: 'Constancias del equipo' });
    expect(screen.getAllByRole('option')).toHaveLength(6);
    fireEvent.click(customOption);
    expect(screen.getByRole('combobox', { name: 'Tipo de constancia' })).toHaveTextContent('Constancias del equipo');
  } finally {
    global.fetch = originalFetch;
    localStorage.clear();
  }
});

test.each(['admin', 'admin_dos', 'coordinador'])('selecciona un entrenador y genera un formato personalizado como %s sin exigir alumno', async (rol) => {
  const originalFetch = global.fetch;
  const originalCreateObjectURL = URL.createObjectURL;
  const entrenador = { _id: '507f1f77bcf86cd799439022', nombre: 'Luis', apellido: 'Gomez', cedula: '12345678' };
  global.fetch = jest.fn(async (url, options = {}) => {
    if (options.method === 'POST') return { ok: true, blob: async () => new Blob(['%PDF']) };
    return {
      ok: true,
      json: async () => url.endsWith('/api/constancias/entrenadores') ? [entrenador] : [{
        value: 'personalizado_equipo', label: 'Constancias del equipo',
        requisitos: { alumno: false, entrenador: true, horario: false, asistencia: false }
      }]
    };
  });
  URL.createObjectURL = jest.fn(() => 'blob:constancia-prueba');
  localStorage.setItem('rol', rol);
  localStorage.setItem('usuario', JSON.stringify({ rol, permisos: ['constancias.view', 'constancias.manage', 'alumnos.view'] }));
  try {
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Constancias />
      </MemoryRouter>
    );
    fireEvent.mouseDown(screen.getByLabelText('Tipo de constancia'));
    fireEvent.click(await screen.findByRole('option', { name: 'Constancias del equipo' }));
    expect(screen.getByRole('button', { name: 'Generar PDF' })).toBeDisabled();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: /Seleccionar entrenador/ }));
    fireEvent.click(await screen.findByRole('option', { name: /Luis Gomez/ }));
    expect(screen.getByRole('combobox', { name: /Buscar alumno/ })).not.toBeRequired();
    const generar = screen.getByRole('button', { name: 'Generar PDF' });
    expect(generar).toBeEnabled();
    fireEvent.click(generar);
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/constancias$/),
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining(`"entrenadorId":"${entrenador._id}"`)
      })
    ));
    const post = global.fetch.mock.calls.find(([, options]) => options?.method === 'POST');
    expect(JSON.parse(post[1].body)).toMatchObject({ alumnoId: '', entrenadorId: entrenador._id, tipo: 'personalizado_equipo' });
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
  } finally {
    global.fetch = originalFetch;
    URL.createObjectURL = originalCreateObjectURL;
    localStorage.clear();
  }
}, 15000);

test.each(['admin_dos', 'coordinador'])('busca alumnos con token y genera retiro y listado como %s', async (rol) => {
  const originalFetch = global.fetch;
  const originalCreateObjectURL = URL.createObjectURL;
  const alumno = { _id: 'alumno1', nombres: 'Ana', apellidos: 'Perez', cedula: '123', sede: { nombre: 'Centro' } };
  localStorage.setItem('token', 'qa-constancias-token');
  localStorage.setItem('rol', rol);
  localStorage.setItem('usuario', JSON.stringify({ rol, permisos: ['constancias.view', 'constancias.manage', 'alumnos.view'] }));
  global.fetch = jest.fn(async (url, options = {}) => {
    if (options.method === 'POST') return { ok: true, blob: async () => new Blob(['%PDF']) };
    return { ok: true, json: async () => url.includes('/api/alumnos?') ? { alumnos: [alumno] } : [] };
  });
  URL.createObjectURL = jest.fn(() => 'blob:constancia-prueba');
  try {
    render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Constancias /></MemoryRouter>);
    expect(screen.getByLabelText(/Fecha de emisión/)).toBeEnabled();
    fireEvent.change(screen.getByRole('combobox', { name: /Buscar alumno/ }), { target: { value: 'Ana' } });
    fireEvent.click(await screen.findByRole('option', { name: /Ana Perez/ }));
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/alumnos?search=Ana&incluirBajas=1'),
      expect.objectContaining({ headers: { Authorization: 'Bearer qa-constancias-token' } })
    );
    fireEvent.mouseDown(screen.getByLabelText('Tipo de constancia'));
    expect(screen.getByRole('option', { name: 'Constancia con listado de alumnos' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'Constancia de retiro' }));
    fireEvent.click(screen.getByRole('button', { name: 'Generar PDF' }));
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(1));
    fireEvent.mouseDown(screen.getByLabelText('Tipo de constancia'));
    fireEvent.click(screen.getByRole('option', { name: 'Constancia con listado de alumnos' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Buscar y seleccionar alumnos' }), { target: { value: 'Ana' } });
    fireEvent.click(await screen.findByRole('option', { name: /Ana Perez/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Generar PDF' }));
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(2));
    const posts = global.fetch.mock.calls.filter(([, options]) => options?.method === 'POST');
    expect(JSON.parse(posts[0][1].body)).toMatchObject({ tipo: 'retiro', alumnoId: alumno._id });
    expect(JSON.parse(posts[1][1].body)).toMatchObject({ tipo: 'listado_alumnos', alumnoIds: [alumno._id] });
  } finally {
    global.fetch = originalFetch;
    URL.createObjectURL = originalCreateObjectURL;
    localStorage.clear();
  }
}, 15000);

test.each([
  ['admin_dos', ['constancias.view'], undefined],
  ['usuario', ['constancias.manage', 'alumnos.view'], undefined],
  ['entrenador', ['constancias.manage', 'alumnos.view'], undefined],
  ['admin', ['constancias.view'], 'admin_dos'],
  ['admin', ['constancias.manage', 'alumnos.view'], 'entrenador']
])('no muestra acciones administrativas a %s con permisos %j y perfil activo %s', async (rol, permisos, rolActivo) => {
  const originalFetch = global.fetch;
  localStorage.setItem('rol', rol);
  localStorage.setItem('usuario', JSON.stringify({ rol, permisos }));
  if (rolActivo) localStorage.setItem('rolActivo', rolActivo);
  global.fetch = jest.fn(async (url) => ({
    ok: true, json: async () => url.endsWith('/tipos-disponibles') ? ['simple'] : []
  }));
  try {
    render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Constancias /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Tipo de constancia' })).toHaveTextContent('Constancia simple'));
    expect(screen.queryByRole('combobox', { name: /Buscar alumno/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /Seleccionar entrenador/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Fecha de emisión/)).toBeDisabled();
    fireEvent.mouseDown(screen.getByLabelText('Tipo de constancia'));
    expect(screen.queryByRole('option', { name: 'Constancia de retiro' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Constancia con listado de alumnos' })).not.toBeInTheDocument();
    expect(global.fetch.mock.calls.some(([url]) => url.endsWith('/api/constancias/entrenadores'))).toBe(false);
  } finally {
    global.fetch = originalFetch;
    localStorage.clear();
  }
});

test('gestionar constancias no concede acceso a la busqueda de alumnos', async () => {
  const originalFetch = global.fetch;
  localStorage.setItem('rol', 'admin_dos');
  localStorage.setItem('usuario', JSON.stringify({ permisos: ['constancias.manage'] }));
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => [] }));
  try {
    render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Constancias /></MemoryRouter>);
    expect(screen.queryByRole('combobox', { name: /Buscar alumno/ })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Seleccionar entrenador' })).toBeInTheDocument();
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/constancias/entrenadores'), expect.any(Object)
    ));
    expect(global.fetch.mock.calls.some(([url]) => url.includes('/api/alumnos?'))).toBe(false);
  } finally {
    global.fetch = originalFetch;
    localStorage.clear();
  }
});

test('muestra el error de busqueda de alumnos en vez de aparentar que no hay resultados', async () => {
  const originalFetch = global.fetch;
  localStorage.setItem('rol', 'admin_dos');
  localStorage.setItem('usuario', JSON.stringify({ permisos: ['constancias.manage', 'alumnos.view'] }));
  global.fetch = jest.fn(async (url) => url.includes('/api/alumnos?')
    ? { ok: false, json: async () => ({ error: 'No tienes permiso para buscar alumnos.' }) }
    : { ok: true, json: async () => [] });
  try {
    render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Constancias /></MemoryRouter>);
    fireEvent.change(screen.getByRole('combobox', { name: /Buscar alumno/ }), { target: { value: 'Ana' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes permiso para buscar alumnos.');
  } finally {
    global.fetch = originalFetch;
    localStorage.clear();
  }
});

test('habilita campos de horario y asistencia segun las variables del formato personalizado', async () => {
  const originalFetch = global.fetch;
  global.fetch = jest.fn(async (url) => ({
    ok: true,
    json: async () => url.endsWith('/api/constancias/entrenadores') ? [] : [{
      value: 'personalizado_equipo', label: 'Constancias del equipo',
      requisitos: { alumno: true, entrenador: false, horario: true, asistencia: true }
    }]
  }));
  localStorage.setItem('rol', 'admin');
  try {
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Constancias />
      </MemoryRouter>
    );
    fireEvent.mouseDown(screen.getByLabelText('Tipo de constancia'));
    fireEvent.click(await screen.findByRole('option', { name: 'Constancias del equipo' }));
    expect(screen.getByRole('combobox', { name: 'Dias de entrenamiento' })).toBeVisible();
    expect(screen.getByLabelText('Hora de inicio')).toBeVisible();
    expect(screen.getByLabelText('Motivo del evento')).toBeVisible();
    expect(screen.getByRole('combobox', { name: /Buscar alumno/ })).toBeRequired();
    expect(screen.getByRole('button', { name: 'Generar PDF' })).toBeDisabled();
  } finally {
    global.fetch = originalFetch;
    localStorage.clear();
  }
}, 15000);
