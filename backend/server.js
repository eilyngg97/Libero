require('dotenv').config();
const mongoose = require('mongoose');
const cron = require('node-cron');
const { getTenantBusinessConnection } = require('./config/tenantBusinessConnection');
const { getTenantModel } = require('./services/tenantModelService');
const { listActiveTenants } = require('./services/tenantResolverService');
const {
  generarMensualidadesMesCore,
  actualizarRetrasadosCore,
  aplicarSaldosPendientesCore
} = require('./controllers/mensualidadController');
const { generarReporteConciliacionCore } = require('./controllers/conciliacionController');
const { app, logWithTime } = require('./app');
const { getMongoUri } = require('./config/secrets');
const { recordJobMetric } = require('./services/tenantHealthMetrics');
const { procesarRecordatorios } = require('./services/whatsappReminder');
const {
  getConfiguredDefaultTenantConfig,
  getFailSafeTenantConfig,
  isMultiTenantModeEnabled
} = require('./services/tenantFallbackService');

function areScheduledJobsEnabled() {
  return process.env.ENABLE_SCHEDULED_JOBS !== 'false';
}

function getCronTimezone() {
  return String(process.env.CRON_TIMEZONE || 'America/Caracas').trim();
}

function getDefaultTenantConfig() {
  const tenant = isMultiTenantModeEnabled()
    ? getFailSafeTenantConfig()
    : getConfiguredDefaultTenantConfig();

  return {
    tenantId: tenant.tenantId,
    nombre: tenant.nombre,
    dbUri: tenant.dbUri || getMongoUri(),
    domains: []
  };
}

async function listTenantsForJobs() {
  const tenants = await listActiveTenants();

  if (tenants.length > 0) {
    return tenants;
  }

  if (process.env.ALLOW_DEFAULT_TENANT_FALLBACK === 'true') {
    return [getDefaultTenantConfig()];
  }

  return [];
}

function getTenantJobsConcurrency() {
  const configured = Number(process.env.TENANT_JOBS_CONCURRENCY || 1);
  if (!Number.isFinite(configured) || configured <= 0) return 1;
  return Math.max(1, Math.floor(configured));
}

async function getTenantJobModels(tenant) {
  const connection = await getTenantBusinessConnection(tenant);

  return {
    connection,
    Alumno: getTenantModel(connection, 'Alumno'),
    Mensualidad: getTenantModel(connection, 'Mensualidad'),
    PagoDetalle: getTenantModel(connection, 'PagoDetalle'),
    Sede: getTenantModel(connection, 'Sede'),
    Reposo: getTenantModel(connection, 'Reposo'),
    Representante: getTenantModel(connection, 'Representante'),
    TenantConfig: getTenantModel(connection, 'TenantConfig'),
    HistorialEstadoAlumno: getTenantModel(connection, 'HistorialEstadoAlumno')
  };
}

async function runJobForTenants(jobName, worker) {
  const tenants = await listTenantsForJobs();

  if (tenants.length === 0) {
    logWithTime(`${jobName}: no hay tenants activos para procesar`);
    return 0;
  }

  const concurrency = Math.min(getTenantJobsConcurrency(), tenants.length);
  let total = 0;
  let cursor = 0;

  const workers = Array.from({ length: concurrency }, async () => {
    while (true) {
      const currentIndex = cursor;
      cursor += 1;
      if (currentIndex >= tenants.length) return;

      const tenant = tenants[currentIndex];
      const startedAt = Date.now();
      try {
        const models = await getTenantJobModels(tenant);
        const result = await worker({ tenant, models });
        const numericResult = Number(result) || 0;
        const durationMs = Date.now() - startedAt;

        total += numericResult;
        recordJobMetric({ tenantId: tenant.tenantId, jobName, durationMs, success: true });
        logWithTime(`[tenant:${tenant.tenantId}] ${jobName}: ${numericResult}`);
      } catch (err) {
        const durationMs = Date.now() - startedAt;
        recordJobMetric({ tenantId: tenant.tenantId, jobName, durationMs, success: false });
        console.error(`[${new Date().toISOString()}] [tenant:${tenant.tenantId}] Error en ${jobName}:`, err);
      }
    }
  });

  await Promise.all(workers);

  return total;
}

async function actualizarMensualidadesConSaldo(options = {}) {
  const actualizadas = await actualizarRetrasadosCore(options);
  const aplicadas = await aplicarSaldosPendientesCore(options);
  logWithTime(`Cuotas con saldo a favor aplicado automaticamente: ${aplicadas}`);
  return actualizadas;
}

