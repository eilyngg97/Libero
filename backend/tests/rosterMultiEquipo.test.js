const mongoose = require('mongoose');

const models = {};

jest.mock('../config/tenantBusinessConnection', () => ({
  getTenantBusinessConnection: jest.fn().mockResolvedValue({ tenantId: 'academiaA' })
}));

jest.mock('../services/tenantModelService', () => ({
  getTenantModel: jest.fn((connection, modelName) => models[modelName])
}));

jest.mock('../services/operacionService', () => ({
  registrarOperacion: jest.fn()
}));

const rosterController = require('../controllers/rosterController');
const Roster = require('../models/Roster');
const PDFDocument = require('pdfkit');
const Torneo = require('../models/Torneo');
const { DEFAULT_ROSTER_COLUMNS, resolveRosterColumns } = require('../services/rosterColumns');

describe('columnas compartidas por torneo', () => {
  let torneos;
  let equipos;
  const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });
  beforeEach(() => {
    jest.clearAllMocks();
    torneos = [0, 1].map(() => ({ _id: new mongoose.Types.ObjectId(), nombre: 'Torneo QA' }));
    equipos = [torneos[0], torneos[0], torneos[1]].map(torneo => ({ _id: new mongoose.Types.ObjectId(), torneo: torneo._id, jugadores: [] }));
    models.Roster = { findById: jest.fn(id => {
      const roster = equipos.find(item => String(item._id) === String(id));
      return { select: () => ({ lean: async () => roster }), populate: () => ({ lean: async () => roster }) };
    }) };
    models.Torneo = {
      find: jest.fn(filter => ({ select: () => ({ lean: async () => torneos.filter(torneo => filter._id.$in.includes(String(torneo._id))) }) })),
      findById: jest.fn(id => ({ select: () => ({ lean: async () => torneos.find(torneo => String(torneo._id) === String(id)) }) })),
      findOneAndUpdate: jest.fn(async (filter, update) => {
        const torneo = torneos.find(item => String(item._id) === String(filter._id));
        const expected = filter.version_columnas_roster ?? 0;
        if ((torneo.version_columnas_roster ?? 0) !== expected) return null;
        Object.assign(torneo, update.$set, { version_columnas_roster: expected + 1 });
        return torneo;
      })
    };
    models.TenantConfig = { findOne: jest.fn(() => ({ select: () => ({ lean: async () => null }) })) };
  });

  test('guarda en el torneo y todos sus equipos lo leen, sin afectar a otro torneo', async () => {
    const saved = response();
    await rosterController.actualizarColumnasTorneo({
      params: { id: String(equipos[0]._id) },
      body: { visibles: ['foto', 'nombres', 'cedula'], version: 0, torneo: String(torneos[1]._id) }
    }, saved);
    expect(saved.status).not.toHaveBeenCalled();
    expect(models.Torneo.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ _id: torneos[0]._id }),
      { $set: { columnas_roster: ['foto', 'nombres', 'cedula'] }, $inc: { version_columnas_roster: 1 } },
      { new: true, runValidators: true }
    );
    for (const [index, equipo] of equipos.entries()) {
      const res = response();
      await rosterController.obtenerDocumentoRoster({ params: { id: String(equipo._id) } }, res);
      expect(res.status).not.toHaveBeenCalled();
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        columnas_torneo: expect.objectContaining({ visibles: index === 2 ? DEFAULT_ROSTER_COLUMNS : ['foto', 'nombres', 'cedula'], version: index === 2 ? 0 : 1 })
      }));
    }
    expect(torneos[1].columnas_roster).toBeUndefined();
  });

  test('rechaza una version atrasada de otro equipo sin sobrescribir el torneo', async () => {
    torneos[0].version_columnas_roster = 2;
    torneos[0].columnas_roster = ['nombres', 'foto'];
    const res = response();
    await rosterController.actualizarColumnasTorneo({
      params: { id: String(equipos[1]._id) }, body: { visibles: ['foto'], version: 1 }
    }, res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(torneos[0].columnas_roster).toEqual(['nombres', 'foto']);
  });

  test.each([
    [[], 0], [['foto', 'foto'], 0], [['inexistente'], 0], [['foto'], -1], [['foto'], undefined]
  ])('rechaza configuraciones invalidas %j, version %s', async (visibles, version) => {
    const res = response();
    await rosterController.actualizarColumnasTorneo({ params: { id: String(equipos[0]._id) }, body: { visibles, version } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(models.Torneo.findOneAndUpdate).not.toHaveBeenCalled();
  });

  test('el schema valida las columnas y redistribuye todo el ancho sin alterar el formato antiguo', async () => {
    await expect(new Torneo({ nombre: 'Antiguo' }).validate()).resolves.toBeUndefined();
    await expect(new Torneo({ nombre: 'Invalido', columnas_roster: ['foto', 'foto'] }).validate()).rejects.toThrow(/columna/);
    const columns = resolveRosterColumns({ columnas_roster: ['foto', 'nombres'] });
    expect(columns.map(column => column.key)).toEqual(['foto', 'nombres']);
    expect(columns.reduce((sum, column) => sum + column.width, 0)).toBeCloseTo(100);
    expect(resolveRosterColumns({}).map(column => column.key)).toEqual(DEFAULT_ROSTER_COLUMNS);
  });
});

test('el documento incluye el estado de las atletas inactivas sin excluirlas', async () => {
  const rosterId = new mongoose.Types.ObjectId();
  const jugadora = { _id: new mongoose.Types.ObjectId(), nombres: 'Ana', activo: false, dado_de_baja: true };
  const populate = jest.fn(({ select }) => ({
    lean: async () => ({
      _id: rosterId,
      jugadores: [{
        _id: jugadora._id,
        ...Object.fromEntries(select.split(' ').filter((field) => field in jugadora).map((field) => [field, jugadora[field]]))
      }]
    })
  }));
  models.Roster = { findById: jest.fn(() => ({ populate })) };
  models.TenantConfig = {
    findOne: jest.fn(() => ({ select: () => ({ lean: async () => null }) }))
  };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

  await rosterController.obtenerDocumentoRoster({ params: { id: String(rosterId) } }, res);

  expect(res.status).not.toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
    roster: expect.objectContaining({ jugadores: [jugadora] })
  }));
});

