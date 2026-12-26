import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import MiPerfilEntrenador from './MiPerfilEntrenador';

const originalFetch = global.fetch;
const perfil = {
  nombre: 'Ana', apellido: 'Pérez', cedula: '12345678', fecha_nacimiento: '1990-01-02T00:00:00.000Z', telefono: '04121234567',
  correo: 'ana@example.com', direccion: 'Centro', especialidad: 'Voleibol',
  nivel_instruccion: 'Universitario', experiencia_previa: 'Cinco años',
  certificaciones: ['/uploads/academia/entrenadores/certificaciones/curso.pdf']
};
const json = (data, ok = true) => ({ ok, json: async () => data });

beforeEach(() => {
  localStorage.setItem('token', 'token');
  global.fetch = jest.fn(async () => json({ perfil }));
});

afterEach(() => {
  global.fetch = originalFetch;
  localStorage.clear();
});

test('muestra la información profesional y consulta de certificaciones', async () => {
  render(<MiPerfilEntrenador />);
  expect(await screen.findByText('Ana Pérez')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Información profesional' }));
  expect(screen.getByText('Voleibol')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Ver documento/ }).getAttribute('href')).toEqual(expect.stringContaining(perfil.certificaciones[0]));
  expect(screen.queryByRole('button', { name: /eliminar certificación/i })).not.toBeInTheDocument();
});

