import React, { useEffect, useState } from 'react';
import { Alert, Avatar, Box, Button, Dialog, DialogContent, IconButton, Typography } from '@mui/material';
import CakeOutlinedIcon from '@mui/icons-material/CakeOutlined';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { mediaUrl } from '../utils/mediaUrl';
import { hasAllPermissions } from '../utils/permissions';

const solicitudesEnCurso = new Map();

function consultarRecordatorio(apiBase, token, tenantId) {
  const key = `${tenantId}:${token}`;
  // StrictMode puede montar dos veces: ambas instancias comparten la consulta que registra el aviso.
  if (!solicitudesEnCurso.has(key)) {
    const solicitud = fetch(`${apiBase}/api/cumpleaneros/recordatorio-dia`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` }
    }).then(async (response) => {
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || payload?.msg || 'No se pudo consultar el recordatorio de cumpleaños.');
      if (payload?.tenantId !== tenantId || !Array.isArray(payload.cumpleaneros)) {
        throw new Error('Respuesta inválida al consultar los cumpleaños.');
      }
      return payload;
    }).finally(() => solicitudesEnCurso.delete(key));
    solicitudesEnCurso.set(key, solicitud);
  }
  return solicitudesEnCurso.get(key);
}

export default function BirthdayReminder() {
  const token = localStorage.getItem('token') || '';
  const tenantId = String(localStorage.getItem('tenantId') || '').trim().toLowerCase();
  const role = String(localStorage.getItem('rolActivo') || localStorage.getItem('rol') || '').trim().toLowerCase();
  const puedeVerRecordatorio = role !== 'usuario' && role !== 'entrenador'
    && hasAllPermissions(['alumnos.view', 'entrenadores.view']);
  const apiBase = (process.env.REACT_APP_API_URL || window.location.origin).replace(/\/$/, '');
  const [cumpleaneros, setCumpleaneros] = useState([]);
  const [error, setError] = useState('');
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    setCumpleaneros([]);
    setError('');
    if (!token || !tenantId || !puedeVerRecordatorio) return undefined;
    let active = true;
    consultarRecordatorio(apiBase, token, tenantId).then((payload) => {
      if (active) setCumpleaneros(payload.cumpleaneros);
    }).catch((err) => {
      if (active) setError(err.message);
    });
    return () => { active = false; };
  }, [apiBase, token, tenantId, role, puedeVerRecordatorio, intento]);

  if (!token || !tenantId || !puedeVerRecordatorio) return null;
  if (error) {
    return <Alert severity="warning" sx={{ mb: 2 }} action={<Button color="inherit" onClick={() => setIntento((prev) => prev + 1)}>Reintentar</Button>}>{error}</Alert>;
  }
  if (!cumpleaneros.length) return null;
  const cerrar = () => setCumpleaneros([]);

  return (
    <Dialog open onClose={cerrar} maxWidth="sm" fullWidth scroll="paper"
      aria-labelledby="birthday-reminder-title" aria-describedby="birthday-reminder-description"
      slotProps={{ backdrop: { sx: { bgcolor: 'rgba(11, 10, 30, .65)', backdropFilter: 'blur(4px)' } } }}
      PaperProps={{ sx: {
        m: 2, width: 'calc(100% - 32px)', maxHeight: 'calc(100dvh - 32px)', borderRadius: 4,
        border: '1px solid rgba(255, 255, 255, .1)', color: '#fff', bgcolor: '#0b0a1e',
        backgroundImage: 'radial-gradient(ellipse at 94% 52%, rgba(112, 22, 150, .16), transparent 44%)',
        boxShadow: '0 28px 80px rgba(11, 10, 30, .4)'
      } }}>
      <DialogContent sx={{ p: { xs: 2.5, sm: 4 } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 3 }}>
          <Box sx={{
            display: 'inline-flex', alignItems: 'center', gap: 1, px: 1.5, py: 1,
            border: '1px solid rgba(255, 255, 255, .1)', borderRadius: 999,
            bgcolor: 'rgba(255, 255, 255, .035)', color: '#e2dfed', fontSize: 11
          }}>
            <Box component="span" aria-hidden="true" sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: '#ef388d', flexShrink: 0 }} />
            Celebramos en equipo
          </Box>
          <IconButton aria-label="Cerrar aviso de cumpleaños" onClick={cerrar}
            sx={{ color: '#aaa7bf', flexShrink: 0, '&:hover': { bgcolor: 'rgba(255, 255, 255, .08)', color: '#fff' } }}>
            <CloseRoundedIcon />
          </IconButton>
        </Box>
        <CakeOutlinedIcon sx={{ fontSize: 36, color: '#c57fd7', mb: 1.5 }} />
        <Typography component="h2" id="birthday-reminder-title" sx={{
          fontWeight: 750, fontSize: { xs: 34, sm: 44 }, letterSpacing: '-.055em', lineHeight: 1.08, mb: 2
        }}>
          Cumpleaños{' '}
          <Box component="span" sx={{
            display: 'block', color: '#ec328e', background: 'linear-gradient(100deg, #cf27dc, #ff3b74)',
            backgroundClip: 'text', WebkitTextFillColor: 'transparent'
          }}>de hoy</Box>
        </Typography>
        <Typography id="birthday-reminder-description" sx={{ color: '#b6b2c8', fontSize: 14, lineHeight: 1.7 }}>
          {cumpleaneros.length === 1
            ? 'Hoy tenemos 1 cumpleañero. ¡Recuerda felicitarlo!'
            : `Hoy tenemos ${cumpleaneros.length} cumpleañeros. ¡Recuerda felicitarlos!`}
        </Typography>
        <Box component="ul" sx={{ display: 'grid', gap: 1, mt: 3, mb: 0, p: 0, listStyle: 'none', maxHeight: 280, overflowY: 'auto' }}>
          {cumpleaneros.map((persona) => (
            <Box component="li" key={`${persona.tipo}:${persona.id}`} sx={{
              display: 'flex', alignItems: 'center', gap: 1.5, p: 1.5, borderRadius: 2,
              border: '1px solid rgba(255, 255, 255, .08)', bgcolor: 'rgba(255, 255, 255, .035)'
            }}>
              <Avatar src={mediaUrl(persona.foto)} alt="" sx={{ bgcolor: '#301b39', color: '#e2b2ed', flexShrink: 0 }}>{persona.nombre?.[0]}</Avatar>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: 14, fontWeight: 700, color: '#fff', overflowWrap: 'anywhere' }}>{persona.nombre}</Typography>
                <Typography sx={{ fontSize: 12, color: '#a7a1bb', mt: 0.25 }}>
                  {[persona.tipo === 'entrenador' ? 'Entrenador' : 'Atleta', persona.sede].filter(Boolean).join(' · ')}
                </Typography>
              </Box>
            </Box>
          ))}
        </Box>
        <Button fullWidth variant="contained" onClick={cerrar} sx={{
          mt: 3, minHeight: 44, borderRadius: 2, textTransform: 'none', fontSize: 13, fontWeight: 600,
          color: '#fff', background: 'linear-gradient(105deg, #b61db5 0%, #d31e65 56%, #c24d13 100%)', boxShadow: 'none',
          '&:hover': { background: 'linear-gradient(105deg, #a219a1 0%, #bc1b5b 56%, #ac4310 100%)', boxShadow: '0 4px 14px rgba(158, 27, 128, .15)' }
        }}>
          Entendido
        </Button>
      </DialogContent>
    </Dialog>
  );
}
