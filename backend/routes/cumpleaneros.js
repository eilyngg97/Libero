const express = require('express');
const router = express.Router();
const cumpleanerosController = require('../controllers/cumpleanerosController');
const { authMiddleware, permisoMiddleware } = require('../middleware/auth');

// Ruta para obtener los alumnos que cumplen años este mes
router.get('/mes', authMiddleware, cumpleanerosController.getCumpleanerosMes);
router.post('/recordatorio-dia', authMiddleware, permisoMiddleware('alumnos.view', 'entrenadores.view'), cumpleanerosController.getRecordatorioDia);

module.exports = router;
