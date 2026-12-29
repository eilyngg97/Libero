import React, { useEffect, useState } from 'react';
import { Alert, Autocomplete, Avatar, Box, Button, ButtonBase, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, InputAdornment, MenuItem, Snackbar, Stack, Switch, Tab, TablePagination, Tabs, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import CheckIcon from '@mui/icons-material/Check';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import EventAvailableIcon from '@mui/icons-material/EventAvailable';
import TodayOutlinedIcon from '@mui/icons-material/TodayOutlined';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import AccessTimeOutlinedIcon from '@mui/icons-material/AccessTimeOutlined';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import LocationOnOutlinedIcon from '@mui/icons-material/LocationOnOutlined';
import PersonOutlineIcon from '@mui/icons-material/PersonOutline';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import { useNavigate } from 'react-router-dom';
import { useSede } from '../context/SedeContext';
import { hasPermission } from '../utils/permissions';
import { mediaUrl } from '../utils/mediaUrl';
import HistorialAsistencias from './HistorialAsistencias';

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miercoles', 'Jueves', 'Viernes', 'Sabado'];
const ESTADOS = { presente: 'Presente', ausente: 'Ausente', justificado: 'Justificado' };
const ESTILO_PESTANA = { minHeight: 46, minWidth: 'auto', px: 1.5, fontSize: 11, fontWeight: 700, letterSpacing: 0.3, borderRadius: '8px 8px 0 0', color: '#64748b', '&.Mui-selected': { color: '#9a3412', bgcolor: '#fff' }, '&:hover': { bgcolor: '#f8fafc' }, '&.Mui-focusVisible': { outline: '2px solid #0B0F2A', outlineOffset: -2 } };
const ESTILO_BOTON_CABECERA = { minHeight: 40, px: 1.75, borderRadius: 2, fontSize: 12, fontWeight: 700, color: '#0B0F2A', borderColor: '#e2e8f0', bgcolor: '#fff', boxShadow: '0 2px 3px rgba(15,23,42,.04)', '& .MuiButton-startIcon': { color: '#c2410c' }, '&:hover': { borderColor: '#cbd5e1', bgcolor: '#f8fafc' }, '&.Mui-focusVisible': { outline: '2px solid #0B0F2A', outlineOffset: 2 } };
const ESTILO_FLECHA_FECHA = { width: 40, height: 40, color: '#9a3412', border: '1px solid #e2e8f0', bgcolor: '#fff', flexShrink: 0, '&:hover': { bgcolor: '#f8fafc' }, '&.Mui-focusVisible': { outline: '2px solid #0B0F2A', outlineOffset: 2 } };
const COLORES_ESTADOS = {
  presente: { fondo: '#f0faf4', texto: '#17603b', borde: '#25834c', indicador: '#ddf7e9' },
  ausente: { fondo: '#fff3f4', texto: '#a32942', borde: '#cf435d', indicador: '#ffe7e7' },
  justificado: { fondo: '#fff9ed', texto: '#855009', borde: '#b77916', indicador: '#fff0d9' },
  '': { fondo: '#f7f8fa', texto: '#5c606d', borde: '#9298a5', indicador: '#eceef2' }
};
const fechaHoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const fechaTexto = fecha => new Intl.DateTimeFormat('es-VE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${fecha}T12:00:00Z`));
const horaTexto = hora => {
  const [hours, minutes] = hora.split(':').map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'am' : 'pm'}`;
};
const entrenadoresDelGrupo = grupo => Array.isArray(grupo.entrenadores) ? grupo.entrenadores : [grupo.entrenador].filter(Boolean);
const nombreEntrenador = entrenador => typeof entrenador === 'string' ? entrenador : entrenador.nombre;
const seleccionEntrenadores = (grupo, catalogo) => [
  ...(grupo.entrenadores_ids || []).map(id => catalogo.find(entrenador => entrenador._id === id) || { _id: id, nombre: `Entrenador no disponible (${id.slice(-6)})` }),
  ...(grupo.entrenadores_externos || entrenadoresDelGrupo(grupo))
];
const camposEntrenadores = seleccion => {
  const registrados = [...new Map(seleccion.filter(item => typeof item !== 'string').map(item => [item._id, item])).values()];
  const externos = [...new Set(seleccion.filter(item => typeof item === 'string').map(nombre => nombre.trim()).filter(Boolean))];
  const nombres = [...registrados.map(item => item.nombre), ...externos];
  return { entrenador: nombres[0] || '', entrenadores: nombres, entrenadores_ids: registrados.map(item => item._id), entrenadores_externos: externos };
};
const nuevoGrupo = () => ({ nombre: '', dias: [], hora_inicio: '16:00', hora_fin: '17:30', categorias: [], alumnos_adicionales: [], alumnos_excluidos: [], entrenador: '', entrenadores: [], entrenadores_ids: [], entrenadores_externos: [], cancha: '', activo: true });
const primary = { bgcolor: '#201d58', color: '#fff', '&:hover': { bgcolor: '#302b73' } };
async function api(sede, path, options = {}) {
  const token = localStorage.getItem('token');
  const baseUrl = `${process.env.REACT_APP_API_URL || ''}/api/asistencias/${path}`;
  const url = sede ? `${baseUrl}${path.includes('?') ? '&' : '?'}sede=${encodeURIComponent(sede)}` : baseUrl;
  const response = await fetch(url, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers }
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || data.msg || 'No se pudo completar la operacion.');
  return data;
}
function estadoSesion(sesion, hoy) {
  if (sesion.tomada && (sesion.sin_marcar > 0 || sesion.registros?.some(item => !item.estado))) return { texto: 'Parcial', fondo: '#fff0d9', color: '#855009' };
  if (sesion.tomada) return { texto: 'Tomada', fondo: '#ddf7e9', color: '#187349' };
  const hora = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Caracas', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  if (sesion.fecha === hoy && hora >= sesion.hora_inicio && hora < sesion.hora_fin) return { texto: 'En curso', fondo: '#fff0d9', color: '#9b580b' };
  return { texto: sesion.fecha < hoy || (sesion.fecha === hoy && hora >= sesion.hora_fin) ? 'Sin tomar' : 'Pendiente', fondo: '#f1f2f4', color: '#606875' };
}
function Categorias({ categorias = [] }) {
  return <Stack direction="row" gap={0.6} flexWrap="wrap">{categorias.map(categoria => <Chip key={categoria} label={categoria} size="small" sx={{ height: 'auto', minHeight: 22, borderRadius: 1, bgcolor: '#eff0f9', color: '#29265d', fontSize: 11, fontWeight: 700, '& .MuiChip-label': { whiteSpace: 'normal', py: 0.3 } }} />)}</Stack>;
}

function nombreMovil(nombre) {
  const [apellidos, nombres] = nombre.split(',').map(value => value.trim());
  return nombres ? `${nombres.split(/\s+/)[0]} ${apellidos.split(/\s+/)[0]}` : nombre;
}

function IntegrantesGrupo({ grupo, atletas, categorias, loading, error, onRetry, disabled, onChange }) {
  const [abierto, setAbierto] = useState(false);
  const [adicionales, setAdicionales] = useState([]);
  const [excluidos, setExcluidos] = useState([]);
  const [categoriaFiltro, setCategoriaFiltro] = useState('');
  const [nombreFiltro, setNombreFiltro] = useState('');
  const [nombreBaseFiltro, setNombreBaseFiltro] = useState('');
  const [paginaBase, setPaginaBase] = useState(0);
  const [paginaOtros, setPaginaOtros] = useState(0);
  const [filasBase, setFilasBase] = useState(5);
  const [filasOtros, setFilasOtros] = useState(5);
  const catalogo = [...atletas];
  for (const id of [...grupo.alumnos_adicionales, ...grupo.alumnos_excluidos]) {
    if (!catalogo.some(atleta => atleta._id === id)) catalogo.push({ _id: id, nombre: 'Atleta no disponible', categoria: '', activo: false });
  }
  const disponibles = catalogo.filter(atleta => atleta.activo || grupo.alumnos_adicionales.includes(atleta._id) || grupo.alumnos_excluidos.includes(atleta._id));
  const base = disponibles.filter(atleta => grupo.categorias.includes(atleta.categoria));
  const otros = disponibles.filter(atleta => !grupo.categorias.includes(atleta.categoria));
  const categoriasFiltro = [...new Set([...categorias, ...otros.map(atleta => atleta.categoria).filter(Boolean)])].filter(categoria => !grupo.categorias.includes(categoria));
  const normalizar = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().trim();
  const baseVisibles = base.filter(atleta => normalizar(atleta.nombre).includes(normalizar(nombreBaseFiltro)));
  const otrosVisibles = otros.filter(atleta => (!categoriaFiltro || atleta.categoria === categoriaFiltro) && normalizar(atleta.nombre).includes(normalizar(nombreFiltro)));
  const total = disponibles.filter(atleta => atleta.activo && !excluidos.includes(atleta._id) && (grupo.categorias.includes(atleta.categoria) || adicionales.includes(atleta._id))).length;
  const abrir = () => {
    setAdicionales([...grupo.alumnos_adicionales]); setExcluidos([...grupo.alumnos_excluidos]);
    setCategoriaFiltro(''); setNombreFiltro(''); setNombreBaseFiltro(''); setPaginaBase(0); setPaginaOtros(0); setAbierto(true);
  };
  const cambiar = (atleta, esBase, checked) => {
    setAdicionales(previous => esBase || !checked ? previous.filter(id => id !== atleta._id) : [...new Set([...previous, atleta._id])]);
    setExcluidos(previous => esBase && !checked ? [...new Set([...previous, atleta._id])] : previous.filter(id => id !== atleta._id));
  };
  const filas = (items, esBase) => {
    const cantidad = esBase ? filasBase : filasOtros;
    const pagina = Math.min(esBase ? paginaBase : paginaOtros, Math.max(0, Math.ceil(items.length / cantidad) - 1));
    return <>
    <Box component="ul" key={`${pagina}-${cantidad}`} aria-label={esBase ? 'Atletas de categorias base' : 'Otros atletas disponibles'} sx={{ listStyle: 'none', p: 0, m: 0, minHeight: 300, maxHeight: 360, overflowY: 'auto', scrollbarGutter: 'stable' }}>
    {items.slice(pagina * cantidad, (pagina + 1) * cantidad).map(atleta => {
      const checked = esBase ? !excluidos.includes(atleta._id) : adicionales.includes(atleta._id);
      return <Box component="li" key={atleta._id} sx={{ borderBottom: '1px solid #eef0f2', bgcolor: checked ? '#f5f6f7' : '#fff' }}>
        <FormControlLabel sx={{ m: 0, px: 1, py: 0.75, minHeight: 58, width: '100%', boxSizing: 'border-box', alignItems: 'center', '& .MuiFormControlLabel-label': { minWidth: 0, flex: 1 } }} control={<Checkbox checked={checked} disabled={disabled || loading || Boolean(error) || (!atleta.activo && !checked)} onChange={(_, value) => cambiar(atleta, esBase, value)} sx={{ color: '#9ca3af', '&.Mui-checked': { color: '#4b5563' } }} />} label={<Box><Typography component="span" sx={{ display: 'block', fontSize: 14, fontWeight: checked ? 600 : 400, color: '#374151', overflowWrap: 'anywhere' }}>{atleta.nombre}</Typography><Typography component="span" sx={{ display: 'block', fontSize: 12, color: '#6b7280' }}>{atleta.categoria || 'Sin categoria'}{!atleta.activo ? ' - No disponible' : ''}</Typography></Box>} />
      </Box>;
    })}
    </Box>
    <TablePagination component="div" count={items.length} page={pagina} rowsPerPage={cantidad} rowsPerPageOptions={[5, 10, 25]} onPageChange={(_, value) => (esBase ? setPaginaBase : setPaginaOtros)(value)} onRowsPerPageChange={event => { (esBase ? setFilasBase : setFilasOtros)(Number(event.target.value)); (esBase ? setPaginaBase : setPaginaOtros)(0); }} labelRowsPerPage="Filas:" labelDisplayedRows={({ from, to, count }) => `${from}-${to} de ${count}`} getItemAriaLabel={tipo => tipo === 'next' ? 'Pagina siguiente' : 'Pagina anterior'} sx={{ borderTop: '1px solid #e5e7eb', '& .MuiTablePagination-toolbar': { px: 0, minHeight: 52, flexWrap: 'wrap', justifyContent: 'flex-end' }, '& .MuiTablePagination-spacer': { display: 'none' }, '& .MuiTablePagination-selectLabel, & .MuiTablePagination-displayedRows, & .MuiTablePagination-select': { fontSize: 12 }, '& .MuiTablePagination-input': { mx: 1 }, '& .MuiTablePagination-actions': { ml: 1 }, '& .MuiTablePagination-displayedRows': { ml: 'auto' } }} />
    </>;
  };
  return <>
    <Button variant="outlined" startIcon={<EditOutlinedIcon />} onClick={abrir} disabled={disabled || !grupo.categorias.length} sx={{ ...ESTILO_BOTON_CABECERA, minHeight: 44, alignSelf: 'stretch' }}>Editar integrantes del grupo</Button>
    <Dialog open={abierto} onClose={() => setAbierto(false)} fullWidth maxWidth="lg" aria-labelledby="grupo-integrantes-titulo" PaperProps={{ sx: { borderRadius: 2, m: { xs: 1, sm: 3 }, width: { xs: 'calc(100% - 16px)', sm: 'calc(100% - 48px)' }, maxHeight: 'calc(100dvh - 32px)' } }}>
      <DialogTitle component="div" id="grupo-integrantes-cabecera" sx={{ p: 2.5, pr: 7, flexShrink: 0 }}><Typography component="h2" id="grupo-integrantes-titulo" sx={{ fontSize: 20, fontWeight: 700, color: '#374151' }}>Integrantes del grupo</Typography><Tooltip title="Cerrar integrantes"><IconButton aria-label="Cerrar integrantes" onClick={() => setAbierto(false)} sx={{ position: 'absolute', right: 12, top: 14, color: '#6b7280' }}><CloseIcon /></IconButton></Tooltip></DialogTitle>
      <DialogContent dividers sx={{ p: { xs: 2, sm: 3 }, minHeight: 0, '& .MuiOutlinedInput-root.Mui-focused fieldset': { borderColor: '#6b7280' }, '& .MuiInputLabel-root.Mui-focused': { color: '#4b5563' } }}>
        {loading ? <Stack direction="row" alignItems="center" gap={1.5} role="status" sx={{ py: 3 }}><CircularProgress size={20} sx={{ color: '#6b7280' }} /><Typography>Cargando atletas...</Typography></Stack> : error ? <Alert severity="error" action={<Button color="inherit" startIcon={<RestartAltIcon />} onClick={onRetry}>Reintentar</Button>}>{error}</Alert> : <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, gap: { xs: 3, md: 0 } }}>
          <Box component="section" aria-label="Atletas de las categorias seleccionadas" sx={{ minWidth: 0, pr: { md: 3 } }}>
            <Box sx={{ minHeight: { md: 160, lg: 132 } }}>
            <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} mb={1}><Typography component="h3" sx={{ fontSize: 14, fontWeight: 700, color: '#374151' }}>Categorias seleccionadas</Typography><Typography sx={{ fontSize: 12, color: '#6b7280', flexShrink: 0 }}>{base.filter(atleta => atleta.activo && !excluidos.includes(atleta._id)).length} / {base.filter(atleta => atleta.activo).length}</Typography></Stack>
            <Box sx={{ mb: 1.5 }}><Categorias categorias={grupo.categorias} /></Box>
            <TextField fullWidth size="small" label="Buscar por nombre" value={nombreBaseFiltro} onChange={event => { setNombreBaseFiltro(event.target.value); setPaginaBase(0); }} sx={{ mb: 1.5 }} />
            </Box>
            {baseVisibles.length ? filas(baseVisibles, true) : <Typography sx={{ py: 2, fontSize: 14, color: '#6b7280' }}>{base.length ? 'No hay atletas que coincidan.' : 'No hay atletas en estas categorias.'}</Typography>}
          </Box>
          <Box component="section" aria-label="Agregar otros atletas" sx={{ minWidth: 0, pt: { xs: 2.5, md: 0 }, pl: { md: 3 }, borderTop: { xs: '1px solid #d1d5db', md: 0 }, borderLeft: { md: '1px solid #d1d5db' } }}>
            <Box sx={{ minHeight: { md: 160, lg: 132 } }}>
            <Typography component="h3" sx={{ fontSize: 14, fontWeight: 700, color: '#374151', mb: 2 }}>Agregar otros atletas</Typography>
            <Stack direction={{ xs: 'column', sm: 'row', md: 'column', lg: 'row' }} gap={1.5} mb={1.5}>
              <TextField select size="small" label="Categoria" value={categoriaFiltro} onChange={event => { setCategoriaFiltro(event.target.value); setPaginaOtros(0); }} sx={{ width: { xs: '100%', sm: 190, md: '100%', lg: 190 }, flexShrink: 0 }}><MenuItem value="">Todas</MenuItem>{categoriasFiltro.map(categoria => <MenuItem key={categoria} value={categoria}>{categoria}</MenuItem>)}</TextField>
              <TextField fullWidth size="small" label="Nombre del atleta" value={nombreFiltro} onChange={event => { setNombreFiltro(event.target.value); setPaginaOtros(0); }} />
            </Stack>
            </Box>
            {otrosVisibles.length ? filas(otrosVisibles, false) : <Typography sx={{ py: 2, fontSize: 14, color: '#6b7280' }}>No hay atletas que coincidan.</Typography>}
          </Box>
        </Box>}
      </DialogContent>
      <DialogActions sx={{ flexShrink: 0, p: 2, gap: 1, bgcolor: '#f9fafb', flexWrap: 'wrap', '& > :not(style) ~ :not(style)': { ml: 0 } }}>
        <Typography aria-live="polite" sx={{ fontSize: 13, color: '#4b5563', mr: 'auto', width: { xs: '100%', sm: 'auto' }, mb: { xs: 0.5, sm: 0 } }}>{loading || error ? '' : `${total} ${total === 1 ? 'integrante' : 'integrantes'}`}</Typography>
        <Button startIcon={<CloseIcon />} onClick={() => setAbierto(false)} sx={{ ...ESTILO_BOTON_CABECERA, minHeight: 44 }}>Cancelar</Button>
        <Button variant="contained" disableElevation startIcon={<CheckIcon />} disabled={loading || Boolean(error) || disabled} onClick={() => { onChange({ alumnos_adicionales: adicionales, alumnos_excluidos: excluidos }); setAbierto(false); }} sx={{ ...primary, minHeight: 44, fontWeight: 700 }}>Aplicar integrantes</Button>
      </DialogActions>
    </Dialog>
  </>;
}

function ListaMovil({ registros, categorias, editable, saving, cambiarRegistro }) {
  const [notaAlumno, setNotaAlumno] = useState(null);
  const alumnoNota = registros.find(item => item.alumno === notaAlumno);
  const grupos = new Map(categorias.map(categoria => [categoria, []]));
  registros.forEach(item => {
    const categoria = item.categoria || 'Sin categoria';
    if (!grupos.has(categoria)) grupos.set(categoria, []);
    grupos.get(categoria).push(item);
  });
  const colores = { presente: '#16834b', ausente: '#ce4255', justificado: '#ad5b09', '': '#737784' };
  const siguiente = { presente: 'ausente', ausente: 'justificado', justificado: '', '': 'presente' };
  return <>
    {[...grupos].filter(([, alumnos]) => alumnos.length).map(([categoria, alumnos]) => <Box component="section" key={categoria} aria-label={categoria} sx={{ mb: 2.5 }}>
      <Typography component="h3" sx={{ fontSize: 12, fontWeight: 800, color: '#777b87', mb: 1.5, textTransform: 'uppercase', overflowWrap: 'anywhere' }}>{categoria}</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '14px 8px' }}>
        {alumnos.map(item => {
          const nombre = nombreMovil(item.nombre);
          const iniciales = nombre.split(/\s+/).filter(Boolean).map(value => value[0]).slice(0, 2).join('').toUpperCase();
          const color = colores[item.estado] || colores[''];
          return <Box key={item.alumno} sx={{ minWidth: 0, textAlign: 'center' }}>
            <Tooltip title={`${item.nombre}: ${ESTADOS[item.estado] || 'Sin marcar'}`}>
              <ButtonBase aria-label={`${item.nombre}: ${ESTADOS[item.estado] || 'Sin marcar'}`} disabled={!editable || saving} onClick={() => cambiarRegistro(item.alumno, { estado: siguiente[item.estado] ?? 'presente' })} sx={{ width: '100%', maxWidth: 72, aspectRatio: '1', borderRadius: '50%', p: '3px', position: 'relative', border: `2px solid ${item.estado === 'presente' ? 'transparent' : color}`, '&.Mui-focusVisible': { outline: '3px solid #3530a0', outlineOffset: 3 } }}>
                <Avatar src={mediaUrl(item.foto) || undefined} alt="" sx={{ width: '100%', height: '100%', bgcolor: '#ededff', color: '#4643bd', fontSize: 19, fontWeight: 800, opacity: item.estado === 'ausente' ? 0.45 : 1 }}>{iniciales}</Avatar>
                <Box component="span" aria-hidden="true" sx={{ position: 'absolute', right: 0, bottom: 0, width: 21, height: 21, borderRadius: '50%', bgcolor: color, color: '#fff', border: '2px solid white', display: 'grid', placeItems: 'center', fontSize: 11, fontWeight: 800 }}>{item.estado === 'presente' ? <CheckIcon sx={{ fontSize: 13 }} /> : item.estado === 'ausente' ? 'A' : item.estado === 'justificado' ? 'J' : '?'}</Box>
              </ButtonBase>
            </Tooltip>
            <Tooltip title={`Observacion de ${item.nombre}`}>
              <ButtonBase aria-label={`Observacion de ${item.nombre}`} onClick={() => setNotaAlumno(item.alumno)} sx={{ width: '100%', minHeight: 40, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', gap: 0.25, pt: 0.5, color: '#383b4b', '&.Mui-focusVisible': { outline: '2px solid #3530a0' } }}>
                <Typography component="span" sx={{ minWidth: 0, fontSize: 11, lineHeight: 1.3, overflowWrap: 'anywhere' }}>{nombre}</Typography><EditOutlinedIcon sx={{ fontSize: 11, flexShrink: 0, mt: 0.2, color: item.observacion ? '#ad5b09' : '#9699a4' }} />
              </ButtonBase>
            </Tooltip>
          </Box>;
        })}
      </Box>
    </Box>)}
    <Dialog open={Boolean(alumnoNota)} onClose={() => setNotaAlumno(null)} fullWidth maxWidth="xs" aria-labelledby="asistencia-nota-titulo" PaperProps={{ sx: { borderRadius: 2, m: 2, width: 'calc(100% - 32px)', maxHeight: 'calc(100dvh - 32px)' } }}>
      <DialogTitle component="div" id="asistencia-nota-cabecera" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 2.5, borderBottom: '1px solid #e5e7eb' }}>
        <Avatar src={mediaUrl(alumnoNota?.foto) || undefined} alt="" sx={{ width: 44, height: 44, flexShrink: 0, bgcolor: '#f3f4f6', color: '#4b5563', fontSize: 16, fontWeight: 800 }}>{alumnoNota ? nombreMovil(alumnoNota.nombre).split(/\s+/).filter(Boolean).map(value => value[0]).slice(0, 2).join('').toUpperCase() : ''}</Avatar>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="h2" id="asistencia-nota-titulo" sx={{ fontSize: 18, fontWeight: 700, color: '#374151', lineHeight: 1.35, overflowWrap: 'anywhere' }}>{alumnoNota?.nombre}</Typography>
          <Typography sx={{ mt: 0.25, fontSize: 12, color: '#6b7280', overflowWrap: 'anywhere' }}>{alumnoNota?.categoria}</Typography>
        </Box>
        <Tooltip title="Cerrar observacion"><IconButton aria-label="Cerrar observacion" onClick={() => setNotaAlumno(null)} sx={{ width: 36, height: 36, flexShrink: 0, color: '#6b7280', '&:hover': { bgcolor: '#f3f4f6' } }}><CloseIcon sx={{ fontSize: 20 }} /></IconButton></Tooltip>
      </DialogTitle>
      <DialogContent sx={{ p: 2.5 }}>
        <TextField fullWidth multiline minRows={4} maxRows={7} label="Observacion" value={alumnoNota?.observacion || ''} disabled={!editable || saving} onChange={event => cambiarRegistro(alumnoNota.alumno, { observacion: event.target.value })} inputProps={{ maxLength: 300 }} helperText={`${(alumnoNota?.observacion || '').length}/300`} FormHelperTextProps={{ sx: { textAlign: 'right', mx: 0, mt: 1, color: '#6b7280', fontSize: 12 } }} sx={{ mt: 1, '& .MuiOutlinedInput-root': { borderRadius: 1.5, bgcolor: '#fafafa', fontSize: 14, lineHeight: 1.6, '& fieldset': { borderColor: '#d1d5db' }, '&:hover fieldset': { borderColor: '#9ca3af' }, '&.Mui-focused fieldset': { borderColor: '#6b7280' } }, '& .MuiInputLabel-root.Mui-focused': { color: '#4b5563' } }} />
      </DialogContent>
      <DialogActions sx={{ px: 2.5, py: 2, bgcolor: '#f9fafb', borderTop: '1px solid #e5e7eb' }}>
        <Button fullWidth variant="contained" disableElevation startIcon={<CheckIcon />} onClick={() => setNotaAlumno(null)} sx={{ minHeight: 44, borderRadius: 1.5, fontSize: 14, fontWeight: 700, textTransform: 'none', bgcolor: '#374151', color: '#fff', '&:hover': { bgcolor: '#1f2937' }, '&.Mui-focusVisible': { outline: '2px solid #6b7280', outlineOffset: 2 } }}>Listo</Button>
      </DialogActions>
    </Dialog>
  </>;
}

function AsistenciasSede({ sede, trainerMode = false, grupoInicial = null }) {
  const esMovil = useMediaQuery(useTheme().breakpoints.down('sm'));
  const canManage = trainerMode || hasPermission('asistencias.manage');
  const canConfigureGroups = !trainerMode && hasPermission('asistencias.manage');
  const [tab, setTab] = useState('sesiones');
  const [fecha, setFecha] = useState(fechaHoy);
  const [hoy, setHoy] = useState(fechaHoy);
  const [grupos, setGrupos] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [entrenadores, setEntrenadores] = useState([]);
  const [sesiones, setSesiones] = useState([]);
  const [historial, setHistorial] = useState({ grupos: [] });
  const [mes, setMes] = useState(() => fechaHoy().slice(0, 7));
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [grupoEditar, setGrupoEditar] = useState(null);
  const [lista, setLista] = useState(null);
  const [dialogError, setDialogError] = useState('');
  const [saving, setSaving] = useState(false);
  const [abriendo, setAbriendo] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirmarSalida, setConfirmarSalida] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [atletas, setAtletas] = useState([]);
  const [cargandoAtletas, setCargandoAtletas] = useState(false);
  const [errorAtletas, setErrorAtletas] = useState('');
  const [revisionAtletas, setRevisionAtletas] = useState(0);
  const grupoAbierto = Boolean(grupoEditar);
  const sedeId = sede._id;

  useEffect(() => {
    if (!grupoInicial || !canManage) return undefined;
    const controller = new AbortController();
    setAbriendo(true);
    setError('');
    api(sedeId, `lista/${encodeURIComponent(grupoInicial)}?fecha=${fechaHoy()}`, { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        if (!data.registros.length) {
          setError('No hay alumnos activos en las categorías de este grupo.');
          return;
        }
        setLista(data);
      })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setAbriendo(false); });
    return () => controller.abort();
  }, [grupoInicial, canManage, sedeId]);

  useEffect(() => {
    if (!grupoAbierto || !canConfigureGroups) return undefined;
    const controller = new AbortController();
    setAtletas([]); setCargandoAtletas(true); setErrorAtletas('');
    api(sedeId, 'atletas', { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setAtletas(data.atletas || []);
    }).catch(err => { if (!controller.signal.aborted) setErrorAtletas(err.message); }).finally(() => { if (!controller.signal.aborted) setCargandoAtletas(false); });
    return () => controller.abort();
  }, [grupoAbierto, canConfigureGroups, sedeId, revisionAtletas]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const cargar = async () => {
      try {
        if (tab === 'grupos') {
          const data = await api(sedeId, 'grupos', { signal: controller.signal });
          if (!controller.signal.aborted) { setGrupos(data.grupos); setCategorias(data.categorias); setEntrenadores(data.entrenadores || []); }
        } else if (tab === 'historial') {
          const data = await api(sedeId, `historial?mes=${mes}`, { signal: controller.signal });
          if (!controller.signal.aborted) setHistorial(data);
        } else {
          const data = await api(sedeId, `sesiones?fecha=${fecha}`, { signal: controller.signal });
          if (!controller.signal.aborted) { setSesiones(data.sesiones); setHoy(data.hoy); }
        }
      } catch (err) { if (!controller.signal.aborted) setError(err.message); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    };
    cargar();
    return () => controller.abort();
  }, [sedeId, tab, fecha, mes, revision]);

  const moverDia = delta => {
    const date = new Date(`${fecha}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + delta);
    setFecha(date.toISOString().slice(0, 10));
  };
  const abrirLista = async sesion => {
    setAbriendo(true); setError(''); setDialogError(''); setDirty(false); setBusqueda(''); setMensaje('');
    try {
      const data = await api(sedeId, `lista/${sesion.grupo}?fecha=${sesion.fecha}`);
      setLista(data);
    }
    catch (err) { setError(err.message); }
    finally { setAbriendo(false); }
  };
  const descartarCambios = () => {
    setConfirmarSalida(false);
    setLista(null); setGrupoEditar(null); setDialogError(''); setDirty(false);
  };
  const cerrarDialogo = () => {
    if (saving) return;
    if (dirty) { setConfirmarSalida(true); return; }
    descartarCambios();
  };
  const editarGrupo = grupo => { setGrupoEditar({ ...grupo, ...camposEntrenadores(seleccionEntrenadores(grupo, entrenadores)), alumnos_adicionales: grupo.alumnos_adicionales || [], alumnos_excluidos: grupo.alumnos_excluidos || [] }); setDialogError(''); setDirty(false); setMensaje(''); };
  const cambiarGrupo = fields => { setGrupoEditar(previous => ({ ...previous, ...fields })); setDirty(true); };
  const cambiarRegistro = (alumno, fields) => {
    setLista(previous => ({ ...previous, registros: previous.registros.map(item => item.alumno === alumno ? { ...item, ...fields } : item) }));
    setDirty(true);
  };
  const marcarTodos = estado => {
    setLista(previous => ({ ...previous, registros: previous.registros.map(item => ({ ...item, estado })) }));
    setDirty(true);
  };
  const guardarGrupo = async event => {
    event.preventDefault(); setSaving(true); setDialogError('');
    try {
      const guardado = await api(sedeId, `grupos${grupoEditar._id ? `/${grupoEditar._id}` : ''}`, { method: grupoEditar._id ? 'PUT' : 'POST', body: JSON.stringify({ ...grupoEditar, entrenador: grupoEditar.entrenadores[0] || '' }) });
      if (!Array.isArray(guardado.entrenadores) || guardado.entrenadores.length !== grupoEditar.entrenadores.length) {
        if (guardado._id) setGrupoEditar(previous => ({ ...previous, _id: guardado._id }));
        throw new Error('El servidor no confirmo todos los entrenadores. Reinicia el backend actualizado y vuelve a guardar. Tu seleccion se conserva.');
      }
      if (['entrenadores_ids', 'entrenadores_externos'].some(key => !Array.isArray(guardado[key]) || guardado[key].length !== grupoEditar[key].length || grupoEditar[key].some(value => !guardado[key].includes(value)))) {
        if (guardado._id) setGrupoEditar(previous => ({ ...previous, _id: guardado._id }));
        throw new Error('El servidor no confirmo las asignaciones de entrenadores. Reinicia el backend actualizado y vuelve a guardar. Tu seleccion se conserva.');
      }
      if (['alumnos_adicionales', 'alumnos_excluidos'].some(key => !Array.isArray(guardado[key]) || guardado[key].length !== grupoEditar[key].length || grupoEditar[key].some(id => !guardado[key].includes(id)))) {
        if (guardado._id) setGrupoEditar(previous => ({ ...previous, _id: guardado._id }));
        throw new Error('El servidor no confirmo los ajustes de atletas. Reinicia el backend actualizado y vuelve a guardar. Tu seleccion se conserva.');
      }
      setGrupoEditar(null); setDirty(false); setRevision(value => value + 1); setMensaje({ titulo: 'Grupo guardado.', detalle: grupoEditar.nombre });
    } catch (err) { setDialogError(err.message); }
    finally { setSaving(false); }
  };
  const guardarLista = async () => {
    setSaving(true); setDialogError('');
    try {
      await api(sedeId, `lista/${lista.grupo}`, { method: 'PUT', body: JSON.stringify({ fecha: lista.fecha, version: lista.__v ?? null, registros: lista.registros.map(({ alumno, estado, observacion }) => ({ alumno, estado, observacion })) }) });
      const marcados = lista.registros.filter(item => item.estado).length;
      setLista(null); setDirty(false); setRevision(value => value + 1); setMensaje({ titulo: 'Asistencia guardada.', detalle: `${lista.nombre} - ${marcados} de ${lista.registros.length} marcados` });
    } catch (err) { setDialogError(err.message); }
    finally { setSaving(false); }
  };
  const editable = canManage && lista?.fecha <= hoy;
  const pendientes = lista?.registros.filter(item => !item.estado).length || 0;
  const registrosVisibles = lista?.registros.filter(item => `${item.nombre} ${item.categoria}`.toLocaleLowerCase().includes(busqueda.toLocaleLowerCase())) || [];
  const totalConvocados = sesiones.reduce((total, sesion) => total + sesion.total, 0);
  const pendientesPorSesion = sesiones.map(sesion => sesion.tomada ? (sesion.sin_marcar ?? sesion.registros?.filter(item => !item.estado).length) : sesion.total);
  const totalPendientes = pendientesPorSesion.every(Number.isFinite) ? pendientesPorSesion.reduce((total, cantidad) => total + cantidad, 0) : null;

  return (
    <Box sx={{ maxWidth: 1200, mx: 'auto', color: '#171a2b', '& button': { letterSpacing: 0 }, '& .MuiButton-root': { textTransform: 'none' } }}>
      <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" alignItems={{ xs: 'flex-start', md: 'center' }} gap={2.5} mb={3}>
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ color: '#9a3412', fontSize: 12, fontWeight: 700, mb: 0.75, overflowWrap: 'anywhere' }}>{tab === 'sesiones' ? fechaTexto(fecha) : sede.nombre}</Typography>
          <Typography component="h1" sx={{ color: '#0B0F2A', fontSize: { xs: 28, sm: 32 }, fontWeight: 800, lineHeight: 1.2 }}>Asistencias</Typography>
          <Typography sx={{ color: '#64748b', fontSize: 13, mt: 1, lineHeight: 1.6 }}>Gestiona las sesiones y el registro diario de tus deportistas.</Typography>
        </Box>
        <Stack direction="row" gap={1} flexWrap="wrap">
          {canConfigureGroups && <Button variant="outlined" startIcon={<SettingsOutlinedIcon />} onClick={() => setTab('grupos')} sx={ESTILO_BOTON_CABECERA}>Configurar grupos</Button>}
          <Button variant="outlined" startIcon={tab === 'historial' ? <EventAvailableIcon /> : <HistoryRoundedIcon />} onClick={() => setTab(tab === 'historial' ? 'sesiones' : 'historial')} sx={ESTILO_BOTON_CABECERA}>{tab === 'historial' ? 'Sesiones' : 'Historial'}</Button>
        </Stack>
      </Stack>
      <Tabs value={tab} onChange={(_, value) => { setTab(value); setMensaje(''); }} variant="scrollable" allowScrollButtonsMobile sx={{ minHeight: 46, borderBottom: '1px solid #e2e8f0', mb: 3, '& .MuiTabs-indicator': { bgcolor: '#FF7A18', height: 3, borderRadius: '3px 3px 0 0' }, '& .MuiTabs-scrollButtons': { color: '#9a3412', width: 28 } }}>
        <Tab value="sesiones" label="Sesiones" sx={ESTILO_PESTANA} /><Tab value="grupos" label="Grupos de entrenamiento" sx={ESTILO_PESTANA} /><Tab value="historial" label="Historial" sx={ESTILO_PESTANA} />
      </Tabs>
      <Snackbar open={Boolean(mensaje)} autoHideDuration={5000} anchorOrigin={{ vertical: 'top', horizontal: esMovil ? 'center' : 'right' }} onClose={(_, reason) => { if (reason !== 'clickaway') setMensaje(''); }} sx={{ top: { xs: 'calc(env(safe-area-inset-top, 0px) + 16px)', sm: 24 }, left: { xs: 16, sm: 'auto' }, right: { xs: 16, sm: 24 }, width: { xs: 'auto', sm: 360 }, maxWidth: 'calc(100% - 32px)' }}>
        <Alert severity="success" role="status" aria-live="polite" icon={<CheckIcon sx={{ fontSize: 20 }} />} action={<Tooltip title="Cerrar notificacion"><IconButton size="small" aria-label="Cerrar notificacion" onClick={() => setMensaje('')} sx={{ color: '#66756d', width: 32, height: 32 }}><CloseIcon sx={{ fontSize: 18 }} /></IconButton></Tooltip>} sx={{ width: '100%', boxSizing: 'border-box', alignItems: 'center', bgcolor: '#fff', color: '#173e2b', border: '1px solid #d5e8dc', borderLeft: '4px solid #25834c', borderRadius: 2, boxShadow: '0 8px 28px rgba(22, 55, 37, 0.14)', py: 1, pl: 1.5, pr: 1, '& .MuiAlert-icon': { bgcolor: '#ddf7e9', color: '#187349', borderRadius: '50%', width: 34, height: 34, flexShrink: 0, p: 0, alignItems: 'center', justifyContent: 'center', opacity: 1 }, '& .MuiAlert-message': { flex: '1 1 auto', minWidth: 0, py: 0.5 }, '& .MuiAlert-action': { alignSelf: 'center', flexShrink: 0, p: 0, ml: 1, mr: 0 } }}>
          <Typography sx={{ fontSize: 14, fontWeight: 800, lineHeight: 1.5 }}>{mensaje.titulo}</Typography>
          <Typography sx={{ fontSize: 12, color: '#65736b', lineHeight: 1.5, overflowWrap: 'anywhere' }}>{mensaje.detalle}</Typography>
        </Alert>
      </Snackbar>
      {error && <Alert severity="error" sx={{ mb: 2 }} action={<Button color="inherit" onClick={() => setRevision(value => value + 1)}>Reintentar</Button>}>{error}</Alert>}
      {tab === 'sesiones' && <Stack direction={{ xs: 'column', sm: 'row' }} gap={1.5} alignItems={{ xs: 'stretch', sm: 'center' }} justifyContent="space-between" sx={{ border: '1px solid #e2e8f0', borderRadius: 3, px: { xs: 1.5, sm: 2 }, py: 1.5, mb: 3, bgcolor: '#fff', boxShadow: '0 2px 4px rgba(15,23,42,.05)' }}>
        <Stack direction="row" gap={0.75} alignItems="center" sx={{ minWidth: 0 }}>
          <Tooltip title="Dia anterior"><IconButton onClick={() => moverDia(-1)} aria-label="Dia anterior" sx={ESTILO_FLECHA_FECHA}><ChevronLeftIcon /></IconButton></Tooltip>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0, flex: { xs: 1, sm: 'none' }, bgcolor: '#fff', border: '1px solid #e2e8f0', borderRadius: 2.5, px: 1.5, py: 1 }}>
            <Box sx={{ display: { xs: 'none', sm: 'grid' }, placeItems: 'center', width: 36, height: 36, flexShrink: 0, bgcolor: '#fff', borderRadius: 1.5, color: '#c2410c', boxShadow: '0 1px 3px rgba(15,23,42,.06)' }}><TodayOutlinedIcon sx={{ fontSize: 19 }} /></Box>
            <TextField type="date" variant="standard" label="Fecha" size="small" value={fecha} onChange={event => { if (event.target.value) setFecha(event.target.value); }} InputLabelProps={{ shrink: true }} InputProps={{ disableUnderline: true }} sx={{ width: { sm: 165 }, flex: { xs: 1, sm: 'none' }, minWidth: 0, '& .MuiInputLabel-root': { color: '#9a3412', fontSize: 12, fontWeight: 700, letterSpacing: 0.7, textTransform: 'uppercase' }, '& .MuiInputLabel-root.Mui-focused': { color: '#9a3412' }, '& .MuiInputBase-root': { color: '#0B0F2A', fontSize: 14, fontWeight: 700 }, '& input': { minWidth: 0, py: 0.25 }, '&:focus-within': { outline: '2px solid #0B0F2A', outlineOffset: 4, borderRadius: 0.5 } }} />
          </Box>
          <Tooltip title="Dia siguiente"><IconButton onClick={() => moverDia(1)} aria-label="Dia siguiente" sx={ESTILO_FLECHA_FECHA}><ChevronRightIcon /></IconButton></Tooltip>
        </Stack>
        <Button variant="outlined" startIcon={<TodayOutlinedIcon />} onClick={() => setFecha(fechaHoy())} sx={{ ...ESTILO_BOTON_CABECERA, color: '#9a3412', boxShadow: 'none', alignSelf: { xs: 'flex-end', sm: 'center' } }}>Hoy</Button>
      </Stack>}
      {tab === 'grupos' && <Stack direction="row" justifyContent="space-between" alignItems="center" gap={2} mb={2.5}>
        <Box sx={{ minWidth: 0 }}>
          <Typography component="h2" sx={{ fontSize: 16, fontWeight: 800, color: '#202c50' }}>{grupos.some(grupo => !grupo.activo) ? 'Grupos de entrenamiento' : 'Grupos activos'}</Typography>
          <Typography sx={{ fontSize: 13, color: '#64748b', mt: 0.5 }}>Organiza horarios, categorías y responsables.</Typography>
        </Box>
        {canConfigureGroups && <Button variant="contained" startIcon={<AddIcon />} onClick={() => editarGrupo(nuevoGrupo())} sx={{ ...primary, minHeight: 44, px: 2, borderRadius: 2.5, fontSize: 12, fontWeight: 700, flexShrink: 0, boxShadow: '0 4px 12px rgba(32,29,88,.16)' }}>Nuevo grupo</Button>}
      </Stack>}
      {loading ? <Box role="status" sx={{ py: 6, textAlign: 'center' }}><CircularProgress size={28} /><Typography>Cargando...</Typography></Box> : !error && <>
        {tab === 'historial' ? <HistorialAsistencias reporte={historial} mes={mes} onMes={setMes} onAbrirLista={abrirLista} abriendo={abriendo} /> : tab === 'grupos' ? <>
          {!grupos.length && <Alert severity="info" sx={{ mb: 2 }}>No hay grupos de entrenamiento en esta sede.</Alert>}
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>
            {grupos.map(grupo => <Box component="article" aria-label={`Grupo ${grupo.nombre}`} key={grupo._id} sx={{ border: '1px solid #e2e8f0', borderTop: `5px solid ${grupo.activo ? '#FF7A18' : '#94a3b8'}`, borderRadius: 3, p: { xs: 2, sm: 2.5 }, minWidth: 0, bgcolor: '#fff', display: 'flex', flexDirection: 'column', gap: 2, boxShadow: '0 2px 4px rgba(15,23,42,.05)' }}>
              <Stack direction="row" alignItems="flex-start" gap={1.5}>
                <Avatar variant="rounded" sx={{ width: 42, height: 42, bgcolor: '#eff0ff', color: '#5145cd', fontSize: 13, fontWeight: 800, borderRadius: 2 }}>{grupo.categorias[0]?.split('/')[0].trim() || <GroupsOutlinedIcon />}</Avatar>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography component="h3" sx={{ fontWeight: 800, fontSize: 16, overflowWrap: 'anywhere' }}>{grupo.nombre}</Typography>
                  <Stack direction="row" alignItems="center" gap={0.75} mt={0.5} sx={{ color: grupo.activo ? '#187349' : '#64748b' }}><Box component="span" aria-hidden="true" sx={{ width: 5, height: 5, borderRadius: '50%', bgcolor: 'currentColor', flexShrink: 0 }} /><Typography sx={{ fontSize: 11, fontWeight: 700 }}>{grupo.activo ? 'Grupo activo' : 'Grupo inactivo'}</Typography></Stack>
                </Box>
                {canConfigureGroups && <Tooltip title="Editar grupo"><IconButton aria-label={`Editar ${grupo.nombre}`} onClick={() => editarGrupo(grupo)} sx={{ width: 36, height: 36, border: '1px solid #e2e8f0', borderRadius: 1.5, color: '#64748b', '&:hover': { bgcolor: '#f8fafc' } }}><EditOutlinedIcon sx={{ fontSize: 17 }} /></IconButton></Tooltip>}
              </Stack>
              <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 1.25, m: 0 }}>
                <Box sx={{ minWidth: 0, bgcolor: '#f8fafc', p: 1.5, borderRadius: 2 }}><Typography component="dt" sx={{ fontSize: 10, fontWeight: 800, letterSpacing: 0.5, textTransform: 'uppercase', color: '#64748b' }}>Entrenamiento</Typography><Typography component="dd" aria-label={grupo.dias.map(dia => DIAS[dia]).join(', ')} sx={{ m: 0, mt: 0.5, fontSize: 12, fontWeight: 700, overflowWrap: 'anywhere' }}>{grupo.dias.map(dia => DIAS[dia].slice(0, 3)).join(' · ')}</Typography></Box>
                <Box sx={{ minWidth: 0, bgcolor: '#f8fafc', p: 1.5, borderRadius: 2 }}><Typography component="dt" sx={{ fontSize: 10, fontWeight: 800, letterSpacing: 0.5, textTransform: 'uppercase', color: '#64748b' }}>Horario</Typography><Typography component="dd" sx={{ m: 0, mt: 0.5, fontSize: 12, fontWeight: 700 }}>{horaTexto(grupo.hora_inicio)} - {horaTexto(grupo.hora_fin)}</Typography></Box>
              </Box>
              <Categorias categorias={grupo.categorias} />
              <Stack gap={1.25} sx={{ borderTop: '1px solid #edf0f5', pt: 1.5, mt: 'auto', color: '#64748b' }}>
                <Stack direction="row" justifyContent="space-between" gap={1.5} flexWrap="wrap">
                  <Stack direction="row" alignItems="center" gap={0.75}><GroupsOutlinedIcon sx={{ fontSize: 16 }} /><Typography sx={{ fontSize: 12 }}>{Number.isFinite(grupo.total) ? `${grupo.total} ${grupo.total === 1 ? 'integrante' : 'integrantes'}` : 'Integrantes no disponibles'}</Typography></Stack>
                  {grupo.cancha && <Stack direction="row" alignItems="center" gap={0.75} sx={{ minWidth: 0 }}><LocationOnOutlinedIcon sx={{ fontSize: 16, flexShrink: 0 }} /><Typography sx={{ fontSize: 12, overflowWrap: 'anywhere' }}>{grupo.cancha}</Typography></Stack>}
                </Stack>
                {entrenadoresDelGrupo(grupo).length > 0 && <Stack direction="row" alignItems="center" gap={0.75} sx={{ minWidth: 0 }}><PersonOutlineIcon sx={{ fontSize: 16, flexShrink: 0 }} /><Typography sx={{ fontSize: 12, overflowWrap: 'anywhere' }}>{entrenadoresDelGrupo(grupo).join(', ')}</Typography></Stack>}
              </Stack>
            </Box>)}
            {canConfigureGroups && <ButtonBase onClick={() => editarGrupo(nuevoGrupo())} sx={{ minHeight: 268, p: 3, border: '1px dashed #cbd5e1', borderRadius: 3, bgcolor: '#fbfcfe', display: 'flex', flexDirection: 'column', gap: 1, color: '#64748b', textAlign: 'center', '&:hover': { bgcolor: '#f8fafc', borderColor: '#FF7A18' }, '&.Mui-focusVisible': { outline: '2px solid #201d58', outlineOffset: 2 } }}>
              <Box component="span" sx={{ display: 'grid', placeItems: 'center', width: 44, height: 44, mb: 1, bgcolor: '#fff', border: '1px solid #edf0f5', borderRadius: 2 }}><AddIcon sx={{ fontSize: 20 }} /></Box>
              <Typography component="span" sx={{ fontSize: 14, fontWeight: 800, color: '#202c50' }}>Crear otro grupo</Typography>
              <Typography component="span" sx={{ fontSize: 13 }}>Define días, horarios y categorías.</Typography>
            </ButtonBase>}
          </Box>
        </> : <>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 2fr) minmax(260px, 1fr)' }, alignItems: 'start', gap: 2.5 }}>
          <Stack gap={2.5} sx={{ minWidth: 0 }}>
            {!sesiones.length && <Alert severity="info">No hay sesiones programadas para esta fecha.</Alert>}
            {sesiones.map(sesion => {
              const estado = estadoSesion(sesion, hoy);
              const [hora, periodo] = horaTexto(sesion.hora_inicio).split(' ');
              const motivoBloqueo = abriendo ? 'Se esta abriendo una lista. Espera un momento.'
                : !sesion.tomada && !canManage ? 'No tienes permiso para registrar asistencias.'
                : !sesion.tomada && sesion.fecha > hoy ? 'No puedes pasar lista en una fecha futura.'
                : !sesion.tomada && !sesion.total ? 'No hay alumnos activos en las categorias de este grupo.' : '';
              return <Box component="article" aria-label={`Sesion de ${sesion.nombre}`} key={`${sesion.grupo}-${sesion.fecha}`} sx={{ border: '1px solid #e2e8f0', borderTop: `4px solid ${sesion.tomada ? estado.color : '#0B0F2A'}`, borderRadius: 3, p: { xs: 2, sm: 3 }, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2.25, boxShadow: '0 2px 4px rgba(15,23,42,.04)' }}>
                <Stack direction="row" alignItems="flex-start" gap={1.75}>
                  <Box component="time" dateTime={sesion.hora_inicio} aria-label={`Hora de inicio: ${horaTexto(sesion.hora_inicio)}`} sx={{ minWidth: 64, flexShrink: 0, py: 1, px: 0.75, borderRadius: 2.5, bgcolor: '#0B0F2A', color: '#fff', textAlign: 'center' }}>
                    <Typography component="span" sx={{ display: 'block', fontSize: 21, fontWeight: 800, lineHeight: 1.3 }}>{hora}</Typography>
                    <Typography component="span" sx={{ display: 'block', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, mt: 0.4, color: '#e2e8f0' }}>{periodo}</Typography>
                  </Box>
                  <Box sx={{ minWidth: 0, flex: 1, pt: 0.25 }}>
                    <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
                      <Typography component="h2" sx={{ fontSize: 17, fontWeight: 800, overflowWrap: 'anywhere', minWidth: 0 }}>{sesion.nombre}</Typography>
                      <Chip label={estado.texto} size="small" sx={{ fontSize: 10, fontWeight: 700, height: 23, bgcolor: estado.fondo, color: estado.color }} />
                    </Stack>
                    <Typography sx={{ fontSize: 12, color: '#64748b', mt: 0.75 }}>Sesion de entrenamiento</Typography>
                  </Box>
                </Stack>
                <Categorias categorias={sesion.categorias} />
                <Stack gap={2} sx={{ borderTop: '1px solid #edf0f5', pt: 1.75, mt: 'auto' }}>
                  <Stack direction="row" gap={2} flexWrap="wrap" sx={{ color: '#64748b' }}>
                    <Stack direction="row" alignItems="center" gap={0.75}><GroupsOutlinedIcon sx={{ fontSize: 16 }} /><Typography sx={{ fontSize: 12 }}>{sesion.total} alumnos</Typography></Stack>
                    {sesion.cancha && <Stack direction="row" alignItems="center" gap={0.75} sx={{ minWidth: 0 }}><LocationOnOutlinedIcon sx={{ fontSize: 16, flexShrink: 0 }} /><Typography sx={{ fontSize: 12, overflowWrap: 'anywhere', minWidth: 0 }}>{sesion.cancha}</Typography></Stack>}
                    {entrenadoresDelGrupo(sesion).length > 0 && <Stack direction="row" alignItems="center" gap={0.75} sx={{ minWidth: 0 }}><PersonOutlineIcon sx={{ fontSize: 16, flexShrink: 0 }} /><Typography sx={{ fontSize: 12, overflowWrap: 'anywhere', minWidth: 0 }}>{entrenadoresDelGrupo(sesion).join(', ')}</Typography></Stack>}
                  </Stack>
                  {sesion.tomada && <Typography sx={{ fontSize: 12, color: '#6b7280' }}>{sesion.presentes}/{sesion.total} presentes</Typography>}
                  <Tooltip title={motivoBloqueo} describeChild arrow enterTouchDelay={0} leaveTouchDelay={3000}>
                    <Box component="span" tabIndex={motivoBloqueo ? 0 : undefined} aria-label={motivoBloqueo ? `Motivo del bloqueo: ${motivoBloqueo}` : undefined} sx={{ display: 'block', width: '100%', borderRadius: 1.5, '&:focus-visible': { outline: '2px solid #6b7280', outlineOffset: 2 } }}>
                      <Button variant="contained" disableElevation fullWidth startIcon={<EventAvailableIcon />} disabled={Boolean(motivoBloqueo)} onClick={() => abrirLista(sesion)} sx={{ minHeight: 44, px: 2, py: 1, borderRadius: 1.5, fontSize: 14, fontWeight: 700, textTransform: 'none', bgcolor: sesion.tomada ? '#eef0fa' : '#0B0F2A', color: sesion.tomada ? '#0B0F2A' : '#fff', '&:hover': { bgcolor: sesion.tomada ? '#e1e6f4' : '#131A47' }, '&.Mui-focusVisible': { outline: '2px solid #1E3A8A', outlineOffset: 2 }, '&.Mui-disabled': { bgcolor: '#e5e7eb', color: '#6b7280' } }}>{sesion.tomada ? (canManage ? 'Ver / editar' : 'Ver lista') : 'Pasar lista'}</Button>
                    </Box>
                  </Tooltip>
                </Stack>
              </Box>;
            })}
          </Stack>
          <Box component="aside" aria-labelledby="asistencia-resumen-titulo" sx={{ minWidth: 0, border: '1px solid #e2e8f0', borderRadius: 3, p: { xs: 2, sm: 3 }, bgcolor: '#f8fafc' }}>
            <Typography component="h2" id="asistencia-resumen-titulo" sx={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.2, textTransform: 'uppercase', color: '#64748b', mb: 1 }}>Resumen del día</Typography>
            <Typography sx={{ fontSize: 28, fontWeight: 800, lineHeight: 1.3, mb: 2.5 }}>{sesiones.length} {sesiones.length === 1 ? 'sesión' : 'sesiones'}</Typography>
            <Box component="dl" sx={{ m: 0, display: 'grid', gap: 1.25 }}>
              <Stack component="div" direction="row" justifyContent="space-between" alignItems="center" gap={1} sx={{ px: 1.75, py: 1.5, border: '1px solid #e2e8f0', borderRadius: 2, bgcolor: '#fff' }}><Typography component="dt" sx={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>Convocatorias</Typography><Typography component="dd" sx={{ m: 0, fontSize: 18, fontWeight: 800, color: '#374151' }}>{totalConvocados}</Typography></Stack>
              <Stack component="div" direction="row" justifyContent="space-between" alignItems="center" gap={1} sx={{ px: 1.75, py: 1.5, border: '1px solid #e2e8f0', borderRadius: 2, bgcolor: '#fff' }}><Typography component="dt" sx={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>Por registrar</Typography><Typography component="dd" sx={{ m: 0, fontSize: totalPendientes === null ? 12 : 18, fontWeight: 800, color: '#374151' }}>{totalPendientes ?? 'No disponible'}</Typography></Stack>
            </Box>
            <Typography sx={{ fontSize: 12, color: '#64748b', lineHeight: 1.7, mt: 2 }}>Completa las listas para mantener actualizado el seguimiento de tus deportistas.</Typography>
            {sesiones.length > 1 && <Typography sx={{ fontSize: 11, color: '#64748b', lineHeight: 1.6, mt: 1 }}>Un deportista puede estar convocado a más de una sesión.</Typography>}
          </Box>
          </Box>
        </>}
      </>}

      <Dialog open={Boolean(grupoEditar)} onClose={cerrarDialogo} fullWidth maxWidth="sm" aria-labelledby="asistencia-grupo-titulo" PaperProps={{ sx: { borderRadius: 3, m: { xs: 1, sm: 3 }, width: { xs: 'calc(100% - 16px)', sm: 'calc(100% - 48px)' }, maxHeight: 'calc(100dvh - 32px)', overflow: 'hidden' } }}>
        <Box component="form" onSubmit={guardarGrupo} sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1, overflow: 'hidden' }}>
          <DialogTitle component="div" id="asistencia-grupo-cabecera" sx={{ position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'center', gap: 1.5, px: { xs: 2, sm: 3 }, py: 2.25, pr: 8, bgcolor: '#202c50', color: '#fff', flexShrink: 0, '&::after': { content: '""', position: 'absolute', width: 140, height: 140, right: -40, top: -70, border: '24px solid rgba(255,255,255,.035)', borderRadius: '50%', pointerEvents: 'none' } }}>
            <Box sx={{ display: 'grid', placeItems: 'center', width: 36, height: 36, flexShrink: 0, borderRadius: 2, bgcolor: 'rgba(255,255,255,.1)' }}><GroupsOutlinedIcon sx={{ fontSize: 20 }} /></Box>
            <Box sx={{ minWidth: 0 }}><Typography component="h2" id="asistencia-grupo-titulo" sx={{ fontSize: 19, fontWeight: 800 }}>{grupoEditar?._id ? 'Editar grupo' : 'Nuevo grupo'}</Typography><Typography sx={{ fontSize: 11, mt: 0.25, color: '#c4cee4' }}>Configura su rutina de entrenamiento.</Typography></Box>
            <IconButton aria-label="Cerrar grupo" disabled={saving} onClick={cerrarDialogo} sx={{ position: 'absolute', right: 12, top: 12, width: 44, height: 44, color: '#dce4f6', zIndex: 1, '&:hover': { bgcolor: 'rgba(255,255,255,.1)' } }}><CloseIcon sx={{ fontSize: 20 }} /></IconButton>
          </DialogTitle>
          {grupoEditar && <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2, px: { xs: 2, sm: 3 }, py: 2, '&:first-of-type': { pt: 2 }, '& .MuiInputLabel-root': { position: 'static', transform: 'none', maxWidth: 'none', mb: 0.75, fontSize: 11, fontWeight: 700, lineHeight: 1.4, color: '#52627e' }, '& .MuiInputLabel-root.Mui-focused': { color: '#52627e' }, '& .MuiOutlinedInput-root': { minHeight: 44, borderRadius: 2, bgcolor: '#f8fafc', fontSize: 13, '& fieldset': { borderColor: '#e2e8f0' }, '&:hover fieldset': { borderColor: '#94a3b8' }, '&.Mui-focused': { bgcolor: '#fff', boxShadow: '0 0 0 3px rgba(99,102,241,.12)' }, '&.Mui-focused fieldset': { borderColor: '#818cf8', borderWidth: 1 }, '& legend': { display: 'none' } }, '& .MuiAutocomplete-tag': { maxWidth: 'calc(100% - 8px)', height: 'auto', minHeight: 24, fontSize: 11, '& .MuiChip-label': { whiteSpace: 'normal', py: 0.25, overflowWrap: 'anywhere' } } }}>
            {dialogError && <Alert severity="error">{dialogError}</Alert>}
            <TextField autoFocus required size="small" label="Nombre del grupo" placeholder="Ej. Categoría U13" value={grupoEditar.nombre} onChange={event => cambiarGrupo({ nombre: event.target.value })} InputLabelProps={{ shrink: true }} inputProps={{ maxLength: 100 }} />
            <Box>
              <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#52627e', mb: 0.75 }}>Días de entrenamiento</Typography>
              <ToggleButtonGroup value={grupoEditar.dias} onChange={(_, dias) => cambiarGrupo({ dias })} aria-label="Dias de entrenamiento" sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(4, minmax(0, 1fr))', sm: 'repeat(7, minmax(0, 1fr))' }, gap: 0.75 }}>
                {[1, 2, 3, 4, 5, 6, 0].map(dia => <ToggleButton key={dia} value={dia} aria-label={DIAS[dia]} sx={{ '&&': { m: 0, width: '100%', minWidth: 0, height: 44, p: 0.5, border: '1px solid #e2e8f0', borderRadius: 2, color: '#52627e', bgcolor: '#fff', fontSize: 11, fontWeight: 700, letterSpacing: 0, textTransform: 'none', '&:hover': { bgcolor: '#f8fafc', borderColor: '#94a3b8' }, '&.Mui-selected': { bgcolor: '#202c50', color: '#fff', borderColor: '#202c50', '&:hover': { bgcolor: '#2d3c65', borderColor: '#2d3c65' } }, '&.Mui-focusVisible': { outline: '2px solid #202c50', outlineOffset: 2 } } }}>
                  {DIAS[dia].slice(0, 3)}
                </ToggleButton>)}
              </ToggleButtonGroup>
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 1.75 }}>
              <TextField fullWidth required size="small" type="time" label="Hora de inicio" value={grupoEditar.hora_inicio} onChange={event => cambiarGrupo({ hora_inicio: event.target.value })} InputLabelProps={{ shrink: true }} />
              <TextField fullWidth required size="small" type="time" label="Hora de fin" value={grupoEditar.hora_fin} onChange={event => cambiarGrupo({ hora_fin: event.target.value })} InputLabelProps={{ shrink: true }} />
              <Autocomplete multiple size="small" options={categorias} value={grupoEditar.categorias} disableCloseOnSelect onChange={(_, value) => cambiarGrupo({ categorias: value })} sx={{ minWidth: 0 }} renderOption={(props, option, { selected }) => { const { key, ...other } = props; return <li key={key} {...other}><Checkbox checked={selected} size="small" />{option}</li>; }} renderInput={params => <TextField {...params} label="Categorias" placeholder={grupoEditar.categorias.length ? '' : 'Seleccionar categorías'} InputLabelProps={{ ...params.InputLabelProps, shrink: true }} />} />
              <Autocomplete multiple size="small" freeSolo autoSelect openOnFocus selectOnFocus handleHomeEndKeys filterSelectedOptions
                options={entrenadores}
                value={seleccionEntrenadores(grupoEditar, entrenadores)}
                getOptionLabel={nombreEntrenador}
                getOptionKey={option => typeof option === 'string' ? `externo-${option}` : option._id}
                isOptionEqualToValue={(option, value) => typeof option === 'string' || typeof value === 'string' ? option === value : option._id === value._id}
                onChange={(_, value) => cambiarGrupo(camposEntrenadores(value))}
                sx={{ minWidth: 0 }}
                renderOption={(props, option) => {
                  const { key, ...other } = props;
                  const repetido = typeof option !== 'string' && entrenadores.filter(item => nombreEntrenador(item) === option.nombre).length > 1;
                  return <li key={key} {...other}>{nombreEntrenador(option)}{repetido ? ` · ID ${option._id.slice(-6)}` : ''}</li>;
                }}
                renderInput={params => <TextField {...params} label="Entrenadores" placeholder={grupoEditar.entrenadores.length ? '' : 'Seleccionar entrenador'}
                  helperText="Selecciona un entrenador registrado para darle acceso. Los nombres escritos son externos y no otorgan acceso."
                  InputLabelProps={{ ...params.InputLabelProps, shrink: true }} inputProps={{ ...params.inputProps, maxLength: 100, autoComplete: 'off' }} />} />
            </Box>
            {!categorias.length && <Alert severity="info">No hay categorias configuradas para esta academia.</Alert>}
            <TextField size="small" label="Cancha o sede" placeholder="Ej. Cancha principal" value={grupoEditar.cancha} onChange={event => cambiarGrupo({ cancha: event.target.value })} InputLabelProps={{ shrink: true }} inputProps={{ maxLength: 100 }} />
            <IntegrantesGrupo grupo={grupoEditar} atletas={atletas} categorias={categorias} loading={cargandoAtletas} error={errorAtletas} onRetry={() => setRevisionAtletas(value => value + 1)} disabled={saving} onChange={cambiarGrupo} />
            {grupoEditar._id && <FormControlLabel control={<Switch checked={grupoEditar.activo} onChange={(_, activo) => cambiarGrupo({ activo })} />} label="Grupo activo" />}
          </DialogContent>}
          <DialogActions sx={{ flexShrink: 0, px: { xs: 2, sm: 3 }, py: 1.5, gap: 1, bgcolor: '#fff', flexDirection: { xs: 'column-reverse', sm: 'row' }, '& > :not(style) ~ :not(style)': { ml: 0 } }}>
            <Button variant="outlined" disabled={saving} onClick={cerrarDialogo} sx={{ '&&': { m: 0, minHeight: 44, width: { xs: '100%', sm: 'auto' }, px: 2, borderRadius: 2, fontSize: 12, fontWeight: 700, textTransform: 'none', color: '#475569', borderColor: '#e2e8f0', bgcolor: '#fff', '&:hover': { bgcolor: '#f8fafc', borderColor: '#94a3b8' }, '&.Mui-focusVisible': { outline: '2px solid #202c50', outlineOffset: 2 }, '&.Mui-disabled': { color: '#9ca3af', borderColor: '#e5e7eb', bgcolor: '#f9fafb' } } }}>Cancelar</Button>
            <Button type="submit" variant="contained" disableElevation startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <SaveOutlinedIcon sx={{ fontSize: 16 }} />} disabled={saving || !grupoEditar?.dias.length || !grupoEditar?.categorias.length} sx={{ '&&': { m: 0, minHeight: 44, width: { xs: '100%', sm: 'auto' }, px: 2, borderRadius: 2, fontSize: 12, fontWeight: 700, textTransform: 'none', bgcolor: '#e85724', color: '#fff', '&:hover': { bgcolor: '#cc4516' }, '&.Mui-focusVisible': { outline: '2px solid #202c50', outlineOffset: 2 }, '&.Mui-disabled': { bgcolor: '#e5e7eb', color: '#6b7280' } } }}>{saving ? 'Guardando...' : 'Guardar grupo'}</Button>
          </DialogActions>
        </Box>
      </Dialog>

      <Dialog open={Boolean(lista)} onClose={cerrarDialogo} fullScreen={esMovil} fullWidth maxWidth="md" aria-labelledby="asistencia-lista-titulo" PaperProps={{ sx: esMovil ? { m: 0, width: '100%', height: '100dvh', maxHeight: '100dvh', borderRadius: 0 } : { m: 3, width: 'calc(100% - 48px)', maxWidth: 760, maxHeight: 'calc(100dvh - 48px)', borderRadius: 3, overflow: 'hidden', boxShadow: '0 24px 80px rgba(15,23,42,.24)' } }}>
        {esMovil ? <DialogTitle component="div" sx={{ px: 2, pt: 'max(12px, env(safe-area-inset-top))', pb: 1.5, borderBottom: '1px solid #efeff4' }}>
          <Stack direction="row" alignItems="center" gap={0.5} mb={0.5}><Tooltip title="Volver"><IconButton size="small" aria-label="Cerrar lista" disabled={saving} onClick={cerrarDialogo}><ChevronLeftIcon /></IconButton></Tooltip><Typography sx={{ fontSize: 12, color: '#777b87', overflowWrap: 'anywhere' }}>{lista?.nombre}{lista && ` · ${horaTexto(lista.hora_inicio)}`}</Typography></Stack>
          <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}><Typography component="h2" id="asistencia-lista-titulo" sx={{ fontSize: 23, fontWeight: 800 }}>Asistencia</Typography><Typography aria-live="polite" aria-label={`${lista?.registros.filter(item => item.estado === 'presente').length || 0} de ${lista?.registros.length || 0} presentes`} sx={{ color: '#18796d', fontSize: 17, fontWeight: 800 }}>{lista?.registros.filter(item => item.estado === 'presente').length || 0}/{lista?.registros.length || 0} presentes</Typography></Stack>
          {editable && <Typography sx={{ mt: 0.5, fontSize: 12, color: '#64748b' }}>Toca a cada atleta para cambiar su estado.</Typography>}
        </DialogTitle> : <DialogTitle component="div" id="asistencia-lista-cabecera" sx={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 1.5, flexShrink: 0, px: 3, py: 2.5, pr: 8, bgcolor: '#202c50', color: '#fff', overflow: 'hidden', '&::after': { content: '""', position: 'absolute', width: 140, height: 140, right: -40, top: -70, border: '24px solid rgba(255,255,255,.035)', borderRadius: '50%', pointerEvents: 'none' } }}>
          <Box sx={{ display: 'grid', placeItems: 'center', width: 44, height: 44, flexShrink: 0, borderRadius: 2, bgcolor: 'rgba(255,255,255,.1)' }}><GroupsOutlinedIcon aria-hidden="true" /></Box>
          <Box sx={{ minWidth: 0 }}>
            <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
              <Typography component="h2" id="asistencia-lista-titulo" sx={{ fontSize: 20, fontWeight: 800, lineHeight: 1.3, overflowWrap: 'anywhere' }}>{lista?.nombre}</Typography>
              <Chip size="small" label="Entrenamiento" sx={{ height: 22, bgcolor: 'rgba(255,255,255,.1)', color: '#dce4f6', fontSize: 10, fontWeight: 700, textTransform: 'uppercase' }} />
            </Stack>
            <Stack direction="row" alignItems="flex-start" gap={0.75} sx={{ mt: 0.75, color: '#c4cee4' }}><AccessTimeOutlinedIcon aria-hidden="true" sx={{ fontSize: 14, mt: 0.25, flexShrink: 0 }} /><Typography sx={{ fontSize: 12, lineHeight: 1.5 }}>{lista && `${fechaTexto(lista.fecha)} · ${horaTexto(lista.hora_inicio)}`}</Typography></Stack>
          </Box>
          <IconButton aria-label="Cerrar lista" disabled={saving} onClick={cerrarDialogo} sx={{ position: 'absolute', right: 12, top: 14, width: 44, height: 44, color: '#dce4f6', zIndex: 1, '&:hover': { bgcolor: 'rgba(255,255,255,.1)' } }}><CloseIcon sx={{ fontSize: 20 }} /></IconButton>
        </DialogTitle>}
        {!esMovil && <Box component="section" aria-label="Resumen y busqueda de asistencia" sx={{ flexShrink: 0, px: 3, py: 2, bgcolor: '#fff', borderBottom: '1px solid #e8edf5' }}>
          <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} flexWrap="wrap" mb={1.5}>
            <Stack direction="row" gap={0.75} flexWrap="wrap">
              {Object.entries(ESTADOS).map(([estado, label]) => {
                const cantidad = lista?.registros.filter(item => item.estado === estado).length || 0;
                return <Chip key={estado} size="small" label={`${cantidad} ${label.toLowerCase()}${cantidad === 1 ? '' : 's'}`} sx={{ height: 25, border: `1px solid ${COLORES_ESTADOS[estado].indicador}`, bgcolor: COLORES_ESTADOS[estado].fondo, color: COLORES_ESTADOS[estado].texto, fontSize: 11, fontWeight: 700 }} />;
              })}
              <Chip size="small" label={`${pendientes} sin marcar`} sx={{ height: 25, bgcolor: COLORES_ESTADOS[''].indicador, color: COLORES_ESTADOS[''].texto, fontSize: 11, fontWeight: 700 }} />
            </Stack>
            <Typography sx={{ fontSize: 12, color: '#64748b' }}>{lista?.registros.length || 0} convocados</Typography>
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} gap={1} alignItems={{ sm: 'center' }}>
            <TextField size="small" placeholder="Buscar deportista..." value={busqueda} onChange={event => setBusqueda(event.target.value)} inputProps={{ 'aria-label': 'Buscar alumno' }} InputProps={{ startAdornment: <InputAdornment position="start"><SearchOutlinedIcon sx={{ fontSize: 18, color: '#94a3b8' }} /></InputAdornment> }} sx={{ flex: 1, minWidth: 0, '& .MuiOutlinedInput-root': { bgcolor: '#f7f9fc', borderRadius: 2, fontSize: 13, '& fieldset': { borderColor: '#e1e7f0' } } }} />
            {editable && <Stack direction="row" alignItems="center" gap={0.5}>
              <Button disabled={saving} startIcon={<CheckIcon sx={{ fontSize: 17 }} />} onClick={() => marcarTodos('presente')} sx={{ minHeight: 40, px: 1.5, border: '1px solid #b8e4ce', borderRadius: 2, bgcolor: '#effbf5', color: COLORES_ESTADOS.presente.texto, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', textTransform: 'none', '&:hover': { bgcolor: '#ddf7e9' } }}>Todos presentes</Button>
              <Tooltip title="Desmarcar todos"><span><IconButton disabled={saving} aria-label="Desmarcar todos" onClick={() => marcarTodos('')} sx={{ width: 40, height: 40, color: COLORES_ESTADOS[''].texto }}><RestartAltIcon sx={{ fontSize: 20 }} /></IconButton></span></Tooltip>
            </Stack>}
          </Stack>
        </Box>}
        <DialogContent sx={{ minHeight: 0, px: 2, py: 2, bgcolor: esMovil ? '#fff' : '#f7f9fc', scrollbarGutter: 'stable', '&:first-of-type': { pt: 2 } }}>
          {dialogError && <Alert severity="error" sx={{ mb: 2 }}>{dialogError}</Alert>}
          {esMovil ? <ListaMovil registros={lista?.registros || []} categorias={lista?.categorias || []} editable={editable} saving={saving} cambiarRegistro={cambiarRegistro} /> : <>
          {registrosVisibles.map(item => {
            const colores = COLORES_ESTADOS[item.estado] || COLORES_ESTADOS[''];
            return <Box key={item.alumno} role="group" aria-label={`${item.nombre}: ${ESTADOS[item.estado] || 'Sin marcar'}`} sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) 150px' }, alignItems: 'center', gap: 1.25, p: 1.5, mb: 1.25, bgcolor: colores.fondo, border: '1px solid #e0e6f0', borderLeft: `3px solid ${colores.borde}`, borderRadius: 2, boxShadow: '0 1px 2px rgba(15,23,42,.025)' }}>
            <Stack direction="row" alignItems="center" gap={1.5} sx={{ minWidth: 0 }}>
              <Avatar src={mediaUrl(item.foto) || undefined} alt={`Foto de ${item.nombre}`} sx={{ width: 44, height: 44, flexShrink: 0, bgcolor: '#ededff', color: '#4643bd', fontSize: 16, fontWeight: 800 }}>{nombreMovil(item.nombre).split(/\s+/).filter(Boolean).map(value => value[0]).slice(0, 2).join('').toUpperCase()}</Avatar>
              <Box sx={{ minWidth: 0 }}><Typography sx={{ fontWeight: 700, fontSize: 14, overflowWrap: 'anywhere' }}>{item.nombre}</Typography><Typography sx={{ fontSize: 12, color: '#747984' }}>{item.categoria}</Typography></Box>
            </Stack>
            <TextField select size="small" value={item.estado} disabled={!editable || saving} onChange={event => cambiarRegistro(item.alumno, { estado: event.target.value })} SelectProps={{ displayEmpty: true, SelectDisplayProps: { 'aria-label': `Estado de ${item.nombre}` } }} sx={{ '& .MuiOutlinedInput-root': { borderRadius: 1.5, bgcolor: '#fff', color: colores.texto, fontSize: 12, fontWeight: 700, '& fieldset': { borderColor: colores.borde }, '&:hover fieldset': { borderColor: colores.borde }, '&.Mui-focused fieldset': { borderColor: colores.borde }, '&.Mui-disabled fieldset': { borderColor: colores.borde } }, '& .MuiSelect-icon': { color: colores.texto }, '& .MuiSelect-select.Mui-disabled': { WebkitTextFillColor: colores.texto } }}>{[['', 'Sin marcar'], ...Object.entries(ESTADOS)].map(([value, label]) => <MenuItem key={value} value={value}><Box component="span" aria-hidden="true" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: COLORES_ESTADOS[value].borde, mr: 1, flexShrink: 0 }} />{label}</MenuItem>)}</TextField>
            <TextField size="small" placeholder="Añadir una nota opcional" value={item.observacion} disabled={!editable || saving} onChange={event => cambiarRegistro(item.alumno, { observacion: event.target.value })} inputProps={{ maxLength: 300, 'aria-label': `Nota de ${item.nombre}` }} sx={{ gridColumn: '1 / -1', '& .MuiOutlinedInput-root': { borderRadius: 1.5, bgcolor: '#f0f3f8', fontSize: 12, '& fieldset': { borderColor: 'transparent' }, '&:hover fieldset': { borderColor: '#cbd5e1' }, '&.Mui-focused fieldset': { borderColor: '#9298a5' } } }} />
          </Box>;
          })}
          {!registrosVisibles.length && <Typography sx={{ color: '#747984', py: 2 }}>No hay alumnos para mostrar.</Typography>}
          </>}
        </DialogContent>
        <DialogActions sx={{ flexShrink: 0, px: { xs: 2, sm: 3 }, pt: esMovil ? 1.5 : 2, pb: esMovil ? 'max(16px, env(safe-area-inset-bottom))' : 2, flexWrap: 'wrap', gap: 1.25, bgcolor: '#fff', borderTop: '1px solid #e8edf5', '& > :not(style) ~ :not(style)': { ml: 0 } }}>
          {!esMovil && <Typography aria-live="polite" sx={{ mr: 'auto', fontSize: 12, color: '#64748b', width: { xs: '100%', sm: 'auto' } }}>{editable ? saving ? 'Guardando asistencia...' : dirty ? 'Tienes cambios sin guardar.' : 'Sin cambios pendientes.' : 'Vista de solo lectura.'}</Typography>}
          {(!esMovil || !editable) && <Button variant="outlined" startIcon={<CloseIcon />} disabled={saving} onClick={cerrarDialogo} sx={{ minHeight: 42, minWidth: 112, px: 2.5, borderRadius: 1.5, fontSize: 14, fontWeight: 700, textTransform: 'none', color: '#4b4d60', borderColor: '#d8dae4', bgcolor: '#fff', '&:hover': { bgcolor: '#f4f4f8', borderColor: '#a6a7ba' } }}>{editable ? 'Cancelar' : 'Cerrar'}</Button>}
          {editable && <Button variant={esMovil ? 'text' : 'contained'} disableElevation fullWidth={esMovil} startIcon={esMovil ? undefined : saving ? <CircularProgress size={16} color="inherit" /> : <SaveOutlinedIcon />} disabled={saving || !lista?.registros.length || !dirty} onClick={guardarLista} sx={esMovil ? { minHeight: 48, borderRadius: 8, background: 'linear-gradient(100deg, #ed3885 0%, #ff7914 100%)', color: '#fff', fontSize: 15, fontWeight: 700, textTransform: 'none', '&:hover': { background: 'linear-gradient(100deg, #dc2774 0%, #ef6904 100%)' }, '&.Mui-disabled': { background: '#ededf2', color: '#8a8b97' } } : { bgcolor: '#e85724', color: '#fff', '&:hover': { bgcolor: '#cc4516' }, minHeight: 42, minWidth: 184, px: 2.5, borderRadius: 1.5, fontSize: 14, fontWeight: 700, textTransform: 'none', '&.Mui-disabled': { bgcolor: '#e8e8f0', color: '#7b7c8e' } }}>{saving ? 'Guardando...' : 'Guardar asistencia'}</Button>}
        </DialogActions>
      </Dialog>
      <Dialog open={confirmarSalida} onClose={() => setConfirmarSalida(false)} fullWidth maxWidth="xs" aria-labelledby="asistencia-salida-titulo" aria-describedby="asistencia-salida-descripcion" PaperProps={{ role: 'alertdialog', sx: { borderRadius: 2, m: 2, width: 'calc(100% - 32px)' } }}>
        <DialogTitle id="asistencia-salida-titulo" sx={{ px: 3, pt: 3, pb: 1, display: 'flex', alignItems: 'center', gap: 1.5, color: '#201d58', fontSize: 20, fontWeight: 800 }}>
          <Box component="span" sx={{ display: 'grid', placeItems: 'center', width: 40, height: 40, flexShrink: 0, borderRadius: '50%', bgcolor: '#fff1db', color: '#ad5b09' }}><WarningAmberRoundedIcon /></Box>
          Cambios sin guardar
        </DialogTitle>
        <DialogContent sx={{ px: 3, pb: 1 }}><Typography id="asistencia-salida-descripcion" sx={{ fontSize: 14, color: '#676977', lineHeight: 1.6 }}>{lista ? 'La asistencia tiene cambios sin guardar.' : 'El grupo tiene cambios sin guardar.'} Si sales ahora, se perderán.</Typography></DialogContent>
        <DialogActions sx={{ px: 3, pt: 2, pb: 3, display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 1, '& > :not(style) ~ :not(style)': { ml: 0 }, '& .MuiButton-root': { width: { xs: '100%', sm: 'auto' }, minHeight: 42, textTransform: 'none', fontWeight: 700 } }}>
          <Button autoFocus variant="contained" disableElevation onClick={() => setConfirmarSalida(false)} sx={primary}>Seguir editando</Button>
          <Button variant="outlined" onClick={descartarCambios} sx={{ color: '#b7354e', borderColor: '#e8b8c2', '&:hover': { borderColor: '#b7354e', bgcolor: '#fff4f6' } }}>Descartar cambios</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

