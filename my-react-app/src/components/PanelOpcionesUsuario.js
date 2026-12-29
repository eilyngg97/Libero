import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Box, Typography, Grid, IconButton, Button, Chip, Avatar, Alert, CircularProgress, Dialog, DialogActions, DialogContent } from '@mui/material';
import NotificationsIcon from '@mui/icons-material/Notifications';
import PersonIcon from '@mui/icons-material/Person';
import DescriptionIcon from '@mui/icons-material/Description';
import ShoppingBagIcon from '@mui/icons-material/ShoppingBag';
import CampaignOutlinedIcon from '@mui/icons-material/CampaignOutlined';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import PendingActionsIcon from '@mui/icons-material/PendingActions';
import SavingsOutlinedIcon from '@mui/icons-material/SavingsOutlined';
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined';
import CloseIcon from '@mui/icons-material/Close';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import ArrowForwardIosIcon from '@mui/icons-material/ArrowForwardIos';
import { mediaUrl } from '../utils/mediaUrl';
import TerminosPendientesAlert from './TerminosPendientesAlert.js';
import ConsentimientoWhatsApp from './ConsentimientoWhatsApp';
import { useDolar } from '../context/DolarContext';

const normalizarDiaMes = (value) => {
  const numero = Number(value);
  if (!Number.isInteger(numero) || numero < 1 || numero > 31) return null;
  return numero;
};

const estiloIndicadorTarjeta = {
  height: 'auto',
  minHeight: 24,
  maxWidth: 'calc(100% - 42px)',
  color: '#ffffff',
  fontWeight: 800,
  border: '1px solid rgba(255,255,255,0.24)',
  '& .MuiChip-label': {
    px: 0.75,
    py: 0.25,
    whiteSpace: 'normal',
    textAlign: 'center',
    lineHeight: 1.2,
    fontSize: { xs: 10, sm: 12 }
  }
};

const construirFechaPeriodoConDia = (mes, anio, dia) => {
  const ultimoDiaMes = new Date(anio, mes, 0).getDate();
  const diaAjustado = Math.min(Math.max(1, Number(dia) || 1), ultimoDiaMes);
  return new Date(anio, mes - 1, diaAjustado);
};

const parseFechaSinDesfase = (value) => {
  if (!value) return null;
  const raw = String(value).trim();
  const matchIso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (matchIso) {
    const year = Number(matchIso[1]);
    const month = Number(matchIso[2]);
    const day = Number(matchIso[3]);
    const fecha = new Date(year, month - 1, day);
    return Number.isNaN(fecha.getTime()) ? null : fecha;
  }

  const fecha = new Date(value);
  if (Number.isNaN(fecha.getTime())) return null;

  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric'
  }).formatToParts(fecha);
  const obtenerParte = (tipo) => Number(partes.find((parte) => parte.type === tipo)?.value);
  return new Date(obtenerParte('year'), obtenerParte('month') - 1, obtenerParte('day'));
};

