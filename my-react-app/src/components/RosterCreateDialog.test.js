import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import RosterCreateDialog from './RosterCreateDialog';

jest.mock('../hooks/useTenantCategorias', () => ({ __esModule: true, default: () => ({ categorias: ['U19'] }) }));
const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });

function elegir(label, value) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(screen.getByRole('option', { name: value, exact: true }));
}

test.each([[2, 'Dupla'], [3, 'Trío'], [4, 'Cuarteto']])('crea un equipo de playa de %s atletas', async (cantidad, nombre) => {
  const onCreated = jest.fn();
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ roster: { _id: 'roster' } }) }));
  render(<RosterCreateDialog open token="qa-token" prefillTorneoId="torneo" modalidad="playa" onCreated={onCreated} onClose={jest.fn()} />);
  elegir('Formato del equipo de playa', `${nombre} · ${cantidad} atletas`);
  elegir('Categoría', 'U19');
  elegir('Sexo', 'Femenino');
  elegir('División', 'Primera división');
  fireEvent.change(screen.getByRole('textbox', { name: 'Grupo de competición' }), { target: { value: 'A' } });
  fireEvent.click(screen.getByRole('button', { name: 'Crear equipo' }));
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ _id: 'roster' }));
  expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toMatchObject({ torneoId: 'torneo', cantidadAtletas: cantidad });
});
