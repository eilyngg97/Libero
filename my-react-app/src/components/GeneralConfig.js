import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBeforeUnload, useBlocker } from 'react-router-dom';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  MenuItem,
  Paper,
  Snackbar,
  Switch,
  TextField,
  Tooltip,
  Typography
} from '@mui/material';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import Groups2OutlinedIcon from '@mui/icons-material/Groups2Outlined';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import { mediaUrl } from '../utils/mediaUrl';
import ConstanciaVariables from './ConstanciaVariables';
import UnsavedChangesDialog from './UnsavedChangesDialog';

const API_BASE = process.env.REACT_APP_API_URL || window.location.origin;

const EMPTY_CONSTANCIAS_CONFIG = {
  no_disponibles_representantes: [],
  personalizados: [],
  institucion_nombre: '',
  subtitulo: '',
  membrete: {
    habilitado: false,
    imagen_url: ''
  },
  tipografia: {
    familia: 'arial',
    tamano: 11,
    cursiva: false
  },
  logos: [],
  firmante: {
    nombre: '',
    cedula: '',
    telefono: '',
    cargo: ''
  },
  pie_direccion: '',
  pie_lema: '',
  retiro_personalizado: {
    habilitado: false,
    incluir_logo_academia: false,
    institucion_nombre: '',
    subtitulo: '',
    logos: [],
    firmante: {
      nombre: '',
      cedula: '',
      telefono: '',
      cargo: ''
    },
    pie_direccion: '',
    pie_lema: '',
    template: {
      titulo: 'CARTA DE RETIRO',
      destinatario: 'A QUIEN PUEDA INTERESAR',
      cuerpo: '',
      nota: '',
      cierre: 'Constancia que se hace a peticion de la parte interesada.',
      lugarEmision: 'Barquisimeto'
    }
  },
  templates: {
    simple: {
      titulo: 'CONSTANCIA',
      destinatario: 'A QUIEN PUEDA INTERESAR',
      cuerpo: '',
      nota: '',
      cierre: 'Constancia que se hace a peticion de la parte interesada.',
      lugarEmision: 'Barquisimeto'
    },
    retiro: {
      titulo: 'CARTA DE RETIRO',
      destinatario: 'A QUIEN PUEDA INTERESAR',
      cuerpo: '',
      nota: '',
      cierre: 'Constancia que se hace a peticion de la parte interesada.',
      lugarEmision: 'Barquisimeto'
    },
    horario_entrenamiento: {
      titulo: 'CONSTANCIA',
      destinatario: 'A QUIEN PUEDA INTERESAR',
      cuerpo: '',
      nota: '',
      cierre: 'Constancia que se hace a peticion de la parte interesada.',
      lugarEmision: 'Barquisimeto'
    },
    listado_alumnos: {
      titulo: 'CONSTANCIA',
      destinatario: 'A QUIEN PUEDA INTERESAR',
      cuerpo: '',
      nota: '',
      cierre: 'Constancia que se hace a peticion de la parte interesada.',
      lugarEmision: 'Barquisimeto'
    },
    asistencia: {
      titulo: 'CONSTANCIA DE ASISTENCIA',
      destinatario: 'A QUIEN PUEDA INTERESAR',
      cuerpo: '',
      nota: '',
      cierre: 'Sin mas nada que hacer referencia y agradeciendo de antemano la mayor colaboracion que puedan prestar para con nuestro atleta.',
      lugarEmision: 'Barquisimeto'
    }
  }
};

const DEFAULT_PERSONALIZADO_TEMPLATE = {
  ...EMPTY_CONSTANCIAS_CONFIG.templates.simple,
  cierre: 'Esta constancia no será válida ni tendrá efecto legal alguno si carece de la firma autógrafa y el sello húmedo de la institución/academia.'
};

const EMPTY_CATEGORIAS_CONFIG = {
  disciplina: 'voleibol',
  modo_asignacion: 'anio_nacimiento',
  fecha_corte: {
    mes: 12,
    dia: 31
  },
  reglas: [
    { etiqueta: 'U9/INICIACION', anio_nacimiento_desde: 2017, anio_nacimiento_hasta: null, orden: 1 },
    { etiqueta: 'U11/FORMACION', anio_nacimiento_desde: 2015, anio_nacimiento_hasta: 2016, orden: 2 },
    { etiqueta: 'U13/MINI', anio_nacimiento_desde: 2013, anio_nacimiento_hasta: 2014, orden: 3 },
    { etiqueta: 'U15/INFANTIL', anio_nacimiento_desde: 2011, anio_nacimiento_hasta: 2012, orden: 4 },
    { etiqueta: 'U17/JUVENIL', anio_nacimiento_desde: 2009, anio_nacimiento_hasta: 2010, orden: 5 },
    { etiqueta: 'U19/JUVENIL LIBRE', anio_nacimiento_desde: 2007, anio_nacimiento_hasta: 2008, orden: 6 },
    { etiqueta: 'U21', anio_nacimiento_desde: 2005, anio_nacimiento_hasta: 2006, orden: 7 },
    { etiqueta: 'MAYORES / LIBRE', anio_nacimiento_desde: null, anio_nacimiento_hasta: 2004, orden: 8 }
  ]
};

function buildCategoriasConfig(data = {}) {
  const reglas = Array.isArray(data?.reglas) && data.reglas.length
    ? data.reglas
    : EMPTY_CATEGORIAS_CONFIG.reglas;

  return {
    disciplina: String(data?.disciplina || EMPTY_CATEGORIAS_CONFIG.disciplina).trim().toLowerCase(),
    modo_asignacion: 'anio_nacimiento',
    fecha_corte: {
      mes: Number(data?.fecha_corte?.mes) || EMPTY_CATEGORIAS_CONFIG.fecha_corte.mes,
      dia: Number(data?.fecha_corte?.dia) || EMPTY_CATEGORIAS_CONFIG.fecha_corte.dia
    },
    reglas: reglas.map((regla, index) => ({
      etiqueta: String(regla?.etiqueta || '').trim(),
      anio_nacimiento_desde: regla?.anio_nacimiento_desde === null || regla?.anio_nacimiento_desde === undefined
        ? null
        : Number(regla.anio_nacimiento_desde),
      anio_nacimiento_hasta: regla?.anio_nacimiento_hasta === null || regla?.anio_nacimiento_hasta === undefined
        ? null
        : Number(regla.anio_nacimiento_hasta),
      orden: Number(regla?.orden) || (index + 1)
    }))
  };
}

const TEMPLATE_SECTIONS = [
  { key: 'simple', title: 'Constancia simple' },
  { key: 'retiro', title: 'Carta de retiro' },
  { key: 'horario_entrenamiento', title: 'Constancia con horario' },
  { key: 'listado_alumnos', title: 'Constancia con listado de alumnos' },
  { key: 'asistencia', title: 'Constancia de asistencia' }
];

function buildConstanciasConfig(data = {}) {
  return {
    no_disponibles_representantes: Array.isArray(data?.no_disponibles_representantes) ? data.no_disponibles_representantes : [],
    personalizados: (data?.personalizados || []).map((item) => ({
      ...item,
      template: { ...DEFAULT_PERSONALIZADO_TEMPLATE, ...item.template }
    })),
    institucion_nombre: data?.institucion_nombre || EMPTY_CONSTANCIAS_CONFIG.institucion_nombre,
    subtitulo: data?.subtitulo || EMPTY_CONSTANCIAS_CONFIG.subtitulo,
    membrete: {
      habilitado: Boolean(data?.membrete?.habilitado),
      imagen_url: data?.membrete?.imagen_url || ''
    },
    tipografia: {
      ...EMPTY_CONSTANCIAS_CONFIG.tipografia,
      ...(data?.tipografia || {})
    },
    logos: Array.isArray(data?.logos) ? data.logos : [],
    firmante: {
      ...EMPTY_CONSTANCIAS_CONFIG.firmante,
      ...(data?.firmante || {})
    },
    pie_direccion: data?.pie_direccion || EMPTY_CONSTANCIAS_CONFIG.pie_direccion,
    pie_lema: data?.pie_lema || EMPTY_CONSTANCIAS_CONFIG.pie_lema,
    retiro_personalizado: {
      habilitado: Boolean(data?.retiro_personalizado?.habilitado),
      incluir_logo_academia: Boolean(data?.retiro_personalizado?.incluir_logo_academia),
      institucion_nombre: data?.retiro_personalizado?.institucion_nombre || EMPTY_CONSTANCIAS_CONFIG.retiro_personalizado.institucion_nombre,
      subtitulo: data?.retiro_personalizado?.subtitulo || EMPTY_CONSTANCIAS_CONFIG.retiro_personalizado.subtitulo,
      logos: Array.isArray(data?.retiro_personalizado?.logos)
        ? data.retiro_personalizado.logos
        : EMPTY_CONSTANCIAS_CONFIG.retiro_personalizado.logos,
      firmante: {
        ...EMPTY_CONSTANCIAS_CONFIG.retiro_personalizado.firmante,
        ...(data?.retiro_personalizado?.firmante || {})
      },
      pie_direccion: data?.retiro_personalizado?.pie_direccion || EMPTY_CONSTANCIAS_CONFIG.retiro_personalizado.pie_direccion,
      pie_lema: data?.retiro_personalizado?.pie_lema || EMPTY_CONSTANCIAS_CONFIG.retiro_personalizado.pie_lema,
      template: {
        ...EMPTY_CONSTANCIAS_CONFIG.retiro_personalizado.template,
        ...(data?.retiro_personalizado?.template || {})
      }
    },
    templates: {
      simple: {
        ...EMPTY_CONSTANCIAS_CONFIG.templates.simple,
        ...(data?.templates?.simple || {})
      },
      retiro: {
        ...EMPTY_CONSTANCIAS_CONFIG.templates.retiro,
        ...(data?.templates?.retiro || {})
      },
      horario_entrenamiento: {
        ...EMPTY_CONSTANCIAS_CONFIG.templates.horario_entrenamiento,
        ...(data?.templates?.horario_entrenamiento || {})
      },
      listado_alumnos: {
        ...EMPTY_CONSTANCIAS_CONFIG.templates.listado_alumnos,
        ...(data?.templates?.listado_alumnos || {})
      },
      asistencia: {
        ...EMPTY_CONSTANCIAS_CONFIG.templates.asistencia,
        ...(data?.templates?.asistencia || {})
      }
    }
  };
}

