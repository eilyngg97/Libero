import Chip from '@mui/material/Chip';
import React, { useEffect, useState } from "react";
import FitnessCenterIcon from "@mui/icons-material/FitnessCenter";
import HeightIcon from "@mui/icons-material/Height";
import TimelineIcon from "@mui/icons-material/Timeline";
import AccessibilityIcon from "@mui/icons-material/Accessibility";
import EmojiPeopleIcon from "@mui/icons-material/EmojiPeople";
import BloodtypeIcon from "@mui/icons-material/Bloodtype";
import LocalHospitalIcon from "@mui/icons-material/LocalHospital";
import HealingIcon from "@mui/icons-material/Healing";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import DownloadIcon from '@mui/icons-material/Download';
import BadgeIcon from "@mui/icons-material/Badge";
import PhoneAndroidIcon from "@mui/icons-material/PhoneAndroid";
import HomeIcon from "@mui/icons-material/Home";
import SchoolIcon from "@mui/icons-material/School";
import SportsVolleyballIcon from "@mui/icons-material/SportsVolleyball";
import PersonIcon from "@mui/icons-material/Person";
import ShowChartIcon from "@mui/icons-material/ShowChart";
import { useParams } from "react-router-dom";
import { Button, Typography, Paper, Avatar, Dialog, DialogTitle, DialogContent, Box, IconButton, Checkbox, FormControlLabel, CircularProgress, Collapse } from "@mui/material";
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import CloseIcon from '@mui/icons-material/Close';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import CropIcon from '@mui/icons-material/Crop';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import Grid from "@mui/material/Grid";
import { mediaUrl } from '../utils/mediaUrl';
import ImageCropDialog, { fileToDataUrl, prepareImageFile } from './ImageCropDialog';
import AlumnoDocumentos from './AlumnoDocumentos';
import AlumnoAsistencias from './AlumnoAsistencias';
import { hasAllPermissions } from '../utils/permissions';

function calcularEdad(fechaNacimiento) {
  if (!fechaNacimiento) return "";
  const hoy = new Date();
  const nacimiento = new Date(fechaNacimiento);
  let edad = hoy.getFullYear() - nacimiento.getFullYear();
  const m = hoy.getMonth() - nacimiento.getMonth();
  if (m < 0 || (m === 0 && hoy.getDate() < nacimiento.getDate())) {
    edad--;
  }
  return edad;
}

function formatFecha(fecha) {
  if (!fecha) return "-";
  // Si viene en formato YYYY-MM-DD, tratar como local para evitar desfase
  if (typeof fecha === 'string') {
    // YYYY-MM-DD
    const soloFecha = fecha.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (soloFecha) {
      const [, anio, mes, dia] = soloFecha;
      return `${dia}/${mes}/${anio}`;
    }
    // YYYY-MM-DDTHH:mm:ss(.sss)Z (ISO UTC)
    const isoFecha = fecha.match(/^(\d{4})-(\d{2})-(\d{2})T/);
    if (isoFecha) {
      const [, anio, mes, dia] = isoFecha;
      return `${dia}/${mes}/${anio}`;
    }
  }
  const date = new Date(fecha);
  if (Number.isNaN(date.getTime())) return "-";
  const dia = String(date.getDate()).padStart(2, '0');
  const mes = String(date.getMonth() + 1).padStart(2, '0');
  const anio = date.getFullYear();
  return `${dia}/${mes}/${anio}`;
}

function formatTipoMensualidad(tipo) {
  const normalizado = String(tipo || '').trim().toLowerCase();
  if (!normalizado) return '-';
  if (normalizado === 'monto_sede') return 'Monto por sede';
  if (normalizado === 'media_beca') return 'Media beca (50%)';
  if (normalizado === 'monto_personalizado') return 'Monto personalizado';
  if (normalizado === 'beca_completa') return 'Beca completa';
  return tipo;
}

function formatMontoMensualidadPersonalizada(valor) {
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return '-';
  return `$${numero.toFixed(2)} USD`;
}

function formatTipoMovimiento(tipo) {
  const key = String(tipo || '').toUpperCase();
  if (key === 'BAJA') return 'Baja';
  if (key === 'REINGRESO' || key === 'REACTIVACION') return 'Reingreso';
  return tipo || '-';
}

function obtenerDiaLimitePersonalizado(alumno) {
  const valor = Number(alumno?.dia_limite_personalizado);
  if (!Number.isInteger(valor) || valor < 1 || valor > 31) return null;
  return valor;
}

// Calcula el IMC y su clasificación
function calcularIMC(peso, talla) {
  const pesoNum = parseFloat(peso);
  const tallaNum = parseFloat(talla);
  if (!pesoNum || !tallaNum) return { imc: '', clasificacion: '' };
  const imc = pesoNum / (tallaNum * tallaNum);
  let clasificacion = '';
  if (imc < 18.5) clasificacion = 'Bajo peso';
  else if (imc < 25) clasificacion = 'Peso normal (Saludable)';
  else if (imc < 30) clasificacion = 'Sobrepeso';
  else clasificacion = 'Obesidad';
  return { imc: imc.toFixed(2), clasificacion };
}

