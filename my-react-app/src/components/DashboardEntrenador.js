import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, Chip, CircularProgress, Stack, Typography } from '@mui/material';
import AccessTimeOutlinedIcon from '@mui/icons-material/AccessTimeOutlined';
import EventAvailableIcon from '@mui/icons-material/EventAvailable';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import LocationOnOutlinedIcon from '@mui/icons-material/LocationOnOutlined';
import CalendarTodayOutlinedIcon from '@mui/icons-material/CalendarTodayOutlined';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import { useNavigate } from 'react-router-dom';

const fechaHoy = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());

function horaTexto(hora) {
  const [horas, minutos] = hora.split(':').map(Number);
  return `${horas % 12 || 12}:${String(minutos).padStart(2, '0')} ${horas < 12 ? 'am' : 'pm'}`;
}

function nombreUsuario() {
  try {
    return JSON.parse(localStorage.getItem('usuario') || 'null')?.nombre?.trim() || 'entrenador';
  } catch {
    return 'entrenador';
  }
}

export default function DashboardEntrenador() {
  const navigate = useNavigate();
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const fecha = fechaHoy();
  const fechaDate = new Date(`${fecha}T12:00:00Z`);
  const dia = fechaDate.getUTCDay();
  const fechaTexto = new Intl.DateTimeFormat('es-VE', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
  }).format(fechaDate);

  useEffect(() => {
    const controller = new AbortController();
    setDatos(null);
    setError('');
    fetch(`${process.env.REACT_APP_API_URL || ''}/api/asistencias/grupos`, {
      signal: controller.signal,
      headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
    }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || data.msg || 'No se pudieron cargar tus clases.');
      if (!Array.isArray(data.grupos) || !Array.isArray(data.sedes)) throw new Error('No se pudo interpretar la información de tus clases.');
      if (!controller.signal.aborted) setDatos(data);
    }).catch(err => {
      if (!controller.signal.aborted) setError(err.message);
    });
    return () => controller.abort();
  }, [revision]);

  const clases = (datos?.grupos || [])
    .filter(grupo => grupo.activo && Array.isArray(grupo.dias) && grupo.dias.includes(dia))
    .sort((primero, segundo) => primero.hora_inicio.localeCompare(segundo.hora_inicio));

  const abrirAsistencia = grupo => {
    const sede = datos.sedes.find(item => String(item._id) === String(grupo.sede));
    navigate('/mis-grupos?vista=asistencia', {
      state: { asistencia: { grupo: grupo._id, sede: sede || { _id: grupo.sede } } }
    });
  };

  return (
    <Box sx={{ maxWidth: 1200, mx: 'auto', color: '#0B0F2A', '& .MuiButton-root': { textTransform: 'none' } }}>
      <Box sx={{ borderRadius: 3, p: { xs: 2.5, sm: 3.5 }, background: 'linear-gradient(120deg, #0B0F2A 0%, #201d58 100%)', color: '#fff', mb: 3 }}>
        <Typography sx={{ fontSize: 12, fontWeight: 700, color: '#ffc99d', textTransform: 'capitalize', mb: 1 }}>{fechaTexto}</Typography>
        <Typography component="h1" sx={{ fontSize: { xs: 26, sm: 32 }, fontWeight: 800, lineHeight: 1.2 }}>
          ¡Bienvenido, {nombreUsuario()}!
        </Typography>
        <Typography sx={{ mt: 1, color: '#e2e8f0', fontSize: 14, lineHeight: 1.6 }}>
          Aquí encontrarás tus clases de hoy y podrás registrar la asistencia de tus deportistas.
        </Typography>
      </Box>

      <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ xs: 'flex-start', sm: 'center' }} gap={1.5} mb={2}>
        <Box>
          <Typography component="h2" sx={{ fontSize: 20, fontWeight: 800 }}>Clases de hoy</Typography>
          <Typography sx={{ color: '#64748b', fontSize: 13, mt: 0.5 }}>Tus grupos de entrenamiento programados para este día.</Typography>
        </Box>
        <Button
          variant="contained"
          disableElevation
          startIcon={<GroupsOutlinedIcon />}
          endIcon={<ArrowForwardRoundedIcon />}
          onClick={() => navigate('/mis-grupos')}
          sx={{
            minHeight: 44,
            px: 2,
            alignSelf: { xs: 'stretch', sm: 'center' },
            borderRadius: 2,
            bgcolor: '#201d58',
            color: '#fff',
            fontSize: 13,
            fontWeight: 700,
            boxShadow: '0 4px 12px rgba(32, 29, 88, 0.18)',
            '& .MuiButton-startIcon': { color: '#ffc99d' },
            '& .MuiButton-endIcon svg': { fontSize: 17 },
            '&:hover': { bgcolor: '#302b73', boxShadow: '0 6px 16px rgba(32, 29, 88, 0.24)' },
            '&.Mui-focusVisible': { outline: '2px solid #FF7A18', outlineOffset: 3 }
          }}
        >
          Ver mis grupos
        </Button>
      </Stack>

      {error && <Alert severity="error" action={<Button color="inherit" onClick={() => setRevision(value => value + 1)}>Reintentar</Button>}>{error}</Alert>}
      {!datos && !error && <Box role="status" sx={{ textAlign: 'center', py: 6 }}><CircularProgress size={28} /><Typography sx={{ color: '#64748b', mt: 1 }}>Cargando clases...</Typography></Box>}
      {datos && !clases.length && (
        <Box component="section" aria-label="Sin clases hoy" sx={{
          border: '1px solid #e2e8f0',
          borderRadius: 3,
          bgcolor: '#f8fafc',
          p: { xs: 2.5, sm: 3 },
          boxShadow: '0 2px 6px rgba(15, 23, 42, 0.04)'
        }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ xs: 'flex-start', sm: 'center' }} gap={2}>
            <Box sx={{ width: 52, height: 52, flexShrink: 0, display: 'grid', placeItems: 'center', borderRadius: 2.5, bgcolor: '#fff1e7', color: '#c2410c' }}>
              <CalendarTodayOutlinedIcon aria-hidden="true" sx={{ fontSize: 23 }} />
            </Box>
            <Box>
              <Typography sx={{ color: '#9a3412', fontSize: 11, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', mb: 0.5 }}>
                Tu agenda de hoy
              </Typography>
              <Typography component="h3" sx={{ color: '#0B0F2A', fontSize: 16, fontWeight: 800 }}>
                No tienes clases programadas para hoy.
              </Typography>
              <Typography sx={{ color: '#64748b', fontSize: 13, lineHeight: 1.6, mt: 0.5 }}>
                Puedes consultar los horarios de tus grupos cuando lo necesites.
              </Typography>
            </Box>
          </Stack>
        </Box>
      )}
      {datos && clases.length > 0 && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>
          {clases.map(grupo => {
            const sede = datos.sedes.find(item => String(item._id) === String(grupo.sede));
            return (
              <Box component="article" aria-label={`Clase ${grupo.nombre}`} key={grupo._id} sx={{ border: '1px solid #e2e8f0', borderTop: '4px solid #FF7A18', borderRadius: 3, p: { xs: 2, sm: 2.5 }, boxShadow: '0 2px 4px rgba(15,23,42,.05)', display: 'flex', flexDirection: 'column', gap: 2 }}>
                <Box>
                  <Typography component="h3" sx={{ fontSize: 17, fontWeight: 800, overflowWrap: 'anywhere' }}>{grupo.nombre}</Typography>
                  <Stack direction="row" alignItems="center" gap={0.75} sx={{ mt: 1, color: '#64748b' }}>
                    <AccessTimeOutlinedIcon sx={{ fontSize: 17 }} />
                    <Typography sx={{ fontSize: 13, fontWeight: 700 }}>{horaTexto(grupo.hora_inicio)} - {horaTexto(grupo.hora_fin)}</Typography>
                  </Stack>
                </Box>
                <Stack direction="row" flexWrap="wrap" gap={0.6}>
                  {(grupo.categorias || []).map(categoria => <Chip key={categoria} label={categoria} size="small" sx={{ bgcolor: '#eff0f9', color: '#29265d', borderRadius: 1, fontSize: 11, fontWeight: 700 }} />)}
                </Stack>
                <Stack direction="row" gap={2} flexWrap="wrap" sx={{ color: '#64748b', borderTop: '1px solid #edf0f5', pt: 1.5, mt: 'auto' }}>
                  <Stack direction="row" alignItems="center" gap={0.75}><GroupsOutlinedIcon sx={{ fontSize: 16 }} /><Typography sx={{ fontSize: 12 }}>{grupo.total} integrantes</Typography></Stack>
                  {(sede?.nombre || grupo.cancha) && <Stack direction="row" alignItems="center" gap={0.75}><LocationOnOutlinedIcon sx={{ fontSize: 16 }} /><Typography sx={{ fontSize: 12 }}>{[sede?.nombre, grupo.cancha].filter(Boolean).join(' · ')}</Typography></Stack>}
                </Stack>
                {!grupo.sede && <Alert severity="warning">Esta clase no tiene una sede disponible para registrar asistencia.</Alert>}
                <Button variant="contained" disableElevation startIcon={<EventAvailableIcon />} disabled={!grupo.sede} onClick={() => abrirAsistencia(grupo)} sx={{ alignSelf: { xs: 'stretch', sm: 'flex-start' }, minHeight: 44, px: 2, borderRadius: 2, fontWeight: 700, bgcolor: '#201d58', '&:hover': { bgcolor: '#302b73' } }}>
                  Pasar asistencia
                </Button>
              </Box>
            );
          })}
        </Box>
      )}
    </Box>
  );
}
