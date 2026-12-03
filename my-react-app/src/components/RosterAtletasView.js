import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  ListItemText,
  MenuItem,
  Snackbar,
  TablePagination,
  TextField,
  Tooltip,
  Typography
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useNavigate, useParams } from 'react-router-dom';
import useTenantCategorias, { combinarCategoriasTenant } from '../hooks/useTenantCategorias';
import RosterBeachNumbers from './RosterBeachNumbers';

const EMPTY_FILTERS = {
  search: '',
  sexo: '',
  categoria: [],
  division: '',
  sede: [],
  fechaDesde: '',
  fechaHasta: ''
};

const STATUS_STYLES = {
  aceptado: { label: 'Aceptado', color: '#15803d', bg: '#ecfdf5' },
  rechazado: { label: 'Rechazado', color: '#dc2626', bg: '#fff1f2' },
  pendiente: { label: 'Pendiente', color: '#a16207', bg: '#fff7ed' }
};

const SOLVENCY_STATUSES = {
  insolvente: { label: 'Insolvente', priority: 60, color: '#b91c1c', bg: '#fee2e2' },
  retrasado: { label: 'Insolvente', priority: 60, color: '#b91c1c', bg: '#fee2e2' },
  abono: { label: 'Abono', priority: 50, color: '#c2410c', bg: '#ffedd5' },
  'en revision': { label: 'En revisión', priority: 40, color: '#1d4ed8', bg: '#e0f2fe' },
  pendiente: { label: 'Pendiente', priority: 30, color: '#a16207', bg: '#fff7ed' },
  pagado: { label: 'Solvente', priority: 20, color: '#166534', bg: '#dcfce7' },
  exonerado: { label: 'Solvente', priority: 20, color: '#166534', bg: '#dcfce7' },
  becado: { label: 'Solvente', priority: 20, color: '#166534', bg: '#dcfce7' }
};

const DEFAULT_SOLVENCY = { label: 'Solvente', priority: 0, color: '#166534', bg: '#dcfce7' };

function getId(value) {
  return String(value?._id || value?.id || value || '');
}

function formatDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString('es-VE', { timeZone: 'UTC' });
}

function normalize(value) {
  return String(value || '').trim().toLocaleLowerCase('es');
}

function formatDivision(value) {
  return normalize(value) === 'primer division' ? 'Primera división' : value;
}

function uniqueOptions(rows, field) {
  return Array.from(new Set(rows.map((row) => String(row?.[field] || '').trim()).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b, 'es'));
}

function isCurrentOrPastPeriod(mensualidad, currentPeriod) {
  const month = Number(mensualidad?.mes);
  const year = Number(mensualidad?.anio);
  if (!Number.isInteger(month) || !Number.isInteger(year)) return false;
  return year < currentPeriod.year || (year === currentPeriod.year && month <= currentPeriod.month);
}

