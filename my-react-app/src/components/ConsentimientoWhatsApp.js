import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Chip, CircularProgress, FormControlLabel, Switch, TextField, Typography } from '@mui/material';
import WhatsAppIcon from '@mui/icons-material/WhatsApp';
import PhoneOutlinedIcon from '@mui/icons-material/PhoneOutlined';

function ConsentimientoWhatsApp() {
  const [autorizado, setAutorizado] = useState(false);
  const [telefono, setTelefono] = useState(undefined);
  const [disponible, setDisponible] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [noEncontrado, setNoEncontrado] = useState(false);
  const [reintento, setReintento] = useState(null);
  const [editandoTelefono, setEditandoTelefono] = useState(false);
  const [nuevoTelefono, setNuevoTelefono] = useState('');
  const [errorTelefono, setErrorTelefono] = useState('');
  const [mensajeTelefono, setMensajeTelefono] = useState('');
  const solicitud = useRef(null);
  const revisionTelefono = useRef(null);
  const apiBase = process.env.REACT_APP_API_URL || window.location.origin;
  const token = localStorage.getItem('token');

  const consultar = useCallback(async (valor) => {
    solicitud.current?.abort();
    const controller = new AbortController();
    solicitud.current = controller;
    const guardar = typeof valor === 'boolean';
    setCargando(true);
    setError('');
    setNoEncontrado(false);
    setReintento(null);
    setMensajeTelefono('');
    if (!guardar) {
      setDisponible(false);
      setAutorizado(false);
      setTelefono(undefined);
      revisionTelefono.current = null;
    }
    try {
      if (!token) throw new Error('sesion');
      const response = await fetch(`${apiBase}/api/whatsapp/consentimiento`, {
        method: guardar ? 'PUT' : 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(guardar ? { 'Content-Type': 'application/json' } : {})
        },
        ...(guardar ? { body: JSON.stringify({
          autorizado: valor, ...(valor ? { revision_telefono: revisionTelefono.current } : {})
        }) } : {}),
        cache: 'no-store',
        signal: controller.signal
      });
      if (controller.signal.aborted) return;
      if (response.status === 404) {
        setNoEncontrado(true);
        setDisponible(false);
        setAutorizado(false);
        setTelefono(undefined);
        revisionTelefono.current = null;
        return;
      }
      if (guardar && response.status === 422) {
        setTelefono(null);
        revisionTelefono.current = null;
        setEditandoTelefono(true);
        setError('El teléfono registrado no es válido para WhatsApp. Actualízalo antes de autorizar los recordatorios.');
        return;
      }
      if (guardar && response.status === 409) {
        setDisponible(false);
        setAutorizado(false);
        revisionTelefono.current = null;
        setError('No se pudo confirmar la autorización. Vuelve a consultar el número antes de autorizar.');
        return;
      }
      if (!response.ok) throw new Error('respuesta');
      const data = await response.json();
      if (typeof data?.autorizado !== 'boolean') throw new Error('respuesta');
      if (!guardar && data.telefono !== null
        && (typeof data.telefono !== 'string' || !data.telefono.trim())) throw new Error('respuesta');
      if (!guardar && data.telefono && (typeof data.revision_telefono !== 'string' || !data.revision_telefono)) {
        throw new Error('respuesta');
      }
      if (!controller.signal.aborted) {
        setAutorizado(data.autorizado);
        if (!guardar) {
          setTelefono(data.telefono);
          revisionTelefono.current = data.revision_telefono || null;
          setEditandoTelefono(data.telefono === null);
          setErrorTelefono('');
        }
        setDisponible(true);
      }
    } catch {
      if (!controller.signal.aborted) {
        setError(!token ? 'Inicia sesión nuevamente para gestionar tu autorización de WhatsApp.'
          : guardar ? 'No se pudo guardar tu autorización de WhatsApp. Reintenta para confirmar el cambio.'
            : 'No se pudo consultar tu autorización de WhatsApp.');
        setReintento(guardar ? valor : null);
      }
    } finally {
      if (!controller.signal.aborted) setCargando(false);
    }
  }, [apiBase, token]);

  useEffect(() => {
    consultar();
    return () => solicitud.current?.abort();
  }, [consultar]);

  const guardarTelefono = async (event) => {
    event.preventDefault();
    const numero = nuevoTelefono.trim();
    setErrorTelefono('');
    setMensajeTelefono('');
    if (!numero || numero.length > 32) {
      setErrorTelefono('Ingresa un número móvil venezolano válido.');
      return;
    }
    solicitud.current?.abort();
    const controller = new AbortController();
    solicitud.current = controller;
    setCargando(true);
    setError('');
    try {
      if (!token) throw new Error('sesion');
      const response = await fetch(`${apiBase}/api/whatsapp/telefono`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ telefono: numero }),
        cache: 'no-store',
        signal: controller.signal
      });
      if (controller.signal.aborted) return;
      if (response.status === 422 || response.status === 400) {
        setErrorTelefono('Ingresa un número móvil venezolano válido, por ejemplo 0414 123 4567.');
        return;
      }
      if (response.status === 404) {
        setNoEncontrado(true);
        setDisponible(false);
        setAutorizado(false);
        setTelefono(undefined);
        revisionTelefono.current = null;
        return;
      }
      if (!response.ok) throw new Error('respuesta');
      const data = await response.json();
      if (typeof data?.autorizado !== 'boolean' || typeof data?.telefono !== 'string' || !data.telefono.trim()
          || typeof data?.revision_telefono !== 'string' || !data.revision_telefono) {
        throw new Error('respuesta');
      }
      if (!controller.signal.aborted) {
        setTelefono(data.telefono);
        revisionTelefono.current = data.revision_telefono;
        setAutorizado(data.autorizado);
        setDisponible(true);
        setNuevoTelefono('');
        setEditandoTelefono(false);
        setMensajeTelefono(data.autorizado
          ? 'Número de contacto confirmado.'
          : 'Número actualizado. Si deseas recibir recordatorios, activa la autorización.');
      }
    } catch {
      if (!controller.signal.aborted) {
        setDisponible(false);
        setAutorizado(false);
        revisionTelefono.current = null;
        setError(!token ? 'Inicia sesión nuevamente para actualizar tu teléfono.'
          : 'No se pudo confirmar el cambio de teléfono. Reintenta o consulta el estado.');
        setReintento(null);
      }
    } finally {
      if (!controller.signal.aborted) setCargando(false);
    }
  };

  return (
    <Box component="section" aria-label="Recordatorios por WhatsApp" aria-busy={cargando}
      sx={{ mb: 3, overflow: 'hidden', bgcolor: '#fff', border: '1px solid #d5ece3', borderRadius: 3,
        boxShadow: '0 8px 24px rgba(24, 77, 59, 0.06)' }}>
      <Box sx={{ px: { xs: 2, sm: 2.5 }, py: 2, display: 'flex', alignItems: 'center', gap: 1.5,
        bgcolor: '#f1fbf6', borderBottom: '1px solid #e1f1e8' }}>
        <Box sx={{ width: 42, height: 42, borderRadius: 2, display: 'grid', placeItems: 'center',
          bgcolor: '#168b5b', color: '#fff', flexShrink: 0 }}>
          <WhatsAppIcon aria-hidden="true" />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="h2" sx={{ fontSize: 16, fontWeight: 800, color: '#123d30' }}>
            Recordatorios por WhatsApp
          </Typography>
          <Typography sx={{ fontSize: 13, color: '#53766a' }}>
            Mantente al día con tus mensualidades.
          </Typography>
        </Box>
        {!cargando && disponible && <Chip size="small" label={autorizado ? 'Activados' : 'Desactivados'}
          sx={{ fontWeight: 700, bgcolor: autorizado ? '#dcf6e8' : '#e8eeeb', color: autorizado ? '#087647' : '#596b63' }} />}
      </Box>
      <Box sx={{ p: { xs: 2, sm: 2.5 } }}>
      {disponible && <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, mb: 1.5 }}>
        <PhoneOutlinedIcon aria-hidden="true" sx={{ color: '#148158', fontSize: 20 }} />
        <Box sx={{ flex: 1, minWidth: 180 }}>
          <Typography sx={{ fontSize: 12, fontWeight: 700, color: '#698177' }}>TELÉFONO DE CONTACTO</Typography>
          <Typography sx={{ fontSize: 14, fontWeight: 700, color: '#193c31' }}>
            {telefono ? `Teléfono para los recordatorios: ${telefono}` : 'Agrega tu número para recibir recordatorios'}
          </Typography>
        </Box>
        {!editandoTelefono && <Button size="small" onClick={() => {
          setEditandoTelefono(true);
          setMensajeTelefono('');
        }} disabled={cargando} sx={{ color: '#087647', textTransform: 'none', fontWeight: 700 }}>
          {telefono ? 'Cambiar número' : 'Agregar número'}
        </Button>}
      </Box>}
      {editandoTelefono && !noEncontrado && <Box component="form" onSubmit={guardarTelefono}
        sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 1, mb: 2 }}>
        <TextField label="Número de contacto" type="tel" size="small" value={nuevoTelefono}
          onChange={(event) => { setNuevoTelefono(event.target.value); setErrorTelefono(''); }}
          placeholder="0414 123 4567" disabled={cargando} error={Boolean(errorTelefono)}
          helperText={errorTelefono || 'Venezuela (+58). Escribe 0414 123 4567, 414 123 4567 o incluye +58.'}
          inputProps={{ maxLength: 32 }} sx={{ flex: '1 1 260px' }} />
        <Button type="submit" variant="contained" disabled={cargando}
          sx={{ bgcolor: '#168b5b', textTransform: 'none', fontWeight: 700, boxShadow: 'none',
            '&:hover': { bgcolor: '#0f7049', boxShadow: 'none' } }}>
          Guardar número
        </Button>
        {telefono && <Button disabled={cargando} onClick={() => {
          setEditandoTelefono(false);
          setNuevoTelefono('');
          setErrorTelefono('');
        }} sx={{ color: '#60766d', textTransform: 'none' }}>Cancelar</Button>}
        <Typography sx={{ flexBasis: '100%', fontSize: 12, color: '#698177' }}>
          Verifica que sea tu número. Se actualizará tu teléfono de contacto en la academia y podría ser necesario autorizar de nuevo.
        </Typography>
      </Box>}
      {mensajeTelefono && <Alert severity="success" sx={{ mb: 1.5 }}>{mensajeTelefono}</Alert>}
      <Box sx={{ borderTop: '1px solid #edf2ef', pt: 1 }}>
        <FormControlLabel label="Recibir recordatorios de mensualidad por WhatsApp"
          control={<Switch checked={autorizado} disabled={cargando || !disponible || ((!telefono || editandoTelefono) && !autorizado)}
            color="success" inputProps={{ 'aria-describedby': 'whatsapp-consentimiento-descripcion' }}
            onChange={(_, checked) => { if (!checked || (telefono && !editandoTelefono)) consultar(checked); }} />}
          sx={{ '& .MuiFormControlLabel-label': { fontSize: 13, fontWeight: 700, color: '#25473a' } }} />
        <Typography id="whatsapp-consentimiento-descripcion" sx={{ fontSize: 12, color: '#72887e', ml: 0.5 }}>
          Puedes desactivar los recordatorios cuando quieras. Se requiere un número móvil válido.
        </Typography>
      </Box>
      {cargando ? <Box role="status" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <CircularProgress size={18} aria-hidden="true" />
        <Typography sx={{ fontSize: 13 }}>Procesando autorización de WhatsApp...</Typography>
      </Box> : !error && !noEncontrado && disponible && <Typography role="status" sx={{ fontSize: 13, color: '#70758a' }}>
        {autorizado ? 'Recordatorios activados.' : 'Recordatorios desactivados.'}
      </Typography>}
      {noEncontrado && <Alert severity="info" action={
        <Button color="inherit" size="small" onClick={() => consultar()}>Reintentar</Button>
      }>No se encontró un representante asociado a tu cuenta. No se puede gestionar la autorización de WhatsApp.</Alert>}
      {error && <Alert severity="error" action={
        <Button color="inherit" size="small" onClick={() => consultar(reintento)}>Reintentar</Button>
      }>{error}</Alert>}
      </Box>
    </Box>
  );
}

export default ConsentimientoWhatsApp;
