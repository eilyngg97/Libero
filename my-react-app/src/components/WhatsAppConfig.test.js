import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import WhatsAppConfig from './WhatsAppConfig';
import ProtectedRoute from './ProtectedRoute';
import Sidebar from './Sidebar';

const fetchOriginal = global.fetch;
const datos = (cambios = {}) => ({
  configuracion: { habilitado: false, limite_24h: null, url_portal: 'https://portal.example' },
  consumo: { global_24h: 12, academia_24h: 3, limite_global_24h: 250 },
  envios_reales_habilitados: false, academia_excluida: false, ...cambios
});
const respuesta = (data = datos()) => ({ ok: true, json: async () => data });
const cargar = async () => {
  render(<WhatsAppConfig />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeEnabled());
};
const guardar = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
const cambiarCupo = (value) => fireEvent.change(screen.getByRole('spinbutton', { name: 'Cupo por 24 horas' }), { target: { value } });

beforeEach(() => {
  localStorage.setItem('rol', 'super_admin');
  localStorage.setItem('token', 'qa-token');
  global.fetch = jest.fn().mockResolvedValue(respuesta());
});

afterEach(() => {
  global.fetch = fetchOriginal;
  localStorage.clear();
});

test('consulta autenticada, bloquea durante carga y muestra restricciones y consumo', async () => {
  let completar;
  global.fetch.mockImplementationOnce(() => new Promise((resolve) => { completar = resolve; }));
  render(<WhatsAppConfig />);
  expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
  expect(screen.getByRole('switch')).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('Procesando');
  expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/whatsapp/configuracion'), {
    method: 'GET', headers: { Authorization: 'Bearer qa-token' }, cache: 'no-store', signal: expect.any(AbortSignal)
  });
  await act(async () => completar(respuesta(datos({ academia_excluida: true }))));
  const estado = within(screen.getByRole('region', { name: 'Estado y consumo de WhatsApp' }));
  expect(estado.getByText(/El interruptor global está desactivado/)).toBeInTheDocument();
  expect(estado.getByText(/La academia pruebas está excluida/)).toBeInTheDocument();
  expect(estado.getByText('Consumo global en 24 horas: 12 de 250.')).toBeInTheDocument();
  expect(estado.getByText('Consumo de esta academia en 24 horas: 3.')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button', { name: /enviar|prueba/i })).not.toBeInTheDocument();
});

test('muestra interruptor global activo sin afirmar exclusión cuando no corresponde', async () => {
  global.fetch.mockResolvedValue(respuesta(datos({ envios_reales_habilitados: true, academia_excluida: false })));
  await cargar();
  expect(screen.getByText('El interruptor global de envíos reales está activado.')).toBeInTheDocument();
  expect(screen.queryByText(/La academia pruebas está excluida/)).not.toBeInTheDocument();
});

test.each([1, 250])('guarda cupo válido %s, URL HTTPS y habilitación solo al confirmar', async (cupo) => {
  let completar;
  global.fetch.mockResolvedValueOnce(respuesta())
    .mockImplementationOnce(() => new Promise((resolve) => { completar = resolve; }))
    .mockResolvedValueOnce(respuesta(datos({
      configuracion: { habilitado: true, limite_24h: cupo, url_portal: 'https://portal.example/representantes' }
    })));
  await cargar();
  fireEvent.click(screen.getByRole('switch'));
  cambiarCupo(String(cupo));
  fireEvent.change(screen.getByRole('textbox', { name: 'URL del portal' }), { target: { value: ' https://portal.example/representantes ' } });
  expect(global.fetch).toHaveBeenCalledTimes(1);
  guardar();
  expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
  expect(global.fetch).toHaveBeenLastCalledWith(expect.stringContaining('/api/whatsapp/configuracion'), {
    method: 'PUT', headers: { Authorization: 'Bearer qa-token', 'Content-Type': 'application/json' },
    body: JSON.stringify({ habilitado: true, limite_24h: cupo, url_portal: 'https://portal.example/representantes' }),
    signal: expect.any(AbortSignal)
  });
  await act(async () => completar({ ok: true }));
  expect(await screen.findByText('Configuración de WhatsApp guardada.')).toBeInTheDocument();
  expect(screen.getByRole('spinbutton')).toHaveValue(cupo);
  expect(global.fetch.mock.calls.map(([, options]) => options.method)).toEqual(['GET', 'PUT', 'GET']);
});

