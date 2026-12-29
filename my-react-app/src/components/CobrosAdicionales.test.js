import React from 'react';
import { act, cleanup, configure, fireEvent, render as renderTestingLibrary, screen, waitFor, within } from '@testing-library/react';
import { CacheProvider } from '@emotion/react';
import createCache from '@emotion/cache';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import CobrosAdicionales from './CobrosAdicionales';
import ProtectedRoute from './ProtectedRoute';
import CampaniaParticipantesDialog from './CampaniaParticipantesDialog';
import CampaniaBorradorDialog from './CampaniaBorradorDialog';
import CampaniaConversionDialog from './CampaniaConversionDialog';
import CampaniaCoberturaDialog from './CampaniaCoberturaDialog';
import CampaniaResumenDialog from './CampaniaResumenDialog';
import CampaniaCierreDialog from './CampaniaCierreDialog';
import CampaniaPagoDialog from './CampaniaPagoDialog';
import CampaniaCargoAjusteDialog from './CampaniaCargoAjusteDialog';
import * as CampaniaPagoDialogModule from './CampaniaPagoDialog';
import EstadoPagoChip from './EstadoPagoChip';
import CampaniasAlumno from './CampaniasAlumno';
import PanelOpcionesUsuario from './PanelOpcionesUsuario';
import ConciliacionBancaria from './ConciliacionBancaria';
import CampaniaPagoAgrupadoDialog from './CampaniaPagoAgrupadoDialog';
import { obtenerTasaOficialPorFecha, obtenerTasaEuroOficialPorFecha } from '../utils/dolarHistorico';
import { normalizarImportePagoCampania } from '../utils/campaniaMontos';
import { exportToExcel } from '../utils/exportExcel';

