import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSede } from '../context/SedeContext';
import Snackbar from '@mui/material/Snackbar';
import MuiAlert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Slide from '@mui/material/Slide';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTheme } from '@mui/material/styles';
import useMediaQuery from '@mui/material/useMediaQuery';
import TableSortLabel from '@mui/material/TableSortLabel';
import { Button, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Paper, Typography, IconButton, TablePagination, TextField, InputAdornment, Tooltip, Avatar, Box, MenuItem, Select, FormControl, InputLabel, Checkbox, Radio, RadioGroup, FormControlLabel, Chip } from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import VisibilityIcon from '@mui/icons-material/Visibility';
import DownloadIcon from '@mui/icons-material/Download';
import PersonOffIcon from '@mui/icons-material/PersonOff';
import ReplayIcon from '@mui/icons-material/Replay';
import UndoIcon from '@mui/icons-material/Undo';
import PersonAddAlt1Icon from '@mui/icons-material/PersonAddAlt1';
import TableChartIcon from '@mui/icons-material/TableChart';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import EventAvailableIcon from '@mui/icons-material/EventAvailable';
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import CloseIcon from '@mui/icons-material/Close';
import CheckCircleOutlineRoundedIcon from '@mui/icons-material/CheckCircleOutlineRounded';
import { exportToExcel } from '../utils/exportExcel';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import LocalHospitalIcon from '@mui/icons-material/LocalHospital';
import { mediaUrl } from '../utils/mediaUrl';
import useTenantCategorias from '../hooks/useTenantCategorias';

function NotificationTransition(props) {
  return <Slide {...props} direction="left" />;
}

function calcularEdad(fechaNacimiento) {
  if (!fechaNacimiento) return '';
  const hoy = new Date();
  const nacimiento = new Date(fechaNacimiento);
  let edad = hoy.getFullYear() - nacimiento.getFullYear();
  const m = hoy.getMonth() - nacimiento.getMonth();
  if (m < 0 || (m === 0 && hoy.getDate() < nacimiento.getDate())) {
    edad--;
  }
  return edad;
}

function obtenerTipoMensualidad(alumno) {
  const tipo = alumno?.tipo_mensualidad || alumno?.tipoMensualidad;
  if (!tipo) return '-';

  const etiquetas = {
    monto_sede: 'Monto sede',
    media_beca: 'Media beca (50%)',
    monto_personalizado: 'Monto personalizado',
    beca_completa: 'Beca completa'
  };

  return etiquetas[tipo] || tipo.replace(/_/g, ' ');
}

function obtenerTipoMensualidadKey(alumno) {
  return String(alumno?.tipo_mensualidad || alumno?.tipoMensualidad || 'monto_sede').toLowerCase();
}

function obtenerEstadoAlumno(alumno) {
  if (alumno?.dado_de_baja || alumno?.activo === false) return 'Baja';
  return alumno?.estado || 'Activo';
}

function esAlumnoActivo(alumno) {
  return !(alumno?.dado_de_baja || alumno?.activo === false);
}

function obtenerSexoAlumno(alumno) {
  const raw = String(alumno?.sexo || '').trim().toLowerCase();
  if (raw === 'femenino') return 'Femenino';
  if (raw === 'masculino') return 'Masculino';
  return '-';
}

function obtenerNombreCompletoAlumno(alumno) {
  const nombres = String(alumno?.nombres || '').trim();
  const apellidos = String(alumno?.apellidos || '').trim();
  return `${nombres} ${apellidos}`.trim();
}

function obtenerSolvenciaAlumno(alumno) {
  const estado = String(alumno?.solvencia_mensualidades || '').trim().toLowerCase();
  if (estado === 'solvente' || estado === 'insolvente') return estado;
  return '';
}

function completarSolvenciaDesdeMensualidades(alumnos = [], mensualidades = []) {
  const insolvenciasPorAlumno = new Map();

  mensualidades.forEach((mensualidad) => {
    const estatus = String(mensualidad?.estatus || '').trim().toLowerCase();
    if (estatus !== 'insolvente' && estatus !== 'retrasado') return;

    const alumnoId = String(mensualidad?.id_alumno?._id || mensualidad?.id_alumno || '').trim();
    if (!alumnoId) return;
    insolvenciasPorAlumno.set(alumnoId, (insolvenciasPorAlumno.get(alumnoId) || 0) + 1);
  });

  return alumnos.map((alumno) => {
    if (obtenerSolvenciaAlumno(alumno)) return alumno;
    const cantidad = insolvenciasPorAlumno.get(String(alumno?._id)) || 0;
    return {
      ...alumno,
      solvencia_mensualidades: cantidad > 0 ? 'insolvente' : 'solvente',
      mensualidades_insolventes: cantidad
    };
  });
}

function SolvenciaChip({ alumno }) {
  const solvencia = obtenerSolvenciaAlumno(alumno);
  const esInsolvente = solvencia === 'insolvente';
  const cantidad = Number(alumno?.mensualidades_insolventes) || 0;
  const tooltip = !solvencia
    ? 'El servidor no proporcionó el estado de solvencia'
    : esInsolvente
    ? `${cantidad} mensualidad${cantidad === 1 ? '' : 'es'} insolvente${cantidad === 1 ? '' : 's'}`
    : 'Sin mensualidades insolventes';

  return (
    <Tooltip title={tooltip} arrow>
      <Chip
        label={!solvencia ? 'Sin datos' : esInsolvente ? 'Insolvente' : 'Solvente'}
        size="small"
        sx={{
          height: 20,
          bgcolor: !solvencia ? '#e2e8f0' : esInsolvente ? '#fee2e2' : '#dcfce7',
          color: !solvencia ? '#475569' : esInsolvente ? '#b91c1c' : '#166534',
          fontSize: 10.5,
          fontWeight: 700,
          '& .MuiChip-label': { px: 0.9 }
        }}
      />
    </Tooltip>
  );
}

const METODOS_PAGO = ['Pago movil', 'Transferencia', 'Efectivo'];
const DIVISIONES_DISPONIBLES = ['Primera división', 'Segunda división', 'Tercera división'];
const TODAS_CATEGORIAS_VALUE = '__todas_categorias__';
const TODAS_DIVISIONES_VALUE = '__todas_divisiones__';
const PREVIEW_PAGE_SIZE = 20;

function normalizeMetodoPago(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === 'pago movil' || raw === 'pago móvil') return 'Pago movil';
  if (raw === 'transferencia') return 'Transferencia';
  if (raw === 'efectivo') return 'Efectivo';
  return String(value || '').trim();
}

function metodoRequiereReferencia(metodo) {
  const key = String(metodo || '').toLowerCase();
  return key === 'pago movil' || key === 'transferencia';
}

function parseFechaLocal(fecha) {
  if (!fecha) return null;
  const raw = String(fecha).trim();
  const matchIso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (matchIso) {
    return new Date(Number(matchIso[1]), Number(matchIso[2]) - 1, Number(matchIso[3]));
  }

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function getFechaHoyCaracas() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;
  return `${year}-${month}-${day}`;
}

function normalizarCategoriaFiltro(valor) {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizarDivisionFiltro(valor) {
  const division = normalizarCategoriaFiltro(valor);
  return division === 'PRIMER DIVISION' ? 'PRIMERA DIVISION' : division;
}

function obtenerDivisionAlumno(valor) {
  return normalizarDivisionFiltro(valor) === 'PRIMERA DIVISION'
    ? 'Primera división'
    : valor;
}

function formatPeriodoMensualidad(mensualidad) {
  const mes = Number(mensualidad?.mes);
  const anio = Number(mensualidad?.anio);
  if (!Number.isInteger(mes) || mes < 1 || mes > 12 || !Number.isInteger(anio) || anio < 2000) {
    return '-';
  }

  const meses = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];
  return `${meses[mes - 1]} ${anio}`;
}

function buildPeriodoKey(mes, anio) {
  return `${Number(anio)}-${String(Number(mes)).padStart(2, '0')}`;
}

function obtenerMinFechaReingreso(ultimaMensualidad) {
  const mes = Number(ultimaMensualidad?.mes);
  const anio = Number(ultimaMensualidad?.anio);
  if (!Number.isInteger(mes) || !Number.isInteger(anio)) return '';

  const siguienteMes = mes === 12 ? 1 : mes + 1;
  const siguienteAnio = mes === 12 ? anio + 1 : anio;
  return `${siguienteAnio}-${String(siguienteMes).padStart(2, '0')}-01`;
}

function construirPreviewPeriodosReingreso(fechaReingresoRaw) {
  const fechaReingreso = parseFechaLocal(fechaReingresoRaw);
  if (!fechaReingreso) return [];

  const hoy = new Date();
  const inicio = new Date(fechaReingreso.getFullYear(), fechaReingreso.getMonth(), 1);
  const fin = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
  if (inicio.getTime() > fin.getTime()) return [];

  const periodos = [];
  let cursor = new Date(inicio);
  while (cursor.getTime() <= fin.getTime()) {
    periodos.push({ mes: cursor.getMonth() + 1, anio: cursor.getFullYear() });
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
  }

  return periodos;
}

const FILAS_POR_PAGINA_PERMITIDAS = [5, 10, 25];

function obtenerPaginaInicial(searchParams) {
  const pagina = Number.parseInt(searchParams.get('pagina'), 10);
  return Number.isInteger(pagina) && pagina > 0 ? pagina - 1 : 0;
}

function obtenerFilasPorPaginaInicial(searchParams) {
  const filas = Number.parseInt(searchParams.get('filas'), 10);
  return FILAS_POR_PAGINA_PERMITIDAS.includes(filas) ? filas : 5;
}

