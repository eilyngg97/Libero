import React, { useState } from 'react';
import { Dialog, DialogTitle, DialogContent, IconButton } from '@mui/material';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import PlayCircleFilledRounded from '@mui/icons-material/PlayCircleFilledRounded';
import MenuRounded from '@mui/icons-material/MenuRounded';
import CloseRounded from '@mui/icons-material/CloseRounded';
import AutoAwesomeRounded from '@mui/icons-material/AutoAwesomeRounded';
import EmailOutlined from '@mui/icons-material/EmailOutlined';
import PhoneOutlined from '@mui/icons-material/PhoneOutlined';
import LocationOnOutlined from '@mui/icons-material/LocationOnOutlined';
import Instagram from '@mui/icons-material/Instagram';
import GroupsOutlined from '@mui/icons-material/GroupsOutlined';
import PaymentsOutlined from '@mui/icons-material/PaymentsOutlined';
import ApartmentOutlined from '@mui/icons-material/ApartmentOutlined';
import DescriptionOutlined from '@mui/icons-material/DescriptionOutlined';
import BarChartOutlined from '@mui/icons-material/BarChartOutlined';
import VerifiedUserOutlined from '@mui/icons-material/VerifiedUserOutlined';
import logo from '../../assets/logos/logo_apex.png';
import rostersLaptop from '../../assets/apex-rosters-laptop.png';
import dashboardMockup from '../../assets/apex-dashboard-mockup.png';
import founderPortrait from '../../assets/apex-founder.jpeg';
import './ApexLandingPage.css';

const whatsappContactUrl = 'https://wa.me/584125163627';
const demoUrl = `${whatsappContactUrl}?text=${encodeURIComponent('Hola, quiero una demostración de APEX para mi club.')}`;
const advisorUrl = `${whatsappContactUrl}?text=${encodeURIComponent('Hola, quiero hablar con un asesor de APEX para mi club.')}`;

const topics = {
  Plataforma: 'Tu academia cuenta con su propio subdominio. El equipo accede según sus permisos y los representantes pueden consultar sus pagos desde su portal.',
  Beneficios: 'Menos tareas repetitivas, mayor control de la cobranza e información organizada para tomar decisiones.'
};

const solutions = [
  {
    title: 'Gestión de alumnos',
    description: 'Controla inscripciones, becas, estatus y expedientes desde un único lugar.',
    details: 'Centraliza la información de tus atletas y sus representantes. Consulta sus expedientes, organiza las inscripciones y mantén al día sus becas y estatus sin depender de planillas separadas.',
    Icon: GroupsOutlined,
    tone: 'purple'
  },
  {
    title: 'Pagos y finanzas',
    description: 'Gestiona mensualidades, recaudos, egresos y conciliaciones con total claridad.',
    details: 'Lleva el control de las mensualidades y los movimientos de tu club desde una misma plataforma. Consulta los pagos y organiza los recaudos, egresos y conciliaciones para dar seguimiento a tus finanzas.',
    Icon: PaymentsOutlined,
    tone: 'orange'
  },
  {
    title: 'Múltiples sedes',
    description: 'Supervisa cada academia, sus entrenadores y alumnos en tiempo real.',
    details: 'Organiza las distintas sedes de tu academia sin perder la visión del conjunto. Consulta la información de sus entrenadores y alumnos desde un mismo lugar.',
    Icon: ApartmentOutlined,
    tone: 'blue'
  },
  {
    title: 'Documentos al instante',
    description: 'Genera constancias, reglamentos y nóminas sin procesos manuales.',
    details: 'Simplifica la preparación de constancias, reglamentos y nóminas de tu organización. Mantén la documentación de tu club organizada y reduce las tareas repetitivas.',
    Icon: DescriptionOutlined,
    tone: 'blue'
  },
  {
    title: 'Reportes inteligentes',
    description: 'Toma mejores decisiones con estadísticas claras y datos siempre actualizados.',
    details: 'Consulta las estadísticas de tu academia para entender cómo va tu organización. Reúne la información de tu operación y apóyate en datos claros para planificar los próximos pasos de tu club.',
    Icon: BarChartOutlined,
    tone: 'purple'
  },
  {
    title: 'Control y seguridad',
    description: 'Define usuarios, permisos y accesos para mantener tu operación protegida.',
    details: 'Organiza los accesos de tu equipo según sus responsabilidades. Define usuarios y permisos para que cada persona consulte y gestione la información que le corresponde.',
    Icon: VerifiedUserOutlined,
    tone: 'orange'
  }
];

