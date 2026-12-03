function playerId(value) {
  return String(value?._id || value);
}

function beachPlayers(roster) {
  const datos = new Map((roster.jugadores_datos || []).map((item) => [playerId(item.alumno), item]));
  return [
    ...(roster.jugadores || []).map((alumno) => ({
      tipo: 'alumno', id: playerId(alumno), numero: String(datos.get(playerId(alumno))?.numero_franela || '').trim()
    })),
    ...(roster.prestamos || []).map((item) => ({
      tipo: 'prestamo', id: playerId(item), numero: String(item.numero_franela || '').trim()
    }))
  ];
}

function validateBeachRoster(roster, completo = roster.status !== 'borrador') {
  if (roster.modalidad !== 'playa') return '';
  const cantidad = roster.cantidad_atletas;
  if (![2, 3, 4].includes(cantidad)) return 'Selecciona dupla, trio o cuarteto para el equipo de playa.';
  const jugadores = beachPlayers(roster);
  if (jugadores.length > cantidad) return `Este equipo de playa admite como maximo ${cantidad} atletas, incluidos los prestamos.`;
  if (completo && jugadores.length !== cantidad) return `El equipo debe tener exactamente ${cantidad} atletas antes de oficializarlo. Pasa a borrador para cambiar su convocatoria.`;
  const usados = new Set();
  for (const jugador of jugadores) {
    if (!jugador.numero && !completo) continue;
    if (!/^[1-4]$/.test(jugador.numero) || Number(jugador.numero) > cantidad) {
      return `Los numeros de franela deben estar entre 1 y ${cantidad}.`;
    }
    if (usados.has(jugador.numero)) return 'No se puede repetir un numero de franela dentro del mismo equipo.';
    usados.add(jugador.numero);
  }
  return '';
}

function assignBeachNumbers(roster) {
  if (roster.modalidad !== 'playa') return;
  const jugadores = beachPlayers(roster);
  const usados = new Set(jugadores.map((item) => item.numero).filter(Boolean));
  const disponibles = Array.from({ length: roster.cantidad_atletas }, (_, index) => String(index + 1))
    .filter((numero) => !usados.has(numero));
  for (const jugador of jugadores.filter((item) => !item.numero)) {
    const numero = disponibles.shift();
    if (!numero) break;
    if (jugador.tipo === 'prestamo') {
      roster.prestamos.find((item) => playerId(item) === jugador.id).numero_franela = numero;
    } else {
      const dato = roster.jugadores_datos.find((item) => playerId(item.alumno) === jugador.id);
      if (dato) dato.numero_franela = numero;
      else roster.jugadores_datos.push({ alumno: jugador.id, numero_franela: numero });
    }
  }
}

module.exports = { beachPlayers, validateBeachRoster, assignBeachNumbers };
