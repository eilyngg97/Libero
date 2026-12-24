const centavos = (valor) => {
  if (valor === undefined || valor === null || valor === '') return null;
  const numero = Number(valor);
  return Number.isFinite(numero) ? Math.round(numero * 100) : null;
};

export function obtenerResumenFinancieroMensualidad(mensualidad, pagos) {
  if (!mensualidad) return null;
  const neto = centavos(mensualidad.monto_esperado);
  const credito = centavos(mensualidad.credito_aplicado ?? 0);
  let ajuste = centavos(mensualidad.ajuste_extraordinario ?? 0);
  const recargoActual = centavos(mensualidad.recargo_aplicado_usd ?? 0);
  const baseGuardada = centavos(mensualidad.monto_base);
  if ([neto, credito, ajuste, recargoActual].some(valor => valor === null)
    || neto < 0 || credito < 0 || recargoActual < 0) {
    return { error: 'No se puede calcular el resumen: hay importes faltantes o invalidos en la mensualidad.' };
  }

  let generado = neto + credito + ajuste;
  let exoneracion = 0;
  let aviso = '';
  const estado = String(mensualidad.estatus || '').toLowerCase();
  const exenta = ['exonerado', 'exento por reposo', 'becado'].includes(estado) && neto === 0;
  if (exenta) {
    const ultima = mensualidad.historial_ediciones?.[mensualidad.historial_ediciones.length - 1];
    const netoAnterior = centavos(ultima?.anterior?.monto_esperado);
    const ajusteAnterior = centavos(ultima?.anterior?.ajuste_extraordinario);
    const snapshotVigente = ultima?.nuevo?.estatus === mensualidad.estatus
      && centavos(ultima?.nuevo?.monto_esperado) === neto && netoAnterior !== null
      && netoAnterior >= 0 && ajusteAnterior !== null;
    if (snapshotVigente) {
      ajuste = ajusteAnterior;
      generado = netoAnterior + credito + ajuste;
      exoneracion = netoAnterior;
    } else {
      generado = null;
      exoneracion = null;
      aviso = 'El importe anterior de esta cuota exenta no está disponible.';
    }
  }
  if (generado !== null && generado < 0) {
    return { error: 'No se puede calcular el resumen: los ajustes no concuerdan con el importe de la cuota.' };
  }

  let base = null;
  let recargo = null;
  if (generado !== null && baseGuardada !== null && baseGuardada >= 0) {
    const recargoOriginal = generado - baseGuardada;
    // El credito puede cubrir tambien el recargo; su snapshot guarda solo la parte restante.
    if (recargoOriginal >= 0 && (recargoOriginal === recargoActual
      || (credito > 0 && recargoActual === Math.min(recargoOriginal, neto))
      || (exenta && exoneracion !== null))) {
      base = baseGuardada;
      recargo = recargoOriginal;
    }
  } else if (generado !== null && credito === 0 && generado >= recargoActual) {
    base = generado - recargoActual;
    recargo = recargoActual;
  }
  if (generado !== null && base === null) {
    aviso = 'El total se obtiene de los importes registrados, pero no se conserva un desglose original verificable de base y recargo.';
  }

  let pagado = centavos(mensualidad.total_pagado);
  if (pagos !== undefined) {
    const importes = pagos.map(pago => centavos(pago.monto_pagado));
    if (importes.some(importe => importe === null || importe < 0)) {
      return { error: 'No se puede calcular el resumen: hay importes invalidos en los pagos registrados.' };
    }
    pagado = importes.reduce((total, importe) => total + importe, 0);
  }
  if (pagado !== null && pagado < 0) {
    return { error: 'No se puede calcular el resumen: el total de pagos es invalido.' };
  }
  const aplicado = pagado === null ? null : Math.min(pagado, neto);
  const pendienteCalculado = pagado === null ? null : Math.max(0, neto - pagado);
  const disponible = centavos(mensualidad.saldo_a_favor_disponible);
  const previsto = centavos(mensualidad.credito_a_aplicar ?? 0);
  const revision = centavos(mensualidad.credito_en_revision ?? 0);
  if (previsto === null || previsto < 0 || revision === null || revision < 0 || revision > credito) {
    return { error: 'No se puede calcular el resumen: los importes de saldo a favor no son validos.' };
  }
  const saldoNegativo = disponible !== null && disponible < 0;
  const advertenciaSaldo = saldoNegativo
    ? `Saldo a favor disponible negativo (${(disponible / 100).toFixed(2)}). Revisa los movimientos antes de usarlo.`
    : '';
  const dinero = importe => importe === null ? null : importe / 100;
  const diferenciaCierre = estado === 'pagado' && mensualidad.pago_en_revision !== true && revision === 0
    ? pendienteCalculado : 0;
  return {
    totalGenerado: dinero(generado), montoBase: dinero(base), recargo: dinero(recargo),
    reduccion: exenta && exoneracion === null ? null : dinero(Math.max(0, ajuste)),
    aumento: exenta && exoneracion === null ? null : dinero(Math.max(0, -ajuste)),
    exoneracion: dinero(exoneracion), cuotaExenta: exenta,
    creditoAplicado: dinero(credito), creditoEnRevision: dinero(revision),
    importeNeto: dinero(neto), pagosRegistrados: dinero(pagado), pagosAplicados: dinero(aplicado),
    pendiente: pendienteCalculado === null ? null : dinero(pendienteCalculado - diferenciaCierre),
    diferenciaCierre: dinero(diferenciaCierre),
    excedente: pagado === null ? null : dinero(Math.max(0, pagado - neto)),
    creditoDisponible: saldoNegativo ? null : dinero(disponible),
    creditoPrevisto: saldoNegativo ? null : dinero(previsto),
    pendienteTrasCreditoPrevisto: pendienteCalculado === null || saldoNegativo ? null
      : dinero(Math.max(0, pendienteCalculado - diferenciaCierre - previsto)),
    pagosEnRevision: mensualidad.pago_en_revision === true,
    aviso, advertenciaSaldo, error: ''
  };
}