describe('actualizarJugadoresRoster multi-equipo', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('permite agregar una atleta que ya pertenece a otro roster del torneo', async () => {
    const rosterId = new mongoose.Types.ObjectId();
    const torneoId = new mongoose.Types.ObjectId();
    const atletaId = new mongoose.Types.ObjectId();
    const roster = {
      _id: rosterId,
      torneo: torneoId,
      jugadores: [],
      jugadores_datos: [],
      save: jest.fn().mockResolvedValue(true)
    };
    const torneo = {
      _id: torneoId,
      convocados: [{ alumno: atletaId, categoria_snapshot: 'U19', estado: 'pendiente' }],
      save: jest.fn().mockResolvedValue(true)
    };
    const atleta = { _id: atletaId, categoria: 'U19' };
    const findOne = jest.fn();

    models.Roster = {
      findById: jest.fn().mockResolvedValue(roster),
      findOne,
      find: jest.fn()
    };
    models.Alumno = {
      find: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([atleta])
        })
      })
    };
    models.Torneo = {
      findById: jest.fn().mockResolvedValue(torneo)
    };
    models.TenantConfig = {};

    const req = {
      params: { id: String(rosterId) },
      body: { jugadores: [String(atletaId)] },
      tenant: { tenantId: 'academiaA' },
      user: { id: new mongoose.Types.ObjectId() }
    };
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis()
    };

    await rosterController.actualizarJugadoresRoster(req, res);

    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      message: 'Atletas del roster actualizados',
      roster
    }));
    expect(findOne).not.toHaveBeenCalled();
    expect(roster.jugadores).toEqual([String(atletaId)]);
    expect(roster.save).toHaveBeenCalledTimes(1);
    expect(torneo.save).toHaveBeenCalledTimes(1);
    expect(torneo.convocados).toHaveLength(1);
  });

  test.each([false, true])('permite quitar una inactiva aunque queden otras inactivas: %s', async (quedaInactiva) => {
    const retiradaId = new mongoose.Types.ObjectId();
    const restanteId = new mongoose.Types.ObjectId();
    const roster = {
      _id: new mongoose.Types.ObjectId(),
      torneo: new mongoose.Types.ObjectId(),
      jugadores: [retiradaId, restanteId],
      jugadores_datos: [{ alumno: retiradaId }, { alumno: restanteId }],
      save: jest.fn().mockResolvedValue(true)
    };
    const torneo = {
      convocados: [{ alumno: retiradaId }, { alumno: restanteId }],
      save: jest.fn().mockResolvedValue(true)
    };
    models.Roster = {
      findById: jest.fn().mockResolvedValue(roster),
      find: jest.fn().mockReturnValue({ select: () => ({ lean: async () => [] }) })
    };
    models.Alumno = {
      find: jest.fn().mockReturnValue({
        select: () => ({ lean: async () => quedaInactiva ? [] : [{ _id: restanteId }] })
      })
    };
    models.Torneo = { findById: jest.fn().mockResolvedValue(torneo) };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

    await rosterController.actualizarJugadoresRoster({
      params: { id: String(roster._id) },
      body: { jugadores: [String(restanteId)] }
    }, res);

    expect(res.status).not.toHaveBeenCalled();
    expect(roster.jugadores).toEqual([String(restanteId)]);
    expect(roster.jugadores_datos).toEqual([{ alumno: restanteId }]);
    expect(torneo.convocados).toEqual([{ alumno: restanteId }]);
    expect(roster.save).toHaveBeenCalledTimes(1);
    expect(torneo.save).toHaveBeenCalledTimes(1);
  });

  test('sigue rechazando convocar una atleta inactiva nueva', async () => {
    const roster = {
      _id: new mongoose.Types.ObjectId(),
      jugadores: [new mongoose.Types.ObjectId()],
      save: jest.fn()
    };
    models.Roster = { findById: jest.fn().mockResolvedValue(roster) };
    models.Alumno = {
      find: jest.fn().mockReturnValue({ select: () => ({ lean: async () => [] }) })
    };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

    await rosterController.actualizarJugadoresRoster({
      params: { id: String(roster._id) },
      body: { jugadores: [String(new mongoose.Types.ObjectId())] }
    }, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(roster.save).not.toHaveBeenCalled();
  });
});

