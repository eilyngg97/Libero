import React from 'react';
import { Alert, Box, Typography } from '@mui/material';
import EstadoPagoChip from './EstadoPagoChip';

export default function ResumenFinancieroMensualidad({ resumen, mensualidad, moneda, periodo, esMixta }) {
  if (!resumen) return null;
  if (resumen.error) return <Alert severity="error">{resumen.error}</Alert>;
  const simbolo = moneda === 'EUR' ? '€' : '$';
  const dinero = importe => importe === null ? 'No disponible' : `${simbolo}${importe.toFixed(2)} ${moneda}`;
  const filas = [
    { titulo: 'Base de la cuota', importe: resumen.montoBase },
    { titulo: 'Recargo por mora', importe: resumen.recargo, signo: '+' },
    { titulo: 'Total generado antes de ajustes', importe: resumen.totalGenerado, fuerte: true },
    ...(resumen.aumento > 0 ? [{ titulo: 'Aumento de la cuota', importe: resumen.aumento, signo: '+' }] : []),
    ...(resumen.reduccion > 0 ? [{ titulo: 'Descuentos o reducciones', importe: resumen.reduccion, signo: '−' }] : []),
    { titulo: 'Saldo a favor aplicado', importe: resumen.creditoAplicado, signo: '−' },
    ...(resumen.cuotaExenta ? [{ titulo: 'Exoneracion o exencion', importe: resumen.exoneracion, signo: '−' }] : []),
    { titulo: 'Importe despues de ajustes', importe: resumen.importeNeto, fuerte: true },
    { titulo: 'Pagos aplicados a esta cuota', importe: resumen.pagosAplicados, signo: '−' },
    ...(resumen.diferenciaCierre > 0 ? [{ titulo: 'Diferencia de cierre (estado Pagado)', importe: resumen.diferenciaCierre, signo: '−' }] : [])
  ];
  return <Box component="section" role="group" aria-label="Resumen financiero de la mensualidad"
    sx={{ bgcolor: '#fff', border: '1px solid #e2e8f0', borderRadius: 2.5, p: { xs: 2, sm: 2.5 }, mb: 2.5 }}>
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap', mb: 2 }}>
      <Box>
        <Typography sx={{ fontWeight: 800, color: '#0B0F2A', fontSize: 18 }}>Resumen financiero</Typography>
        <Typography sx={{ color: '#64748b', fontSize: 12, mt: 0.5 }}>{periodo}{esMixta ? ' · Incluye mensualidad e inscripcion o reingreso' : ''}</Typography>
      </Box>
      <EstadoPagoChip estado={mensualidad.estatus} />
    </Box>
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1.4fr) minmax(0, 1fr)' }, gap: 3 }}>
      <Box component="dl" sx={{ m: 0 }}>
        {filas.map(({ titulo, importe, signo, fuerte }) => <Box key={titulo}
          sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 2, py: 0.75,
            ...(fuerte ? { borderTop: '1px solid #e2e8f0', mt: 0.5, pt: 1 } : {}) }}>
          <Typography component="dt" sx={{ fontSize: 13, color: fuerte ? '#0B0F2A' : '#475569', fontWeight: fuerte ? 800 : 500 }}>{titulo}</Typography>
          <Typography component="dd" sx={{ m: 0, fontSize: 13, textAlign: 'right', color: '#0B0F2A', fontWeight: fuerte ? 800 : 600 }}>
            {importe !== null && importe > 0 ? signo : ''}{dinero(importe)}
          </Typography>
        </Box>)}
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ p: 2, bgcolor: '#f8fafc', border: '1px solid #e2e8f0', borderLeft: '3px solid', borderLeftColor: 'secondary.main', borderRadius: 2 }}>
          <Typography sx={{ color: '#475569', fontSize: 13, fontWeight: 700 }}>Pendiente por pagar</Typography>
          <Typography sx={{ fontSize: 28, fontWeight: 900, color: '#0B0F2A', mt: 0.5, overflowWrap: 'anywhere' }}>{dinero(resumen.pendiente)}</Typography>
          <Typography sx={{ fontSize: 12, color: '#64748b', mt: 0.75 }}>Despues de ajustes, saldo aplicado y pagos de esta cuota.</Typography>
        </Box>
        <Box sx={{ mt: 1.5, p: 1.5, bgcolor: '#f8fafc', borderRadius: 2 }}>
          <Typography sx={{ fontSize: 12, color: '#64748b' }}>Saldo a favor disponible del alumno</Typography>
          <Typography sx={{ fontSize: 16, fontWeight: 800, color: '#0B0F2A', mt: 0.5 }}>{dinero(resumen.creditoDisponible)}</Typography>
          <Typography sx={{ fontSize: 11, color: '#64748b', mt: 0.5 }}>Es saldo disponible; no forma parte del saldo ya aplicado a esta cuota.</Typography>
        </Box>
        {resumen.creditoPrevisto > 0 && <Typography sx={{ mt: 1.5, fontSize: 12, color: '#64748b' }}>
          Aplicacion prevista: {dinero(resumen.creditoPrevisto)}. No se ha descontado del pendiente mostrado.
        </Typography>}
        {resumen.excedente > 0 && <Typography sx={{ mt: 1.5, fontSize: 12, color: '#64748b' }}>
          Pago registrado: {dinero(resumen.pagosRegistrados)}. Excedente fuera de esta cuota: {dinero(resumen.excedente)}.
        </Typography>}
      </Box>
    </Box>
    {(resumen.creditoEnRevision > 0 || resumen.pagosEnRevision) && <Alert severity="warning" sx={{ mt: 2 }}>
      {resumen.creditoEnRevision > 0 ? `Del saldo aplicado, ${dinero(resumen.creditoEnRevision)} esta en revision. ` : ''}
      {resumen.pagosEnRevision ? 'Hay pagos registrados en revision. ' : ''}
      El pendiente mostrado esta sujeto a confirmacion.
    </Alert>}
    {resumen.aviso && <Alert severity="info" sx={{ mt: 2 }}>{resumen.aviso}</Alert>}
    {resumen.advertenciaSaldo && <Alert severity="warning" sx={{ mt: 2 }}>{resumen.advertenciaSaldo}</Alert>}
    {resumen.diferenciaCierre > 0 && <Alert severity="info" sx={{ mt: 2 }}>
      La cuota figura pagada. La diferencia de {dinero(resumen.diferenciaCierre)} entre el importe y los pagos registrados se identifica aparte; no es un credito aplicado ni un pago adicional.
    </Alert>}
  </Box>;
}