jest.mock('../utils/exportExcel', () => ({ exportToExcel: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../context/DolarContext', () => ({ useDolar: () => ({ dolar: { promedio: 100, moneda: 'USD' } }) }));
jest.mock('../utils/dolarHistorico', () => ({ obtenerTasaOficialPorFecha: jest.fn(async () => 100), obtenerTasaEuroOficialPorFecha: jest.fn(async () => 100) }));

configure({ asyncUtilTimeout: 5000 });

let cacheEstilos;
function EstilosDePrueba({ children }) {
  return <CacheProvider value={cacheEstilos}>{children}</CacheProvider>;
}
const render = (interfaz, opciones) => renderTestingLibrary(interfaz, { wrapper: EstilosDePrueba, ...opciones });

const originalFetch = window.fetch;
const originalCrypto = Object.getOwnPropertyDescriptor(window, 'crypto');
const campania = (indice) => ({ _id: String(indice), nombre: `Viaje ${indice}`, descripcion: '',
  monto_general: 30, moneda: 'USD', estado: 'borrador', sedes: [{ _id: 'norte', nombre: 'Norte' }], vencimiento: '2026-12-15', __v: 0 });
const responder = (campanias) => ({ ok: true, status: 200, json: async () => ({ campanias }) });

describe('cobros por representante en campañas', () => {
  const actual = { ...campania(1), unidad_cobro: 'representante', monto_general: 10,
    participantes: ['ana', 'luis', 'eva'], permitir_abonos: true };
  const atleta = (alumno, nombres) => ({ alumno, nombres, apellidos: 'QA', categoria: 'Infantil', sede: 'norte', nombre_sede: 'Norte' });
  const filas = [
    { alumno: 'ana', nombres: 'Ana', apellidos: 'QA', modalidad: 'general', monto: 10, nota_interna: '', incidencias: [],
      sede: { _id: 'norte', nombre: 'Norte' }, tipo_cobro: 'representante', representante_cobro: 'maria',
      nombre_representante: 'María QA', atletas_cubiertos: [atleta('ana', 'Ana'), atleta('luis', 'Luis')] },
    { alumno: 'eva', nombres: 'Eva', apellidos: 'QA', modalidad: 'general', monto: 10, nota_interna: '', incidencias: [],
      sede: { _id: 'norte', nombre: 'Norte' }, tipo_cobro: 'individual_sin_representante', atletas_cubiertos: [atleta('eva', 'Eva')] }
  ];
  const totales = { participantes: 3, cobros: 2, representantes: 1, individuales: 1,
    generales: 2, personalizados: 0, no_aplica: 0, pendientes: 0, con_observaciones: 0, subtotal_calculado: 20, total_esperado: 20 };
  const json = (data) => ({ ok: true, status: 200, json: async () => data });
  const preview = () => ({ campania: actual, filas, totales, revision: 'a'.repeat(64) });
  const publicada = { ...actual, estado: 'abierta', __v: 1, publicacion: totales };

  test('solo lectura de cargos publicados conserva historiales sin pagos, ajustes ni conversion', async () => {
    localStorage.setItem('rolActivo', 'admin_dos');
    localStorage.setItem('usuario', JSON.stringify({ permisos: ['cobros_adicionales.view'] }));
    window.fetch.mockResolvedValue(json({ campania: publicada, totales,
      filas: filas.map((fila, indice) => ({ ...fila, _id: `cargo${indice}`, saldo_pendiente: 10,
        estado: 'pendiente', puede_ajustar: true })) }));
    render(<CampaniaResumenDialog campania={publicada} onClose={jest.fn()} onRevisar={jest.fn()} onPublished={jest.fn()} />);
    await screen.findByRole('table', { name: 'Participantes del resumen' });
    expect(screen.getAllByRole('button', { name: /Historial de pagos de/ })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Pagar cargo|Pago agrupado de|Editar cargo de|Retirar a|Agregar alumno|Convertir a cobro/ }))
      .not.toBeInTheDocument();
  });

  test('guarda la unidad por representante sin cambiar la modalidad del importe', async () => {
    const onSaved = jest.fn();
    window.fetch.mockImplementation(async (url, options = {}) => options.method === 'PATCH'
      ? json({ campania: { ...actual, __v: 1 } }) : json({ moneda: 'USD', sedes: actual.sedes }));
    render(<CampaniaBorradorDialog campania={{ ...actual, unidad_cobro: 'atleta' }} onClose={jest.fn()} onSaved={onSaved} />);
    const opcion = await screen.findByRole('button', { name: 'Por representante' });
    await waitFor(() => expect(opcion).toBeEnabled());
    const porAtleta = screen.getByRole('button', { name: 'Por atleta' });
    expect(porAtleta).toHaveAttribute('aria-pressed', 'true');
    expect(porAtleta).toHaveAccessibleDescription('Un cargo por cada atleta.');
    expect(opcion).toHaveAccessibleDescription('Un cargo para sus atletas seleccionados.');
    fireEvent.click(opcion);
    expect(opcion).toHaveAttribute('aria-pressed', 'true');
    expect(porAtleta).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(opcion);
    expect(opcion).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const escritura = window.fetch.mock.calls.find(([, options]) => options?.method === 'PATCH');
    expect(JSON.parse(escritura[1].body)).toMatchObject({ unidad_cobro: 'representante', modalidad_monto: 'unico', monto_general: '10' });
  });

  test('muestra dos cobros para tres atletas, permite buscar al hermano y filtrar sin representante', async () => {
    window.fetch.mockResolvedValue(json(preview()));
    render(<CampaniaResumenDialog campania={actual} onClose={jest.fn()} onRevisar={jest.fn()} onPublished={jest.fn()} />);
    const tabla = await screen.findByRole('table', { name: 'Participantes del resumen' });
    expect(within(tabla).getAllByRole('row')).toHaveLength(3);
    expect(screen.getByText(/3 atletas incluidos.*2 cobros/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar atleta' }), { target: { value: 'Luis' } });
    expect(within(tabla).getByText('María QA')).toBeInTheDocument();
    expect(within(tabla).queryByText('Eva QA')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar atleta' }), { target: { value: '' } });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Tipo de cobro' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Sin representante' }));
    expect(within(tabla).getByText('Eva QA')).toBeInTheDocument();
    expect(within(tabla).queryByText('María QA')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Total a recaudar' })).toHaveTextContent('20,00');
  });

  test('no permite publicar una familia con importes distintos', async () => {
    window.fetch.mockResolvedValue(json({ ...preview(), filas: [{ ...filas[0], monto: null,
      incidencias: ['Unifica los importes de este representante.'] }, filas[1]],
    totales: { ...totales, pendientes: 1, con_observaciones: 1, subtotal_calculado: 10, total_esperado: null } }));
    render(<CampaniaResumenDialog campania={actual} onClose={jest.fn()} onRevisar={jest.fn()} onPublished={jest.fn()} />);
    expect(await screen.findByText('Unifica los importes de este representante.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publicar campaña' })).toBeDisabled();
  });

  test('busca solo nombres de atletas y filtra familias por las sedes del tenant', async () => {
    const sedesTenant = [...actual.sedes, { _id: 'sur', nombre: 'Sur' }, { _id: 'este', nombre: 'Este' }];
    const familia = { ...filas[0], atletas_cubiertos: [atleta('ana', 'Ana'),
      { ...atleta('luis', 'Luís'), sede: 'sur', nombre_sede: 'Sur' }] };
    window.fetch.mockImplementation(async (url) => json(url.endsWith('/opciones') ? { sedes: sedesTenant }
      : { ...preview(), filas: [familia, filas[1]] }));
    render(<CampaniaResumenDialog campania={actual} onClose={jest.fn()} />);
    const tabla = await screen.findByRole('table', { name: 'Participantes del resumen' });
    const buscador = screen.getByRole('textbox', { name: 'Buscar atleta' });
    expect(buscador).toHaveAttribute('autocomplete', 'off');
    for (const texto of ['Norte', 'Infantil', 'María']) {
      fireEvent.change(buscador, { target: { value: texto } });
      expect(within(tabla).getAllByRole('row')).toHaveLength(1);
    }
    fireEvent.change(buscador, { target: { value: ' luis ' } });
    expect(within(tabla).getByText('María QA')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Sede' }));
    expect(await screen.findByRole('option', { name: 'Este' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'Sur', exact: true }));
    expect(within(tabla).getByText('María QA')).toBeInTheDocument();
    expect(within(tabla).queryByText('Eva QA')).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Sede' }));
    fireEvent.click(screen.getByRole('option', { name: 'Este', exact: true }));
    expect(within(tabla).getAllByRole('row')).toHaveLength(1);
    fireEvent.change(buscador, { target: { value: '' } });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Sede' }));
    fireEvent.click(screen.getByRole('option', { name: 'Todas las sedes' }));
    expect(within(tabla).getAllByRole('row')).toHaveLength(3);
    expect(screen.getByRole('group', { name: 'Total a recaudar' })).toHaveTextContent('20,00');
    expect(window.fetch.mock.calls.filter(([url]) => url.endsWith('/opciones'))).toHaveLength(1);
    expect(window.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/campanias-cobro/opciones'),
      expect.objectContaining({ headers: { Authorization: 'Bearer qa' }, cache: 'no-store', signal: expect.any(AbortSignal) }));
  });

  test.each([false, true])('informa errores al cargar sedes y permite reintentar (respuesta invalida: %s)', async (invalida) => {
    let fallo = true;
    window.fetch.mockImplementation(async (url) => {
      if (!url.endsWith('/opciones')) return json(preview());
      return fallo ? { ok: invalida, json: async () => ({ sedes: [{}] }) } : json({ sedes: actual.sedes });
    });
    render(<CampaniaResumenDialog campania={actual} onClose={jest.fn()} />);
    const selector = await screen.findByRole('combobox', { name: 'Sede' });
    fireEvent.mouseDown(selector);
    expect(await screen.findByText(/Abre el selector para reintentar/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'Todas las sedes' }));
    fallo = false;
    fireEvent.mouseDown(selector);
    fireEvent.click(await screen.findByRole('option', { name: 'Norte', exact: true }));
    expect(screen.queryByText(/Abre el selector para reintentar/)).not.toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Participantes del resumen' })).toBeInTheDocument();
  });

  test('publica y verifica los conteos de atletas y cobros por separado', async () => {
    const onPublished = jest.fn();
    window.fetch.mockImplementation(async (url, options = {}) => {
      if (options.method !== 'POST') return json(preview());
      const body = JSON.parse(options.body);
      const publicacion = { ...totales, solicitud_id: body.solicitud_id, version_borrador: body.version,
        revision: body.revision, actor: { id: 'admin', rol: 'admin' }, fecha: '2026-11-20T16:00:00Z' };
      return json({ campania: { ...publicada, publicacion }, publicacion, repetida: false });
    });
    render(<CampaniaResumenDialog campania={actual} onClose={jest.fn()} onRevisar={jest.fn()} onPublished={onPublished} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Publicar campaña' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar publicación' }));
    await waitFor(() => expect(onPublished).toHaveBeenCalledTimes(1));
    expect(onPublished.mock.calls[0][0].publicacion).toMatchObject({ participantes: 3, cobros: 2, total_esperado: 20 });
  });

  test('editar una condición familiar actualiza solo los hermanos seleccionados de ese representante', async () => {
    const atletas = [atleta('ana', 'Ana'), atleta('luis', 'Luis'), atleta('eva', 'Eva')].map((item) => ({
      ...item, _id: item.alumno, sede: actual.sedes[0], disponible: true, foto: '', tipo_mensualidad: 'monto_sede',
      representante: item.alumno === 'eva' ? null : { _id: 'maria', nombres: 'María', apellidos: 'QA' }
    }));
    const onSaved = jest.fn();
    window.fetch.mockImplementation(async (url, options = {}) => {
      if (options.method === 'PUT') return json({ campania: { ...actual, ...JSON.parse(options.body), __v: 1 } });
      return json({ campania: actual, atletas });
    });
    render(<CampaniaParticipantesDialog campania={actual} onClose={jest.fn()} onSaved={onSaved} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Condiciones de Ana QA' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Condición de Ana QA' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Monto personalizado' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Monto de Ana QA' }), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar selección' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const escritura = window.fetch.mock.calls.find(([, options]) => options?.method === 'PUT');
    expect(JSON.parse(escritura[1].body).condiciones_participantes).toEqual([
      { alumno: 'ana', modalidad: 'personalizado', monto: 12, nota_interna: '' },
      { alumno: 'luis', modalidad: 'personalizado', monto: 12, nota_interna: '' }
    ]);
  });

  test('el portal del segundo hermano muestra una sola deuda e identifica a todos los cubiertos', async () => {
    window.fetch.mockResolvedValue(json({ cargos: [{ ...filas[0], _id: 'compartido', campania: publicada, moneda: 'USD',
      saldo_pendiente: 10, disponible: 10, estado: 'pendiente', pago_en_revision: false, permitir_abonos: true }] }));
    render(<MemoryRouter initialEntries={['/campanias-alumno/luis']}><Routes>
      <Route path="/campanias-alumno/:alumnoId" element={<CampaniasAlumno />} /></Routes></MemoryRouter>);
    expect(await screen.findByText('Cobro compartido')).toBeInTheDocument();
    expect(screen.getByText(/Se paga una sola vez/)).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Cobros adicionales del atleta' })).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText(/Cubre:.*Ana QA.*Luis QA/)).toBeInTheDocument();
  });

  test('el cierre suma cada deuda compartida una sola vez aunque cubra varios atletas', async () => {
    window.fetch.mockResolvedValue(json({ campania: publicada, totales,
      filas: filas.map((fila) => ({ ...fila, monto: 10, saldo_pendiente: 10, pago_en_revision: false })) }));
    render(<CampaniaCierreDialog campania={publicada} onClose={jest.fn()} onSaved={jest.fn()} />);
    expect(await screen.findByRole('textbox', { name: /Motivo del cierre/ })).toBeEnabled();
    expect(screen.queryByText(/No se pudieron verificar/)).not.toBeInTheDocument();
    expect(screen.getByText(/20,00/)).toBeInTheDocument();
  });

  test('el portal identifica al representante con un solo atleta sin llamarlo compartido', async () => {
    window.fetch.mockResolvedValue(json({ cargos: [{ ...filas[0], atletas_cubiertos: [atleta('ana', 'Ana')],
      _id: 'unico', campania: publicada, moneda: 'USD', saldo_pendiente: 10, disponible: 10,
      estado: 'pendiente', pago_en_revision: false, permitir_abonos: true }] }));
    render(<MemoryRouter initialEntries={['/campanias-alumno/ana']}><Routes>
      <Route path="/campanias-alumno/:alumnoId" element={<CampaniasAlumno />} /></Routes></MemoryRouter>);
    expect(await screen.findByText('Cobro por representante')).toBeInTheDocument();
    expect(screen.queryByText(/Cobro compartido/)).not.toBeInTheDocument();
  });
});

describe('conversion a cobro por representante', () => {
  const iniciales = { participantes: 3, generales: 3, personalizados: 0, no_aplica: 0, total_esperado: 30 };
  const actual = { ...campania(1), estado: 'abierta', unidad_cobro: 'atleta', monto_general: 10,
    participantes: ['ana', 'luis', 'eva'], publicacion: iniciales, __v: 2 };
  const atleta = (alumno, nombres) => ({ alumno, nombres, apellidos: 'QA', categoria: 'Infantil', sede: 'norte', nombre_sede: 'Norte' });
  const filas = [
    { _id: 'cargo-ana', alumno: 'ana', nombres: 'Ana', apellidos: 'QA', sede: actual.sedes[0], modalidad: 'general',
      monto: 10, nota_interna: '', incidencias: [], tipo_cobro: 'representante', representante_cobro: 'maria',
      nombre_representante: 'María QA', atletas_cubiertos: [atleta('ana', 'Ana'), atleta('luis', 'Luis')] },
    { _id: 'cargo-eva', alumno: 'eva', nombres: 'Eva', apellidos: 'QA', sede: actual.sedes[0], modalidad: 'general',
      monto: 10, nota_interna: '', incidencias: [], tipo_cobro: 'individual_sin_representante', atletas_cubiertos: [atleta('eva', 'Eva')] }
  ];
  const totales = { participantes: 3, cobros: 2, representantes: 1, individuales: 1, generales: 2, personalizados: 0,
    no_aplica: 0, pendientes: 0, con_observaciones: 0, subtotal_calculado: 20, total_esperado: 20 };
  const preview = { campania: actual, filas, totales, revision: 'b'.repeat(64), antes: { cobros: 3, total_esperado: 30 } };
  const convertida = { ...actual, unidad_cobro: 'representante', totales_cargos: totales, __v: 3 };
  const mixtas = [
    { ...filas[0], tipo_cobro: 'atleta', atletas_cubiertos: undefined, representante_cobro: undefined,
      preservado_conversion: true, motivo_conservacion: 'Cargo pagado conservado sin modificaciones.',
      estado: 'pagado', saldo_pendiente: 0 },
    { ...filas[0], _id: 'cargo-luis', alumno: 'luis', nombres: 'Luis', tipo_cobro: 'cubierto_por_representante',
      atletas_cubiertos: [atleta('luis', 'Luis')], cobertura_familiar: { cargo: 'cargo-ana', alumno: 'ana', nombre_atleta: 'Ana QA' },
      modalidad: 'no_aplica', monto: 0, saldo_pendiente: 0, estado: 'no_aplica' },
    { ...filas[1], saldo_pendiente: 10, estado: 'pendiente' }
  ];
  const totalesMixtos = { ...totales, cobros: 3, representantes: 0, conservados: 1, cubiertos: 1 };
  const previaMixta = { ...preview, filas: mixtas, totales: totalesMixtos };
  const json = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
  const aceptar = async () => fireEvent.click(await screen.findByRole('checkbox', { name: /Confirmo el nuevo total/ }));
  const confirmar = () => fireEvent.click(screen.getByRole('button', { name: 'Confirmar conversión' }));

  test.each([1, 2])('la vista previa distingue un representante con %i atletas', async (cantidad) => {
    const vista = cantidad === 2 ? preview : { ...preview,
      campania: { ...actual, participantes: ['ana', 'eva'], publicacion: { ...iniciales, participantes: 2, generales: 2, total_esperado: 20 } },
      filas: [{ ...filas[0], atletas_cubiertos: [atleta('ana', 'Ana')] }, filas[1]],
      totales: { ...totales, participantes: 2 }, antes: { cobros: 2, total_esperado: 20 } };
    window.fetch.mockResolvedValue(json(vista));
    render(<CampaniaConversionDialog campania={vista.campania} onClose={jest.fn()} onConverted={jest.fn()} />);
    const lista = await screen.findByRole('list', { name: 'Cobros después de convertir' });
    expect(within(lista).getByText(cantidad === 1 ? 'Cobro por representante' : 'Cobro compartido')).toBeInTheDocument();
    expect(within(lista).queryByText(cantidad === 1 ? 'Cobro compartido' : 'Cobro por representante')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Cobro después de convertir' })).toHaveTextContent('20,00');
  });

  test('muestra comparacion y atletas cubiertos, exige aceptar y cancelar no cambia la campaña', async () => {
    const onClose = jest.fn();
    window.fetch.mockResolvedValue(json(preview));
    render(<CampaniaConversionDialog campania={actual} onClose={onClose} onConverted={jest.fn()} />);
    expect(await screen.findByRole('group', { name: 'Cobro actual' })).toHaveTextContent(/30,00.*3 cobros/);
    expect(screen.getByRole('group', { name: 'Cobro después de convertir' })).toHaveTextContent(/20,00.*2 cobros/);
    expect(screen.getByText('María QA')).toBeInTheDocument();
    expect(screen.getByText(/Cubre:.*Ana QA.*Luis QA/)).toBeInTheDocument();
    expect(screen.getByText('Sin representante · Cobro individual')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar conversión' })).toBeDisabled();
    await aceptar();
    expect(screen.getByRole('button', { name: 'Confirmar conversión' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(window.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  });

  test('reintenta la misma solicitud tras fallo de red y no permite doble envio pendiente', async () => {
    const onConverted = jest.fn(); let resolver;
    window.fetch.mockResolvedValueOnce(json(preview)).mockRejectedValueOnce(new Error('Red no disponible'))
      .mockImplementationOnce(() => new Promise((resolve) => { resolver = resolve; }));
    render(<CampaniaConversionDialog campania={actual} onClose={jest.fn()} onConverted={onConverted} />);
    await aceptar(); confirmar();
    await screen.findByText('Red no disponible');
    confirmar(); confirmar();
    expect(screen.getByRole('button', { name: 'Confirmar conversión' })).toBeDisabled();
    await act(async () => resolver(json({ campania: convertida, repetida: true })));
    await waitFor(() => expect(onConverted).toHaveBeenCalledWith(convertida));
    const posts = window.fetch.mock.calls.filter(([, options]) => options?.method === 'POST');
    expect(posts).toHaveLength(2);
    expect(posts[0][1].body).toBe(posts[1][1].body);
    expect(JSON.parse(posts[0][1].body)).toMatchObject({ version: 2, revision: preview.revision });
  });

  test('bloquea conflictos de importe y muestra como resolverlos', async () => {
    window.fetch.mockResolvedValue(json({ ...preview,
      filas: [{ ...filas[0], monto: null, incidencias: ['Los importes de los hermanos son distintos.'] }, filas[1]],
      totales: { ...totales, pendientes: 1, con_observaciones: 1, subtotal_calculado: 10, total_esperado: null } }));
    render(<CampaniaConversionDialog campania={actual} onClose={jest.fn()} onConverted={jest.fn()} />);
    expect(await screen.findByText('Los importes de los hermanos son distintos.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Confirmo el nuevo total/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Confirmar conversión' })).toBeDisabled();
    expect(window.fetch.mock.calls).toHaveLength(1);
  });

  test('un fallo de integridad impide cargar la vista previa y no habilita confirmacion', async () => {
    window.fetch.mockResolvedValue(json({ error: 'Los pagos y saldos no coinciden.' }, 409));
    render(<CampaniaConversionDialog campania={actual} onClose={jest.fn()} onConverted={jest.fn()} />);
    expect(await screen.findByText('Los pagos y saldos no coinciden.')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar conversión' })).toBeDisabled();
  });

  test('permite convertir con pagos conservados y hermanos cubiertos sin llamarlos exonerados', async () => {
    const onConverted = jest.fn();
    const resultado = { ...convertida, totales_cargos: totalesMixtos };
    window.fetch.mockResolvedValueOnce(json(previaMixta)).mockResolvedValueOnce(json({ campania: resultado, repetida: false }));
    render(<CampaniaConversionDialog campania={actual} onClose={jest.fn()} onConverted={onConverted} />);
    expect(await screen.findByText('Cubierto por pago del representante')).toBeInTheDocument();
    expect(screen.getByText('Cargo conservado sin cambios')).toBeInTheDocument();
    expect(screen.getByText(/Pago original de: Ana QA/)).toBeInTheDocument();
    expect(screen.getByText(/1 cargos conservados.*1 atletas cubiertos/)).toBeInTheDocument();
    await aceptar(); confirmar();
    await waitFor(() => expect(onConverted).toHaveBeenCalledWith(resultado));
  });

  test('familias conservadas para revision no bloquean la conversion de las demas', async () => {
    const motivo = 'Familia conservada para revision: hay abonos.';
    window.fetch.mockResolvedValue(json({ ...previaMixta, filas: [
      { ...mixtas[0], estado: 'abono', saldo_pendiente: 5, motivo_conservacion: motivo },
      { ...mixtas[0], _id: 'cargo-luis', alumno: 'luis', nombres: 'Luis', estado: 'pendiente',
        saldo_pendiente: 10, motivo_conservacion: motivo }, mixtas[2]
    ], totales: { ...totalesMixtos, conservados: 2, cubiertos: 0, generales: 3, total_esperado: 30, subtotal_calculado: 30 } }));
    render(<CampaniaConversionDialog campania={actual} onClose={jest.fn()} onConverted={jest.fn()} />);
    expect(await screen.findAllByText(motivo)).toHaveLength(2);
    await aceptar();
    expect(screen.getByRole('button', { name: 'Confirmar conversión' })).toBeEnabled();
  });

  test('busca por hermano sin acentos y combina tipos de cobro sin alterar el total global', async () => {
    window.fetch.mockResolvedValue(json(previaMixta));
    render(<CampaniaConversionDialog campania={actual} onClose={jest.fn()} onConverted={jest.fn()} />);
    const lista = await screen.findByRole('list', { name: 'Cobros después de convertir' });
    const buscador = screen.getByRole('textbox', { name: 'Buscar representante, atleta o sede' });
    fireEvent.change(buscador, { target: { value: 'LUÍS' } });
    expect(within(lista).getAllByRole('listitem')).toHaveLength(1);
    expect(within(lista).getByText('Luis QA')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Conservados (1)' }));
    expect(screen.getByText('No encontramos cobros')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Conservados (1)' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('group', { name: 'Cobro después de convertir' })).toHaveTextContent('20,00');
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    expect(buscador).toHaveValue('');
    expect(within(lista).getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Cubiertos por pago (1)' }));
    expect(within(lista).getAllByRole('listitem')).toHaveLength(1);
    expect(within(lista).getByText('Luis QA')).toBeInTheDocument();
  });

  test('pagina listas extensas y vuelve a la primera pagina al buscar o filtrar', async () => {
    const adicionales = Array.from({ length: 16 }, (_, indice) => ({ ...filas[1], _id: `cargo-extra-${indice}`,
      alumno: `extra-${indice}`, nombres: `Extra ${indice}`, atletas_cubiertos: [atleta(`extra-${indice}`, `Extra ${indice}`)] }));
    window.fetch.mockResolvedValue(json({ ...preview,
      campania: { ...actual, participantes: [...actual.participantes, ...adicionales.map((fila) => fila.alumno)],
        publicacion: { ...iniciales, participantes: 19, generales: 19, total_esperado: 190 } },
      filas: [...filas, ...adicionales],
      totales: { ...totales, participantes: 19, cobros: 18, individuales: 17, generales: 18, subtotal_calculado: 180, total_esperado: 180 },
      antes: { cobros: 19, total_esperado: 190 } }));
    render(<CampaniaConversionDialog campania={actual} onClose={jest.fn()} onConverted={jest.fn()} />);
    const lista = await screen.findByRole('list', { name: 'Cobros después de convertir' });
    expect(within(lista).getAllByRole('listitem')).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    expect(screen.getByRole('status')).toHaveTextContent('Mostrando 9–16 de 18 cobros');
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar representante, atleta o sede' }), { target: { value: 'María' } });
    expect(screen.getByRole('status')).toHaveTextContent('Mostrando 1–1 de 1 cobros');
    expect(within(lista).getByText('María QA')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar representante, atleta o sede' }), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    fireEvent.click(screen.getByRole('button', { name: 'Por representante (1)' }));
    expect(screen.getByRole('status')).toHaveTextContent('Mostrando 1–1 de 1 cobros');
    expect(screen.queryByRole('button', { name: 'Página siguiente' })).not.toBeInTheDocument();
    expect(window.fetch.mock.calls).toHaveLength(1);
  });

  test('el resumen admite cargos individuales preservados y filtra cobertura sin confundirla con No aplica', async () => {
    const publicada = { ...convertida, totales_cargos: totalesMixtos };
    window.fetch.mockResolvedValue(json({ campania: publicada, totales: totalesMixtos,
      filas: mixtas.map((fila) => ({ ...fila, version: 1, pago_en_revision: false, permitir_abonos: true, puede_ajustar: false })) }));
    render(<CampaniaResumenDialog campania={publicada} onClose={jest.fn()} onRevisar={jest.fn()} />);
    const tabla = await screen.findByRole('table', { name: 'Participantes del resumen' });
    expect(within(tabla).getByText('Ana QA')).toBeInTheDocument();
    expect(within(tabla).getByText('Cubierto por pago del representante')).toBeInTheDocument();
    expect(within(tabla).queryByText('No aplica')).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Tipo de cobro' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Cubiertos por pago familiar' }));
    expect(within(tabla).getByText('Luis QA')).toBeInTheDocument();
    expect(within(tabla).queryByText('Eva QA')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Total a recaudar' })).toHaveTextContent('20,00');
  });

  test('el portal del hermano distingue cobertura de exoneracion y no permite reportar otro pago', async () => {
    window.fetch.mockResolvedValue(json({ cargos: [{ ...mixtas[1], campania: { ...convertida, totales_cargos: totalesMixtos },
      moneda: 'USD', disponible: 0, pago_en_revision: false, permitir_abonos: true }] }));
    render(<MemoryRouter initialEntries={['/campanias-alumno/luis']}><Routes>
      <Route path="/campanias-alumno/:alumnoId" element={<CampaniasAlumno />} /></Routes></MemoryRouter>);
    expect(await screen.findByText(/Cubierto por pago del representante.*Pago original de: Ana QA/)).toBeInTheDocument();
    expect(screen.queryByText('No aplica')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Pagar ahora de/ })).toBeDisabled();
  });

  test('un conflicto al confirmar exige actualizar y aceptar de nuevo', async () => {
    window.fetch.mockResolvedValueOnce(json(preview)).mockResolvedValueOnce(json({ error: 'Se registró un pago después de la vista previa.' }, 409))
      .mockResolvedValueOnce(json(preview));
    render(<CampaniaConversionDialog campania={actual} onClose={jest.fn()} onConverted={jest.fn()} />);
    await aceptar(); confirmar();
    expect(await screen.findByText('Se registró un pago después de la vista previa.')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar conversión' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar vista previa' }));
    expect(await screen.findByRole('checkbox', { name: /Confirmo el nuevo total/ })).not.toBeChecked();
  });

  test.each(['preview', 'resultado'])('rechaza datos inconsistentes en %s sin anunciar conversion', async (defecto) => {
    const onConverted = jest.fn();
    window.fetch.mockResolvedValueOnce(json(defecto === 'preview' ? { ...preview, totales: { ...totales, total_esperado: 30 } } : preview))
      .mockResolvedValueOnce(json({ campania: { ...convertida, totales_cargos: iniciales }, repetida: false }));
    render(<CampaniaConversionDialog campania={actual} onClose={jest.fn()} onConverted={onConverted} />);
    if (defecto === 'resultado') { await aceptar(); confirmar(); }
    expect(await screen.findByText(/No se pudo verificar/)).toBeInTheDocument();
    expect(onConverted).not.toHaveBeenCalled();
  });

  test('desde cargos permite convertir y actualiza la lista y los cargos sin volver a publicarla', async () => {
    let guardada = actual;
    const originales = [atleta('ana', 'Ana'), atleta('luis', 'Luis'), atleta('eva', 'Eva')].map((item) => ({
      _id: `cargo-${item.alumno}`, alumno: item.alumno, nombres: item.nombres, apellidos: item.apellidos, sede: actual.sedes[0],
      modalidad: 'general', monto: 10, saldo_pendiente: 10, estado: 'pendiente', nota_interna: '', incidencias: [],
      version: 0, permitir_abonos: true, pago_en_revision: false, puede_ajustar: true
    }));
    window.fetch.mockImplementation(async (url, options = {}) => {
      if (url.endsWith('/conversion-representante')) {
        if (options.method === 'POST') { guardada = convertida; return json({ campania: guardada, repetida: false }); }
        return json(preview);
      }
      if (url.endsWith('/cargos')) return json({ campania: guardada,
        filas: guardada === actual ? originales : filas.map((fila) => ({ ...fila, saldo_pendiente: 10, estado: 'pendiente',
          version: 1, permitir_abonos: true, pago_en_revision: false, puede_ajustar: true })),
        totales: guardada === actual ? { ...iniciales, pendientes: 0, con_observaciones: 0, subtotal_calculado: 30 } : totales });
      return responder([guardada]);
    });
    render(<CobrosAdicionales />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver cargos de Viaje 1' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Convertir a cobro por representante' }));
    await aceptar(); confirmar();
    expect(await screen.findByRole('heading', { name: 'Conversión completada' })).toBeInTheDocument();
    const aviso = screen.getByRole('alert', { name: 'Conversión completada' });
    expect(aviso).toHaveTextContent('Viaje 1 ahora tiene cobro por representante.');
    expect(aviso).toHaveTextContent('Los cargos conservados y sus pagos permanecen sin cambios.');
    expect(await screen.findByText('María QA')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Convertir a cobro por representante' })).not.toBeInTheDocument();
    expect(screen.queryByText('Campaña publicada')).not.toBeInTheDocument();
    expect(window.fetch.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar aviso de conversión' }));
    expect(screen.queryByRole('heading', { name: 'Conversión completada' })).not.toBeInTheDocument();
    expect(screen.getByText('María QA')).toBeInTheDocument();
    expect(window.fetch.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
  });
});

describe('cobertura familiar manual en interfaz', () => {
  const antes = { participantes: 3, cobros: 3, representantes: 0, individuales: 1, conservados: 2,
    generales: 3, personalizados: 0, no_aplica: 0, total_esperado: 30 };
  const despues = { ...antes, cobros: 2, representantes: 1, conservados: 0, generales: 2, total_esperado: 20 };
  const actual = { ...campania(1), estado: 'abierta', unidad_cobro: 'representante', monto_general: 10, permitir_abonos: true,
    participantes: ['ana', 'luis', 'eva'], publicacion: { participantes: 3, generales: 3, personalizados: 0, no_aplica: 0, total_esperado: 30 },
    totales_cargos: antes, __v: 5 };
  const fuente = { _id: 'cargo-ana', alumno: 'ana', nombres: 'Ana', apellidos: 'Raga', modalidad: 'general',
    monto: 10, saldo_pendiente: 0, estado: 'pagado', version: 2 };
  const hermano = { ...fuente, _id: 'cargo-luis', alumno: 'luis', nombres: 'Juan Pablo', saldo_pendiente: 10,
    estado: 'pendiente', version: 0 };
  const preview = { campania: actual, fuente, hermanos: [hermano], antes, despues,
    representante: { _id: 'maria', nombre: 'María Raga' }, revision: 'c'.repeat(64) };
  const aplicada = { ...actual, totales_cargos: despues, __v: 6 };
  const respuesta = { campania: aplicada, fuente: fuente._id, cubiertos: [hermano._id], repetida: false };
  const json = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
  const aceptar = async () => fireEvent.click(await screen.findByRole('checkbox', { name: /Confirmo que el pago de Ana Raga/ }));
  const confirmar = () => fireEvent.click(screen.getByRole('button', { name: 'Confirmar cobertura' }));
  const filas = [
    { ...fuente, tipo_cobro: 'atleta', preservado_conversion: true, motivo_conservacion: 'Familia conservada para revision.',
      sede: actual.sedes[0], nota_interna: '', incidencias: [], permitir_abonos: true, pago_en_revision: false,
      puede_ajustar: false, puede_revisar_cobertura: true },
    { ...hermano, tipo_cobro: 'atleta', preservado_conversion: true, motivo_conservacion: 'Familia conservada para revision.',
      sede: actual.sedes[0], nota_interna: '', incidencias: [], permitir_abonos: true, pago_en_revision: false,
      puede_ajustar: true, puede_revisar_cobertura: false },
    { ...hermano, _id: 'cargo-eva', alumno: 'eva', nombres: 'Eva', apellidos: 'QA', tipo_cobro: 'individual_sin_representante',
      sede: actual.sedes[0], nota_interna: '', incidencias: [], permitir_abonos: true, pago_en_revision: false,
      puede_ajustar: true, atletas_cubiertos: [{ alumno: 'eva', nombres: 'Eva', apellidos: 'QA', nombre_sede: 'Norte' }] }
  ];
  const resumen = (campania, cargos, totales) => ({ campania, filas: cargos,
    totales: { ...totales, pendientes: 0, con_observaciones: 0, subtotal_calculado: totales.total_esperado } });

  test('muestra origen, hermanos y nuevos totales; cancelar no registra pagos ni cobertura', async () => {
    const onClose = jest.fn();
    window.fetch.mockResolvedValue(json(preview));
    render(<CampaniaCoberturaDialog campania={actual} fila={fuente} onClose={onClose} onApplied={jest.fn()} />);
    const hermanos = await screen.findByRole('list', { name: 'Hermanos que quedarán cubiertos' });
    expect(within(hermanos).getByText('Juan Pablo Raga')).toBeInTheDocument();
    expect(screen.getByText(/El importe y los pagos de Ana Raga se conservan/)).toBeInTheDocument();
    expect(screen.getByText(/Si corriges o eliminas el pago, todos compartirán el nuevo saldo/)).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Total de la campaña después de aplicar cobertura' })).toHaveTextContent(/30,00.*20,00/);
    expect(screen.getByRole('button', { name: 'Confirmar cobertura' })).toBeDisabled();
    await aceptar();
    expect(screen.getByRole('button', { name: 'Confirmar cobertura' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(window.fetch.mock.calls).toHaveLength(1);
  });

  test.each(['abierta', 'cerrada'])('confirma la cobertura y acepta campaña %s sin enviar importes o pagos', async (estado) => {
    const onApplied = jest.fn();
    const campania = { ...aplicada, estado };
    window.fetch.mockResolvedValueOnce(json(preview)).mockResolvedValueOnce(json({ ...respuesta, campania }));
    render(<CampaniaCoberturaDialog campania={actual} fila={fuente} onClose={jest.fn()} onApplied={onApplied} />);
    await aceptar(); confirmar();
    await waitFor(() => expect(onApplied).toHaveBeenCalledWith(campania));
    const post = window.fetch.mock.calls.find(([, options]) => options?.method === 'POST');
    expect(post[0]).toMatch(/cargos\/cargo-ana\/cobertura-familiar$/);
    expect(JSON.parse(post[1].body)).toEqual({ version: 5, revision: preview.revision,
      solicitud_id: expect.stringMatching(/^[a-f\d-]{36}$/) });
  });

  test('un abono de 15 sobre 20 muestra 5 como saldo familiar y conserva esos importes al confirmar', async () => {
    const onApplied = jest.fn();
    const antes20 = { ...antes, total_esperado: 60 };
    const despues20 = { ...despues, total_esperado: 40 };
    const actual20 = { ...actual, monto_general: 20, totales_cargos: antes20, publicacion: { ...actual.publicacion, total_esperado: 60 } };
    const abono = { ...fuente, monto: 20, saldo_pendiente: 5, estado: 'abono' };
    const preview20 = { ...preview, campania: actual20, fuente: abono,
      hermanos: [{ ...hermano, monto: 20, saldo_pendiente: 20 }], antes: antes20, despues: despues20 };
    const aplicada20 = { ...actual20, __v: 6, totales_cargos: despues20 };
    window.fetch.mockResolvedValueOnce(json(preview20)).mockResolvedValueOnce(json({ ...respuesta, campania: aplicada20 }));
    render(<CampaniaCoberturaDialog campania={actual20} fila={abono} onClose={jest.fn()} onApplied={onApplied} />);
    const saldo = await screen.findByRole('group', { name: 'Saldo familiar después de aplicar cobertura' });
    expect(saldo).toHaveTextContent(/Saldo familiar pendiente:\s*\D*5,00/);
    expect(saldo).toHaveTextContent(/Importe familiar:\s*\D*20,00/);
    expect(screen.getByText(/Ana Raga ·/)).toHaveTextContent(/\D15,00/);
    expect(screen.getByRole('list', { name: 'Hermanos que quedarán cubiertos' }))
      .toHaveTextContent(/Saldo individual:.*20,00.*Saldo familiar:.*5,00/);
    await aceptar(); confirmar();
    await waitFor(() => expect(onApplied).toHaveBeenCalledWith(aplicada20));
  });

  test('rechaza hermanos con historial y permite actualizar sin mostrar una confirmacion valida', async () => {
    window.fetch.mockResolvedValueOnce(json({ error: 'Hay hermanos con historial de pagos.' }, 409)).mockResolvedValueOnce(json(preview));
    render(<CampaniaCoberturaDialog campania={actual} fila={fuente} onClose={jest.fn()} onApplied={jest.fn()} />);
    expect(await screen.findByText('Hay hermanos con historial de pagos.')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar cobertura' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar vista previa' }));
    expect(await screen.findByRole('checkbox', { name: /Confirmo que el pago/ })).not.toBeChecked();
  });

  test('un conflicto al confirmar requiere nueva vista previa y aceptacion', async () => {
    window.fetch.mockResolvedValueOnce(json(preview))
      .mockResolvedValueOnce(json({ error: 'Los cargos cambiaron.' }, 409)).mockResolvedValueOnce(json(preview));
    render(<CampaniaCoberturaDialog campania={actual} fila={fuente} onClose={jest.fn()} onApplied={jest.fn()} />);
    await aceptar(); confirmar();
    expect(await screen.findByText('Los cargos cambiaron.')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar vista previa' }));
    expect(await screen.findByRole('checkbox', { name: /Confirmo que el pago/ })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Confirmar cobertura' })).toBeDisabled();
  });

  test('reutiliza UUID tras fallo de red y bloquea doble envio y cierre mientras guarda', async () => {
    const onApplied = jest.fn(); const onClose = jest.fn(); let resolver;
    window.fetch.mockResolvedValueOnce(json(preview)).mockRejectedValueOnce(new Error('Red no disponible'))
      .mockImplementationOnce(() => new Promise((resolve) => { resolver = resolve; }));
    render(<CampaniaCoberturaDialog campania={actual} fila={fuente} onClose={onClose} onApplied={onApplied} />);
    await aceptar(); confirmar();
    await screen.findByText('Red no disponible');
    confirmar(); confirmar();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cerrar cobertura familiar' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Confirmar cobertura' })).toBeDisabled();
    await act(async () => resolver(json({ ...respuesta, repetida: true })));
    await waitFor(() => expect(onApplied).toHaveBeenCalledTimes(1));
    const posts = window.fetch.mock.calls.filter(([, options]) => options?.method === 'POST');
    expect(posts).toHaveLength(2);
    expect(posts[0][1].body).toBe(posts[1][1].body);
    expect(onClose).not.toHaveBeenCalled();
  });

  test.each(['hermano', 'total', 'resultado', 'saldo_abono', 'saldo_pagado'])('rechaza datos inconsistentes en %s sin anunciar cobertura', async (caso) => {
    const onApplied = jest.fn();
    const datos = caso === 'hermano' ? { ...preview, hermanos: [{ ...hermano, monto: 20 }] }
      : caso === 'total' ? { ...preview, despues: { ...despues, total_esperado: 30 } }
        : caso === 'saldo_abono' ? { ...preview, fuente: { ...fuente, estado: 'abono', saldo_pendiente: 0 } }
          : caso === 'saldo_pagado' ? { ...preview, fuente: { ...fuente, saldo_pendiente: 5 } } : preview;
    window.fetch.mockResolvedValueOnce(json(datos)).mockResolvedValueOnce(json({ ...respuesta, cubiertos: ['cargo-ajeno'] }));
    render(<CampaniaCoberturaDialog campania={actual} fila={fuente} onClose={jest.fn()} onApplied={onApplied} />);
    if (caso === 'resultado') { await aceptar(); confirmar(); }
    expect(await screen.findByText(/No se pudo verificar/)).toBeInTheDocument();
    expect(onApplied).not.toHaveBeenCalled();
  });

  test.each([0, 2.5])('desde resumen aplica cobertura con saldo %i y muestra un solo cargo compartido con ambos atletas', async (saldo) => {
    const onConverted = jest.fn();
    const filasActuales = [{ ...filas[0], estado: saldo ? 'abono' : 'pagado', saldo_pendiente: saldo }, ...filas.slice(1)];
    let guardada = false;
    window.fetch.mockImplementation(async (url, options = {}) => {
      if (url.endsWith('/cobertura-familiar')) {
        if (options.method === 'POST') { guardada = true; return json(respuesta); }
        return json({ ...preview, fuente: { ...fuente, estado: filasActuales[0].estado, saldo_pendiente: saldo } });
      }
      return json(guardada ? resumen(aplicada, [
        { ...filasActuales[0], tipo_cobro: 'representante', preservado_conversion: false, puede_revisar_cobertura: false,
          representante_cobro: 'maria', nombre_representante: 'María Raga',
          atletas_cubiertos: [{ alumno: 'ana', nombres: 'Ana', apellidos: 'Raga', nombre_sede: 'Norte' },
            { alumno: 'luis', nombres: 'Juan Pablo', apellidos: 'Raga', nombre_sede: 'Norte' }] },
        filas[2]
      ], despues) : resumen(actual, filasActuales, antes));
    });
    render(<CampaniaResumenDialog campania={actual} onClose={jest.fn()} onRevisar={jest.fn()} onConverted={onConverted} />);
    const cubrir = await screen.findByRole('button', { name: 'Aplicar cobertura familiar con el pago de Ana Raga' });
    expect(cubrir).toHaveTextContent('Cubrir hermanos');
    fireEvent.click(cubrir);
    await aceptar(); confirmar();
    expect(await screen.findByText(/Cobertura familiar aplicada/)).toBeInTheDocument();
    await waitFor(() => expect(onConverted).toHaveBeenCalledWith(aplicada));
    const tabla = await screen.findByRole('table', { name: 'Participantes del resumen' });
    expect(within(tabla).getByText('2 atletas · Cobro compartido')).toBeInTheDocument();
    expect(within(tabla).getByText(/^Juan Pablo Raga/)).toBeInTheDocument();
    expect(within(tabla).getAllByRole('row')).toHaveLength(3);
    expect(screen.getByRole('group', { name: 'Total a recaudar' })).toHaveTextContent('20,00');
    expect(screen.queryByRole('button', { name: 'Pagar cargo de Juan Pablo Raga' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aplicar cobertura familiar con el pago de Ana Raga' })).not.toBeInTheDocument();
  });

  test('no ofrece aplicar cobertura a cargo pendiente o en revision', async () => {
    window.fetch.mockResolvedValue(json(resumen(actual,
      [{ ...filas[0], estado: 'pendiente', saldo_pendiente: 10, pago_en_revision: true, puede_revisar_cobertura: false },
        ...filas.slice(1)], antes)));
    render(<CampaniaResumenDialog campania={actual} onClose={jest.fn()} onRevisar={jest.fn()} />);
    await screen.findByRole('table', { name: 'Participantes del resumen' });
    expect(screen.queryByRole('button', { name: /Aplicar cobertura familiar con el pago/ })).not.toBeInTheDocument();
  });
});

describe('cierre de campanas en interfaz', () => {
  const actual = { ...campania(1), estado: 'abierta', participantes: ['ana'], publicacion: {}, __v: 2 };
  const json = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
  const resumen = (cambios = {}) => ({ campania: actual,
    filas: [{ alumno: 'ana', monto: 30, saldo_pendiente: 30, pago_en_revision: false, ...cambios }], totales: { total_esperado: 30 } });
  const aceptar = async () => {
    fireEvent.change(await screen.findByRole('textbox', { name: /Motivo del cierre/ }), { target: { value: 'Cierre QA confirmado' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Acepto cerrar/ }));
  };
  test('exige aceptar deuda y motivo sin escribir al abrir ni cancelar', async () => {
    const onClose = jest.fn(); window.fetch.mockResolvedValue(json(resumen()));
    render(<CampaniaCierreDialog campania={actual} onClose={onClose} onSaved={jest.fn()} />);
    await screen.findByRole('textbox', { name: /Motivo del cierre/ });
    expect(screen.getByRole('button', { name: 'Confirmar cierre' })).toBeDisabled();
    await aceptar();
    expect(screen.getByRole('button', { name: 'Confirmar cierre' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(window.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  });
  test('bloquea cerrar con pagos en revision', async () => {
    window.fetch.mockResolvedValue(json(resumen({ pago_en_revision: true })));
    render(<CampaniaCierreDialog campania={actual} onClose={jest.fn()} onSaved={jest.fn()} />);
    expect(await screen.findByText(/Resuelve los pagos en revision/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar cierre' })).toBeDisabled();
    expect(window.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  });
  test('el listado cierra una abierta, actualiza el estado y retira el boton', async () => {
    window.fetch.mockImplementation(async (url, options = {}) => options.method === 'POST'
      ? json({ campania: { ...actual, estado: 'cerrada', __v: 3 }, repetida: false })
      : url.endsWith('/cargos') ? json(resumen()) : responder([actual]));
    render(<CobrosAdicionales />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cerrar campaña Viaje 1' }));
    await aceptar(); fireEvent.click(screen.getByRole('button', { name: 'Confirmar cierre' }));
    await screen.findByText('Campaña cerrada');
    expect(screen.getByText('Cerrada')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cerrar campaña Viaje 1' })).not.toBeInTheDocument();
    expect(window.fetch.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
  });
  test('una version antigua exige actualizar saldos y no permite reenviar a ciegas', async () => {
    window.fetch.mockResolvedValueOnce(json(resumen())).mockResolvedValueOnce(json({ error: 'La campana cambio.' }, 409));
    render(<CampaniaCierreDialog campania={actual} onClose={jest.fn()} onSaved={jest.fn()} />);
    await aceptar(); fireEvent.click(screen.getByRole('button', { name: 'Confirmar cierre' }));
    await screen.findByText('La campana cambio.');
    expect(screen.getByRole('button', { name: 'Confirmar cierre' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Actualizar saldos' })).toBeEnabled();
  });
  test('reintenta la misma solicitud tras fallo de red y valida el estado cerrado', async () => {
    const onSaved = jest.fn();
    window.fetch.mockResolvedValueOnce(json(resumen())).mockRejectedValueOnce(new Error('Red no disponible'))
      .mockResolvedValueOnce(json({ campania: { ...actual, estado: 'cerrada', __v: 3 }, repetida: true }));
    render(<CampaniaCierreDialog campania={actual} onClose={jest.fn()} onSaved={onSaved} />);
    await aceptar(); fireEvent.click(screen.getByRole('button', { name: 'Confirmar cierre' }));
    await screen.findByText('Red no disponible');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cierre' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const posts = window.fetch.mock.calls.filter(([, options]) => options?.method === 'POST');
    expect(posts).toHaveLength(2); expect(posts[0][1].body).toBe(posts[1][1].body);
    expect(JSON.parse(posts[0][1].body)).toMatchObject({ version: 2, motivo: 'Cierre QA confirmado', aceptar_saldo_pendiente: true });
  });
  test('rechaza una respuesta incompleta sin incorporar datos invalidos al listado', async () => {
    const onSaved = jest.fn();
    window.fetch.mockResolvedValueOnce(json(resumen())).mockResolvedValueOnce(json({ repetida: false,
      campania: { _id: actual._id, estado: 'cerrada', __v: 3, moneda: 'USD' } }));
    render(<CampaniaCierreDialog campania={actual} onClose={jest.fn()} onSaved={onSaved} />);
    await aceptar(); fireEvent.click(screen.getByRole('button', { name: 'Confirmar cierre' }));
    expect(await screen.findByText(/No se pudo verificar el cierre/)).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
  });
});

describe('pagos agrupados de campanias', () => {
  const cargos = [
    { _id: 'cargo1', alumno: 'ana', nombres: 'Ana', apellidos: 'QA', campania: { _id: 'camp1', nombre: 'Viaje QA', descripcion: 'Traslado y hospedaje para el viaje deportivo' }, moneda: 'USD', saldo_pendiente: 30, disponible: 30, __v: 0 },
    { _id: 'cargo2', alumno: 'luis', nombres: 'Luis', apellidos: 'QA', campania: { _id: 'camp2', nombre: 'Torneo QA', descripcion: 'Inscripcion al torneo de noviembre' }, moneda: 'USD', saldo_pendiente: 12.5, disponible: 12.5, __v: 1 },
    { _id: 'cargo3', alumno: 'ana', nombres: 'Ana', apellidos: 'QA', campania: { _id: 'camp3', nombre: 'Euro QA' }, moneda: 'EUR', saldo_pendiente: 20, disponible: 20, __v: 0 }
  ];
  const json = (data, ok = true) => ({ ok, json: async () => data });
  const montar = (props = {}) => {
    window.fetch.mockImplementation(async (url, options = {}) => {
      if (url.includes('/configuracion/pagos')) return json({ pagos: { adicionales: [{ tipo: 'zelle', titular: 'QA', correo: 'qa@example.com' }] } });
      if (options.method === 'POST') return json({ repetida: false, pagos: cargos.slice(0, 2).map((cargo) => ({
        _id: `pago-${cargo._id}`, cargo: cargo._id, campania: cargo.campania._id, moneda: 'USD', estado: options.body.get('estado'),
        monto_pagado: cargo.saldo_pendiente, monto_pagado_bs: null, agrupacion: { id: options.body.get('solicitud_id'), monto_total: 42.5 } })) });
      return json({ representante: 'rep1', cargos });
    });
    render(<CampaniaPagoAgrupadoDialog alumnoId="ana" onClose={jest.fn()} onSaved={jest.fn()} {...props} />);
  };
  const seleccionar = async () => {
    const ana = await screen.findByRole('checkbox', { name: 'Seleccionar Ana QA - Viaje QA' });
    const luis = screen.getByRole('checkbox', { name: 'Seleccionar Luis QA - Torneo QA' });
    if (!ana.checked) fireEvent.click(ana);
    if (!luis.checked) fireEvent.click(luis);
  };
  test.each([[true, false], [false, false], [true, true]])(
    'paga un unico saldo familiar con ModalPago sin grupo ficticio, representante=%s reintento=%s', async (representante, reintento) => {
      const familiar = { ...cargos[0], _id: 'familia', saldo_pendiente: 5, disponible: 5, __v: 2, tipo_cobro: 'representante',
        representante_cobro: 'rep1', nombre_representante: 'Representante QA',
        atletas_cubiertos: [{ alumno: 'ana', nombres: 'Ana', apellidos: 'QA' }, { alumno: 'eva', nombres: 'Eva', apellidos: 'QA' }] };
      const onSaved = jest.fn();
      let solicitudes = 0;
      window.fetch.mockImplementation(async (url, options = {}) => {
        if (url.includes('/configuracion/pagos')) return json({ pagos: { adicionales: [{ tipo: 'zelle', titular: 'QA', correo: 'qa@example.com' }] } });
        if (options.method === 'POST') {
          solicitudes += 1;
          return json({ repetida: solicitudes > 1,
            cargo: { ...familiar, campania: 'camp1', monto: 20, saldo_pendiente: representante ? 5 : 0,
              estado: representante ? 'abono' : 'pagado', __v: 3 },
            pago: { _id: 'pago-familia', cargo: 'familia', campania: 'camp1', moneda: 'USD', monto_pagado: 5,
              monto_pagado_bs: null, estado: options.body.get('estado'), solicitud_id: options.body.get('solicitud_id'),
              registrado_por: { id: 'actor1', rol: representante ? 'usuario' : 'admin' },
              ...(!representante ? { confirmado_por: { id: 'actor1' }, confirmado_en: '2026-11-10T12:00:00.000Z' } : {}),
              ...(reintento && solicitudes === 1 ? { agrupacion: { id: options.body.get('solicitud_id'), monto_total: 5 } } : {})
            }
          });
        }
        return json({ representante: 'rep1', cargos: [familiar] });
      });
      render(<CampaniaPagoAgrupadoDialog alumnoId="ana" pagina={representante} representante={representante}
        onClose={jest.fn()} onSaved={onSaved} />);
      const seleccion = await screen.findByRole('checkbox', { name: 'Seleccionar Representante QA - Viaje QA' });
      if (!seleccion.checked) fireEvent.click(seleccion);
      fireEvent.click(screen.getByRole('button', { name: representante ? 'Continuar con el pago' : 'Continuar al pago' }));
      fireEvent.click(await screen.findByText('Zelle', { exact: true }));
      fireEvent.click(screen.getByRole('button', { name: 'Ya pague' }));
      await waitFor(() => expect(screen.getByLabelText('Monto pagado (USD)')).toHaveValue('5.00'));
      expect(screen.queryAllByRole('checkbox', { name: 'Pago confirmado' })).toHaveLength(representante ? 0 : 1);
      if (!representante) fireEvent.click(screen.getByRole('checkbox', { name: 'Pago confirmado' }));
      fireEvent.change(screen.getByLabelText('Referencia'), { target: { value: 'TX-FAMILIA-QA' } });
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
      if (reintento) {
        await screen.findByText('No se pudo verificar el pago. Reintenta o consulta el historial.');
        fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
      }
      await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
      expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ mensaje: representante ? 'Pago reportado' : 'Pago confirmado',
        cargo: expect.objectContaining({ monto: 20, saldo_pendiente: representante ? 5 : 0 }) }));
      const posts = window.fetch.mock.calls.filter(([, options]) => options?.method === 'POST');
      expect(posts).toHaveLength(reintento ? 2 : 1);
      expect(new Set(posts.map(([, options]) => options.body.get('solicitud_id'))).size).toBe(1);
      const [url, options] = posts[0];
      expect(url).toContain('/api/campanias-cobro/camp1/cargos/familia/pagos');
      expect(options.body.get('version')).toBe('2');
      expect(options.body.get('monto_pagado')).toBe('5.00');
      expect(options.body.get('estado')).toBe(representante ? 'en_revision' : 'confirmado');
      expect(options.body.get('cargos')).toBeNull();
      expect(options.body.get('alumnoId')).toBeNull();
    });
  test.each([true, false])('paga solo el saldo libre de un cargo con abono en revision, representante=%s', async (representante) => {
    const parcial = { ...cargos[0], saldo_pendiente: 45, disponible: 15, __v: 1 };
    const onSaved = jest.fn();
    window.fetch.mockImplementation(async (url, options = {}) => {
      if (url.includes('/configuracion/pagos')) return json({ pagos: { adicionales: [{ tipo: 'zelle', titular: 'QA', correo: 'qa@example.com' }] } });
      if (options.method === 'POST') return json({ repetida: false,
        cargo: { ...parcial, campania: 'camp1', monto: 45, saldo_pendiente: representante ? 45 : 30,
          estado: representante ? 'pendiente' : 'abono', __v: 2 },
        pago: { _id: 'pago-parcial', cargo: parcial._id, campania: 'camp1', moneda: 'USD', monto_pagado: 15,
          monto_pagado_bs: null, estado: options.body.get('estado'), solicitud_id: options.body.get('solicitud_id'),
          registrado_por: { id: 'actor1', rol: representante ? 'usuario' : 'admin' },
          ...(!representante ? { confirmado_por: { id: 'actor1' }, confirmado_en: '2026-11-10T12:00:00.000Z' } : {}) }
      });
      return json({ cargos: [parcial] });
    });
    render(<CampaniaPagoAgrupadoDialog alumnoId="ana" pagina={representante} representante={representante}
      onClose={jest.fn()} onSaved={onSaved} />);
    const seleccion = await screen.findByRole('checkbox', { name: 'Seleccionar Ana QA - Viaje QA' });
    if (!seleccion.checked) fireEvent.click(seleccion);
    fireEvent.click(screen.getByRole('button', { name: representante ? 'Continuar con el pago' : 'Continuar al pago' }));
    fireEvent.click(await screen.findByText('Zelle', { exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Ya pague' }));
    await waitFor(() => expect(screen.getByLabelText('Monto pagado (USD)')).toHaveValue('15.00'));
    if (!representante) fireEvent.click(screen.getByRole('checkbox', { name: 'Pago confirmado' }));
    fireEvent.change(screen.getByLabelText('Referencia'), { target: { value: 'TX-PARCIAL-QA' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const [, options] = window.fetch.mock.calls.find(([, params]) => params?.method === 'POST');
    expect(options.body.get('monto_pagado')).toBe('15.00');
    expect(options.body.get('version')).toBe('1');
  });
  test('selecciona saldos completos de hermanos y separa monedas sin enviar pagos prematuramente', async () => {
    montar();
    expect(screen.getByRole('button', { name: 'Continuar al pago' })).toBeDisabled();
    await seleccionar();
    expect(screen.getByRole('button', { name: 'Continuar al pago' })).toBeEnabled();
    expect(screen.getByText('2 cargos')).toBeInTheDocument();
    expect(screen.queryByText('Euro QA')).not.toBeInTheDocument();
    expect(window.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Moneda del pago agrupado' }));
    fireEvent.click(screen.getByRole('option', { name: 'EUR', exact: true }));
    expect(screen.getByText('Euro QA')).toBeInTheDocument();
    expect(screen.getByText('0 cargos')).toBeInTheDocument();
  });
  test.each([true, false])('identifica cada cargo por atleta, campana y descripcion en pagina=%s', async (pagina) => {
    montar({ pagina, representante: true });
    await screen.findByRole('checkbox', { name: 'Seleccionar Ana QA - Viaje QA' });
    const [ana, luis] = within(screen.getByRole('list', { name: 'Cargos del pago agrupado' })).getAllByRole('listitem');
    const filaAna = within(ana);
    const filaLuis = within(luis);
    expect(filaAna.getByText('Viaje QA')).toBeInTheDocument();
    expect(filaAna.getByText('Traslado y hospedaje para el viaje deportivo')).toBeInTheDocument();
    expect(filaAna.queryByText('Inscripcion al torneo de noviembre')).not.toBeInTheDocument();
    expect(filaLuis.getByText('Torneo QA')).toBeInTheDocument();
    expect(filaLuis.getByText('Inscripcion al torneo de noviembre')).toBeInTheDocument();
    expect(window.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  });
  test.each([true, false])('reutiliza ModalPago con un unico comprobante y estado protegido representante=%s', async (representante) => {
    const onSaved = jest.fn(); montar({ representante, onSaved, pagina: representante }); await seleccionar();
    fireEvent.click(screen.getByRole('button', { name: representante ? 'Continuar con el pago' : 'Continuar al pago' }));
    fireEvent.click(await screen.findByText('Zelle', { exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Ya pague' }));
    await waitFor(() => expect(screen.getByLabelText('Monto pagado (USD)')).toHaveValue('42.50'));
    expect(screen.queryAllByRole('checkbox', { name: 'Pago confirmado' })).toHaveLength(representante ? 0 : 1);
    if (!representante) fireEvent.click(screen.getByRole('checkbox', { name: 'Pago confirmado' }));
    fireEvent.change(screen.getByLabelText('Referencia'), { target: { value: 'TX-GRUPO-QA' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const [url, options] = window.fetch.mock.calls.find(([, params]) => params?.method === 'POST');
    expect(url).toContain('/api/campanias-cobro/pagos-agrupados');
    expect(JSON.parse(options.body.get('cargos'))).toEqual([{ cargo: 'cargo1', version: 0 }, { cargo: 'cargo2', version: 1 }]);
    expect(options.body.get('monto_pagado')).toBe('42.50');
    expect(options.body.get('estado')).toBe(representante ? 'en_revision' : 'confirmado');
    expect(options.body.get('id_mensualidad')).toBeNull();
  });
  test('la pantalla selecciona los cargos por defecto y muestra el resumen sin abrir un dialogo', async () => {
    const onClose = jest.fn(); montar({ pagina: true, representante: true, onClose });
    expect(await screen.findByRole('checkbox', { name: 'Seleccionar Ana QA - Viaje QA' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Luis QA - Torneo QA' })).toBeChecked();
    expect(screen.getByRole('heading', { name: 'Pagar varios atletas' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const resumen = within(screen.getByRole('complementary', { name: 'Resumen del pago adicional' }));
    expect(screen.getByText('2 de 2 seleccionados')).toBeInTheDocument();
    expect(resumen.getByText('Cobros adicionales (2)')).toBeInTheDocument();
    expect(resumen.getByRole('button', { name: 'Continuar con el pago' })).toBeEnabled();
    expect(resumen.getAllByText(/42,50/)).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Quitar todos' }));
    expect(screen.getByText('0 de 2 seleccionados')).toBeInTheDocument();
    expect(resumen.getByRole('button', { name: 'Continuar con el pago' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar todos' }));
    expect(screen.getByText('2 de 2 seleccionados')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(window.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  });
  test('la seleccion inicial respeta el limite de cien cargos y no incluye otra moneda', async () => {
    const muchos = Array.from({ length: 101 }, (_, indice) => ({ ...cargos[0], _id: `cargo-${indice}` }));
    window.fetch.mockResolvedValue(json({ representante: 'rep1', cargos: [...muchos, cargos[2]] }));
    render(<CampaniaPagoAgrupadoDialog alumnoId="ana" pagina representante onClose={jest.fn()} onSaved={jest.fn()} />);
    expect(await screen.findByText('100 de 101 seleccionados')).toBeInTheDocument();
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(100);
    expect(screen.getAllByRole('checkbox', { checked: false })).toHaveLength(1);
    expect(screen.queryByText('Euro QA')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continuar con el pago' })).toBeEnabled();
    expect(window.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  });
  test('la pantalla separa monedas y descarta la seleccion anterior al cambiar a euros', async () => {
    montar({ pagina: true, representante: true }); await seleccionar();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Moneda del pago agrupado' }));
    fireEvent.click(screen.getByRole('option', { name: 'EUR', exact: true }));
    expect(screen.getByText('Euro QA')).toBeInTheDocument();
    expect(screen.queryByText('Viaje QA')).not.toBeInTheDocument();
    expect(screen.getByText('0 de 1 seleccionados')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continuar con el pago' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar todos' }));
    expect(screen.getByText('1 de 1 seleccionados')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continuar con el pago' })).toBeEnabled();
    expect(window.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  });
  const grupoId = '22000000-0000-4000-8000-000000000001';
  const detalleGrupo = (puedeCorregir = true) => ({ cargos: cargos.slice(0, 2), puede_corregir: puedeCorregir,
    pagos: cargos.slice(0, 2).map((cargo) => ({ _id: `pago-${cargo._id}`, cargo: cargo._id, moneda: 'USD', monto_pagado: cargo.saldo_pendiente,
      estado: 'en_revision', metodo_pago: 'Zelle', fecha_pago: '2026-11-10', referencia: 'TX-GRUPO', agrupacion: { id: grupoId, monto_total: 42.5 } })) });
  test.each([
    ['en_revision', 'En revisión', true], ['confirmado', 'Confirmado', false], ['eliminado', 'Retirado', false]
  ])('el detalle presenta total, datos bancarios y reparto con estado %s sin realizar escrituras', async (estado, etiqueta, corregible) => {
    const datos = detalleGrupo(corregible);
    datos.pagos = datos.pagos.map((pago, indice) => ({ ...pago, estado, metodo_pago: 'Pago movil', referencia: '272829',
      monto_pagado_bs: indice ? 1250 : 3000, agrupacion: { ...pago.agrupacion, monto_total_bs: 4250 } }));
    window.fetch.mockResolvedValue(json(datos));
    const onClose = jest.fn();
    render(<CampaniaPagoAgrupadoDialog grupoId={grupoId} onClose={onClose} onSaved={jest.fn()} />);
    const detalle = within(await screen.findByRole('dialog', { name: 'Pago agrupado' }));
    expect(await detalle.findByText(etiqueta)).toBeInTheDocument();
    expect(detalle.getByRole('heading', { name: 'Pago agrupado', exact: true })).toBeInTheDocument();
    expect(detalle.getByText('Total de la transferencia')).toBeInTheDocument();
    expect(detalle.getByText(/USD\s*42,50/)).toBeInTheDocument();
    expect(detalle.getByText(/Importe en bolívares:/)).toHaveTextContent('4.250,00');
    expect(detalle.getByText('Método de pago')).toBeInTheDocument();
    expect(detalle.getByText('Pago movil')).toBeInTheDocument();
    expect(detalle.getByText('Referencia')).toBeInTheDocument();
    expect(detalle.getByText('272829')).toBeInTheDocument();
    expect(detalle.getByText('Fecha del pago')).toBeInTheDocument();
    expect(detalle.getByText('10/11/2026')).toBeInTheDocument();
    expect(detalle.getByRole('heading', { name: 'Reparto por atleta' })).toBeInTheDocument();
    expect(detalle.getByText('2 atletas · 2 cargos')).toBeInTheDocument();
    expect(detalle.queryAllByRole('button', { name: 'Corregir transferencia' })).toHaveLength(corregible ? 1 : 0);
    expect(detalle.queryAllByRole('button', { name: 'Retirar transferencia' })).toHaveLength(corregible ? 1 : 0);
    expect(detalle.queryByRole('button', { name: 'Cerrar', exact: true })).not.toBeInTheDocument();
    fireEvent.click(detalle.getByRole('button', { name: 'Cerrar pago agrupado', exact: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(window.fetch.mock.calls.some(([, options]) => ['POST', 'PATCH', 'DELETE'].includes(options?.method))).toBe(false);
  });
  test('retirar exige confirmacion y envia versiones de todos los cargos', async () => {
    const onSaved = jest.fn();
    window.fetch.mockImplementation(async (url, options = {}) => json(options.method === 'DELETE' ? { repetida: false } : detalleGrupo()));
    render(<CampaniaPagoAgrupadoDialog grupoId={grupoId} representante onClose={jest.fn()} onSaved={onSaved} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Retirar transferencia' }));
    expect(window.fetch.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false);
    fireEvent.click(within(screen.getByRole('alertdialog', { name: 'Retirar transferencia agrupada' })).getByRole('button', { name: 'Retirar', exact: true }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ mensaje: 'Transferencia retirada' })));
    const [, options] = window.fetch.mock.calls.find(([, params]) => params?.method === 'DELETE');
    expect(JSON.parse(options.body)).toEqual({ cargos: [{ cargo: 'cargo1', version: 0 }, { cargo: 'cargo2', version: 1 }] });
  });
  test('corregir conserva el reparto completo y nunca permite cambiar a confirmado', async () => {
    const onSaved = jest.fn();
    window.fetch.mockImplementation(async (url, options = {}) => url.includes('/configuracion/pagos')
      ? json({ pagos: { adicionales: [{ tipo: 'zelle', titular: 'QA', correo: 'qa@example.com' }] } })
      : json(options.method === 'PATCH' ? { repetida: false } : detalleGrupo()));
    render(<CampaniaPagoAgrupadoDialog grupoId={grupoId} onClose={jest.fn()} onSaved={onSaved} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Corregir transferencia' }));
    fireEvent.click(await screen.findByText('Zelle', { exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Ya pague' }));
    await waitFor(() => expect(screen.getByLabelText('Monto pagado (USD)')).toHaveValue('42.50'));
    expect(screen.getByLabelText('Referencia')).toHaveValue('TX-GRUPO');
    expect(screen.getByLabelText(/Cu.ndo hiciste el pago/)).toHaveValue('2026-11-10');
    expect(screen.queryByRole('checkbox', { name: 'Pago confirmado' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Referencia'), { target: { value: 'TX-CORREGIDO' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const [, options] = window.fetch.mock.calls.find(([, params]) => params?.method === 'PATCH');
    expect(options.body.get('estado')).toBe('en_revision');
    expect(options.body.get('monto_pagado')).toBe('42.50');
    expect(JSON.parse(options.body.get('cargos'))).toHaveLength(2);
  });
  test('oculta correccion y retiro cuando la transferencia ya no es corregible', async () => {
    window.fetch.mockResolvedValue(json(detalleGrupo(false)));
    render(<CampaniaPagoAgrupadoDialog grupoId={grupoId} onClose={jest.fn()} onSaved={jest.fn()} />);
    await screen.findByText('Viaje QA');
    expect(screen.queryByRole('button', { name: 'Corregir transferencia' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retirar transferencia' })).not.toBeInTheDocument();
  });
  test('portal permite iniciar un pago familiar aunque el atleta actual no tenga cargos', async () => {
    window.fetch.mockImplementation(async (url) => json(url.includes('/mis-cargos') ? { cargos: [] } : { representante: 'rep1', cargos }));
    render(<MemoryRouter initialEntries={['/campanias-alumno/ana']}><Routes>
      <Route path="/campanias-alumno/:alumnoId" element={<CampaniasAlumno />} /></Routes></MemoryRouter>);
    await screen.findByText('No tienes cobros adicionales registrados.');
    fireEvent.click(screen.getByRole('button', { name: 'Pago agrupado', exact: true }));
    expect(await screen.findByRole('checkbox', { name: 'Seleccionar Luis QA - Torneo QA' })).toBeInTheDocument();
    expect(window.fetch.mock.calls.some(([url]) => url.includes('/cargos-agrupables?alumnoId=ana'))).toBe(true);
  });
});

describe('conciliacion de cobros adicionales', () => {
  const revision = 'a'.repeat(64);
  const coincidencia = (id, campaniaNombre, alumno = 'Ana QA', moneda = 'USD') => ({
    tipo: 'match_total', prueba: `prueba-${id}`, motivo: [], match_por: 'referencia', excel: { referencia: '123456', monto_bs: 1000, fecha: '2026-11-10' },
    sistema: { pago_id: id, registro_tipo: 'campanias', revision_pago: revision, campania_id: `camp-${id}`,
      alumno, contexto: `Campaña: ${campaniaNombre}`, referencia: '123456', monto_bs: 1000,
      monto_esperado_bs: 1000, monto_esperado_usd: 10, moneda, fecha: '2026-11-10' }
  });
  const preview = (tipo = 'campanias', parcial = false) => {
    const filas = [coincidencia('pago1', 'Viaje QA'), coincidencia('pago2', 'Torneo QA', 'Luis QA', 'EUR')];
    return { tipo_conciliacion: tipo, summary: { total_excel: 2, total_sistema_en_revision: 2,
      match_total: parcial ? 1 : 2, match_parcial: parcial ? 1 : 0, sin_coincidencia_excel: 0, sin_coincidencia_sistema: 0 },
    match_total: parcial ? [filas[0]] : filas, match_parcial: parcial ? [{ ...filas[1], tipo: 'match_parcial' }] : [],
    sin_coincidencia_excel: [], sin_coincidencia_sistema: [], movimientos_bloqueados: [], pago_ids_confirmables: parcial ? ['pago1'] : ['pago1', 'pago2'] };
  };
  const json = (data, ok = true) => ({ ok, json: async () => data });
  const montar = (respuesta = preview(), rol = 'admin', permisos = []) => {
    localStorage.setItem('rolActivo', rol);
    localStorage.setItem('usuario', JSON.stringify({ permisos }));
    let confirmado = false;
    window.fetch.mockImplementation(async (url) => {
      if (url.includes('/configuracion/pagos')) return json({ pagos: { pago_movil: { codigo_banco: '0102' } } });
      if (url.includes('/confirmar-match-total')) { confirmado = true; return json({ registros_actualizados: 2 }); }
      return json(confirmado ? { ...respuesta, match_total: [], match_parcial: [], pago_ids_confirmables: [] } : respuesta);
    });
    render(<ConciliacionBancaria />);
  };
  const seleccionar = (nombre) => {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Tipo de conciliacion' }));
    fireEvent.click(screen.getByRole('option', { name: nombre, exact: true }));
  };
  const procesar = async () => {
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Banco', exact: true })).toHaveTextContent('0102'));
    fireEvent.change(screen.getByLabelText('Archivo de conciliacion'), { target: { files: [new File(['Referencia;Monto;Fecha'], 'banco.txt', { type: 'text/plain' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Procesar conciliacion' }));
    await screen.findByText('Campaña: Viaje QA');
  };

  test('consulta todas las campanas y Confirmar Todo envia coincidencias con sus revisiones', async () => {
    montar(); seleccionar('Cobros adicionales'); await procesar();
    expect(screen.getByText('Campaña: Torneo QA')).toBeInTheDocument();
    expect(screen.getByText(/EUR/)).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /campaña/i })).not.toBeInTheDocument();
    const [url] = window.fetch.mock.calls.find(([ruta]) => ruta.includes('/previsualizar'));
    expect(url).toContain('tipo_conciliacion=campanias');
    expect(url).not.toContain('campania_id=');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Todo' }));
    await waitFor(() => expect(window.fetch.mock.calls.filter(([ruta]) => ruta.includes('/previsualizar'))).toHaveLength(2));
    const [, options] = window.fetch.mock.calls.find(([ruta]) => ruta.includes('/confirmar-match-total'));
    expect(JSON.parse(options.body)).toEqual({ tipo_conciliacion: 'campanias', pago_ids: ['pago1', 'pago2'],
      pruebas: [{ pago_id: 'pago1', prueba: 'prueba-pago1' }, { pago_id: 'pago2', prueba: 'prueba-pago2' }],
      revisiones: [{ pago_id: 'pago1', revision }, { pago_id: 'pago2', revision }] });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirmar Todo' })).toBeDisabled());
  });
  test.each([false, true])('conciliacion personalizada consulta y confirma solo con gestion=%s', async (gestionar) => {
    const permisos = ['conciliacion.manage', 'cobros_adicionales.view',
      ...(gestionar ? ['cobros_adicionales.manage'] : [])];
    montar(preview(), 'admin_dos', permisos); seleccionar('Cobros adicionales'); await procesar();
    const confirmar = screen.getByRole('button', { name: 'Confirmar Todo' });
    if (gestionar) {
      expect(confirmar).toBeEnabled();
      fireEvent.click(confirmar);
      await waitFor(() => expect(window.fetch.mock.calls.some(([url]) => url.includes('/confirmar-match-total'))).toBe(true));
    } else {
      expect(confirmar).toBeDisabled();
      fireEvent.click(confirmar);
      expect(window.fetch.mock.calls.some(([url]) => url.includes('/confirmar-match-total'))).toBe(false);
    }
  });

  test('muestra pagos del sistema sin coincidencia y oculta movimientos solo del banco', async () => {
    const data = preview('mensualidades', true);
    data.summary = { ...data.summary, total_excel: 3, total_sistema_en_revision: 3,
      sin_coincidencia_excel: 1, sin_coincidencia_sistema: 1 };
    data.sin_coincidencia_sistema = [{ sistema: { pago_id: 'p3', alumno: 'Sofia QA',
      referencia: '654321', monto_bs: 500, fecha: '2026-11-10' } }];
    data.sin_coincidencia_excel = [{ excel: { referencia: '987654321', monto_bs: 700, fecha: '2026-11-10' } }];
    montar(data);
    await procesar();
    expect(screen.getByText('Sofia QA')).toBeInTheDocument();
    expect(screen.getByText('654321')).toBeInTheDocument();
    expect(screen.queryByText('987654321')).not.toBeInTheDocument();
    expect(screen.getByText('SIN MATCH: 1')).toBeInTheDocument();
    expect(screen.getByText('PARCIAL: 1')).toBeInTheDocument();
    expect(screen.getByText('TOTAL: 1')).toBeInTheDocument();
    expect(screen.getByText(/siguen incluidos en el total del archivo/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar Todo' })).toBeEnabled();
  });

  test('si solo hay movimientos bancarios no reportados no muestra filas ni los cuenta como sin match', async () => {
    const data = preview('mensualidades');
    data.summary = { total_excel: 1, total_sistema_en_revision: 0, match_total: 0, match_parcial: 0,
      sin_coincidencia_excel: 1, sin_coincidencia_sistema: 0 };
    data.match_total = [];
    data.pago_ids_confirmables = [];
    data.sin_coincidencia_excel = [{ excel: { referencia: '987654321', monto_bs: 700, fecha: '2026-11-10' } }];
    montar(data);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Banco', exact: true })).toHaveTextContent('0102'));
    fireEvent.change(screen.getByLabelText('Archivo de conciliacion'), { target: { files: [new File(['Referencia;Monto;Fecha'], 'banco.txt', { type: 'text/plain' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Procesar conciliacion' }));
    expect(await screen.findByText('No hay filas para mostrar.')).toBeInTheDocument();
    expect(screen.getByText('SIN MATCH: 0')).toBeInTheDocument();
    expect(screen.queryByText('987654321')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar Todo' })).toBeDisabled();
  });

  test('el bloqueo de mensualidad ofrece acceso a la cuota exacta', async () => {
    montar(preview('mensualidades'));
    window.fetch.mockImplementation(async (url) => {
      if (url.includes('/configuracion/pagos')) return json({ pagos: { pago_movil: { codigo_banco: '0102' } } });
      if (url.includes('/confirmar-match-total')) return json({
        error: 'Pagos pendientes', codigo: 'MENSUALIDAD_PAGOS_PENDIENTES',
        detalle: { mensualidad_id: 'mensualidad-123', alumno: 'Ana QA', mes: 12, anio: 2026,
          pagos_pendientes: [{ pago_id: 'p2', referencia: '023989', monto_bs: 9166.48, fecha: '2026-12-02' }] }
      }, false);
      return json(preview('mensualidades'));
    });
    await procesar();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Todo' }));
    const enlace = await screen.findByRole('link', { name: 'Ver mensualidad' });
    expect(enlace).toHaveAttribute('href', '/mensualidades?id_mensualidad=mensualidad-123');
    expect(enlace).not.toHaveAttribute('target', '_blank');
    expect(screen.getByText('Esta mensualidad tiene varios pagos registrados y aún falta conciliar uno o más de ellos.')).toBeInTheDocument();
  });

  test('una coincidencia permite abrir su mensualidad en la misma pestaña', async () => {
    const data = preview('mensualidades');
    data.match_total[0].sistema.mensualidad_id = 'mensualidad-123';
    montar(data);
    await procesar();
    const enlaces = screen.getAllByRole('link', { name: 'Ver mensualidad' });
    expect(enlaces.length).toBeGreaterThan(0);
    enlaces.forEach((enlace) => {
      expect(enlace).toHaveAttribute('href', '/mensualidades?id_mensualidad=mensualidad-123');
      expect(enlace).not.toHaveAttribute('target', '_blank');
    });
  });

  test('parciales exigen seleccion y confirmacion explicitas sin incluir otras filas', async () => {
    montar(preview('campanias', true)); seleccionar('Cobros adicionales'); await procesar();
    expect(window.fetch.mock.calls.some(([url]) => url.includes('/confirmar-match-total'))).toBe(false);
    fireEvent.click(within(screen.getByRole('row', { name: /Luis QA/ })).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar parciales (1)' }));
    const dialog = screen.getByRole('dialog', { name: 'Confirmar matches parciales' });
    expect(window.fetch.mock.calls.some(([url]) => url.includes('/confirmar-match-total'))).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar', exact: true }));
    await waitFor(() => expect(window.fetch.mock.calls.some(([url]) => url.includes('/confirmar-match-total'))).toBe(true));
    const [, options] = window.fetch.mock.calls.find(([url]) => url.includes('/confirmar-match-total'));
    expect(JSON.parse(options.body)).toEqual({ tipo_conciliacion: 'campanias', pago_ids: ['pago2'],
      pruebas: [{ pago_id: 'pago2', prueba: 'prueba-pago2' }], revisiones: [{ pago_id: 'pago2', revision }] });
  });

  test.each(['finanzas', 'asistente', 'usuario'])('oculta el nuevo tipo al rol %s', (rol) => {
    localStorage.setItem('rolActivo', rol);
    window.fetch.mockResolvedValue(json({ pagos: {} }));
    render(<ConciliacionBancaria />);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Tipo de conciliacion' }));
    expect(screen.queryByRole('option', { name: 'Cobros adicionales' })).not.toBeInTheDocument();
  });

  test('rechaza una previsualizacion sin revisiones y no habilita confirmar', async () => {
    const data = preview();
    delete data.match_total[0].sistema.revision_pago;
    montar(data); seleccionar('Cobros adicionales');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Banco', exact: true })).toHaveTextContent('0102'));
    fireEvent.change(screen.getByLabelText('Archivo de conciliacion'), { target: { files: [new File(['QA'], 'banco.txt', { type: 'text/plain' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Procesar conciliacion' }));
    expect(await screen.findByText(/No se pudo verificar la conciliacion de cobros adicionales/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar Todo' })).toBeDisabled();
  });

  test('impide cambiar tipo banco y archivo durante el procesamiento', async () => {
    let resolver;
    montar();
    window.fetch.mockImplementation(async (url) => url.includes('/previsualizar') ? new Promise((resolve) => { resolver = resolve; }) : json({ pagos: { pago_movil: { codigo_banco: '0102' } } }));
    seleccionar('Cobros adicionales');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Banco', exact: true })).toHaveTextContent('0102'));
    fireEvent.change(screen.getByLabelText('Archivo de conciliacion'), { target: { files: [new File(['QA'], 'banco.txt', { type: 'text/plain' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Procesar conciliacion' }));
    expect(screen.getByRole('combobox', { name: 'Tipo de conciliacion' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('combobox', { name: 'Banco', exact: true })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByLabelText('Archivo de conciliacion')).toBeDisabled();
    await act(async () => resolver(json(preview())));
    expect(await screen.findByText('Campaña: Viaje QA')).toBeInTheDocument();
  });

  test.each([['Mensualidades', 'mensualidades'], ['Uniformes', 'uniformes']])('conserva confirmacion existente de %s', async (nombre, tipo) => {
    montar(preview(tipo)); seleccionar(nombre); await procesar();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Todo' }));
    await waitFor(() => expect(window.fetch.mock.calls.some(([url]) => url.includes('/confirmar-match-total'))).toBe(true));
    const [, options] = window.fetch.mock.calls.find(([url]) => url.includes('/confirmar-match-total'));
    expect(JSON.parse(options.body)).toEqual({ tipo_conciliacion: tipo, pago_ids: ['pago1', 'pago2'],
      pruebas: [{ pago_id: 'pago1', prueba: 'prueba-pago1' }, { pago_id: 'pago2', prueba: 'prueba-pago2' }] });
  });
  test('muestra el movimiento bloqueado sin ofrecer su confirmacion', async () => {
    const data = preview();
    data.movimientos_bloqueados = [{ ...data.match_total[0], motivo: 'Este movimiento bancario ya fue conciliado.' }];
    data.match_total = [];
    data.pago_ids_confirmables = [];
    data.summary.movimientos_bloqueados = 1;
    montar(data); seleccionar('Cobros adicionales'); await procesar();
    expect(screen.getByText('Este movimiento bancario ya fue conciliado.')).toBeInTheDocument();
    expect(screen.getByText('Bloqueado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar Todo' })).toBeDisabled();
  });

  test('muestra ambos pagos bloqueados y los detalles de su conflicto', async () => {
    const data = preview();
    const [ana, luis] = data.match_total;
    data.movimientos_bloqueados = [
      { ...ana, motivo: 'Varios pagos reportados pueden corresponder al mismo movimiento.',
        conflicto_con: [{ pago_id: 'pago2', alumno: 'Luis QA', contexto: 'Campaña: Torneo QA',
          referencia: '123456', monto_bs: 1000, fecha: '2026-11-10' }] },
      { ...luis, motivo: 'Varios pagos reportados pueden corresponder al mismo movimiento.',
        conflicto_con: [{ pago_id: 'pago1', alumno: 'Ana QA', contexto: 'Campaña: Viaje QA',
          referencia: '123456', monto_bs: 1000, fecha: '2026-11-10' }] }
    ];
    data.match_total = [];
    data.pago_ids_confirmables = [];
    data.summary.movimientos_bloqueados = 2;
    montar(data); seleccionar('Cobros adicionales'); await procesar();
    const filas = screen.getAllByRole('row').filter((fila) => within(fila).queryByText('Bloqueado'));
    expect(filas).toHaveLength(2);
    expect(within(filas[0]).queryByText(/En conflicto con/)).not.toBeInTheDocument();
    fireEvent.click(within(filas[0]).getByRole('button', { name: 'Ver conflicto de Ana QA' }));
    let dialog = screen.getByRole('dialog', { name: 'Detalle del conflicto' });
    expect(within(dialog).getByText('Ana QA')).toBeInTheDocument();
    expect(within(dialog).getByText('Luis QA')).toBeInTheDocument();
    expect(within(dialog).getByText('Campaña: Torneo QA')).toBeInTheDocument();
    expect(within(dialog).getAllByText('Ref. 123456')).toHaveLength(2);
    expect(within(dialog).getAllByText('Bs 1000.00')).toHaveLength(2);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(within(filas[1]).getByRole('button', { name: 'Ver conflicto de Luis QA' })).toBeVisible());
    fireEvent.click(within(filas[1]).getByRole('button', { name: 'Ver conflicto de Luis QA' }));
    dialog = screen.getByRole('dialog', { name: 'Detalle del conflicto' });
    expect(within(dialog).getByText('Campaña: Viaje QA')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirmar Todo' })).toBeDisabled());
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  test('muestra los involucrados en la tarjeta movil', async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = jest.fn((query) => ({ matches: query.includes('max-width'), media: query, onchange: null,
      addListener: jest.fn(), removeListener: jest.fn(), addEventListener: jest.fn(),
      removeEventListener: jest.fn(), dispatchEvent: jest.fn() }));
    try {
      const data = preview();
      data.movimientos_bloqueados = [{ ...data.match_total[0], motivo: 'Varios pagos reportados',
        conflicto_con: [{ alumno: 'Luis QA', contexto: 'Campaña: Torneo QA', referencia: '123456' }] }];
      data.match_total = [];
      data.pago_ids_confirmables = [];
      data.summary.movimientos_bloqueados = 1;
      montar(data); seleccionar('Cobros adicionales'); await procesar();
      fireEvent.click(screen.getByRole('button', { name: 'Ver conflicto de Ana QA' }));
      const dialog = screen.getByRole('dialog', { name: 'Detalle del conflicto' });
      expect(within(dialog).getByText('Luis QA')).toBeInTheDocument();
      expect(within(dialog).getByText('Campaña: Torneo QA')).toBeInTheDocument();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar' }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Confirmar Todo' })).toBeDisabled());
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  test('el detalle muestra multiples involucrados y respeta los pagos con acceso restringido', async () => {
    const data = preview();
    data.movimientos_bloqueados = [{ ...data.match_total[0], motivo: 'Varios pagos reportados',
      conflicto_con: [
        { pago_id: 'pago2', alumno: 'Luis QA', referencia: '123456' },
        { pago_id: 'pago3', alumno: 'Eva QA', contexto: 'Uniformes: Franela' },
        { restringido: true, alumno: 'Pago de otro concepto (sin acceso a sus detalles)' }
      ] }];
    data.match_total = [];
    data.pago_ids_confirmables = [];
    data.summary.movimientos_bloqueados = 1;
    montar(data); seleccionar('Cobros adicionales'); await procesar();
    fireEvent.click(screen.getByRole('button', { name: 'Ver conflicto de Ana QA' }));
    const dialog = screen.getByRole('dialog', { name: 'Detalle del conflicto' });
    expect(within(dialog).getByText('Luis QA')).toBeInTheDocument();
    expect(within(dialog).getByText('Eva QA')).toBeInTheDocument();
    expect(within(dialog).getByText('Uniformes: Franela')).toBeInTheDocument();
    expect(within(dialog).getByText('Pago de otro concepto (sin acceso a sus detalles)')).toBeInTheDocument();
  });
});

describe('ajustes de cargos en interfaz', () => {
  const fila = { _id: 'cargo1', alumno: 'ana', nombres: 'Ana', apellidos: 'QA', modalidad: 'general', monto: 30,
    saldo_pendiente: 30, estado: 'pendiente', sede: { _id: 'norte', nombre: 'Norte' }, nota_interna: '',
    incidencias: [], version: 0, retirado: false, puede_ajustar: true, pago_en_revision: false };
  const totales = { participantes: 1, generales: 1, personalizados: 0, no_aplica: 0,
    pendientes: 0, con_observaciones: 0, subtotal_calculado: 30, total_esperado: 30 };
  const actual = { ...campania(1), _id: 'camp1', estado: 'abierta', participantes: ['ana'], publicacion: totales, __v: 2 };
  const json = (data, ok = true) => ({ ok, json: async () => data });
  const respuesta = (body, cambios = {}) => ({ cargo: { _id: fila._id, campania: actual._id, alumno: body.alumno,
    moneda: 'USD', monto: body.modalidad === 'personalizado' ? body.monto : body.modalidad === 'no_aplica' ? 0 : 30,
    saldo_pendiente: body.modalidad === 'personalizado' ? body.monto : body.modalidad === 'no_aplica' ? 0 : 30,
    modalidad: body.modalidad, estado: body.modalidad === 'no_aplica' ? 'no_aplica' : 'pendiente',
    retirado: body.accion === 'retirar', __v: body.accion === 'agregar' ? 0 : 1, ...cambios } });
  const elegirCondicion = (etiqueta) => {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Condición del cargo' }));
    fireEvent.click(screen.getByRole('option', { name: etiqueta, exact: true }));
  };
  const editar = async () => {
    elegirCondicion('Personalizado');
    fireEvent.change(screen.getByRole('textbox', { name: 'Monto personalizado (USD)' }), { target: { value: '12,50' } });
  };

  test('cambia pendiente a personalizado y refresca totales sin modificar la publicacion original', async () => {
    let guardado = false;
    const nuevos = { ...totales, generales: 0, personalizados: 1, subtotal_calculado: 12.5, total_esperado: 12.5 };
    window.fetch.mockImplementation(async (url, options = {}) => {
      if (options.method === 'POST') { guardado = true; return json(respuesta(JSON.parse(options.body))); }
      return json({ campania: { ...actual, ...(guardado ? { __v: 3, totales_cargos: nuevos } : {}) },
        filas: [{ ...fila, ...(guardado ? { modalidad: 'personalizado', monto: 12.5, saldo_pendiente: 12.5, version: 1 } : {}) }],
        totales: guardado ? nuevos : totales });
    });
    render(<CampaniaResumenDialog campania={actual} onClose={jest.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar cargo de Ana QA' }));
    await editar();
    fireEvent.change(screen.getByRole('textbox', { name: 'Nota interna' }), { target: { value: ' Acuerdo QA ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar ajuste' }));
    expect(await screen.findByText('Cargo actualizado')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('group', { name: 'Total a recaudar' })).toHaveTextContent('12,50'));
    const posts = window.fetch.mock.calls.filter(([, options]) => options?.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0][1].body)).toMatchObject({ accion: 'editar', alumno: 'ana', modalidad: 'personalizado',
      monto: 12.5, nota_interna: 'Acuerdo QA', version: 2, version_cargo: 0 });
  });

  test.each(['en_revision', 'confirmado', 'cerrada'])('bloquea ajustes con %s', async (estado) => {
    const cerrada = estado === 'cerrada';
    const publicada = { ...actual, estado: cerrada ? 'cerrada' : 'abierta' };
    window.fetch.mockResolvedValue(json({ campania: publicada, totales,
      filas: [{ ...fila, puede_ajustar: false, pago_en_revision: estado === 'en_revision',
        ...(estado === 'confirmado' ? { saldo_pendiente: 0, estado: 'pagado' } : {}) }] }));
    render(<CampaniaResumenDialog campania={publicada} onClose={jest.fn()} />);
    await screen.findByRole('table');
    expect(screen.queryAllByRole('button', { name: 'Editar cargo de Ana QA' }).every((boton) => boton.disabled)).toBe(true);
    expect(screen.queryAllByRole('button', { name: 'Retirar a Ana QA' }).every((boton) => boton.disabled)).toBe(true);
    expect(window.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  });

  test('el resumen acepta cierre automatico aunque se abrio con estado abierta', async () => {
    window.fetch.mockResolvedValue(json({ campania: { ...actual, estado: 'cerrada', __v: 4 }, totales,
      filas: [{ ...fila, puede_ajustar: false, saldo_pendiente: 0, estado: 'pagado' }] }));
    render(<CampaniaResumenDialog campania={actual} onClose={jest.fn()} />);
    await screen.findByRole('table');
    expect(screen.getByText('Cerrada')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pagar cargo de Ana QA' })).not.toBeInTheDocument();
    expect(screen.queryByText(/No se pudo verificar el resumen/)).not.toBeInTheDocument();
  });

  test('retirar exige confirmacion y cancelar no envia cambios', async () => {
    const onClose = jest.fn();
    const onSaved = jest.fn();
    window.fetch.mockImplementation(async (url, options) => json(respuesta(JSON.parse(options.body))));
    const view = render(<CampaniaCargoAjusteDialog campania={actual} fila={fila} accion="retirar" onClose={onClose} onSaved={onSaved} />);
    expect(screen.getByText('Se anulará el cargo del alumno sin borrar su historial.')).toBeInTheDocument();
    expect(window.fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(window.fetch).not.toHaveBeenCalled();
    view.rerender(<CampaniaCargoAjusteDialog campania={actual} fila={fila} accion="retirar" onClose={onClose} onSaved={onSaved} />);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar retiro' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(JSON.parse(window.fetch.mock.calls[0][1].body)).toMatchObject({ accion: 'retirar', modalidad: 'no_aplica' });
  });

  test('agrega un alumno elegible con importe general sin enviar montos inventados', async () => {
    const onSaved = jest.fn();
    window.fetch.mockImplementation(async (url, options = {}) => options.method === 'POST'
      ? json(respuesta(JSON.parse(options.body))) : json({ atletas: [{ _id: 'nuevo', nombres: 'Luis', apellidos: 'QA', sede: fila.sede }] }));
    render(<CampaniaCargoAjusteDialog campania={actual} accion="agregar" onClose={jest.fn()} onSaved={onSaved} />);
    const selector = screen.getByRole('combobox', { name: 'Alumno' });
    await waitFor(() => expect(selector).toBeEnabled());
    fireEvent.mouseDown(selector);
    fireEvent.click(await screen.findByRole('option', { name: 'Luis QA · Norte' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar ajuste' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const body = JSON.parse(window.fetch.mock.calls.find(([, options]) => options?.method === 'POST')[1].body);
    expect(body).toMatchObject({ alumno: 'nuevo', accion: 'agregar', modalidad: 'general', version: 2 });
    expect(body.monto).toBeUndefined();
  });

  test('reintenta con la misma solicitud y conserva datos ante error', async () => {
    const onSaved = jest.fn();
    let intentos = 0;
    window.fetch.mockImplementation(async (url, options) => {
      intentos += 1;
      return intentos === 1 ? json({ error: 'Conflicto QA' }, false) : json(respuesta(JSON.parse(options.body)));
    });
    render(<CampaniaCargoAjusteDialog campania={actual} fila={fila} accion="editar" onClose={jest.fn()} onSaved={onSaved} />);
    await editar();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar ajuste' }));
    expect(await screen.findByText('Conflicto QA')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Monto personalizado (USD)' })).toHaveValue('12,50');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar ajuste' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(window.fetch.mock.calls[0][1].body).toBe(window.fetch.mock.calls[1][1].body);
  });

  test('bloquea doble envio y cierre mientras guarda, y rechaza respuesta incoherente', async () => {
    let resolver;
    const onClose = jest.fn();
    const onSaved = jest.fn();
    window.fetch.mockImplementation(() => new Promise((resolve) => { resolver = resolve; }));
    render(<CampaniaCargoAjusteDialog campania={actual} fila={fila} accion="editar" onClose={onClose} onSaved={onSaved} />);
    await editar();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar ajuste' }));
    expect(screen.getByRole('button', { name: 'Guardar ajuste' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar ajuste' }));
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => resolver(json(respuesta({ alumno: 'otro', modalidad: 'personalizado', monto: 12.5 }))));
    expect(await screen.findByText(/No se pudo verificar el ajuste/)).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
    expect(window.fetch).toHaveBeenCalledTimes(1);
  });

  test('valida importes y descartar conserva cambios hasta confirmacion', async () => {
    const onClose = jest.fn();
    render(<CampaniaCargoAjusteDialog campania={actual} fila={fila} accion="editar" onClose={onClose} onSaved={jest.fn()} />);
    await editar();
    for (const value of ['0', '-1', '1.001', '1000000000']) {
      fireEvent.change(screen.getByRole('textbox', { name: 'Monto personalizado (USD)' }), { target: { value } });
      expect(screen.getByRole('button', { name: 'Guardar ajuste' })).toBeDisabled();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar cambios' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(window.fetch).not.toHaveBeenCalled();
  });
});

describe('aviso de cobros adicionales en el panel', () => {
  const cargo = { alumno: 'ana', estado: 'pendiente', saldo_pendiente: 30, disponible: 30,
    pago_en_revision: false, campania: { estado: 'abierta' } };
  const abrir = async (cargos, ok = true) => {
    localStorage.setItem('aviso-expediente-leido::ana', 'true');
    window.fetch.mockImplementation(async (url) => {
      if (url.endsWith('/alumnos/ana')) return { ok: true, json: async () => ({ _id: 'ana', nombres: 'Ana' }) };
      return { ok: url.includes('/mis-cargos') ? ok : true,
        json: async () => url.includes('/mis-cargos') ? { cargos } : [] };
    });
    render(<MemoryRouter initialEntries={[{ pathname: '/panel-opciones-usuario/ana',
      state: { alumno: { _id: 'ana', nombres: 'Ana' } } }]}><Routes>
      <Route path="/panel-opciones-usuario/:alumnoId" element={<PanelOpcionesUsuario />} /></Routes></MemoryRouter>);
    return screen.findByRole('button', { name: /Cobros adicionales/ });
  };
  test('avisa de cargos pendientes y abonos con saldo propio', async () => {
    const tarjeta = within(await abrir([cargo, { ...cargo, estado: 'abono', saldo_pendiente: 10, disponible: 10 }]));
    expect(await tarjeta.findByText('Pago pendiente')).toBeInTheDocument();
    expect(tarjeta.getByText('Tienes 2 cobros adicionales con saldo pendiente')).toBeInTheDocument();
    expect(window.fetch).toHaveBeenCalledWith(expect.stringContaining('/mis-cargos?alumnoId=ana'),
      expect.objectContaining({ headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }, cache: 'no-store' }));
  });
  test('distingue un pago en revision que cubre todo el saldo', async () => {
    const tarjeta = within(await abrir([{ ...cargo, disponible: 0, pago_en_revision: true }]));
    expect(await tarjeta.findByText('Pago en revision')).toBeInTheDocument();
    expect(tarjeta.queryByText('Pago pendiente')).not.toBeInTheDocument();
  });
  test('no cuenta cargos pagados, no aplicables o cancelados', async () => {
    const tarjeta = within(await abrir([{ ...cargo, estado: 'pagado', saldo_pendiente: 0, disponible: 0 },
      { ...cargo, estado: 'no_aplica' }, { ...cargo, campania: { estado: 'cancelada' } }]));
    expect(await tarjeta.findByText('Sin pendientes')).toBeInTheDocument();
  });
  test('sin cargos muestra que no hay pendientes', async () => {
    const tarjeta = within(await abrir([]));
    expect(await tarjeta.findByText('No tienes cobros adicionales por pagar')).toBeInTheDocument();
  });
  test.each([false, true])('no anuncia sin pendientes ante un error o datos ajenos: %s', async (ok) => {
    const tarjeta = within(await abrir([{ ...cargo, alumno: 'otro' }], ok));
    expect(await tarjeta.findByText('Sin datos')).toBeInTheDocument();
    expect(tarjeta.queryByText('Sin pendientes')).not.toBeInTheDocument();
  });
});

describe('listado representante de campanas', () => {
  const filas = [{ _id: 'cargo1', alumno: 'ana', nombres: 'Ana', apellidos: 'QA', monto: 30, saldo_pendiente: 30,
    moneda: 'USD', estado: 'pendiente', modalidad: 'general', permitir_abonos: true, pago_en_revision: true, disponible: 0,
    campania: { _id: 'camp1', nombre: 'Viaje QA', moneda: 'USD', estado: 'abierta' } },
  { _id: 'cargo2', alumno: 'ana', nombres: 'Ana', monto: 20, saldo_pendiente: 0, moneda: 'USD', estado: 'pagado',
    permitir_abonos: false, pago_en_revision: false, disponible: 0, campania: { _id: 'camp2', nombre: 'Torneo QA', moneda: 'USD', estado: 'cerrada' } }];
  const abrir = () => render(<MemoryRouter initialEntries={['/campanias-alumno/ana']}><Routes>
    <Route path="/campanias-alumno/:alumnoId" element={<CampaniasAlumno />} /></Routes></MemoryRouter>);
  test.each([[true, 'Permite abonos'], [false, 'Pago completo']])('identifica la modalidad de pago: %s', async (permitir_abonos, etiqueta) => {
    window.fetch.mockResolvedValue({ ok: true, json: async () => ({ cargos: [{ ...filas[0], permitir_abonos }] }) });
    abrir();
    expect(await screen.findByText(`Modalidad de pago: ${etiqueta}`)).toBeInTheDocument();
  });
  test.each([
    ['2026-11-15', '2026-11-16T03:59:59Z', null],
    ['2026-11-15', '2026-11-16T04:00:00Z', '1 día de atraso'],
    ['2026-11-01', '2026-11-16T16:00:00Z', '15 días de atraso'],
    ['2024-02-28', '2024-03-01T16:00:00Z', '2 días de atraso'],
    ['2025-12-31', '2026-01-01T16:00:00Z', '1 día de atraso']
  ])('atraso informativo desde %s a %s respeta calendario de Caracas', async (vencimiento, ahora, esperado) => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse(ahora));
    window.fetch.mockResolvedValue({ ok: true, json: async () => ({ cargos: [{ ...filas[0], vencimiento,
      pago_en_revision: false, disponible: 30 }] }) });
    abrir();
    await screen.findByText('Viaje QA');
    expect(screen.queryByText(/días? de atraso/)?.textContent || null).toBe(esperado);
    expect(screen.getByText('Saldo pendiente (USD)')).toBeInTheDocument();
    expect(screen.getByText(/Monto:.*30,00/)).toBeInTheDocument();
    expect(window.fetch).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['sin fecha', { vencimiento: '' }],
    ['sin fecha registrada', { vencimiento: undefined }],
    ['fecha futura', { vencimiento: '2026-11-17' }],
    ['vence hoy', { vencimiento: '2026-11-16' }],
    ['fecha invalida', { vencimiento: '2026-02-30' }],
    ['pagado', { estado: 'pagado', saldo_pendiente: 0, disponible: 0 }],
    ['no aplica o retirado', { estado: 'no_aplica', modalidad: 'no_aplica', monto: 0, saldo_pendiente: 0, disponible: 0 }],
    ['cancelada', { campania: { ...filas[0].campania, estado: 'cancelada' } }],
    ['cubierto en revision', { pago_en_revision: true, disponible: 0 }]
  ])('atraso informativo no se muestra para %s', async (caso, cambios) => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-16T16:00:00Z'));
    window.fetch.mockResolvedValue({ ok: true, json: async () => ({ cargos: [{ ...filas[0], vencimiento: '2026-11-15',
      pago_en_revision: false, disponible: 30, ...cambios }] }) });
    abrir();
    await screen.findByText('Viaje QA');
    expect(screen.queryByText(/días? de atraso/)).not.toBeInTheDocument();
  });

  test.each([
    ['abono', { estado: 'abono', saldo_pendiente: 20, disponible: 20 }],
    ['reserva parcial', { pago_en_revision: true, disponible: 20 }],
    ['cerrada con deuda', { campania: { ...filas[0].campania, estado: 'cerrada' } }]
  ])('atraso informativo se conserva con saldo pendiente: %s', async (caso, cambios) => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-16T16:00:00Z'));
    window.fetch.mockResolvedValue({ ok: true, json: async () => ({ cargos: [{ ...filas[0], vencimiento: '2026-11-15',
      pago_en_revision: false, disponible: 30, ...cambios }] }) });
    abrir();
    expect(await screen.findByText('1 día de atraso')).toBeInTheDocument();
  });

  test('lista cargos propios, distingue revision y bloquea pagos cubiertos o cerrados', async () => {
    window.fetch.mockResolvedValue({ ok: true, json: async () => ({ cargos: filas }) });
    abrir();
    expect(await screen.findByText('Viaje QA')).toBeInTheDocument();
    expect(screen.getByText('En revision')).toBeInTheDocument();
    const tarjetas = within(screen.getByRole('list', { name: 'Cobros adicionales del atleta' })).getAllByRole('listitem');
    expect(tarjetas[0]).toHaveStyle({ backgroundColor: '#fffdf8', border: '1px solid #efe7dc', borderRadius: '16px' });
    expect(tarjetas[1]).toHaveStyle({ backgroundColor: '#f6f8ff', border: '1px solid #e5e9f5', borderRadius: '16px' });
    expect(screen.getByRole('button', { name: 'Pagar ahora de Viaje QA' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Pagar ahora de Torneo QA' })).toBeDisabled();
    expect(screen.getAllByRole('button', { name: /Pagar ahora de/ })).toHaveLength(2);
    expect(screen.queryByRole('textbox', { name: 'Buscar campaña' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Estado' })).not.toBeInTheDocument();
    expect(tarjetas).toHaveLength(2);
    expect(screen.getByText('1-2 de 2')).toBeInTheDocument();
    expect(window.fetch.mock.calls[0][0]).toContain('/mis-cargos?alumnoId=ana');
  });
  test.each([
    ['parcial', 45, 45, 15, '15,00', '30,00', true],
    ['completo', 45, 45, 0, '0,00', '45,00', false],
    ['tras un pago confirmado', 45, 25, 10, '10,00', '15,00', true]
  ])('muestra el saldo restante y el importe en revision: %s', async (_, monto, saldo, disponible, restante, revision, pagable) => {
    window.fetch.mockResolvedValue({ ok: true, json: async () => ({ cargos: [{ ...filas[0],
      monto, saldo_pendiente: saldo, disponible, estado: saldo === monto ? 'pendiente' : 'abono' }] }) });
    abrir();
    const tarjeta = within(await screen.findByRole('listitem'));
    expect(tarjeta.getByText(new RegExp(`USD\\s*${restante}`))).toBeInTheDocument();
    expect(tarjeta.getByText('Saldo restante (USD)')).toBeInTheDocument();
    expect(tarjeta.getByText(new RegExp(`En revisión:.*${revision}.*se aplicará al confirmar`))).toBeInTheDocument();
    expect(tarjeta.getByText(/Monto:.*45,00/)).toBeInTheDocument();
    expect(tarjeta.getByRole('button', { name: 'Pagar ahora de Viaje QA' }).disabled).toBe(!pagable);
  });
  test('rechaza respuestas de otro atleta y permite reintentar un error', async () => {
    window.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ cargos: [{ ...filas[0], alumno: 'ajeno' }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ cargos: [] }) });
    abrir();
    expect(await screen.findByText('No se pudieron verificar los cobros del atleta.')).toBeInTheDocument();
    expect(screen.queryByText('Viaje QA')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('No tienes cobros adicionales registrados.')).toBeInTheDocument();
  });

  test.each(['Cerrar aviso', 'Entendido'])('exige cerrar el aviso de reporte explicitamente con %s', async (cierre) => {
    jest.spyOn(CampaniaPagoDialogModule, 'default').mockImplementation(({ onSaved }) =>
      <button onClick={() => onSaved({})}>Enviar reporte QA</button>);
    window.fetch.mockResolvedValue({ ok: true, json: async () => ({ cargos: [{ ...filas[0],
      pago_en_revision: false, disponible: 30 }] }) });
    abrir();
    const pagar = await screen.findByRole('button', { name: 'Pagar ahora de Viaje QA' });
    expect(pagar).toHaveTextContent('Pagar ahora');
    expect(pagar).toBeEnabled();
    fireEvent.click(pagar);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar reporte QA' }));
    const aviso = await screen.findByRole('alertdialog', { name: 'Pago reportado' });
    expect(aviso).toHaveAccessibleDescription('Tu pago está pendiente de revisión. El importe se aplicará al saldo cuando sea confirmado.');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Entendido' })).toHaveFocus());
    fireEvent.keyDown(aviso, { key: 'Escape', code: 'Escape' });
    screen.getAllByRole('presentation', { hidden: true }).forEach((fondo) => {
      fireEvent.mouseDown(fondo);
      fireEvent.click(fondo);
    });
    expect(screen.getByRole('alertdialog', { name: 'Pago reportado' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: cierre }));
    await waitFor(() => expect(screen.queryByRole('alertdialog', { name: 'Pago reportado' })).not.toBeInTheDocument());
  });

  test('campana cancelada conserva consulta sin permitir nuevos pagos', async () => {
    window.fetch.mockResolvedValue({ ok: true, json: async () => ({ cargos: [{ ...filas[0],
      disponible: 30, pago_en_revision: false, campania: { ...filas[0].campania, estado: 'cancelada' } }] }) });
    abrir();
    expect(await screen.findByText('Campana cancelada')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pagar ahora de Viaje QA' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Historial de Viaje QA' })).toBeEnabled();
  });
});

test.each([
  ['pendiente', 'Pendiente', '#fff3dc', '#b45309'], ['pagado', 'Pagado', '#dff7ea', '#0f7a4a'],
  ['abono', 'Abono', '#efe9e7', '#6d4c41'], ['en revision', 'En revision', '#fff6cc', '#b45309'],
  ['exonerado', 'Exonerado', '#e3f2fd', '#0288d1'], ['becado', 'Becado', '#e0f2fe', '#0284c7'],
  ['retrasado', 'Insolvente', '#ffe1e6', '#d32f2f'], ['insolvente', 'Insolvente', '#ffe1e6', '#d32f2f']
])('chip compartido conserva estilo de mensualidades: %s', (estado, label, fondo, color) => {
  render(<EstadoPagoChip estado={estado} data-testid="estado-chip" />);
  const chip = screen.getByTestId('estado-chip');
  expect(chip).toHaveTextContent(label);
  expect(chip).toHaveStyle({ backgroundColor: fondo, color, minWidth: '112px', fontWeight: 700 });
});

describe('pagos individuales campania', () => {
  const cargo = { _id: 'cargo1', campania: 'camp1', alumno: 'ana', monto: 30, saldo_pendiente: 30,
    moneda: 'USD', estado: 'pendiente', modalidad: 'general', permitir_abonos: false, __v: 0 };
  const actual = { _id: 'camp1', nombre: 'Viaje QA', moneda: 'USD', estado: 'abierta' };
  const fila = { _id: 'cargo1', alumno: 'ana', nombres: 'Ana', apellidos: 'QA', monto: 30 };
  const historial = (pagos = [], cambio = {}) => ({ cargo: { ...cargo, ...cambio }, pagos,
    totales: { confirmado: 0, en_revision: 0, saldo_pendiente: 30, disponible: 30 } });
  const pago = { _id: 'pago1', cargo: 'cargo1', campania: 'camp1', alumno: 'ana', moneda: 'USD', monto_pagado: 30,
    estado: 'en_revision', fecha_pago: '2026-11-10', referencia: 'TX-CAMPANIA', metodo_pago: 'Zelle',
    solicitud_id: '11000000-0000-4000-8000-000000000001', registrado_por: { id: 'admin-qa', rol: 'admin' } };
  const json = (data, ok = true) => ({ ok, json: async () => data });
  const preparar = (registrar, inicial = historial()) => {
    window.fetch.mockImplementation(async (url, options = {}) => options.method === 'POST' ? registrar(url, options)
      : url.includes('/api/configuracion/pagos') ? json({ pagos: { adicionales: [{ tipo: 'zelle', titular: 'QA', correo: 'qa@example.com' }] } })
        : json(inicial));
  };
  const abrir = async (props = {}) => {
    render(<CampaniaPagoDialog campania={actual} fila={fila} onClose={jest.fn()} onSaved={jest.fn()} {...props} />);
    fireEvent.click(await screen.findByText('Zelle', { exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Ya pague' }));
    await waitFor(() => expect(screen.getByLabelText('Monto pagado (USD)')).toHaveValue('30.00'));
    fireEvent.change(screen.getByLabelText('Referencia'), { target: { value: 'TX-CAMPANIA' } });
  };
  test('solo lectura consulta historial sin editar, eliminar ni confirmar pagos', async () => {
    localStorage.setItem('rolActivo', 'admin_dos');
    localStorage.setItem('usuario', JSON.stringify({ permisos: ['cobros_adicionales.view'] }));
    preparar(jest.fn(), { ...historial([pago]), puede_corregir: true,
      totales: { confirmado: 0, en_revision: 30, saldo_pendiente: 30, disponible: 0 } });
    render(<CampaniaPagoDialog campania={actual} fila={fila} modo="historial" onClose={jest.fn()} onSaved={jest.fn()} />);
    await screen.findByRole('list', { name: 'Historial de pagos del cargo' });
    expect(screen.queryByRole('button', { name: /Editar|Eliminar|Confirmar pago/i })).not.toBeInTheDocument();
    expect(window.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  });

  test.each([['USD', false, false], ['USD', true, true], ['EUR', false, false], ['EUR', true, true], ['USD', false, true]])(
    'efectivo admin en %s parcial=%s permite_abonos=%s registra sin referencia bancaria ni tasa', async (moneda, parcial, permiteAbonos) => {
      const onSaved = jest.fn();
      const importe = parcial ? 15 : 30;
      const inicial = historial([], { moneda, permitir_abonos: permiteAbonos });
      preparar(async (url, options) => json({ cargo: { ...inicial.cargo, saldo_pendiente: 30 - importe,
        estado: parcial ? 'abono' : 'pagado', __v: 1 }, pago: { ...pago, moneda, monto_pagado: importe,
        metodo_pago: 'Efectivo', referencia: '', estado: 'confirmado', solicitud_id: options.body.get('solicitud_id'),
        confirmado_por: { id: 'admin-qa' }, confirmado_en: '2026-11-10' }, repetida: false }), inicial);
      render(<CampaniaPagoDialog campania={{ ...actual, moneda }} fila={fila} onClose={jest.fn()} onSaved={onSaved} />);
      fireEvent.click(await screen.findByText('Efectivo', { exact: true }));
      if (parcial) {
        fireEvent.click(screen.getByText('Realizar Abono Parcial'));
        fireEvent.change(screen.getByLabelText(`Monto a pagar (${moneda})`), { target: { value: '15.00' } });
        fireEvent.click(screen.getByRole('button', { name: 'Continuar', exact: true }));
      } else if (permiteAbonos) fireEvent.click(screen.getByText('Pagar completo'));
      await waitFor(() => expect(screen.getByLabelText(`Monto pagado (${moneda})`)).toHaveValue(importe.toFixed(2)));
      expect(screen.getByLabelText('Referencia o recibo (opcional)')).toHaveValue('');
      expect(screen.queryByLabelText('Monto pagado (Bs)')).not.toBeInTheDocument();
      expect(screen.queryByText(/Tasa aplicada:/)).not.toBeInTheDocument();
      expect(screen.queryByPlaceholderText('4125163627')).not.toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: 'Pago confirmado' })).toBeChecked();
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
      await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
      const [, options] = window.fetch.mock.calls.find(([, params]) => params?.method === 'POST');
      expect(options.body.get('metodo_pago')).toBe('Efectivo');
      expect(options.body.get('moneda')).toBe(moneda);
      expect(options.body.get('monto_pagado')).toBe(importe.toFixed(2));
      expect(options.body.get('estado')).toBe('confirmado');
      expect(options.body.get('referencia')).toBe('');
      expect(options.body.get('telefono_pago')).toBe('');
      expect(options.body.get('cedula_titular')).toBe('');
      expect(options.body.get('monto_pagado_bs')).toBeNull();
      expect(options.body.get('comprobante')).toBeNull();
      expect(obtenerTasaOficialPorFecha).not.toHaveBeenCalled();
      expect(obtenerTasaEuroOficialPorFecha).not.toHaveBeenCalled();
    });

  test('efectivo no se ofrece en el portal del representante', async () => {
    preparar(jest.fn());
    render(<CampaniaPagoDialog campania={actual} fila={fila} representante onClose={jest.fn()} onSaved={jest.fn()} />);
    await screen.findByText('Zelle', { exact: true });
    expect(screen.queryByText('Efectivo', { exact: true })).not.toBeInTheDocument();
    expect(window.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  });

  test.each([-100.01, -100, 100, 100.01])('tolerancia Bs %s usa los centimos reales y no el equivalente redondeado', (diferencia) => {
    const montoBs = Number((13186.84 + diferencia).toFixed(2));
    const monto = Math.round(montoBs * 100 / 879.1225) / 100;
    expect(normalizarImportePagoCampania({ monto, montoBs, tasa: 879.1225, esperado: 15, metodo: 'Pago movil' }))
      .toBe(Math.abs(diferencia) <= 100 ? 15 : monto);
    expect(normalizarImportePagoCampania({ monto, montoBs: null, tasa: null, esperado: 15, metodo: 'Zelle' })).toBe(monto);
  });

  test.each(['en_revision', 'confirmado'])('corrige pago %s con tolerancia sin modificar Bs recibidos ni dejar saldo residual', async (estado) => {
    obtenerTasaOficialPorFecha.mockResolvedValue(879.1225);
    const onSaved = jest.fn();
    const anterior = { ...pago, estado, monto_pagado: 15, monto_pagado_bs: 13186.84, tasa: 879.1225,
      metodo_pago: 'Pago movil', referencia: '262626' };
    const saldo = estado === 'confirmado' ? 0 : 15;
    const inicial = { ...historial([anterior], { monto: 15, saldo_pendiente: saldo,
      estado: saldo === 0 ? 'pagado' : 'pendiente', __v: 1 }),
    totales: { confirmado: 15 - saldo, en_revision: saldo, saldo_pendiente: saldo, disponible: 0 } };
    window.fetch.mockImplementation(async (url, options = {}) => options.method === 'PATCH'
      ? json({ cargo: { ...inicial.cargo, __v: 2 },
        pago: { ...anterior, monto_pagado_bs: Number(options.body.get('monto_pagado_bs')) }, repetida: false })
      : url.includes('/api/configuracion/pagos') ? json({ pagos: {} }) : json(inicial));
    render(<CampaniaPagoDialog campania={actual} fila={{ ...fila, monto: 15 }} modo="historial"
      onClose={jest.fn()} onSaved={onSaved} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar', exact: true }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled());
    const recibido = estado === 'confirmado' ? 13086.84 : 13286.84;
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Monto pagado (Bs)' }), { target: { value: String(recibido) } });
    expect(screen.getByText(/Se cubre el saldo con tolerancia de Bs 100/)).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Monto esperado (Bs)' })).getByText('Equivalente USD: $15.00 USD')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const [, options] = window.fetch.mock.calls.find(([, params]) => params?.method === 'PATCH');
    expect(options.body.get('monto_pagado')).toBe('15.00');
    expect(options.body.get('monto_pagado_bs')).toBe(recibido.toFixed(2));
    expect(options.body.get('estado')).toBe(estado);
    expect(onSaved.mock.calls[0][0].cargo.saldo_pendiente).toBe(saldo);
  });

  const registrarConDiferenciaBs = async (diferencia) => {
    obtenerTasaOficialPorFecha.mockResolvedValue(100);
    const onSaved = jest.fn();
    preparar(async (url, options) => json({ cargo: { ...cargo, saldo_pendiente: 0, estado: 'pagado', __v: 1 },
      pago: { ...pago, solicitud_id: options.body.get('solicitud_id'), estado: 'confirmado',
        monto_pagado_bs: Number(options.body.get('monto_pagado_bs')),
        confirmado_por: { id: 'admin-qa' }, confirmado_en: '2026-11-10' }, repetida: false }));
    render(<CampaniaPagoDialog campania={actual} fila={fila} onClose={jest.fn()} onSaved={onSaved} />);
    fireEvent.click(await screen.findByText('Transferencia', { exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Ya pague' }));
    fireEvent.change(screen.getByPlaceholderText('4125163627'), { target: { value: '4121234567' } });
    fireEvent.change(screen.getByPlaceholderText('22188421'), { target: { value: '12345678' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar', exact: true }));
    await waitFor(() => expect(screen.getByLabelText('Monto pagado (Bs)')).toHaveValue('3000.00'));
    fireEvent.change(screen.getByLabelText('Monto pagado (Bs)'), { target: { value: (3000 + diferencia).toFixed(2) } });
    fireEvent.change(screen.getByLabelText('Referencia'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pago confirmado' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    return onSaved;
  };
  test.each([-100, 100])('registro desde ModalPago acepta diferencia Bs %s', async (diferencia) => {
    const onSaved = await registrarConDiferenciaBs(diferencia);
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const [, options] = window.fetch.mock.calls.find(([, params]) => params?.method === 'POST');
    expect(options.body.get('monto_pagado')).toBe('30.00');
    expect(options.body.get('monto_pagado_bs')).toBe((3000 + diferencia).toFixed(2));
  });
  test.each([-100.01, 100.01])('registro desde ModalPago rechaza diferencia Bs %s', async (diferencia) => {
    const onSaved = await registrarConDiferenciaBs(diferencia);
    expect(await screen.findByText(/El importe supera el saldo disponible o la campana no permite abonos/)).toBeInTheDocument();
    expect(window.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
    expect(onSaved).not.toHaveBeenCalled();
  });

  test.each([['admin', 'Portal admin'], ['super_admin', 'Portal admin'], ['admin_dos', 'Portal admin'], ['usuario', 'Portal usuario'], [undefined, 'No disponible']])(
    'registrado por muestra el portal sin identificador para %s', async (rol, etiqueta) => {
      preparar(jest.fn(), { ...historial([{ ...pago, registrado_por: { id: 'actor-privado-qa', rol } }]),
        totales: { confirmado: 0, en_revision: 30, saldo_pendiente: 30, disponible: 0 } });
      render(<CampaniaPagoDialog campania={actual} fila={fila} modo="historial" onClose={jest.fn()} onSaved={jest.fn()} />);
      const lista = await screen.findByRole('list', { name: 'Historial de pagos del cargo' });
      expect(within(screen.getByRole('group', { name: 'Registrado por' })).getByText(etiqueta)).toBeInTheDocument();
      expect(within(lista).getByText(`Registrado por: ${etiqueta}`)).toBeInTheDocument();
      expect(screen.queryByText(/actor-privado-qa/)).not.toBeInTheDocument();
    });
  test('registrado por conserva portal admin para representante sin identificador del actor', async () => {
    preparar(jest.fn(), { ...historial([{ ...pago, registrado_por: { rol: 'admin' } }]),
      totales: { confirmado: 0, en_revision: 30, saldo_pendiente: 30, disponible: 0 } });
    render(<CampaniaPagoDialog campania={actual} fila={fila} modo="historial" representante onClose={jest.fn()} onSaved={jest.fn()} />);
    await screen.findByRole('list', { name: 'Historial de pagos del cargo' });
    expect(within(screen.getByRole('group', { name: 'Registrado por' })).getByText('Portal admin')).toBeInTheDocument();
  });

  test.each([[true, false, true], [false, false, false], [true, true, false]])(
    'correccion de cerrada exige permiso administrativo=%s representante=%s', async (permiso, representante, editable) => {
      preparar(jest.fn(), { ...historial([{ ...pago, estado: 'confirmado' }], { saldo_pendiente: 0, estado: 'pagado' }),
        puede_corregir: permiso, totales: { confirmado: 30, en_revision: 0, saldo_pendiente: 0, disponible: 0 } });
      render(<CampaniaPagoDialog campania={{ ...actual, estado: 'cerrada' }} fila={fila} representante={representante}
        modo="historial" onClose={jest.fn()} onSaved={jest.fn()} />);
      await screen.findByRole('list', { name: 'Historial de pagos del cargo' });
      expect(Boolean(screen.queryByRole('button', { name: 'Editar', exact: true }))).toBe(editable);
    });

  test('reutiliza ModalPago y registra en revision sin endpoint mensualidad', async () => {
    const onSaved = jest.fn();
    preparar(async () => json({ pago, cargo: { ...cargo, __v: 1 }, repetida: false }));
    await abrir({ onSaved });
    expect(screen.getByRole('checkbox', { name: 'Pago confirmado' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ pago })));
    const [url, options] = window.fetch.mock.calls.find(([, params]) => params?.method === 'POST');
    expect(url).toContain('/api/campanias-cobro/camp1/cargos/cargo1/pagos');
    expect(options.body.get('estado')).toBe('en_revision');
    expect(options.body.get('monto_pagado')).toBe('30.00');
    expect(options.body.get('monto_pagado_bs')).toBeNull();
    expect(options.body.get('id_mensualidad')).toBeNull();
  });

  test('representante reporta en revision sin opcion de confirmar ni datos de administrador', async () => {
    const onSaved = jest.fn();
    preparar(async () => json({ pago: { ...pago, registrado_por: { rol: 'usuario' } }, cargo: { ...cargo, __v: 1 }, repetida: false }));
    await abrir({ representante: true, onSaved });
    expect(screen.queryByRole('checkbox', { name: 'Pago confirmado' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const [, options] = window.fetch.mock.calls.find(([, params]) => params?.method === 'POST');
    expect(options.body.get('estado')).toBe('en_revision');
  });

  test.each(['editar', 'eliminar'])('representante puede %s su ultimo reporte sin confirmar pagos ni exponer auditoria', async (accion) => {
    const propio = { ...pago, registrado_por: { rol: 'usuario' }, puede_corregir: true };
    const onSaved = jest.fn();
    window.fetch.mockImplementation(async (url, options = {}) => {
      if (options.method === 'PATCH' || options.method === 'DELETE') return json({ repetida: false,
        cargo: { ...cargo, __v: 1 }, pago: { ...propio, monto_pagado: accion === 'editar' ? 20 : 30,
          estado: accion === 'eliminar' ? 'eliminado' : 'en_revision', referencia: 'CORREGIDO' } });
      if (url.includes('/api/configuracion/pagos')) return json({ pagos: { adicionales: [{ tipo: 'zelle', titular: 'QA', correo: 'qa@example.com' }] } });
      return json({ ...historial([propio]), totales: { confirmado: 0, en_revision: 30, saldo_pendiente: 30, disponible: 0 } });
    });
    render(<CampaniaPagoDialog representante campania={actual} fila={fila} modo="historial" onClose={jest.fn()} onSaved={onSaved} />);
    await screen.findByRole('button', { name: 'Editar', exact: true });
    expect(screen.queryByRole('button', { name: /^Confirmar/ })).not.toBeInTheDocument();
    const formularioListo = () => expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled();
    if (accion === 'editar') {
      fireEvent.click(screen.getByRole('button', { name: 'Editar', exact: true }));
      await waitFor(formularioListo);
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Monto pagado (USD)' }), { target: { value: '20' } });
      fireEvent.change(screen.getByRole('textbox', { name: 'Referencia' }), { target: { value: 'CORREGIDO' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    } else {
      fireEvent.click(screen.getByRole('button', { name: 'Eliminar ultimo pago' }));
      fireEvent.click(within(screen.getByRole('alertdialog', { name: 'Eliminar ultimo pago' })).getByRole('button', { name: 'Eliminar pago' }));
    }
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ pago: expect.objectContaining({
      estado: accion === 'eliminar' ? 'eliminado' : 'en_revision' }) }), false));
    const [, options] = window.fetch.mock.calls.find(([, params]) => params?.method === (accion === 'editar' ? 'PATCH' : 'DELETE'));
    const enviado = accion === 'editar' ? { estado: options.body.get('estado'), monto: options.body.get('monto_pagado') }
      : JSON.parse(options.body);
    expect(enviado).toEqual(accion === 'editar' ? { estado: 'en_revision', monto: '20.00' } : { version: 0 });
  });

  test.each(['confirmado', 'anterior', 'cerrada'])('representante no modifica un reporte %s aunque incluya permiso de autor', async (caso) => {
    const propio = { ...pago, registrado_por: { rol: 'usuario' }, puede_corregir: true };
    let inicial = { ...historial([propio]), totales: { confirmado: 0, en_revision: 30, saldo_pendiente: 30, disponible: 0 } };
    if (caso === 'confirmado') inicial = { ...historial([{ ...propio, estado: 'confirmado' }], { saldo_pendiente: 0, estado: 'pagado' }),
      totales: { confirmado: 30, en_revision: 0, saldo_pendiente: 0, disponible: 0 } };
    if (caso === 'anterior') inicial.pagos = [{ ...propio, _id: 'pago2', monto_pagado: 15, puede_corregir: false }, { ...propio, monto_pagado: 15 }];
    preparar(jest.fn(), inicial);
    render(<CampaniaPagoDialog representante campania={{ ...actual, estado: caso === 'cerrada' ? 'cerrada' : 'abierta' }} fila={fila}
      modo="historial" onClose={jest.fn()} onSaved={jest.fn()} />);
    await screen.findByRole('list', { name: 'Historial de pagos del cargo' });
    expect(screen.queryByRole('button', { name: /Confirmar|Editar|Eliminar/ })).not.toBeInTheDocument();
  });

  test('representante consulta historial sin permiso de correccion ni confirmacion', async () => {
    preparar(jest.fn(), { ...historial([{ ...pago, registrado_por: { rol: 'usuario' } }], { __v: 1 }),
      totales: { confirmado: 0, en_revision: 30, saldo_pendiente: 30, disponible: 0 } });
    render(<CampaniaPagoDialog representante campania={actual} fila={fila} modo="historial" onClose={jest.fn()} onSaved={jest.fn()} />);
    await screen.findByRole('list', { name: 'Historial de pagos del cargo' });
    expect(screen.queryByRole('button', { name: /Confirmar|Editar|Eliminar/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ver detalle del pago TX-CAMPANIA' })).toBeInTheDocument();
  });

  test('confirmacion explicita paga saldo y bloqueo de doble envio reutiliza UUID al reintentar', async () => {
    let resolver;
    const onSaved = jest.fn();
    preparar(() => new Promise((resolve) => { resolver = resolve; }));
    await abrir({ onSaved });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pago confirmado' }));
    const boton = screen.getByRole('button', { name: 'Confirmar pago' });
    fireEvent.click(boton); fireEvent.click(boton);
    expect(window.fetch.mock.calls.filter(([, params]) => params?.method === 'POST')).toHaveLength(1);
    await act(async () => resolver(json({ error: 'Error temporal' }, false)));
    expect(await screen.findByText('Error temporal')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    const solicitudes = window.fetch.mock.calls.filter(([, params]) => params?.method === 'POST');
    expect(solicitudes[1][1].body.get('solicitud_id')).toBe(solicitudes[0][1].body.get('solicitud_id'));
    await act(async () => resolver(json({ pago: { ...pago, estado: 'confirmado', confirmado_por: { id: 'admin-qa' }, confirmado_en: '2026-11-10' },
      cargo: { ...cargo, saldo_pendiente: 0, estado: 'pagado', __v: 1 }, repetida: false })));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  test('rechaza respuesta incoherente y conserva formulario', async () => {
    const onSaved = jest.fn();
    preparar(async () => json({ pago, cargo: { ...cargo, saldo_pendiente: 0, estado: 'pagado', __v: 1 }, repetida: false }));
    await abrir({ onSaved });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    expect(await screen.findByText(/No se pudo verificar el pago/)).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
  });

  test('registra abono con la opcion conocida sin etiquetas de mensualidad', async () => {
    const onSaved = jest.fn();
    preparar(async () => json({ pago: { ...pago, monto_pagado: 10, estado: 'confirmado', confirmado_por: { id: 'admin-qa' }, confirmado_en: '2026-11-10' },
      cargo: { ...cargo, permitir_abonos: true, saldo_pendiente: 20, estado: 'abono', __v: 1 }, repetida: false }), historial([], { permitir_abonos: true }));
    render(<CampaniaPagoDialog campania={actual} fila={fila} onClose={jest.fn()} onSaved={onSaved} />);
    fireEvent.click(await screen.findByText('Zelle', { exact: true }));
    expect(screen.getByText('Pagar completo')).toBeInTheDocument();
    expect(screen.queryByText('Pagar Mensualidad Completa')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Realizar Abono Parcial'));
    fireEvent.change(screen.getByRole('textbox', { name: /Monto/ }), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ya pague' }));
    fireEvent.change(await screen.findByLabelText('Referencia'), { target: { value: 'TX-CAMPANIA' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pago confirmado' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const [, options] = window.fetch.mock.calls.find(([, params]) => params?.method === 'POST');
    expect(options.body.get('monto_pagado')).toBe('10.00');
    expect(options.body.get('metodo_cobranza')).toBeNull();
  });

  test('historial separa revision de deuda y confirma con cancelar seguro', async () => {
    const onSaved = jest.fn();
    const inicial = { ...historial([pago], { __v: 1 }), totales: { confirmado: 0, en_revision: 30, saldo_pendiente: 30, disponible: 0 } };
    preparar(async () => json({ pago: { ...pago, estado: 'confirmado', confirmado_por: { id: 'admin-qa' }, confirmado_en: '2026-11-10' },
      cargo: { ...cargo, saldo_pendiente: 0, estado: 'pagado', __v: 2 }, repetida: false }), inicial);
    render(<CampaniaPagoDialog campania={actual} fila={fila} modo="historial" onClose={jest.fn()} onSaved={onSaved} />);
    await screen.findByRole('list', { name: 'Historial de pagos del cargo' });
    expect(screen.queryByRole('group', { name: 'En revision' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Saldo pendiente' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago TX-CAMPANIA' }));
    const dialogo = screen.getByRole('alertdialog', { name: 'Confirmar pago' });
    expect(within(dialogo).getByRole('heading', { name: 'Confirmar pago' })).toHaveStyle({ color: '#0f172a', fontWeight: '800' });
    expect(within(dialogo).getByText('¿Estas seguro de confirmar este pago?')).toHaveStyle({ color: '#334155' });
    expect(within(dialogo).getByRole('button', { name: 'Si, confirmar' })).toHaveStyle({ backgroundColor: '#0e1334', color: '#fff', boxShadow: 'none' });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    expect(window.fetch.mock.calls.some(([, params]) => params?.method === 'POST')).toBe(false);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    const confirmarDetalle = screen.getByRole('button', { name: 'Confirmar', exact: true });
    expect(confirmarDetalle).toHaveStyle({ backgroundColor: '#0e1334', color: '#fff', borderRadius: '3996px', fontWeight: '800' });
    fireEvent.click(confirmarDetalle);
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Si, confirmar' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ repetida: false }), false));
  });

  test.each([
    ['en_revision', 'En revisión', '#fff6cc', '#b45309'],
    ['confirmado', 'Confirmado', '#dff7ea', '#0f7a4a']
  ])('historial comparte colores de mensualidades: %s', async (estado, label, fondo, color) => {
    const confirmado = estado === 'confirmado';
    const inicial = { ...historial([{ ...pago, estado }], { __v: 1, saldo_pendiente: confirmado ? 0 : 30,
      estado: confirmado ? 'pagado' : 'pendiente' }),
    totales: { confirmado: confirmado ? 30 : 0, en_revision: confirmado ? 0 : 30,
      saldo_pendiente: confirmado ? 0 : 30, disponible: 0 } };
    preparar(jest.fn(), inicial);
    render(<CampaniaPagoDialog campania={actual} fila={fila} modo="historial" onClose={jest.fn()} onSaved={jest.fn()} />);
    const historialPagos = await screen.findByRole('list', { name: 'Historial de pagos del cargo' });
    const chip = within(historialPagos).getByTestId('estado-pago-pago1');
    expect(chip).toHaveTextContent(label);
    expect(chip).toHaveStyle({ backgroundColor: fondo, color, minWidth: '112px', fontWeight: 700 });
    expect(Boolean(screen.queryByRole('button', { name: 'Confirmar', exact: true }))).toBe(!confirmado);
  });

  test('ficha campania comparte detalle completo y edita ultimo pago inline sin tocar mensualidades', async () => {
    obtenerTasaOficialPorFecha.mockResolvedValue(100);
    const onSaved = jest.fn();
    const anterior = { ...pago, metodo_pago: 'Transferencia', referencia: '123456', monto_pagado_bs: 3000,
      tasa: 100, telefono_pago: '4121234567', cedula_titular: 'V-12345678', nota: 'Nota original', estado: 'confirmado' };
    const inicial = { ...historial([anterior], { saldo_pendiente: 0, estado: 'pagado', permitir_abonos: true, __v: 1 }),
      totales: { confirmado: 30, en_revision: 0, saldo_pendiente: 0, disponible: 0 } };
    window.fetch.mockImplementation(async (url, options = {}) => options.method === 'PATCH'
      ? json({ pago: { ...anterior, monto_pagado: 20, monto_pagado_bs: 2000, nota: 'Nota corregida' },
        cargo: { ...inicial.cargo, saldo_pendiente: 10, estado: 'abono', __v: 2 }, repetida: false })
      : url.includes('/api/configuracion/pagos') ? json({ pagos: {} }) : json(inicial));
    render(<CampaniaPagoDialog campania={actual} fila={fila} modo="historial" onClose={jest.fn()} onSaved={onSaved} />);
    expect(await screen.findByText('Último Pago Registrado')).toBeInTheDocument();
    expect(screen.queryByText('Viaje QA', { exact: true })).not.toBeInTheDocument();
    expect(screen.getAllByText('Ana QA', { exact: true })).toHaveLength(1);
    expect(screen.queryByRole('group', { name: 'Confirmado' })).not.toBeInTheDocument();
    const historialPagos = screen.getByRole('list', { name: 'Historial de pagos del cargo' });
    const registro = within(historialPagos).getByRole('listitem');
    expect(registro).toHaveStyle({ backgroundColor: '#ffffff', borderLeft: '4px solid #c9daf6', borderRadius: '8px' });
    expect(registro).toHaveTextContent('Pago #1');
    expect(registro).toHaveTextContent('Bs 3000.00 / $30.00 USD');
    expect(registro).toHaveTextContent('Tel: 4121234567');
    expect(registro).toHaveTextContent('Ced: V-12345678');
    expect(screen.getByRole('heading', { name: /^Detalle del pago - Ana QA/ })).toHaveStyle({ backgroundColor: '#f3f5fb', color: '#0b2a57', fontSize: '17px' });
    expect(screen.getByTestId('icono-ultimo-pago')).toHaveStyle({ width: '24px', height: '24px', backgroundColor: '#dbeafe' });
    expect(within(screen.getByRole('group', { name: 'Monto pagado (Bs)' })).getByText('Equivalente USD: $30.00 USD')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Monto esperado (Bs)' })).getByText('Equivalente USD: $30.00 USD')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Tasa aplicada' })).toHaveTextContent('100 Bs/USD');
    expect(screen.getByRole('group', { name: 'Telefono de pago' })).toHaveTextContent('4121234567');
    expect(screen.getByRole('group', { name: 'Cedula de pago' })).toHaveTextContent('V-12345678');
    fireEvent.click(screen.getByRole('button', { name: 'Editar', exact: true }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled());
    expect(screen.getByRole('button', { name: 'Cancelar', exact: true })).toHaveStyle({ borderRadius: '3996px', color: '#0b2a57', fontWeight: '800' });
    expect(getComputedStyle(screen.getByRole('button', { name: 'Cancelar', exact: true })).borderColor).toBe('#93a7c7');
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toHaveStyle({ borderRadius: '3996px', backgroundColor: '#dcfce7', color: '#166534', fontWeight: '800' });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Monto pagado (Bs)' }), { target: { value: '2000' } });
    expect(within(screen.getByRole('group', { name: 'Monto pagado (Bs)' })).getByText('Equivalente USD: $20.00 USD')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Monto esperado (Bs)' })).getByText('Equivalente USD: $30.00 USD')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Monto esperado (Bs)' })).toHaveTextContent('3.000,00');
    fireEvent.change(screen.getByRole('textbox', { name: 'Nota' }), { target: { value: 'Nota corregida' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ cargo: expect.objectContaining({ saldo_pendiente: 10 }) }), false));
    const [url, options] = window.fetch.mock.calls.find(([, params]) => params?.method === 'PATCH');
    expect(url).toContain('/campanias-cobro/camp1/cargos/cargo1/pagos/pago1');
    expect(options.body.get('monto_pagado')).toBe('20.00');
    expect(options.body.get('estado')).toBe('confirmado');
    expect(options.body.get('nota')).toBe('Nota corregida');
  });

  test('monto esperado conserva el cargo al corregir fecha e importe y permite guardar el pago exacto', async () => {
    obtenerTasaOficialPorFecha.mockImplementation(async (fecha) => fecha === '2026-10-30' ? 889.2553 : 918.7662);
    const onSaved = jest.fn();
    const anterior = { ...pago, metodo_pago: 'Pago movil', referencia: '089704', monto_pagado: 10,
      monto_pagado_bs: 9187.66, fecha_pago: '2026-11-20', tasa: 918.7662 };
    const inicial = { ...historial([anterior], { monto: 10, saldo_pendiente: 10 }),
      totales: { confirmado: 0, en_revision: 10, saldo_pendiente: 10, disponible: 0 } };
    window.fetch.mockImplementation(async (url, options = {}) => options.method === 'PATCH'
      ? json({ cargo: { ...inicial.cargo, __v: 1 }, pago: { ...anterior, monto_pagado_bs: 8892.55,
        fecha_pago: '2026-10-30', tasa: 889.2553 }, repetida: false })
      : url.includes('/api/configuracion/pagos') ? json({ pagos: {} }) : json(inicial));
    render(<CampaniaPagoDialog campania={actual} fila={{ ...fila, monto: 10 }} modo="historial"
      onClose={jest.fn()} onSaved={onSaved} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar', exact: true }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Fecha de pago', { selector: 'input' }), { target: { value: '2026-10-30' } });
    await waitFor(() => expect(screen.getByRole('group', { name: 'Tasa aplicada' })).toHaveTextContent('889.2553 Bs/USD'));
    const esperado = within(screen.getByRole('group', { name: 'Monto esperado (Bs)' }));
    expect(esperado.getByText('Equivalente USD: $10.00 USD')).toBeInTheDocument();
    expect(esperado.getByText(/8.892,55/)).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Monto pagado (Bs)' })).getByText('Equivalente USD: $10.33 USD')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Monto pagado (Bs)' }), { target: { value: '8900' } });
    expect(esperado.getByText('Equivalente USD: $10.00 USD')).toBeInTheDocument();
    expect(esperado.getByText(/8.892,55/)).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Monto pagado (Bs)' })).getByText('Equivalente USD: $10.01 USD')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Monto pagado (Bs)' }), { target: { value: '8892.55' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const [, options] = window.fetch.mock.calls.find(([, params]) => params?.method === 'PATCH');
    expect(options.body.get('monto_pagado')).toBe('10.00');
    expect(options.body.get('monto_pagado_bs')).toBe('8892.55');
    expect(options.body.get('fecha_pago')).toBe('2026-10-30');
    expect(options.body.get('estado')).toBe('en_revision');
  });

  test('ficha campania elimina ultimo pago con cancelar seguro y conserva reintento ante error', async () => {
    const onSaved = jest.fn();
    const inicial = { ...historial([pago], { __v: 1 }), totales: { confirmado: 0, en_revision: 30, saldo_pendiente: 30, disponible: 0 } };
    let fallar = true;
    window.fetch.mockImplementation(async (url, options = {}) => options.method === 'DELETE'
      ? fallar ? json({ error: 'Error temporal' }, false) : json({ cargo: { ...cargo, __v: 2 },
        pago: { ...pago, estado: 'eliminado', eliminado_por: { id: 'admin-qa' }, eliminado_en: '2026-11-15' }, repetida: false }) : json(inicial));
    render(<CampaniaPagoDialog campania={actual} fila={fila} modo="historial" onClose={jest.fn()} onSaved={onSaved} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar ultimo pago' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancelar' }));
    expect(window.fetch.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar ultimo pago' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Eliminar pago' }));
    expect(await within(screen.getByRole('alertdialog')).findByText('Error temporal')).toBeInTheDocument();
    fallar = false;
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Eliminar pago' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ pago: expect.objectContaining({ estado: 'eliminado' }) }), false));
  });

  test('ficha campania consulta pagos anteriores sin permitir corregirlos y protege cambios sin guardar', async () => {
    const previo = { ...pago, _id: 'pago0', monto_pagado: 10, referencia: 'ANTERIOR', telefono_pago: '4241234567' };
    const inicial = { ...historial([{ ...pago, monto_pagado: 20 }, previo], { __v: 2, permitir_abonos: true }),
      totales: { confirmado: 0, en_revision: 30, saldo_pendiente: 30, disponible: 0 } };
    preparar(jest.fn(), inicial);
    const onClose = jest.fn();
    render(<CampaniaPagoDialog campania={actual} fila={fila} modo="historial" onClose={onClose} onSaved={jest.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle del pago ANTERIOR' }));
    expect(screen.getByRole('group', { name: 'Telefono de pago' })).toHaveTextContent('4241234567');
    expect(screen.queryByRole('button', { name: 'Editar', exact: true })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Eliminar ultimo pago' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalle del pago TX-CAMPANIA' }));
    fireEvent.click(screen.getByRole('button', { name: 'Editar', exact: true }));
    expect(screen.queryByRole('button', { name: 'Cerrar', exact: true })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar detalle del pago', exact: true }));
    expect(screen.getByRole('button', { name: 'Confirmar', exact: true, hidden: true })).toBeDisabled();
    expect(screen.getByRole('alertdialog', { name: 'Descartar cambios' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  test.each(['USD', 'EUR'])('ficha campania edita divisa %s y rechaza respuesta con saldo incoherente', async (moneda) => {
    const onSaved = jest.fn();
    const anterior = { ...pago, moneda, metodo_pago: 'PayPal', estado: 'confirmado' };
    const inicial = { ...historial([anterior], { moneda, saldo_pendiente: 0, estado: 'pagado', permitir_abonos: true, __v: 1 }),
      totales: { confirmado: 30, en_revision: 0, saldo_pendiente: 0, disponible: 0 } };
    window.fetch.mockImplementation(async (url, options = {}) => options.method === 'PATCH'
      ? json({ pago: { ...anterior, monto_pagado: 20 }, cargo: { ...inicial.cargo, saldo_pendiente: 30, estado: 'pendiente', __v: 2 }, repetida: false })
      : url.includes('/api/configuracion/pagos') ? json({ pagos: { adicionales: [{ tipo: 'paypal', titular: 'QA', correo: 'qa@example.com' }] } }) : json(inicial));
    render(<CampaniaPagoDialog campania={{ ...actual, moneda }} fila={fila} modo="historial" onClose={jest.fn()} onSaved={onSaved} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar', exact: true }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled());
    fireEvent.change(screen.getByRole('spinbutton', { name: `Monto pagado (${moneda})` }), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText(/No se pudo verificar la correccion/)).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
    const [, options] = window.fetch.mock.calls.find(([, params]) => params?.method === 'PATCH');
    expect(options.body.get('moneda')).toBe(moneda);
    expect(options.body.get('monto_pagado_bs')).toBeNull();
    expect(screen.getByRole('spinbutton', { name: `Monto pagado (${moneda})` })).toHaveValue(20);
  });

  test('tabla de cargos abre modal conocido y refresca saldo tras pago confirmado', async () => {
    let pagado = false;
    const publicada = { ...campania(1), ...actual, estado: 'abierta', participantes: ['ana'],
      publicacion: { participantes: 1, generales: 1, personalizados: 0, no_aplica: 0, total_esperado: 30 } };
    const resumen = () => ({ campania: publicada, filas: [{ ...fila, nombres: 'Ana', apellidos: 'QA', modalidad: 'general',
      sede: { _id: 'norte', nombre: 'Norte' }, nota_interna: '', incidencias: [], permitir_abonos: false, version: pagado ? 1 : 0,
      saldo_pendiente: pagado ? 0 : 30, estado: pagado ? 'pagado' : 'pendiente' }],
    totales: { participantes: 1, generales: 1, personalizados: 0, no_aplica: 0, pendientes: 0,
      con_observaciones: 0, subtotal_calculado: 30, total_esperado: 30 } });
    window.fetch.mockImplementation(async (url, options = {}) => {
      if (options.method === 'POST') {
        pagado = true;
        return json({ cargo: { ...cargo, __v: 1, saldo_pendiente: 0, estado: 'pagado' }, pago: { ...pago,
          estado: 'confirmado', confirmado_por: { id: 'admin-qa' }, confirmado_en: '2026-11-10' }, repetida: false });
      }
      if (url.includes('/api/configuracion/pagos')) return json({ pagos: { adicionales: [{ tipo: 'zelle', titular: 'QA', correo: 'qa@example.com' }] } });
      return json(url.endsWith('/cargos') ? resumen() : historial());
    });
    render(<CampaniaResumenDialog campania={publicada} onClose={jest.fn()} />);
    const registrarPago = await screen.findByRole('button', { name: 'Pagar cargo de Ana QA' });
    expect(within(registrarPago).getByTestId('PaidIcon')).toBeInTheDocument();
    fireEvent.click(registrarPago);
    fireEvent.click(await screen.findByText('Zelle', { exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Ya pague' }));
    await waitFor(() => expect(screen.getByLabelText('Monto pagado (USD)')).toHaveValue('30.00'));
    fireEvent.change(screen.getByLabelText('Referencia'), { target: { value: 'TX-CAMPANIA' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pago confirmado' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    const aviso = await screen.findByRole('alert', { name: 'Pago confirmado' });
    expect(within(aviso).getByRole('heading', { name: 'Pago confirmado' })).toBeInTheDocument();
    expect(aviso).toHaveAccessibleDescription('El importe se aplicó al saldo del cargo. Puedes consultarlo en el historial.');
    await waitFor(() => expect(screen.getByRole('table', { name: 'Participantes del resumen' })).toHaveTextContent('Pagado'));
    expect(screen.queryByRole('button', { name: 'Pagar cargo de Ana QA' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Total a recaudar' })).toHaveTextContent(/30,00/);
    const escrituras = window.fetch.mock.calls.filter(([, options]) => options?.method === 'POST').length;
    fireEvent.click(within(aviso).getByRole('button', { name: 'Cerrar aviso de pago' }));
    expect(screen.queryByRole('alert', { name: 'Pago confirmado' })).not.toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Participantes del resumen' })).toHaveTextContent('Pagado');
    expect(window.fetch.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(escrituras);
  });

  test('tabla de cargos muestra en revision sin descontar saldo y luego abono confirmado', async () => {
    let enRevision = true;
    const publicada = { ...campania(1), ...actual, estado: 'abierta', participantes: ['ana'],
      publicacion: { participantes: 1, generales: 1, personalizados: 0, no_aplica: 0, total_esperado: 30 } };
    window.fetch.mockImplementation(async () => json({ campania: publicada, filas: [{ ...fila, modalidad: 'general',
      sede: { _id: 'norte', nombre: 'Norte' }, nota_interna: '', incidencias: [], pago_en_revision: enRevision,
      saldo_pendiente: enRevision ? 30 : 20, estado: enRevision ? 'pendiente' : 'abono' }],
    totales: { participantes: 1, generales: 1, personalizados: 0, no_aplica: 0, pendientes: 0,
      con_observaciones: 0, subtotal_calculado: 30, total_esperado: 30 } }));
    render(<CampaniaResumenDialog campania={publicada} onClose={jest.fn()} />);
    const tabla = await screen.findByRole('table', { name: 'Participantes del resumen' });
    let filaAtleta = within(tabla).getByRole('row', { name: /Ana QA/ });
    expect(within(filaAtleta).getByRole('cell', { name: 'En revisión', exact: true })).toBeInTheDocument();
    expect(within(filaAtleta).getByTestId('estado-cargo-ana')).toHaveStyle({ backgroundColor: '#fff6cc', color: '#b45309' });
    expect(tabla).toHaveStyle({ minWidth: '1160px' });
    expect(within(filaAtleta).getAllByRole('cell')[1]).toHaveStyle({ minWidth: '140px', overflowWrap: 'anywhere' });
    expect(screen.getByRole('dialog', { name: 'Cargos de la campaña' })).toHaveStyle({ maxWidth: '1440px' });
    expect(within(filaAtleta).queryByRole('cell', { name: 'Pendiente', exact: true })).not.toBeInTheDocument();
    expect(within(filaAtleta).getAllByRole('cell')[5]).toHaveTextContent(/30,00/);
    enRevision = false;
    fireEvent.click(screen.getByRole('button', { name: 'Recalcular resumen' }));
    expect(await screen.findByRole('cell', { name: 'Abono', exact: true })).toBeInTheDocument();
    filaAtleta = screen.getByRole('row', { name: /Ana QA/ });
    expect(within(filaAtleta).getAllByRole('cell')[5]).toHaveTextContent(/20,00/);
    expect(within(filaAtleta).queryByRole('cell', { name: 'En revisión', exact: true })).not.toBeInTheDocument();
  });

  test('estado cargos filtra estado visible, combina condiciones y busqueda sin cambiar totales', async () => {
    const filas = [
      ['pendiente', false, 30, 'general'], ['abono', true, 20, 'personalizado'],
      ['abono', false, 20, 'general'], ['pagado', false, 0, 'general'], ['no_aplica', false, 0, 'no_aplica']
    ].map(([estado, pago_en_revision, saldo_pendiente, modalidad], indice) => ({ alumno: `atleta${indice}`, nombres: `Atleta ${indice}`, apellidos: 'QA',
      sede: { _id: 'norte', nombre: 'Norte' }, estado, pago_en_revision, saldo_pendiente, modalidad,
      monto: modalidad === 'no_aplica' ? 0 : 30, nota_interna: '', incidencias: [] }));
    const totales = { participantes: 5, generales: 3, personalizados: 1, no_aplica: 1, pendientes: 0,
      con_observaciones: 0, subtotal_calculado: 120, total_esperado: 120 };
    const publicada = { ...campania(1), estado: 'abierta', participantes: filas.map((item) => item.alumno), publicacion: totales };
    window.fetch.mockResolvedValue(json({ campania: publicada, filas, totales }));
    render(<CampaniaResumenDialog campania={publicada} onClose={jest.fn()} />);
    const tabla = await screen.findByRole('table', { name: 'Participantes del resumen' });
    for (const [indice, label] of ['Pendiente', 'En revisión', 'Abono', 'Pagado', 'No aplica'].entries()) {
      fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Estado' }));
      fireEvent.click(await screen.findByRole('option', { name: label, exact: true }));
      expect(within(tabla).getAllByRole('row')).toHaveLength(2);
      expect(within(tabla).getByRole('row', { name: new RegExp(`Atleta ${indice} QA`) })).toBeInTheDocument();
    }
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Estado' }));
    fireEvent.click(await screen.findByRole('option', { name: 'En revisión', exact: true }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Condición' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Personalizado', exact: true }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar atleta' }), { target: { value: 'Atleta 1' } });
    expect(within(tabla).getByRole('row', { name: /Atleta 1 QA/ })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Total a recaudar' })).toHaveTextContent(/120,00/);
    const progreso = screen.getByRole('region', { name: 'Avance de cobros' });
    expect(within(progreso).getByText('1 de 4 pagados (25%)')).toBeInTheDocument();
    expect(within(progreso).getByText('Faltan por pagar: 3')).toBeInTheDocument();
    expect(within(progreso).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
    for (const label of ['Pagados', 'Pendientes', 'En revisión', 'Con abono']) {
      expect(within(progreso).getByRole('group', { name: label })).toHaveTextContent('1');
    }
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar atleta' }), { target: { value: 'Sin coincidencia' } });
    expect(within(tabla).queryByRole('row', { name: /Atleta 1 QA/ })).not.toBeInTheDocument();
    expect(window.fetch).toHaveBeenCalledTimes(1);
  });

  test.each([0, 1])('avance cobros sin cargos exigibles (%s No aplica) conserva porcentaje cero', async (cantidad) => {
    const filas = cantidad ? [{ alumno: 'atleta0', nombres: 'Ana', apellidos: 'QA', sede: { _id: 'norte', nombre: 'Norte' },
      estado: 'no_aplica', saldo_pendiente: 0, modalidad: 'no_aplica', monto: 0, nota_interna: '', incidencias: [] }] : [];
    const totales = { participantes: cantidad, generales: 0, personalizados: 0, no_aplica: cantidad, pendientes: 0,
      con_observaciones: 0, subtotal_calculado: 0, total_esperado: 0 };
    const publicada = { ...campania(1), estado: 'abierta', participantes: filas.map((item) => item.alumno), publicacion: totales };
    window.fetch.mockResolvedValue(json({ campania: publicada, filas, totales }));
    render(<CampaniaResumenDialog campania={publicada} onClose={jest.fn()} />);
    const progreso = await screen.findByRole('region', { name: 'Avance de cobros' });
    expect(within(progreso).getByText('Sin cargos por cobrar')).toBeInTheDocument();
    expect(within(progreso).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
    expect(within(progreso).getByText('Faltan por pagar: 0')).toBeInTheDocument();
  });

  test('estado cargos vuelve a primera pagina al cambiar el filtro y permite volver a todos', async () => {
    const filas = Array.from({ length: 25 }, (_, indice) => ({ _id: `cargo${indice}`, alumno: `atleta${indice}`, nombres: `Atleta ${indice}`, apellidos: 'QA',
      puede_ajustar: indice < 20,
      sede: { _id: 'norte', nombre: 'Norte' }, estado: indice < 20 ? 'pendiente' : 'pagado', saldo_pendiente: indice < 20 ? 30 : 0,
      modalidad: 'general', monto: 30, nota_interna: '', incidencias: [] }));
    const totales = { participantes: 25, generales: 25, personalizados: 0, no_aplica: 0, pendientes: 0,
      con_observaciones: 0, subtotal_calculado: 750, total_esperado: 750 };
    const publicada = { ...campania(1), estado: 'abierta', participantes: filas.map((item) => item.alumno), publicacion: totales };
    window.fetch.mockResolvedValue(json({ campania: publicada, filas, totales }));
    render(<CampaniaResumenDialog campania={publicada} onClose={jest.fn()} />);
    const tabla = await screen.findByRole('table', { name: 'Participantes del resumen' });
    expect(within(tabla).getAllByRole('row')).toHaveLength(6);
    expect(screen.getByText('1-5 de 25')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /next page|siguiente/i }));
    expect(within(tabla).getByRole('row', { name: /Atleta 5 QA/ })).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Estado' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Pendiente', exact: true }));
    expect(within(tabla).getByRole('row', { name: /Atleta 0 QA/ })).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Estado' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Todos los estados', exact: true }));
    expect(screen.getByText('1-5 de 25')).toBeInTheDocument();
  });
});

describe('Excel de cargos filtrados', () => {
  const filas = Array.from({ length: 10 }, (_, indice) => ({
    alumno: `atleta${indice}`, nombres: `Atleta ${indice}`, apellidos: 'QA',
    sede: { _id: indice === 7 ? 'sur' : 'norte', nombre: indice === 7 ? 'Sur' : 'Norte' },
    modalidad: indice === 8 ? 'general' : 'personalizado', monto: 30,
    saldo_pendiente: indice === 9 ? 0 : 30, estado: indice === 9 ? 'pagado' : 'pendiente',
    pago_en_revision: indice === 6, nota_interna: `Nota ${indice}`, incidencias: []
  }));
  const totales = { participantes: 10, generales: 1, personalizados: 9, no_aplica: 0, pendientes: 0,
    con_observaciones: 0, subtotal_calculado: 300, total_esperado: 300 };
  const publicada = { ...campania(1), estado: 'abierta', participantes: filas.map((fila) => fila.alumno), publicacion: totales };
  const abrir = async () => {
    window.fetch.mockImplementation(async (url) => ({ ok: true, json: async () => url.endsWith('/opciones')
      ? { sedes: [{ _id: 'norte', nombre: 'Norte' }, { _id: 'sur', nombre: 'Sur' }] }
      : { campania: publicada, filas, totales } }));
    render(<CampaniaResumenDialog campania={publicada} onClose={jest.fn()} />);
    await screen.findByRole('table', { name: 'Participantes del resumen' });
  };
  const seleccionar = async (label, opcion) => {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
    fireEvent.click(await screen.findByRole('option', { name: opcion, exact: true }));
  };

  test('exporta todas las paginas con los filtros combinados y valores numericos', async () => {
    await abrir();
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar atleta' }), { target: { value: ' atleta ' } });
    await seleccionar('Sede', 'Norte');
    await seleccionar('Condición', 'Personalizado');
    await seleccionar('Estado', 'Pendiente');
    expect(screen.getByText('1-5 de 6')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(exportToExcel).toHaveBeenCalledTimes(1));
    expect(exportToExcel).toHaveBeenCalledWith(
      filas.slice(0, 6).map((fila) => ({
        Atleta: `${fila.nombres} QA`, Sede: 'Norte', Condición: 'Personalizado', Importe: 30,
        Moneda: 'USD', 'Nota interna': fila.nota_interna, 'Saldo pendiente': 30, Estado: 'Pendiente'
      })), 'cargos_Viaje 1.xlsx', [], expect.objectContaining({ numberColumns: ['Importe', 'Saldo pendiente'] }));
    await seleccionar('Estado', 'En revisión');
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(exportToExcel).toHaveBeenCalledTimes(2));
    expect(exportToExcel.mock.calls[1][0]).toEqual([expect.objectContaining({ Atleta: 'Atleta 6 QA', Estado: 'En revisión' })]);
  });

  test('deshabilita la descarga sin coincidencias e informa errores con reintento', async () => {
    await abrir();
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar atleta' }), { target: { value: 'nadie' } });
    expect(screen.getByRole('button', { name: 'Descargar Excel' })).toBeDisabled();
    expect(exportToExcel).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar atleta' }), { target: { value: '' } });
    let rechazar;
    exportToExcel.mockImplementationOnce(() => new Promise((resolve, reject) => { rechazar = reject; }));
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    expect(screen.getByRole('button', { name: 'Descargando...' })).toBeDisabled();
    await act(async () => rechazar(new Error('Error de escritura')));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo descargar el Excel. Intenta nuevamente.');
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(exportToExcel).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('exporta una sola fila por representante y respeta el tipo de cobro', async () => {
    const atletas = filas.slice(0, 2).map((fila) => ({ ...fila, sede: 'norte', nombre_sede: 'Norte' }));
    const familiares = [{ ...filas[0], tipo_cobro: 'representante', representante_cobro: 'maria',
      nombre_representante: 'María QA', atletas_cubiertos: atletas },
    { ...filas[2], tipo_cobro: 'individual_sin_representante',
      atletas_cubiertos: [{ ...filas[2], sede: 'norte', nombre_sede: 'Norte' }] }];
    const totalesFamilia = { ...totales, participantes: 3, generales: 0, personalizados: 2,
      cobros: 2, representantes: 1, individuales: 1, subtotal_calculado: 60, total_esperado: 60 };
    const familiar = { ...publicada, nombre: 'Viaje / familiar', unidad_cobro: 'representante',
      participantes: filas.slice(0, 3).map((fila) => fila.alumno), publicacion: totalesFamilia };
    window.fetch.mockResolvedValue({ ok: true, json: async () => ({ campania: familiar, filas: familiares, totales: totalesFamilia }) });
    render(<CampaniaResumenDialog campania={familiar} onClose={jest.fn()} />);
    await screen.findByRole('table', { name: 'Participantes del resumen' });
    await seleccionar('Tipo de cobro', 'Representantes con varios atletas');
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(exportToExcel).toHaveBeenCalledTimes(1));
    expect(exportToExcel.mock.calls[0][0]).toEqual([{
      Responsable: 'María QA', 'Tipo de cobro': 'Cobro compartido', 'Atletas cubiertos': 'Atleta 0 QA / Atleta 1 QA',
      Sede: 'Norte', Condición: 'Personalizado', Importe: 30, Moneda: 'USD',
      'Nota interna': 'Nota 0', 'Saldo pendiente': 30, Estado: 'Pendiente'
    }]);
    expect(exportToExcel.mock.calls[0][1]).toBe('cargos_Viaje _ familiar.xlsx');
  });

  test('el archivo Excel conserva el fondo y texto de cada estado visible', async () => {
    const estados = [
      { estado: 'pendiente', saldo_pendiente: 30, label: 'Pendiente', colores: ['FFFFF3DC', 'FFB45309'] },
      { estado: 'abono', saldo_pendiente: 20, pago_en_revision: true, label: 'En revisión', colores: ['FFFFF6CC', 'FFB45309'] },
      { estado: 'abono', saldo_pendiente: 20, label: 'Abono', colores: ['FFEFE9E7', 'FF6D4C41'] },
      { estado: 'pagado', saldo_pendiente: 0, label: 'Pagado', colores: ['FFDFF7EA', 'FF0F7A4A'] },
      { estado: 'no_aplica', saldo_pendiente: 0, modalidad: 'no_aplica', monto: 0, label: 'No aplica', colores: ['FFE3F2FD', 'FF0288D1'] },
      { estado: 'no_aplica', saldo_pendiente: 0, modalidad: 'no_aplica', monto: 0, retirado: true, label: 'Retirado', colores: ['FFF1F5F9', 'FF64748B'] }
    ];
    const exportadas = estados.map((estado, indice) => ({ ...filas[indice], ...estado }));
    const totalesEstados = { ...totales, participantes: 6, generales: 0, personalizados: 4, no_aplica: 2,
      subtotal_calculado: 120, total_esperado: 120 };
    const actual = { ...publicada, participantes: exportadas.map((fila) => fila.alumno), publicacion: totalesEstados };
    window.fetch.mockResolvedValue({ ok: true, json: async () => ({ campania: actual, filas: exportadas, totales: totalesEstados }) });
    const ExcelJS = require('exceljs');
    let workbook;
    const addWorksheet = ExcelJS.Workbook.prototype.addWorksheet;
    const spyWorksheet = jest.spyOn(ExcelJS.Workbook.prototype, 'addWorksheet').mockImplementation(function (...args) {
      workbook = this;
      return addWorksheet.apply(this, args);
    });
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const createUrl = URL.createObjectURL;
    const revokeUrl = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:excel-cargos-qa');
    URL.revokeObjectURL = jest.fn();
    exportToExcel.mockImplementationOnce(jest.requireActual('../utils/exportExcel').exportToExcel);
    try {
      render(<CampaniaResumenDialog campania={actual} onClose={jest.fn()} />);
      await screen.findByRole('table', { name: 'Participantes del resumen' });
      fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
      await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
      const buffer = await workbook.xlsx.writeBuffer();
      spyWorksheet.mockRestore();
      const archivo = new ExcelJS.Workbook();
      await archivo.xlsx.load(buffer);
      const hoja = archivo.worksheets[0];
      const columnaEstado = hoja.getRow(1).values.indexOf('Estado');
      expect(hoja.rowCount).toBe(estados.length + 1);
      estados.forEach(({ label, colores: [fondo, texto] }, indice) => {
        const celda = hoja.getRow(indice + 2).getCell(columnaEstado);
        expect(celda.value).toBe(label);
        expect(celda.fill.fgColor.argb).toBe(fondo);
        expect(celda.font).toMatchObject({ bold: true, color: { argb: texto } });
      });
    } finally {
      spyWorksheet.mockRestore();
      click.mockRestore();
      URL.createObjectURL = createUrl;
      URL.revokeObjectURL = revokeUrl;
    }
  });
});

beforeEach(() => {
  exportToExcel.mockClear();
  cacheEstilos = createCache({ key: 'campanias-qa' });
  localStorage.clear();
  localStorage.setItem('token', 'qa');
  localStorage.setItem('rolActivo', 'admin');
  window.fetch = jest.fn().mockResolvedValue(responder([]));
  Object.defineProperty(window, 'crypto', { configurable: true,
    value: { randomUUID: jest.fn(() => '11000000-0000-4000-8000-000000000001') } });
});

afterEach(() => {
  cleanup();
  cacheEstilos.sheet.flush();
  window.fetch = originalFetch;
  if (originalCrypto) Object.defineProperty(window, 'crypto', originalCrypto);
  else delete window.crypto;
  localStorage.clear();
  jest.restoreAllMocks();
});

test('muestra estado vacio real, autentica y no solicita ni genera pagos', async () => {
  render(<CobrosAdicionales />);
  expect(await screen.findByText('Todavía no hay campañas')).toBeInTheDocument();
  expect(window.fetch).toHaveBeenCalledTimes(1);
  expect(window.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/campanias-cobro'), expect.objectContaining({
    headers: { Authorization: 'Bearer qa' }, signal: expect.any(AbortSignal), cache: 'no-store'
  }));
  expect(screen.queryByRole('button', { name: 'Actualizar' })).not.toBeInTheDocument();
  expect(screen.queryByText('Total confirmado')).not.toBeInTheDocument();
});

test.each([false, true])('ruta y listado de admin_dos separan consulta y gestion=%s', async (gestionar) => {
  localStorage.setItem('rolActivo', 'admin_dos');
  localStorage.setItem('usuario', JSON.stringify({ permisos: ['cobros_adicionales.view',
    ...(gestionar ? ['cobros_adicionales.manage'] : [])] }));
  window.fetch.mockResolvedValue(responder([campania(1)]));
  render(<MemoryRouter><ProtectedRoute allowedRoles={['admin', 'super_admin']} requiredPermissions={['cobros_adicionales.view']}>
    <CobrosAdicionales />
  </ProtectedRoute></MemoryRouter>);
  await screen.findByRole('table', { name: 'Campañas de cobros adicionales' });
  expect(screen.getByRole('button', { name: 'Resumen de Viaje 1' })).toBeEnabled();
  for (const nombre of ['Crear campaña', 'Editar Viaje 1', 'Eliminar Viaje 1', 'Seleccionar participantes de Viaje 1']) {
    if (gestionar) expect(screen.getByRole('button', { name: nombre })).toBeEnabled();
    else expect(screen.queryByRole('button', { name: nombre })).not.toBeInTheDocument();
  }
});

test.each([[true, 'Permite abonos'], [false, 'No permite abonos'], [undefined, 'Abonos: sin dato']])(
  'listado muestra abonos segun configuracion guardada: %s', async (permitirAbonos, etiqueta) => {
    window.fetch.mockResolvedValue(responder([{ ...campania(1), permitir_abonos: permitirAbonos }]));
    render(<CobrosAdicionales />);
    const tabla = await screen.findByRole('table', { name: 'Campañas de cobros adicionales' });
    expect(within(tabla).queryByRole('columnheader', { name: 'Abonos' })).not.toBeInTheDocument();
    const encabezados = within(tabla).getAllByRole('columnheader');
    const indiceMonto = encabezados.findIndex((encabezado) => encabezado.textContent === 'Monto general');
    const fila = within(tabla).getByRole('row', { name: /Viaje 1/ });
    expect(within(fila).getAllByRole('cell')[indiceMonto]).toHaveTextContent(etiqueta);
    expect(window.fetch).toHaveBeenCalledTimes(1);
  }
);

test('eliminar campana pide confirmacion con cancelar enfocado y cancelar no envia solicitudes', async () => {
  window.fetch.mockResolvedValue(responder([campania(1)]));
  render(<CobrosAdicionales />);
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar Viaje 1' }));
  const dialogo = screen.getByRole('alertdialog', { name: 'Eliminar campaña' });
  expect(within(dialogo).getByText('Viaje 1')).toBeInTheDocument();
  expect(dialogo).toHaveAccessibleDescription(/Esta acción es permanente/);
  await waitFor(() => expect(within(dialogo).getByRole('button', { name: 'Cancelar' })).toHaveFocus());
  fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(window.fetch).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Viaje 1')).toBeInTheDocument();
});

test('eliminar campana confirma una vez, bloquea cierre y actualiza solo la fila eliminada', async () => {
  let resolver;
  window.fetch.mockImplementation((url, options = {}) => options.method === 'DELETE'
    ? new Promise((resolve) => { resolver = resolve; }) : Promise.resolve(responder([campania(1), campania(2)])));
  render(<CobrosAdicionales />);
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar Viaje 1' }));
  const dialogo = screen.getByRole('alertdialog', { name: 'Eliminar campaña' });
  const confirmar = within(dialogo).getByRole('button', { name: 'Eliminar campaña' });
  fireEvent.click(confirmar);
  fireEvent.click(confirmar);
  expect(within(dialogo).getByRole('button', { name: 'Cancelar' })).toBeDisabled();
  expect(within(dialogo).getByRole('button', { name: 'Cerrar confirmación de eliminación' })).toBeDisabled();
  fireEvent.keyDown(dialogo, { key: 'Escape', code: 'Escape' });
  expect(dialogo).toBeInTheDocument();
  const eliminaciones = window.fetch.mock.calls.filter(([, options]) => options?.method === 'DELETE');
  expect(eliminaciones).toHaveLength(1);
  expect(eliminaciones[0]).toEqual([expect.stringContaining('/api/campanias-cobro/1'), expect.objectContaining({
    method: 'DELETE', headers: { Authorization: 'Bearer qa', 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: 0 }), cache: 'no-store', signal: expect.any(AbortSignal)
  })]);
  await act(async () => resolver({ ok: true, json: async () => ({ eliminada: '1' }) }));
  expect(await screen.findByText('Campaña eliminada')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  const tabla = screen.getByRole('table', { name: 'Campañas de cobros adicionales' });
  expect(within(tabla).queryByText('Viaje 1')).not.toBeInTheDocument();
  expect(within(tabla).getByText('Viaje 2')).toBeInTheDocument();
});

test.each([
  [false, { error: 'Otro administrador cambió la campaña.' }, 'Otro administrador cambió la campaña.'],
  [true, { eliminada: 'otra' }, 'No se pudo verificar la eliminación.']
])('eliminar campana conserva la fila ante error o respuesta inconsistente: %s', async (ok, respuesta, mensaje) => {
  window.fetch.mockImplementation(async (url, options = {}) => options.method === 'DELETE'
    ? { ok, json: async () => respuesta } : responder([campania(1)]));
  render(<CobrosAdicionales />);
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar Viaje 1' }));
  const dialogo = screen.getByRole('alertdialog', { name: 'Eliminar campaña' });
  fireEvent.click(within(dialogo).getByRole('button', { name: 'Eliminar campaña' }));
  expect(await within(dialogo).findByRole('alert')).toHaveTextContent(mensaje);
  expect(within(dialogo).getByRole('button', { name: 'Cancelar' })).toBeEnabled();
  expect(within(screen.getByRole('table', { hidden: true })).getByText('Viaje 1')).toBeInTheDocument();
  expect(screen.queryByText('Campaña eliminada')).not.toBeInTheDocument();
});

test('eliminar campana solo se ofrece para borradores con version disponible', async () => {
  window.fetch.mockResolvedValue(responder([campania(1), { ...campania(2), estado: 'abierta' },
    { ...campania(3), estado: 'cerrada' }, { ...campania(4), estado: 'cancelada' }, { ...campania(5), __v: undefined }]));
  render(<CobrosAdicionales />);
  expect(await screen.findByRole('button', { name: 'Eliminar Viaje 1' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Eliminar Viaje 2' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Eliminar Viaje 3' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Eliminar Viaje 4' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Eliminar Viaje 5' })).toBeDisabled();
});

test('resumen consulta el borrador guardado y no permite publicar ni generar cargos', async () => {
  const borrador = { ...campania(1), participantes: ['atleta-1'] };
  window.fetch.mockImplementation(async (url) => url.endsWith('/resumen') ? { ok: true, json: async () => ({ campania: borrador,
    totales: { participantes: 1, generales: 1, personalizados: 0, no_aplica: 0, pendientes: 0, con_observaciones: 0, subtotal_calculado: 30, total_esperado: 30 },
    filas: [{ alumno: 'atleta-1', nombres: 'Ana', apellidos: 'QA', sede: borrador.sedes[0], modalidad: 'general', monto: 30, nota_interna: '', incidencias: [] }] }) }
    : responder([borrador]));
  render(<CobrosAdicionales />);
  fireEvent.click(await screen.findByRole('button', { name: 'Resumen de Viaje 1' }));
  const dialogo = await screen.findByRole('dialog', { name: 'Resumen previo a publicar' });
  expect(await within(dialogo).findByText('Ana QA')).toBeInTheDocument();
  expect(within(dialogo).getByRole('group', { name: 'Total a recaudar' })).toHaveTextContent(/USD.*30,00/);
  expect(within(dialogo).queryByRole('button', { name: /^Publicar/ })).not.toBeInTheDocument();
  expect(window.fetch).toHaveBeenCalledWith(expect.stringContaining('/1/resumen'), expect.objectContaining({
    headers: { Authorization: 'Bearer qa' }, cache: 'no-store', signal: expect.any(AbortSignal)
  }));
  expect(window.fetch.mock.calls.every(([, options]) => !options?.method || options.method === 'GET')).toBe(true);
});

test('volver a entrar consulta de nuevo y muestra los datos recientes', async () => {
  window.fetch.mockResolvedValueOnce(responder([campania(1)]))
    .mockResolvedValueOnce(responder([campania(2)]));
  const { unmount } = render(<CobrosAdicionales />);
  expect(await screen.findByText('Viaje 1')).toBeInTheDocument();
  unmount();
  render(<CobrosAdicionales />);
  expect(await screen.findByText('Viaje 2')).toBeInTheDocument();
  expect(screen.queryByText('Viaje 1')).not.toBeInTheDocument();
  expect(window.fetch).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('button', { name: 'Actualizar' })).not.toBeInTheDocument();
});

test('error de servidor permite reintentar sin confundirlo con una lista vacia', async () => {
  window.fetch.mockResolvedValueOnce({ ok: false, status: 500 });
  render(<CobrosAdicionales />);
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron cargar');
  expect(screen.queryByText('Todavía no hay campañas')).not.toBeInTheDocument();
  userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByText('Todavía no hay campañas')).toBeInTheDocument();
});

test('busqueda sin acentos y paginacion filtran antes de mostrar filas', async () => {
  const campanias = Array.from({ length: 12 }, (_, indice) => campania(indice + 1));
  campanias[0].nombre = 'Reinscripcion especial';
  window.fetch.mockResolvedValue(responder(campanias));
  render(<CobrosAdicionales />);
  expect(await screen.findByText('Reinscripcion especial')).toBeInTheDocument();
  expect(screen.queryByText('Viaje 11')).not.toBeInTheDocument();
  userEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
  expect(screen.getByText('Viaje 11')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Buscar campaña'), { target: { value: 'REINSCRIPCIÓN' } });
  expect(screen.getByText('Reinscripcion especial')).toBeInTheDocument();
  expect(screen.getByText('1 campaña')).toBeInTheDocument();
  expect(screen.queryByText('Viaje 11')).not.toBeInTheDocument();
});

test('estado y sede no se mezclan entre resultados', async () => {
  const abierta = { ...campania(2), estado: 'abierta', sedes: [{ _id: 'sur', nombre: 'Sur' }] };
  window.fetch.mockResolvedValue(responder([campania(1), abierta]));
  render(<CobrosAdicionales />);
  await screen.findByText('Viaje 1');
  userEvent.click(screen.getByRole('combobox', { name: 'Estado' }));
  userEvent.click(screen.getByRole('option', { name: 'Abierta' }));
  expect(screen.queryByText('Viaje 1')).not.toBeInTheDocument();
  expect(screen.getByText('Viaje 2')).toBeInTheDocument();
  userEvent.click(screen.getByRole('combobox', { name: 'Sede' }));
  userEvent.click(screen.getByRole('option', { name: 'Norte' }));
  expect(screen.getByText('No hay campañas que coincidan con los filtros.')).toBeInTheDocument();
});

test('rechaza respuestas financieras invalidas y cancela la consulta al salir', async () => {
  window.fetch.mockResolvedValue(responder([{ ...campania(1), monto_general: 'invalido' }]));
  const { unmount } = render(<CobrosAdicionales />);
  expect(await screen.findByRole('alert')).toHaveTextContent('no es válida');
  const signal = window.fetch.mock.calls[0][1].signal;
  unmount();
  expect(signal.aborted).toBe(true);
});

test.each(['usuario', 'asistente', 'entrenador'])('la ruta no concede acceso a %s mediante otros permisos', async (rol) => {
  localStorage.setItem('rolActivo', rol);
  localStorage.setItem('permisos', JSON.stringify(['conciliacion.manage']));
  render(<MemoryRouter><ProtectedRoute allowedRoles={['admin', 'super_admin']}><CobrosAdicionales /></ProtectedRoute></MemoryRouter>);
  await waitFor(() => expect(window.fetch).not.toHaveBeenCalled());
  expect(screen.queryByRole('heading', { name: 'Cobros adicionales' })).not.toBeInTheDocument();
});

describe('formulario de borrador', () => {
  const opciones = { moneda: 'USD', sedes: [{ _id: 'norte', nombre: 'Norte' }, { _id: 'sur', nombre: 'Sur' }] };
  let guardadas;
  let peticiones;
  beforeEach(() => {
    guardadas = [];
    peticiones = [];
    window.fetch.mockImplementation(async (url, options = {}) => {
      if (url.endsWith('/opciones')) return { ok: true, json: async () => opciones };
      if (options.method) {
        const body = JSON.parse(options.body);
        peticiones.push({ method: options.method, body });
        const registro = { ...campania(1), ...body, monto_general: body.modalidad_monto === 'por_sede' ? null : Number(body.monto_general),
          montos_por_sede: (body.montos_por_sede || []).map((item) => ({ ...item, monto: Number(item.monto) })),
          sedes: opciones.sedes.filter((sede) => body.sedes.includes(sede._id)), __v: options.method === 'PATCH' ? 1 : 0 };
        guardadas = [registro];
        return { ok: true, json: async () => ({ campania: registro }) };
      }
      return responder(guardadas);
    });
  });
  const abrir = async () => {
    render(<CobrosAdicionales />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Crear campaña' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Crear campaña' }));
    await waitFor(() => expect(screen.getByLabelText('Moneda de la academia')).toHaveTextContent('USD'));
  };
  const completar = async () => {
    fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: 'Viaje nuevo' } });
    fireEvent.change(screen.getByLabelText(/^Monto general/), { target: { value: '30,50' } });
    fireEvent.mouseDown(screen.getByLabelText(/^Sedes participantes/, { selector: 'input' }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Norte' }));
    fireEvent.keyDown(screen.getByLabelText(/^Sedes participantes/, { selector: 'input' }), { key: 'Escape' });
  };
  const alternarSur = async () => {
    fireEvent.mouseDown(screen.getByLabelText(/^Sedes participantes/, { selector: 'input' }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Sur' }));
    fireEvent.keyDown(screen.getByLabelText(/^Sedes participantes/, { selector: 'input' }), { key: 'Escape' });
  };

  const prepararFlujo = () => {
    let actual = null;
    let fallo = null;
    const atletas = ['Ana', 'Bruno'].map((nombre) => ({ _id: nombre.toLowerCase(), nombres: nombre, apellidos: 'QA',
      disponible: true, sede: opciones.sedes[0], categoria: 'Infantil' }));
    window.fetch.mockImplementation(async (url, options = {}) => {
      if (url.endsWith('/opciones')) return { ok: true, json: async () => opciones };
      const body = options.body ? JSON.parse(options.body) : null;
      if (body) peticiones.push({ method: options.method, body });
      if (fallo?.metodo === (options.method || 'GET')) {
        const respuesta = fallo;
        fallo = null;
        return { ok: respuesta.ok, status: 409, json: async () => respuesta.data };
      }
      if (options.method === 'POST' || options.method === 'PATCH') {
        actual = { ...campania(1), ...actual, ...body, monto_general: Number(body.monto_general),
          sedes: opciones.sedes.filter((item) => body.sedes.includes(item._id)),
          participantes: actual?.participantes || ['ana', 'bruno'], condiciones_participantes: actual?.condiciones_participantes || [],
          __v: options.method === 'POST' ? 0 : actual.__v + 1 };
      } else if (options.method === 'PUT') {
        actual = { ...actual, participantes: body.participantes, __v: actual.__v + 1,
          condiciones_participantes: body.condiciones_participantes
            || actual.condiciones_participantes.filter((item) => body.participantes.includes(item.alumno)) };
      }
      if (options.method) return { ok: true, json: async () => ({ campania: actual }) };
      if (url.endsWith('/participantes')) return { ok: true, json: async () => ({ campania: actual, atletas }) };
      if (url.endsWith('/resumen')) {
        const filas = actual.participantes.map((alumno) => {
          const atleta = atletas.find((item) => item._id === alumno);
          const condicion = actual.condiciones_participantes.find((item) => item.alumno === alumno);
          return { alumno, nombres: atleta.nombres, apellidos: atleta.apellidos, sede: atleta.sede,
            modalidad: condicion?.modalidad || 'general', nota_interna: condicion?.nota_interna || '', incidencias: [],
            monto: condicion?.modalidad === 'no_aplica' ? 0 : condicion?.monto ?? actual.monto_general };
        });
        const total = filas.reduce((suma, fila) => suma + Math.round(fila.monto * 100), 0) / 100;
        return { ok: true, json: async () => ({ campania: actual, filas, totales: { participantes: filas.length,
          generales: filas.filter((fila) => fila.modalidad === 'general').length,
          personalizados: filas.filter((fila) => fila.modalidad === 'personalizado').length,
          no_aplica: filas.filter((fila) => fila.modalidad === 'no_aplica').length, pendientes: 0, con_observaciones: 0,
          subtotal_calculado: total, total_esperado: total } }) };
      }
      return responder(actual ? [actual] : []);
    });
    return { actual: () => actual, fallar: (metodo, data = { error: 'Conflicto QA. Intenta nuevamente.' }, ok = false) => { fallo = { metodo, data, ok }; } };
  };
  const avanzarAParticipantes = async () => {
    await abrir();
    await completar();
    const dialogo = screen.getByRole('dialog', { name: 'Crear campaña', exact: true });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(await screen.findByRole('checkbox', { name: 'Seleccionar Ana QA' })).toBeChecked();
    return dialogo;
  };

  test('creacion guiada avanza con seleccion automatica sin escribir otra vez y termina como borrador', async () => {
    const flujo = prepararFlujo();
    await avanzarAParticipantes();
    expect(within(screen.getByRole('list', { name: 'Pasos de creación' })).getAllByRole('listitem')[1]).toHaveAttribute('aria-current', 'step');
    fireEvent.click(screen.getByRole('button', { name: 'Ver resumen' }));
    expect(await screen.findByRole('group', { name: 'Total a recaudar' })).toHaveTextContent(/USD.*61,00/);
    expect(screen.queryByRole('button', { name: /^Publicar/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('status', { name: 'Confirmación de guardado' })).toHaveTextContent('Borrador guardado');
    expect(peticiones.map((item) => item.method)).toEqual(['POST']);
    expect(flujo.actual().estado).toBe('borrador');
  });

  test('creacion guiada guarda personalizados y No aplica antes de consultar el resumen', async () => {
    const flujo = prepararFlujo();
    await avanzarAParticipantes();
    fireEvent.click(screen.getByRole('button', { name: 'Condiciones de Ana QA' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Condición de Ana QA' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Monto personalizado' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Monto de Ana QA' }), { target: { value: '12,50' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Nota interna de Ana QA' }), { target: { value: ' Acuerdo QA ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Condiciones de Bruno QA' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Condición de Bruno QA' }));
    fireEvent.click(await screen.findByRole('option', { name: 'No aplica', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Ver resumen' }));
    expect(await screen.findByRole('group', { name: 'Total a recaudar' })).toHaveTextContent(/USD.*12,50/);
    expect(screen.getByText('Acuerdo QA')).toBeInTheDocument();
    expect(flujo.actual().__v).toBe(1);
    expect(peticiones[1]).toEqual({ method: 'PUT', body: { participantes: ['ana', 'bruno'], version: 0,
      condiciones_participantes: [{ alumno: 'ana', modalidad: 'personalizado', monto: 12.5, nota_interna: 'Acuerdo QA' },
        { alumno: 'bruno', modalidad: 'no_aplica', nota_interna: '' }] } });
    expect(window.fetch.mock.calls.map(([url, options]) => options?.method || url.split('/').pop()).slice(-2)).toEqual(['PUT', 'resumen']);
  });

  test('creacion guiada permite guardar borrador en participantes y reabrir fuera del flujo', async () => {
    prepararFlujo();
    await avanzarAParticipantes();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar Bruno QA' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }));
    expect(await screen.findByText('Borrador guardado')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(window.fetch.mock.calls.some(([url]) => url.endsWith('/resumen'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar participantes de Viaje nuevo' }));
    expect(await screen.findByRole('checkbox', { name: 'Seleccionar Bruno QA' })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Guardar selección' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Ver resumen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Pasos de creación' })).not.toBeInTheDocument();
  });

  test('creacion guiada vuelve a datos conservando seleccion y usa versiones actuales sin otro POST', async () => {
    const flujo = prepararFlujo();
    const dialogo = await avanzarAParticipantes();
    expect(screen.getByRole('dialog', { name: 'Participantes', exact: true })).toBe(dialogo);
    fireEvent.click(screen.getByRole('button', { name: 'Ver resumen' }));
    await screen.findByRole('group', { name: 'Total a recaudar' });
    expect(screen.getByRole('dialog', { name: 'Resumen previo a publicar' })).toBe(dialogo);
    fireEvent.click(screen.getByRole('button', { name: 'Volver a participantes' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Seleccionar Ana QA' }));
    expect(screen.getByRole('dialog', { name: 'Participantes', exact: true })).toBe(dialogo);
    fireEvent.click(screen.getByRole('button', { name: 'Volver a datos' }));
    expect(await screen.findByRole('textbox', { name: /^Nombre/ })).toHaveValue('Viaje nuevo');
    expect(screen.getByRole('dialog', { name: 'Crear campaña', exact: true })).toBe(dialogo);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continuar' })).toBeEnabled());
    fireEvent.change(screen.getByRole('textbox', { name: /^Monto general/ }), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(await screen.findByRole('checkbox', { name: 'Seleccionar Ana QA' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Ver resumen' }));
    expect(await screen.findByRole('group', { name: 'Total a recaudar' })).toHaveTextContent(/USD.*40,00/);
    expect(peticiones.map((item) => item.method)).toEqual(['POST', 'PUT', 'PATCH']);
    expect(peticiones[2].body.version).toBe(1);
    expect(flujo.actual().__v).toBe(2);
    expect(flujo.actual().participantes).toEqual(['bruno']);
  });

  test('creacion guiada Escape delega al paso actual y confirma descartar cambios sin borrar el borrador', async () => {
    const flujo = prepararFlujo();
    const dialogo = await avanzarAParticipantes();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar Bruno QA' }));
    fireEvent.keyDown(dialogo, { key: 'Escape', code: 'Escape' });
    const confirmacion = await screen.findByRole('dialog', { name: 'Descartar selección sin guardar' });
    fireEvent.click(within(confirmacion).getByRole('button', { name: 'Seguir seleccionando' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Descartar selección sin guardar' })).not.toBeInTheDocument());
    expect(screen.getByRole('dialog', { name: 'Participantes', exact: true })).toBe(dialogo);
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Bruno QA' })).not.toBeChecked();
    fireEvent.keyDown(dialogo, { key: 'Escape', code: 'Escape' });
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Descartar selección sin guardar' })).getByRole('button', { name: 'Descartar cambios' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(flujo.actual().participantes).toEqual(['ana', 'bruno']);
    expect(peticiones.map((item) => item.method)).toEqual(['POST']);
  });

  test('creacion guiada error de creacion mantiene datos y reintenta con la misma solicitud', async () => {
    const flujo = prepararFlujo();
    await abrir();
    await completar();
    flujo.fallar('POST');
    const continuar = screen.getByRole('button', { name: 'Continuar' });
    fireEvent.click(continuar);
    fireEvent.click(continuar);
    expect(await screen.findByRole('alert')).toHaveTextContent('Conflicto QA');
    expect(screen.getByRole('textbox', { name: /^Nombre/ })).toHaveValue('Viaje nuevo');
    expect(peticiones).toHaveLength(1);
    expect(window.fetch.mock.calls.some(([url]) => url.endsWith('/participantes'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    await screen.findByRole('checkbox', { name: 'Seleccionar Ana QA' });
    expect(peticiones[0].body.solicitud_id).toBe(peticiones[1].body.solicitud_id);
  });

  test('creacion guiada error de seleccion no abre resumen ni pierde cambios y permite reintentar', async () => {
    const flujo = prepararFlujo();
    await avanzarAParticipantes();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar Bruno QA' }));
    flujo.fallar('PUT');
    fireEvent.click(screen.getByRole('button', { name: 'Ver resumen' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Conflicto QA');
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Bruno QA' })).not.toBeChecked();
    expect(window.fetch.mock.calls.some(([url]) => url.endsWith('/resumen'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Ver resumen' }));
    expect(await screen.findByRole('group', { name: 'Total a recaudar' })).toHaveTextContent(/USD.*30,50/);
    expect(peticiones.filter((item) => item.method === 'PUT').map((item) => item.body.version)).toEqual([0, 0]);
  });

  test('creacion guiada respuesta de guardado no verificable impide avanzar', async () => {
    const flujo = prepararFlujo();
    await avanzarAParticipantes();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar Bruno QA' }));
    flujo.fallar('PUT', { campania: flujo.actual() }, true);
    fireEvent.click(screen.getByRole('button', { name: 'Ver resumen' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo verificar el guardado');
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Bruno QA' })).not.toBeChecked();
    expect(window.fetch.mock.calls.some(([url]) => url.endsWith('/resumen'))).toBe(false);
  });

  test('creacion guiada error al cargar participantes bloquea avance y reintenta sin crear otra campana', async () => {
    const flujo = prepararFlujo();
    await abrir();
    await completar();
    flujo.fallar('GET');
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Conflicto QA');
    expect(screen.getByRole('button', { name: 'Ver resumen' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await screen.findByRole('checkbox', { name: 'Seleccionar Ana QA' });
    expect(peticiones.map((item) => item.method)).toEqual(['POST']);
  });

  test('creacion guiada permite revisar una seleccion vacia sin generar importes ni publicar', async () => {
    prepararFlujo();
    await avanzarAParticipantes();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar página actual' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ver resumen' }));
    expect(await screen.findByRole('group', { name: 'Total a recaudar' })).toHaveTextContent(/USD.*0,00/);
    expect(screen.getByRole('group', { name: 'Participantes' })).toHaveTextContent('0');
    expect(peticiones[1].body.participantes).toEqual([]);
    expect(peticiones.map((item) => item.method)).toEqual(['POST', 'PUT']);
  });

  test('crea borrador sin publicar, usa moneda configurada y lo muestra en el listado', async () => {
    await abrir();
    await completar();
    const abonos = screen.getByRole('switch', { name: 'Permitir abonos individuales' });
    expect(abonos).not.toBeChecked();
    fireEvent.click(abonos);
    expect(abonos).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }));
    expect(await screen.findByText('Campaña creada')).toBeInTheDocument();
    expect(screen.getAllByText('Viaje nuevo')).toHaveLength(2);
    expect(peticiones).toEqual([{ method: 'POST', body: expect.objectContaining({ nombre: 'Viaje nuevo', monto_general: '30.50',
      moneda: 'USD', sedes: ['norte'], permitir_abonos: true, solicitud_id: '11000000-0000-4000-8000-000000000001' }) }]);
    expect(peticiones[0].body.estado).toBeUndefined();
  });

  test('la notificacion puede cerrarse sin quitar la campana del listado', async () => {
    await abrir();
    await completar();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }));
    expect(await screen.findByRole('status', { name: 'Confirmación de guardado' })).toHaveTextContent('Viaje nuevo');
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar notificación' }));
    expect(screen.queryByRole('status', { name: 'Confirmación de guardado' })).not.toBeInTheDocument();
    expect(screen.getByText('Viaje nuevo')).toBeInTheDocument();
    expect(peticiones).toHaveLength(1);
  });

  test('la notificacion se cierra automaticamente a los seis segundos', async () => {
    jest.useFakeTimers();
    try {
      await abrir();
      await completar();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }));
      expect(await screen.findByRole('status', { name: 'Confirmación de guardado' })).toHaveTextContent('Campaña creada');
      act(() => jest.advanceTimersByTime(6000));
      expect(screen.queryByRole('status', { name: 'Confirmación de guardado' })).not.toBeInTheDocument();
      expect(peticiones).toHaveLength(1);
    } finally {
      act(() => jest.runOnlyPendingTimers());
      jest.useRealTimers();
    }
  });

  test('organiza el formulario por decisiones y permite cerrar sin cambios', async () => {
    await abrir();
    expect(screen.getAllByRole('heading', { level: 3 }).map((titulo) => titulo.textContent))
      .toEqual(['Datos de la campaña', 'Sedes e importes', 'Condiciones de pago']);
    expect(screen.getByRole('region', { name: 'Sedes e importes' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Nombre/ })).toHaveAttribute('type', 'text');
    expect(screen.getByRole('textbox', { name: 'Descripción pública' })).toHaveAttribute('type', 'text');
    expect(screen.queryByRole('textbox', { name: 'Moneda de la academia' })).not.toBeInTheDocument();
    expect(screen.getByText('Borrador', { exact: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar formulario' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Crear campaña' })).not.toBeInTheDocument());
    expect(peticiones).toHaveLength(0);
  });

  test('valida campos requeridos antes de enviar y enfoca el primer error', async () => {
    await abrir();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }));
    expect(await screen.findByText('Indica un nombre de hasta 150 caracteres.')).toBeInTheDocument();
    expect(screen.getByText('Selecciona al menos una sede disponible.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('textbox', { name: /^Nombre/ })).toHaveFocus());
    expect(peticiones).toHaveLength(0);
  });

  test('cancelar con cambios pide confirmacion y conserva el formulario al seguir editando', async () => {
    await abrir();
    await completar();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(await screen.findByRole('dialog', { name: 'Descartar cambios' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Descartar cambios' })).not.toBeInTheDocument());
    expect(screen.getByRole('textbox', { name: /^Nombre/ })).toHaveValue('Viaje nuevo');
    expect(peticiones).toHaveLength(0);
  });

  test('edita el borrador y envia su version sin crear otra campana', async () => {
    guardadas = [campania(1)];
    render(<CobrosAdicionales />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Viaje 1' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeEnabled());
    fireEvent.change(screen.getByRole('textbox', { name: /^Nombre/ }), { target: { value: 'Viaje editado' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }));
    expect(await screen.findByText('Cambios guardados')).toBeInTheDocument();
    expect(peticiones[0]).toMatchObject({ method: 'PATCH', body: { nombre: 'Viaje editado', version: 0 } });
    expect(peticiones[0].body.solicitud_id).toBeUndefined();
  });

  test('bloquea doble envio y conserva datos y clave al reintentar tras un error', async () => {
    const original = window.fetch.getMockImplementation();
    let primera = true;
    let finalizar;
    const pendiente = new Promise((resolve) => { finalizar = resolve; });
    window.fetch.mockImplementation((url, options = {}) => {
      if (options.method && primera) {
        primera = false;
        return pendiente;
      }
      return original(url, options);
    });
    await abrir();
    await completar();
    fireEvent.submit(screen.getByRole('form', { name: 'Datos del borrador' }));
    fireEvent.submit(screen.getByRole('form', { name: 'Datos del borrador' }));
    expect(window.fetch.mock.calls.filter((call) => call[1]?.method)).toHaveLength(1);
    await act(async () => finalizar({ ok: false, json: async () => ({ error: 'Error temporal de guardado' }) }));
    expect(await screen.findByText('Error temporal de guardado')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Nombre/ })).toHaveValue('Viaje nuevo');
    expect(screen.getByRole('textbox', { name: /^Monto general/ })).toHaveValue('30,50');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }));
    expect(await screen.findByText('Campaña creada')).toBeInTheDocument();
    const escrituras = window.fetch.mock.calls.filter((call) => call[1]?.method).map((call) => JSON.parse(call[1].body));
    expect(escrituras).toHaveLength(2);
    expect(escrituras[0].solicitud_id).toBe(escrituras[1].solicitud_id);
  });

  test('un fallo al cargar opciones impide guardar y permite recuperarlas', async () => {
    const original = window.fetch.getMockImplementation();
    let fallar = true;
    window.fetch.mockImplementation((url, options) => url.endsWith('/opciones') && fallar
      ? Promise.resolve({ ok: false }) : original(url, options));
    render(<CobrosAdicionales />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Crear campaña' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Crear campaña' }));
    expect(await screen.findByText('No se pudieron cargar las sedes y la moneda de la academia.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeDisabled();
    fallar = false;
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeEnabled());
    expect(peticiones).toHaveLength(0);
  });

  test('guarda dos montos por sede, los muestra y permite reabrirlos para editar', async () => {
    await abrir();
    await completar();
    fireEvent.click(screen.getByRole('button', { name: 'Monto por sede', exact: true }));
    await alternarSur();
    fireEvent.change(screen.getByRole('textbox', { name: /^Monto de Norte/ }), { target: { value: '30,50' } });
    fireEvent.change(screen.getByRole('textbox', { name: /^Monto de Sur/ }), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }));
    expect(await screen.findByText('Campaña creada')).toBeInTheDocument();
    expect(screen.getByText(/Norte:.*30,50/)).toBeInTheDocument();
    expect(screen.getByText(/Sur:.*25,00/)).toBeInTheDocument();
    expect(peticiones[0].body).toMatchObject({ modalidad_monto: 'por_sede', monto_general: null,
      montos_por_sede: [{ sede: 'norte', monto: '30.50' }, { sede: 'sur', monto: '25' }] });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Crear campaña' })).not.toBeInTheDocument());
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Viaje nuevo' }));
    expect(await screen.findByRole('textbox', { name: /^Monto de Norte/ })).toHaveValue('30.5');
    expect(screen.getByRole('textbox', { name: /^Monto de Sur/ })).toHaveValue('25');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeEnabled());
    fireEvent.change(screen.getByRole('textbox', { name: /^Monto de Norte/ }), { target: { value: '32' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }));
    expect(await screen.findByText('Cambios guardados')).toBeInTheDocument();
    expect(peticiones[1]).toMatchObject({ method: 'PATCH', body: { version: 0, modalidad_monto: 'por_sede',
      monto_general: null, montos_por_sede: [{ sede: 'norte', monto: '32' }, { sede: 'sur', monto: '25' }] } });
  });

  test('no copia el monto unico ni guarda si falta el importe de una sede', async () => {
    await abrir();
    await completar();
    fireEvent.click(screen.getByRole('button', { name: 'Monto por sede', exact: true }));
    expect(screen.getByRole('textbox', { name: /^Monto de Norte/ })).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }));
    expect(await screen.findByText('Indica un monto mayor que cero, con hasta dos decimales.')).toBeInTheDocument();
    expect(peticiones).toHaveLength(0);
  });

  test('volver a monto unico conserva el valor y no envia importes por sede ocultos', async () => {
    await abrir();
    await completar();
    fireEvent.click(screen.getByRole('button', { name: 'Monto por sede', exact: true }));
    fireEvent.change(screen.getByRole('textbox', { name: /^Monto de Norte/ }), { target: { value: '99' } });
    fireEvent.click(screen.getByRole('button', { name: 'Monto único', exact: true }));
    expect(screen.getByRole('textbox', { name: /^Monto general/ })).toHaveValue('30,50');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }));
    expect(await screen.findByText('Campaña creada')).toBeInTheDocument();
    expect(peticiones[0].body).toMatchObject({ modalidad_monto: 'unico', monto_general: '30.50', montos_por_sede: [] });
  });

  test('quitar una sede excluye su importe del guardado', async () => {
    await abrir();
    await completar();
    fireEvent.click(screen.getByRole('button', { name: 'Monto por sede', exact: true }));
    await alternarSur();
    fireEvent.change(screen.getByRole('textbox', { name: /^Monto de Norte/ }), { target: { value: '30' } });
    fireEvent.change(screen.getByRole('textbox', { name: /^Monto de Sur/ }), { target: { value: '25' } });
    await alternarSur();
    expect(screen.queryByRole('textbox', { name: /^Monto de Sur/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }));
    expect(await screen.findByText('Campaña creada')).toBeInTheDocument();
    expect(peticiones[0].body).toMatchObject({ sedes: ['norte'], montos_por_sede: [{ sede: 'norte', monto: '30' }] });
  });
});

describe('resumen previo', () => {
  let data;
  beforeEach(() => {
    data = { campania: { ...campania(1), participantes: ['atleta-1', 'atleta-2', 'atleta-3'], __v: 6 },
      totales: { participantes: 3, generales: 1, personalizados: 1, no_aplica: 1, pendientes: 0, con_observaciones: 0,
        subtotal_calculado: 42.5, total_esperado: 42.5 },
      filas: [
        { alumno: 'atleta-1', nombres: 'Ana', apellidos: 'QA', sede: { _id: 'norte', nombre: 'Norte' }, modalidad: 'general', monto: 30, nota_interna: '', incidencias: [] },
        { alumno: 'atleta-2', nombres: 'Maria', apellidos: 'QA', sede: { _id: 'norte', nombre: 'Norte' }, modalidad: 'personalizado', monto: 12.5, nota_interna: 'Acuerdo privado', incidencias: [] },
        { alumno: 'atleta-3', nombres: 'Sofia', apellidos: 'QA', sede: { _id: 'norte', nombre: 'Norte' }, modalidad: 'no_aplica', monto: 0, nota_interna: 'Exonerada', incidencias: [] }
      ] };
    window.fetch.mockImplementation(async () => ({ ok: true, json: async () => data }));
  });
  const abrir = async () => {
    const onClose = jest.fn();
    const onRevisar = jest.fn();
    const view = render(<CampaniaResumenDialog campania={campania(1)} onClose={onClose} onRevisar={onRevisar} />);
    await screen.findByRole('group', { name: 'Total a recaudar' });
    return { ...view, onClose, onRevisar };
  };
  test('resumen previo muestra excepciones y notas y filtra sin alterar el total global', async () => {
    await abrir();
    expect(screen.getByRole('group', { name: 'Participantes' })).toHaveTextContent('3');
    expect(screen.queryByRole('group', { name: 'Con tarifa de campaña' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('group', { name: 'Total a recaudar' })).toHaveLength(1);
    expect(screen.getByRole('group', { name: 'Total a recaudar' })).toHaveTextContent(/USD.*42,50/);
    expect(screen.getByRole('group', { name: 'Total a recaudar' })).not.toHaveTextContent('atleta');
    expect(screen.queryByRole('group', { name: 'Monto de campaña' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'No aplica' })).toHaveTextContent('1');
    expect(screen.getByText('Acuerdo privado')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Condición' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Personalizado', exact: true }));
    const tabla = screen.getByRole('table', { name: 'Participantes del resumen' });
    expect(within(tabla).getByText('Maria QA')).toBeInTheDocument();
    expect(within(tabla).queryByText('Ana QA')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Total a recaudar' })).toHaveTextContent(/USD.*42,50/);
    expect(window.fetch).toHaveBeenCalledTimes(1);
  });
  test('resumen previo muestra importe faltante y subtotal sin presentar cero como total esperado', async () => {
    data.filas[0].monto = null;
    data.filas[0].incidencias = ['Sede sin tarifa.'];
    data.totales = { ...data.totales, pendientes: 1, con_observaciones: 1, subtotal_calculado: 12.5, total_esperado: null };
    await abrir();
    expect(screen.getByRole('group', { name: 'Total a recaudar' })).toHaveTextContent('Pendiente de revisar');
    expect(screen.getByRole('group', { name: 'Total a recaudar' })).toHaveTextContent(/Subtotal calculable: USD.*12,50/);
    expect(screen.getByRole('alert')).toHaveTextContent('1 con importe pendiente');
    expect(screen.getByText('Sede sin tarifa.')).toBeInTheDocument();
    expect(screen.getByText('Por revisar')).toBeInTheDocument();
  });
  test('resumen previo usa todos los participantes para total aunque pagine o busque', async () => {
    data.filas = Array.from({ length: 12 }, (_, indice) => ({ ...data.filas[0], alumno: `atleta-${indice + 1}`, nombres: `Ana ${indice + 1}` }));
    data.campania.participantes = data.filas.map((fila) => fila.alumno);
    data.totales = { participantes: 12, generales: 12, personalizados: 0, no_aplica: 0, pendientes: 0, con_observaciones: 0, subtotal_calculado: 360, total_esperado: 360 };
    await abrir();
    expect(screen.queryByText('Ana 11 QA')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    expect(screen.getByText('Ana 11 QA')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar atleta' }), { target: { value: 'Ana 1 QA' } });
    expect(screen.getByText('Ana 1 QA')).toBeInTheDocument();
    expect(screen.queryByText('Ana 11 QA')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Total a recaudar' })).toHaveTextContent(/USD.*360,00/);
    expect(screen.getByRole('group', { name: 'Participantes' })).toHaveTextContent('12');
  });
  test('el filtro de sede vuelve a la primera pagina y se combina con la condicion', async () => {
    data.filas = Array.from({ length: 12 }, (_, indice) => ({ ...data.filas[0], alumno: `atleta-${indice}`,
      nombres: `Ana ${indice}`, sede: indice === 11 ? { _id: 'sur', nombre: 'Sur' } : data.filas[0].sede }));
    data.campania.participantes = data.filas.map((fila) => fila.alumno);
    data.totales = { participantes: 12, generales: 12, personalizados: 0, no_aplica: 0, pendientes: 0,
      con_observaciones: 0, subtotal_calculado: 360, total_esperado: 360 };
    window.fetch.mockImplementation(async (url) => ({ ok: true, json: async () => url.endsWith('/opciones')
      ? { sedes: [{ _id: 'norte', nombre: 'Norte' }, { _id: 'sur', nombre: 'Sur' }] } : data }));
    await abrir();
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    expect(screen.getByText('11-12 de 12')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Sede' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Norte', exact: true }));
    expect(screen.getByText('1-10 de 11')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Condición' }));
    fireEvent.click(screen.getByRole('option', { name: 'Personalizado', exact: true }));
    expect(screen.getByText('No hay participantes que coincidan con los filtros.')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Total a recaudar' })).toHaveTextContent(/USD.*360,00/);
  });
  test('resumen previo recalcula con nuevos datos y permite volver a participantes sin guardar', async () => {
    const { onRevisar } = await abrir();
    data = { ...data, campania: { ...data.campania, __v: 7 }, filas: data.filas.map((fila, indice) => indice === 0 ? { ...fila, monto: 40 } : fila),
      totales: { ...data.totales, subtotal_calculado: 52.5, total_esperado: 52.5 } };
    fireEvent.click(screen.getByRole('button', { name: 'Recalcular resumen' }));
    await waitFor(() => expect(screen.getByRole('group', { name: 'Total a recaudar' })).toHaveTextContent(/USD.*52,50/));
    fireEvent.click(screen.getByRole('button', { name: 'Revisar participantes' }));
    expect(onRevisar).toHaveBeenCalledWith(expect.objectContaining({ __v: 7 }));
    expect(window.fetch).toHaveBeenCalledTimes(2);
    expect(window.fetch.mock.calls.every(([, options]) => !options?.method || options.method === 'GET')).toBe(true);
  });
  test('resumen previo error permite reintentar y cancelar aborta la consulta', async () => {
    window.fetch.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Campaña modificada.' }) })
      .mockImplementation(async () => ({ ok: true, json: async () => data }));
    const { unmount } = render(<CampaniaResumenDialog campania={campania(1)} onClose={jest.fn()} onRevisar={jest.fn()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Campaña modificada.');
    expect(screen.getByRole('button', { name: 'Revisar participantes' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('group', { name: 'Total a recaudar' })).toHaveTextContent(/USD.*42,50/);
    const signal = window.fetch.mock.calls[1][1].signal;
    unmount();
    expect(signal.aborted).toBe(true);
  });
  test.each(['total', 'participante'])('resumen previo rechaza respuesta inconsistente: %s', async (defecto) => {
    if (defecto === 'total') data.totales = { ...data.totales, total_esperado: 999, subtotal_calculado: 999 };
    else data.filas.pop();
    render(<CampaniaResumenDialog campania={campania(1)} onClose={jest.fn()} onRevisar={jest.fn()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo verificar el resumen.');
    expect(screen.queryByRole('group', { name: 'Total a recaudar' })).not.toBeInTheDocument();
  });
  test('resumen previo vacio conserva cero real y cerrar no modifica datos', async () => {
    data.campania.participantes = [];
    data.filas = [];
    data.totales = { participantes: 0, generales: 0, personalizados: 0, no_aplica: 0, pendientes: 0, con_observaciones: 0, subtotal_calculado: 0, total_esperado: 0 };
    const { onClose } = await abrir();
    expect(screen.getByText('No hay participantes seleccionados.')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Total a recaudar' })).toHaveTextContent(/USD.*0,00/);
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar', exact: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(window.fetch).toHaveBeenCalledTimes(1);
  });
});

describe('publicacion de campana en interfaz', () => {
  let data;
  const revision = 'b'.repeat(64);
  const uuid = '11000000-0000-4000-8000-000000000001';
  const publicada = () => {
    const publicacion = { solicitud_id: uuid, revision, version_borrador: 6, fecha: '2026-11-12T15:00:00.000Z',
      actor: { id: 'admin-qa', rol: 'admin' }, participantes: 2, generales: 1, personalizados: 0, no_aplica: 1, total_esperado: 30 };
    return { campania: { ...data.campania, estado: 'abierta', __v: 7, publicacion }, publicacion };
  };
  beforeEach(() => {
    data = { revision, campania: { ...campania(1), __v: 6, participantes: ['ana', 'bruno'] },
      filas: [{ alumno: 'ana', nombres: 'Ana', apellidos: 'QA', sede: { _id: 'norte', nombre: 'Norte' }, modalidad: 'general', monto: 30, nota_interna: '', incidencias: [] },
        { alumno: 'bruno', nombres: 'Bruno', apellidos: 'QA', sede: { _id: 'norte', nombre: 'Norte' }, modalidad: 'no_aplica', monto: 0, nota_interna: 'Exento QA', incidencias: [] }],
      totales: { participantes: 2, generales: 1, personalizados: 0, no_aplica: 1, pendientes: 0, con_observaciones: 0, subtotal_calculado: 30, total_esperado: 30 } };
    window.fetch.mockImplementation(async (url, options = {}) => ({ ok: true, json: async () => options.method === 'POST' ? publicada() : data }));
  });
  const abrir = async () => {
    const onPublished = jest.fn();
    const onClose = jest.fn();
    const view = render(<CampaniaResumenDialog campania={data.campania} onClose={onClose} onRevisar={jest.fn()} onPublished={onPublished} />);
    await screen.findByRole('button', { name: 'Publicar campaña' });
    fireEvent.click(screen.getByRole('button', { name: 'Publicar campaña' }));
    const dialogo = await screen.findByRole('alertdialog', { name: 'Publicar campaña' });
    return { ...view, onPublished, onClose, dialogo };
  };
  test('resumen de solo lectura no ofrece revisar participantes ni publicar', async () => {
    localStorage.setItem('rolActivo', 'admin_dos');
    localStorage.setItem('usuario', JSON.stringify({ permisos: ['cobros_adicionales.view'] }));
    render(<CampaniaResumenDialog campania={data.campania} onClose={jest.fn()} onRevisar={jest.fn()} onPublished={jest.fn()} />);
    await screen.findByText('Ana QA');
    expect(screen.queryByRole('button', { name: 'Revisar participantes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publicar campaña' })).not.toBeInTheDocument();
  });
  test('admin_dos publica sin rechazar su rol en la respuesta auditada', async () => {
    localStorage.setItem('rolActivo', 'admin_dos');
    localStorage.setItem('usuario', JSON.stringify({ permisos: ['cobros_adicionales.view', 'cobros_adicionales.manage'] }));
    const resultado = publicada();
    resultado.publicacion.actor.rol = 'admin_dos';
    window.fetch.mockImplementation(async (url, options = {}) => ({ ok: true,
      json: async () => options.method === 'POST' ? resultado : data }));
    const { dialogo, onPublished } = await abrir();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Confirmar publicación' }));
    await waitFor(() => expect(onPublished).toHaveBeenCalledWith(resultado.campania));
  });
  test('publicacion interfaz pide confirmacion del total global y cancelar no publica', async () => {
    const { dialogo, onPublished } = await abrir();
    expect(dialogo).toHaveTextContent(/USD.*30,00/);
    expect(dialogo).toHaveTextContent('1 cargos pendientes · 1 No aplica');
    await waitFor(() => expect(within(dialogo).getByRole('button', { name: 'Cancelar' })).toHaveFocus());
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(window.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
    expect(onPublished).not.toHaveBeenCalled();
  });
  test('publicacion interfaz bloquea doble envio y cierre y verifica la respuesta antes de salir', async () => {
    let resolver;
    window.fetch.mockImplementation((url, options = {}) => options.method === 'POST'
      ? new Promise((resolve) => { resolver = resolve; }) : Promise.resolve({ ok: true, json: async () => data }));
    const { dialogo, onPublished, onClose } = await abrir();
    const confirmar = within(dialogo).getByRole('button', { name: 'Confirmar publicación' });
    fireEvent.click(confirmar); fireEvent.click(confirmar);
    expect(within(dialogo).getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    fireEvent.keyDown(dialogo, { key: 'Escape', code: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    const posts = window.fetch.mock.calls.filter(([, options]) => options?.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]).toEqual([expect.stringContaining('/1/publicar'), expect.objectContaining({ method: 'POST', cache: 'no-store',
      body: JSON.stringify({ version: 6, revision, solicitud_id: uuid }), headers: { Authorization: 'Bearer qa', 'Content-Type': 'application/json' } })]);
    await act(async () => resolver({ ok: true, json: async () => publicada() }));
    expect(onPublished).toHaveBeenCalledTimes(1);
    expect(onPublished).toHaveBeenCalledWith(expect.objectContaining({ estado: 'abierta', __v: 7 }));
  });
  test('publicacion interfaz reintenta con la misma clave tras error sin perder resumen', async () => {
    let intentos = 0;
    window.fetch.mockImplementation(async (url, options = {}) => {
      if (options.method !== 'POST') return { ok: true, json: async () => data };
      intentos += 1;
      return intentos === 1 ? { ok: false, json: async () => ({ error: 'Conflicto QA' }) } : { ok: true, json: async () => publicada() };
    });
    const { dialogo, onPublished } = await abrir();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Confirmar publicación' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('Conflicto QA');
    expect(onPublished).not.toHaveBeenCalled();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Confirmar publicación' }));
    await waitFor(() => expect(onPublished).toHaveBeenCalledTimes(1));
    const bodies = window.fetch.mock.calls.filter(([, options]) => options?.method === 'POST').map(([, options]) => JSON.parse(options.body));
    expect(bodies).toHaveLength(2); expect(bodies[0]).toEqual(bodies[1]);
  });
  test.each(['total', 'version', 'auditoria'])('publicacion interfaz no confirma una respuesta inconsistente: %s', async (defecto) => {
    window.fetch.mockImplementation(async (url, options = {}) => {
      const respuesta = publicada();
      if (defecto === 'total') respuesta.publicacion.total_esperado = 999;
      if (defecto === 'version') respuesta.campania.__v = 8;
      if (defecto === 'auditoria') delete respuesta.publicacion.actor;
      return { ok: true, json: async () => options.method === 'POST' ? respuesta : data };
    });
    const { dialogo, onPublished } = await abrir();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Confirmar publicación' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('No se pudo verificar la publicación');
    expect(onPublished).not.toHaveBeenCalled();
    expect(within(dialogo).getByRole('button', { name: 'Confirmar publicación' })).toBeEnabled();
  });
  test.each(['observacion', 'vacio'])('publicacion interfaz bloquea resumen no publicable: %s', async (caso) => {
    if (caso === 'observacion') { data.filas[0].incidencias = ['Atleta inactivo']; data.totales.con_observaciones = 1; }
    else { data.campania.participantes = []; data.filas = []; data.totales = { participantes: 0, generales: 0, personalizados: 0,
      no_aplica: 0, pendientes: 0, con_observaciones: 0, subtotal_calculado: 0, total_esperado: 0 }; }
    render(<CampaniaResumenDialog campania={data.campania} onClose={jest.fn()} onRevisar={jest.fn()} onPublished={jest.fn()} />);
    expect(await screen.findByRole('button', { name: 'Publicar campaña' })).toBeDisabled();
    expect(window.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  });
  test('publicacion interfaz actualiza listado y permite leer cargos sin editar ni volver a publicar', async () => {
    let registro = null;
    window.fetch.mockImplementation(async (url, options = {}) => {
      if (options.method === 'POST') { registro = publicada(); return { ok: true, json: async () => registro }; }
      if (url.endsWith('/resumen')) return { ok: true, json: async () => data };
      if (url.endsWith('/cargos')) return { ok: true, json: async () => ({ ...data, campania: registro.campania,
        filas: data.filas.map((fila) => ({ ...fila, saldo_pendiente: fila.monto, estado: fila.modalidad === 'no_aplica' ? 'no_aplica' : 'pendiente' })) }) };
      return responder([registro?.campania || data.campania]);
    });
    render(<CobrosAdicionales />);
    fireEvent.click(await screen.findByRole('button', { name: 'Resumen de Viaje 1' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Publicar campaña' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Confirmar publicación' }));
    await screen.findByText('Campaña publicada');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('Abierta')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar Viaje 1' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver cargos de Viaje 1' }));
    const cargos = await screen.findByRole('dialog', { name: 'Cargos de la campaña' });
    expect(await within(cargos).findByRole('group', { name: 'Total a recaudar' })).toHaveTextContent(/USD.*30,00/);
    expect(within(cargos).queryByRole('button', { name: 'Publicar campaña' })).not.toBeInTheDocument();
    expect(within(cargos).queryByRole('button', { name: 'Revisar participantes' })).not.toBeInTheDocument();
    expect(window.fetch.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
  });
});

describe('participantes de campana', () => {
  let actual;
  let atletas;
  let escrituras;
  beforeEach(() => {
    actual = { ...campania(1), participantes: ['atleta-13'], __v: 4,
      sedes: [{ _id: 'norte', nombre: 'Norte' }, { _id: 'sur', nombre: 'Sur' }] };
    atletas = Array.from({ length: 13 }, (_, indice) => ({
      _id: `atleta-${indice + 1}`, nombres: `Ana ${indice + 1}`, apellidos: 'QA', foto: '',
      categoria: indice % 2 ? 'Sub 12' : 'Sub 14',
      tipo_mensualidad: indice % 2 ? 'media_beca' : 'monto_sede',
      sede: { _id: indice >= 10 && indice < 12 ? 'sur' : 'norte', nombre: indice >= 10 && indice < 12 ? 'Sur' : 'Norte' },
      representante: { nombres: `María ${indice + 1}`, apellidos: 'QA' }, fecha_inscripcion: '2026-01-02T00:00:00.000Z',
      disponible: indice !== 12
    }));
    escrituras = [];
    window.fetch.mockImplementation(async (url, options = {}) => {
      if (url.endsWith('/participantes')) {
        if (options.method === 'PUT') {
          const body = JSON.parse(options.body);
          escrituras.push(body);
          actual = { ...actual, participantes: body.participantes,
            condiciones_participantes: body.condiciones_participantes ?? (actual.condiciones_participantes || [])
              .filter((condicion) => body.participantes.includes(condicion.alumno)), __v: actual.__v + 1 };
          return { ok: true, json: async () => ({ campania: actual }) };
        }
        return { ok: true, json: async () => ({ campania: actual, atletas }) };
      }
      return responder([actual]);
    });
  });
  const abrirParticipantes = async () => {
    render(<CobrosAdicionales />);
    fireEvent.click(await screen.findByRole('button', { name: 'Seleccionar participantes de Viaje 1' }));
    await screen.findByLabelText('Seleccionar Ana 1 QA');
  };

  const elegirCondicion = async (nombre, opcion) => {
    fireEvent.click(screen.getByLabelText(`Condiciones de ${nombre}`, { selector: 'button' }));
    fireEvent.mouseDown(screen.getByLabelText(`Condición de ${nombre}`));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: opcion, exact: true }));
  };
  const reabrirParticipantes = async () => {
    await screen.findByText('Participantes guardados');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Participantes', exact: true })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar participantes de Viaje 1' }));
    await screen.findByRole('checkbox', { name: 'Seleccionar Ana 1 QA' });
  };

  test('participantes condiciones muestra monto de cada sede y habilita solo atletas seleccionados', async () => {
    actual = { ...actual, participantes: ['atleta-1', 'atleta-11'], modalidad_monto: 'por_sede', monto_general: null,
      montos_por_sede: [{ sede: 'norte', monto: 30 }, { sede: 'sur', monto: 45 }] };
    await abrirParticipantes();
    expect(screen.getByRole('button', { name: 'Condiciones de Ana 2 QA' })).toBeDisabled();
    expect(screen.getByText(/Campaña.*30/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Condiciones de Ana 1 QA' }));
    expect(screen.getByRole('combobox', { name: 'Condición de Ana 1 QA' })).toHaveTextContent('Monto de campaña');
    expect(screen.getByRole('button', { name: 'Guardar selección' })).toBeDisabled();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Participantes', exact: true })).getByRole('button', { name: 'Página siguiente' }));
    expect(screen.getByText(/Campaña.*45/)).toBeInTheDocument();
    expect(escrituras).toHaveLength(0);
  });

  test('participantes condiciones guarda monto personalizado y nota interna y los recarga', async () => {
    actual.participantes = ['atleta-1'];
    await abrirParticipantes();
    await elegirCondicion('Ana 1 QA', 'Monto personalizado');
    fireEvent.change(screen.getByRole('textbox', { name: /^Monto de Ana 1 QA/ }), { target: { value: '12,50' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Nota interna de Ana 1 QA' }), { target: { value: ' Acuerdo privado QA ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar selección' }));
    await reabrirParticipantes();
    expect(escrituras).toEqual([{ participantes: ['atleta-1'], version: 4,
      condiciones_participantes: [{ alumno: 'atleta-1', modalidad: 'personalizado', monto: 12.5, nota_interna: 'Acuerdo privado QA' }] }]);
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 1 QA' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Condiciones de Ana 1 QA' }));
    expect(screen.getByRole('textbox', { name: /^Monto de Ana 1 QA/ })).toHaveValue('12.5');
    expect(screen.getByRole('textbox', { name: 'Nota interna de Ana 1 QA' })).toHaveValue('Acuerdo privado QA');
    expect(screen.getByRole('button', { name: 'Guardar selección' })).toBeDisabled();
  });

  test('participantes condiciones No aplica conserva al atleta y no envia importe', async () => {
    actual.participantes = ['atleta-1'];
    await abrirParticipantes();
    await elegirCondicion('Ana 1 QA', 'No aplica');
    expect(screen.queryByRole('textbox', { name: /^Monto de Ana 1 QA/ })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 1 QA' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar selección' }));
    await reabrirParticipantes();
    expect(escrituras).toEqual([{ participantes: ['atleta-1'], version: 4,
      condiciones_participantes: [{ alumno: 'atleta-1', modalidad: 'no_aplica', nota_interna: '' }] }]);
    fireEvent.click(screen.getByRole('button', { name: 'Condiciones de Ana 1 QA' }));
    expect(screen.getByRole('combobox', { name: 'Condición de Ana 1 QA' })).toHaveTextContent('No aplica');
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 1 QA' })).toBeChecked();
  });

  test('participantes condiciones vuelve al monto de campana sin copiar el importe personalizado', async () => {
    actual.participantes = ['atleta-1'];
    actual.condiciones_participantes = [{ alumno: 'atleta-1', modalidad: 'personalizado', monto: 12.5, nota_interna: '' }];
    await abrirParticipantes();
    await elegirCondicion('Ana 1 QA', 'Monto de campaña');
    expect(screen.getByText(/Campaña.*30/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /^Monto de Ana 1 QA/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar selección' }));
    await reabrirParticipantes();
    expect(escrituras).toEqual([{ participantes: ['atleta-1'], version: 4, condiciones_participantes: [] }]);
  });

  test('participantes condiciones rechaza montos invalidos y notas demasiado largas sin guardar', async () => {
    actual.participantes = ['atleta-1'];
    await abrirParticipantes();
    await elegirCondicion('Ana 1 QA', 'Monto personalizado');
    const monto = screen.getByRole('textbox', { name: /^Monto de Ana 1 QA/ });
    for (const valor of ['', '0', '-1', '1.234', '1e2', '1000000000']) {
      fireEvent.change(monto, { target: { value: valor } });
      expect(screen.getByRole('button', { name: 'Guardar selección' })).toBeDisabled();
      expect(screen.getByText('Mayor que cero, hasta dos decimales.')).toBeInTheDocument();
    }
    fireEvent.change(monto, { target: { value: '15' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Nota interna de Ana 1 QA' }), { target: { value: 'x'.repeat(1001) } });
    expect(screen.getByRole('button', { name: 'Guardar selección' })).toBeDisabled();
    expect(escrituras).toHaveLength(0);
  });

  test('participantes condiciones conserva acuerdos entre paginas y filtros y confirma descarte', async () => {
    actual.participantes = ['atleta-1'];
    await abrirParticipantes();
    await elegirCondicion('Ana 1 QA', 'No aplica');
    fireEvent.change(screen.getByRole('textbox', { name: 'Nota interna de Ana 1 QA' }), { target: { value: 'Motivo privado' } });
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Participantes', exact: true })).getByRole('button', { name: 'Página siguiente' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar atleta o representante' }), { target: { value: 'Ana 1 QA' } });
    expect(screen.getByRole('combobox', { name: 'Condición de Ana 1 QA' })).toHaveTextContent('No aplica');
    expect(screen.getByRole('textbox', { name: 'Nota interna de Ana 1 QA' })).toHaveValue('Motivo privado');
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar', exact: true }));
    expect(await screen.findByRole('dialog', { name: 'Descartar selección sin guardar' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Descartar cambios', exact: true }));
    expect(escrituras).toHaveLength(0);
  });

  test('participantes condiciones retirar atleta elimina su excepcion al guardar', async () => {
    actual.participantes = ['atleta-1', 'atleta-13'];
    actual.condiciones_participantes = [{ alumno: 'atleta-1', modalidad: 'no_aplica', nota_interna: 'Motivo privado' }];
    await abrirParticipantes();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar Ana 1 QA' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar selección' }));
    await reabrirParticipantes();
    expect(escrituras).toEqual([{ participantes: ['atleta-13'], version: 4, condiciones_participantes: [] }]);
  });

  test('participantes condiciones rechaza respuesta que pierde el acuerdo y conserva el formulario', async () => {
    actual.participantes = ['atleta-1'];
    const original = window.fetch.getMockImplementation();
    window.fetch.mockImplementation(async (url, options = {}) => options.method === 'PUT'
      ? { ok: true, json: async () => ({ campania: { ...actual, __v: 5, condiciones_participantes: [] } }) }
      : original(url, options));
    await abrirParticipantes();
    await elegirCondicion('Ana 1 QA', 'No aplica');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar selección' }));
    expect(await screen.findByText(/No se pudo verificar el guardado/)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Condición de Ana 1 QA' })).toHaveTextContent('No aplica');
    expect(screen.queryByText('Participantes guardados')).not.toBeInTheDocument();
  });

  test('participantes carga datos minimos sin incluir atletas automaticamente', async () => {
    await abrirParticipantes();
    expect(screen.getByText('1 atleta seleccionado')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 1 QA' })).not.toBeChecked();
    expect(screen.getByText('María 1 QA')).toBeInTheDocument();
    expect(screen.getAllByText('2/1/2026')).toHaveLength(10);
    expect(screen.getByRole('button', { name: 'Guardar selección' })).toBeDisabled();
    expect(window.fetch).toHaveBeenCalledWith(expect.stringContaining('/1/participantes'), expect.objectContaining({
      headers: { Authorization: 'Bearer qa' }, cache: 'no-store', signal: expect.any(AbortSignal)
    }));
    expect(escrituras).toHaveLength(0);
  });

  test('participantes conserva seleccion entre paginas y guarda solo ids y version', async () => {
    await abrirParticipantes();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar Ana 1 QA' }));
    const dialogo = screen.getByRole('dialog', { name: 'Participantes', exact: true });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Página siguiente' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar Ana 11 QA' }));
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 13 QA' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Seleccionados (3)' }));
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 1 QA' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 11 QA' })).toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar Ana 13 QA' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar selección' }));
    expect(await screen.findByText('Participantes guardados')).toBeInTheDocument();
    expect(escrituras).toEqual([{ participantes: ['atleta-1', 'atleta-11'], version: 4 }]);
    expect(screen.getByRole('button', { name: 'Seleccionar participantes de Viaje 1' })).toHaveTextContent('Participantes (2)');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Participantes', exact: true })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar participantes de Viaje 1' }));
    expect(await screen.findByRole('checkbox', { name: 'Seleccionar Ana 1 QA' })).toBeChecked();
    expect(screen.getByText('2 atletas seleccionados')).toBeInTheDocument();
  });

  test('participantes selecciona solo la pagina visible sin alterar paginas ocultas', async () => {
    await abrirParticipantes();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar página actual' }));
    expect(screen.getByText('11 atletas seleccionados')).toBeInTheDocument();
    const dialogo = screen.getByRole('dialog', { name: 'Participantes', exact: true });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Página siguiente' }));
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 11 QA' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 13 QA' })).toBeChecked();
    expect(escrituras).toHaveLength(0);
  });

  test('participantes filtra por categoria, sede y representante sin perder cambios', async () => {
    await abrirParticipantes();
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar atleta o representante' }), { target: { value: 'MARIA 2' } });
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 2 QA' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Seleccionar Ana 1 QA' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar Ana 2 QA' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar atleta o representante' }), { target: { value: '' } });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Categoría' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Sub 12', exact: true }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Sede', exact: true }));
    fireEvent.click(await screen.findByRole('option', { name: 'Sur', exact: true }));
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 12 QA' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Seleccionar Ana 2 QA' })).not.toBeInTheDocument();
    expect(screen.getByText('2 atletas seleccionados')).toBeInTheDocument();
    expect(escrituras).toHaveLength(0);
  });

  test.each([
    ['monto_sede', 'Monto sede'], ['media_beca', 'Media beca (50%)'],
    ['monto_personalizado', 'Monto personalizado'], ['beca_completa', 'Beca completa']
  ])('participantes filtra tipo de mensualidad %s sin cambiar la seleccion', async (tipo, etiqueta) => {
    atletas.forEach((atleta) => { atleta.tipo_mensualidad = tipo === 'monto_sede' ? 'media_beca' : 'monto_sede'; });
    atletas[0].tipo_mensualidad = tipo;
    await abrirParticipantes();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Tipo de mensualidad' }));
    fireEvent.click(await screen.findByRole('option', { name: etiqueta, exact: true }));
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 1 QA' })).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Atletas de la campaña' })).getAllByRole('checkbox')).toHaveLength(1);
    expect(screen.getByText('1 atleta seleccionado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar selección' })).toBeDisabled();
    expect(escrituras).toHaveLength(0);
  });

  test('participantes filtra inscripcion con extremos inclusivos y conserva seleccion oculta al guardar', async () => {
    atletas.forEach((atleta) => { atleta.fecha_inscripcion = null; });
    atletas[0].fecha_inscripcion = '2026-01-01T23:59:59.999Z';
    atletas[1].fecha_inscripcion = '2026-01-02T00:00:00.000Z';
    atletas[2].fecha_inscripcion = '2026-01-31T23:59:59.999Z';
    atletas[3].fecha_inscripcion = '2026-02-01T00:00:00.000Z';
    atletas[4].fecha_inscripcion = 'invalida';
    await abrirParticipantes();
    fireEvent.change(screen.getByLabelText('Inscripción desde'), { target: { value: '2026-01-02' } });
    fireEvent.change(screen.getByLabelText('Inscripción hasta'), { target: { value: '2026-01-31' } });
    expect(within(screen.getByRole('list', { name: 'Atletas de la campaña' })).getAllByRole('checkbox')).toHaveLength(2);
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 2 QA' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 3 QA' })).toBeInTheDocument();
    expect(screen.getByText('1 atleta seleccionado')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar página actual' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar selección' }));
    expect(await screen.findByText('Participantes guardados')).toBeInTheDocument();
    expect(escrituras).toEqual([{ participantes: ['atleta-13', 'atleta-2', 'atleta-3'], version: 4 }]);
  });

  test('participantes combina mensualidad y fechas abiertas, valida rango y permite limpiar filtros', async () => {
    atletas.forEach((atleta) => { atleta.fecha_inscripcion = null; });
    atletas[0].fecha_inscripcion = '2026-01-01T00:00:00.000Z';
    atletas[1].fecha_inscripcion = '2026-01-02T00:00:00.000Z';
    await abrirParticipantes();
    const dialogo = screen.getByRole('dialog', { name: 'Participantes', exact: true });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Página siguiente' }));
    fireEvent.change(screen.getByLabelText('Inscripción desde'), { target: { value: '2026-01-02' } });
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 2 QA' })).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Página anterior' })).toBeDisabled();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Tipo de mensualidad' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Monto sede', exact: true }));
    expect(screen.getByText('No hay atletas que coincidan con los filtros.')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Tipo de mensualidad' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Todos los tipos', exact: true }));
    fireEvent.change(screen.getByLabelText('Inscripción hasta'), { target: { value: '2026-01-01' } });
    expect(screen.getByText('La fecha final debe ser igual o posterior a la inicial.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Inscripción desde'), { target: { value: '' } });
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 1 QA' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Seleccionar Ana 2 QA' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Inscripción hasta'), { target: { value: '' } });
    expect(within(screen.getByRole('list', { name: 'Atletas de la campaña' })).getAllByRole('checkbox')).toHaveLength(10);
    expect(screen.getByText('1 atleta seleccionado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar selección' })).toBeDisabled();
    expect(escrituras).toHaveLength(0);
  });

  test('participantes limpiar filtros restablece todos los campos y conserva seleccion y acuerdos', async () => {
    atletas = atletas.filter((atleta) => ['atleta-1', 'atleta-12', 'atleta-13'].includes(atleta._id));
    await abrirParticipantes();
    expect(screen.getByRole('button', { name: 'Limpiar filtros' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar Ana 1 QA' }));
    await elegirCondicion('Ana 1 QA', 'Monto personalizado');
    fireEvent.change(screen.getByRole('textbox', { name: 'Monto de Ana 1 QA' }), { target: { value: '12,50' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Nota interna de Ana 1 QA' }), { target: { value: 'Acuerdo QA' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar atleta o representante' }), { target: { value: 'Ana' } });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Sede', exact: true }));
    fireEvent.click(await screen.findByRole('option', { name: 'Sur', exact: true }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Categoría' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Sub 12', exact: true }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Tipo de mensualidad' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Media beca (50%)', exact: true }));
    fireEvent.change(screen.getByLabelText('Inscripción desde'), { target: { value: '2026-02-01' } });
    fireEvent.change(screen.getByLabelText('Inscripción hasta'), { target: { value: '2026-01-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Seleccionados (2)' }));
    expect(screen.getByText('La fecha final debe ser igual o posterior a la inicial.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    expect(screen.getByRole('textbox', { name: 'Buscar atleta o representante' })).toHaveValue('');
    for (const [campo, opcion] of [['Sede', 'Todas las sedes'], ['Categoría', 'Todas las categorías'], ['Tipo de mensualidad', 'Todos los tipos']]) {
      fireEvent.mouseDown(screen.getByRole('combobox', { name: campo, exact: true }));
      const restablecida = await screen.findByRole('option', { name: opcion, exact: true });
      expect(restablecida).toHaveAttribute('aria-selected', 'true');
      fireEvent.click(restablecida);
      await waitFor(() => expect(screen.queryByRole('listbox', { name: campo, exact: true })).not.toBeInTheDocument());
    }
    expect(screen.getByLabelText('Inscripción desde')).toHaveValue('');
    expect(screen.getByLabelText('Inscripción hasta')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Todos', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('La fecha final debe ser igual o posterior a la inicial.')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 1 QA' })).toBeChecked();
    expect(screen.getByRole('textbox', { name: 'Monto de Ana 1 QA' })).toHaveValue('12,50');
    expect(screen.getByRole('textbox', { name: 'Nota interna de Ana 1 QA' })).toHaveValue('Acuerdo QA');
    expect(screen.getByText('2 atletas seleccionados')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Limpiar filtros' })).toBeDisabled();
    expect(escrituras).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar selección' }));
    await screen.findByText('Participantes guardados');
    expect(escrituras).toEqual([{ participantes: ['atleta-13', 'atleta-1'], version: 4,
      condiciones_participantes: [{ alumno: 'atleta-1', modalidad: 'personalizado', monto: 12.5, nota_interna: 'Acuerdo QA' }] }]);
  });

  test('participantes limpiar filtros vuelve a primera pagina sin marcar el formulario como modificado', async () => {
    await abrirParticipantes();
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar atleta o representante' }), { target: { value: 'QA' } });
    const dialogo = screen.getByRole('dialog', { name: 'Participantes', exact: true });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Página siguiente' }));
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 13 QA' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 1 QA' })).not.toBeChecked();
    expect(within(dialogo).getByRole('button', { name: 'Página anterior' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Guardar selección' })).toBeDisabled();
    expect(screen.getByText('1 atleta seleccionado')).toBeInTheDocument();
    expect(escrituras).toHaveLength(0);
  });

  test('participantes pide confirmar descarte y nunca escribe al cancelar', async () => {
    await abrirParticipantes();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar Ana 1 QA' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar', exact: true }));
    expect(await screen.findByRole('dialog', { name: 'Descartar selección sin guardar' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Seguir seleccionando' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Descartar selección sin guardar' })).not.toBeInTheDocument());
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 1 QA' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar participantes' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar cambios' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Participantes', exact: true })).not.toBeInTheDocument());
    expect(escrituras).toHaveLength(0);
  });

  test('participantes conserva cambios ante conflicto y bloquea doble envio', async () => {
    const original = window.fetch.getMockImplementation();
    let resolver;
    let primera = true;
    window.fetch.mockImplementation((url, options = {}) => {
      if (options.method === 'PUT' && primera) {
        primera = false;
        return new Promise((resolve) => { resolver = resolve; });
      }
      return original(url, options);
    });
    await abrirParticipantes();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar Ana 1 QA' }));
    const boton = screen.getByRole('button', { name: 'Guardar selección' });
    fireEvent.click(boton);
    fireEvent.click(boton);
    expect(window.fetch.mock.calls.filter((call) => call[1]?.method === 'PUT')).toHaveLength(1);
    await act(async () => resolver({ ok: false, json: async () => ({ error: 'Otro administrador modificó el borrador.' }) }));
    expect(await screen.findByText('Otro administrador modificó el borrador.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 1 QA' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Guardar selección' })).toBeEnabled();
    expect(escrituras).toHaveLength(0);
  });

  test('participantes diferencia error de lista vacia, permite reintentar y aborta al salir', async () => {
    const original = window.fetch.getMockImplementation();
    let fallar = true;
    window.fetch.mockImplementation((url, options) => url.endsWith('/participantes') && fallar
      ? Promise.resolve({ ok: false, json: async () => ({ error: 'No se pudieron cargar los participantes.' }) }) : original(url, options));
    const { unmount } = render(<CampaniaParticipantesDialog campania={actual} onClose={jest.fn()} onSaved={jest.fn()} />);
    expect(await screen.findByText('No se pudieron cargar los participantes.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar selección' })).toBeDisabled();
    expect(screen.queryByText('No hay atletas disponibles en las sedes de esta campaña.')).not.toBeInTheDocument();
    fallar = false;
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await screen.findByRole('checkbox', { name: 'Seleccionar Ana 1 QA' });
    const signal = window.fetch.mock.calls[1][1].signal;
    unmount();
    expect(signal.aborted).toBe(true);
  });

  test('participantes no acepta un catalogo que pierde atletas seleccionados', async () => {
    atletas = [];
    render(<CampaniaParticipantesDialog campania={actual} onClose={jest.fn()} onSaved={jest.fn()} />);
    expect(await screen.findByText('No se pudo verificar la lista de participantes. Intenta nuevamente.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar selección' })).toBeDisabled();
  });

  test('participantes muestra vacio real sin habilitar un guardado sin cambios', async () => {
    atletas = [];
    actual.participantes = [];
    render(<CampaniaParticipantesDialog campania={actual} onClose={jest.fn()} onSaved={jest.fn()} />);
    expect(await screen.findByText('No hay atletas disponibles en las sedes de esta campaña.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar selección' })).toBeDisabled();
  });

  test('participantes permite retirar toda la seleccion de forma explicita', async () => {
    await abrirParticipantes();
    fireEvent.click(screen.getByRole('button', { name: 'Seleccionados (1)' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar Ana 13 QA' }));
    expect(screen.getByText('Todavía no has seleccionado atletas.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar selección' }));
    expect(await screen.findByText('Participantes guardados')).toBeInTheDocument();
    expect(escrituras).toEqual([{ participantes: [], version: 4 }]);
  });

  test('participantes no confirma si el servidor devuelve una seleccion o version distinta', async () => {
    const original = window.fetch.getMockImplementation();
    const onSaved = jest.fn();
    window.fetch.mockImplementation((url, options = {}) => options.method === 'PUT'
      ? Promise.resolve({ ok: true, json: async () => ({ campania: actual }) }) : original(url, options));
    render(<CampaniaParticipantesDialog campania={actual} onClose={jest.fn()} onSaved={onSaved} />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Seleccionar Ana 1 QA' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar selección' }));
    expect(await screen.findByText('No se pudo verificar el guardado. Cierra y vuelve a abrir los participantes antes de reintentar.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Seleccionar Ana 1 QA' })).toBeChecked();
    expect(onSaved).not.toHaveBeenCalled();
  });
});