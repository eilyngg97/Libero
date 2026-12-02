import { fireEvent, render, screen, within } from '@testing-library/react';
import ApexLandingPage, { getAcademyLoginUrl, PlatformPreview } from './ApexLandingPage';

test('muestra el mockup completo del dashboard sin duplicar dispositivos provisionales', () => {
  render(<PlatformPreview />);
  const section = within(screen.getByRole('region', { name: 'APEX en escritorio y móvil' }));
  expect(section.getAllByRole('img')).toHaveLength(1);
  expect(section.getByRole('img', { name: /Dashboard de APEX en computadora y teléfono/ })).toHaveAttribute('src', expect.stringContaining('apex-dashboard-mockup.png'));
  expect(section.queryByText('100 %')).not.toBeInTheDocument();
  expect(section.queryByAltText(/imagen provisional/)).not.toBeInTheDocument();
});

test('muestra todas las academias y conserva sus nombres si falta el logo', () => {
  render(<ApexLandingPage />);
  expect(screen.getByRole('heading', { name: 'La confianza se juega en equipo' })).toBeInTheDocument();
  expect(screen.getByText('Academias que confían en', { exact: false })).toHaveTextContent('Academias que confían en APEX');
  const list = within(screen.getByRole('list', { name: 'Academias clientes' }));
  const names = ['Villasport', 'Esporta', 'Academia Fénix', 'Club Villa Cantevista', 'Olympykus', 'Starvolley', 'E.B.E.R.', 'Zenith', 'Monarca', 'Elite', 'Bigstars', 'Starelite'];
  expect(list.getAllByRole('listitem')).toHaveLength(names.length);
  names.forEach((name) => {
    const image = list.getByRole('img', { name });
    expect(image).toHaveAttribute('src', expect.stringContaining('/apex/academias/'));
    fireEvent.error(image);
    expect(list.getByText(name)).toBeInTheDocument();
  });
});

test('la cinta oculta su copia accesible y no muestra controles de pausa', () => {
  render(<ApexLandingPage />);
  expect(screen.getAllByRole('list')).toHaveLength(1);
  expect(screen.getAllByRole('list', { hidden: true })).toHaveLength(2);
  expect(screen.getByRole('region', { name: 'Logos de academias' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /pausar cinta|reanudar cinta/i })).not.toBeInTheDocument();
});