function AlumnoDetalle() {
  const rolActual = String(localStorage.getItem('rolActivo') || localStorage.getItem('rol') || '').trim().toLowerCase();
  const puedeVerAsistencias = hasAllPermissions(['asistencias.view', 'alumnos.view'])
    && rolActual !== 'usuario' && rolActual !== 'entrenador';
  const [requisitosOpen, setRequisitosOpen] = useState(true);
  const { id } = useParams();
  const [alumno, setAlumno] = useState(null);
  const [representante, setRepresentante] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [openFotoAlumno, setOpenFotoAlumno] = useState(false);
  const [fotoAlumnoCrop, setFotoAlumnoCrop] = useState(null);
  const [savingFotoAlumno, setSavingFotoAlumno] = useState(false);
  const [descargandoFotoAlumno, setDescargandoFotoAlumno] = useState(false);
  const [fotoAlumnoError, setFotoAlumnoError] = useState('');
  const [fotoAlumnoSuccess, setFotoAlumnoSuccess] = useState('');
  const [openFotoCedula, setOpenFotoCedula] = useState(false);
  const [cedulaCrop, setCedulaCrop] = useState(null);
  const [savingFotoCedula, setSavingFotoCedula] = useState(false);
  const [descargandoFotoCedula, setDescargandoFotoCedula] = useState(false);
  const [fotoCedulaError, setFotoCedulaError] = useState('');
  const [fotoCedulaSuccess, setFotoCedulaSuccess] = useState('');
  const [documentoAbierto, setDocumentoAbierto] = useState(null);
  const [documentoCrop, setDocumentoCrop] = useState(null);
  const [savingDocumento, setSavingDocumento] = useState(false);
  const [preparingDocumento, setPreparingDocumento] = useState(false);
  const [documentoError, setDocumentoError] = useState('');
  const [documentoSuccess, setDocumentoSuccess] = useState('');
  const [openHistorialEstados, setOpenHistorialEstados] = useState(false);
  const [historialEstados, setHistorialEstados] = useState([]);
  const [historialLoading, setHistorialLoading] = useState(false);
  const [historialError, setHistorialError] = useState(null);
  const [descargandoFicha, setDescargandoFicha] = useState(false);
  const [requisitosChecklist, setRequisitosChecklist] = useState([]);
  const [requisitosSaving, setRequisitosSaving] = useState('');
  const [requisitosError, setRequisitosError] = useState('');

  const getAuthHeaders = () => {
    const token = localStorage.getItem('token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const handleDescargarFotoAlumno = async () => {
    if (!alumno?.foto || descargandoFotoAlumno) return;
    setDescargandoFotoAlumno(true);
    try {
      const response = await fetch(mediaUrl(alumno.foto));
      if (!response.ok) throw new Error('No se pudo descargar la foto del alumno');
      const blob = await response.blob();
      const extension = blob.type === 'image/png' ? 'png' : 'jpg';
      const nombreAlumno = `${alumno.nombres || ''}-${alumno.apellidos || ''}`
        .trim()
        .replace(/\s+/g, '-')
        .replace(/[^a-zA-Z0-9-_]/g, '') || id;
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = `foto-${nombreAlumno}.${extension}`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(objectUrl);
    } catch (downloadError) {
      setError(downloadError.message || 'No se pudo descargar la foto del alumno');
    } finally {
      setDescargandoFotoAlumno(false);
    }
  };

  const openAlumnoCrop = async (file) => {
    setFotoAlumnoError('');
    setFotoAlumnoSuccess('');
    try {
      const preparedFile = await prepareImageFile(file);
      const source = await fileToDataUrl(preparedFile);
      setFotoAlumnoCrop({ source, fileName: preparedFile.name || `perfil-${id}.jpg` });
    } catch (cropError) {
      setFotoAlumnoError(cropError.message || 'No se pudo abrir la imagen');
    }
  };

  const handleCropCurrentAlumno = async () => {
    setFotoAlumnoError('');
    setFotoAlumnoSuccess('');
    try {
      const response = await fetch(mediaUrl(alumno.foto));
      if (!response.ok) throw new Error('No se pudo cargar la foto actual');
      const blob = await response.blob();
      await openAlumnoCrop(new File([blob], `perfil-${id}.jpg`, { type: blob.type || 'image/jpeg' }));
    } catch (cropError) {
      setFotoAlumnoError(cropError.message || 'No se pudo cargar la foto actual');
    }
  };

  const handleFotoAlumnoSelection = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) await openAlumnoCrop(file);
  };

  const handleSaveCroppedAlumno = async (file) => {
    setSavingFotoAlumno(true);
    setFotoAlumnoError('');
    setFotoAlumnoSuccess('');
    try {
      const formData = new FormData();
      formData.append('foto', file);
      const response = await fetch(`${process.env.REACT_APP_API_URL}/api/alumnos/${id}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: formData
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'No se pudo guardar la foto recortada');
      setAlumno((current) => ({ ...current, ...data }));
      setFotoAlumnoCrop(null);
      setFotoAlumnoSuccess('Foto del alumno actualizada.');
    } catch (saveError) {
      setFotoAlumnoError(saveError.message || 'No se pudo guardar la foto recortada');
      throw saveError;
    } finally {
      setSavingFotoAlumno(false);
    }
  };

  const openCedulaCrop = async (file) => {
    setFotoCedulaError('');
    setFotoCedulaSuccess('');
    try {
      const preparedFile = await prepareImageFile(file);
      const source = await fileToDataUrl(preparedFile);
      setCedulaCrop({ source, fileName: preparedFile.name || `cedula-${id}.jpg` });
    } catch (cropError) {
      setFotoCedulaError(cropError.message || 'No se pudo abrir la imagen');
    }
  };

  const handleCropCurrentCedula = async () => {
    setFotoCedulaError('');
    setFotoCedulaSuccess('');
    try {
      const response = await fetch(mediaUrl(alumno.foto_cedula));
      if (!response.ok) throw new Error('No se pudo cargar la foto actual');
      const blob = await response.blob();
      await openCedulaCrop(new File([blob], `cedula-${id}.jpg`, { type: blob.type || 'image/jpeg' }));
    } catch (cropError) {
      setFotoCedulaError(cropError.message || 'No se pudo cargar la foto actual');
    }
  };

  const handleFotoCedulaSelection = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) await openCedulaCrop(file);
  };

  const handleDescargarFotoCedula = async () => {
    if (!alumno?.foto_cedula || descargandoFotoCedula) return;
    setDescargandoFotoCedula(true);
    setFotoCedulaError('');
    try {
      const response = await fetch(mediaUrl(alumno.foto_cedula));
      if (!response.ok) throw new Error('No se pudo descargar la foto de cédula');
      const blob = await response.blob();
      const extension = blob.type === 'image/png' ? 'png' : 'jpg';
      const nombreAlumno = `${alumno.nombres || ''}-${alumno.apellidos || ''}`
        .trim()
        .replace(/\s+/g, '-')
        .replace(/[^a-zA-Z0-9-_]/g, '') || id;
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = `cedula-${nombreAlumno}.${extension}`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(objectUrl);
    } catch (downloadError) {
      setFotoCedulaError(downloadError.message || 'No se pudo descargar la foto de cédula');
    } finally {
      setDescargandoFotoCedula(false);
    }
  };

  const handleSaveCroppedCedula = async (file) => {
    setSavingFotoCedula(true);
    setFotoCedulaError('');
    setFotoCedulaSuccess('');
    try {
      const formData = new FormData();
      formData.append('foto_cedula', file);
      const response = await fetch(`${process.env.REACT_APP_API_URL}/api/alumnos/${id}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: formData
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'No se pudo guardar la foto recortada');
      setAlumno((current) => ({ ...current, ...data }));
      setCedulaCrop(null);
      setFotoCedulaSuccess('Foto de cédula actualizada.');
    } catch (saveError) {
      setFotoCedulaError(saveError.message || 'No se pudo guardar la foto recortada');
      throw saveError;
    } finally {
      setSavingFotoCedula(false);
    }
  };

  const abrirDocumento = (campo, label) => {
    setDocumentoError('');
    setDocumentoSuccess('');
    setDocumentoAbierto({ campo, label });
  };

  const prepararRecorteDocumento = async (file) => {
    const preparedFile = await prepareImageFile(file);
    const source = await fileToDataUrl(preparedFile);
    const image = new Image();
    image.src = source;
    await image.decode();
    setDocumentoCrop({
      campo: documentoAbierto.campo,
      label: documentoAbierto.label,
      source,
      fileName: `${documentoAbierto.campo}-${id}.jpg`,
      aspect: image.naturalWidth / image.naturalHeight
    });
  };

  const handleCropCurrentDocumento = async () => {
    setPreparingDocumento(true);
    setDocumentoError('');
    setDocumentoSuccess('');
    try {
      const response = await fetch(mediaUrl(alumno[documentoAbierto.campo]));
      if (!response.ok) throw new Error('No se pudo cargar la constancia actual');
      const blob = await response.blob();
      const fileName = alumno[documentoAbierto.campo].split('/').pop();
      await prepararRecorteDocumento(new File([blob], fileName, { type: blob.type || 'image/jpeg' }));
    } catch (cropError) {
      setDocumentoError(cropError.message || 'No se pudo abrir la imagen');
    } finally {
      setPreparingDocumento(false);
    }
  };

  const handleDocumentoSelection = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPreparingDocumento(true);
    setDocumentoError('');
    setDocumentoSuccess('');
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('El archivo debe pesar como máximo 10 MB.');
      await prepararRecorteDocumento(file);
    } catch (cropError) {
      setDocumentoError(cropError.message || 'No se pudo abrir la imagen');
    } finally {
      setPreparingDocumento(false);
    }
  };

  const handleSaveCroppedDocumento = async (file) => {
    setSavingDocumento(true);
    setDocumentoError('');
    setDocumentoSuccess('');
    try {
      const formData = new FormData();
      formData.append(documentoCrop.campo, file);
      const response = await fetch(`${process.env.REACT_APP_API_URL}/api/alumnos/${id}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: formData
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'No se pudo guardar la constancia recortada');
      setAlumno((current) => ({ ...current, ...data }));
      setDocumentoCrop(null);
      setDocumentoSuccess('Constancia actualizada.');
    } catch (saveError) {
      setDocumentoError(saveError.message || 'No se pudo guardar la constancia recortada');
      throw saveError;
    } finally {
      setSavingDocumento(false);
    }
  };

  const fetchHistorialEstados = async () => {
    setHistorialLoading(true);
    setHistorialError(null);
    try {
      const token = localStorage.getItem('token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(
        `${process.env.REACT_APP_API_URL}/api/alumnos/${id}/historial-estados`,
        { headers }
      );
      if (!res.ok) throw new Error('No se pudo cargar el historial de estados');
      const data = await res.json();
      setHistorialEstados(Array.isArray(data) ? data : []);
    } catch (err) {
      setHistorialError(err.message);
    } finally {
      setHistorialLoading(false);
    }
  };

  const handleOpenHistorialEstados = async () => {
    setOpenHistorialEstados(true);
    await fetchHistorialEstados();
  };

  const handleDescargarFichaTecnica = async () => {
    if (!id || descargandoFicha) return;

    setDescargandoFicha(true);
    try {
      const res = await fetch(`${process.env.REACT_APP_API_URL}/api/alumnos/${id}/ficha-tecnica`, {
        headers: getAuthHeaders()
      });

      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload?.error || 'No se pudo descargar la ficha tecnica');
      }

      const blob = await res.blob();
      const tempUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = tempUrl;
      anchor.download = `ficha_tecnica_${String(alumno?.nombres || '').trim()}_${String(alumno?.apellidos || '').trim()}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(tempUrl);
    } catch (err) {
      setError(err.message || 'No se pudo descargar la ficha tecnica');
    } finally {
      setDescargandoFicha(false);
    }
  };

  useEffect(() => {
    const fetchAlumno = async () => {
      setLoading(true);
      setRequisitosError('');
      try {
        const res = await fetch(
          `${process.env.REACT_APP_API_URL}/api/alumnos/${id}`,
          { headers: getAuthHeaders() }
        );
        if (!res.ok) throw new Error("Error al obtener alumno");
        const data = await res.json();
        setAlumno(data);
        setRequisitosChecklist(Array.isArray(data?.requisitos_checklist) ? data.requisitos_checklist : []);
        setError(null);
        console.log("Alumno obtenido:", data);
        // Si el representante es solo un id, consultarlo
        if (data.representante && typeof data.representante === "string") {
          console.log("Buscando representante con ID:", data.representante);
          const repRes = await fetch(
            `${process.env.REACT_APP_API_URL}/api/representantes/${data.representante}`,
            { headers: getAuthHeaders() }
          );
          if (repRes.ok) {
            const repData = await repRes.json();
            setRepresentante(repData);
          }
        } else if (
          data.representante &&
          typeof data.representante === "object"
        ) {
          setRepresentante(data.representante);
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    fetchAlumno();
  }, [id]);

  const handleToggleRequisito = async (requisito, checked) => {
    if (!id || !requisito) return;

    const prev = requisitosChecklist;
    setRequisitosError('');
    setRequisitosSaving(requisito);
    setRequisitosChecklist((current) => current.map((item) => (
      item.requisito === requisito ? { ...item, cumplido: checked } : item
    )));

    try {
      const res = await fetch(`${process.env.REACT_APP_API_URL}/api/alumnos/${id}/requisitos-recaudos`, {
        method: 'PATCH',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ requisito, cumplido: checked })
      });

      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload?.error || 'No se pudo actualizar el requisito');
      }
    } catch (err) {
      setRequisitosChecklist(prev);
      setRequisitosError(err.message || 'No se pudo actualizar el requisito');
    } finally {
      setRequisitosSaving('');
    }
  };

  if (loading) return <Typography>Cargando...</Typography>;
  if (error) return <Typography color="error">{error}</Typography>;
  if (!alumno) return null;

  // Solo calcular IMC si alumno está definido
  const { imc, clasificacion } = calcularIMC(alumno.peso, alumno.talla);
  const imcNumero = Number(imc) || 0;
  const imcPercent = imcNumero ? Math.min(100, (imcNumero / 40) * 100) : 0;
  const sedeNombre = alumno.sede && typeof alumno.sede === "object" ? alumno.sede.nombre : alumno.sede;
  const estaRetirado = alumno.dado_de_baja || alumno.activo === false;
  const observacionesTexto = alumno.observaciones?.trim() || 'Sin observaciones registradas';
  const etiquetas = Array.isArray(alumno.etiquetas) ? alumno.etiquetas : [];
  const diaLimitePersonalizado = obtenerDiaLimitePersonalizado(alumno);
  const requisitosTotal = requisitosChecklist.length;
  const requisitosCumplidos = requisitosChecklist.filter((item) => Boolean(item?.cumplido)).length;
  const getSiNoChipSx = (enabled) => ({
    width: 46,
    fontWeight: 700,
    bgcolor: enabled ? '#dcfce7' : '#fee2e2',
    color: enabled ? '#166534' : '#b91c1c',
    '& .MuiChip-label': {
      px: 0,
      textAlign: 'center'
    }
  });
  const infoItems = [
    { icon: <CalendarMonthIcon sx={{ fontSize: 16 }} />, label: "Fecha de nacimiento", value: formatFecha(alumno.fecha_nacimiento) },
    { icon: <CalendarMonthIcon sx={{ fontSize: 16 }} />, label: "Fecha de inscripcion", value: formatFecha(alumno.fecha_inscripcion) },
    { icon: <EmojiPeopleIcon sx={{ fontSize: 16 }} />, label: "Edad", value: `${calcularEdad(alumno.fecha_nacimiento)} Años` },
    { icon: <PersonIcon sx={{ fontSize: 16 }} />, label: "Sexo", value: alumno.sexo || "-" },
    { icon: <BadgeIcon sx={{ fontSize: 16 }} />, label: "Cedula", value: alumno.cedula || "-" },
    { icon: <SchoolIcon sx={{ fontSize: 16 }} />, label: "Colegio / Institución", value: alumno.colegio_institucion || "-" },
    { icon: <SportsVolleyballIcon sx={{ fontSize: 16 }} />, label: "Nro de franela", value: alumno.numero_franela || "-" },
    { icon: <ShowChartIcon sx={{ fontSize: 16 }} />, label: "Tipo de mensualidad", value: formatTipoMensualidad(alumno.tipo_mensualidad) },
    ...(String(alumno.tipo_mensualidad || '').toLowerCase() === 'monto_personalizado'
      ? [{
          icon: <ShowChartIcon sx={{ fontSize: 16 }} />,
          label: "Monto mensual personalizado",
          value: formatMontoMensualidadPersonalizada(alumno.monto_personalizado_valor)
        }]
      : [])
  ];
  const contactItems = [
    { icon: <HomeIcon sx={{ fontSize: 16 }} />, label: "Domicilio", value: alumno.domicilio || "-" },
    { icon: <PhoneAndroidIcon sx={{ fontSize: 16 }} />, label: "Telefono", value: alumno.telefono || "-" }
  ];

  return (
    <>
      <Box sx={{ minHeight: '100vh', bgcolor: '#fdfdfd', p: { xs: 1, sm: 2, md: 3 }, width: '100%', boxSizing: 'border-box', overflowX: 'hidden', display: 'flex', justifyContent: 'center' }}>
      <Box
        sx={{
          maxWidth: { xs: 420, sm: 720, md: 1000, lg: 1200, xl: 1500 },
          mx: 'auto',
          px: { xs: 0, sm: 2.5, md: 3 },
          width: '100%',
          boxSizing: 'border-box'
        }}
      >
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '340px 1fr' }, gap: { xs: 1.25, sm: 2, md: 3 }, width: '100%', minWidth: 0, justifyItems: { xs: 'center', md: 'stretch' }, alignItems: { md: 'stretch' } }}>
          <Box sx={{ position: { md: 'sticky' }, top: 24, alignSelf: { xs: 'start', md: 'stretch' }, display: 'flex', flexDirection: 'column', gap: 2, width: '100%', maxWidth: { xs: 420, md: 'none' }, mx: { xs: 'auto', md: 0 }, height: { md: '100%' } }}>
            <Paper sx={{ p: 2.5, borderRadius: 3, boxShadow: '0 6px 18px rgba(15, 23, 42, 0.06)', height: { md: '100%' }, display: 'flex', flexDirection: 'column' }}>
              <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 1.5 }}>
                <Avatar
                  src={mediaUrl(alumno.foto) || ""}
                  alt="Foto"
                  onClick={() => alumno.foto && setOpenFotoAlumno(true)}
                  sx={{
                    width: 140,
                    height: 140,
                    boxShadow: '0 8px 20px rgba(15, 23, 42, 0.15)',
                    cursor: alumno.foto ? 'zoom-in' : 'default',
                    transition: 'transform 0.2s ease',
                    '&:hover': alumno.foto ? { transform: 'scale(1.03)' } : undefined
                  }}
                />
                <Typography variant="h6" sx={{ fontWeight: 700, color: '#0f172a', wordBreak: 'break-word' }}>
                  {alumno.nombres} {alumno.apellidos}
                </Typography>
                <Typography variant="caption" sx={{ color: '#f97316', fontWeight: 700, letterSpacing: '0.08em', wordBreak: 'break-word' }}>
                  {alumno.categoria} / {sedeNombre || '-'}
                </Typography>
                <Chip
                  label={estaRetirado ? 'Retirado' : (alumno.estado || 'Activo')}
                  size="small"
                  sx={{
                    bgcolor: estaRetirado ? '#fee2e2' : '#eef2ff',
                    color: estaRetirado ? '#b91c1c' : '#2563eb',
                    fontWeight: 700
                  }}
                />
                <Button
                  size="small"
                  variant="contained"
                  onClick={handleDescargarFichaTecnica}
                  startIcon={!descargandoFicha ? <DownloadIcon /> : null}
                  disabled={descargandoFicha}
                  sx={{
                    mt: -0.25,
                    minHeight: 30,
                    px: 1.4,
                    borderRadius: 999,
                    backgroundColor: '#0f172a',
                    fontSize: 11,
                    fontWeight: 700,
                    color: '#ffffff',
                    textTransform: 'none',
                    letterSpacing: '0.02em',
                    '&:hover': {
                      backgroundColor: '#111827'
                    }
                  }}
                >
                  {descargandoFicha ? 'Generando ficha...' : 'Descargar ficha tecnica'}
                </Button>
                <Button
                  size="small"
                  variant="text"
                  onClick={handleOpenHistorialEstados}
                  sx={{
                    mt: -0.25,
                    minHeight: 26,
                    px: 1.2,
                    borderRadius: 999,
                    border: '1px solid #e2e8f0',
                    backgroundColor: '#f8fafc',
                    fontSize: 11,
                    fontWeight: 700,
                    color: '#475569',
                    textTransform: 'none',
                    letterSpacing: '0.02em',
                    '&:hover': {
                      backgroundColor: '#eef2ff',
                      borderColor: '#cbd5e1',
                      color: '#1e293b'
                    }
                  }}
                >
                  Ver historial de bajas
                </Button>
                {estaRetirado && (
                  <Box
                    sx={{
                      width: '100%',
                      bgcolor: '#fff7ed',
                      border: '1px solid #fed7aa',
                      borderRadius: 2,
                      p: 1.5,
                      textAlign: 'left'
                    }}
                  >
                    <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#c2410c', letterSpacing: '0.06em', mb: 0.75 }}>
                      INFORMACION DE RETIRO
                    </Typography>
                    <Typography sx={{ fontSize: 12, color: '#7c2d12', mb: 0.5 }}>
                      Fecha de baja: {formatFecha(alumno.fecha_baja)}
                    </Typography>
                    <Typography sx={{ fontSize: 12, color: '#7c2d12' }}>
                      Motivo: {alumno.motivo_baja?.trim() || 'No especificado'}
                    </Typography>
                  </Box>
                )}
              </Box>
              <Box sx={{ mt: 2, display: 'grid', gap: 1 }}>
                {infoItems.map((item) => (
                  <Box key={item.label} sx={{ display: 'flex', alignItems: 'center', gap: 1, bgcolor: '#f8fafc', borderRadius: 2, px: 1.5, py: 1 }}>
                    <Box sx={{ width: 28, height: 28, borderRadius: 1.5, bgcolor: '#e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#475569' }}>
                      {item.icon}
                    </Box>
                    <Box sx={{ flex: 1 }}>
                      <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, letterSpacing: '0.04em' }}>{item.label}</Typography>
                      <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>{item.value}</Typography>
                    </Box>
                  </Box>
                ))}
              </Box>
              <Button
                variant="contained"
                size="small"
                sx={{ mt: 2, bgcolor: '#0f172a', '&:hover': { bgcolor: '#0b1220' }, fontWeight: 700 }}
                onClick={() => setOpenFotoCedula(true)}
                disabled={!alumno.foto_cedula}
              >
                Ver foto de cedula
              </Button>
              <AlumnoDocumentos values={alumno} onView={abrirDocumento} />
              <Box sx={{ mt: 2, display: 'grid', gap: 1 }}>
                {contactItems.map((item) => (
                  <Box key={item.label} sx={{ display: 'flex', alignItems: 'center', gap: 1, bgcolor: '#f8fafc', borderRadius: 2, px: 1.5, py: 1 }}>
                    <Box sx={{ width: 28, height: 28, borderRadius: 1.5, bgcolor: '#e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#475569' }}>
                      {item.icon}
                    </Box>
                    <Box sx={{ flex: 1 }}>
                      <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, letterSpacing: '0.04em' }}>{item.label}</Typography>
                      <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>{item.value}</Typography>
                    </Box>
                  </Box>
                ))}
              </Box>
              <Box sx={{ mt: 2, display: 'grid', gap: 1, minWidth: 0 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#64748b' }}>
                  <Typography sx={{ fontSize: 12, color: '#64748b' }}>Pago en cuotas</Typography>
                  <Chip label={alumno.habilitar_pago_cuotas ? 'SI' : 'NO'} size="small" sx={getSiNoChipSx(Boolean(alumno.habilitar_pago_cuotas))} />
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#64748b', gap: 1, flexWrap: 'wrap' }}>
                  <Typography sx={{ fontSize: 12, color: '#64748b' }}>Aplica recargo mensual</Typography>
                  <Chip
                    label={alumno.aplicar_recargo_mensualidad !== false ? 'SI' : 'NO'}
                    size="small"
                    sx={getSiNoChipSx(alumno.aplicar_recargo_mensualidad !== false)}
                  />
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#64748b', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                  <Typography sx={{ fontSize: 12, color: '#64748b' }}>Fecha de recargo</Typography>
                  {alumno.aplicar_recargo_mensualidad === false ? (
                    <Chip label="No aplica" size="small" sx={{ bgcolor: '#e2e8f0', color: '#475569', fontWeight: 700 }} />
                  ) : diaLimitePersonalizado ? (
                    <Chip label={`Personalizada: dia ${diaLimitePersonalizado}`} size="small" sx={{ bgcolor: '#ffedd5', color: '#9a3412', fontWeight: 700 }} />
                  ) : (
                    <Chip label="Global" size="small" sx={{ bgcolor: '#e2e8f0', color: '#475569', fontWeight: 700 }} />
                  )}
                </Box>
              </Box>
              <Box sx={{ mt: 2, p: 1.5, borderRadius: 2, bgcolor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, letterSpacing: '0.04em', mb: 0.75 }}>
                  OBSERVACIONES
                </Typography>
                <Typography sx={{ fontSize: 12, color: '#334155' }}>{observacionesTexto}</Typography>
                <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, letterSpacing: '0.04em', mt: 1.25, mb: 0.75 }}>
                  ETIQUETAS
                </Typography>
                {etiquetas.length > 0 ? (
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                    {etiquetas.map((etiqueta, index) => (
                      <Chip key={`${etiqueta}-${index}`} label={etiqueta} size="small" sx={{ bgcolor: '#e2e8f0', color: '#475569', fontWeight: 600 }} />
                    ))}
                  </Box>
                ) : (
                  <Typography sx={{ fontSize: 12, color: '#64748b' }}>Sin etiquetas registradas</Typography>
                )}
              </Box>
            </Paper>
            <Paper sx={{ p: 2.5, borderRadius: 3, bgcolor: '#0f172a', color: '#e2e8f0' }}>
              <Typography sx={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', color: '#94a3b8', mb: 1 }}>
                INFORMACION DE CONTACTO
              </Typography>
              {contactItems.map((item) => (
                <Box key={item.label} sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                  {item.icon}
                  <Typography sx={{ fontSize: 13, color: '#e2e8f0', wordBreak: 'break-word' }}>{item.value}</Typography>
                </Box>
              ))}
            </Paper>
          </Box>

          <Box sx={{ display: 'grid', gap: 2, width: '100%', maxWidth: { xs: 420, md: 'none' }, mx: { xs: 'auto', md: 0 } }}>
            {puedeVerAsistencias && <AlumnoAsistencias alumnoId={id} />}
            <Paper sx={{ p: 2.5, borderRadius: 3, boxShadow: '0 6px 18px rgba(15, 23, 42, 0.06)' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                <Box sx={{ width: 26, height: 26, borderRadius: 1.5, bgcolor: '#fff3e6', color: '#f97316', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <ShowChartIcon sx={{ fontSize: 16 }} />
                </Box>
                <Typography sx={{ fontWeight: 700, color: '#0f172a' }}>Datos Tecnicos</Typography>
              </Box>
              <Grid container spacing={2}>
                {[
                  { label: 'Talla', value: `${alumno.talla || '-'} M`, icon: <HeightIcon sx={{ fontSize: 16 }} />, color: '#f97316' },
                  { label: 'Peso', value: `${alumno.peso || '-'} KG`, icon: <FitnessCenterIcon sx={{ fontSize: 16 }} />, color: '#22c55e' },
                  { label: 'Alcance', value: `${alumno.alcance || '-'} M`, icon: <EmojiPeopleIcon sx={{ fontSize: 16 }} />, color: '#facc15' },
                  { label: 'Envergadura', value: `${alumno.envergadura || '-'} M`, icon: <AccessibilityIcon sx={{ fontSize: 16 }} />, color: '#a855f7' }
                ].map((item) => (
                  <Grid item size={{ xs: 6, md: 3 }} key={item.label}>
                    <Paper sx={{ p: 2, borderRadius: 2.5, bgcolor: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                      <Box sx={{ width: 28, height: 28, borderRadius: 1.5, bgcolor: '#fff', color: item.color, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 6px rgba(15, 23, 42, 0.08)' }}>
                        {item.icon}
                      </Box>
                      <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, letterSpacing: '0.04em' }}>{item.label}</Typography>
                      <Typography sx={{ fontWeight: 700, color: '#0f172a' }}>{item.value}</Typography>
                    </Paper>
                  </Grid>
                ))}
              </Grid>
              <Paper sx={{ mt: 2, p: 2, borderRadius: 2.5, bgcolor: '#f8fafc', display: 'flex', alignItems: { xs: 'flex-start', sm: 'center' }, justifyContent: 'space-between', flexDirection: { xs: 'column', sm: 'row' }, gap: 1.25 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                  <Box sx={{ width: 28, height: 28, borderRadius: 1.5, bgcolor: '#e0ecff', color: '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <TimelineIcon sx={{ fontSize: 16 }} />
                  </Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, letterSpacing: '0.04em' }}>PROYECCION</Typography>
                    <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#0f172a', wordBreak: 'break-word' }}>{alumno.proyeccion || '-'}</Typography>
                  </Box>
                </Box>
                <Button size="small" variant="text" sx={{ color: '#f97316', fontWeight: 700, alignSelf: { xs: 'flex-start', sm: 'center' }, px: 0 }}>
                  Ver grafico
                </Button>
              </Paper>
            </Paper>

            <Paper sx={{ p: 2.5, borderRadius: 3, boxShadow: '0 6px 18px rgba(15, 23, 42, 0.06)' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                <Box sx={{ width: 26, height: 26, borderRadius: 1.5, bgcolor: '#fff3e6', color: '#f97316', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <LocalHospitalIcon sx={{ fontSize: 16 }} />
                </Box>
                <Typography sx={{ fontWeight: 700, color: '#0f172a' }}>Datos Medicos</Typography>
              </Box>
              <Grid container spacing={2} alignItems="stretch">
                <Grid size={{ xs: 12, md: 3 }} sx={{ display: 'flex' }}>
                  <Paper sx={{ p: 2, borderRadius: 2.5, bgcolor: '#f8fafc', minHeight: 154, width: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, letterSpacing: '0.04em' }}>IMC</Typography>
                      {clasificacion && (
                        <Chip label={clasificacion} size="small" sx={{ bgcolor: '#dcfce7', color: '#166534', fontWeight: 700 }} />
                      )}
                    </Box>
                    <Typography sx={{ fontSize: 20, fontWeight: 800, color: '#0f172a', mt: 0.5 }}>{imc || '0.00'}</Typography>
                    <Box sx={{ mt: 1, height: 6, borderRadius: 999, bgcolor: '#e2e8f0', overflow: 'hidden' }}>
                      <Box sx={{ height: '100%', width: `${imcPercent}%`, bgcolor: '#22c55e' }} />
                    </Box>
                  </Paper>
                </Grid>
                <Grid size={{ xs: 12, md: 3 }} sx={{ display: 'flex' }}>
                  <Paper sx={{ p: 2, borderRadius: 2.5, bgcolor: '#f8fafc', minHeight: 154, width: '100%', display: 'flex', alignItems: 'center', gap: 1.5 }}>
                    <Box sx={{ width: 34, height: 34, borderRadius: 1.5, bgcolor: '#ffe4e6', color: '#f43f5e', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <BloodtypeIcon sx={{ fontSize: 18 }} />
                    </Box>
                    <Box>
                      <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, letterSpacing: '0.04em' }}>TIPO DE SANGRE</Typography>
                      <Typography sx={{ fontWeight: 700, color: '#0f172a' }}>{alumno.tipo_sangre || '-'}</Typography>
                    </Box>
                  </Paper>
                </Grid>
                <Grid size={{ xs: 12, md: 3 }} sx={{ display: 'flex' }}>
                  <Paper sx={{ p: 2, borderRadius: 2.5, bgcolor: '#f8fafc', minHeight: 154, width: '100%', display: 'flex', alignItems: 'center', gap: 1.5 }}>
                    <Box sx={{ width: 34, height: 34, borderRadius: 1.5, bgcolor: '#e0f2fe', color: '#0ea5e9', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <HealingIcon sx={{ fontSize: 18 }} />
                    </Box>
                    <Box>
                      <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, letterSpacing: '0.04em' }}>ALERGIAS</Typography>
                      <Typography sx={{ fontWeight: 700, color: '#0f172a' }}>{alumno.alergias || 'Ninguna registrada'}</Typography>
                    </Box>
                  </Paper>
                </Grid>
                <Grid size={{ xs: 12, md: 3 }} sx={{ display: 'flex' }}>
                  <Paper sx={{ p: 2, borderRadius: 2.5, bgcolor: '#f8fafc', minHeight: 154, width: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                    <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, letterSpacing: '0.04em', mb: 0.5 }}>ANTECEDENTES PATOLOGICOS</Typography>
                    <Typography sx={{ fontWeight: 700, color: '#0f172a' }}>{alumno.antecedentes_patologicos || 'Ninguno'}</Typography>
                  </Paper>
                </Grid>
              </Grid>
            </Paper>

            <Paper sx={{ p: 2.5, borderRadius: 3, boxShadow: '0 6px 18px rgba(15, 23, 42, 0.06)' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1.5 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Typography sx={{ fontWeight: 700, color: '#0f172a' }}>Checklist de requisitos</Typography>
                  <Chip
                    size="small"
                    label={`${requisitosCumplidos}/${requisitosTotal}`}
                    sx={{ bgcolor: '#ffedd5', color: '#9a3412', fontWeight: 800 }}
                  />
                </Box>
                <IconButton
                  size="small"
                  onClick={() => setRequisitosOpen((prev) => !prev)}
                  sx={{
                    transform: requisitosOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                    transition: 'transform 0.2s',
                    ml: 1
                  }}
                  aria-label={requisitosOpen ? 'Ocultar checklist' : 'Mostrar checklist'}
                >
                  <ExpandMoreIcon />
                </IconButton>
              </Box>

              <Collapse in={requisitosOpen} timeout="auto" unmountOnExit>
                {requisitosError ? (
                  <Typography sx={{ fontSize: 12, color: '#b91c1c', mb: 1 }}>
                    {requisitosError}
                  </Typography>
                ) : null}

                {requisitosTotal === 0 ? (
                  <Typography sx={{ fontSize: 13, color: '#64748b' }}>
                    No hay requisitos configurados para esta academia.
                  </Typography>
                ) : (
                  <Box sx={{ display: 'grid', gap: 0.6 }}>
                    {requisitosChecklist.map((item) => {
                      const requisito = String(item?.requisito || '').trim();
                      const checked = Boolean(item?.cumplido);
                      const loadingItem = requisitosSaving === requisito;

                      return (
                        <Box
                          key={requisito}
                          sx={{
                            border: '1px solid #e2e8f0',
                            borderRadius: 2,
                            px: 1.1,
                            py: 0.35,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 1,
                            bgcolor: checked ? '#f0fdf4' : '#ffffff'
                          }}
                        >
                          <FormControlLabel
                            control={(
                              <Checkbox
                                checked={checked}
                                onChange={(event) => handleToggleRequisito(requisito, event.target.checked)}
                                disabled={loadingItem}
                                sx={{ color: '#cbd5e1', '&.Mui-checked': { color: '#16a34a' } }}
                              />
                            )}
                            label={
                              <Typography sx={{ fontSize: 13, color: '#334155', fontWeight: 600 }}>
                                {requisito}
                              </Typography>
                            }
                            sx={{ m: 0, flex: 1 }}
                          />

                          {loadingItem ? <CircularProgress size={14} /> : null}
                        </Box>
                      );
                    })}
                  </Box>
                )}

              </Collapse>
            </Paper>

            {alumno.sinRepresentante !== true && (
              <Paper sx={{ p: 2.5, borderRadius: 3, boxShadow: '0 6px 18px rgba(15, 23, 42, 0.06)' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                  <Box sx={{ width: 26, height: 26, borderRadius: 1.5, bgcolor: '#fff3e6', color: '#f97316', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <PersonIcon sx={{ fontSize: 16 }} />
                  </Box>
                  <Typography sx={{ fontWeight: 700, color: '#0f172a' }}>Datos del Representante</Typography>
                </Box>
                <Paper sx={{ p: 2, borderRadius: 2.5, bgcolor: '#f8fafc', display: 'flex', alignItems: { xs: 'stretch', md: 'flex-start' }, gap: 2, flexDirection: { xs: 'column', md: 'row' }, minWidth: 0 }}>
                  <Avatar sx={{ width: 64, height: 64, bgcolor: '#e2e8f0', color: '#475569', alignSelf: { xs: 'flex-start', md: 'auto' } }}>
                    {representante?.nombres ? representante.nombres[0] : 'R'}
                  </Avatar>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 700, color: '#0f172a', wordBreak: 'break-word' }}>
                      {representante?.nombres} {representante?.apellidos}
                    </Typography>
                    <Typography sx={{ fontSize: 12, color: '#f97316', fontWeight: 700, letterSpacing: '0.04em', wordBreak: 'break-word' }}>
                      {alumno?.parentesco || '-'}
                    </Typography>
                  </Box>
                  <Box
                    sx={{
                      ml: { xs: 0, md: 'auto' },
                      width: '100%',
                      display: 'grid',
                      gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
                      gap: 1.25,
                      alignSelf: 'stretch',
                      minWidth: 0
                    }}
                  >
                    <Box>
                      <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, letterSpacing: '0.04em' }}>DOCUMENTO DE IDENTIDAD</Typography>
                      <Typography sx={{ fontWeight: 700, color: '#0f172a' }}>{representante?.cedula || '-'}</Typography>
                    </Box>
                    <Box>
                      <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, letterSpacing: '0.04em' }}>FECHA DE NACIMIENTO</Typography>
                      <Typography sx={{ fontWeight: 700, color: '#0f172a' }}>{formatFecha(representante?.fecha_nacimiento)}</Typography>
                    </Box>
                    <Box>
                      <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, letterSpacing: '0.04em' }}>TELEFONO DE CONTACTO</Typography>
                      <Typography sx={{ fontWeight: 700, color: '#0f172a' }}>{representante?.telefono || '-'}</Typography>
                    </Box>
                    <Box>
                      <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, letterSpacing: '0.04em' }}>CORREO</Typography>
                      <Typography sx={{ fontWeight: 700, color: '#0f172a', wordBreak: 'break-word' }}>{representante?.correo || '-'}</Typography>
                    </Box>
                    <Box sx={{ gridColumn: { xs: 'auto', sm: '1 / -1' } }}>
                      <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, letterSpacing: '0.04em' }}>DIRECCION</Typography>
                      <Typography sx={{ fontWeight: 700, color: '#0f172a', wordBreak: 'break-word' }}>{representante?.direccion || representante?.domicilio || '-'}</Typography>
                    </Box>
                  </Box>
                </Paper>
              </Paper>
            )}
          </Box>
        </Box>
      </Box>
      </Box>
      <Dialog
        open={openFotoAlumno}
        onClose={() => setOpenFotoAlumno(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', py: 1.25, px: 2 }}>
          Foto del alumno
          <IconButton aria-label="cerrar" onClick={() => setOpenFotoAlumno(false)} size="small">
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers sx={{ p: 1.5, overflow: 'hidden' }}>
          {alumno.foto ? (
            <>
            <Box sx={{ position: 'relative', display: 'flex', justifyContent: 'center', alignItems: 'center', height: 'clamp(260px, 55vh, 440px)', backgroundColor: '#f8fafc', borderRadius: 1.5, p: 0.75 }}>
              <img
                src={mediaUrl(alumno.foto)}
                alt={`Foto de ${alumno.nombres} ${alumno.apellidos}`}
                style={{ maxWidth: '100%', maxHeight: '100%', width: 'auto', height: 'auto', objectFit: 'contain', borderRadius: 6 }}
              />
              <IconButton
                aria-label="Descargar foto del alumno"
                title="Descargar foto"
                onClick={handleDescargarFotoAlumno}
                disabled={descargandoFotoAlumno}
                sx={{
                  position: 'absolute',
                  top: 10,
                  right: 10,
                  width: 36,
                  height: 36,
                  bgcolor: 'rgba(255, 255, 255, 0.94)',
                  color: '#334155',
                  border: '1px solid rgba(203, 213, 225, 0.9)',
                  boxShadow: '0 4px 12px rgba(15, 23, 42, 0.18)',
                  '&:hover': { bgcolor: '#fff7ed', color: '#ea580c', borderColor: '#fdba74' },
                  '&.Mui-disabled': { bgcolor: 'rgba(255, 255, 255, 0.8)', color: '#94a3b8' }
                }}
              >
                {descargandoFotoAlumno ? <CircularProgress size={16} sx={{ color: '#f97316' }} /> : <DownloadIcon sx={{ fontSize: 18 }} />}
              </IconButton>
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 0.75, mt: 1, p: 0.75, bgcolor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 1.5 }}>
              <Button
                startIcon={<CropIcon />}
                variant="contained"
                onClick={handleCropCurrentAlumno}
                disabled={savingFotoAlumno}
                sx={{
                  minHeight: 36,
                  borderRadius: 1.5,
                  bgcolor: '#f97316',
                  color: '#fff',
                  fontWeight: 800,
                  textTransform: 'none',
                  boxShadow: '0 4px 10px rgba(249, 115, 22, 0.2)',
                  '&:hover': { bgcolor: '#ea580c', boxShadow: '0 5px 12px rgba(234, 88, 12, 0.26)' },
                  '&.Mui-disabled': { bgcolor: '#e2e8f0', color: '#94a3b8', boxShadow: 'none' }
                }}
              >
                Recortar actual
              </Button>
              <Button
                component="label"
                startIcon={<PhotoCameraIcon />}
                variant="outlined"
                disabled={savingFotoAlumno}
                sx={{
                  minHeight: 36,
                  borderRadius: 1.5,
                  borderColor: '#cbd5e1',
                  bgcolor: '#fff',
                  color: '#334155',
                  fontWeight: 800,
                  textTransform: 'none',
                  '&:hover': { borderColor: '#94a3b8', bgcolor: '#f1f5f9' },
                  '&.Mui-disabled': { borderColor: '#e2e8f0', color: '#94a3b8' }
                }}
              >
                Cambiar foto
                <input hidden type="file" accept="image/*,.heic,.heif" onChange={handleFotoAlumnoSelection} />
              </Button>
            </Box>
            {fotoAlumnoSuccess && (
              <Box sx={{ mt: 1.25, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.6, color: '#15803d' }}>
                <CheckCircleOutlineIcon sx={{ fontSize: 16 }} />
                <Typography sx={{ fontSize: 12, fontWeight: 700 }}>{fotoAlumnoSuccess}</Typography>
              </Box>
            )}
            {fotoAlumnoError && <Typography color="error" sx={{ mt: 1.5, textAlign: 'center', fontSize: 12 }}>{fotoAlumnoError}</Typography>}
            </>
          ) : (
            <Typography variant="body2">Foto del alumno no disponible.</Typography>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={openFotoCedula}
        onClose={() => setOpenFotoCedula(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          Foto de la cédula
          <IconButton aria-label="cerrar" onClick={() => setOpenFotoCedula(false)} size="small">
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          {alumno.foto_cedula ? (
            <>
              <Box sx={{ position: 'relative', display: 'flex', justifyContent: 'center' }}>
                <img
                  src={mediaUrl(alumno.foto_cedula)}
                  alt="Foto de cédula"
                  style={{ maxWidth: '100%', maxHeight: '62vh', borderRadius: 8 }}
                />
                <IconButton
                  aria-label="Descargar foto de cédula"
                  title="Descargar foto"
                  onClick={handleDescargarFotoCedula}
                  disabled={descargandoFotoCedula}
                  sx={{
                    position: 'absolute',
                    top: 10,
                    right: 10,
                    width: 38,
                    height: 38,
                    bgcolor: 'rgba(255, 255, 255, 0.94)',
                    color: '#334155',
                    border: '1px solid rgba(203, 213, 225, 0.9)',
                    boxShadow: '0 4px 12px rgba(15, 23, 42, 0.18)',
                    '&:hover': { bgcolor: '#fff7ed', color: '#ea580c', borderColor: '#fdba74' },
                    '&.Mui-disabled': { bgcolor: 'rgba(255, 255, 255, 0.8)', color: '#94a3b8' }
                  }}
                >
                  {descargandoFotoCedula ? <CircularProgress size={17} sx={{ color: '#f97316' }} /> : <DownloadIcon sx={{ fontSize: 19 }} />}
                </IconButton>
              </Box>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1, mt: 2, p: 1.25, bgcolor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 2 }}>
                <Button
                  startIcon={<CropIcon />}
                  variant="contained"
                  onClick={handleCropCurrentCedula}
                  disabled={savingFotoCedula}
                  sx={{
                    minHeight: 40,
                    borderRadius: 1.5,
                    bgcolor: '#f97316',
                    color: '#fff',
                    fontWeight: 800,
                    textTransform: 'none',
                    boxShadow: '0 4px 10px rgba(249, 115, 22, 0.2)',
                    '&:hover': { bgcolor: '#ea580c', boxShadow: '0 5px 12px rgba(234, 88, 12, 0.26)' },
                    '&.Mui-disabled': { bgcolor: '#e2e8f0', color: '#94a3b8', boxShadow: 'none' }
                  }}
                >
                  Recortar actual
                </Button>
                <Button
                  component="label"
                  startIcon={<PhotoCameraIcon />}
                  variant="outlined"
                  disabled={savingFotoCedula}
                  sx={{
                    minHeight: 40,
                    borderRadius: 1.5,
                    borderColor: '#cbd5e1',
                    bgcolor: '#fff',
                    color: '#334155',
                    fontWeight: 800,
                    textTransform: 'none',
                    '&:hover': { borderColor: '#94a3b8', bgcolor: '#f1f5f9' },
                    '&.Mui-disabled': { borderColor: '#e2e8f0', color: '#94a3b8' }
                  }}
                >
                  Cambiar foto
                  <input hidden type="file" accept="image/*,.heic,.heif" onChange={handleFotoCedulaSelection} />
                </Button>
              </Box>
              {fotoCedulaSuccess && (
                <Box sx={{ mt: 1.25, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.6, color: '#15803d' }}>
                  <CheckCircleOutlineIcon sx={{ fontSize: 16 }} />
                  <Typography sx={{ fontSize: 12, fontWeight: 700 }}>{fotoCedulaSuccess}</Typography>
                </Box>
              )}
              {fotoCedulaError && <Typography color="error" sx={{ mt: 1.5, textAlign: 'center', fontSize: 12 }}>{fotoCedulaError}</Typography>}
            </>
          ) : (
            <Typography variant="body2">Foto de cédula no disponible.</Typography>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(documentoAbierto)}
        onClose={() => { if (!preparingDocumento && !savingDocumento) setDocumentoAbierto(null); }}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          {documentoAbierto?.label}
          <IconButton aria-label="cerrar constancia" onClick={() => setDocumentoAbierto(null)} disabled={preparingDocumento || savingDocumento} size="small">
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          {documentoAbierto && (
            <>
              <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                <Box component="img" src={mediaUrl(alumno[documentoAbierto.campo])} alt={documentoAbierto.label} sx={{ maxWidth: '100%', maxHeight: '62vh', borderRadius: 1, objectFit: 'contain' }} />
              </Box>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1, mt: 2, p: 1.25, bgcolor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 2 }}>
                <Button
                  startIcon={preparingDocumento ? <CircularProgress size={18} color="inherit" /> : <CropIcon />}
                  variant="contained"
                  onClick={handleCropCurrentDocumento}
                  disabled={preparingDocumento || savingDocumento}
                  sx={{ minHeight: 40, borderRadius: 1.5, bgcolor: '#f97316', color: '#fff', fontWeight: 800, textTransform: 'none', boxShadow: '0 4px 10px rgba(249, 115, 22, 0.2)', '&:hover': { bgcolor: '#ea580c' } }}
                >
                  Recortar actual
                </Button>
                <Button
                  component="label"
                  startIcon={<PhotoCameraIcon />}
                  variant="outlined"
                  disabled={preparingDocumento || savingDocumento}
                  sx={{ minHeight: 40, borderRadius: 1.5, borderColor: '#cbd5e1', bgcolor: '#fff', color: '#334155', fontWeight: 800, textTransform: 'none', '&:hover': { borderColor: '#94a3b8', bgcolor: '#f1f5f9' } }}
                >
                  Cambiar foto
                  <input hidden type="file" accept="image/*,.heic,.heif" aria-label="Cambiar foto de constancia" onChange={handleDocumentoSelection} disabled={preparingDocumento || savingDocumento} />
                </Button>
              </Box>
              {documentoSuccess && (
                <Box sx={{ mt: 1.25, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.6, color: '#15803d' }}>
                  <CheckCircleOutlineIcon sx={{ fontSize: 16 }} />
                  <Typography sx={{ fontSize: 12, fontWeight: 700 }}>{documentoSuccess}</Typography>
                </Box>
              )}
              {documentoError && <Typography color="error" sx={{ mt: 1.5, textAlign: 'center', fontSize: 12 }}>{documentoError}</Typography>}
            </>
          )}
        </DialogContent>
      </Dialog>
      {documentoCrop && (
        <ImageCropDialog
          open
          imageSrc={documentoCrop.source}
          fileName={documentoCrop.fileName}
          aspect={documentoCrop.aspect}
          title={`Recortar ${documentoCrop.label}`}
          imageAlt="Constancia para recortar"
          filePrefix={documentoCrop.campo}
          onCancel={() => setDocumentoCrop(null)}
          onConfirm={handleSaveCroppedDocumento}
        />
      )}
      <ImageCropDialog
        open={Boolean(fotoAlumnoCrop)}
        imageSrc={fotoAlumnoCrop?.source}
        fileName={fotoAlumnoCrop?.fileName}
        aspect={1}
        title="Recortar foto del alumno"
        imageAlt="Foto del alumno para recortar"
        filePrefix="perfil"
        onCancel={() => setFotoAlumnoCrop(null)}
        onConfirm={handleSaveCroppedAlumno}
      />
      <ImageCropDialog
        open={Boolean(cedulaCrop)}
        imageSrc={cedulaCrop?.source}
        fileName={cedulaCrop?.fileName}
        onCancel={() => setCedulaCrop(null)}
        onConfirm={handleSaveCroppedCedula}
      />
      <Dialog
        open={openHistorialEstados}
        onClose={() => setOpenHistorialEstados(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          Historial de bajas y reingresos
          <IconButton aria-label="cerrar" onClick={() => setOpenHistorialEstados(false)} size="small">
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          {historialLoading && <Typography variant="body2">Cargando historial...</Typography>}
          {!historialLoading && historialError && (
            <Typography color="error" variant="body2">{historialError}</Typography>
          )}
          {!historialLoading && !historialError && historialEstados.length === 0 && (
            <Typography variant="body2" sx={{ color: '#64748b' }}>
              No hay movimientos registrados.
            </Typography>
          )}
          {!historialLoading && !historialError && historialEstados.length > 0 && (
            <Box sx={{ display: 'grid', gap: 1.25 }}>
              {historialEstados.map((evento) => {
                const esBaja = String(evento?.tipo_movimiento || '').toUpperCase() === 'BAJA';
                return (
                  <Box
                    key={`${evento._id || evento.createdAt}-${evento.tipo_movimiento}`}
                    sx={{
                      border: '1px solid #e2e8f0',
                      borderRadius: 2,
                      p: 1.25,
                      backgroundColor: '#f8fafc'
                    }}
                  >
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                      <Chip
                        size="small"
                        label={formatTipoMovimiento(evento?.tipo_movimiento)}
                        sx={{
                          bgcolor: esBaja ? '#fee2e2' : '#dcfce7',
                          color: esBaja ? '#b91c1c' : '#166534',
                          fontWeight: 700
                        }}
                      />
                      <Typography sx={{ fontSize: 12, color: '#475569', fontWeight: 600 }}>
                        {formatFecha(evento?.fecha_evento || evento?.createdAt)}
                      </Typography>
                    </Box>
                    <Typography sx={{ mt: 0.75, fontSize: 12, color: '#334155' }}>
                      Motivo: {String(evento?.motivo || '').trim() || 'No especificado'}
                    </Typography>
                    {String(evento?.comentario || '').trim() && (
                      <Typography sx={{ mt: 0.5, fontSize: 12, color: '#64748b' }}>
                        Comentario: {String(evento?.comentario || '').trim()}
                      </Typography>
                    )}
                  </Box>
                );
              })}
            </Box>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

export default AlumnoDetalle;
