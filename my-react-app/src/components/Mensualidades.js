import React, { useState } from 'react';
import ReciboPagoButton from './ReciboPago';
import { useSearchParams } from 'react-router-dom';
import { Button, Dialog, DialogTitle, DialogContent, DialogActions, Accordion, AccordionSummary, AccordionDetails, TextField, Select, MenuItem, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Paper, IconButton, Typography, Chip, Box, Snackbar, Alert, Avatar, Tooltip, Checkbox, FormGroup, FormControlLabel, InputAdornment } from '@mui/material';
import PaymentIcon from '@mui/icons-material/Payment';
import InsertDriveFileIcon from '@mui/icons-material/InsertDriveFile';
import CloseIcon from '@mui/icons-material/Close';
import EditIcon from '@mui/icons-material/Edit';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import CheckCircleOutlineRoundedIcon from '@mui/icons-material/CheckCircleOutlineRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import AssessmentOutlinedIcon from '@mui/icons-material/AssessmentOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useSede } from '../context/SedeContext';
import { useDolar } from '../context/DolarContext';
import TablePagination from '@mui/material/TablePagination';
import { exportToExcel } from '../utils/exportExcel';
import PaymentsIcon from '@mui/icons-material/Payments';
import PaidIcon from '@mui/icons-material/Paid';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { useTheme } from '@mui/material/styles';
import useMediaQuery from '@mui/material/useMediaQuery';
import EstadoPagoChip from './EstadoPagoChip';
import PagoTransaccionDetalle, { PagoDetalleEncabezado, estiloEditarPago, estiloGuardarPago } from './PagoTransaccionDetalle';
import { obtenerTasaOficialPorFecha, obtenerTasaEuroOficialPorFecha } from '../utils/dolarHistorico';
import { normalizeMetodoPago, metodoRequiereReferencia, ADDITIONAL_PAYMENT_METHODS, esMetodoPagoAdicional, referenciaPagoValida } from '../utils/paymentMethod';
import { mediaUrl } from '../utils/mediaUrl';
import { hasPermission } from '../utils/permissions';
import PagoAgrupadoEditor from './PagoAgrupadoEditor';
import ReportePagosMensuales from './ReportePagosMensuales';
import { obtenerResumenFinancieroMensualidad } from '../utils/monthlyFinancialSummary';
import './Mensualidades.css';

const meses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const metodosPago = ['Pago movil', 'Transferencia', 'Efectivo', ...ADDITIONAL_PAYMENT_METHODS.map((item) => item.nombre)];
const SESSION_AVATAR_CACHE_KEY = 'mensualidades_avatar_cache_v1';

const loadAvatarCacheFromSession = () => {
	try {
		const raw = sessionStorage.getItem(SESSION_AVATAR_CACHE_KEY);
		if (!raw) return {};
		const parsed = JSON.parse(raw);
		return parsed && typeof parsed === 'object' ? parsed : {};
	} catch {
		return {};
	}
};

const saveAvatarCacheToSession = (cache) => {
	try {
		sessionStorage.setItem(SESSION_AVATAR_CACHE_KEY, JSON.stringify(cache || {}));
	} catch {
		// no-op
	}
};

const getLocalInputDate = (dateValue = new Date()) => {
	const date = new Date(dateValue);
	date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
	return date.toISOString().slice(0, 10);
};

const getInputDateFromApi = (value) => {
	if (!value) return getLocalInputDate();
	const raw = String(value).trim();
	const matchIso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
	if (matchIso) return `${matchIso[1]}-${matchIso[2]}-${matchIso[3]}`;
	return getLocalInputDate(new Date(value));
};

const esAlumnoBecado = (alumno) => String(alumno?.tipo_mensualidad || '').toLowerCase() === 'beca_completa';

const esMensualidadDeBecado = (mensualidad) => {
	if (esAlumnoBecado(mensualidad?.id_alumno)) return true;
	return String(mensualidad?.estatus || '').toLowerCase() === 'becado';
};

const esMensualidadEditable = (mensualidad) => {
	const estatus = String(mensualidad?.estatus || '').toLowerCase();
	return ['pendiente', 'insolvente', 'exonerado', 'retrasado'].includes(estatus);
};

const puedeRegistrarPagoMensualidad = (mensualidad) => {
	const estatus = String(mensualidad?.estatus || '').toLowerCase();
	return ['pendiente', 'retrasado', 'insolvente', 'abono'].includes(estatus)
		|| (estatus === 'en revision' && mensualidad.credito_en_revision > 0
			&& Number(mensualidad.saldo_pendiente_antes_credito ?? mensualidad.saldo_pendiente) > 0);
};

const obtenerDiaLimitePersonalizado = (mensualidad) => {
	const valor = Number(mensualidad?.id_alumno?.dia_limite_personalizado);
	if (!Number.isInteger(valor) || valor < 1 || valor > 31) return null;
	return valor;
};

const esAlumnoDeBajaMensualidad = (mensualidad) => {
	const alumno = mensualidad?.id_alumno;
	const estado = String(alumno?.estado || '').trim().toLowerCase();
	return alumno?.dado_de_baja === true || alumno?.activo === false || estado === 'baja' || estado === 'inactivo';
};