test('muestra el titular y abre la informacion de la plataforma', () => {
  render(<ApexLandingPage />);
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Tu academia merecellegar más lejos');
  fireEvent.click(screen.getByRole('button', { name: 'Ver cómo funciona' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Tu academia cuenta con su propio subdominio');
});

test('permite abrir el acceso y rechaza dominios completos', () => {
  render(<ApexLandingPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Iniciar sesión' }));
  fireEvent.change(screen.getByLabelText('Subdominio de tu academia'), { target: { value: 'https://otro.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ir a mi academia' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Introduce solo el nombre del subdominio');
});

test('construye el login solo dentro de apex.com.ve', () => {
  expect(getAcademyLoginUrl(' Villasport ')).toBe('https://villasport.apex.com.ve/login');
  expect(getAcademyLoginUrl('team-gonzalez')).toBe('https://team-gonzalez.apex.com.ve/login');
  expect(getAcademyLoginUrl('evil.com/path')).toBe('');
  expect(getAcademyLoginUrl('-club')).toBe('');
});

test('muestra las ocho preguntas con sus respuestas en acordeones', () => {
  render(<ApexLandingPage />);
  const section = screen.getByRole('region', { name: 'Preguntas frecuentes' });
  const questions = within(section).getAllByRole('heading', { level: 3 });
  expect(questions).toHaveLength(8);
  const expectedContent = [
    ['¿Funciona desde el teléfono?', 'todo se sincroniza al instante.'],
    ['¿Sirve para cualquier deporte?', 'atletas, pagos, equipos y torneos.'],
    ['¿Cuánto cuesta?', 'Los planes empiezan desde 20 dólares al mes.'],
    ['¿Es difícil de usar?', 'desde el primer día ya estás organizando a tu club.'],
    ['¿Mis datos están seguros?', 'conexión segura HTTPS.'],
    ['¿Puedo probarlo antes de pagar?', 'Tienes 15 días de prueba'],
    ['¿El sistema calcula automáticamente la tasa oficial del día (BCV)?', 'la tasa oficial del BCV del día, de forma automática.'],
    ['¿Puedo aplicar descuentos automáticos a hermanos o familias?', 'aplica el descuento que tú definas de forma automática.']
  ];
  expectedContent.forEach(([question, answer], index) => {
    expect(questions[index]).toHaveTextContent(question);
    const item = questions[index].closest('details');
    expect(item).not.toHaveAttribute('open');
    fireEvent.click(questions[index].closest('summary'));
    expect(item).toHaveAttribute('open');
    expect(within(item).getByText(answer, { exact: false })).toBeVisible();
    fireEvent.click(questions[index].closest('summary'));
    expect(item).not.toHaveAttribute('open');
  });
});

test('el enlace de preguntas apunta a la seccion y cierra el menu movil', () => {
  render(<ApexLandingPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Abrir menú' }));
  const link = screen.getByRole('link', { name: 'Preguntas' });
  expect(link).toHaveAttribute('href', '#apex-preguntas');
  expect(screen.getByRole('region', { name: 'Preguntas frecuentes' })).toHaveAttribute('id', 'apex-preguntas');
  fireEvent.click(link);
  expect(screen.getByRole('button', { name: 'Abrir menú' })).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test.each([
  ['Solicitar demo', 'Hola, quiero una demostración de APEX para mi club.'],
  ['Quiero una demostración', 'Hola, quiero una demostración de APEX para mi club.'],
  ['Agendar una demo', 'Hola, quiero una demostración de APEX para mi club.'],
  ['Hablar con un asesor', 'Hola, quiero hablar con un asesor de APEX para mi club.']
])('%s abre WhatsApp directamente con el numero y mensaje correctos', (name, message) => {
  render(<ApexLandingPage />);
  const link = screen.getByRole('link', { name });
  const url = new URL(link.href);
  expect(url.origin).toBe('https://wa.me');
  expect(url.pathname).toBe('/584125163627');
  expect(url.searchParams.get('text')).toBe(message);
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  fireEvent.click(link);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByText(/estará disponible próximamente/)).not.toBeInTheDocument();
});

test('el footer muestra los datos de contacto y enlaces directos', () => {
  render(<ApexLandingPage />);
  const footer = within(screen.getByRole('contentinfo'));
  expect(footer.getByRole('link', { name: 'apexsistema2026@gmail.com' })).toHaveAttribute('href', 'mailto:apexsistema2026@gmail.com');
  expect(footer.getByRole('link', { name: '+58 412 516 3627' })).toHaveAttribute('href', 'tel:+584125163627');
  const instagram = footer.getByRole('link', { name: '@apex.sistemadeportivo' });
  expect(instagram).toHaveAttribute('href', 'https://www.instagram.com/apex.sistemadeportivo/');
  expect(instagram).toHaveAttribute('target', '_blank');
  expect(instagram).toHaveAttribute('rel', 'noopener noreferrer');
  expect(footer.getByText('Barquisimeto, Lara')).toBeInTheDocument();
  expect(footer.getByRole('link', { name: 'APEX, volver al inicio' })).toHaveAttribute('href', '#apex-inicio');
});

test('muestra las seis soluciones entre las academias y la vista de la plataforma', () => {
  render(<ApexLandingPage />);
  const section = screen.getByRole('region', { name: 'Menos tareas. Más tiempo para hacer crecer tu club.' });
  const titles = within(section).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
  expect(titles).toEqual(['Gestión de alumnos', 'Pagos y finanzas', 'Múltiples sedes', 'Documentos al instante', 'Reportes inteligentes', 'Control y seguridad']);
  const trust = screen.getByRole('region', { name: 'La confianza se juega en equipo' });
  const platform = screen.getByRole('region', { name: 'APEX en escritorio y móvil' });
  expect(trust.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(section.compareDocumentPosition(platform) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Abrir menú' }));
  const link = screen.getByRole('link', { name: 'Soluciones' });
  expect(link).toHaveAttribute('href', `#${section.id}`);
  fireEvent.click(link);
  expect(screen.getByRole('button', { name: 'Abrir menú' })).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test.each([
  ['Gestión de alumnos', 'Centraliza la información de tus atletas y sus representantes.'],
  ['Control y seguridad', 'Organiza los accesos de tu equipo según sus responsabilidades.']
])('permite conocer mas sobre %s y solicitar una demo por WhatsApp', (title, details) => {
  render(<ApexLandingPage />);
  fireEvent.click(screen.getByRole('button', { name: `Conocer más sobre ${title.toLowerCase()}` }));
  const dialog = within(screen.getByRole('dialog', { name: title }));
  expect(dialog.getByText(details, { exact: false })).toBeVisible();
  const url = new URL(dialog.getByRole('link', { name: 'Solicitar una demostración' }).href);
  expect(url.origin).toBe('https://wa.me');
  expect(url.pathname).toBe('/584125163627');
  expect(url.searchParams.get('text')).toBe('Hola, quiero una demostración de APEX para mi club.');
});