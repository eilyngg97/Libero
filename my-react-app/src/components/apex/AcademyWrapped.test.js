import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toBlob } from 'html-to-image';
import AcademyWrapped from './AcademyWrapped';

jest.mock('html-to-image', () => ({ toBlob: jest.fn() }));
jest.mock('framer-motion', () => ({
  AnimatePresence: ({ children }) => children,
  motion: { div: ({ children, className }) => <div className={className}>{children}</div> },
  useReducedMotion: () => false
}));

const originalFetch = global.fetch;
const originalCreateURL = URL.createObjectURL;
const originalRevokeURL = URL.revokeObjectURL;
const originalShare = navigator.share;
const originalCanShare = navigator.canShare;
const currentYear = new Date().getUTCFullYear();

function summary(year = currentYear) {
  return {
    anio: year,
    generadoEn: '2026-12-10T20:00:00.000Z',
    academia: { nombre: 'Academia de prueba', logoUrl: null },
    atletasActivos: 24,
    torneosCreados: 3, constanciasGeneradas: 18, rostersDescargados: 42
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.setItem('token', 'wrapped-test-token');
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => summary() }));
  URL.createObjectURL = jest.fn(() => 'blob:wrapped-preview');
  URL.revokeObjectURL = jest.fn();
  toBlob.mockResolvedValue(new Blob(['test-image'], { type: 'image/png' }));
  navigator.share = jest.fn().mockResolvedValue(undefined);
  navigator.canShare = jest.fn(() => true);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  localStorage.clear();
  global.fetch = originalFetch;
  URL.createObjectURL = originalCreateURL;
  URL.revokeObjectURL = originalRevokeURL;
  navigator.share = originalShare;
  navigator.canShare = originalCanShare;
});

async function openWrapped() {
  render(<AcademyWrapped />);
  await screen.findByRole('navigation', { name: 'Historias del Wrapped' });
}

test('carga el resumen real con autenticacion y navega por sus cifras sin datos de atletas', async () => {
  await openWrapped();
  expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining(`/api/wrapped?anio=${currentYear}`), expect.objectContaining({
    headers: { Authorization: 'Bearer wrapped-test-token' }
  }));
  fireEvent.click(screen.getByRole('button', { name: 'Historia siguiente' }));
  const card = within(screen.getByRole('article', { name: `Atletas en formación ${currentYear}` }));
  expect(card.getByText('24')).toBeVisible();
  expect(card.getByRole('heading', { name: 'atletas en formación.' })).toBeVisible();
  expect(card.getByText(/Atletas activos de la academia al/)).toHaveTextContent('sin importar su fecha de inscripción');
  expect(card.queryByRole('img', { name: /Inscripciones por mes:/ })).not.toBeInTheDocument();
  expect(card.queryByText(/Mayor actividad|nuevas historias/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /03 Modo torneo/ }));
  const tournaments = within(screen.getByRole('article', { name: `Modo torneo ${currentYear}` }));
  expect(tournaments.getByText('3')).toBeVisible();
  expect(tournaments.getByRole('heading', { name: 'torneos creados.' })).toBeVisible();
  expect(tournaments.getByText('42')).toBeVisible();
  expect(tournaments.getByText('rosters descargados')).toBeVisible();
  expect(tournaments.getByText(`PDF + DOC · ${currentYear}`)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /04 Menos trámites/ }));
  const constancias = within(screen.getByRole('article', { name: `Menos trámites ${currentYear}` }));
  expect(constancias.getByText('18')).toBeVisible();
  expect(constancias.getByText('constancias generadas')).toBeVisible();
  expect(constancias.getByText(/Por administradores y usuarios/)).toBeVisible();
  expect(constancias.queryByText(/rosters/)).not.toBeInTheDocument();
  fireEvent.keyDown(screen.getByLabelText(/Visor de historias/), { key: 'ArrowRight' });
  expect(screen.getByRole('article', { name: `El resumen ${currentYear}` })).toBeVisible();
  const finalCard = within(screen.getByRole('article', { name: `El resumen ${currentYear}` }));
  expect(finalCard.getByText('24')).toBeVisible();
  expect(finalCard.getByText('atletas en formación')).toBeVisible();
  expect(finalCard.queryByText('nuevas inscripciones')).not.toBeInTheDocument();
  expect(finalCard.getByText('18')).toBeVisible();
  expect(finalCard.getByText('constancias generadas')).toBeVisible();
  expect(finalCard.getByText('42')).toBeVisible();
  expect(finalCard.getByText('rosters descargados')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Historia siguiente' })).toBeDisabled();
});

test('muestra el anio actual sin selector de anio', async () => {
  await openWrapped();
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  expect(screen.queryByText('Tu año', { exact: true })).not.toBeInTheDocument();
  expect(screen.getByRole('article', { name: `Nuestro año ${currentYear}` })).toBeVisible();
  expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining(`anio=${currentYear}`), expect.any(Object));
});

