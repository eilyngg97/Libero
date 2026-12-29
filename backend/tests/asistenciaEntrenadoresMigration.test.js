jest.mock('dotenv', () => ({ config: jest.fn() }));
jest.mock('../config/tenantCoreConnection', () => ({ getTenantCoreConnection: jest.fn() }));
jest.mock('../models/TenantCore', () => ({ getTenantCoreModel: jest.fn() }));
jest.mock('../config/tenantBusinessConnection', () => ({ getTenantBusinessConnection: jest.fn() }));
jest.mock('../services/tenantModelService', () => ({ getTenantModel: jest.fn() }));

const { getTenantBusinessConnection } = require('../config/tenantBusinessConnection');
const { getTenantModel } = require('../services/tenantModelService');
const { migrarTenant } = require('../scripts/migrar_asignaciones_entrenadores');
const consulta = value => ({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(value) }) });
let connection;
let Grupo;

beforeEach(() => {
  jest.clearAllMocks();
  connection = { close: jest.fn().mockResolvedValue() };
  Grupo = {
    find: jest.fn(() => consulta([{ _id: 'grupo', entrenador: 'Ana Perez' }])),
    updateOne: jest.fn().mockResolvedValue({ matchedCount: 1, modifiedCount: 1 })
  };
  const Entrenador = { find: jest.fn(() => consulta([{ _id: 'ana', nombre: 'Ana', apellido: 'Perez' }])) };
  getTenantBusinessConnection.mockResolvedValue(connection);
  getTenantModel.mockImplementation((conn, name) => name === 'GrupoEntrenamiento' ? Grupo : Entrenador);
});

test('la simulacion informa las asignaciones sin escribir en la base de datos', async () => {
  const resumen = await migrarTenant({ tenantId: 'academia' }, false);
  expect(resumen).toMatchObject({
    pendientes: 1, actualizados: 0, conflictos: 0,
    asignaciones: [{ grupo: 'grupo', entrenadores_ids: ['ana'], entrenadores_externos: [] }]
  });
  expect(Grupo.updateOne).not.toHaveBeenCalled();
  expect(connection.close).toHaveBeenCalled();
});

test('aplica asignaciones solo si el grupo sigue sin migrar y sus nombres no cambiaron', async () => {
  const resumen = await migrarTenant({ tenantId: 'academia' }, true);
  expect(Grupo.updateOne).toHaveBeenCalledWith({
    _id: 'grupo', entrenadores_ids: { $exists: false }, entrenadores: { $exists: false }, entrenador: 'Ana Perez'
  }, { $set: { entrenadores_ids: ['ana'], entrenadores_externos: [] } }, { runValidators: true });
  expect(resumen.actualizados).toBe(1);
  expect(connection.close).toHaveBeenCalled();
});

test('reporta conflictos sin dar por actualizado un grupo modificado durante la migracion', async () => {
  Grupo.updateOne.mockResolvedValue({ matchedCount: 0, modifiedCount: 0 });
  const resumen = await migrarTenant({ tenantId: 'academia' }, true);
  expect(resumen).toMatchObject({ conflictos: 1, actualizados: 0 });
});

test('propaga errores de escritura y cierra la conexion', async () => {
  Grupo.updateOne.mockRejectedValue(new Error('Error de escritura'));
  await expect(migrarTenant({ tenantId: 'academia' }, true)).rejects.toThrow('Error de escritura');
  expect(connection.close).toHaveBeenCalled();
});
