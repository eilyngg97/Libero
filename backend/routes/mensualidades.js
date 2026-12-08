const express = require('express');
const router = express.Router();
const mensualidadController = require('../controllers/mensualidadController');
const paymentReportController = require('../controllers/paymentReportController');
const conciliacionController = require('../controllers/conciliacionController');
const { authMiddleware, permisoMiddleware } = require('../middleware/auth');
const { ensureAlumnoOwnershipFromBody } = require('../middleware/ownership');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { resolveRequestTenantId } = require('../services/tenantFallbackService');

function resolveTenantId(req) {
	return resolveRequestTenantId(req);
}

function resolveComprobanteUploadDir(req) {
	const uploadDir = path.join(__dirname, '..', 'uploads', resolveTenantId(req), 'comprobantes');
	fs.mkdirSync(uploadDir, { recursive: true });
	return uploadDir;
}

const storage = multer.diskStorage({
	destination: (req, file, cb) => cb(null, resolveComprobanteUploadDir(req)),
	filename: (req, file, cb) => {
		const ext = path.extname(file.originalname || '').toLowerCase();
		const name = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
		cb(null, name);
	}
});

const upload = multer({ storage });

// Generar mensualidades automáticamente
router.post('/generar', authMiddleware, permisoMiddleware('mensualidades.manage'), mensualidadController.generarMensualidadesMes);

// Registrar la primera mensualidad manualmente
router.post('/primera', authMiddleware, permisoMiddleware('mensualidades.manage'), upload.single('comprobante'), mensualidadController.registrarPrimeraMensualidad);
// Crear mensualidad del mes siguiente para permitir pago adelantado
router.post('/adelantar', authMiddleware, ensureAlumnoOwnershipFromBody('id_alumno'), mensualidadController.adelantarMensualidadSiguiente);
// Actualizar retrasados (día 6)
router.post('/actualizar-retrasados', authMiddleware, permisoMiddleware('mensualidades.manage'), mensualidadController.actualizarRetrasados);
// Consultar mensualidades
router.get('/', authMiddleware, mensualidadController.getMensualidades);
router.get('/eliminadas', authMiddleware, permisoMiddleware('mensualidades.manage'), mensualidadController.getMensualidadesEliminadas);
router.get('/reporte-pagos', authMiddleware, permisoMiddleware('mensualidades.view'), paymentReportController.getReportePagos);
router.get('/billeteras', authMiddleware, permisoMiddleware('mensualidades.view'), mensualidadController.getBilleteras);
// Consultar inscripciones (vista separada de mensualidades)
router.get('/inscripciones', authMiddleware, mensualidadController.getInscripciones);
// Resumen por sede (mes en curso)
router.get('/resumen-por-sede', authMiddleware, permisoMiddleware('mensualidades.view'), mensualidadController.getResumenMensualidadesPorSede);
router.get('/revisiones-recargo', authMiddleware, permisoMiddleware('mensualidades.view'), mensualidadController.getRevisionesRecargo);
// Dolares pagados por sede agrupados por mes del año
router.get('/dolares-pagados-por-sede', authMiddleware, permisoMiddleware('mensualidades.view'), mensualidadController.getDolaresPagadosPorSede);
// Ingresos totales por mes para el anio seleccionado
router.get('/ingresos-por-mes', authMiddleware, permisoMiddleware('mensualidades.view'), mensualidadController.getIngresosPorMes);
// Resumen de cobranza por tipo de mensualidad (esperado, cobrado y pendiente)
router.get('/resumen-cobranza-por-tipo', authMiddleware, permisoMiddleware('mensualidades.view'), mensualidadController.getResumenCobranzaPorTipoMensualidad);
// Ingresos totales por sede para el anio seleccionado
router.get('/ingresos-por-sede', authMiddleware, permisoMiddleware('mensualidades.view'), mensualidadController.getIngresosPorSede);
// Vista previa del impacto de ajuste por sede y periodo
router.post('/ajuste-sede/preview', authMiddleware, permisoMiddleware('mensualidades.manage'), mensualidadController.previewAjusteExtraordinarioSede);
// Aplicar ajuste extraordinario por sede y periodo
router.post('/ajuste-sede', authMiddleware, permisoMiddleware('mensualidades.manage'), mensualidadController.aplicarAjusteExtraordinarioSede);
// Vista previa del impacto del recargo por sede y periodo
router.post('/recargo-sede/preview', authMiddleware, permisoMiddleware('mensualidades.manage'), mensualidadController.previewRecargoExtraordinarioSede);
// Aplicar recargo por sede y periodo
router.post('/recargo-sede', authMiddleware, permisoMiddleware('mensualidades.manage'), mensualidadController.aplicarRecargoExtraordinarioSede);
// Confirmar manualmente todas las mensualidades de un pago agrupado.
router.patch(
	'/pagos-agrupados/:id/confirmar',
	authMiddleware,
	permisoMiddleware('mensualidades.manage'),
	(req, res) => {
		req.confirmacionManualAgrupada = true;
		req.body = {
			...(req.body || {}),
			tipo_conciliacion: 'mensualidades',
			pago_ids: [req.params.id]
		};
		return conciliacionController.confirmarMatchTotal(req, res);
	}
);
// Confirmar mensualidad
router.patch('/:id/confirmar', authMiddleware, permisoMiddleware('mensualidades.manage'), mensualidadController.confirmarMensualidad);
// Editar mensualidad individual (monto y/o estatus)
router.patch('/:id', authMiddleware, permisoMiddleware('mensualidades.manage'), mensualidadController.editarMensualidadIndividual);
// Eliminar mensualidad y sus pagos
router.delete('/:id', authMiddleware, permisoMiddleware('mensualidades.manage'), mensualidadController.eliminarMensualidad);

module.exports = router;
