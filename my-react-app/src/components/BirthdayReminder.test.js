import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import BirthdayReminder from './BirthdayReminder';

const originalFetch = global.fetch;
const persona = { id: 'a1', nombre: 'Ana QA', sede: 'Centro', foto: '', tipo: 'alumno' };
const payload = { fecha: '2026-12-02', tenantId: 'alfa', cumpleaneros: [persona] };

beforeEach(() => {
  localStorage.setItem('token', 'qa-token');
  localStorage.setItem('tenantId', 'alfa');
  localStorage.setItem('rol', 'admin');
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => payload }));
});
afterEach(() => { global.fetch = originalFetch; localStorage.clear(); });

test.each(['admin', 'super_admin', 'admin_dos', 'coordinador'])('muestra un dialogo con el cumpleañero para %s', async (rol) => {
  localStorage.setItem('rol', rol);
  localStorage.setItem('usuario', JSON.stringify({ rol, permisos: ['alumnos.view', 'entrenadores.view'] }));
  render(<BirthdayReminder />);
  expect(await screen.findByRole('dialog', { name: 'Cumpleaños de hoy' })).toHaveAccessibleDescription('Hoy tenemos 1 cumpleañero. ¡Recuerda felicitarlo!');
  expect(screen.getByText('Ana QA')).toBeInTheDocument();
  expect(screen.getByText('Atleta · Centro')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/cumpleaneros/recordatorio-dia'), expect.objectContaining({
    method: 'POST', headers: { Authorization: 'Bearer qa-token' }
  }));
});

test('muestra todos los cumpleañeros y permite cerrar el aviso', async () => {
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({ ...payload, cumpleaneros: [persona, { ...persona, id: 'e1', tipo: 'entrenador', nombre: 'Pedro QA' }] }) });
  render(<BirthdayReminder />);
  expect(await screen.findByText(/Hoy tenemos 2 cumpleañeros/)).toBeInTheDocument();
  expect(screen.getByText('Pedro QA')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar aviso de cumpleaños' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test.each(['Entendido', 'Escape'])('permite cerrar el dialogo con %s', async (accion) => {
  render(<BirthdayReminder />);
  const dialogo = await screen.findByRole('dialog', { name: 'Cumpleaños de hoy' });
  if (accion === 'Escape') fireEvent.keyDown(dialogo, { key: 'Escape' });
  else fireEvent.click(screen.getByRole('button', { name: 'Entendido' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test.each(['usuario', 'entrenador', 'staff'])('no consulta el aviso para %s', (rol) => {
  localStorage.setItem('rol', rol);
  render(<BirthdayReminder />);
  expect(global.fetch).not.toHaveBeenCalled();
});

test.each(['usuario', 'entrenador', 'coordinador'])('respeta el rol activo %s aunque la cuenta tambien tenga perfil administrador', (rolActivo) => {
  localStorage.setItem('rolActivo', rolActivo);
  localStorage.setItem('usuario', JSON.stringify({ rol: 'admin', permisos: ['alumnos.view', 'entrenadores.view'] }));
  if (rolActivo === 'coordinador') localStorage.setItem('usuario', JSON.stringify({ rol: 'admin', permisos: [] }));
  render(<BirthdayReminder />);
  expect(global.fetch).not.toHaveBeenCalled();
});

test.each([[[]], [['alumnos.view']], [['entrenadores.view']]])('no consulta ni muestra el aviso de admin_dos sin ambos permisos: %j', (permisos) => {
  localStorage.setItem('rol', 'admin_dos');
  localStorage.setItem('usuario', JSON.stringify({ rol: 'admin_dos', permisos }));
  render(<BirthdayReminder />);
  expect(global.fetch).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test('permite el aviso con admin_dos como perfil activo de una cuenta administradora', async () => {
  localStorage.setItem('rolActivo', 'admin_dos');
  localStorage.setItem('usuario', JSON.stringify({ rol: 'admin', permisos: ['alumnos.view', 'entrenadores.view'] }));
  render(<BirthdayReminder />);
  expect(await screen.findByText('Ana QA')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('no muestra avisos vacios o que el servidor ya registro para ese dia', async () => {
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({ ...payload, cumpleaneros: [] }) });
  render(<BirthdayReminder />);
  await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test.each(['admin', 'admin_dos'])('StrictMode comparte la consulta de %s para no consumir el aviso antes de mostrarlo', async (rol) => {
  localStorage.setItem('rol', rol);
  localStorage.setItem('usuario', JSON.stringify({ rol, permisos: ['alumnos.view', 'entrenadores.view'] }));
  render(<React.StrictMode><BirthdayReminder /></React.StrictMode>);
  expect(await screen.findByText('Ana QA')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('muestra un error y permite reintentar sin anunciar un cumpleaños falso', async () => {
  global.fetch.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Error consultando cumpleaños' }) });
  render(<BirthdayReminder />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Error consultando cumpleaños');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByText('Ana QA')).toBeInTheDocument();
});

test('rechaza datos de otra academia', async () => {
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({ ...payload, tenantId: 'beta' }) });
  render(<BirthdayReminder />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Respuesta inválida');
  expect(screen.queryByText('Ana QA')).not.toBeInTheDocument();
});