function ConstanciaAccordionHeading({ children, className, formato, onEliminar, eliminando }) {
  return (
    <Box
      component="h3"
      className={className}
      sx={{ m: 0, display: 'flex', alignItems: 'center', '& .MuiAccordionSummary-root': { flex: 1, minWidth: 0 } }}
    >
      {children}
      {formato && (
        <Tooltip title={`Eliminar ${formato.title}`}>
          <span>
            <IconButton
              aria-label="Eliminar formato"
              color="error"
              disabled={eliminando}
              sx={{ mr: 1 }}
              onClick={() => onEliminar(formato)}
            >
              <DeleteOutlineRoundedIcon />
            </IconButton>
          </span>
        </Tooltip>
      )}
    </Box>
  );
}

function GeneralConfig() {
  const token = localStorage.getItem('token');
  const rolActual = String(localStorage.getItem('rol') || '').trim().toLowerCase();
  const esSuperAdmin = rolActual === 'super_admin';
  const [asignandoCategorias, setAsignandoCategorias] = useState(false);
  const [subiendoLogo, setSubiendoLogo] = useState(false);
  const [subiendoMembrete, setSubiendoMembrete] = useState(false);
  const [subiendoLogosConstancias, setSubiendoLogosConstancias] = useState(false);
  const [subiendoLogosRetiro, setSubiendoLogosRetiro] = useState(false);
  const [guardandoConstancias, setGuardandoConstancias] = useState(false);
  const [guardandoCategoriasConfig, setGuardandoCategoriasConfig] = useState(false);
  const [cargandoConfigAdmin, setCargandoConfigAdmin] = useState(true);
  const [logoFile, setLogoFile] = useState(null);
  const [membreteFile, setMembreteFile] = useState(null);
  const [logosConstanciasFiles, setLogosConstanciasFiles] = useState([]);
  const [logosRetiroFiles, setLogosRetiroFiles] = useState([]);
  const [logoActual, setLogoActual] = useState('');
  const [logoPreview, setLogoPreview] = useState('');
  const [dragLogoActive, setDragLogoActive] = useState(false);
  const [constanciasConfig, setConstanciasConfig] = useState(EMPTY_CONSTANCIAS_CONFIG);
  const [constanciasGuardadas, setConstanciasGuardadas] = useState(null);
  const [guardandoAlSalir, setGuardandoAlSalir] = useState(false);
  const [nuevoFormatoNombre, setNuevoFormatoNombre] = useState('');
  const [formatoAEliminar, setFormatoAEliminar] = useState(null);
  const [categoriasConfig, setCategoriasConfig] = useState(EMPTY_CATEGORIAS_CONFIG);
  const [expandedTemplate, setExpandedTemplate] = useState(TEMPLATE_SECTIONS[0].key);
  const [expandedRetiroSubAccordion, setExpandedRetiroSubAccordion] = useState('global');
  const [confirmDialogOpen, setConfirmDialogOpen] = useState(false);
  const [previewCategoriasLoading, setPreviewCategoriasLoading] = useState(false);
  const [previewCategoriasData, setPreviewCategoriasData] = useState(null);
  const [previewCategoriasError, setPreviewCategoriasError] = useState('');
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const logoInputRef = useRef(null);
  const membreteInputRef = useRef(null);
  const logosConstanciasInputRef = useRef(null);
  const logosRetiroInputRef = useRef(null);
  const apiBase = useMemo(() => (process.env.REACT_APP_API_URL || window.location.origin).replace(/\/$/, ''), []);
  const hayCambiosPendientes = Boolean(constanciasGuardadas && (
    JSON.stringify(constanciasConfig) !== JSON.stringify(constanciasGuardadas)
    || membreteFile || logosConstanciasFiles.length || logosRetiroFiles.length
  ));
  const operacionEnCurso = guardandoAlSalir || guardandoConstancias || subiendoMembrete
    || subiendoLogosConstancias || subiendoLogosRetiro;
  const blocker = useBlocker(useCallback(({ currentLocation, nextLocation }) =>
    (hayCambiosPendientes || operacionEnCurso) && currentLocation.pathname !== nextLocation.pathname,
  [hayCambiosPendientes, operacionEnCurso]));
  useBeforeUnload(useCallback((event) => {
    if (!hayCambiosPendientes && !operacionEnCurso) return;
    event.preventDefault();
    event.returnValue = '';
  }, [hayCambiosPendientes, operacionEnCurso]));

  const sectionCardSx = {
    p: 2.4,
    borderRadius: 3,
    border: '1px solid #e7ebf3',
    boxShadow: '0 2px 6px rgba(15, 23, 42, 0.03)',
    bgcolor: '#ffffff'
  };

  const sectionHeaderSx = {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 1.5,
    mb: 2
  };

  const sectionIconWrapSx = {
    width: 44,
    height: 44,
    borderRadius: 1.6,
    bgcolor: '#eef2fb',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#b45309'
  };

  const fieldLabelSx = {
    '& .MuiInputLabel-root': {
      fontSize: 11,
      fontWeight: 800,
      color: '#9aa4b2',
      letterSpacing: '0.03em',
      textTransform: 'uppercase'
    },
    '& .MuiOutlinedInput-root': {
      borderRadius: 2,
      bgcolor: '#ffffff',
      '& fieldset': {
        borderColor: '#e3e8f2'
      },
      '&:hover fieldset': {
        borderColor: '#d4dbe8'
      },
      '&.Mui-focused fieldset': {
        borderColor: '#d4dbe8'
      }
    }
  };

  const orangeButtonSx = {
    textTransform: 'none',
    fontWeight: 800,
    bgcolor: '#ff7a1a',
    px: 3.4,
    '&:hover': {
      bgcolor: '#ea6c11'
    },
    '&.Mui-disabled': {
      bgcolor: '#e6eaf2',
      color: '#a8b0bf'
    }
  };

  const asignarCategorias = async () => {
    try {
      setAsignandoCategorias(true);
      setError('');
      const res = await fetch(`${API_BASE}/api/alumnos/asignar-categorias`, {
        method: 'PUT',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'No se pudieron asignar las categorias');
      setSuccessMessage(data?.message || 'Categorias asignadas correctamente');
    } catch (err) {
      setError(err.message || 'No se pudieron asignar las categorias');
    } finally {
      setAsignandoCategorias(false);
    }
  };

  const cargarPreviewAsignarCategorias = async () => {
    try {
      setPreviewCategoriasLoading(true);
      setPreviewCategoriasError('');
      setPreviewCategoriasData(null);
      const res = await fetch(`${API_BASE}/api/alumnos/asignar-categorias/preview`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'No se pudo generar el preview de categorias');
      setPreviewCategoriasData(data);
    } catch (err) {
      setPreviewCategoriasError(err.message || 'No se pudo generar el preview de categorias');
    } finally {
      setPreviewCategoriasLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    const cargarBranding = async () => {
      try {
        const res = await fetch(`${apiBase}/api/tenant/context`, {
          signal: controller.signal,
          headers: {
            'Cache-Control': 'no-cache'
          }
        });
        const payload = await res.json().catch(() => null);
        if (!active || !res.ok) return;
        setLogoActual(mediaUrl(payload?.branding?.logoUrl) || '');
      } catch (_) {
        // Si falla, se mantiene el estado actual.
      }
    };

    cargarBranding();

    return () => {
      active = false;
      controller.abort();
    };
  }, [apiBase]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    const cargarConfiguracionAdmin = async () => {
      try {
        setCargandoConfigAdmin(true);
        const res = await fetch(`${apiBase}/api/configuracion`, {
          signal: controller.signal,
          headers: token ? { Authorization: `Bearer ${token}` } : undefined
        });
        const payload = await res.json().catch(() => ({}));
        if (!active) return;
        if (!res.ok) throw new Error(payload?.error || 'No se pudo cargar la configuracion de constancias.');
        const normalized = buildConstanciasConfig(payload?.constancias);
        setConstanciasConfig(normalized);
        setConstanciasGuardadas(normalized);
        setCategoriasConfig(buildCategoriasConfig(payload?.categorias));
      } catch (err) {
        if (active) {
          setError(err.message || 'No se pudo cargar la configuracion de constancias.');
        }
      } finally {
        if (active) {
          setCargandoConfigAdmin(false);
        }
      }
    };

    cargarConfiguracionAdmin();

    return () => {
      active = false;
      controller.abort();
    };
  }, [apiBase, token]);

  useEffect(() => {
    if (!logoFile) {
      setLogoPreview('');
      return undefined;
    }

    const objectUrl = URL.createObjectURL(logoFile);
    setLogoPreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [logoFile]);

  useEffect(() => {
    const modoAislado = Boolean(constanciasConfig?.retiro_personalizado?.habilitado);
    setExpandedRetiroSubAccordion(modoAislado ? 'aislado' : 'global');
  }, [constanciasConfig?.retiro_personalizado?.habilitado]);

  const onSelectLogoFile = (file) => {
    if (!file) return;
    setLogoFile(file);
    setError('');
  };

  const handleLogoClick = () => {
    logoInputRef.current?.click();
  };

  const handleLogoDragOver = (event) => {
    event.preventDefault();
    setDragLogoActive(true);
  };

  const handleLogoDragLeave = (event) => {
    event.preventDefault();
    setDragLogoActive(false);
  };

  const handleLogoDrop = (event) => {
    event.preventDefault();
    setDragLogoActive(false);
    const file = event.dataTransfer.files?.[0];
    onSelectLogoFile(file);
  };

  const updateConstanciasField = (field, value) => {
    setConstanciasConfig((prev) => ({ ...prev, [field]: value }));
  };

  const updateFirmanteField = (field, value) => {
    setConstanciasConfig((prev) => ({
      ...prev,
      firmante: {
        ...prev.firmante,
        [field]: value
      }
    }));
  };

  const updateTemplateField = (templateKey, field, value) => {
    if (templateKey.startsWith('personalizado_')) {
      setConstanciasConfig((prev) => ({
        ...prev,
        personalizados: prev.personalizados.map((item) => item.id === templateKey
          ? { ...item, template: { ...item.template, [field]: value } }
          : item)
      }));
      return;
    }
    setConstanciasConfig((prev) => ({
      ...prev,
      templates: {
        ...prev.templates,
        [templateKey]: {
          ...prev.templates[templateKey],
          [field]: value
        }
      }
    }));
  };

  const agregarFormato = () => {
    const nombre = nuevoFormatoNombre.trim();
    if (!nombre) {
      setError('Indica el nombre del nuevo formato.');
      return;
    }
    const id = `personalizado_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
    setConstanciasConfig((prev) => ({
      ...prev,
      personalizados: [
        ...(prev.personalizados || []),
        { id, nombre, template: { ...DEFAULT_PERSONALIZADO_TEMPLATE } }
      ]
    }));
    setNuevoFormatoNombre('');
    setExpandedTemplate(id);
  };

  const updateRetiroField = (field, value) => {
    setConstanciasConfig((prev) => ({
      ...prev,
      retiro_personalizado: {
        ...prev.retiro_personalizado,
        [field]: value
      }
    }));
  };

  const updateRetiroFirmanteField = (field, value) => {
    setConstanciasConfig((prev) => ({
      ...prev,
      retiro_personalizado: {
        ...prev.retiro_personalizado,
        firmante: {
          ...prev.retiro_personalizado.firmante,
          [field]: value
        }
      }
    }));
  };

  const updateRetiroTemplateField = (field, value) => {
    setConstanciasConfig((prev) => ({
      ...prev,
      retiro_personalizado: {
        ...prev.retiro_personalizado,
        template: {
          ...prev.retiro_personalizado.template,
          [field]: value
        }
      }
    }));
  };

  const handleRetiroModeChange = (checked) => {
    updateRetiroField('habilitado', checked);
    setExpandedRetiroSubAccordion(checked ? 'aislado' : 'global');
  };

  const guardarConstancias = async (nextConfig = constanciasConfig, successText = 'Configuracion de constancias actualizada.') => {
    try {
      if (nextConfig.personalizados.some((item) => !item.nombre.trim())) {
        throw new Error('Cada formato personalizado debe tener un nombre.');
      }
      setGuardandoConstancias(true);
      setError('');
      const res = await fetch(`${apiBase}/api/configuracion`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ constancias: nextConfig })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || data?.detalle || 'No se pudo guardar la configuracion de constancias.');

      const normalized = buildConstanciasConfig(data?.constancias);
      setConstanciasConfig(normalized);
      setConstanciasGuardadas(normalized);
      setSuccessMessage(successText);
      return normalized;
    } catch (err) {
      setError(err.message || 'No se pudo guardar la configuracion de constancias.');
      return null;
    } finally {
      setGuardandoConstancias(false);
    }
  };

  const updateCategoriasField = (field, value) => {
    setCategoriasConfig((prev) => ({ ...prev, [field]: value }));
  };

  const updateCategoriasFechaCorte = (field, value) => {
    const parsed = value === '' ? '' : Number.parseInt(String(value), 10);
    setCategoriasConfig((prev) => ({
      ...prev,
      fecha_corte: {
        ...prev.fecha_corte,
        [field]: Number.isFinite(parsed) ? parsed : ''
      }
    }));
  };

  const updateCategoriaRegla = (index, field, value) => {
    setCategoriasConfig((prev) => ({
      ...prev,
      reglas: prev.reglas.map((regla, idx) => {
        if (idx !== index) return regla;
        if (field === 'etiqueta') {
          return { ...regla, etiqueta: value };
        }
        if (value === '' || value === null || value === undefined) {
          return { ...regla, [field]: null };
        }
        const parsed = Number.parseInt(String(value), 10);
        return { ...regla, [field]: Number.isFinite(parsed) ? parsed : null };
      })
    }));
  };

  const agregarCategoriaRegla = () => {
    setCategoriasConfig((prev) => ({
      ...prev,
      reglas: [
        ...prev.reglas,
        {
          etiqueta: '',
          anio_nacimiento_desde: null,
          anio_nacimiento_hasta: null,
          orden: prev.reglas.length + 1
        }
      ]
    }));
  };

  const eliminarCategoriaRegla = (index) => {
    setCategoriasConfig((prev) => ({
      ...prev,
      reglas: prev.reglas.filter((_, idx) => idx !== index).map((regla, idx) => ({ ...regla, orden: idx + 1 }))
    }));
  };

  const guardarCategoriasConfig = async () => {
    try {
      setGuardandoCategoriasConfig(true);
      setError('');
      const payloadCategorias = {
        ...categoriasConfig,
        disciplina: String(categoriasConfig.disciplina || '').trim().toLowerCase(),
        reglas: (categoriasConfig.reglas || []).map((regla, idx) => ({
          etiqueta: String(regla?.etiqueta || '').trim(),
          anio_nacimiento_desde: regla?.anio_nacimiento_desde === '' ? null : regla?.anio_nacimiento_desde,
          anio_nacimiento_hasta: regla?.anio_nacimiento_hasta === '' ? null : regla?.anio_nacimiento_hasta,
          orden: idx + 1
        })),
        fecha_corte: {
          mes: Number(categoriasConfig?.fecha_corte?.mes) || 12,
          dia: Number(categoriasConfig?.fecha_corte?.dia) || 31
        }
      };

      const res = await fetch(`${apiBase}/api/configuracion`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ categorias: payloadCategorias })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || data?.detalle || 'No se pudo guardar la configuracion de categorias.');

      setCategoriasConfig(buildCategoriasConfig(data?.categorias));
      setSuccessMessage('Configuracion de categorias actualizada.');
    } catch (err) {
      setError(err.message || 'No se pudo guardar la configuracion de categorias.');
    } finally {
      setGuardandoCategoriasConfig(false);
    }
  };

  const onSelectConstanciaLogos = (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    const existentes = constanciasConfig?.logos?.length || 0;
    const maxPendientes = Math.max(0, 3 - existentes);
    if (maxPendientes <= 0) {
      setError('Ya existen 3 logos cargados para constancias. Elimina uno antes de subir otro.');
      return;
    }

    setLogosConstanciasFiles((prev) => {
      const prevFiles = Array.isArray(prev) ? prev : [];
      const all = [...prevFiles, ...files];
      const uniqueByFingerprint = Array.from(
        new Map(all.map((file) => [`${file.name}-${file.size}-${file.lastModified}`, file])).values()
      );
      const next = uniqueByFingerprint.slice(0, maxPendientes);

      if (uniqueByFingerprint.length > maxPendientes) {
        setError(`Solo puedes preparar ${maxPendientes} logo(s) para subir en este momento.`);
      } else {
        setError('');
      }
      return next;
    });
  };

  const subirLogosConstancias = async () => {
    if (!logosConstanciasFiles.length) {
      setError('Selecciona al menos una imagen para los logos de constancias.');
      return;
    }

    try {
      setSubiendoLogosConstancias(true);
      setError('');
      const formData = new FormData();
      logosConstanciasFiles.forEach((file) => formData.append('logos', file));

      const res = await fetch(`${apiBase}/api/configuracion/constancias/logos`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: formData
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || data?.detalle || 'No se pudieron subir los logos.');
      if (!Array.isArray(data?.logos)) throw new Error('No se recibieron los logos guardados.');

      setConstanciasConfig((prev) => ({
        ...prev,
        logos: Array.isArray(data?.logos) ? data.logos : prev.logos
      }));
      setConstanciasGuardadas((prev) => ({
        ...prev,
        logos: Array.isArray(data?.logos) ? data.logos : prev.logos
      }));
      setLogosConstanciasFiles([]);
      setSuccessMessage(data?.message || 'Logos de constancias actualizados.');
      return data;
    } catch (err) {
      setError(err.message || 'No se pudieron subir los logos de constancias.');
      return null;
    } finally {
      setSubiendoLogosConstancias(false);
    }
  };

  const onSelectMembrete = (file) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      setError('El membrete debe ser una imagen PNG o JPG.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('La imagen del membrete no puede superar 10 MB.');
      return;
    }
    setMembreteFile(file);
    setError('');
  };

  const subirMembrete = async () => {
    if (!membreteFile) {
      setError('Selecciona una imagen para el membrete.');
      return;
    }

    try {
      setSubiendoMembrete(true);
      setError('');
      const formData = new FormData();
      formData.append('membrete', membreteFile);

      const res = await fetch(`${apiBase}/api/configuracion/constancias/membrete`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: formData
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || data?.detalle || 'No se pudo subir el membrete.');
      if (!data?.membrete) throw new Error('No se recibio el membrete guardado.');

      setConstanciasConfig((prev) => ({
        ...prev,
        membrete: data?.membrete || prev.membrete
      }));
      setConstanciasGuardadas((prev) => ({ ...prev, membrete: data?.membrete || prev.membrete }));
      setMembreteFile(null);
      setSuccessMessage(data?.message || 'Membrete de constancias actualizado.');
      return data;
    } catch (err) {
      setError(err.message || 'No se pudo subir el membrete.');
      return null;
    } finally {
      setSubiendoMembrete(false);
    }
  };

  const eliminarMembrete = async () => {
    try {
      setSubiendoMembrete(true);
      setError('');
      const res = await fetch(`${apiBase}/api/configuracion/constancias/membrete`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || data?.detalle || 'No se pudo eliminar el membrete.');

      setConstanciasConfig((prev) => ({
        ...prev,
        membrete: data?.membrete || EMPTY_CONSTANCIAS_CONFIG.membrete
      }));
      setConstanciasGuardadas((prev) => ({ ...prev, membrete: data?.membrete || EMPTY_CONSTANCIAS_CONFIG.membrete }));
      setMembreteFile(null);
      setSuccessMessage(data?.message || 'Membrete eliminado.');
    } catch (err) {
      setError(err.message || 'No se pudo eliminar el membrete.');
    } finally {
      setSubiendoMembrete(false);
    }
  };

  const onSelectRetiroLogos = (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    const existentes = constanciasConfig?.retiro_personalizado?.logos?.length || 0;
    const maxPendientes = Math.max(0, 3 - existentes);
    if (maxPendientes <= 0) {
      setError('Ya existen 3 logos cargados para retiro personalizado. Elimina uno antes de subir otro.');
      return;
    }

    setLogosRetiroFiles((prev) => {
      const prevFiles = Array.isArray(prev) ? prev : [];
      const all = [...prevFiles, ...files];
      const uniqueByFingerprint = Array.from(
        new Map(all.map((file) => [`${file.name}-${file.size}-${file.lastModified}`, file])).values()
      );
      const next = uniqueByFingerprint.slice(0, maxPendientes);

      if (uniqueByFingerprint.length > maxPendientes) {
        setError(`Solo puedes preparar ${maxPendientes} logo(s) para subir en este momento.`);
      } else {
        setError('');
      }
      return next;
    });
  };

  const subirLogosRetiro = async () => {
    if (!logosRetiroFiles.length) {
      setError('Selecciona al menos una imagen para los logos de retiro personalizado.');
      return;
    }

    try {
      setSubiendoLogosRetiro(true);
      setError('');
      const formData = new FormData();
      logosRetiroFiles.forEach((file) => formData.append('logos', file));

      const res = await fetch(`${apiBase}/api/configuracion/constancias/retiro/logos`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: formData
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || data?.detalle || 'No se pudieron subir los logos de retiro personalizado.');
      if (!Array.isArray(data?.logos)) throw new Error('No se recibieron los logos de retiro guardados.');

      setConstanciasConfig((prev) => ({
        ...prev,
        retiro_personalizado: {
          ...prev.retiro_personalizado,
          logos: Array.isArray(data?.logos) ? data.logos : prev.retiro_personalizado.logos
        }
      }));
      setConstanciasGuardadas((prev) => ({
        ...prev,
        retiro_personalizado: {
          ...prev.retiro_personalizado,
          logos: Array.isArray(data?.logos) ? data.logos : prev.retiro_personalizado.logos
        }
      }));
      setLogosRetiroFiles([]);
      setSuccessMessage(data?.message || 'Logos de retiro personalizado actualizados.');
      return data;
    } catch (err) {
      setError(err.message || 'No se pudieron subir los logos de retiro personalizado.');
      return null;
    } finally {
      setSubiendoLogosRetiro(false);
    }
  };

  const guardarAntesDeSalir = async () => {
    if (constanciasConfig.personalizados.some((item) => !item.nombre.trim())) {
      setError('Cada formato personalizado debe tener un nombre.');
      return;
    }
    setGuardandoAlSalir(true);
    try {
      let nextConfig = constanciasConfig;
      if (membreteFile) {
        const data = await subirMembrete();
        if (!data) return;
        nextConfig = { ...nextConfig, membrete: data.membrete };
      }
      if (logosConstanciasFiles.length) {
        const data = await subirLogosConstancias();
        if (!data) return;
        nextConfig = { ...nextConfig, logos: data.logos };
      }
      if (logosRetiroFiles.length) {
        const data = await subirLogosRetiro();
        if (!data) return;
        nextConfig = { ...nextConfig, retiro_personalizado: { ...nextConfig.retiro_personalizado, logos: data.logos } };
      }
      const saved = await guardarConstancias(nextConfig);
      if (saved) blocker.proceed();
    } finally {
      setGuardandoAlSalir(false);
    }
  };

  const eliminarLogoConstancia = async (logoIndex) => {
    const nextConfig = {
      ...constanciasConfig,
      logos: constanciasConfig.logos.filter((_, index) => index !== logoIndex)
    };

    setConstanciasConfig(nextConfig);
    const saved = await guardarConstancias(nextConfig, 'Logo de constancias eliminado correctamente.');
    if (!saved) {
      setConstanciasConfig(constanciasConfig);
    }
  };

  const eliminarLogoRetiro = async (logoIndex) => {
    const nextConfig = {
      ...constanciasConfig,
      retiro_personalizado: {
        ...constanciasConfig.retiro_personalizado,
        logos: constanciasConfig.retiro_personalizado.logos.filter((_, index) => index !== logoIndex)
      }
    };

    setConstanciasConfig(nextConfig);
    const saved = await guardarConstancias(nextConfig, 'Logo de retiro personalizado eliminado correctamente.');
    if (!saved) {
      setConstanciasConfig(constanciasConfig);
    }
  };

  const subirLogoAcademia = async () => {
    if (!logoFile) {
      setError('Selecciona una imagen antes de subir el logo.');
      return;
    }

    try {
      setSubiendoLogo(true);
      setError('');
      const formData = new FormData();
      formData.append('logo', logoFile);

      const res = await fetch(`${apiBase}/api/configuracion/logo`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: formData
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || data?.detalle || 'No se pudo actualizar el logo.');

      setLogoActual(mediaUrl(data?.logoUrl) || logoActual);
      setLogoFile(null);
      setSuccessMessage(data?.message || 'Logo actualizado correctamente.');
    } catch (err) {
      setError(err.message || 'No se pudo subir el logo de la academia.');
    } finally {
      setSubiendoLogo(false);
    }
  };

  return (
    <Box sx={{ maxWidth: 1100, mx: 'auto' }}>
      <Snackbar
        open={!!successMessage}
        autoHideDuration={3000}
        onClose={() => setSuccessMessage('')}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
      >
        <Alert onClose={() => setSuccessMessage('')} severity="success" sx={{ width: '100%' }}>
          {successMessage}
        </Alert>
      </Snackbar>

      <Typography sx={{ fontSize: { xs: 24, md: 30 }, fontWeight: 900, color: '#0f172a', mb: 0.5 }}>
        Configuracion general
      </Typography>
      <Typography sx={{ color: '#475569', mb: 2.5 }}>
        Acciones globales de la academia que no dependen de una sede en particular.
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>
      )}

      <Paper sx={{ ...sectionCardSx, mb: 2.2 }}>
        <Box sx={sectionHeaderSx}>
          <Box sx={sectionIconWrapSx}>
            <ImageOutlinedIcon sx={{ fontSize: 22 }} />
          </Box>
          <Box>
            <Typography sx={{ fontWeight: 800, color: '#1f2a3d', mb: 0.25 }}>Logo de la academia</Typography>
            <Typography sx={{ color: '#637086', fontSize: 13 }}>
              Sube el logo que se mostrara en el login y branding del tenant actual.
            </Typography>
          </Box>
        </Box>

        <Box sx={{ bgcolor: '#eef2fb', borderRadius: 2.2, px: { xs: 1.6, md: 2 }, py: 2 }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '100px 1fr' }, gap: { xs: 2, md: 2.2 }, alignItems: 'center' }}>
            <Box sx={{ display: 'grid', justifyItems: { xs: 'center', md: 'start' } }}>
            <Box
              onDragOver={handleLogoDragOver}
              onDragLeave={handleLogoDragLeave}
              onDrop={handleLogoDrop}
              onClick={handleLogoClick}
              sx={{
                width: 84,
                height: 84,
                borderRadius: '50%',
                border: '1px solid',
                borderColor: dragLogoActive ? '#f97316' : '#d7deec',
                bgcolor: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                cursor: 'pointer',
                boxShadow: '0 2px 6px rgba(15, 23, 42, 0.08)'
              }}
            >
              <input
                ref={logoInputRef}
                type="file"
                hidden
                accept="image/*"
                onChange={(e) => onSelectLogoFile(e.target.files?.[0] || null)}
              />
              {logoPreview || logoActual ? (
                <Box
                  component="img"
                  src={logoPreview || logoActual}
                  alt="Logo academia"
                  sx={{ width: '100%', height: '100%', objectFit: 'contain', p: 1.1 }}
                />
              ) : (
                <Typography sx={{ fontSize: 12, color: '#94a3b8', fontWeight: 700, textAlign: 'center', px: 2 }}>
                  Subir logo
                </Typography>
              )}
            </Box>
          </Box>

            <Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1.1 }}>
              <Button
                variant="outlined"
                onClick={handleLogoClick}
                sx={{ textTransform: 'none', fontWeight: 700, borderColor: '#cbd5e1', color: '#516079', minWidth: 188, bgcolor: '#f3f6fc' }}
              >
                Seleccionar imagen
              </Button>
              {logoFile && (
                <Typography sx={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>{logoFile.name}</Typography>
              )}
              </Box>
              <Button
                variant="contained"
                onClick={subirLogoAcademia}
                disabled={subiendoLogo || !logoFile}
                sx={{ ...orangeButtonSx, minWidth: 188 }}
              >
                {subiendoLogo ? 'Subiendo logo...' : 'Guardar logo'}
              </Button>
              <Typography sx={{ color: '#738198', fontSize: 11, mt: 0.9, fontStyle: 'italic' }}>
                Formatos permitidos: PNG, JPG (MAX. 2MB)
              </Typography>
            </Box>
          </Box>
        </Box>
      </Paper>

      <Paper sx={{ ...sectionCardSx, mb: 2.2 }}>
        <Box sx={sectionHeaderSx}>
          <Box sx={sectionIconWrapSx}>
            <ArticleOutlinedIcon sx={{ fontSize: 22 }} />
          </Box>
          <Box>
            <Typography sx={{ fontWeight: 800, color: '#1f2a3d', mb: 0.25 }}>Constancias por academia</Typography>
            <Typography sx={{ color: '#637086', fontSize: 13 }}>
              Personaliza encabezado, firmante, pie institucional, logos y textos por tipo de constancia.
            </Typography>
          </Box>
        </Box>

        {cargandoConfigAdmin ? (
          <Typography sx={{ color: '#64748b', fontSize: 14 }}>Cargando configuracion de constancias...</Typography>
        ) : (
          <>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5, mb: 2 }}>
              <TextField
                label="Nombre institucional"
                size="small"
                multiline
                minRows={2}
                value={constanciasConfig.institucion_nombre}
                onChange={(e) => updateConstanciasField('institucion_nombre', e.target.value)}
                helperText="Usa Enter para salto de linea."
                InputLabelProps={{ shrink: true }}
                sx={fieldLabelSx}
              />
              <TextField
                label="Subtitulo"
                size="small"
                value={constanciasConfig.subtitulo}
                onChange={(e) => updateConstanciasField('subtitulo', e.target.value)}
                InputLabelProps={{ shrink: true }}
                sx={fieldLabelSx}
              />
            </Box>

            <Box sx={{ mb: 2.2, p: 1.6, borderRadius: 2.2, bgcolor: '#f8fafc', border: '1px solid #e7ebf3' }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.5, mb: 1.3 }}>
                <Box>
                  <Typography sx={{ fontWeight: 800, color: '#1f2a3d', mb: 0.3 }}>Membrete personalizado</Typography>
                  <Typography sx={{ color: '#64748b', fontSize: 12.5 }}>
                    Usa una imagen tamaño carta como fondo de las constancias.
                  </Typography>
                </Box>
                <FormControlLabel
                  control={(
                    <Switch
                      checked={Boolean(constanciasConfig.membrete.habilitado)}
                      disabled={!constanciasConfig.membrete.imagen_url || subiendoMembrete}
                      onChange={(e) => updateConstanciasField('membrete', {
                        ...constanciasConfig.membrete,
                        habilitado: e.target.checked
                      })}
                    />
                  )}
                  label="Activo"
                  sx={{ m: 0, color: '#334155' }}
                />
              </Box>

              {!!constanciasConfig.membrete.imagen_url && (
                <Box
                  component="img"
                  src={mediaUrl(constanciasConfig.membrete.imagen_url)}
                  alt="Vista previa del membrete"
                  sx={{
                    display: 'block',
                    width: 'min(100%, 190px)',
                    aspectRatio: '8.5 / 11',
                    objectFit: 'contain',
                    bgcolor: '#fff',
                    border: '1px solid #dbe3ee',
                    mb: 1.4
                  }}
                />
              )}

              <input
                ref={membreteInputRef}
                type="file"
                hidden
                accept="image/png,image/jpeg"
                onChange={(e) => {
                  onSelectMembrete(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
                <Button
                  variant="outlined"
                  startIcon={<ImageOutlinedIcon />}
                  onClick={() => membreteInputRef.current?.click()}
                  disabled={subiendoMembrete}
                  sx={{ textTransform: 'none', fontWeight: 700, borderColor: '#cbd5e1', color: '#516079' }}
                >
                  {constanciasConfig.membrete.imagen_url ? 'Reemplazar imagen' : 'Seleccionar imagen'}
                </Button>
                <Button
                  variant="contained"
                  onClick={subirMembrete}
                  disabled={!membreteFile || subiendoMembrete}
                  sx={orangeButtonSx}
                >
                  {subiendoMembrete ? 'Procesando...' : 'Subir membrete'}
                </Button>
                {!!constanciasConfig.membrete.imagen_url && (
                  <Button
                    color="error"
                    onClick={eliminarMembrete}
                    disabled={subiendoMembrete}
                    sx={{ textTransform: 'none', fontWeight: 700 }}
                  >
                    Quitar
                  </Button>
                )}
              </Box>
              {!!membreteFile && (
                <Chip label={membreteFile.name} size="small" sx={{ mt: 1 }} />
              )}
              <Typography sx={{ color: '#738198', fontSize: 11.5, mt: 1 }}>
                PNG o JPG, máximo 10 MB. Recomendado: 2550 x 3300 px.
              </Typography>
            </Box>

            <Box sx={{ mb: 2.2, p: 1.6, borderRadius: 2.2, bgcolor: '#f8fafc', border: '1px solid #e7ebf3' }}>
              <Typography sx={{ fontWeight: 800, color: '#1f2a3d', mb: 1.3 }}>Tipografia del documento</Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'minmax(0, 1fr) minmax(140px, 0.55fr) auto' }, gap: 1.5, alignItems: 'center' }}>
                <TextField
                  select
                  label="Tipo de letra"
                  size="small"
                  value={constanciasConfig.tipografia.familia}
                  onChange={(e) => updateConstanciasField('tipografia', { ...constanciasConfig.tipografia, familia: e.target.value })}
                  InputLabelProps={{ shrink: true }}
                  sx={fieldLabelSx}
                >
                  <MenuItem value="arial">Arial</MenuItem>
                  <MenuItem value="times_new_roman">Times New Roman</MenuItem>
                  <MenuItem value="courier">Courier New</MenuItem>
                </TextField>
                <TextField
                  label="Tamano de letra"
                  type="number"
                  size="small"
                  value={constanciasConfig.tipografia.tamano}
                  onChange={(e) => updateConstanciasField('tipografia', { ...constanciasConfig.tipografia, tamano: Number(e.target.value) })}
                  inputProps={{ min: 8, max: 16, step: 1 }}
                  InputLabelProps={{ shrink: true }}
                  sx={fieldLabelSx}
                />
                <FormControlLabel
                  control={(
                    <Switch
                      checked={Boolean(constanciasConfig.tipografia.cursiva)}
                      onChange={(e) => updateConstanciasField('tipografia', { ...constanciasConfig.tipografia, cursiva: e.target.checked })}
                    />
                  )}
                  label="Cursiva"
                  sx={{ m: 0, color: '#334155', whiteSpace: 'nowrap' }}
                />
              </Box>
              <Typography sx={{ color: '#738198', fontSize: 11.5, mt: 1 }}>
                Se aplica al titulo, destinatario, cuerpo, nota, fecha y cierre de todas las constancias.
              </Typography>
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(4, minmax(0, 1fr))' }, gap: 1.5, mb: 2 }}>
              <TextField
                label="Firmante"
                size="small"
                value={constanciasConfig.firmante.nombre}
                onChange={(e) => updateFirmanteField('nombre', e.target.value)}
                InputLabelProps={{ shrink: true }}
                sx={fieldLabelSx}
              />
              <TextField
                label="Cedula"
                size="small"
                value={constanciasConfig.firmante.cedula}
                onChange={(e) => updateFirmanteField('cedula', e.target.value)}
                InputLabelProps={{ shrink: true }}
                sx={fieldLabelSx}
              />
              <TextField
                label="Telefono"
                size="small"
                value={constanciasConfig.firmante.telefono}
                onChange={(e) => updateFirmanteField('telefono', e.target.value)}
                InputLabelProps={{ shrink: true }}
                sx={fieldLabelSx}
              />
              <TextField
                label="Cargo"
                size="small"
                value={constanciasConfig.firmante.cargo}
                onChange={(e) => updateFirmanteField('cargo', e.target.value)}
                InputLabelProps={{ shrink: true }}
                sx={fieldLabelSx}
              />
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5, mb: 2.2 }}>
              <TextField
                label="Pie de direccion"
                size="small"
                multiline
                minRows={2}
                value={constanciasConfig.pie_direccion}
                onChange={(e) => updateConstanciasField('pie_direccion', e.target.value)}
                InputLabelProps={{ shrink: true }}
                sx={fieldLabelSx}
              />
              <TextField
                label="Pie de lema"
                size="small"
                multiline
                minRows={2}
                value={constanciasConfig.pie_lema}
                onChange={(e) => updateConstanciasField('pie_lema', e.target.value)}
                InputLabelProps={{ shrink: true }}
                sx={fieldLabelSx}
              />
            </Box>

            <Box sx={{ mb: 2.4, p: 1.6, borderRadius: 2.2, bgcolor: '#f8fafc', border: '1px solid #e7ebf3' }}>
              <Typography sx={{ fontWeight: 800, color: '#1f2a3d', mb: 0.6 }}>Logos para constancias</Typography>
              <Typography sx={{ color: '#64748b', fontSize: 12.5, mb: 1.4 }}>
                Puedes cargar hasta 3 logos.
              </Typography>

              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.2, mb: 1.5 }}>
                {constanciasConfig.logos.map((logo, index) => (
                  <Box
                    key={`${logo}-${index}`}
                    sx={{
                      width: 92,
                      borderRadius: 2,
                      border: '1px solid #dbe3ee',
                      bgcolor: '#fff',
                      p: 1,
                      display: 'grid',
                      gap: 0.8,
                      justifyItems: 'center'
                    }}
                  >
                    <Box
                      component="img"
                      src={mediaUrl(logo)}
                      alt={`Logo constancia ${index + 1}`}
                      sx={{ width: '100%', height: 58, objectFit: 'contain' }}
                    />
                    <Button
                      size="small"
                      color="inherit"
                      onClick={() => eliminarLogoConstancia(index)}
                      disabled={guardandoConstancias}
                      sx={{ textTransform: 'none', fontSize: 11, minWidth: 0, p: 0 }}
                    >
                      Quitar
                    </Button>
                  </Box>
                ))}
                {!constanciasConfig.logos.length && (
                  <Typography sx={{ color: '#94a3b8', fontSize: 12.5 }}>Aun no hay logos cargados.</Typography>
                )}
              </Box>

              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center', mb: 1 }}>
                <input
                  ref={logosConstanciasInputRef}
                  type="file"
                  hidden
                  accept="image/*"
                  multiple
                  onChange={(e) => {
                    onSelectConstanciaLogos(e.target.files);
                    e.target.value = '';
                  }}
                />
                <Button
                  variant="outlined"
                  onClick={() => logosConstanciasInputRef.current?.click()}
                  disabled={(constanciasConfig.logos?.length || 0) >= 3 || subiendoLogosConstancias}
                  sx={{ textTransform: 'none', fontWeight: 700, borderColor: '#cbd5e1', color: '#516079', bgcolor: '#f3f6fc' }}
                >
                  Seleccionar logos
                </Button>
                <Button
                  variant="contained"
                  onClick={subirLogosConstancias}
                  disabled={subiendoLogosConstancias || !logosConstanciasFiles.length}
                  sx={orangeButtonSx}
                >
                  {subiendoLogosConstancias ? 'Subiendo logos...' : `Subir ${logosConstanciasFiles.length} logo(s)`}
                </Button>
              </Box>

              {!!logosConstanciasFiles.length && (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.8 }}>
                  {logosConstanciasFiles.map((file) => (
                    <Chip key={`${file.name}-${file.lastModified}`} label={file.name} size="small" />
                  ))}
                </Box>
              )}
            </Box>

            <Box sx={{ display: 'grid', gap: 1.2 }}>
              {[
                ...TEMPLATE_SECTIONS.map((section) => ({ ...section, template: constanciasConfig.templates[section.key] })),
                ...(constanciasConfig.personalizados || []).map((item) => ({
                  key: item.id, title: item.nombre, template: item.template, personalizado: true
                }))
              ].map((section) => (
                <Accordion
                  key={section.key}
                  slots={{ heading: ConstanciaAccordionHeading }}
                  slotProps={{
                    heading: {
                      formato: section.personalizado ? section : null,
                      eliminando: guardandoConstancias,
                      onEliminar: (formato) => {
                        setError('');
                        setFormatoAEliminar({ id: formato.key, nombre: formato.title });
                      }
                    }
                  }}
                  expanded={expandedTemplate === section.key}
                  onChange={(_, isExpanded) => setExpandedTemplate(isExpanded ? section.key : false)}
                  disableGutters
                  elevation={0}
                  sx={{
                    border: '1px solid #e7ebf3',
                    borderRadius: 2.4,
                    bgcolor: '#fbfcfe',
                    '&::before': { display: 'none' },
                    '&.Mui-expanded': { margin: 0 }
                  }}
                >
                  <AccordionSummary
                    expandIcon={<ExpandMoreRoundedIcon sx={{ color: '#607089' }} />}
                    sx={{
                      px: 2,
                      minHeight: 56,
                      '& .MuiAccordionSummary-content': {
                        my: 1.2,
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 1
                      }
                    }}
                  >
                    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0.5, minWidth: 0 }}>
                      <Typography sx={{ fontWeight: 800, color: '#1f2a3d' }}>{section.title}</Typography>
                      <Chip
                        size="small"
                        label={['retiro', 'listado_alumnos'].includes(section.key) || constanciasConfig.no_disponibles_representantes.includes(section.key)
                          ? 'Solo administrador' : 'Visible para representantes'}
                      />
                    </Box>
                    <Typography sx={{ fontSize: 12, color: '#738198', mr: 1, flexShrink: 0 }}>
                      {expandedTemplate === section.key ? 'Ocultar campos' : 'Mostrar campos'}
                    </Typography>
                  </AccordionSummary>
                  <AccordionDetails sx={{ px: 2, pb: 2 }}>
                    <FormControlLabel
                      control={
                        <Switch
                          checked={!['retiro', 'listado_alumnos'].includes(section.key) && !constanciasConfig.no_disponibles_representantes.includes(section.key)}
                          disabled={['retiro', 'listado_alumnos'].includes(section.key)}
                          onChange={(event) => {
                            const disponible = event.target.checked;
                            setConstanciasConfig((prev) => ({
                              ...prev,
                              no_disponibles_representantes: disponible
                                ? prev.no_disponibles_representantes.filter((id) => id !== section.key)
                                : [...prev.no_disponibles_representantes, section.key]
                            }));
                          }}
                        />
                      }
                      label="Disponible para representantes"
                      sx={{ mb: 2 }}
                    />
                    {['retiro', 'listado_alumnos'].includes(section.key) && (
                      <Typography variant="caption" display="block">
                        Este tipo está reservado para administradores.
                      </Typography>
                    )}
                    {section.personalizado && (
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2, flexWrap: 'wrap' }}>
                        <TextField
                          label="Nombre del desplegable"
                          size="small"
                          fullWidth
                          required
                          value={section.title}
                          onChange={(e) => {
                            const nombre = e.target.value;
                            setConstanciasConfig((prev) => ({
                              ...prev,
                              personalizados: prev.personalizados.map((item) => item.id === section.key ? { ...item, nombre } : item)
                            }));
                          }}
                          sx={{ ...fieldLabelSx, flex: 1, minWidth: 220 }}
                        />
                      </Box>
                    )}
                    {section.key === 'retiro' ? (
                      <Box sx={{ display: 'grid', gap: 1.2 }}>
                        <Box
                          sx={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 1.2,
                            p: 1.2,
                            borderRadius: 1.8,
                            border: '1px solid #fdba74',
                            bgcolor: '#fff7ed'
                          }}
                        >
                          <Box>
                            <Typography sx={{ fontSize: 13.5, fontWeight: 800, color: '#7c2d12' }}>
                              Modo de retiro
                            </Typography>
                            <Typography sx={{ fontSize: 12, color: '#9a3412' }}>
                              {constanciasConfig.retiro_personalizado.habilitado
                                ? 'Retiro aislado activado'
                                : 'Usando retiro global'}
                            </Typography>
                          </Box>
                          <Switch
                            checked={Boolean(constanciasConfig.retiro_personalizado.habilitado)}
                            onChange={(e) => handleRetiroModeChange(e.target.checked)}
                            inputProps={{ 'aria-label': 'Activar retiro aislado' }}
                            sx={{
                              '& .MuiSwitch-switchBase.Mui-checked': {
                                color: '#f97316'
                              },
                              '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': {
                                backgroundColor: '#fdba74',
                                opacity: 1
                              },
                              '& .MuiSwitch-track': {
                                backgroundColor: '#cbd5e1',
                                opacity: 1
                              }
                            }}
                          />
                        </Box>

                        <Accordion
                          disableGutters
                          elevation={0}
                          expanded={expandedRetiroSubAccordion === 'global'}
                          onChange={(_, isExpanded) => setExpandedRetiroSubAccordion(isExpanded ? 'global' : false)}
                          sx={{ border: '1px solid #e7ebf3', borderRadius: 2, bgcolor: '#ffffff', '&::before': { display: 'none' } }}
                        >
                          <AccordionSummary expandIcon={<ExpandMoreRoundedIcon sx={{ color: '#607089' }} />}>
                            <Typography sx={{ fontWeight: 800, color: '#1f2a3d' }}>Formato global</Typography>
                          </AccordionSummary>
                          <AccordionDetails sx={{ pt: 0.5 }}>
                            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5, mb: 1.5 }}>
                              <TextField
                                label="Titulo"
                                size="small"
                                value={constanciasConfig.templates.retiro.titulo}
                                onChange={(e) => updateTemplateField('retiro', 'titulo', e.target.value)}
                                InputLabelProps={{ shrink: true }}
                                sx={fieldLabelSx}
                              />
                              <TextField
                                label="Destinatario"
                                size="small"
                                value={constanciasConfig.templates.retiro.destinatario}
                                onChange={(e) => updateTemplateField('retiro', 'destinatario', e.target.value)}
                                InputLabelProps={{ shrink: true }}
                                sx={fieldLabelSx}
                              />
                            </Box>
                            <Box sx={{ display: 'grid', gap: 1.5 }}>
                              <TextField
                                label="Cuerpo"
                                size="small"
                                multiline
                                minRows={4}
                                value={constanciasConfig.templates.retiro.cuerpo}
                                onChange={(e) => updateTemplateField('retiro', 'cuerpo', e.target.value)}
                                InputLabelProps={{ shrink: true }}
                                sx={fieldLabelSx}
                              />
                              <ConstanciaVariables />
                              <TextField
                                label="Nota"
                                size="small"
                                multiline
                                minRows={2}
                                value={constanciasConfig.templates.retiro.nota}
                                onChange={(e) => updateTemplateField('retiro', 'nota', e.target.value)}
                                InputLabelProps={{ shrink: true }}
                                sx={fieldLabelSx}
                              />
                              <TextField
                                label="Lugar de emision"
                                size="small"
                                value={constanciasConfig.templates.retiro.lugarEmision}
                                onChange={(e) => updateTemplateField('retiro', 'lugarEmision', e.target.value)}
                                InputLabelProps={{ shrink: true }}
                                sx={fieldLabelSx}
                              />
                              <TextField
                                label="Cierre"
                                size="small"
                                multiline
                                minRows={2}
                                value={constanciasConfig.templates.retiro.cierre}
                                onChange={(e) => updateTemplateField('retiro', 'cierre', e.target.value)}
                                InputLabelProps={{ shrink: true }}
                                sx={fieldLabelSx}
                              />
                            </Box>
                          </AccordionDetails>
                        </Accordion>
                        <Accordion
                          disableGutters
                          elevation={0}
                          expanded={expandedRetiroSubAccordion === 'aislado'}
                          onChange={(_, isExpanded) => setExpandedRetiroSubAccordion(isExpanded ? 'aislado' : false)}
                          sx={{ border: '1px solid #e7ebf3', borderRadius: 2, bgcolor: '#ffffff', '&::before': { display: 'none' } }}
                        >
                          <AccordionSummary expandIcon={<ExpandMoreRoundedIcon sx={{ color: '#607089' }} />}>
                            <Typography sx={{ fontWeight: 800, color: '#1f2a3d' }}>Formato aislado (personalizado)</Typography>
                          </AccordionSummary>
                          <AccordionDetails sx={{ pt: 0.5 }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5, p: 1.2, borderRadius: 1.6, border: '1px solid #fdba74', bgcolor: '#fff' }}>
                              <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: '#9a3412' }}>
                                Incluir logo principal de academia
                              </Typography>
                              <Switch
                                checked={Boolean(constanciasConfig.retiro_personalizado.incluir_logo_academia)}
                                onChange={(e) => updateRetiroField('incluir_logo_academia', e.target.checked)}
                                inputProps={{ 'aria-label': 'Incluir logo principal en retiro aislado' }}
                              />
                            </Box>

                            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5, mb: 1.5 }}>
                              <TextField
                                label="Nombre institucional (aislado)"
                                size="small"
                                multiline
                                minRows={2}
                                value={constanciasConfig.retiro_personalizado.institucion_nombre}
                                onChange={(e) => updateRetiroField('institucion_nombre', e.target.value)}
                                helperText="Usa Enter para salto de linea."
                                InputLabelProps={{ shrink: true }}
                                sx={fieldLabelSx}
                              />
                              <TextField
                                label="Subtitulo (aislado)"
                                size="small"
                                value={constanciasConfig.retiro_personalizado.subtitulo}
                                onChange={(e) => updateRetiroField('subtitulo', e.target.value)}
                                InputLabelProps={{ shrink: true }}
                                sx={fieldLabelSx}
                              />
                            </Box>

                            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(4, minmax(0, 1fr))' }, gap: 1.5, mb: 1.5 }}>
                              <TextField label="Firmante" size="small" value={constanciasConfig.retiro_personalizado.firmante.nombre} onChange={(e) => updateRetiroFirmanteField('nombre', e.target.value)} InputLabelProps={{ shrink: true }} sx={fieldLabelSx} />
                              <TextField label="Cedula" size="small" value={constanciasConfig.retiro_personalizado.firmante.cedula} onChange={(e) => updateRetiroFirmanteField('cedula', e.target.value)} InputLabelProps={{ shrink: true }} sx={fieldLabelSx} />
                              <TextField label="Telefono" size="small" value={constanciasConfig.retiro_personalizado.firmante.telefono} onChange={(e) => updateRetiroFirmanteField('telefono', e.target.value)} InputLabelProps={{ shrink: true }} sx={fieldLabelSx} />
                              <TextField label="Cargo" size="small" value={constanciasConfig.retiro_personalizado.firmante.cargo} onChange={(e) => updateRetiroFirmanteField('cargo', e.target.value)} InputLabelProps={{ shrink: true }} sx={fieldLabelSx} />
                            </Box>

                            <Box sx={{ mb: 1.5, p: 1.2, borderRadius: 1.6, border: '1px dashed #fdba74', bgcolor: '#fff7ed' }}>
                              <Typography sx={{ fontSize: 12, fontWeight: 800, color: '#9a3412', mb: 0.5 }}>
                                Bloque fijo de liga (siempre en retiro aislado)
                              </Typography>
                              <Typography sx={{ fontSize: 12.5, color: '#7c2d12' }}>
                                Recibido por el personal de la liga: _____________________________
                              </Typography>
                              <Typography sx={{ fontSize: 12.5, color: '#7c2d12' }}>
                                Fecha: ________________________________________________
                              </Typography>
                            </Box>

                            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5, mb: 1.5 }}>
                              <TextField label="Pie direccion" size="small" multiline minRows={2} value={constanciasConfig.retiro_personalizado.pie_direccion} onChange={(e) => updateRetiroField('pie_direccion', e.target.value)} InputLabelProps={{ shrink: true }} sx={fieldLabelSx} />
                              <TextField label="Pie lema" size="small" multiline minRows={2} value={constanciasConfig.retiro_personalizado.pie_lema} onChange={(e) => updateRetiroField('pie_lema', e.target.value)} InputLabelProps={{ shrink: true }} sx={fieldLabelSx} />
                            </Box>

                            <Box sx={{ mb: 1.5 }}>
                              <Typography sx={{ fontWeight: 800, color: '#9a3412', mb: 0.6 }}>Logos exclusivos para retiro</Typography>
                              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.2, mb: 1.2 }}>
                                {constanciasConfig.retiro_personalizado.logos.map((logo, index) => (
                                  <Box key={`${logo}-${index}`} sx={{ width: 92, borderRadius: 2, border: '1px solid #fdba74', bgcolor: '#fff', p: 1, display: 'grid', gap: 0.8, justifyItems: 'center' }}>
                                    <Box component="img" src={mediaUrl(logo)} alt={`Logo retiro ${index + 1}`} sx={{ width: '100%', height: 58, objectFit: 'contain' }} />
                                    <Button size="small" color="inherit" onClick={() => eliminarLogoRetiro(index)} disabled={guardandoConstancias} sx={{ textTransform: 'none', fontSize: 11, minWidth: 0, p: 0 }}>
                                      Quitar
                                    </Button>
                                  </Box>
                                ))}
                                {!constanciasConfig.retiro_personalizado.logos.length && (
                                  <Typography sx={{ color: '#c2410c', fontSize: 12.5 }}>Aun no hay logos de retiro cargados.</Typography>
                                )}
                              </Box>

                              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center', mb: 1 }}>
                                <input
                                  ref={logosRetiroInputRef}
                                  type="file"
                                  hidden
                                  accept="image/*"
                                  multiple
                                  onChange={(e) => {
                                    onSelectRetiroLogos(e.target.files);
                                    e.target.value = '';
                                  }}
                                />
                                <Button
                                  variant="outlined"
                                  onClick={() => logosRetiroInputRef.current?.click()}
                                  disabled={(constanciasConfig.retiro_personalizado.logos?.length || 0) >= 3 || subiendoLogosRetiro}
                                  sx={{ textTransform: 'none', fontWeight: 700, borderColor: '#fdba74', color: '#9a3412', bgcolor: '#fff' }}
                                >
                                  Seleccionar logos retiro
                                </Button>
                                <Button
                                  variant="contained"
                                  onClick={subirLogosRetiro}
                                  disabled={subiendoLogosRetiro || !logosRetiroFiles.length}
                                  sx={orangeButtonSx}
                                >
                                  {subiendoLogosRetiro ? 'Subiendo logos retiro...' : `Subir ${logosRetiroFiles.length} logo(s)`}
                                </Button>
                              </Box>

                              {!!logosRetiroFiles.length && (
                                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.8 }}>
                                  {logosRetiroFiles.map((file) => (
                                    <Chip key={`${file.name}-${file.lastModified}`} label={file.name} size="small" />
                                  ))}
                                </Box>
                              )}
                            </Box>

                            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5, mb: 1.5 }}>
                              <TextField label="Titulo" size="small" value={constanciasConfig.retiro_personalizado.template.titulo} onChange={(e) => updateRetiroTemplateField('titulo', e.target.value)} InputLabelProps={{ shrink: true }} sx={fieldLabelSx} />
                              <TextField label="Destinatario" size="small" value={constanciasConfig.retiro_personalizado.template.destinatario} onChange={(e) => updateRetiroTemplateField('destinatario', e.target.value)} InputLabelProps={{ shrink: true }} sx={fieldLabelSx} />
                            </Box>

                            <Box sx={{ display: 'grid', gap: 1.5 }}>
                              <TextField label="Cuerpo" size="small" multiline minRows={5} value={constanciasConfig.retiro_personalizado.template.cuerpo} onChange={(e) => updateRetiroTemplateField('cuerpo', e.target.value)} InputLabelProps={{ shrink: true }} sx={fieldLabelSx} />
                              <ConstanciaVariables />
                              <TextField label="Lugar de emision" size="small" value={constanciasConfig.retiro_personalizado.template.lugarEmision} onChange={(e) => updateRetiroTemplateField('lugarEmision', e.target.value)} InputLabelProps={{ shrink: true }} sx={fieldLabelSx} />
                            </Box>
                          </AccordionDetails>
                        </Accordion>
                      </Box>
                    ) : (
                      <>
                        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5, mb: 1.5 }}>
                          <TextField
                            label="Titulo"
                            size="small"
                            value={section.template.titulo}
                            onChange={(e) => updateTemplateField(section.key, 'titulo', e.target.value)}
                            InputLabelProps={{ shrink: true }}
                            sx={fieldLabelSx}
                          />
                          <TextField
                            label="Destinatario"
                            size="small"
                            value={section.template.destinatario}
                            onChange={(e) => updateTemplateField(section.key, 'destinatario', e.target.value)}
                            InputLabelProps={{ shrink: true }}
                            sx={fieldLabelSx}
                          />
                        </Box>
                        <Box sx={{ display: 'grid', gap: 1.5 }}>
                          <TextField
                            label="Cuerpo"
                            size="small"
                            multiline
                            minRows={4}
                            value={section.template.cuerpo}
                            onChange={(e) => updateTemplateField(section.key, 'cuerpo', e.target.value)}
                            InputLabelProps={{ shrink: true }}
                            sx={fieldLabelSx}
                          />
                          <ConstanciaVariables />
                          <TextField
                            label="Nota"
                            size="small"
                            multiline
                            minRows={2}
                            value={section.template.nota}
                            onChange={(e) => updateTemplateField(section.key, 'nota', e.target.value)}
                            InputLabelProps={{ shrink: true }}
                            sx={fieldLabelSx}
                          />
                          <TextField
                            label="Lugar de emision"
                            size="small"
                            value={section.template.lugarEmision}
                            onChange={(e) => updateTemplateField(section.key, 'lugarEmision', e.target.value)}
                            InputLabelProps={{ shrink: true }}
                            sx={fieldLabelSx}
                          />
                          <TextField
                            label="Cierre"
                            size="small"
                            multiline
                            minRows={2}
                            value={section.template.cierre}
                            onChange={(e) => updateTemplateField(section.key, 'cierre', e.target.value)}
                            helperText="Este texto se imprime al final de la pagina en tamano pequeño."
                            InputLabelProps={{ shrink: true }}
                            sx={fieldLabelSx}
                          />
                        </Box>
                      </>
                    )}
                  </AccordionDetails>
                </Accordion>
              ))}
            </Box>

            <Box sx={{ display: 'flex', gap: 1.5, mt: 2, alignItems: 'center', flexWrap: 'wrap' }}>
              <TextField
                label="Nombre del nuevo formato"
                placeholder="Ej.: Constancias entrenadores"
                size="small"
                value={nuevoFormatoNombre}
                onChange={(e) => setNuevoFormatoNombre(e.target.value)}
                sx={{ ...fieldLabelSx, flex: 1, minWidth: 220 }}
              />
              <Button
                variant="outlined"
                startIcon={<AddRoundedIcon />}
                onClick={agregarFormato}
                disabled={guardandoConstancias}
                sx={{
                  minHeight: 40,
                  width: { xs: '100%', sm: 'auto' },
                  px: 2.2,
                  py: 1,
                  borderRadius: 2.5,
                  textTransform: 'none',
                  whiteSpace: 'nowrap',
                  fontWeight: 800,
                  color: '#9a3412',
                  bgcolor: '#fff7ed',
                  borderColor: '#fed7aa',
                  transition: 'background-color 160ms ease, border-color 160ms ease, box-shadow 160ms ease',
                  '&:hover': {
                    bgcolor: '#ffedd5',
                    borderColor: '#fb923c',
                    boxShadow: '0 3px 10px rgba(234, 88, 12, 0.12)'
                  },
                  '&.Mui-focusVisible': {
                    outline: '3px solid #fdba74',
                    outlineOffset: 2
                  }
                }}
              >
                Agregar formato
              </Button>
            </Box>
            <Typography sx={{ mt: 1, fontSize: 12, color: '#738198' }}>
              Guarda la configuracion para aplicar los cambios.
            </Typography>
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 2.2 }}>
              <Button
                variant="contained"
                onClick={() => guardarConstancias()}
                disabled={guardandoConstancias}
                sx={orangeButtonSx}
              >
                {guardandoConstancias ? 'Guardando constancias...' : 'Guardar configuracion de constancias'}
              </Button>
            </Box>
          </>
        )}
      </Paper>

      <UnsavedChangesDialog
        open={blocker.state === 'blocked'}
        busy={operacionEnCurso}
        saving={guardandoAlSalir || guardandoConstancias}
        error={error}
        onCancel={() => blocker.reset()}
        onDiscard={() => blocker.proceed()}
        onSave={guardarAntesDeSalir}
      />
      <Dialog
        open={Boolean(formatoAEliminar)}
        onClose={() => {
          if (!guardandoConstancias) setFormatoAEliminar(null);
        }}
        aria-labelledby="eliminar-formato-title"
        aria-describedby="eliminar-formato-description"
        fullWidth
        maxWidth="xs"
        slotProps={{
          paper: {
            sx: {
              borderRadius: 3,
              border: '1px solid #e7ebf3',
              boxShadow: '0 24px 80px rgba(15, 23, 42, 0.22)'
            }
          },
          backdrop: { sx: { bgcolor: 'rgba(15, 23, 42, 0.48)', backdropFilter: 'blur(3px)' } }
        }}
      >
        <DialogTitle id="eliminar-formato-title" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 3, pb: 2, color: '#0f172a', fontSize: 20, fontWeight: 800, lineHeight: 1.3 }}>
          <Box
            component="span"
            sx={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 48, height: 48, flexShrink: 0, bgcolor: '#fef2f2', color: '#dc2626', borderRadius: 2.5 }}
          >
            <DeleteOutlineRoundedIcon sx={{ fontSize: 26 }} />
          </Box>
          Eliminar formato personalizado
        </DialogTitle>
        <DialogContent id="eliminar-formato-description" sx={{ px: 3, pb: 3 }}>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          <Typography sx={{ fontSize: 14, lineHeight: 1.75, color: '#475569', overflowWrap: 'anywhere' }}>
            Se eliminará <Box component="strong" sx={{ color: '#0f172a', fontWeight: 700 }}>"{formatoAEliminar?.nombre}"</Box> y dejará de estar disponible para emitir constancias.
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 2, p: 1.5, bgcolor: '#fff7ed', border: '1px solid #ffedd5', borderRadius: 2 }}>
            <WarningAmberRoundedIcon sx={{ fontSize: 20, color: '#b45309', flexShrink: 0 }} />
            <Typography sx={{ fontSize: 13, color: '#9a3412', fontWeight: 600 }}>
              Esta acción no se puede deshacer.
            </Typography>
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2, gap: 1, bgcolor: '#f8fafc', borderTop: '1px solid #e7ebf3' }}>
          <Button
            variant="outlined"
            onClick={() => setFormatoAEliminar(null)}
            disabled={guardandoConstancias}
            sx={{ borderRadius: 2, px: 2.5, py: 1, textTransform: 'none', fontWeight: 700, color: '#475569', borderColor: '#cbd5e1', '&:hover': { borderColor: '#94a3b8', bgcolor: '#f1f5f9' } }}
          >
            Cancelar
          </Button>
          <Button
            color="error"
            variant="contained"
            disableElevation
            startIcon={<DeleteOutlineRoundedIcon />}
            sx={{ borderRadius: 2, px: 2.5, py: 1, textTransform: 'none', fontWeight: 700 }}
            disabled={guardandoConstancias}
            onClick={async () => {
              if (!formatoAEliminar) return;
              const id = formatoAEliminar.id;
              const saved = await guardarConstancias({
                ...constanciasConfig,
                personalizados: constanciasConfig.personalizados.filter((item) => item.id !== id)
              }, 'Formato personalizado eliminado.');
              if (saved) {
                setFormatoAEliminar(null);
                if (expandedTemplate === id) setExpandedTemplate(false);
              }
            }}
          >
            {guardandoConstancias ? 'Eliminando...' : 'Eliminar'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

export default GeneralConfig;
