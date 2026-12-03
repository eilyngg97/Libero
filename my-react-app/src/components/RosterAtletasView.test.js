import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import RosterAtletasView from './RosterAtletasView';

jest.mock('../hooks/useTenantCategorias', () => ({
  __esModule: true,
  default: () => ({ categorias: [] }),
  combinarCategoriasTenant: jest.requireActual('../hooks/useTenantCategorias').combinarCategoriasTenant
}));

const fetchOriginal = global.fetch;

afterEach(() => { global.fetch = fetchOriginal; });

function renderAtletas(athletes, jugadores = []) {
  global.fetch = jest.fn(async (url, options = {}) => {
    let data = [];
    if (options.method === 'PATCH') data = {};
    else if (url.includes('/eligible-students')) data = athletes;
    else if (url.includes('/api/rosters?')) data = [{ _id: 'equipo', jugadores }];
    else if (url.includes('/api/torneos/')) data = { nombre: 'Torneo', convocados: [] };
    return { ok: true, json: async () => data };
  });

  render(
    <MemoryRouter initialEntries={['/torneos/torneo/equipos/equipo/atletas']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/torneos/:torneoId/equipos/:rosterId/atletas" element={<RosterAtletasView />} />
      </Routes>
    </MemoryRouter>
  );
}

test('muestra la inactiva en convocatoria y permite quitarla sin ofrecer convocarla', async () => {
  const inactiva = { _id: 'inactiva', nombre_completo: 'Atleta inactiva', activo: false };
  const activa = { _id: 'activa', nombre_completo: 'Atleta activa', activo: true };
  renderAtletas([inactiva, activa], ['inactiva']);

  await screen.findByText('Atleta inactiva');
  expect(screen.getByText('Inactivo')).toBeInTheDocument();
  expect(screen.getByText('Convocados · 1')).toBeInTheDocument();
  const disponibles = screen.getByText('Atletas disponibles').parentElement.parentElement.parentElement;
  expect(within(disponibles).queryByText('Atleta inactiva')).not.toBeInTheDocument();
  expect(within(disponibles).getByText('Atleta activa')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledWith(
    expect.stringContaining('incluirInactivosRoster=true'), expect.anything()
  );

  fireEvent.click(screen.getByRole('button', { name: 'Quitar', exact: true }));

  await waitFor(() => expect(screen.queryByText('Atleta inactiva')).not.toBeInTheDocument());
  expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/equipo/jugadores'), expect.objectContaining({
    method: 'PATCH',
    body: JSON.stringify({ jugadores: [] })
  }));
  expect(screen.getAllByRole('button', { name: 'Convocar', exact: true })).toHaveLength(1);
  expect(screen.getByText('Convocados · 0')).toBeInTheDocument();
});

