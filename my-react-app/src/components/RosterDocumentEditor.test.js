import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import RosterDocumentEditor from './RosterDocumentEditor';
import { hasPermission } from '../utils/permissions';

jest.mock('../utils/permissions', () => ({ hasPermission: jest.fn() }));

jest.mock('../hooks/useTenantCategorias', () => ({
  __esModule: true,
  default: () => ({ categorias: [] }),
  combinarCategoriasTenant: () => []
}));

const fetchOriginal = global.fetch;
const resizeObserverOriginal = global.ResizeObserver;

beforeEach(() => {
  hasPermission.mockReturnValue(true);
  global.ResizeObserver = jest.fn(() => ({ observe: jest.fn(), disconnect: jest.fn() }));
});

afterEach(() => {
  global.fetch = fetchOriginal;
  global.ResizeObserver = resizeObserverOriginal;
});

const availableColumns = [
  ['nro', 'N°', 24], ['nombres', 'Nombres y Apellidos de la Atleta', 112],
  ['cedula', 'Cédula', 56], ['fecha', 'Fecha de\nnacimiento', 62],
  ['franela', 'Número\nfranela', 38], ['foto', 'Foto', 64],
  ['representante', 'Representante y teléfono', 86],
  ['procedencia', 'Club de procedencia y fecha de cambio o préstamo', 82]
].map(([key, label, weight]) => ({ key, label, weight }));

