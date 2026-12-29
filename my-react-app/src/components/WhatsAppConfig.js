import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, FormControlLabel, Paper, Switch, TextField, Typography } from '@mui/material';

function WhatsAppConfig() {
  const rol = String(localStorage.getItem('rolActivo') || localStorage.getItem('rol') || '').trim().toLowerCase();
  const permitido = rol === 'super_admin';
  const token = localStorage.getItem('token');
  const apiBase = process.env.REACT_APP_API_URL || window.location.origin;
  const [datos, setDatos] = useState(null);
  const [habilitado, setHabilitado] = useState(false);
  const [limite, setLimite] = useState('');
  const [urlPortal, setUrlPortal] = useState('');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [validacion, setValidacion] = useState({});
  const solicitud = useRef(null);

  const consultar = useCallback(async (configuracion) => {
    if (!permitido) return;
    solicitud.current?.abort();
    const controller = new AbortController();
    solicitud.current = controller;
    setCargando(true);
    setError('');
    setMensaje('');
    let guardado = false;
    try {
      if (!token) throw new Error('sesion');
      const endpoint = `${apiBase}/api/whatsapp/configuracion`;
      if (configuracion) {
        const response = await fetch(endpoint, {
          method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(configuracion), signal: controller.signal
        });
        if (!response.ok) throw new Error(response.status === 403 ? 'acceso' : 'guardar');
        guardado = true;
      }
      if (controller.signal.aborted) return;
      const response = await fetch(endpoint, {
        method: 'GET', headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: controller.signal
      });
      if (!response.ok) throw new Error(response.status === 403 ? 'acceso' : 'consultar');
      const data = await response.json();
      const config = data?.configuracion;
      const consumo = data?.consumo;
      if (typeof config?.habilitado !== 'boolean' || typeof config?.url_portal !== 'string'
        || (config?.limite_24h !== null && (!Number.isInteger(config?.limite_24h) || config.limite_24h < 1 || config.limite_24h > 250))
        || typeof data?.envios_reales_habilitados !== 'boolean' || typeof data?.academia_excluida !== 'boolean'
        || !['global_24h', 'academia_24h', 'limite_global_24h'].every((campo) => Number.isInteger(consumo?.[campo]) && consumo[campo] >= 0)) {
        throw new Error('consultar');
      }
      if (!controller.signal.aborted) {
        setDatos(data);
        setHabilitado(config.habilitado);
        setLimite(config.limite_24h === null ? '' : String(config.limite_24h));
        setUrlPortal(config.url_portal);
        setValidacion({});
        if (guardado) setMensaje('Configuración de WhatsApp guardada.');
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(!token ? 'Inicia sesión nuevamente para gestionar WhatsApp.'
          : err.message === 'acceso' ? 'No tienes acceso a la configuración de WhatsApp.'
            : guardado ? 'La configuración se guardó, pero no se pudo actualizar la información. Reintenta la consulta.'
              : configuracion ? 'No se pudo guardar la configuración de WhatsApp. Revisa los datos e intenta guardar nuevamente.'
                : 'No se pudo consultar la configuración de WhatsApp.');
      }
    } finally {
      if (!controller.signal.aborted) setCargando(false);
    }
  }, [apiBase, permitido, token]);

  useEffect(() => {
    consultar();
    return () => solicitud.current?.abort();
  }, [consultar]);

  const guardar = (event) => {
    event.preventDefault();
    if (!permitido || cargando || !datos || datos.academia_excluida) return;
    const errores = {};
    const cupo = limite.trim() === '' ? null : Number(limite);
    if ((habilitado && cupo === null) || (cupo !== null && (!Number.isInteger(cupo) || cupo < 1 || cupo > 250))) {
      errores.limite = 'Indica un cupo entero entre 1 y 250. Puedes dejarlo vacío solo al desactivar.';
    }
    const url = urlPortal.trim();
    if (habilitado || url) {
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password
          || parsed.search || parsed.hash) throw new Error('url');
      } catch {
        errores.url = 'Indica una URL HTTPS válida para el portal, sin query ni fragmento.';
      }
    }
    setValidacion(errores);
    setMensaje('');
    if (Object.keys(errores).length) return;
    consultar({ habilitado, limite_24h: cupo, url_portal: url });
  };

  if (!permitido) return <Alert severity="error">La configuración de WhatsApp está disponible solo para super_admin.</Alert>;
  const formularioDeshabilitado = cargando || !datos || datos.academia_excluida;

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', pb: 4 }}>
      <Typography variant="h5" component="h1" sx={{ fontWeight: 800, color: '#111342', mb: 2 }}>
        Configuración de WhatsApp
      </Typography>
      {error && <Alert severity="error" sx={{ mb: 2 }} action={
        <Button color="inherit" size="small" disabled={cargando} onClick={() => consultar()}>Reintentar consulta</Button>
      }>{error}</Alert>}
      {mensaje && <Alert severity="success" sx={{ mb: 2 }}>{mensaje}</Alert>}
      {cargando && <Box role="status" sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
        <CircularProgress size={20} aria-hidden="true" /> Procesando configuración de WhatsApp...
      </Box>}
      {datos && <Box component="section" aria-label="Estado y consumo de WhatsApp" sx={{ display: 'grid', gap: 1, mb: 2 }}>
        <Alert severity={datos.envios_reales_habilitados ? 'info' : 'warning'}>
          {datos.envios_reales_habilitados ? 'El interruptor global de envíos reales está activado.'
            : 'El interruptor global está desactivado: no se enviarán mensajes reales para ninguna academia.'}
        </Alert>
        {datos.academia_excluida && <Alert severity="info">
          La academia pruebas está excluida. No se puede configurar WhatsApp en esta academia.
        </Alert>}
        <Typography>Consumo global en 24 horas: {datos.consumo.global_24h} de {datos.consumo.limite_global_24h}.</Typography>
        <Typography>Consumo de esta academia en 24 horas: {datos.consumo.academia_24h}.</Typography>
      </Box>}
      <Paper component="form" noValidate onSubmit={guardar} aria-label="Configuración de WhatsApp" aria-busy={cargando}
        elevation={0} sx={{ p: { xs: 2, sm: 3 }, border: '1px solid #e5e7ee', borderRadius: 2, display: 'grid', gap: 2 }}>
        <FormControlLabel label="Habilitar recordatorios de WhatsApp para esta academia"
          control={<Switch checked={habilitado} disabled={formularioDeshabilitado}
            onChange={(_, checked) => setHabilitado(checked)} />} />
        <TextField label="Cupo por 24 horas" value={limite} type="number" disabled={formularioDeshabilitado}
          inputProps={{ min: 1, max: 250, step: 1 }} onChange={(event) => setLimite(event.target.value)}
          error={Boolean(validacion.limite)} helperText={validacion.limite || 'Entre 1 y 250. Opcional cuando los recordatorios están desactivados.'} />
        <TextField label="URL del portal" value={urlPortal} disabled={formularioDeshabilitado}
          onChange={(event) => setUrlPortal(event.target.value)} error={Boolean(validacion.url)}
          helperText={validacion.url || 'Dirección HTTPS sin query ni fragmento. Opcional cuando los recordatorios están desactivados.'} />
        <Typography variant="body2" sx={{ color: '#70758a' }}>
          Esta pantalla solo configura recordatorios y consulta el consumo. No envía mensajes de prueba.
        </Typography>
        <Button type="submit" variant="contained" disabled={formularioDeshabilitado}
          sx={{ justifySelf: 'start', bgcolor: '#111342', textTransform: 'none' }}>
          Guardar configuración
        </Button>
      </Paper>
    </Box>
  );
}

export default WhatsAppConfig;
