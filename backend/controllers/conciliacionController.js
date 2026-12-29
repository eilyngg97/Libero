const XLSX = require('xlsx');
const path = require('path');
const Mensualidad = require('../models/Mensualidad');
const PagoDetalle = require('../models/PagoDetalle');
const PagoAgrupado = require('../models/PagoAgrupado');
const UniformePedido = require('../models/UniformePedido');
const { getTenantBusinessConnection } = require('../config/tenantBusinessConnection');
const { getTenantModel } = require('../services/tenantModelService');
const { registrarOperacion } = require('../services/operacionService');
const { hasRequestPermission } = require('../middleware/auth');
const { aplicarSession, ejecutarConTransaccion } = require('../services/financeTransaction');
const { guardarMensualidadConRecibo } = require('../services/paymentReceipt');
const { MONTO_TOLERANCIA_BS, obtenerCoberturaMensualidad } = require('../services/monthlyPaymentCoverage');
const { actualizarRevisionCredito, sincronizarCreditoAlumno, liberarCreditoOrigen } = require('../services/monthlyCredit');
const { aplicarRecargoMensualidadSegunConfig } = require('./mensualidadController');
const { confirmarPagoCampania, agruparPagosCampania } = require('../services/campaniaPaymentConfirmation');
const { resolveRequestTenantId } = require('../services/tenantFallbackService');
const { identificarMovimiento, revisionRegistro, crearPrueba, verificarPrueba, errorConciliacion } = require('../services/conciliacionMovimiento');
const { pagosConfirmados, serializarConfirmacion, verificarConfirmacionManual } = require('../services/conciliacionHistorial');
const { detallesConflictosExternos, respuestaConflictoManual } = require('../services/conciliacionConflictos');
const { estadosVerificacion } = require('../services/verificacionPagoMensualidad');

function grupoModificado() {
  const error = new Error('El pago agrupado cambio. Actualiza la vista antes de continuar.');
  error.status = 409;
  return error;
}

function revisionDocumento(documento, monto) {
  return revisionRegistro({ id: documento._id, referencia: documento.referencia,
    fecha: parseFecha(documento.fecha_pago), monto: parseMonto(monto),
    telefono: documento.telefono_pago, cedula: documento.cedula_titular, actualizado: documento.updatedAt });
}

async function registrarMovimientos(Model, pruebas, session, actor, tipo) {
  const huellas = pruebas.map((item) => item.huella);
  const claves = pruebas.map((item) => item.claveReferencia).filter(Boolean);
  const referenciasBanco = pruebas.map((item) => identificarMovimiento({ ...item.movimiento, formato: undefined })).filter(Boolean);
  const identidades = [...new Set([...huellas, ...claves, ...referenciasBanco])];
  const existentes = await aplicarSession(Model.find({ $or: [
    { _id: { $in: identidades } }, { identidades: { $in: identidades } }
  ] }), session).lean();
  if (existentes.length) {
    if (existentes.length === pruebas.length && pruebas.every((prueba) => existentes.some((item) =>
      item._id === prueba.huella && item.tipo_conciliacion === tipo && item.pago_id === prueba.pagoId))) return true;
    throw errorConciliacion('Un movimiento bancario ya fue conciliado. Procesa nuevamente el archivo.');
  }
  try {
    await Model.create(pruebas.map((prueba) => ({ _id: prueba.huella, banco: prueba.banco,
      referencia: prueba.movimiento.referencia, fecha: prueba.movimiento.fecha, monto_bs: prueba.movimiento.monto_bs,
      identidades: [...new Set([prueba.huella, prueba.claveReferencia,
        identificarMovimiento({ ...prueba.movimiento, formato: undefined })].filter(Boolean))],
      tipo_conciliacion: tipo, pago_id: prueba.pagoId, confirmado_por: actor, confirmado_en: new Date() })), { session, ordered: true });
  } catch (error) {
    if (error.code === 11000) throw errorConciliacion('Un movimiento bancario ya fue conciliado. Procesa nuevamente el archivo.');
    throw error;
  }
  return false;
}

const TIPO_CONCILIACION = {
  MENSUALIDADES: 'mensualidades',
  UNIFORMES: 'uniformes',
  CAMPANIAS: 'campanias'
};

const BANCO_CONCILIACION = {
  PROVINCIAL: 'provincial'
};

async function getTenantConciliacionModels(req) {
  const tenantConfig = req.tenant || { tenantId: req.tenantId };
  const connection = await getTenantBusinessConnection(tenantConfig);

  return {
    connection,
    Mensualidad: getTenantModel(connection, 'Mensualidad'),
    PagoDetalle: getTenantModel(connection, 'PagoDetalle'),
    PagoAgrupado: getTenantModel(connection, 'PagoAgrupado'),
    Alumno: getTenantModel(connection, 'Alumno'),
    Sede: getTenantModel(connection, 'Sede'),
    TenantConfig: getTenantModel(connection, 'TenantConfig'),
    UniformePedido: getTenantModel(connection, 'UniformePedido')
  };
}

function resolveConciliacionModels(models = {}) {
  return {
    Mensualidad: models.Mensualidad || Mensualidad,
    PagoDetalle: models.PagoDetalle || PagoDetalle,
    PagoAgrupado: models.PagoAgrupado || PagoAgrupado,
    Alumno: models.Alumno,
    UniformePedido: models.UniformePedido || UniformePedido
  };
}

function resolveTipoConciliacion(rawTipo) {
  const tipo = String(rawTipo || TIPO_CONCILIACION.MENSUALIDADES).trim().toLowerCase();
  if (Object.values(TIPO_CONCILIACION).includes(tipo)) {
    return tipo;
  }
  return null;
}

async function pagosOtrosConceptos(models, tipo) {
  const pagosExternos = [];
  if (tipo !== TIPO_CONCILIACION.MENSUALIDADES) {
    const mensualidades = await models.Mensualidad.find({ estatus: 'En revision' }).select('_id').lean();
    const [pagos, grupos] = await Promise.all([
      models.PagoDetalle.find({ id_mensualidad: { $in: mensualidades.map((item) => item._id) },
        id_pago_agrupado: null }).select('referencia telefono_pago cedula_titular fecha_pago monto_pagado_bs').lean(),
      models.PagoAgrupado.find({ estado: 'En revision' })
        .select('referencia telefono_pago cedula_titular fecha_pago monto_total_bs').lean()
    ]);
    pagosExternos.push(...pagos.map((pago) => ({ ...pago, registro_tipo: TIPO_CONCILIACION.MENSUALIDADES })),
      ...grupos.map((grupo) => ({ ...grupo, registro_tipo: TIPO_CONCILIACION.MENSUALIDADES,
        agrupado_mensualidad: true, monto_pagado_bs: grupo.monto_total_bs })));
  }
  if (tipo !== TIPO_CONCILIACION.UNIFORMES) {
    const pedidos = await models.UniformePedido.find({ estado: 'pago_en_revision' })
      .select('referencia telefono_pago cedula_titular fecha_pago monto_ultimo_pago_bs').lean();
    pagosExternos.push(...pedidos.map((pedido) => ({ ...pedido, registro_tipo: TIPO_CONCILIACION.UNIFORMES,
      monto_pagado_bs: pedido.monto_ultimo_pago_bs })));
  }
  if (tipo !== TIPO_CONCILIACION.CAMPANIAS) {
    const PagoCampania = getTenantModel(models.connection, 'PagoCampania');
    const pagos = await PagoCampania.find({ estado: 'en_revision' })
      .select('referencia telefono_pago cedula_titular fecha_pago monto_pagado_bs agrupacion').lean();
    const grupos = new Set();
    for (const pago of pagos) {
      if (pago.agrupacion?.id) {
        if (grupos.has(pago.agrupacion.id)) continue;
        grupos.add(pago.agrupacion.id);
      }
      pagosExternos.push({ ...pago, registro_tipo: TIPO_CONCILIACION.CAMPANIAS,
        monto_pagado_bs: pago.agrupacion?.monto_total_bs ?? pago.monto_pagado_bs });
    }
  }
  return pagosExternos;
}

function coincidePagoConfirmado(pago, banco, referencia, provincial, fechaSistema) {
  const fechaPago = parseFecha(pago.fecha_pago);
  if (!fechaPago) return false;
  const coincideFechaBanco = banco.fecha && areDatesWithinDays(fechaPago, banco.fecha, 1);
  const coincideFechaSistema = fechaSistema && areDatesWithinDays(fechaPago, fechaSistema, 1);
  const referenciaValida = normalizarReferencia(pago.referencia).length >= 6
    && normalizarReferencia(referencia).length >= 6 && referenciasCoinciden(pago.referencia, referencia);
  return (referenciaValida && (coincideFechaBanco || coincideFechaSistema))
    || (coincideFechaBanco && provincial && identificarPagador(banco, pago).matchPor
    && areAmountsEqual(pago.monto_pagado_bs, banco.monto_bs));
}

function resolveBancoConciliacion(rawBanco) {
  const raw = String(rawBanco || '').trim();
  if (!raw) return '';

  const normalized = normalizarTexto(raw);
  const soloDigitos = raw.replace(/\D/g, '');

  if (
    soloDigitos === '0108'
    || normalized.includes('provincial')
    || normalized.includes('bbva provincial')
  ) {
    return BANCO_CONCILIACION.PROVINCIAL;
  }

  return normalized;
}

