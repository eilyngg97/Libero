import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ConsentimientoWhatsApp from './ConsentimientoWhatsApp';

const fetchOriginal = global.fetch;
const respuesta = (autorizado, telefono = '+58 **** 1234') => ({
  ok: true, json: async () => ({ autorizado, telefono, revision_telefono: telefono ? 'revision-prueba' : null })
});
const control = () => screen.getByRole('switch', { name: /Recibir recordatorios/ });

beforeEach(() => {
  localStorage.setItem('token', 'qa-token');
  global.fetch = jest.fn().mockResolvedValue(respuesta(false));
});

afterEach(() => {
  global.fetch = fetchOriginal;
  localStorage.clear();
});

test('inicia desactivado, consulta autenticada sin guardar y bloquea cambios mientras carga', async () => {
  let completar;
  global.fetch.mockImplementation(() => new Promise((resolve) => { completar = resolve; }));
  render(<ConsentimientoWhatsApp />);
  expect(control()).not.toBeChecked();
  expect(control()).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('Procesando');
  expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/whatsapp/consentimiento'), {
    method: 'GET', headers: { Authorization: 'Bearer qa-token' }, cache: 'no-store', signal: expect.any(AbortSignal)
  });
  await act(async () => completar(respuesta(false)));
  expect(control()).toBeEnabled();
  expect(control()).not.toBeChecked();
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Teléfono para los recordatorios: +58 **** 1234')).toBeInTheDocument();
});

test('sin teléfono permite agregarlo sin autorizar mensajes automáticamente', async () => {
  global.fetch.mockResolvedValueOnce(respuesta(false, null))
    .mockResolvedValueOnce(respuesta(false, '+58 **** 5678'));
  render(<ConsentimientoWhatsApp />);
  const campo = await screen.findByRole('textbox', { name: 'Número de contacto' });
  expect(screen.getByText('Agrega tu número para recibir recordatorios')).toBeInTheDocument();
  expect(control()).toBeDisabled();
  expect(control()).not.toBeChecked();
  expect(global.fetch).toHaveBeenCalledTimes(1);
  fireEvent.change(campo, { target: { value: '04141234567' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar número' }));
  await waitFor(() => expect(control()).toBeEnabled());
  expect(control()).not.toBeChecked();
  expect(screen.getByText('Teléfono para los recordatorios: +58 **** 5678')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenLastCalledWith(expect.stringContaining('/api/whatsapp/telefono'), expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ telefono: '04141234567' })
  }));
  expect(global.fetch.mock.calls.filter(([url, options]) => url.endsWith('/consentimiento') && options.method === 'PUT')).toHaveLength(0);
});

test('al cambiar el número autorizado muestra que debe volver a autorizar', async () => {
  global.fetch.mockResolvedValueOnce(respuesta(true)).mockResolvedValueOnce(respuesta(false, '+58 **** 5678'));
  render(<ConsentimientoWhatsApp />);
  await waitFor(() => expect(control()).toBeChecked());
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar número' }));
  expect(screen.getByText(/teléfono de contacto en la academia/i)).toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox', { name: 'Número de contacto' }), { target: { value: '4161234567' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar número' }));
  expect(await screen.findByText(/Número actualizado/)).toBeInTheDocument();
  expect(control()).not.toBeChecked();
  expect(control()).toBeEnabled();
});

