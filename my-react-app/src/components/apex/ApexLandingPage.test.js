import { fireEvent, render, screen, within } from '@testing-library/react';
import ApexLandingPage, { getAcademyLoginUrl, PlatformPreview } from './ApexLandingPage';

test('muestra el mockup de la tableta con alumnos sin duplicar dispositivos provisionales', () => {
  render(<PlatformPreview />);
  const section = within(screen.getByRole('region', { name: 'Gestión de alumnos en APEX' }));
  expect(section.getAllByRole('img')).toHaveLength(1);
  expect(section.getByRole('img', { name: /Tableta con la lista de alumnos de APEX/ })).toHaveAttribute('src', expect.stringContaining('apex-students-tablet.png'));
  expect(section.queryByText('100 %')).not.toBeInTheDocument();
  expect(section.queryByAltText(/imagen provisional/)).not.toBeInTheDocument();
});

test('presenta la gestion de alumnos junto a la tableta y enlaza las soluciones desde Descubrir APEX', () => {
  render(<ApexLandingPage />);
  const section = within(screen.getByRole('region', { name: 'Gestión de alumnos en APEX' }));
  expect(section.getByRole('heading', { level: 2 })).toHaveTextContent('Tus alumnos,en una sola vista.');
  const benefits = within(section.getByRole('list', { name: 'Beneficios de la plataforma' }));
  expect(benefits.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Expedientes y categorías organizados',
    'Filtros para encontrar a cada atleta',
    'Inscripciones y solvencia bajo control'
  ]);
  const link = section.getByRole('link', { name: 'Descubrir APEX' });
  const solutions = screen.getByRole('region', { name: 'Menos tareas. Más tiempo para hacer crecer tu club.' });
  expect(link).toHaveAttribute('href', `#${solutions.id}`);
});

test('muestra todas las academias y conserva sus nombres si falta el logo', () => {
  render(<ApexLandingPage />);
  expect(screen.getByRole('heading', { name: 'Academias que ya crecen con APEX' })).toBeInTheDocument();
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
  const marquee = within(screen.getByRole('region', { name: 'Logos de academias' }));
  expect(marquee.getAllByRole('list')).toHaveLength(1);
  expect(marquee.getAllByRole('list', { hidden: true })).toHaveLength(2);
  expect(screen.getByRole('region', { name: 'Logos de academias' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /pausar cinta|reanudar cinta/i })).not.toBeInTheDocument();
});

test('el menu conserva Soluciones y Preguntas sin las opciones Plataforma y Beneficios', () => {
  render(<ApexLandingPage />);
  const nav = within(screen.getByRole('navigation', { name: 'Navegación principal' }));
  expect(nav.getByRole('link', { name: 'Soluciones' })).toBeInTheDocument();
  expect(nav.getByRole('link', { name: 'Preguntas' })).toBeInTheDocument();
  expect(nav.queryByRole('button', { name: 'Plataforma' })).not.toBeInTheDocument();
  expect(nav.queryByRole('button', { name: 'Beneficios' })).not.toBeInTheDocument();
});

