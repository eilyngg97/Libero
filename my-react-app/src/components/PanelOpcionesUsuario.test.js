import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import PanelOpcionesUsuario from './PanelOpcionesUsuario';

jest.mock('./TerminosPendientesAlert', () => () => null);
jest.mock('../context/DolarContext', () => ({
  useDolar: () => ({ dolar: { moneda: 'USD' } })
}));

const originalFetch = global.fetch;
let alumno;
let respuestaAlumno;
let router;

beforeEach(() => {
  localStorage.setItem('token', 'token-qa');
  localStorage.setItem('tenantId', 'villasport');
  localStorage.setItem('aviso-expediente-leido:villasport:a1', 'true');
  alumno = {
    _id: 'a1', nombres: 'QA', apellidos: 'Atleta', foto: '/uploads/qa/nueva.jpg',
    sede: { _id: 's1', nombre: 'Centro' }, representante: { _id: 'r1', nombres: 'QA' }
  };
  respuestaAlumno = async () => ({ ok: true, json: async () => ({ ...alumno }) });
  global.fetch = jest.fn(async (url, options = {}) => {
    const pathname = new URL(url, 'http://localhost').pathname;
    if (pathname.endsWith('/alumnos/a1')) return respuestaAlumno();
    if (pathname.endsWith('/whatsapp/consentimiento')) {
      return { ok: true, json: async () => ({
        autorizado: options.method === 'PUT' ? JSON.parse(options.body).autorizado : false,
        telefono: '+58 ******4567', revision_telefono: 'revision-prueba'
      }) };
    }
    return { ok: true, json: async () => pathname.endsWith('/mis-cargos') ? { cargos: [] } : [] };
  });
});

afterEach(() => {
  router?.dispose();
  global.fetch = originalFetch;
  localStorage.clear();
});

function mostrarPanel(state) {
  router = createMemoryRouter([
    { path: '/panel-opciones-usuario/:alumnoId', element: <PanelOpcionesUsuario /> },
    { path: '/pagos-alumno/:id', element: <div>Pagina de pagos QA</div> },
    { path: '/alumno-editar/:id', element: <div>Formulario QA</div> }
  ], { initialEntries: [{ pathname: '/panel-opciones-usuario/a1', state }] });
  render(<RouterProvider router={router} future={{ v7_startTransition: true }} />);
}

