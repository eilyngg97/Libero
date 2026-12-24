import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Rnd } from 'react-rnd';
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Alert,
  Autocomplete,
  Checkbox,
  FormControlLabel,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  Divider,
  IconButton,
  MenuItem,
  Paper,
  Snackbar,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography
} from '@mui/material';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import PersonAddAltOutlinedIcon from '@mui/icons-material/PersonAddAltOutlined';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { mediaUrl } from '../utils/mediaUrl';
import { hasPermission } from '../utils/permissions';
import useTenantCategorias, { combinarCategoriasTenant } from '../hooks/useTenantCategorias';
import RosterBeachNumbers from './RosterBeachNumbers';

const EMPTY_FIELDS = {
  titulo: '',
  subtitulo: '',
  texto_institucional: '',
  club: '',
  categoria: '',
  equipo: '',
  entrenador_principal: '',
  asistente: '',
  asistentes: []
};

const DOCUMENT_FOOTER = 'Documento generado por Apex - sistema deportivo 2026';

const COLUMN_DRAG_ACCESSIBILITY = {
  screenReaderInstructions: {
    draggable: 'Pulsa Espacio para seleccionar una columna, las flechas para moverla, Espacio para soltarla o Escape para cancelar.'
  },
  announcements: {
    onDragStart: ({ active }) => `Has seleccionado ${active.data.current.label}.`,
    onDragOver: ({ over }) => over ? `Nueva posición: ${over.data.current.sortable.index + 1}.` : 'Fuera de la lista.',
    onDragEnd: ({ active, over }) => over ? `${active.data.current.label} en la posición ${over.data.current.sortable.index + 1}.` : 'Movimiento cancelado.',
    onDragCancel: () => 'Movimiento cancelado.'
  }
};

const EMPTY_LOAN = {
  nombres: '',
  apellidos: '',
  cedula: '',
  fecha_nacimiento: '',
  numero_franela: '',
  representante: '',
  telefono: '',
  club_procedencia: '',
  fecha_prestamo: ''
};

const EMPTY_PLAYER_ORIGIN = {
  club_procedencia: '',
  fecha_cambio_prestamo: ''
};

function normalizeDocumentFields(fields = {}) {
  const asistentes = (Array.isArray(fields.asistentes) ? fields.asistentes : [fields.asistente])
    .map((value) => String(value || '').trim())
    .filter(Boolean);
  return { ...EMPTY_FIELDS, ...fields, asistente: asistentes[0] || '', asistentes };
}

function readTournamentColumns(config) {
  if (!config || !Array.isArray(config.disponibles) || !Array.isArray(config.visibles) || !Number.isSafeInteger(config.version)) {
    throw new Error('No se pudo cargar el formato de columnas. Actualiza el backend y recarga el editor.');
  }
  const keys = [...config.visibles, ...config.disponibles.map(column => column.key).filter(key => !config.visibles.includes(key))];
  return keys.map(key => ({ ...config.disponibles.find(column => column.key === key), visible: config.visibles.includes(key) }));
}

function formatRosterDate(value) {
  if (!value) return '';
  const [year, month, day] = String(value).substring(0, 10).split('-');
  return year && month && day ? `${day}/${month}/${year}` : '';
}

function compareRosterJerseyNumbers(leftPlayer, rightPlayer) {
  const leftValue = String(leftPlayer.numero_franela || '').trim();
  const rightValue = String(rightPlayer.numero_franela || '').trim();
  const leftNumber = Number(leftValue);
  const rightNumber = Number(rightValue);
  const leftIsNumeric = leftValue !== '' && Number.isFinite(leftNumber);
  const rightIsNumeric = rightValue !== '' && Number.isFinite(rightNumber);

  if (leftIsNumeric && rightIsNumeric) return leftNumber - rightNumber;
  if (leftIsNumeric) return -1;
  if (rightIsNumeric) return 1;
  return leftValue.localeCompare(rightValue, 'es', { numeric: true, sensitivity: 'base' });
}

function getRosterPlayers(roster) {
  const jugadoresDatos = new Map(
    (roster?.jugadores_datos || []).map((item) => [String(item?.alumno?._id || item?.alumno || ''), item])
  );
  const alumnos = (roster?.jugadores || []).map((player) => ({
    ...player,
    ...(roster.modalidad === 'playa' ? { numero_franela: jugadoresDatos.get(String(player._id))?.numero_franela || '' } : {}),
    rowType: 'alumno',
    jugadorDato: jugadoresDatos.get(String(player._id)) || null
  }));
  const prestamos = (roster?.prestamos || []).map((player) => ({ ...player, rowType: 'prestamo' }));
  return [...alumnos, ...prestamos].sort(compareRosterJerseyNumbers);
}

function SortableRosterColumn({ column, disabled, children }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: column.key, disabled, data: { label: column.label.replace(/\n/g, ' ') } });

  return (
    <Stack component="li" ref={setNodeRef} direction="row" alignItems="center" gap={0.5} sx={{
      border: '1px solid', borderColor: isDragging ? '#0B0F2A' : '#e2e8f0',
      borderRadius: 1.5, px: 1, py: 0.5, bgcolor: '#fff',
      position: 'relative', zIndex: isDragging ? 2 : 'auto',
      boxShadow: isDragging ? '0 8px 24px rgba(15, 23, 42, 0.14)' : 'none',
      transform: CSS.Transform.toString(transform), transition
    }}>
      {children}
      <Tooltip title="Arrastra para cambiar el orden">
        <span>
          <IconButton
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            size="small"
            disabled={disabled}
            aria-label={`Arrastrar ${column.label.replace(/\n/g, ' ')}`}
            sx={{ color: '#667085', cursor: isDragging ? 'grabbing' : 'grab', touchAction: 'none' }}
          >
            <DragIndicatorIcon sx={{ fontSize: 20 }} />
          </IconButton>
        </span>
      </Tooltip>
    </Stack>
  );
}