test('no autoriza el número anterior mientras se edita otro', async () => {
  render(<ConsentimientoWhatsApp />);
  await waitFor(() => expect(control()).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar número' }));
  expect(control()).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(control()).toBeEnabled();
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('número inválido muestra el error sin cambiar la autorización', async () => {
  global.fetch.mockResolvedValueOnce(respuesta(false, null))
    .mockResolvedValueOnce({ ok: false, status: 422 });
  render(<ConsentimientoWhatsApp />);
  const campo = await screen.findByRole('textbox', { name: 'Número de contacto' });
  fireEvent.change(campo, { target: { value: '123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar número' }));
  expect(await screen.findByText(/Ingresa un número móvil venezolano válido, por ejemplo/)).toBeInTheDocument();
  expect(control()).toBeDisabled();
  expect(control()).not.toBeChecked();
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test('no envía un teléfono vacío', async () => {
  global.fetch.mockResolvedValueOnce(respuesta(false, null));
  render(<ConsentimientoWhatsApp />);
  await screen.findByRole('textbox', { name: 'Número de contacto' });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar número' }));
  expect(screen.getByText('Ingresa un número móvil venezolano válido.')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('si falla la actualización de teléfono pide reconsultar y bloquea la autorización', async () => {
  global.fetch.mockResolvedValueOnce(respuesta(true)).mockRejectedValueOnce(new Error('fallo'));
  render(<ConsentimientoWhatsApp />);
  await waitFor(() => expect(control()).toBeChecked());
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar número' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Número de contacto' }), { target: { value: '04141234567' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar número' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo confirmar el cambio');
  expect(control()).toBeDisabled();
  expect(control()).not.toBeChecked();
});

test('permite retirar una autorización existente aunque no haya teléfono válido', async () => {
  global.fetch.mockResolvedValueOnce(respuesta(true, null)).mockResolvedValueOnce(respuesta(false, null));
  render(<ConsentimientoWhatsApp />);
  await waitFor(() => expect(control()).toBeChecked());
  expect(control()).toBeEnabled();
  fireEvent.click(control());
  await waitFor(() => expect(control()).not.toBeChecked());
  expect(control()).toBeDisabled();
  expect(global.fetch).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ autorizado: false })
  }));
});

test('422 al autorizar muestra un mensaje seguro y reconsulta el teléfono sin reenviar autorización', async () => {
  const json = jest.fn(async () => ({ error: 'datos privados' }));
  global.fetch.mockResolvedValueOnce(respuesta(false))
    .mockResolvedValueOnce({ ok: false, status: 422, json })
    .mockResolvedValueOnce(respuesta(false, '+58 **** 5678'));
  render(<ConsentimientoWhatsApp />);
  await waitFor(() => expect(control()).toBeEnabled());
  fireEvent.click(control());
  expect(await screen.findByRole('alert')).toHaveTextContent('El teléfono registrado no es válido para WhatsApp');
  expect(screen.getByRole('alert')).toHaveTextContent('Actualízalo antes de autorizar');
  expect(json).not.toHaveBeenCalled();
  expect(control()).not.toBeChecked();
  expect(control()).toBeDisabled();
  expect(screen.queryByText(/1234/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await waitFor(() => expect(control()).toBeEnabled());
  expect(screen.getByText('Teléfono para los recordatorios: +58 **** 5678')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ method: 'GET' }));
  expect(global.fetch.mock.calls.filter(([, options]) => options.method === 'PUT')).toHaveLength(1);
});

test('si cambia el teléfono antes de autorizar, exige consultar de nuevo', async () => {
  global.fetch.mockResolvedValueOnce(respuesta(false))
    .mockResolvedValueOnce({ ok: false, status: 409 })
    .mockResolvedValueOnce(respuesta(false, '+58 **** 5678'));
  render(<ConsentimientoWhatsApp />);
  await waitFor(() => expect(control()).toBeEnabled());
  fireEvent.click(control());
  expect(await screen.findByRole('alert')).toHaveTextContent('Vuelve a consultar el número');
  expect(control()).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await waitFor(() => expect(control()).toBeEnabled());
  expect(screen.getByText('Teléfono para los recordatorios: +58 **** 5678')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ method: 'GET' }));
  expect(global.fetch.mock.calls.filter(([, options]) => options.method === 'PUT')).toHaveLength(1);
});

test('PUT puede confirmar autorización sin devolver el teléfono de la consulta', async () => {
  global.fetch.mockResolvedValueOnce(respuesta(false))
    .mockResolvedValueOnce({ ok: true, json: async () => ({ autorizado: true }) });
  render(<ConsentimientoWhatsApp />);
  await waitFor(() => expect(control()).toBeEnabled());
  fireEvent.click(control());
  await waitFor(() => expect(control()).toBeChecked());
  expect(screen.getByText('Teléfono para los recordatorios: +58 **** 1234')).toBeInTheDocument();
});