function renderEditor(jugadores, prestamos = [], extra = {}) {
  const { columnas_torneo, ...rosterExtra } = extra;
  let columns = columnas_torneo || { disponibles: availableColumns, visibles: availableColumns.map(column => column.key), version: 0 };
  global.fetch = jest.fn(async (url, options = {}) => {
    if (url.includes('/columnas-torneo')) {
      const body = JSON.parse(options.body);
      columns = { ...columns, visibles: body.visibles, version: body.version + 1 };
      return { ok: true, json: async () => ({ columnas_torneo: columns }) };
    }
    const data = url.includes('/entrenadores')
      ? []
      : options.method === 'PATCH'
        ? { documento: { campos: {}, logos: [] } }
        : { roster: { _id: 'equipo', jugadores, prestamos, documento: { campos: {}, logos: [] }, ...rosterExtra }, template: {}, columnas_torneo: columns };
    return { ok: true, json: async () => data };
  });
  return render(
    <MemoryRouter initialEntries={['/torneos/torneo/equipos/equipo/documento']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/torneos/:torneoId/equipos/:rosterId/documento" element={<RosterDocumentEditor />} />
        <Route path="/torneos/:torneoId/equipos/:rosterId/atletas" element={<h1>Convocatoria del equipo</h1>} />
      </Routes>
    </MemoryRouter>
  );
}

test('aplica el orden y la visibilidad del torneo a las atletas y prestamos con anchos redistribuidos', async () => {
  renderEditor([{ _id: 'ana', nombres: 'Ana', apellidos: 'QA', cedula: '123', foto: '/uploads/ana.png' }],
    [{ _id: 'laura', nombres: 'Laura', apellidos: 'QA', cedula: '456' }], {
      columnas_torneo: { disponibles: availableColumns, visibles: ['foto', 'nombres', 'cedula'], version: 2 }
    });
  const table = within(await screen.findByRole('table'));
  expect(table.getAllByRole('columnheader').map(cell => cell.textContent)).toEqual(['Foto', 'Nombres y Apellidos de la Atleta', 'Cédula']);
  const rows = table.getAllByRole('row').slice(1);
  expect(within(rows[0]).getAllByRole('cell')).toHaveLength(3);
  expect(within(within(rows[0]).getAllByRole('cell')[0]).getByRole('img')).toHaveAttribute('src', expect.stringContaining('/uploads/ana.png'));
  expect(within(rows[1]).getAllByRole('cell')[1]).toHaveTextContent('Laura QA');
  const widths = [...screen.getByRole('table').querySelectorAll('col')].map(col => parseFloat(col.style.width));
  expect(widths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(100);
});

function measureColumnRows(list) {
  list.getAllByRole('listitem').forEach(row => {
    jest.spyOn(row, 'getBoundingClientRect').mockImplementation(() => {
      const top = [...row.parentElement.children].indexOf(row) * 40;
      return { x: 0, y: top, top, bottom: top + 40, left: 0, right: 500, width: 500, height: 40 };
    });
  });
}

async function startDraggingColumn(list, name) {
  measureColumnRows(list);
  const handle = list.getByRole('button', { name: `Arrastrar ${name}`, exact: true });
  const { top } = handle.closest('li').getBoundingClientRect();
  fireEvent.mouseDown(handle, { button: 0, clientX: 480, clientY: top + 20 });
  fireEvent.mouseMove(document, { clientX: 480, clientY: top + 10 });
  await waitFor(() => expect(handle).toHaveAttribute('aria-pressed', 'true'));
  return handle;
}

test('permite ocultar y arrastrar Foto al inicio y guarda la configuracion compartida con su version', async () => {
  renderEditor([], [], { columnas_torneo: { disponibles: availableColumns, visibles: availableColumns.map(column => column.key), version: 3 } });
  const list = within(await screen.findByRole('list', { name: 'Columnas del torneo' }));
  fireEvent.click(list.getByRole('checkbox', { name: /Club de procedencia/ }));
  await startDraggingColumn(list, 'Foto');
  fireEvent.mouseMove(document, { clientX: 480, clientY: 20 });
  fireEvent.mouseUp(document);
  // dnd-kit retiene los clics durante 50 ms despues de soltar.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 60)); });
  expect(within(screen.getByRole('table')).getAllByRole('columnheader')[0]).toHaveTextContent('Foto');
  expect(within(screen.getByRole('table')).queryByRole('columnheader', { name: /Club de procedencia/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar columnas del torneo' }));
  expect(await screen.findByText('Columnas guardadas para todos los rosters del torneo.')).toBeInTheDocument();
  const write = global.fetch.mock.calls.find(([url]) => url.includes('/columnas-torneo'));
  expect(JSON.parse(write[1].body)).toEqual({ visibles: ['foto', 'nro', 'nombres', 'cedula', 'fecha', 'franela', 'representante'], version: 3 });
  expect(screen.getByRole('button', { name: 'Guardar columnas del torneo' })).toBeDisabled();
});

test('cancelar un arrastre mantiene el orden y no deja cambios pendientes', async () => {
  renderEditor([]);
  const list = within(await screen.findByRole('list', { name: 'Columnas del torneo' }));
  const handle = await startDraggingColumn(list, 'Foto');
  fireEvent.mouseMove(document, { clientX: 480, clientY: 20 });
  fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
  await waitFor(() => expect(handle).not.toHaveAttribute('aria-pressed', 'true'));
  expect(within(screen.getByRole('table')).getAllByRole('columnheader').map(cell => cell.textContent)).toEqual(availableColumns.map(column => column.label));
  expect(screen.getByRole('button', { name: 'Guardar columnas del torneo' })).toBeDisabled();
});

test('restablece las ocho columnas originales y las guarda antes del documento', async () => {
  renderEditor([], [], { columnas_torneo: { disponibles: availableColumns, visibles: ['foto', 'nombres'], version: 4 } });
  fireEvent.click(await screen.findByRole('button', { name: 'Restablecer formato original' }));
  expect(within(screen.getByRole('table')).getAllByRole('columnheader').map(cell => cell.textContent)).toEqual(availableColumns.map(column => column.label));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  await screen.findByText('Documento guardado.');
  const writes = global.fetch.mock.calls.filter(([, options]) => options?.method === 'PATCH');
  expect(writes.map(([url]) => url.substring(url.lastIndexOf('/') + 1))).toEqual(['columnas-torneo', 'documento']);
  expect(JSON.parse(writes[0][1].body)).toEqual({ visibles: availableColumns.map(column => column.key), version: 4 });
});

test('conserva el borrador y no exporta si otro usuario cambio el formato del torneo', async () => {
  renderEditor([]);
  await screen.findByRole('table');
  const implementation = global.fetch.getMockImplementation();
  global.fetch.mockImplementation(async (url, options) => url.includes('/columnas-torneo')
    ? { ok: false, json: async () => ({ error: 'Otro usuario cambio las columnas del torneo.' }) }
    : implementation(url, options));
  fireEvent.click(screen.getByRole('checkbox', { name: /Club de procedencia/ }));
  fireEvent.click(screen.getByRole('button', { name: 'PDF', exact: true }));
  expect(await screen.findByText('Otro usuario cambio las columnas del torneo.')).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: /Club de procedencia/ })).not.toBeChecked();
  expect(global.fetch.mock.calls.some(([url, options]) => url.endsWith('/pdf') || (url.endsWith('/documento') && options?.method === 'PATCH'))).toBe(false);
  expect(screen.getByRole('button', { name: 'Guardar columnas del torneo' })).toBeEnabled();
});

test.each([true, false])('protege la ultima columna visible y respeta el permiso de edicion: %s', async puedeEditar => {
  hasPermission.mockReturnValue(puedeEditar);
  renderEditor([], [], { columnas_torneo: { disponibles: availableColumns, visibles: ['nombres'], version: 0 } });
  const list = within(await screen.findByRole('list', { name: 'Columnas del torneo' }));
  expect(list.getByRole('checkbox', { name: 'Nombres y Apellidos de la Atleta' })).toBeDisabled();
  if (!puedeEditar) {
    list.getAllByRole('checkbox').forEach(checkbox => expect(checkbox).toBeDisabled());
    list.getAllByRole('button').forEach(button => expect(button).toBeDisabled());
  } else {
    expect(list.getByRole('checkbox', { name: 'Foto' })).toBeEnabled();
  }
});

test.each([
  [{ activo: false }],
  [{ activo: true, dado_de_baja: true }]
])('advierte al abrir y mantiene el aviso al guardar para una atleta inactiva: %j', async (estado) => {
  renderEditor([{ _id: 'inactiva', nombres: 'Ana', apellidos: 'Perez', ...estado }]);

  const warning = await screen.findByRole('alert');
  expect(within(warning).getByText('Este roster contiene 1 atleta inactiva.')).toBeInTheDocument();
  expect(warning).toHaveTextContent('Ana Perez');
  expect(warning).toHaveTextContent('Si guardas o descargas el documento, estas atletas seguirán incluidas.');
  expect(screen.getByRole('button', { name: 'DOC', exact: true })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'PDF', exact: true })).toBeEnabled();

  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(
    expect.stringContaining('/equipo/documento'), expect.objectContaining({ method: 'PATCH' })
  ));
  await screen.findByText('Documento guardado.');
  expect(warning).toBeInTheDocument();
}, 15000);

