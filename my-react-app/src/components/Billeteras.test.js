import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SedeProvider } from '../context/SedeContext';
import Billeteras from './Billeteras';
import PanelOpciones from './PanelOpciones';

jest.mock('../context/DolarContext', () => ({ useDolar: () => ({ dolar: { moneda: 'EUR' } }) }));

const fetchOriginal = global.fetch;
const sedes = [{ _id: 's1', nombre: 'Norte' }, { _id: 's2', nombre: 'Sur' }];
const billeteras = [
  { alumno: { _id: 'b', nombres: 'Beatriz', apellidos: 'Perez', cedula: '222', sede: sedes[1], categoria: 'U13', activo: false },
    saldo_total: 15, saldo_disponible: 5, saldo_en_revision: 10 },
  { alumno: { _id: 'a', nombres: 'Ana', apellidos: 'Gomez', cedula: '111', sede: sedes[0], categoria: 'U9' },
    saldo_total: 30, saldo_disponible: 30, saldo_en_revision: 0 },
  { alumno: { _id: 'c', nombres: 'Carla', apellidos: 'Diaz', sede: sedes[0] },
    saldo_total: 8, saldo_disponible: 0, saldo_en_revision: 8 }
];
const dinero = (valor) => `EUR ${new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(valor)}`;
const respuesta = (payload, ok = true) => ({ ok, json: async () => payload });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('rol', 'admin');
  localStorage.setItem('token', 'token-prueba');
  global.fetch = jest.fn(async (url) => {
    if (url.endsWith('/api/sedes')) return respuesta(sedes);
    const sede = new URL(url, 'http://localhost').searchParams.get('id_sede');
    return respuesta({ billeteras: billeteras.filter((item) => !sede || item.alumno.sede._id === sede) });
  });
});
afterEach(() => {
  global.fetch = fetchOriginal;
  localStorage.clear();
});

function DestinoMensualidades() {
  const { pathname, search } = useLocation();
  return <div>Destino: {pathname}{search}</div>;
}

function mostrar(ruta = '/billeteras') {
  return render(
    <MemoryRouter initialEntries={[ruta]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <SedeProvider><Routes>
        <Route path="/billeteras" element={<Billeteras />} />
        <Route path="/panelOpciones" element={<PanelOpciones />} />
        <Route path="/mensualidades" element={<DestinoMensualidades />} />
      </Routes></SedeProvider>
    </MemoryRouter>
  );
}

function tarjeta(titulo) {
  return screen.getByLabelText(titulo);
}

test('accede desde la tarjeta del panel y conserva la sede seleccionada sin ofrecer selector', async () => {
  localStorage.setItem('sedeSeleccionada', JSON.stringify({ sede: sedes[0] }));
  mostrar('/panelOpciones');
  fireEvent.click(screen.getByRole('button', { name: /Billeteras \/ Saldos a favor/ }));
  expect(await screen.findByText('Ana Gomez')).toBeInTheDocument();
  expect(screen.queryByText('Beatriz Perez')).not.toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('id_sede=s1'), expect.objectContaining({
    headers: { Authorization: 'Bearer token-prueba' }
  }));
  expect(screen.queryByRole('combobox', { name: 'Sede' })).not.toBeInTheDocument();
});