test('permite editar contacto y conserva lo escrito si falla el guardado', async () => {
  global.fetch.mockImplementation(async (url, options = {}) => {
    if (options.method === 'PATCH') {
      if (JSON.parse(options.body).telefono === 'nuevo') return json({ error: 'Error al guardar' }, false);
      return json({ perfil: { ...perfil, telefono: '04140000000' }, mensaje: 'Datos guardados.' });
    }
    return json({ perfil });
  });
  render(<MiPerfilEntrenador />);
  fireEvent.click(await screen.findByRole('button', { name: 'Editar datos' }));
  expect(screen.queryByRole('textbox', { name: 'Especialidad' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox', { name: 'Teléfono' }), { target: { value: 'nuevo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  expect(await screen.findByText('Error al guardar')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Teléfono' })).toHaveValue('nuevo');
  fireEvent.change(screen.getByRole('textbox', { name: 'Teléfono' }), { target: { value: '04140000000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  expect(await screen.findByText('Datos guardados.')).toBeInTheDocument();
  expect(screen.getByText('04140000000')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenLastCalledWith(
    expect.stringContaining('/api/entrenadores/mi-perfil'),
    expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ telefono: '04140000000', correo: 'ana@example.com', direccion: 'Centro' }) })
  );
});

test('edita cédula y fecha sin modificar el acceso', async () => {
  global.fetch.mockImplementation(async (url, options = {}) => options.method === 'PATCH'
    ? json({ perfil: { ...perfil, cedula: '87654321', fecha_nacimiento: '2000-02-29T00:00:00.000Z' } })
    : json({ perfil }));
  render(<MiPerfilEntrenador />);
  fireEvent.click(await screen.findByRole('button', { name: 'Editar datos' }));
  expect(screen.getByLabelText('Fecha de nacimiento')).toHaveValue('1990-01-02');
  fireEvent.change(screen.getByLabelText(/Cédula/), { target: { value: '87654321' } });
  fireEvent.change(screen.getByLabelText('Fecha de nacimiento'), { target: { value: '2000-02-29' } });
  expect(screen.queryByLabelText(/Contraseña actual para cambiar el correo/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  expect(await screen.findByText('Datos personales actualizados.')).toBeInTheDocument();
  expect(screen.getByText('87654321')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenLastCalledWith(expect.stringContaining('/api/entrenadores/mi-perfil'),
    expect.objectContaining({ method: 'PATCH', body: JSON.stringify({
      telefono: perfil.telefono, correo: perfil.correo, direccion: perfil.direccion,
      cedula: '87654321', fecha_nacimiento: '2000-02-29'
    }) }));
});

test('al cambiar el correo advierte del nuevo acceso y exige contraseña', async () => {
  global.fetch.mockImplementation(async (url, options = {}) => options.method === 'PATCH'
    ? json({ perfil: { ...perfil, correo: 'nuevo@example.com' } })
    : json({ perfil }));
  render(<MiPerfilEntrenador />);
  fireEvent.click(await screen.findByRole('button', { name: 'Editar datos' }));
  fireEvent.change(screen.getByLabelText(/^Correo/), { target: { value: 'Nuevo@example.com' } });
  expect(screen.getByText(/todos los perfiles vinculados/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/Contraseña actual para cambiar el correo/), { target: { value: 'actual' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  expect(await screen.findByText('Datos personales actualizados.')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenLastCalledWith(expect.stringContaining('/api/entrenadores/mi-perfil'),
    expect.objectContaining({ body: JSON.stringify({
      telefono: perfil.telefono, correo: 'Nuevo@example.com', direccion: perfil.direccion, clave_actual: 'actual'
    }) }));
});

test('al cancelar descarta cambios de correo y contraseña', async () => {
  render(<MiPerfilEntrenador />);
  fireEvent.click(await screen.findByRole('button', { name: 'Editar datos' }));
  fireEvent.change(screen.getByLabelText(/^Correo/), { target: { value: 'nuevo@example.com' } });
  fireEvent.change(screen.getByLabelText(/Contraseña actual para cambiar el correo/), { target: { value: 'actual' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Editar datos' }));
  expect(screen.getByLabelText(/^Correo/)).toHaveValue('ana@example.com');
  fireEvent.change(screen.getByLabelText(/^Correo/), { target: { value: 'nuevo@example.com' } });
  expect(screen.getByLabelText(/Contraseña actual para cambiar el correo/)).toHaveValue('');
});

test('cambiar solo la fecha no solicita contraseña ni modifica el acceso', async () => {
  global.fetch.mockImplementation(async (url, options = {}) => options.method === 'PATCH'
    ? json({ perfil: { ...perfil, fecha_nacimiento: '2000-02-29T00:00:00.000Z' } })
    : json({ perfil }));
  render(<MiPerfilEntrenador />);
  fireEvent.click(await screen.findByRole('button', { name: 'Editar datos' }));
  fireEvent.change(screen.getByLabelText('Fecha de nacimiento'), { target: { value: '2000-02-29' } });
  expect(screen.queryByLabelText(/Contraseña actual para cambiar el correo/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  expect(await screen.findByText('Datos personales actualizados.')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenLastCalledWith(expect.stringContaining('/api/entrenadores/mi-perfil'),
    expect.objectContaining({ body: JSON.stringify({
      telefono: perfil.telefono, correo: perfil.correo, direccion: perfil.direccion, fecha_nacimiento: '2000-02-29'
    }) }));
});

test('valida la confirmación y cambia la contraseña mediante el endpoint existente', async () => {
  global.fetch.mockImplementation(async (url, options = {}) => options.method === 'PATCH'
    ? json({ message: 'Contraseña actualizada.' })
    : json({ perfil }));
  render(<MiPerfilEntrenador />);
  await screen.findByText('Ana Pérez');
  fireEvent.click(screen.getByRole('tab', { name: 'Seguridad' }));
  fireEvent.change(screen.getByLabelText(/^Contraseña actual/), { target: { value: 'anterior' } });
  fireEvent.change(screen.getByLabelText(/^Nueva contraseña/), { target: { value: 'nueva-clave' } });
  fireEvent.change(screen.getByLabelText(/^Confirmar nueva contraseña/), { target: { value: 'otra-clave' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar contraseña' }));
  expect(await screen.findByText('La confirmación de contraseña no coincide.')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText(/^Confirmar nueva contraseña/), { target: { value: 'nueva-clave' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar contraseña' }));
  expect(await screen.findByText('Contraseña actualizada.')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByLabelText(/^Contraseña actual/)).toHaveValue(''));
  expect(global.fetch).toHaveBeenLastCalledWith(
    expect.stringContaining('/api/configuracion/cambiar-clave'),
    expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ clave_actual: 'anterior', clave_nueva: 'nueva-clave', confirmar_clave_nueva: 'nueva-clave' }) })
  );
});

test('cambia entre pestañas sin perder los datos de contacto ni la contraseña pendientes', async () => {
  render(<MiPerfilEntrenador />);
  const personal = await screen.findByRole('tab', { name: 'Datos personales' });
  const profesional = screen.getByRole('tab', { name: 'Información profesional' });
  const seguridad = screen.getByRole('tab', { name: 'Seguridad' });
  expect(personal).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('tabpanel', { name: 'Datos personales' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Editar datos' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Teléfono' }), { target: { value: '04140000000' } });
  fireEvent.click(seguridad);
  expect(seguridad).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('tabpanel', { name: 'Seguridad' })).toBeVisible();
  fireEvent.change(screen.getByLabelText(/^Contraseña actual/), { target: { value: 'pendiente' } });
  fireEvent.click(profesional);
  expect(screen.getByRole('tabpanel', { name: 'Información profesional' })).toBeVisible();
  expect(screen.queryByRole('textbox', { name: 'Teléfono' })).not.toBeInTheDocument();
  fireEvent.click(personal);
  expect(screen.getByRole('textbox', { name: 'Teléfono' })).toHaveValue('04140000000');
  fireEvent.click(seguridad);
  expect(screen.getByLabelText(/^Contraseña actual/)).toHaveValue('pendiente');
});

test('muestra error de carga y permite reintentar', async () => {
  global.fetch.mockResolvedValueOnce(json({ error: 'Perfil no disponible' }, false)).mockResolvedValueOnce(json({ perfil }));
  render(<MiPerfilEntrenador />);
  expect(await screen.findByText('Perfil no disponible')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByText('Ana Pérez')).toBeInTheDocument();
});