function TablaAlumnos() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { categorias: categoriasDisponibles } = useTenantCategorias();
  // Estados para filtros
  const [filtroNombreApellido, setFiltroNombreApellido] = useState(() => searchParams.get('q') || '');
  const [filtroFechaNacimientoDesde, setFiltroFechaNacimientoDesde] = useState(() => searchParams.get('nacDesde') || '');
  const [filtroFechaNacimientoHasta, setFiltroFechaNacimientoHasta] = useState(() => searchParams.get('nacHasta') || '');
  const [filtroSexo, setFiltroSexo] = useState(() => searchParams.get('sexo') || '');
  const [filtroCategoria, setFiltroCategoria] = useState(() => searchParams.getAll('categoria'));
  const [filtroDivision, setFiltroDivision] = useState(() => searchParams.getAll('division'));
  const [filtroTipoMensualidad, setFiltroTipoMensualidad] = useState(() => searchParams.get('tipoMensualidad') || '');
  const [filtroEstado, setFiltroEstado] = useState(() => searchParams.get('estado') || '');
  const [filtroPagoCuotas, setFiltroPagoCuotas] = useState(() => searchParams.get('cuotas') || '');
  const [filtroRecargoMensual, setFiltroRecargoMensual] = useState(() => searchParams.get('recargo') || '');
  const [filtroSolvencia, setFiltroSolvencia] = useState(() => searchParams.get('solvencia') || '');
  const [mostrarFiltrosMobile, setMostrarFiltrosMobile] = useState(false);
    // Formatear fecha a DD/MM/YYYY (corrige desfase por zona horaria)
    const formatFecha = (fecha) => {
      if (!fecha) return '';
      const d = new Date(fecha);
      // Ajustar para evitar desfase por zona horaria UTC
      const local = new Date(d.getTime() + Math.abs(d.getTimezoneOffset() * 60000));
      const dia = String(local.getDate()).padStart(2, '0');
      const mes = String(local.getMonth() + 1).padStart(2, '0');
      const anio = local.getFullYear();
      return `${dia}/${mes}/${anio}`;
    };
  const { sedeSeleccionada } = useSede();
  const navigate = useNavigate();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const isCompactTable = useMediaQuery(theme.breakpoints.down('lg'));
  const rolActual = String(localStorage.getItem('rol') || '').trim().toLowerCase();
  const esSuperAdmin = rolActual === 'super_admin';
  const tieneSedeEspecifica = Boolean(sedeSeleccionada?._id);
  const [alumnos, setAlumnos] = useState([]);
  const [page, setPage] = useState(() => obtenerPaginaInicial(searchParams));
  const [rowsPerPage, setRowsPerPage] = useState(() => obtenerFilasPorPaginaInicial(searchParams));
  const [ordenColumna, setOrdenColumna] = useState('alumno');
  const [ordenDireccion, setOrdenDireccion] = useState('asc');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [deleteId, setDeleteId] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteSuccess, setDeleteSuccess] = useState({ open: false, message: '' });
  const [bajaId, setBajaId] = useState(null);
  const [motivoBaja, setMotivoBaja] = useState('');
  const [fechaRetiro, setFechaRetiro] = useState(getFechaHoyCaracas);
  const [decisionMesRetiro, setDecisionMesRetiro] = useState('cobrar');
  const [bajaPreview, setBajaPreview] = useState([]);
  const [bajaMensualidadConservada, setBajaMensualidadConservada] = useState([]);
  const [bajaMensualidadesBloqueadas, setBajaMensualidadesBloqueadas] = useState([]);
  const [bajaPreviewLoading, setBajaPreviewLoading] = useState(false);
  const [bajaPreviewError, setBajaPreviewError] = useState('');
  const [bajaLoading, setBajaLoading] = useState(false);
  const [bajaSuccess, setBajaSuccess] = useState({ open: false, message: '' });
  const [anularBajaId, setAnularBajaId] = useState(null);
  const [anularBajaLoading, setAnularBajaLoading] = useState(false);
  const [anularBajaSuccess, setAnularBajaSuccess] = useState({ open: false, message: '' });
  const [reactivarId, setReactivarId] = useState(null);
  const [reactivarLoading, setReactivarLoading] = useState(false);
  const [reactivarSuccess, setReactivarSuccess] = useState({ open: false, message: '' });
  const [reactivarError, setReactivarError] = useState(null);
  const [reactivarUltimaMensualidad, setReactivarUltimaMensualidad] = useState(null);
  const [reactivarUltimaMensualidadLoading, setReactivarUltimaMensualidadLoading] = useState(false);
  const [reactivarPeriodosExistentes, setReactivarPeriodosExistentes] = useState([]);
  const [creditoDisponibleReingreso, setCreditoDisponibleReingreso] = useState(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importSuccess, setImportSuccess] = useState({ open: false, message: '' });
  const [importPreviewOpen, setImportPreviewOpen] = useState(false);
  const [importPreviewData, setImportPreviewData] = useState(null);
  const [importPreviewLoading, setImportPreviewLoading] = useState(false);
  const [descargandoFichaId, setDescargandoFichaId] = useState(null);
  const [importPendingFile, setImportPendingFile] = useState(null);
  const [previewCreatePage, setPreviewCreatePage] = useState(0);
  const [previewSkipPage, setPreviewSkipPage] = useState(0);
  const [previewErrorPage, setPreviewErrorPage] = useState(0);
  const importInputRef = useRef(null);
  const [reactivarForm, setReactivarForm] = useState({
    fechaReingreso: new Date().toISOString().slice(0, 10),
    montoReingreso: '',
    montoMensualidad: '',
    montoPagado: '',
    fechaPago: new Date().toISOString().slice(0, 10),
    metodoPago: METODOS_PAGO[0],
    referencia: '',
    comentario: '',
    comprobante: null
  });
  const modalInputSx = {
    '& .MuiOutlinedInput-root': {
      borderRadius: 2,
      backgroundColor: '#ffffff'
    },
    '& .MuiOutlinedInput-notchedOutline': {
      borderColor: '#e2e8f0'
    },
    '& .MuiInputLabel-root': {
      color: '#64748b'
    }
  };
  const alumnoBaja = alumnos.find((item) => item._id === bajaId) || null;
  const alumnoReactivar = alumnos.find((item) => item._id === reactivarId) || null;
  const totalReingresoUsd = Number((
    (Number(reactivarForm.montoReingreso) || 0) +
    (Number(reactivarForm.montoMensualidad) || 0)
  ).toFixed(2));
  const montoPagadoReingresoUsd = Number(reactivarForm.montoPagado) || 0;
  const creditoReingresoUsd = Math.min(Math.max(0, totalReingresoUsd), creditoDisponibleReingreso || 0);
  const saldoReingresoUsd = Number((Math.max(0, totalReingresoUsd - creditoReingresoUsd - montoPagadoReingresoUsd)).toFixed(2));
  const periodosExistentesSet = new Set(reactivarPeriodosExistentes);
  const periodosReingresoPreview = construirPreviewPeriodosReingreso(reactivarForm.fechaReingreso)
    .filter((periodo) => !periodosExistentesSet.has(buildPeriodoKey(periodo.mes, periodo.anio)));
  const primerPeriodoReingreso = periodosReingresoPreview[0] || null;
  const minFechaReingreso = obtenerMinFechaReingreso(reactivarUltimaMensualidad);
  const mensualidadMesRetiro = bajaMensualidadConservada[0] || null;
  const estatusMesRetiro = String(mensualidadMesRetiro?.estatus || '').toLowerCase();
  const mesRetiroTieneMovimiento = ['pagado', 'en revision', 'abono', 'exonerado', 'exento por reposo', 'becado'].includes(estatusMesRetiro);

  useEffect(() => {
    const nextParams = new URLSearchParams();
    const agregarParametro = (nombre, valor) => {
      if (valor) nextParams.set(nombre, valor);
    };

    agregarParametro('q', filtroNombreApellido);
    agregarParametro('nacDesde', filtroFechaNacimientoDesde);
    agregarParametro('nacHasta', filtroFechaNacimientoHasta);
    agregarParametro('sexo', filtroSexo);
    filtroCategoria.forEach((categoria) => nextParams.append('categoria', categoria));
    filtroDivision.forEach((division) => nextParams.append('division', division));
    agregarParametro('tipoMensualidad', filtroTipoMensualidad);
    agregarParametro('estado', filtroEstado);
    agregarParametro('cuotas', filtroPagoCuotas);
    agregarParametro('recargo', filtroRecargoMensual);
    agregarParametro('solvencia', filtroSolvencia);
    if (page > 0) nextParams.set('pagina', String(page + 1));
    if (rowsPerPage !== 5) nextParams.set('filas', String(rowsPerPage));

    if (nextParams.toString() !== searchParams.toString()) {
      setSearchParams(nextParams, { replace: true });
    }
  }, [
    filtroCategoria,
    filtroDivision,
    filtroEstado,
    filtroFechaNacimientoDesde,
    filtroFechaNacimientoHasta,
    filtroNombreApellido,
    filtroPagoCuotas,
    filtroRecargoMensual,
    filtroSexo,
    filtroSolvencia,
    filtroTipoMensualidad,
    page,
    rowsPerPage,
    searchParams,
    setSearchParams
  ]);

  useEffect(() => {
    if (!bajaId || !fechaRetiro) {
      setBajaPreview([]);
      setBajaMensualidadConservada([]);
      setBajaMensualidadesBloqueadas([]);
      setBajaPreviewError('');
      return undefined;
    }

    let cancelled = false;
    setBajaPreviewLoading(true);
    setBajaPreviewError('');
    fetch(`${process.env.REACT_APP_API_URL}/api/alumnos/${bajaId}/baja-preview?fecha_retiro=${encodeURIComponent(fechaRetiro)}&decision_mes_retiro=${encodeURIComponent(decisionMesRetiro)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'No se pudo consultar las mensualidades');
        if (!cancelled) {
          const mensualidadesConservadas = Array.isArray(data.mensualidades_conservadas) ? data.mensualidades_conservadas : [];
          const estadoMesRetiro = String(mensualidadesConservadas[0]?.estatus || '').toLowerCase();
          setBajaPreview(Array.isArray(data.mensualidades) ? data.mensualidades : []);
          setBajaMensualidadConservada(mensualidadesConservadas);
          setBajaMensualidadesBloqueadas(Array.isArray(data.mensualidades_bloqueadas) ? data.mensualidades_bloqueadas : []);
          if (decisionMesRetiro === 'no_cobrar' && ['pagado', 'en revision', 'abono', 'exonerado', 'exento por reposo', 'becado'].includes(estadoMesRetiro)) {
            setDecisionMesRetiro('cobrar');
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setBajaPreview([]);
          setBajaMensualidadConservada([]);
          setBajaMensualidadesBloqueadas([]);
          setBajaPreviewError(err.message || 'No se pudo consultar las mensualidades.');
        }
      })
      .finally(() => {
        if (!cancelled) setBajaPreviewLoading(false);
      });

    return () => { cancelled = true; };
  }, [bajaId, fechaRetiro, decisionMesRetiro]);
  // Función para descargar CSV
  const handleDownloadExcel = () => {
    const alumnosActivos = alumnosFiltrados.filter(a => !(a.dado_de_baja || a.activo === false || a.estado === 'Baja'));
    const data = alumnosActivos.map(a => ({
      Nombre: a.nombres,
      Apellido: a.apellidos,
      Cedula: a.cedula,
      Categoria: a.categoria || '-',
      Division: a.division || '-',
      Sede: a.sede?.nombre || '-',
      Nro_Franela: (a.numero_franela ?? '-') || '-',
      Sexo: obtenerSexoAlumno(a),
      Fecha_Nacimiento: formatFecha(a.fecha_nacimiento),
      Edad: calcularEdad(a.fecha_nacimiento),
      Representante: a.representante ? `${a.representante.nombres} ${a.representante.apellidos}` : ('-'),
      Telefono: a.representante && a.representante.telefono ? `${a.representante.telefono}` : ('-'),
      Solvencia: obtenerSolvenciaAlumno(a) === 'insolvente' ? 'Insolvente' : obtenerSolvenciaAlumno(a) === 'solvente' ? 'Solvente' : 'Sin datos',
    }));
    const headers = ['Nombre', 'Apellido', 'Cedula', 'Categoria', 'Division', 'Sede', 'Nro_Franela', 'Sexo', 'Fecha_Nacimiento', 'Edad', 'Representante', 'Telefono', 'Solvencia'];
    exportToExcel(
      data,
      `alumnos${sedeSeleccionada && sedeSeleccionada.nombre ? '_' + sedeSeleccionada.nombre.replace(/\s+/g, '_') : ''}.xlsx`,
      headers,
      {
        statusColumnName: 'Solvencia',
        statusStyleMap: {
          solvente: { bg: '#dcfce7', color: '#166534' },
          insolvente: { bg: '#fee2e2', color: '#b91c1c' }
        }
      }
    );
  };

  // Función para descargar PDF
  const handleDownloadPDF = () => {
    const doc = new jsPDF();
    const columns = ["N°", "Alumno", "Cedula", "Categoria", "#", "Sexo", "Fecha de Nacimiento", "Edad", "Representante", "Telefono"];
    const rows = alumnosFiltrados.map((a, i) => [
      i + 1,
      obtenerNombreCompletoAlumno(a),
      a.cedula,
      a.categoria || '-',
      (a.numero_franela ?? '-') || '-',
      (() => {
        const sexo = obtenerSexoAlumno(a);
        if (sexo === 'Femenino') return 'F';
        if (sexo === 'Masculino') return 'M';
        return sexo || '-';
      })(),
      formatFecha(a.fecha_nacimiento),
      calcularEdad(a.fecha_nacimiento),
      a.representante ? `${a.representante.nombres} ${a.representante.apellidos}` : ('-'),
      a.representante && a.representante.telefono ? `${a.representante.telefono}` : ('-')
    ]);
    doc.text(`Lista de Alumnos (Total: ${alumnosFiltrados.length})`, 14, 10);
    autoTable(doc, {
      head: [columns],
      body: rows,
      startY: 20,
      styles: {
        fontSize: 8,
        overflow: 'linebreak',
        cellPadding: 2
      },
      columnStyles: {
        0: { cellWidth: 8 },
        1: { cellWidth: 32 },
        4: { cellWidth: 8, halign: 'center' },
        5: { cellWidth: 10, halign: 'center' },
        7: { cellWidth: 10, halign: 'center' }
      }
    });
    let nombreSede = '';
    if (sedeSeleccionada && sedeSeleccionada.nombre) {
      nombreSede = `_${sedeSeleccionada.nombre.replace(/\s+/g, '_')}`;
    }
    doc.save(`alumnos${nombreSede}.pdf`);
  };

  const handleDescargarFichaTecnica = async (alumno) => {
    const alumnoId = String(alumno?._id || '').trim();
    if (!alumnoId || descargandoFichaId === alumnoId) return;

    setDescargandoFichaId(alumnoId);
    try {
      const token = localStorage.getItem('token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`${process.env.REACT_APP_API_URL}/api/alumnos/${alumnoId}/ficha-tecnica`, {
        headers
      });

      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload?.error || 'No se pudo descargar la ficha tecnica');
      }

      const blob = await res.blob();
      const tempUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const safeNombres = String(alumno?.nombres || '').trim().replace(/\s+/g, '_');
      const safeApellidos = String(alumno?.apellidos || '').trim().replace(/\s+/g, '_');
      link.href = tempUrl;
      link.download = `ficha_tecnica_${safeNombres}_${safeApellidos}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(tempUrl);
    } catch (err) {
      setError(err.message || 'No se pudo descargar la ficha tecnica');
    } finally {
      setDescargandoFichaId(null);
    }
  };

  const handleDeleteAlumno = async () => {
    if (!deleteId) return;
    setDeleteLoading(true);
    try {
      const res = await fetch(`${process.env.REACT_APP_API_URL}/api/alumnos/${deleteId}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al eliminar alumno');
      setAlumnos(alumnos.filter(a => a._id !== deleteId));
      setDeleteId(null);
      setDeleteSuccess({ open: true, message: data.message || 'Alumno eliminado' });
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleteLoading(false);
    }
  };

  const openImportPicker = () => {
    if (!tieneSedeEspecifica) {
      setError('Debes seleccionar una sede antes de importar alumnos.');
      return;
    }
    if (importInputRef.current) {
      importInputRef.current.value = '';
      importInputRef.current.click();
    }
  };

  const requestImport = async ({ file, dryRun }) => {
    const token = localStorage.getItem('token');
    if (!token) {
      throw new Error('No hay token de sesion. Inicia sesion nuevamente.');
    }

    const formData = new FormData();
    formData.append('archivo', file);
    formData.append('sede', String(sedeSeleccionada._id));
    if (dryRun) {
      formData.append('dryRun', '1');
    }

    const res = await fetch(`${process.env.REACT_APP_API_URL}/api/alumnos/importar-excel`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`
      },
      body: formData
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || data?.detalle || 'No se pudo procesar el archivo.');
    }
    return data;
  };

  const handleImportFileSelected = async (event) => {
    const file = event?.target?.files?.[0];
    if (!file) return;

    const fileName = String(file.name || '').toLowerCase();
    if (!fileName.endsWith('.xlsx') && !fileName.endsWith('.xls')) {
      setError('Formato no permitido. Usa .xlsx o .xls');
      return;
    }

    setImportPreviewLoading(true);
    setError(null);
    try {
      const preview = await requestImport({ file, dryRun: true });
      setImportPendingFile(file);
      setImportPreviewData(preview);
      setPreviewCreatePage(0);
      setPreviewSkipPage(0);
      setPreviewErrorPage(0);
      setImportPreviewOpen(true);
    } catch (err) {
      setError(err.message || 'Error al importar el archivo.');
    } finally {
      setImportPreviewLoading(false);
    }
  };

  const closeImportPreview = () => {
    if (importLoading || importPreviewLoading) return;
    setImportPreviewOpen(false);
    setImportPreviewData(null);
    setImportPendingFile(null);
    setPreviewCreatePage(0);
    setPreviewSkipPage(0);
    setPreviewErrorPage(0);
  };

  const confirmImportFromPreview = async () => {
    if (!importPendingFile) {
      setError('No hay archivo seleccionado para importar.');
      return;
    }

    setImportLoading(true);
    setError(null);
    try {
      const data = await requestImport({ file: importPendingFile, dryRun: false });

      setImportSuccess({
        open: true,
        message: `Importacion completada. Creados: ${data.creados || 0}, Omitidos: ${data.omitidos || 0}, Errores: ${data.conError || 0}.`
      });

      if (Array.isArray(data?.detalle?.errores) && data.detalle.errores.length > 0) {
        const resumenErrores = data.detalle.errores
          .slice(0, 4)
          .map((item) => `Fila ${item.fila}: ${item.error}`)
          .join(' | ');
        setError(`Algunas filas no se importaron. ${resumenErrores}`);
      }

      closeImportPreview();
      await fetchAlumnos();
    } catch (err) {
      setError(err.message || 'Error al importar el archivo.');
    } finally {
      setImportLoading(false);
    }
  };
  const handleBajaAlumno = async () => {
    if (!bajaId) return;
    setBajaLoading(true);
    try {
      const res = await fetch(`${process.env.REACT_APP_API_URL}/api/alumnos/${bajaId}/baja`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          motivo_baja: motivoBaja.trim() || undefined,
          fecha_retiro: fechaRetiro,
          decision_mes_retiro: decisionMesRetiro
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al dar de baja al alumno');
      setAlumnos(prev => prev.map(a => a._id === bajaId ? {
        ...a,
        estado: 'Baja',
        dado_de_baja: true,
        activo: false,
        fecha_baja: fechaRetiro,
        motivo_baja: motivoBaja.trim() || null
      } : a));
      setBajaId(null);
      setMotivoBaja('');
      setBajaPreview([]);
      setBajaMensualidadConservada([]);
      setDecisionMesRetiro('cobrar');
      setBajaSuccess({ open: true, message: data.message || 'Alumno dado de baja' });
    } catch (err) {
      setError(err.message);
    } finally {
      setBajaLoading(false);
    }
  };
  const handleCloseBajaDialog = () => {
    if (bajaLoading) return;
    setBajaId(null);
    setMotivoBaja('');
    setBajaPreview([]);
    setBajaMensualidadConservada([]);
    setDecisionMesRetiro('cobrar');
  };

  const handleAnularBajaAlumno = async () => {
    if (!anularBajaId) return;
    setAnularBajaLoading(true);
    try {
      const res = await fetch(`${process.env.REACT_APP_API_URL}/api/alumnos/${anularBajaId}/anular-baja`, {
        method: 'PATCH'
      });
      const data = await res.json();
      if (!res.ok) {
        const error = new Error(data.error || 'Error al anular la baja del alumno');
        error.code = data.code;
        throw error;
      }
      setAlumnos(prev => prev.map(a => a._id === anularBajaId ? { ...a, estado: 'Activo', dado_de_baja: false, activo: true, fecha_baja: null, motivo_baja: null } : a));
      setAnularBajaId(null);
      setAnularBajaSuccess({ open: true, message: data.message || 'Baja anulada. El alumno fue restaurado sin generar reingreso.' });
    } catch (err) {
      if (err?.code === 'REINGRESO_REQUIRED') {
        const alumno = alumnos.find((item) => item._id === anularBajaId);
        setAnularBajaId(null);
        if (alumno) {
          openReactivarDialog(alumno, err.message || 'La baja no se puede deshacer fuera del mismo mes. Usa reingreso.');
          return;
        }
      }
      setError(err.message);
    } finally {
      setAnularBajaLoading(false);
    }
  };

  const openReactivarDialog = (alumno, aviso = null) => {
    const alumnoId = alumno?._id || null;
    const montoSugerido = Number(alumno?.sede?.costo);
    const sugerido = Number.isFinite(montoSugerido) && montoSugerido > 0 ? String(montoSugerido) : '';
    setReactivarForm({
      fechaReingreso: new Date().toISOString().slice(0, 10),
      montoReingreso: sugerido,
      montoMensualidad: sugerido,
      montoPagado: '',
      fechaPago: new Date().toISOString().slice(0, 10),
      metodoPago: METODOS_PAGO[0],
      referencia: '',
      comentario: '',
      comprobante: null
    });
    setReactivarError(aviso ? String(aviso) : null);
    setReactivarUltimaMensualidad(null);
    setReactivarUltimaMensualidadLoading(Boolean(alumnoId));
    setReactivarPeriodosExistentes([]);
    setCreditoDisponibleReingreso(null);
    setReactivarId(alumnoId);

    if (!alumnoId) return;

    const token = localStorage.getItem('token');
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    fetch(`${process.env.REACT_APP_API_URL}/api/mensualidades?id_alumno=${encodeURIComponent(alumnoId)}`, {
      headers
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Error al consultar mensualidades del alumno');
        }
        if (!Array.isArray(data)) throw new Error('Respuesta invalida al consultar mensualidades del alumno');
        const lista = data;
        const saldoDisponible = Number(lista[0]?.saldo_a_favor_disponible ?? alumno.saldo_a_favor_mensualidades) || 0;
        const creditoDeudasAnteriores = lista.reduce((total, item) => total + (Number(item.credito_a_aplicar) || 0), 0);
        setCreditoDisponibleReingreso(Number(Math.max(0, saldoDisponible - creditoDeudasAnteriores).toFixed(2)));
        const periodosExistentes = lista
          .map((item) => buildPeriodoKey(item?.mes, item?.anio))
          .filter((item) => /\d{4}-\d{2}/.test(item));
        setReactivarPeriodosExistentes(Array.from(new Set(periodosExistentes)));

        const ultima = lista.sort((a, b) => {
          const anioA = Number(a?.anio) || 0;
          const anioB = Number(b?.anio) || 0;
          if (anioA !== anioB) return anioB - anioA;

          const mesA = Number(a?.mes) || 0;
          const mesB = Number(b?.mes) || 0;
          if (mesA !== mesB) return mesB - mesA;

          const fechaA = new Date(a?.createdAt || 0).getTime();
          const fechaB = new Date(b?.createdAt || 0).getTime();
          return fechaB - fechaA;
        })[0] || null;
        setReactivarUltimaMensualidad(ultima);
      })
      .catch((err) => {
        setReactivarUltimaMensualidad(null);
        setReactivarPeriodosExistentes([]);
        setCreditoDisponibleReingreso(null);
        setReactivarError(err.message || 'No se pudo consultar el saldo del alumno. Cierra y vuelve a abrir el reingreso.');
      })
      .finally(() => {
        setReactivarUltimaMensualidadLoading(false);
      });
  };

  const closeReactivarDialog = () => {
    if (reactivarLoading) return;
    setReactivarId(null);
    setReactivarError(null);
    setReactivarUltimaMensualidad(null);
    setReactivarUltimaMensualidadLoading(false);
    setReactivarPeriodosExistentes([]);
    setCreditoDisponibleReingreso(null);
    setReactivarForm((prev) => ({
      ...prev,
      referencia: '',
      comentario: '',
      comprobante: null
    }));
  };

  const handleReactivarAlumno = async () => {
    if (!reactivarId || reactivarUltimaMensualidadLoading || creditoDisponibleReingreso === null) return;
    setReactivarError(null);

    const montoReingreso = Number(reactivarForm.montoReingreso);
    const montoPrimeraMensualidad = Number(reactivarForm.montoMensualidad);
    if (!Number.isFinite(montoReingreso) || montoReingreso < 0) {
      setReactivarError('Debes ingresar un monto de reingreso valido (mayor o igual a 0).');
      return;
    }
    if (!Number.isFinite(montoPrimeraMensualidad) || montoPrimeraMensualidad <= 0) {
      setReactivarError('Debes ingresar un monto valido para la primera mensualidad del reingreso.');
      return;
    }
    if (!periodosReingresoPreview.length) {
      if (reactivarUltimaMensualidad) {
        setReactivarError(`La fecha de reingreso debe ser posterior a la ultima mensualidad generada (${formatPeriodoMensualidad(reactivarUltimaMensualidad)}).`);
      } else {
        setReactivarError('La fecha de reingreso debe ser valida y no puede ser futura.');
      }
      return;
    }

    const totalEsperado = Number((montoReingreso + montoPrimeraMensualidad).toFixed(2));
    const montoPagado = Number(reactivarForm.montoPagado || 0);
    const tienePago = Number.isFinite(montoPagado) && montoPagado > 0;
    const metodoPago = tienePago ? normalizeMetodoPago(reactivarForm.metodoPago) : '';

    if (tienePago && !metodoPago) {
      setReactivarError('Debes seleccionar un metodo de pago cuando registras un monto pagado.');
      return;
    }

    if (tienePago && metodoRequiereReferencia(metodoPago) && !/^[0-9]{6,}$/.test(String(reactivarForm.referencia || '').trim())) {
      setReactivarError('La referencia debe tener minimo 6 digitos para el metodo de pago seleccionado.');
      return;
    }

    const estatus = (!Number.isFinite(montoPagado) || montoPagado <= 0)
      ? 'Pendiente'
      : (montoPagado < totalEsperado ? 'Abono' : 'Pagado');

    setReactivarLoading(true);
    try {
      const formData = new FormData();
      formData.append('fecha_reingreso', reactivarForm.fechaReingreso || new Date().toISOString().slice(0, 10));
      formData.append('monto_reingreso', String(montoReingreso));
      formData.append('monto_primera_mensualidad', String(montoPrimeraMensualidad));
      formData.append('monto_mensualidad', String(montoPrimeraMensualidad));
      formData.append('monto_esperado', String(totalEsperado));
      formData.append('monto_pagado', tienePago ? String(montoPagado) : '');
      formData.append('fecha_pago', reactivarForm.fechaPago || new Date().toISOString().slice(0, 10));
      formData.append('metodo_pago', tienePago ? metodoPago : '');
      formData.append('referencia', (tienePago && metodoRequiereReferencia(metodoPago)) ? String(reactivarForm.referencia || '').trim() : '');
      formData.append('estatus', estatus);
      formData.append('comentario_reingreso', String(reactivarForm.comentario || '').trim());
      if (reactivarForm.comprobante) {
        formData.append('comprobante', reactivarForm.comprobante);
      }

      const res = await fetch(`${process.env.REACT_APP_API_URL}/api/alumnos/${reactivarId}/reactivar`, {
        method: 'PATCH',
        body: formData
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al reactivar al alumno');
      setAlumnos(prev => prev.map(a => a._id === reactivarId ? { ...a, ...data.alumno } : a));
      setReactivarId(null);
      setReactivarSuccess({
        open: true,
        message: data.message || 'Alumno reactivado y reingreso registrado. Debes reasignar el nro de franela.'
      });
    } catch (err) {
      setReactivarError(err.message);
    } finally {
      setReactivarLoading(false);
    }
  };

  const fetchAlumnos = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${process.env.REACT_APP_API_URL}/api/alumnos?incluirBajas=1`);
      if (!res.ok) throw new Error('Error al obtener alumnos');
      let data;
      try {
        data = await res.json();
      } catch (jsonErr) {
        // Si la respuesta no es JSON, intenta leer el texto y mostrarlo como error
        const text = await res.text();
        throw new Error('Respuesta inesperada del servidor: ' + text.substring(0, 200));
      }

      let alumnosConSolvencia = Array.isArray(data) ? data : [];
      const requiereCompatibilidad = alumnosConSolvencia.some((alumno) => !obtenerSolvenciaAlumno(alumno));
      if (requiereCompatibilidad) {
        const mensualidadesRes = await fetch(`${process.env.REACT_APP_API_URL}/api/mensualidades`);
        if (!mensualidadesRes.ok) throw new Error('No se pudo obtener la solvencia de los alumnos');
        const mensualidades = await mensualidadesRes.json();
        alumnosConSolvencia = completarSolvenciaDesdeMensualidades(
          alumnosConSolvencia,
          Array.isArray(mensualidades) ? mensualidades : []
        );
      }

      setAlumnos(alumnosConSolvencia);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAlumnos();
  }, [fetchAlumnos]);

  const handleChangePage = (event, newPage) => {
    setPage(newPage);
  };

  const handleOrdenar = (columna) => {
    setOrdenDireccion(ordenColumna === columna && ordenDireccion === 'asc' ? 'desc' : 'asc');
    setOrdenColumna(columna);
    setPage(0);
  };

  const handleChangeRowsPerPage = (event) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setFiltroPagoCuotas('');
    setPage(0);
  };

  const handleLimpiarFiltros = () => {
    setFiltroNombreApellido('');
    setFiltroFechaNacimientoDesde('');
    setFiltroFechaNacimientoHasta('');
    setFiltroSexo('');
    setFiltroCategoria([]);
    setFiltroDivision([]);
    setFiltroTipoMensualidad('');
    setFiltroEstado('');
    setFiltroPagoCuotas('');
    setFiltroRecargoMensual('');
    setFiltroSolvencia('');
    setPage(0);
  };

  // Filtrar alumnos por sede seleccionada
  let alumnosFiltrados = sedeSeleccionada && sedeSeleccionada._id
    ? alumnos.filter(a => a.sede && a.sede._id === sedeSeleccionada._id)
    : alumnos;
  console.log('Alumnos después de filtrar por sede:', alumnosFiltrados);
  // Aplicar filtros adicionales
  alumnosFiltrados = alumnosFiltrados.filter(a => {
    const textoBusqueda = `${a.nombres || ''} ${a.apellidos || ''}`.toLowerCase().trim();
    const nombreApellidoMatch = filtroNombreApellido === '' || textoBusqueda.includes(filtroNombreApellido.toLowerCase());

    const fechaNacimientoAlumno = parseFechaLocal(a.fecha_nacimiento);
    const fechaDesde = parseFechaLocal(filtroFechaNacimientoDesde);
    const fechaHasta = parseFechaLocal(filtroFechaNacimientoHasta);
    const fechaDesdeMatch = !fechaDesde || (fechaNacimientoAlumno && fechaNacimientoAlumno >= fechaDesde);
    const fechaHastaMatch = !fechaHasta || (fechaNacimientoAlumno && fechaNacimientoAlumno <= fechaHasta);

    const sexoAlumno = String(obtenerSexoAlumno(a)).toLowerCase();
    const sexoMatch = filtroSexo === '' || sexoAlumno === filtroSexo.toLowerCase();

    const categoriaAlumno = normalizarCategoriaFiltro(a.categoria);
    const categoriasSeleccionadas = (filtroCategoria || []).map((item) => normalizarCategoriaFiltro(item));
    const categoriaMatch = categoriasSeleccionadas.length === 0 || categoriasSeleccionadas.includes(categoriaAlumno);

    const divisionAlumno = normalizarDivisionFiltro(a.division);
    const divisionesSeleccionadas = filtroDivision.map((item) => normalizarDivisionFiltro(item));
    const divisionMatch = divisionesSeleccionadas.length === 0 || divisionesSeleccionadas.includes(divisionAlumno);

    const tipoMensualidad = obtenerTipoMensualidadKey(a);
    const tipoMensualidadMatch = filtroTipoMensualidad === '' || tipoMensualidad === filtroTipoMensualidad;

    const estadoAlumno = String(obtenerEstadoAlumno(a)).toLowerCase();
    const estadoMatch = filtroEstado === '' || estadoAlumno === filtroEstado.toLowerCase();

    const pagoCuotasMatch =
      filtroPagoCuotas === ''
        ? true
        : filtroPagoCuotas === 'si'
          ? a.habilitar_pago_cuotas === true
          : !a.habilitar_pago_cuotas;
    const recargoMensualMatch =
      filtroRecargoMensual === ''
        ? true
        : filtroRecargoMensual === 'si'
          ? a.aplicar_recargo_mensualidad !== false
          : a.aplicar_recargo_mensualidad === false;
    const solvenciaMatch = filtroSolvencia === '' || obtenerSolvenciaAlumno(a) === filtroSolvencia;
    return nombreApellidoMatch && fechaDesdeMatch && fechaHastaMatch && sexoMatch && categoriaMatch && divisionMatch && tipoMensualidadMatch && estadoMatch && pagoCuotasMatch && recargoMensualMatch && solvenciaMatch;
  });
  alumnosFiltrados = [...alumnosFiltrados].sort((a, b) => {
    const nombreA = String(a?.nombres || '').trim();
    const nombreB = String(b?.nombres || '').trim();
    const apellidoA = String(a?.apellidos || '').trim();
    const apellidoB = String(b?.apellidos || '').trim();

    const compararNombres = nombreA.localeCompare(nombreB, 'es', { sensitivity: 'base' })
      || apellidoA.localeCompare(apellidoB, 'es', { sensitivity: 'base' });
    const sentido = ordenDireccion === 'asc' ? 1 : -1;
    if (ordenColumna === 'alumno') return compararNombres * sentido;

    const obtenerValor = (alumno) => {
      switch (ordenColumna) {
        case 'edad': return calcularEdad(alumno.fecha_nacimiento);
        case 'sexo': return obtenerSexoAlumno(alumno);
        case 'categoria': return alumno.categoria;
        case 'franela': return alumno.numero_franela;
        case 'mensualidad': return obtenerTipoMensualidad(alumno);
        default: return '';
      }
    };
    const esNumerico = ordenColumna === 'edad' || ordenColumna === 'franela';
    const normalizar = (valor) => {
      if (valor == null || String(valor).trim() === '' || valor === '-') return null;
      if (!esNumerico) return String(valor).trim();
      const numero = Number(valor);
      return Number.isFinite(numero) ? numero : null;
    };
    const valorA = normalizar(obtenerValor(a));
    const valorB = normalizar(obtenerValor(b));
    if (valorA === null && valorB === null) return compararNombres;
    if (valorA === null) return 1;
    if (valorB === null) return -1;
    const comparacion = esNumerico
      ? valorA - valorB
      : valorA.localeCompare(valorB, 'es', { sensitivity: 'base', numeric: true });
    return comparacion * sentido || compararNombres;
  });
  const alumnosPaginados = alumnosFiltrados.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage);

  const previewCreados = importPreviewData?.detalle?.creados || [];
  const previewOmitidos = importPreviewData?.detalle?.omitidos || [];
  const previewErrores = importPreviewData?.detalle?.errores || [];

  const createTotalPages = Math.max(1, Math.ceil(previewCreados.length / PREVIEW_PAGE_SIZE));
  const skipTotalPages = Math.max(1, Math.ceil(previewOmitidos.length / PREVIEW_PAGE_SIZE));
  const errorTotalPages = Math.max(1, Math.ceil(previewErrores.length / PREVIEW_PAGE_SIZE));

  const currentCreatePage = Math.min(previewCreatePage, createTotalPages - 1);
  const currentSkipPage = Math.min(previewSkipPage, skipTotalPages - 1);
  const currentErrorPage = Math.min(previewErrorPage, errorTotalPages - 1);

  const createdPageRows = previewCreados.slice(
    currentCreatePage * PREVIEW_PAGE_SIZE,
    (currentCreatePage + 1) * PREVIEW_PAGE_SIZE
  );
  const skippedPageRows = previewOmitidos.slice(
    currentSkipPage * PREVIEW_PAGE_SIZE,
    (currentSkipPage + 1) * PREVIEW_PAGE_SIZE
  );
  const errorPageRows = previewErrores.slice(
    currentErrorPage * PREVIEW_PAGE_SIZE,
    (currentErrorPage + 1) * PREVIEW_PAGE_SIZE
  );

  return (
    <Box sx={{ width: '100%', boxSizing: 'border-box' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, mb: 2, flexWrap: 'wrap', width: '100%' }}>
        <input
          ref={importInputRef}
          type="file"
          accept=".xlsx,.xls"
          style={{ display: 'none' }}
          onChange={handleImportFileSelected}
        />
        <Box sx={{ minWidth: 0, maxWidth: '100%' }}>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>Lista de Alumnos</Typography>
          <Typography variant="body2" sx={{ color: '#94a3b8' }}>
            Gestion centralizada de estudiantes y categorias.
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', width: { xs: '100%', md: 'auto' }, minWidth: 0 }}>
          <Button
            variant="contained"
            color="secondary"
            sx={{
              width: { xs: '100%', sm: 'auto' },
              py: 0.8,
              borderRadius: 999,
            }}
            startIcon={<PersonAddAlt1Icon />}
            onClick={() => navigate('/alumnos')}
          >
            Nueva inscripción
          </Button>
          <Button
            variant="outlined"
            sx={{ borderColor: '#e2e8f0', color: '#16a34a', fontWeight: 700, width: { xs: '100%', sm: 'auto' } }}
            startIcon={<TableChartIcon />}
            onClick={handleDownloadExcel}
          >
            Excel
          </Button>
          {esSuperAdmin && (
            <Button
              variant="outlined"
              sx={{ borderColor: '#e2e8f0', color: '#2563eb', fontWeight: 700, width: { xs: '100%', sm: 'auto' } }}
              startIcon={<UploadFileIcon />}
              onClick={openImportPicker}
              disabled={importLoading || importPreviewLoading || !tieneSedeEspecifica}
            >
              {importLoading || importPreviewLoading
                ? 'Importando...'
                : tieneSedeEspecifica
                  ? 'Importar Excel'
                  : 'Importar Excel (elige una sede)'}
            </Button>
          )}
          <Button
            variant="outlined"
            sx={{ borderColor: '#e2e8f0', color: '#ef4444', fontWeight: 700, width: { xs: '100%', sm: 'auto' } }}
            startIcon={<PictureAsPdfIcon />}
            onClick={handleDownloadPDF}
          >
            PDF
          </Button>
        </Box>
      </Box>
      {isMobile && (
        <Box sx={{ mb: 1.25, display: 'flex', justifyContent: 'flex-end' }}>
          <Button
            variant="outlined"
            size="small"
            onClick={() => setMostrarFiltrosMobile((prev) => !prev)}
            sx={{
              borderColor: '#cbd5e1',
              color: '#475569',
              fontWeight: 700,
              textTransform: 'none'
            }}
          >
            {mostrarFiltrosMobile ? 'Ocultar filtros' : 'Mostrar filtros'}
          </Button>
        </Box>
      )}

      {(!isMobile || mostrarFiltrosMobile) && (
      <Box
        sx={{
          width: '100%',
          maxWidth: '100%',
            minWidth: 0,
            boxSizing: 'border-box',
            bgcolor: '#fff',
          border: '1px solid #eef0f3',
          borderRadius: 3,
            p: { xs: 1.25, sm: 1.5, lg: 2 },
          mb: 2,
          display: 'grid',
            gap: { xs: 1.25, md: 1.5 },
          gridTemplateColumns: { xs: '1fr', md: 'repeat(auto-fit, minmax(145px, 1fr))' },
          '& .MuiInputBase-root': {
            height: 40
          },
          '& .MuiButton-root': {
            height: 40
          }
        }}
      >
        <Box>
          <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', letterSpacing: '0.06em', mb: 0.5 }}>ALUMNO</Typography>
          <TextField
            variant="outlined"
            size="small"
            placeholder="Nombre o apellido"
            value={filtroNombreApellido}
            onChange={e => setFiltroNombreApellido(e.target.value)}
            sx={{ width: '100%', '& .MuiInputBase-input': { py: 0.8, fontSize: 13 } }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start" sx={{ mr: 0.5 }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                </InputAdornment>
              )
            }}
          />
        </Box>
        <Box>
          <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', letterSpacing: '0.06em', mb: 0.5 }}>NAC. DESDE</Typography>
          <TextField
            type="date"
            size="small"
            value={filtroFechaNacimientoDesde}
            onChange={e => setFiltroFechaNacimientoDesde(e.target.value)}
            sx={{ width: '100%', '& .MuiInputBase-input': { py: 0.8, fontSize: 13 } }}
            InputLabelProps={{ shrink: true }}
          />
        </Box>
        <Box>
          <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', letterSpacing: '0.06em', mb: 0.5 }}>NAC. HASTA</Typography>
          <TextField
            type="date"
            size="small"
            value={filtroFechaNacimientoHasta}
            onChange={e => setFiltroFechaNacimientoHasta(e.target.value)}
            sx={{ width: '100%', '& .MuiInputBase-input': { py: 0.8, fontSize: 13 } }}
            InputLabelProps={{ shrink: true }}
          />
        </Box>
        <Box>
          <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', letterSpacing: '0.06em', mb: 0.5 }}>SEXO</Typography>
          <TextField
            select
            size="small"
            value={filtroSexo}
            onChange={(e) => setFiltroSexo(e.target.value)}
            sx={{ width: '100%', '& .MuiInputBase-input': { py: 0.8, fontSize: 13 } }}
          >
            <MenuItem value="">Todos</MenuItem>
            <MenuItem value="Femenino">Femenino</MenuItem>
            <MenuItem value="Masculino">Masculino</MenuItem>
          </TextField>
        </Box>
        <Box>
          <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', letterSpacing: '0.06em', mb: 0.5 }}>CATEGORÍA</Typography>
          <FormControl size="small" sx={{ width: '100%' }}>
            <Select
              multiple
            size="small"
            value={filtroCategoria}
              onChange={(e) => {
                const value = e.target.value;
                const nextValues = typeof value === 'string' ? value.split(',') : value;
                setFiltroCategoria(nextValues.includes(TODAS_CATEGORIAS_VALUE) ? [] : nextValues);
              }}
              displayEmpty
              renderValue={(selected) => {
                if (!selected || selected.length === 0) return 'Todas';
                return selected.join(', ');
              }}
              sx={{ '& .MuiSelect-select': { py: 0.8, fontSize: 13 } }}
            >
              <MenuItem value={TODAS_CATEGORIAS_VALUE}>
                <Checkbox size="small" checked={filtroCategoria.length === 0} />
                <Typography sx={{ fontSize: 13 }}>Todas las categorías</Typography>
              </MenuItem>
              {categoriasDisponibles.map((categoria) => (
                <MenuItem key={categoria} value={categoria}>
                  <Checkbox size="small" checked={filtroCategoria.includes(categoria)} />
                  <Typography sx={{ fontSize: 13 }}>{categoria}</Typography>
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </Box>
        <Box>
          <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', letterSpacing: '0.06em', mb: 0.5 }}>DIVISIÓN</Typography>
          <FormControl size="small" sx={{ width: '100%' }}>
            <Select
              multiple
              size="small"
              value={filtroDivision}
              onChange={(e) => {
                const value = e.target.value;
                const nextValues = typeof value === 'string' ? value.split(',') : value;
                setFiltroDivision(nextValues.includes(TODAS_DIVISIONES_VALUE) ? [] : nextValues);
              }}
              displayEmpty
              renderValue={(selected) => {
                if (!selected || selected.length === 0) return 'Todas';
                return selected.join(', ');
              }}
              sx={{ '& .MuiSelect-select': { py: 0.8, fontSize: 13 } }}
            >
              <MenuItem value={TODAS_DIVISIONES_VALUE}>
                <Checkbox size="small" checked={filtroDivision.length === 0} />
                <Typography sx={{ fontSize: 13 }}>Todas las divisiones</Typography>
              </MenuItem>
              {DIVISIONES_DISPONIBLES.map((division) => (
                <MenuItem key={division} value={division}>
                  <Checkbox size="small" checked={filtroDivision.includes(division)} />
                  <Typography sx={{ fontSize: 13 }}>{division}</Typography>
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </Box>
        <Box>
          <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', letterSpacing: '0.06em', mb: 0.5 }}>TIPO MENSUALIDAD</Typography>
          <TextField
            select
            size="small"
            value={filtroTipoMensualidad}
            onChange={(e) => setFiltroTipoMensualidad(e.target.value)}
            sx={{ width: '100%', '& .MuiInputBase-input': { py: 0.8, fontSize: 13 } }}
          >
            <MenuItem value="">Todos</MenuItem>
            <MenuItem value="monto_sede">Monto sede</MenuItem>
            <MenuItem value="media_beca">Media beca (50%)</MenuItem>
            <MenuItem value="monto_personalizado">Monto personalizado</MenuItem>
            <MenuItem value="beca_completa">Beca completa</MenuItem>
          </TextField>
        </Box>
        <Box>
          <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', letterSpacing: '0.06em', mb: 0.5 }}>ESTADO</Typography>
          <TextField
            select
            size="small"
            value={filtroEstado}
            onChange={(e) => setFiltroEstado(e.target.value)}
            sx={{ width: '100%', '& .MuiInputBase-input': { py: 0.8, fontSize: 13 } }}
          >
            <MenuItem value="">Todos</MenuItem>
            <MenuItem value="Activo">Activo</MenuItem>
            <MenuItem value="Baja">Baja</MenuItem>
          </TextField>
        </Box>
        <Box>
          <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', letterSpacing: '0.06em', mb: 0.5 }}>PAGO EN CUOTAS</Typography>
          <TextField
            select
            size="small"
            value={filtroPagoCuotas}
            onChange={e => setFiltroPagoCuotas(e.target.value)}
            sx={{ width: '100%', '& .MuiInputBase-input': { py: 0.8, fontSize: 13 } }}
          >
            <MenuItem value="">Todos</MenuItem>
            <MenuItem value="si">Habilitado</MenuItem>
            <MenuItem value="no">No habilitado</MenuItem>
          </TextField>
        </Box>
        <Box>
          <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', letterSpacing: '0.06em', mb: 0.5 }}>RECARGO MENSUAL</Typography>
          <TextField
            select
            size="small"
            value={filtroRecargoMensual}
            onChange={e => setFiltroRecargoMensual(e.target.value)}
            sx={{ width: '100%', '& .MuiInputBase-input': { py: 0.8, fontSize: 13 } }}
          >
            <MenuItem value="">Todos</MenuItem>
            <MenuItem value="si">Aplica</MenuItem>
            <MenuItem value="no">No aplica</MenuItem>
          </TextField>
        </Box>
        <Box>
          <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', letterSpacing: '0.06em', mb: 0.5 }}>SOLVENCIA</Typography>
          <TextField
            select
            size="small"
            value={filtroSolvencia}
            onChange={e => setFiltroSolvencia(e.target.value)}
            sx={{ width: '100%', '& .MuiInputBase-input': { py: 0.8, fontSize: 13 } }}
          >
            <MenuItem value="">Todos</MenuItem>
            <MenuItem value="solvente">Solvente</MenuItem>
            <MenuItem value="insolvente">Insolvente</MenuItem>
          </TextField>
        </Box>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 1,
            flexWrap: 'wrap',
            gridColumn: { xs: '1 / -1', md: 'auto' },
            alignSelf: 'end'
          }}
        >
          <Button
            variant="outlined"
            size="small"
            onClick={handleLimpiarFiltros}
            sx={{
              borderColor: '#cbd5e1',
              color: '#475569',
              fontWeight: 700,
              textTransform: 'none',
              width: '100%',
              minHeight: 40
            }}
          >
            Limpiar filtros
          </Button>
        </Box>
      </Box>
      )}
      <Box sx={{ display: 'none' }} />
      {loading ? (
        <Typography>Cargando...</Typography>
      ) : error ? (
        <Typography color="error">{error}</Typography>
      ) : isCompactTable ? (
        <Box sx={{ display: 'grid', gap: 1.5, width: '100%', boxSizing: 'border-box' }}>
          {alumnosPaginados.map((alumno) => (
            <Tooltip key={alumno._id} title={obtenerNombreCompletoAlumno(alumno)} arrow placement="top">
              <Paper
                onClick={() => navigate(`/alumno/${alumno._id}`)}
                sx={{
                  p: 1.5,
                  borderRadius: 3,
                  border: '1px solid #eef0f3',
                  boxShadow: '0 4px 12px rgba(15, 23, 42, 0.05)',
                    width: '100%',
                    boxSizing: 'border-box',
                    overflow: 'hidden',
                    overflowWrap: 'break-word',
                    cursor: 'pointer'
                  }}
              >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.2, minWidth: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.2, minWidth: 0, flex: 1 }}>
                  <Tooltip
                    title={esAlumnoActivo(alumno)
                      ? 'Alumno activo'
                      : `Motivo: ${alumno.motivo_baja?.trim() || 'No especificado'}`}
                    arrow
                  >
                    <Box
                      sx={{
                        width: 10,
                        height: 10,
                        borderRadius: '50%',
                        bgcolor: esAlumnoActivo(alumno) ? '#16a34a' : '#dc2626',
                        boxShadow: esAlumnoActivo(alumno)
                          ? '0 0 0 3px rgba(22, 163, 74, 0.14)'
                          : '0 0 0 3px rgba(220, 38, 38, 0.14)',
                        flexShrink: 0
                      }}
                    />
                  </Tooltip>
                  <Avatar
                    src={mediaUrl(alumno.foto) || ''}
                    alt={alumno.nombres}
                    sx={{ width: 40, height: 40, bgcolor: '#e0ecff', color: '#2563eb', fontWeight: 700, flexShrink: 0 }}
                  >
                    {`${alumno.nombres?.[0] || ''}${alumno.apellidos?.[0] || ''}`.toUpperCase()}
                  </Avatar>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 700, color: '#0f172a', lineHeight: 1.15 }} noWrap>
                      {obtenerNombreCompletoAlumno(alumno)}
                    </Typography>
                    <Typography sx={{ fontSize: 12, color: '#94a3b8' }}>
                      Edad: {calcularEdad(alumno.fecha_nacimiento) || '-'}
                    </Typography>
                    <Box sx={{ mt: 0.5 }}>
                      <SolvenciaChip alumno={alumno} />
                    </Box>
                  </Box>
                </Box>
              </Box>

              <Box sx={{ display: 'grid', gap: 0.4, mb: 1.1 }}>
                <Typography sx={{ fontSize: 12.5, color: '#475569' }}>
                  <strong>Sexo:</strong> {obtenerSexoAlumno(alumno)}
                </Typography>
                <Typography sx={{ fontSize: 12.5, color: '#475569' }}>
                  <strong>Categoría:</strong> {alumno.categoria || '-'}
                </Typography>
                <Typography sx={{ fontSize: 12.5, color: '#475569' }}>
                  <strong>Nro franela:</strong> {String(alumno.numero_franela ?? '-') || '-'}
                </Typography>
                <Typography sx={{ fontSize: 12.5, color: '#475569' }}>
                  <strong>Tipo de mensualidad:</strong> {obtenerTipoMensualidad(alumno)}
                </Typography>
                <Typography sx={{ fontSize: 12.5, color: '#475569' }}>
                  <strong>Representante:</strong> {alumno.representante && typeof alumno.representante === 'object'
                    ? `${alumno.representante.nombres} ${alumno.representante.apellidos}`
                    : (alumno.representante || '-')}
                </Typography>
                <Typography sx={{ fontSize: 12.5, color: '#64748b' }}>
                  <strong>Fecha nac.:</strong> {formatFecha(alumno.fecha_nacimiento) || '-'}
                </Typography>
              </Box>

              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                <Tooltip title="Ver detalles">
                  <IconButton aria-label="ver" size="small" sx={{ color: '#94a3b8', bgcolor: '#f8fafc', '&:hover': { bgcolor: '#eef2f7' } }} onClick={(e) => { e.stopPropagation(); navigate(`/alumno/${alumno._id}`); }}>
                    <VisibilityIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
                <Tooltip title="Editar">
                  <IconButton aria-label="editar" size="small" sx={{ color: '#94a3b8', bgcolor: '#f8fafc', '&:hover': { bgcolor: '#eef2f7' } }} onClick={(e) => { e.stopPropagation(); navigate(`/alumno/editar/${alumno._id}`); }}>
                    <EditIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
                <Tooltip title={descargandoFichaId === alumno._id ? 'Generando ficha tecnica...' : 'Descargar ficha tecnica'}>
                  <IconButton
                    aria-label="descargar ficha tecnica"
                    size="small"
                    sx={{ color: '#94a3b8', bgcolor: '#f8fafc', '&:hover': { bgcolor: '#eef2f7' } }}
                    disabled={descargandoFichaId === alumno._id}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDescargarFichaTecnica(alumno);
                    }}
                  >
                    <PictureAsPdfIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
                {!(alumno.dado_de_baja || alumno.activo === false) && (
                  <Tooltip title="Dar de baja">
                    <IconButton aria-label="dar de baja" size="small" sx={{ color: '#94a3b8', bgcolor: '#f8fafc', '&:hover': { bgcolor: '#eef2f7' } }} onClick={(e) => {
                      e.stopPropagation();
                      setBajaId(alumno._id);
                      setMotivoBaja('');
                      setFechaRetiro(getFechaHoyCaracas());
                      setDecisionMesRetiro('cobrar');
                    }}>
                      <PersonOffIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
                {(alumno.dado_de_baja || alumno.activo === false) && (
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, alignItems: 'center' }}>
                    <Tooltip title="Reingresar con cobro">
                      <IconButton aria-label="reingresar con cobro" size="small" sx={{ color: '#94a3b8', bgcolor: '#f8fafc', '&:hover': { bgcolor: '#eef2f7' } }} onClick={(e) => { e.stopPropagation(); openReactivarDialog(alumno); }}>
                        <ReplayIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Deshacer baja">
                      <IconButton aria-label="deshacer baja" size="small" sx={{ color: '#94a3b8', bgcolor: '#f8fafc', '&:hover': { bgcolor: '#eef2f7' } }} onClick={(e) => { e.stopPropagation(); setAnularBajaId(alumno._id); }}>
                        <UndoIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </Box>
                )}
                <Tooltip title={alumno.tiene_reposo_activo ? 'Gestionar reposos (activo)' : 'Gestionar reposos'}>
                  <IconButton
                    aria-label="gestionar reposos"
                    size="small"
                    sx={{
                      color: '#94a3b8',
                      bgcolor: '#f8fafc',
                      '&:hover': { bgcolor: '#eef2f7' }
                    }}
                    onClick={(e) => { e.stopPropagation(); navigate(`/alumno/reposos/${alumno._id}`); }}
                  >
                    <LocalHospitalIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
                <Tooltip title="Eliminar">
                  <IconButton aria-label="eliminar" size="small" sx={{ color: '#94a3b8', bgcolor: '#f8fafc', '&:hover': { bgcolor: '#eef2f7' } }} onClick={(e) => { e.stopPropagation(); setDeleteId(alumno._id); }}>
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
                {alumno.foto_cedula && (
                  <Tooltip title="Descargar cédula">
                    <IconButton
                      aria-label="descargar cédula"
                      size="small"
                      sx={{ color: '#94a3b8', bgcolor: '#f8fafc', '&:hover': { bgcolor: '#eef2f7' } }}
                      onClick={(e) => {
                        e.stopPropagation();
                        const link = document.createElement('a');
                        link.href = alumno.foto_cedula;
                        link.download = `cedula_${alumno.nombres}_${alumno.apellidos}.jpg`;
                        document.body.appendChild(link);
                        link.click();
                        document.body.removeChild(link);
                      }}
                    >
                      <DownloadIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
              </Box>
              </Paper>
            </Tooltip>
          ))}

          <Paper sx={{ borderRadius: 3, border: '1px solid #eef0f3' }}>
            <TablePagination
              component="div"
              count={alumnosFiltrados.length}
              page={page}
              onPageChange={handleChangePage}
              rowsPerPage={rowsPerPage}
              onRowsPerPageChange={handleChangeRowsPerPage}
              rowsPerPageOptions={[5, 10, 25]}
              labelRowsPerPage="Filas por página:"
              showFirstButton
              showLastButton
              sx={{
                width: '100%',
                '& .MuiTablePagination-toolbar': {
                  minHeight: 44,
                  px: 1,
                  flexWrap: 'wrap',
                  rowGap: 0.5
                },
                '& .MuiTablePagination-selectLabel, & .MuiTablePagination-displayedRows': {
                  m: 0,
                  fontSize: 12
                }
              }}
            />
          </Paper>
        </Box>
      ) : (
        <TableContainer
          component={Paper}
          sx={{
            borderRadius: 3,
            overflowX: 'auto',
            overflowY: 'hidden',
            maxWidth: '100%',
            boxShadow: '0 6px 18px rgba(15, 23, 42, 0.06)'
          }}
        >
          <Table sx={{ width: '100%', minWidth: 1060, tableLayout: 'fixed' }}>
            <TableHead>
              <TableRow sx={{ backgroundColor: '#f8fafc' }}>
                {[
                  { campo: 'alumno', titulo: 'ALUMNO', ancho: '28%' },
                  { campo: 'edad', titulo: 'EDAD', ancho: '6%' },
                  { campo: 'sexo', titulo: 'SEXO', ancho: '8%' },
                  { campo: 'categoria', titulo: 'CATEGORÍA', ancho: '11%' },
                  { campo: 'franela', titulo: 'FRANELA', ancho: '7%' },
                  { campo: 'mensualidad', titulo: 'TIPO DE MENSUALIDAD', ancho: '17%' }
                ].map(({ campo, titulo, ancho }) => (
                  <TableCell
                    key={campo}
                    sortDirection={ordenColumna === campo ? ordenDireccion : false}
                    sx={{ width: ancho, color: '#64748b', fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', px: campo === 'alumno' ? 1.5 : 1 }}
                  >
                    <TableSortLabel
                      active={ordenColumna === campo}
                      direction={ordenColumna === campo ? ordenDireccion : 'asc'}
                      onClick={() => handleOrdenar(campo)}
                      aria-label={`Ordenar por ${titulo.toLowerCase()} ${ordenColumna === campo && ordenDireccion === 'asc' ? 'descendente' : 'ascendente'}`}
                      sx={{ '& .MuiTableSortLabel-icon': { fontSize: 16, mx: 0.25 } }}
                    >
                      {titulo}
                    </TableSortLabel>
                  </TableCell>
                ))}
                <TableCell sx={{ width: '23%', color: '#64748b', fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', textAlign: 'center', px: 1 }}>ACCIONES</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {alumnosPaginados.map((alumno) => (
                <Tooltip key={alumno._id} title={obtenerNombreCompletoAlumno(alumno)} arrow placement="top">
                  <TableRow
                    onClick={() => navigate(`/alumno/${alumno._id}`)}
                    sx={{ '& td': { borderBottom: '1px solid #eef0f3', py: 2, px: 1 }, '&:hover': { backgroundColor: '#fafafa' }, cursor: 'pointer' }}
                  >
                  <TableCell sx={{ px: 1.5 }}>
                    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, minWidth: 0 }}>
                      <Tooltip
                        title={esAlumnoActivo(alumno)
                          ? 'Alumno activo'
                          : `Motivo: ${alumno.motivo_baja?.trim() || 'No especificado'}`}
                        arrow
                      >
                        <Box
                          sx={{
                            width: 10,
                            height: 10,
                            borderRadius: '50%',
                            bgcolor: esAlumnoActivo(alumno) ? '#16a34a' : '#dc2626',
                            boxShadow: esAlumnoActivo(alumno)
                              ? '0 0 0 3px rgba(22, 163, 74, 0.14)'
                              : '0 0 0 3px rgba(220, 38, 38, 0.14)',
                            flexShrink: 0
                          }}
                        />
                      </Tooltip>
                      <Avatar
                        src={mediaUrl(alumno.foto) || ''}
                        alt={alumno.nombres}
                        sx={{ width: 38, height: 38, bgcolor: '#e0ecff', color: '#2563eb', fontWeight: 700, flexShrink: 0 }}
                      >
                        {`${alumno.nombres?.[0] || ''}${alumno.apellidos?.[0] || ''}`.toUpperCase()}
                      </Avatar>
                      <Box sx={{ minWidth: 0, maxWidth: '100%' }}>
                        <Typography sx={{ fontWeight: 700, color: '#0f172a', lineHeight: 1.1, whiteSpace: 'normal', wordBreak: 'break-word' }}>
                          {obtenerNombreCompletoAlumno(alumno)}
                        </Typography>
                        <Typography sx={{ fontSize: 12, color: '#94a3b8' }}>
                          Fecha Nac: {formatFecha(alumno.fecha_nacimiento) || '-'}
                        </Typography>
                        <Box sx={{ mt: 0.5 }}>
                          <SolvenciaChip alumno={alumno} />
                        </Box>
                        {/* Eliminado chip de pago extendido en mobile */}
                      </Box>
                    </Box>
                  </TableCell>
                  <TableCell sx={{ color: '#64748b', fontWeight: 600, px: 1 }}>{calcularEdad(alumno.fecha_nacimiento)}</TableCell>
                  <TableCell sx={{ color: '#64748b', fontWeight: 600, px: 1 }}>{obtenerSexoAlumno(alumno)}</TableCell>
                  <TableCell sx={{ color: '#64748b', px: 1 }}>
                    <Typography sx={{ fontSize: 14, fontWeight: 600, lineHeight: 1.2 }}>{alumno.categoria || '-'}</Typography>
                    {alumno.division && <Typography sx={{ mt: 0.25, fontSize: 11, color: '#94a3b8', lineHeight: 1.2 }}>{obtenerDivisionAlumno(alumno.division)}</Typography>}
                  </TableCell>
                  <TableCell sx={{ color: '#64748b', fontWeight: 600, px: 1 }}>{String(alumno.numero_franela ?? '-') || '-'}</TableCell>
                  <TableCell sx={{ color: '#64748b', fontWeight: 600, px: 1 }}>
                    {obtenerTipoMensualidad(alumno)}
                  </TableCell>
                  <TableCell sx={{ textAlign: 'center', whiteSpace: 'nowrap', px: 1 }}>
                    <Box sx={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 0.25, maxWidth: '100%' }}>
                      <Tooltip title="Ver detalles">
                        <IconButton aria-label="ver" size="small" sx={{ color: '#94a3b8', p: 0.5 }} onClick={(e) => { e.stopPropagation(); navigate(`/alumno/${alumno._id}`); }}>
                          <VisibilityIcon />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Editar">
                        <IconButton aria-label="editar" size="small" sx={{ color: '#94a3b8', p: 0.5 }} onClick={(e) => { e.stopPropagation(); navigate(`/alumno/editar/${alumno._id}`); }}>
                          <EditIcon />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title={descargandoFichaId === alumno._id ? 'Generando ficha tecnica...' : 'Descargar ficha tecnica'}>
                        <IconButton
                          aria-label="descargar ficha tecnica"
                          size="small"
                          sx={{ color: '#94a3b8', p: 0.5 }}
                          disabled={descargandoFichaId === alumno._id}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDescargarFichaTecnica(alumno);
                          }}
                        >
                          <PictureAsPdfIcon />
                        </IconButton>
                      </Tooltip>
                      {!(alumno.dado_de_baja || alumno.activo === false) && (
                        <Tooltip title="Dar de baja">
                          <IconButton aria-label="dar de baja" size="small" sx={{ color: '#94a3b8', p: 0.5 }} onClick={(e) => {
                            e.stopPropagation();
                            setBajaId(alumno._id);
                            setMotivoBaja('');
                            setFechaRetiro(getFechaHoyCaracas());
                            setDecisionMesRetiro('cobrar');
                          }}>
                            <PersonOffIcon />
                          </IconButton>
                        </Tooltip>
                      )}
                      {(alumno.dado_de_baja || alumno.activo === false) && (
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, width: '100%', minWidth: 0 }}>
                          <Tooltip title="Reingresar con cobro">
                            <IconButton aria-label="reingresar con cobro" size="small" sx={{ color: '#94a3b8', bgcolor: '#f8fafc', '&:hover': { bgcolor: '#eef2f7' } }} onClick={(e) => { e.stopPropagation(); openReactivarDialog(alumno); }}>
                              <ReplayIcon />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Deshacer baja">
                            <IconButton aria-label="deshacer baja" size="small" sx={{ color: '#94a3b8', bgcolor: '#f8fafc', '&:hover': { bgcolor: '#eef2f7' } }} onClick={(e) => { e.stopPropagation(); setAnularBajaId(alumno._id); }}>
                              <UndoIcon />
                            </IconButton>
                          </Tooltip>
                        </Box>
                      )}
                      <Tooltip title={alumno.tiene_reposo_activo ? 'Gestionar reposos (activo)' : 'Gestionar reposos'}>
                        <IconButton
                          aria-label="gestionar reposos"
                          size="small"
                          sx={{
                            color: '#94a3b8',
                            p: 0.5,
                            bgcolor: '#f8fafc',
                            '&:hover': { bgcolor: '#eef2f7' }
                          }}
                          onClick={(e) => { e.stopPropagation(); navigate(`/alumno/reposos/${alumno._id}`); }}
                        >
                          <LocalHospitalIcon />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Eliminar">
                        <IconButton aria-label="eliminar" size="small" sx={{ color: '#94a3b8', p: 0.5, bgcolor: '#f8fafc', '&:hover': { bgcolor: '#eef2f7' } }} onClick={(e) => { e.stopPropagation(); setDeleteId(alumno._id); }}>
                          <DeleteIcon />
                        </IconButton>
                      </Tooltip>
                      {alumno.foto_cedula && (
                        <Tooltip title="Descargar cédula">
                          <IconButton
                            aria-label="descargar cédula"
                            size="small"
                            sx={{ color: '#94a3b8', p: 0.5, bgcolor: '#f8fafc', '&:hover': { bgcolor: '#eef2f7' } }}
                            onClick={(e) => {
                              e.stopPropagation();
                              const link = document.createElement('a');
                              link.href = alumno.foto_cedula;
                              link.download = `cedula_${alumno.nombres}_${alumno.apellidos}.jpg`;
                              document.body.appendChild(link);
                              link.click();
                              document.body.removeChild(link);
                            }}
                          >
                            <DownloadIcon />
                          </IconButton>
                        </Tooltip>
                      )}
                    </Box>
                  </TableCell>
                  </TableRow>
                </Tooltip>
              ))}
            </TableBody>
          </Table>
          <TablePagination
            component="div"
            count={alumnosFiltrados.length}
            page={page}
            onPageChange={handleChangePage}
            rowsPerPage={rowsPerPage}
            onRowsPerPageChange={handleChangeRowsPerPage}
            rowsPerPageOptions={[5, 10, 25]}
            labelRowsPerPage="Filas por página:"
            showFirstButton
            showLastButton
          />
        </TableContainer>
      )}
      <Dialog open={!!deleteId} onClose={() => setDeleteId(null)}>
        <DialogTitle>¿Eliminar alumno?</DialogTitle>
        <DialogContent>¿Estás seguro de que deseas eliminar este alumno? Esta acción no se puede deshacer.</DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteId(null)} disabled={deleteLoading}>Cancelar</Button>
          <Button onClick={handleDeleteAlumno} color="error" variant="contained" disabled={deleteLoading}>
            {deleteLoading ? 'Eliminando...' : 'Eliminar'}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog
        open={!!bajaId}
        onClose={handleCloseBajaDialog}
        fullWidth
        maxWidth="sm"
        scroll="paper"
        BackdropProps={{ sx: { backgroundColor: 'rgba(255, 255, 255, 0.08)', backdropFilter: 'blur(4px)' } }}
        PaperProps={{
          sx: {
            m: { xs: 1, sm: 3 },
            width: { xs: 'calc(100% - 16px)', sm: '100%' },
            maxHeight: { xs: 'calc(100% - 16px)', sm: 'calc(100% - 48px)' },
            borderRadius: { xs: 2, sm: 2.5 }
          }
        }}
      >
        <DialogTitle sx={{ position: 'relative', pl: { xs: 2, sm: 3 }, pr: { xs: 6, sm: 7 }, pt: { xs: 4, sm: 4.5 }, pb: 1 }}>
          <Typography component="div" sx={{ fontSize: { xs: 18, sm: 20 }, fontWeight: 800, color: '#0f172a', lineHeight: 1.25 }}>
            ¿Dar de baja al alumno?
          </Typography>
          {alumnoBaja && (
            <Typography component="div" sx={{ mt: 0.4, color: '#64748b', fontSize: { xs: 12, sm: 13 }, fontWeight: 600, lineHeight: 1.35 }}>
              Alumno: {obtenerNombreCompletoAlumno(alumnoBaja)}
            </Typography>
          )}
          <IconButton
            aria-label="Cerrar"
            onClick={handleCloseBajaDialog}
            disabled={bajaLoading}
            size="small"
            sx={{
              position: 'absolute',
              right: { xs: 10, sm: 14 },
              top: { xs: 10, sm: 14 },
              width: 36,
              height: 36,
              color: '#64748b',
              '&:hover': { color: '#0f172a', bgcolor: '#f1f5f9' }
            }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent sx={{ px: { xs: 2, sm: 3 }, pb: 2 }}>
          <Typography sx={{ mb: 2, color: '#475569', fontSize: { xs: 13, sm: 14 }, lineHeight: 1.5 }}>
            Registra la fecha real del retiro y decide qué hacer con la mensualidad de ese mes.
          </Typography>
          <TextField
            fullWidth
            type="date"
            label="Fecha del retiro"
            value={fechaRetiro}
            onChange={(e) => setFechaRetiro(e.target.value)}
            InputLabelProps={{ shrink: true }}
            sx={{ mb: 2 }}
            inputProps={{ max: getFechaHoyCaracas() }}
          />
          <FormControl component="fieldset" fullWidth sx={{ mb: 2 }}>
            <Typography variant="subtitle2" sx={{ fontWeight: 800, color: '#0f172a', mb: 0.75 }}>
              ¿Qué deseas hacer con {mensualidadMesRetiro ? formatPeriodoMensualidad(mensualidadMesRetiro) : 'el mes del retiro'}?
            </Typography>
            <RadioGroup
              value={decisionMesRetiro}
              onChange={(e) => setDecisionMesRetiro(e.target.value)}
              sx={{ gap: 1 }}
            >
              <FormControlLabel
                value="cobrar"
                control={<Radio />}
                sx={{ m: 0, px: { xs: 0.75, sm: 1.25 }, py: 0.75, alignItems: 'flex-start', border: '1px solid', borderColor: decisionMesRetiro === 'cobrar' ? '#1d4ed8' : '#e2e8f0', borderRadius: 1.5, bgcolor: decisionMesRetiro === 'cobrar' ? '#eff6ff' : '#fff', '& .MuiFormControlLabel-label': { minWidth: 0 } }}
                label={
                  <Box sx={{ pt: 0.5 }}>
                    <Typography variant="body2" sx={{ fontWeight: 800 }}>Cobrar este mes</Typography>
                    <Typography variant="caption" sx={{ color: '#64748b' }}>La mensualidad se conserva y, si está pendiente, quedará Insolvente.</Typography>
                  </Box>
                }
              />
              <FormControlLabel
                value="no_cobrar"
                disabled={mesRetiroTieneMovimiento}
                control={<Radio />}
                sx={{ m: 0, px: { xs: 0.75, sm: 1.25 }, py: 0.75, alignItems: 'flex-start', border: '1px solid', borderColor: decisionMesRetiro === 'no_cobrar' ? '#15803d' : '#e2e8f0', borderRadius: 1.5, bgcolor: decisionMesRetiro === 'no_cobrar' ? '#f0fdf4' : '#fff', '& .MuiFormControlLabel-label': { minWidth: 0 } }}
                label={
                  <Box sx={{ pt: 0.5 }}>
                    <Typography variant="body2" sx={{ fontWeight: 800 }}>No cobrar este mes</Typography>
                    <Typography variant="caption" sx={{ color: '#64748b' }}>La mensualidad se conserva como Exonerada y no quedará deuda.</Typography>
                  </Box>
                }
              />
            </RadioGroup>
            {mesRetiroTieneMovimiento && (
              <Typography variant="caption" sx={{ mt: 0.75, color: '#9a3412', fontWeight: 700 }}>
                Esta mensualidad está {mensualidadMesRetiro?.estatus}. Se conservará sin cambios porque ya tiene un movimiento registrado.
              </Typography>
            )}
          </FormControl>
          <Box sx={{ mb: 2, overflow: 'hidden', borderRadius: 1.5, bgcolor: '#fff', border: '1px solid #dbe3ee' }}>
            <Box sx={{ px: 1.5, py: 1, bgcolor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 800, color: '#0f172a' }}>
              {bajaPreviewLoading ? 'Consultando mensualidades...' : 'Resumen de mensualidades'}
              </Typography>
            </Box>
            {bajaPreviewError && (
              <Box sx={{ px: 1.5, py: 1.25, bgcolor: '#fff7ed', borderBottom: '1px solid #fed7aa' }}>
                <Typography variant="body2" sx={{ color: '#9a3412', fontWeight: 700 }}>
                  {bajaPreviewError}
                </Typography>
              </Box>
            )}
            {!bajaPreviewError && bajaMensualidadesBloqueadas.length > 0 && (
              <Box sx={{ px: 1.5, py: 1.25, bgcolor: '#fff7ed', borderBottom: '1px solid #fed7aa' }}>
                <Typography variant="body2" sx={{ color: '#9a3412', fontWeight: 800 }}>
                  No se puede completar la baja todavía.
                </Typography>
                <Typography variant="caption" sx={{ display: 'block', mt: 0.25, color: '#9a3412' }}>
                  Hay pagos o movimientos registrados en: {bajaMensualidadesBloqueadas.map((mensualidad) => formatPeriodoMensualidad(mensualidad)).join(' · ')}. Revisa esas mensualidades antes de continuar.
                </Typography>
              </Box>
            )}
            {!bajaPreviewError && (
              <>
            <Box sx={{ px: 1.5, py: 1.25, display: 'flex', gap: 1.25, alignItems: 'flex-start' }}>
              <Box sx={{ width: 30, height: 30, flex: '0 0 30px', borderRadius: 1, display: 'grid', placeItems: 'center', bgcolor: decisionMesRetiro === 'cobrar' ? '#fff7ed' : '#ecfdf5', color: decisionMesRetiro === 'cobrar' ? '#c2410c' : '#047857' }}>
                <EventAvailableIcon sx={{ fontSize: 18 }} />
              </Box>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
                  <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 800, textTransform: 'uppercase' }}>Mes del retiro</Typography>
                  {mensualidadMesRetiro && (
                    <Box component="span" sx={{ px: 1, py: 0.25, borderRadius: 1, bgcolor: decisionMesRetiro === 'cobrar' ? '#ffedd5' : '#d1fae5', color: decisionMesRetiro === 'cobrar' ? '#9a3412' : '#065f46', fontSize: 11, fontWeight: 800 }}>
                      {mesRetiroTieneMovimiento ? mensualidadMesRetiro.estatus : decisionMesRetiro === 'cobrar' ? 'Quedará Insolvente' : 'Quedará Exonerado'}
                    </Box>
                  )}
                </Box>
                <Typography variant="body2" sx={{ mt: 0.25, color: '#0f172a', fontWeight: 700 }}>
                  {mensualidadMesRetiro ? formatPeriodoMensualidad(mensualidadMesRetiro) : 'Sin mensualidad generada'}
                </Typography>
                <Typography variant="caption" sx={{ display: 'block', mt: 0.2, color: '#64748b' }}>
                  {mesRetiroTieneMovimiento
                    ? `Se conservará sin cambios porque su estado actual es ${mensualidadMesRetiro?.estatus}.`
                    : decisionMesRetiro === 'cobrar'
                      ? 'Se conserva como deuda pendiente del alumno.'
                      : 'Se conserva como registro, pero no genera deuda.'}
                </Typography>
              </Box>
            </Box>
            <Box sx={{ mx: 1.5, borderTop: '1px solid #eef2f7' }} />
            <Box sx={{ px: 1.5, py: 1.25, display: 'flex', gap: 1.25, alignItems: 'flex-start' }}>
              <Box sx={{ width: 30, height: 30, flex: '0 0 30px', borderRadius: 1, display: 'grid', placeItems: 'center', bgcolor: bajaPreview.length ? '#fef2f2' : '#f1f5f9', color: bajaPreview.length ? '#dc2626' : '#64748b' }}>
                <DeleteSweepIcon sx={{ fontSize: 18 }} />
              </Box>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
                  <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 800, textTransform: 'uppercase' }}>Meses posteriores</Typography>
                  <Box component="span" sx={{ px: 1, py: 0.25, borderRadius: 1, bgcolor: bajaPreview.length ? '#fee2e2' : '#e2e8f0', color: bajaPreview.length ? '#991b1b' : '#475569', fontSize: 11, fontWeight: 800 }}>
                    {bajaPreview.length} por eliminar
                  </Box>
                </Box>
                <Typography variant="body2" sx={{ mt: 0.35, color: bajaPreview.length ? '#991b1b' : '#64748b', fontWeight: bajaPreview.length ? 700 : 500 }}>
                  {bajaPreview.length > 0
                    ? bajaPreview.map((mensualidad) => formatPeriodoMensualidad(mensualidad)).join(' · ')
                    : 'No hay mensualidades posteriores generadas.'}
                </Typography>
              </Box>
            </Box>
              </>
            )}
          </Box>
          <TextField
            fullWidth
            multiline
            minRows={3}
            label="Motivo de baja"
            placeholder="Opcional"
            value={motivoBaja}
            onChange={(e) => setMotivoBaja(e.target.value)}
          />
        </DialogContent>
        <DialogActions sx={{ px: { xs: 2, sm: 3 }, py: { xs: 1.5, sm: 2 }, gap: 1, borderTop: '1px solid #eef2f7', bgcolor: '#fafbfc', flexDirection: { xs: 'column-reverse', sm: 'row' }, '& > :not(style) ~ :not(style)': { ml: { xs: 0, sm: 1 } }, '& .MuiButton-root': { width: { xs: '100%', sm: 'auto' } } }}>
          <Button
            onClick={handleCloseBajaDialog}
            disabled={bajaLoading}
            variant="outlined"
            sx={{
              minWidth: 104,
              minHeight: { xs: 44, sm: 40 },
              borderColor: '#cbd5e1',
              color: '#334155',
              fontWeight: 800,
              borderRadius: 1.5,
              '&:hover': { borderColor: '#94a3b8', bgcolor: '#f1f5f9' }
            }}
          >
            Cancelar
          </Button>
          <Button
            onClick={handleBajaAlumno}
            startIcon={<PersonOffIcon />}
            variant="contained"
            color="primary"
            disabled={bajaLoading || bajaPreviewLoading || Boolean(bajaPreviewError) || bajaMensualidadesBloqueadas.length > 0 || !fechaRetiro}
            sx={{
              minWidth: 142,
              minHeight: { xs: 44, sm: 40 },
              px: 2.25,
              borderRadius: 1.5,
              fontWeight: 800,
              '&.Mui-disabled': { bgcolor: '#e2e8f0', color: '#94a3b8', boxShadow: 'none' }
            }}
          >
            {bajaLoading ? 'Procesando...' : 'Dar de baja'}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog
        open={!!anularBajaId}
        onClose={() => { if (!anularBajaLoading) setAnularBajaId(null); }}
      >
        <DialogTitle>¿Deshacer baja?</DialogTitle>
        <DialogContent>
          <Typography sx={{ mb: 1.5 }}>
            Esta acción solo revierte la baja del alumno.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAnularBajaId(null)} disabled={anularBajaLoading}>Cancelar</Button>
          <Button onClick={handleAnularBajaAlumno} variant="contained" disabled={anularBajaLoading} sx={{ bgcolor: '#d97706', '&:hover': { bgcolor: '#b45309' } }}>
            {anularBajaLoading ? 'Procesando...' : 'Deshacer baja'}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog
        open={!!reactivarId}
        onClose={closeReactivarDialog}
        fullWidth
        maxWidth="lg"
        scroll="paper"
        BackdropProps={{ sx: { backgroundColor: 'rgba(255, 255, 255, 0.08)', backdropFilter: 'blur(4px)' } }}
        PaperProps={{
          sx: {
            borderRadius: 3,
            boxShadow: '0 18px 40px rgba(15, 23, 42, 0.18)',
            width: { xs: 'calc(100% - 16px)', md: 'min(1100px, 96vw)' },
            maxWidth: '1100px',
            px: { xs: 0.5, sm: 1.5 },
            py: 0.5
          }
        }}
      >
        <DialogTitle sx={{ fontWeight: 800, color: '#0f172a', pb: 0.5 }}>
          Reingreso y reactivacion
        </DialogTitle>
        <DialogContent sx={{ pt: 1.25, pb: 1.5 }}>
          <Typography sx={{ color: '#64748b', mb: 1.25 }}>
            Registra el cobro de reingreso con montos separados por concepto para mantener trazabilidad.
          </Typography>

          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: 'minmax(290px, 380px) minmax(0, 1fr)' },
              gap: 1.75,
              alignItems: 'start'
            }}
          >
            <Box sx={{ display: 'grid', gap: 1.25 }}>
              <Box
                sx={{
                  p: 1.5,
                  borderRadius: 2.5,
                  border: '1px solid #dbe3ef',
                  borderLeft: '4px solid #f97316',
                  background: 'linear-gradient(135deg, #f8fbff 0%, #fdfdfd 100%)'
                }}
              >
                <Typography sx={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#64748b', mb: 0.5 }}>
                  Datos base
                </Typography>
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr auto' }, gap: 0.55, alignItems: 'center' }}>
                  <Typography variant="body2" sx={{ color: '#334155' }}>Alumno</Typography>
                  <Typography variant="body2" sx={{ color: '#0f172a', fontWeight: 800 }}>
                    {alumnoReactivar ? `${alumnoReactivar.nombres || ''} ${alumnoReactivar.apellidos || ''}`.trim() : '-'}
                  </Typography>
                  <Typography variant="body2" sx={{ color: '#334155' }}>Sede</Typography>
                  <Typography variant="body2" sx={{ color: '#0f172a', fontWeight: 800 }}>
                    {alumnoReactivar?.sede?.nombre || '-'}
                  </Typography>
                  <Typography variant="body2" sx={{ color: '#334155' }}>Monto base sede</Typography>
                  <Typography variant="body2" sx={{ color: '#0f172a', fontWeight: 800 }}>
                    {alumnoReactivar?.sede?.costo !== undefined && alumnoReactivar?.sede?.costo !== null
                      ? `$${Number(alumnoReactivar.sede.costo).toFixed(2)}`
                      : 'No disponible'}
                  </Typography>
                  <Typography variant="body2" sx={{ color: '#334155' }}>Fecha de baja</Typography>
                  <Typography variant="body2" sx={{ color: '#0f172a', fontWeight: 800 }}>
                    {formatFecha(alumnoReactivar?.fecha_baja) || '-'}
                  </Typography>
                  <Typography variant="body2" sx={{ color: '#334155' }}>Ultima mensualidad generada</Typography>
                  <Typography variant="body2" sx={{ color: '#0f172a', fontWeight: 800 }}>
                    {reactivarUltimaMensualidadLoading
                      ? 'Consultando...'
                      : (reactivarUltimaMensualidad ? formatPeriodoMensualidad(reactivarUltimaMensualidad) : 'No generada')}
                  </Typography>
                  <Typography variant="body2" sx={{ color: '#334155' }}>Estatus de ultima mensualidad</Typography>
                  <Typography variant="body2" sx={{ color: '#0f172a', fontWeight: 800 }}>
                    {reactivarUltimaMensualidadLoading
                      ? 'Consultando...'
                      : (reactivarUltimaMensualidad?.estatus || '-')}
                  </Typography>
                </Box>
              </Box>

              <Box
                sx={{
                  p: 1.5,
                  borderRadius: 2.5,
                  border: '1px solid #1e2a57',
                  background: '#0B0F2A'
                }}
              >
                <Typography sx={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#cbd5e1', mb: 0.7 }}>
                  Resumen de reingreso
                </Typography>
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr auto' }, gap: 0.65, alignItems: 'center' }}>
                  <Typography variant="body2" sx={{ color: '#e2e8f0', fontWeight: 700 }}>Total USD</Typography>
                  <Typography sx={{ color: '#ffffff', fontWeight: 900, fontSize: 20, lineHeight: 1.1 }}>
                    ${totalReingresoUsd.toFixed(2)}
                  </Typography>
                  <Typography variant="body2" sx={{ color: '#e2e8f0', fontWeight: 700 }}>Pagado USD</Typography>
                  <Typography variant="body2" sx={{ color: '#ffffff', fontWeight: 800 }}>
                    ${montoPagadoReingresoUsd.toFixed(2)}
                  </Typography>
                  <Typography variant="body2" sx={{ color: '#e2e8f0', fontWeight: 700 }}>Saldo a favor a aplicar USD</Typography>
                  <Typography variant="body2" sx={{ color: '#ffffff', fontWeight: 800 }}>
                    {creditoDisponibleReingreso === null ? 'Sin consultar' : `$${creditoReingresoUsd.toFixed(2)}`}
                  </Typography>
                  <Typography variant="body2" sx={{ color: '#e2e8f0', fontWeight: 700 }}>Saldo USD</Typography>
                  <Typography variant="body2" sx={{ color: '#ffffff', fontWeight: 800 }}>
                    {creditoDisponibleReingreso === null ? 'Sin consultar' : `$${saldoReingresoUsd.toFixed(2)}`}
                  </Typography>
                </Box>
              </Box>
            </Box>

            <Box sx={{ display: 'grid', gap: 1.25 }}>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'repeat(3, minmax(0, 1fr))' }, gap: 1.15 }}>
                <TextField
                  label="Fecha de reingreso"
                  type="date"
                  value={reactivarForm.fechaReingreso}
                  onChange={(e) => setReactivarForm((prev) => ({ ...prev, fechaReingreso: e.target.value }))}
                  InputLabelProps={{ shrink: true }}
                  inputProps={{ min: minFechaReingreso || undefined }}
                  helperText={minFechaReingreso ? `Disponible desde ${formatFecha(minFechaReingreso)}.` : ''}
                  fullWidth
                  size="small"
                  sx={modalInputSx}
                />
                <TextField
                  label="Monto de reingreso (USD)"
                  type="number"
                  value={reactivarForm.montoReingreso}
                  onChange={(e) => setReactivarForm((prev) => ({ ...prev, montoReingreso: e.target.value }))}
                  inputProps={{ min: 0, step: '0.01' }}
                  InputProps={{ startAdornment: <InputAdornment position="start">$</InputAdornment> }}
                  fullWidth
                  size="small"
                  sx={modalInputSx}
                />
                <TextField
                  label="Primera mensualidad (USD)"
                  type="number"
                  value={reactivarForm.montoMensualidad}
                  onChange={(e) => setReactivarForm((prev) => ({ ...prev, montoMensualidad: e.target.value }))}
                  inputProps={{ min: 0, step: '0.01' }}
                  InputProps={{ startAdornment: <InputAdornment position="start">$</InputAdornment> }}
                  helperText="Solo aplica al primer mes generado (prorrateo opcional)."
                  fullWidth
                  size="small"
                  sx={modalInputSx}
                />
              </Box>

              <MuiAlert
                severity={periodosReingresoPreview.length ? 'info' : 'warning'}
                sx={{
                  borderRadius: 2,
                  border: '1px solid #dbeafe',
                  backgroundColor: '#eff6ff',
                  color: '#1e3a8a',
                  '& .MuiAlert-icon': { color: '#2563eb' }
                }}
              >
                <Typography sx={{ fontWeight: 700, fontSize: 12.5, mb: 0.25 }}>
                  Mensualidades a generar segun fecha de reingreso
                </Typography>
                <Typography sx={{ fontSize: 12.5 }}>
                  {periodosReingresoPreview.length
                    ? periodosReingresoPreview.map((periodo) => formatPeriodoMensualidad(periodo)).join(', ')
                    : 'No hay periodos pendientes por generar desde la fecha seleccionada.'}
                </Typography>
                {primerPeriodoReingreso && (
                  <Typography sx={{ fontSize: 12.5, mt: 0.5 }}>
                    El pago registrado aqui cubrira primero <strong>{formatPeriodoMensualidad(primerPeriodoReingreso)}</strong>. El excedente se abonara a las deudas pendientes, incluidas las anteriores al retiro, en orden cronologico. Solo quedara saldo a favor si no hay mas deuda.
                  </Typography>
                )}
                <Typography sx={{ fontSize: 12.5, mt: 0.5 }}>
                  Las mensualidades posteriores se generan con el monto base configurado del alumno/sede.
                </Typography>
                <Typography sx={{ fontSize: 12.5, mt: 0.5 }}>
                  El saldo a favor se aplica automaticamente antes del nuevo pago, primero a deudas anteriores y luego al reingreso y las mensualidades siguientes. El credito en revision conserva ese estado.
                </Typography>
              </MuiAlert>

              <Typography sx={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#64748b' }}>
                Detalles de pago
              </Typography>

              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'repeat(3, minmax(0, 1fr))' }, gap: 1.15 }}>
                <FormControl fullWidth size="small" sx={{ ...modalInputSx, gridColumn: { xs: '1 / -1', sm: '1 / -1' } }}>
                  <InputLabel id="metodo-pago-reingreso-label">Metodo de pago</InputLabel>
                  <Select
                    labelId="metodo-pago-reingreso-label"
                    value={reactivarForm.metodoPago}
                    label="Metodo de pago"
                    onChange={(e) => setReactivarForm((prev) => ({ ...prev, metodoPago: normalizeMetodoPago(e.target.value) }))}
                  >
                    {METODOS_PAGO.map((metodo) => (
                      <MenuItem key={metodo} value={metodo}>{metodo}</MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <TextField
                  label="Monto pagado (USD)"
                  type="number"
                  value={reactivarForm.montoPagado}
                  onChange={(e) => setReactivarForm((prev) => ({ ...prev, montoPagado: e.target.value }))}
                  inputProps={{ min: 0, step: '0.01' }}
                  InputProps={{ startAdornment: <InputAdornment position="start">$</InputAdornment> }}
                  helperText="Opcional. Si queda en blanco se registra como pendiente."
                  fullWidth
                  size="small"
                  sx={modalInputSx}
                />
                <TextField
                  label="Fecha de pago"
                  type="date"
                  value={reactivarForm.fechaPago}
                  onChange={(e) => setReactivarForm((prev) => ({ ...prev, fechaPago: e.target.value }))}
                  InputLabelProps={{ shrink: true }}
                  fullWidth
                  size="small"
                  sx={modalInputSx}
                />
                {metodoRequiereReferencia(reactivarForm.metodoPago) && (
                  <TextField
                    label="Referencia (minimo 6 digitos)"
                    value={reactivarForm.referencia}
                    onChange={(e) => setReactivarForm((prev) => ({ ...prev, referencia: e.target.value.replace(/\D/g, '') }))}
                    inputProps={{ minLength: 6 }}
                    fullWidth
                    size="small"
                    sx={modalInputSx}
                  />
                )}
                <TextField
                  label="Comentario"
                  value={reactivarForm.comentario}
                  onChange={(e) => setReactivarForm((prev) => ({ ...prev, comentario: e.target.value }))}
                  multiline
                  minRows={2}
                  fullWidth
                  size="small"
                  sx={{ ...modalInputSx, gridColumn: { xs: '1 / -1', sm: '1 / -1' } }}
                />
              </Box>

              <Box
                component="label"
                sx={{
                  border: '1px dashed #cbd5f0',
                  borderRadius: 2,
                  p: 1.25,
                  textAlign: 'center',
                  backgroundColor: '#f8fafc',
                  display: 'block',
                  cursor: 'pointer'
                }}
              >
                <Typography variant="body2" sx={{ fontWeight: 700, color: '#0f172a' }}>
                  Haz clic para adjuntar comprobante
                </Typography>
                <Typography variant="caption" sx={{ color: '#94a3b8' }}>PNG, JPG hasta 5MB</Typography>
                <input
                  type="file"
                  hidden
                  accept="image/*"
                  onChange={(e) => setReactivarForm((prev) => ({ ...prev, comprobante: e.target.files?.[0] || null }))}
                />
              </Box>

              {reactivarForm.comprobante && (
                <Box
                  sx={{
                    px: 1.5,
                    py: 1,
                    border: '1px solid #e2e8f0',
                    borderRadius: 2,
                    bgcolor: '#ffffff'
                  }}
                >
                  <Typography sx={{ fontSize: 12, color: '#475569' }}>
                    Archivo: {reactivarForm.comprobante.name}
                  </Typography>
                </Box>
              )}
            </Box>
          </Box>

          {reactivarError && (
            <MuiAlert
              severity="error"
              sx={{
                mt: 1.5,
                borderRadius: 2,
                border: '1px solid #fecaca',
                backgroundColor: '#fef2f2',
                color: '#991b1b',
                '& .MuiAlert-icon': { color: '#dc2626' }
              }}
            >
              {reactivarError}
            </MuiAlert>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.25 }}>
          <Button onClick={closeReactivarDialog} disabled={reactivarLoading} sx={{ color: '#64748b', fontWeight: 700 }}>
            Cancelar
          </Button>
          <Button
            onClick={handleReactivarAlumno}
            style={loading ? { opacity: 0.6, pointerEvents: 'none' } : {}}
            variant="contained"
            disabled={reactivarLoading || reactivarUltimaMensualidadLoading || creditoDisponibleReingreso === null}
            sx={{ bgcolor: '#ff7a00', '&:hover': { bgcolor: '#f97316' }, fontWeight: 800, borderRadius: 2, px: 3 }}
          >
            {reactivarLoading ? 'Procesando...' : 'Registrar reingreso'}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog
        open={importPreviewOpen}
        onClose={closeImportPreview}
        fullWidth
        maxWidth="md"
      >
        <DialogTitle>Previsualizacion de importacion</DialogTitle>
        <DialogContent>
          <Typography sx={{ mb: 1.5, color: '#475569' }}>
            Revisa los registros antes de confirmar.
          </Typography>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: 'repeat(4, minmax(0, 1fr))' },
              gap: 1,
              mb: 2
            }}
          >
            {/* Chips de resumen de importación eliminados */}
          </Box>

          <Typography sx={{ fontWeight: 700, mb: 1 }}>Registros a crear</Typography>
          <Box sx={{ border: '1px solid #e2e8f0', borderRadius: 2, p: 1.25, maxHeight: 180, overflowY: 'auto', mb: 2 }}>
            {previewCreados.length === 0 ? (
              <Typography sx={{ color: '#64748b' }}>No hay registros para crear.</Typography>
            ) : (
              createdPageRows.map((item, index) => (
                <Typography key={`crear-${index}`} sx={{ fontSize: 13, color: '#0f172a', mb: 0.4 }}>
                  {`Fila ${item.fila}: ${item.nombres || ''} ${item.apellidos || ''}`.trim()}
                </Typography>
              ))
            )}
          </Box>
          {previewCreados.length > 0 && (
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
              <Typography sx={{ fontSize: 12, color: '#64748b' }}>{`Pagina ${currentCreatePage + 1} de ${createTotalPages}`}</Typography>
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Button size="small" variant="outlined" onClick={() => setPreviewCreatePage((p) => Math.max(0, p - 1))} disabled={currentCreatePage === 0}>Anterior</Button>
                <Button size="small" variant="outlined" onClick={() => setPreviewCreatePage((p) => Math.min(createTotalPages - 1, p + 1))} disabled={currentCreatePage >= createTotalPages - 1}>Siguiente</Button>
              </Box>
            </Box>
          )}

          <Typography sx={{ fontWeight: 700, mb: 1 }}>Registros omitidos</Typography>
          <Box sx={{ border: '1px solid #e2e8f0', borderRadius: 2, p: 1.25, maxHeight: 180, overflowY: 'auto', mb: 2 }}>
            {previewOmitidos.length === 0 ? (
              <Typography sx={{ color: '#64748b' }}>No hay registros omitidos.</Typography>
            ) : (
              skippedPageRows.map((item, index) => (
                <Typography key={`omitido-${index}`} sx={{ fontSize: 13, color: '#92400e', mb: 0.4 }}>
                  {`Fila ${item.fila}: ${item.motivo || 'Omitido'}`}
                </Typography>
              ))
            )}
          </Box>
          {previewOmitidos.length > 0 && (
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
              <Typography sx={{ fontSize: 12, color: '#64748b' }}>{`Pagina ${currentSkipPage + 1} de ${skipTotalPages}`}</Typography>
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Button size="small" variant="outlined" onClick={() => setPreviewSkipPage((p) => Math.max(0, p - 1))} disabled={currentSkipPage === 0}>Anterior</Button>
                <Button size="small" variant="outlined" onClick={() => setPreviewSkipPage((p) => Math.min(skipTotalPages - 1, p + 1))} disabled={currentSkipPage >= skipTotalPages - 1}>Siguiente</Button>
              </Box>
            </Box>
          )}

          <Typography sx={{ fontWeight: 700, mb: 1 }}>Filas con error</Typography>
          <Box sx={{ border: '1px solid #e2e8f0', borderRadius: 2, p: 1.25, maxHeight: 180, overflowY: 'auto' }}>
            {previewErrores.length === 0 ? (
              <Typography sx={{ color: '#64748b' }}>No hay errores.</Typography>
            ) : (
              errorPageRows.map((item, index) => (
                <Typography key={`error-${index}`} sx={{ fontSize: 13, color: '#b91c1c', mb: 0.4 }}>
                  {`Fila ${item.fila}: ${item.error || 'Error desconocido'}`}
                </Typography>
              ))
            )}
          </Box>
          {previewErrores.length > 0 && (
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mt: 1.5 }}>
              <Typography sx={{ fontSize: 12, color: '#64748b' }}>{`Pagina ${currentErrorPage + 1} de ${errorTotalPages}`}</Typography>
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Button size="small" variant="outlined" onClick={() => setPreviewErrorPage((p) => Math.max(0, p - 1))} disabled={currentErrorPage === 0}>Anterior</Button>
                <Button size="small" variant="outlined" onClick={() => setPreviewErrorPage((p) => Math.min(errorTotalPages - 1, p + 1))} disabled={currentErrorPage >= errorTotalPages - 1}>Siguiente</Button>
              </Box>
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={closeImportPreview} disabled={importLoading || importPreviewLoading}>Cancelar</Button>
          <Button onClick={confirmImportFromPreview} variant="contained" disabled={importLoading || importPreviewLoading || (importPreviewData?.creados || 0) === 0}>
            {importLoading ? 'Importando...' : 'Confirmar importacion'}
          </Button>
        </DialogActions>
      </Dialog>
      <Snackbar open={deleteSuccess.open} autoHideDuration={2500} onClose={() => setDeleteSuccess({ open: false, message: '' })} anchorOrigin={{ vertical: 'top', horizontal: 'center' }}>
        <MuiAlert onClose={() => setDeleteSuccess({ open: false, message: '' })} severity="success" sx={{ width: '100%' }}>
          {deleteSuccess.message}
        </MuiAlert>
      </Snackbar>
      <Snackbar open={bajaSuccess.open} autoHideDuration={2500} onClose={() => setBajaSuccess({ open: false, message: '' })} anchorOrigin={{ vertical: 'top', horizontal: 'center' }}>
        <MuiAlert onClose={() => setBajaSuccess({ open: false, message: '' })} severity="success" sx={{ width: '100%' }}>
          {bajaSuccess.message}
        </MuiAlert>
      </Snackbar>
      <Snackbar open={anularBajaSuccess.open} autoHideDuration={2500} onClose={() => setAnularBajaSuccess({ open: false, message: '' })} anchorOrigin={{ vertical: 'top', horizontal: 'center' }}>
        <MuiAlert onClose={() => setAnularBajaSuccess({ open: false, message: '' })} severity="success" sx={{ width: '100%' }}>
          {anularBajaSuccess.message}
        </MuiAlert>
      </Snackbar>
      {reactivarSuccess.open && <Snackbar
        open
        autoHideDuration={6000}
        onClose={(event, motivo) => {
          if (motivo !== 'clickaway') setReactivarSuccess({ open: false, message: '' });
        }}
        anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
        TransitionComponent={NotificationTransition}
        sx={{
          top: { xs: 'calc(16px + env(safe-area-inset-top, 0px))', sm: 24 },
          right: { xs: 16, sm: 24 }, left: { xs: 16, sm: 'auto' }, bottom: 'auto',
          width: { xs: 'auto', sm: 400 }, maxWidth: 'calc(100% - 32px)', transform: 'none'
        }}
      >
        <MuiAlert
          role="status"
          aria-label="Reingreso registrado"
          aria-live="polite"
          aria-atomic="true"
          severity="success"
          closeText="Cerrar notificacion"
          onClose={() => setReactivarSuccess({ open: false, message: '' })}
          iconMapping={{ success: <CheckCircleOutlineRoundedIcon sx={{ fontSize: 22 }} /> }}
          sx={{
            width: '100%', boxSizing: 'border-box', alignItems: 'start', gap: 1.5, p: 2,
            bgcolor: '#fff', border: '1px solid #e8eaf1', borderLeft: '4px solid #d93670',
            borderRadius: 2, boxShadow: '0 12px 32px rgba(17,19,66,0.16)',
            '& .MuiAlert-icon': {
              width: 36, height: 36, flexShrink: 0, p: 0, m: 0, color: '#d93670',
              display: 'grid', placeItems: 'center', bgcolor: '#fff0f5', borderRadius: 1.5
            },
            '& .MuiAlert-message': { minWidth: 0, flex: 1, p: 0, overflowWrap: 'anywhere' },
            '& .MuiAlert-action': {
              p: 0, m: 0,
              '& .MuiIconButton-root': { width: 28, height: 28, color: '#858b9b' }
            }
          }}
        >
          <AlertTitle sx={{ mb: 0.5, fontSize: 14, fontWeight: 750, color: '#111342', lineHeight: 1.4 }}>
            Reingreso registrado
          </AlertTitle>
          <Typography sx={{ fontSize: 12, color: '#7a8194', lineHeight: 1.5 }}>
            {reactivarSuccess.message}
          </Typography>
        </MuiAlert>
      </Snackbar>}
      <Snackbar open={importSuccess.open} autoHideDuration={3500} onClose={() => setImportSuccess({ open: false, message: '' })} anchorOrigin={{ vertical: 'top', horizontal: 'center' }}>
        <MuiAlert onClose={() => setImportSuccess({ open: false, message: '' })} severity="success" sx={{ width: '100%' }}>
          {importSuccess.message}
        </MuiAlert>
      </Snackbar>
    </Box>
  );
}

export default TablaAlumnos;