function normalizarTexto(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function normalizarReferencia(value) {
  return String(value || '').replace(/\D/g, '');
}

function ultimosDigitosReferencia(value, cantidad = 6) {
  const ref = normalizarReferencia(value);
  if (!ref) return '';
  return ref.slice(-cantidad);
}

function telefonoComparable(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.length >= 10 ? digits.slice(-10) : '';
}

function cedulaComparable(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '';

  // Algunos bancos reportan cedulas con cero a la izquierda (ej: V025894044).
  // Para comparar contra el sistema, normalizamos removiendo ceros iniciales.
  return digits.replace(/^0+/, '');
}

function extraerIdentificadoresDesdeDescripcion(descripcion) {
  const raw = String(descripcion || '');
  if (!raw.trim()) return [];

  const matches = raw.match(/\d{7,12}/g) || [];
  return [...new Set(matches.map((match) => String(match || '').replace(/\D/g, '')).filter(Boolean))];
}

function extraerTelefonoDesdeDescripcion(descripcion) {
  const raw = String(descripcion || '');
  if (!raw.trim()) return '';

  const tokens = raw.match(/\d+/g) || [];

  for (const token of tokens) {
    const matches = token.match(/(?:58)?0?4\d{9}/g) || [];
    if (matches.length) return matches[0];
  }

  return '';
}

function extraerCedulasCandidatasDesdeDescripcion(descripcion) {
  const raw = String(descripcion || '');
  if (!raw.trim()) return [];

  const tokens = raw.match(/\d+/g) || [];
  const candidatos = new Set();
  const longitudesPreferidas = [8, 7, 9, 6];

  for (const token of tokens) {
    const sinCeros = String(token || '').replace(/^0+/, '');
    if (!sinCeros) continue;

    if (sinCeros.length >= 6 && sinCeros.length <= 9) {
      candidatos.add(sinCeros);
      continue;
    }

    if (sinCeros.length > 9) {
      for (const len of longitudesPreferidas) {
        if (sinCeros.length < len) continue;

        // En bloques largos con ruido, tomamos un candidato determinista
        // (prefijo numerico plausible) para evitar falsos positivos por ventanas.
        const candidato = sinCeros.slice(0, len);
        if (/^\d+$/.test(candidato)) {
          candidatos.add(candidato);
          break;
        }
      }
    }
  }

  return [...candidatos];
}

function extraerCedulaDesdeDescripcion(descripcion) {
  const candidatos = extraerCedulasCandidatasDesdeDescripcion(descripcion);
  return candidatos[0] || '';
}

function identificarPagador(banco, sistema) {
  const telefonos = [banco.telefono_movimiento, ...((String(banco.descripcion || '').match(/\d+/g) || [])
    .flatMap((token) => token.match(/(?:58)?0?4\d{9}/g) || []))].filter(Boolean);
  const telefono = telefonos.find((item) => telefonoComparable(item)
    && telefonoComparable(item) === telefonoComparable(sistema.telefono_pago));
  if (telefono) return { matchPor: 'telefono', identificadorBanco: telefono, identificadorSistema: sistema.telefono_pago || '' };
  const cedula = extraerCedulasCandidatasDesdeDescripcion(banco.descripcion || '').find((item) => cedulaComparable(item)
    && cedulaComparable(item) === cedulaComparable(sistema.cedula_titular));
  return cedula ? { matchPor: 'cedula', identificadorBanco: cedula, identificadorSistema: sistema.cedula_titular || '' }
    : { matchPor: '', identificadorBanco: '', identificadorSistema: '' };
}

function referenciasCoinciden(valueBanco, valueSistema) {
  const refBanco = normalizarReferencia(valueBanco);
  const refSistema = normalizarReferencia(valueSistema);
  if (!refBanco || !refSistema) return false;
  if (refBanco === refSistema) return true;

  // Soporta el caso comun: banco con referencia larga y sistema con ultimos 6 digitos.
  return ultimosDigitosReferencia(refBanco) === ultimosDigitosReferencia(refSistema);
}

function parseMonto(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Number(value.toFixed(2));
  }

  if (value === null || value === undefined) return null;

  const raw = String(value).trim();
  if (!raw) return null;

  const limpio = raw.replace(/[^0-9,.-]/g, '');
  if (!limpio) return null;

  const comas = (limpio.match(/,/g) || []).length;
  const puntos = (limpio.match(/\./g) || []).length;

  // Caso ambiguo con un solo separador y 3 digitos a la derecha:
  // 10.000 o 10,000 suele representar miles, no decimales.
  if ((comas + puntos) === 1) {
    const separator = comas === 1 ? ',' : '.';
    const [left = '', right = ''] = limpio.split(separator);
    if (/^\d+$/.test(left) && /^\d+$/.test(right) && right.length === 3) {
      const miles = Number(`${left}${right}`);
      if (!Number.isNaN(miles)) return Number(miles.toFixed(2));
    }
  }

  const ultimaComa = limpio.lastIndexOf(',');
  const ultimoPunto = limpio.lastIndexOf('.');
  const separadorDecimal = ultimaComa > ultimoPunto ? ',' : '.';

  let normalizado = limpio;
  if (separadorDecimal === ',') {
    normalizado = normalizado.replace(/\./g, '');
    normalizado = normalizado.replace(',', '.');
  } else {
    normalizado = normalizado.replace(/,/g, '');
  }

  const numero = Number(normalizado);
  if (Number.isNaN(numero)) return null;
  return Number(numero.toFixed(2));
}

function pad(num) {
  return String(num).padStart(2, '0');
}

function toIsoDate(dateObj) {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return null;
  return `${dateObj.getUTCFullYear()}-${pad(dateObj.getUTCMonth() + 1)}-${pad(dateObj.getUTCDate())}`;
}

function parseFecha(value) {
  if (!value) return null;

  if (value instanceof Date) return toIsoDate(value);

  if (typeof value === 'number' && Number.isFinite(value)) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed) return null;
    return `${parsed.y}-${pad(parsed.m)}-${pad(parsed.d)}`;
  }

  const raw = String(value).trim();
  if (!raw) return null;

  const dmY = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dmY) {
    const d = Number(dmY[1]);
    const m = Number(dmY[2]);
    const y = Number(dmY[3].length === 2 ? `20${dmY[3]}` : dmY[3]);
    return `${y}-${pad(m)}-${pad(d)}`;
  }

  const ymd = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (ymd) {
    const y = Number(ymd[1]);
    const m = Number(ymd[2]);
    const d = Number(ymd[3]);
    return `${y}-${pad(m)}-${pad(d)}`;
  }

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return toIsoDate(parsed);
}

function areAmountsEqual(a, b) {
  if (a === null || b === null || a === undefined || b === undefined) return false;
  return Math.abs(Number(a) - Number(b)) <= MONTO_TOLERANCIA_BS;
}