async function bootstrap() {
  try {
    const mongoUri = getMongoUri();
    await mongoose.connect(mongoUri);
    logWithTime('Conectado a MongoDB');

    if (areScheduledJobsEnabled()) {
      try {
        const creadas = isMultiTenantModeEnabled()
          ? await runJobForTenants('Catch-up mensualidades generadas', ({ models }) =>
              generarMensualidadesMesCore({ models })
            )
          : await generarMensualidadesMesCore();
        logWithTime(`Catch-up mensualidades generadas: ${creadas}`);
      } catch (err) {
        console.error(`[${new Date().toISOString()}] Error en catch-up de mensualidades:`, err);
      }

      try {
        const actualizadas = isMultiTenantModeEnabled()
          ? await runJobForTenants('Catch-up retrasados actualizados', ({ models }) =>
              actualizarMensualidadesConSaldo({ force: true, models })
            )
          : await actualizarMensualidadesConSaldo({ force: true });
        logWithTime(`Catch-up retrasados actualizados: ${actualizadas}`);
      } catch (err) {
        console.error(`[${new Date().toISOString()}] Error en catch-up de retrasados:`, err);
      }

      try {
        const reportes = isMultiTenantModeEnabled()
          ? await runJobForTenants('Catch-up conciliacion/reportes', async ({ models }) => {
              const reporte = await generarReporteConciliacionCore({ models });
              return Number(reporte.mensualidadesEnRevision) || 0;
            })
          : Number((await generarReporteConciliacionCore()).mensualidadesEnRevision) || 0;
        logWithTime(`Catch-up conciliacion/reportes procesado: ${reportes}`);
      } catch (err) {
        console.error(`[${new Date().toISOString()}] Error en catch-up de conciliacion/reportes:`, err);
      }

      const cronTimezone = getCronTimezone();
      logWithTime(`Cron timezone configurada: ${cronTimezone}`);

      cron.schedule('5 0 1 * *', async () => {
        try {
          const creadas = isMultiTenantModeEnabled()
            ? await runJobForTenants('Mensualidades generadas automáticamente', ({ models }) =>
                generarMensualidadesMesCore({ models })
              )
            : await generarMensualidadesMesCore();
          logWithTime(`Mensualidades generadas automáticamente: ${creadas}`);
        } catch (err) {
          console.error(`[${new Date().toISOString()}] Error al generar mensualidades automáticamente:`, err);
        }
      }, { timezone: cronTimezone });

      cron.schedule('10 0 * * *', async () => {
        try {
          const actualizadas = isMultiTenantModeEnabled()
            ? await runJobForTenants('Mensualidades actualizadas a Insolvente', ({ models }) =>
                actualizarMensualidadesConSaldo({ models })
              )
            : await actualizarMensualidadesConSaldo();
          logWithTime(`Mensualidades actualizadas a Retrasado: ${actualizadas}`);
        } catch (err) {
          console.error(`[${new Date().toISOString()}] Error al actualizar mensualidades a Retrasado:`, err);
        }
      }, { timezone: cronTimezone });

      cron.schedule('20 0 * * *', async () => {
        try {
          const totalEnRevision = isMultiTenantModeEnabled()
            ? await runJobForTenants('Conciliacion/reportes diarios', async ({ models }) => {
                const reporte = await generarReporteConciliacionCore({ models });
                return Number(reporte.mensualidadesEnRevision) || 0;
              })
            : Number((await generarReporteConciliacionCore()).mensualidadesEnRevision) || 0;
          logWithTime(`Conciliacion/reportes diarios procesado (mensualidades en revision): ${totalEnRevision}`);
        } catch (err) {
          console.error(`[${new Date().toISOString()}] Error al ejecutar conciliacion/reportes diarios:`, err);
        }
      }, { timezone: cronTimezone });

      if (process.env.WHATSAPP_SEND_ENABLED === 'true' && process.env.WHATSAPP_SCHEDULED_ENABLED === 'true') {
        let ejecutandoWhatsApp = false;
        let fechaWhatsAppCompletada = '';
        cron.schedule('* 9 * * *', async () => {
          const fecha = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit'
          }).format(new Date());
          if (ejecutandoWhatsApp || fechaWhatsAppCompletada === fecha) return;
          ejecutandoWhatsApp = true;
          try {
            const tenants = isMultiTenantModeEnabled() ? await listTenantsForJobs() : [getDefaultTenantConfig()];
            const resultado = await procesarRecordatorios(tenants);
            if (!resultado.cuposAgotados) fechaWhatsAppCompletada = fecha;
            logWithTime(`Recordatorios WhatsApp aceptados por Meta: ${resultado.enviados}`);
          } catch (error) {
            console.error('[WhatsApp] Error procesando recordatorios:', error.message);
          } finally {
            ejecutandoWhatsApp = false;
          }
        }, { timezone: 'America/Caracas' });
      } else {
        logWithTime('Envios automaticos de WhatsApp desactivados.');
      }
    } else {
      logWithTime('ENABLE_SCHEDULED_JOBS=false: catch-up y jobs cron deshabilitados para esta instancia');
    }

    const PORT = process.env.PORT || 4000;
    app.listen(PORT, () => {
      logWithTime(`Servidor backend escuchando en puerto ${PORT}`);
    });
  } catch (err) {
    console.error(`[${new Date().toISOString()}] Error de conexión a MongoDB:`, err);
  }
}

if (require.main === module) {
  bootstrap();
}

module.exports = { app, bootstrap };
