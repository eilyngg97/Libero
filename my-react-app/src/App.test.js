import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AppRoutes } from './App';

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
      <AppRoutes />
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