function areDatesWithinDays(dateA, dateB, maxDays = 1) {
  if (!dateA || !dateB) return true;
  const a = new Date(`${dateA}T00:00:00Z`);
  const b = new Date(`${dateB}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return true;
  const diffDays = Math.abs(a.getTime() - b.getTime()) / (1000 * 60 * 60 * 24);
  return diffDays <= maxDays;
}

function levenshteinDistance(a, b) {
  const left = String(a || '');
  const right = String(b || '');
  if (!left && !right) return 0;
  if (!left) return right.length;
  if (!right) return left.length;

  const dp = Array.from({ length: left.length + 1 }, () => new Array(right.length + 1).fill(0));
  for (let i = 0; i <= left.length; i++) dp[i][0] = i;
  for (let j = 0; j <= right.length; j++) dp[0][j] = j;

  for (let i = 1; i <= left.length; i++) {
    for (let j = 1; j <= right.length; j++) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }

  return dp[left.length][right.length];
}

function findColumnKey(headersMap, candidates) {
  for (const candidate of candidates) {
    if (headersMap[candidate] !== undefined) return headersMap[candidate];
  }
  return null;
}

function parseExcelRows(fileBuffer) {
  const workbook = XLSX.read(fileBuffer, { type: 'buffer', cellDates: true });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) throw new Error('El archivo Excel no tiene hojas');

  const worksheet = workbook.Sheets[firstSheetName];
  // Leemos como AOA con raw:true para priorizar el valor real de la celda.
  // Esto evita que el parseo de monto dependa del formato visual (ej: separadores locales).
  const rows = XLSX.utils.sheet_to_json(worksheet, {
    header: 1,
    defval: '',
    raw: true,
    blankrows: false
  });
  if (!rows.length) throw new Error('El archivo Excel esta vacio');

  let headerRowIndex = -1;
  let fechaIdx = null;
  let referenciaIdx = null;
  let montoIdx = null;
  let descripcionIdx = null;

  // Algunos bancos agregan filas de resumen antes de los encabezados.
  for (let i = 0; i < rows.length; i += 1) {
    const headerRow = Array.isArray(rows[i]) ? rows[i] : [];
    const headersMap = {};

    headerRow.forEach((header, index) => {
      const key = normalizarTexto(header);
      if (key) {
        headersMap[key] = index;
      }
    });

    const currentReferenciaIdx = findColumnKey(headersMap, ['referencia', 'ref', 'nro referencia', 'numero referencia']);
    const currentMontoIdx = findColumnKey(headersMap, ['monto', 'amount', 'monto bs', 'monto_bs', 'importe', 'credito', 'crédito']);
    const currentDescripcionIdx = findColumnKey(headersMap, ['descripcion', 'description', 'detalle', 'concepto']);

    if (currentMontoIdx === null || (currentReferenciaIdx === null && currentDescripcionIdx === null)) continue;

    headerRowIndex = i;
    referenciaIdx = currentReferenciaIdx;
    montoIdx = currentMontoIdx;
    fechaIdx = findColumnKey(headersMap, ['fecha', 'date']);
    descripcionIdx = currentDescripcionIdx;
    break;
  }

  const esFormatoProvincial = referenciaIdx === null && descripcionIdx !== null && montoIdx !== null;

  if (montoIdx === null || (referenciaIdx === null && !esFormatoProvincial)) {
    throw new Error('No se encontraron columnas requeridas: Referencia y/o Monto');
  }

  const dataRows = rows.slice(headerRowIndex + 1);
  const parsedRows = dataRows
    .map((row, idx) => {
      const descripcion = descripcionIdx !== null ? String(row[descripcionIdx] || '').trim() : '';
      const referencia = referenciaIdx !== null ? normalizarReferencia(row[referenciaIdx]) : null;
      const montoBs = parseMonto(row[montoIdx]);
      const fecha = fechaIdx !== null ? parseFecha(row[fechaIdx]) : null;
      const telefonoDescripcion = extraerTelefonoDesdeDescripcion(descripcion);

      if (!referencia && !telefonoDescripcion && (montoBs === null || montoBs === undefined)) return null;

      return {
        excelRow: headerRowIndex + idx + 2,
        referencia,
        monto_bs: montoBs,
        fecha,
        descripcion,
        telefono_movimiento: telefonoDescripcion,
        cedula_movimiento: extraerCedulaDesdeDescripcion(descripcion),
        es_formato_provincial: esFormatoProvincial
      };
    })
    .filter(Boolean);

  if (!parsedRows.length) {
    throw new Error('No se encontraron filas validas en el Excel');
  }

  return parsedRows;
}

function parseTxtRows(fileBuffer) {
  const text = Buffer.from(fileBuffer || Buffer.alloc(0)).toString('utf8');
  const rawLines = text
    .split(/\r?\n/)
    .map((line) => String(line || '').replace(/\r/g, ''));

  const nonEmptyRawLines = rawLines.filter((line) => line.trim());

  if (!nonEmptyRawLines.length) {
    throw new Error('El archivo TXT esta vacio');
  }

  const firstLine = nonEmptyRawLines[0];
  const detectedSeparator = firstLine.includes('\t')
    ? '\t'
    : (firstLine.includes(';') ? ';' : null);

  // 1) TXT delimitado (tab o punto y coma)
  if (detectedSeparator) {
    const lines = nonEmptyRawLines.map((line) => line.trim());
    const rows = lines.map((line) => line.split(detectedSeparator).map((cell) => String(cell || '').trim()));
    const headerRow = Array.isArray(rows[0]) ? rows[0] : [];
    const headersMap = {};

    headerRow.forEach((header, index) => {
      const key = normalizarTexto(header);
      if (key) headersMap[key] = index;
    });

    const fechaIdx = findColumnKey(headersMap, ['fecha', 'date']);
    const referenciaIdx = findColumnKey(headersMap, ['referencia', 'ref', 'nro referencia', 'numero referencia']);
    const montoIdx = findColumnKey(headersMap, ['monto', 'amount', 'monto bs', 'monto_bs', 'importe', 'credito', 'crédito']);
    const descripcionIdx = findColumnKey(headersMap, ['descripcion', 'description', 'detalle', 'concepto']);

    const esFormatoProvincial = referenciaIdx === null && descripcionIdx !== null && montoIdx !== null;

    if (montoIdx === null || (referenciaIdx === null && !esFormatoProvincial)) {
      throw new Error('No se encontraron columnas requeridas en TXT: Referencia y/o Monto');
    }

    const dataRows = rows.slice(1);
    const parsedRows = dataRows
      .map((row, idx) => {
        const descripcion = descripcionIdx !== null ? String(row[descripcionIdx] || '').trim() : '';
        const referencia = referenciaIdx !== null ? normalizarReferencia(row[referenciaIdx]) : '';
        const montoBs = parseMonto(row[montoIdx]);
        const fecha = fechaIdx !== null ? parseFecha(row[fechaIdx]) : null;
        const telefonoDescripcion = extraerTelefonoDesdeDescripcion(descripcion);

        if (!referencia && !telefonoDescripcion && (montoBs === null || montoBs === undefined)) return null;

        return {
          excelRow: idx + 2,
          referencia,
          monto_bs: montoBs,
          fecha,
          descripcion,
          telefono_movimiento: telefonoDescripcion,
          cedula_movimiento: extraerCedulaDesdeDescripcion(descripcion),
          es_formato_provincial: esFormatoProvincial
        };
      })
      .filter(Boolean);

    if (!parsedRows.length) {
      throw new Error('No se encontraron filas validas en el TXT');
    }

    return parsedRows;
  }

  // 2) TXT de ancho fijo (ej. bancos que alinean columnas por espacios)
  const headerIndex = nonEmptyRawLines.findIndex((line) => {
    const normalized = normalizarTexto(line);
    return normalized.includes('referencia') && (normalized.includes('monto') || normalized.includes('credito') || normalized.includes('crédito'));
  });

  if (headerIndex < 0) {
    throw new Error('No se encontro encabezado en TXT (se esperaba Referencia y Monto/Credito)');
  }

  const parsedRows = [];
  const transactionLineRegex = /^\s*\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/;
  const fullTxRegex = /^\s*(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\s+(\d{4,})\s+(.+?)\s+([+-]?\d[\d.,]*)\s+([+-]?\d[\d.,]*)\s*$/;
  const txWithoutSaldoRegex = /^\s*(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\s+(\d{4,})\s+(.+?)\s+([+-]?\d[\d.,]*)\s*$/;

  nonEmptyRawLines.slice(headerIndex + 1).forEach((line, idx) => {
    if (!transactionLineRegex.test(line)) return;

    // Parseo robusto para estados de cuenta con columnas separadas por espacios variables.
    const match = line.match(fullTxRegex) || line.match(txWithoutSaldoRegex);
    if (!match) return;

    const [, fechaRaw, referenciaRaw, descripcionRaw, montoRaw] = match;

    const referencia = normalizarReferencia(referenciaRaw);
    const montoBs = parseMonto(montoRaw);
    const fecha = parseFecha(fechaRaw);

    if (!referencia && (montoBs === null || montoBs === undefined)) return;

    parsedRows.push({
      excelRow: headerIndex + idx + 2,
      referencia,
      monto_bs: montoBs,
      fecha,
      descripcion: descripcionRaw,
      telefono_movimiento: extraerTelefonoDesdeDescripcion(descripcionRaw),
      cedula_movimiento: extraerCedulaDesdeDescripcion(descripcionRaw),
      es_formato_provincial: /\bdr\s+ob\b/i.test(String(descripcionRaw || ''))
    });
  });

  if (!parsedRows.length) {
    throw new Error('No se encontraron filas validas en el TXT');
  }

  return parsedRows;
}

function buildMatchRecord({ banco, sistema, tipo, motivo = [], matchPor = '', identificadorBanco = '', identificadorSistema = '' }) {
  return {
    tipo,
    motivo,
    match_por: matchPor,
    identificador_banco: identificadorBanco,
    identificador_sistema: identificadorSistema,
    excel: {
      fila: banco.excelRow,
      referencia: banco.referencia || '-',
      monto_bs: banco.monto_bs,
      fecha: banco.fecha,
      descripcion: banco.descripcion || '',
      telefono: banco.telefono_movimiento || '',
      cedula: banco.cedula_movimiento || ''
    },
    sistema: {
      pago_id: String(sistema._id),
      registro_id: String(sistema._id),
      registro_tipo: sistema.registro_tipo || TIPO_CONCILIACION.MENSUALIDADES,
      ...(sistema.revision_pago ? { revision_pago: sistema.revision_pago, campania_id: sistema.id_campania, moneda: sistema.moneda } : {}),
      mensualidad_id: sistema.id_mensualidad ? String(sistema.id_mensualidad) : null,
      pago_agrupado_id: sistema.id_pago_agrupado ? String(sistema.id_pago_agrupado) : null,
      pedido_id: sistema.id_pedido ? String(sistema.id_pedido) : null,
      referencia: sistema.referencia || '-',
      telefono_pago: sistema.telefono_pago || '',
      cedula_pago: sistema.cedula_titular || '',
      monto_bs: sistema.monto_pagado_bs,
      monto_esperado_bs: sistema.monto_esperado_bs,
      monto_esperado_usd: sistema.monto_esperado_usd,
      fecha: sistema.fecha_pago,
      alumno: sistema.alumno,
      contexto: sistema.contexto || ''
    }
  };
}

function montoEsperadoMensualidad(pago, mensualidad) {
  const vigente = mensualidad?.monto_esperado;
  const guardado = pago.monto_esperado_usd;
  const montoVigente = vigente == null ? NaN : Number(vigente);
  const montoGuardado = guardado == null ? NaN : Number(guardado);
  if (!Number.isFinite(montoVigente) || montoVigente < 0) {
    return { bs: parseMonto(pago.monto_esperado_bs), usd: Number.isFinite(montoGuardado) ? montoGuardado : null };
  }
  if (Number.isFinite(montoGuardado) && Math.abs(montoVigente - montoGuardado) <= 0.01) {
    return { bs: parseMonto(pago.monto_esperado_bs), usd: montoVigente };
  }

  const pagadoBs = Number(pago.monto_original_bs ?? pago.monto_pagado_bs);
  const pagadoUsd = Number(pago.monto_original_usd ?? pago.monto_pagado);
  const bs = Number.isFinite(pagadoBs) && pagadoBs > 0 && Number.isFinite(pagadoUsd) && pagadoUsd > 0
    ? Number((montoVigente * pagadoBs / pagadoUsd).toFixed(2))
    : null;
  return { bs, usd: montoVigente };
}

function rankByDateSimilarity(candidates, targetDate) {
  return candidates.sort((a, b) => {
    const aSame = targetDate && a.fecha && a.fecha === targetDate ? 1 : 0;
    const bSame = targetDate && b.fecha && b.fecha === targetDate ? 1 : 0;
    return bSame - aSame;
  });
}

async function generarReporteConciliacionCore({ models = {} } = {}) {
  const {
    Mensualidad: MensualidadModel,
    PagoDetalle: PagoDetalleModel
  } = resolveConciliacionModels(models);

  const mensualidadesEnRevision = await MensualidadModel.countDocuments({ estatus: 'En revision' });

  const mensualidadesConPago = await MensualidadModel.find({ estatus: 'En revision' })
    .select('_id')
    .lean();

  const mensualidadIds = mensualidadesConPago.map((item) => item._id);
  const pagosAsociadosEnRevision = mensualidadIds.length > 0
    ? await PagoDetalleModel.countDocuments({ id_mensualidad: { $in: mensualidadIds } })
    : 0;

  return {
    mensualidadesEnRevision,
    pagosAsociadosEnRevision
  };
}

exports.previsualizarConciliacion = async (req, res) => {
  try {
    const tenantModels = await getTenantConciliacionModels(req);
    const {
      Mensualidad: TenantMensualidad,
      PagoDetalle: TenantPagoDetalle,
      PagoAgrupado: TenantPagoAgrupado,
      UniformePedido: TenantUniformePedido
    } = resolveConciliacionModels(tenantModels);

    const tipoConciliacion = resolveTipoConciliacion(req.query?.tipo_conciliacion);
    const bancoConciliacion = resolveBancoConciliacion(req.query?.banco);
    const priorizarDescripcionProvincial = bancoConciliacion === BANCO_CONCILIACION.PROVINCIAL;
    if (!tipoConciliacion) {
      return res.status(400).json({
        error: 'tipo_conciliacion invalido. Usa mensualidades, uniformes o campanias'
      });
    }
    if (
      tipoConciliacion === TIPO_CONCILIACION.UNIFORMES
      && !hasRequestPermission(req, 'solicitudes_uniformes.view')
    ) {
      return res.status(403).json({ error: 'No tienes permiso para conciliar pagos de uniformes.' });
    }

    if (!req.file?.buffer) {
      return res.status(400).json({ error: 'Debes subir un archivo de conciliacion' });
    }

    if (tipoConciliacion === TIPO_CONCILIACION.CAMPANIAS && (['usuario', 'entrenador'].includes(req.user?.rol)
      || !hasRequestPermission(req, 'cobros_adicionales.view'))) {
      return res.status(403).json({ error: 'No tienes permiso para consultar la conciliacion de cobros adicionales.' });
    }
    if (!bancoConciliacion || !req.user?.id) {
      return res.status(400).json({ error: 'Selecciona el banco receptor e inicia sesion para conciliar.' });
    }
    const extension = path.extname(String(req.file.originalname || '')).toLowerCase();

    const bancoRows = extension === '.txt'
      ? parseTxtRows(req.file.buffer)
      : parseExcelRows(req.file.buffer);

    let sistemaRows = [];

    if (tipoConciliacion === TIPO_CONCILIACION.MENSUALIDADES) {
      const mensualidadesRevision = await TenantMensualidad.find({ estatus: 'En revision' })
        .populate('id_alumno', 'nombres apellidos')
        .select('_id monto_esperado estatus id_alumno');

      const mensualidadMap = new Map(
        mensualidadesRevision.map((m) => [String(m._id), m])
      );

      const pagosSistema = await TenantPagoDetalle.find({
        id_mensualidad: { $in: mensualidadesRevision.map((m) => m._id) },
        $or: [
          { id_pago_agrupado: null },
          { id_pago_agrupado: { $exists: false } }
        ]
      }).select('_id id_mensualidad referencia telefono_pago cedula_titular monto_pagado monto_pagado_bs monto_original_usd monto_original_bs monto_esperado_bs monto_esperado_usd fecha_pago updatedAt verificacion_manual verificacion_historica verificacion_pendiente');

      const estados = await estadosVerificacion(pagosSistema, tenantModels, { mensualidades: mensualidadMap });
      sistemaRows = pagosSistema.filter((pago) => estados.get(String(pago._id)) === 'pendiente').map((pago) => {
        const mensualidad = mensualidadMap.get(String(pago.id_mensualidad));
        const alumnoNombre = mensualidad?.id_alumno
          ? `${mensualidad.id_alumno.nombres || ''} ${mensualidad.id_alumno.apellidos || ''}`.trim()
          : '-';
        const esperado = montoEsperadoMensualidad(pago, mensualidad);

        return {
          _id: pago._id,
          registro_tipo: TIPO_CONCILIACION.MENSUALIDADES,
          id_mensualidad: pago.id_mensualidad,
          referencia: normalizarReferencia(pago.referencia),
          telefono_pago: String(pago.telefono_pago || '').trim(),
          telefono_pago_cmp: telefonoComparable(pago.telefono_pago),
          cedula_titular: String(pago.cedula_titular || '').trim(),
          cedula_titular_cmp: cedulaComparable(pago.cedula_titular),
          monto_pagado_bs: parseMonto(pago.monto_pagado_bs),
          monto_esperado_bs: esperado.bs,
          monto_esperado_usd: esperado.usd,
          fecha_pago: parseFecha(pago.fecha_pago),
          actualizado: pago.updatedAt,
          alumno: alumnoNombre,
          contexto: ''
        };
      });

      const pagosAgrupados = await TenantPagoAgrupado.find({ estado: 'En revision' })
        .select('_id codigo referencia telefono_pago cedula_titular monto_total monto_total_bs fecha_pago cantidad_atletas updatedAt');

      const detallesAgrupados = pagosAgrupados.length > 0
        ? await TenantPagoDetalle.find({ id_pago_agrupado: { $in: pagosAgrupados.map(pago => pago._id) } })
          .select('_id id_pago_agrupado id_mensualidad monto_esperado_usd monto_esperado_bs')
          .populate({ path: 'id_mensualidad', select: 'id_alumno monto_esperado',
            populate: { path: 'id_alumno', select: 'nombres apellidos' } })
        : [];
      const atletasPorGrupo = new Map();
      const esperadosPorGrupo = new Map();
      for (const detalle of detallesAgrupados) {
        const grupoId = String(detalle.id_pago_agrupado);
        if (!esperadosPorGrupo.has(grupoId)) esperadosPorGrupo.set(grupoId, new Map());
        esperadosPorGrupo.get(grupoId).set(String(detalle._id), detalle);
        const alumno = detalle.id_mensualidad?.id_alumno;
        const nombre = `${alumno?.nombres || ''} ${alumno?.apellidos || ''}`.trim();
        if (!alumno?._id || !nombre) continue;
        if (!atletasPorGrupo.has(grupoId)) atletasPorGrupo.set(grupoId, new Map());
        atletasPorGrupo.get(grupoId).set(String(alumno._id), nombre);
      }
      const sumarEsperadoGrupo = (pago, campo) => {
        const detalles = [...(esperadosPorGrupo.get(String(pago._id))?.values() || [])];
        if (!detalles.length || detalles.length < Number(pago.cantidad_atletas)) return null;
        const montos = detalles.map(detalle => campo === 'monto_esperado_usd'
          ? (detalle[campo] ?? detalle.id_mensualidad?.monto_esperado)
          : detalle[campo]);
        if (montos.some(monto => monto === null || monto === undefined
          || !Number.isFinite(Number(monto)) || Number(monto) < 0)) return null;
        return Math.round(montos.reduce((total, monto) => total + Number(monto), 0) * 100) / 100;
      };

      sistemaRows.push(...pagosAgrupados.map((pago) => ({
        _id: pago._id,
        registro_tipo: TIPO_CONCILIACION.MENSUALIDADES,
        id_pago_agrupado: pago._id,
        referencia: normalizarReferencia(pago.referencia),
        telefono_pago: String(pago.telefono_pago || '').trim(),
        telefono_pago_cmp: telefonoComparable(pago.telefono_pago),
        cedula_titular: String(pago.cedula_titular || '').trim(),
        cedula_titular_cmp: cedulaComparable(pago.cedula_titular),
        monto_pagado_bs: parseMonto(pago.monto_total_bs),
        monto_esperado_bs: sumarEsperadoGrupo(pago, 'monto_esperado_bs'),
        monto_esperado_usd: sumarEsperadoGrupo(pago, 'monto_esperado_usd'),
        fecha_pago: parseFecha(pago.fecha_pago),
        actualizado: pago.updatedAt,
        alumno: [...(atletasPorGrupo.get(String(pago._id))?.values() || [])].join(' / ')
          || `${Number(pago.cantidad_atletas) || 2} atletas`,
        contexto: `Pago agrupado ${pago.codigo || ''}`.trim()
      })));
    } else if (tipoConciliacion === TIPO_CONCILIACION.CAMPANIAS) {
      getTenantModel(tenantModels.connection, 'CampaniaCobro');
      getTenantModel(tenantModels.connection, 'CargoCampania');
      const PagoCampania = getTenantModel(tenantModels.connection, 'PagoCampania');
      const pagos = await PagoCampania.find({ estado: 'en_revision', monto_pagado_bs: { $gt: 0 } })
        .select('_id campania cargo moneda monto_pagado monto_pagado_bs fecha_pago metodo_pago referencia telefono_pago cedula_titular agrupacion es_principal_grupo estado comprobante_url')
        .populate('campania', 'nombre estado publicacion')
        .populate('cargo', 'nombres apellidos tipo_cobro nombre_representante atletas_cubiertos').lean();
      sistemaRows = agruparPagosCampania(pagos.filter((pago) => pago.campania?.publicacion && pago.campania.estado === 'abierta' && pago.cargo))
        .map(({ pago, pagos: asignaciones, revision }) => ({
          _id: pago._id, registro_tipo: TIPO_CONCILIACION.CAMPANIAS, id_campania: String(pago.campania._id),
          revision_pago: revision, moneda: pago.moneda, referencia: normalizarReferencia(pago.referencia),
          telefono_pago: String(pago.telefono_pago || '').trim(), telefono_pago_cmp: telefonoComparable(pago.telefono_pago),
          cedula_titular: String(pago.cedula_titular || '').trim(), cedula_titular_cmp: cedulaComparable(pago.cedula_titular),
          monto_pagado_bs: parseMonto(pago.agrupacion?.monto_total_bs ?? pago.monto_pagado_bs),
          monto_esperado_bs: parseMonto(pago.agrupacion?.monto_total_bs ?? pago.monto_pagado_bs),
          monto_esperado_usd: pago.agrupacion?.monto_total ?? pago.monto_pagado, fecha_pago: parseFecha(pago.fecha_pago),
          alumno: [...new Set(asignaciones.map((item) => item.cargo.tipo_cobro === 'representante'
            ? `${item.cargo.nombre_representante} (cubre: ${item.cargo.atletas_cubiertos.map((atleta) => `${atleta.nombres} ${atleta.apellidos}`.trim()).join(', ')})`
            : `${item.cargo.nombres || ''} ${item.cargo.apellidos || ''}`.trim()))].join(' / ') || '-',
          contexto: pago.agrupacion ? `Pago agrupado: ${[...new Set(asignaciones.map((item) => item.campania.nombre))].join(' / ')}` : `Campaña: ${pago.campania.nombre}`
        }));
    } else {
      const pedidosEnRevision = await TenantUniformePedido.find({ estado: 'pago_en_revision' })
        .populate('alumno', 'nombres apellidos')
        .select('_id alumno prenda referencia telefono_pago cedula_titular monto_ultimo_pago monto_ultimo_pago_bs fecha_pago updatedAt');

      sistemaRows = pedidosEnRevision.map((pedido) => {
        const alumnoNombre = pedido?.alumno
          ? `${pedido.alumno.nombres || ''} ${pedido.alumno.apellidos || ''}`.trim()
          : '-';

        return {
          _id: pedido._id,
          registro_tipo: TIPO_CONCILIACION.UNIFORMES,
          id_pedido: pedido._id,
          referencia: normalizarReferencia(pedido.referencia),
          telefono_pago: String(pedido.telefono_pago || '').trim(),
          telefono_pago_cmp: telefonoComparable(pedido.telefono_pago),
          cedula_titular: String(pedido.cedula_titular || '').trim(),
          cedula_titular_cmp: cedulaComparable(pedido.cedula_titular),
          monto_pagado_bs: parseMonto(pedido.monto_ultimo_pago_bs),
          monto_esperado_bs: parseMonto(pedido.monto_ultimo_pago_bs),
          monto_esperado_usd: pedido.monto_ultimo_pago === null || pedido.monto_ultimo_pago === undefined
            ? null
            : Number(pedido.monto_ultimo_pago),
          fecha_pago: parseFecha(pedido.fecha_pago),
          actualizado: pedido.updatedAt,
          alumno: alumnoNombre,
          contexto: pedido.prenda ? `Prenda: ${pedido.prenda}` : ''
        };
      });
    }

    sistemaRows = sistemaRows.map((row) => ({ ...row, revision_pago: row.revision_pago || revisionRegistro({
      id: row._id, referencia: row.referencia, fecha: row.fecha_pago, monto: row.monto_pagado_bs,
      telefono: row.telefono_pago, cedula: row.cedula_titular, actualizado: row.actualizado
    }) }));
    const bancoDisponibles = new Set(bancoRows.map((_, idx) => idx));
    const sistemaDisponibles = new Set(sistemaRows.map((_, idx) => idx));
    const matchTotal = [];
    const matchParcial = [];

    // Nivel 1: match total por referencia + monto dentro de tolerancia.
    // Para banco Provincial se omite este nivel y se prioriza descripcion.
    if (!priorizarDescripcionProvincial) {
      for (const sistemaIdx of [...sistemaDisponibles]) {
        const sistema = sistemaRows[sistemaIdx];
        const candidatos = [...bancoDisponibles]
          .map((idx) => ({ idx, row: bancoRows[idx] }))
          .filter(({ row }) => (
            areAmountsEqual(row.monto_bs, sistema.monto_pagado_bs)
            && row.referencia
            && sistema.referencia
            && referenciasCoinciden(row.referencia, sistema.referencia)
          ))
          .map(({ idx, row }) => row);

        if (!candidatos.length) continue;

        const mejor = rankByDateSimilarity(candidatos, sistema.fecha_pago)[0];
        const bancoIdx = bancoRows.findIndex((row) => row.excelRow === mejor.excelRow);

        bancoDisponibles.delete(bancoIdx);
        sistemaDisponibles.delete(sistemaIdx);
        matchTotal.push(buildMatchRecord({
          banco: mejor,
          sistema,
          tipo: 'match_total',
          motivo: [`referencia (completa o ultimos 6) y monto dentro de tolerancia de Bs ${MONTO_TOLERANCIA_BS}`],
          matchPor: 'referencia',
          identificadorBanco: mejor.referencia || '',
          identificadorSistema: sistema.referencia || ''
        }));
      }
    }

    // Nivel 1.5 (formato Provincial o banco Provincial): match total por telefono o cedula en descripcion + monto.
    for (const sistemaIdx of [...sistemaDisponibles]) {
      const sistema = sistemaRows[sistemaIdx];
      if (!sistema.telefono_pago_cmp && !sistema.cedula_titular_cmp) continue;

      const candidatos = [...bancoDisponibles]
        .map((idx) => ({ idx, row: bancoRows[idx] }))
        .map(({ idx, row }) => ({ idx, row, fecha: row.fecha, ...identificarPagador(row, sistema) }))
        .filter(({ row, matchPor }) => (
          (row.es_formato_provincial === true || priorizarDescripcionProvincial)
          && areAmountsEqual(row.monto_bs, sistema.monto_pagado_bs)
          && Boolean(matchPor)
          && areDatesWithinDays(row.fecha, sistema.fecha_pago, 1)
        ));

      if (!candidatos.length) continue;

      const mejor = rankByDateSimilarity(candidatos, sistema.fecha_pago)[0];
      const bancoIdx = bancoRows.findIndex((row) => row.excelRow === mejor.row.excelRow);

      bancoDisponibles.delete(bancoIdx);
      sistemaDisponibles.delete(sistemaIdx);
      matchTotal.push(buildMatchRecord({
        banco: mejor.row,
        sistema,
        tipo: 'match_total',
        motivo: [`telefono o cedula en descripcion (${priorizarDescripcionProvincial ? 'banco Provincial' : 'formato Provincial'}), monto dentro de tolerancia de Bs ${MONTO_TOLERANCIA_BS} y fecha dentro de ±1 dia`],
        matchPor: mejor.matchPor,
        identificadorBanco: mejor.identificadorBanco,
        identificadorSistema: mejor.identificadorSistema
      }));
    }

    // Nivel 2: match parcial por monto dentro de tolerancia + (referencia casi igual o misma fecha).
    for (const sistemaIdx of [...sistemaDisponibles]) {
      const sistema = sistemaRows[sistemaIdx];
      let mejor = null;

      for (const bancoIdx of [...bancoDisponibles]) {
        const banco = bancoRows[bancoIdx];
        const montoDentroDeTolerancia = areAmountsEqual(banco.monto_bs, sistema.monto_pagado_bs);
        const coincideReferenciaExacta = Boolean(
          !priorizarDescripcionProvincial
          && banco.referencia
          && sistema.referencia
          && referenciasCoinciden(banco.referencia, sistema.referencia)
        );

        // Si no hay monto cercano ni referencia igual, no califica para parcial.
        if (!montoDentroDeTolerancia && !coincideReferenciaExacta) continue;

        const telefonosCandidatos = [banco.telefono_movimiento, ...((String(banco.descripcion || '').match(/\d+/g) || [])
          .flatMap((token) => token.match(/(?:58)?0?4\d{9}/g) || []))]
          .filter(Boolean);
        const cedulasCandidatas = extraerCedulasCandidatasDesdeDescripcion(banco.descripcion || '');
        const coincideTelefono = telefonosCandidatos.some((telefono) => (
          telefonoComparable(telefono)
          && sistema.telefono_pago_cmp
          && telefonoComparable(telefono) === sistema.telefono_pago_cmp
        ));
        const coincideCedula = cedulasCandidatas.some((cedula) => (
          cedulaComparable(cedula)
          && sistema.cedula_titular_cmp
          && cedulaComparable(cedula) === sistema.cedula_titular_cmp
        ));
        const coincideIdentificador = Boolean(
          coincideTelefono || coincideCedula
        );
        const bancoTraeIdentificador = Boolean(telefonosCandidatos.length || cedulasCandidatas.length);
        const sistemaTieneDatoComparable = Boolean(
          (telefonosCandidatos.length && sistema.telefono_pago_cmp)
          || (cedulasCandidatas.length && sistema.cedula_titular_cmp)
        );

        // Evita falsos parciales por fecha+monto cuando el banco trae identificador
        // (telefono/cedula) y este contradice al pago del sistema.
        if (!coincideReferenciaExacta && bancoTraeIdentificador && sistemaTieneDatoComparable && !coincideIdentificador) continue;

        const motivos = [];
        let score = 0;
        if (coincideReferenciaExacta && !montoDentroDeTolerancia) {
          motivos.push('misma referencia con diferencia de monto');
          score += 3;
        }

        if (!priorizarDescripcionProvincial && banco.referencia && sistema.referencia) {
          const refBancoComparable = ultimosDigitosReferencia(banco.referencia);
          const refSistemaComparable = ultimosDigitosReferencia(sistema.referencia);
          const dist = levenshteinDistance(refBancoComparable, refSistemaComparable);
          if (dist === 1) {
            motivos.push('referencia con diferencia minima');
            score += 2;
          }
        }

        if (banco.fecha && sistema.fecha_pago && banco.fecha === sistema.fecha_pago) {
          motivos.push('misma fecha');
          score += 1;
        }

        if (!motivos.length) continue;

        if (!mejor || score > mejor.score) {
          mejor = { bancoIdx, banco, score, motivos };
        }
      }

      if (!mejor) continue;

      bancoDisponibles.delete(mejor.bancoIdx);
      sistemaDisponibles.delete(sistemaIdx);
      matchParcial.push(buildMatchRecord({
        banco: mejor.banco,
        sistema,
        tipo: 'match_parcial',
        motivo: mejor.motivos,
        matchPor: mejor.motivos.includes('misma referencia con diferencia de monto')
          ? 'referencia'
          : (mejor.motivos.includes('referencia con diferencia minima') ? 'referencia_aproximada' : 'fecha')
      }));
    }

    const sinCoincidenciaExcel = [...bancoDisponibles].map((idx) => {
      const row = bancoRows[idx];
      return {
        excel: {
          fila: row.excelRow,
          referencia: row.referencia || '-',
          monto_bs: row.monto_bs,
          fecha: row.fecha,
          descripcion: row.descripcion || '',
          telefono: row.telefono_movimiento || '',
          cedula: row.cedula_movimiento || ''
        }
      };
    });

    const sinCoincidenciaSistema = [...sistemaDisponibles].map((idx) => {
      const row = sistemaRows[idx];
      return {
        sistema: {
          pago_id: String(row._id),
          registro_id: String(row._id),
          registro_tipo: row.registro_tipo || TIPO_CONCILIACION.MENSUALIDADES,
          ...(row.revision_pago ? { revision_pago: row.revision_pago, campania_id: row.id_campania, moneda: row.moneda } : {}),
          mensualidad_id: row.id_mensualidad ? String(row.id_mensualidad) : null,
          pago_agrupado_id: row.id_pago_agrupado ? String(row.id_pago_agrupado) : null,
          pedido_id: row.id_pedido ? String(row.id_pedido) : null,
          referencia: row.referencia || '-',
          telefono_pago: row.telefono_pago || '',
          cedula_pago: row.cedula_titular || '',
          monto_bs: row.monto_pagado_bs,
          monto_esperado_bs: row.monto_esperado_bs,
          monto_esperado_usd: row.monto_esperado_usd,
          fecha: row.fecha_pago,
          alumno: row.alumno,
          contexto: row.contexto || ''
        }
      };
    });

    const MovimientoConciliado = getTenantModel(tenantModels.connection, 'MovimientoConciliado');
    const movimientoDeFila = (row) => priorizarDescripcionProvincial
      ? { formato: 'provincial', referencia: row.referencia, descripcion: row.descripcion, fecha: row.fecha, monto_bs: row.monto_bs }
      : { referencia: row.referencia, fecha: row.fecha, monto_bs: row.monto_bs };
    const claveDeReferencia = (fila) => identificarMovimiento({ referencia: fila.sistema.referencia,
      fecha: fila.excel.fecha, monto_bs: fila.excel.monto_bs });
    const huellasArchivo = bancoRows.map((row) => identificarMovimiento(movimientoDeFila(row)));
    const referenciasBanco = bancoRows.map((row) => identificarMovimiento({ ...movimientoDeFila(row), formato: undefined }));
    const huellas = [...new Set(huellasArchivo.filter(Boolean))];
    const claves = [...new Set([...matchTotal, ...matchParcial].map(claveDeReferencia).filter(Boolean))];
    const identidades = [...new Set([...huellas, ...claves, ...referenciasBanco.filter(Boolean)])];
    const usados = identidades.length
      ? await MovimientoConciliado.find({ $or: [{ _id: { $in: identidades } },
        { identidades: { $in: identidades } }] }).select('_id identidades').lean() : [];
    const usadas = new Set(usados.flatMap((movimiento) => [movimiento._id, ...(movimiento.identidades || [])]));
    const pagosExternos = matchTotal.length || matchParcial.length
      ? await pagosOtrosConceptos(tenantModels, tipoConciliacion) : [];
    const pagosPrevios = matchTotal.length || matchParcial.length
      ? await pagosConfirmados(tenantModels, [...matchTotal, ...matchParcial]
        .flatMap((fila) => [fila.excel.fecha, parseFecha(fila.sistema.fecha)]).filter(Boolean)) : [];
    const bloqueados = [];
    const gruposConflicto = [];
    for (const coincidencias of [matchTotal, matchParcial]) {
      for (let indice = coincidencias.length - 1; indice >= 0; indice -= 1) {
        const fila = coincidencias[indice];
        const filaBanco = bancoRows.find((row) => row.excelRow === fila.excel.fila);
        const movimiento = movimientoDeFila(filaBanco);
        const huella = identificarMovimiento(movimiento);
        const referenciaBanco = identificarMovimiento({ ...movimiento, formato: undefined });
        const claveReferencia = claveDeReferencia(fila);
        const referenciaComparada = priorizarDescripcionProvincial ? fila.sistema.referencia : movimiento.referencia;
        const competidores = sistemaRows.filter((row) => referenciasCoinciden(row.referencia, referenciaComparada));
        const pagoActual = sistemaRows.find((row) => String(row._id) === fila.sistema.pago_id);
        const fechaSistemaVerificable = identificarMovimiento({ referencia: fila.sistema.referencia,
          fecha: parseFecha(pagoActual.fecha_pago), monto_bs: movimiento.monto_bs });
        const candidatosProvincial = priorizarDescripcionProvincial ? bancoRows.filter((row) =>
          identificarPagador(row, pagoActual).matchPor && areAmountsEqual(row.monto_bs, pagoActual.monto_pagado_bs)
          && areDatesWithinDays(row.fecha, pagoActual.fecha_pago, 1)) : [];
        const pagosProvincial = priorizarDescripcionProvincial ? [...sistemaRows, ...pagosExternos].filter((row) =>
          identificarPagador(filaBanco, row).matchPor && areAmountsEqual(row.monto_pagado_bs, movimiento.monto_bs)
          && areDatesWithinDays(parseFecha(row.fecha_pago), movimiento.fecha, 1)) : [];
        const confirmadosRelacionados = pagosPrevios.filter((pago) =>
          coincidePagoConfirmado(pago, movimiento, referenciaComparada, priorizarDescripcionProvincial,
            parseFecha(pagoActual.fecha_pago)));
        const motivo = !priorizarDescripcionProvincial && filaBanco?.es_formato_provincial
          ? 'Este formato no identifica el movimiento bancario con una referencia verificable.'
          : !huella ? 'El movimiento necesita referencia, fecha y monto validos.'
          : priorizarDescripcionProvincial && !claveReferencia ? 'El pago reportado necesita una referencia de al menos seis digitos.'
          : priorizarDescripcionProvincial && !fechaSistemaVerificable ? 'El pago reportado necesita una fecha valida.'
          : priorizarDescripcionProvincial && coincidencias === matchParcial
            ? 'La coincidencia necesita cedula o telefono, monto y fecha verificables.'
          : usadas.has(huella) || (claveReferencia && usadas.has(claveReferencia))
            || (referenciaBanco && usadas.has(referenciaBanco))
            ? 'Este movimiento bancario o referencia ya fue conciliado.'
            : confirmadosRelacionados.length
              ? 'Un pago confirmado previamente puede corresponder al mismo movimiento.'
            : huellasArchivo.filter((item) => item === huella).length > 1 ? 'Hay movimientos bancarios indistinguibles.'
              : referenciaBanco && referenciasBanco.filter((item) => item === referenciaBanco).length > 1
                ? 'Hay referencias bancarias indistinguibles.'
              : candidatosProvincial.length > 1 ? 'Hay varios movimientos bancarios que pueden corresponder al pago.'
              : competidores.length > 1 || pagosExternos.some((pago) => referenciasCoinciden(pago.referencia, referenciaComparada))
                || pagosProvincial.length > 1
                ? 'Varios pagos reportados pueden corresponder al mismo movimiento.' : '';
        if (motivo) {
          bloqueados.push({ ...fila, motivo });
          const pagosRelacionados = sistemaRows.filter((row) =>
            row === pagoActual || competidores.includes(row) || pagosProvincial.includes(row));
          const externosRelacionados = [...pagosExternos.filter((row) =>
            referenciasCoinciden(row.referencia, referenciaComparada) || pagosProvincial.includes(row)), ...confirmadosRelacionados];
          if (pagosRelacionados.length > 1 || externosRelacionados.length) {
            gruposConflicto.push({ filaBanco, pagos: pagosRelacionados, externos: externosRelacionados });
          }
          coincidencias.splice(indice, 1);
          continue;
        }
        fila.prueba = crearPrueba({ tenant: resolveRequestTenantId(req), actor: String(req.user.id), tipo: tipoConciliacion,
          pagoId: fila.sistema.pago_id, revision: fila.sistema.revision_pago, banco: bancoConciliacion, huella, movimiento,
          fechaSistema: parseFecha(pagoActual.fecha_pago),
          ...(claveReferencia ? { claveReferencia, referenciaSistema: fila.sistema.referencia } : {}) });
      }
    }
    const externosEnConflicto = [...new Map(gruposConflicto.flatMap((grupo) => grupo.externos)
      .map((pago) => [`${pago.registro_tipo}:${pago._id}`, pago])).values()];
    const detallesExternos = externosEnConflicto.length
      ? await detallesConflictosExternos(req, tenantModels, externosEnConflicto, tipoConciliacion) : new Map();
    for (const grupo of gruposConflicto) {
      for (const pago of grupo.pagos) {
        const pagoId = String(pago._id);
        let fila = bloqueados.find((item) => item.sistema.pago_id === pagoId);
        if (!fila) {
          for (const coincidencias of [matchTotal, matchParcial]) {
            const indice = coincidencias.findIndex((item) => item.sistema.pago_id === pagoId);
            if (indice >= 0) {
              [fila] = coincidencias.splice(indice, 1);
              delete fila.prueba;
              break;
            }
          }
          if (!fila) {
            const identificador = priorizarDescripcionProvincial ? identificarPagador(grupo.filaBanco, pago) : {
              matchPor: 'referencia', identificadorBanco: grupo.filaBanco.referencia || '',
              identificadorSistema: pago.referencia || ''
            };
            fila = buildMatchRecord({ banco: grupo.filaBanco, sistema: pago, tipo: 'bloqueado', ...identificador });
          }
          fila.motivo = 'Varios pagos reportados pueden corresponder al mismo movimiento.';
          bloqueados.push(fila);
        }
        fila.tipo = 'bloqueado';
        const relacionados = fila.conflicto_con || [];
        for (const otro of grupo.pagos) {
          const otroId = String(otro._id);
          if (otroId !== pagoId && !relacionados.some((item) => item.pago_id === otroId)) {
            relacionados.push({ pago_id: otroId, alumno: otro.alumno, contexto: otro.contexto,
              referencia: otro.referencia, monto_bs: otro.monto_pagado_bs, fecha: otro.fecha_pago });
          }
        }
        for (const externo of grupo.externos) {
          const detalle = detallesExternos.get(`${externo.registro_tipo}:${externo._id}`);
          if (detalle && !relacionados.some((item) =>
            item.registro_tipo === detalle.registro_tipo && item.pago_id === detalle.pago_id)) {
            relacionados.push(detalle);
          } else if (!detalle && !relacionados.some((item) => item.restringido)) {
            relacionados.push({ restringido: true, alumno: 'Pago de otro concepto (sin acceso a sus detalles)' });
          }
        }
        fila.conflicto_con = relacionados;
      }
    }
    const idsBloqueados = new Set(bloqueados.map((fila) => fila.sistema.pago_id));
    const sinCoincidenciaSistemaFinal = sinCoincidenciaSistema.filter((fila) => !idsBloqueados.has(fila.sistema.pago_id));
    const pagoIdsConfirmables = matchTotal.map((m) => m.sistema.pago_id);

    return res.json({
      tipo_conciliacion: tipoConciliacion,
      banco_conciliacion: bancoConciliacion || '',
      summary: {
        total_excel: bancoRows.length,
        total_sistema_en_revision: sistemaRows.length,
        match_total: matchTotal.length,
        match_parcial: matchParcial.length,
        movimientos_bloqueados: bloqueados.length,
        sin_coincidencia_excel: sinCoincidenciaExcel.length,
        sin_coincidencia_sistema: sinCoincidenciaSistemaFinal.length
      },
      match_total: matchTotal,
      match_parcial: matchParcial,
      movimientos_bloqueados: bloqueados,
      sin_coincidencia_excel: sinCoincidenciaExcel,
      sin_coincidencia_sistema: sinCoincidenciaSistemaFinal,
      pago_ids_confirmables: pagoIdsConfirmables
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Error al conciliar pagos' });
  }
};

exports.confirmarMatchTotal = async (req, res) => {
  let tenantModels;
  try {
    tenantModels = await getTenantConciliacionModels(req);
    const {
      Mensualidad: TenantMensualidad,
      PagoDetalle: TenantPagoDetalle,
      PagoAgrupado: TenantPagoAgrupado,
      UniformePedido: TenantUniformePedido
    } = resolveConciliacionModels(tenantModels);

    const tipoConciliacion = resolveTipoConciliacion(req.body?.tipo_conciliacion);
    if (!tipoConciliacion) {
      return res.status(400).json({
        error: 'tipo_conciliacion invalido. Usa mensualidades, uniformes o campanias'
      });
    }
    if (
      tipoConciliacion === TIPO_CONCILIACION.UNIFORMES
      && !hasRequestPermission(req, 'solicitudes_uniformes.manage')
    ) {
      return res.status(403).json({ error: 'No tienes permiso para confirmar pagos de uniformes.' });
    }
    if (tipoConciliacion === TIPO_CONCILIACION.CAMPANIAS
      && (!req.user?.id || ['usuario', 'entrenador'].includes(req.user.rol)
        || !hasRequestPermission(req, 'cobros_adicionales.manage'))) {
      return res.status(403).json({ error: 'No tienes permiso para confirmar cobros adicionales.' });
    }

    const pagoIds = Array.isArray(req.body?.pago_ids) ? req.body.pago_ids : [];
    if (!pagoIds.length) {
      return res.status(400).json({ error: 'Debes enviar al menos un pago para confirmar' });
    }
    let pruebas = [];
    let MovimientoConciliado;
    if (!req.confirmacionManualAgrupada) {
      const entrada = req.body?.pruebas;
      if (!req.user?.id || pagoIds.length > 1000 || pagoIds.some((id) => typeof id !== 'string')
        || new Set(pagoIds).size !== pagoIds.length || !Array.isArray(entrada) || entrada.length !== pagoIds.length
        || entrada.some((item) => !item || !pagoIds.includes(item.pago_id) || typeof item.prueba !== 'string')
        || new Set(entrada.map((item) => item.pago_id)).size !== pagoIds.length) {
        return res.status(400).json({ error: 'Procesa nuevamente el archivo antes de confirmar.' });
      }
      pruebas = entrada.map((item) => verificarPrueba(item.prueba, { tenant: resolveRequestTenantId(req),
        actor: String(req.user.id), tipo: tipoConciliacion, pagoId: item.pago_id }));
      if (new Set(pruebas.map((item) => item.huella)).size !== pruebas.length) {
        throw errorConciliacion('Un movimiento bancario no puede confirmar varios pagos.');
      }
      const clavesReferencia = pruebas.map((item) => item.claveReferencia).filter(Boolean);
      if (new Set(clavesReferencia).size !== clavesReferencia.length) {
        throw errorConciliacion('Una referencia reportada no puede confirmar varios pagos.');
      }
      MovimientoConciliado = getTenantModel(tenantModels.connection, 'MovimientoConciliado');
      await MovimientoConciliado.init();
    }
    const revisionEsperada = (id) => pruebas.find((item) => item.pagoId === String(id))?.revision;
    const reservar = async (session) => {
      await serializarConfirmacion(tenantModels.connection, session);
      if (!MovimientoConciliado) {
        const grupos = await aplicarSession(TenantPagoAgrupado.find({ _id: { $in: pagoIds } })
          .select('_id metodo_pago referencia fecha_pago'), session).lean();
        await verificarConfirmacionManual(tenantModels, grupos, session);
        return false;
      }
      if (await registrarMovimientos(MovimientoConciliado, pruebas, session, String(req.user.id), tipoConciliacion)) return true;
      const anteriores = await pagosConfirmados(tenantModels, pruebas
        .flatMap((prueba) => [prueba.movimiento.fecha, prueba.fechaSistema]).filter(Boolean), session);
      if (pruebas.some((prueba) => anteriores.some((pago) =>
        !(pago.registro_tipo === tipoConciliacion && String(pago._id) === prueba.pagoId)
        && coincidePagoConfirmado(pago, prueba.movimiento,
          prueba.movimiento.formato === 'provincial' ? prueba.referenciaSistema : prueba.movimiento.referencia,
          prueba.movimiento.formato === 'provincial', prueba.fechaSistema)))) {
        throw errorConciliacion('Un pago confirmado previamente puede corresponder al mismo movimiento. Procesa nuevamente el archivo.');
      }
      return false;
    };

    if (tipoConciliacion === TIPO_CONCILIACION.CAMPANIAS) {
      const revisiones = req.body.revisiones;
      if (pagoIds.length > 1000 || pagoIds.some((id) => typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id))
        || new Set(pagoIds).size !== pagoIds.length || !Array.isArray(revisiones) || revisiones.length !== pagoIds.length
        || revisiones.some((item) => !item || !pagoIds.includes(item.pago_id) || typeof item.revision !== 'string'
          || !/^[a-f\d]{64}$/.test(item.revision) || item.revision !== revisionEsperada(item.pago_id))
        || new Set(revisiones.map((item) => item.pago_id)).size !== pagoIds.length) {
        return res.status(400).json({ error: 'Revisa la seleccion y vuelve a procesar el archivo de conciliacion.' });
      }
      const models = Object.fromEntries(['CampaniaCobro', 'CargoCampania', 'PagoCampania']
        .map((nombre) => [nombre, getTenantModel(tenantModels.connection, nombre)]));
      const actualizadas = await ejecutarConTransaccion(models.CargoCampania, async (session) => {
        if (await reservar(session)) return 0;
        const pagos = await aplicarSession(models.PagoCampania.find({ _id: { $in: pagoIds } }).sort({ _id: 1 }), session).lean();
        if (pagos.length !== pagoIds.length) throw Object.assign(new Error('Un pago no existe en esta academia.'), { status: 404 });
        let cantidad = 0;
        for (const pago of pagos) {
          const resultado = await confirmarPagoCampania(models, { campaniaId: pago.campania, cargoId: pago.cargo, pagoId: pago._id,
            actor: req.user, revision: revisiones.find((item) => item.pago_id === String(pago._id)).revision }, session);
          if (!resultado.repetida) cantidad += resultado.confirmados || 1;
        }
        return cantidad;
      }, { obligatoria: true });
      await registrarOperacion(req, { tipo: 'conciliacion_bancaria', nombre: 'Conciliacion bancaria',
        detalle: `Se confirmaron ${actualizadas} pago(s) de cobros adicionales.`, entidad_tipo: 'PagoCampania',
        metadata: { tipo_conciliacion: tipoConciliacion, registros_actualizados: actualizadas, pagos_recibidos: pagoIds.length } });
      return res.json({ message: 'Conciliacion aplicada correctamente', tipo_conciliacion: tipoConciliacion,
        registros_actualizados: actualizadas, pagos_recibidos: pagoIds.length });
    }

    if (tipoConciliacion === TIPO_CONCILIACION.UNIFORMES) {
      const actualizadas = await ejecutarConTransaccion(TenantUniformePedido, async (session) => {
        if (await reservar(session)) return 0;
        const pedidos = await aplicarSession(TenantUniformePedido.find({ _id: { $in: pagoIds }, estado: 'pago_en_revision' }), session);
        if (pedidos.length !== pagoIds.length) throw errorConciliacion('Un pedido cambio. Procesa nuevamente el archivo.');
        let cantidad = 0;
        for (const pedido of pedidos) {
          if (revisionDocumento(pedido, pedido.monto_ultimo_pago_bs) !== revisionEsperada(pedido._id)) {
            throw errorConciliacion('Un pedido cambio. Procesa nuevamente el archivo.');
          }
          const totalPedido = Number(pedido.precio) || 0;
          const montoPrevioPagado = Number(pedido.monto_pagado) || 0;
          const montoPrevioPagadoBs = Number(pedido.monto_pagado_bs) || 0;
          const montoUltimoPagoRaw = Number(pedido.monto_ultimo_pago);
          const montoUltimoPagoBsRaw = Number(pedido.monto_ultimo_pago_bs);
          const saldoPendienteActual = Math.max(totalPedido - montoPrevioPagado, 0);
          const montoUltimoPago = Number.isFinite(montoUltimoPagoRaw) && montoUltimoPagoRaw > 0
            ? Math.min(montoUltimoPagoRaw, saldoPendienteActual)
            : saldoPendienteActual;
          const factorAjusteUltimoPago = Number.isFinite(montoUltimoPagoRaw) && montoUltimoPagoRaw > 0
            ? (montoUltimoPago / montoUltimoPagoRaw)
            : 1;
          const montoUltimoPagoBs = Number.isFinite(montoUltimoPagoBsRaw) && montoUltimoPagoBsRaw > 0
            ? (montoUltimoPagoBsRaw * factorAjusteUltimoPago)
            : 0;

          const totalPagado = Math.min(totalPedido, montoPrevioPagado + montoUltimoPago);
          const totalPagadoBs = montoPrevioPagadoBs + montoUltimoPagoBs;
          const saldoPendiente = Math.max(totalPedido - totalPagado, 0);

          pedido.pagos_historial = Array.isArray(pedido.pagos_historial) ? pedido.pagos_historial : [];
          pedido.pagos_historial.push({
            monto_pagado: montoUltimoPago,
            monto_pagado_bs: montoUltimoPagoBs,
            metodo_pago: pedido.metodo_pago,
            referencia: pedido.referencia,
            telefono_pago: pedido.telefono_pago,
            cedula_titular: pedido.cedula_titular,
            comprobante_url: pedido.comprobante_url,
            fecha_pago: pedido.fecha_pago
          });

          pedido.monto_pagado = totalPagado;
          pedido.monto_pagado_bs = totalPagadoBs;
          pedido.saldo_pendiente = saldoPendiente;
          pedido.estado = saldoPendiente > 0 ? 'abono' : 'verificado';
          pedido.metodo_pago = undefined;
          pedido.referencia = undefined;
          pedido.telefono_pago = undefined;
          pedido.cedula_titular = undefined;
          pedido.comprobante_url = undefined;
          pedido.fecha_pago = undefined;
          pedido.monto_ultimo_pago = 0;
          pedido.monto_ultimo_pago_bs = 0;
          await pedido.save({ session });
          cantidad += 1;
        }
        return cantidad;
      }, { obligatoria: true });

      await registrarOperacion(req, {
        tipo: 'conciliacion_bancaria',
        nombre: 'Conciliacion bancaria',
        detalle: `Se confirmaron ${actualizadas} pago(s) de uniformes.`,
        entidad_tipo: 'UniformePedido',
        metadata: { tipo_conciliacion: tipoConciliacion, registros_actualizados: actualizadas, pagos_recibidos: pagoIds.length }
      });

      return res.json({
        message: 'Conciliacion aplicada correctamente',
        tipo_conciliacion: tipoConciliacion,
        pedidos_actualizados: actualizadas,
        registros_actualizados: actualizadas,
        pagos_recibidos: pagoIds.length
      });
    }

    const pagosAgrupados = await TenantPagoAgrupado.find({
      _id: { $in: pagoIds },
      estado: 'En revision'
    });
    const idsAgrupados = new Set(pagosAgrupados.map((pago) => String(pago._id)));
    const idsIndividuales = pagoIds.filter((id) => !idsAgrupados.has(String(id)));
    const confirmar = async (session) => {
      if (await reservar(session)) return 0;
      for (const original of pagosAgrupados) {
        const grupo = await aplicarSession(TenantPagoAgrupado.findById(original._id), session);
        if (!grupo || grupo.estado !== 'En revision'
          || String(grupo.updatedAt) !== String(original.updatedAt) || grupo.__v !== original.__v
          || (MovimientoConciliado && revisionDocumento(grupo, grupo.monto_total_bs) !== revisionEsperada(grupo._id))) {
          throw grupoModificado();
        }
        grupo.estado = 'Conciliado';
        grupo.verificacion_manual = !MovimientoConciliado;
        grupo.conciliado_por = req.user?.id;
        grupo.conciliado_en = new Date();
        grupo.increment();
        await grupo.save({ session });
      }
      const pagosIndividuales = await aplicarSession(TenantPagoDetalle.find({
        _id: { $in: idsIndividuales }, id_pago_agrupado: null
      }), session);
      if (pagosIndividuales.length !== idsIndividuales.length || (MovimientoConciliado
        && pagosIndividuales.some((pago) => revisionDocumento(pago, pago.monto_pagado_bs) !== revisionEsperada(pago._id)))) {
        throw errorConciliacion('Un pago cambio. Procesa nuevamente el archivo.');
      }
      if (!MovimientoConciliado && pagosIndividuales.length) {
        await verificarConfirmacionManual(tenantModels, pagosIndividuales, session);
        for (const pago of pagosIndividuales) {
          pago.verificacion_manual = { actor: String(req.user.id), fecha: new Date() };
          pago.verificacion_pendiente = undefined;
          await pago.save({ session });
        }
      }
      const detallesAgrupados = pagosAgrupados.length
        ? await aplicarSession(TenantPagoDetalle.find({ id_pago_agrupado: { $in: pagosAgrupados.map((pago) => pago._id) } })
          .select('_id id_mensualidad id_pago_agrupado'), session)
        : [];
      if (pagosAgrupados.some((grupo) => detallesAgrupados.filter((detalle) => String(detalle.id_pago_agrupado) === String(grupo._id)).length < grupo.cantidad_atletas)) {
        throw grupoModificado();
      }
      const pagos = [...pagosIndividuales, ...detallesAgrupados];
      if (!pagos.length) {
        const error = new Error('No se encontraron pagos para confirmar');
        error.status = 404;
        throw error;
      }
      const mensualidadIds = [...new Set(pagos.map((pago) => String(pago.id_mensualidad)))];
      let actualizadas = 0;
      for (const mensualidadId of mensualidadIds) {
        const mensualidad = await aplicarSession(TenantMensualidad.findById(mensualidadId), session);
        if (!mensualidad) {
          if (session) throw grupoModificado();
          continue;
        }
        if (MovimientoConciliado && mensualidad.estatus !== 'En revision') {
          throw errorConciliacion('Una mensualidad cambio. Procesa nuevamente el archivo.');
        }
        const tieneCredito = mensualidad.credito_aplicado > 0 || mensualidad.saldo_a_favor_generado > 0;
        if (tieneCredito && !session) throw Object.assign(new Error('Confirmar saldo a favor requiere una transaccion.'), { status: 503 });
        const pagosMensualidad = await aplicarSession(TenantPagoDetalle.find({ id_mensualidad: mensualidad._id })
          .select('id_pago_agrupado monto_pagado monto_pagado_bs fecha_pago createdAt verificacion_manual verificacion_historica verificacion_pendiente'), session);
        const estados = await estadosVerificacion(pagosMensualidad, tenantModels, { session, mensualidad });
        const pendientes = pagosMensualidad.some((pago) => estados.get(String(pago._id)) === 'pendiente');
        const { totalPagado, cubreEsperadoConTolerancia } = obtenerCoberturaMensualidad(mensualidad.monto_esperado, pagosMensualidad);
        mensualidad.pago_en_revision = pendientes;
        mensualidad.estatus = pendientes ? 'En revision'
          : (totalPagado <= 0 ? 'Pendiente' : (cubreEsperadoConTolerancia ? 'Pagado' : 'Abono'));
        await actualizarRevisionCredito(mensualidad, tenantModels, { session });
        if (mensualidad.credito_en_revision > 0) mensualidad.estatus = 'En revision';
        await guardarMensualidadConRecibo(mensualidad, { session });
        if (tieneCredito) await sincronizarCreditoAlumno(mensualidad.id_alumno?._id || mensualidad.id_alumno, tenantModels, {
          session, aplicarDisponible: true, actor: req.user,
          prepararMensualidad: item => aplicarRecargoMensualidadSegunConfig(item, { models: tenantModels, persistir: false })
        });
        actualizadas += 1;
      }
      return actualizadas;
    };
    const actualizadas = await ejecutarConTransaccion(TenantPagoAgrupado, confirmar, { obligatoria: true });

    await registrarOperacion(req, {
      tipo: 'conciliacion_bancaria',
      nombre: 'Conciliacion bancaria',
      detalle: `Se confirmaron ${actualizadas} mensualidad(es) en ${pagosAgrupados.length} pago(s) agrupado(s).`,
      entidad_tipo: 'Mensualidad',
      metadata: {
        tipo_conciliacion: tipoConciliacion,
        registros_actualizados: actualizadas,
        pagos_recibidos: pagoIds.length,
        pagos_agrupados: pagosAgrupados.length
      }
    });

    return res.json({
      message: 'Conciliacion aplicada correctamente',
      tipo_conciliacion: tipoConciliacion,
      mensualidades_actualizadas: actualizadas,
      registros_actualizados: actualizadas,
      pagos_recibidos: pagoIds.length
    });
  } catch (err) {
    if (err.conflictos && req.confirmacionManualAgrupada) {
      try {
        const conflictos = await respuestaConflictoManual(req, tenantModels, err.conflictos, err.movimientos);
        return res.status(err.status).json({ error: err.message, conflictos });
      } catch (detalleError) {
        console.error('Error al consultar el detalle del conflicto de confirmacion:', detalleError);
        return res.status(500).json({ error: 'No se pudo consultar el detalle del conflicto. No se confirmó el pago.' });
      }
    }
    return res.status(err.status || 500).json({ error: err.message || 'Error al confirmar pagos' });
  }
};

exports.rechazarPagoAgrupado = async (req, res) => {
  try {
    const tenantModels = await getTenantConciliacionModels(req);
    const {
      Mensualidad: TenantMensualidad,
      PagoDetalle: TenantPagoDetalle,
      PagoAgrupado: TenantPagoAgrupado,
      Alumno: TenantAlumno
    } = resolveConciliacionModels(tenantModels);
    const pagoAgrupado = await TenantPagoAgrupado.findOne({
      _id: req.params.id,
      estado: 'En revision'
    });
    if (!pagoAgrupado) {
      return res.status(404).json({ error: 'Pago agrupado en revisión no encontrado' });
    }

    const { actualizadas, detalles } = await ejecutarConTransaccion(TenantPagoAgrupado, async (session) => {
      const grupo = await aplicarSession(TenantPagoAgrupado.findById(pagoAgrupado._id), session);
      if (!grupo || grupo.estado !== 'En revision'
        || String(grupo.updatedAt) !== String(pagoAgrupado.updatedAt) || grupo.__v !== pagoAgrupado.__v) {
        throw grupoModificado();
      }
      grupo.estado = 'Rechazado';
      grupo.rechazado_por = req.user?.id;
      grupo.rechazado_en = new Date();
      grupo.motivo_rechazo = String(req.body?.motivo || '').trim().slice(0, 500);
      grupo.increment();
      await grupo.save({ session });
      const detalles = await aplicarSession(TenantPagoDetalle.find({ id_pago_agrupado: grupo._id })
        .select('_id id_mensualidad'), session);
      const mensualidadIds = [...new Set(detalles.map((detalle) => String(detalle.id_mensualidad)))];
      await aplicarSession(TenantPagoDetalle.deleteMany({ id_pago_agrupado: grupo._id }), session);
      let actualizadas = 0;
      for (const mensualidadId of mensualidadIds) {
        const mensualidad = await aplicarSession(TenantMensualidad.findById(mensualidadId), session);
        if (!mensualidad) throw grupoModificado();
        const pagosRestantes = await aplicarSession(TenantPagoDetalle.find({ id_mensualidad: mensualidad._id })
          .select('monto_pagado monto_pagado_bs fecha_pago createdAt'), session);
        const { totalPagado, montoEsperado, cubreEsperadoConTolerancia } = obtenerCoberturaMensualidad(mensualidad.monto_esperado, pagosRestantes);
        const saldoNuevo = Number(Math.max(0, totalPagado - montoEsperado).toFixed(2));
        const deltaSaldo = Number((saldoNuevo - Number(mensualidad.saldo_a_favor_generado || 0)).toFixed(2));
        if (deltaSaldo < 0) await liberarCreditoOrigen(mensualidad, saldoNuevo, tenantModels, { session });
        if (deltaSaldo !== 0) {
          const alumnoId = mensualidad.id_alumno?._id || mensualidad.id_alumno;
          const alumno = await aplicarSession(TenantAlumno.findById(alumnoId), session);
          const saldoResultante = Number((Number(alumno?.saldo_a_favor_mensualidades || 0) + deltaSaldo).toFixed(2));
          if (!alumno || saldoResultante < 0) {
            const error = new Error('No se puede rechazar el grupo: el saldo a favor ya fue consumido o el alumno no existe.');
            error.status = 409;
            throw error;
          }
          alumno.saldo_a_favor_mensualidades = saldoResultante;
          await alumno.save({ session });
        }
        mensualidad.saldo_a_favor_generado = saldoNuevo;
        mensualidad.pago_en_revision = false;
        if (totalPagado <= 0) {
          const vencida = mensualidad.fecha_vencimiento && new Date(mensualidad.fecha_vencimiento) < new Date();
          mensualidad.estatus = vencida ? 'Insolvente' : 'Pendiente';
        } else {
          mensualidad.estatus = cubreEsperadoConTolerancia ? 'Pagado' : 'Abono';
        }
        await actualizarRevisionCredito(mensualidad, tenantModels, { session });
        if (mensualidad.credito_en_revision > 0) mensualidad.estatus = 'En revision';
        await guardarMensualidadConRecibo(mensualidad, { session });
        actualizadas += 1;
      }
      Object.assign(pagoAgrupado, { motivo_rechazo: grupo.motivo_rechazo });
      return { actualizadas, detalles };
    }, { obligatoria: true });

    await registrarOperacion(req, {
      tipo: 'pago_agrupado_rechazado',
      nombre: 'Pago agrupado rechazado',
      detalle: `Se rechazó ${pagoAgrupado.codigo || pagoAgrupado._id} y se retiraron ${detalles.length} asignaciones.`,
      entidad_tipo: 'PagoAgrupado',
      entidad_id: pagoAgrupado._id,
      metadata: { mensualidades_actualizadas: actualizadas, motivo: pagoAgrupado.motivo_rechazo }
    });

    return res.json({
      message: 'Pago agrupado rechazado correctamente',
      mensualidades_actualizadas: actualizadas,
      asignaciones_retiradas: detalles.length
    });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Error al rechazar el pago agrupado' });
  }
};

exports.generarReporteConciliacionCore = generarReporteConciliacionCore;