function RosterAtletasView() {
  const { torneoId, rosterId } = useParams();
  const navigate = useNavigate();
  const { categorias: categoriasTenant } = useTenantCategorias();
  const token = localStorage.getItem('token');
  const [torneo, setTorneo] = useState(null);
  const [roster, setRoster] = useState(null);
  const [athletes, setAthletes] = useState([]);
  const [solvencias, setSolvencias] = useState({});
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [convocatoriaPage, setConvocatoriaPage] = useState(0);
  const [convocatoriaRowsPerPage, setConvocatoriaRowsPerPage] = useState(5);
  const [loading, setLoading] = useState(true);
  const [savingAthleteId, setSavingAthleteId] = useState('');
  const [athleteToConfirm, setAthleteToConfirm] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState({ open: false, severity: 'success', message: '' });

  const authHeaders = useMemo(() => ({
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  }), [token]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const today = new Date();
      const eligibleParams = new URLSearchParams({
        torneoId,
        rosterId,
        todos: 'true',
        incluirInactivosRoster: 'true'
      });
      const [torneoResponse, rostersResponse, athletesResponse, solvenciasResponse] = await Promise.all([
        fetch(`${process.env.REACT_APP_API_URL}/api/torneos/${torneoId}?_t=${Date.now()}`, {
          cache: 'no-store',
          headers: authHeaders
        }),
        fetch(`${process.env.REACT_APP_API_URL}/api/rosters?torneoId=${torneoId}&_t=${Date.now()}`, {
          cache: 'no-store',
          headers: authHeaders
        }),
        fetch(`${process.env.REACT_APP_API_URL}/api/rosters/eligible-students?${eligibleParams.toString()}`, {
          cache: 'no-store',
          headers: authHeaders
        }),
        fetch(`${process.env.REACT_APP_API_URL}/api/mensualidades`, {
          cache: 'no-store',
          headers: authHeaders
        })
      ]);

      const [torneoData, rostersData, athletesData, solvenciasData] = await Promise.all([
        torneoResponse.json(),
        rostersResponse.json(),
        athletesResponse.json(),
        solvenciasResponse.json()
      ]);

      if (!torneoResponse.ok) throw new Error(torneoData?.error || 'No se pudo cargar el torneo');
      if (!rostersResponse.ok || !Array.isArray(rostersData)) throw new Error(rostersData?.error || 'No se pudo cargar el roster');
      if (!athletesResponse.ok || !Array.isArray(athletesData)) throw new Error(athletesData?.error || 'No se pudieron cargar los atletas');

      const currentRoster = rostersData.find((item) => getId(item) === String(rosterId));
      if (!currentRoster) throw new Error('Roster no encontrado');

      setTorneo(torneoData);
      setRoster(currentRoster);
      setAthletes(athletesData);
      setSolvencias(
        solvenciasResponse.ok && Array.isArray(solvenciasData)
          ? solvenciasData.reduce((result, mensualidad) => {
            const athleteId = getId(mensualidad?.id_alumno);
            if (!athleteId || !isCurrentOrPastPeriod(mensualidad, {
              month: today.getMonth() + 1,
              year: today.getFullYear()
            })) return result;

            const statusKey = normalize(mensualidad?.estatus);
            const nextStatus = SOLVENCY_STATUSES[statusKey] || DEFAULT_SOLVENCY;
            const currentStatus = result[athleteId] || DEFAULT_SOLVENCY;
            const displayedStatus = nextStatus.priority > currentStatus.priority ? nextStatus : currentStatus;
            result[athleteId] = {
              ...displayedStatus,
              insolventCount: (currentStatus.insolventCount || 0) + (statusKey === 'insolvente' || statusKey === 'retrasado' ? 1 : 0)
            };
            return result;
          }, {})
          : {}
      );
    } catch (requestError) {
      setError(requestError.message || 'No se pudo cargar la vista de atletas');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, rosterId, torneoId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedIds = useMemo(
    () => new Set((roster?.jugadores || []).map((item) => getId(item))),
    [roster]
  );

  const statusByAthlete = useMemo(() => {
    const result = new Map();
    (torneo?.convocados || []).forEach((item) => {
      const athleteId = getId(item?.alumno);
      if (athleteId) result.set(athleteId, item?.estado || 'pendiente');
    });
    return result;
  }, [torneo]);

  const activeAthletes = useMemo(() => athletes.filter((athlete) => athlete.activo !== false), [athletes]);

  const options = useMemo(() => ({
    sexos: uniqueOptions(activeAthletes, 'sexo'),
    categorias: combinarCategoriasTenant(categoriasTenant, uniqueOptions(activeAthletes, 'categoria')),
    divisiones: uniqueOptions(activeAthletes, 'division'),
    sedes: uniqueOptions(activeAthletes, 'sede_nombre')
  }), [activeAthletes, categoriasTenant]);

  const filteredAthletes = useMemo(() => activeAthletes
    .filter((athlete) => {
      const fullText = normalize(`${athlete.nombre_completo} ${athlete.cedula}`);
      if (filters.search && !fullText.includes(normalize(filters.search))) return false;
      if (filters.sexo && athlete.sexo !== filters.sexo) return false;
      if (filters.categoria.length > 0 && !filters.categoria.includes(athlete.categoria)) return false;
      if (filters.division && athlete.division !== filters.division) return false;
      if (filters.sede.length > 0 && !filters.sede.includes(String(athlete.sede_nombre || '').trim())) return false;

      if (filters.fechaDesde || filters.fechaHasta) {
        const birthDate = athlete.fecha_nacimiento ? new Date(athlete.fecha_nacimiento) : null;
        if (!birthDate || Number.isNaN(birthDate.getTime())) return false;
        if (filters.fechaDesde && birthDate < new Date(`${filters.fechaDesde}T00:00:00`)) return false;
        if (filters.fechaHasta && birthDate > new Date(`${filters.fechaHasta}T23:59:59`)) return false;
      }
      return true;
    })
    .sort((first, second) => (
      Number(selectedIds.has(getId(second))) - Number(selectedIds.has(getId(first)))
    )), [activeAthletes, filters, selectedIds]);

  useEffect(() => {
    setPage(0);
  }, [filters]);

  const paginatedAthletes = useMemo(() => (
    filteredAthletes.slice(page * rowsPerPage, (page + 1) * rowsPerPage)
  ), [filteredAthletes, page, rowsPerPage]);

  const getSolvencia = (athlete) => solvencias[getId(athlete)] || DEFAULT_SOLVENCY;

  const selectedAthletes = useMemo(() => {
    const athleteMap = new Map(athletes.map((athlete) => [getId(athlete), athlete]));
    return Array.from(selectedIds).map((id) => athleteMap.get(id)).filter(Boolean);
  }, [athletes, selectedIds]);

  useEffect(() => {
    setConvocatoriaPage(0);
  }, [selectedAthletes.length]);

  const paginatedSelectedAthletes = useMemo(() => (
    selectedAthletes.slice(
      convocatoriaPage * convocatoriaRowsPerPage,
      (convocatoriaPage + 1) * convocatoriaRowsPerPage
    )
  ), [convocatoriaPage, convocatoriaRowsPerPage, selectedAthletes]);

  const counts = useMemo(() => {
    const result = { aceptado: 0, rechazado: 0, pendiente: 0 };
    selectedAthletes.forEach((athlete) => {
      const status = statusByAthlete.get(getId(athlete)) || 'pendiente';
      result[status] += 1;
    });
    return result;
  }, [selectedAthletes, statusByAthlete]);

  const updateRosterAthletes = async (athlete, shouldAdd) => {
    const athleteId = getId(athlete);
    const nextIds = shouldAdd
      ? Array.from(new Set([...selectedIds, athleteId]))
      : Array.from(selectedIds).filter((id) => id !== athleteId);

    setSavingAthleteId(athleteId);
    try {
      const response = await fetch(`${process.env.REACT_APP_API_URL}/api/rosters/${rosterId}/jugadores`, {
        method: 'PATCH',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jugadores: nextIds })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || 'No se pudo actualizar el roster');

      if (roster.modalidad === 'playa' && !data.roster) throw new Error('La API no devolvió el roster actualizado.');
      setRoster((previous) => ({ ...previous, ...data.roster, jugadores: nextIds }));
      if (shouldAdd && !statusByAthlete.has(athleteId)) {
        setTorneo((previous) => ({
          ...previous,
          convocados: [...(previous?.convocados || []), { alumno: athlete, estado: 'pendiente' }]
        }));
      }
      setNotice({ open: true, severity: 'success', message: shouldAdd ? 'Atleta convocado.' : 'Atleta retirado del roster.' });
    } catch (requestError) {
      setNotice({ open: true, severity: 'error', message: requestError.message || 'No se pudo actualizar el roster.' });
    } finally {
      setSavingAthleteId('');
    }
  };

  const updateAthleteStatus = async (athleteId, status) => {
    setSavingAthleteId(athleteId);
    try {
      const response = await fetch(`${process.env.REACT_APP_API_URL}/api/rosters/${rosterId}/jugadores/${athleteId}/estado`, {
        method: 'PATCH',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado: status })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || 'No se pudo cambiar el estado');

      setTorneo((previous) => ({
        ...previous,
        convocados: (previous?.convocados || []).map((item) => (
          getId(item?.alumno) === athleteId ? { ...item, estado: status } : item
        ))
      }));
    } catch (requestError) {
      setNotice({ open: true, severity: 'error', message: requestError.message || 'No se pudo cambiar el estado.' });
    } finally {
      setSavingAthleteId('');
    }
  };

  if (loading) {
    return <Box sx={{ display: 'grid', placeItems: 'center', minHeight: 320 }}><CircularProgress size={30} /></Box>;
  }

  if (error || !torneo || !roster) {
    return <Alert severity="error">{error || 'No se encontro el roster.'}</Alert>;
  }

  const teamName = roster.liga_name || `${torneo.nombre} ${roster.categoria || ''}`.trim();
  const subtitle = [roster.categoria, roster.division, torneo.fecha_limite ? `Limite de respuesta ${formatDate(torneo.fecha_limite)}` : '']
    .filter(Boolean)
    .join(' - ');

  return (
    <Box sx={{ width: '100%', color: '#172033' }}>
      <Button
        onClick={() => navigate(`/torneos/${torneoId}/equipos`)}
        sx={{ p: 0, mb: 0.7, minWidth: 0, color: '#64748b', textTransform: 'none', fontSize: 11.5 }}
      >
        ← Volver a {torneo.nombre}
      </Button>

      <Typography sx={{ fontSize: 21, lineHeight: 1.15, fontWeight: 800 }}>{teamName}</Typography>
      <Typography sx={{ mt: 0.35, fontSize: 10.5, color: '#7b8797' }}>{subtitle}</Typography>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', xl: 'minmax(0, 4fr) minmax(280px, 1.4fr)' }, gap: 1.4, alignItems: 'start' }}>
        <Box sx={{ border: '1px solid #e7ebf1', borderRadius: 1.5, boxShadow: '0 4px 14px rgba(15, 23, 42, 0.05)', overflow: 'hidden' }}>
          <Box sx={{ px: 1.5, pt: 1.4, pb: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
              <Typography sx={{ fontSize: 13.5, fontWeight: 800 }}>Atletas disponibles</Typography>
              <Typography sx={{ fontSize: 10, color: '#64748b', fontWeight: 700 }}>{filteredAthletes.length} de {activeAthletes.length} atletas</Typography>
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(auto-fit, minmax(130px, 1fr))' }, gap: 0.7, mt: 1 }}>
              <TextField
                size="small"
                placeholder="Buscar atleta"
                value={filters.search}
                onChange={(event) => setFilters((previous) => ({ ...previous, search: event.target.value }))}
                InputProps={{ startAdornment: <SearchIcon sx={{ mr: 0.6, fontSize: 16, color: '#94a3b8' }} /> }}
                sx={{ '& .MuiInputBase-root': { height: 34, fontSize: 10.5 } }}
              />
              {[
                ['sexo', 'Sexo', options.sexos],
                ['division', 'Division', options.divisiones]
              ].map(([field, label, values]) => (
                <TextField
                  key={field}
                  select
                  size="small"
                  label={label}
                  value={filters[field]}
                  onChange={(event) => {
                    setPage(0);
                    setFilters((previous) => ({ ...previous, [field]: event.target.value }));
                  }}
                  sx={{ '& .MuiInputBase-root': { height: 34, fontSize: 10.5 }, '& .MuiInputLabel-root': { fontSize: 10.5 } }}
                >
                  <MenuItem value="">Todos</MenuItem>
                  {values.map((value) => <MenuItem key={value} value={value}>{field === 'division' ? formatDivision(value) : value}</MenuItem>)}
                </TextField>
              ))}
              <TextField
                select
                size="small"
                label="Categorías"
                value={filters.categoria}
                onChange={(event) => {
                  const { value } = event.target;
                  setPage(0);
                  setFilters((previous) => ({ ...previous, categoria: typeof value === 'string' ? value.split(',') : value }));
                }}
                SelectProps={{
                  multiple: true,
                  renderValue: (selected) => selected.length > 0 ? selected.join(', ') : 'Todas'
                }}
                sx={{ '& .MuiInputBase-root': { height: 34, fontSize: 10.5 }, '& .MuiInputLabel-root': { fontSize: 10.5 } }}
              >
                {options.categorias.map((categoria) => (
                  <MenuItem key={categoria} value={categoria}>
                    <Checkbox size="small" checked={filters.categoria.includes(categoria)} />
                    <ListItemText primary={categoria} />
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                size="small"
                label="Sede"
                value={filters.sede}
                onChange={(event) => {
                  const { value } = event.target;
                  setPage(0);
                  setFilters((previous) => ({ ...previous, sede: typeof value === 'string' ? value.split(',') : value }));
                }}
                SelectProps={{
                  multiple: true,
                  renderValue: (selected) => selected.length > 0 ? selected.join(', ') : 'Todas'
                }}
                sx={{ '& .MuiInputBase-root': { height: 34, fontSize: 10.5 }, '& .MuiInputLabel-root': { fontSize: 10.5 } }}
              >
                {options.sedes.map((sede) => (
                  <MenuItem key={sede} value={sede}>
                    <Checkbox size="small" checked={filters.sede.includes(sede)} />
                    <ListItemText primary={sede} />
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                size="small"
                type="date"
                label="F. nacimiento desde"
                value={filters.fechaDesde}
                onChange={(event) => setFilters((previous) => ({ ...previous, fechaDesde: event.target.value }))}
                InputLabelProps={{ shrink: true }}
                sx={{ '& .MuiInputBase-root': { height: 34, fontSize: 10 }, '& .MuiInputLabel-root': { fontSize: 10 } }}
              />
              <TextField
                size="small"
                type="date"
                label="Hasta"
                value={filters.fechaHasta}
                onChange={(event) => setFilters((previous) => ({ ...previous, fechaHasta: event.target.value }))}
                InputLabelProps={{ shrink: true }}
                sx={{ '& .MuiInputBase-root': { height: 34, fontSize: 10 }, '& .MuiInputLabel-root': { fontSize: 10 } }}
              />
            </Box>
            <Button onClick={() => setFilters(EMPTY_FILTERS)} sx={{ minWidth: 0, p: 0, mt: 0.7, color: '#f97316', textTransform: 'none', fontSize: 9.5 }}>Limpiar filtros</Button>
          </Box>

          <Box sx={{ overflowX: 'auto' }}>
            <Box sx={{ minWidth: 820 }}>
              <Box sx={{ display: 'grid', gridTemplateColumns: '1.35fr .65fr 1.25fr .75fr 1fr .8fr 72px', gap: 1, px: 1.5, py: 0.8, borderTop: '1px solid #eef2f6', borderBottom: '1px solid #eef2f6', bgcolor: '#fbfcfd' }}>
                {['ATLETA', 'SEXO', 'CATEGORÍA', 'F. NAC.', 'SEDE', 'SOLVENCIA', ''].map((label, index) => (
                  <Typography key={`${label}-${index}`} sx={{ fontSize: 8.5, color: '#94a3b8', fontWeight: 800 }}>{label}</Typography>
                ))}
              </Box>
              {paginatedAthletes.map((athlete) => {
                const athleteId = getId(athlete);
                const selected = selectedIds.has(athleteId);
                const solvencia = getSolvencia(athlete);
                return (
                  <Box
                    key={athleteId}
                    sx={{ display: 'grid', gridTemplateColumns: '1.35fr .65fr 1.25fr .75fr 1fr .8fr 72px', gap: 1, alignItems: 'center', px: 1.5, py: 0.8, minHeight: 38, borderBottom: '1px solid #f1f5f9', bgcolor: selected ? '#fff9f6' : '#fff' }}
                  >
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8, minWidth: 0 }}>
                      <Avatar
                        src={athlete.foto || undefined}
                        alt={athlete.nombre_completo || 'Atleta'}
                        sx={{ width: 28, height: 28, flexShrink: 0, bgcolor: '#e0ecff', color: '#2563eb', fontSize: 9, fontWeight: 800 }}
                      >
                        {`${athlete.nombres?.[0] || ''}${athlete.apellidos?.[0] || ''}`.toUpperCase()}
                      </Avatar>
                      <Typography noWrap sx={{ minWidth: 0, fontSize: 10.5, fontWeight: 700 }}>{athlete.nombre_completo || 'Sin nombre'}</Typography>
                    </Box>
                    <Typography noWrap sx={{ fontSize: 9.5, color: '#64748b' }}>{athlete.sexo || '-'}</Typography>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography noWrap sx={{ fontSize: 9.5, color: '#64748b', lineHeight: 1.2 }}>{athlete.categoria || '-'}</Typography>
                      {athlete.division && <Typography noWrap sx={{ mt: 0.25, fontSize: 8.5, color: '#94a3b8', lineHeight: 1.2 }}>{formatDivision(athlete.division)}</Typography>}
                    </Box>
                    <Typography noWrap sx={{ fontSize: 9.5, color: '#64748b' }}>{formatDate(athlete.fecha_nacimiento)}</Typography>
                    <Typography noWrap sx={{ fontSize: 9.5, color: '#64748b' }}>{athlete.sede_nombre || '-'}</Typography>
                    <Tooltip
                      title={solvencia.insolventCount > 0
                        ? `${solvencia.insolventCount} mensualidad${solvencia.insolventCount === 1 ? '' : 'es'} insolvente${solvencia.insolventCount === 1 ? '' : 's'}`
                        : 'Sin mensualidades insolventes'}
                      arrow
                    >
                      <Chip
                        size="small"
                        label={solvencia.label}
                        sx={{ justifySelf: 'start', height: 20, maxWidth: '100%', fontSize: 8.5, fontWeight: 700, bgcolor: solvencia.bg, color: solvencia.color }}
                      />
                    </Tooltip>
                    <Button
                      size="small"
                      variant={selected ? 'outlined' : 'contained'}
                      color={selected ? 'inherit' : 'primary'}
                      disabled={Boolean(savingAthleteId) || (!selected && roster.modalidad === 'playa'
                        && selectedIds.size + (roster.prestamos || []).length >= roster.cantidad_atletas)}
                      title={athlete.ya_en_otro_roster && !selected ? 'Ya pertenece a otro equipo de este torneo' : ''}
                      onClick={() => {
                        if (selected) {
                          updateRosterAthletes(athlete, false);
                        } else if (athlete.ya_en_otro_roster) {
                          setAthleteToConfirm(athlete);
                        } else {
                          updateRosterAthletes(athlete, true);
                        }
                      }}
                      sx={{ minWidth: 64, minHeight: 25, px: 0.7, borderRadius: 1.2, textTransform: 'none', fontSize: 9, color: selected ? '#64748b' : '#fff', bgcolor: selected ? '#fff' : '#f97316', borderColor: '#e2e8f0', boxShadow: 'none', '&:hover': { bgcolor: selected ? '#f8fafc' : '#ea580c' } }}
                    >
                      {savingAthleteId === athleteId ? '...' : selected ? 'Quitar' : 'Convocar'}
                    </Button>
                  </Box>
                );
              })}
              {filteredAthletes.length === 0 && <Typography sx={{ p: 2, fontSize: 11, color: '#64748b' }}>No hay atletas que coincidan con los filtros.</Typography>}
            </Box>
          </Box>
          <TablePagination
            component="div"
            count={filteredAthletes.length}
            page={page}
            onPageChange={(event, nextPage) => setPage(nextPage)}
            rowsPerPage={rowsPerPage}
            onRowsPerPageChange={(event) => {
              setRowsPerPage(Number(event.target.value));
              setPage(0);
            }}
            rowsPerPageOptions={[10, 25, 50]}
            labelRowsPerPage="Filas por página:"
            labelDisplayedRows={({ from, to, count }) => `${from}-${to} de ${count !== -1 ? count : `más de ${to}`}`}
            sx={{ borderTop: '1px solid #eef2f6', '& .MuiTablePagination-toolbar': { minHeight: 42 }, '& .MuiTablePagination-selectLabel, & .MuiTablePagination-displayedRows, & .MuiTablePagination-input': { fontSize: 10 } }}
          />
        </Box>

        <Box sx={{ border: '1px solid #e7ebf1', borderRadius: 1.5, boxShadow: '0 4px 14px rgba(15, 23, 42, 0.05)', overflow: 'hidden' }}>
          <Box sx={{ px: 1.5, pt: 1.4, pb: 1.1, borderBottom: '1px solid #eef2f6' }}>
            <Typography sx={{ fontSize: 13.5, fontWeight: 800 }}>Convocatoria</Typography>
            <Box sx={{ display: 'flex', gap: 0.6, flexWrap: 'wrap', mt: 0.9 }}>
              <Chip label={`Convocados · ${selectedAthletes.length}`} size="small" sx={{ height: 24, bgcolor: '#172033', color: '#fff', fontSize: 9, fontWeight: 800 }} />
              <Chip label={`Aceptados · ${counts.aceptado}`} size="small" sx={{ height: 24, bgcolor: '#f8fafc', color: '#64748b', fontSize: 9, fontWeight: 700 }} />
              <Chip label={`Rechazados · ${counts.rechazado}`} size="small" sx={{ height: 24, bgcolor: '#f8fafc', color: '#64748b', fontSize: 9, fontWeight: 700 }} />
              <Chip label={`Pendientes · ${counts.pendiente}`} size="small" sx={{ height: 24, bgcolor: '#f8fafc', color: '#64748b', fontSize: 9, fontWeight: 700 }} />
            </Box>
          </Box>

          {roster.modalidad === 'playa' && <Box sx={{ p: 1.25, borderBottom: '1px solid #eef2f6' }}>
            <RosterBeachNumbers roster={roster} atletas={athletes} onSaved={(actualizado) => setRoster((prev) => ({
              ...prev, jugadores_datos: actualizado.jugadores_datos, prestamos: actualizado.prestamos, __v: actualizado.__v
            }))} />
          </Box>}
          {paginatedSelectedAthletes.map((athlete) => {
            const athleteId = getId(athlete);
            const status = statusByAthlete.get(athleteId) || 'pendiente';
            const statusStyle = STATUS_STYLES[status];
            return (
              <Box key={athleteId} sx={{ px: 1.5, py: 1.1, borderBottom: '1px solid #eef2f6' }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8, minWidth: 0 }}>
                    <Avatar
                      src={athlete.foto || undefined}
                      alt={athlete.nombre_completo || 'Atleta'}
                      sx={{ width: 28, height: 28, flexShrink: 0, bgcolor: '#e0ecff', color: '#2563eb', fontSize: 9, fontWeight: 800 }}
                    >
                      {`${athlete.nombres?.[0] || ''}${athlete.apellidos?.[0] || ''}`.toUpperCase()}
                    </Avatar>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography noWrap sx={{ fontSize: 10.5, fontWeight: 800 }}>{athlete.nombre_completo}</Typography>
                      {athlete.activo === false && <Chip label="Inactivo" size="small" color="warning" sx={{ height: 20, fontSize: 8.5 }} />}
                      <Typography noWrap sx={{ fontSize: 9, color: '#94a3b8' }}>{[athlete.sexo, athlete.categoria, athlete.sede_nombre].filter(Boolean).join(' · ')}</Typography>
                    </Box>
                  </Box>
                  <Chip label={statusStyle.label} size="small" sx={{ height: 20, bgcolor: statusStyle.bg, color: statusStyle.color, fontSize: 8.5, fontWeight: 800 }} />
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.55, mt: 0.7, flexWrap: 'wrap' }}>
                  {[
                    ['aceptado', 'Acepto'],
                    ['rechazado', 'Rechazo'],
                    ['pendiente', 'Pendiente']
                  ].filter(([value]) => value !== status).map(([value, label]) => (
                    <Button
                      key={value}
                      size="small"
                      disabled={savingAthleteId === athleteId}
                      onClick={() => updateAthleteStatus(athleteId, value)}
                      sx={{ minWidth: 0, minHeight: 23, px: 0.9, bgcolor: STATUS_STYLES[value].bg, color: STATUS_STYLES[value].color, textTransform: 'none', fontSize: 8.5, fontWeight: 700, '&:hover': { bgcolor: STATUS_STYLES[value].bg, filter: 'brightness(.97)' } }}
                    >
                      {label}
                    </Button>
                  ))}
                  <Button
                    onClick={() => updateRosterAthletes(athlete, false)}
                    disabled={savingAthleteId === athleteId}
                    sx={{ ml: 'auto', minWidth: 0, p: 0, color: '#64748b', textTransform: 'none', fontSize: 8.5 }}
                  >
                    Quitar
                  </Button>
                </Box>
              </Box>
            );
          })}
          {selectedAthletes.length === 0 && <Typography sx={{ p: 2, fontSize: 11, color: '#64748b' }}>Todavia no hay atletas convocados.</Typography>}
          <TablePagination
            component="div"
            count={selectedAthletes.length}
            page={convocatoriaPage}
            onPageChange={(event, nextPage) => setConvocatoriaPage(nextPage)}
            rowsPerPage={convocatoriaRowsPerPage}
            onRowsPerPageChange={(event) => {
              setConvocatoriaRowsPerPage(Number(event.target.value));
              setConvocatoriaPage(0);
            }}
            rowsPerPageOptions={[5, 10, 25, 50]}
            labelRowsPerPage="Filas por página:"
            labelDisplayedRows={({ from, to, count }) => `${from}-${to} de ${count !== -1 ? count : `más de ${to}`}`}
            sx={{ borderTop: '1px solid #eef2f6', '& .MuiTablePagination-toolbar': { minHeight: 42 }, '& .MuiTablePagination-selectLabel, & .MuiTablePagination-displayedRows, & .MuiTablePagination-input': { fontSize: 10 } }}
          />
        </Box>
      </Box>

      <Dialog open={Boolean(athleteToConfirm)} onClose={() => setAthleteToConfirm(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: 17, fontWeight: 800 }}>Atleta en otro equipo</DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: 13, color: '#475569', lineHeight: 1.55 }}>
            {athleteToConfirm?.nombre_completo || 'Esta atleta'} ya está convocada en:
          </Typography>
          <Box component="ul" sx={{ my: 1.2, pl: 2.5, color: '#334155' }}>
            {(athleteToConfirm?.rosters_existentes || []).map((equipo, index) => (
              <Typography component="li" key={`${equipo}-${index}`} sx={{ fontSize: 12.5, mb: 0.5 }}>
                {equipo}
              </Typography>
            ))}
          </Box>
          <Typography sx={{ fontSize: 13, color: '#475569' }}>
            ¿Deseas convocarla también a este equipo?
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setAthleteToConfirm(null)} color="inherit" sx={{ textTransform: 'none' }}>
            Cancelar
          </Button>
          <Button
            variant="contained"
            onClick={() => {
              const athlete = athleteToConfirm;
              setAthleteToConfirm(null);
              updateRosterAthletes(athlete, true);
            }}
            sx={{ bgcolor: '#f97316', textTransform: 'none', '&:hover': { bgcolor: '#ea580c' } }}
          >
            Convocar también
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={notice.open} autoHideDuration={3000} onClose={() => setNotice((previous) => ({ ...previous, open: false }))} anchorOrigin={{ vertical: 'top', horizontal: 'center' }}>
        <Alert severity={notice.severity} variant="filled" onClose={() => setNotice((previous) => ({ ...previous, open: false }))}>{notice.message}</Alert>
      </Snackbar>
    </Box>
  );
}

export default RosterAtletasView;