import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert, Avatar, Box, Button, Chip, CircularProgress, IconButton, InputAdornment, MenuItem, Paper, Stack,
  Table, TableBody, TableCell, TableContainer, TableHead,
  TableRow, TextField, Typography
} from '@mui/material';
import PeopleOutlineRoundedIcon from '@mui/icons-material/PeopleOutlineRounded';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import AccessTimeRoundedIcon from '@mui/icons-material/AccessTimeRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import ChevronLeftRoundedIcon from '@mui/icons-material/ChevronLeftRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import { useSede } from '../context/SedeContext';
import { useDolar } from '../context/DolarContext';

const esBaja = (alumno) => alumno.activo === false || alumno.dado_de_baja === true
  || ['baja', 'inactivo'].includes(String(alumno.estado || '').trim().toLowerCase());
const normalizarBusqueda = (valor) => String(valor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const FILAS_POR_PAGINA = 10;
const superficieSx = {
  border: '1px solid #dfe6f1',
  borderRadius: '16px',
  boxShadow: '0 1px 2px rgba(15, 23, 42, 0.12)',
  bgcolor: '#fff'
};

function Billeteras() {
  const navigate = useNavigate();
  const { sedeSeleccionada } = useSede();
  const { dolar } = useDolar();
  const sedeId = sedeSeleccionada?._id || '';
  const moneda = String(dolar?.moneda || 'USD').toUpperCase() === 'EUR' ? 'EUR' : 'USD';
  const monto = (valor) => new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(valor);
  const dinero = (valor) => `${moneda} ${monto(valor)}`;
  const [billeteras, setBilleteras] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [intento, setIntento] = useState(0);
  const [busqueda, setBusqueda] = useState('');
  const [estado, setEstado] = useState('');
  const [pagina, setPagina] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let vigente = true;
    async function cargar() {
      setCargando(true);
      setError('');
      setBilleteras(null);
      try {
        const token = localStorage.getItem('token');
        const opciones = { signal: controller.signal, headers: token ? { Authorization: `Bearer ${token}` } : {} };
        const api = process.env.REACT_APP_API_URL || '';
        const params = new URLSearchParams();
        if (sedeId) params.set('id_sede', sedeId);
        const respuesta = await fetch(`${api}/api/mensualidades/billeteras?${params}`, opciones);
        const datos = await respuesta.json();
        if (!respuesta.ok) throw new Error(datos?.error || datos?.msg || 'No se pudieron consultar las billeteras.');
        if (!Array.isArray(datos?.billeteras)
          || datos.billeteras.some((item) => !item?.alumno?._id
            || !Number.isFinite(item.saldo_total) || item.saldo_total <= 0
            || !Number.isFinite(item.saldo_disponible) || item.saldo_disponible < 0
            || !Number.isFinite(item.saldo_en_revision) || item.saldo_en_revision < 0
            || Math.round(item.saldo_total * 100) !== Math.round(item.saldo_disponible * 100) + Math.round(item.saldo_en_revision * 100))) {
          throw new Error('La consulta de billeteras recibida esta incompleta.');
        }
        if (vigente) {
          setBilleteras(datos.billeteras);
          setPagina(0);
        }
      } catch (err) {
        if (vigente && err.name !== 'AbortError') setError(err.message || 'No se pudieron consultar las billeteras.');
      } finally {
        if (vigente) setCargando(false);
      }
    }
    cargar();
    return () => { vigente = false; controller.abort(); };
  }, [sedeId, intento]);

  const filtradas = useMemo(() => {
    const texto = normalizarBusqueda(busqueda).trim();
    return (billeteras || []).filter(({ alumno }) => (
      (!texto || normalizarBusqueda(`${alumno.nombres} ${alumno.apellidos} ${alumno.cedula || ''}`).includes(texto))
      && (!estado || (estado === 'baja' ? esBaja(alumno) : !esBaja(alumno)))
    )).sort((a, b) => b.saldo_disponible - a.saldo_disponible || b.saldo_total - a.saldo_total);
  }, [billeteras, busqueda, estado]);
  const totales = filtradas.reduce((total, item) => ({
    disponible: total.disponible + Math.round(item.saldo_disponible * 100),
    revision: total.revision + Math.round(item.saldo_en_revision * 100)
  }), { disponible: 0, revision: 0 });
  const tieneDatos = !cargando && !error && billeteras !== null;
  const paginas = Math.max(1, Math.ceil(filtradas.length / FILAS_POR_PAGINA));

  return (
    <Box sx={{ maxWidth: 1040, mx: 'auto', py: { xs: 1, sm: 2 }, color: '#0f172a' }}>
      <Box sx={{ mb: 3.5 }}>
        <Typography component="h1" sx={{ fontSize: { xs: 27, sm: 32 }, fontWeight: 800, lineHeight: 1.25, letterSpacing: '-0.03em' }}>
          Billeteras y saldos
        </Typography>
        <Typography sx={{ mt: 0.5, color: '#6f87ad', fontSize: 13, lineHeight: 1.6 }}>
          Consulta los fondos disponibles y los movimientos pendientes de revisión de cada deportista.
        </Typography>
      </Box>
      {tieneDatos && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' }, gap: 1.5, mb: 2.75 }}>
          {[
            { titulo: 'Alumnos con saldo', valor: filtradas.length, detalle: 'En los resultados actuales', icono: PeopleOutlineRoundedIcon, color: '#5145ff', fondo: '#eef1ff' },
            { titulo: 'Saldo disponible', valor: monto(totales.disponible / 100), detalle: 'Disponible para utilizar', icono: AccountBalanceWalletOutlinedIcon, color: '#00856a', fondo: '#ecfdf5', monetario: true },
            { titulo: 'Saldo en revisión', valor: monto(totales.revision / 100), detalle: 'Pendiente de confirmación', icono: AccessTimeRoundedIcon, color: '#d97706', fondo: '#fffbeb', monetario: true }
          ].map(({ titulo, valor, detalle, icono: Icono, color, fondo, monetario }) => (
            <Paper key={titulo} elevation={0} aria-label={titulo} sx={{ ...superficieSx, p: 2.25, minWidth: 0 }}>
              <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1.25 }}>
                <Typography sx={{ color: '#8a9fc3', fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  {titulo}
                </Typography>
                <Box sx={{ width: 32, height: 32, borderRadius: '11px', bgcolor: fondo, color, display: 'grid', placeItems: 'center' }}>
                  <Icono sx={{ fontSize: 17 }} />
                </Box>
              </Stack>
              <Typography component="h2" sx={{ fontSize: 28, fontWeight: 800, lineHeight: 1.2, color: titulo === 'Saldo disponible' ? color : '#0f172a' }}>
                {monetario && <Box component="span" sx={{ fontSize: 12, fontWeight: 600 }}>{moneda}{' '}</Box>}
                {valor}
              </Typography>
              <Typography sx={{ color: '#8a9fc3', fontSize: 11, mt: 0.5 }}>{detalle}</Typography>
            </Paper>
          ))}
        </Box>
      )}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}
        sx={{ ...superficieSx, p: 1.5, mb: 2.25 }}>
        <TextField placeholder="Buscar por nombre o documento..." value={busqueda} size="small"
          inputProps={{ 'aria-label': 'Buscar por nombre o documento' }}
          InputProps={{ startAdornment: <InputAdornment position="start"><SearchRoundedIcon sx={{ color: '#8a9fc3', fontSize: 17 }} /></InputAdornment> }}
          sx={{
            flex: 1,
            '& .MuiOutlinedInput-root': { bgcolor: '#f7f9fc', borderRadius: '12px', fontSize: 12, height: 40 },
            '& fieldset': { border: 0 },
            '& .Mui-focused fieldset': { border: '1px solid #7d78ff' },
            '& input::placeholder': { color: '#8094b5', opacity: 1 }
          }}
          onChange={(event) => { setBusqueda(event.target.value); setPagina(0); }} />
        <TextField select value={estado} size="small"
          SelectProps={{ displayEmpty: true, inputProps: { 'aria-label': 'Estado del alumno' } }}
          sx={{
            minWidth: { xs: 0, sm: 100 },
            '& .MuiOutlinedInput-root': { height: 40, borderRadius: '12px', fontSize: 12, color: '#334569' },
            '& fieldset': { borderColor: '#9893ff' }
          }}
          onChange={(event) => { setEstado(event.target.value); setPagina(0); }}>
          <MenuItem value="">Todos</MenuItem>
          <MenuItem value="activo">Sin baja</MenuItem>
          <MenuItem value="baja">De baja</MenuItem>
        </TextField>
        <Button variant="contained" disableElevation onClick={() => setIntento((valor) => valor + 1)} disabled={cargando}
          sx={{ bgcolor: '#202b56', borderRadius: '12px', textTransform: 'none', fontSize: 12, fontWeight: 700, px: 2.5, minHeight: 40, '&:hover': { bgcolor: '#15203f' } }}>
          Actualizar
        </Button>
      </Stack>
      {cargando && <Box role="status" sx={{ p: 3 }}><CircularProgress size={24} /> Cargando billeteras...</Box>}
      {error && <Alert severity="error" action={<Button color="inherit" onClick={() => setIntento((valor) => valor + 1)}>Reintentar</Button>}>{error}</Alert>}
      {tieneDatos && (
        <Paper elevation={0} sx={{ ...superficieSx, overflow: 'hidden' }}>
          <TableContainer>
            <Table sx={{
              minWidth: 800,
              '& .MuiTableCell-root': { borderBottom: '1px solid #edf2f8', px: 2.25, py: 1.75, fontSize: 12, color: '#142544' },
              '& .MuiTableBody-root .MuiTableRow-root:last-child .MuiTableCell-root': { borderBottom: 0 }
            }} aria-label="Billeteras de alumnos">
              <TableHead><TableRow sx={{ bgcolor: '#f7f9fc' }}>
                {['Alumno', 'Sede', 'Categoría', 'Estado', 'Disponible', 'En revisión', 'Acciones'].map((titulo) => (
                  <TableCell key={titulo} align={titulo === 'Acciones' ? 'right' : 'left'}
                    sx={{ '&&': { fontSize: 9, color: '#8a9fc3', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase' } }}>
                    {titulo}
                  </TableCell>
                ))}
              </TableRow></TableHead>
              <TableBody>
                {filtradas.slice(pagina * FILAS_POR_PAGINA, (pagina + 1) * FILAS_POR_PAGINA).map((item) => {
                  const { alumno } = item;
                  const nombre = `${alumno.nombres || ''} ${alumno.apellidos || ''}`.trim();
                  const iniciales = `${alumno.nombres?.trim()[0] || ''}${alumno.apellidos?.trim()[0] || ''}`.toUpperCase();
                  return <TableRow key={alumno._id}>
                    <TableCell>
                      <Stack direction="row" spacing={1.5} alignItems="center">
                        <Avatar variant="rounded" sx={{ width: 36, height: 36, borderRadius: '12px', bgcolor: '#eef1ff', color: '#493bff', fontSize: 11, fontWeight: 700 }}>
                          {iniciales}
                        </Avatar>
                        <Box>
                          <Typography sx={{ fontSize: 13, fontWeight: 700 }}>{nombre}</Typography>
                          <Typography sx={{ fontSize: 11, color: '#8a9fc3', mt: 0.25 }}>{alumno.cedula || 'Sin documento'}</Typography>
                        </Box>
                      </Stack>
                    </TableCell>
                    <TableCell>{alumno.sede?.nombre || 'Sin sede'}</TableCell>
                    <TableCell>{alumno.categoria || '-'}</TableCell>
                    <TableCell><Chip size="small" label={esBaja(alumno) ? 'De baja' : (alumno.estado || 'Activo')}
                      sx={{ height: 22, fontSize: 10, fontWeight: 600, bgcolor: esBaja(alumno) ? '#f1f5f9' : '#ecfdf5', color: esBaja(alumno) ? '#475569' : '#00856a' }} /></TableCell>
                    <TableCell sx={{ '&&': { fontWeight: 700, color: '#00856a', whiteSpace: 'nowrap' } }}>{dinero(item.saldo_disponible)}</TableCell>
                    <TableCell sx={{ '&&': { fontWeight: 600, color: item.saldo_en_revision > 0 ? '#de6800' : '#6f87ad', whiteSpace: 'nowrap' } }}>{dinero(item.saldo_en_revision)}</TableCell>
                    <TableCell align="right">
                      <Button onClick={() => {
                        const params = new URLSearchParams({ id_alumno: alumno._id, alumno: nombre, mes: 'todos' });
                        navigate(`/mensualidades?${params}`);
                      }}
                        sx={{ color: '#493bff', fontSize: 11, fontWeight: 600, textTransform: 'none', whiteSpace: 'nowrap', p: 0, minWidth: 0 }}>
                        Ver movimientos
                      </Button>
                    </TableCell>
                  </TableRow>;
                })}
                {filtradas.length === 0 && <TableRow><TableCell colSpan={7} align="center">
                  No hay alumnos con saldo para los filtros seleccionados.
                </TableCell></TableRow>}
              </TableBody>
            </Table>
          </TableContainer>
          <Stack direction="row" alignItems="center" justifyContent="space-between"
            sx={{ px: 2.25, py: 1.75, borderTop: '1px solid #edf2f8', color: '#6f87ad' }}>
            <Typography sx={{ fontSize: 11 }}>{filtradas.length} {filtradas.length === 1 ? 'resultado' : 'resultados'}</Typography>
            <Stack direction="row" spacing={1} alignItems="center">
              <Typography sx={{ fontSize: 11 }}>Página {pagina + 1} de {paginas}</Typography>
              {pagina > 0 && <IconButton aria-label="Página anterior" size="small" onClick={() => setPagina((valor) => valor - 1)}
                sx={{ border: '1px solid #dfe6f1', borderRadius: '7px', color: '#6f87ad' }}>
                <ChevronLeftRoundedIcon sx={{ fontSize: 16 }} />
              </IconButton>}
              <IconButton aria-label="Página siguiente" size="small" disabled={pagina + 1 >= paginas} onClick={() => setPagina((valor) => valor + 1)}
                sx={{ border: '1px solid #dfe6f1', borderRadius: '7px', color: '#6f87ad' }}>
                <ChevronRightRoundedIcon sx={{ fontSize: 16 }} />
              </IconButton>
            </Stack>
          </Stack>
        </Paper>
      )}
    </Box>
  );
}

export default Billeteras;
