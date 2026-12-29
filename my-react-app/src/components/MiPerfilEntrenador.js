import React, { useEffect, useState } from 'react';
import { Alert, AlertTitle, Avatar, Box, Button, Chip, CircularProgress, InputAdornment, Slide, Snackbar, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import CheckCircleOutlineRoundedIcon from '@mui/icons-material/CheckCircleOutlineRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import PersonOutlineIcon from '@mui/icons-material/PersonOutline';
import SchoolOutlinedIcon from '@mui/icons-material/SchoolOutlined';
import SecurityOutlinedIcon from '@mui/icons-material/SecurityOutlined';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import OpenInNewOutlinedIcon from '@mui/icons-material/OpenInNewOutlined';
import { mediaUrl } from '../utils/mediaUrl';

const tarjeta = { border: '1px solid #e2e8f0', borderRadius: 3, bgcolor: '#fff', p: { xs: 2, sm: 3 }, boxShadow: '0 2px 6px rgba(15,23,42,.04)' };
const alturaBotonAccionPerfil = { height: 44, minHeight: 44, maxHeight: 44, boxSizing: 'border-box' };
const botonPrimario = { ...alturaBotonAccionPerfil, bgcolor: '#201d58', color: '#fff', fontWeight: 700, textTransform: 'none', borderRadius: 2, '&:hover': { bgcolor: '#302b73' } };
const codigoPaisVenezuela = '+58';
const telefonoNacionalVenezuela = valor => {
  const digitos = String(valor || '').replace(/\D/g, '');
  const sinCodigoPais = digitos.startsWith('58') ? digitos.slice(2) : digitos;
  return (sinCodigoPais.startsWith('0') ? sinCodigoPais.slice(1) : sinCodigoPais).slice(0, 10);
};
const telefonoInternacionalVenezuela = valor => {
  const nacional = telefonoNacionalVenezuela(valor);
  return nacional.length === 10 ? `${codigoPaisVenezuela} ${nacional.slice(0, 3)} ${nacional.slice(3, 6)} ${nacional.slice(6)}` : valor;
};
const camposContacto = perfil => ({
  cedula: perfil.cedula || '',
  fecha_nacimiento: perfil.fecha_nacimiento ? perfil.fecha_nacimiento.slice(0, 10) : '',
  telefono: telefonoNacionalVenezuela(perfil.telefono),
  correo: perfil.correo || '',
  direccion: perfil.direccion || ''
});
const claveVacia = { clave_actual: '', clave_nueva: '', confirmar_clave_nueva: '' };

function NotificationTransition(props) {
  return <Slide {...props} direction="left" />;
}

function AvisoPerfil({ aviso, onClose }) {
  if (!aviso) return null;
  const esError = aviso.severity === 'error';
  return (
    <Snackbar
      key={aviso.mensaje}
      open
      autoHideDuration={6000}
      onClose={(event, motivo) => { if (motivo !== 'clickaway') onClose(); }}
      anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
      TransitionComponent={NotificationTransition}
      sx={{
        top: { xs: 'calc(16px + env(safe-area-inset-top, 0px))', sm: 24 },
        right: { xs: 16, sm: 24 }, left: { xs: 16, sm: 'auto' }, bottom: 'auto',
        width: { xs: 'auto', sm: 400 }, maxWidth: 'calc(100% - 32px)', transform: 'none'
      }}
    >
      <Alert
        role={esError ? 'alert' : 'status'}
        aria-label={aviso.titulo}
        aria-live={esError ? 'assertive' : 'polite'}
        aria-atomic="true"
        severity={aviso.severity}
        closeText="Cerrar notificacion"
        onClose={onClose}
        iconMapping={{ success: <CheckCircleOutlineRoundedIcon sx={{ fontSize: 22 }} /> }}
        sx={{
          width: '100%', boxSizing: 'border-box', alignItems: 'start', gap: 1.5, p: 2,
          bgcolor: '#fff', border: '1px solid #e8eaf1',
          borderLeft: `4px solid ${esError ? '#dc2626' : '#d93670'}`,
          borderRadius: 2, boxShadow: '0 12px 32px rgba(17,19,66,0.16)',
          '& .MuiAlert-icon': {
            width: 36, height: 36, flexShrink: 0, p: 0, m: 0,
            color: esError ? '#dc2626' : '#d93670', display: 'grid', placeItems: 'center',
            bgcolor: esError ? '#fef2f2' : '#fff0f5', borderRadius: 1.5
          },
          '& .MuiAlert-message': { minWidth: 0, flex: 1, p: 0, overflowWrap: 'anywhere' },
          '& .MuiAlert-action': { p: 0, m: 0, '& .MuiIconButton-root': { width: 28, height: 28, color: '#858b9b' } }
        }}
      >
        <AlertTitle sx={{ mb: 0.5, fontSize: 14, fontWeight: 750, color: '#111342', lineHeight: 1.4 }}>{aviso.titulo}</AlertTitle>
        <Typography sx={{ fontSize: 12, color: '#7a8194', lineHeight: 1.5 }}>{aviso.mensaje}</Typography>
      </Alert>
    </Snackbar>
  );
}

async function solicitar(path, options = {}) {
  const response = await fetch(`${process.env.REACT_APP_API_URL || ''}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${localStorage.getItem('token') || ''}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers
    }
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || data.msg || 'No se pudo completar la solicitud.');
  return data;
}

function fechaTexto(valor) {
  if (!valor) return 'No registrada';
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return 'No disponible';
  return new Intl.DateTimeFormat('es-VE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(fecha);
}

function enlaceDocumento(valor) {
  if (typeof valor !== 'string' || !valor.trim()) return null;
  const ruta = mediaUrl(valor);
  try {
    const url = new URL(ruta, window.location.origin);
    return ['http:', 'https:'].includes(url.protocol) ? ruta : null;
  } catch {
    return null;
  }
}

function CampoLectura({ titulo, valor }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography component="dt" sx={{ fontSize: 11, fontWeight: 800, letterSpacing: 0.4, textTransform: 'uppercase', color: '#64748b' }}>{titulo}</Typography>
      <Typography component="dd" sx={{ m: 0, mt: 0.6, fontSize: 14, fontWeight: 600, color: '#1e293b', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{valor || 'No registrado'}</Typography>
    </Box>
  );
}

function TituloSeccion({ icono, titulo, descripcion }) {
  return (
    <Stack direction="row" alignItems="flex-start" gap={1.5}>
      <Box sx={{ width: 40, height: 40, flexShrink: 0, display: 'grid', placeItems: 'center', bgcolor: '#fff1e7', color: '#c2410c', borderRadius: 2 }}>{icono}</Box>
      <Box>
        <Typography component="h2" sx={{ color: '#0B0F2A', fontSize: 17, fontWeight: 800 }}>{titulo}</Typography>
        {descripcion && <Typography sx={{ mt: 0.4, color: '#64748b', fontSize: 13, lineHeight: 1.5 }}>{descripcion}</Typography>}
      </Box>
    </Stack>
  );
}

export default function MiPerfilEntrenador() {
  const [perfil, setPerfil] = useState(null);
  const [contacto, setContacto] = useState({ cedula: '', fecha_nacimiento: '', telefono: '', correo: '', direccion: '' });
  const [claveCorreo, setClaveCorreo] = useState('');
  const [errorTelefono, setErrorTelefono] = useState('');
  const [editando, setEditando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState('');
  const [aviso, setAviso] = useState(null);
  const [clave, setClave] = useState(claveVacia);
  const [cambiandoClave, setCambiandoClave] = useState(false);
  const [revision, setRevision] = useState(0);
  const [seccion, setSeccion] = useState('personal');

  useEffect(() => {
    const controller = new AbortController();
    setCargando(true);
    setErrorCarga('');
    setAviso(null);
    solicitar('/api/entrenadores/mi-perfil', { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        if (!data.perfil || typeof data.perfil !== 'object') throw new Error('No se pudo interpretar tu perfil.');
        setPerfil(data.perfil);
        setContacto(camposContacto(data.perfil));
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setErrorCarga(err.message);
          setAviso({ severity: 'error', titulo: 'No se pudo cargar el perfil', mensaje: err.message });
        }
      })
      .finally(() => { if (!controller.signal.aborted) setCargando(false); });
    return () => controller.abort();
  }, [revision]);

  const guardarContacto = async event => {
    event.preventDefault();
    setAviso(null);
    if (contacto.telefono && !/^\d{10}$/.test(contacto.telefono)) {
      setErrorTelefono('Ingresa los 10 dígitos del número venezolano, sin el 0 inicial.');
      return;
    }
    setErrorTelefono('');
    setGuardando(true);
    try {
      const { cedula, fecha_nacimiento, ...datos } = contacto;
      datos.telefono = contacto.telefono ? `${codigoPaisVenezuela}${contacto.telefono}` : '';
      const originales = camposContacto(perfil);
      if (cedula.trim() !== originales.cedula.trim()) {
        datos.cedula = cedula;
      }
      if (contacto.correo.trim().toLowerCase() !== originales.correo.trim().toLowerCase()) datos.clave_actual = claveCorreo;
      if (fecha_nacimiento !== originales.fecha_nacimiento) datos.fecha_nacimiento = fecha_nacimiento;
      const data = await solicitar('/api/entrenadores/mi-perfil', { method: 'PATCH', body: JSON.stringify(datos) });
      if (!data.perfil || typeof data.perfil !== 'object') throw new Error('El servidor no confirmó los datos guardados.');
      setPerfil(data.perfil);
      setContacto(camposContacto(data.perfil));
      setClaveCorreo('');
      setEditando(false);
      setAviso({ severity: 'success', titulo: 'Perfil actualizado', mensaje: data.mensaje || 'Datos personales actualizados.' });
    } catch (err) {
      setAviso({ severity: 'error', titulo: 'No se pudieron guardar los datos', mensaje: err.message });
    } finally {
      setGuardando(false);
    }
  };

  const guardarClave = async event => {
    event.preventDefault();
    setAviso(null);
    if (!clave.clave_actual.trim() || !clave.clave_nueva.trim() || !clave.confirmar_clave_nueva.trim()) {
      setAviso({ severity: 'error', titulo: 'Revisa tu contraseña', mensaje: 'Completa todos los campos de contraseña.' });
      return;
    }
    if (clave.clave_nueva.trim().length < 8) {
      setAviso({ severity: 'error', titulo: 'Revisa tu contraseña', mensaje: 'La nueva contraseña debe tener al menos 8 caracteres.' });
      return;
    }
    if (clave.clave_nueva.trim() !== clave.confirmar_clave_nueva.trim()) {
      setAviso({ severity: 'error', titulo: 'Revisa tu contraseña', mensaje: 'La confirmación de contraseña no coincide.' });
      return;
    }
    setCambiandoClave(true);
    try {
      const data = await solicitar('/api/configuracion/cambiar-clave', { method: 'PATCH', body: JSON.stringify(clave) });
      setClave(claveVacia);
      setAviso({ severity: 'success', titulo: 'Contraseña actualizada', mensaje: data.message || 'Contraseña actualizada correctamente.' });
    } catch (err) {
      setAviso({ severity: 'error', titulo: 'No se pudo actualizar la contraseña', mensaje: err.message });
    } finally {
      setCambiandoClave(false);
    }
  };

  if (cargando) return <Box role="status" sx={{ py: 6, textAlign: 'center' }}><CircularProgress size={28} /><Typography sx={{ mt: 1, color: '#64748b' }}>Cargando tu perfil...</Typography></Box>;
  if (errorCarga) return (
    <Box sx={{ maxWidth: 1200, mx: 'auto' }}>
      <AvisoPerfil aviso={aviso} onClose={() => setAviso(null)} />
      <Typography sx={{ color: '#64748b', mb: 2 }}>No se pudo cargar tu perfil. Vuelve a intentarlo.</Typography>
      <Button variant="contained" sx={botonPrimario} onClick={() => setRevision(value => value + 1)}>Reintentar</Button>
    </Box>
  );
  if (!perfil) return null;

  const nombre = [perfil.nombre, perfil.apellido].filter(Boolean).join(' ');
  const iniciales = [perfil.nombre, perfil.apellido].filter(Boolean).map(parte => parte.trim()[0]).join('').toUpperCase() || 'E';
  const certificaciones = Array.isArray(perfil.certificaciones) ? perfil.certificaciones : [];

  return (
    <Box sx={{ maxWidth: 1200, mx: 'auto', color: '#0B0F2A', '& .MuiButton-root': { textTransform: 'none' } }}>
      <AvisoPerfil aviso={aviso} onClose={() => setAviso(null)} />
      <Box sx={{ mb: 3 }}>
        <Typography sx={{ color: '#9a3412', fontSize: 12, fontWeight: 800, letterSpacing: 0.6, textTransform: 'uppercase', mb: 0.75 }}>Mi cuenta</Typography>
        <Typography component="h1" sx={{ fontSize: { xs: 28, sm: 32 }, fontWeight: 800, lineHeight: 1.2 }}>Mi perfil</Typography>
        <Typography sx={{ color: '#64748b', fontSize: 13, mt: 1 }}>Consulta y mantén actualizada tu información personal.</Typography>
      </Box>

      <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ xs: 'flex-start', sm: 'center' }} gap={2} sx={{ borderRadius: 3, p: { xs: 2.5, sm: 3 }, mb: 2.5, color: '#fff', background: 'linear-gradient(120deg, #0B0F2A 0%, #201d58 100%)' }}>
        <Avatar src={mediaUrl(perfil.foto) || undefined} alt={nombre} sx={{ width: 64, height: 64, bgcolor: '#fff', color: '#201d58', fontSize: 22, fontWeight: 800 }}>{iniciales}</Avatar>
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontSize: 22, fontWeight: 800, overflowWrap: 'anywhere' }}>{nombre || 'Entrenador'}</Typography>
          <Chip label="Entrenador" size="small" sx={{ mt: 0.75, bgcolor: 'rgba(255,255,255,.12)', color: '#fff', fontWeight: 700 }} />
        </Box>
      </Stack>

      <Tabs
        value={seccion}
        onChange={(_, value) => setSeccion(value)}
        variant="scrollable"
        scrollButtons="auto"
        allowScrollButtonsMobile
        aria-label="Secciones de mi perfil"
        sx={{
          mb: 2.5,
          minHeight: 52,
          borderBottom: '1px solid #e2e8f0',
          '& .MuiTabs-indicator': { bgcolor: '#FF7A18', height: 3, borderRadius: '3px 3px 0 0' },
          '& .MuiTabs-scrollButtons': { color: '#64748b', width: 32 },
          '& .MuiTab-root': {
            minHeight: 52,
            minWidth: 'auto',
            px: { xs: 1.5, sm: 2.5 },
            color: '#64748b',
            fontSize: 13,
            fontWeight: 700,
            textTransform: 'none',
            '&.Mui-selected': { color: '#201d58' },
            '&.Mui-selected .MuiSvgIcon-root': { color: '#c2410c' },
            '&.Mui-focusVisible': { outline: '2px solid #201d58', outlineOffset: -2 }
          }
        }}
      >
        <Tab value="personal" id="perfil-tab-personal" aria-controls="perfil-panel-personal" icon={<PersonOutlineIcon />} iconPosition="start" label="Datos personales" />
        <Tab value="profesional" id="perfil-tab-profesional" aria-controls="perfil-panel-profesional" icon={<SchoolOutlinedIcon />} iconPosition="start" label="Información profesional" />
        <Tab value="seguridad" id="perfil-tab-seguridad" aria-controls="perfil-panel-seguridad" icon={<SecurityOutlinedIcon />} iconPosition="start" label="Seguridad" />
      </Tabs>
      <Box role="tabpanel" id="perfil-panel-personal" aria-labelledby="perfil-tab-personal" hidden={seccion !== 'personal'} tabIndex={0}>
          <Box component="section" sx={tarjeta}>
            <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ xs: 'flex-start', sm: 'center' }} gap={1.5}>
              <TituloSeccion icono={<PersonOutlineIcon />} titulo="Datos personales" descripcion="Tu información y datos de contacto." />
              {!editando && (
                <Button
                  variant="contained"
                  disableElevation
                  startIcon={<EditOutlinedIcon />}
                  onClick={() => { setContacto(camposContacto(perfil)); setErrorTelefono(''); setEditando(true); setAviso(null); }}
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
                    '&:hover': { bgcolor: '#302b73', boxShadow: '0 6px 16px rgba(32, 29, 88, 0.24)' },
                    '&.Mui-focusVisible': { outline: '2px solid #FF7A18', outlineOffset: 3 }
                  }}
                >
                  Editar datos
                </Button>
              )}
            </Stack>
            {!editando && <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2.5, m: 0, mt: 3 }}>
              <CampoLectura titulo="Cédula" valor={perfil.cedula} />
              <CampoLectura titulo="Fecha de nacimiento" valor={fechaTexto(perfil.fecha_nacimiento)} />
            </Box>}
            {editando ? (
              <Box component="form" onSubmit={guardarContacto} sx={{ mt: 3 }}>
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>
                  <TextField label="Cédula" value={contacto.cedula} onChange={event => setContacto({ ...contacto, cedula: event.target.value })} inputProps={{ maxLength: 100 }} disabled={guardando} required fullWidth />
                  <TextField label="Fecha de nacimiento" type="date" value={contacto.fecha_nacimiento} onChange={event => setContacto({ ...contacto, fecha_nacimiento: event.target.value })} InputLabelProps={{ shrink: true }} disabled={guardando} fullWidth />
                  <TextField
                    label="Teléfono"
                    type="tel"
                    value={contacto.telefono}
                    onChange={event => {
                      const telefono = event.target.value.replace(/\D/g, '').slice(0, 10);
                      setContacto({ ...contacto, telefono });
                      setErrorTelefono('');
                    }}
                    inputProps={{ maxLength: 10, inputMode: 'numeric', autoComplete: 'tel-national', pattern: '[0-9]{10}' }}
                    InputProps={{
                      startAdornment: (
                        <InputAdornment position="start" sx={{ gap: 1, pr: 1.25, mr: 1.25, borderRight: '1px solid #e2e8f0' }}>
                          <Box component="svg" role="img" aria-label="Venezuela" viewBox="0 0 30 20" sx={{ width: 26, height: 18, borderRadius: '3px', overflow: 'hidden', flexShrink: 0 }}>
                            <path fill="#FFCC00" d="M0 0h30v7H0z" />
                            <path fill="#00247D" d="M0 7h30v6H0z" />
                            <path fill="#CF142B" d="M0 13h30v7H0z" />
                            {[[10, 11.5], [11, 10], [12.5, 9], [14.2, 8.5], [15.8, 8.5], [17.5, 9], [19, 10], [20, 11.5]].map(([x, y]) => (
                              <path key={x} fill="#fff" d="M0-1.1 .26-.34 1.05-.34 .42.14 .65.9 0 .44-.65.9-.42.14-1.05-.34-.26-.34Z" transform={`translate(${x} ${y}) scale(.65)`} />
                            ))}
                          </Box>
                          <Typography component="span" sx={{ fontSize: 14, fontWeight: 600, color: '#64748b' }}>{codigoPaisVenezuela}</Typography>
                        </InputAdornment>
                      )
                    }}
                    error={Boolean(errorTelefono)}
                    helperText={errorTelefono || 'Escribe los 10 dígitos sin el 0 inicial; ej.: 412 123 4567.'}
                    sx={{
                      '& .MuiInputLabel-root:not(.Mui-error)': { color: '#64748b' },
                      '& .MuiFormHelperText-root:not(.Mui-error)': { color: '#64748b' }
                    }}
                    disabled={guardando}
                    fullWidth
                  />
                  <TextField label="Correo" type="email" value={contacto.correo} onChange={event => {
                    const correo = event.target.value;
                    setContacto({ ...contacto, correo });
                    setAviso(correo.trim().toLowerCase() !== (perfil.correo || '').trim().toLowerCase()
                      ? { severity: 'info', titulo: 'Cambio de correo', mensaje: `Tu identificador de acceso será ${correo.trim().toLowerCase()} para todos los perfiles vinculados a esta cuenta. Tu contraseña no cambiará.` }
                      : null);
                  }} inputProps={{ maxLength: 254 }} disabled={guardando} required fullWidth />
                  <TextField label="Dirección" value={contacto.direccion} onChange={event => setContacto({ ...contacto, direccion: event.target.value })} inputProps={{ maxLength: 500 }} disabled={guardando} fullWidth multiline minRows={2} sx={{ gridColumn: { sm: '1 / -1' } }} />
                </Box>
                {contacto.correo.trim().toLowerCase() !== (perfil.correo || '').trim().toLowerCase() && (
                  <Box sx={{ mt: 2 }}>
                    <TextField label="Contraseña actual para cambiar el correo" type="password" autoComplete="current-password" value={claveCorreo} onChange={event => setClaveCorreo(event.target.value)} inputProps={{ maxLength: 200 }} disabled={guardando} required fullWidth />
                  </Box>
                )}
                <Typography sx={{ mt: 1.5, color: '#64748b', fontSize: 12 }}>Si cambias el correo, también cambiará tu usuario de acceso.</Typography>
                <Stack direction={{ xs: 'column-reverse', sm: 'row' }} gap={1} justifyContent="flex-end" alignItems={{ xs: 'stretch', sm: 'center' }} sx={{ mt: 2 }}>
                  <Button variant="contained" disableElevation disabled={guardando} onClick={() => { setContacto(camposContacto(perfil)); setClaveCorreo(''); setAviso(null); setErrorTelefono(''); setEditando(false); }} sx={{ ...alturaBotonAccionPerfil, px: 1, bgcolor: 'transparent', color: '#64748b', boxShadow: 'none', borderRadius: 2, '&:hover': { bgcolor: '#f1f5f9', boxShadow: 'none' } }}>Cancelar</Button>
                  <Button type="submit" variant="contained" disableElevation disabled={guardando} startIcon={<SaveOutlinedIcon />} style={{ marginTop: 0 }} sx={botonPrimario}>{guardando ? 'Guardando...' : 'Guardar cambios'}</Button>
                </Stack>
              </Box>
            ) : (
              <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2.5, m: 0, mt: 2.5, pt: 2.5, borderTop: '1px solid #edf0f5' }}>
                <CampoLectura titulo="Teléfono" valor={telefonoInternacionalVenezuela(perfil.telefono)} />
                <CampoLectura titulo="Correo" valor={perfil.correo} />
                <CampoLectura titulo="Dirección" valor={perfil.direccion} />
              </Box>
            )}
          </Box>
      </Box>
      <Box role="tabpanel" id="perfil-panel-profesional" aria-labelledby="perfil-tab-profesional" hidden={seccion !== 'profesional'} tabIndex={0}>
          <Box component="section" sx={tarjeta}>
            <TituloSeccion icono={<SchoolOutlinedIcon />} titulo="Información profesional" descripcion="Datos registrados por la administración." />
            <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2.5, m: 0, mt: 3 }}>
              <CampoLectura titulo="Especialidad" valor={perfil.especialidad} />
              <CampoLectura titulo="Nivel de instrucción" valor={perfil.nivel_instruccion} />
              <Box sx={{ gridColumn: { sm: '1 / -1' } }}><CampoLectura titulo="Experiencia previa" valor={perfil.experiencia_previa} /></Box>
            </Box>
            <Box sx={{ mt: 3, pt: 2.5, borderTop: '1px solid #edf0f5' }}>
              <Typography component="h3" sx={{ color: '#0B0F2A', fontSize: 14, fontWeight: 800, mb: 1.5 }}>Certificaciones</Typography>
              {certificaciones.length ? <Stack gap={1}>{certificaciones.map((documento, index) => {
                const enlace = enlaceDocumento(documento);
                return <Stack key={`${documento}-${index}`} direction="row" alignItems="center" justifyContent="space-between" gap={1} sx={{ p: 1.5, border: '1px solid #e2e8f0', borderRadius: 2, bgcolor: '#f8fafc' }}>
                  <Stack direction="row" alignItems="center" gap={1} sx={{ minWidth: 0 }}><PictureAsPdfOutlinedIcon sx={{ color: '#c2410c' }} /><Typography sx={{ fontSize: 13, fontWeight: 700 }}>Certificación {index + 1}</Typography></Stack>
                  {enlace ? <Button component="a" href={enlace} target="_blank" rel="noopener noreferrer" endIcon={<OpenInNewOutlinedIcon />} sx={{ color: '#201d58', fontSize: 12, fontWeight: 700 }}>Ver documento</Button> : <Typography sx={{ color: '#9a3412', fontSize: 12 }}>Documento no disponible</Typography>}
                </Stack>;
              })}</Stack> : <Typography sx={{ color: '#64748b', fontSize: 13 }}>No tienes certificaciones registradas.</Typography>}
            </Box>
          </Box>
      </Box>
      <Box role="tabpanel" id="perfil-panel-seguridad" aria-labelledby="perfil-tab-seguridad" hidden={seccion !== 'seguridad'} tabIndex={0}>
        <Box component="section" sx={tarjeta}>
          <TituloSeccion icono={<SecurityOutlinedIcon />} titulo="Seguridad" descripcion="Actualiza tu contraseña de acceso." />
          <Box component="form" onSubmit={guardarClave} sx={{ mt: 2.5 }}>
            <Stack gap={2}>
              <TextField label="Contraseña actual" type="password" autoComplete="current-password" value={clave.clave_actual} onChange={event => setClave({ ...clave, clave_actual: event.target.value })} disabled={cambiandoClave} required fullWidth />
              <TextField label="Nueva contraseña" type="password" autoComplete="new-password" value={clave.clave_nueva} onChange={event => setClave({ ...clave, clave_nueva: event.target.value })} disabled={cambiandoClave} helperText="Mínimo 8 caracteres." required fullWidth />
              <TextField label="Confirmar nueva contraseña" type="password" autoComplete="new-password" value={clave.confirmar_clave_nueva} onChange={event => setClave({ ...clave, confirmar_clave_nueva: event.target.value })} disabled={cambiandoClave} required fullWidth />
              <Button type="submit" variant="contained" disableElevation disabled={cambiandoClave} sx={{ ...botonPrimario, alignSelf: { xs: 'stretch', sm: 'flex-start' } }}>{cambiandoClave ? 'Actualizando...' : 'Cambiar contraseña'}</Button>
            </Stack>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
