const express = require('express');
const { authMiddleware, rolMiddleware, hasRequestPermission } = require('../middleware/auth');
const controller = require('../controllers/campaniaCobroController');
const pagoController = require('../controllers/campaniaPagoController');
const multer = require('multer');
const path = require('path');

const comprobante = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 15 },
	fileFilter: (req, file, cb) => {
		const tipos = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.pdf': 'application/pdf' };
		cb(tipos[path.extname(file.originalname).toLowerCase()] === file.mimetype ? null : new Error('Usa un comprobante JPG, PNG, WebP o PDF.'), true);
	} });
const subirComprobante = (req, res, next) => comprobante.single('comprobante')(req, res, (error) => {
	if (error) return res.status(400).json({ error: error.code === 'LIMIT_FILE_SIZE' ? 'El comprobante no puede superar 5 MB.' : error.message });
	next();
});

const router = express.Router();
const autorizar = (permiso, permitirRepresentante = false) => (req, res, next) => {
	if (permitirRepresentante && req.user?.rol === 'usuario') return next();
	if (['usuario', 'entrenador'].includes(req.user?.rol) || !hasRequestPermission(req, permiso)) {
		return res.status(403).json({ error: 'No tienes permiso para esta accion de cobros adicionales.' });
	}
	next();
};
const ver = autorizar('cobros_adicionales.view');
const gestionar = autorizar('cobros_adicionales.manage');
const verPago = autorizar('cobros_adicionales.view', true);
const gestionarPago = autorizar('cobros_adicionales.manage', true);
router.get('/cargos-agrupables', authMiddleware, verPago, pagoController.cargosAgrupables);
router.post('/pagos-agrupados', authMiddleware, gestionarPago, subirComprobante, pagoController.registrarAgrupado);
router.get('/pagos-agrupados/:grupoId', authMiddleware, verPago, pagoController.historialAgrupado);
router.patch('/pagos-agrupados/:grupoId', authMiddleware, gestionarPago, subirComprobante, pagoController.editarAgrupado);
router.delete('/pagos-agrupados/:grupoId', authMiddleware, gestionarPago, pagoController.eliminarAgrupado);
router.get('/mis-cargos', authMiddleware, rolMiddleware('usuario'), pagoController.misCargos);
router.get('/:id/cargos/:cargoId/pagos/:pagoId/comprobante', authMiddleware, verPago, pagoController.comprobante);
router.get('/:id/cargos/:cargoId/pagos', authMiddleware, verPago, pagoController.historial);
router.post('/:id/cargos/:cargoId/pagos', authMiddleware, gestionarPago, subirComprobante, pagoController.registrar);
router.patch('/:id/cargos/:cargoId/pagos/:pagoId', authMiddleware, gestionarPago, subirComprobante, pagoController.editar);
router.delete('/:id/cargos/:cargoId/pagos/:pagoId', authMiddleware, gestionarPago, pagoController.eliminar);
router.use(authMiddleware);
router.get('/opciones', ver, controller.opciones);
router.get('/', ver, controller.listar);
router.post('/', gestionar, controller.crear);
router.get('/:id/participantes', ver, controller.participantes);
router.get('/:id/resumen', ver, controller.resumen);
router.get('/:id/cargos', ver, controller.cargos);
router.get('/:id/conversion-representante', ver, controller.resumenConversion);
router.post('/:id/conversion-representante', gestionar, controller.convertirRepresentante);
router.get('/:id/cargos/:cargoId/cobertura-familiar', ver, controller.resumenCoberturaFamiliar);
router.post('/:id/cargos/:cargoId/cobertura-familiar', gestionar, controller.aplicarCoberturaFamiliar);
router.get('/:id/candidatos-cargos', ver, controller.candidatosCargos);
router.post('/:id/ajustes-cargos', gestionar, controller.ajustarCargo);
router.post('/:id/cargos/:cargoId/pagos/:pagoId/confirmar', gestionar, pagoController.confirmar);
router.post('/:id/publicar', gestionar, controller.publicar);
router.post('/:id/cerrar', gestionar, controller.cerrar);
router.put('/:id/participantes', gestionar, controller.guardarParticipantes);
router.patch('/:id', gestionar, controller.editar);
router.delete('/:id', gestionar, controller.eliminar);

module.exports = router;