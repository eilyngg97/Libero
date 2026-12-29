const nombreNormalizado = nombre => nombre.trim().replace(/\s+/g, ' ').toLocaleLowerCase('es');

function planificarAsignacion(grupo, entrenadores) {
  if (Array.isArray(grupo.entrenadores_ids)) return null;
  const nombres = Array.isArray(grupo.entrenadores) ? grupo.entrenadores : [grupo.entrenador].filter(Boolean);
  const catalogo = new Map();
  for (const entrenador of entrenadores) {
    const nombre = [entrenador.nombre, entrenador.apellido].filter(Boolean).join(' ').trim();
    if (!nombre) continue;
    const clave = nombreNormalizado(nombre);
    if (!catalogo.has(clave)) catalogo.set(clave, []);
    catalogo.get(clave).push(String(entrenador._id));
  }
  const ids = new Set();
  const externos = new Set();
  const ambiguos = [];
  for (const nombre of nombres) {
    const candidatos = catalogo.get(nombreNormalizado(nombre)) || [];
    if (candidatos.length === 1) ids.add(candidatos[0]);
    else {
      externos.add(nombre.trim());
      if (candidatos.length > 1) ambiguos.push({ nombre, candidatos });
    }
  }
  return { entrenadores_ids: [...ids], entrenadores_externos: [...externos], ambiguos };
}

module.exports = { planificarAsignacion };
