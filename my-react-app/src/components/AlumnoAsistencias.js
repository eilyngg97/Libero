import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, Chip, CircularProgress, InputAdornment, Paper, TextField, Typography } from '@mui/material';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';

function mesActual() {
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Caracas', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  return ['year', 'month'].map(tipo => partes.find(parte => parte.type === tipo).value).join('-');
}

function fechaTexto(fecha) {
  return new Intl.DateTimeFormat('es-VE', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${fecha}T12:00:00Z`));
}

function fechaValida(fecha, mes) {
  if (typeof fecha !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !fecha.startsWith(`${mes}-`)) return false;
  const date = new Date(`${fecha}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === fecha;
}

const estados = {
  presente: { texto: 'Presente', color: '#166534', fondo: '#dcfce7' },
  ausente: { texto: 'Ausente', color: '#b91c1c', fondo: '#fee2e2' },
  justificado: { texto: 'Justificado', color: '#a16207', fondo: '#fef3c7' },
  '': { texto: 'Sin marcar', color: '#475569', fondo: '#e2e8f0' }
};

export default function AlumnoAsistencias({ alumnoId }) {
  const [mes, setMes] = useState(mesActual);
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(true);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setDatos(null);
    setError('');
    setCargando(true);
    const token = localStorage.getItem('token');
    fetch(`${process.env.REACT_APP_API_URL || ''}/api/asistencias/alumno/${encodeURIComponent(alumnoId)}?mes=${encodeURIComponent(mes)}`, {
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    }).then(async response => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || body.msg || 'No se pudieron consultar las asistencias.');
      if (!body || body.mes !== mes || !['total', 'presentes', 'ausentes', 'justificados', 'sin_marcar'].every(campo => Number.isInteger(body[campo]) && body[campo] >= 0) ||
          body.total !== body.presentes + body.ausentes + body.justificados + body.sin_marcar || !Array.isArray(body.recientes) || body.recientes.length !== Math.min(body.total, 5) ||
          body.recientes.some(item => !item || !fechaValida(item.fecha, mes) || typeof item.grupo !== 'string' || !Object.prototype.hasOwnProperty.call(estados, item.estado))) {
        throw new Error('No se pudo interpretar el resumen de asistencias.');
      }
      if (!controller.signal.aborted) setDatos(body);
    }).catch(err => {
      if (!controller.signal.aborted) setError(err.message || 'No se pudieron consultar las asistencias.');
    }).finally(() => {
      if (!controller.signal.aborted) setCargando(false);
    });
    return () => controller.abort();
  }, [alumnoId, mes, revision]);

  const indicadores = datos && [
    { titulo: 'Presentes', valor: datos.presentes, color: '#166534', fondo: '#dcfce7' },
    { titulo: 'Ausentes', valor: datos.ausentes, color: '#b91c1c', fondo: '#fee2e2' },
    { titulo: 'Justificadas', valor: datos.justificados, color: '#a16207', fondo: '#fef3c7' },
    { titulo: 'Sin marcar', valor: datos.sin_marcar, color: '#475569', fondo: '#e2e8f0' }
  ];

  return (
    <Paper component="section" aria-labelledby="asistencia-atleta-titulo" sx={{ p: 2.5, borderRadius: 3, boxShadow: '0 6px 18px rgba(15, 23, 42, 0.06)' }}>
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: { xs: 'stretch', sm: 'center' }, justifyContent: 'space-between', gap: 2, mb: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Box sx={{ width: 32, height: 32, borderRadius: 1.5, bgcolor: '#fff3e6', color: '#f97316', display: 'grid', placeItems: 'center' }}>
            <EventAvailableOutlinedIcon sx={{ fontSize: 19 }} />
          </Box>
          <Box>
            <Typography id="asistencia-atleta-titulo" component="h2" sx={{ fontWeight: 700, fontSize: 16, color: '#0f172a' }}>Asistencias</Typography>
            <Typography sx={{ fontSize: 12, color: '#64748b' }}>Seguimiento de sus entrenamientos</Typography>
          </Box>
        </Box>
        <TextField
          label="Mes"
          type="month"
          size="small"
          value={mes}
          onChange={event => { if (event.target.value) setMes(event.target.value); }}
          InputLabelProps={{ shrink: true }}
          InputProps={{
            startAdornment: <InputAdornment position="start" sx={{ color: '#ea580c' }}><CalendarMonthOutlinedIcon sx={{ fontSize: 20 }} /></InputAdornment>
          }}
          inputProps={{ max: mesActual() }}
          sx={{
            width: { xs: '100%', sm: 270 },
            maxWidth: '100%',
            '& .MuiOutlinedInput-root': {
              minHeight: 48,
              borderRadius: 2,
              bgcolor: '#f8fafc',
              '& fieldset': { borderColor: '#e2e8f0' },
              '&:hover fieldset': { borderColor: '#fb923c' },
              '&.Mui-focused fieldset': { borderColor: '#f97316' }
            },
            '& .MuiInputBase-input': { minWidth: 0, color: '#0f172a', fontSize: 13, fontWeight: 700 },
            '& .MuiInputLabel-root': { color: '#64748b', fontWeight: 700 },
            '& .MuiInputLabel-root.Mui-focused': { color: '#c2410c' },
            '& input::-webkit-calendar-picker-indicator': { cursor: 'pointer' }
          }}
        />
      </Box>
      {cargando && <Box role="status" sx={{ py: 3, textAlign: 'center' }}><CircularProgress size={24} /><Typography sx={{ mt: 1, fontSize: 12, color: '#64748b' }}>Cargando asistencias...</Typography></Box>}
      {error && <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => setRevision(value => value + 1)}>Reintentar</Button>}>{error}</Alert>}
      {datos && (
        <>
          {datos.total === 0 ? (
            <Alert severity="info" sx={{ borderRadius: 2 }}>No hay registros de asistencia para este atleta en el mes seleccionado.</Alert>
          ) : (
            <>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' }, gap: 1.25 }}>
                {indicadores.map(item => (
                  <Box key={item.titulo} sx={{ p: 1.5, borderRadius: 2, bgcolor: '#f8fafc', border: '1px solid #eef2f6' }}>
                    <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#64748b' }}>{item.titulo}</Typography>
                    <Typography sx={{ display: 'inline-flex', mt: 0.8, minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center', px: 1, borderRadius: 1.5, bgcolor: item.fondo, color: item.color, fontSize: 17, fontWeight: 800 }}>{item.valor}</Typography>
                  </Box>
                ))}
              </Box>
              <Box sx={{ mt: 2, pt: 2, borderTop: '1px solid #edf0f5' }}>
                <Typography component="h3" sx={{ color: '#0f172a', fontSize: 14, fontWeight: 800 }}>Últimos registros</Typography>
                <Typography sx={{ mt: 0.25, mb: 1.5, color: '#64748b', fontSize: 12 }}>Detalle de las clases registradas en el mes</Typography>
                <Box component="ul" sx={{ display: 'grid', gap: 1, p: 0, m: 0, listStyle: 'none' }}>
                  {datos.recientes.map((item, index) => (
                    <Box component="li" key={`${item.fecha}-${item.grupo}-${item.hora_inicio}-${index}`} sx={{ display: 'grid', gridTemplateColumns: { xs: 'auto minmax(0, 1fr)', sm: 'auto minmax(0, 1fr) auto' }, alignItems: 'center', columnGap: { xs: 1, sm: 1.5 }, rowGap: 0.75, p: 1.25, border: '1px solid #e8edf3', borderRadius: 2, bgcolor: '#f8fafc' }}>
                      <Box sx={{ width: 38, height: 38, display: 'grid', placeItems: 'center', borderRadius: 1.5, bgcolor: '#fff3e6', color: '#ea580c' }}>
                        <CalendarMonthOutlinedIcon aria-hidden="true" sx={{ fontSize: 20 }} />
                      </Box>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#1e293b', overflowWrap: 'anywhere' }}>{item.grupo}</Typography>
                        <Typography sx={{ mt: 0.25, fontSize: 11, color: '#64748b', textTransform: 'capitalize' }}>{fechaTexto(item.fecha)}{item.hora_inicio ? ` · ${item.hora_inicio}` : ''}</Typography>
                      </Box>
                      <Chip size="small" label={estados[item.estado].texto} sx={{ gridColumn: { xs: 2, sm: 'auto' }, justifySelf: 'start', bgcolor: estados[item.estado].fondo, color: estados[item.estado].color, borderRadius: 1.5, fontWeight: 700, fontSize: 11, '& .MuiChip-label': { px: 1.25 } }} />
                    </Box>
                  ))}
                </Box>
              </Box>
            </>
          )}
          <Typography sx={{ mt: 1.5, fontSize: 11, lineHeight: 1.5, color: '#64748b' }}>Solo se muestran listas guardadas; las clases sin lista no se cuentan.</Typography>
        </>
      )}
    </Paper>
  );
}