test('permite gestionar la autorización de WhatsApp desde el panel individual', async () => {
  mostrarPanel();
  const control = await screen.findByRole('switch', {
    name: 'Recibir recordatorios de mensualidad por WhatsApp'
  });
  expect(control).not.toBeChecked();
  expect(await screen.findByText('Teléfono para los recordatorios: +58 ******4567')).toBeInTheDocument();
  expect(control).toBeEnabled();
  fireEvent.click(control);
  expect(await screen.findByText('Recordatorios activados.')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledWith(
    expect.stringContaining('/api/whatsapp/consentimiento'),
    expect.objectContaining({ method: 'PUT', body: JSON.stringify({ autorizado: true, revision_telefono: 'revision-prueba' }) })
  );
});

test('entrar o recargar sin state carga el atleta antes de habilitar las acciones', async () => {
  let confirmar;
  respuestaAlumno = () => new Promise((resolve) => { confirmar = resolve; });
  mostrarPanel();
  expect(screen.getByText('Cargando datos del atleta...')).toBeInTheDocument();
  expect(screen.queryByText('Pagos')).not.toBeInTheDocument();
  expect(screen.queryByText('Mis datos')).not.toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(global.fetch.mock.calls[0][1]).toMatchObject({
    headers: { Authorization: 'Bearer token-qa' }, cache: 'no-store'
  });
  await act(async () => confirmar({ ok: true, json: async () => alumno }));
  await screen.findByText('Bienvenido de nuevo, QA');
  expect(screen.getByAltText('QA')).toHaveAttribute('src', expect.stringContaining('/nueva.jpg'));
  fireEvent.click(screen.getByText('Pagos', { exact: true }));
  await screen.findByText('Pagina de pagos QA');
  expect(router.state.location.state).toMatchObject({ alumno, sede: alumno.sede });
});

test('al volver muestra la foto actual del servidor en lugar de los datos antiguos de navegacion', async () => {
  mostrarPanel({ alumno: { ...alumno, foto: '/uploads/qa/anterior.jpg' }, sede: { nombre: 'Anterior' } });
  await screen.findByText('Bienvenido de nuevo, QA');
  expect(screen.getByAltText('QA')).toHaveAttribute('src', expect.stringContaining('/nueva.jpg'));
  fireEvent.click(screen.getByText('Mis datos', { exact: true }));
  await screen.findByText('Formulario QA');
  expect(router.state.location.state).toMatchObject({ alumno, sede: alumno.sede });
});

test('muestra las iniciales y categoria del atleta cuando no tiene foto', async () => {
  alumno.foto = null;
  alumno.categoria = 'U13/MINI';
  mostrarPanel();
  await screen.findByText('Bienvenido de nuevo, QA');
  expect(screen.getByText('QA Atleta')).toBeInTheDocument();
  expect(screen.getByText('QA', { selector: '.MuiAvatar-root' })).toBeInTheDocument();
  expect(screen.getByText('Categoria U13/MINI')).toBeInTheDocument();
});

test('muestra las opciones en el orden del panel', async () => {
  mostrarPanel();
  await screen.findByText('Bienvenido de nuevo, QA');
  const opciones = ['Pagos', 'Cobros adicionales', 'Mis datos', 'Constancias', 'Solicitar uniforme']
    .map((nombre) => screen.getByText(nombre, { exact: true }));
  for (let index = 0; index < opciones.length - 1; index += 1) {
    expect(opciones[index].compareDocumentPosition(opciones[index + 1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
});

test.each([false, true])('muestra los indicadores junto a los iconos con pagos pendientes=%s', async (pendientes) => {
  const fetchAnterior = global.fetch;
  global.fetch = jest.fn(async (url, options) => {
    const pathname = new URL(url, 'http://localhost').pathname;
    if (pendientes && pathname.endsWith('/pedidos/mis')) {
      return { ok: true, json: async () => [{ estado: 'esperando_pago' }] };
    }
    if (pendientes && pathname.endsWith('/mis-cargos')) {
      return { ok: true, json: async () => ({ cargos: [{ alumno: 'a1', campania: { estado: 'abierta' },
        estado: 'pendiente', saldo_pendiente: 10, disponible: 10, pago_en_revision: false }] }) };
    }
    return fetchAnterior(url, options);
  });
  mostrarPanel();
  const cobros = (await screen.findByText('Cobros adicionales', { exact: true })).closest('button');
  const uniforme = screen.getByText('Solicitar uniforme', { exact: true }).parentElement;
  const etiqueta = pendientes ? 'Pago pendiente' : 'Sin pendientes';
  for (const [tarjeta, icono] of [[cobros, 'CampaignOutlinedIcon'], [uniforme, 'ShoppingBagIcon']]) {
    const indicador = await within(tarjeta).findByText(etiqueta);
    const encabezadoIcono = within(tarjeta).getAllByTestId(icono)[0].parentElement.parentElement;
    expect(encabezadoIcono).toBe(indicador.parentElement.parentElement);
  }
});

test('un fallo de carga no muestra acciones ni usa datos antiguos y permite reintentar', async () => {
  respuestaAlumno = async () => ({ ok: false, json: async () => ({ error: 'No tienes permiso para este atleta QA' }) });
  mostrarPanel({ alumno });
  expect(await screen.findByRole('alert')).toHaveTextContent('No tienes permiso para este atleta QA');
  expect(screen.queryByText('Pagos')).not.toBeInTheDocument();
  expect(screen.queryByText('Mis datos')).not.toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledTimes(1);
  respuestaAlumno = async () => ({ ok: true, json: async () => alumno });
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await screen.findByText('Bienvenido de nuevo, QA');
  expect(screen.getByText('Pagos', { exact: true })).toBeInTheDocument();
});

test.each([null, {}, { _id: 'otro-atleta' }])('rechaza una respuesta sin el atleta solicitado: %j', async (data) => {
  respuestaAlumno = async () => ({ ok: true, json: async () => data });
  mostrarPanel();
  expect(await screen.findByRole('alert')).toHaveTextContent('El servidor no devolvió los datos del atleta solicitado.');
  expect(screen.queryByText('Pagos')).not.toBeInTheDocument();
  expect(screen.queryByText('Mis datos')).not.toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('cambiar de atleta cancela la carga anterior e ignora una respuesta tardia', async () => {
  let confirmarAnterior;
  const siguiente = { ...alumno, _id: 'a2', nombres: 'Otro QA', foto: '/uploads/qa/otra.jpg' };
  localStorage.setItem('aviso-expediente-leido:villasport:a2', 'true');
  global.fetch = jest.fn(async (url) => {
    const pathname = new URL(url, 'http://localhost').pathname;
    if (pathname.endsWith('/alumnos/a1')) return new Promise((resolve) => { confirmarAnterior = resolve; });
    if (pathname.endsWith('/alumnos/a2')) return { ok: true, json: async () => siguiente };
    return { ok: true, json: async () => pathname.endsWith('/mis-cargos') ? { cargos: [] } : [] };
  });
  mostrarPanel();
  const signalAnterior = global.fetch.mock.calls[0][1].signal;
  await act(async () => router.navigate('/panel-opciones-usuario/a2'));
  await screen.findByText('Bienvenido de nuevo, Otro QA');
  expect(signalAnterior.aborted).toBe(true);
  await act(async () => confirmarAnterior({ ok: true, json: async () => alumno }));
  expect(screen.getByText('Bienvenido de nuevo, Otro QA')).toBeInTheDocument();
  expect(screen.getByAltText('Otro QA')).toHaveAttribute('src', expect.stringContaining('/otra.jpg'));
});