function RosterDocumentEditor() {
  const { torneoId, rosterId } = useParams();
  const navigate = useNavigate();
  const { categorias: categoriasTenant } = useTenantCategorias();
  const paperRef = useRef(null);
  const previewRef = useRef(null);
  const columnDragSensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const token = localStorage.getItem('token');
  const [roster, setRoster] = useState(null);
  const [template, setTemplate] = useState(null);
  const [entrenadores, setEntrenadores] = useState([]);
  const [documento, setDocumento] = useState({ incluir_fotos_cedula: false, logos_inicializados: false, campos: EMPTY_FIELDS, logos: [] });
  const [selectedLogo, setSelectedLogo] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [columnas, setColumnas] = useState([]);
  const [columnasPredeterminadas, setColumnasPredeterminadas] = useState([]);
  const [columnasGuardadas, setColumnasGuardadas] = useState([]);
  const [columnasVersion, setColumnasVersion] = useState(0);
  const [savingColumns, setSavingColumns] = useState(false);
  const canManageColumns = hasPermission('rosters.manage');
  const [uploading, setUploading] = useState(false);
  const [savingLoan, setSavingLoan] = useState(false);
  const [deletingLoan, setDeletingLoan] = useState('');
  const [loanToDelete, setLoanToDelete] = useState(null);
  const [editingLoan, setEditingLoan] = useState('');
  const [loanForm, setLoanForm] = useState(EMPTY_LOAN);
  const [loanFiles, setLoanFiles] = useState({ foto: null, foto_cedula: null });
  const [editingPlayerOrigin, setEditingPlayerOrigin] = useState('');
  const [savingPlayerOrigin, setSavingPlayerOrigin] = useState(false);
  const [playerOriginForm, setPlayerOriginForm] = useState(EMPTY_PLAYER_ORIGIN);
  const [paperScale, setPaperScale] = useState(1);
  const [notice, setNotice] = useState({ open: false, severity: 'success', message: '' });

  const authHeaders = useCallback((headers = {}) => ({
    ...headers,
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  }), [token]);

  const loadDocument = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`${process.env.REACT_APP_API_URL}/api/rosters/${rosterId}/documento`, {
        headers: authHeaders()
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || 'No se pudo cargar el documento');
      setColumnas(readTournamentColumns(data.columnas_torneo));
      setColumnasPredeterminadas(data.columnas_torneo.disponibles);
      setColumnasGuardadas(data.columnas_torneo.visibles);
      setColumnasVersion(data.columnas_torneo.version);
      setRoster(data.roster);
      setTemplate(data.template);
      setDocumento({
        incluir_fotos_cedula: data.roster?.documento?.incluir_fotos_cedula === true,
        logos_inicializados: data.roster?.documento?.logos_inicializados === true,
        campos: normalizeDocumentFields(data.roster?.documento?.campos),
        logos: data.roster?.documento?.logos || []
      });
    } catch (error) {
      setNotice({ open: true, severity: 'error', message: error.message });
    } finally {
      setLoading(false);
    }
  }, [authHeaders, rosterId]);

  useEffect(() => {
    loadDocument();
  }, [loadDocument]);

  useEffect(() => {
    let cancelled = false;
    const loadEntrenadores = async () => {
      try {
        const response = await fetch(`${process.env.REACT_APP_API_URL}/api/entrenadores`, {
          headers: authHeaders()
        });
        if (!response.ok) return;
        const data = await response.json();
        if (!cancelled) {
          setEntrenadores(Array.isArray(data) ? data : []);
        }
      } catch (_) {
        if (!cancelled) setEntrenadores([]);
      }
    };
    loadEntrenadores();
    return () => { cancelled = true; };
  }, [authHeaders]);

  useEffect(() => {
    if (!previewRef.current) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const availableWidth = Math.max(280, entry.contentRect.width - 4);
      setPaperScale(Math.min(1, availableWidth / 794));
    });
    observer.observe(previewRef.current);
    return () => observer.disconnect();
  }, [loading]);

  const updateField = (field, value) => {
    setDocumento((current) => ({
      ...current,
      campos: { ...current.campos, [field]: value }
    }));
  };

  const updateAssistant = (index, value) => {
    setDocumento((current) => {
      const asistentes = [...current.campos.asistentes];
      asistentes[index] = value;
      return { ...current, campos: { ...current.campos, asistente: asistentes[0] || '', asistentes } };
    });
  };

  const addAssistant = () => {
    setDocumento((current) => {
      return { ...current, campos: { ...current.campos, asistentes: [...current.campos.asistentes, ''] } };
    });
  };

  const removeAssistant = (index) => {
    setDocumento((current) => {
      const asistentes = current.campos.asistentes.filter((_, assistantIndex) => assistantIndex !== index);
      return { ...current, campos: { ...current.campos, asistente: asistentes[0] || '', asistentes } };
    });
  };

  const updateLogo = (logoId, changes) => {
    setDocumento((current) => ({
      ...current,
      logos: current.logos.map((logo) => ((logo._id || logo.url) === logoId ? { ...logo, ...changes } : logo))
    }));
  };

  const columnasVisibles = columnas.filter(column => column.visible);
  const columnasDirty = columnasVisibles.map(column => column.key).join('|') !== columnasGuardadas.join('|');

  const saveColumns = async () => {
    if (!columnasDirty) return true;
    if (!canManageColumns) {
      setNotice({ open: true, severity: 'error', message: 'No tienes permiso para modificar las columnas del torneo.' });
      return false;
    }
    setSavingColumns(true);
    try {
      const response = await fetch(`${process.env.REACT_APP_API_URL}/api/rosters/${rosterId}/columnas-torneo`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ visibles: columnasVisibles.map(column => column.key), version: columnasVersion })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || 'No se pudieron guardar las columnas del torneo');
      const next = readTournamentColumns(data.columnas_torneo);
      setColumnas(next);
      setColumnasGuardadas(data.columnas_torneo.visibles);
      setColumnasVersion(data.columnas_torneo.version);
      setNotice({ open: true, severity: 'success', message: 'Columnas guardadas para todos los rosters del torneo.' });
      return true;
    } catch (error) {
      setNotice({ open: true, severity: 'error', message: error.message });
      return false;
    } finally {
      setSavingColumns(false);
    }
  };

  const moveColumn = ({ active, over }) => {
    if (!over || active.id === over.id || !canManageColumns || saving || savingColumns) return;
    setColumnas(current => arrayMove(current, current.findIndex(column => column.key === active.id), current.findIndex(column => column.key === over.id)));
  };

  const saveDocument = async () => {
    setSaving(true);
    try {
      if (!(await saveColumns())) return false;
      const response = await fetch(`${process.env.REACT_APP_API_URL}/api/rosters/${rosterId}/documento`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ documento })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || 'No se pudo guardar el documento');
      setDocumento({
        incluir_fotos_cedula: data.documento.incluir_fotos_cedula === true,
        logos_inicializados: data.documento.logos_inicializados === true,
        campos: normalizeDocumentFields(data.documento.campos),
        logos: data.documento.logos || []
      });
      setNotice({ open: true, severity: 'success', message: 'Documento guardado.' });
      return true;
    } catch (error) {
      setNotice({ open: true, severity: 'error', message: error.message });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const uploadLogo = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (documento.logos.length >= 4) {
      setNotice({ open: true, severity: 'warning', message: 'El documento admite hasta cuatro logos.' });
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('logo', file);
      const response = await fetch(`${process.env.REACT_APP_API_URL}/api/rosters/${rosterId}/documento/logos`, {
        method: 'POST',
        headers: authHeaders(),
        body: formData
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || 'No se pudo subir el logo');
      setDocumento((current) => ({ ...current, logos: data.logos || [...current.logos, data.logo] }));
      setSelectedLogo(data.logo?._id || data.logo?.url || '');
    } catch (error) {
      setNotice({ open: true, severity: 'error', message: error.message });
    } finally {
      setUploading(false);
    }
  };

  const removeSelectedLogo = () => {
    if (!selectedLogo) return;
    setDocumento((current) => ({
      ...current,
      logos: current.logos.filter((logo) => (logo._id || logo.url) !== selectedLogo)
    }));
    setSelectedLogo('');
  };

  const updateLoanField = (field, value) => {
    setLoanForm((current) => ({ ...current, [field]: value }));
  };

  const resetLoanForm = () => {
    setEditingLoan('');
    setLoanForm(EMPTY_LOAN);
    setLoanFiles({ foto: null, foto_cedula: null });
  };

  const startEditingLoan = (prestamo) => {
    setEditingLoan(prestamo._id);
    setLoanForm({
      nombres: prestamo.nombres || '',
      apellidos: prestamo.apellidos || '',
      cedula: prestamo.cedula || '',
      fecha_nacimiento: prestamo.fecha_nacimiento ? String(prestamo.fecha_nacimiento).substring(0, 10) : '',
      numero_franela: prestamo.numero_franela || '',
      representante: prestamo.representante || '',
      telefono: prestamo.telefono || '',
      club_procedencia: prestamo.club_procedencia || '',
      fecha_prestamo: prestamo.fecha_prestamo ? String(prestamo.fecha_prestamo).substring(0, 10) : ''
    });
    setLoanFiles({ foto: null, foto_cedula: null });
  };

  const saveLoanPlayer = async () => {
    setSavingLoan(true);
    try {
      const formData = new FormData();
      Object.entries(loanForm).forEach(([field, value]) => formData.append(field, value));
      if (loanFiles.foto) formData.append('foto', loanFiles.foto);
      if (loanFiles.foto_cedula) formData.append('foto_cedula', loanFiles.foto_cedula);
      const endpoint = editingLoan
        ? `${process.env.REACT_APP_API_URL}/api/rosters/${rosterId}/prestamos/${editingLoan}`
        : `${process.env.REACT_APP_API_URL}/api/rosters/${rosterId}/prestamos`;
      const response = await fetch(endpoint, {
        method: editingLoan ? 'PATCH' : 'POST',
        headers: authHeaders(),
        body: formData
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || `No se pudo ${editingLoan ? 'actualizar' : 'agregar'} el préstamo`);
      setRoster((current) => ({
        ...current,
        prestamos: editingLoan
          ? (current?.prestamos || []).map((item) => item._id === editingLoan ? data.prestamo : item)
          : [...(current?.prestamos || []), data.prestamo]
      }));
      setNotice({ open: true, severity: 'success', message: editingLoan ? 'Atleta prestado actualizado.' : 'Atleta prestado agregado al roster.' });
      resetLoanForm();
    } catch (error) {
      setNotice({ open: true, severity: 'error', message: error.message });
    } finally {
      setSavingLoan(false);
    }
  };

  const removeLoanPlayer = async () => {
    const prestamoId = loanToDelete?._id;
    if (!prestamoId) return;
    setDeletingLoan(prestamoId);
    try {
      const response = await fetch(`${process.env.REACT_APP_API_URL}/api/rosters/${rosterId}/prestamos/${prestamoId}`, {
        method: 'DELETE',
        headers: authHeaders()
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || 'No se pudo quitar el préstamo');
      setRoster((current) => ({
        ...current,
        prestamos: (current?.prestamos || []).filter((item) => item._id !== prestamoId)
      }));
      if (editingLoan === prestamoId) resetLoanForm();
      setLoanToDelete(null);
      setNotice({ open: true, severity: 'success', message: 'Atleta prestado eliminado.' });
    } catch (error) {
      setNotice({ open: true, severity: 'error', message: error.message });
    } finally {
      setDeletingLoan('');
    }
  };

  const startEditingPlayerOrigin = (player) => {
    const jugadorDato = player.jugadorDato || {};
    setEditingPlayerOrigin(player._id);
    setPlayerOriginForm({
      club_procedencia: jugadorDato.club_procedencia || '',
      fecha_cambio_prestamo: jugadorDato.fecha_cambio_prestamo
        ? String(jugadorDato.fecha_cambio_prestamo).substring(0, 10)
        : ''
    });
  };

  const cancelEditingPlayerOrigin = () => {
    setEditingPlayerOrigin('');
    setPlayerOriginForm(EMPTY_PLAYER_ORIGIN);
  };

  const persistPlayerOrigin = async (payload, successMessage) => {
    if (!editingPlayerOrigin) return;
    const playerId = editingPlayerOrigin;
    setSavingPlayerOrigin(true);
    try {
      const response = await fetch(`${process.env.REACT_APP_API_URL}/api/rosters/${rosterId}/jugadores/${playerId}/procedencia`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || 'No se pudieron guardar los datos de procedencia');
      setRoster((current) => {
        const currentData = current?.jugadores_datos || [];
        const remaining = currentData.filter((item) => String(item?.alumno?._id || item?.alumno) !== playerId);
        return {
          ...current,
          jugadores_datos: data.jugador_dato ? [...remaining, data.jugador_dato] : remaining
        };
      });
      setNotice({ open: true, severity: 'success', message: successMessage });
      cancelEditingPlayerOrigin();
    } catch (error) {
      setNotice({ open: true, severity: 'error', message: error.message });
    } finally {
      setSavingPlayerOrigin(false);
    }
  };

  const savePlayerOrigin = () => persistPlayerOrigin(playerOriginForm, 'Datos de procedencia actualizados.');

  const clearPlayerOrigin = () => persistPlayerOrigin(
    EMPTY_PLAYER_ORIGIN,
    'Datos de procedencia eliminados.'
  );

  const download = async (format) => {
    try {
      const saved = await saveDocument();
      if (!saved) return;
      const response = await fetch(`${process.env.REACT_APP_API_URL}/api/rosters/${rosterId}/${format}`, {
        headers: authHeaders()
      });
      if (!response.ok) throw new Error(`No se pudo generar el ${format.toUpperCase()}`);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `roster-${rosterId}.${format}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setNotice({ open: true, severity: 'error', message: error.message });
    }
  };

  if (loading) {
    return <Box sx={{ display: 'grid', placeItems: 'center', minHeight: 360 }}><CircularProgress size={30} /></Box>;
  }
  if (!roster) {
    return <Alert severity="error" action={<Button color="inherit" onClick={loadDocument}>Reintentar</Button>}>{notice.message || 'No se pudo cargar el documento del roster.'}</Alert>;
  }

  const rosterPlayers = getRosterPlayers(roster);
  const inactivePlayers = rosterPlayers.filter((player) => (
    player.rowType === 'alumno' && (player.activo === false || player.dado_de_baja === true)
  ));
  const editingLoanData = (roster?.prestamos || []).find((item) => item._id === editingLoan);
  const cedulasDisponibles = rosterPlayers
    .map((player, index) => ({ player, rosterIndex: index }))
    .filter(({ player }) => Boolean(player.foto_cedula));
  const firstRosterPageSize = 10;
  const continuationRosterPageSize = 12;
  const rosterPages = [rosterPlayers.slice(0, firstRosterPageSize)];
  for (let index = firstRosterPageSize; index < rosterPlayers.length; index += continuationRosterPageSize) {
    rosterPages.push(rosterPlayers.slice(index, index + continuationRosterPageSize));
  }
  const hasRosterContinuation = rosterPages.length > 1;
  const playerTableBottom = 190 + 44 + (rosterPlayers.length * 77);
  const idCardRowHeight = 181;
  const receiptHeight = 44;
  const firstPageIdRows = hasRosterContinuation
    ? 0
    : Math.max(0, Math.floor((1123 - 38 - receiptHeight - playerTableBottom) / idCardRowHeight));
  const firstPageIdCount = firstPageIdRows * 2;
  const firstPageCedulas = documento.incluir_fotos_cedula
    ? cedulasDisponibles.slice(0, firstPageIdCount)
    : [];
  const lastRosterPagePlayerCount = rosterPages[rosterPages.length - 1].length;
  const lastRosterTableBottom = 28 + 44 + (lastRosterPagePlayerCount * 77);
  const lastRosterPageIdRows = hasRosterContinuation
    ? Math.max(0, Math.floor((1123 - 28 - receiptHeight - lastRosterTableBottom) / idCardRowHeight))
    : 0;
  const lastRosterPageIdCount = lastRosterPageIdRows * 2;
  const lastRosterPageCedulas = documento.incluir_fotos_cedula && hasRosterContinuation
    ? cedulasDisponibles.slice(firstPageIdCount, firstPageIdCount + lastRosterPageIdCount)
    : [];
  const remainingCedulas = documento.incluir_fotos_cedula
    ? cedulasDisponibles.slice(firstPageIdCount + lastRosterPageIdCount)
    : [];
  const cedulaPages = [];
  for (let index = 0; index < remainingCedulas.length; index += 8) {
    cedulaPages.push(remainingCedulas.slice(index, index + 8));
  }
  const rosterContinuationPages = rosterPages.slice(1);
  const extraPageCount = rosterContinuationPages.length + cedulaPages.length;
  const categoriasDisponibles = combinarCategoriasTenant(categoriasTenant, [documento.campos.categoria]);
  const receiptBlock = (
    <Box sx={{ mt: 2, fontFamily: 'Arial, sans-serif', fontSize: 10, fontWeight: 700, lineHeight: 1.6 }}>
      <Box sx={{ display: 'flex', alignItems: 'baseline' }}>
        <Box component="span" sx={{ whiteSpace: 'nowrap' }}>Recibido por:</Box>
        <Box sx={{ flex: 1, ml: 0.5, borderBottom: '1px solid #111' }} />
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'baseline' }}>
        <Box component="span" sx={{ whiteSpace: 'nowrap' }}>Fecha, lugar y hora:</Box>
        <Box sx={{ flex: 1, ml: 0.5, borderBottom: '1px solid #111' }} />
      </Box>
    </Box>
  );

  const pesoColumnas = columnasVisibles.reduce((sum, column) => sum + column.weight, 0);
  const renderRosterTable = (players, startIndex = 0, marginTop = 1.5) => (
    <Box component="table" sx={{ width: '100%', mt: marginTop, borderCollapse: 'collapse', tableLayout: 'fixed', fontFamily: 'Arial, sans-serif', fontSize: 9, '& th, & td': { border: '1px solid #252525', p: '4px', verticalAlign: 'middle' }, '& th': { bgcolor: '#5b9be6', color: '#111', fontWeight: 700, textAlign: 'center', lineHeight: 1.15 }, '& td': { height: 68 } }}>
      <colgroup>{columnasVisibles.map(column => <col key={column.key} style={{ width: `${column.weight * 100 / pesoColumnas}%` }} />)}</colgroup>
      <thead><tr>{columnasVisibles.map(column => <th key={column.key} style={{ whiteSpace: 'pre-line' }}>{column.label}</th>)}</tr></thead>
      <tbody>
        {players.map((player, index) => {
          const values = {
            nro: startIndex + index + 1,
            nombres: `${player.nombres || ''} ${player.apellidos || ''}`.trim(),
            cedula: player.cedula || '',
            fecha: formatRosterDate(player.fecha_nacimiento),
            franela: player.numero_franela || '',
            foto: player.foto ? <Box component="img" src={mediaUrl(player.foto)} alt={`${player.nombres || ''} ${player.apellidos || ''}`} sx={{ width: 64, maxWidth: '100%', height: 68, mx: 'auto', objectFit: 'contain', objectPosition: 'center', display: 'block' }} /> : null,
            representante: [
              player.rowType === 'prestamo'
                ? player.representante
                : `${player.representante?.nombres || ''} ${player.representante?.apellidos || ''}`.trim(),
              player.rowType === 'prestamo'
                ? player.telefono
                : player.representante?.telefono || player.telefono || ''
            ].filter(Boolean).join(' / '),
            procedencia: player.rowType === 'prestamo'
              ? [player.club_procedencia, formatRosterDate(player.fecha_prestamo)].filter(Boolean).join(' / ')
              : [player.jugadorDato?.club_procedencia, formatRosterDate(player.jugadorDato?.fecha_cambio_prestamo)].filter(Boolean).join(' / ')
          };
          return <tr key={`${player.rowType}-${player._id}`}>{columnasVisibles.map(column => <td key={column.key} style={{ textAlign: ['representante', 'procedencia'].includes(column.key) ? 'left' : 'center', fontWeight: ['nro', 'nombres'].includes(column.key) ? 700 : 400, ...(column.key === 'foto' ? { padding: 0 } : {}) }}>{values[column.key]}</td>)}</tr>;
        })}
      </tbody>
    </Box>
  );

  const sectionSx = {
    border: '1px solid #e5eaf1',
    borderRadius: '10px !important',
    bgcolor: '#fff',
    boxShadow: '0 4px 16px rgba(31, 42, 55, 0.04)',
    overflow: 'hidden',
    '&:before': { display: 'none' },
    '&.Mui-expanded': { margin: 0 }
  };
  const fieldSx = {
    '& .MuiInputLabel-root': { fontSize: 11, fontWeight: 800, color: '#667085', textTransform: 'uppercase' },
    '& .MuiOutlinedInput-root': {
      bgcolor: '#fbfcfe',
      borderRadius: 1.5,
      fontSize: 12,
      '& fieldset': { borderColor: '#e4e9f0' },
      '&:hover fieldset': { borderColor: '#b8c2d1' },
      '&.Mui-focused fieldset': { borderColor: '#d95f21' }
    }
  };

  return (
    <Box sx={{ minHeight: 'calc(100vh - 82px)', bgcolor: '#fff', mx: { xs: -2, md: -3 }, my: -2, p: { xs: 1.5, md: 2.25 } }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2, gap: 1.5, flexWrap: 'wrap' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Tooltip title="Volver a equipos">
            <IconButton onClick={() => navigate(`/torneos/${torneoId}/equipos`)} size="small" sx={{ bgcolor: '#fff', border: '1px solid #e2e8f0', borderRadius: 1.5 }}><ArrowBackIcon fontSize="small" /></IconButton>
          </Tooltip>
          <Box>
            <Typography sx={{ fontWeight: 800, fontSize: 19, color: '#172033', letterSpacing: 0 }}>Editor de roster</Typography>
            <Typography sx={{ fontSize: 11, color: '#7b8798' }}>{roster?.torneo?.nombre} · {roster?.grupo_competicion} · {roster?.categoria}</Typography>
          </Box>
        </Box>
        <Stack direction="row" spacing={0.8}>
          <Button size="small" variant="outlined" disabled={saving || savingColumns} startIcon={<DownloadOutlinedIcon />} onClick={() => download('doc')} sx={{ bgcolor: '#fff', borderColor: '#dfe5ec', color: '#344054', textTransform: 'none', fontWeight: 700 }}>DOC</Button>
          <Button size="small" variant="outlined" disabled={saving || savingColumns} startIcon={<PictureAsPdfOutlinedIcon />} onClick={() => download('pdf')} sx={{ bgcolor: '#fff', borderColor: '#dfe5ec', color: '#344054', textTransform: 'none', fontWeight: 700 }}>PDF</Button>
          <Button size="small" variant="contained" startIcon={saving ? <CircularProgress size={14} color="inherit" /> : <SaveOutlinedIcon />} disabled={saving || savingColumns} onClick={saveDocument} sx={{ px: 2, bgcolor: '#dc5f16', boxShadow: '0 5px 12px rgba(220, 95, 22, .24)', textTransform: 'none', fontWeight: 800, '&:hover': { bgcolor: '#bd4d0d' } }}>
            {saving ? 'Guardando...' : 'Guardar cambios'}
          </Button>
        </Stack>
      </Box>

      {inactivePlayers.length > 0 && (
        <Alert
          severity="warning"
          sx={{
            mb: 1.5, px: 1.5, py: 1.25, gap: 1,
            border: '1px solid #f5dcc7', borderLeft: '4px solid #dc5f16', borderRadius: 2.5,
            background: 'linear-gradient(120deg, #fff7ed 0%, #fffdfb 100%)',
            boxShadow: '0 4px 16px rgba(31, 42, 55, 0.04)',
            alignItems: 'center',
            '& .MuiAlert-icon': {
              m: 0, p: 0.75, bgcolor: '#ffedd5', color: '#c35414', borderRadius: 1.5, opacity: 1
            },
            '& .MuiAlert-message': { p: 0, minWidth: 0, width: '100%' }
          }}
        >
          <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, alignItems: { xs: 'flex-start', md: 'center' }, justifyContent: 'space-between', gap: 1 }}>
            <Box sx={{ minWidth: 0 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75 }}>
                <Typography component="div" sx={{ fontSize: 13, lineHeight: 1.4, fontWeight: 800, color: '#172033' }}>
                  {inactivePlayers.length === 1
                    ? 'Este roster contiene 1 atleta inactiva.'
                    : `Este roster contiene ${inactivePlayers.length} atletas inactivas.`}
                </Typography>
                {inactivePlayers.map((player) => (
                  <Chip
                    key={player._id}
                    label={`${player.nombres || ''} ${player.apellidos || ''}`.trim() || 'Sin nombre'}
                    size="small"
                    sx={{ maxWidth: '100%', height: 'auto', minHeight: 22, bgcolor: '#fff', color: '#9a4619', border: '1px solid #f0d2b8', fontSize: 11, fontWeight: 700, '& .MuiChip-label': { py: 0.2, whiteSpace: 'normal', overflowWrap: 'anywhere' } }}
                  />
                ))}
              </Box>
              <Typography component="div" sx={{ mt: 0.5, fontSize: 12, color: '#667085', lineHeight: 1.45 }}>
                Si guardas o descargas el documento, estas atletas seguirán incluidas. Revisa la convocatoria antes de utilizarlo.
              </Typography>
            </Box>
            <Button
              component={Link}
              to={`/torneos/${torneoId}/equipos/${rosterId}/atletas`}
              size="small"
              variant="outlined"
              endIcon={<ArrowForwardRoundedIcon />}
              sx={{ flexShrink: 0, bgcolor: '#fff', color: '#b54b12', borderColor: '#efc7a7', borderRadius: 1.5, px: 1.5, py: 0.5, textTransform: 'none', fontWeight: 800, '&:hover': { bgcolor: '#fff7ed', borderColor: '#dc5f16' } }}
            >
              Revisar convocatoria
            </Button>
          </Box>
        </Alert>
      )}

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(600px, 1.25fr) minmax(430px, .95fr)' }, gap: 2, alignItems: 'start' }}>
        <Paper ref={previewRef} elevation={0} sx={{ overflow: 'hidden', p: { xs: 1.5, md: 2.5 }, bgcolor: '#e7ecf6', border: '1px solid #dde4ef', borderRadius: 2.5, minHeight: 600 }}>
          <Box sx={{ position: 'relative', width: 794 * paperScale, height: (1123 + (extraPageCount * 1147)) * paperScale, mx: 'auto' }}>
            <Box
              ref={paperRef}
              onClick={() => setSelectedLogo('')}
              sx={{
                position: 'absolute', inset: 0, width: 794, height: 1123, bgcolor: '#fff', color: '#111',
                transform: `scale(${paperScale})`, transformOrigin: 'top left',
                boxShadow: '0 16px 45px rgba(35, 45, 55, .18)', overflow: 'hidden', fontFamily: 'Georgia, serif', p: '38px', boxSizing: 'border-box'
              }}
            >
            {documento.logos.map((logo, index) => {
              const id = logo._id || logo.url;
              return (
                <Rnd
                  key={id}
                  bounds="parent"
                  size={{ width: logo.width * 794, height: logo.height * 1123 }}
                  position={{ x: logo.x * 794, y: logo.y * 1123 }}
                  minWidth={36}
                  minHeight={28}
                  style={{ zIndex: logo.zIndex || index + 1, border: selectedLogo === id ? '2px solid #d95f21' : '1px dashed transparent' }}
                  onClick={(event) => { event.stopPropagation(); setSelectedLogo(id); }}
                  onDragStop={(event, position) => updateLogo(id, { x: position.x / 794, y: position.y / 1123 })}
                  onResizeStop={(event, direction, ref, delta, position) => updateLogo(id, {
                    width: ref.offsetWidth / 794,
                    height: ref.offsetHeight / 1123,
                    x: position.x / 794,
                    y: position.y / 1123
                  })}
                >
                  <Box component="img" src={mediaUrl(logo.url)} alt={`Logo ${index + 1}`} sx={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', userSelect: 'none', pointerEvents: 'none' }} />
                </Rnd>
              );
            })}

            <Box sx={{ width: '54%', minHeight: 74, mx: 'auto', textAlign: 'center', pt: 1, position: 'relative', zIndex: 5 }}>
              <Typography sx={{ fontFamily: 'Arial, sans-serif', fontSize: 9, fontWeight: 400, lineHeight: 1.2, letterSpacing: 0, whiteSpace: 'pre-line' }}>{documento.campos.texto_institucional}</Typography>
              {documento.campos.titulo && <Typography sx={{ mt: 2.2, fontFamily: 'Arial, sans-serif', fontSize: 18, fontWeight: 700, letterSpacing: 0 }}>{documento.campos.titulo}</Typography>}
              {documento.campos.subtitulo && <Typography sx={{ fontFamily: 'Arial, sans-serif', fontSize: 13, fontWeight: 700, letterSpacing: 0 }}>{documento.campos.subtitulo}</Typography>}
            </Box>

            <Box sx={{ mt: 2.5, fontFamily: 'Arial, sans-serif', fontSize: 11, fontWeight: 700, lineHeight: 2 }}>
              <Box sx={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                {template?.club_label || 'CLUB'}: {documento.campos.club || '________________'} &nbsp;&nbsp;
                {template?.categoria_label || 'CATEGORIA'}: {documento.campos.categoria} ({roster?.sexo || ''}) &nbsp;&nbsp;
                {template?.equipo_label || 'GRUPO'}: {documento.campos.equipo}
              </Box>
              <Box sx={{ mt: 0.75, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                {template?.entrenador_principal_label || 'ENTRENADOR'}: {documento.campos.entrenador_principal || '________________'} &nbsp;&nbsp;
                {template?.asistente_label || 'ASISTENTE'}: {documento.campos.asistentes.filter(Boolean).join(', ') || '________________'}
              </Box>
            </Box>

            {renderRosterTable(rosterPages[0])}
            {firstPageCedulas.length > 0 && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gridAutoRows: idCardRowHeight, borderLeft: '1px solid #444' }}>
                {firstPageCedulas.map(({ player, rosterIndex }) => (
                  <Box key={`${player.rowType}-${player._id}`} sx={{ borderRight: '1px solid #444', borderBottom: '1px solid #444', display: 'grid', gridTemplateRows: '25px 155px', minWidth: 0, minHeight: 0, overflow: 'hidden' }}>
                    <Typography sx={{ fontFamily: 'Arial, sans-serif', fontSize: 10, lineHeight: '24px', fontWeight: 700, textAlign: 'center', borderBottom: '1px solid #444' }}>
                      CÉDULA {rosterIndex + 1}
                    </Typography>
                    <Box component="img" src={mediaUrl(player.foto_cedula)} alt={`Cédula de ${player.nombres || 'atleta'}`} sx={{ width: '100%', height: 155, minHeight: 0, objectFit: 'contain', display: 'block' }} />
                  </Box>
                ))}
              </Box>
            )}
            {extraPageCount === 0 && receiptBlock}
            <Typography sx={{ position: 'absolute', bottom: 12, left: 38, right: 38, fontFamily: 'Arial, sans-serif', fontSize: 9.33, lineHeight: 1, color: '#555', textAlign: 'center' }}>
              {DOCUMENT_FOOTER}
            </Typography>
            </Box>
            {rosterContinuationPages.map((pagePlayers, pageIndex) => (
              <Box
                key={`roster-${pageIndex}`}
                sx={{
                  position: 'absolute', left: 0, top: (1147 * (pageIndex + 1)) * paperScale,
                  width: 794, height: 1123, bgcolor: '#fff', color: '#111',
                  transform: `scale(${paperScale})`, transformOrigin: 'top left',
                  boxShadow: '0 16px 45px rgba(35, 45, 55, .18)', p: '28px', boxSizing: 'border-box', overflow: 'hidden'
                }}
              >
                {renderRosterTable(pagePlayers, firstRosterPageSize + (pageIndex * continuationRosterPageSize), 0)}
                {pageIndex === rosterContinuationPages.length - 1 && lastRosterPageCedulas.length > 0 && (
                  <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gridAutoRows: idCardRowHeight, borderLeft: '1px solid #444' }}>
                    {lastRosterPageCedulas.map(({ player, rosterIndex }) => (
                      <Box key={`${player.rowType}-${player._id}`} sx={{ borderRight: '1px solid #444', borderBottom: '1px solid #444', display: 'grid', gridTemplateRows: '25px 155px', minWidth: 0, minHeight: 0, overflow: 'hidden' }}>
                        <Typography sx={{ fontFamily: 'Arial, sans-serif', fontSize: 10, lineHeight: '24px', fontWeight: 700, textAlign: 'center', borderBottom: '1px solid #444' }}>
                          CÉDULA {rosterIndex + 1}
                        </Typography>
                        <Box component="img" src={mediaUrl(player.foto_cedula)} alt={`Cédula de ${player.nombres || 'atleta'}`} sx={{ width: '100%', height: 155, minHeight: 0, objectFit: 'contain', display: 'block' }} />
                      </Box>
                    ))}
                  </Box>
                )}
                {pageIndex === rosterContinuationPages.length - 1 && cedulaPages.length === 0 && receiptBlock}
                <Typography sx={{ position: 'absolute', bottom: 12, left: 28, right: 28, fontFamily: 'Arial, sans-serif', fontSize: 9.33, lineHeight: 1, color: '#555', textAlign: 'center' }}>
                  {DOCUMENT_FOOTER}
                </Typography>
              </Box>
            ))}
            {cedulaPages.map((pageCedulas, pageIndex) => (
              <Box
                key={`cedulas-${pageIndex}`}
                sx={{
                  position: 'absolute', left: 0, top: (1147 * (rosterPages.length + pageIndex)) * paperScale,
                  width: 794, height: 1123, bgcolor: '#fff', color: '#111',
                  transform: `scale(${paperScale})`, transformOrigin: 'top left',
                  boxShadow: '0 16px 45px rgba(35, 45, 55, .18)', p: '28px', boxSizing: 'border-box', overflow: 'hidden'
                }}
              >
                <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gridAutoRows: idCardRowHeight, borderTop: '1px solid #444', borderLeft: '1px solid #444' }}>
                  {pageCedulas.map(({ player, rosterIndex }) => (
                    <Box key={`${player.rowType}-${player._id}`} sx={{ borderRight: '1px solid #444', borderBottom: '1px solid #444', display: 'grid', gridTemplateRows: '25px 155px', minWidth: 0, minHeight: 0, overflow: 'hidden' }}>
                      <Typography sx={{ fontFamily: 'Arial, sans-serif', fontSize: 10, lineHeight: '24px', fontWeight: 700, textAlign: 'center', borderBottom: '1px solid #444' }}>
                        CÉDULA {rosterIndex + 1}
                      </Typography>
                      <Box component="img" src={mediaUrl(player.foto_cedula)} alt={`Cédula de ${player.nombres || 'atleta'}`} sx={{ width: '100%', height: 155, minHeight: 0, objectFit: 'contain', display: 'block' }} />
                    </Box>
                  ))}
                </Box>
                {pageIndex === cedulaPages.length - 1 && receiptBlock}
                <Typography sx={{ position: 'absolute', bottom: 12, left: 28, right: 28, fontFamily: 'Arial, sans-serif', fontSize: 9.33, lineHeight: 1, color: '#555', textAlign: 'center' }}>
                  {DOCUMENT_FOOTER}
                </Typography>
              </Box>
            ))}
          </Box>
        </Paper>

        <Stack component="aside" spacing={1.25} sx={{ position: { lg: 'sticky' }, top: 16 }}>
          <Accordion defaultExpanded disableGutters sx={sectionSx}>
            <AccordionSummary expandIcon={<ExpandMoreRoundedIcon />}><Box><Typography sx={{ fontWeight: 800, fontSize: 14, color: '#253047' }}>Columnas del torneo</Typography><Typography sx={{ fontSize: 11, color: '#667085' }}>Formato compartido por todos sus equipos</Typography></Box></AccordionSummary>
            <AccordionDetails sx={{ px: 2 }}>
              <Typography sx={{ fontSize: 12, color: '#667085', mb: 1.5 }}>Muestra u oculta columnas y arrastra el icono de puntos para ordenarlas. Al guardar se aplica a todos los rosters de este torneo, incluidos DOC y PDF. Ocultar no elimina datos.</Typography>
              <DndContext sensors={columnDragSensors} collisionDetection={closestCenter} onDragEnd={moveColumn} accessibility={COLUMN_DRAG_ACCESSIBILITY}>
                <SortableContext items={columnas.map(column => column.key)} strategy={verticalListSortingStrategy}>
                  <Stack component="ul" aria-label="Columnas del torneo" sx={{ listStyle: 'none', m: 0, p: 0 }} gap={0.75}>
                    {columnas.map(column => <SortableRosterColumn key={column.key} column={column} disabled={!canManageColumns || saving || savingColumns}>
                      <FormControlLabel sx={{ m: 0, minWidth: 0, flex: 1, '& .MuiFormControlLabel-label': { fontSize: 12, overflowWrap: 'anywhere' } }} label={column.label} control={<Checkbox size="small" checked={column.visible} disabled={!canManageColumns || saving || savingColumns || (column.visible && columnasVisibles.length === 1)} onChange={(_, checked) => setColumnas(current => current.map(item => item.key === column.key ? { ...item, visible: checked } : item))} sx={{ color: '#98a2b3', '&.Mui-checked': { color: '#dc5f16' } }} />} />
                    </SortableRosterColumn>)}
                  </Stack>
                </SortableContext>
              </DndContext>
              <Stack direction="row" flexWrap="wrap" gap={1} mt={1.5}>
                <Button size="small" disabled={!canManageColumns || saving || savingColumns} onClick={() => setColumnas(columnasPredeterminadas.map(column => ({ ...column, visible: true })))} sx={{ color: '#475467' }}>Restablecer formato original</Button>
                <Button size="small" variant="contained" disableElevation disabled={!canManageColumns || saving || savingColumns || !columnasDirty} onClick={saveColumns} sx={{ bgcolor: '#0B0F2A', '&:hover': { bgcolor: '#131A47' } }}>{savingColumns ? 'Guardando...' : 'Guardar columnas del torneo'}</Button>
              </Stack>
              {columnasDirty && <Typography sx={{ color: '#9a3412', fontSize: 12, mt: 1 }}>Hay cambios de columnas sin guardar.</Typography>}
            </AccordionDetails>
          </Accordion>
          {roster?.modalidad === 'playa' && <RosterBeachNumbers roster={roster} onSaved={(actualizado) => setRoster((prev) => ({
            ...prev, jugadores_datos: actualizado.jugadores_datos, prestamos: actualizado.prestamos, __v: actualizado.__v
          }))} />}
          <Accordion defaultExpanded disableGutters sx={sectionSx}>
            <AccordionSummary expandIcon={<ExpandMoreRoundedIcon sx={{ color: '#7b8798' }} />} sx={{ minHeight: 58, px: 2, '& .MuiAccordionSummary-content': { my: 1.2 } }}>
              <Box>
                <Typography sx={{ fontWeight: 800, fontSize: 14, color: '#253047' }}>Contenido del documento</Typography>
                <Typography sx={{ fontSize: 10.5, color: '#8a96a8', mt: 0.2 }}>Club, categoría, grupo y entrenador</Typography>
              </Box>
            </AccordionSummary>
            <AccordionDetails sx={{ px: 2, pt: 0, pb: 2 }}>
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.2 }}>
                <TextField label="Título" placeholder="ROSTER" value={documento.campos.titulo} onChange={(event) => updateField('titulo', event.target.value)} size="small" sx={{ ...fieldSx, gridColumn: '1 / -1' }} />
                <TextField label="Subtítulo" placeholder="Nombre de la liga o torneo" value={documento.campos.subtitulo} onChange={(event) => updateField('subtitulo', event.target.value)} size="small" sx={{ ...fieldSx, gridColumn: '1 / -1' }} />
                <TextField label="Texto institucional" value={documento.campos.texto_institucional} onChange={(event) => updateField('texto_institucional', event.target.value)} size="small" multiline minRows={3} sx={{ ...fieldSx, gridColumn: '1 / -1', '& textarea': { fontFamily: 'Arial, sans-serif', letterSpacing: 0 } }} />
                <TextField label="Club" placeholder="Nombre del club" value={documento.campos.club} onChange={(event) => updateField('club', event.target.value)} size="small" sx={{ ...fieldSx, gridColumn: '1 / -1' }} />
                <TextField select label="Categoría" value={documento.campos.categoria} onChange={(event) => updateField('categoria', event.target.value)} size="small" sx={fieldSx}>
                  {categoriasDisponibles.map((categoria) => (
                    <MenuItem key={categoria} value={categoria}>{categoria}</MenuItem>
                  ))}
                </TextField>
                <TextField label="Grupo" value={documento.campos.equipo} onChange={(event) => updateField('equipo', event.target.value)} size="small" sx={fieldSx} />
                <Autocomplete
                  freeSolo
                  options={entrenadores}
                  getOptionLabel={(option) => {
                    if (typeof option === 'string') return option;
                    return `${option.nombre || option.nombres || ''} ${option.apellido || option.apellidos || ''}`.trim();
                  }}
                  value={documento.campos.entrenador_principal || ''}
                  inputValue={documento.campos.entrenador_principal || ''}
                  onInputChange={(event, value) => updateField('entrenador_principal', value)}
                  onChange={(event, value) => {
                    const nombre = typeof value === 'string'
                      ? value
                      : value
                        ? `${value.nombre || value.nombres || ''} ${value.apellido || value.apellidos || ''}`.trim()
                        : '';
                    updateField('entrenador_principal', nombre);
                  }}
                  isOptionEqualToValue={(option, value) => (
                    typeof value === 'string'
                      ? `${option.nombre || option.nombres || ''} ${option.apellido || option.apellidos || ''}`.trim() === value
                      : String(option._id) === String(value?._id)
                  )}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Entrenador principal"
                      placeholder={entrenadores.length ? 'Seleccionar o escribir nombre' : 'Nombre y apellido'}
                      size="small"
                      sx={{ ...fieldSx, gridColumn: '1 / -1' }}
                    />
                  )}
                />
              </Box>
            </AccordionDetails>
          </Accordion>

          <Accordion disableGutters sx={{ ...sectionSx, order: 1 }}>
            <AccordionSummary expandIcon={<ExpandMoreRoundedIcon sx={{ color: '#7b8798' }} />} sx={{ minHeight: 54, px: 2 }}>
              <Stack direction="row" spacing={1} alignItems="center">
                <PersonAddAltOutlinedIcon sx={{ color: '#dc5f16', fontSize: 20 }} />
                <Box>
                  <Typography sx={{ fontWeight: 800, fontSize: 14, color: '#253047' }}>Préstamos</Typography>
                  <Typography sx={{ fontSize: 10.5, color: '#8a96a8', mt: 0.2 }}>Atletas de otros clubes</Typography>
                </Box>
                <Chip label={(roster?.prestamos || []).length} size="small" sx={{ height: 20, bgcolor: '#fff2e8', color: '#b54708', fontSize: 10, fontWeight: 800 }} />
              </Stack>
            </AccordionSummary>
            <AccordionDetails sx={{ px: 2, pt: 0, pb: 2 }}>
              {(roster?.prestamos || []).length > 0 && (
                <Stack spacing={0.8} sx={{ mb: 1.5 }}>
                  {(roster.prestamos || []).map((prestamo, index) => (
                    <Box key={prestamo._id} sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 1, bgcolor: editingLoan === prestamo._id ? '#fff7ed' : '#fafbfc', border: `1px solid ${editingLoan === prestamo._id ? '#fdba74' : '#e8ecf2'}`, borderRadius: 1.5 }}>
                      <Box sx={{ width: 26, height: 26, display: 'grid', placeItems: 'center', bgcolor: '#fff2e8', color: '#b54708', borderRadius: 1, fontSize: 11, fontWeight: 800 }}>{index + 1}</Box>
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography noWrap sx={{ fontSize: 11.5, fontWeight: 800, color: '#344054' }}>{`${prestamo.nombres || ''} ${prestamo.apellidos || ''}`.trim() || 'Atleta sin nombre'}</Typography>
                        <Typography noWrap sx={{ fontSize: 10, color: '#98a2b3' }}>{prestamo.club_procedencia || 'Club no indicado'}</Typography>
                      </Box>
                      <Tooltip title="Editar préstamo">
                        <IconButton size="small" disabled={savingLoan || deletingLoan === prestamo._id} onClick={() => startEditingLoan(prestamo)} aria-label="Editar atleta prestado" sx={{ color: editingLoan === prestamo._id ? '#dc5f16' : '#667085' }}>
                          <EditOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Quitar préstamo">
                        <IconButton size="small" disabled={deletingLoan === prestamo._id} onClick={() => setLoanToDelete(prestamo)} aria-label="Quitar atleta prestado" sx={{ color: '#98a2b3' }}>
                          {deletingLoan === prestamo._id ? <CircularProgress size={16} /> : <DeleteOutlineIcon fontSize="small" />}
                        </IconButton>
                      </Tooltip>
                    </Box>
                  ))}
                </Stack>
              )}
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
                <TextField label="Nombres" value={loanForm.nombres} onChange={(event) => updateLoanField('nombres', event.target.value)} size="small" sx={fieldSx} />
                <TextField label="Apellidos" value={loanForm.apellidos} onChange={(event) => updateLoanField('apellidos', event.target.value)} size="small" sx={fieldSx} />
                <TextField label="Cédula" value={loanForm.cedula} onChange={(event) => updateLoanField('cedula', event.target.value)} size="small" sx={fieldSx} />
                <TextField label="Fecha de nacimiento" type="date" value={loanForm.fecha_nacimiento} onChange={(event) => updateLoanField('fecha_nacimiento', event.target.value)} size="small" InputLabelProps={{ shrink: true }} sx={fieldSx} />
                <TextField select={roster?.modalidad === 'playa'} label="Número de franela" value={loanForm.numero_franela}
                  onChange={(event) => updateLoanField('numero_franela', event.target.value)} size="small" sx={fieldSx}
                  helperText={roster?.modalidad === 'playa' ? 'Solo para este equipo. Usa la numeración de playa para intercambiar números.' : ''}>
                  {roster?.modalidad === 'playa' && [
                    <MenuItem key="automatico" value="">Asignar automáticamente</MenuItem>,
                    ...Array.from({ length: roster.cantidad_atletas }, (_, index) => <MenuItem key={index + 1} value={String(index + 1)}>{index + 1}</MenuItem>)
                  ]}
                </TextField>
                <TextField label="TELÉFONO REPRESENTANTE" value={loanForm.telefono} onChange={(event) => updateLoanField('telefono', event.target.value)} size="small" sx={fieldSx} />
                <TextField label="NOMBRE Y APELLIDO REPRESENTANTE" value={loanForm.representante} onChange={(event) => updateLoanField('representante', event.target.value)} size="small" sx={{ ...fieldSx, gridColumn: '1 / -1' }} />
                <TextField label="Club de procedencia" value={loanForm.club_procedencia} onChange={(event) => updateLoanField('club_procedencia', event.target.value)} size="small" sx={fieldSx} />
                <TextField label="Fecha de cambio o préstamo" type="date" value={loanForm.fecha_prestamo} onChange={(event) => updateLoanField('fecha_prestamo', event.target.value)} size="small" InputLabelProps={{ shrink: true }} sx={fieldSx} />
                <Button component="label" variant="outlined" startIcon={<ImageOutlinedIcon />} sx={{ borderColor: '#dfe5ec', color: '#475467', textTransform: 'none', fontSize: 11, overflow: 'hidden' }}>
                  {loanFiles.foto?.name || (editingLoanData?.foto ? 'Conservar foto actual' : 'Foto del atleta')}
                  <input hidden type="file" accept="image/*" onChange={(event) => setLoanFiles((current) => ({ ...current, foto: event.target.files?.[0] || null }))} />
                </Button>
                <Button component="label" variant="outlined" startIcon={<ImageOutlinedIcon />} sx={{ borderColor: '#dfe5ec', color: '#475467', textTransform: 'none', fontSize: 11, overflow: 'hidden' }}>
                  {loanFiles.foto_cedula?.name || (editingLoanData?.foto_cedula ? 'Conservar cédula actual' : 'Foto de cédula')}
                  <input hidden type="file" accept="image/*" onChange={(event) => setLoanFiles((current) => ({ ...current, foto_cedula: event.target.files?.[0] || null }))} />
                </Button>
                <Box sx={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: editingLoan ? { xs: '1fr', sm: 'minmax(0, 1.6fr) minmax(132px, .8fr)' } : '1fr', gap: 0.8 }}>
                  <Button size="small" onClick={saveLoanPlayer} disabled={savingLoan} variant="contained" startIcon={savingLoan ? <CircularProgress size={14} color="inherit" /> : editingLoan ? <SaveOutlinedIcon /> : <PersonAddAltOutlinedIcon />} sx={{ height: 38, px: 2, bgcolor: '#dc5f16', textTransform: 'none', fontWeight: 800, boxShadow: 'none', '&:hover': { bgcolor: '#bd4d0d', boxShadow: 'none' } }}>
                    {savingLoan ? 'Guardando...' : editingLoan ? 'Guardar cambios' : 'Agregar atleta prestado'}
                  </Button>
                  {editingLoan && (
                    <Button size="small" onClick={resetLoanForm} disabled={savingLoan} variant="outlined" sx={{ height: 38, px: 2, borderColor: '#d0d5dd', color: '#475467', textTransform: 'none', fontWeight: 700, whiteSpace: 'nowrap' }}>
                      Cancelar edición
                    </Button>
                  )}
                </Box>
                <Typography sx={{ gridColumn: '1 / -1', fontSize: 10, color: '#98a2b3', textAlign: 'center' }}>Todos los campos son opcionales.</Typography>
              </Box>
            </AccordionDetails>
          </Accordion>

          <Accordion defaultExpanded disableGutters sx={sectionSx}>
            <AccordionSummary expandIcon={<ExpandMoreRoundedIcon sx={{ color: '#7b8798' }} />} sx={{ minHeight: 54, px: 2 }}>
              <Stack direction="row" spacing={1} alignItems="center">
                <Typography sx={{ fontWeight: 800, fontSize: 14, color: '#253047' }}>Asistentes</Typography>
                <Chip label={documento.campos.asistentes.length} size="small" sx={{ height: 20, bgcolor: '#eef2ff', color: '#667085', fontSize: 10, fontWeight: 700 }} />
              </Stack>
            </AccordionSummary>
            <AccordionDetails sx={{ px: 2, pt: 0, pb: 2 }}>
              <Typography sx={{ fontSize: 10.5, color: '#98a2b3', mb: 1.2 }}>Los asistentes técnicos aparecerán en este orden.</Typography>
              <Stack spacing={0.9}>
                {documento.campos.asistentes.map((asistente, index) => (
                  <Stack key={`assistant-${index}`} direction="row" spacing={0.8} alignItems="center">
                    <Box sx={{ width: 24, height: 24, flex: '0 0 auto', display: 'grid', placeItems: 'center', borderRadius: 1, bgcolor: '#172033', color: '#fff', fontSize: 11, fontWeight: 800 }}>{index + 1}</Box>
                    <Autocomplete
                      freeSolo
                      fullWidth
                      options={entrenadores}
                      getOptionLabel={(option) => {
                        if (typeof option === 'string') return option;
                        return `${option.nombre || option.nombres || ''} ${option.apellido || option.apellidos || ''}`.trim();
                      }}
                      value={asistente}
                      inputValue={asistente}
                      onInputChange={(event, value) => updateAssistant(index, value)}
                      onChange={(event, value) => {
                        const nombre = typeof value === 'string'
                          ? value
                          : value
                            ? `${value.nombre || value.nombres || ''} ${value.apellido || value.apellidos || ''}`.trim()
                            : '';
                        updateAssistant(index, nombre);
                      }}
                      isOptionEqualToValue={(option, value) => (
                        typeof value === 'string'
                          ? `${option.nombre || option.nombres || ''} ${option.apellido || option.apellidos || ''}`.trim() === value
                          : String(option._id) === String(value?._id)
                      )}
                      renderInput={(params) => (
                        <TextField
                          {...params}
                          fullWidth
                          placeholder={entrenadores.length ? 'Seleccionar o escribir nombre' : 'Nombre del asistente'}
                          size="small"
                          sx={fieldSx}
                          inputProps={{ ...params.inputProps, 'aria-label': `Asistente ${index + 1}` }}
                        />
                      )}
                    />
                    <Tooltip title="Quitar asistente">
                      <IconButton size="small" onClick={() => removeAssistant(index)} aria-label={`Quitar asistente ${index + 1}`} sx={{ border: '1px solid #e4e9f0', borderRadius: 1.2, color: '#98a2b3' }}><CloseRoundedIcon fontSize="small" /></IconButton>
                    </Tooltip>
                  </Stack>
                ))}
                <Button fullWidth variant="outlined" startIcon={<AddRoundedIcon />} onClick={addAssistant} sx={{ borderColor: '#e4e9f0', color: '#475467', textTransform: 'none', fontWeight: 700, borderStyle: 'dashed' }}>
                  Agregar asistente
                </Button>
              </Stack>
            </AccordionDetails>
          </Accordion>

          <Accordion defaultExpanded disableGutters sx={sectionSx}>
            <AccordionSummary expandIcon={<ExpandMoreRoundedIcon sx={{ color: '#7b8798' }} />} sx={{ minHeight: 54, px: 2 }}>
              <Box>
                <Typography sx={{ fontWeight: 800, fontSize: 14, color: '#253047' }}>Opciones de la hoja</Typography>
                <Typography sx={{ fontSize: 10.5, color: '#8a96a8', mt: 0.2 }}>Cédulas y logos del documento</Typography>
              </Box>
            </AccordionSummary>
            <AccordionDetails sx={{ px: 2, pt: 0, pb: 2 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
                <Box>
                  <Typography sx={{ fontSize: 12, fontWeight: 800, color: '#344054' }}>Incluir fotos de cédulas</Typography>
                  <Typography sx={{ fontSize: 10.5, color: '#98a2b3' }}>{cedulasDisponibles.length} de {rosterPlayers.length} atletas tienen cédula registrada.</Typography>
                </Box>
                <Switch checked={documento.incluir_fotos_cedula} onChange={(event) => setDocumento((current) => ({ ...current, incluir_fotos_cedula: event.target.checked }))} sx={{ '& .MuiSwitch-switchBase.Mui-checked': { color: '#dc5f16' }, '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { bgcolor: '#dc5f16' } }} />
              </Box>
              <Divider sx={{ my: 1.5, borderColor: '#edf0f4' }} />
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                <Typography sx={{ fontSize: 12, fontWeight: 800, color: '#344054' }}>Logos</Typography>
                <Chip label={`${documento.logos.length} / 4`} size="small" sx={{ height: 20, fontSize: 10, fontWeight: 800 }} />
              </Box>
              <Typography sx={{ fontSize: 10.5, color: '#98a2b3', mb: 1.2 }}>Selecciona un logo para quitarlo o ajústalo directamente sobre la hoja.</Typography>
              {documento.logos.length > 0 && (
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 0.8, mb: 1.2 }}>
                  {documento.logos.map((logo, index) => {
                    const logoId = logo._id || logo.url;
                    const isSelected = selectedLogo === logoId;
                    return (
                      <Tooltip key={logoId} title={`Logo ${index + 1}`}>
                        <Box onClick={() => setSelectedLogo(logoId)} sx={{ height: 58, border: `2px solid ${isSelected ? '#dc5f16' : '#e5eaf1'}`, borderRadius: 1.5, bgcolor: '#fafbfc', p: 0.6, cursor: 'pointer', transition: 'border-color .15s ease', '&:hover': { borderColor: isSelected ? '#dc5f16' : '#b8c2d1' } }}>
                          <Box component="img" src={mediaUrl(logo.url)} alt={`Logo ${index + 1}`} sx={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
                        </Box>
                      </Tooltip>
                    );
                  })}
                </Box>
              )}
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={0.8}>
                <Button component="label" fullWidth variant="outlined" startIcon={uploading ? <CircularProgress size={15} /> : <ImageOutlinedIcon />} disabled={uploading || documento.logos.length >= 4} sx={{ borderColor: '#dfe5ec', color: '#475467', textTransform: 'none', fontWeight: 700 }}>
                  Agregar logo
                  <input hidden type="file" accept="image/*" onChange={uploadLogo} />
                </Button>
                <Button fullWidth variant="outlined" startIcon={<DeleteOutlineIcon />} disabled={!selectedLogo} onClick={removeSelectedLogo} sx={{ borderColor: '#dfe5ec', color: '#667085', textTransform: 'none', fontWeight: 700 }}>
                  Quitar logo
                </Button>
              </Stack>
            </AccordionDetails>
          </Accordion>

          <Accordion disableGutters sx={sectionSx}>
            <AccordionSummary expandIcon={<ExpandMoreRoundedIcon sx={{ color: '#7b8798' }} />} sx={{ minHeight: 54, px: 2 }}>
              <Box>
                <Typography sx={{ fontWeight: 800, fontSize: 14, color: '#253047' }}>Datos de procedencia</Typography>
                <Typography sx={{ fontSize: 10.5, color: '#8a96a8', mt: 0.2 }}>Club y fecha para atletas de la academia</Typography>
              </Box>
            </AccordionSummary>
            <AccordionDetails sx={{ px: 2, pt: 0, pb: 2 }}>
              <Stack spacing={0.8}>
                {rosterPlayers.filter((player) => player.rowType === 'alumno').map((player) => {
                  const isEditing = editingPlayerOrigin === player._id;
                  const originSummary = [player.jugadorDato?.club_procedencia, formatRosterDate(player.jugadorDato?.fecha_cambio_prestamo)].filter(Boolean).join(' · ');
                  return (
                    <Box key={player._id} sx={{ p: 1, bgcolor: isEditing ? '#fff7ed' : '#fafbfc', border: `1px solid ${isEditing ? '#fdba74' : '#e8ecf2'}`, borderRadius: 1.5 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Box sx={{ minWidth: 0, flex: 1 }}>
                          <Typography noWrap sx={{ fontSize: 11.5, fontWeight: 800, color: '#344054' }}>{`${player.nombres || ''} ${player.apellidos || ''}`.trim()}</Typography>
                          <Typography noWrap sx={{ fontSize: 10, color: originSummary ? '#667085' : '#98a2b3' }}>{originSummary || 'Sin datos de procedencia'}</Typography>
                        </Box>
                        <Tooltip title="Editar datos de procedencia">
                          <IconButton size="small" disabled={savingPlayerOrigin} onClick={() => startEditingPlayerOrigin(player)} aria-label="Editar datos de procedencia" sx={{ color: isEditing ? '#dc5f16' : '#667085' }}>
                            <EditOutlinedIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </Box>
                      {isEditing && (
                        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 0.8, mt: 1 }}>
                          <TextField label="Club de procedencia" value={playerOriginForm.club_procedencia} onChange={(event) => setPlayerOriginForm((current) => ({ ...current, club_procedencia: event.target.value }))} size="small" sx={fieldSx} />
                          <TextField label="Fecha de cambio o préstamo" type="date" value={playerOriginForm.fecha_cambio_prestamo} onChange={(event) => setPlayerOriginForm((current) => ({ ...current, fecha_cambio_prestamo: event.target.value }))} size="small" InputLabelProps={{ shrink: true }} sx={fieldSx} />
                          <Box sx={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: player.jugadorDato ? '1fr 1fr 1fr' : '1fr 1fr', gap: 0.8 }}>
                            <Button size="small" onClick={savePlayerOrigin} disabled={savingPlayerOrigin} variant="contained" startIcon={savingPlayerOrigin ? <CircularProgress size={14} color="inherit" /> : <SaveOutlinedIcon />} sx={{ height: 36, bgcolor: '#dc5f16', textTransform: 'none', fontWeight: 800, boxShadow: 'none', '&:hover': { bgcolor: '#bd4d0d', boxShadow: 'none' } }}>
                              {savingPlayerOrigin ? 'Guardando...' : 'Guardar'}
                            </Button>
                            {player.jugadorDato && (
                              <Button size="small" onClick={clearPlayerOrigin} disabled={savingPlayerOrigin} variant="outlined" startIcon={<DeleteOutlineIcon />} sx={{ height: 36, borderColor: '#fda29b', color: '#b42318', textTransform: 'none', fontWeight: 700, whiteSpace: 'nowrap' }}>
                                Quitar datos
                              </Button>
                            )}
                            <Button size="small" onClick={cancelEditingPlayerOrigin} disabled={savingPlayerOrigin} variant="outlined" sx={{ height: 36, borderColor: '#d0d5dd', color: '#475467', textTransform: 'none', fontWeight: 700 }}>
                              Cancelar
                            </Button>
                          </Box>
                        </Box>
                      )}
                    </Box>
                  );
                })}
              </Stack>
            </AccordionDetails>
          </Accordion>
        </Stack>
      </Box>

      <Dialog
        open={Boolean(loanToDelete)}
        onClose={() => { if (!deletingLoan) setLoanToDelete(null); }}
        fullWidth
        maxWidth="xs"
        PaperProps={{ sx: { borderRadius: 2, boxShadow: '0 20px 48px rgba(23, 32, 51, .22)' } }}
      >
        <DialogContent sx={{ p: 2.5, pb: 1.5 }}>
          <Stack direction="row" spacing={1.5} alignItems="flex-start">
            <Box sx={{ width: 38, height: 38, flex: '0 0 auto', display: 'grid', placeItems: 'center', borderRadius: 1.5, bgcolor: '#fff1f0', color: '#d92d20' }}>
              <DeleteOutlineIcon />
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontSize: 16, fontWeight: 800, color: '#172033' }}>Quitar atleta prestado</Typography>
              <Typography sx={{ mt: 0.55, fontSize: 12, lineHeight: 1.55, color: '#667085' }}>
                Se eliminará a <Box component="span" sx={{ fontWeight: 800, color: '#344054' }}>{`${loanToDelete?.nombres || ''} ${loanToDelete?.apellidos || ''}`.trim() || 'este atleta'}</Box> del roster y del documento.
              </Typography>
              <Typography sx={{ mt: 0.65, fontSize: 11, color: '#98a2b3' }}>Esta acción no se puede deshacer.</Typography>
            </Box>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 2.5, pb: 2.25, pt: 1, gap: 0.8 }}>
          <Button size="small" disabled={Boolean(deletingLoan)} onClick={() => setLoanToDelete(null)} variant="outlined" sx={{ height: 36, px: 2, borderColor: '#d0d5dd', color: '#475467', textTransform: 'none', fontWeight: 700 }}>
            Cancelar
          </Button>
          <Button size="small" disabled={Boolean(deletingLoan)} onClick={removeLoanPlayer} variant="contained" startIcon={deletingLoan ? <CircularProgress size={14} color="inherit" /> : <DeleteOutlineIcon />} sx={{ height: 36, px: 2, bgcolor: '#d92d20', textTransform: 'none', fontWeight: 800, boxShadow: 'none', '&:hover': { bgcolor: '#b42318', boxShadow: 'none' } }}>
            {deletingLoan ? 'Eliminando...' : 'Quitar préstamo'}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={notice.open} autoHideDuration={3500} onClose={() => setNotice((current) => ({ ...current, open: false }))} anchorOrigin={{ vertical: 'top', horizontal: 'center' }}>
        <Alert severity={notice.severity} variant="filled" onClose={() => setNotice((current) => ({ ...current, open: false }))}>{notice.message}</Alert>
      </Snackbar>
    </Box>
  );
}

export default RosterDocumentEditor;