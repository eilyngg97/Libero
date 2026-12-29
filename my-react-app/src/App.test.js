import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AppRoutes } from './App';
import { SedeProvider } from './context/SedeContext';

jest.mock('./components/Sidebar', () => () => null);
jest.mock('./components/BirthdayReminder', () => () => null);
jest.mock('./components/MiPerfilEntrenador', () => () => <h1>Perfil del entrenador</h1>);
jest.mock('./components/DashboardOperativo', () => () => <h1>Dashboard operativo</h1>);
jest.mock('./components/DashboardUsuario', () => () => <h1>Dashboard del representante</h1>);

const originalLocation = window.location;
const originalFetch = window.fetch;

function CurrentPath() {
  const location = useLocation();
  return <output aria-label="Ruta actual">{location.pathname}</output>;
}

function abrir(host, path = '/') {
  delete window.location;
  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...originalLocation, hostname: host, host, origin: `https://${host}` }
  });
  expect(window.location.hostname).toBe(host);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SedeProvider><AppRoutes /></SedeProvider>
      <CurrentPath />
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  window.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({
      tenantId: 'villasport',
      branding: { displayName: 'Villasport', tagline: 'Volleyball Club' }
    })
  }));
});

afterEach(() => {
  cleanup();
  delete window.location;
  Object.defineProperty(window, 'location', { configurable: true, writable: true, value: originalLocation });
  window.fetch = originalFetch;
});

test.each(['apex.com.ve', 'www.apex.com.ve'])('muestra la landing publica en %s sin consultar el tenant', (host) => {
  abrir(host);
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Tu academia merecellegar más lejos');
  expect(screen.queryByText(/validando tenant/i)).not.toBeInTheDocument();
  expect(window.fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Iniciar sesión' }));
  expect(screen.getByLabelText('Subdominio de tu academia')).toBeInTheDocument();
});

test.each(['apex.com.ve', 'www.apex.com.ve'])('redirige el login de %s a la landing sin cargar Villasport', (host) => {
  abrir(host, '/login/?expired=1');
  expect(screen.getByLabelText('Ruta actual')).toHaveTextContent(/^\/$/);
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Tu academia merecellegar más lejos');
  expect(screen.queryByRole('button', { name: 'Entrar' })).not.toBeInTheDocument();
  expect(window.fetch).not.toHaveBeenCalled();
});

test.each(['/login', '/'])('conserva el login de Villasport en su subdominio desde %s', async (path) => {
  abrir('villasport.apex.com.ve', path);
  expect(screen.getByText(/validando tenant/i)).toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
  expect(await screen.findByText('Villasport')).toBeInTheDocument();
  expect(screen.getByLabelText('Ruta actual')).toHaveTextContent('/login');
});

test('mantiene bloqueados los subdominios no registrados', async () => {
  window.fetch.mockResolvedValue({ ok: false, json: async () => ({ error: 'Tenant no encontrado' }) });
  abrir('no-registrado.apex.com.ve', '/login');
  expect(await screen.findByRole('heading', { name: 'Este subdominio no está habilitado.' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Entrar' })).not.toBeInTheDocument();
});

function iniciarSesion(rol, permisos = [], rolActivo) {
  localStorage.setItem('token', 'qa-token');
  localStorage.setItem('rol', rol);
  localStorage.setItem('usuario', JSON.stringify({ rol, nombre: 'Perfil QA', permisos }));
  if (rolActivo) localStorage.setItem('rolActivo', rolActivo);
}

test.each([
  ['admin', [], undefined],
  ['super_admin', [], undefined],
  ['admin_dos', ['configuracion.view'], undefined],
  ['coordinador', ['configuracion.view'], undefined],
  ['admin', ['configuracion.view'], 'admin_dos']
])('permite la ruta y el menu de Mi perfil para %s con permisos %j y perfil activo %s', async (rol, permisos, rolActivo) => {
  iniciarSesion(rol, permisos, rolActivo);
  window.fetch.mockImplementation(async (url) => ({
    ok: true,
    json: async () => url.endsWith('/api/tenant/suscripcion')
      ? { plan: 'Plan QA', costo_mensual_usd: 20, total_alumnos_activos: 25 }
      : { tenantId: 'villasport' }
  }));
  abrir('villasport.apex.com.ve', '/mi-perfil');
  expect(await screen.findByText('Plan QA')).toBeInTheDocument();
  expect(screen.getByLabelText('Ruta actual')).toHaveTextContent(/^\/mi-perfil$/);
  fireEvent.click(screen.getByRole('button', { name: 'PQ' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Mi perfil' }));
  expect(screen.getByLabelText('Ruta actual')).toHaveTextContent(/^\/mi-perfil$/);
  expect(screen.queryByRole('heading', { name: 'Perfil del entrenador' })).not.toBeInTheDocument();
});

test.each([
  ['entrenador', undefined],
  ['admin', 'entrenador']
])('mantiene el perfil del entrenador para %s con perfil activo %s', async (rol, rolActivo) => {
  iniciarSesion(rol, [], rolActivo);
  abrir('villasport.apex.com.ve', '/mi-perfil');
  expect(await screen.findByRole('heading', { name: 'Perfil del entrenador' })).toBeInTheDocument();
  expect(screen.getByLabelText('Ruta actual')).toHaveTextContent(/^\/mi-perfil$/);
  expect(window.fetch.mock.calls.some(([url]) => url.endsWith('/api/tenant/suscripcion'))).toBe(false);
});

test.each([
  ['admin_dos', ['dashboard.view']],
  ['coordinador', ['dashboard.view', 'configuracion.manage']],
  ['usuario', []]
])('bloquea la ruta de Mi perfil para %s sin configuracion.view', async (rol, permisos) => {
  iniciarSesion(rol, permisos);
  abrir('villasport.apex.com.ve', '/mi-perfil');
  await waitFor(() => expect(screen.getByLabelText('Ruta actual')).toHaveTextContent(
    rol === 'usuario' ? /^\/dashboard-usuario$/ : /^\/dashboard$/
  ));
  fireEvent.click(screen.getByRole('button', { name: 'PQ' }));
  expect(await screen.findByRole('menuitem', { name: 'Cerrar sesión' })).toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: 'Mi perfil' })).not.toBeInTheDocument();
  expect(window.fetch.mock.calls.some(([url]) => url.endsWith('/api/tenant/suscripcion'))).toBe(false);
});

test('Mi perfil exige iniciar sesion', async () => {
  abrir('villasport.apex.com.ve', '/mi-perfil');
  expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
  expect(screen.getByLabelText('Ruta actual')).toHaveTextContent(/^\/login$/);
});
