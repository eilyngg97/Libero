require('dotenv').config();

const { getTenantCoreConnection } = require('../config/tenantCoreConnection');
const { getTenantCoreModel } = require('../models/TenantCore');
const { getTenantBusinessConnection } = require('../config/tenantBusinessConnection');
const { getTenantModel } = require('../services/tenantModelService');
const { planificarAsignacion } = require('../services/asistenciaEntrenadoresMigration');

async function resolveTenants(args) {
  const index = args.indexOf('--tenant-id');
  const tenantId = index < 0 ? '' : String(args[index + 1] || '').trim().toLowerCase();
  if (index >= 0 && (!tenantId || tenantId.startsWith('--'))) throw new Error('Indica --tenant-id <id>.');
  if (!tenantId && !args.includes('--all-tenants')) throw new Error('Indica --tenant-id <id> o --all-tenants.');
  if (tenantId && args.includes('--all-tenants')) throw new Error('Selecciona un tenant o todos, no ambos.');
  const connection = await getTenantCoreConnection();
  try {
    const TenantCore = getTenantCoreModel(connection);
    if (tenantId) {
      const tenant = await TenantCore.findOne({ tenantId }).lean();
      if (!tenant) throw new Error(`No existe tenant core para ${tenantId}.`);
      return [tenant];
    }
    return await TenantCore.find({ estado: 'active' }).sort({ tenantId: 1 }).lean();
  } finally {
    await connection.close();
  }
}

async function migrarTenant(tenant, apply) {
  const connection = await getTenantBusinessConnection(tenant);
  try {
    const Grupo = getTenantModel(connection, 'GrupoEntrenamiento');
    const Entrenador = getTenantModel(connection, 'Entrenador');
    const [grupos, entrenadores] = await Promise.all([
      Grupo.find({ entrenadores_ids: { $exists: false } }).select('_id entrenador entrenadores').lean(),
      Entrenador.find({}).select('_id nombre apellido').lean()
    ]);
    const resumen = { tenantId: tenant.tenantId, pendientes: grupos.length, actualizados: 0, conflictos: 0, asignaciones: [], revisionManual: [] };
    for (const grupo of grupos) {
      const plan = planificarAsignacion(grupo, entrenadores);
      if (!plan) continue;
      resumen.asignaciones.push({ grupo: String(grupo._id), entrenadores_ids: plan.entrenadores_ids, entrenadores_externos: plan.entrenadores_externos });
      if (plan.ambiguos.length) resumen.revisionManual.push({ grupo: String(grupo._id), ambiguos: plan.ambiguos });
      if (!apply) continue;
      const filtro = { _id: grupo._id, entrenadores_ids: { $exists: false } };
      filtro.entrenadores = Array.isArray(grupo.entrenadores) ? grupo.entrenadores : { $exists: false };
      filtro.entrenador = grupo.entrenador === undefined ? { $exists: false } : grupo.entrenador;
      const resultado = await Grupo.updateOne(filtro, { $set: {
        entrenadores_ids: plan.entrenadores_ids,
        entrenadores_externos: plan.entrenadores_externos
      } }, { runValidators: true });
      if (resultado.matchedCount !== 1) resumen.conflictos += 1;
      else resumen.actualizados += resultado.modifiedCount;
    }
    return resumen;
  } finally {
    await connection.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some(arg => arg.startsWith('--') && !['--tenant-id', '--all-tenants', '--apply'].includes(arg))) throw new Error('Opcion no reconocida.');
  const apply = args.includes('--apply');
  const tenants = await resolveTenants(args);
  let conflictos = 0;
  for (const tenant of tenants) {
    const resumen = await migrarTenant(tenant, apply);
    conflictos += resumen.conflictos;
    console.log(JSON.stringify({ modo: apply ? 'apply' : 'dry-run', ...resumen }, null, 2));
  }
  if (conflictos) throw new Error('Algunos grupos cambiaron durante la migracion. Repite la simulacion y revisa los conflictos.');
}

if (require.main === module) {
  main().catch(error => {
    console.error('Error migrando asignaciones de entrenadores:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { resolveTenants, migrarTenant };