test('muestra el titular y abre la informacion de la plataforma', () => {
  render(<ApexLandingPage />);
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Tu academia merecellegar más lejos');
  fireEvent.click(screen.getByRole('button', { name: 'Ver cómo funciona' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Tu academia cuenta con su propio subdominio');
});

test('el hero conserva su mockup independiente de la tableta de la seccion de plataforma', () => {
  render(<ApexLandingPage />);
  const hero = within(screen.getByRole('main'));
  const image = hero.getByRole('img', { name: 'Dashboard de APEX en laptop y teléfono con gestión de alumnos y finanzas' });
  expect(image).toHaveAttribute('src', expect.stringContaining('apex-hero-devices.png'));
  expect(image).toHaveAttribute('loading', 'eager');
  const platform = within(screen.getByRole('region', { name: 'Gestión de alumnos en APEX' }));
  expect(platform.getByRole('img')).toHaveAttribute('src', expect.stringContaining('apex-students-tablet.png'));
  expect(hero.getByRole('link', { name: 'Quiero una demostración' })).toBeVisible();
  expect(hero.getByRole('button', { name: 'Ver cómo funciona' })).toBeVisible();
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

test('muestra a Deylyn Gonzalez con su retrato en la tarjeta de CPO sin cambiar el del fundador', () => {
  render(<ApexLandingPage />);
  const team = within(screen.getByRole('region', { name: 'El equipo detrás de APEX' }));
  const portrait = team.getByRole('img', { name: 'Deylyn Gonzalez, CPO & Co-founder de APEX' });
  expect(portrait).toHaveAttribute('src', expect.stringContaining('apex-cpo.png'));
  const card = within(portrait.closest('figure'));
  expect(card.getByText('DEYLYN GONZALEZ')).toBeVisible();
  expect(card.getByText('Co-founder & CPO')).toBeVisible();
  expect(team.getByRole('img', { name: 'Founder & CEO / CTO de APEX' })).toHaveAttribute('src', expect.stringContaining('apex-founder.jpeg'));
  expect(team.queryByAltText(/Foto provisional de CPO/)).not.toBeInTheDocument();
});

test('muestra el testimonio de VILLA SPORT en medio y distingue los ejemplos antes de las preguntas frecuentes', () => {
  render(<ApexLandingPage />);
  const section = screen.getByRole('region', { name: 'Personas que confían en nosotros' });
  expect(section).toHaveAccessibleDescription('Testimonio de VILLA SPORT. Los demás nombres y comentarios son ficticios y se muestran como ejemplo.');
  const cards = within(section).getAllByRole('figure');
  expect(cards).toHaveLength(3);
  ['Directora de academia', 'Director de la academia: EDIXON NELO', 'Representante'].forEach((role, index) => {
    expect(within(cards[index]).getByText(role)).toBeVisible();
    expect(cards[index].querySelector('blockquote')).not.toBeEmptyDOMElement();
    expect(cards[index].querySelector('figcaption strong')).not.toBeEmptyDOMElement();
  });
  const villaSport = within(cards[1]);
  expect(villaSport.getByText('VILLA SPORT')).toBeVisible();
  expect(villaSport.getByRole('img', { name: 'Logo de VILLA SPORT' })).toHaveAttribute('src', `${process.env.PUBLIC_URL || ''}/apex/academias/villasport.png`);
  expect(cards[1].querySelector('blockquote')).toHaveTextContent('Tener los datos de mis atletas y los rosters a la mano me facilita muchísimo el trabajo. Puedo descargar las nóminas de los juegos justo cuando lo necesito desde el teléfono, incluso cuando estoy en la cancha.');
  const faq = screen.getByRole('region', { name: 'Preguntas frecuentes' });
  expect(section.compareDocumentPosition(faq) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
    ['¿Puedo aplicar descuentos automáticos a hermanos o familias?', 'aplica el monto personalizado que tú definas de forma automática.']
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

test.each([
  ['Preguntas', 'apex-preguntas', 'Preguntas frecuentes'],
  ['Nosotros', 'apex-equipo', 'El equipo detrás de APEX'],
  ['Comunidad', 'apex-testimonios', 'Personas que confían en nosotros']
])('el enlace %s apunta a su seccion y cierra el menu movil', (label, id, sectionName) => {
  render(<ApexLandingPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Abrir menú' }));
  const link = screen.getByRole('link', { name: label });
  expect(link).toHaveAttribute('href', `#${id}`);
  expect(screen.getByRole('region', { name: sectionName })).toHaveAttribute('id', id);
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
  const trust = screen.getByRole('region', { name: 'Academias que ya crecen con APEX' });
  const platform = screen.getByRole('region', { name: 'Gestión de alumnos en APEX' });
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