function PanelOpcionesUsuario() {
   const location = useLocation();
  const navigate = useNavigate();
  const { alumnoId } = useParams();
  const [alumno, setAlumno] = useState(null);
  const [alumnoLoading, setAlumnoLoading] = useState(true);
  const [alumnoError, setAlumnoError] = useState('');
  const [intentoAlumno, setIntentoAlumno] = useState(0);
  const [loadingRep, setLoadingRep] = useState(false);
  const [avisoExpedienteOpen, setAvisoExpedienteOpen] = useState(false);
  const [, setTorneosAlumno] = useState([]);
  const [, setTorneosLoading] = useState(false);
  const [, setTorneosError] = useState('');
  const [mensualidades, setMensualidades] = useState([]);
  const [mensualidadesLoading, setMensualidadesLoading] = useState(false);
  const [mensualidadesError, setMensualidadesError] = useState('');
  const [, setJuegosAlumno] = useState([]);
  const [, setJuegosLoading] = useState(false);
  const [, setJuegosError] = useState('');
  const [pedidosUniforme, setPedidosUniforme] = useState([]);
  const [uniformesLoading, setUniformesLoading] = useState(false);
  const [uniformesError, setUniformesError] = useState('');
  const [cargosCampania, setCargosCampania] = useState([]);
  const [campaniasLoading, setCampaniasLoading] = useState(true);
  const [campaniasError, setCampaniasError] = useState('');
  const sede = alumno?.sede || location.state?.sede;
  const token = localStorage.getItem('token');
  const tenantId = String(localStorage.getItem('tenantId') || '').trim().toLowerCase();
  const esUsuarioEsporta = tenantId === 'esporta';
  const saldoAFavorActual = Number(alumno?.saldo_a_favor_mensualidades) || 0;
  const { dolar } = useDolar();
  const monedaCobro = String(dolar?.moneda || 'USD').toUpperCase() === 'EUR' ? 'EUR' : 'USD';
  const simboloMonedaCobro = monedaCobro === 'EUR' ? '€' : '$';
  const avisoExpedienteKey = alumno?._id ? `aviso-expediente-leido:${tenantId}:${alumno._id}` : '';

  useEffect(() => {
    const controller = new AbortController();
    setAlumno(null);
    setAlumnoLoading(true);
    setAlumnoError('');
    const cargarAlumno = async () => {
      try {
        if (!alumnoId) throw new Error('No se indicó el atleta solicitado.');
        const res = await fetch(`${process.env.REACT_APP_API_URL}/api/alumnos/${encodeURIComponent(alumnoId)}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          cache: 'no-store',
          signal: controller.signal
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || data?.msg || 'No se pudieron cargar los datos del atleta.');
        if (!data || typeof data._id !== 'string' || data._id !== alumnoId) {
          throw new Error('El servidor no devolvió los datos del atleta solicitado.');
        }
        if (!controller.signal.aborted) setAlumno(data);
      } catch (error) {
        if (!controller.signal.aborted) setAlumnoError(error.message || 'No se pudieron cargar los datos del atleta.');
      } finally {
        if (!controller.signal.aborted) setAlumnoLoading(false);
      }
    };
    cargarAlumno();
    return () => controller.abort();
  }, [alumnoId, token, intentoAlumno]);

  useEffect(() => {
    if (!avisoExpedienteKey) return;
    setAvisoExpedienteOpen(localStorage.getItem(avisoExpedienteKey) !== 'true');
  }, [avisoExpedienteKey]);

  // Utilidad para obtener partidos futuros donde el alumno está convocado
  const fetchProximosJuegos = async (alumnoId, torneos) => {
    // El modulo de juegos de torneos fue desactivado temporalmente.
    return [];
  };

  useEffect(() => {
    if (!alumno?._id) return;
    const fetchTorneos = async () => {
      setTorneosLoading(true);
      setTorneosError('');
      try {
        const res = await fetch(`${process.env.REACT_APP_API_URL}/api/torneos/por-alumno/${alumno._id}`);
        const data = await res.json();
        console.log('Torneos donde el alumno está convocado', data);
        if (!res.ok || !Array.isArray(data)) throw new Error('No se pudieron cargar los torneos');
        setTorneosAlumno(data);
        // Si hay torneos, buscar partidos futuros donde el alumno está convocado
        setJuegosLoading(true);
        setJuegosError('');
        try {
          const juegos = await fetchProximosJuegos(alumno._id, data.filter(t => t.estado === 'aceptado'));
          console.log('Juegos futuros donde el alumno está convocado', juegos);
          setJuegosAlumno(juegos);
        } catch (err) {
          setJuegosAlumno([]);
          setJuegosError('No se pudieron cargar los juegos');
        } finally {
          setJuegosLoading(false);
        }
      } catch (err) {
        setTorneosAlumno([]);
        setTorneosError(err.message);
      } finally {
        setTorneosLoading(false);
      }
    };
    fetchTorneos();
  }, [alumno?._id]);

  useEffect(() => {
    if (!alumno?._id) return;
    const fetchMensualidades = async () => {
      setMensualidadesLoading(true);
      setMensualidadesError('');
      try {
        const res = await fetch(`${process.env.REACT_APP_API_URL}/api/mensualidades?id_alumno=${alumno._id}`);
        const data = await res.json();
        if (!res.ok || !Array.isArray(data)) throw new Error('No se pudieron cargar las mensualidades');
        setMensualidades(data);
      } catch (err) {
        setMensualidades([]);
        setMensualidadesError(err.message);
      } finally {
        setMensualidadesLoading(false);
      }
    };
    fetchMensualidades();
  }, [alumno?._id]);

  useEffect(() => {
    if (!alumno?._id) return;

    const fetchPedidosUniforme = async () => {
      setUniformesLoading(true);
      setUniformesError('');
      try {
        const res = await fetch(`${process.env.REACT_APP_API_URL}/api/uniformes/pedidos/mis?alumnoId=${alumno._id}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined
        });
        const data = await res.json();
        if (!res.ok || !Array.isArray(data)) {
          throw new Error(data?.error || 'No se pudieron cargar las solicitudes de uniforme');
        }
        setPedidosUniforme(data);
      } catch (err) {
        setPedidosUniforme([]);
        setUniformesError(err.message || 'No se pudieron cargar las solicitudes de uniforme');
      } finally {
        setUniformesLoading(false);
      }
    };

    fetchPedidosUniforme();
  }, [alumno?._id, token]);

  useEffect(() => {
    if (!alumno?._id) return;
    const controller = new AbortController();
    setCargosCampania([]);
    setCampaniasError('');
    setCampaniasLoading(true);
    const cargar = async () => {
      try {
        if (!alumno?._id || !token) throw new Error('Sin datos');
        const res = await fetch(`${process.env.REACT_APP_API_URL}/api/campanias-cobro/mis-cargos?alumnoId=${encodeURIComponent(alumno._id)}`, {
          headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: controller.signal
        });
        const data = await res.json();
        if (!res.ok || !Array.isArray(data.cargos) || data.cargos.some((cargo) =>
          cargo?.alumno !== alumno._id || !['abierta', 'cerrada', 'cancelada'].includes(cargo.campania?.estado)
          || !['pendiente', 'abono', 'pagado', 'no_aplica'].includes(cargo.estado)
          || !Number.isFinite(cargo.saldo_pendiente) || cargo.saldo_pendiente < 0
          || !Number.isFinite(cargo.disponible) || cargo.disponible < 0 || cargo.disponible > cargo.saldo_pendiente
          || typeof cargo.pago_en_revision !== 'boolean')) throw new Error('Sin datos');
        if (!controller.signal.aborted) setCargosCampania(data.cargos);
      } catch (error) {
        if (!controller.signal.aborted) setCampaniasError('No se pudieron cargar tus cobros adicionales');
      } finally {
        if (!controller.signal.aborted) setCampaniasLoading(false);
      }
    };
    cargar();
    return () => controller.abort();
  }, [alumno?._id, token]);

  const obtenerFechaVencimientoVisible = useCallback((mensualidad) => {
    const diaLimitePersonalizado = normalizarDiaMes(alumno?.dia_limite_personalizado);
    if (diaLimitePersonalizado) {
      return construirFechaPeriodoConDia(mensualidad?.mes, mensualidad?.anio, diaLimitePersonalizado);
    }

    return parseFechaSinDesfase(mensualidad?.fecha_vencimiento);
  }, [alumno?.dia_limite_personalizado]);

  const resumenPago = useMemo(() => {
    if (mensualidadesLoading) {
      return { label: 'Cargando', color: 'info', detalle: 'Actualizando estado de pago', proximo: '' };
    }
    if (mensualidadesError) {
      return { label: 'Sin datos', color: 'warning', detalle: 'No se pudo cargar el estado de pago', proximo: '' };
    }
    if (!Array.isArray(mensualidades) || mensualidades.length === 0) {
      return { label: 'Sin datos', color: 'warning', detalle: 'No hay mensualidades registradas', proximo: '' };
    }

    const normalizarEstado = (estado) => (estado || '').toLowerCase();
    const mensualidadesOrdenadas = mensualidades
      .map((m) => {
        const fecha = new Date(`${m.anio}-${String(m.mes).padStart(2, '0')}-01T00:00:00`);
        return {
          estado: normalizarEstado(m.estatus),
          fecha,
          fechaVencimientoVisible: obtenerFechaVencimientoVisible(m),
          raw: m
        };
      })
      .filter((m) => !Number.isNaN(m.fecha.getTime()))
      .sort((a, b) => a.fecha - b.fecha);

    const pendientes = mensualidadesOrdenadas.filter(
      (m) => !['pagado', 'exonerado'].includes(m.estado)
    );
    const hayRetraso = pendientes.some((m) => m.estado === 'retrasado');
    const hayPendiente = pendientes.length > 0;
    const proximo = pendientes.length ? (pendientes[0].fechaVencimientoVisible || pendientes[0].fecha) : null;

    if (hayRetraso) {
      return {
        label: 'Retrasado',
        color: 'error',
        detalle: 'Tienes mensualidades vencidas',
        proximo: proximo ? proximo.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' }) : ''
      };
    }

    if (hayPendiente) {
      return {
        label: 'Pendiente',
        color: 'warning',
        detalle: 'Tienes mensualidades por pagar',
        proximo: proximo ? proximo.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' }) : ''
      };
    }

    return {
      label: 'Al dia',
      color: 'success',
      detalle: 'Todas las mensualidades estan al dia',
      proximo: ''
    };
  }, [mensualidades, mensualidadesError, mensualidadesLoading, obtenerFechaVencimientoVisible]);

  const uniformesPendientesPago = useMemo(
    () => pedidosUniforme.filter((pedido) => pedido.estado === 'esperando_pago' || pedido.estado === 'abono'),
    [pedidosUniforme]
  );

  const resumenUniforme = useMemo(() => {
    if (uniformesLoading) {
      return {
        label: 'Cargando',
        detalle: 'Revisando solicitudes de uniforme',
        color: 'info'
      };
    }

    if (uniformesError) {
      return {
        label: 'Sin datos',
        detalle: 'No se pudieron cargar tus solicitudes de uniforme',
        color: 'warning'
      };
    }

    if (uniformesPendientesPago.length > 0) {
      return {
        label: 'Pago pendiente',
        detalle: `Tienes ${uniformesPendientesPago.length} solicitud${uniformesPendientesPago.length > 1 ? 'es' : ''} de uniforme con saldo pendiente`,
        color: 'warning'
      };
    }

    return {
      label: 'Sin pendientes',
      detalle: 'No tienes solicitudes de uniforme por pagar',
      color: 'success'
    };
  }, [uniformesError, uniformesLoading, uniformesPendientesPago]);

  const resumenCampania = useMemo(() => {
    if (campaniasLoading) return { label: 'Cargando', detalle: 'Revisando tus cobros adicionales' };
    if (campaniasError) return { label: 'Sin datos', detalle: campaniasError };
    const conSaldo = cargosCampania.filter((cargo) => cargo.campania.estado !== 'cancelada'
      && cargo.estado !== 'no_aplica' && cargo.saldo_pendiente > 0);
    const pendientes = conSaldo.filter((cargo) => cargo.disponible > 0);
    if (pendientes.length > 0) return {
      label: 'Pago pendiente',
      detalle: `Tienes ${pendientes.length} cobro${pendientes.length > 1 ? 's' : ''} adicional${pendientes.length > 1 ? 'es' : ''} con saldo pendiente`
    };
    const enRevision = conSaldo.filter((cargo) => cargo.pago_en_revision);
    if (enRevision.length > 0) return {
      label: 'Pago en revision',
      detalle: `Tienes ${enRevision.length} cobro${enRevision.length > 1 ? 's' : ''} con pago en revision`
    };
    return { label: 'Sin pendientes', detalle: 'No tienes cobros adicionales por pagar' };
  }, [campaniasError, campaniasLoading, cargosCampania]);

  const irAMisDatos = async () => {
    if (!alumno?._id || loadingRep) return;
    if (alumno.representante && typeof alumno.representante === 'string') {
      setLoadingRep(true);
      try {
        const res = await fetch(`${process.env.REACT_APP_API_URL || window.location.origin}/api/representantes/${alumno.representante}`);
        if (res.ok) {
          const repData = await res.json();
          navigate(`/alumno-editar/${alumno._id}`, { state: { alumno: { ...alumno, representante: repData }, sede } });
          return;
        }
      } catch {
        // El formulario puede cargar al representante con los datos disponibles.
      } finally {
        setLoadingRep(false);
      }
    }
    navigate(`/alumno-editar/${alumno._id}`, { state: { alumno, sede } });
  };

  const cerrarAvisoExpediente = () => {
    if (avisoExpedienteKey) localStorage.setItem(avisoExpedienteKey, 'true');
    setAvisoExpedienteOpen(false);
  };

  const irAMisDatosDesdeAviso = () => {
    cerrarAvisoExpediente();
    irAMisDatos();
  };

  if (alumnoLoading || (!alumnoError && alumno?._id !== alumnoId)) {
    return (
      <Box role="status" sx={{ p: 3, display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <CircularProgress size={24} />
        <Typography>Cargando datos del atleta...</Typography>
      </Box>
    );
  }

  if (alumnoError) {
    return (
      <Box sx={{ p: 2 }}>
        <Alert severity="error" action={
          <Button color="inherit" onClick={() => setIntentoAlumno((actual) => actual + 1)}>Reintentar</Button>
        }>
          {alumnoError}
        </Alert>
      </Box>
    );
  }

  return (
    <Box sx={{ p: { xs: 0, sm: 2 } }}>
        <TerminosPendientesAlert sx={{ mb: 2, borderRadius: 2 }} />

        <Box sx={{ mb: 2 }}>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>
            Bienvenido de nuevo, {alumno?.nombres || 'Jugador'}
          </Typography>
          <Typography variant="body2" sx={{ color: '#64748b' }}>
            Aqui tienes el resumen de actividades de {alumno?.nombres || 'tu cuenta'}.
          </Typography>
        </Box>
        <ConsentimientoWhatsApp />
        <Dialog
          open={avisoExpedienteOpen}
          onClose={cerrarAvisoExpediente}
          fullWidth
          maxWidth="sm"
          sx={{
            '& .MuiDialog-paper': {
              m: { xs: 1.5, sm: 3 },
              width: { xs: 'calc(100% - 24px)', sm: '100%' },
              maxHeight: { xs: 'calc(100% - 24px)', sm: 'calc(100% - 64px)' },
              borderRadius: 3,
              overflow: 'hidden',
              boxShadow: '0 24px 60px rgba(15, 23, 42, 0.28)'
            }
          }}
        >
          <Box sx={{ px: { xs: 2, sm: 2.5 }, py: 1.75, display: 'flex', alignItems: 'center', gap: 1.1, bgcolor: '#fff7ed', borderBottom: '1px solid #fed7aa' }}>
            <Box sx={{ width: 36, height: 36, borderRadius: 1.5, bgcolor: '#ffedd5', color: '#ea580c', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <PushPinOutlinedIcon sx={{ fontSize: 20 }} />
            </Box>
            <Typography sx={{ flex: 1, fontSize: { xs: 17, sm: 19 }, fontWeight: 900, color: '#0f172a' }}>
              ¡Atención, representante!
            </Typography>
            <IconButton aria-label="Cerrar aviso" onClick={cerrarAvisoExpediente} size="small" sx={{ color: '#64748b' }}>
              <CloseIcon fontSize="small" />
            </IconButton>
          </Box>
          <DialogContent sx={{ px: { xs: 2, sm: 2.5 }, py: 2 }}>
            <Typography sx={{ color: '#475569', fontSize: 13.5, lineHeight: 1.55 }}>
              Para completar la ficha de registro de tu atleta y mantener al día el expediente digital de la academia, realiza estas acciones:
            </Typography>
            <Box component="ol" sx={{ m: 0, mt: 1.5, pl: 2.5, display: 'grid', gap: 1.15, color: '#334155' }}>
              <Box component="li" sx={{ pl: 0.35, fontSize: 13.5, lineHeight: 1.5 }}>
                <Typography component="span" sx={{ fontSize: 'inherit', fontWeight: 800 }}>Foto de perfil del atleta: </Typography>
                Sube una imagen clara, tipo carnet y reciente con la franela de la academia.
              </Box>
              <Box component="li" sx={{ pl: 0.35, fontSize: 13.5, lineHeight: 1.5 }}>
                <Typography component="span" sx={{ fontSize: 'inherit', fontWeight: 800 }}>Cédula de identidad: </Typography>
                Adjunta una foto o captura legible del documento de identidad del atleta.
              </Box>
              <Box component="li" sx={{ pl: 0.35, fontSize: 13.5, lineHeight: 1.5 }}>
                <Typography component="span" sx={{ fontSize: 'inherit', fontWeight: 800 }}>Completar datos pendientes: </Typography>
                Ingresa a la sección “Mis datos” y llena los campos restantes del formulario.
              </Box>
            </Box>
            <Typography sx={{ mt: 1.75, p: 1.25, borderRadius: 1.5, bgcolor: '#f8fafc', color: '#64748b', fontSize: 12.5, fontStyle: 'italic', lineHeight: 1.5 }}>
              Tener los datos actualizados nos ayuda a gestionar mejor la inscripción, los uniformes y el registro en torneos. ¡Gracias por tu apoyo!
            </Typography>
          </DialogContent>
          <DialogActions sx={{ px: { xs: 2, sm: 2.5 }, py: 1.75, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'auto 1fr' }, gap: 1, borderTop: '1px solid #e2e8f0' }}>
            <Button
              onClick={cerrarAvisoExpediente}
              sx={{ minHeight: 44, px: 2.25, borderRadius: 1.5, color: '#475569', fontWeight: 800, textTransform: 'none', order: { xs: 2, sm: 1 }, '&:hover': { bgcolor: '#f1f5f9' } }}
            >
              Entendido
            </Button>
            <Button
              variant="contained"
              endIcon={<ArrowForwardIosIcon sx={{ fontSize: '14px !important' }} />}
              onClick={irAMisDatosDesdeAviso}
              disabled={loadingRep || !alumno?._id}
              sx={{ minHeight: 44, px: 2.5, borderRadius: 1.5, bgcolor: '#f97316', color: '#fff', fontWeight: 800, textTransform: 'none', order: { xs: 1, sm: 2 }, boxShadow: '0 6px 14px rgba(249, 115, 22, 0.24)', '&:hover': { bgcolor: '#ea580c', boxShadow: '0 8px 18px rgba(234, 88, 12, 0.3)' }, '&.Mui-disabled': { bgcolor: '#e2e8f0', color: '#94a3b8', boxShadow: 'none' } }}
            >
              {loadingRep ? 'Cargando...' : 'Ir a Mis Datos'}
            </Button>
          </DialogActions>
        </Dialog>
        {uniformesPendientesPago.length > 0 && (
          <Alert
            severity="warning"
            sx={{
              mb: 2,
              borderRadius: 2,
              alignItems: 'center',
              '& .MuiAlert-message': { width: '100%' }
            }}
            action={
              <Button
                variant="contained"
                color="inherit"
                size="small"
                onClick={() => navigate('/solicitud-uniforme', { state: { alumno, sede } })}
                sx={{
                  fontWeight: 800,
                  borderRadius: 999,
                  px: 2,
                  py: 0.6,
                  whiteSpace: 'nowrap',
                  textTransform: 'none',
                  bgcolor: '#0f172a',
                  color: '#ffffff',
                  boxShadow: '0 8px 18px rgba(15, 23, 42, 0.28)',
                  '&:hover': {
                    bgcolor: '#020617',
                    boxShadow: '0 10px 20px rgba(2, 6, 23, 0.38)'
                  }
                }}
              >
                Pagar ahora
              </Button>
            }
          >
            Tienes {uniformesPendientesPago.length} solicitud{uniformesPendientesPago.length > 1 ? 'es' : ''} de uniforme con saldo pendiente.
          </Alert>
        )}
        <Grid container spacing={4} sx={{ mt: 3 }}>
          <Grid item size={{ xs:12, md:8 }}>
            <Box sx={{
              display: 'grid',
              gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(3, minmax(0, 1fr))' },
              gridAutoRows: 'minmax(max-content, 1fr)',
              gap: { xs: 1.5, sm: 2.5 },
              mt: 1,
              '& > *': { width: '100%', height: '100%', minHeight: { xs: 232, md: 180 }, boxSizing: 'border-box' },
              '& .MuiTypography-root': { overflowWrap: 'anywhere' }
            }}>
                <Box sx={{
                  borderRadius: 3,
                  minWidth: 0,
                  boxShadow: 4,
                  background: 'linear-gradient(135deg, #ff8a00 0%, #ff6a00 100%)',
                  color: 'white',
                  p: 2,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  position: 'relative',
                  overflow: 'hidden',
                  cursor: 'pointer',
                  transition: 'transform 0.2s',
                  '& > *:not(.bg-icon)': { position: 'relative', zIndex: 1 },
                  '&:hover': { transform: 'scale(1.04)' }
                }} onClick={() => navigate(`/pagos-alumno/${alumno._id}`, { state: { alumno, sede } })}>
                  <IconButton sx={{ bgcolor: 'rgba(255,255,255,0.2)', mb: 1 }}>
                    <NotificationsIcon sx={{ fontSize: 32, color: 'white' }} />
                  </IconButton>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>Pagos</Typography>
                  <Typography variant="body2">Ver y gestionar tus pagos</Typography>
                  <NotificationsIcon
                    className="bg-icon"
                    sx={{
                      position: 'absolute',
                      top: 12,
                      right: 12,
                      fontSize: 96,
                      opacity: 0.16,
                      color: 'white'
                    }}
                  />
                </Box>
                <Button fullWidth
                  onClick={() => navigate(`/campanias-alumno/${alumno._id}`, { state: { alumno, sede } })}
                  sx={{ p: 2, borderRadius: 3, boxShadow: 4, color: '#fff', textTransform: 'none',
                    display: 'flex', flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'space-between', textAlign: 'left',
                    position: 'relative', overflow: 'hidden', transition: 'transform 0.2s',
                    background: 'linear-gradient(135deg, #d62490 0%, #ba1b79 100%)',
                    '& > *:not(.bg-icon)': { position: 'relative', zIndex: 1 },
                    '&:hover': { transform: 'scale(1.04)', background: 'linear-gradient(135deg, #d62490 0%, #ba1b79 100%)' } }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.5, width: '100%', mb: 1 }}>
                    <Box sx={{ display: 'inline-flex', flexShrink: 0, bgcolor: 'rgba(255,255,255,0.2)', borderRadius: '50%', p: { xs: 0.75, sm: 1 } }}>
                      <CampaignOutlinedIcon sx={{ fontSize: { xs: 26, sm: 32 }, color: 'white' }} />
                    </Box>
                    <Chip
                      component="span"
                      label={resumenCampania.label}
                      size="small"
                      sx={{ ...estiloIndicadorTarjeta, bgcolor: 'rgba(255,255,255,0.18)' }}
                    />
                  </Box>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>Cobros adicionales</Typography>
                  <Typography variant="body2">Ver y gestionar tus cobros</Typography>
                  <Typography component="span" variant="caption" sx={{ opacity: 0.9 }}>
                    {resumenCampania.detalle}
                  </Typography>
                  <CampaignOutlinedIcon
                    className="bg-icon"
                    sx={{ position: 'absolute', top: 12, right: 12, fontSize: 96, opacity: 0.16, color: 'white' }}
                  />
                </Button>
                <Box sx={{
                  borderRadius: 3,
                  minWidth: 0,
                  boxShadow: 4,
                  background: 'linear-gradient(135deg, #7b5cff 0%, #5a34d6 100%)',
                  color: 'white',
                  p: 2,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  position: 'relative',
                  overflow: 'hidden',
                  cursor: 'pointer',
                  transition: 'transform 0.2s',
                  '& > *:not(.bg-icon)': { position: 'relative', zIndex: 1 },
                  '&:hover': { transform: 'scale(1.04)' }
                }}
                  onClick={irAMisDatos}
                >
                  <IconButton sx={{ bgcolor: 'rgba(255,255,255,0.2)', mb: 1 }}>
                    <PersonIcon sx={{ fontSize: 32, color: 'white' }} />
                  </IconButton>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>Mis datos</Typography>
                  <Typography variant="body2">Ver y editar tus datos</Typography>
                  {loadingRep && <Typography variant="caption">Cargando representante...</Typography>}
                  <PersonIcon
                    className="bg-icon"
                    sx={{
                      position: 'absolute',
                      top: 12,
                      right: 12,
                      fontSize: 96,
                      opacity: 0.16,
                      color: 'white'
                    }}
                  />
                </Box>
                <Box sx={{
                  borderRadius: 3,
                  minWidth: 0,
                  boxShadow: 4,
                  background: 'linear-gradient(135deg, #16c1de 0%, #0f8aa7 100%)',
                  color: 'white',
                  p: 2,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  position: 'relative',
                  overflow: 'hidden',
                  cursor: 'pointer',
                  transition: 'transform 0.2s',
                  '& > *:not(.bg-icon)': { position: 'relative', zIndex: 1 },
                  '&:hover': { transform: 'scale(1.04)' }
                }} onClick={() => navigate('/constancias', { state: { alumno, sede } })}>
                  <IconButton sx={{ bgcolor: 'rgba(255,255,255,0.2)', mb: 1 }}>
                    <DescriptionIcon sx={{ fontSize: 32, color: 'white' }} />
                  </IconButton>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>
                    {esUsuarioEsporta ? 'Solicitar constancia' : 'Constancias'}
                  </Typography>
                  <Typography variant="body2">
                    {esUsuarioEsporta ? 'Arma tus datos y envia solicitud al admin' : 'Solicita y gestiona constancias'}
                  </Typography>
                  <DescriptionIcon
                    className="bg-icon"
                    sx={{
                      position: 'absolute',
                      top: 12,
                      right: 12,
                      fontSize: 96,
                      opacity: 0.16,
                      color: 'white'
                    }}
                  />
                </Box>
                <Box sx={{
                  borderRadius: 3,
                  minWidth: 0,
                  boxShadow: 4,
                  background: 'linear-gradient(135deg, #27c86b 0%, #0ea577 100%)',
                  color: 'white',
                  p: 2,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  position: 'relative',
                  overflow: 'hidden',
                  cursor: 'pointer',
                  transition: 'transform 0.2s',
                  '& > *:not(.bg-icon)': { position: 'relative', zIndex: 1 },
                  '&:hover': { transform: 'scale(1.04)' }
                }} onClick={() => navigate('/solicitud-uniforme', { state: { alumno, sede } })}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.5, width: '100%', mb: 1 }}>
                    <IconButton sx={{ flexShrink: 0, bgcolor: 'rgba(255,255,255,0.2)', p: { xs: 0.75, sm: 1 } }}>
                      <ShoppingBagIcon sx={{ fontSize: { xs: 26, sm: 32 }, color: 'white' }} />
                    </IconButton>
                    <Chip
                      label={resumenUniforme.label}
                      size="small"
                      sx={{ ...estiloIndicadorTarjeta,
                        bgcolor: uniformesPendientesPago.length > 0 ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.14)' }}
                    />
                  </Box>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>Solicitar uniforme</Typography>
                  <Typography variant="body2">Solicita tu uniforme</Typography>
                  <Typography variant="caption" sx={{ opacity: 0.9 }}>
                    {resumenUniforme.detalle}
                  </Typography>
                  <ShoppingBagIcon
                    className="bg-icon"
                    sx={{
                      position: 'absolute',
                      top: 12,
                      right: 12,
                      fontSize: 96,
                      opacity: 0.16,
                      color: 'white'
                    }}
                  />
                </Box>
            </Box>
          </Grid>
          <Grid item size={{ xs: 12, md: 4 }} sx={{ marginLeft: 'auto'}}>
            <Box sx={{ position: { xs: 'static', md: 'sticky' }, top: { md: 24 }, width: '100%', maxWidth: 400 }}>
              <Box
                sx={{
                  borderRadius: 3,
                  border: '1px solid #e5e7eb',
                  backgroundColor: 'white',
                  boxShadow: '0 6px 18px rgba(15, 23, 42, 0.06)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1.5,
                  p: 1.5,
                  minWidth: 0
                }}
              >
                <Avatar
                  variant="rounded"
                  src={mediaUrl(alumno?.foto) || undefined}
                  alt={alumno?.nombres}
                  sx={{ width: 52, height: 52, flexShrink: 0, borderRadius: 2, bgcolor: '#eef2ff', color: '#4f46e5', fontSize: 16, fontWeight: 700 }}
                >
                  {`${alumno?.nombres?.trim()[0] || ''}${alumno?.apellidos?.trim()[0] || ''}`.toUpperCase() || <PersonIcon />}
                </Avatar>
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>
                    {alumno?.nombres} {alumno?.apellidos}
                  </Typography>
                  <Typography variant="caption" sx={{ color: '#64748b' }}>
                     Categoria {alumno?.categoria || '-'}
                  </Typography>
                </Box>
              </Box>
              <Box
                sx={{
                  mt: 2,
                  p: 3,
                  borderRadius: 4,
                  background: 'linear-gradient(145deg, #0f766e 0%, #0d9488 100%)',
                  color: '#ffffff',
                  overflow: 'hidden',
                  boxShadow: '0 16px 28px rgba(15, 118, 110, 0.3)',
                  position: 'relative'
                }}
              >
                <Typography sx={{ fontSize: 13, letterSpacing: '0.08em', fontWeight: 800, opacity: 0.92 }}>
                  SALDO A FAVOR DISPONIBLE
                </Typography>
                <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, mt: 1.2 }}>
                  <Typography sx={{ fontSize: { xs: 40, md: 42 }, lineHeight: 1, fontWeight: 900 }}>
                    {simboloMonedaCobro}{saldoAFavorActual.toFixed(2)}
                  </Typography>
                  <Typography sx={{ fontSize: 22, fontWeight: 600, opacity: 0.9 }}>{monedaCobro}</Typography>
                </Box>

                <Box
                  sx={{
                    mt: 2,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 0.8,
                    px: 1.5,
                    py: 0.8,
                    borderRadius: 999,
                    bgcolor: 'rgba(255,255,255,0.24)',
                    backdropFilter: 'blur(2px)'
                  }}
                >
                  <SavingsOutlinedIcon sx={{ fontSize: 14, opacity: 0.95 }} />
                  <Typography sx={{ fontSize: 13, fontWeight: 700 }}>
                    {saldoAFavorActual > 0 ? 'Disponible para proximas cuotas' : 'Sin saldo a favor en este momento'}
                  </Typography>
                </Box>

                <Box
                  sx={{
                    position: 'absolute',
                    right: 16,
                    bottom: 16,
                    width: 74,
                    height: 74,
                    borderRadius: 3,
                    bgcolor: 'rgba(255,255,255,0.16)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}
                >
                  <SavingsOutlinedIcon sx={{ fontSize: 38, color: 'rgba(255,255,255,0.45)' }} />
                </Box>
              </Box>

              <Box
                sx={{
                  mt: 2,
                  p: 2,
                  borderRadius: 3,
                  border: '1px solid #e5e7eb',
                  backgroundColor: 'white',
                  boxShadow: '0 6px 18px rgba(15, 23, 42, 0.06)'
                }}
              >
                <Typography variant="subtitle2" sx={{ color: '#64748b', fontWeight: 700, mb: 1 }}>
                  Estado de pago
                </Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                  {resumenPago.color === 'success' && <CheckCircleIcon color="success" />}
                  {resumenPago.color === 'error' && <ErrorOutlineIcon color="error" />}
                  {(resumenPago.color === 'warning' || resumenPago.color === 'info') && (
                    <PendingActionsIcon color={resumenPago.color} />
                  )}
                  <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                    {resumenPago.label}
                  </Typography>
                </Box>
                <Typography variant="body2" sx={{ color: '#64748b', mb: 1 }}>
                  {resumenPago.detalle}
                </Typography>
                {resumenPago.proximo && (
                  <Typography variant="caption" sx={{ color: '#64748b' }}>
                    Proximo vencimiento: {resumenPago.proximo}
                  </Typography>
                )}
                <Button
                  fullWidth
                  variant="contained"
                  endIcon={<ArrowForwardIosIcon sx={{ fontSize: 16 }} />}
                  onClick={() => navigate(`/pagos-alumno/${alumno._id}`, { state: { alumno, sede } })}
                  sx={{
                    mt: 1.5,
                    borderRadius: 2,
                    textTransform: 'none',
                    fontWeight: 700,
                    background: 'linear-gradient(135deg, #ff8a00 0%, #ff6a00 100%)',
                    '&:hover': { background: 'linear-gradient(135deg, #ff8a00 0%, #ff6a00 100%)' }
                  }}
                >
                  Pagar ahora
                </Button>
              </Box>
              <Box
                sx={{
                  mt: 2,
                  p: 2,
                  borderRadius: 3,
                  border: '1px solid #e5e7eb',
                  backgroundColor: 'white',
                  boxShadow: '0 6px 18px rgba(15, 23, 42, 0.06)'
                }}
              >
                <Typography variant="subtitle2" sx={{ color: '#64748b', fontWeight: 700, mb: 1 }}>
                  Uniformes
                </Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                  {resumenUniforme.color === 'success' && <CheckCircleIcon color="success" />}
                  {(resumenUniforme.color === 'warning' || resumenUniforme.color === 'info') && (
                    <PendingActionsIcon color={resumenUniforme.color} />
                  )}
                  <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                    {resumenUniforme.label}
                  </Typography>
                </Box>
                <Typography variant="body2" sx={{ color: '#64748b', mb: 1 }}>
                  {resumenUniforme.detalle}
                </Typography>
                <Button
                  fullWidth
                  variant="contained"
                  endIcon={<ArrowForwardIosIcon sx={{ fontSize: 16 }} />}
                  onClick={() => navigate('/solicitud-uniforme', { state: { alumno, sede } })}
                  sx={{
                    mt: 1.5,
                    borderRadius: 2,
                    textTransform: 'none',
                    fontWeight: 700,
                    background: 'linear-gradient(135deg, #27c86b 0%, #0ea577 100%)',
                    '&:hover': { background: 'linear-gradient(135deg, #27c86b 0%, #0ea577 100%)' }
                  }}
                >
                  Ver solicitudes
                </Button>
              </Box>
            </Box>
          </Grid>
        </Grid>
    </Box>
  );
}

export default PanelOpcionesUsuario;