const frequentlyAskedQuestions = [
  {
    question: '¿Funciona desde el teléfono?',
    answer: 'Sí, y no tienes que instalar nada. APEX funciona desde el navegador de tu computadora, tablet o celular. Empiezas en la cancha desde el teléfono, terminas en casa en la PC, y todo se sincroniza al instante.'
  },
  {
    question: '¿Sirve para cualquier deporte?',
    answer: 'Voleibol, fútbol, básquet, natación… da igual tu disciplina. APEX se adapta a cualquier deporte, porque lo que necesitas organizar es lo mismo: atletas, pagos, equipos y torneos.'
  },
  {
    question: '¿Cuánto cuesta?',
    answer: 'Los planes empiezan desde 20 dólares al mes. Mucho menos de lo que te cuesta perder horas con planillas y cobros desordenados. Escríbenos por DM y te decimos cuál plan va con tu club.'
  },
  {
    question: '¿Es difícil de usar?',
    answer: 'Para nada. APEX está hecho por y para gente del deporte, no para expertos en tecnología. Todo es claro e intuitivo, y desde el primer día ya estás organizando a tu club.'
  },
  {
    question: '¿Mis datos están seguros?',
    answer: 'Sí. Toda la información viaja cifrada mediante conexión segura HTTPS. Y como todo vive en la nube, no la pierdes si se te daña o se te pierde el teléfono o la computadora.'
  },
  {
    question: '¿Puedo probarlo antes de pagar?',
    answer: '¡Claro! Tienes 15 días de prueba para usar APEX con tu propio club antes de decidir. Escríbenos por DM y te la activamos.'
  },
  {
    question: '¿El sistema calcula automáticamente la tasa oficial del día (BCV)?',
    answer: 'Sí. Defines tus mensualidades en dólares y APEX las calcula en bolívares con la tasa oficial del BCV del día, de forma automática. Tus ingresos quedan protegidos contra la devaluación y tus atletas siempre saben exactamente cuánto pagar.'
  },
  {
    question: '¿Puedo aplicar descuentos automáticos a hermanos o familias?',
    answer: '¡Totalmente! APEX agrupa a los atletas bajo su representante familiar y aplica el descuento que tú definas de forma automática. Así no tienes que hacer cálculos a mano cada mes, y las familias con varios hijos en el club ven reflejado su beneficio sin errores.'
  }
];

const trustedAcademies = [
  { name: 'Villasport', file: 'villasport.png' },
  { name: 'Academia Fénix', file: 'fenix.png' },
  { name: 'Olympykus', file: 'olympykus.jpeg' },
    { name: 'Club Villa Cantevista', file: 'cantevista.png' },
    { name: 'Esporta', file: 'esporta.png' },
  { name: 'Starvolley', file: 'starvolley.png' },
  { name: 'E.B.E.R.', file: 'eber.png' },
  { name: 'Zenith', file: 'zenith.png' },
    { name: 'Monarca', file: 'monarca.jpeg' },
    { name: 'Elite', file: 'elite.png' },
  { name: 'Bigstars', file: 'bigstars.jpeg' },
  { name: 'Starelite', file: 'starelite.jpg' },

];

function AcademyLogo({ name, file }) {
  const [unavailable, setUnavailable] = useState(false);
  return (
    <li className="apex-academy">
      {unavailable ? <span className="apex-academy-name">{name}</span> : (
        <img src={`${process.env.PUBLIC_URL || ''}/apex/academias/${file}`} alt={name} width="160" height="112" onError={() => setUnavailable(true)} />
      )}
    </li>
  );
}