test('no inventa historias cuando el anio no tiene registros', async () => {
  const empty = summary();
  empty.atletasActivos = 0;
  empty.torneosCreados = 0;
  empty.constanciasGeneradas = 0;
  empty.rostersDescargados = 0;
  global.fetch.mockResolvedValue({ ok: true, json: async () => empty });
  render(<AcademyWrapped />);
  expect(await screen.findByText('Este año aún espera su historia')).toBeVisible();
  expect(screen.queryByText(/Elige otro año/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Preparar para WhatsApp' })).not.toBeInTheDocument();
});

test('un anio con solo constancias generadas tambien tiene Wrapped', async () => {
  const data = summary();
  data.atletasActivos = 0;
  data.torneosCreados = 0;
  data.rostersDescargados = 0;
  global.fetch.mockResolvedValue({ ok: true, json: async () => data });
  await openWrapped();
  fireEvent.click(screen.getByRole('button', { name: /04 Menos trámites/ }));
  expect(within(screen.getByRole('article', { name: `Menos trámites ${currentYear}` })).getByText('18')).toBeVisible();
});

test('muestra atletas activos aunque no haya torneos ni constancias del anio', async () => {
  const data = summary();
  data.torneosCreados = 0;
  data.constanciasGeneradas = 0;
  data.rostersDescargados = 0;
  global.fetch.mockResolvedValue({ ok: true, json: async () => data });
  await openWrapped();
  fireEvent.click(screen.getByRole('button', { name: /02 Atletas en formación/ }));
  expect(within(screen.getByRole('article', { name: `Atletas en formación ${currentYear}` })).getByText('24')).toBeVisible();
});

test('muestra las descargas aunque no haya atletas activos ni otras operaciones del anio', async () => {
  const data = summary();
  data.atletasActivos = 0;
  data.torneosCreados = 0;
  data.constanciasGeneradas = 0;
  global.fetch.mockResolvedValue({ ok: true, json: async () => data });
  await openWrapped();
  fireEvent.click(screen.getByRole('button', { name: /03 Modo torneo/ }));
  expect(within(screen.getByRole('article', { name: `Modo torneo ${currentYear}` })).getByText('42')).toBeVisible();
});

test('un error se muestra y permite reintentar sin exponer cifras anteriores', async () => {
  global.fetch.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Sin permiso de estadísticas' }) });
  render(<AcademyWrapped />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Sin permiso de estadísticas');
  expect(screen.queryByRole('article')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByRole('article', { name: `Nuestro año ${currentYear}` })).toBeVisible();
});

test('rechaza respuestas incompletas en lugar de sustituir cifras por ceros', async () => {
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({ anio: currentYear }) });
  render(<AcademyWrapped />);
  expect(await screen.findByRole('alert')).toHaveTextContent('resumen anual incompleto');
  expect(screen.queryByRole('article')).not.toBeInTheDocument();
});

test('si el backend no tiene la ruta nueva indica que debe actualizarse', async () => {
  global.fetch.mockResolvedValue({ ok: false, status: 404 });
  render(<AcademyWrapped />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Actualiza o reinicia el backend');
  expect(screen.queryByRole('article')).not.toBeInTheDocument();
});

test('prepara la historia elegida en 1080x1920 sin controles y comparte solo al confirmar', async () => {
  await openWrapped();
  fireEvent.click(screen.getByRole('button', { name: /05 El resumen/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Preparar para WhatsApp' }));
  const dialog = within(await screen.findByRole('dialog'));
  expect(toBlob).toHaveBeenCalledWith(expect.any(HTMLElement), expect.objectContaining({ width: 360, height: 640, pixelRatio: 3 }));
  const exportNode = toBlob.mock.calls[0][0];
  expect(exportNode.querySelector('[data-export="true"]')).toHaveAttribute('aria-label', `El resumen ${currentYear}`);
  expect(exportNode.querySelector('button')).toBeNull();
  expect(navigator.share).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Compartir imagen' }));
  await waitFor(() => expect(navigator.share).toHaveBeenCalledWith({
    title: `Nuestro APEX Wrapped ${currentYear}`,
    files: [expect.objectContaining({ type: 'image/png', name: `apex-wrapped-${currentYear}-5.png` })]
  }));
});

test('si compartir archivos no esta disponible ofrece la descarga y limpia su URL', async () => {
  navigator.canShare.mockReturnValue(false);
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await openWrapped();
  fireEvent.click(screen.getByRole('button', { name: 'Preparar para WhatsApp' }));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.queryByRole('button', { name: 'Compartir imagen' })).not.toBeInTheDocument();
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Descargar' })).toBeEnabled());
  fireEvent.click(dialog.getByRole('button', { name: 'Descargar' }));
  expect(click).toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Cerrar' }));
  await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:wrapped-preview'));
});

test('un fallo de exportacion muestra error y permite volver a preparar', async () => {
  toBlob.mockRejectedValueOnce(new Error('No se pudo generar la imagen'));
  await openWrapped();
  fireEvent.click(screen.getByRole('button', { name: 'Preparar para WhatsApp' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo generar la imagen');
  expect(screen.getByRole('button', { name: 'Preparar para WhatsApp' })).toBeEnabled();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test('la reproduccion es opcional, avanza y se detiene en la ultima historia', async () => {
  await openWrapped();
  jest.useFakeTimers();
  fireEvent.click(screen.getByRole('button', { name: 'Reproducir historias' }));
  for (let index = 0; index < 5; index += 1) {
    act(() => { jest.advanceTimersByTime(6500); });
  }
  expect(screen.getByRole('article', { name: `El resumen ${currentYear}` })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Reproducir historias' })).toBeEnabled();
});
