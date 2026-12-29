import React from 'react';
import { createBrowserRouter, RouterProvider, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import Dashboard from './components/Dashboard';
import DashboardOperativo from './components/DashboardOperativo';
import SystemPaymentReminder from './components/SystemPaymentReminder';
import BirthdayReminder from './components/BirthdayReminder';
import Uniformes from './components/Uniformes';
import DashboardUsuario from './components/DashboardUsuario';
import PanelOpciones from './components/PanelOpciones';
import Asistencias from './components/Asistencias';
import PanelOpcionesUsuario from './components/PanelOpcionesUsuario';
import Alumnos from './components/Alumnos';
import Entrenadores from './components/Entrenadores';
import EntrenadoresSedeStaff from './components/EntrenadoresSedeStaff';
import Horarios from './components/Horarios';
import ListadoSolicitudesUniformes from './components/ListadoSolicitudesUniformes';
import PagosAlumno from './components/PagosAlumno';
import { VerificarRecibo } from './components/ReciboPago';
import CampaniasAlumno from './components/CampaniasAlumno';
import PagoAgrupado from './components/PagoAgrupado';
import Mensualidades from './components/Mensualidades';
import Billeteras from './components/Billeteras';
import TablaAlumnos from './components/TablaAlumnos';
import Torneos from './components/Torneos';
import TorneoCrear from './components/TorneoCrear';
import TorneoEquiposView from './components/TorneoEquiposView';
import RosterAtletasView from './components/RosterAtletasView';
import RosterDocumentEditor from './components/RosterDocumentEditor';
import Sedes from './components/Sedes';
import Login from './components/Login';
import LandingPage from './components/LandingPage';
import ApexLandingPage from './components/apex/ApexLandingPage';
import AcademyWrapped from './components/apex/AcademyWrapped';
import Constancias from './components/Constancias';
import ListadoSolicitudesConstancias from './components/ListadoSolicitudesConstancias';
import GestionReposos from './components/GestionReposos';
import Aspirantes from './components/Aspirantes';
import LandingConfig from './components/LandingConfig';
import PaymentConfig from './components/PaymentConfig';
import GeneralConfig from './components/GeneralConfig';
import CategoriasConfig from './components/CategoriasConfig';
import ConciliacionBancaria from './components/ConciliacionBancaria';
import Operaciones from './components/Operaciones';
import Estadisticas from './components/Estadisticas';
import EstadisticasFinanzas from './components/EstadisticasFinanzas';
import MiPerfil from './components/MiPerfil';
import Recaudos from './components/Recaudos';
import Egresos from './components/Egresos';
import CobrosAdicionales from './components/CobrosAdicionales';
import CatalogoCategoriasEgresos from './components/CatalogoCategoriasEgresos';
import TerminosCondiciones from './components/TerminosCondiciones';
import UsuariosAccesos from './components/UsuariosAccesos';
import CumpleanosPostGenerator from './components/CumpleanosPostGenerator';
import SeleccionarPerfil from './components/SeleccionarPerfil';
import EntrenadorMisGrupos from './components/EntrenadorMisGrupos';
import DashboardEntrenador from './components/DashboardEntrenador';
import MiPerfilEntrenador from './components/MiPerfilEntrenador';
import { SedeProvider, useSede } from './context/SedeContext';
import { DolarProvider } from './context/DolarContext';
import './App.css';
import Box from '@mui/material/Box';
import Breadcrumbs from '@mui/material/Breadcrumbs';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { hasAllPermissions } from './utils/permissions';
 // Wrapper para pasar location.state a AlumnoEditar si viene de PanelOpcionesUsuario
import AlumnoEditar from './components/AlumnoEditar';
import SolicitudUniforme from './components/SolicitudUniforme';

function EntrypointAlumnoEditar() {
  const location = useLocation();
  return <AlumnoEditar locationState={location.state} />;
}
                      
export function BackNavigationButton() {
  const navigate = useNavigate();
  const location = useLocation();

  const rutasSinBotonVolver = ['/dashboard', '/dashboard-usuario', '/dashboard-entrenador', '/panelOpciones', '/entrenadores'];
  const esVistaEquiposTorneo = /^\/torneos\/[^/]+\/equipos(?:\/.*)?$/.test(location.pathname);
  const mostrarBotonVolver = !rutasSinBotonVolver.includes(location.pathname) && !esVistaEquiposTorneo;

  if (!mostrarBotonVolver) return null;

  const usuarioRaw = localStorage.getItem('usuario');
  let usuario = null;
  try {
    usuario = usuarioRaw ? JSON.parse(usuarioRaw) : null;
  } catch (_) {
    usuario = null;
  }

  const rolActivo = String(localStorage.getItem('rolActivo') || usuario?.rol || '').trim().toLowerCase();
  const rutaFallback = rolActivo === 'usuario' ? '/dashboard-usuario' : rolActivo === 'entrenador' ? '/dashboard-entrenador' : '/dashboard';

  const handleVolver = () => {
    if (location.pathname === '/mis-grupos' && new URLSearchParams(location.search).get('vista') === 'asistencia') {
      if (location.state?.desdeMisGrupos) {
        navigate(-1);
      } else {
        navigate('/mis-grupos', { replace: true });
      }
      return;
    }
    const atletaEnEdicion = location.pathname.match(/^\/alumno-editar\/([^/]+)$/);
    if (usuario?.rol === 'usuario' && atletaEnEdicion) {
      navigate(`/panel-opciones-usuario/${atletaEnEdicion[1]}`);
      return;
    }
    if (window.history.length > 1) {
      navigate(-1);
      return;
    }
    navigate(rutaFallback);
  };

  return (
    <Box sx={{ mb: 1.25 }}>
      <Button
        variant="text"
        startIcon={<ArrowBackIcon />}
        onClick={handleVolver}
        sx={{
          color: '#64748b',
          fontWeight: 700,
          textTransform: 'none',
          borderRadius: 8,
          px: 0,
          py: 0,
          minWidth: 0,
          fontSize: 16,
          '& .MuiButton-startIcon': {
            mr: 0.6,
            ml: 0,
            '& svg': { fontSize: 18 }
          },
          '&:hover': {
            backgroundColor: 'transparent',
            color: '#334155'
          }
        }}
      >
        Volver
      </Button>
    </Box>
  );
}

function obtenerNombreSede(sede) {
  if (!sede) return '';
  if (typeof sede?.nombre === 'object') {
    return sede.nombre?.nombre || sede.nombre?.label || '';
  }
  return sede?.nombre || sede?.label || '';
}

function SedeBreadcrumb() {
  const location = useLocation();
  const { sedeSeleccionada } = useSede();

  const rutaLabels = [
    { startsWith: '/tabla-alumnos', label: 'Alumnos' },
    { startsWith: '/alumnos', label: 'Alumnos' },
    { startsWith: '/inscripciones', label: 'Inscripciones' },
    { startsWith: '/mensualidades', label: 'Mensualidades' },
    { startsWith: '/billeteras', label: 'Billeteras / Saldos a favor' },
    { startsWith: '/publicaciones/cumpleanos', label: 'Publicaciones' },
    { startsWith: '/solicitud-uniforme', label: 'Solicitud de uniformes' },
    { startsWith: '/listado-solicitudes-uniformes', label: 'Solicitud de uniformes' }
  ];

  const match = rutaLabels.find((item) => location.pathname.startsWith(item.startsWith));
  if (!match) return null;

  const sedeNombre = obtenerNombreSede(sedeSeleccionada) || obtenerNombreSede(location.state?.sede) || 'Todas';

  return (
    <Box sx={{ mb: 1.25 }}>
      <Breadcrumbs separator="›" aria-label="breadcrumb" sx={{ color: '#64748b' }}>
        <Typography variant="body2" sx={{ color: '#64748b', fontWeight: 600 }}>
          Panel
        </Typography>
        <Typography variant="body2" sx={{ color: '#334155', fontWeight: 700 }}>
          {match.label}
        </Typography>
        <Typography variant="body2" sx={{ color: '#0f766e', fontWeight: 700 }}>
          Sede: {sedeNombre}
        </Typography>
      </Breadcrumbs>
    </Box>
  );
}

function RequireSedeSelection({ children }) {
  const { sedeSeleccionada } = useSede();
  const location = useLocation();
  const hasValidSede = Boolean(sedeSeleccionada && sedeSeleccionada._id);

  if (!hasValidSede) {
    return (
      <Navigate
        to="/dashboard"
        replace
        state={{ sedeRequired: true, redirect: location.pathname }}
      />
    );
  }

  return children;
}

function TenantOnlyRoute({ children, allowedTenantIds = [] }) {
  let tenantId = '';
  let rol = '';

  try {
    tenantId = String(localStorage.getItem('tenantId') || '').trim().toLowerCase();
    rol = String(localStorage.getItem('rol') || '').trim().toLowerCase();
  } catch (_) {
    tenantId = '';
    rol = '';
  }

  const isAllowed = allowedTenantIds.map((id) => String(id || '').trim().toLowerCase()).includes(tenantId);
  if (isAllowed) return children;

  return <Navigate to={rol === 'usuario' ? '/dashboard-usuario' : '/dashboard'} replace />;
}

function TenantHostGate({ children }) {
  const [state, setState] = React.useState({ status: 'loading', message: '' });

  React.useEffect(() => {
    let isActive = true;
    const controller = new AbortController();
    const apiBase = (process.env.REACT_APP_API_URL || window.location.origin).replace(/\/$/, '');

    async function validateTenantHost() {
      try {
        const response = await fetch(`${apiBase}/api/tenant/context`, {
          signal: controller.signal,
          headers: {
            'Cache-Control': 'no-cache'
          }
        });

        let payload = null;
        try {
          payload = await response.json();
        } catch (_) {
          payload = null;
        }

        if (!isActive) return;

        if (!response.ok || !payload?.tenantId) {
          setState({
            status: 'invalid',
            message: payload?.error || 'Este host no está registrado para ningún tenant.'
          });
          return;
        }

        setState({ status: 'ready', message: '' });
      } catch (err) {
        if (!isActive || err.name === 'AbortError') return;
        setState({
          status: 'error',
          message: 'No se pudo validar el tenant del host actual.'
        });
      }
    }

    validateTenantHost();

    return () => {
      isActive = false;
      controller.abort();
    };
  }, []);

  if (state.status === 'loading') {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f8fafc', color: '#0f172a', padding: 24 }}>
        <div style={{ textAlign: 'center', maxWidth: 480 }}>
          <h1 style={{ marginBottom: 12 }}>Validando tenant...</h1>
          <p style={{ margin: 0, color: '#475569' }}>Verificando que el host actual esté asociado a una academia registrada.</p>
        </div>
      </div>
    );
  }

  if (state.status === 'invalid' || state.status === 'error') {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f8fafc', color: '#0f172a', padding: 24 }}>
        <div style={{ width: '100%', maxWidth: 560, background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 20, padding: 28, boxShadow: '0 20px 45px rgba(15, 23, 42, 0.08)' }}>
          <p style={{ margin: '0 0 8px', fontSize: 12, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#b91c1c' }}>Host no autorizado</p>
          <h1 style={{ margin: '0 0 12px', fontSize: 28, lineHeight: 1.1 }}>Este subdominio no está habilitado.</h1>
          <p style={{ margin: '0 0 8px', color: '#334155' }}>{state.message}</p>
          <p style={{ margin: 0, color: '#64748b' }}>Host detectado: {window.location.host}</p>
        </div>
      </div>
    );
  }

  return children;
}

function LandingEntryRoute() {
  const host = window.location.hostname.toLowerCase();
  const allowedLandingHosts = ['villasport.com.ve', 'www.villasport.com.ve', 'localhost', '127.0.0.1'];

  if (!allowedLandingHosts.includes(host)) {
    return <Navigate to="/login" replace />;
  }

  return <LandingPage />;
}

function DashboardEntry() {
  const canViewFinanceAndStats = hasAllPermissions(['dashboard.finance', 'dashboard.stats']);
  return <><SystemPaymentReminder />{canViewFinanceAndStats ? <Dashboard /> : <DashboardOperativo />}</>;
}

export function AppRoutes() {
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const adminOnly = ['admin', 'super_admin'];

  const userOnly = ['usuario'];
  const adminAndUser = ['admin', 'super_admin', 'usuario'];

    function SolicitudUniformeWrapper() {
                        const location = useLocation();
                        const alumno = location.state?.alumno || null;
                        const sede = location.state?.sede || null;
                        return <SolicitudUniforme alumno={alumno} sede={sede} />;
                      }

    const isLocalApexPreview = process.env.NODE_ENV === 'development'
      && ['localhost', '127.0.0.1'].includes(window.location.hostname)
      && location.pathname.replace(/\/$/, '') === '/apex';

    if (isLocalApexPreview) return <ApexLandingPage />;

    const isApexPlatformHost = ['apex.com.ve', 'www.apex.com.ve'].includes(window.location.hostname.toLowerCase());
    const pathname = location.pathname.replace(/\/$/, '') || '/';

    if (isApexPlatformHost && pathname === '/') return <ApexLandingPage />;
    if (isApexPlatformHost && pathname === '/login') return <Navigate to="/" replace />;

    return (
            <TenantHostGate>
              <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/verificar/:numero" element={<VerificarRecibo />} />
              <Route path="/seleccionar-perfil" element={<ProtectedRoute><SeleccionarPerfil /></ProtectedRoute>} />
              <Route path="/" element={<LandingEntryRoute />} />
              <Route path="/*" element={
                <ProtectedRoute>
                  <div style={{ display: 'flex', width: '100%', maxWidth: '100%', overflowX: 'hidden' }}>
                    <Sidebar
                      variant={isMobile ? 'temporary' : 'permanent'}
                      open={drawerOpen}
                      onClose={() => setDrawerOpen(false)}
                    />
                    <div style={{ flex: 1, minWidth: 0, maxWidth: '100%', minHeight: '100vh', display: 'flex', flexDirection: 'column', background: '#FFFFFF', overflowX: 'hidden' }}>
                      <Header
                        onMenuClick={isMobile ? () => setDrawerOpen(true) : undefined}
                      />
                      <main style={{ flex: 1, minWidth: 0, maxWidth: '100%', overflowX: 'hidden', padding: 16, background: '#FFFFFF', color: '#0B0F2A' }}>
                        <BackNavigationButton />
                        <SedeBreadcrumb />
                        <BirthdayReminder />
                        <Routes>
                          <Route path="dashboard" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['dashboard.view']}><DashboardEntry /></ProtectedRoute>} />
                          <Route path="dashboard-entrenador" element={<ProtectedRoute allowedRoles={['entrenador']}><DashboardEntrenador /></ProtectedRoute>} />
                          <Route path="sin-acceso" element={<ProtectedRoute allowedRoles={['entrenador']}><Navigate to="/dashboard-entrenador" replace /></ProtectedRoute>} />
                          <Route path="mis-grupos" element={<ProtectedRoute allowedRoles={['entrenador']} requiredPermissions={['asistencias.view']}><EntrenadorMisGrupos /></ProtectedRoute>} />
                          <Route path="alumnos" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['alumnos.view']}><RequireSedeSelection><Alumnos /></RequireSedeSelection></ProtectedRoute>} />
                          <Route path="asistencias" element={
                            <ProtectedRoute requiredPermissions={['asistencias.view']}>
                              {String(localStorage.getItem('rolActivo') || localStorage.getItem('rol') || '').trim().toLowerCase() === 'entrenador'
                                ? <Navigate to="/mis-grupos" replace />
                                : <Asistencias />}
                            </ProtectedRoute>
                          } />
                          <Route path="entrenadores" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['entrenadores.view']}><Entrenadores /></ProtectedRoute>} />
                          <Route path="entrenadores-sede" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['entrenadores.view']}><RequireSedeSelection><EntrenadoresSedeStaff /></RequireSedeSelection></ProtectedRoute>} />
                          <Route path="horarios" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['horarios.view', 'horarios.manage']} requireAllPermissions={false}><Horarios /></ProtectedRoute>} />
                          <Route path="listado-solicitudes-uniformes" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['solicitudes_uniformes.view']}><ListadoSolicitudesUniformes /></ProtectedRoute>} />
                          <Route path="pagos-alumno/:alumnoId" element={<ProtectedRoute allowedRoles={adminAndUser}><PagosAlumno /></ProtectedRoute>} />
                          <Route path="campanias-alumno/:alumnoId" element={<ProtectedRoute allowedRoles={userOnly}><CampaniasAlumno /></ProtectedRoute>} />
                          <Route path="pagos-agrupados" element={<ProtectedRoute allowedRoles={userOnly}><PagoAgrupado /></ProtectedRoute>} />
                          <Route
                            path="inscripciones"
                            element={(
                              <ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['mensualidades.view']}>
                                <Mensualidades pageTitle="Inscripciones" viewMode="inscripciones" />
                              </ProtectedRoute>
                            )}
                          />
                          <Route path="mensualidades" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['mensualidades.view']}><Mensualidades /></ProtectedRoute>} />
                          <Route path="billeteras" element={<ProtectedRoute requiredPermissions={['mensualidades.view']}><Billeteras /></ProtectedRoute>} />
                          <Route
                            path="mensualidades/insolventes"
                            element={(
                              <ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['mensualidades.insolventes.view']}>
                                <Mensualidades initialEstado="Insolvente" pageTitle="Mensualidades insolventes" onlyInsolventes />
                              </ProtectedRoute>
                            )}
                          />
                          <Route path="sedes" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['sedes.view']}><Sedes /></ProtectedRoute>} />
                          <Route path="panelOpciones" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['alumnos.view', 'mensualidades.view', 'solicitudes_uniformes.view', 'asistencias.view']} requireAllPermissions={false}><PanelOpciones /></ProtectedRoute>} />
                          <Route path="tabla-alumnos" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['alumnos.view']}><TablaAlumnos /></ProtectedRoute>} />
                          <Route path="alumno/:id" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['alumnos.view']}>{React.createElement(require('./components/AlumnoDetalle').default)}</ProtectedRoute>} />
                          <Route path="alumno/editar/:id" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['alumnos.view']}>{React.createElement(require('./components/AlumnoEditar').default)}</ProtectedRoute>} />
                          <Route path="alumno-editar/:id" element={<ProtectedRoute allowedRoles={adminAndUser}><EntrypointAlumnoEditar /></ProtectedRoute>} />
                          <Route path="torneos" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['torneos.view', 'torneos.manage']} requireAllPermissions={false}><Torneos /></ProtectedRoute>} />
                          <Route path="torneos/crear" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['torneos.manage']}><TorneoCrear /></ProtectedRoute>} />
                          <Route path="torneos/:torneoId/equipos" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['rosters.view', 'rosters.manage']} requireAllPermissions={false}><TorneoEquiposView /></ProtectedRoute>} />
                          <Route path="torneos/:torneoId/equipos/:rosterId/atletas" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['rosters.manage']}><RosterAtletasView /></ProtectedRoute>} />
                          <Route path="torneos/:torneoId/equipos/:rosterId/documento" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['rosters.manage']}><RosterDocumentEditor /></ProtectedRoute>} />
                          <Route path="dashboard-usuario" element={<ProtectedRoute allowedRoles={userOnly}><DashboardUsuario /></ProtectedRoute>} />
                          <Route path="constancias" element={<ProtectedRoute allowedRoles={adminAndUser} requiredPermissions={['constancias.view']}><Constancias /></ProtectedRoute>} />
                          <Route path="solicitudes-constancias" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['solicitudes_constancias.view']}><TenantOnlyRoute allowedTenantIds={['esporta']}><ListadoSolicitudesConstancias /></TenantOnlyRoute></ProtectedRoute>} />
                          <Route path="panel-opciones-usuario/:alumnoId" element={<ProtectedRoute allowedRoles={userOnly}><PanelOpcionesUsuario /></ProtectedRoute>} />
                          <Route path="solicitud-uniforme" element={<ProtectedRoute allowedRoles={userOnly}><SolicitudUniformeWrapper /></ProtectedRoute>} />
                          <Route path="uniformes" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['tienda.view']}><Uniformes /></ProtectedRoute>} />
                          <Route path="configuracion" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['configuracion.view', 'configuracion.manage']} requireAllPermissions={false}><PaymentConfig /></ProtectedRoute>} />
                          <Route path="config-general" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['configuracion.view', 'configuracion.manage']} requireAllPermissions={false}><GeneralConfig /></ProtectedRoute>} />
                          <Route path="config-categorias" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['configuracion.view', 'configuracion.manage']} requireAllPermissions={false}><CategoriasConfig /></ProtectedRoute>} />
                          <Route path="config-pagos" element={<Navigate to="/configuracion" replace />} />
                          <Route path="aspirantes" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['aspirantes.view', 'aspirantes.manage']} requireAllPermissions={false}><TenantOnlyRoute allowedTenantIds={['villasport']}><Aspirantes /></TenantOnlyRoute></ProtectedRoute>} />
                          <Route path="estadisticas" element={<Navigate to="/estadisticas/resumen" replace />} />
                          <Route path="estadisticas/resumen" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['dashboard.stats']}><Estadisticas /></ProtectedRoute>} />
                          <Route path="estadisticas/wrapped" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['dashboard.stats']}><AcademyWrapped /></ProtectedRoute>} />
                          <Route path="estadisticas/finanzas" element={<Navigate to="/estadisticas/financiero" replace />} />
                          <Route path="estadisticas/finanzas/ingresos" element={<Navigate to="/estadisticas/financiero" replace />} />
                          <Route path="estadisticas/finanzas/egresos" element={<Navigate to="/estadisticas/financiero" replace />} />
                          <Route path="estadisticas/finanzas/balance" element={<Navigate to="/estadisticas/financiero" replace />} />
                          <Route path="estadisticas/financiero" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['dashboard.finance']}><EstadisticasFinanzas /></ProtectedRoute>} />
                          <Route path="config-landing" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['landing.view', 'landing.manage']} requireAllPermissions={false}><TenantOnlyRoute allowedTenantIds={['villasport']}><LandingConfig /></TenantOnlyRoute></ProtectedRoute>} />
                          <Route path="conciliacion-bancaria" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['conciliacion.view', 'conciliacion.manage']} requireAllPermissions={false}><ConciliacionBancaria /></ProtectedRoute>} />
                          <Route path="operaciones" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['operaciones.view']}><Operaciones /></ProtectedRoute>} />
                          <Route path="mi-perfil" element={
                            <ProtectedRoute allowedRoles={['admin', 'super_admin', 'entrenador']} requiredPermissions={['configuracion.view']}>
                              {String(localStorage.getItem('rolActivo') || localStorage.getItem('rol') || '').trim().toLowerCase() === 'entrenador'
                                ? <MiPerfilEntrenador />
                                : <MiPerfil />}
                            </ProtectedRoute>
                          } />
                          <Route path="alumno/reposos/:id" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['alumnos.view']}><GestionReposos /></ProtectedRoute>} />
                          <Route path="recaudos" element={<ProtectedRoute allowedRoles={adminAndUser} requiredPermissions={['recaudos.view']}><Recaudos /></ProtectedRoute>} />
                          <Route path="egresos" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['egresos.view']}><Egresos /></ProtectedRoute>} />
                          <Route path="cobros-adicionales" element={<ProtectedRoute allowedRoles={['admin', 'super_admin']} requiredPermissions={['cobros_adicionales.view']}><CobrosAdicionales /></ProtectedRoute>} />
                          <Route path="config-catalogo-egresos" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['egresos.view']}><CatalogoCategoriasEgresos /></ProtectedRoute>} />
                          <Route path="publicaciones/cumpleanos" element={<ProtectedRoute allowedRoles={adminOnly} requiredPermissions={['publicaciones.view', 'publicaciones.manage']} requireAllPermissions={false}><CumpleanosPostGenerator /></ProtectedRoute>} />
                          <Route path="terminos-condiciones" element={<ProtectedRoute allowedRoles={adminAndUser} requiredPermissions={['reglamento.view']}><TerminosCondiciones /></ProtectedRoute>} />
                          <Route path="usuarios" element={<ProtectedRoute allowedRoles={['super_admin']} requiredPermissions={['usuarios.manage', 'roles.manage']}><UsuariosAccesos /></ProtectedRoute>} />
                        </Routes>
                      </main>
                    </div>
                  </div>
                </ProtectedRoute>
              } />
              </Routes>
            </TenantHostGate>
    );
}

const router = createBrowserRouter([{ path: '*', element: <AppRoutes /> }]);

function App() {
  return (
    <SedeProvider>
      <DolarProvider>
        <RouterProvider router={router} />
      </DolarProvider>
    </SedeProvider>
  );
}

export default App;
