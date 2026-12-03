import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import RosterBeachNumbers from './RosterBeachNumbers';

const originalFetch = global.fetch;
const roster = {
  _id: 'equipo', modalidad: 'playa', cantidad_atletas: 2,
  jugadores: [{ _id: 'ana', nombres: 'Ana', apellidos: 'QA', numero_franela: '77' }],
  jugadores_datos: [{ alumno: 'ana', numero_franela: '1' }],
  prestamos: [{ _id: 'prestamo', nombres: 'Maria', apellidos: 'QA', numero_franela: '2' }]
};
afterEach(() => { global.fetch = originalFetch; });
function elegir(nombre, numero) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: `Número de ${nombre}` }));
  fireEvent.click(screen.getByRole('option', { name: numero, exact: true }));
}

test('permite intercambiar numeros, incluidos prestamos, sin guardar un duplicado intermedio', async () => {
  const onSaved = jest.fn();
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ roster }) }));
  render(<RosterBeachNumbers roster={roster} onSaved={onSaved} />);
  elegir('Ana QA', '2');
  expect(screen.getByRole('button', { name: 'Guardar números' })).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('No repitas números');
  elegir('Maria QA', '1');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar números' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(roster));
  expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/equipo/numeracion'), expect.objectContaining({
    method: 'PATCH',
    body: JSON.stringify({ numeros: [
      { tipo: 'alumno', id: 'ana', numero: '2' }, { tipo: 'prestamo', id: 'prestamo', numero: '1' }
    ] })
  }));
  expect(roster.jugadores[0].numero_franela).toBe('77');
});

test('mantiene las selecciones y muestra el error si el guardado falla', async () => {
  global.fetch = jest.fn(async () => ({ ok: false, json: async () => ({ error: 'Recarga el roster' }) }));
  render(<RosterBeachNumbers roster={roster} onSaved={jest.fn()} />);
  elegir('Ana QA', '2');
  elegir('Maria QA', '1');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar números' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Recarga el roster');
  expect(screen.getByRole('combobox', { name: 'Número de Ana QA' })).toHaveTextContent('2');
});

test('no muestra controles de numeracion propia para cancha', () => {
  render(<RosterBeachNumbers roster={{ ...roster, modalidad: 'cancha' }} onSaved={jest.fn()} />);
  expect(screen.queryByRole('region')).not.toBeInTheDocument();
});
