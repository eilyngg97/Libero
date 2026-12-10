const express = require('express');
const { authMiddleware, permisoMiddleware } = require('../middleware/auth');
const { getTenantBusinessConnection } = require('../config/tenantBusinessConnection');
const { getTenantModel } = require('../services/tenantModelService');

const router = express.Router();

router.get('/', authMiddleware, permisoMiddleware('dashboard.stats'), async (req, res) => {
  const actual = new Date().getUTCFullYear();
  const anio = req.query.anio === undefined ? actual : Number(req.query.anio);
  if (!Number.isInteger(anio) || anio < 2000 || anio > actual) {
    return res.status(400).json({ error: 'Selecciona un anio valido entre 2000 y el actual.' });
  }

  try {
    const generadoEn = new Date();
    const connection = await getTenantBusinessConnection(req.tenant || { tenantId: req.tenantId });
    const Alumno = getTenantModel(connection, 'Alumno');
    const Torneo = getTenantModel(connection, 'Torneo');
    const Operacion = getTenantModel(connection, 'Operacion');
    const periodo = {
      $gte: new Date(Date.UTC(anio, 0, 1)),
      $lt: anio === actual ? generadoEn : new Date(Date.UTC(anio + 1, 0, 1))
    };

    const [atletasActivos, torneosCreados, constanciasGeneradas, rostersDescargados] = await Promise.all([
      Alumno.countDocuments({ activo: { $ne: false }, dado_de_baja: { $ne: true } }),
      Torneo.countDocuments({ createdAt: periodo }),
      Operacion.countDocuments({ tipo: 'generacion_constancia', createdAt: periodo }),
      Operacion.countDocuments({ tipo: 'descarga_roster', createdAt: periodo })
    ]);

    const branding = req.tenant?.branding || {};

    res.set('Cache-Control', 'no-store');
    return res.json({
      anio,
      generadoEn: generadoEn.toISOString(),
      academia: {
        nombre: branding.displayName || req.tenant?.nombre || 'Academia',
        logoUrl: branding.logoUrl || null
      },
      atletasActivos,
      torneosCreados,
      constanciasGeneradas,
      rostersDescargados
    });
  } catch (error) {
    console.error('Error al generar Wrapped de academia:', error);
    return res.status(500).json({ error: 'No se pudo generar el resumen anual de la academia.' });
  }
});

module.exports = router;