test('combina sede y sexo sin ocultar convocados, y limpiar restaura todas las sedes', async () => {
  renderAtletas([
    { _id: 'norte-f', nombre_completo: 'Norte femenina', sede_nombre: 'Norte', sexo: 'Femenino' },
    { _id: 'norte-m', nombre_completo: 'Norte masculino', sede_nombre: ' Norte ', sexo: 'Masculino' },
    { _id: 'sur', nombre_completo: 'Convocada sur', sede_nombre: 'Sur', sexo: 'Femenino' },
    { _id: 'sin-sede', nombre_completo: 'Sin sede', sexo: 'Femenino' }
  ], ['sur']);
  await screen.findByText('Atletas disponibles');
  const disponibles = screen.getByText('Atletas disponibles').parentElement.parentElement.parentElement;
  fireEvent.mouseDown(screen.getByLabelText('Sede'));
  expect(screen.getAllByRole('option', { name: 'Norte' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('option', { name: 'Norte' }));
  expect(within(disponibles).getByText('2 de 4 atletas')).toBeInTheDocument();
  expect(within(disponibles).getByText('Norte femenina')).toBeInTheDocument();
  expect(within(disponibles).getByText('Norte masculino')).toBeInTheDocument();
  expect(within(disponibles).queryByText('Convocada sur')).not.toBeInTheDocument();
  expect(within(disponibles).queryByText('Sin sede')).not.toBeInTheDocument();
  expect(screen.getByText('Convocada sur')).toBeInTheDocument();
  expect(screen.getByText('Convocados · 1')).toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());

  fireEvent.mouseDown(screen.getByLabelText('Sexo'));
  fireEvent.click(screen.getByRole('option', { name: 'Femenino' }));
  expect(within(disponibles).getByText('1 de 4 atletas')).toBeInTheDocument();
  expect(within(disponibles).queryByText('Norte masculino')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
  expect(within(disponibles).getByText('4 de 4 atletas')).toBeInTheDocument();
  expect(within(disponibles).getByText('Convocada sur')).toBeInTheDocument();
  expect(within(disponibles).getByText('Sin sede')).toBeInTheDocument();
  expect(within(disponibles).getByText('Norte masculino')).toBeInTheDocument();
});

test('cambiar la sede vuelve a la primera pagina y desmarcar todas restaura el listado', async () => {
  renderAtletas([
    ...Array.from({ length: 11 }, (_, index) => ({
      _id: `norte-${index}`, nombre_completo: `Atleta norte ${index}`, sede_nombre: 'Norte'
    })),
    { _id: 'sur', nombre_completo: 'Atleta sur', sede_nombre: 'Sur' }
  ]);
  await screen.findByText('Atletas disponibles');
  const disponibles = screen.getByText('Atletas disponibles').parentElement.parentElement.parentElement;
  fireEvent.click(within(disponibles).getByRole('button', { name: 'Go to next page' }));
  expect(screen.getByText('11-12 de 12')).toBeInTheDocument();
  fireEvent.mouseDown(screen.getByLabelText('Sede'));
  fireEvent.click(screen.getByRole('option', { name: 'Sur' }));
  expect(screen.getByText('Atleta sur')).toBeInTheDocument();
  expect(screen.getByText('1-1 de 1')).toBeInTheDocument();
  expect(screen.queryByText('Atleta norte 10')).not.toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());

  fireEvent.mouseDown(within(disponibles).getByLabelText('Sede'));
  fireEvent.click(screen.getByRole('option', { name: 'Sur' }));
  expect(screen.getByText('12 de 12 atletas')).toBeInTheDocument();
  expect(screen.getByText('1-10 de 12')).toBeInTheDocument();
  expect(screen.getByText('Atleta norte 0')).toBeInTheDocument();
});

test('Sede va despues de Categorias y se combina con varias categorias seleccionadas', async () => {
  renderAtletas([
    { _id: 'n11', nombre_completo: 'Norte U11', sede_nombre: 'Norte', categoria: 'U11' },
    { _id: 'n13', nombre_completo: 'Norte U13', sede_nombre: 'Norte', categoria: 'U13' },
    { _id: 'n15', nombre_completo: 'Norte U15', sede_nombre: 'Norte', categoria: 'U15' },
    { _id: 's13', nombre_completo: 'Sur U13', sede_nombre: 'Sur', categoria: 'U13' }
  ]);
  await screen.findByText('Atletas disponibles');
  const disponibles = screen.getByText('Atletas disponibles').parentElement.parentElement.parentElement;
  const categorias = screen.getByLabelText('Categorías');
  const sede = screen.getByLabelText('Sede');
  expect(categorias.closest('.MuiFormControl-root').nextElementSibling).toContainElement(sede);

  fireEvent.mouseDown(categorias);
  fireEvent.click(screen.getByRole('option', { name: 'U11' }));
  fireEvent.click(screen.getByRole('option', { name: 'U13' }));
  expect(within(screen.getByRole('option', { name: 'U11' })).getByRole('checkbox')).toBeChecked();
  expect(within(screen.getByRole('option', { name: 'U13' })).getByRole('checkbox')).toBeChecked();
  fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
  expect(within(disponibles).getByText('3 de 4 atletas')).toBeInTheDocument();
  expect(within(disponibles).queryByText('Norte U15')).not.toBeInTheDocument();

  fireEvent.mouseDown(sede);
  fireEvent.click(screen.getByRole('option', { name: 'Norte' }));
  expect(within(disponibles).getByText('2 de 4 atletas')).toBeInTheDocument();
  expect(within(disponibles).getByText('Norte U11')).toBeInTheDocument();
  expect(within(disponibles).getByText('Norte U13')).toBeInTheDocument();
  expect(within(disponibles).queryByText('Sur U13')).not.toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());

  fireEvent.mouseDown(categorias);
  fireEvent.click(screen.getByRole('option', { name: 'U11' }));
  fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
  expect(within(disponibles).getByText('1 de 4 atletas')).toBeInTheDocument();
  expect(within(disponibles).getByText('Norte U13')).toBeInTheDocument();
  expect(within(disponibles).queryByText('Norte U11')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
  expect(within(disponibles).getByText('4 de 4 atletas')).toBeInTheDocument();
});

test('selecciona varias sedes y al desmarcar una conserva las otras', async () => {
  renderAtletas([
    { _id: 'norte', nombre_completo: 'Atleta norte', sede_nombre: 'Norte' },
    { _id: 'sur', nombre_completo: 'Atleta sur', sede_nombre: 'Sur' },
    { _id: 'este', nombre_completo: 'Atleta este', sede_nombre: 'Este' }
  ]);
  await screen.findByText('Atletas disponibles');
  fireEvent.mouseDown(screen.getByLabelText('Sede'));
  fireEvent.click(screen.getByRole('option', { name: 'Norte' }));
  fireEvent.click(screen.getByRole('option', { name: 'Sur' }));
  expect(within(screen.getByRole('option', { name: 'Norte' })).getByRole('checkbox')).toBeChecked();
  expect(within(screen.getByRole('option', { name: 'Sur' })).getByRole('checkbox')).toBeChecked();
  expect(screen.getByText('2 de 3 atletas')).toBeInTheDocument();
  expect(screen.getByText('Atleta norte')).toBeInTheDocument();
  expect(screen.getByText('Atleta sur')).toBeInTheDocument();
  expect(screen.queryByText('Atleta este')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('option', { name: 'Norte' }));
  expect(within(screen.getByRole('option', { name: 'Norte' })).getByRole('checkbox')).not.toBeChecked();
  expect(within(screen.getByRole('option', { name: 'Sur' })).getByRole('checkbox')).toBeChecked();
  expect(screen.getByText('1 de 3 atletas')).toBeInTheDocument();
  expect(screen.queryByText('Atleta norte')).not.toBeInTheDocument();
  expect(screen.getByText('Atleta sur')).toBeInTheDocument();
});