describe('estudiantes elegibles con inactivos del roster', () => {
  test.each([false, true])('incluye inactivas vinculadas solo si se solicitan: %s', async (incluirInactivos) => {
    const rosterId = new mongoose.Types.ObjectId();
    const atletaId = new mongoose.Types.ObjectId();
    models.Roster = {
      findById: jest.fn().mockReturnValue({
        select: () => ({ lean: async () => ({ jugadores: [atletaId] }) })
      })
    };
    models.Alumno = {
      find: jest.fn().mockReturnValue({
        select: () => ({
          populate: () => ({
            populate: () => ({
              sort: () => ({
                lean: async () => incluirInactivos
                  ? [{ _id: atletaId, nombres: 'Atleta', activo: false }]
                  : []
              })
            })
          })
        })
      })
    };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

    await rosterController.obtenerEstudiantesElegibles({
      query: { rosterId: String(rosterId), incluirInactivosRoster: String(incluirInactivos) }
    }, res);

    expect(res.status).not.toHaveBeenCalled();
    expect(models.Alumno.find).toHaveBeenCalledWith(incluirInactivos ? {
      $or: [
        { activo: { $ne: false }, dado_de_baja: { $ne: true } },
        { _id: { $in: [atletaId] } }
      ]
    } : { activo: { $ne: false }, dado_de_baja: { $ne: true } });
    expect(res.json).toHaveBeenCalledWith(incluirInactivos
      ? [expect.objectContaining({ _id: String(atletaId), activo: false })]
      : []);
  });

  describe('equipos y numeracion de playa', () => {
    let roster;
    let torneo;
    let alumnos;
    const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis(), setHeader: jest.fn(), send: jest.fn() });
    const requestFor = (body = {}, params = {}) => ({ params: { id: String(roster._id), ...params }, body, user: { id: String(new mongoose.Types.ObjectId()) } });
    beforeEach(() => {
      jest.clearAllMocks();
      alumnos = [
        { _id: new mongoose.Types.ObjectId(), nombres: 'Ana', apellidos: 'QA', numero_franela: '77', categoria: 'U19' },
        { _id: new mongoose.Types.ObjectId(), nombres: 'Maria', apellidos: 'QA', numero_franela: '88', categoria: 'U19' },
        { _id: new mongoose.Types.ObjectId(), nombres: 'Elena', apellidos: 'QA', numero_franela: '99', categoria: 'U19' }
      ];
      torneo = { _id: new mongoose.Types.ObjectId(), nombre: 'Playa QA', modalidad: 'playa', convocados: [], save: jest.fn().mockResolvedValue(true) };
      roster = new Roster({
        torneo: torneo._id, modalidad: 'playa', cantidad_atletas: 2,
        categoria: 'U19', sexo: 'Femenino', division: 'Primera', grupo_competicion: 'A',
        jugadores: [], jugadores_datos: [], prestamos: [], status: 'borrador'
      });
      roster.save = jest.fn().mockResolvedValue(roster);
      models.Roster = {
        findById: jest.fn(() => Object.assign(Promise.resolve(roster), {
          populate: () => ({ lean: async () => ({
            ...roster.toObject(), jugadores: roster.jugadores.map((id) => alumnos.find((item) => String(item._id) === String(id)))
          }) })
        })),
        findOne: jest.fn(() => ({ select: () => ({ lean: async () => null }) })),
        find: jest.fn(() => ({ select: () => ({ lean: async () => [] }) })),
        create: jest.fn(async (data) => data)
      };
      models.Alumno = {
        find: jest.fn((filter) => ({ select: () => ({ lean: async () => alumnos.filter((item) => filter._id.$in.includes(String(item._id))) }) })),
        findByIdAndUpdate: jest.fn()
      };
      models.Torneo = {
        findById: jest.fn(() => Object.assign(Promise.resolve(torneo), { select: () => ({ lean: async () => torneo }) })),
        find: jest.fn(() => ({ select: () => ({ lean: async () => [torneo] }) }))
      };
      models.TenantConfig = { findOne: jest.fn(() => ({ select: () => ({ lean: async () => null }) })) };
    });

    test.each([2, 3, 4])('crea el formato de %s atletas heredando la modalidad del torneo', async (cantidadAtletas) => {
      const res = response();
      await rosterController.crearRoster(requestFor({
        torneoId: String(torneo._id), categoria: 'U19', sexo: 'Femenino',
        division: 'Primera', grupoCompeticion: 'A', cantidadAtletas
      }), res);
      expect(res.status).toHaveBeenCalledWith(201);
      expect(models.Roster.create).toHaveBeenCalledWith(expect.objectContaining({ modalidad: 'playa', cantidad_atletas: cantidadAtletas }));
    });

    test.each([undefined, 1, 5, [2]])('rechaza un formato de playa invalido: %j', async (cantidadAtletas) => {
      const res = response();
      await rosterController.crearRoster(requestFor({
        torneoId: String(torneo._id), categoria: 'U19', sexo: 'Femenino',
        division: 'Primera', grupoCompeticion: 'A', cantidadAtletas
      }), res);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(models.Roster.create).not.toHaveBeenCalled();
    });

    test.each([2, 3, 4])('asigna 1 a %s sin cambiar la ficha del alumno ni otros equipos', async (cantidad) => {
      roster.cantidad_atletas = cantidad;
      if (cantidad === 4) alumnos.push({ _id: new mongoose.Types.ObjectId(), categoria: 'U19', numero_franela: '66' });
      const res = response();
      await rosterController.actualizarJugadoresRoster(requestFor({ jugadores: alumnos.slice(0, cantidad).map((item) => String(item._id)) }), res);
      expect(res.status).not.toHaveBeenCalled();
      expect(roster.jugadores_datos.map((item) => item.numero_franela)).toEqual(Array.from({ length: cantidad }, (_, index) => String(index + 1)));
      expect(alumnos[0].numero_franela).toBe('77');
      expect(models.Alumno.findByIdAndUpdate).not.toHaveBeenCalled();
    });

    test('rechaza superar el tamaño incluyendo prestamos sin guardar torneo ni roster', async () => {
      roster.prestamos.push({ nombres: 'Prestada', numero_franela: '1' });
      const res = response();
      await rosterController.actualizarJugadoresRoster(requestFor({ jugadores: alumnos.slice(0, 2).map((item) => String(item._id)) }), res);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(roster.save).not.toHaveBeenCalled();
      expect(torneo.save).not.toHaveBeenCalled();
    });

    test('permite intercambiar los numeros del alumno y del prestamo en una sola escritura', async () => {
      roster.jugadores = [alumnos[0]._id];
      roster.jugadores_datos.push({ alumno: alumnos[0]._id, numero_franela: '1', club_procedencia: 'Centro' });
      roster.prestamos.push({ nombres: 'Prestada', numero_franela: '2' });
      const res = response();
      await rosterController.actualizarNumeracionRoster(requestFor({ numeros: [
        { tipo: 'alumno', id: String(alumnos[0]._id), numero: '2' },
        { tipo: 'prestamo', id: String(roster.prestamos[0]._id), numero: '1' }
      ] }), res);
      expect(res.status).not.toHaveBeenCalled();
      expect(roster.jugadores_datos[0]).toMatchObject({ numero_franela: '2', club_procedencia: 'Centro' });
      expect(roster.prestamos[0].numero_franela).toBe('1');
      expect(roster.save).toHaveBeenCalledTimes(1);
    });

    test.each(['duplicado', 'fuera de rango', 'ajeno'])('rechaza una numeracion %s en el backend', async (caso) => {
      roster.jugadores = alumnos.slice(0, 2).map((item) => item._id);
      const numeros = alumnos.slice(0, 2).map((item, index) => ({ tipo: 'alumno', id: String(item._id), numero: String(index + 1) }));
      if (caso === 'duplicado') numeros[1].numero = '1';
      if (caso === 'fuera de rango') numeros[1].numero = '3';
      if (caso === 'ajeno') numeros[1].id = String(alumnos[2]._id);
      const res = response();
      await rosterController.actualizarNumeracionRoster(requestFor({ numeros }), res);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(roster.save).not.toHaveBeenCalled();
    });

    test('no permite oficializar un equipo incompleto y tampoco retirar atletas de uno oficial', async () => {
      roster.jugadores = [alumnos[0]._id];
      roster.jugadores_datos.push({ alumno: alumnos[0]._id, numero_franela: '1' });
      const res = response();
      await rosterController.actualizarEstatusRoster(requestFor({ status: 'oficial' }), res);
      expect(res.status).toHaveBeenCalledWith(400);
      roster.jugadores.push(alumnos[1]._id);
      roster.jugadores_datos.push({ alumno: alumnos[1]._id, numero_franela: '2' });
      roster.status = 'oficial';
      const retiro = response();
      await rosterController.actualizarJugadoresRoster(requestFor({ jugadores: [String(alumnos[0]._id)] }), retiro);
      expect(retiro.status).toHaveBeenCalledWith(400);
      expect(roster.save).not.toHaveBeenCalled();
    });

    test('al limpiar procedencia conserva el numero de playa', async () => {
      roster.jugadores = [alumnos[0]._id];
      roster.jugadores_datos.push({ alumno: alumnos[0]._id, numero_franela: '2', club_procedencia: 'Centro' });
      await rosterController.actualizarProcedenciaJugadorRoster(requestFor({
        club_procedencia: '', fecha_cambio_prestamo: ''
      }, { alumnoId: String(alumnos[0]._id) }), response());
      expect(roster.jugadores_datos[0]).toMatchObject({ numero_franela: '2', club_procedencia: '' });
    });

    test('el schema tambien impide guardar numeros repetidos y permite equipos antiguos de cancha', async () => {
      roster.jugadores = alumnos.slice(0, 2).map((item) => item._id);
      roster.jugadores_datos = roster.jugadores.map((alumno) => ({ alumno, numero_franela: '1' }));
      await expect(roster.validate()).rejects.toThrow(/repetir/);
      const cancha = new Roster({
        torneo: torneo._id, categoria: 'U19', sexo: 'Femenino', grupo_competicion: 'A',
        jugadores: alumnos.map((item) => item._id)
      });
      await expect(cancha.validate()).resolves.toBeUndefined();
    });

    test.each(['', 'Entrenador principal QA con varios apellidos'])('el DOC separa la tabla del cuerpo tecnico: %s', async (entrenador) => {
      roster.documento.campos.entrenador_principal = entrenador;
      roster.documento.campos.asistentes = ['Asistente tecnico QA', 'Segundo asistente QA'];
      const res = response();
      await rosterController.exportarRosterDoc(requestFor(), res);
      expect(res.status).not.toHaveBeenCalled();
      const html = String(res.send.mock.calls[0][0]);
      const separacion = html.match(/<div class="meta meta-technical"[\s\S]*?<\/div>\s*<p class="table-spacer" style="([^"]+)">&nbsp;<\/p>\s*<table class="players"/);
      expect(separacion).not.toBeNull();
      expect(Number(separacion[1].match(/line-height:(\d+)pt/)[1])).toBeGreaterThanOrEqual(10);
      expect(separacion[1]).toContain('mso-line-height-rule:exactly');
      expect(html).toContain('Asistente tecnico QA, Segundo asistente QA');
      if (entrenador) expect(html).toContain(entrenador);
    });

    test('DOC y PDF respetan las mismas columnas y orden del torneo sin incluir las ocultas', async () => {
      torneo.columnas_roster = ['foto', 'nombres', 'franela'];
      roster.jugadores = alumnos.slice(0, 2).map(item => item._id);
      roster.jugadores_datos = [
        { alumno: alumnos[0]._id, numero_franela: '2' },
        { alumno: alumnos[1]._id, numero_franela: '1' }
      ];
      const text = jest.spyOn(PDFDocument.prototype, 'text');
      try {
        const pdf = response();
        let terminar;
        const enviado = new Promise(resolve => { terminar = resolve; });
        pdf.send.mockImplementation(terminar);
        await rosterController.exportarRosterPdf(requestFor(), pdf);
        expect(pdf.status).not.toHaveBeenCalled();
        await enviado;
        const headerLabels = ['Foto', 'Nombres y Apellidos de la Atleta', 'Número\nfranela'];
        expect(text.mock.calls.map(([value]) => value).filter(value => headerLabels.includes(value))).toEqual(headerLabels);
        expect(text.mock.calls.some(([value]) => value === 'Cédula' || value === 'Club de procedencia y fecha de cambio o préstamo')).toBe(false);
        const doc = response();
        await rosterController.exportarRosterDoc(requestFor(), doc);
        expect(doc.status).not.toHaveBeenCalled();
        const html = String(doc.send.mock.calls[0][0]);
        const headers = [...html.matchAll(/<th style="width:[^"]+">([\s\S]*?)<\/th>/g)].map(match => match[1].replace(/<br \/>/g, '\n'));
        expect(headers).toEqual(headerLabels);
        const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/)[1];
        expect(body.match(/<td /g)).toHaveLength(6);
        expect(body).toMatch(/<tr><td class="photo-cell"><\/td><td class="name">Maria QA<\/td><td class="center">1<\/td><\/tr>/);
      } finally {
        text.mockRestore();
      }
    });

    test('el PDF y DOC usan los numeros del roster y no los numeros habituales', async () => {
      roster.jugadores = alumnos.slice(0, 2).map((item) => item._id);
      roster.jugadores_datos = [
        { alumno: alumnos[0]._id, numero_franela: '2' },
        { alumno: alumnos[1]._id, numero_franela: '1' }
      ];
      const text = jest.spyOn(PDFDocument.prototype, 'text');
      try {
        const res = response();
        let terminar;
        const enviado = new Promise((resolve) => { terminar = resolve; });
        res.send.mockImplementation(terminar);
        await rosterController.exportarRosterPdf(requestFor(), res);
        expect(res.status).not.toHaveBeenCalled();
        await enviado;
        expect(text.mock.calls.some(([value]) => ['77', '88'].includes(String(value)))).toBe(false);
        const docRes = response();
        await rosterController.exportarRosterDoc(requestFor(), docRes);
        expect(docRes.status).not.toHaveBeenCalled();
        const html = String(docRes.send.mock.calls[0][0]);
        expect(html).not.toMatch(/<td class="center">(?:77|88)<\/td>/);
        expect(html.indexOf('Maria QA')).toBeLessThan(html.indexOf('Ana QA'));
      } finally {
        text.mockRestore();
      }
    });

    test('los prestamos reciben un numero libre y no pueden duplicar ni exceder la capacidad', async () => {
      roster.jugadores = [alumnos[0]._id];
      roster.jugadores_datos.push({ alumno: alumnos[0]._id, numero_franela: '1' });
      const duplicado = response();
      await rosterController.agregarPrestamoRoster(requestFor({ nombres: 'Prestada', numero_franela: '1' }), duplicado);
      expect(duplicado.status).toHaveBeenCalledWith(400);
      roster.prestamos = [];
      const agregado = response();
      await rosterController.agregarPrestamoRoster(requestFor({ nombres: 'Prestada' }), agregado);
      expect(agregado.status).toHaveBeenCalledWith(201);
      expect(roster.prestamos[0].numero_franela).toBe('2');
      const excedido = response();
      await rosterController.agregarPrestamoRoster(requestFor({ nombres: 'Otra prestada' }), excedido);
      expect(excedido.status).toHaveBeenCalledWith(400);
    });

    test('un conflicto concurrente se informa como 409, sin sobrescribir en silencio', async () => {
      roster.jugadores = [alumnos[0]._id];
      roster.save.mockRejectedValue(new mongoose.Error.VersionError(roster, 0, ['jugadores_datos']));
      const res = response();
      await rosterController.actualizarNumeracionRoster(requestFor({
        numeros: [{ tipo: 'alumno', id: String(alumnos[0]._id), numero: '1' }]
      }), res);
      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith({ error: expect.stringContaining('Recarga') });
    });
  });
});
