import React, { useEffect, useState } from 'react';
import { Alert, Avatar, Box, Button, Chip, CircularProgress, Stack, Typography } from '@mui/material';
import AccessTimeOutlinedIcon from '@mui/icons-material/AccessTimeOutlined';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import LocationOnOutlinedIcon from '@mui/icons-material/LocationOnOutlined';
import EventAvailableIcon from '@mui/icons-material/EventAvailable';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSede } from '../context/SedeContext';
import Asistencias from './Asistencias';

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miercoles', 'Jueves', 'Viernes', 'Sabado'];

function horaTexto(hora) {
  const [hours, minutes] = String(hora || '00:00').split(':').map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'am' : 'pm'}`;
}

export default function EntrenadorMisGrupos() {
  const location = useLocation();
  const navigate = useNavigate();
  const { setSedeSeleccionada } = useSede();
  const [grupos, setGrupos] = useState([]);
  const [sedes, setSedes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [grupoInicial, setGrupoInicial] = useState(null);
  const mostrarAsistencia = new URLSearchParams(location.search).get('vista') === 'asistencia';

  useEffect(() => {
    const asistencia = location.state?.asistencia;
    if (!asistencia?.grupo || !asistencia?.sede?._id) return;
    setSedeSeleccionada(asistencia.sede);
    setGrupoInicial(asistencia.grupo);
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [location.pathname, location.search, location.state, navigate, setSedeSeleccionada]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    fetch(`${process.env.REACT_APP_API_URL || ''}/api/asistencias/grupos`, {
      signal: controller.signal,
      headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'No se pudieron cargar tus grupos.');
        if (!controller.signal.aborted) {
          setGrupos(data.grupos || []);
          setSedes(data.sedes || []);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [revision]);

  const abrirAsistencia = (grupo) => {
    const sede = sedes.find((item) => String(item._id) === String(grupo.sede));
    if (grupo.sede) {
      setSedeSeleccionada(sede || { _id: String(grupo.sede), nombre: 'Mi sede' });
    }
    setGrupoInicial(null);
    navigate('/mis-grupos?vista=asistencia', { state: { desdeMisGrupos: true } });
  };

  if (mostrarAsistencia && location.state?.asistencia) {
    return <Box role="status" sx={{ py: 6, textAlign: 'center' }}><CircularProgress size={28} /><Typography sx={{ mt: 1, color: '#64748b' }}>Cargando asistencia...</Typography></Box>;
  }

  if (mostrarAsistencia) {
    return (
      <Box sx={{ maxWidth: 1200, mx: 'auto' }}>
        <Asistencias trainerMode grupoInicial={grupoInicial} />
      </Box>
    );
  }

  return (
    <Box sx={{ maxWidth: 1200, mx: 'auto', color: '#171a2b' }}>
      <Box sx={{ mb: 3 }}>
        <Typography sx={{ color: '#9a3412', fontSize: 12, fontWeight: 800, mb: 0.75, letterSpacing: '0.04em', textTransform: 'uppercase' }}>
          Entrenamiento
        </Typography>
        <Typography component="h1" sx={{ color: '#0B0F2A', fontSize: { xs: 28, sm: 32 }, fontWeight: 800, lineHeight: 1.2 }}>
          Mis grupos
        </Typography>
        <Typography sx={{ color: '#64748b', fontSize: 13, mt: 1, lineHeight: 1.6 }}>
          Consulta los grupos asignados a tu perfil y accede a sus sesiones.
        </Typography>
      </Box>

      {error && (
        <Alert
          severity="error"
          sx={{ mb: 2 }}
          action={<Button color="inherit" onClick={() => setRevision((value) => value + 1)}>Reintentar</Button>}
        >
          {error}
        </Alert>
      )}

      {loading ? (
        <Box role="status" sx={{ py: 6, textAlign: 'center' }}>
          <CircularProgress size={28} />
          <Typography sx={{ mt: 1, color: '#64748b' }}>Cargando grupos...</Typography>
        </Box>
      ) : !error && (
        <>
          {!grupos.length && (
            <Alert severity="info" sx={{ borderRadius: 2 }}>
              Todavia no tienes grupos de entrenamiento asignados en las sedes habilitadas.
            </Alert>
          )}
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>
            {grupos.map((grupo) => (
              <Box
                component="article"
                key={grupo._id}
                aria-label={`Grupo ${grupo.nombre}`}
                sx={{
                  border: '1px solid #e2e8f0',
                  borderTop: `5px solid ${grupo.activo ? '#FF7A18' : '#94a3b8'}`,
                  borderRadius: 3,
                  p: { xs: 2, sm: 2.5 },
                  bgcolor: '#fff',
                  boxShadow: '0 2px 4px rgba(15,23,42,.05)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2
                }}
              >
                <Stack direction="row" alignItems="flex-start" gap={1.5}>
                  <Avatar variant="rounded" sx={{ width: 44, height: 44, bgcolor: '#eff0ff', color: '#201d58', borderRadius: 2, fontSize: 14, fontWeight: 800 }}>
                    {grupo.categorias?.[0]?.slice(0, 3) || <GroupsOutlinedIcon />}
                  </Avatar>
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography component="h2" sx={{ fontWeight: 800, fontSize: 16, color: '#0B0F2A', overflowWrap: 'anywhere' }}>
                      {grupo.nombre}
                    </Typography>
                    <Typography sx={{ color: grupo.activo ? '#187349' : '#64748b', fontSize: 11, fontWeight: 700, mt: 0.5 }}>
                      {grupo.activo ? 'Grupo activo' : 'Grupo inactivo'}
                    </Typography>
                  </Box>
                </Stack>

                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)' }, gap: 1.25 }}>
                  <Box sx={{ bgcolor: '#f8fafc', p: 1.5, borderRadius: 2 }}>
                    <Stack direction="row" alignItems="center" gap={0.75} sx={{ color: '#64748b' }}>
                      <CalendarMonthOutlinedIcon sx={{ fontSize: 16 }} />
                      <Typography sx={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.04em', textTransform: 'uppercase' }}>Entrenamiento</Typography>
                    </Stack>
                    <Typography sx={{ fontSize: 12, fontWeight: 700, mt: 0.75 }}>
                      {grupo.dias.map((dia) => DIAS[dia].slice(0, 3)).join(' · ')}
                    </Typography>
                  </Box>
                  <Box sx={{ bgcolor: '#f8fafc', p: 1.5, borderRadius: 2 }}>
                    <Stack direction="row" alignItems="center" gap={0.75} sx={{ color: '#64748b' }}>
                      <AccessTimeOutlinedIcon sx={{ fontSize: 16 }} />
                      <Typography sx={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.04em', textTransform: 'uppercase' }}>Horario</Typography>
                    </Stack>
                    <Typography sx={{ fontSize: 12, fontWeight: 700, mt: 0.75 }}>
                      {horaTexto(grupo.hora_inicio)} - {horaTexto(grupo.hora_fin)}
                    </Typography>
                  </Box>
                </Box>

                <Stack direction="row" gap={0.6} flexWrap="wrap">
                  {(grupo.categorias || []).map((categoria) => (
                    <Chip
                      key={categoria}
                      label={categoria}
                      size="small"
                      sx={{ bgcolor: '#eff0f9', color: '#29265d', borderRadius: 1, fontSize: 11, fontWeight: 700 }}
                    />
                  ))}
                </Stack>

                <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1.5} sx={{ borderTop: '1px solid #edf0f5', pt: 1.5, mt: 'auto' }}>
                  <Stack spacing={0.75}>
                    <Stack direction="row" alignItems="center" gap={0.75} sx={{ color: '#64748b' }}>
                      <GroupsOutlinedIcon sx={{ fontSize: 16 }} />
                      <Typography sx={{ fontSize: 12 }}>{grupo.total} integrantes</Typography>
                    </Stack>
                    {grupo.cancha && (
                      <Stack direction="row" alignItems="center" gap={0.75} sx={{ color: '#64748b', minWidth: 0 }}>
                        <LocationOnOutlinedIcon sx={{ fontSize: 16 }} />
                        <Typography sx={{ fontSize: 12, overflowWrap: 'anywhere' }}>{grupo.cancha}</Typography>
                      </Stack>
                    )}
                  </Stack>
                  <Button
                    variant="contained"
                    disableElevation
                    startIcon={<EventAvailableIcon />}
                    onClick={() => abrirAsistencia(grupo)}
                    sx={{ minHeight: 44, borderRadius: 2, bgcolor: '#201d58', textTransform: 'none', fontWeight: 800, flexShrink: 0, '&:hover': { bgcolor: '#302b73' } }}
                  >
                    Asistencia
                  </Button>
                </Stack>
              </Box>
            ))}
          </Box>
        </>
      )}
    </Box>
  );
}