test('autoriza y retira solo por acción expresa, confirmando el estado de la respuesta', async () => {
  let completar;
  global.fetch.mockResolvedValueOnce(respuesta(false))
    .mockImplementationOnce(() => new Promise((resolve) => { completar = resolve; }))
    .mockResolvedValueOnce(respuesta(false));
  render(<ConsentimientoWhatsApp />);
  await waitFor(() => expect(control()).toBeEnabled());
  fireEvent.click(control());
  expect(control()).toBeDisabled();
  expect(control()).not.toBeChecked();
  expect(global.fetch).toHaveBeenLastCalledWith(expect.stringContaining('/api/whatsapp/consentimiento'), expect.objectContaining({
    method: 'PUT', headers: { Authorization: 'Bearer qa-token', 'Content-Type': 'application/json' },
    body: JSON.stringify({ autorizado: true, revision_telefono: 'revision-prueba' })
  }));
  await act(async () => completar(respuesta(true)));
  expect(control()).toBeChecked();
  fireEvent.click(control());
  await waitFor(() => expect(control()).toBeEnabled());
  expect(control()).not.toBeChecked();
  expect(global.fetch).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ autorizado: false })
  }));
  expect(global.fetch).toHaveBeenCalledTimes(3);
});

test('consulta autorización existente sin volver a guardarla', async () => {
  global.fetch.mockResolvedValue(respuesta(true));
  render(<ConsentimientoWhatsApp />);
  await waitFor(() => expect(control()).toBeChecked());
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('status')).toHaveTextContent('Recordatorios activados.');
});

test.each(['red', 'http', 'invalida'])('error de consulta %s se muestra y permite reintentar sin PUT', async (tipo) => {
  if (tipo === 'red') global.fetch.mockRejectedValueOnce(new Error('datos privados'));
  if (tipo === 'http') global.fetch.mockResolvedValueOnce({ ok: false, status: 500 });
  if (tipo === 'invalida') global.fetch.mockResolvedValueOnce(respuesta('true'));
  render(<ConsentimientoWhatsApp />);
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo consultar');
  expect(screen.queryByText(/datos privados/)).not.toBeInTheDocument();
  expect(control()).not.toBeChecked();
  expect(control()).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await waitFor(() => expect(control()).toBeEnabled());
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(global.fetch.mock.calls.every(([, options]) => options.method === 'GET')).toBe(true);
});

test.each([false, true])('un cambio fallido conserva autorización %s y reintenta únicamente al pulsar', async (inicial) => {
  global.fetch.mockResolvedValueOnce(respuesta(inicial))
    .mockRejectedValueOnce(new Error('error interno'))
    .mockResolvedValueOnce(respuesta(!inicial));
  render(<ConsentimientoWhatsApp />);
  await waitFor(() => expect(control()).toBeEnabled());
  fireEvent.click(control());
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo guardar');
  expect(control().checked).toBe(inicial);
  expect(global.fetch).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await waitFor(() => expect(control().checked).toBe(!inicial));
  expect(global.fetch).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ autorizado: !inicial, ...(!inicial ? { revision_telefono: 'revision-prueba' } : {}) })
  }));
});

test.each(['GET', 'PUT'])('404 en %s muestra información sin exponer datos y permite consultar otra vez', async (metodo) => {
  const json = jest.fn(async () => ({ representante: 'datos privados' }));
  if (metodo === 'PUT') global.fetch.mockResolvedValueOnce(respuesta(true));
  global.fetch.mockResolvedValueOnce({ ok: false, status: 404, json });
  render(<ConsentimientoWhatsApp />);
  if (metodo === 'PUT') {
    await screen.findByText('Recordatorios activados.');
    fireEvent.click(control());
  }
  expect(await screen.findByRole('alert')).toHaveTextContent('No se encontró un representante');
  expect(json).not.toHaveBeenCalled();
  expect(control()).toBeDisabled();
  expect(control()).not.toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await waitFor(() => expect(control()).toBeEnabled());
  expect(global.fetch).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ method: 'GET' }));
});

test('sin token no realiza solicitudes y muestra error de sesión', async () => {
  localStorage.removeItem('token');
  render(<ConsentimientoWhatsApp />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Inicia sesión nuevamente');
  expect(control()).toBeDisabled();
  expect(global.fetch).not.toHaveBeenCalled();
});

test('al desmontar cancela también una actualización en curso', async () => {
  global.fetch.mockResolvedValueOnce(respuesta(false)).mockImplementationOnce(() => new Promise(() => {}));
  const { unmount } = render(<ConsentimientoWhatsApp />);
  await waitFor(() => expect(control()).toBeEnabled());
  fireEvent.click(control());
  const signal = global.fetch.mock.calls[1][1].signal;
  expect(signal.aborted).toBe(false);
  unmount();
  expect(signal.aborted).toBe(true);
});