test('separa saldos en revision, incluye bajas, ordena y recalcula totales al filtrar', async () => {
  mostrar();
  await screen.findByText('Ana Gomez');
  expect(screen.queryByRole('combobox', { name: 'Sede' })).not.toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/mensualidades\/billeteras\?$/), expect.anything());
  const filas = within(screen.getByRole('table')).getAllByRole('row').slice(1);
  expect(filas.map((fila) => within(fila).getByText(/^(Ana Gomez|Beatriz Perez|Carla Diaz)$/).textContent))
    .toEqual(['Ana Gomez', 'Beatriz Perez', 'Carla Diaz']);
  expect(within(tarjeta('Alumnos con saldo')).getByText('3')).toBeInTheDocument();
  expect(within(tarjeta('Saldo disponible')).getByRole('heading').textContent).toBe(dinero(35));
  expect(within(tarjeta('Saldo en revisión')).getByRole('heading').textContent).toBe(dinero(18));
  fireEvent.change(screen.getByLabelText('Buscar por nombre o documento'), { target: { value: '222' } });
  expect(screen.queryByText('Ana Gomez')).not.toBeInTheDocument();
  expect(within(tarjeta('Saldo disponible')).getByRole('heading').textContent).toBe(dinero(5));
  fireEvent.click(screen.getByRole('button', { name: 'Ver movimientos' }));
  const params = new URLSearchParams({ id_alumno: 'b', alumno: 'Beatriz Perez', mes: 'todos' });
  expect(screen.getByText(`Destino: /mensualidades?${params}`)).toBeInTheDocument();
});

test('pagina despues de ordenar y filtrar, y filtra alumnos de baja', async () => {
  const extras = Array.from({ length: 10 }, (_, index) => ({
    alumno: { _id: `extra-${index}`, nombres: `Extra ${index}`, apellidos: 'Alumno', sede: sedes[0] },
    saldo_total: 1, saldo_disponible: 1, saldo_en_revision: 0
  }));
  global.fetch.mockImplementation(async (url) => url.endsWith('/api/sedes')
    ? respuesta(sedes) : respuesta({ billeteras: [...extras, ...billeteras] }));
  mostrar();
  await screen.findByText('Ana Gomez');
  expect(within(tarjeta('Alumnos con saldo')).getByText('13')).toBeInTheDocument();
  expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(11);
  expect(screen.getByText('Página 1 de 2')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
  expect(screen.getByText('Página 2 de 2')).toBeInTheDocument();
  expect(screen.queryByText('Ana Gomez')).not.toBeInTheDocument();
  fireEvent.mouseDown(screen.getByLabelText('Estado del alumno'));
  fireEvent.click(await screen.findByRole('option', { name: 'De baja' }));
  expect(screen.getByText('Beatriz Perez')).toBeInTheDocument();
  expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2);
  expect(within(tarjeta('Alumnos con saldo')).getByText('1')).toBeInTheDocument();
  expect(screen.getByText('Página 1 de 1')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Página siguiente' })).toBeDisabled();
});

test('muestra errores sin totales falsos y permite reintentar', async () => {
  global.fetch.mockImplementation(async (url) => url.endsWith('/api/sedes')
    ? respuesta(sedes) : respuesta({ error: 'Consulta no disponible' }, false));
  mostrar();
  expect(await screen.findByRole('alert')).toHaveTextContent('Consulta no disponible');
  expect(screen.queryByText('Alumnos con saldo')).not.toBeInTheDocument();
  global.fetch.mockImplementation(async (url) => url.endsWith('/api/sedes')
    ? respuesta(sedes) : respuesta({ billeteras: [] }));
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByText('No hay alumnos con saldo para los filtros seleccionados.')).toBeInTheDocument();
});

test('no muestra la tarjeta a representantes ni necesita permiso de gestion de sedes para consultar', async () => {
  localStorage.setItem('rol', 'usuario');
  const panel = mostrar('/panelOpciones');
  expect(screen.queryByRole('button', { name: /Billeteras \/ Saldos a favor/ })).not.toBeInTheDocument();
  panel.unmount();
  localStorage.setItem('rol', 'admin');
  global.fetch.mockImplementation(async (url) => {
    if (url.includes('/api/sedes')) return respuesta({ msg: 'Sin permiso de sedes' }, false);
    return respuesta({ billeteras });
  });
  mostrar();
  expect(await screen.findByText('Ana Gomez')).toBeInTheDocument();
  expect(global.fetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/sedes'), expect.anything());
});
