import React from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';

export default function UnsavedChangesDialog({ open, busy, saving, error, onCancel, onDiscard, onSave }) {
  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onCancel}
      fullWidth
      maxWidth="xs"
      aria-labelledby="cambios-pendientes-titulo"
      aria-describedby="cambios-pendientes-descripcion"
      PaperProps={{ sx: {
        borderRadius: 4, m: 2, width: 'calc(100% - 32px)', overflow: 'hidden',
        boxShadow: '0 24px 64px rgba(15, 23, 42, 0.24)'
      } }}
    >
      <DialogTitle component="div" sx={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        gap: 1.5, px: 2.5, pt: 2.5, pb: 1.5
      }}>
        <Typography component="h2" id="cambios-pendientes-titulo" sx={{
          fontSize: 20, fontWeight: 800, color: '#0f172a', lineHeight: 1.3
        }}>
          Cambios sin guardar
        </Typography>
        <IconButton
          aria-label="Cerrar y seguir editando"
          disabled={busy}
          onClick={onCancel}
          sx={{
            width: 40, height: 40, flexShrink: 0, bgcolor: '#f1f5f9', color: '#64748b',
            '&:hover': { bgcolor: '#e2e8f0', color: '#0f172a' }
          }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>
      <DialogContent sx={{ px: 2.5, pb: 2.5 }}>
        <Typography id="cambios-pendientes-descripcion" sx={{ color: '#64748b', fontSize: 15, lineHeight: 1.7 }}>
          {busy
            ? 'Espera a que termine el guardado antes de salir.'
            : 'Si sales ahora, perderás los cambios pendientes. Puedes guardarlos antes de continuar.'}
        </Typography>
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions disableSpacing sx={{
        display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)',
        gap: 1.5, px: 2.5, py: 2, bgcolor: '#f8fafc', borderTop: '1px solid #e2e8f0'
      }}>
        <Button
          variant="outlined"
          disabled={busy}
          onClick={onDiscard}
          sx={{
            minHeight: 44, px: 1, borderRadius: 2, textTransform: 'none', fontSize: 13,
            fontWeight: 700, color: '#475569', borderColor: '#cbd5e1',
            '&:hover': { borderColor: '#94a3b8', bgcolor: '#f1f5f9' }
          }}
        >
          Salir sin guardar
        </Button>
        <Button
          variant="contained"
          disabled={busy}
          disableElevation
          sx={{
            minHeight: 44, px: 1, borderRadius: 2, textTransform: 'none', fontWeight: 700,
            bgcolor: '#171b4b', '&:hover': { bgcolor: '#242960' }
          }}
          onClick={onSave}
        >
          {saving ? 'Guardando...' : 'Guardar'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
