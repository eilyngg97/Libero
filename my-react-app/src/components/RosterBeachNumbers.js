import React, { useEffect, useMemo, useState } from 'react';
import { Alert, AlertTitle, Avatar, Box, Button, CircularProgress, MenuItem, TextField, Typography } from '@mui/material';
import CheckroomOutlinedIcon from '@mui/icons-material/CheckroomOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';

const getId = (item) => String(item?._id || item);
const EMPTY_ATLETAS = [];
const ALERT_SX = {
  borderRadius: 2, py: 1.25, px: 1.5, alignItems: 'flex-start',
  '& .MuiAlert-icon': { fontSize: 19, mr: 1, py: 0.25 },
  '& .MuiAlert-message': { p: 0, minWidth: 0, fontSize: 11.5, lineHeight: 1.55, overflowWrap: 'anywhere' }
};

export default function RosterBeachNumbers({ roster, atletas = EMPTY_ATLETAS, onSaved }) {
  const [numeros, setNumeros] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [guardado, setGuardado] = useState(false);
  const jugadores = useMemo(() => {
    const datos = new Map((roster?.jugadores_datos || []).map((item) => [getId(item.alumno), item.numero_franela || '']));
    const alumnos = new Map(atletas.map((item) => [getId(item), item]));
    return [
      ...(roster?.jugadores || []).map((item) => {
        const alumno = typeof item === 'object' ? item : alumnos.get(getId(item));
        return {
          id: getId(item), tipo: 'alumno', numero: String(datos.get(getId(item)) || ''),
          nombre: alumno?.nombre_completo || `${alumno?.nombres || ''} ${alumno?.apellidos || ''}`.trim() || 'Atleta'
        };
      }),
      ...(roster?.prestamos || []).map((item) => ({
        id: getId(item), tipo: 'prestamo', numero: String(item.numero_franela || ''),
        nombre: `${item.nombres || ''} ${item.apellidos || ''}`.trim() || 'Atleta a préstamo'
      }))
    ];
  }, [roster, atletas]);
  const originales = useMemo(() => Object.fromEntries(jugadores.map((item) => [`${item.tipo}:${item.id}`, item.numero])), [jugadores]);
  useEffect(() => {
    setNumeros(originales);
    setError('');
  }, [originales]);

  if (roster?.modalidad !== 'playa') return null;
  const cantidad = roster.cantidad_atletas;
  const valores = jugadores.map((item) => numeros[`${item.tipo}:${item.id}`] || '');
  const duplicados = new Set(valores.filter(Boolean)).size !== valores.filter(Boolean).length;
  const dirty = jugadores.some((item) => numeros[`${item.tipo}:${item.id}`] !== item.numero);

  const guardar = async () => {
    setSaving(true);
    setError('');
    setGuardado(false);
    try {
      const response = await fetch(`${process.env.REACT_APP_API_URL}/api/rosters/${roster._id}/numeracion`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token')}` },
        body: JSON.stringify({ numeros: jugadores.map((item) => ({
          tipo: item.tipo, id: item.id, numero: numeros[`${item.tipo}:${item.id}`]
        })) })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || 'No se pudo guardar la numeración.');
      if (!data.roster) throw new Error('La API no devolvió el roster actualizado.');
      onSaved(data.roster);
      setGuardado(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box component="section" aria-label="Numeración de playa" sx={{
      border: '1px solid #e7ebf1', borderRadius: 2.5, bgcolor: '#fff', overflow: 'hidden', minWidth: 0,
      boxShadow: '0 4px 14px rgba(15, 23, 42, .04)'
    }}>
      <Box sx={{ p: 2, borderBottom: '1px solid #eef2f6', background: 'linear-gradient(120deg, #fff7ed, #fff 85%)' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
          <Box sx={{ display: 'grid', placeItems: 'center', width: 36, height: 36, borderRadius: 1.5, bgcolor: '#ffedd5', color: '#b5641a', flexShrink: 0 }}>
            <CheckroomOutlinedIcon sx={{ fontSize: 20 }} />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 800, fontSize: 14, color: '#253047', lineHeight: 1.3 }}>Franelas de playa</Typography>
            <Typography sx={{ fontSize: 10.5, fontWeight: 700, color: '#b5641a', mt: 0.4 }}>{cantidad} atletas · Numeración por equipo</Typography>
          </Box>
        </Box>
        <Typography sx={{ fontSize: 11.5, color: '#7b8797', mt: 1.25, lineHeight: 1.6 }}>
          Intercambia los números sin modificar la ficha del alumno. Solo se aplican a este equipo.
        </Typography>
      </Box>
      <Box sx={{ p: 1.75 }}>
        <Box sx={{ display: 'grid', gap: 1 }}>
          {jugadores.map((item) => (
            <Box key={`${item.tipo}:${item.id}`} sx={{
              display: 'flex', gap: 1, alignItems: 'center', p: 1.25,
              border: '1px solid #edf0f5', borderRadius: 2, bgcolor: '#f8fafc', minWidth: 0
            }}>
              <Avatar aria-hidden="true" sx={{ width: 28, height: 28, bgcolor: '#fff0e4', color: '#b5641a', fontSize: 11, fontWeight: 800, flexShrink: 0 }}>
                {item.nombre[0]}
              </Avatar>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: 12, fontWeight: 700, color: '#344054', lineHeight: 1.45, overflowWrap: 'anywhere' }}>{item.nombre}</Typography>
                {item.tipo === 'prestamo' && <Typography sx={{ mt: 0.3, fontSize: 10, color: '#7b8797' }}>Préstamo</Typography>}
              </Box>
              <TextField select size="small" label="Número" value={numeros[`${item.tipo}:${item.id}`] || ''} disabled={saving}
                SelectProps={{ SelectDisplayProps: { 'aria-label': `Número de ${item.nombre}`, 'aria-labelledby': undefined } }}
                sx={{
                  width: 84, flexShrink: 0,
                  '& .MuiOutlinedInput-root': { height: 40, borderRadius: 1.5, bgcolor: '#fff', '& fieldset': { borderColor: '#dfe5ed' }, '&.Mui-focused fieldset': { borderColor: '#f97316' } },
                  '& .MuiSelect-select': { fontSize: 14, fontWeight: 800, color: '#344054' },
                  '& .MuiInputLabel-root': { fontSize: 11, color: '#7b8797', '&.Mui-focused': { color: '#b5641a' } },
                  '& .MuiSelect-icon': { color: '#98a2b3', fontSize: 20 }
                }} onChange={(event) => {
                  setNumeros((prev) => ({ ...prev, [`${item.tipo}:${item.id}`]: event.target.value }));
                  setGuardado(false);
                }}>
                <MenuItem value="">Sin asignar</MenuItem>
                {Array.from({ length: cantidad }, (_, index) => <MenuItem key={index + 1} value={String(index + 1)}>{index + 1}</MenuItem>)}
              </TextField>
            </Box>
          ))}
        </Box>
        {duplicados && <Alert severity="warning" sx={{ ...ALERT_SX, mt: 1.5, bgcolor: '#fff8ed', color: '#925b1d', border: '1px solid #f5dcb6', '& .MuiAlert-icon': { ...ALERT_SX['& .MuiAlert-icon'], color: '#c18329' } }}>
          <AlertTitle sx={{ fontSize: 12, fontWeight: 800, mb: 0.35 }}>Revisa la numeración</AlertTitle>
          No repitas números. Completa el intercambio antes de guardar.
        </Alert>}
        {error && <Alert severity="error" sx={{ ...ALERT_SX, mt: 1.5, bgcolor: '#fff5f5', border: '1px solid #fecaca' }}>
          <AlertTitle sx={{ fontSize: 12, fontWeight: 800, mb: 0.35 }}>No se pudo guardar</AlertTitle>
          {error}
        </Alert>}
        {guardado && <Alert severity="success" role="status" sx={{ ...ALERT_SX, mt: 1.5, bgcolor: '#f0fdf4', border: '1px solid #bbf7d0' }}>Numeración guardada.</Alert>}
        {jugadores.length === 0 && <Typography sx={{ fontSize: 12, color: '#64748b', lineHeight: 1.6 }}>Agrega atletas para asignarles sus números.</Typography>}
        <Button fullWidth variant="contained" onClick={guardar} disabled={saving || !dirty || duplicados || valores.some((numero) => !numero)}
          startIcon={saving ? <CircularProgress size={15} color="inherit" /> : <SaveOutlinedIcon sx={{ fontSize: 17 }} />} sx={{
            mt: 1.75, minHeight: 40, borderRadius: 1.5, textTransform: 'none', fontSize: 12, fontWeight: 800,
            bgcolor: '#f97316', color: '#fff', boxShadow: '0 5px 12px rgba(249, 115, 22, .15)',
            '&:hover': { bgcolor: '#ea580c', boxShadow: '0 5px 12px rgba(249, 115, 22, .2)' },
            '&.Mui-disabled': { bgcolor: '#f1f5f9', color: '#94a3b8', boxShadow: 'none' }
          }}>
          {saving ? 'Guardando...' : 'Guardar números'}
        </Button>
      </Box>
    </Box>
  );
}