test('permite desactivar sin cupo enviando null', async () => {
  global.fetch.mockResolvedValueOnce(respuesta(datos({
    configuracion: { habilitado: true, limite_24h: 25, url_portal: 'https://portal.example' }
  }))).mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(respuesta());
  await cargar();
  fireEvent.click(screen.getByRole('switch'));
  cambiarCupo('');
  guardar();
  expect(await screen.findByText('Configuración de WhatsApp guardada.')).toBeInTheDocument();
  expect(global.fetch.mock.calls[1][1].body).toBe(JSON.stringify({
    habilitado: false, limite_24h: null, url_portal: 'https://portal.example'
  }));
});

test.each(['', '0', '251', '1.5'])('rechaza cupo inválido %s al habilitar sin PUT', async (cupo) => {
  await cargar();
  fireEvent.click(screen.getByRole('switch'));
  cambiarCupo(cupo);
  guardar();
  expect(screen.getByText(/Indica un cupo entero entre 1 y 250/)).toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test.each(['http://portal.example', 'no es URL', 'https://usuario:clave@portal.example',
  'https://portal.example?academia=otra', 'https://portal.example#representantes'])('rechaza URL inválida %s', async (url) => {
  await cargar();
  fireEvent.change(screen.getByRole('textbox', { name: 'URL del portal' }), { target: { value: url } });
  guardar();
  expect(screen.getByText('Indica una URL HTTPS válida para el portal, sin query ni fragmento.')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('permite guardar desactivado con URL y cupo vacíos', async () => {
  global.fetch.mockResolvedValueOnce(respuesta()).mockResolvedValueOnce({ ok: true })
    .mockResolvedValueOnce(respuesta(datos({
      configuracion: { habilitado: false, limite_24h: null, url_portal: '' }
    })));
  await cargar();
  cambiarCupo('');
  fireEvent.change(screen.getByRole('textbox', { name: 'URL del portal' }), { target: { value: '   ' } });
  guardar();
  expect(await screen.findByText('Configuración de WhatsApp guardada.')).toBeInTheDocument();
  expect(global.fetch.mock.calls[1][1].body).toBe(JSON.stringify({
    habilitado: false, limite_24h: null, url_portal: ''
  }));
});

test('al habilitar no permite una URL vacía aunque el cupo sea válido', async () => {
  await cargar();
  fireEvent.click(screen.getByRole('switch'));
  cambiarCupo('10');
  fireEvent.change(screen.getByRole('textbox', { name: 'URL del portal' }), { target: { value: '' } });
  guardar();
  expect(screen.getByText('Indica una URL HTTPS válida para el portal, sin query ni fragmento.')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('academia excluida no permite configurar ni guardar, incluso al enviar el formulario directamente', async () => {
  global.fetch.mockResolvedValueOnce(respuesta(datos({ academia_excluida: true })));
  render(<WhatsAppConfig />);
  expect(await screen.findByText(/No se puede configurar WhatsApp en esta academia/)).toBeInTheDocument();
  expect(screen.getByRole('switch')).toBeDisabled();
  expect(screen.getByRole('spinbutton', { name: 'Cupo por 24 horas' })).toBeDisabled();
  expect(screen.getByRole('textbox', { name: 'URL del portal' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
  fireEvent.submit(screen.getByRole('form', { name: 'Configuración de WhatsApp' }));
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/aunque habilites|Habilitar esta configuración/)).not.toBeInTheDocument();
});

test('error de GET no inventa consumos y permite reintentar', async () => {
  global.fetch.mockRejectedValueOnce(new Error('datos privados'));
  render(<WhatsAppConfig />);
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo consultar');
  expect(screen.queryByText(/datos privados/)).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Estado y consumo de WhatsApp' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar consulta' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeEnabled());
});

test.each([403, 422, 500])('error PUT %s conserva campos para corregir o guardar nuevamente sin exponer respuesta', async (status) => {
  const json = jest.fn(async () => ({ error: 'datos privados' }));
  global.fetch.mockResolvedValueOnce(respuesta()).mockResolvedValueOnce({ ok: false, status, json });
  await cargar();
  fireEvent.click(screen.getByRole('switch'));
  cambiarCupo('20');
  guardar();
  expect(await screen.findByText(status === 403 ? 'No tienes acceso a la configuración de WhatsApp.'
    : 'No se pudo guardar la configuración de WhatsApp. Revisa los datos e intenta guardar nuevamente.')).toBeInTheDocument();
  expect(screen.getByRole('switch')).toBeChecked();
  expect(screen.getByRole('spinbutton')).toHaveValue(20);
  expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeEnabled();
  expect(json).not.toHaveBeenCalled();
  expect(global.fetch).toHaveBeenCalledTimes(2);
  guardar();
  expect(await screen.findByText('Configuración de WhatsApp guardada.')).toBeInTheDocument();
});

test('si PUT funciona pero GET falla reconsulta sin repetir el guardado', async () => {
  global.fetch.mockResolvedValueOnce(respuesta()).mockResolvedValueOnce({ ok: true })
    .mockRejectedValueOnce(new Error('red'));
  await cargar();
  guardar();
  expect(await screen.findByText(/La configuración se guardó, pero no se pudo actualizar/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar consulta' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeEnabled());
  expect(global.fetch.mock.calls.map(([, options]) => options.method)).toEqual(['GET', 'PUT', 'GET', 'GET']);
});

test.each(['admin', 'usuario', 'entrenador'])('rol activo %s no consulta aunque rol de cuenta sea super_admin', (rol) => {
  localStorage.setItem('rolActivo', rol);
  render(<WhatsAppConfig />);
  expect(screen.getByRole('alert')).toHaveTextContent('disponible solo para super_admin');
  expect(global.fetch).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Guardar configuración' })).not.toBeInTheDocument();
});

test('la ruta protegida no concede acceso a admin por permisos generales de configuración', async () => {
  localStorage.setItem('rol', 'admin');
  localStorage.setItem('usuario', JSON.stringify({ permisos: ['configuracion.view', 'configuracion.manage'] }));
  render(<MemoryRouter initialEntries={['/config-whatsapp']}><Routes>
    <Route path="/config-whatsapp" element={<ProtectedRoute allowedRoles={['super_admin']}><WhatsAppConfig /></ProtectedRoute>} />
    <Route path="*" element={<span>Acceso denegado</span>} />
  </Routes></MemoryRouter>);
  expect(await screen.findByText('Acceso denegado')).toBeInTheDocument();
  expect(global.fetch).not.toHaveBeenCalled();
});

test.each(['super_admin', 'admin'])('menú Configuraciones muestra WhatsApp únicamente a super_admin: %s', (rol) => {
  localStorage.setItem('rol', rol);
  render(<MemoryRouter><Sidebar open /></MemoryRouter>);
  fireEvent.click(screen.getByText('Configuraciones'));
  const enlace = screen.queryByRole('link', { name: 'WhatsApp' });
  expect(enlace !== null).toBe(rol === 'super_admin');
  expect(enlace?.getAttribute('href')).toBe(rol === 'super_admin' ? '/config-whatsapp' : undefined);
});

test('sin token no realiza solicitudes y muestra error de sesión', async () => {
  localStorage.removeItem('token');
  render(<WhatsAppConfig />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Inicia sesión nuevamente');
  expect(global.fetch).not.toHaveBeenCalled();
});

test('consumo inválido muestra error en lugar de inventar un estado global o habilitar el formulario', async () => {
  global.fetch.mockResolvedValueOnce(respuesta(datos({ consumo: { global_24h: -1, academia_24h: 3, limite_global_24h: 250 } })));
  render(<WhatsAppConfig />);
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo consultar');
  expect(screen.queryByRole('region', { name: 'Estado y consumo de WhatsApp' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
});

test('al salir cancela la consulta pendiente', () => {
  global.fetch.mockImplementationOnce(() => new Promise(() => {}));
  const { unmount } = render(<WhatsAppConfig />);
  const signal = global.fetch.mock.calls[0][1].signal;
  unmount();
  expect(signal.aborted).toBe(true);
});