function Mensualidades({ initialEstado = '', pageTitle = 'Mensualidades', onlyInsolventes = false, viewMode = 'mensualidades' }) {
	const [searchParams, setSearchParams] = useSearchParams();
	const filtroRevisionRecargo = searchParams.get('revision_recargo') === 'true';
	const filtroAlumnoId = searchParams.get('id_alumno') || '';
	const mensualidadSolicitada = searchParams.get('id_mensualidad') || '';
	const { sedeSeleccionada } = useSede();
	const { dolar } = useDolar();
	const theme = useTheme();
	const isMobile = useMediaQuery(theme.breakpoints.down('md'));
	const esVistaInscripciones = String(viewMode || '').toLowerCase() === 'inscripciones';
	const tipoAjusteSede = esVistaInscripciones ? 'inscripciones' : 'mensualidades';
	const puedeGestionarMensualidades = hasPermission('mensualidades.manage');
	const [mensualidades, setMensualidades] = useState([]);
	const [mensualidadesBD, setMensualidadesBD] = useState([]);
	const [filtroMes, setFiltroMes] = useState(() => mensualidadSolicitada || filtroRevisionRecargo || searchParams.get('mes') === 'todos' ? '' : (new Date().getMonth() + 1).toString());
	const [filtroAnio, setFiltroAnio] = useState(() => mensualidadSolicitada || filtroRevisionRecargo ? '' : String(new Date().getFullYear()));
	const anioActual = new Date().getFullYear();
	const aniosDisponibles = [...new Set([anioActual - 1, anioActual, anioActual + 1,
		...(filtroAnio ? [Number(filtroAnio)] : []),
		...mensualidadesBD.map(m => Number(m.anio))])].filter(anio => Number.isInteger(anio) && anio >= 2000).sort((a, b) => b - a);
	const [filtroAlumno, setFiltroAlumno] = useState(() => searchParams.get('alumno') || filtroAlumnoId);
	const [filtroEstado, setFiltroEstado] = useState(() => String(initialEstado || '').trim());
	const [filtroEstadoAlumno, setFiltroEstadoAlumno] = useState('');
	const [reportePagosOpen, setReportePagosOpen] = useState(false);
	const [modalPago, setModalPago] = useState(false);
	const [pagoInfo, setPagoInfo] = useState({});
	const [comprobante, setComprobante] = useState(null);
	const [metodoPago, setMetodoPago] = useState(metodosPago[0]);
	const [referencia, setReferencia] = useState('');
	const [telefonoPago, setTelefonoPago] = useState('');
	const [notaPago, setNotaPago] = useState('');
	const [solicitaRevisionRecargo, setSolicitaRevisionRecargo] = useState(false);
	const [errorRef, setErrorRef] = useState('');
	const [montoPago, setMontoPago] = useState({ moneda: 'DIVISA', valor: '' });
	const [monedaMontoPago, setMonedaMontoPago] = useState('DIVISA');
	const [cargandoTasaPago, setCargandoTasaPago] = useState(false);
	const [errorTasaPago, setErrorTasaPago] = useState('');
	const [pagosPreviosTotal, setPagosPreviosTotal] = useState(0);
	const [montoPendiente, setMontoPendiente] = useState(0);
	const [pagosLoading, setPagosLoading] = useState(false);
	const [fechaPago, setFechaPago] = useState(() => getLocalInputDate());
	const [modalDetalle, setModalDetalle] = useState(false);
	const [informacionAdicionalAbierta, setInformacionAdicionalAbierta] = useState(true);
	const [editorGrupoOpen, setEditorGrupoOpen] = useState(false);
	const [detallePago, setDetallePago] = useState(null);
	const [pagosDetalle, setPagosDetalle] = useState([]);
	const [cargandoPagosDetalle, setCargandoPagosDetalle] = useState(false);
	const [errorPagosDetalle, setErrorPagosDetalle] = useState('');
	const [mensualidadDetalle, setMensualidadDetalle] = useState(null);
	const mensualidadAbiertaRef = React.useRef('');
	const [errorMensualidadSolicitada, setErrorMensualidadSolicitada] = useState('');
	const [successMessage, setSuccessMessage] = useState('');
	const [errorMessage, setErrorMessage] = useState('');
	const [comprobanteDialogOpen, setComprobanteDialogOpen] = useState(false);
	const [comprobanteUrl, setComprobanteUrl] = useState('');
	const [comprobanteTipo, setComprobanteTipo] = useState('');
	const [pagoEnEdicion, setPagoEnEdicion] = useState(null);
	const [guardandoPago, setGuardandoPago] = useState(false);
	const [eliminandoPagoId, setEliminandoPagoId] = useState('');
	const [confirmarEliminarOpen, setConfirmarEliminarOpen] = useState(false);
	const [pagoAEliminar, setPagoAEliminar] = useState(null);
	const [cargandoGrupoEliminar, setCargandoGrupoEliminar] = useState(false);
	const [errorEliminarPago, setErrorEliminarPago] = useState('');
	const [quitarComprobanteActual, setQuitarComprobanteActual] = useState(false);
	const [tasaPagoHistorica, setTasaPagoHistorica] = useState(null);
	const [modalAjusteSede, setModalAjusteSede] = useState(false);
	const [ajusteNuevoMonto, setAjusteNuevoMonto] = useState('');
	const [ajusteDescripcion, setAjusteDescripcion] = useState('');
	const ajusteAnio = filtroAnio;
	const [aplicandoAjuste, setAplicandoAjuste] = useState(false);
	const [previewAjuste, setPreviewAjuste] = useState(null);
	const [previewAjusteLoading, setPreviewAjusteLoading] = useState(false);
	const [previewAjusteError, setPreviewAjusteError] = useState('');
	const [resumenAjusteSede, setResumenAjusteSede] = useState(null);
	const [adelantandoAlumnoId, setAdelantandoAlumnoId] = useState('');
	const [confirmarAdelantoOpen, setConfirmarAdelantoOpen] = useState(false);
	const [mensualidadAAdelantar, setMensualidadAAdelantar] = useState(null);
	const [confirmarEliminarMensualidadOpen, setConfirmarEliminarMensualidadOpen] = useState(false);
	const [mensualidadAEliminar, setMensualidadAEliminar] = useState(null);
	const [eliminandoMensualidadId, setEliminandoMensualidadId] = useState('');
	const [motivoEliminacion, setMotivoEliminacion] = useState('');
	const [errorEliminarMensualidad, setErrorEliminarMensualidad] = useState('');
	const [archivoOpen, setArchivoOpen] = useState(false);
	const [archivo, setArchivo] = useState({ registros: [], total: 0, pagina: 1 });
	const [archivoLoading, setArchivoLoading] = useState(false);
	const [archivoError, setArchivoError] = useState('');
	const [confirmarPagoOpen, setConfirmarPagoOpen] = useState(false);
	const [confirmandoMensualidad, setConfirmandoMensualidad] = useState(false);
	const [conflictoConfirmacion, setConflictoConfirmacion] = useState(null);
	const [pagoAConfirmar, setPagoAConfirmar] = useState(null);
	const [confirmandoPagoIndividual, setConfirmandoPagoIndividual] = useState(false);
	const [errorConfirmacionIndividual, setErrorConfirmacionIndividual] = useState(null);
	const [confirmarRetiroRecargoOpen, setConfirmarRetiroRecargoOpen] = useState(false);
	const [retiroRecargoGrupo, setRetiroRecargoGrupo] = useState(null);
	const [corrigiendoRecargo, setCorrigiendoRecargo] = useState(false);
	const [ultimoPagoDraft, setUltimoPagoDraft] = useState({
		metodo_pago: metodosPago[0],
		fecha_pago: getLocalInputDate(),
		monto_pagado_bs: '',
		monto_esperado_bs: '',
		referencia: '',
		telefono_pago: '',
		cedula_titular: '',
		nota: '',
		solicita_revision_recargo: false
	});
	const [guardandoUltimoPagoInline, setGuardandoUltimoPagoInline] = useState(false);
	const [editandoUltimoPagoInline, setEditandoUltimoPagoInline] = useState(false);
	const [ultimoPagoComprobante, setUltimoPagoComprobante] = useState(null);
	const [tasaUltimoPagoHistorica, setTasaUltimoPagoHistorica] = useState(null);
	const [cargandoTasaUltimoPago, setCargandoTasaUltimoPago] = useState(false);
	const [ultimoPagoEsperadoBsManual, setUltimoPagoEsperadoBsManual] = useState(false);
	const [modalEditarMensualidadOpen, setModalEditarMensualidadOpen] = useState(false);
	const [mensualidadAEditar, setMensualidadAEditar] = useState(null);
	const [editarMontoBase, setEditarMontoBase] = useState('');
	const [editarEstatus, setEditarEstatus] = useState('sin_cambio');
	const [editarNota, setEditarNota] = useState('');
	const [guardandoEdicionMensualidad, setGuardandoEdicionMensualidad] = useState(false);
	const [modalExportExcelOpen, setModalExportExcelOpen] = useState(false);
	const [opcionesExportExcel, setOpcionesExportExcel] = useState({
		incluirNombreAtleta: true,
		incluirNombreRepresentante: true
	});
	const [alumnoAvatarMap, setAlumnoAvatarMap] = useState(() => loadAvatarCacheFromSession());
	const avatarFetchInFlightRef = React.useRef(new Set());
	const monedaCobro = String(dolar?.moneda || 'USD').toUpperCase() === 'EUR' ? 'EUR' : 'USD';
	const simboloMonedaCobro = monedaCobro === 'EUR' ? '€' : '$';

	const obtenerTasaHistoricaSegunMoneda = React.useCallback(async (fechaIso, tasaFallback) => {
		if (monedaCobro === 'EUR') {
			return obtenerTasaEuroOficialPorFecha(fechaIso, tasaFallback);
		}
		return obtenerTasaOficialPorFecha(fechaIso, tasaFallback);
	}, [monedaCobro]);

	const getAuthHeaders = () => {
		const token = localStorage.getItem('token');
		return token ? { Authorization: `Bearer ${token}` } : {};
	};

	const obtenerAvatarAlumno = React.useCallback((mensualidad) => {
		const alumno = mensualidad?.id_alumno;
		const alumnoId = String(alumno?._id || alumno || '').trim();
		if (!alumnoId) return '';

		if (Object.prototype.hasOwnProperty.call(alumnoAvatarMap, alumnoId)) {
			return alumnoAvatarMap[alumnoId] || '';
		}

		const fotoDirecta = mediaUrl(alumno?.foto || '');
		return fotoDirecta || '';
	}, [alumnoAvatarMap]);

	React.useEffect(() => {
		setAlumnoAvatarMap((prev) => {
			let changed = false;
			const next = { ...prev };

			for (const mensualidad of mensualidadesBD || []) {
				const alumno = mensualidad?.id_alumno;
				const alumnoId = String(alumno?._id || alumno || '').trim();
				if (!alumnoId) continue;
				const foto = mediaUrl(alumno?.foto || '');
				const cached = next[alumnoId] || '';

				if (foto && foto !== cached) {
					next[alumnoId] = foto;
					changed = true;
				}
			}

			return changed ? next : prev;
		});
	}, [mensualidadesBD]);

	React.useEffect(() => {
		saveAvatarCacheToSession(alumnoAvatarMap);
	}, [alumnoAvatarMap]);

	React.useEffect(() => {
		const token = localStorage.getItem('token');
		const headers = token ? { Authorization: `Bearer ${token}` } : {};

		const idsPendientes = (mensualidadesBD || [])
			.map((mensualidad) => String(mensualidad?.id_alumno?._id || mensualidad?.id_alumno || '').trim())
			.filter((id) => id && !Object.prototype.hasOwnProperty.call(alumnoAvatarMap, id) && !avatarFetchInFlightRef.current.has(id));

		if (!idsPendientes.length) return;

		idsPendientes.forEach((alumnoId) => {
			avatarFetchInFlightRef.current.add(alumnoId);
			fetch(`${process.env.REACT_APP_API_URL}/api/alumnos/${alumnoId}`, { headers })
				.then((res) => res.json().catch(() => ({})).then((data) => ({ ok: res.ok, data })))
				.then(({ ok, data }) => {
					const foto = ok ? mediaUrl(data?.foto || '') : '';
					setAlumnoAvatarMap((prev) => {
						const actual = prev[alumnoId] || '';
						if ((foto || '') === actual) return prev;
						if (!foto && actual) return prev;
						return {
							...prev,
							[alumnoId]: foto || null
						};
					});
				})
				.catch(() => {
					setAlumnoAvatarMap((prev) => {
						if (Object.prototype.hasOwnProperty.call(prev, alumnoId)) return prev;
						return {
							...prev,
							[alumnoId]: null
						};
					});
				})
				.finally(() => {
					avatarFetchInFlightRef.current.delete(alumnoId);
				});
		});
	}, [mensualidadesBD, alumnoAvatarMap]);

	const resetPagoForm = () => {
		setModalPago(false);
		setPagoEnEdicion(null);
		setPagoInfo({});
		setComprobante(null);
		setQuitarComprobanteActual(false);
		setMetodoPago(metodosPago[0]);
		setReferencia('');
		setTelefonoPago('');
		setNotaPago('');
		setSolicitaRevisionRecargo(false);
		setErrorRef('');
		setMontoPago({ moneda: 'DIVISA', valor: '' });
		setMonedaMontoPago('DIVISA');
		setErrorTasaPago('');
		setPagosPreviosTotal(0);
		setMontoPendiente(0);
		setFechaPago(getLocalInputDate());
		setTasaPagoHistorica(null);
	};

	const resetAjusteSedeForm = () => {
		setModalAjusteSede(false);
		setAjusteNuevoMonto('');
		setAjusteDescripcion('');
		setPreviewAjuste(null);
		setPreviewAjusteError('');
		setResumenAjusteSede(null);
	};

	const obtenerPreviewAjusteSede = React.useCallback(async () => {
		if (!sedeSeleccionada?._id || !filtroMes) {
			setPreviewAjuste(null);
			setPreviewAjusteError('');
			return;
		}

		const nuevoMonto = Number(ajusteNuevoMonto);
		const anio = Number(ajusteAnio);

		if (Number.isNaN(nuevoMonto) || nuevoMonto < 0 || Number.isNaN(anio) || anio < 2000) {
			setPreviewAjuste(null);
			setPreviewAjusteError('');
			return;
		}

		try {
			setPreviewAjusteLoading(true);
			setPreviewAjusteError('');
			const res = await fetch(`${process.env.REACT_APP_API_URL}/api/mensualidades/ajuste-sede/preview`, {
				method: 'POST',
				headers: {
					...getAuthHeaders(),
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					id_sede: sedeSeleccionada._id,
					mes: Number(filtroMes),
					anio,
					nuevo_monto: nuevoMonto,
					tipo: tipoAjusteSede
				})
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'No se pudo calcular la vista previa');
			setPreviewAjuste(data);
		} catch (err) {
			setPreviewAjuste(null);
			setPreviewAjusteError(err.message || 'No se pudo calcular la vista previa');
		} finally {
			setPreviewAjusteLoading(false);
		}
	}, [sedeSeleccionada?._id, filtroMes, ajusteNuevoMonto, ajusteAnio, tipoAjusteSede]);

	React.useEffect(() => {
		if (!modalAjusteSede) return;

		const timer = setTimeout(() => {
			obtenerPreviewAjusteSede();
		}, 300);

		return () => clearTimeout(timer);
	}, [modalAjusteSede, obtenerPreviewAjusteSede]);

	React.useEffect(() => {
		if (!modalPago || !fechaPago) return;

		let cancelled = false;

		const cargarTasaHistorica = async () => {
			setCargandoTasaPago(true);
			setErrorTasaPago('');
			setTasaPagoHistorica(null);
			try {
				const tasaHistorica = await obtenerTasaHistoricaSegunMoneda(fechaPago, Number(dolar?.promedio) || 0);
				if (puedeGestionarMensualidades && (!Number.isFinite(Number(tasaHistorica)) || Number(tasaHistorica) <= 0)) {
					throw new Error('No hay una tasa valida para la fecha del pago.');
				}
				if (!cancelled) {
					setTasaPagoHistorica(Number(tasaHistorica) || 0);
				}
			} catch (err) {
				if (!cancelled) {
					if (puedeGestionarMensualidades) {
						setErrorTasaPago(err.message || 'No se pudo consultar la tasa del pago.');
					} else {
						setTasaPagoHistorica(Number(dolar?.promedio) || 0);
					}
				}
			} finally {
				if (!cancelled) {
					setCargandoTasaPago(false);
				}
			}
		};

		cargarTasaHistorica();

		return () => {
			cancelled = true;
		};
	}, [modalPago, fechaPago, dolar?.promedio, obtenerTasaHistoricaSegunMoneda, puedeGestionarMensualidades]);

	const cargarMensualidades = React.useCallback(async () => {
		try {
			if (mensualidadSolicitada) setErrorMensualidadSolicitada('');
			const token = localStorage.getItem('token');
			const endpointBase = esVistaInscripciones
				? `${process.env.REACT_APP_API_URL}/api/mensualidades/inscripciones`
				: `${process.env.REACT_APP_API_URL}/api/mensualidades`;
			let url = endpointBase;
			const params = [];
			if (mensualidadSolicitada) params.push(`id_mensualidad=${encodeURIComponent(mensualidadSolicitada)}`);
			else if (sedeSeleccionada && sedeSeleccionada._id) params.push(`id_sede=${sedeSeleccionada._id}`);
			if (filtroAlumnoId) params.push(`id_alumno=${encodeURIComponent(filtroAlumnoId)}`);
			if (filtroMes) params.push(`mes=${filtroMes}`);
			if (filtroRevisionRecargo && !esVistaInscripciones) params.push('revision_recargo=true');
			if (params.length) url += '?' + params.join('&');
			const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'Error al obtener mensualidades');
			if (mensualidadSolicitada && !data.some((m) => String(m._id) === mensualidadSolicitada)) {
				setErrorMensualidadSolicitada('No se encontró la mensualidad solicitada. Es posible que haya sido eliminada.');
			}
			setMensualidadesBD(data);
			setMensualidades(data);
		} catch (error) {
			if (mensualidadSolicitada) setErrorMensualidadSolicitada(error.message || 'No se pudo cargar la mensualidad solicitada.');
			setMensualidadesBD([]);
			setMensualidades([]);
		}
	}, [sedeSeleccionada, filtroMes, esVistaInscripciones, filtroRevisionRecargo, filtroAlumnoId, mensualidadSolicitada]);

	const cargarPagosMensualidad = async (mensualidadId) => {
		const res = await fetch(`${process.env.REACT_APP_API_URL}/api/pagos/${mensualidadId}`, {
			headers: getAuthHeaders()
		});
		const data = await res.json();
		if (!res.ok) throw new Error(data?.error || 'Error al obtener pagos');
		return Array.isArray(data) ? data : [];
	};

	const parsePagoDate = (value) => {
		if (!value) return 0;
		const time = new Date(value).getTime();
		return Number.isFinite(time) ? time : 0;
	};

	const ordenarPagosCronologicamente = (pagos = []) => {
		return [...pagos]
			.map((pago, index) => ({ pago, index }))
			.sort((a, b) => {
				const creadoA = parsePagoDate(a.pago?.createdAt);
				const creadoB = parsePagoDate(b.pago?.createdAt);
				if (creadoA !== creadoB) return creadoA - creadoB;

				const fechaA = parsePagoDate(a.pago?.fecha_pago);
				const fechaB = parsePagoDate(b.pago?.fecha_pago);
				if (fechaA !== fechaB) return fechaA - fechaB;

				return a.index - b.index;
			})
			.map((item) => item.pago);
	};

	const prepararModalPago = async (mensualidad, pagoEditar = null) => {
		const esMensualidadAbono = String(mensualidad?.estatus || '').toLowerCase() === 'abono';
		const puedePagarCuotas = puedeGestionarMensualidades || mensualidad?.id_alumno?.habilitar_pago_cuotas === true || esMensualidadAbono;
		setPagoInfo(mensualidad);
		setPagoEnEdicion(pagoEditar);
		setComprobante(null);
		setQuitarComprobanteActual(false);
		setErrorRef('');
		setMetodoPago(normalizeMetodoPago(pagoEditar?.metodo_pago));
		setReferencia(pagoEditar?.referencia ? String(pagoEditar.referencia) : '');
		setTelefonoPago(getTelefonoPagoDesdeRegistro(pagoEditar));
		setNotaPago(pagoEditar?.nota ? String(pagoEditar.nota) : '');
		setSolicitaRevisionRecargo(Boolean(pagoEditar?.solicita_revision_recargo));
		setFechaPago(getInputDateFromApi(pagoEditar?.fecha_pago));
		setModalPago(true);
		setPagosLoading(true);
		setPagosPreviosTotal(0);
		setMontoPendiente(Number(mensualidad?.monto_esperado) || 0);
		setMonedaMontoPago('DIVISA');
		setMontoPago({ moneda: 'DIVISA', valor: pagoEditar ? (Number(pagoEditar.monto_pagado) || '') : (Number(mensualidad?.monto_esperado) || 0) });

		try {
			const pagos = await cargarPagosMensualidad(mensualidad._id);
			const totalPrevio = pagos
				.filter((pago) => String(pago._id) !== String(pagoEditar?._id || ''))
				.reduce((acc, pago) => acc + (Number(pago.monto_pagado) || 0), 0);
			const restante = Math.max(0, (Number(mensualidad?.monto_esperado) || 0) - totalPrevio);
			setPagosPreviosTotal(totalPrevio);
			setMontoPendiente(restante);
			if (!pagoEditar) {
				setMontoPago({ moneda: 'DIVISA', valor: puedePagarCuotas ? restante : (Number(mensualidad?.monto_esperado) || 0) });
			}
		} finally {
			setPagosLoading(false);
		}
	};

	const actualizarDetalleMensualidad = async (mensualidad, abrirModal = true) => {
		setMensualidadDetalle(mensualidad);
		setCargandoPagosDetalle(true);
		setErrorPagosDetalle('');
		try {
			const data = await cargarPagosMensualidad(mensualidad._id);
			if (data.length > 0) {
				const pagosOrdenados = ordenarPagosCronologicamente(data);
				setDetallePago(pagosOrdenados[pagosOrdenados.length - 1]);
				setPagosDetalle(pagosOrdenados);
			} else {
				setDetallePago(null);
				setPagosDetalle([]);
			}
		} catch (error) {
			setDetallePago(null);
			setPagosDetalle([]);
			setErrorPagosDetalle(error.message || 'No se pudieron consultar los pagos de la mensualidad.');
			if (mensualidadSolicitada === String(mensualidad._id)) {
				setErrorMessage(error.message || 'No se pudieron cargar los pagos de la mensualidad.');
			}
		} finally {
			setCargandoPagosDetalle(false);
		}
		if (abrirModal) {
			if (!modalDetalle) setInformacionAdicionalAbierta(true);
			setModalDetalle(true);
		}
	};

	React.useEffect(() => {
		if (!mensualidadSolicitada) {
			mensualidadAbiertaRef.current = '';
			return;
		}
		if (mensualidadAbiertaRef.current === mensualidadSolicitada) return;
		const mensualidad = mensualidadesBD.find((item) => String(item._id) === mensualidadSolicitada);
		if (mensualidad) {
			mensualidadAbiertaRef.current = mensualidadSolicitada;
			actualizarDetalleMensualidad(mensualidad);
		}
	});

	// Cargar mensualidades de la sede y mes actual o mes filtrado
	React.useEffect(() => {
		async function fetchMensualidades() {
			await cargarMensualidades();
		}
		fetchMensualidades();
	}, [cargarMensualidades]);

	// Filtros
	React.useEffect(() => {
		let filtradas = mensualidadesBD;
		if (mensualidadSolicitada) filtradas = filtradas.filter((m) => String(m._id) === mensualidadSolicitada);
		if (esVistaInscripciones) {
			filtradas = filtradas.filter((m) => Number(m?.monto_inscripcion || m?.monto_reingreso || 0) > 0);
		}
		if (filtroMes) filtradas = filtradas.filter(m => m.mes === Number(filtroMes) || m.mes === filtroMes);
		if (filtroAnio) filtradas = filtradas.filter(m => Number(m.anio) === Number(filtroAnio));
		if (filtroAlumnoId) {
			filtradas = filtradas.filter((m) => String(m.id_alumno?._id || m.id_alumno || '') === filtroAlumnoId);
		} else if (filtroAlumno) {
			const filtroTexto = String(filtroAlumno || '').toLowerCase().trim();
			filtradas = filtradas.filter((m) => {
				const nombres = String(m?.id_alumno?.nombres || '').toLowerCase().trim();
				const apellidos = String(m?.id_alumno?.apellidos || '').toLowerCase().trim();
				const formatoApellidoNombre = `${apellidos} ${nombres}`.trim();
				const formatoNombreApellido = `${nombres} ${apellidos}`.trim();
				const codigoAgrupado = String(m?.pago_agrupado?.codigo || '').toLowerCase().trim();
				return formatoApellidoNombre.includes(filtroTexto) || formatoNombreApellido.includes(filtroTexto)
					|| codigoAgrupado.includes(filtroTexto);
			});
		}
		if (filtroEstado) filtradas = filtradas.filter(m => m.estatus && m.estatus.toLowerCase() === filtroEstado.toLowerCase());
		if (filtroEstadoAlumno) {
			filtradas = filtradas.filter((mensualidad) => esAlumnoDeBajaMensualidad(mensualidad) === (filtroEstadoAlumno === 'baja'));
		}
		if (onlyInsolventes) {
			filtradas = filtradas.filter((m) => String(m?.estatus || '').toLowerCase() === 'insolvente');
		}

		const filtradasOrdenadas = [...filtradas].sort((a, b) => {
			const nombreA = String(a?.id_alumno?.nombres || '').trim();
			const nombreB = String(b?.id_alumno?.nombres || '').trim();
			const apellidoA = String(a?.id_alumno?.apellidos || '').trim();
			const apellidoB = String(b?.id_alumno?.apellidos || '').trim();

			const cmpNombre = nombreA.localeCompare(nombreB, 'es', { sensitivity: 'base' });
			if (cmpNombre !== 0) return cmpNombre;

			return apellidoA.localeCompare(apellidoB, 'es', { sensitivity: 'base' });
		});

		setMensualidades(filtradasOrdenadas);
	}, [filtroMes, filtroAnio, filtroAlumno, filtroAlumnoId, filtroEstado, filtroEstadoAlumno, mensualidadesBD, onlyInsolventes, esVistaInscripciones, mensualidadSolicitada]);

	React.useEffect(() => {
		if (!onlyInsolventes) return;
		if (String(filtroEstado || '').toLowerCase() !== 'insolvente') {
			setFiltroEstado('Insolvente');
		}
	}, [onlyInsolventes, filtroEstado]);

	// Registro de pago rápido
	const handlePago = (m) => {
		prepararModalPago(m);
	};

	const adelantarSiguienteMensualidadAdmin = async (mensualidadBase) => {
		const alumnoId = mensualidadBase?.id_alumno?._id || mensualidadBase?.id_alumno;
		if (!alumnoId || adelantandoAlumnoId || esMensualidadDeBecado(mensualidadBase)) return;

		try {
			setAdelantandoAlumnoId(String(alumnoId));
			const res = await fetch(`${process.env.REACT_APP_API_URL}/api/mensualidades/adelantar`, {
				method: 'POST',
				headers: {
					...getAuthHeaders(),
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ id_alumno: alumnoId })
			});

			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'No se pudo adelantar la mensualidad');

			if (data?.mensualidad?._id) {
				await prepararModalPago(data.mensualidad);
			}

			await cargarMensualidades();
			setSuccessMessage(data?.message || 'Mensualidad adelantada correctamente');
		} catch (err) {
			alert(err.message || 'No se pudo adelantar la mensualidad');
		} finally {
			setAdelantandoAlumnoId('');
		}
	};

	const solicitarAdelantoMensualidad = (mensualidadBase) => {
		if (!mensualidadBase || adelantandoAlumnoId || esMensualidadDeBecado(mensualidadBase)) return;
		setMensualidadAAdelantar(mensualidadBase);
		setConfirmarAdelantoOpen(true);
	};

	const handleEditarPago = (pago, mensualidad = mensualidadDetalle) => {
		prepararModalPago(mensualidad, pago);
	};

	// Ver detalle de pago
	const handleVerDetalle = async (m) => {
		await actualizarDetalleMensualidad(m, true);
	};

	const confirmarMensualidad = async () => {
		if (!mensualidadDetalle?._id) return;
		try {
			setConfirmandoMensualidad(true);
			setConflictoConfirmacion(null);
			const esPagoAgrupado = Boolean(mensualidadDetalle?.pago_agrupado?.id);
			const endpoint = esPagoAgrupado
				? `${process.env.REACT_APP_API_URL}/api/mensualidades/pagos-agrupados/${mensualidadDetalle.pago_agrupado.id}/confirmar`
				: `${process.env.REACT_APP_API_URL}/api/mensualidades/${mensualidadDetalle._id}/confirmar`;
			const res = await fetch(endpoint, {
				method: 'PATCH',
				headers: {
					...getAuthHeaders(),
					'Content-Type': 'application/json'
				}
			});
			const data = await res.json();
			if (!res.ok && Array.isArray(data?.conflictos) && data.conflictos.length) {
				setConflictoConfirmacion({ mensaje: data.error, pagos: data.conflictos });
				return;
			}
			if (!res.ok) throw new Error(data?.error || 'Error al confirmar el pago');
			setConfirmarPagoOpen(false);
			setModalDetalle(false);
			await cargarMensualidades();
			setSuccessMessage(esPagoAgrupado
				? `Pago agrupado confirmado. Se actualizaron ${data?.mensualidades_actualizadas || mensualidadDetalle.pago_agrupado.cantidad_atletas} mensualidades.`
				: 'Pago confirmado con exito');
		} catch (err) {
			setErrorMessage(err.message || 'Error al confirmar el pago');
		} finally {
			setConfirmandoMensualidad(false);
		}
	};

	const solicitarConfirmarMensualidad = () => {
		if (!mensualidadDetalle?._id || confirmandoMensualidad || editandoUltimoPagoInline) return;
		setConflictoConfirmacion(null);
		setConfirmarPagoOpen(true);
	};

	const confirmarPagoIndividual = async () => {
		if (!pagoAConfirmar?._id || !mensualidadDetalle?._id || confirmandoPagoIndividual) return;
		try {
			setConfirmandoPagoIndividual(true);
			setErrorConfirmacionIndividual(null);
			const res = await fetch(`${process.env.REACT_APP_API_URL}/api/pagos/${pagoAConfirmar._id}/confirmar`, {
				method: 'PATCH',
				headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
				body: JSON.stringify({ revision: pagoAConfirmar.revision_confirmacion })
			});
			const data = await res.json();
			if (!res.ok) {
				setErrorConfirmacionIndividual({ mensaje: data?.error || 'No se pudo confirmar el pago.', pagos: data?.conflictos || [] });
				return;
			}
			setPagoAConfirmar(null);
			await actualizarDetalleMensualidad({ ...mensualidadDetalle, ...data.mensualidad, id_alumno: mensualidadDetalle.id_alumno }, false);
			await cargarMensualidades();
			setSuccessMessage('Pago confirmado manualmente.');
		} catch (error) {
			setErrorConfirmacionIndividual({ mensaje: error.message || 'No se pudo confirmar el pago.', pagos: [] });
		} finally {
			setConfirmandoPagoIndividual(false);
		}
	};

	// eslint-disable-next-line react-hooks/exhaustive-deps
	const cargarUltimoPagoDraft = React.useCallback(() => {
		if (!detallePago?._id) return;

		const montoBsPago = Number(detallePago?.monto_original_bs ?? detallePago?.monto_pagado_bs);
		const montoUsdPago = Number(detallePago?.monto_original_usd ?? detallePago?.monto_pagado);
		const tasaDesdePago = (Number.isFinite(montoBsPago) && montoBsPago > 0 && Number.isFinite(montoUsdPago) && montoUsdPago > 0)
			? (montoBsPago / montoUsdPago)
			: 0;
		const tasaFallback = Number(tasaPagoHistorica || dolar?.promedio || 0);
		const tasaInicial = tasaDesdePago > 0 ? tasaDesdePago : (Number.isFinite(tasaFallback) && tasaFallback > 0 ? tasaFallback : 0);
		setTasaUltimoPagoHistorica(Number.isFinite(tasaInicial) && tasaInicial > 0 ? tasaInicial : null);
		const montoEsperadoPagoBs = Number(detallePago?.monto_esperado_bs);
		const montoEsperadoPagoUsd = Number(detallePago?.monto_esperado_usd);
		const montoEsperadoVigenteUsd = Number(mensualidadDetalle?.monto_esperado);
		const montoEsperadoMensualidadCambio = Number.isFinite(montoEsperadoVigenteUsd)
			&& montoEsperadoVigenteUsd >= 0
			&& (!Number.isFinite(montoEsperadoPagoUsd) || Math.abs(montoEsperadoVigenteUsd - montoEsperadoPagoUsd) > 0.01);
		const esperadoBsInicial = montoEsperadoMensualidadCambio
			? ((tasaInicial > 0) ? Number((montoEsperadoVigenteUsd * tasaInicial).toFixed(2)) : '')
			: (Number.isFinite(montoEsperadoPagoBs)
				? montoEsperadoPagoBs
				: ((Number.isFinite(montoEsperadoVigenteUsd) && montoEsperadoVigenteUsd >= 0 && tasaInicial > 0)
					? Number((montoEsperadoVigenteUsd * tasaInicial).toFixed(2))
					: ''));

		setUltimoPagoDraft({
			metodo_pago: normalizeMetodoPago(detallePago?.metodo_pago),
			fecha_pago: getInputDateFromApi(detallePago?.fecha_pago),
			monto_pagado_bs: Number.isFinite(Number(detallePago?.monto_original_bs ?? detallePago?.monto_pagado_bs))
				? Number(detallePago?.monto_original_bs ?? detallePago?.monto_pagado_bs)
				: ((Number.isFinite(montoUsdPago) && montoUsdPago > 0 && tasaInicial > 0)
					? Number((montoUsdPago * tasaInicial).toFixed(2))
					: ''),
			monto_esperado_bs: esperadoBsInicial,
			referencia: detallePago?.referencia ? String(detallePago.referencia) : '',
			telefono_pago: getTelefonoPagoDesdeRegistro(detallePago),
			cedula_titular: getCedulaPagoDesdeRegistro(detallePago),
			nota: detallePago?.nota ? String(detallePago.nota) : '',
			solicita_revision_recargo: Boolean(detallePago?.solicita_revision_recargo)
		});
		setUltimoPagoEsperadoBsManual(existeAjusteManualMontoEsperadoBs(detallePago, mensualidadDetalle?.monto_esperado));
		setUltimoPagoComprobante(null);
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [
		detallePago?._id,
		detallePago?.metodo_pago,
		detallePago?.fecha_pago,
		detallePago?.monto_pagado_bs,
		detallePago?.monto_pagado,
		detallePago?.monto_original_bs,
		detallePago?.monto_original_usd,
		detallePago?.monto_esperado_bs,
		detallePago?.referencia,
		detallePago?.telefono_pago,
		detallePago?.telefonoPago,
		detallePago?.telefono,
		detallePago?.telefono_de_pago,
		detallePago?.cedula_titular,
		detallePago?.cedulaTitular,
		detallePago?.cedula_pago,
		detallePago?.cedulaPago,
		detallePago?.nota,
		detallePago?.solicita_revision_recargo,
		mensualidadDetalle?.monto_esperado,
		tasaPagoHistorica,
		dolar?.promedio
	]);

	React.useEffect(() => {
		if (!detallePago?._id || guardandoUltimoPagoInline) return;
		cargarUltimoPagoDraft();
		setEditandoUltimoPagoInline(false);
	}, [
		detallePago?._id,
		detallePago?.updatedAt,
		detallePago?.fecha_pago,
		detallePago?.metodo_pago,
		detallePago?.monto_pagado,
		detallePago?.monto_pagado_bs,
		detallePago?.monto_esperado_bs,
		detallePago?.referencia,
		detallePago?.telefono_pago,
		detallePago?.telefonoPago,
		detallePago?.telefono,
		detallePago?.telefono_de_pago,
		detallePago?.cedula_titular,
		detallePago?.cedulaTitular,
		detallePago?.cedula_pago,
		detallePago?.cedulaPago,
		detallePago?.nota,
		detallePago?.solicita_revision_recargo,
		mensualidadDetalle?.monto_esperado,
		guardandoUltimoPagoInline,
		cargarUltimoPagoDraft,
		tasaPagoHistorica,
		dolar?.promedio
	]);

	React.useEffect(() => {
		if (!editandoUltimoPagoInline || !ultimoPagoDraft?.fecha_pago) return;

		let cancelled = false;

		const cargarTasaHistoricaUltimoPago = async () => {
			try {
				setCargandoTasaUltimoPago(true);
				const tasaHistorica = await obtenerTasaHistoricaSegunMoneda(ultimoPagoDraft.fecha_pago, Number(dolar?.promedio) || 0);
				if (!cancelled) {
					const tasaNormalizada = Number(tasaHistorica);
					setTasaUltimoPagoHistorica(Number.isFinite(tasaNormalizada) && tasaNormalizada > 0 ? tasaNormalizada : null);
				}
			} catch {
				if (!cancelled) {
					const fallback = Number(dolar?.promedio || 0);
					setTasaUltimoPagoHistorica(Number.isFinite(fallback) && fallback > 0 ? fallback : null);
				}
			} finally {
				if (!cancelled) setCargandoTasaUltimoPago(false);
			}
		};

		cargarTasaHistoricaUltimoPago();

		return () => {
			cancelled = true;
		};
	}, [editandoUltimoPagoInline, ultimoPagoDraft?.fecha_pago, dolar?.promedio, obtenerTasaHistoricaSegunMoneda]);

	React.useEffect(() => {
		if (!editandoUltimoPagoInline) return;
		if (ultimoPagoEsperadoBsManual) return;

		const montoEsperadoUsd = Number(mensualidadDetalle?.monto_esperado);
		const tasaActiva = Number(tasaUltimoPagoHistorica);

		if (!Number.isFinite(montoEsperadoUsd) || montoEsperadoUsd < 0) return;
		if (!Number.isFinite(tasaActiva) || tasaActiva <= 0) return;

		const nuevoEsperadoBs = Number((montoEsperadoUsd * tasaActiva).toFixed(2));
		setUltimoPagoDraft((prev) => {
			const actualEsperadoBs = Number(prev?.monto_esperado_bs);
			if (Number.isFinite(actualEsperadoBs) && Math.abs(actualEsperadoBs - nuevoEsperadoBs) < 0.01) {
				return prev;
			}
			return {
				...prev,
				monto_esperado_bs: nuevoEsperadoBs
			};
		});
	}, [
		editandoUltimoPagoInline,
		ultimoPagoEsperadoBsManual,
		tasaUltimoPagoHistorica,
		mensualidadDetalle?.monto_esperado
	]);

	const recalcularMontoEsperadoBsUltimoPago = () => {
		if (!editandoUltimoPagoInline || guardandoUltimoPagoInline) return;

		const montoEsperadoUsd = Number(mensualidadDetalle?.monto_esperado);
		if (!Number.isFinite(montoEsperadoUsd) || montoEsperadoUsd < 0) {
			setErrorMessage(`No hay un monto esperado ${monedaCobro} valido para recalcular.`);
			return;
		}

		const tasaActiva = Number(tasaUltimoPagoHistorica || tasaPagoHistorica || dolar?.promedio || 0);
		if (!Number.isFinite(tasaActiva) || tasaActiva <= 0) {
			setErrorMessage('No se pudo determinar una tasa valida para recalcular.');
			return;
		}

		const nuevoEsperadoBs = Number((montoEsperadoUsd * tasaActiva).toFixed(2));
		setUltimoPagoEsperadoBsManual(false);
		setUltimoPagoDraft((prev) => ({
			...prev,
			monto_esperado_bs: nuevoEsperadoBs
		}));
	};

	const guardarUltimoPagoInline = async () => {
		if (!detallePago?._id || guardandoUltimoPagoInline || !editandoUltimoPagoInline) return;

		const montoPagadoBs = Number(ultimoPagoDraft?.monto_pagado_bs);
		if (!Number.isFinite(montoPagadoBs) || montoPagadoBs <= 0) {
			setErrorMessage('Ingresa un monto pagado en Bs valido.');
			return;
		}

		const montoEsperadoBs = Number(ultimoPagoDraft?.monto_esperado_bs);
		if (!Number.isFinite(montoEsperadoBs) || montoEsperadoBs < 0) {
			setErrorMessage('Ingresa un monto esperado en Bs valido.');
			return;
		}

		const metodoNormalizado = normalizeMetodoPago(ultimoPagoDraft?.metodo_pago);
		const referenciaNormalizada = String(ultimoPagoDraft?.referencia || '').trim();
		const telefonoPagoNormalizado = String(ultimoPagoDraft?.telefono_pago || '').replace(/\D/g, '').slice(-10);
		const cedulaPagoNormalizada = formatCedulaPago(ultimoPagoDraft?.cedula_titular);
		if (metodoRequiereReferencia(metodoNormalizado) && referenciaNormalizada.length < 6) {
			setErrorMessage('Debes ingresar al menos 6 digitos en la referencia.');
			return;
		}

		const montoBsPagoActual = Number(detallePago?.monto_pagado_bs);
		const montoUsdPagoActual = Number(detallePago?.monto_pagado);
		const tasaFallbackActual = Number(tasaUltimoPagoHistorica || tasaPagoHistorica || dolar?.promedio || 0);
		const tasaDesdePago = (Number.isFinite(montoBsPagoActual) && montoBsPagoActual > 0 && Number.isFinite(montoUsdPagoActual) && montoUsdPagoActual > 0)
			? (montoBsPagoActual / montoUsdPagoActual)
			: 0;
		const tasaParaBs = Number.isFinite(tasaFallbackActual) && tasaFallbackActual > 0
			? tasaFallbackActual
			: tasaDesdePago;
		if (!Number.isFinite(tasaParaBs) || tasaParaBs <= 0) {
			setErrorMessage(`No se pudo determinar una tasa valida para convertir a ${monedaCobro}.`);
			return;
		}

		const montoPagadoUsd = Number((montoPagadoBs / tasaParaBs).toFixed(2));
		const montoEsperadoUsd = Number((montoEsperadoBs / tasaParaBs).toFixed(2));

		try {
			setGuardandoUltimoPagoInline(true);
			const formData = new FormData();
			formData.append('monto_pagado', montoPagadoUsd);
			formData.append('monto_pagado_bs', Number(montoPagadoBs.toFixed(2)));
			formData.append('monto_esperado_usd', montoEsperadoUsd);
			formData.append('monto_esperado_bs', Number(montoEsperadoBs.toFixed(2)));
			formData.append('fecha_pago', ultimoPagoDraft?.fecha_pago || getLocalInputDate());
			formData.append('metodo_pago', metodoNormalizado);
			formData.append('referencia', metodoRequiereReferencia(metodoNormalizado) ? referenciaNormalizada : '');
			formData.append('telefono_pago', telefonoPagoNormalizado);
			formData.append('cedula_titular', cedulaPagoNormalizada);
			formData.append('nota', String(ultimoPagoDraft?.nota || '').trim());
			formData.append('solicita_revision_recargo', ultimoPagoDraft?.solicita_revision_recargo ? 'true' : 'false');
			if (ultimoPagoComprobante) {
				formData.append('comprobante', ultimoPagoComprobante);
			}

			const res = await fetch(`${process.env.REACT_APP_API_URL}/api/pagos/${detallePago._id}`, {
				method: 'PATCH',
				headers: getAuthHeaders(),
				body: formData
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'No se pudo actualizar el pago');

			let mensualidadActualizada = mensualidadDetalle;
			if (mensualidadDetalle?._id) {
				const montoEsperadoActualMensualidad = Number(mensualidadDetalle?.monto_esperado);
				const montoEsperadoActualRedondeado = Number.isFinite(montoEsperadoActualMensualidad)
					? Number(montoEsperadoActualMensualidad.toFixed(2))
					: null;
				const montoEsperadoNuevoRedondeado = Number(montoEsperadoUsd.toFixed(2));
				const cambioMontoEsperado =
					montoEsperadoActualRedondeado === null ||
					Math.abs(montoEsperadoNuevoRedondeado - montoEsperadoActualRedondeado) >= 0.01;

				if (cambioMontoEsperado) {
					const resMens = await fetch(`${process.env.REACT_APP_API_URL}/api/mensualidades/${mensualidadDetalle._id}`, {
						method: 'PATCH',
						headers: {
							...getAuthHeaders(),
							'Content-Type': 'application/json'
						},
						body: JSON.stringify({
							monto_esperado: montoEsperadoNuevoRedondeado,
							nota: 'Ajuste de monto esperado desde detalle de ultimo pago (en Bs)'
						})
					});
					const dataMens = await resMens.json();
					if (!resMens.ok) throw new Error(dataMens?.error || 'No se pudo actualizar el monto esperado de la mensualidad');
					if (dataMens?.mensualidad) {
						mensualidadActualizada = { ...mensualidadDetalle, ...dataMens.mensualidad };
					}
				}
			}

			await cargarMensualidades();
			await actualizarDetalleMensualidad(mensualidadActualizada, true);
			setEditandoUltimoPagoInline(false);
			setUltimoPagoComprobante(null);
			setSuccessMessage('Pago actualizado correctamente');
		} catch (err) {
			setErrorMessage(err.message || 'No se pudo actualizar el pago');
		} finally {
			setGuardandoUltimoPagoInline(false);
		}
	};

	const solicitarRetiroRecargo = async () => {
		if (!mensualidadDetalle?._id || corrigiendoRecargo || confirmandoMensualidad || editorGrupoOpen) return;

		const montoBaseSinRecargo = Number(mensualidadDetalle?.monto_sin_recargo_usd);
		if (!Number.isFinite(montoBaseSinRecargo) || montoBaseSinRecargo < 0) {
			setErrorMessage('No hay un monto base valido para retirar el recargo.');
			return;
		}

		setRetiroRecargoGrupo(null);
		const grupoId = mensualidadDetalle?.pago_agrupado?.id || pagosDetalle.find((pago) => pago.id_pago_agrupado)?.id_pago_agrupado;
		if (!grupoId) {
			setConfirmarRetiroRecargoOpen(true);
			return;
		}
		try {
			setCorrigiendoRecargo(true);
			const res = await fetch(`${process.env.REACT_APP_API_URL}/api/pagos/agrupado/${grupoId}`, { headers: getAuthHeaders() });
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'No se pudo cargar el grupo');
			if (!data.transacciones_disponibles) throw new Error('El retiro seguro requiere MongoDB con transacciones.');
			if (!['En revision', 'Conciliado'].includes(data.pago?.estado)) throw new Error('El grupo ya no admite retiro de recargo.');
			const asignacion = data.asignaciones?.find((item) => String(item.id_mensualidad) === String(mensualidadDetalle._id));
			if (!asignacion) {
				throw new Error('La mensualidad ya no pertenece al grupo. Actualiza la vista.');
			}
			if (data.asignaciones.some((item) => !item.id_mensualidad || !item.version_mensualidad)) {
				throw new Error('Debes actualizar las versiones de todas las mensualidades del grupo.');
			}
			const recargos = data.asignaciones.filter((item) => Number(item.recargo_aplicado_usd) > 0);
			if (!recargos.length) throw new Error('El grupo ya no tiene recargos para retirar.');
			setRetiroRecargoGrupo({ ...data.pago, version: data.version, asignaciones: data.asignaciones, recargos });
			setConfirmarRetiroRecargoOpen(true);
		} catch (err) {
			setErrorMessage(err.message || 'No se pudo preparar el retiro del recargo');
		} finally {
			setCorrigiendoRecargo(false);
		}
	};

	const corregirRecargoDesdeDetalle = async () => {
		if (!mensualidadDetalle?._id || corrigiendoRecargo) return;

		const montoBaseSinRecargo = Number(mensualidadDetalle?.monto_sin_recargo_usd);
		if (!Number.isFinite(montoBaseSinRecargo) || montoBaseSinRecargo < 0) {
			setErrorMessage('No hay un monto base valido para retirar el recargo.');
			return;
		}

		try {
			setCorrigiendoRecargo(true);
			const grupoId = mensualidadDetalle?.pago_agrupado?.id || pagosDetalle.find((pago) => pago.id_pago_agrupado)?.id_pago_agrupado;
			if (grupoId && (!retiroRecargoGrupo || String(retiroRecargoGrupo._id) !== String(grupoId))) {
				throw new Error('Debes actualizar la confirmacion del retiro agrupado.');
			}
			const endpoint = grupoId
				? `${process.env.REACT_APP_API_URL}/api/pagos/agrupado/${grupoId}/retirar-recargos`
				: `${process.env.REACT_APP_API_URL}/api/mensualidades/${mensualidadDetalle._id}`;
			const res = await fetch(endpoint, {
				method: 'PATCH',
				headers: {
					...getAuthHeaders(),
					'Content-Type': 'application/json'
				},
				body: JSON.stringify(grupoId ? {
					version: retiroRecargoGrupo.version,
					mensualidades: retiroRecargoGrupo.asignaciones.map((item) => ({ id_mensualidad: item.id_mensualidad, version: item.version_mensualidad })),
					nota: 'Retiro administrativo de recargos de todas las atletas conservando la transferencia agrupada'
				} : {
					monto_esperado: Number(montoBaseSinRecargo.toFixed(2)),
					bloquear_recargo_automatico: true,
					nota: 'Correccion administrativa de recargo desde pago detalle'
				})
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'No se pudo retirar el recargo');

			await cargarMensualidades();
			const mensualidadActualizada = grupoId
				? data.mensualidades?.find((item) => String(item._id) === String(mensualidadDetalle._id))
				: data.mensualidad;
			await actualizarDetalleMensualidad({
				...mensualidadDetalle,
				...mensualidadActualizada,
				id_alumno: mensualidadActualizada?.id_alumno?._id
					? mensualidadActualizada.id_alumno
					: mensualidadDetalle.id_alumno,
				...(!grupoId ? { monto_esperado: Number(montoBaseSinRecargo.toFixed(2)) } : {})
			}, true);
			setSuccessMessage(grupoId
				? `Recargos retirados de ${data.atletas_actualizadas} atletas sin modificar la transferencia. Saldo a favor adicional total: ${simboloMonedaCobro}${formatMoney(data.saldo_a_favor_incrementado || 0)} ${monedaCobro}.`
				: 'Recargo retirado y mensualidad recalculada correctamente');
			setRetiroRecargoGrupo(null);
		} catch (err) {
			setErrorMessage(err.message || 'No se pudo retirar el recargo');
		} finally {
			setCorrigiendoRecargo(false);
		}
	};

	const confirmarRetiroRecargo = async () => {
		setConfirmarRetiroRecargoOpen(false);
		await corregirRecargoDesdeDetalle();
	};

	const handleVerComprobante = (url) => {
		if (!url) return;
		let finalUrl = url;
		if (!/^https?:\/\//i.test(url)) {
			finalUrl = `${process.env.REACT_APP_API_URL}${url.startsWith('/') ? '' : '/'}${url}`;
		}
		const extension = finalUrl.split('.').pop()?.toLowerCase() || '';
		setComprobanteTipo(extension);
		setComprobanteUrl(finalUrl);
		setComprobanteDialogOpen(true);
	};
	// Paginación
	const [pagina, setPagina] = useState(0);
	const [filasPorPagina, setFilasPorPagina] = useState(10);

	const handleChangePagina = (event, nuevaPagina) => {
		setPagina(nuevaPagina);
	};

	const handleChangeFilasPorPagina = (event) => {
		setFilasPorPagina(parseInt(event.target.value, 10));
		setPagina(0);
	};

	const solicitarEliminarPago = async (pago) => {
		if (!pago?._id || !hasPermission('mensualidades.manage') || cargandoGrupoEliminar || eliminandoPagoId) return;
		const grupoId = pago.id_pago_agrupado?._id || pago.id_pago_agrupado
			|| (String(pago._id) === String(detallePago?._id) ? mensualidadDetalle?.pago_agrupado?.id : '');
		setErrorEliminarPago('');
		setPagoAEliminar(grupoId ? { ...pago, id_pago_agrupado: grupoId } : pago);
		setConfirmarEliminarOpen(true);
		if (!grupoId) return;
		try {
			setCargandoGrupoEliminar(true);
			const res = await fetch(`${process.env.REACT_APP_API_URL}/api/pagos/agrupado/${grupoId}`, { headers: getAuthHeaders() });
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'No se pudo cargar el pago agrupado.');
			if (!data.transacciones_disponibles) throw new Error('La eliminacion agrupada requiere MongoDB con transacciones.');
			if (!['En revision', 'Conciliado'].includes(data.pago?.estado)) throw new Error('Solo se pueden eliminar pagos agrupados en revision o conciliados.');
			if (!data.version || !data.asignaciones?.length
				|| !data.asignaciones.some((item) => String(item.id_mensualidad) === String(mensualidadDetalle?._id))
				|| data.asignaciones.some((item) => !item.id_mensualidad || !item.version_mensualidad)) {
				throw new Error('Debes actualizar las versiones de todas las mensualidades del grupo.');
			}
			setPagoAEliminar({ ...pago, id_pago_agrupado: grupoId, grupo: data });
		} catch (err) {
			setErrorEliminarPago(err.message || 'No se pudo preparar la eliminacion agrupada.');
		} finally {
			setCargandoGrupoEliminar(false);
		}
	};

	const solicitarEliminarMensualidad = (mensualidad) => {
		if (!mensualidad?._id) return;
		setMensualidadAEliminar(mensualidad);
		setMotivoEliminacion('');
		setErrorEliminarMensualidad('');
		setConfirmarEliminarMensualidadOpen(true);
	};

	const cargarArchivoEliminadas = async (pagina = 1) => {
		setArchivoOpen(true);
		setArchivoLoading(true);
		setArchivoError('');
		try {
			const params = new URLSearchParams({ pagina: String(pagina) });
			if (sedeSeleccionada?._id) params.set('sede', sedeSeleccionada._id);
			if (filtroMes) params.set('mes', filtroMes);
			if (filtroAnio) params.set('anio', filtroAnio);
			const res = await fetch(`${process.env.REACT_APP_API_URL}/api/mensualidades/eliminadas?${params}`, { headers: getAuthHeaders() });
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'No se pudo cargar el archivo.');
			setArchivo(data);
		} catch (err) {
			setArchivoError(err.message || 'No se pudo cargar el archivo.');
		} finally {
			setArchivoLoading(false);
		}
	};

	const abrirModalEditarMensualidad = (mensualidad) => {
		if (!mensualidad?._id) return;
		setMensualidadAEditar(mensualidad);
		setEditarMontoBase(obtenerDesgloseRecargo(mensualidad).montoSinRecargo.toFixed(2));
		setEditarEstatus('sin_cambio');
		setEditarNota('');
		setModalEditarMensualidadOpen(true);
	};

	const cerrarModalEditarMensualidad = () => {
		if (guardandoEdicionMensualidad) return;
		setModalEditarMensualidadOpen(false);
		setMensualidadAEditar(null);
		setEditarMontoBase('');
		setEditarEstatus('sin_cambio');
		setEditarNota('');
	};

	const guardarEdicionMensualidad = async () => {
		if (!mensualidadAEditar?._id || guardandoEdicionMensualidad) return;

		const montoNumerico = Number(editarMontoBase);
		const notaNormalizada = String(editarNota || '').trim();
		if (!String(editarMontoBase).trim() || !Number.isFinite(montoNumerico) || montoNumerico < 0) {
			setErrorMessage('Ingresa un monto base válido.');
			return;
		}

		if (!notaNormalizada) {
			setErrorMessage('Debes escribir una nota con el motivo del cambio.');
			return;
		}

		const payload = {
			monto_sin_recargo_usd: Number(montoNumerico.toFixed(2)),
			nota: notaNormalizada
		};
		if (editarEstatus === 'exonerado') {
			payload.estatus = 'Exonerado';
		}

		try {
			setGuardandoEdicionMensualidad(true);
			const res = await fetch(`${process.env.REACT_APP_API_URL}/api/mensualidades/${mensualidadAEditar._id}`, {
				method: 'PATCH',
				headers: {
					...getAuthHeaders(),
					'Content-Type': 'application/json'
				},
				body: JSON.stringify(payload)
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'No se pudo editar la mensualidad');

			setModalEditarMensualidadOpen(false);
			setMensualidadAEditar(null);
			setEditarMontoBase('');
			setEditarEstatus('sin_cambio');
			setEditarNota('');
			await cargarMensualidades();
			if (mensualidadDetalle?._id === mensualidadAEditar._id) {
				await actualizarDetalleMensualidad({ ...mensualidadDetalle, ...data?.mensualidad }, true);
			}
			setSuccessMessage(data?.message || 'Mensualidad actualizada correctamente');
		} catch (err) {
			setErrorMessage(err.message || 'No se pudo editar la mensualidad');
		} finally {
			setGuardandoEdicionMensualidad(false);
		}
	};

	const eliminarMensualidad = async () => {
		if (!mensualidadAEliminar?._id || eliminandoMensualidadId) return;
		if (!motivoEliminacion.trim()) {
			setErrorEliminarMensualidad('Escribe el motivo de la eliminaci\u00f3n.');
			return;
		}

		try {
			setEliminandoMensualidadId(mensualidadAEliminar._id);
			setErrorEliminarMensualidad('');
			const res = await fetch(`${process.env.REACT_APP_API_URL}/api/mensualidades/${mensualidadAEliminar._id}`, {
				method: 'DELETE',
				headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
				body: JSON.stringify({ motivo: motivoEliminacion.trim() })
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'Error al eliminar mensualidad');

			if (mensualidadDetalle?._id === mensualidadAEliminar._id) {
				setModalDetalle(false);
				setMensualidadDetalle(null);
				setDetallePago(null);
				setPagosDetalle([]);
			}

			setConfirmarEliminarMensualidadOpen(false);
			setMensualidadAEliminar(null);
			await cargarMensualidades();
			setSuccessMessage('Mensualidad eliminada definitivamente. Registro guardado en el archivo.');
		} catch (err) {
			setErrorEliminarMensualidad(err.message || 'Error al eliminar mensualidad');
		} finally {
			setEliminandoMensualidadId('');
		}
	};

	const eliminarPago = async () => {
		if (!pagoAEliminar?._id || !mensualidadDetalle?._id || cargandoGrupoEliminar || eliminandoPagoId
			|| (pagoAEliminar.id_pago_agrupado && !pagoAEliminar.grupo)) return;

		try {
			setEliminandoPagoId(pagoAEliminar._id);
			setErrorEliminarPago('');
			const grupo = pagoAEliminar.grupo;
			const ruta = grupo ? `agrupado/${grupo.pago._id}` : pagoAEliminar._id;
			const res = await fetch(`${process.env.REACT_APP_API_URL}/api/pagos/${ruta}`, {
				method: 'DELETE',
				headers: grupo ? { ...getAuthHeaders(), 'Content-Type': 'application/json' } : getAuthHeaders(),
				...(grupo ? { body: JSON.stringify({ version: grupo.version,
					mensualidades: grupo.asignaciones.map((item) => ({ id_mensualidad: item.id_mensualidad, version: item.version_mensualidad })) }) } : {})
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'Error al eliminar pago');
			setConfirmarEliminarOpen(false);
			setPagoAEliminar(null);
			if (grupo) setModalDetalle(false);
			await cargarMensualidades();
			if (!grupo) await actualizarDetalleMensualidad(mensualidadDetalle, true);
			setSuccessMessage(grupo ? 'Pago agrupado eliminado para todos los atletas.' : 'Pago eliminado correctamente');
		} catch (err) {
			setErrorEliminarPago(err.message || 'Error al eliminar pago');
		} finally {
			setEliminandoPagoId('');
		}
	};

	const registrarPago = async () => {
		if (guardandoPago) return;
		if (puedeGestionarMensualidades && requiereTasaPago && (cargandoTasaPago || !tasaConversionPagoValida || errorTasaPago)) {
			setErrorMessage(errorTasaPago || 'Espera una tasa valida para registrar el pago.');
			return;
		}
		// Validar numero de digitos de referencia
		if (!referenciaPagoValida(referencia, metodoPago)) {
			setErrorRef(esMetodoPagoAdicional(metodoPago) ? 'Ingresa una referencia valida (3 a 100 caracteres).' : 'Debes ingresar al menos 6 dígitos de la referencia');
			return;
		}
		const esMensualidadAbono = String(pagoInfo?.estatus || '').toLowerCase() === 'abono';
		const habilitarCuotas = puedeGestionarMensualidades || pagoInfo?.id_alumno?.habilitar_pago_cuotas === true || esMensualidadAbono;
		const permiteSobrepagoAdelantado = puedeGestionarMensualidades;
		const montoEsperado = Number(pagoInfo?.monto_esperado) || 0;
		const montoToPay = habilitarCuotas ? montoPagoEnDivisa : montoEsperado;
		const tasaParaTolerancia = Number(tasaPagoHistorica || tasaBCV) || 0;
		const toleranciaUsd = tasaParaTolerancia > 0 ? (5 / tasaParaTolerancia) : 0;
		if (!Number.isFinite(montoToPay) || montoToPay <= 0) {
			alert('Monto a pagar inválido');
			return;
		}
		if (!permiteSobrepagoAdelantado && (montoToPay - (Number(montoPendiente) || 0)) > toleranciaUsd) {
			alert('El monto excede el saldo pendiente');
			return;
		}
		setErrorRef('');
		try {
			setGuardandoPago(true);
			const formData = new FormData();
			const montoEsperadoUsd = (() => {
				const esperadoDesdeEdicion = Number(pagoEnEdicion?.monto_esperado_usd);
				if (Number.isFinite(esperadoDesdeEdicion) && esperadoDesdeEdicion > 0) {
					return esperadoDesdeEdicion;
				}

				if (habilitarCuotas) {
					const pendienteActual = Number(montoPendiente) || 0;
					if (pendienteActual > 0) return pendienteActual;
				}

				return Number(pagoInfo?.monto_esperado) || 0;
			})();
			const montoEsperadoBs = montoEsperadoUsd * (tasaPagoHistorica || tasaBCV);
			if (!pagoEnEdicion) {
				formData.append('id_mensualidad', pagoInfo._id);
				if (puedeGestionarMensualidades) formData.append('credito_a_aplicar', '0');
			}
			formData.append('monto_pagado', montoToPay);
			if (!esMetodoPagoAdicional(metodoPago)) {
				formData.append('monto_pagado_bs', (habilitarCuotas ? montoPagoEnBs : montoToPay * tasaPagoActiva).toFixed(2));
			} else if (pagoEnEdicion) {
				formData.append('monto_pagado_bs', '');
			}
			if (montoEsperadoUsd > 0) {
				formData.append('monto_esperado_usd', montoEsperadoUsd.toFixed(2));
			}
			if (!esMetodoPagoAdicional(metodoPago) && Number.isFinite(montoEsperadoBs) && montoEsperadoBs > 0) {
				formData.append('monto_esperado_bs', montoEsperadoBs.toFixed(2));
			}
			formData.append('fecha_pago', fechaPago);
			const metodoPagoNormalizado = normalizeMetodoPago(metodoPago);
			formData.append('metodo_pago', metodoPagoNormalizado);
			if (metodoRequiereReferencia(metodoPago)) {
				formData.append('referencia', referencia);
			} else {
				formData.append('referencia', '');
			}
			if (!puedeGestionarMensualidades || pagoEnEdicion) {
				formData.append(
					'telefono_pago',
					metodoPagoNormalizado === 'Efectivo' || esMetodoPagoAdicional(metodoPagoNormalizado)
						? ''
						: String(telefonoPago || '').replace(/[^0-9]/g, '').slice(-10)
				);
			}
			formData.append('nota', String(notaPago || '').trim());
			formData.append('solicita_revision_recargo', solicitaRevisionRecargo ? 'true' : 'false');
			if (comprobante) {
				formData.append('comprobante', comprobante);
			}
			if (pagoEnEdicion && quitarComprobanteActual && !comprobante) {
				formData.append('eliminar_comprobante', 'true');
			}
			const resPago = await fetch(`${process.env.REACT_APP_API_URL}/api/pagos${pagoEnEdicion ? `/${pagoEnEdicion._id}` : ''}`, {
				method: pagoEnEdicion ? 'PATCH' : 'POST',
				headers: getAuthHeaders(),
				body: formData
			});
			const dataPago = await resPago.json();
			if (!resPago.ok) throw new Error(dataPago?.error || `Error al ${pagoEnEdicion ? 'actualizar' : 'registrar'} pago`);
			resetPagoForm();
			await cargarMensualidades();
			if (mensualidadDetalle?._id === pagoInfo._id) {
				await actualizarDetalleMensualidad(mensualidadDetalle, true);
			}
			setSuccessMessage(pagoEnEdicion ? 'Pago actualizado correctamente' : 'Pago registrado correctamente');
		} catch (err) {
			alert(err.message || `Error al ${pagoEnEdicion ? 'actualizar' : 'registrar'} pago`);
		} finally {
			setGuardandoPago(false);
		}
	};

	const tasaBCV = dolar?.promedio || 0;
	const tasaPagoActiva = tasaPagoHistorica || tasaBCV;
	const tasaConversionPagoValida = Number.isFinite(Number(tasaPagoActiva)) && Number(tasaPagoActiva) > 0;
	const montoPagoEnDivisa = montoPago.moneda === 'BS'
		? (tasaConversionPagoValida ? Number(montoPago.valor) / Number(tasaPagoActiva) : NaN)
		: Number(montoPago.valor);
	const montoPagoEnBs = montoPago.moneda === 'BS'
		? Number(montoPago.valor)
		: (tasaConversionPagoValida ? Number(montoPago.valor) * Number(tasaPagoActiva) : NaN);
	const requiereTasaPago = !esMetodoPagoAdicional(metodoPago) || montoPago.moneda === 'BS' || monedaMontoPago === 'BS';
	const formatMoney = (value) => {
		if (value === null || value === undefined || Number.isNaN(Number(value))) return '-';
		return Number(value).toFixed(2);
	};
	const montoPagoVisible = montoPago.moneda === monedaMontoPago || montoPago.valor === ''
		? montoPago.valor
		: formatMoney(monedaMontoPago === 'BS' ? montoPagoEnBs : montoPagoEnDivisa);

	const formatTelefonoPago = React.useCallback((value) => {
		const digits = String(value || '').replace(/\D/g, '');
		if (!digits) return '';
		return digits.length >= 10 ? digits.slice(-10) : digits;
	}, []);

	const getTelefonoPagoDesdeRegistro = React.useCallback((registro) => {
		if (!registro) return '';
		return formatTelefonoPago(
			registro?.telefono_pago
			?? registro?.telefonoPago
			?? registro?.telefono
			?? registro?.telefono_de_pago
			?? ''
		);
	}, [formatTelefonoPago]);

	const formatCedulaPago = React.useCallback((value) => {
		const raw = String(value || '').trim().toUpperCase();
		if (!raw) return '';

		const match = raw.match(/^([VEJG])\s*[-:]?\s*(\d+)$/i);
		if (match) {
			return `${match[1].toUpperCase()}-${match[2]}`;
		}

		const digits = raw.replace(/\D/g, '');
		if (!digits) return '';
		return `V-${digits}`;
	}, []);

	const getCedulaPagoDesdeRegistro = React.useCallback((registro) => {
		if (!registro) return '';
		return formatCedulaPago(
			registro?.cedula_titular
			?? registro?.cedulaTitular
			?? registro?.cedula_pago
			?? registro?.cedulaPago
			?? ''
		);
	}, [formatCedulaPago]);

	const formatFechaBonita = (value) => {
		if (!value) return '-';

		const raw = String(value).trim();
		const matchIso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);

		let fecha;
		if (matchIso) {
			const year = Number(matchIso[1]);
			const month = Number(matchIso[2]);
			const day = Number(matchIso[3]);
			fecha = new Date(year, month - 1, day);
		} else {
			fecha = new Date(value);
		}

		if (Number.isNaN(fecha.getTime())) return '-';
		return fecha.toLocaleDateString('es-ES', {
			day: '2-digit',
			month: 'short',
			year: 'numeric'
		});
	};

	const formatFechaBonitaCaracas = (value) => {
		if (!value) return '-';
		const fecha = new Date(value);
		if (Number.isNaN(fecha.getTime())) return '-';
		return fecha.toLocaleDateString('es-VE', {
			day: '2-digit',
			month: 'short',
			year: 'numeric',
			timeZone: 'America/Caracas'
		});
	};

	const formatTasaAplicada = (pago) => {
		const montoUsd = Number(pago?.monto_pagado);
		const montoBs = Number(pago?.monto_pagado_bs);
		if (!montoUsd || Number.isNaN(montoUsd) || !montoBs || Number.isNaN(montoBs)) {
			return '-';
		}
		return `${formatMoney(montoBs / montoUsd)} Bs/${monedaCobro}`;
	};

	const existeAjusteManualMontoEsperadoBs = (pago, fallbackMontoUsd = null) => {
		const montoEsperadoBs = Number(pago?.monto_esperado_bs);
		if (!Number.isFinite(montoEsperadoBs) || montoEsperadoBs <= 0) return false;

		const montoEsperadoUsdPago = Number(pago?.monto_esperado_usd);
		const montoEsperadoUsd = Number.isFinite(montoEsperadoUsdPago) && montoEsperadoUsdPago > 0
			? montoEsperadoUsdPago
			: Number(fallbackMontoUsd);

		const montoPagadoUsd = Number(pago?.monto_pagado);
		const montoPagadoBs = Number(pago?.monto_pagado_bs);
		const tasaAplicada = (Number.isFinite(montoPagadoUsd) && montoPagadoUsd > 0 && Number.isFinite(montoPagadoBs) && montoPagadoBs > 0)
			? (montoPagadoBs / montoPagadoUsd)
			: null;

		if (!Number.isFinite(montoEsperadoUsd) || montoEsperadoUsd <= 0 || !Number.isFinite(tasaAplicada) || tasaAplicada <= 0) {
			return false;
		}

		const montoEsperadoCalculadoBs = montoEsperadoUsd * tasaAplicada;
		return Math.abs(montoEsperadoCalculadoBs - montoEsperadoBs) > 0.1;
	};

	const formatMontoEsperadoPago = (pago, fallbackMontoUsd = null, preferirMontoActual = false) => {
		const formatMontoMonedaCobro = (value) => `${simboloMonedaCobro}${formatMoney(value)} ${monedaCobro}`;

		if (preferirMontoActual) {
			const montoEsperadoPagoBs = Number(pago?.monto_esperado_bs);
			const montoEsperadoPagoUsd = Number(pago?.monto_esperado_usd);
			const montoActualUsd = Number(fallbackMontoUsd);
			const montoEsperadoCambio = Number.isFinite(montoActualUsd)
				&& montoActualUsd >= 0
				&& Number.isFinite(montoEsperadoPagoUsd)
				&& Math.abs(montoActualUsd - montoEsperadoPagoUsd) > 0.01;

			if (montoEsperadoCambio) {
				const montoPagoUsd = Number(pago?.monto_pagado);
				const montoPagoBs = Number(pago?.monto_pagado_bs);
				const tasaAplicada = (Number.isFinite(montoPagoUsd) && montoPagoUsd > 0 && Number.isFinite(montoPagoBs) && montoPagoBs > 0)
					? (montoPagoBs / montoPagoUsd)
					: null;

				if (Number.isFinite(tasaAplicada) && tasaAplicada > 0) {
					const montoActualBs = montoActualUsd * tasaAplicada;
					return `Bs ${formatMoney(montoActualBs)} / ${formatMontoMonedaCobro(montoActualUsd)}`;
				}

				return formatMontoMonedaCobro(montoActualUsd);
			}

			if (Number.isFinite(montoEsperadoPagoBs) && montoEsperadoPagoBs > 0 && Number.isFinite(montoEsperadoPagoUsd) && montoEsperadoPagoUsd > 0) {
				return `Bs ${formatMoney(montoEsperadoPagoBs)} / ${formatMontoMonedaCobro(montoEsperadoPagoUsd)}`;
			}

			if (Number.isFinite(montoEsperadoPagoBs) && montoEsperadoPagoBs > 0) {
				return `Bs ${formatMoney(montoEsperadoPagoBs)}`;
			}

			if (Number.isFinite(montoActualUsd) && montoActualUsd >= 0) {
				const montoPagoUsd = Number(pago?.monto_pagado);
				const montoPagoBs = Number(pago?.monto_pagado_bs);
				const tasaAplicada = (Number.isFinite(montoPagoUsd) && montoPagoUsd > 0 && Number.isFinite(montoPagoBs) && montoPagoBs > 0)
					? (montoPagoBs / montoPagoUsd)
					: null;

				if (Number.isFinite(tasaAplicada) && tasaAplicada > 0) {
					const montoActualBs = montoActualUsd * tasaAplicada;
					return `Bs ${formatMoney(montoActualBs)} / ${formatMontoMonedaCobro(montoActualUsd)}`;
				}

				return formatMontoMonedaCobro(montoActualUsd);
			}
		}

		const montoBs = Number(pago?.monto_esperado_bs);
		const montoUsd = Number.isFinite(Number(pago?.monto_esperado_usd))
			? Number(pago?.monto_esperado_usd)
			: Number(fallbackMontoUsd);

		if (Number.isFinite(montoBs) && montoBs > 0 && Number.isFinite(montoUsd) && montoUsd > 0) {
			return `Bs ${formatMoney(montoBs)} / ${formatMontoMonedaCobro(montoUsd)}`;
		}

		if (Number.isFinite(montoBs) && montoBs > 0) {
			return `Bs ${formatMoney(montoBs)}`;
		}

		if (Number.isFinite(montoUsd) && montoUsd > 0) {
			return formatMontoMonedaCobro(montoUsd);
		}

		return '-';
	};

	const formatMontoConBs = (pago) => {
		const montoUsd = formatMoney(pago?.monto_original_usd ?? pago?.monto_pagado);
		const montoBs = pago?.monto_original_bs ?? pago?.monto_pagado_bs;
		if (montoBs === null || montoBs === undefined || Number.isNaN(Number(montoBs))) {
			return `${simboloMonedaCobro}${montoUsd} ${monedaCobro}`;
		}
		return `Bs ${formatMoney(montoBs)} / ${simboloMonedaCobro}${montoUsd} ${monedaCobro}`;
	};

	const formatMontoAplicado = (pago) => {
		const montoOriginal = Number(pago?.monto_original_usd);
		const montoAplicado = Number(pago?.monto_aplicado_usd ?? pago?.monto_pagado);
		if (!Number.isFinite(montoOriginal) || !Number.isFinite(montoAplicado) || Math.abs(montoOriginal - montoAplicado) < 0.01) {
			return '';
		}
		return `Aplicado a esta mensualidad: ${simboloMonedaCobro}${formatMoney(montoAplicado)} ${monedaCobro}`;
	};

	const formatRegistradoPorPago = (pago) => {
		const origenRaw = String(pago?.registrado_por?.origen || '').trim().toLowerCase();
		if (origenRaw === 'admin_portal') return 'Portal admin';
		if (origenRaw === 'usuario_portal') return 'Portal usuario';
		return 'No disponible';
	};

	const obtenerDesgloseRecargo = (mensualidad) => {
		if (!mensualidad) return null;

		const montoConRecargoRaw = Number(mensualidad?.monto_con_recargo_usd);
		const montoEsperadoRaw = Number(mensualidad?.monto_esperado);
		const montoSinRecargoRaw = Number(mensualidad?.monto_sin_recargo_usd);
		const recargoRaw = Number(mensualidad?.recargo_aplicado_usd);

		const recargoAplicado = Number.isFinite(recargoRaw) ? Math.max(0, recargoRaw) : 0;
		const montoEsperado = Number.isFinite(montoEsperadoRaw) ? montoEsperadoRaw : null;
		const totalConRecargo = Number.isFinite(montoEsperado)
			? montoEsperado
			: ((Number.isFinite(montoConRecargoRaw) && montoConRecargoRaw >= 0) ? montoConRecargoRaw : null);

		const montoSinRecargo = Number.isFinite(totalConRecargo)
			? Math.max(0, totalConRecargo - recargoAplicado)
			: ((Number.isFinite(montoSinRecargoRaw) && montoSinRecargoRaw >= 0) ? montoSinRecargoRaw : null);

		if (!Number.isFinite(totalConRecargo) && !Number.isFinite(montoSinRecargo)) {
			return null;
		}

		return {
			montoSinRecargo: Number.isFinite(montoSinRecargo) ? montoSinRecargo : 0,
			recargoAplicado,
			totalConRecargo: Number.isFinite(totalConRecargo)
				? totalConRecargo
				: ((Number.isFinite(montoSinRecargo) ? montoSinRecargo : 0) + recargoAplicado)
		};
	};

	const obtenerMontoInscripcionVisual = (mensualidad) => {
		const montoInscripcion = Number(mensualidad?.monto_inscripcion);
		if (Number.isFinite(montoInscripcion) && montoInscripcion > 0) {
			return montoInscripcion;
		}

		const montoReingreso = Number(mensualidad?.monto_reingreso);
		if (Number.isFinite(montoReingreso) && montoReingreso > 0) {
			return montoReingreso;
		}

		return 0;
	};

	const obtenerMontoMensualidadVisual = (mensualidad) => {
		const montoPrimeraMensualidad = Number(mensualidad?.monto_primera_mensualidad);
		if (Number.isFinite(montoPrimeraMensualidad) && montoPrimeraMensualidad >= 0) {
			return montoPrimeraMensualidad;
		}

		const montoMensualidadReingreso = Number(mensualidad?.monto_mensualidad_reingreso);
		if (Number.isFinite(montoMensualidadReingreso) && montoMensualidadReingreso >= 0) {
			return montoMensualidadReingreso;
		}

		const montoConRecargo = mensualidad?.monto_con_recargo_usd;
		const aplicaRecargo = mensualidad?.aplica_recargo === true || Number(mensualidad?.recargo_aplicado_usd) > 0;
		if (
			aplicaRecargo &&
			montoConRecargo !== undefined &&
			montoConRecargo !== null &&
			!Number.isNaN(Number(montoConRecargo))
		) {
			return Number(montoConRecargo);
		}

		const montoEsperado = mensualidad?.monto_esperado;
		if (montoEsperado !== undefined && montoEsperado !== null && !Number.isNaN(Number(montoEsperado))) {
			return Number(montoEsperado);
		}

		return 0;
	};

	const obtenerMontoTablaMensualidad = (mensualidad) => (
		esVistaInscripciones
			? obtenerMontoInscripcionVisual(mensualidad)
			: obtenerMontoMensualidadVisual(mensualidad)
	);

	const esPagoMixtoMensualidad = (mensualidad) => (
		obtenerMontoInscripcionVisual(mensualidad) > 0 && obtenerMontoMensualidadVisual(mensualidad) > 0
	);

	const obtenerBaseMensualInscripcion = (mensualidad) => {
		const importe = Number(mensualidad?.monto_inscripcion) > 0
			? mensualidad?.monto_primera_mensualidad
			: mensualidad?.monto_mensualidad_reingreso;
		if (importe === null || importe === undefined || importe === '') return null;
		const numero = Number(importe);
		return Number.isFinite(numero) && numero >= 0 ? numero : null;
	};

	const renderEstatusChip = (estatusRaw) => <EstadoPagoChip estado={estatusRaw} />;

	const renderEstadoMensualidad = (mensualidad) => {
		const pagoAgrupado = mensualidad?.pago_agrupado;
		if (!pagoAgrupado?.codigo) return renderEstatusChip(mensualidad?.estatus);

		const cantidadAtletas = Number(pagoAgrupado.cantidad_atletas) || 0;
		const total = Number(pagoAgrupado.monto_total) || 0;
		const resumen = `Pago agrupado de ${cantidadAtletas} atletas por ${simboloMonedaCobro}${formatMoney(total)}. Código ${pagoAgrupado.codigo}.`;

		return (
			<Box sx={{ display: 'grid', justifyItems: 'start', gap: 0.65 }}>
				{renderEstatusChip(mensualidad?.estatus)}
				<Tooltip title={resumen} arrow>
					<Chip
						size="small"
						icon={<PaymentsIcon />}
						label="Pago agrupado"
						variant="outlined"
						sx={{
							height: 23,
							borderColor: '#c7d2fe',
							bgcolor: '#f5f7ff',
							color: '#3730a3',
							fontSize: 10.5,
							fontWeight: 800,
							'& .MuiChip-icon': { color: '#4f46e5', fontSize: 15 }
						}}
					/>
				</Tooltip>
			</Box>
		);
	};

	const obtenerEstadoAlumnoVisual = (alumno) => {
		const esBaja = esAlumnoDeBajaMensualidad({ id_alumno: alumno });

		return {
			esBaja,
			label: esBaja ? 'Baja' : 'Activo',
			color: esBaja ? '#ef4444' : '#22c55e',
			borderColor: esBaja ? '#fecdd3' : '#bbf7d0'
		};
	};

	const renderEtiquetasAlumno = (alumno) => {
		const etiquetas = Array.isArray(alumno?.etiquetas)
			? alumno.etiquetas.filter((etiqueta) => String(etiqueta || '').trim().length > 0)
			: [];

		if (etiquetas.length === 0) {
			return <Typography sx={{ fontSize: 12, color: '#94a3b8' }}>-</Typography>;
		}

		const visibles = etiquetas.slice(0, 2);
		const restantes = etiquetas.length - visibles.length;

		return (
			<Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
				{visibles.map((etiqueta, index) => (
					<Chip
						key={`${etiqueta}-${index}`}
						label={etiqueta}
						size="small"
						sx={{ bgcolor: '#eef2ff', color: '#3730a3', fontWeight: 700, maxWidth: 130 }}
					/>
				))}
				{restantes > 0 && (
					<Chip
						label={`+${restantes}`}
						size="small"
						sx={{ bgcolor: '#fdfdfd', color: '#475569', fontWeight: 700 }}
					/>
				)}
			</Box>
		);
	};

	const inputSx = {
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

	const actionIconButtonSx = {
		color: '#6b7280',
		bgcolor: '#fdfdfd',
		'&:hover': { bgcolor: '#e2e8f0' }
	};

	const obtenerNombreRepresentanteMensualidad = (mensualidad) => {
		const representante = mensualidad?.id_alumno?.representante;
		if (!representante) return 'Sin representante';
		if (typeof representante === 'string') return representante;
		const nombre = `${representante?.nombres || ''} ${representante?.apellidos || ''}`.trim();
		return nombre || 'Sin representante';
	};

	const obtenerNombreAlumnoMensualidad = (mensualidad) => {
		const alumno = mensualidad?.id_alumno;
		if (!alumno) return '-';
		const nombre = `${alumno?.nombres || ''} ${alumno?.apellidos || ''}`.trim();
		return nombre || '-';
	};

	const normalizarNombreArchivo = (valor) => String(valor || '')
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/\s+/g, '_');

	const estilosEstadoExcel = {
		pagado: { bg: '#dff7ea', color: '#0f7a4a' },
		pendiente: { bg: '#fff3dc', color: '#b45309' },
		retrasado: { bg: '#ffe1e6', color: '#d32f2f' },
		insolvente: { bg: '#ffe1e6', color: '#d32f2f' },
		exonerado: { bg: '#e3f2fd', color: '#0288d1' },
		becado: { bg: '#e0f2fe', color: '#0284c7' },
		abono: { bg: '#efe9e7', color: '#6d4c41' },
		'en revision': { bg: '#fff6cc', color: '#b45309' }
	};

	const exportarExcelSeleccionado = async () => {
		if (!opcionesExportExcel.incluirNombreAtleta && !opcionesExportExcel.incluirNombreRepresentante) {
			alert('Selecciona al menos una columna de nombre para exportar.');
			return;
		}

		const fuente = Array.isArray(mensualidades) ? mensualidades : [];
		if (fuente.length === 0) {
			alert('No hay datos para exportar.');
			return;
		}

		const nombreSede = normalizarNombreArchivo(sedeSeleccionada?.nombre || 'sede');
		const nombreMes = filtroMes ? normalizarNombreArchivo(meses[Number(filtroMes) - 1] || 'mes') : 'todos_los_meses';
		const exportaTodo = Array.isArray(mensualidadesBD)
			&& mensualidadesBD.length > 0
			&& fuente.length === mensualidadesBD.length;
		const scopeSuffix = exportaTodo ? 'todos' : 'filtrados';

		const nombreColumnas = [];
		if (opcionesExportExcel.incluirNombreAtleta) nombreColumnas.push('Alumno');
		if (opcionesExportExcel.incluirNombreRepresentante) nombreColumnas.push('Representante');

		const fuenteOrdenada = fuente.map((m) => {
			const fecha = String(m.estatus || '').toLowerCase() === 'pagado'
				? m.fecha_ultimo_pago || m.fecha_pago
				: null;
			return { mensualidad: m, fecha, orden: parsePagoDate(fecha) || Infinity };
		}).sort((a, b) => a.orden === b.orden ? 0 : a.orden - b.orden);

		let resumenesInvalidos = 0;
		let saldosInvalidos = 0;
		const rows = fuenteOrdenada.map(({ mensualidad: m, fecha }) => {
			const resumen = obtenerResumenFinancieroMensualidad(m);
			if (resumen.error) resumenesInvalidos += 1;
			if (resumen.advertenciaSaldo) saldosInvalidos += 1;
			const cuotaMixta = obtenerMontoInscripcionVisual(m) > 0;
			const importeConcepto = esVistaInscripciones
				? obtenerMontoInscripcionVisual(m) : obtenerBaseMensualInscripcion(m);
			const importeExportado = cuotaMixta
				? resumen.error ? 'No disponible' : importeConcepto ?? 'No disponible'
				: null;
			const row = {
				Categoria: m.id_alumno?.categoria || '-',
				Sede: m.id_alumno?.sede?.nombre || '-',
				Mes: meses[(m.mes || 1) - 1],
				Anio: m.anio || '-',
				'Monto base': cuotaMixta ? importeExportado : resumen.montoBase ?? 'No disponible',
				Recargo: cuotaMixta ? 'Consultar detalle' : resumen.recargo ?? 'No disponible',
				'Total generado': cuotaMixta ? importeExportado : resumen.totalGenerado ?? 'No disponible',
				'Saldo a favor aplicado': cuotaMixta ? 'Consultar detalle' : resumen.creditoAplicado ?? 'No disponible',
				'Monto a pagar': cuotaMixta ? importeExportado : resumen.importeNeto ?? 'No disponible',
				Estado: m.estatus || '-',
				'Fecha de pago': fecha ? formatFechaBonita(fecha) : ''
			};

			if (opcionesExportExcel.incluirNombreAtleta) {
				row.Alumno = obtenerNombreAlumnoMensualidad(m);
			}
			if (opcionesExportExcel.incluirNombreRepresentante) {
				row.Representante = obtenerNombreRepresentanteMensualidad(m);
			}

			return row;
		});

		if (resumenesInvalidos > 0) {
			alert(`No se pudieron calcular los importes de ${resumenesInvalidos} mensualidad(es). Apareceran como "No disponible" en el Excel.`);
		}
		if (saldosInvalidos > 0) {
			alert(`${saldosInvalidos} mensualidad(es) tienen saldo a favor disponible negativo. Revisa sus movimientos; los importes de la cuota se exportarán con normalidad.`);
		}

		const headers = [
			...nombreColumnas,
			'Categoria',
			'Sede',
			'Mes',
			'Anio',
			'Monto base',
			'Recargo',
			'Total generado',
			'Saldo a favor aplicado',
			'Monto a pagar',
			'Estado',
			'Fecha de pago'
		];

		const nombreCampos = opcionesExportExcel.incluirNombreAtleta && opcionesExportExcel.incluirNombreRepresentante
			? 'atleta_representante'
			: (opcionesExportExcel.incluirNombreAtleta ? 'atleta' : 'representante');

		await exportToExcel(
			rows,
			`mensualidades_${scopeSuffix}_${nombreCampos}_${nombreMes}_${nombreSede}.xlsx`,
			headers,
			{
				statusColumnName: 'Estado',
				statusStyleMap: estilosEstadoExcel,
				numberColumns: ['Monto base', 'Recargo', 'Total generado', 'Saldo a favor aplicado', 'Monto a pagar'],
				numberFormat: '#,##0.00'
			}
		);

		setModalExportExcelOpen(false);
	};

	const aplicarAjusteSede = async () => {
		if (!sedeSeleccionada?._id) {
			alert('Selecciona una sede antes de aplicar el ajuste.');
			return;
		}

		const nuevoMonto = Number(ajusteNuevoMonto);
		const anio = Number(ajusteAnio);

		if (!filtroMes) {
			alert('Selecciona el mes que vas a ajustar.');
			return;
		}

		if (Number.isNaN(nuevoMonto) || nuevoMonto < 0) {
			alert('Ingresa un monto válido para la sede.');
			return;
		}

		if (Number.isNaN(anio) || anio < 2000) {
			alert('Ingresa un año válido.');
			return;
		}

		if (!ajusteDescripcion.trim()) {
			alert('Ingresa el motivo del ajuste.');
			return;
		}

		if ((previewAjuste?.mensualidades_actualizables || 0) <= 0) {
			alert('No hay mensualidades aplicables para este ajuste con los datos indicados.');
			return;
		}

		try {
			setAplicandoAjuste(true);
			setResumenAjusteSede(null);
			const res = await fetch(`${process.env.REACT_APP_API_URL}/api/mensualidades/ajuste-sede`, {
				method: 'POST',
				headers: {
					...getAuthHeaders(),
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					id_sede: sedeSeleccionada._id,
					mes: Number(filtroMes),
					anio,
					nuevo_monto: nuevoMonto,
					descripcion: ajusteDescripcion.trim(),
					tipo: tipoAjusteSede
				})
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'No se pudo aplicar el ajuste');
			const resumen = data?.resumen_ajuste || {
				procesadas_total: (data?.mensualidades_actualizadas || 0) + (data?.mensualidades_omitidas || 0),
				correctas: data?.mensualidades_actualizadas || 0,
				omitidas_total: data?.mensualidades_omitidas || 0,
				omitidas_no_aplicables: data?.mensualidades_omitidas_no_aplicables || 0,
				omitidas_conflicto_saldo: data?.mensualidades_omitidas_conflicto_saldo || 0,
				omitidas_detalle: Array.isArray(data?.mensualidades_omitidas_detalle)
					? data.mensualidades_omitidas_detalle
					: []
			};
			setResumenAjusteSede(resumen);
			await cargarMensualidades();
			setSuccessMessage(
				`Ajuste aplicado: ${resumen.correctas || 0} correctas, ${resumen.omitidas_total || 0} omitidas y ${data.alumnos_con_saldo_a_favor || 0} alumnos con saldo a favor.`
			);
		} catch (err) {
			alert(err.message || 'No se pudo aplicar el ajuste');
		} finally {
			setAplicandoAjuste(false);
		}
	};

	const mensualidadesPaginadas = mensualidades.slice(pagina * filasPorPagina, pagina * filasPorPagina + filasPorPagina);
	const tituloVerDetalle = esVistaInscripciones ? 'Ver detalle mixto' : 'Ver detalle';
	const desgloseRecargoDetalle = obtenerDesgloseRecargo(mensualidadDetalle);
	const resumenFinancieroDetalle = obtenerResumenFinancieroMensualidad(mensualidadDetalle,
		cargandoPagosDetalle || errorPagosDetalle ? undefined : pagosDetalle);
	const cuotaInicialDetalle = mensualidadDetalle?.es_inscripcion === true
		|| ['inscripcion', 'reingreso'].includes(mensualidadDetalle?.tipo_registro_inicial)
		|| obtenerMontoInscripcionVisual(mensualidadDetalle) > 0;
	const cuotaInicialSinRecargo = cuotaInicialDetalle && resumenFinancieroDetalle?.recargo === 0
		&& desgloseRecargoDetalle?.recargoAplicado === 0
		&& mensualidadDetalle?.aplica_recargo !== true && !mensualidadDetalle?.fecha_aplicacion_recargo;
	const exentaSinDesgloseRecargo = resumenFinancieroDetalle?.cuotaExenta
		&& resumenFinancieroDetalle.totalGenerado === null
		&& desgloseRecargoDetalle?.recargoAplicado === 0
		&& !mensualidadDetalle?.fecha_aplicacion_recargo;
	const desgloseEdicion = obtenerDesgloseRecargo(mensualidadAEditar);
	const montoBaseEdicion = Number(editarMontoBase);
	const montoBaseEdicionValido = String(editarMontoBase).trim() !== '' && Number.isFinite(montoBaseEdicion) && montoBaseEdicion >= 0;
	const exonerarEdicion = editarEstatus === 'exonerado';
	const recargoEdicion = desgloseEdicion?.recargoAplicado || 0;
	const totalEdicion = exonerarEdicion ? 0
		: (montoBaseEdicionValido ? Number((Number(montoBaseEdicion.toFixed(2)) + recargoEdicion).toFixed(2)) : null);
	const pagoAgrupadoDetalle = mensualidadDetalle?.pago_agrupado || null;
	const ajusteExtraordinarioDetalle = Number(mensualidadDetalle?.ajuste_extraordinario) || 0;
	const ajusteDescripcionDetalle = String(mensualidadDetalle?.ajuste_descripcion || '').trim();
	const tieneAjusteMontoDetalle = Math.abs(ajusteExtraordinarioDetalle) >= 0.005 || !!ajusteDescripcionDetalle;
	const esAumentoMontoDetalle = ajusteExtraordinarioDetalle < 0;
	const tipoAjusteMontoDetalle = esAumentoMontoDetalle ? 'Aumento' : ajusteExtraordinarioDetalle > 0 ? 'Reducción' : 'Ajuste';
	const fechaAjusteMontoDetalle = mensualidadDetalle?.ajuste_fecha
		? formatFechaBonitaCaracas(mensualidadDetalle.ajuste_fecha)
		: '';
	const detalleEsMixto = esPagoMixtoMensualidad(mensualidadDetalle);
	const historialNotasDetalle = (Array.isArray(mensualidadDetalle?.historial_ediciones)
		? mensualidadDetalle.historial_ediciones
		: [])
		.filter((item) => String(item?.nota || '').trim().length > 0)
		.slice()
		.sort((a, b) => new Date(b?.fecha || 0).getTime() - new Date(a?.fecha || 0).getTime());
	const fechaRecargoAplicadoTexto = mensualidadDetalle?.fecha_aplicacion_recargo
		? formatFechaBonita(mensualidadDetalle.fecha_aplicacion_recargo)
		: 'No aplicado';
	const diaRecargoPersonalizadoDetalle = obtenerDiaLimitePersonalizado(mensualidadDetalle);
	const formatMontoCorto = (value) => `${simboloMonedaCobro}${formatMoney(value)}`;
	const formatMontoMensualRegistrado = (value) => (
		value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) || Number(value) < 0
			? 'No disponible'
			: `${formatMontoCorto(value)} ${monedaCobro}`
	);
	const formatSaldoRestante = (value) => (
		value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) || Number(value) < 0
			? 'No disponible'
			: formatMontoCorto(value)
	);
	const detallePagoEnDivisa = esMetodoPagoAdicional(detallePago?.metodo_pago);
	const tasaDetallePago = (() => {
		if (detallePagoEnDivisa) return null;
		const tasaDesdeFechaEdicion = Number(tasaUltimoPagoHistorica);
		if (editandoUltimoPagoInline && Number.isFinite(tasaDesdeFechaEdicion) && tasaDesdeFechaEdicion > 0) {
			return tasaDesdeFechaEdicion;
		}
		const montoBsPago = Number(detallePago?.monto_pagado_bs);
		const montoUsdPago = Number(detallePago?.monto_pagado);
		if (Number.isFinite(montoBsPago) && montoBsPago > 0 && Number.isFinite(montoUsdPago) && montoUsdPago > 0) {
			return montoBsPago / montoUsdPago;
		}
		const tasaFallback = Number(tasaPagoActiva);
		return Number.isFinite(tasaFallback) && tasaFallback > 0 ? tasaFallback : null;
	})();
	const ultimoPagoMontoPagadoUsdDraft = (() => {
		if (detallePagoEnDivisa) {
			const montoDivisa = Number(detallePago?.monto_original_usd ?? detallePago?.monto_pagado);
			return Number.isFinite(montoDivisa) ? montoDivisa : null;
		}
		const montoBs = Number(ultimoPagoDraft?.monto_pagado_bs);
		if (!Number.isFinite(montoBs) || montoBs <= 0 || !Number.isFinite(tasaDetallePago) || tasaDetallePago <= 0) return null;
		return montoBs / tasaDetallePago;
	})();
	const ultimoPagoMontoEsperadoUsdDraft = (() => {
		if (detallePagoEnDivisa) {
			const montoDivisa = Number(detallePago?.monto_esperado_usd ?? mensualidadDetalle?.monto_esperado);
			return Number.isFinite(montoDivisa) ? montoDivisa : null;
		}
		const montoBs = Number(ultimoPagoDraft?.monto_esperado_bs);
		if (!Number.isFinite(montoBs) || montoBs < 0 || !Number.isFinite(tasaDetallePago) || tasaDetallePago <= 0) return null;
		return montoBs / tasaDetallePago;
	})();
	const ultimoPagoTieneAjusteManualMontoEsperado = existeAjusteManualMontoEsperadoBs(detallePago, mensualidadDetalle?.monto_esperado);
	const inlineEditableFieldSx = {
		mt: 0.65,
		minWidth: 180,
		'& .MuiOutlinedInput-root': {
			bgcolor: 'transparent',
			borderRadius: 0,
			fontSize: 15,
			fontWeight: 700,
			color: '#0f172a',
			borderBottom: '1px solid #cbd5e1',
			transition: 'border-color 0.16s ease, border-bottom-width 0.16s ease',
			'& fieldset': {
				border: 'none'
			},
			'&:hover': {
				borderBottomColor: '#94a3b8'
			},
			'&.Mui-focused': {
				borderBottom: '2px solid #64748b'
			},
			'&.Mui-focused fieldset': {
				border: 'none'
			}
		},
		'& .MuiInputBase-input': {
			py: 0.85,
			px: 0
		}
	};
	const inlineEditableMultilineSx = {
		...inlineEditableFieldSx,
		minWidth: 220,
		'& .MuiInputBase-inputMultiline': {
			py: 0.7,
			px: 0
		}
	};

	return (
		<div>
			<Typography variant="h5" sx={{ mb: 2, fontWeight: 'bold' }}>{pageTitle}</Typography>
			{mensualidadSolicitada && (
				<Alert severity="info" sx={{ mb: 2 }} action={
					<Button color="inherit" size="small" onClick={() => {
						const params = new URLSearchParams(searchParams);
						params.delete('id_mensualidad');
						setSearchParams(params);
					}}>Ver todas</Button>
				}>
					Mostrando la mensualidad solicitada, independientemente de la sede seleccionada.
				</Alert>
			)}
			{mensualidadSolicitada && errorMensualidadSolicitada && (
				<Alert severity="error" sx={{ mb: 2 }}>{errorMensualidadSolicitada}</Alert>
			)}
			{reportePagosOpen && filtroMes && filtroAnio && <ReportePagosMensuales mes={Number(filtroMes)} anioInicial={Number(filtroAnio)} sede={sedeSeleccionada} onClose={() => setReportePagosOpen(false)} />}
			<Box className="mensualidades-filters-row" sx={{ display: 'grid', gap: 1.5, mb: 1, gridTemplateColumns: { xs: 'minmax(0, 1fr) 100px', sm: 'repeat(2, minmax(0, 1fr))', md: 'minmax(120px, 1fr) 100px minmax(180px, 1fr) minmax(120px, 1fr) minmax(150px, 1fr)' }, '& > .MuiTextField-root:nth-of-type(n+3)': { gridColumn: { xs: '1 / -1', sm: 'auto' } } }}>
				<TextField select label="Mes" value={filtroMes} SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }} onChange={e => setFiltroMes(e.target.value)} sx={{ minWidth: 120, width: '100%' }}>
					<MenuItem value="">Todos</MenuItem>
					{[...Array(12)].map((_, i) => <MenuItem key={i + 1} value={i + 1}>{meses[i]}</MenuItem>)}
				</TextField>
				<TextField select label="Año" value={filtroAnio} onChange={e => { setFiltroAnio(e.target.value); setPagina(0); }} sx={{ width: '100%', minWidth: 0 }}>
					<MenuItem value="">Todos</MenuItem>
					{aniosDisponibles.map(anio => <MenuItem key={anio} value={String(anio)}>{anio}</MenuItem>)}
				</TextField>
				<TextField label="Alumno o código de pago" value={filtroAlumno} onChange={e => {
					setFiltroAlumno(e.target.value);
					if (searchParams.has('id_alumno') || searchParams.has('alumno')) {
						const params = new URLSearchParams(searchParams);
						params.delete('id_alumno');
						params.delete('alumno');
						setSearchParams(params, { replace: true });
					}
				}} sx={{ minWidth: 180, width: '100%' }} />
				<TextField
					select
					label="Estado"
					value={filtroEstado}
					onChange={e => setFiltroEstado(e.target.value)}
					sx={{ minWidth: 120, width: '100%' }}
					disabled={onlyInsolventes}
				>
					<MenuItem value="">Todos</MenuItem>
					{['Pendiente', 'Pagado', 'Insolvente', 'Exonerado', 'Becado', 'En revision', 'Abono'].map(e => <MenuItem key={e} value={e}>{e}</MenuItem>)}
				</TextField>
				<TextField
					select
					label="Estado del alumno"
					value={filtroEstadoAlumno}
					onChange={e => { setFiltroEstadoAlumno(e.target.value); setPagina(0); }}
					sx={{ minWidth: 150, width: '100%' }}
				>
					<MenuItem value="">Todos</MenuItem>
					<MenuItem value="activo">Activos</MenuItem>
					<MenuItem value="baja">De baja</MenuItem>
				</TextField>
			</Box>
			<Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', mb: 2, mt: 1.5 }}>
				{!esVistaInscripciones && (
					<FormControlLabel
						sx={{ m: 0, width: { xs: '100%', sm: 'auto' }, minWidth: 0, '& .MuiCheckbox-root': { pl: 0 }, '& .MuiFormControlLabel-label': { fontSize: 13, color: '#475569', lineHeight: 1.4 } }}
						control={<Checkbox checked={filtroRevisionRecargo} onChange={(event) => {
							const params = new URLSearchParams(searchParams);
							if (event.target.checked) {
								params.set('revision_recargo', 'true');
								setFiltroMes('');
								setFiltroAnio('');
								setFiltroEstado('');
								setFiltroEstadoAlumno('');
								setFiltroAlumno('');
								params.delete('id_alumno');
								params.delete('alumno');
							} else params.delete('revision_recargo');
							setSearchParams(params);
							setPagina(0);
						}} />}
						label="Solicitudes de revisión de recargo."
					/>
				)}
				<Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', ml: 'auto', width: { xs: '100%', sm: 'auto' } }}>
				{hasPermission('mensualidades.manage') && (
					<Button startIcon={<HistoryRoundedIcon />} variant="outlined" onClick={() => cargarArchivoEliminadas(1)}
						sx={{
							width: { xs: '100%', sm: 'auto' },
							borderRadius: '10px',
							fontWeight: 700,
							color: '#475569',
							borderColor: '#94a3b8',
							'&:hover': {
								borderColor: '#64748b',
								backgroundColor: '#fdfdfd'
							}
						}}>
						Mensualidades eliminadas
					</Button>
				)}
				{!esVistaInscripciones && hasPermission('mensualidades.view') && (
					<Tooltip title={filtroMes && filtroAnio ? 'Pagos recibidos y hábitos de pago' : 'Selecciona un mes y un año para consultar el reporte'}>
						<Box component="span" sx={{ display: 'inline-flex', width: { xs: '100%', sm: 'auto' } }}>
								<Button variant="outlined" startIcon={<AssessmentOutlinedIcon />} disabled={!filtroMes || !filtroAnio} onClick={() => setReportePagosOpen(true)}
								sx={{ width: { xs: '100%', sm: 'auto' }, borderRadius: '10px', fontWeight: 700, color: '#475569', borderColor: '#94a3b8',
									'&:hover': { borderColor: '#64748b', backgroundColor: '#fdfdfd' } }}>Reporte de pagos</Button>
						</Box>
					</Tooltip>
				)}
				{puedeGestionarMensualidades && !esVistaInscripciones && (
					<Button
						variant="outlined"
						onClick={() => setModalAjusteSede(true)}
						disabled={!sedeSeleccionada?._id || !filtroMes || !filtroAnio}
						sx={{
							width: { xs: '100%', sm: 'auto' },
							borderRadius: '10px',
							fontWeight: 700,
							color: '#475569',
							borderColor: '#94a3b8',
							'&:hover': {
								borderColor: '#64748b',
								backgroundColor: '#fdfdfd'
							}
						}}
					>
						Ajuste por sede
					</Button>
				)}
				<Button
					className="mensualidades-export-btn"
					variant="contained"
					onClick={() => setModalExportExcelOpen(true)}
					disabled={(mensualidades || []).length === 0}
					sx={{ width: { xs: '100%', sm: 'auto' }, borderRadius: '10px' }}
				>
					Exportar Excel
				</Button>
				</Box>
			</Box>
			{puedeGestionarMensualidades && !esVistaInscripciones && !sedeSeleccionada?._id && (
				<Alert severity="info" sx={{ mb: 2 }}>
					Selecciona una sede para poder aplicar un ajuste extraordinario al monto del mes.
				</Alert>
			)}
			{isMobile ? (
				<Box sx={{ mt: 2, display: 'grid', gap: 1.5 }}>
					{mensualidadesPaginadas.map((m) => {
						const estadoAlumno = obtenerEstadoAlumnoVisual(m.id_alumno);
						const resumen = obtenerResumenFinancieroMensualidad(m);

						return (
								<Paper
									key={m._id}
									onClick={() => handleVerDetalle(m)}
									sx={{ borderRadius: 3, border: '1px solid #eef0f3', p: 1.5, boxShadow: '0 4px 14px rgba(15, 23, 42, 0.06)', minWidth: 0, overflow: 'hidden', cursor: 'pointer' }}
								>
								<Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 1, mb: 1, minWidth: 0 }}>
									<Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, flex: 1 }}>
										<Tooltip title={`Alumno ${estadoAlumno.label}`}>
											<Box
												sx={{
													width: 10,
													height: 10,
													borderRadius: '50%',
													bgcolor: estadoAlumno.color,
													border: `2px solid ${estadoAlumno.borderColor}`,
													flexShrink: 0
												}}
											/>
										</Tooltip>
										<Avatar src={obtenerAvatarAlumno(m) || ''} sx={{ width: 30, height: 30, bgcolor: '#e0ecff', color: '#2563eb', fontSize: 12, fontWeight: 700 }}>
											{m.id_alumno?.nombres ? `${m.id_alumno.nombres[0] || ''}${m.id_alumno.apellidos ? m.id_alumno.apellidos[0] : ''}`.toUpperCase() : ''}
										</Avatar>
										<Typography
											sx={{
												fontWeight: 700,
												color: '#1f2937',
												fontSize: 14,
												minWidth: 0,
												flex: 1,
												display: '-webkit-box',
												WebkitLineClamp: 2,
												WebkitBoxOrient: 'vertical',
												whiteSpace: 'normal',
												overflow: 'hidden',
												textOverflow: 'ellipsis'
											}}
										>
											{obtenerNombreAlumnoMensualidad(m)}
										</Typography>
									</Box>
									<Box sx={{ flexShrink: 0, maxWidth: '42%' }}>
										{renderEstadoMensualidad(m)}
									</Box>
								</Box>
								<Box sx={{ display: 'grid', gap: 0.4, mb: 1.1 }}>
									<Typography sx={{ fontSize: 12.5, color: '#475569' }}><b>Categoría:</b> {m.id_alumno?.categoria || '-'}</Typography>
									<Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
										<Typography sx={{ fontSize: 12.5, color: '#475569' }}><b>Etiquetas:</b></Typography>
										{renderEtiquetasAlumno(m.id_alumno)}
									</Box>
									<Typography sx={{ fontSize: 12.5, color: '#475569' }}><b>Mes:</b> {meses[(m.mes || 1) - 1]}{!filtroAnio && ` ${m.anio}`}</Typography>
									{resumen.error ? <Alert severity="error">{resumen.error}</Alert> : <>
										{obtenerMontoInscripcionVisual(m) > 0 ? <>
											<Typography sx={{ fontSize: 12.5, color: '#0f172a' }}><b>Total generado:</b> {esVistaInscripciones ? formatMontoCorto(obtenerMontoInscripcionVisual(m)) : formatSaldoRestante(obtenerBaseMensualInscripcion(m))}</Typography>
											<Typography sx={{ fontSize: 12.5, color: '#0f172a' }}><b>Monto a pagar:</b> {esVistaInscripciones ? formatMontoCorto(obtenerMontoInscripcionVisual(m)) : formatSaldoRestante(obtenerBaseMensualInscripcion(m))}</Typography>
											<Typography sx={{ fontSize: 12, color: '#64748b' }}>{esVistaInscripciones ? 'Solo inscripción o reingreso, sin mensualidad.' : 'Sin inscripción o reingreso ni recargo.'}</Typography>
											<Typography sx={{ fontSize: 12, color: '#64748b' }}>Importe del concepto registrado. Ajustes, pagos y total conjunto en el detalle.</Typography>
										</> : <>
											<Typography sx={{ fontSize: 12.5, color: '#0f172a' }}><b>Total generado:</b> {resumen.totalGenerado === null ? 'No disponible' : formatMontoCorto(resumen.totalGenerado)}</Typography>
											{resumen.montoBase !== null && <Typography sx={{ fontSize: 12, color: '#64748b' }}>Base {formatMontoCorto(resumen.montoBase)} + recargo {formatMontoCorto(resumen.recargo)}</Typography>}
										{resumen.reduccion > 0 && <Typography sx={{ fontSize: 12.5, color: '#475569' }}><b>Descuento o reducción:</b> −{formatMontoCorto(resumen.reduccion)}</Typography>}
										{resumen.aumento > 0 && <Typography sx={{ fontSize: 12.5, color: '#475569' }}><b>Aumento:</b> +{formatMontoCorto(resumen.aumento)}</Typography>}
										{resumen.cuotaExenta && resumen.exoneracion !== null && <Typography sx={{ fontSize: 12.5, color: '#475569' }}><b>Exoneración o exención:</b> {formatMontoCorto(resumen.exoneracion)}</Typography>}
										<Typography sx={{ fontSize: 12.5, color: '#475569' }}><b>Saldo a favor usado:</b> {formatMontoCorto(resumen.creditoAplicado)}{resumen.creditoAplicado > 0 && ' (descontado de la cuota)'}</Typography>
										<Typography sx={{ fontSize: 12.5, color: '#0f172a' }}><b>Monto a pagar:</b> {formatMontoCorto(resumen.importeNeto)}</Typography>
										<Typography sx={{ fontSize: 12.5, color: '#475569' }}><b>Pagos aplicados:</b> {formatSaldoRestante(resumen.pagosAplicados)}</Typography>
										<Typography sx={{ fontSize: 14, fontWeight: 800, color: '#0f172a' }}><b>Pendiente:</b> {formatSaldoRestante(resumen.pendiente)}</Typography>
										{resumen.creditoPrevisto > 0 && <Typography sx={{ fontSize: 12, color: '#64748b' }}>Saldo previsto sin aplicar: {formatMontoCorto(resumen.creditoPrevisto)}</Typography>}
										{resumen.creditoPrevisto > 0 && <Typography sx={{ fontSize: 12, color: '#047857' }}>Pendiente tras saldo previsto: {resumen.pendienteTrasCreditoPrevisto === null ? 'No disponible' : formatMontoCorto(resumen.pendienteTrasCreditoPrevisto)}</Typography>}
										{(resumen.creditoEnRevision > 0 || resumen.pagosEnRevision) && <Typography sx={{ fontSize: 12, color: '#92400e' }}>Incluye importes en revisión.</Typography>}
										{resumen.aviso && <Typography sx={{ fontSize: 12, color: '#64748b' }}>{resumen.aviso}</Typography>}
										{resumen.diferenciaCierre > 0 && <Typography sx={{ fontSize: 12, color: '#64748b' }}>Diferencia de cierre: {formatMontoCorto(resumen.diferenciaCierre)}</Typography>}
										</>}
									</>}
									{resumen.advertenciaSaldo && <Alert severity="warning">{resumen.advertenciaSaldo}</Alert>}
									<Typography sx={{ fontSize: 12.5, color: '#475569' }}><b>Saldo a favor restante tras esta cuota:</b> {formatSaldoRestante(m.saldo_a_favor_restante)}</Typography>
									{m.saldo_a_favor_provisional > 0 && <Typography sx={{ fontSize: 12, color: '#92400e' }}>Saldo restante en revisión: {formatMontoCorto(m.saldo_a_favor_provisional)}</Typography>}
								</Box>
								<Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, mt: 0.5 }}>
									<Tooltip title={tituloVerDetalle}>
										<IconButton onClick={(e) => { e.stopPropagation(); handleVerDetalle(m); }} sx={actionIconButtonSx}>
											<VisibilityIcon fontSize="small" />
										</IconButton>
									</Tooltip>
									{!esVistaInscripciones && puedeGestionarMensualidades && !esMensualidadDeBecado(m) && esMensualidadEditable(m) && (
										<Tooltip title="Editar mensualidad">
											<IconButton onClick={(e) => { e.stopPropagation(); abrirModalEditarMensualidad(m); }} sx={actionIconButtonSx}>
												<EditIcon fontSize="small" />
											</IconButton>
										</Tooltip>
									)}
									{!esVistaInscripciones && puedeRegistrarPagoMensualidad(m) && (
										<Tooltip title="Registrar pago">
											<IconButton onClick={(e) => { e.stopPropagation(); handlePago(m); }} sx={actionIconButtonSx}>
												<PaidIcon fontSize="small" />
											</IconButton>
										</Tooltip>
									)}
									{!esVistaInscripciones && puedeGestionarMensualidades && !esMensualidadDeBecado(m) && (
										<Tooltip title={adelantandoAlumnoId === String(m.id_alumno?._id || m.id_alumno) ? 'Creando mensualidad' : 'Adelantar proximo mes'}>
											<span>
												<IconButton
													onClick={(e) => { e.stopPropagation(); solicitarAdelantoMensualidad(m); }}
													disabled={adelantandoAlumnoId === String(m.id_alumno?._id || m.id_alumno)}
													sx={actionIconButtonSx}
												>
													<PaymentsIcon fontSize="small" />
												</IconButton>
											</span>
										</Tooltip>
									)}
									{!esVistaInscripciones && puedeGestionarMensualidades && (
										<Tooltip title="Eliminar mensualidad">
											<IconButton
													onClick={(e) => { e.stopPropagation(); solicitarEliminarMensualidad(m); }}
												disabled={eliminandoMensualidadId === m._id}
												sx={actionIconButtonSx}
											>
												<DeleteOutlineIcon fontSize="small" />
											</IconButton>
										</Tooltip>
									)}
								</Box>
							</Paper>
						);
					})}
					<Paper sx={{ borderRadius: 3, border: '1px solid #eef0f3' }}>
						<TablePagination
							component="div"
							count={mensualidades.length}
							page={pagina}
							onPageChange={handleChangePagina}
							rowsPerPage={filasPorPagina}
							onRowsPerPageChange={handleChangeFilasPorPagina}
							rowsPerPageOptions={[5, 10, 25, 50]}
							labelRowsPerPage="Filas por página"
							showFirstButton
							showLastButton
						/>
					</Paper>
				</Box>
			) : (
				<TableContainer
					component={Paper}
					sx={{
						mt: 3,
						borderRadius: 3,
						overflowX: 'auto',
						overflowY: 'hidden',
						maxWidth: '100%',
						boxShadow: '0 6px 18px rgba(15, 23, 42, 0.06)'
					}}
				>
					<Table sx={{ minWidth: 720 }}>
						<TableHead>
							<TableRow sx={{ backgroundColor: '#f8fafc' }}>
								<TableCell sx={{ color: '#64748b', fontSize: 12, fontWeight: 700, letterSpacing: '0.06em' }}>ALUMNO</TableCell>
								<TableCell sx={{ color: '#64748b', fontSize: 12, fontWeight: 700, letterSpacing: '0.06em' }}>CATEGORIA</TableCell>
								<TableCell sx={{ color: '#64748b', fontSize: 12, fontWeight: 700, letterSpacing: '0.06em' }}>MES</TableCell>
								<TableCell sx={{ color: '#64748b', fontSize: 12, fontWeight: 700, letterSpacing: '0.06em' }}>TOTAL GENERADO</TableCell>
								<TableCell sx={{ color: '#64748b', fontSize: 12, fontWeight: 700, letterSpacing: '0.06em' }}>AJUSTES APLICADOS</TableCell>
								<TableCell sx={{ color: '#64748b', fontSize: 12, fontWeight: 700, letterSpacing: '0.06em' }}>MONTO A PAGAR</TableCell>
								<TableCell sx={{ color: '#64748b', fontSize: 12, fontWeight: 700, letterSpacing: '0.06em' }}>SALDO A FAVOR</TableCell>
								<TableCell sx={{ color: '#64748b', fontSize: 12, fontWeight: 700, letterSpacing: '0.06em' }}>ESTADO</TableCell>
								<TableCell sx={{ color: '#64748b', fontSize: 12, fontWeight: 700, letterSpacing: '0.06em' }}>ACCIONES</TableCell>
							</TableRow>
						</TableHead>
						<TableBody>
							{mensualidadesPaginadas.map((m) => {
								const estadoAlumno = obtenerEstadoAlumnoVisual(m.id_alumno);
								const resumen = obtenerResumenFinancieroMensualidad(m);

								return (
									<TableRow
										key={m._id}
										onClick={() => handleVerDetalle(m)}
										sx={{ '& td': { borderBottom: '1px solid #eef0f3', py: 2 }, '&:hover': { backgroundColor: '#fafafa' }, cursor: 'pointer' }}
									>
										<TableCell sx={{ fontWeight: 600, color: '#1f2937' }}>
											<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
												<Tooltip title={`Alumno ${estadoAlumno.label}`}>
													<Box
														sx={{
															width: 9,
															height: 9,
															borderRadius: '50%',
															bgcolor: estadoAlumno.color,
															border: `2px solid ${estadoAlumno.borderColor}`,
															flexShrink: 0
														}}
													/>
												</Tooltip>
												<Avatar src={obtenerAvatarAlumno(m) || ''} sx={{ width: 28, height: 28, bgcolor: '#e0ecff', color: '#2563eb', fontSize: 12, fontWeight: 700 }}>
													{m.id_alumno?.nombres ? `${m.id_alumno.nombres[0] || ''}${m.id_alumno.apellidos ? m.id_alumno.apellidos[0] : ''}`.toUpperCase() : ''}
												</Avatar>
												{obtenerNombreAlumnoMensualidad(m)}
											</Box>
										</TableCell>
										<TableCell>
											<Chip label={m.id_alumno ? m.id_alumno.categoria : '-'} sx={{ backgroundColor: '#fdfdfd', color: '#64748b', fontWeight: 700, fontSize: 12 }} />
										</TableCell>
										<TableCell sx={{ color: '#64748b' }}>{meses[(m.mes || 1) - 1]}{!filtroAnio && ` ${m.anio}`}</TableCell>
											<TableCell sx={{ fontWeight: 800, color: '#0f172a' }}>
												{resumen.error ? <Typography role="alert" sx={{ fontSize: 12, color: '#b91c1c' }}>{resumen.error}</Typography>
													: <>
														{obtenerMontoInscripcionVisual(m) > 0 ? <>
															{esVistaInscripciones ? formatMontoCorto(obtenerMontoInscripcionVisual(m)) : formatSaldoRestante(obtenerBaseMensualInscripcion(m))}
															<Typography sx={{ fontSize: 11, color: '#64748b' }}>{esVistaInscripciones ? 'Solo inscripción o reingreso, sin mensualidad.' : 'Base mensual registrada, sin inscripción o reingreso ni recargo.'}</Typography>
														</> : <>
															{resumen.totalGenerado === null ? 'No disponible' : formatMontoCorto(resumen.totalGenerado)}
															{resumen.montoBase !== null && <Typography sx={{ fontSize: 11, color: '#64748b' }}>Base {formatMontoCorto(resumen.montoBase)} + recargo {formatMontoCorto(resumen.recargo)}</Typography>}
														</>}
														{obtenerMontoInscripcionVisual(m) === 0 && resumen.aviso && <Tooltip title={resumen.aviso}><InfoOutlinedIcon fontSize="small" sx={{ color: '#64748b', verticalAlign: 'middle', ml: 0.5 }} /></Tooltip>}
													</>}
											</TableCell>
											<TableCell sx={{ color: '#475569', fontSize: 12 }}>
												{resumen.error ? '-' : obtenerMontoInscripcionVisual(m) > 0 ? 'Consultar detalle' : <>
													{resumen.reduccion > 0 && <Typography sx={{ fontSize: 12 }}>Reducción: −{formatMontoCorto(resumen.reduccion)}</Typography>}
													{resumen.aumento > 0 && <Typography sx={{ fontSize: 12 }}>Aumento: +{formatMontoCorto(resumen.aumento)}</Typography>}
													{resumen.cuotaExenta && resumen.exoneracion !== null && <Typography sx={{ fontSize: 12 }}>Exención: {formatMontoCorto(resumen.exoneracion)}</Typography>}
													<Typography sx={{ fontSize: 12 }}>Saldo a favor usado: {formatMontoCorto(resumen.creditoAplicado)}</Typography>
													{resumen.creditoAplicado > 0 && <Typography sx={{ fontSize: 11, color: '#64748b' }}>Descontado de la cuota</Typography>}
													{resumen.creditoEnRevision > 0 && <Typography sx={{ fontSize: 11, color: '#92400e' }}>En revisión: {formatMontoCorto(resumen.creditoEnRevision)}</Typography>}
													{resumen.creditoPrevisto > 0 && <Typography sx={{ fontSize: 12, color: '#047857' }}>Saldo a favor previsto: {formatMontoCorto(resumen.creditoPrevisto)} (sin aplicar)</Typography>}
												</>}
											</TableCell>
											<TableCell sx={{ fontWeight: 700, color: '#475569' }}>
												{resumen.error ? '-' : obtenerMontoInscripcionVisual(m) > 0
													? esVistaInscripciones ? formatMontoCorto(obtenerMontoInscripcionVisual(m)) : formatSaldoRestante(obtenerBaseMensualInscripcion(m))
													: formatMontoCorto(resumen.importeNeto)}
												{obtenerMontoInscripcionVisual(m) > 0 ? <Typography sx={{ fontSize: 11, color: '#64748b' }}>Importe del concepto registrado. Neto conjunto en el detalle.</Typography> : <>
													{resumen.excedente > 0 && <Typography sx={{ fontSize: 11, color: '#64748b' }}>Total registrado: {formatMontoCorto(resumen.pagosRegistrados)}</Typography>}
													{resumen.pagosEnRevision && <Typography sx={{ fontSize: 11, color: '#92400e' }}>En revisión</Typography>}
													{resumen.creditoPrevisto > 0 && <Typography sx={{ fontSize: 12, color: '#047857' }}>Pendiente tras saldo previsto: {resumen.pendienteTrasCreditoPrevisto === null ? 'No disponible' : formatMontoCorto(resumen.pendienteTrasCreditoPrevisto)}</Typography>}
												</>}
											</TableCell>
											<TableCell sx={{ color: '#0f172a', fontWeight: 600 }}>
												{formatSaldoRestante(m.saldo_a_favor_restante)}
												{m.saldo_a_favor_provisional > 0 && <Typography sx={{ fontSize: 11, color: '#92400e' }}>En revisión: {formatMontoCorto(m.saldo_a_favor_provisional)}</Typography>}
												{resumen.advertenciaSaldo && <Typography role="alert" sx={{ fontSize: 11, color: '#b45309' }}>{resumen.advertenciaSaldo}</Typography>}
											</TableCell>
										<TableCell>{renderEstadoMensualidad(m)}</TableCell>
										<TableCell>
											<Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', gap: 0.5 }}>
												<Tooltip title={tituloVerDetalle}>
													<IconButton size="small" onClick={(e) => { e.stopPropagation(); handleVerDetalle(m); }} sx={actionIconButtonSx}>
														<VisibilityIcon fontSize="small" />
													</IconButton>
												</Tooltip>
												{!esVistaInscripciones && puedeGestionarMensualidades && !esMensualidadDeBecado(m) && esMensualidadEditable(m) && (
													<Tooltip title="Editar mensualidad">
														<IconButton size="small" onClick={(e) => { e.stopPropagation(); abrirModalEditarMensualidad(m); }} sx={actionIconButtonSx}>
															<EditIcon fontSize="small" />
														</IconButton>
													</Tooltip>
												)}
												{!esVistaInscripciones && puedeRegistrarPagoMensualidad(m) && (
													<Tooltip title="Registrar pago">
														<IconButton size="small" onClick={(e) => { e.stopPropagation(); handlePago(m); }} sx={actionIconButtonSx}>
															<PaidIcon fontSize="small" />
														</IconButton>
													</Tooltip>
												)}
												{!esVistaInscripciones && puedeGestionarMensualidades && !esMensualidadDeBecado(m) && (
													<Tooltip title={adelantandoAlumnoId === String(m.id_alumno?._id || m.id_alumno) ? 'Creando mensualidad' : 'Adelantar proximo mes'}>
														<span>
															<IconButton
																size="small"
																onClick={(e) => { e.stopPropagation(); solicitarAdelantoMensualidad(m); }}
																disabled={adelantandoAlumnoId === String(m.id_alumno?._id || m.id_alumno)}
																sx={actionIconButtonSx}
															>
																<PaymentsIcon fontSize="small" />
															</IconButton>
														</span>
													</Tooltip>
												)}
												{!esVistaInscripciones && puedeGestionarMensualidades && (
													<Tooltip title="Eliminar mensualidad">
														<IconButton
															size="small"
															onClick={(e) => { e.stopPropagation(); solicitarEliminarMensualidad(m); }}
															disabled={eliminandoMensualidadId === m._id}
															sx={actionIconButtonSx}
														>
															<DeleteOutlineIcon fontSize="small" />
														</IconButton>
													</Tooltip>
												)}
											</Box>
										</TableCell>
									</TableRow>
								);
							})}
						</TableBody>
						<tfoot>
							<TableRow>
								<TableCell colSpan={9}>
									<div style={{ display: 'flex', justifyContent: 'flex-end' }}>
										<TablePagination
											component="div"
											count={mensualidades.length}
											page={pagina}
											onPageChange={handleChangePagina}
											rowsPerPage={filasPorPagina}
											onRowsPerPageChange={handleChangeFilasPorPagina}
											rowsPerPageOptions={[5, 10, 25, 50]}
											labelRowsPerPage="Filas por página"
											showFirstButton
											showLastButton
										/>
									</div>
								</TableCell>
							</TableRow>
						</tfoot>
					</Table>
				</TableContainer>
			)}
			<PagoAgrupadoEditor
				open={editorGrupoOpen}
				pagoId={pagoAgrupadoDetalle?.id}
				moneda={monedaCobro}
				onClose={() => setEditorGrupoOpen(false)}
				onSaved={async () => {
					setEditorGrupoOpen(false);
					setModalDetalle(false);
					await cargarMensualidades();
					setSuccessMessage('Pago agrupado actualizado correctamente');
				}}
			/>
			<Dialog
				open={modalDetalle}
				onClose={() => setModalDetalle(false)}
				maxWidth={false}
				fullWidth
				PaperProps={{
					sx: {
						borderRadius: 3,
						overflow: 'hidden',
						width: { xs: 'calc(100% - 16px)', sm: 'calc(100% - 32px)', md: 'calc(100% - 48px)' },
						maxWidth: '1400px',
						m: { xs: 1, sm: 2, md: 3 }
					}
				}}
			>
				<PagoDetalleEncabezado titulo={esVistaInscripciones ? 'Detalle mixto del pago -' : 'Detalle del pago -'}
					nombre={mensualidadDetalle?.id_alumno ? obtenerNombreAlumnoMensualidad(mensualidadDetalle) : ''}
					onClose={() => setModalDetalle(false)} />
				<DialogContent sx={{ bgcolor: '#f3f5fb', pt: 2.5, pb: 2.5 }}>
					{errorPagosDetalle && <Alert severity="error" sx={{ mb: 2 }}>{errorPagosDetalle}</Alert>}
					<Box
						sx={{
							display: 'grid',
							gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1.55fr) minmax(300px, 1fr)' },
							gap: { xs: 2, md: 2.5 },
							alignItems: 'start'
						}}
					>
						{detallePago && pagoAgrupadoDetalle && (
							<Box
								role="status"
								sx={{
									gridColumn: '1 / -1',
									p: { xs: 1.5, sm: 1.75 },
									bgcolor: '#eef4ff',
									border: '1px solid #c7d7f5',
									borderLeft: '4px solid #315ea8',
									borderRadius: 2
								}}
							>
								<Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8, mb: 0.65, flexWrap: 'wrap' }}>
									<PaymentsIcon sx={{ color: '#315ea8', fontSize: 20 }} />
									<Typography sx={{ color: '#183b70', fontSize: 14, fontWeight: 900 }}>
										Parte de un pago agrupado
									</Typography>
									<Chip
										size="small"
										label={pagoAgrupadoDetalle.codigo}
										sx={{ height: 22, bgcolor: '#fff', color: '#274f8c', border: '1px solid #bdceea', fontSize: 10.5, fontWeight: 850 }}
									/>
								</Box>
								<Typography sx={{ color: '#405a7c', fontSize: 12.5, lineHeight: 1.55 }}>
									Esta ficha muestra la asignación de {simboloMonedaCobro}{formatMoney(detallePago.monto_pagado)} para esta atleta. La transferencia fue de {simboloMonedaCobro}{formatMoney(pagoAgrupadoDetalle.monto_total)} para {pagoAgrupadoDetalle.cantidad_atletas} atletas y se concilia como una sola operación.
								</Typography>
							</Box>
						)}
						<Box>
							{detallePago ? (
								<>
									<PagoTransaccionDetalle sx={{ minHeight: { md: 560 } }}>
											<Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5, justifyContent: 'space-between', flexWrap: 'wrap' }}>
												<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
													<Box sx={{ width: 24, height: 24, borderRadius: '50%', bgcolor: '#dbeafe', color: '#0b2a57', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 800 }}>✓</Box>
													<Typography sx={{ fontSize: { xs: 16, sm: 19 }, fontWeight: 900, color: '#0b2a57', lineHeight: 1.1 }}>Último Pago Registrado</Typography>
												</Box>
													<Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
												{!pagoAgrupadoDetalle && (
													<Button
														variant={editandoUltimoPagoInline ? 'outlined' : 'contained'}
														startIcon={<EditIcon fontSize="small" />}
														onClick={() => {
															if (editandoUltimoPagoInline) {
																cargarUltimoPagoDraft();
																setEditandoUltimoPagoInline(false);
																setUltimoPagoEsperadoBsManual(false);
																setUltimoPagoComprobante(null);
																return;
															}
															if (esMetodoPagoAdicional(detallePago?.metodo_pago)) {
																prepararModalPago(mensualidadDetalle, detallePago);
																return;
															}
															setEditandoUltimoPagoInline(true);
														}}
														disabled={guardandoUltimoPagoInline}
														sx={estiloEditarPago(editandoUltimoPagoInline)}
													>
														{editandoUltimoPagoInline ? 'Cancelar' : 'Editar'}
													</Button>
												)}
													{['En revision', 'Conciliado'].includes(pagoAgrupadoDetalle?.estado) && hasPermission('mensualidades.manage') && (
														<Button variant="contained" startIcon={<EditIcon fontSize="small" />} onClick={() => setEditorGrupoOpen(true)}
															disabled={confirmandoMensualidad || corrigiendoRecargo} sx={{ borderRadius: 999, px: 2, minWidth: 108, textTransform: 'none', fontWeight: 800, bgcolor: '#0b2a57', color: '#ffffff', borderColor: '#93a7c7', '&:hover': { bgcolor: '#103469' } }}>
															Editar grupo
														</Button>
													)}
												{hasPermission('mensualidades.manage') && (!pagoAgrupadoDetalle || ['En revision', 'Conciliado'].includes(pagoAgrupadoDetalle.estado)) && (
													<Tooltip title={pagoAgrupadoDetalle ? 'Eliminar pago para todos los atletas' : 'Eliminar pago'}>
														<span><IconButton aria-label={pagoAgrupadoDetalle ? 'Eliminar pago agrupado' : 'Eliminar pago'} onClick={() => solicitarEliminarPago(detallePago)}
															disabled={cargandoGrupoEliminar || !!eliminandoPagoId || guardandoUltimoPagoInline || confirmandoMensualidad || corrigiendoRecargo}
															sx={{ width: 36, height: 36, borderRadius: 1, bgcolor: '#fdecec', '&:hover': { bgcolor: '#fbdede' } }}>
															<DeleteOutlineIcon fontSize="small" sx={{ color: '#d32727' }} />
														</IconButton></span>
													</Tooltip>
												)}
													</Box>
															</Box>
											{editandoUltimoPagoInline && detallePago?.estado_verificacion && detallePago.estado_verificacion !== 'pendiente' && (
												<Alert severity="warning" sx={{ mt: 1.5 }}>
													Cambiar el monto, la fecha o el método devolverá el pago a revisión. Corregir solo la referencia conserva su verificación.
												</Alert>
											)}
											{	detalleEsMixto && (
												<Alert severity="info" sx={{ mt: 1.75, mb: 1.4 }}>
													Este es un pago mixto: se registra en una sola transacción que combina mensualidad e inscripción. Es decir, es un pago de mensualidad que incluye inscripción y viceversa.
												</Alert>
											)}
										<Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, columnGap: 4.5, rowGap: 2.25, pt: 1.75 }}>
									<Box sx={{ borderBottom: '1px solid #e5e7eb', pb: 1.6 }}>
										<Typography sx={{ fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#4b5563', fontWeight: 800 }}>Metodo de pago</Typography>
										<TextField
											select
											size="small"
											sx={inlineEditableFieldSx}
											disabled={!editandoUltimoPagoInline || guardandoUltimoPagoInline}
											value={ultimoPagoDraft.metodo_pago}
											onChange={(e) => setUltimoPagoDraft((prev) => ({
												...prev,
												metodo_pago: normalizeMetodoPago(e.target.value),
												referencia: metodoRequiereReferencia(e.target.value) ? prev.referencia : ''
											}))}
										>
											{metodosPago.map((m) => (
												<MenuItem key={m} value={m}>{m}</MenuItem>
											))}
										</TextField>
									</Box>

									<Box role="group" aria-label={`Monto pagado (${detallePagoEnDivisa ? monedaCobro : 'Bs'})`} sx={{ borderBottom: '1px solid #e5e7eb', pb: 1.6 }}>
										<Typography sx={{ fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#4b5563', fontWeight: 800 }}>{`Monto pagado (${detallePagoEnDivisa ? monedaCobro : 'Bs'})`}</Typography>
										{detallePagoEnDivisa ? (
											<Typography sx={{ mt: 0.7, fontSize: 17, fontWeight: 800, color: '#0b2a57' }}>
												{ultimoPagoMontoPagadoUsdDraft !== null ? `${simboloMonedaCobro}${formatMoney(ultimoPagoMontoPagadoUsdDraft)} ${monedaCobro}` : '-'}
											</Typography>
										) : <TextField
											type="number"
											size="small"
											sx={inlineEditableFieldSx}
											disabled={!editandoUltimoPagoInline || guardandoUltimoPagoInline}
											inputProps={{ min: 0, step: '0.01' }}
											value={ultimoPagoDraft.monto_pagado_bs}
											onChange={(e) => setUltimoPagoDraft((prev) => ({ ...prev, monto_pagado_bs: e.target.value }))}
										/>}
										{!detallePagoEnDivisa && <Typography sx={{ mt: 0.55, fontSize: 12, color: '#64748b', fontWeight: 700 }}>
											Equivalente {monedaCobro}: {ultimoPagoMontoPagadoUsdDraft !== null ? `${simboloMonedaCobro}${formatMoney(ultimoPagoMontoPagadoUsdDraft)} ${monedaCobro}` : '-'}
										</Typography>}
									</Box>

									<Box role="group" aria-label={`Monto esperado (${detallePagoEnDivisa ? monedaCobro : 'Bs'})`} sx={{ borderBottom: '1px solid #e5e7eb', pb: 1.6 }}>
										<Typography sx={{ fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#4b5563', fontWeight: 800 }}>{`Monto esperado (${detallePagoEnDivisa ? monedaCobro : 'Bs'})`}</Typography>
										{detallePagoEnDivisa ? (
											<Typography sx={{ mt: 0.7, fontSize: 17, fontWeight: 800, color: '#0b2a57' }}>
												{ultimoPagoMontoEsperadoUsdDraft !== null ? `${simboloMonedaCobro}${formatMoney(ultimoPagoMontoEsperadoUsdDraft)} ${monedaCobro}` : '-'}
											</Typography>
										) : <TextField
											type="number"
											size="small"
											sx={inlineEditableFieldSx}
											disabled={!editandoUltimoPagoInline || guardandoUltimoPagoInline}
											inputProps={{ min: 0, step: '0.01' }}
											value={ultimoPagoDraft.monto_esperado_bs}
											onChange={(e) => {
												setUltimoPagoEsperadoBsManual(true);
												setUltimoPagoDraft((prev) => ({ ...prev, monto_esperado_bs: e.target.value }));
											}}
										/>}
										{editandoUltimoPagoInline && (
											<Button
												size="small"
												variant="text"
												onClick={recalcularMontoEsperadoBsUltimoPago}
												disabled={guardandoUltimoPagoInline || cargandoTasaUltimoPago}
												sx={{ mt: 0.35, px: 0, minWidth: 'fit-content', textTransform: 'none', fontWeight: 800 }}
											>
												Recalcular
											</Button>
										)}
										{!detallePagoEnDivisa && <Typography sx={{ mt: 0.55, fontSize: 12, color: '#64748b', fontWeight: 700 }}>
											Equivalente {monedaCobro}: {ultimoPagoMontoEsperadoUsdDraft !== null ? `${simboloMonedaCobro}${formatMoney(ultimoPagoMontoEsperadoUsdDraft)} ${monedaCobro}` : '-'}
										</Typography>}
										{!detallePagoEnDivisa && ultimoPagoTieneAjusteManualMontoEsperado && (
											<Typography sx={{ mt: 0.45, fontSize: 12, color: '#b45309', fontWeight: 800 }}>
												Monto esperado Bs ajustado manualmente
											</Typography>
										)}
									</Box>

									<Box sx={{ borderBottom: '1px solid #e5e7eb', pb: 1.6 }}>
										<Typography sx={{ fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#4b5563', fontWeight: 800 }}>Fecha de pago</Typography>
										<TextField
											type="date"
											size="small"
											sx={inlineEditableFieldSx}
											disabled={!editandoUltimoPagoInline || guardandoUltimoPagoInline}
											InputLabelProps={{ shrink: true }}
											value={ultimoPagoDraft.fecha_pago}
											onChange={(e) => setUltimoPagoDraft((prev) => ({ ...prev, fecha_pago: e.target.value }))}
										/>
									</Box>

									<Box sx={{ borderBottom: '1px solid #e5e7eb', pb: 1.6 }}>
										<Typography sx={{ fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#4b5563', fontWeight: 800 }}>Tasa aplicada</Typography>
										<Typography sx={{ mt: 0.7, fontSize: { xs: 15, sm: 17 }, fontWeight: 800, color: '#0b2a57', lineHeight: 1.12 }}>
											{detallePagoEnDivisa ? 'No aplica' : cargandoTasaUltimoPago && editandoUltimoPagoInline
												? 'Actualizando...'
												: (Number.isFinite(tasaDetallePago) && tasaDetallePago > 0 ? `${formatMoney(tasaDetallePago)} Bs/${monedaCobro}` : '-')}
										</Typography>
									</Box>

									<Box sx={{ borderBottom: '1px solid #e5e7eb', pb: 1.6 }}>
										<Typography sx={{ fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#4b5563', fontWeight: 800 }}>Referencia</Typography>
										{metodoRequiereReferencia(ultimoPagoDraft.metodo_pago) ? (
											<TextField
												size="small"
												sx={inlineEditableFieldSx}
												disabled={!editandoUltimoPagoInline || guardandoUltimoPagoInline}
												value={ultimoPagoDraft.referencia}
												onChange={(e) => setUltimoPagoDraft((prev) => ({ ...prev, referencia: e.target.value.replace(/[^0-9]/g, '') }))}
												inputProps={{ minLength: 6 }}
											/>
										) : (
											<Typography sx={{ mt: 0.7, color: '#64748b', fontWeight: 700 }}>No aplica para este metodo</Typography>
										)}
									</Box>

										<Box sx={{ borderBottom: '1px solid #e5e7eb', pb: 1.6 }}>
											<Typography sx={{ fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#4b5563', fontWeight: 800 }}>Telefono de pago</Typography>
											<TextField
												size="small"
												sx={inlineEditableFieldSx}
												disabled={!editandoUltimoPagoInline || guardandoUltimoPagoInline}
												value={ultimoPagoDraft.telefono_pago || ''}
												onChange={(e) => setUltimoPagoDraft((prev) => ({ ...prev, telefono_pago: e.target.value.replace(/[^0-9]/g, '').slice(0, 10) }))}
												inputProps={{ inputMode: 'numeric', maxLength: 10 }}
											/>
											<Typography sx={{ mt: 0.45, color: '#64748b', fontSize: 12, fontWeight: 700 }}>
												Sin el 0 adelante.
											</Typography>
										</Box>

										<Box sx={{ borderBottom: '1px solid #e5e7eb', pb: 1.6 }}>
											<Typography sx={{ fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#4b5563', fontWeight: 800 }}>Cedula de pago</Typography>
											<TextField
												size="small"
												sx={inlineEditableFieldSx}
												disabled={!editandoUltimoPagoInline || guardandoUltimoPagoInline}
												value={ultimoPagoDraft.cedula_titular || ''}
												onChange={(e) => {
													const raw = String(e.target.value || '').toUpperCase();
													const limpio = raw.replace(/[^VEJG0-9-]/g, '');
													setUltimoPagoDraft((prev) => ({ ...prev, cedula_titular: limpio.slice(0, 14) }));
												}}
												inputProps={{ maxLength: 14 }}
											/>
											<Typography sx={{ mt: 0.45, color: '#64748b', fontSize: 12, fontWeight: 700 }}>
												Formato sugerido: V-12345678.
											</Typography>
										</Box>

									<Box sx={{ borderBottom: '1px solid #e5e7eb', pb: 1.6 }}>
										<Typography sx={{ fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#4b5563', fontWeight: 800 }}>Registrado por</Typography>
										<Typography sx={{ mt: 0.7, fontSize: { xs: 14, sm: 16 }, fontWeight: 700, color: '#0b2a57', lineHeight: 1.2 }}>
											{formatRegistradoPorPago(detallePago)}
										</Typography>
									</Box>

									<Box sx={{ borderBottom: '1px solid #e5e7eb', pb: 1.6 }}>
										<Typography sx={{ fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#4b5563', fontWeight: 800 }}>Nota</Typography>
										<TextField
											multiline
											minRows={2}
											size="small"
											sx={inlineEditableMultilineSx}
											disabled={!editandoUltimoPagoInline || guardandoUltimoPagoInline}
											value={ultimoPagoDraft.nota}
											onChange={(e) => setUltimoPagoDraft((prev) => ({ ...prev, nota: e.target.value.slice(0, 500) }))}
										/>
									</Box>

									<Box>
										<Typography sx={{ fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#4b5563', fontWeight: 800 }}>Comprobante</Typography>
										{detallePago.comprobante_url ? (
											<Button
												variant="text"
												startIcon={<InsertDriveFileIcon fontSize="small" />}
												onClick={() => handleVerComprobante(detallePago.comprobante_url)}
												sx={{ mt: 0.35, px: 0, color: '#ff8a00', fontWeight: 900, textTransform: 'none', fontSize: { xs: 14, sm: 16 } }}
											>
												Ver comprobante
											</Button>
										) : (
											<Typography sx={{ mt: 0.7, color: '#9ca3af', fontWeight: 700 }}>Sin comprobante</Typography>
										)}
										{editandoUltimoPagoInline && (
											<>
												<Box
													component="label"
													sx={{
														mt: 0.9,
														display: 'inline-flex',
														alignItems: 'center',
														gap: 0.8,
														cursor: guardandoUltimoPagoInline ? 'not-allowed' : 'pointer',
														color: '#0b2a57',
														fontWeight: 800,
														fontSize: 13
													}}
												>
													<InsertDriveFileIcon fontSize="small" />
													Subir nuevo comprobante
													<input
														type="file"
														hidden
														disabled={guardandoUltimoPagoInline}
														onChange={(e) => setUltimoPagoComprobante(e.target.files?.[0] || null)}
													/>
												</Box>
												{ultimoPagoComprobante && (
													<Box sx={{ mt: 0.55, display: 'flex', alignItems: 'center', gap: 0.7 }}>
														<Typography sx={{ color: '#475569', fontSize: 12, fontWeight: 700, maxWidth: 190, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
															{ultimoPagoComprobante.name}
														</Typography>
														<IconButton
															size="small"
															onClick={() => setUltimoPagoComprobante(null)}
															disabled={guardandoUltimoPagoInline}
															sx={{ p: 0.25 }}
														>
															<CloseIcon fontSize="small" sx={{ color: '#94a3b8', fontSize: 15 }} />
														</IconButton>
													</Box>
												)}
											</>
										)}
									</Box>

									{!pagoAgrupadoDetalle && (
									<Box sx={{ display: 'flex', justifyContent: { xs: 'flex-start', lg: 'flex-end' }, alignItems: 'flex-end', gap: 1.2, gridColumn: { lg: '2 / 3' }, justifySelf: { lg: 'end' } }}>
										<Button
											variant="contained"
											onClick={guardarUltimoPagoInline}
											disabled={guardandoUltimoPagoInline || !editandoUltimoPagoInline}
											sx={estiloGuardarPago}
										>
											{guardandoUltimoPagoInline ? 'Guardando...' : 'Guardar cambios'}
										</Button>
									</Box>
									)}
									</Box>
									</PagoTransaccionDetalle>
								</>
							) : (
								<Typography sx={{ color: '#334155' }}>{errorPagosDetalle ? 'No se pudo cargar el ultimo pago.' : 'No hay información de pago registrada.'}</Typography>
							)}
						</Box>

						{mensualidadDetalle && (
							<Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
								<Box role="group" aria-label="Resumen de la cuota"
									sx={{ bgcolor: '#ffffff', border: '1px solid #fed7aa',
										borderLeft: `4px solid ${esAumentoMontoDetalle ? '#f97316' : '#2563eb'}`,
										borderRadius: 2, p: { xs: 1.5, sm: 2 } }}>
									<Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, mb: 1.4, flexWrap: 'wrap' }}>
										<Typography sx={{ fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#4b5563', fontWeight: 800 }}>
											{tieneAjusteMontoDetalle ? 'Ajuste del monto' : 'Resumen de la cuota'}
										</Typography>
										{tieneAjusteMontoDetalle && <Chip size="small" label={tipoAjusteMontoDetalle}
											sx={{ bgcolor: esAumentoMontoDetalle ? '#ffedd5' : '#dbeafe', color: esAumentoMontoDetalle ? '#9a3412' : '#1d4ed8', fontWeight: 800 }} />}
										{resumenFinancieroDetalle?.cuotaExenta && <Chip size="small" label={mensualidadDetalle.estatus}
											sx={{ bgcolor: '#e3f2fd', color: '#0369a1', fontWeight: 800 }} />}
									</Box>
									{resumenFinancieroDetalle?.error ? <Alert severity="error">{resumenFinancieroDetalle.error}</Alert> : resumenFinancieroDetalle && <>
										<Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 1 }}>
											<Box>
												<Typography sx={{ fontSize: 10.5, color: '#64748b', fontWeight: 700 }}>TOTAL GENERADO</Typography>
												<Typography sx={{ mt: 0.25, color: '#0b2a57', fontWeight: 900 }}>
													{resumenFinancieroDetalle.totalGenerado === null ? 'No disponible' : formatMontoCorto(resumenFinancieroDetalle.totalGenerado)}
												</Typography>
												{obtenerMontoInscripcionVisual(mensualidadDetalle) > 0 ? <Typography sx={{ mt: 0.5, fontSize: 11, color: '#64748b' }}>
													Importes registrados: {Number(mensualidadDetalle.monto_inscripcion) > 0 ? 'Inscripción' : 'Reingreso'}: {formatMontoMensualRegistrado(obtenerMontoInscripcionVisual(mensualidadDetalle))}
													{' · '}Mensualidad: {formatMontoMensualRegistrado(obtenerBaseMensualInscripcion(mensualidadDetalle))}
													{resumenFinancieroDetalle.recargo > 0 && ` · Recargo: ${formatMontoCorto(resumenFinancieroDetalle.recargo)}`}
												</Typography> : resumenFinancieroDetalle.montoBase !== null && <Typography sx={{ mt: 0.5, fontSize: 11, color: '#64748b' }}>
													Base: {formatMontoCorto(resumenFinancieroDetalle.montoBase)}
													{' · '}Recargo: {resumenFinancieroDetalle.recargo === null ? 'No disponible' : formatMontoCorto(resumenFinancieroDetalle.recargo)}
												</Typography>}
											</Box>
											<Box>
												<Typography sx={{ fontSize: 10.5, color: '#64748b', fontWeight: 700 }}>SALDO A FAVOR APLICADO</Typography>
												<Typography sx={{ mt: 0.25, color: '#0b2a57', fontWeight: 900 }}>{formatMontoCorto(resumenFinancieroDetalle.creditoAplicado)}</Typography>
											</Box>
											<Box>
												<Typography sx={{ fontSize: 10.5, color: '#64748b', fontWeight: 700 }}>MONTO A PAGAR</Typography>
												<Typography sx={{ mt: 0.25, color: '#0b2a57', fontWeight: 900 }}>{formatMontoCorto(resumenFinancieroDetalle.importeNeto)}</Typography>
											</Box>
										</Box>
										{resumenFinancieroDetalle.aumento > 0 && <Typography sx={{ mt: 1, fontSize: 12, color: '#64748b' }}>Aumento: +{formatMontoCorto(resumenFinancieroDetalle.aumento)}</Typography>}
										{resumenFinancieroDetalle.reduccion > 0 && <Typography sx={{ mt: 1, fontSize: 12, color: '#64748b' }}>Reducción: −{formatMontoCorto(resumenFinancieroDetalle.reduccion)}</Typography>}
										{resumenFinancieroDetalle.cuotaExenta && resumenFinancieroDetalle.exoneracion !== null && <Typography sx={{ mt: 1, fontSize: 12, color: '#64748b' }}>
											Exoneración o exención: {formatMontoCorto(resumenFinancieroDetalle.exoneracion)}
										</Typography>}
										{resumenFinancieroDetalle.creditoEnRevision > 0 && <Typography sx={{ mt: 1, fontSize: 12, color: '#92400e' }}>
											Del saldo aplicado, {formatMontoCorto(resumenFinancieroDetalle.creditoEnRevision)} está en revisión.
										</Typography>}
										{resumenFinancieroDetalle.creditoPrevisto > 0 && <Typography sx={{ mt: 1, fontSize: 12, color: '#64748b' }}>
											Saldo previsto sin aplicar: {formatMontoCorto(resumenFinancieroDetalle.creditoPrevisto)}.
										</Typography>}
										{resumenFinancieroDetalle.pagosEnRevision && <Typography sx={{ mt: 1, fontSize: 12, color: '#92400e' }}>Hay pagos registrados en revisión.</Typography>}
										{resumenFinancieroDetalle.aviso && <Typography sx={{ mt: 1, fontSize: 12, color: '#64748b' }}>{resumenFinancieroDetalle.aviso}</Typography>}
										{resumenFinancieroDetalle.advertenciaSaldo && <Alert severity="warning" sx={{ mt: 1 }}>{resumenFinancieroDetalle.advertenciaSaldo}</Alert>}
									</>}
									{tieneAjusteMontoDetalle && <Box sx={{ mt: 1.4, pt: 1.2, borderTop: '1px solid #e2e8f0' }}>
										<Typography sx={{ fontSize: 10.5, letterSpacing: '0.1em', color: '#64748b', fontWeight: 800 }}>
											MOTIVO{fechaAjusteMontoDetalle ? ` · ${fechaAjusteMontoDetalle}` : ''}
										</Typography>
										<Typography sx={{ mt: 0.45, fontSize: 13, color: '#334155', lineHeight: 1.45 }}>
											{ajusteDescripcionDetalle || 'Sin motivo registrado'}
										</Typography>
									</Box>}
								</Box>
								<Accordion disableGutters expanded={informacionAdicionalAbierta}
									onChange={(_, expanded) => setInformacionAdicionalAbierta(expanded)}
									sx={{ border: '1px solid #e2e8f0', borderRadius: 2, boxShadow: 'none', '&::before': { display: 'none' } }}>
									<AccordionSummary expandIcon={<ExpandMoreIcon />}>
										<Typography sx={{ fontWeight: 800, color: '#0B0F2A' }}>Información adicional</Typography>
									</AccordionSummary>
									<AccordionDetails>
										<Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
											{Number(mensualidadDetalle?.saldo_a_favor_provisional) > 0 && (
												<Typography sx={{ fontSize: 12, color: '#92400e' }}>
													Saldo histórico en revisión de esta cuota: {formatMontoCorto(mensualidadDetalle.saldo_a_favor_provisional)} {monedaCobro}
												</Typography>
											)}
											{exentaSinDesgloseRecargo && <Typography sx={{ fontSize: 12, color: '#64748b' }}>
												No hay recargo vigente para esta cuota.
											</Typography>}
											{cuotaInicialSinRecargo && !exentaSinDesgloseRecargo && <Typography sx={{ fontSize: 12, color: '#64748b' }}>
												No hay recargo registrado para esta cuota.
											</Typography>}
											{desgloseRecargoDetalle && !exentaSinDesgloseRecargo && !cuotaInicialSinRecargo && (
												<Box
													role="group"
													aria-label="Desglose de recargo"
													sx={{
														bgcolor: '#ffffff',
														border: '1px solid #e8ebf2',
														borderRadius: 2,
														borderLeft: '4px solid #d6c7ff',
														p: { xs: 1.5, sm: 2 }
													}}
												>
													<Typography sx={{ fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#4b5563', fontWeight: 800, mb: 1.2 }}>
														Desglose de recargo
													</Typography>
													<Box sx={{ mb: 1.2, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
														<Typography sx={{ fontSize: 12, color: '#475569', fontWeight: 700 }}>
															Regla usada:
														</Typography>
														{diaRecargoPersonalizadoDetalle ? (
															<Chip
																size="small"
																label={`Personalizado: dia ${diaRecargoPersonalizadoDetalle}`}
																sx={{ bgcolor: '#fff7ed', color: '#9a3412', fontWeight: 800 }}
															/>
														) : (
															<Chip
																size="small"
																label="Global"
																sx={{ bgcolor: '#e2e8f0', color: '#475569', fontWeight: 700 }}
															/>
														)}
													</Box>
													<Typography sx={{ fontSize: 12, color: '#475569', fontWeight: 700, mb: 1.2 }}>
														Fecha aplicada: {fechaRecargoAplicadoTexto}
													</Typography>
													{resumenFinancieroDetalle?.error ? (
														<Alert severity="error">{resumenFinancieroDetalle.error}</Alert>
													) : resumenFinancieroDetalle && <>
														<Typography sx={{ fontSize: 12, color: '#64748b', mb: 1.2 }}>
															Importes antes de descontar pagos registrados.
														</Typography>
														<Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr 1fr', md: '1fr' }, gap: 1.2 }}>
															{[
																{ titulo: 'Monto base (sin recargo)', monto: resumenFinancieroDetalle.montoBase },
																{ titulo: 'Recargo aplicado', monto: resumenFinancieroDetalle.recargo, signo: '+' },
																{ titulo: 'Total con recargo (antes de ajustes)', monto: resumenFinancieroDetalle.totalGenerado },
																...(resumenFinancieroDetalle.aumento > 0 ? [{ titulo: 'Aumento', monto: resumenFinancieroDetalle.aumento, signo: '+' }] : []),
																...(resumenFinancieroDetalle.reduccion > 0 ? [{ titulo: 'Descuento o reducción', monto: resumenFinancieroDetalle.reduccion, signo: '−' }] : []),
																{ titulo: 'Saldo a favor aplicado', monto: resumenFinancieroDetalle.creditoAplicado },
																...(resumenFinancieroDetalle.cuotaExenta ? [{ titulo: 'Exoneración o exención', monto: resumenFinancieroDetalle.exoneracion, signo: '−' }] : []),
																{ titulo: 'Monto a pagar', monto: resumenFinancieroDetalle.importeNeto }
															].map(({ titulo, monto, signo }) => (
																<Box key={titulo}>
																	<Typography sx={{ fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: '#6b7280', fontWeight: 800 }}>
																		{titulo}
																	</Typography>
																	<Typography sx={{ mt: 0.35, color: '#0b2a57', fontWeight: 900 }}>
																		{monto === null ? 'No disponible' : `${monto > 0 ? signo || '' : ''}${formatMontoCorto(monto)} ${monedaCobro}`}
																	</Typography>
																</Box>
															))}
														</Box>
														{resumenFinancieroDetalle.creditoAplicado > 0 && <Typography sx={{ mt: 1.2, fontSize: 12, color: '#64748b' }}>
															El saldo a favor aplicado se descuenta de la cuota.
														</Typography>}
														{resumenFinancieroDetalle.creditoEnRevision > 0 && <Typography sx={{ mt: 1.2, fontSize: 12, color: '#92400e' }}>
															Del saldo aplicado, {formatMontoCorto(resumenFinancieroDetalle.creditoEnRevision)} {monedaCobro} está en revisión.
														</Typography>}
													</>}
													{puedeGestionarMensualidades && Number(desgloseRecargoDetalle.recargoAplicado || 0) > 0 && (
														<Button variant="outlined" onClick={solicitarRetiroRecargo}
															disabled={corrigiendoRecargo || confirmandoMensualidad || editorGrupoOpen}
															fullWidth sx={{ mt: 1.4, borderRadius: 999, fontWeight: 800 }}>
															{corrigiendoRecargo ? 'Corrigiendo...' : (pagoAgrupadoDetalle || pagosDetalle.some((pago) => pago.id_pago_agrupado) ? 'Retirar recargos del grupo' : 'Retirar recargo')}
														</Button>
													)}
												</Box>
											)}

											{historialNotasDetalle.length > 0 && (
												<Box>
													<Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.25 }}>
														<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
															<HistoryRoundedIcon sx={{ color: '#8ea0bc', fontSize: 19 }} />
															<Typography sx={{ fontSize: { xs: 16, sm: 19 }, fontWeight: 900, color: '#0b2a57', lineHeight: 1.15 }}>
																Historial de notas
															</Typography>
														</Box>
														<Chip label={`${historialNotasDetalle.length} total`} size="small" sx={{ bgcolor: '#d9e4f7', color: '#4b6ca7', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em' }} />
													</Box>

													<Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
														{historialNotasDetalle.map((item, idx) => {
															const actor = String(item?.actor_nombre || '').trim() || 'Usuario';
															const rol = String(item?.actor_rol || '').trim();
															const accion = String(item?.accion || '').trim() || 'edicion_manual';
															const fechaItem = item?.fecha ? formatFechaBonita(item.fecha) : '-';
															const anteriorMonto = Number(item?.anterior?.monto_esperado);
															const nuevoMonto = Number(item?.nuevo?.monto_esperado);
															const anteriorEstatus = item?.anterior?.estatus || '-';
															const nuevoEstatus = item?.nuevo?.estatus || '-';

															return (
																<Box
																	key={item?._id || `${accion}-${idx}`}
																	sx={{
																		bgcolor: '#ffffff',
																		border: '1px solid #e8ebf2',
																		borderRadius: 2,
																		borderLeft: '4px solid #d6c7ff',
																		px: 1.7,
																		py: 1.2
																	}}
																>
																	<Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
																		<Typography sx={{ fontWeight: 800, color: '#0b2a57' }}>
																			{actor}{rol ? ` (${rol})` : ''}
																		</Typography>
																		<Typography sx={{ color: '#64748b', fontSize: 12 }}>{fechaItem}</Typography>
																	</Box>
																	<Typography sx={{ mt: 0.5, color: '#334155', fontSize: 13 }}>
																		{String(item?.nota || '').trim()}
																	</Typography>
																	<Box sx={{ mt: 0.75, display: 'flex', gap: 0.7, flexWrap: 'wrap', alignItems: 'center' }}>
																		<Chip
																			size="small"
																			label={`Acción: ${accion}`}
																			sx={{ bgcolor: '#eef2ff', color: '#3730a3', fontWeight: 700 }}
																		/>
																		{Number.isFinite(anteriorMonto) && Number.isFinite(nuevoMonto) && (
																			<Chip
																				size="small"
																				label={`Monto: $${formatMoney(anteriorMonto)} - $${formatMoney(nuevoMonto)}`}
																				sx={{ bgcolor: '#ecfeff', color: '#0f766e', fontWeight: 700 }}
																			/>
																		)}
																		{(anteriorEstatus || nuevoEstatus) && (
																			<Chip
																				size="small"
																				label={`Estatus: ${anteriorEstatus} - ${nuevoEstatus}`}
																				sx={{ bgcolor: '#f1f5f9', color: '#334155', fontWeight: 700 }}
																			/>
																		)}
																	</Box>
																</Box>
															);
														})}
													</Box>
												</Box>
											)}
										</Box>
									</AccordionDetails>
								</Accordion>
							</Box>
						)}
					</Box>

					{((mensualidadDetalle?.monto_inscripcion !== undefined && mensualidadDetalle?.monto_inscripcion !== null)
						|| (mensualidadDetalle?.monto_primera_mensualidad !== undefined && mensualidadDetalle?.monto_primera_mensualidad !== null)
						|| (mensualidadDetalle?.monto_reingreso !== undefined && mensualidadDetalle?.monto_reingreso !== null)
						|| (mensualidadDetalle?.monto_mensualidad_reingreso !== undefined && mensualidadDetalle?.monto_mensualidad_reingreso !== null)
						|| (mensualidadDetalle?.monto_equivalente_bs !== undefined && mensualidadDetalle?.monto_equivalente_bs !== null)) && (
							<Box role="group" aria-label="Resumen de pagos"
								sx={{
									mt: 2,
									bgcolor: '#ffffff',
									border: '1px solid #e8ebf2',
									borderRadius: 2,
									p: { xs: 1.5, sm: 2 }
								}}
							>
								<Typography sx={{ fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#4b5563', fontWeight: 800, mb: 1.2 }}>
									{Number(mensualidadDetalle?.monto_inscripcion) > 0 ? 'Desglose de inscripción y mensualidad'
										: Number(mensualidadDetalle?.monto_reingreso) > 0 ? 'Desglose de reingreso y mensualidad' : 'Resumen de pagos'}
								</Typography>
								<Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.2 }}>
									{mensualidadDetalle?.monto_inscripcion !== undefined && mensualidadDetalle?.monto_inscripcion !== null && (
										<Box>
											<Typography sx={{ fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: '#6b7280', fontWeight: 800 }}>
												Monto de inscripcion
											</Typography>
											<Typography sx={{ mt: 0.35, color: '#0b2a57', fontWeight: 900 }}>
												{`${simboloMonedaCobro}${formatMoney(mensualidadDetalle?.monto_inscripcion)} ${monedaCobro}`}
											</Typography>
										</Box>
									)}
									{((mensualidadDetalle?.monto_primera_mensualidad !== undefined && mensualidadDetalle?.monto_primera_mensualidad !== null)
										|| Number(mensualidadDetalle?.monto_inscripcion) > 0) && (
										<Box>
											<Typography sx={{ fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: '#6b7280', fontWeight: 800 }}>
												Monto de primera mensualidad
											</Typography>
											<Typography sx={{ mt: 0.35, color: '#0b2a57', fontWeight: 900 }}>
												{formatMontoMensualRegistrado(mensualidadDetalle?.monto_primera_mensualidad)}
											</Typography>
										</Box>
									)}
									{mensualidadDetalle?.monto_reingreso !== undefined && mensualidadDetalle?.monto_reingreso !== null && (
										<Box>
											<Typography sx={{ fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: '#6b7280', fontWeight: 800 }}>
												Monto de reingreso
											</Typography>
											<Typography sx={{ mt: 0.35, color: '#0b2a57', fontWeight: 900 }}>
												{`${simboloMonedaCobro}${formatMoney(mensualidadDetalle?.monto_reingreso)} ${monedaCobro}`}
											</Typography>
										</Box>
									)}
									{((mensualidadDetalle?.monto_mensualidad_reingreso !== undefined && mensualidadDetalle?.monto_mensualidad_reingreso !== null)
										|| Number(mensualidadDetalle?.monto_reingreso) > 0) && (
										<Box>
											<Typography sx={{ fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: '#6b7280', fontWeight: 800 }}>
												Monto de mensualidad de reingreso
											</Typography>
											<Typography sx={{ mt: 0.35, color: '#0b2a57', fontWeight: 900 }}>
												{formatMontoMensualRegistrado(mensualidadDetalle?.monto_mensualidad_reingreso)}
											</Typography>
										</Box>
									)}
									{mensualidadDetalle?.monto_equivalente_bs !== undefined && mensualidadDetalle?.monto_equivalente_bs !== null && (
										<Box>
											<Typography sx={{ fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: '#6b7280', fontWeight: 800 }}>
												Equivalente total en Bs
											</Typography>
											<Typography sx={{ mt: 0.35, color: '#0b2a57', fontWeight: 900 }}>
												{`Bs ${formatMoney(mensualidadDetalle?.monto_equivalente_bs)}`}
											</Typography>
										</Box>
									)}
								</Box>
							</Box>
						)}
					{pagosDetalle.length > 0 && (
						<Box sx={{ mt: 3.25 }}>
							<Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.25 }}>
								<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
									<HistoryRoundedIcon sx={{ color: '#8ea0bc', fontSize: 19 }} />
									<Typography sx={{ fontSize: { xs: 16, sm: 19 }, fontWeight: 900, color: '#0b2a57', lineHeight: 1.15 }}>
										{mensualidadDetalle?.id_alumno?.habilitar_pago_cuotas === true ? 'Historial de abonos' : 'Historial de pagos'}
									</Typography>
								</Box>
								<Chip label={`${pagosDetalle.length} total`} size="small" sx={{ bgcolor: '#d9e4f7', color: '#4b6ca7', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em' }} />
							</Box>

							<Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
								{pagosDetalle.map((pago, idx) => (
									<Box
										key={pago._id || idx}
										sx={{
											bgcolor: '#ffffff',
											border: '1px solid #e8ebf2',
											borderRadius: 2,
											borderLeft: '4px solid #c9daf6',
											px: 1.7,
											py: 1.2,
											display: 'grid',
											gridTemplateColumns: { xs: '1fr', md: '1.05fr 1.15fr 0.85fr 0.85fr 1fr minmax(140px, 0.8fr) 136px' },
											alignItems: 'center',
											gap: 1.3
										}}
									>
										<Box>
											<Typography sx={{ fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: '#6b7280', fontWeight: 800 }}>Pago #{idx + 1}</Typography>
											<Typography sx={{ fontWeight: 800, color: '#0b2a57', mt: 0.25 }}>{pago.metodo_pago || '-'}</Typography>
											{pago.estado_verificacion && (
												<Chip size="small" sx={{ mt: 0.5 }} color={pago.estado_verificacion === 'pendiente' ? 'warning' : 'success'}
													label={{ pendiente: 'Pendiente de verificación', conciliado: 'Conciliado',
														confirmado_manual: 'Confirmado manualmente', historico: 'Histórico' }[pago.estado_verificacion]} />
											)}
										</Box>
										<Box>
											<Typography sx={{ fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: '#6b7280', fontWeight: 800 }}>Monto</Typography>
											<Typography sx={{ fontWeight: 900, color: '#0b2a57', mt: 0.25 }}>{formatMontoConBs(pago)}</Typography>
											{formatMontoAplicado(pago) && (
												<Typography sx={{ color: '#64748b', fontSize: 12, fontWeight: 700, mt: 0.2 }}>
													{formatMontoAplicado(pago)}
												</Typography>
											)}
											{formatMontoEsperadoPago(pago, mensualidadDetalle?.monto_esperado, true) !== '-' && (
												<Typography sx={{ color: '#64748b', fontSize: 12, fontWeight: 700, mt: 0.2 }}>
													Esperado: {formatMontoEsperadoPago(pago, mensualidadDetalle?.monto_esperado, true)}
												</Typography>
											)}
											{existeAjusteManualMontoEsperadoBs(pago, mensualidadDetalle?.monto_esperado) && (
												<Chip
													size="small"
													label="Monto esperado Bs ajustado"
													sx={{ mt: 0.45, bgcolor: '#fff7ed', color: '#9a3412', fontWeight: 800 }}
												/>
											)}
											{desgloseRecargoDetalle && (
												<Box sx={{ mt: 0.35, display: 'grid', gap: 0.15 }}>
													<Typography sx={{ color: '#64748b', fontSize: 11.5, fontWeight: 700 }}>
														Base: {simboloMonedaCobro}{formatMoney(desgloseRecargoDetalle.montoSinRecargo)}
													</Typography>
													<Typography sx={{ color: '#64748b', fontSize: 11.5, fontWeight: 700 }}>
														Recargo: {simboloMonedaCobro}{formatMoney(desgloseRecargoDetalle.recargoAplicado)}
													</Typography>
													<Typography sx={{ color: '#64748b', fontSize: 11.5, fontWeight: 700 }}>
														Total: {simboloMonedaCobro}{formatMoney(desgloseRecargoDetalle.totalConRecargo)}
													</Typography>
												</Box>
											)}
										</Box>
										<Box>
											<Typography sx={{ fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: '#6b7280', fontWeight: 800 }}>Fecha</Typography>
											<Typography sx={{ color: '#334155', mt: 0.25 }}>{formatFechaBonita(pago.fecha_pago)}</Typography>
										</Box>
										<Box>
											<Typography sx={{ fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: '#6b7280', fontWeight: 800 }}>Tasa</Typography>
											<Typography sx={{ color: '#334155', mt: 0.25, fontWeight: 700 }}>{formatTasaAplicada(pago)}</Typography>
										</Box>
										<Box>
											<Typography sx={{ fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: '#6b7280', fontWeight: 800 }}>Referencia</Typography>
											<Typography sx={{ color: '#4c6690', fontWeight: 700, mt: 0.25 }}>{pago.referencia || '-'}</Typography>
											<Typography sx={{ color: '#334155', fontWeight: 700, mt: 0.25, fontSize: 12 }}>
												Tel: {getTelefonoPagoDesdeRegistro(pago) || '-'}
											</Typography>
											<Typography sx={{ color: '#334155', fontWeight: 700, mt: 0.25, fontSize: 12 }}>
												Ced: {getCedulaPagoDesdeRegistro(pago) || '-'}
											</Typography>
											<Typography sx={{ color: '#334155', fontWeight: 700, mt: 0.35, fontSize: 12 }}>
												Registrado por: {formatRegistradoPorPago(pago)}
											</Typography>
										</Box>
										<Box>
											<Typography sx={{ fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: '#6b7280', fontWeight: 800 }}>Nota</Typography>
											<Typography
												sx={{
													color: '#334155',
													fontWeight: 700,
													mt: 0.25,
													overflow: 'hidden',
													textOverflow: 'ellipsis',
													whiteSpace: 'nowrap',
													maxWidth: { xs: '100%', md: 180 }
												}}
												title={String(pago.nota || '').trim() || '-'}
											>
												{String(pago.nota || '').trim() || '-'}
											</Typography>
											{pago.solicita_revision_recargo && (
												<Chip
													size="small"
													label="Solicita revision"
													sx={{ mt: 0.6, bgcolor: '#fff7ed', color: '#9a3412', fontWeight: 800 }}
												/>
											)}
										</Box>
										<Box sx={{ display: 'flex', gap: 0.6, flexWrap: 'nowrap', justifyContent: { xs: 'flex-start', md: 'flex-end' }, alignItems: 'center', height: '100%' }}>
											{hasPermission('mensualidades.manage') && pago.estado_verificacion === 'pendiente' && !pago.id_pago_agrupado && (
												<Tooltip title="Confirmar pago">
													<span><IconButton size="small" aria-label={`Confirmar pago #${idx + 1}`}
														disabled={confirmandoMensualidad || confirmandoPagoIndividual || corrigiendoRecargo || editandoUltimoPagoInline}
														onClick={() => { setErrorConfirmacionIndividual(null); setPagoAConfirmar(pago); }}
														sx={{ bgcolor: '#e4f6e8', color: '#15803d', '&:hover': { bgcolor: '#cef0d5' } }}>
														<CheckCircleOutlineRoundedIcon fontSize="small" />
													</IconButton></span>
												</Tooltip>
											)}
											{pago.comprobante_url && (
												<IconButton size="small" onClick={() => handleVerComprobante(pago.comprobante_url)} sx={{ bgcolor: '#f3f4f6', '&:hover': { bgcolor: '#e9edf3' } }}>
													<InsertDriveFileIcon fontSize="small" sx={{ color: '#4b5563' }} />
												</IconButton>
											)}
											<Tooltip title="Editar pago">
												<IconButton size="small" aria-label="Editar pago" onClick={() => handleEditarPago(pago)} sx={{ bgcolor: '#e0f1fb', '&:hover': { bgcolor: '#d1e9f8' } }}>
													<EditIcon fontSize="small" sx={{ color: '#0a78b8' }} />
												</IconButton>
											</Tooltip>
											{hasPermission('mensualidades.manage') && (!pago.id_pago_agrupado || ['En revision', 'Conciliado'].includes(pagoAgrupadoDetalle?.estado)) && (
												<Tooltip title={pago.id_pago_agrupado ? 'Eliminar pago para todos los atletas' : 'Eliminar pago'}>
													<span><IconButton aria-label={pago.id_pago_agrupado ? 'Eliminar grupo desde historial' : 'Eliminar pago desde historial'} size="small" onClick={() => solicitarEliminarPago(pago)} disabled={cargandoGrupoEliminar || !!eliminandoPagoId || confirmandoMensualidad || corrigiendoRecargo} sx={{ bgcolor: '#fdecec', '&:hover': { bgcolor: '#fbdede' } }}>
														<DeleteOutlineIcon fontSize="small" sx={{ color: '#d32727' }} />
													</IconButton></span>
												</Tooltip>
											)}
										</Box>
									</Box>
								))}
							</Box>
						</Box>
					)}
				</DialogContent>
				<DialogActions sx={{ px: 3, pb: 2.25, bgcolor: '#f3f5fb', justifyContent: 'flex-end' }}>
					{mensualidadDetalle?.estatus === 'Pagado' && (
						<ReciboPagoButton mensualidadId={mensualidadDetalle._id} label="Compartir / Descargar Recibo" destacado />
					)}
					{(mensualidadDetalle?.estatus || '').toLowerCase() === 'en revision' && (
						<Button
							onClick={solicitarConfirmarMensualidad}
							variant="contained"
							disabled={editandoUltimoPagoInline}
							sx={{ bgcolor: '#0e1334', color: '#fff', boxShadow: 'none', '&:hover': { bgcolor: '#0b102b', boxShadow: 'none' }, borderRadius: 999, px: 2.2, fontWeight: 800 }}
						>
							{pagoAgrupadoDetalle ? 'Confirmar pago agrupado' : 'Confirmar mensualidad'}
						</Button>
					)}
				</DialogActions>
			</Dialog>
			<Dialog
				open={confirmarRetiroRecargoOpen}
				onClose={() => !corrigiendoRecargo && setConfirmarRetiroRecargoOpen(false)}
				maxWidth="sm"
				fullWidth
			>
				<DialogTitle sx={{ fontWeight: 800, color: '#0f172a' }}>{retiroRecargoGrupo ? 'Retirar recargos del grupo' : 'Advertencia'}</DialogTitle>
				<DialogContent>
					<Alert severity="warning" sx={{ mb: 1.5 }}>
						{retiroRecargoGrupo
							? `Esta accion retirara los recargos de ${retiroRecargoGrupo.recargos.length} ${retiroRecargoGrupo.recargos.length === 1 ? 'mensualidad' : 'mensualidades'} de las atletas del grupo.`
							: 'Esta acción quitará el recargo aplicado y recalculará la mensualidad al monto base.'}
					</Alert>
					{!retiroRecargoGrupo && <Typography sx={{ color: '#334155', lineHeight: 1.6 }}>
						La mensualidad quedará con el monto base sin recargo ({simboloMonedaCobro}
						{formatMoney(Number(mensualidadDetalle?.monto_sin_recargo_usd ?? 0))} {monedaCobro}). ¿Deseas continuar?
					</Typography>}
					{retiroRecargoGrupo && (
						<>
						{retiroRecargoGrupo.recargos.map((item) => (
							<Box key={item.id_mensualidad} sx={{ py: 1, borderBottom: '1px solid #e2e8f0', minWidth: 0, overflowWrap: 'anywhere' }}>
								<Typography sx={{ fontWeight: 700 }}>{item.alumno_nombre}</Typography>
								<Typography variant="body2" sx={{ color: '#475569' }}>
									Recargo a retirar: {simboloMonedaCobro}{formatMoney(item.recargo_aplicado_usd)} {monedaCobro}. Monto base: {simboloMonedaCobro}{formatMoney(item.monto_sin_recargo_usd)} {monedaCobro}.
								</Typography>
							</Box>
						))}
						<Alert severity="info" sx={{ mt: 1.5 }}>
							La transferencia {retiroRecargoGrupo.codigo} se conserva en {simboloMonedaCobro}{formatMoney(retiroRecargoGrupo.monto_total)} {monedaCobro}.
							Los importes pagados no se reducen. El excedente de cada atleta se registra en su propio saldo a favor.
						</Alert>
						</>
					)}
				</DialogContent>
				<DialogActions>
					<Button onClick={() => setConfirmarRetiroRecargoOpen(false)} disabled={corrigiendoRecargo}>
						Cancelar
					</Button>
					<Button
						variant="contained"
						onClick={confirmarRetiroRecargo}
						disabled={corrigiendoRecargo}
						sx={{ bgcolor: '#f59e0b', color: '#fff', '&:hover': { bgcolor: '#d97706' }, boxShadow: 'none' }}
					>
						{corrigiendoRecargo ? 'Retirando...' : (retiroRecargoGrupo ? 'Retirar todos los recargos' : 'Sí, retirar recargo')}
					</Button>
				</DialogActions>
			</Dialog>
			<Dialog
				open={Boolean(pagoAConfirmar)}
				onClose={() => !confirmandoPagoIndividual && setPagoAConfirmar(null)}
				maxWidth="xs"
				fullWidth
				aria-labelledby="confirmar-pago-individual-titulo"
				PaperProps={{ sx: { borderRadius: 3 } }}
			>
				<DialogTitle id="confirmar-pago-individual-titulo" sx={{ fontWeight: 800, color: '#0f172a' }}>
					Confirmar pago individual
				</DialogTitle>
				<DialogContent>
					<Typography sx={{ color: '#334155' }}>
						¿Deseas confirmar manualmente este pago?
					</Typography>
					<Box sx={{ mt: 1.5, p: 1.5, border: '1px solid #e2e8f0', borderRadius: 2, bgcolor: '#f8fafc', overflowWrap: 'anywhere' }}>
						<Typography variant="body2" sx={{ color: '#475569' }}>
							<strong>Método:</strong> {pagoAConfirmar?.metodo_pago || '-'}
						</Typography>
						<Typography variant="body2" sx={{ color: '#475569', mt: 0.5 }}>
							<strong>Monto:</strong> {formatMontoConBs(pagoAConfirmar)}
						</Typography>
						<Typography variant="body2" sx={{ color: '#475569', mt: 0.5 }}>
							<strong>Referencia:</strong> {pagoAConfirmar?.referencia || '-'}
						</Typography>
					</Box>
					<Alert severity="warning" sx={{ mt: 1.5 }}>
						Los demás pagos pendientes no se confirmarán.
					</Alert>
					{errorConfirmacionIndividual && (
						<Alert severity="error" sx={{ mt: 2 }}>
							{errorConfirmacionIndividual.mensaje}
							{errorConfirmacionIndividual.pagos.length > 0 && (
								<Box component="ul" sx={{ pl: 2, mb: 0 }}>
									{errorConfirmacionIndividual.pagos.map((pago, indice) => (
										<li key={`${pago.registro_tipo || 'restringido'}-${pago.pago_id || indice}`}>
											{pago.alumno}{pago.contexto ? ` — ${pago.contexto}` : ''}
										</li>
									))}
								</Box>
							)}
						</Alert>
					)}
				</DialogContent>
				<DialogActions sx={{ px: 3, pb: 2 }}>
					<Button variant="outlined" autoFocus onClick={() => setPagoAConfirmar(null)} disabled={confirmandoPagoIndividual}
						sx={{ borderColor: '#94a3b8', color: '#475569', '&:hover': { borderColor: '#64748b', bgcolor: '#f8fafc' } }}>
						Cancelar
					</Button>
					<Button variant="contained" onClick={confirmarPagoIndividual} disabled={confirmandoPagoIndividual}
						sx={{ bgcolor: '#0e1334', color: '#fff', boxShadow: 'none', '&:hover': { bgcolor: '#0b102b', boxShadow: 'none' } }}>
						{confirmandoPagoIndividual ? 'Confirmando...' : 'Confirmar manualmente'}
					</Button>
				</DialogActions>
			</Dialog>
			<Dialog
				open={confirmarPagoOpen}
				onClose={() => !confirmandoMensualidad && setConfirmarPagoOpen(false)}
				maxWidth="xs"
				fullWidth
			>
				<DialogTitle sx={{ fontWeight: 800, color: '#0f172a' }}>
					{pagoAgrupadoDetalle ? 'Confirmar pago agrupado' : 'Confirmar mensualidad'}
				</DialogTitle>
				<DialogContent>
					{conflictoConfirmacion && (
						<Alert severity="error" sx={{ mb: 2 }}>
							{conflictoConfirmacion.mensaje}
							<Box component="ul" sx={{ pl: 2, mb: 0 }}>
								{conflictoConfirmacion.pagos.map((pago, indice) => (
									<li key={`${pago.registro_tipo || 'restringido'}-${pago.pago_id || indice}`}>
										{pago.alumno}{pago.contexto ? ` — ${pago.contexto}` : ''}
									</li>
								))}
							</Box>
						</Alert>
					)}
					{pagoAgrupadoDetalle ? (
						<Alert severity="warning" sx={{ mt: 0.5 }}>
							Confirmarás manualmente la transferencia completa de {simboloMonedaCobro}{formatMoney(pagoAgrupadoDetalle.monto_total)}. Se actualizarán las {pagoAgrupadoDetalle.cantidad_atletas} mensualidades vinculadas; solo pasarán a pagadas si cumplen las condiciones de pago y verificación.
						</Alert>
					) : (
						<Typography sx={{ color: '#334155' }}>
							Se confirmarán manualmente los pagos individuales de esta mensualidad, no solo uno. Esto no registra una conciliación bancaria.
						</Typography>
					)}
				</DialogContent>
				<DialogActions>
					<Button onClick={() => setConfirmarPagoOpen(false)} disabled={confirmandoMensualidad}>
						Cancelar
					</Button>
					<Button
						variant="contained"
						onClick={confirmarMensualidad}
						disabled={confirmandoMensualidad}
						sx={{ bgcolor: '#0e1334', color: '#fff', '&:hover': { bgcolor: '#0b102b' }, boxShadow: 'none' }}
					>
						{confirmandoMensualidad ? 'Confirmando...' : 'Si, confirmar'}
					</Button>
				</DialogActions>
			</Dialog>
			<Dialog open={comprobanteDialogOpen} onClose={() => setComprobanteDialogOpen(false)} maxWidth="md" fullWidth>
				<DialogTitle>Comprobante</DialogTitle>
				<DialogContent>
					{comprobanteUrl ? (
						<Box sx={{ display: 'flex', justifyContent: 'center' }}>
							{comprobanteTipo === 'pdf' ? (
								<iframe
									src={comprobanteUrl}
									title="Comprobante"
									style={{ width: '100%', height: '70vh', border: 'none' }}
								/>
							) : (
								<img src={comprobanteUrl} alt="Comprobante" style={{ maxWidth: '100%', maxHeight: '70vh', borderRadius: 8 }} />
							)}
						</Box>
					) : (
						<Typography>No hay comprobante disponible.</Typography>
					)}
				</DialogContent>
				<DialogActions>
					<Button onClick={() => setComprobanteDialogOpen(false)}>Cerrar</Button>
				</DialogActions>
			</Dialog>
			<Dialog
				open={modalExportExcelOpen}
				onClose={() => setModalExportExcelOpen(false)}
				maxWidth="sm"
				fullWidth
			>
				<DialogTitle sx={{ fontWeight: 800, color: '#0f172a' }}>Exportar Excel</DialogTitle>
				<DialogContent>
					<Typography sx={{ color: '#64748b', mb: 1.5 }}>
						Se exportarán las mensualidades visibles según los filtros actuales, ordenadas por fecha de pago de la más antigua a la más reciente. Las mensualidades sin fecha de pago quedarán al final. Elige qué columna(s) de nombre incluir.
					</Typography>
					<FormGroup>
						<FormControlLabel
							control={<Checkbox checked={opcionesExportExcel.incluirNombreAtleta} onChange={(e) => setOpcionesExportExcel((prev) => ({ ...prev, incluirNombreAtleta: e.target.checked }))} />}
							label="Incluir nombre de atleta"
						/>
						<FormControlLabel
							control={<Checkbox checked={opcionesExportExcel.incluirNombreRepresentante} onChange={(e) => setOpcionesExportExcel((prev) => ({ ...prev, incluirNombreRepresentante: e.target.checked }))} />}
							label="Incluir nombre de representante"
						/>
					</FormGroup>
				</DialogContent>
				<DialogActions>
					<Button onClick={() => setModalExportExcelOpen(false)}>
						Cancelar
					</Button>
					<Button variant="contained" onClick={exportarExcelSeleccionado}>
						Aplicar
					</Button>
				</DialogActions>
			</Dialog>
			<Dialog
				open={modalEditarMensualidadOpen}
				onClose={cerrarModalEditarMensualidad}
				maxWidth="md"
				fullWidth
				aria-labelledby="editar-mensualidad-titulo"
			>
				<DialogTitle id="editar-mensualidad-titulo" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, fontWeight: 800, color: '#0f172a' }}>
					Editar mensualidad
					<IconButton aria-label="Cerrar edición de mensualidad" onClick={cerrarModalEditarMensualidad}
						disabled={guardandoEdicionMensualidad} size="small" sx={{ color: '#6b7280' }}>
						<CloseIcon fontSize="small" />
					</IconButton>
				</DialogTitle>
				<DialogContent>
					{mensualidadAEditar && (
						<Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 3, rowGap: 0.5, mt: 0.5, p: 1.25, borderRadius: 2, bgcolor: '#f8fafc', border: '1px solid #e2e8f0' }}>
							<Typography variant="body2" sx={{ flex: '1 1 240px', overflowWrap: 'anywhere' }}><b>Alumno:</b> {mensualidadAEditar.id_alumno ? `${mensualidadAEditar.id_alumno.nombres || ''} ${mensualidadAEditar.id_alumno.apellidos || ''}`.trim() : '-'}</Typography>
							<Typography variant="body2"><b>Mes:</b> {meses[(mensualidadAEditar.mes || 1) - 1] || '-'}</Typography>
							<Typography variant="body2"><b>Estado actual:</b> {mensualidadAEditar.estatus || '-'}</Typography>
						</Box>
					)}
					<Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1.15fr) minmax(0, 1fr)' }, gap: { xs: 2, sm: 3 }, mt: 2 }}>
						<Box sx={{ minWidth: 0 }}>
							<TextField
								label={`Monto base sin recargo (${monedaCobro})`}
								type="number"
								fullWidth
								margin="none"
								value={editarMontoBase}
								onChange={(e) => setEditarMontoBase(e.target.value)}
								inputProps={{ min: 0, step: '0.01', 'aria-describedby': 'edicion-mensualidad-alcance' }}
								InputProps={{ startAdornment: <InputAdornment position="start">{simboloMonedaCobro}</InputAdornment> }}
								disabled={exonerarEdicion}
							/>
							<Box role="note" aria-label="Alcance del ajuste"
								sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.25, p: 1.5, mt: 1.25,
									borderRadius: 2, bgcolor: '#f8fafc', border: '1px solid #e2e8f0',
									borderLeft: '3px solid', borderLeftColor: exonerarEdicion ? 'warning.main' : 'secondary.main' }}>
								<InfoOutlinedIcon aria-hidden="true" sx={{ fontSize: 18, mt: 0.25, color: exonerarEdicion ? 'warning.main' : 'secondary.main' }} />
								<Box>
									<Typography sx={{ fontSize: 12, fontWeight: 800, color: '#0B0F2A', mb: 0.5 }}>
										{exonerarEdicion ? 'Exonerar esta cuota' : 'Solo se modifica el monto base'}
									</Typography>
									<Typography id="edicion-mensualidad-alcance" sx={{ fontSize: 12, lineHeight: 1.6, color: '#475569' }}>
										{exonerarEdicion
											? 'La exoneracion anula el monto base y el recargo de esta cuota. El total final sera cero.'
											: <>El recargo se conserva y se suma a la base. Para quitarlo, usa <Box component="span" sx={{ fontWeight: 700, color: '#0B0F2A' }}>Retirar recargo</Box> en el detalle de la mensualidad.</>}
									</Typography>
								</Box>
							</Box>
							<TextField
								select
								label="Estatus"
								fullWidth
								margin="normal"
								value={editarEstatus}
								onChange={(e) => setEditarEstatus(e.target.value)}
							>
								<MenuItem value="sin_cambio">Sin cambio</MenuItem>
								<MenuItem value="exonerado">Exonerado</MenuItem>
							</TextField>
							<TextField
								label="Nota del cambio"
								fullWidth
								margin="normal"
								multiline
								minRows={2}
								value={editarNota}
								onChange={(e) => setEditarNota(e.target.value)}
								helperText="Indica el motivo. Quedará registrado en la mensualidad."
								FormHelperTextProps={{ sx: { color: '#6b7280' } }}
								required
							/>
						</Box>
						<Box sx={{ minWidth: 0 }}>
							{desgloseEdicion && (
								<Box role="group" aria-label="Desglose actual" sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 1 }}>
									{[
										{ etiqueta: 'Base actual', monto: desgloseEdicion.montoSinRecargo },
										{ etiqueta: 'Recargo actual', monto: desgloseEdicion.recargoAplicado },
										{ etiqueta: 'Total actual', monto: desgloseEdicion.totalConRecargo }
									].map(({ etiqueta, monto }) => (
										<Box key={etiqueta} sx={{ p: 1.25, minWidth: 0, border: '1px solid #e2e8f0', borderRadius: 2, bgcolor: '#f8fafc' }}>
											<Typography sx={{ fontSize: 11, color: '#64748b', mb: 0.5 }}>{etiqueta}</Typography>
											<Typography sx={{ fontSize: 15, fontWeight: 800, color: '#0f172a', overflowWrap: 'anywhere' }}>
												{simboloMonedaCobro}{formatMoney(monto)} {monedaCobro}
											</Typography>
										</Box>
									))}
								</Box>
							)}
							<Box role="group" aria-label="Vista previa al guardar" aria-live="polite" aria-atomic="true"
								sx={{ mt: 1.5, p: 2, borderRadius: 2, bgcolor: '#f8fafc', border: '1px solid #e2e8f0' }}>
								<Typography sx={{ fontSize: 12, fontWeight: 800, color: '#0B0F2A', mb: 1 }}>Vista previa al guardar</Typography>
								{totalEdicion === null ? (
									<Typography variant="body2">Ingresa un monto base valido para ver el total.</Typography>
								) : (
									<>
										<Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, mb: 0.75 }}>
											<Typography variant="body2">Monto base</Typography>
											<Typography variant="body2" sx={{ fontWeight: 700 }}>{simboloMonedaCobro}{formatMoney(exonerarEdicion ? 0 : montoBaseEdicion)} {monedaCobro}</Typography>
										</Box>
										<Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, mb: 1.25 }}>
											<Typography variant="body2">Recargo</Typography>
											<Typography variant="body2" sx={{ fontWeight: 700 }}>{simboloMonedaCobro}{formatMoney(exonerarEdicion ? 0 : recargoEdicion)} {monedaCobro}</Typography>
										</Box>
										<Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, pt: 1.25, borderTop: '1px solid #e2e8f0' }}>
											<Typography sx={{ fontWeight: 800, color: '#0B0F2A' }}>Total final</Typography>
											<Typography sx={{ fontSize: 22, fontWeight: 900, color: '#0B0F2A' }}>{simboloMonedaCobro}{formatMoney(totalEdicion)} {monedaCobro}</Typography>
										</Box>
										<Typography sx={{ fontSize: 11, color: '#475569', mt: 0.75 }}>Total de la cuota, antes de descontar pagos registrados.</Typography>
									</>
								)}
							</Box>
						</Box>
					</Box>
				</DialogContent>
				<DialogActions>
					<Button onClick={cerrarModalEditarMensualidad} disabled={guardandoEdicionMensualidad}
						sx={{ color: '#64748b' }}>
						Cancelar
					</Button>
					<Button variant="contained" onClick={guardarEdicionMensualidad} disabled={guardandoEdicionMensualidad || !montoBaseEdicionValido || !editarNota.trim()}>
						{guardandoEdicionMensualidad ? 'Guardando...' : 'Guardar cambios'}
					</Button>
				</DialogActions>
			</Dialog>
			<Dialog
				open={confirmarEliminarOpen}
				onClose={() => {
					if (eliminandoPagoId || cargandoGrupoEliminar) return;
					setConfirmarEliminarOpen(false);
					setPagoAEliminar(null);
				}}
				maxWidth="xs"
				fullWidth
				aria-labelledby="eliminar-pago-admin-titulo"
			>
				<DialogTitle id="eliminar-pago-admin-titulo" sx={{ fontWeight: 800, color: '#b91c1c' }}>{pagoAEliminar?.id_pago_agrupado ? 'Eliminar pago agrupado' : 'Eliminar pago'}</DialogTitle>
				<DialogContent>
					<Typography sx={{ color: '#334155' }}>
						{pagoAEliminar?.id_pago_agrupado
							? 'Se eliminara la transferencia completa para todos los atletas indicados. Se recalcularan sus mensualidades y saldos a favor. No se puede deshacer esta accion.'
							: '¿Seguro que deseas eliminar este pago? Esta acción recalculará el estado de la mensualidad y no se puede deshacer.'}
					</Typography>
					<Typography sx={{ mt: 1.5, color: '#92400e' }}>
						Si existe un recibo, se anulará. Si el pago estaba conciliado, su movimiento bancario quedará disponible nuevamente.
					</Typography>
					{cargandoGrupoEliminar && <Typography role="status" sx={{ mt: 1.5 }}>Cargando pago agrupado...</Typography>}
					{pagoAEliminar?.grupo && (
						<Box sx={{ mt: 1.5 }}>
							<Typography>Bs {formatMoney(pagoAEliminar.grupo.pago.monto_total_bs)} / {simboloMonedaCobro}{formatMoney(pagoAEliminar.grupo.pago.monto_total)} {monedaCobro}</Typography>
							<Box component="ul" sx={{ pl: 2.5 }}>
								{pagoAEliminar.grupo.asignaciones.map((item) => <Typography component="li" key={item.id_mensualidad} sx={{ overflowWrap: 'anywhere' }}>{item.alumno_nombre} · {item.mes}/{item.anio}</Typography>)}
							</Box>
						</Box>
					)}
					{errorEliminarPago && <Alert severity="error" sx={{ mt: 1.5 }}>{errorEliminarPago}</Alert>}
					{pagoAEliminar && !pagoAEliminar.id_pago_agrupado && (
						<Box sx={{ mt: 1.5, p: 1.25, borderRadius: 2, bgcolor: '#f8fafc', border: '1px solid #e2e8f0' }}>
							<Typography variant="body2"><b>Método:</b> {pagoAEliminar.metodo_pago || '-'}</Typography>
							<Typography variant="body2">
								<b>Monto:</b> {Number.isFinite(Number(pagoAEliminar.monto_pagado))
									? `${simboloMonedaCobro}${formatMoney(pagoAEliminar.monto_pagado)} ${monedaCobro}`
									: '-'}
							</Typography>
							<Typography variant="body2"><b>Fecha:</b> {formatFechaBonita(pagoAEliminar.fecha_pago)}</Typography>
						</Box>
					)}
				</DialogContent>
				<DialogActions>
					<Button
						onClick={() => {
							setConfirmarEliminarOpen(false);
							setPagoAEliminar(null);
						}}
						disabled={!!eliminandoPagoId || cargandoGrupoEliminar}
					>
						Cancelar
					</Button>
					<Button
						variant="contained"
						color="error"
						onClick={eliminarPago}
						disabled={!!eliminandoPagoId || cargandoGrupoEliminar || Boolean(pagoAEliminar?.id_pago_agrupado && !pagoAEliminar?.grupo)}
					>
						{eliminandoPagoId ? 'Eliminando...' : (pagoAEliminar?.id_pago_agrupado ? 'Eliminar pago agrupado' : 'Eliminar pago')}
					</Button>
				</DialogActions>
			</Dialog>
			<Dialog
				open={confirmarEliminarMensualidadOpen}
				onClose={() => {
					if (eliminandoMensualidadId) return;
					setConfirmarEliminarMensualidadOpen(false);
					setMensualidadAEliminar(null);
				}}
				maxWidth="xs"
				fullWidth
			>
				<DialogTitle sx={{ fontWeight: 800, color: '#b91c1c' }}>Eliminar mensualidad</DialogTitle>
				<DialogContent>
					<Typography sx={{ color: '#334155' }}>
						Se conservará un registro con el motivo, la fecha y el responsable. Esta acción no se puede deshacer.
					</Typography>
					{mensualidadAEliminar && (
						<Box sx={{ mt: 1.5, p: 1.25, borderRadius: 2, bgcolor: '#f8fafc', border: '1px solid #e2e8f0' }}>
							<Typography variant="body2"><b>Alumno:</b> {mensualidadAEliminar.id_alumno ? `${mensualidadAEliminar.id_alumno.nombres || ''} ${mensualidadAEliminar.id_alumno.apellidos || ''}`.trim() : '-'}</Typography>
							<Typography variant="body2"><b>Mes:</b> {meses[(mensualidadAEliminar.mes || 1) - 1] || '-'} {mensualidadAEliminar.anio}</Typography>
							<Typography variant="body2"><b>Monto:</b> {simboloMonedaCobro}{formatMoney(obtenerMontoTablaMensualidad(mensualidadAEliminar))} {monedaCobro}</Typography>
							<Typography variant="body2"><b>Estado:</b> {mensualidadAEliminar.estatus || '-'}</Typography>
						</Box>
					)}
					<TextField label="Motivo de eliminación" value={motivoEliminacion}
						onChange={(event) => setMotivoEliminacion(event.target.value)} required multiline minRows={3}
						fullWidth margin="normal" inputProps={{ maxLength: 1000 }} disabled={!!eliminandoMensualidadId} />
					{errorEliminarMensualidad && <Alert severity="error">{errorEliminarMensualidad}</Alert>}
				</DialogContent>
				<DialogActions>
					<Button
						onClick={() => {
							setConfirmarEliminarMensualidadOpen(false);
							setMensualidadAEliminar(null);
						}}
						disabled={!!eliminandoMensualidadId}
					>
						Cancelar
					</Button>
					<Button
						variant="contained"
						color="error"
						onClick={eliminarMensualidad}
						disabled={!!eliminandoMensualidadId || !motivoEliminacion.trim()}
					>
						{eliminandoMensualidadId ? 'Eliminando...' : 'Eliminar'}
					</Button>
				</DialogActions>
			</Dialog>
			<Dialog open={archivoOpen} onClose={() => { if (!archivoLoading) setArchivoOpen(false); }} maxWidth="sm" fullWidth
				aria-labelledby="archivo-eliminadas-title" PaperProps={{ sx: { borderRadius: 2, maxHeight: '85dvh', m: { xs: 2, sm: 4 }, width: { xs: 'calc(100% - 32px)', sm: '100%' } } }}>
				<DialogTitle id="archivo-eliminadas-header" component="div" sx={{ bgcolor: '#0f1535', color: '#fff', px: { xs: 2, sm: 3 }, py: 2.5 }}>
					<Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5 }}>
						<HistoryRoundedIcon sx={{ mt: 0.25, color: '#cbd5e1' }} />
						<Box sx={{ flex: 1, minWidth: 0 }}>
							<Typography id="archivo-eliminadas-title" component="h2" sx={{ fontSize: 19, fontWeight: 700, lineHeight: 1.35 }}>Mensualidades eliminadas</Typography>
							<Typography sx={{ mt: 0.75, fontSize: 13, color: '#cbd5e1', overflowWrap: 'anywhere' }}>
								{filtroMes ? meses[Number(filtroMes) - 1] : 'Todos los meses'} · {filtroAnio || 'Todos los años'} · {sedeSeleccionada?.nombre || 'Todas las sedes'}
							</Typography>
						</Box>
						<IconButton aria-label="Cerrar archivo" disabled={archivoLoading} onClick={() => setArchivoOpen(false)} size="small"
							sx={{ color: '#fff', '&.Mui-disabled': { color: '#94a3b8' } }}><CloseIcon fontSize="small" /></IconButton>
					</Box>
				</DialogTitle>
				<DialogContent sx={{ overflowWrap: 'anywhere', px: { xs: 2, sm: 3 }, py: 0 }}>
					{archivoLoading ? <Typography role="status">Cargando archivo...</Typography> : archivoError ? (
						<Alert severity="error" action={<Button onClick={() => cargarArchivoEliminadas(archivo.pagina)}>Reintentar</Button>}>{archivoError}</Alert>
					) : archivo.registros.length === 0 ? (
						<Box sx={{ py: 5, textAlign: 'center' }}>
							<HistoryRoundedIcon sx={{ fontSize: 36, color: '#94a3b8', mb: 1 }} />
							<Typography fontWeight={700}>Sin mensualidades eliminadas</Typography>
							<Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{filtroMes ? meses[Number(filtroMes) - 1] : 'Todos los meses'} · {filtroAnio || 'Todos los años'} · {sedeSeleccionada?.nombre || 'Todas las sedes'}</Typography>
						</Box>
					) : archivo.registros.map((registro) => (
						<Box component="article" aria-label={`Mensualidad eliminada de ${registro.alumno_nombre || registro.id_alumno}`} key={registro._id}
							sx={{ py: 3, borderBottom: '1px solid #e2e8f0', '&:last-child': { borderBottom: 0 } }}>
							<Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'minmax(0, 1fr) auto' }, gap: 1.5 }}>
								<Box sx={{ minWidth: 0 }}>
									<Typography component="h3" sx={{ fontSize: 16, fontWeight: 700, color: '#0f1535', lineHeight: 1.4 }}>{registro.alumno_nombre || registro.id_alumno}</Typography>
									<Typography variant="body2" sx={{ mt: 0.5, color: '#475569' }}>{meses[registro.mes - 1]} {registro.anio}</Typography>
								</Box>
								<Box sx={{ textAlign: { xs: 'left', sm: 'right' } }}>
									<Typography sx={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Monto eliminado</Typography>
									<Typography sx={{ fontSize: 21, fontWeight: 700, color: '#0f1535', lineHeight: 1.4 }}>{simboloMonedaCobro}{formatMoney(registro.mensualidad_original?.monto_esperado)} <Box component="span" sx={{ fontSize: 12, fontWeight: 500 }}>{monedaCobro}</Box></Typography>
								</Box>
							</Box>
							<Box sx={{ my: 2, py: 1.25, px: 1.5, bgcolor: '#fff7f7', borderLeft: '3px solid #d88a8a' }}>
								<Typography sx={{ fontSize: 11, fontWeight: 700, color: '#9f3030', textTransform: 'uppercase', mb: 0.5 }}>Motivo de eliminación</Typography>
								<Typography sx={{ fontSize: 14, color: '#334155', whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{registro.motivo}</Typography>
							</Box>
							<Box component="dl" sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.5, m: 0,
								'& dt': { fontSize: 11, fontWeight: 700, color: '#64748b', mb: 0.5 }, '& dd': { m: 0, fontSize: 13, color: '#334155' } }}>
								<Box><Box component="dt">Eliminada el</Box><Box component="dd">{new Date(registro.createdAt).toLocaleString('es-VE', { timeZone: 'America/Caracas' })}</Box></Box>
								<Box><Box component="dt">Responsable</Box><Box component="dd">{registro.actor_nombre || registro.actor_id}</Box></Box>
								<Box><Box component="dt">Estado anterior</Box><Box component="dd">{registro.mensualidad_original?.estatus || 'No registrado'}</Box></Box>
								<Box><Box component="dt">Rol del responsable</Box><Box component="dd">{({ admin: 'Administrador', super_admin: 'Superadministrador', asistente: 'Asistente' })[registro.actor_rol] || registro.actor_rol || 'No registrado'}</Box></Box>
							</Box>
							<Box component="details" sx={{ mt: 2, color: '#64748b', fontSize: 12, '& summary': { cursor: 'pointer', width: 'fit-content', py: 0.5 } }}>
								<Box component="summary">Referencia de auditoría</Box>
								<Typography variant="caption" component="p" sx={{ mt: 0.5 }}>Registro: {registro._id}</Typography>
								<Typography variant="caption" component="p">Cuota original: {registro.mensualidad_original?._id}</Typography>
							</Box>
						</Box>
					))}
				</DialogContent>
				<DialogActions sx={{ px: { xs: 2, sm: 3 }, py: 1.5, borderTop: '1px solid #e2e8f0', gap: 1, flexWrap: 'wrap', bgcolor: '#f8fafc' }}>
					<Typography variant="body2" sx={{ mr: 'auto', color: '#64748b' }}>{archivoLoading ? 'Cargando...' : `${archivo.total} ${archivo.total === 1 ? 'registro' : 'registros'}`}</Typography>
					<Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
						<Tooltip title="Página anterior"><span><IconButton aria-label="Página anterior" size="small" disabled={archivoLoading || !!archivoError || archivo.pagina <= 1} onClick={() => cargarArchivoEliminadas(archivo.pagina - 1)}><ChevronLeftIcon /></IconButton></span></Tooltip>
						<Typography sx={{ fontSize: 12, minWidth: 32, textAlign: 'center' }}>{archivo.pagina} / {Math.max(1, Math.ceil(archivo.total / 25))}</Typography>
						<Tooltip title="Página siguiente"><span><IconButton aria-label="Página siguiente" size="small" disabled={archivoLoading || !!archivoError || archivo.pagina * 25 >= archivo.total} onClick={() => cargarArchivoEliminadas(archivo.pagina + 1)}><ChevronRightIcon /></IconButton></span></Tooltip>
					</Box>
					<Button disabled={archivoLoading} variant="contained" onClick={() => setArchivoOpen(false)} sx={{ bgcolor: '#0f1535', borderRadius: 1, boxShadow: 'none', fontWeight: 700, '&:hover': { bgcolor: '#20294d', boxShadow: 'none' } }}>Cerrar</Button>
				</DialogActions>
			</Dialog>
			<Dialog
				open={confirmarAdelantoOpen}
				onClose={() => {
					if (adelantandoAlumnoId) return;
					setConfirmarAdelantoOpen(false);
					setMensualidadAAdelantar(null);
				}}
				maxWidth="xs"
				fullWidth
			>
				<DialogTitle sx={{ fontWeight: 800, color: '#0f172a' }}>Adelantar mensualidad</DialogTitle>
				<DialogContent>
					<Typography sx={{ color: '#334155' }}>
						¿Estas seguro de adelantar la factura del proximo mes?
					</Typography>
				</DialogContent>
				<DialogActions>
					<Button
						onClick={() => {
							setConfirmarAdelantoOpen(false);
							setMensualidadAAdelantar(null);
						}}
						disabled={!!adelantandoAlumnoId}
					>
						Cancelar
					</Button>
					<Button
						variant="contained"
						onClick={async () => {
							const objetivo = mensualidadAAdelantar;
							setConfirmarAdelantoOpen(false);
							setMensualidadAAdelantar(null);
							if (objetivo) {
								await adelantarSiguienteMensualidadAdmin(objetivo);
							}
						}}
						disabled={!!adelantandoAlumnoId}
					>
						{adelantandoAlumnoId ? 'Procesando...' : 'Si, adelantar'}
					</Button>
				</DialogActions>
			</Dialog>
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
			<Snackbar
				open={!!errorMessage}
				autoHideDuration={3500}
				onClose={() => setErrorMessage('')}
				anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
			>
				<Alert onClose={() => setErrorMessage('')} severity="error" sx={{ width: '100%' }}>
					{errorMessage}
				</Alert>
			</Snackbar>
			<Dialog
				open={modalAjusteSede}
				onClose={() => !aplicandoAjuste && resetAjusteSedeForm()}
				maxWidth="sm"
				fullWidth
				PaperProps={{ sx: { borderRadius: 2.5, overflow: 'hidden' } }}
			>
				<DialogTitle sx={{ color: '#0f172a', pr: 6, pb: 1 }}>
					<Typography sx={{ fontSize: 18, fontWeight: 800 }}>
						Ajustar monto del período
					</Typography>
					<Typography sx={{ mt: 0.25, fontSize: 12.5, color: '#64748b' }}>
						Cambio extraordinario para los alumnos elegibles de la sede.
					</Typography>
					<IconButton
						aria-label="Cerrar"
						onClick={resetAjusteSedeForm}
						disabled={aplicandoAjuste}
						sx={{ position: 'absolute', right: 8, top: 8, color: '#64748b' }}
					>
						<CloseIcon fontSize="small" />
					</IconButton>
				</DialogTitle>
				<DialogContent sx={{ pt: 1.5, pb: 2.5 }}>
					<Alert severity="info" variant="outlined" sx={{ mb: 2, bgcolor: '#f8fbff', borderColor: '#bfdbfe' }}>
						El nuevo monto puede ser mayor o menor al actual. Los pagos registrados se recalcularán: un excedente quedará como saldo a favor y cualquier diferencia pendiente conservará el estado de cobro correspondiente.
					</Alert>
					<Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1.4fr 1fr 0.8fr' }, gap: 1.25, mb: 2 }}>
						<Box sx={{ border: '1px solid #e2e8f0', borderRadius: 1.5, px: 1.5, py: 1, bgcolor: '#f8fafc' }}>
							<Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
								<Typography sx={{ fontSize: 10.5, fontWeight: 700, color: '#94a3b8' }}>SEDE</Typography>
								<Tooltip title="No editable" arrow><LockOutlinedIcon sx={{ fontSize: 13, color: '#94a3b8' }} /></Tooltip>
							</Box>
							<Typography noWrap sx={{ mt: 0.25, fontSize: 13, fontWeight: 700, color: '#334155' }}>
								{sedeSeleccionada?.nombre || '-'}
							</Typography>
						</Box>
						<Box sx={{ border: '1px solid #e2e8f0', borderRadius: 1.5, px: 1.5, py: 1, bgcolor: '#f8fafc' }}>
							<Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
								<Typography sx={{ fontSize: 10.5, fontWeight: 700, color: '#94a3b8' }}>MES</Typography>
								<Tooltip title="No editable" arrow><LockOutlinedIcon sx={{ fontSize: 13, color: '#94a3b8' }} /></Tooltip>
							</Box>
							<Typography sx={{ mt: 0.25, fontSize: 13, fontWeight: 700, color: '#334155' }}>
								{filtroMes ? meses[Number(filtroMes) - 1] : '-'}
							</Typography>
						</Box>
						<Box sx={{ border: '1px solid #e2e8f0', borderRadius: 1.5, px: 1.5, py: 1, bgcolor: '#f8fafc' }}>
							<Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
								<Typography sx={{ fontSize: 10.5, fontWeight: 700, color: '#94a3b8' }}>AÑO</Typography>
								<Tooltip title="Año seleccionado" arrow><LockOutlinedIcon sx={{ fontSize: 13, color: '#94a3b8' }} /></Tooltip>
							</Box>
							<Typography sx={{ mt: 0.25, fontSize: 13, fontWeight: 700, color: '#334155' }}>
								{ajusteAnio}
							</Typography>
						</Box>
					</Box>
					<TextField
						label="Nuevo monto final"
						type="number"
						fullWidth
						value={ajusteNuevoMonto}
						onChange={e => {
							setAjusteNuevoMonto(e.target.value);
							setResumenAjusteSede(null);
						}}
						inputProps={{ min: 0, step: '0.01' }}
						InputProps={{ startAdornment: <InputAdornment position="start">$</InputAdornment> }}
						helperText="Introduce el monto total que debe cobrarse en este período, ya sea para aumentarlo o reducirlo."
					/>
					<TextField
						label="Motivo del ajuste"
							required
						fullWidth
						margin="normal"
						multiline
						minRows={2}
						value={ajusteDescripcion}
						onChange={e => {
							setAjusteDescripcion(e.target.value);
							setResumenAjusteSede(null);
						}}
						placeholder="Ej. actividad especial, semana no impartida o cambio extraordinario de tarifa"
					/>
					{previewAjusteLoading && <Alert severity="info" sx={{ mt: 1.5 }}>Calculando vista previa...</Alert>}
					{!!previewAjusteError && <Alert severity="error" sx={{ mt: 1.5 }}>{previewAjusteError}</Alert>}
					{previewAjuste && !previewAjusteLoading && (
						<Box sx={{ mt: 1.5, p: 1.5, border: '1px solid #bbf7d0', borderRadius: 1.5, bgcolor: '#f0fdf4' }}>
							<Typography sx={{ mb: 1, fontSize: 12, fontWeight: 800, color: '#166534' }}>
								Impacto estimado · {previewAjuste.mensualidades_actualizables || 0} mensualidades
							</Typography>
							<Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
								<Chip size="small" label={`${previewAjuste.mensualidades_con_aumento || 0} aumentan`} sx={{ bgcolor: '#ffedd5', color: '#9a3412', fontWeight: 700 }} />
								<Chip size="small" label={`${previewAjuste.mensualidades_con_reduccion || 0} disminuyen`} sx={{ bgcolor: '#dbeafe', color: '#1d4ed8', fontWeight: 700 }} />
								<Chip size="small" label={`${previewAjuste.mensualidades_sin_cambio || 0} sin cambio`} sx={{ bgcolor: '#e2e8f0', color: '#475569', fontWeight: 700 }} />
								{(previewAjuste.mensualidades_omitidas || 0) > 0 && (
									<Chip size="small" label={`${previewAjuste.mensualidades_omitidas} omitidas`} sx={{ bgcolor: '#fee2e2', color: '#b91c1c', fontWeight: 700 }} />
								)}
							</Box>
						</Box>
					)}
					{resumenAjusteSede && (
						<Box sx={{ mt: 2 }}>
							<Typography sx={{ fontWeight: 700, color: '#0f172a', mb: 1 }}>
								Resumen del ajuste aplicado
							</Typography>
							<TableContainer component={Paper} variant="outlined" sx={{ borderColor: '#e2e8f0' }}>
								<Table size="small" aria-label="resumen ajuste sede">
									<TableHead>
										<TableRow>
											<TableCell sx={{ fontWeight: 700 }}>Concepto</TableCell>
											<TableCell align="right" sx={{ fontWeight: 700 }}>Cantidad</TableCell>
										</TableRow>
									</TableHead>
									<TableBody>
										<TableRow>
											<TableCell>Procesadas</TableCell>
											<TableCell align="right">{Number(resumenAjusteSede.procesadas_total || 0)}</TableCell>
										</TableRow>
										<TableRow>
											<TableCell>Correctas</TableCell>
											<TableCell align="right">{Number(resumenAjusteSede.correctas || 0)}</TableCell>
										</TableRow>
										<TableRow>
											<TableCell>Omitidas (total)</TableCell>
											<TableCell align="right">{Number(resumenAjusteSede.omitidas_total || 0)}</TableCell>
										</TableRow>
										<TableRow>
											<TableCell>Omitidas por estatus no aplicable</TableCell>
											<TableCell align="right">{Number(resumenAjusteSede.omitidas_no_aplicables || 0)}</TableCell>
										</TableRow>
										<TableRow>
											<TableCell>Omitidas por saldo consumido</TableCell>
											<TableCell align="right">{Number(resumenAjusteSede.omitidas_conflicto_saldo || 0)}</TableCell>
										</TableRow>
									</TableBody>
								</Table>
							</TableContainer>
							{Array.isArray(resumenAjusteSede.omitidas_detalle) && resumenAjusteSede.omitidas_detalle.length > 0 && (
								<Box sx={{ mt: 2 }}>
									<Typography sx={{ fontWeight: 700, color: '#0f172a', mb: 1 }}>
										Detalle de omitidas
									</Typography>
									<TableContainer component={Paper} variant="outlined" sx={{ borderColor: '#e2e8f0' }}>
										<Table size="small" aria-label="detalle omitidas ajuste sede">
											<TableHead>
												<TableRow>
													<TableCell sx={{ fontWeight: 700 }}>Alumno</TableCell>
													<TableCell sx={{ fontWeight: 700 }}>Cédula</TableCell>
													<TableCell sx={{ fontWeight: 700 }}>Motivo</TableCell>
												</TableRow>
											</TableHead>
											<TableBody>
												{resumenAjusteSede.omitidas_detalle.map((item, index) => (
													<TableRow key={`${item?.mensualidad_id || 'omitida'}-${index}`}>
														<TableCell>{item?.alumno_nombre || 'Alumno no disponible'}</TableCell>
														<TableCell>{item?.alumno_cedula || '-'}</TableCell>
														<TableCell>{item?.motivo || 'Omitida'}</TableCell>
													</TableRow>
												))}
											</TableBody>
										</Table>
									</TableContainer>
								</Box>
							)}
						</Box>
					)}
				</DialogContent>
				<DialogActions sx={{ px: 3, py: 2, borderTop: '1px solid #e2e8f0', gap: 1 }}>
					<Button
						variant="outlined"
						onClick={obtenerPreviewAjusteSede}
						disabled={aplicandoAjuste || previewAjusteLoading || !!resumenAjusteSede}
					>
						Calcular impacto
					</Button>
					<Button
						variant="contained"
						onClick={aplicarAjusteSede}
						disabled={aplicandoAjuste || previewAjusteLoading || !!resumenAjusteSede || (previewAjuste?.mensualidades_actualizables || 0) <= 0}
					>
						{aplicandoAjuste ? 'Aplicando...' : 'Aplicar nuevo monto'}
					</Button>
				</DialogActions>
			</Dialog>
			{/* Modal pago rápido */}
			<Dialog
				open={modalPago}
				onClose={resetPagoForm}
				maxWidth="sm"
				fullWidth
				PaperProps={{
					sx: {
						borderRadius: 3,
						boxShadow: '0 18px 40px rgba(15, 23, 42, 0.18)',
						overflow: 'hidden'
					}
				}}
			>
				<DialogTitle
					disableTypography
					sx={{
						p: 3,
						pb: 1.5,
						backgroundColor: '#ffffff'
					}}
				>
					<Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
						<Box
							sx={{
								width: 36,
								height: 36,
								borderRadius: 2,
								backgroundColor: '#fff2e7',
								display: 'flex',
								alignItems: 'center',
								justifyContent: 'center'
							}}
						>
							<PaymentIcon sx={{ color: '#ff7a00' }} />
						</Box>
						<Box>
							<Typography variant="h6" sx={{ fontWeight: 800, color: '#0f172a' }}>
								{pagoEnEdicion ? 'Editar Pago' : 'Registrar Pago'}
							</Typography>
							<Typography variant="body2" sx={{ color: '#94a3b8', mt: 0.25 }}>
								{pagoEnEdicion ? 'Corrige los datos del pago y guarda los cambios.' : 'Ingresa los detalles de tu transferencia para procesar la inscripcion.'}
							</Typography>
						</Box>
					</Box>
				</DialogTitle>
				<DialogContent sx={{ p: 3, pt: 1.5, bgcolor: '#f8fafc' }}>
					{pagoEnEdicion?.estado_verificacion && pagoEnEdicion.estado_verificacion !== 'pendiente' && (
						<Alert severity="warning" sx={{ mb: 2 }}>
							Cambiar el monto, la fecha o el método devolverá el pago a revisión. Corregir solo la referencia conserva su verificación.
						</Alert>
					)}
					{(pagoInfo?.estatus || '').toLowerCase() === 'abono' && (
						<Button
							variant="text"
							size="small"
							onClick={() => { setModalPago(false); handleVerDetalle(pagoInfo); }}
							sx={{ mt: 1, color: '#f97316', fontWeight: 700 }}
						>
							Ver historial de abonos
						</Button>
					)}
					{pagoInfo?.id_alumno && (
						<Box
							sx={{
								mb: 2,
								px: 1.75,
								py: 1.25,
								borderRadius: 2,
								border: '1px solid #e2e8f0',
								bgcolor: '#ffffff'
							}}
						>
							<Typography sx={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.08em', color: '#94a3b8' }}>
								ALUMNO SELECCIONADO
							</Typography>
							<Typography sx={{ mt: 0.45, fontSize: 15, fontWeight: 800, color: '#0f172a' }}>
								{`${pagoInfo.id_alumno.nombres || ''} ${pagoInfo.id_alumno.apellidos || ''}`.trim() || '-'}
							</Typography>
						</Box>
					)}
					<TextField
						select
						label="Método de pago"
						fullWidth
						margin="normal"
						size="small"
						sx={inputSx}
						value={metodoPago}
						onChange={e => {
							const nuevoMetodo = normalizeMetodoPago(e.target.value);
							if (puedeGestionarMensualidades && esMetodoPagoAdicional(nuevoMetodo)) {
								setMonedaMontoPago('DIVISA');
								if (montoPago.moneda === 'BS' && tasaConversionPagoValida && !cargandoTasaPago && !errorTasaPago) {
									setMontoPago({ moneda: 'DIVISA', valor: montoPago.valor === '' ? '' : String(montoPagoEnDivisa) });
								}
							}
							setMetodoPago(nuevoMetodo);
							if (!metodoRequiereReferencia(nuevoMetodo)) setReferencia('');
							if (nuevoMetodo === 'Efectivo') setTelefonoPago('');
							setErrorRef('');
						}}
					>
						{metodosPago.map(m => <MenuItem key={m} value={m}>{m}</MenuItem>)}
					</TextField>
					<TextField
						label="¿Cuándo se realizó el pago?"
						type="date"
						fullWidth
						margin="normal"
						size="small"
						sx={inputSx}
						value={fechaPago}
						onChange={e => {
							setFechaPago(e.target.value);
							setTasaPagoHistorica(null);
							setCargandoTasaPago(true);
						}}
						InputLabelProps={{ shrink: true }}
					/>
					{(puedeGestionarMensualidades || pagoInfo?.id_alumno?.habilitar_pago_cuotas || (pagoInfo?.estatus || '').toLowerCase() === 'abono') ? (
						<>
							<TextField
								label="Monto a pagar"
								type="number"
								fullWidth
								margin="normal"
								size="small"
								sx={inputSx}
								value={montoPagoVisible}
								onChange={e => setMontoPago({ moneda: monedaMontoPago, valor: e.target.value })}
								InputProps={puedeGestionarMensualidades ? {
									endAdornment: <InputAdornment position="end">
										<Select variant="standard" disableUnderline value={monedaMontoPago}
											onChange={e => setMonedaMontoPago(e.target.value)}
											inputProps={{ 'aria-label': 'Moneda del monto' }}
											disabled={pagosLoading || guardandoPago || cargandoTasaPago || !tasaConversionPagoValida || !!errorTasaPago}
											sx={{ borderLeft: '1px solid #e2e8f0', pl: 1.25, fontSize: 13, fontWeight: 800, color: '#0f172a' }}>
											<MenuItem value="DIVISA">{monedaCobro}</MenuItem>
											<MenuItem value="BS" disabled={esMetodoPagoAdicional(metodoPago)}>Bs</MenuItem>
										</Select>
									</InputAdornment>
								} : undefined}
								inputProps={{ min: 0, step: '0.01', max: puedeGestionarMensualidades ? undefined : (montoPendiente || undefined) }}
								helperText={
									puedeGestionarMensualidades
										? `Pagado: ${formatMoney(pagosPreviosTotal)} ${monedaCobro} | Pendiente: ${formatMoney(montoPendiente)} ${monedaCobro} | Si superas el pendiente, el excedente se aplica a otras deudas; solo el sobrante queda a favor.`
										: `Pagado: ${formatMoney(pagosPreviosTotal)} | Pendiente: ${formatMoney(montoPendiente)}`
								}
								disabled={pagosLoading || guardandoPago}
							/>
							{puedeGestionarMensualidades && requiereTasaPago && errorTasaPago && <Alert severity="error" sx={{ mb: 1 }}>{errorTasaPago}</Alert>}
							<Typography variant="body2" sx={{ mt: -0.5, mb: 1, color: '#64748b', display: esMetodoPagoAdicional(metodoPago) ? 'none' : 'block' }}>
								{puedeGestionarMensualidades && cargandoTasaPago
									? 'Consultando tasa del pago...'
									: puedeGestionarMensualidades && errorTasaPago ? 'Equivalente no disponible.'
										: monedaMontoPago === 'BS'
											? `Equivalente en ${monedaCobro}: ${formatMoney(montoPagoEnDivisa)} ${monedaCobro}`
											: `Monto en Bs: ${formatMoney(montoPagoEnBs)} Bs`}
							</Typography>
							<Typography variant="caption" sx={{ mt: -0.5, mb: 1, color: '#94a3b8', display: esMetodoPagoAdicional(metodoPago) ? 'none' : 'block' }}>
								Tasa aplicada: {puedeGestionarMensualidades && (cargandoTasaPago || errorTasaPago) ? '-' : formatMoney(tasaPagoActiva)} Bs/{monedaCobro}
							</Typography>
						</>
					) : (
						<>
							<TextField
								label="Monto a pagar"
								fullWidth
								margin="normal"
								size="small"
								sx={inputSx}
								value={pagoInfo.monto_esperado || ''}
								disabled
							/>
							<Typography variant="body2" sx={{ mt: -0.5, mb: 1, color: '#64748b' }}>
								Monto en Bs: {formatMoney((pagoInfo.monto_esperado || 0) * tasaPagoActiva)} Bs
							</Typography>
							<Typography variant="caption" sx={{ mt: -0.5, mb: 1, color: '#94a3b8', display: 'block' }}>
								Tasa aplicada: {formatMoney(tasaPagoActiva)} Bs/{monedaCobro}
							</Typography>
						</>
					)}
					{metodoRequiereReferencia(metodoPago) && (
						<TextField
							label={esMetodoPagoAdicional(metodoPago) ? 'Referencia' : 'Referencia (mínimo 6 últimos dígitos)'}
							fullWidth
							margin="normal"
							size="small"
							sx={inputSx}
							value={referencia}
							onChange={e => setReferencia(esMetodoPagoAdicional(metodoPago) ? e.target.value : e.target.value.replace(/[^0-9]/g, ''))}
							inputProps={{ minLength: esMetodoPagoAdicional(metodoPago) ? 3 : 6, maxLength: esMetodoPagoAdicional(metodoPago) ? 100 : undefined }}
							error={!!errorRef}
							helperText={errorRef}
						/>
					)}
					{!puedeGestionarMensualidades && normalizeMetodoPago(metodoPago) !== 'Efectivo' && !esMetodoPagoAdicional(metodoPago) && (
						<TextField
							label="Telefono de pago"
							fullWidth
							margin="normal"
							size="small"
							sx={inputSx}
							value={telefonoPago}
							onChange={e => setTelefonoPago(e.target.value.replace(/[^0-9]/g, '').slice(0, 10))}
							inputProps={{ inputMode: 'numeric', maxLength: 10 }}
							helperText="Opcional. Solo numeros, hasta 10 digitos."
						/>
					)}
					<TextField
						label="Nota para administración (opcional)"
						fullWidth
						multiline
						minRows={2}
						margin="normal"
						size="small"
						sx={inputSx}
						value={notaPago}
						onChange={e => setNotaPago(e.target.value.slice(0, 500))}
						helperText="Usa este campo para justificar pagos cargados tarde en sistema."
					/>
					{!puedeGestionarMensualidades && Number(pagoInfo?.recargo_aplicado_usd || 0) > 0 && (
						<Box sx={{ mt: 0.4 }}>
							<label style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#475569', fontSize: 14 }}>
								<input
									type="checkbox"
									checked={solicitaRevisionRecargo}
									onChange={(e) => setSolicitaRevisionRecargo(e.target.checked)}
								/>
								Solicitar revisión de recargo para este pago
							</label>
						</Box>
					)}
					<Box
						component="label"
						sx={{
							mt: 2,
							border: '1px dashed #cbd5f0',
							borderRadius: 2,
							p: 2,
							textAlign: 'center',
							backgroundColor: '#f8fafc',
							display: 'block',
							cursor: 'pointer'
						}}
					>
						<Box
							sx={{
								width: 36,
								height: 36,
								borderRadius: '50%',
								backgroundColor: '#fff2e7',
								display: 'flex',
								alignItems: 'center',
								justifyContent: 'center',
								mx: 'auto',
								mb: 1
							}}
						>
							<PaymentIcon sx={{ color: '#ff7a00', fontSize: 18 }} />
						</Box>
						<Typography variant="body2" sx={{ fontWeight: 700, color: '#0f172a' }}>
							Haz clic para adjuntar comprobante
						</Typography>
						<Typography variant="caption" sx={{ color: '#94a3b8' }}>
							PNG, JPG hasta 5MB
						</Typography>
						<input type="file" hidden onChange={e => { setComprobante(e.target.files[0]); setQuitarComprobanteActual(false); }} />
					</Box>
					{comprobante && (
						<Box
							sx={{
								mt: 1.5,
								px: 1.5,
								py: 1,
								borderRadius: 2,
								border: '1px solid #e2e8f0',
								backgroundColor: '#ffffff',
								display: 'flex',
								alignItems: 'center',
								justifyContent: 'space-between',
								gap: 1
							}}
						>
							<Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
								<InsertDriveFileIcon sx={{ color: '#fb923c', fontSize: 18 }} />
								<Typography
									variant="body2"
									sx={{
										color: '#475569',
										fontSize: 12,
										whiteSpace: 'nowrap',
										overflow: 'hidden',
										textOverflow: 'ellipsis'
									}}
								>
									{comprobante.name}
								</Typography>
							</Box>
							<IconButton size="small" onClick={() => setComprobante(null)}>
								<CloseIcon sx={{ fontSize: 16, color: '#94a3b8' }} />
							</IconButton>
						</Box>
					)}
					{pagoEnEdicion?.comprobante_url && !comprobante && (
						<Box sx={{ mt: 1.5, p: 1.25, borderRadius: 2, border: '1px solid #e2e8f0', bgcolor: '#ffffff' }}>
							<Typography variant="body2" sx={{ color: '#64748b', mb: 0.75 }}>
								Hay un comprobante asociado a este pago.
							</Typography>
							<Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
								<Button size="small" onClick={() => handleVerComprobante(pagoEnEdicion.comprobante_url)}>
									Ver actual
								</Button>
								<Button
									size="small"
									color={quitarComprobanteActual ? 'success' : 'error'}
									onClick={() => setQuitarComprobanteActual((prev) => !prev)}
								>
									{quitarComprobanteActual ? 'Deshacer quitar comprobante' : 'Quitar comprobante actual'}
								</Button>
							</Box>
							{quitarComprobanteActual && (
								<Typography variant="caption" sx={{ display: 'block', mt: 0.75, color: '#b91c1c' }}>
									Al guardar, este pago quedará sin comprobante.
								</Typography>
							)}
						</Box>
					)}
				</DialogContent>
				<DialogActions sx={{ px: 3, pb: 3, pt: 1, justifyContent: 'flex-end', gap: 1.5 }}>
					<Button
						onClick={resetPagoForm}
						sx={{ color: '#64748b', fontWeight: 700 }}
						disabled={guardandoPago}
					>
						Cancelar
					</Button>
					<Button
						onClick={registrarPago}
						variant="contained"
						disabled={pagosLoading || guardandoPago || (puedeGestionarMensualidades && requiereTasaPago && (cargandoTasaPago || !tasaConversionPagoValida || !!errorTasaPago || !fechaPago))}
						sx={{
							bgcolor: '#ff7a00',
							'&:hover': { bgcolor: '#f97316' },
							fontWeight: 800,
							borderRadius: 2,
							px: 3
						}}
					>
						{guardandoPago ? 'Guardando...' : (pagoEnEdicion ? 'Guardar cambios' : 'Registrar')}
					</Button>
				</DialogActions>
			</Dialog>
		</div>
	);
}

export default Mensualidades;