test('identifica todas las inactivas sin contar atletas activas ni prestamos', async () => {
  renderEditor([
    { _id: 'inactiva', nombres: 'Ana', apellidos: 'Perez', activo: false },
    { _id: 'baja', nombres: 'Maria', apellidos: 'Lopez', dado_de_baja: true },
    { _id: 'activa', nombres: 'Elena', activo: true }
  ], [{ _id: 'prestamo', nombres: 'Laura', activo: false }]);

  const warning = await screen.findByRole('alert');
  expect(warning).toHaveTextContent('Este roster contiene 2 atletas inactivas.');
  expect(within(warning).getByText('Ana Perez')).toBeInTheDocument();
  expect(within(warning).getByText('Maria Lopez')).toBeInTheDocument();
  const convocatoriaLink = within(warning).getByRole('link', { name: 'Revisar convocatoria' });
  expect(convocatoriaLink).toHaveAttribute('href', '/torneos/torneo/equipos/equipo/atletas');
  expect(convocatoriaLink).not.toHaveAttribute('target');
  expect(warning).not.toHaveTextContent('Elena');
  expect(warning).not.toHaveTextContent('Laura');
  fireEvent.click(convocatoriaLink);
  expect(await screen.findByRole('heading', { name: 'Convocatoria del equipo' })).toBeInTheDocument();
  expect(screen.queryByText('Editor de roster')).not.toBeInTheDocument();
});

test('no muestra advertencia si no hay atletas inactivas', async () => {
  renderEditor([
    { _id: 'activa', nombres: 'Ana', activo: true, dado_de_baja: false },
    { _id: 'legacy', nombres: 'Maria' }
  ]);

  await screen.findByText('Editor de roster');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('la vista previa de playa usa y ordena los numeros propios del equipo', async () => {
  renderEditor([
    { _id: 'ana', nombres: 'Ana', apellidos: 'QA', numero_franela: '77' },
    { _id: 'maria', nombres: 'Maria', apellidos: 'QA', numero_franela: '88' }
  ], [], {
    modalidad: 'playa', cantidad_atletas: 2,
    jugadores_datos: [{ alumno: 'ana', numero_franela: '2' }, { alumno: 'maria', numero_franela: '1' }]
  });
  await screen.findByRole('region', { name: 'Numeración de playa' });
  const filas = within(screen.getByRole('table')).getAllByRole('row');
  expect(filas[1]).toHaveTextContent('Maria QA');
  expect(within(filas[1]).getAllByRole('cell')[4]).toHaveTextContent('1');
  expect(within(filas[2]).getAllByRole('cell')[4]).toHaveTextContent('2');
  expect(screen.queryByText('77', { exact: true })).not.toBeInTheDocument();
  expect(screen.queryByText('88', { exact: true })).not.toBeInTheDocument();
});
