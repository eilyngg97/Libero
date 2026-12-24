const ROSTER_COLUMNS = [
  { key: 'nro', label: 'N°', weight: 24 },
  { key: 'nombres', label: 'Nombres y Apellidos de la Atleta', weight: 112 },
  { key: 'cedula', label: 'Cédula', weight: 56 },
  { key: 'fecha', label: 'Fecha de\nnacimiento', weight: 62 },
  { key: 'franela', label: 'Número\nfranela', weight: 38 },
  { key: 'foto', label: 'Foto', weight: 64 },
  { key: 'representante', label: 'Representante y teléfono', weight: 86 },
  { key: 'procedencia', label: 'Club de procedencia y fecha de cambio o préstamo', weight: 82 }
];

const DEFAULT_ROSTER_COLUMNS = ROSTER_COLUMNS.map(({ key }) => key);

function validRosterColumns(columns) {
  return Array.isArray(columns) && columns.length > 0 &&
    columns.length <= ROSTER_COLUMNS.length &&
    new Set(columns).size === columns.length &&
    columns.every(key => DEFAULT_ROSTER_COLUMNS.includes(key));
}

function tournamentRosterColumns(torneo) {
  const visibles = torneo?.columnas_roster ?? DEFAULT_ROSTER_COLUMNS;
  if (!validRosterColumns(visibles)) throw new Error('La configuracion de columnas del torneo es invalida.');
  return {
    visibles: [...visibles],
    version: torneo?.version_columnas_roster ?? 0,
    disponibles: ROSTER_COLUMNS
  };
}

function resolveRosterColumns(torneo) {
  const { visibles } = tournamentRosterColumns(torneo);
  const columns = visibles.map(key => ROSTER_COLUMNS.find(column => column.key === key));
  const total = columns.reduce((sum, column) => sum + column.weight, 0);
  return columns.map(column => ({ ...column, width: column.weight * 100 / total }));
}

module.exports = { DEFAULT_ROSTER_COLUMNS, validRosterColumns, tournamentRosterColumns, resolveRosterColumns };