export function PlatformPreview() {
  return (
    <section id="apex-plataforma" className="apex-platform-preview" aria-label="APEX en escritorio y móvil">
      <img className="apex-dashboard-mockup" src={dashboardMockup} alt="Dashboard de APEX en computadora y teléfono con resumen de alumnos, ingresos, egresos y sedes" width="1750" height="890" loading="lazy" decoding="async" />
    </section>
  );
}

export function getAcademyLoginUrl(value) {
  const slug = value.trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug)) return '';
  return `https://${slug}.apex.com.ve/login`;
}

export default function ApexLandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [panel, setPanel] = useState('');
  const [academy, setAcademy] = useState('');
  const [error, setError] = useState('');
  const selectedSolution = solutions.find(({ title }) => title === panel);

  function openPanel(name) {
    setMenuOpen(false);
    setError('');
    setPanel(name);
  }

  function accessAcademy(event) {
    event.preventDefault();
    const url = getAcademyLoginUrl(academy);
    if (!url) {
      setError('Introduce solo el nombre del subdominio, por ejemplo: villasport.');
      return;
    }
    window.location.assign(url);
  }

  return (
    <div className="apex-page">
      <header className="apex-header">
        <div className="apex-header-inner">
          <a className="apex-brand" href="#apex-inicio" aria-label="APEX, inicio">
            <span className="apex-brand-symbol"><img src={logo} alt="" /></span>
            <span>APEX</span>
          </a>
          <nav className={`apex-nav${menuOpen ? ' is-open' : ''}`} aria-label="Navegación principal" id="apex-navigation">
            <a href="#apex-soluciones" onClick={() => setMenuOpen(false)}>Soluciones</a>
            {Object.keys(topics).map((name) => (
              <button type="button" key={name} onClick={() => openPanel(name)}>{name}</button>
            ))}
            <a href="#apex-preguntas" onClick={() => setMenuOpen(false)}>Preguntas</a>
          </nav>
          <div className="apex-header-actions">
            <button type="button" className="apex-button apex-button-outline apex-login" onClick={() => openPanel('Iniciar sesión')}>Iniciar sesión</button>
            <a className="apex-button apex-button-primary apex-demo" href={demoUrl} target="_blank" rel="noopener noreferrer">Solicitar demo</a>
            <button type="button" className="apex-menu-toggle" aria-label={menuOpen ? 'Cerrar menú' : 'Abrir menú'} aria-expanded={menuOpen} aria-controls="apex-navigation" onClick={() => setMenuOpen(!menuOpen)}>
              {menuOpen ? <CloseRounded /> : <MenuRounded />}
            </button>
          </div>
        </div>
      </header>
      <main id="apex-inicio" className="apex-hero">
        <div className="apex-hero-inner">
          <p className="apex-eyebrow"><span aria-hidden="true" />La nueva forma de gestionar tu academia</p>
          <h1>Tu academia merece<span>llegar más lejos</span></h1>
          <p className="apex-description">Centraliza alumnos, pagos, sedes y estadísticas en una plataforma diseñada para que tu organización deportiva crezca sin límites.</p>
          <div className="apex-hero-actions">
            <a className="apex-button apex-button-primary" href={demoUrl} target="_blank" rel="noopener noreferrer">Quiero una demostración<ArrowForwardRounded aria-hidden="true" /></a>
            <button type="button" className="apex-button apex-button-outline" onClick={() => openPanel('Plataforma')}><PlayCircleFilledRounded aria-hidden="true" />Ver cómo funciona</button>
          </div>
        </div>
      </main>
      <section className="apex-trust" aria-labelledby="apex-trust-title">
        <div className="apex-trust-inner">
          <div className="apex-trust-heading">
            <h2 id="apex-trust-title">La confianza se juega en equipo</h2>
            <p>Academias que confían en <strong>APEX</strong></p>
          </div>
          <div className="apex-marquee" tabIndex={0} role="region" aria-label="Logos de academias">
            <div className="apex-marquee-track" style={{ '--apex-strip-duration': `${trustedAcademies.length * 6}s` }}>
              <ul className="apex-academies" aria-label="Academias clientes">
                {trustedAcademies.map((item) => <AcademyLogo key={item.file} {...item} />)}
              </ul>
              <ul className="apex-academies apex-academies-copy" aria-hidden="true">
                {trustedAcademies.map((item) => <AcademyLogo key={item.file} {...item} />)}
              </ul>
            </div>
          </div>
        </div>
      </section>
      <section id="apex-soluciones" className="apex-solutions" aria-labelledby="apex-solutions-title">
        <div className="apex-solutions-inner">
          <div className="apex-solutions-heading">
            <p className="apex-solutions-eyebrow">Una solución completa</p>
            <h2 id="apex-solutions-title">Menos tareas. Más tiempo para <span>hacer crecer tu club.</span></h2>
            <p>Reúne toda tu operación en una plataforma simple, potente y pensada para organizaciones deportivas.</p>
          </div>
          <div className="apex-solutions-grid">
            {solutions.map(({ title, description, Icon, tone }) => (
              <article className="apex-solution-card" key={title}>
                <span className={`apex-solution-icon apex-solution-icon-${tone}`} aria-hidden="true"><Icon /></span>
                <h3>{title}</h3>
                <p>{description}</p>
                <button type="button" aria-label={`Conocer más sobre ${title.toLowerCase()}`} onClick={() => openPanel(title)}>Conocer más<ArrowForwardRounded aria-hidden="true" /></button>
              </article>
            ))}
          </div>
        </div>
      </section>
      <PlatformPreview />
      <section id="apex-rosters" className="apex-rosters" aria-label="Rosters de tu club en APEX">
        <div className="apex-rosters-stage">
          <p className="apex-rosters-word" aria-hidden="true">ROSTERS</p>
          <img className="apex-rosters-laptop" src={rostersLaptop} alt="Laptop con el editor de rosters de APEX para organizar la nómina de tu equipo" width="1536" height="1024" loading="lazy" decoding="async" />
        </div>
      </section>
      <section id="apex-equipo" className="apex-team" aria-labelledby="apex-team-title">
        <div className="apex-team-inner">
          <div className="apex-team-heading">
            <p className="apex-eyebrow"><span aria-hidden="true" />Nuestro equipo</p>
            <h2 id="apex-team-title">El equipo detrás de <span>APEX</span></h2>
            <p>Pasión por el deporte. Visión para transformar su gestión.</p>
            <p>Construimos APEX para simplificar el día a día de las organizaciones deportivas y darles más tiempo para crecer.</p>
          </div>
          <div className="apex-team-cards">
            <figure className="apex-team-card">
              <img src={founderPortrait} alt="Founder & CEO / CTO de APEX" width="1254" height="1254" loading="lazy" decoding="async" />
              <figcaption>
                <span>APEX</span>
                <strong>FOUNDER &amp; CEO / CTO</strong>
              </figcaption>
            </figure>
            <figure className="apex-team-card">
              <img src={founderPortrait} alt="Foto provisional de CPO & Co-founder de APEX" width="1254" height="1254" loading="lazy" decoding="async" />
              <figcaption>
                <span>APEX</span>
                <strong>CPO &amp; Co-founder</strong>
              </figcaption>
            </figure>
          </div>
        </div>
      </section>
      <section id="apex-preguntas" className="apex-faq" aria-labelledby="apex-faq-title">
        <div className="apex-faq-inner">
          <div className="apex-faq-heading">
            <p className="apex-eyebrow"><span aria-hidden="true" />Todo claro, dentro y fuera de la cancha</p>
            <h2 id="apex-faq-title">Preguntas <span>frecuentes</span></h2>
            <p>Conoce cómo APEX te ayuda a organizar tu club y enfocarte en lo que más importa: el deporte.</p>
          </div>
          <div className="apex-faq-list">
            {frequentlyAskedQuestions.map(({ question, answer }, index) => (
              <details className="apex-faq-item" key={question}>
                <summary>
                  <span className="apex-faq-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                  <h3>{question}</h3>
                  <span className="apex-faq-toggle" aria-hidden="true" />
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
      <section className="apex-cta" aria-labelledby="apex-cta-title">
        <div className="apex-cta-card">
          <span className="apex-cta-icon" aria-hidden="true"><AutoAwesomeRounded /></span>
          <h2 id="apex-cta-title">Tu próxima etapa de crecimiento comienza aquí.</h2>
          <p>Conoce APEX en acción y descubre cómo transformar la gestión de tu organización deportiva.</p>
          <div className="apex-cta-actions">
            <a className="apex-button apex-cta-primary" href={demoUrl} target="_blank" rel="noopener noreferrer">Agendar una demo<ArrowForwardRounded aria-hidden="true" /></a>
            <a className="apex-button apex-button-outline" href={advisorUrl} target="_blank" rel="noopener noreferrer">Hablar con un asesor</a>
          </div>
        </div>
      </section>
      <footer className="apex-footer">
        <div className="apex-footer-inner">
          <div className="apex-footer-top">
            <div className="apex-footer-brand">
              <a className="apex-brand" href="#apex-inicio" aria-label="APEX, volver al inicio">
                <span className="apex-brand-symbol"><img src={logo} alt="" /></span>
                <span>APEX</span>
              </a>
              <p>La gestión de tu club, al siguiente nivel. Más tiempo para el deporte, menos para las tareas.</p>
            </div>
            <div className="apex-footer-contact">
              <h2>Hablemos de tu club</h2>
              <address>
                <a href="mailto:apexsistema2026@gmail.com"><EmailOutlined aria-hidden="true" /><span>apexsistema2026@gmail.com</span></a>
                <a href="tel:+584125163627"><PhoneOutlined aria-hidden="true" /><span>+58 412 516 3627</span></a>
                <p><LocationOnOutlined aria-hidden="true" /><span>Barquisimeto, Lara</span></p>
              </address>
            </div>
            <div className="apex-footer-social">
              <h2>Síguenos</h2>
              <a href="https://www.instagram.com/apex.sistemadeportivo/" target="_blank" rel="noopener noreferrer"><Instagram aria-hidden="true" /><span>@apex.sistemadeportivo</span></a>
              <p>Conecta con APEX dentro y fuera de la cancha.</p>
            </div>
          </div>
          <div className="apex-footer-bottom">
            <p>© {new Date().getFullYear()} APEX. Todos los derechos reservados.</p>
            <span>Hecho para el deporte.</span>
          </div>
        </div>
      </footer>
      <Dialog open={Boolean(panel)} onClose={() => setPanel('')} aria-labelledby="apex-dialog-title" maxWidth="sm" fullWidth PaperProps={{ className: 'apex-dialog' }}>
        <DialogTitle sx={{ pr: 7 }} id="apex-dialog-title">{panel}</DialogTitle>
        <IconButton aria-label="Cerrar" onClick={() => setPanel('')} sx={{ position: 'absolute', top: 12, right: 12, color: 'inherit' }}><CloseRounded /></IconButton>
        <DialogContent>
          {panel === 'Iniciar sesión' ? (
            <form className="apex-access-form" onSubmit={accessAcademy}>
              <label htmlFor="apex-academy">Subdominio de tu academia</label>
              <div className="apex-domain-field"><input id="apex-academy" value={academy} onChange={(event) => { setAcademy(event.target.value); setError(''); }} placeholder="villasport" autoComplete="off" required aria-describedby={error ? 'apex-access-error' : undefined} aria-invalid={Boolean(error)} /><span>.apex.com.ve</span></div>
              {error && <p id="apex-access-error" role="alert">{error}</p>}
              <button className="apex-button apex-button-primary" type="submit">Ir a mi academia<ArrowForwardRounded /></button>
            </form>
          ) : selectedSolution ? (
            <>
              <p>{selectedSolution.details}</p>
              <a className="apex-button apex-button-primary" href={demoUrl} target="_blank" rel="noopener noreferrer">Solicitar una demostración<ArrowForwardRounded aria-hidden="true" /></a>
            </>
          ) : <p>{topics[panel]}</p>}
        </DialogContent>
      </Dialog>
    </div>
  );
}