export default function Asistencias({ trainerMode = false, grupoInicial = null }) {
  const { sedeSeleccionada, setSedeSeleccionada } = useSede();
  const navigate = useNavigate();
  const [loadingSede, setLoadingSede] = useState(false);
  const [sedeError, setSedeError] = useState('');

  useEffect(() => {
    if (!trainerMode || sedeSeleccionada?._id) return undefined;
    const controller = new AbortController();
    setLoadingSede(true);
    setSedeError('');
    fetch(`${process.env.REACT_APP_API_URL || ''}/api/asistencias/grupos`, {
      signal: controller.signal,
      headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'No se pudieron cargar tus sedes.');
        if (!controller.signal.aborted && data.sedes?.[0]) setSedeSeleccionada(data.sedes[0]);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setSedeError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingSede(false);
      });
    return () => controller.abort();
  }, [trainerMode, sedeSeleccionada?._id, setSedeSeleccionada]);

  if (trainerMode && loadingSede) return <Box sx={{ py: 6, textAlign: 'center' }}><CircularProgress size={28} /><Typography sx={{ mt: 1, color: '#64748b' }}>Cargando tus sedes...</Typography></Box>;
  if (trainerMode && sedeError) return <Alert severity="error">{sedeError}</Alert>;
  if (!sedeSeleccionada?._id) return <Alert severity="info" action={<Button color="inherit" onClick={() => navigate('/panelOpciones')}>Seleccionar sede</Button>}>Selecciona una sede para consultar sus asistencias.</Alert>;
  return <AsistenciasSede key={sedeSeleccionada._id} sede={sedeSeleccionada} trainerMode={trainerMode} grupoInicial={grupoInicial} />;
}