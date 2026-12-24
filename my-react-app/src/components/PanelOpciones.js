import React, { useEffect, useState } from 'react';
import { useSede } from '../context/SedeContext';
import { useNavigate } from 'react-router-dom';
import { Box, Typography, Grid, IconButton, Select, MenuItem, Button, Tooltip } from '@mui/material';
import SchoolIcon from '@mui/icons-material/School';
import AssignmentTurnedInIcon from '@mui/icons-material/AssignmentTurnedIn';
import HowToRegRoundedIcon from '@mui/icons-material/HowToRegRounded';
import PaymentsIcon from '@mui/icons-material/Payments';
import AddShoppingCartIcon from '@mui/icons-material/AddShoppingCart';
import LocationOnIcon from '@mui/icons-material/LocationOn';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import { hasPermission } from '../utils/permissions';

function PanelOpciones() {
    const navigate = useNavigate();
    const { sedeSeleccionada, setSedeSeleccionada } = useSede();
    const [sedes, setSedes] = useState([]);
    const TODAS_SEDES_VALUE = '__all_sedes__';
    const canViewAlumnos = hasPermission('alumnos.view');
    const canViewInscripciones = hasPermission('mensualidades.view');
    const canViewMensualidades = hasPermission('mensualidades.view');
    const canViewSolicitudesUniformes = hasPermission('solicitudes_uniformes.view');
    const canViewAsistencias = hasPermission('asistencias.view');

    useEffect(() => {
        const fetchSedes = async () => {
            try {
                const res = await fetch(`${process.env.REACT_APP_API_URL}/api/sedes`);
                const data = await res.json();
                if (res.ok && Array.isArray(data)) setSedes(data);
                else setSedes([]);
            } catch {
                setSedes([]);
            }
        };
        fetchSedes();
    }, []);

    const handleSedeChange = (event) => {
        const { value } = event.target;
        if (value === TODAS_SEDES_VALUE) {
            setSedeSeleccionada(null);
            return;
        }
        const selected = sedes.find((sede) => sede._id === value);
        if (selected) setSedeSeleccionada(selected);
    };

    const handleInscripcionesClick = () => {
        navigate('/inscripciones');
    };
        return (
            <Box maxWidth={1200} mx="auto" mt={2}>
                {(sedeSeleccionada || sedes.length > 0) && (
                    <Box
                        sx={{
                            mb: 2,
                            border: '1px solid #cfcfcf',
                            bgcolor: '#ffffff',
                            borderRadius: 3,
                            px: 2,
                            py: 1.5,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 1.5
                        }}
                    >
                        <LocationOnIcon sx={{ color: '#ff7a00' }} />
                        <Typography sx={{ color: '#4a4a4a', fontWeight: 700 }}>
                            Sede actual:
                        </Typography>
                        <Select
                            size="small"
                            value={sedeSeleccionada?._id || TODAS_SEDES_VALUE}
                            onChange={handleSedeChange}
                            displayEmpty
                            sx={{
                                minWidth: 180,
                                fontWeight: 800,
                                color: '#ff7a00',
                                '& .MuiOutlinedInput-notchedOutline': { borderColor: '#e2e8f0' },
                                '& .MuiSelect-select': { py: 0.5 }
                            }}
                        >
                            <MenuItem value={TODAS_SEDES_VALUE}>Todas las sedes</MenuItem>
                            {sedes.map((sede) => (
                                <MenuItem key={sede._id} value={sede._id}>
                                    {sede.nombre}
                                </MenuItem>
                            ))}
                        </Select>
                    </Box>
                )}
                <Grid container spacing={2.5} mt={1} justifyContent="center">
                    {canViewAlumnos && (
                    <Grid item size={{ xs: 12, sm: 6, md: 3 }}>
                        <Box sx={{
                            borderRadius: 3,
                            minWidth: 160,
                            minHeight: 200,
                            boxShadow: 4,
                            background: 'linear-gradient(135deg, #16c1de 0%, #0f8aa7 100%)',
                            color: 'white',
                            p: 2,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'flex-start',
                            justifyContent: 'space-between',
                            position: 'relative',
                            overflow: 'hidden',
                            cursor: 'pointer',
                            transition: 'transform 0.2s',
                            '& > *:not(.bg-icon)': { position: 'relative', zIndex: 1 },
                            '&:hover': { transform: 'scale(1.04)' }
                        }} onClick={() => navigate('/tabla-alumnos')}>
                            <IconButton sx={{ bgcolor: 'rgba(255,255,255,0.2)', mb: 1 }}>
                                <SchoolIcon sx={{ fontSize: 32, color: 'white' }} />
                            </IconButton>
                            <Typography variant="h6" sx={{ fontWeight: 700 }}>Alumnos</Typography>
                            <Typography variant="body2">Gestión de alumnos</Typography>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                Ver listado →
                            </Typography>
                            <SchoolIcon
                                className="bg-icon"
                                sx={{
                                    position: 'absolute',
                                    top: 12,
                                    right: 12,
                                    fontSize: 96,
                                    opacity: 0.16,
                                    color: 'white'
                                }}
                            />
                        </Box>
                    </Grid>
                    )}
                    {canViewMensualidades && (
                    <Grid item size={{ xs: 12, sm: 6, md: 3 }}>
                        <Box sx={{
                            borderRadius: 3,
                            minWidth: 160,
                            minHeight: 200,
                            boxShadow: 4,
                            background: 'linear-gradient(135deg, #ff8a00 0%, #ff6a00 100%)',
                            color: 'white',
                            p: 2,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'flex-start',
                            justifyContent: 'space-between',
                            position: 'relative',
                            overflow: 'hidden',
                            cursor: 'pointer',
                            transition: 'transform 0.2s',
                            '& > *:not(.bg-icon)': { position: 'relative', zIndex: 1 },
                            '&:hover': { transform: 'scale(1.04)' }
                        }} onClick={() => navigate('/mensualidades')}>
                            <IconButton sx={{ bgcolor: 'rgba(255,255,255,0.2)', mb: 1 }}>
                                <PaymentsIcon sx={{ fontSize: 32, color: 'white' }} />
                            </IconButton>
                            <Typography variant="h6" sx={{ fontWeight: 700 }}>Pagos de mensualidades</Typography>
                            <Typography variant="body2">Gestión de pagos</Typography>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                Ver finanzas →
                            </Typography>
                            <PaymentsIcon
                                className="bg-icon"
                                sx={{
                                    position: 'absolute',
                                    top: 12,
                                    right: 12,
                                    fontSize: 96,
                                    opacity: 0.16,
                                    color: 'white'
                                }}
                            />
                        </Box>
                    </Grid>
                    )}
                    {canViewAsistencias && (
                    <Grid item size={{ xs: 12, sm: 6, md: 3 }}>
                        <Tooltip
                            describeChild
                            title={!sedeSeleccionada?._id ? 'Para consultar las asistencias, elige una sede específica en el filtro superior.' : ''}
                        >
                            <Box
                                component="span"
                                role={!sedeSeleccionada?._id ? 'group' : undefined}
                                aria-label={!sedeSeleccionada?._id ? 'Asistencias no disponible' : undefined}
                                tabIndex={!sedeSeleccionada?._id ? 0 : undefined}
                                sx={{ display: 'block' }}
                            >
                                <Button
                                    onClick={() => navigate('/asistencias')}
                                    disabled={!sedeSeleccionada?._id}
                                    sx={{ width: '100%', minHeight: theme => `calc(200px + ${theme.spacing(4)})`, p: 2, borderRadius: 3, boxShadow: 4, background: 'linear-gradient(135deg, #302b73 0%, #201d58 100%)', color: '#fff', textTransform: 'none', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'space-between', textAlign: 'left', position: 'relative', overflow: 'hidden', transition: 'transform 0.2s', '& > *:not(.bg-icon)': { position: 'relative', zIndex: 1 }, '&:hover': { transform: 'scale(1.04)' }, '&.Mui-disabled': { background: '#e8e8ed', color: '#71717e' } }}
                                >
                                    <Box component="span" sx={{ bgcolor: 'rgba(255,255,255,0.2)', borderRadius: '50%', p: 1, mb: 1, display: 'grid', placeItems: 'center' }}><HowToRegRoundedIcon sx={{ fontSize: 32 }} /></Box>
                                    <Typography component="span" variant="h6" sx={{ fontWeight: 700 }}>Asistencias</Typography>
                                    <Typography component="span" variant="body2">{sedeSeleccionada?._id ? 'Sesiones de entrenamiento' : 'Elige una sede en el filtro'}</Typography>
                                    <Typography component="span" variant="body2" sx={{ fontWeight: 600 }}>Ver asistencias →</Typography>
                                    <HowToRegRoundedIcon className="bg-icon" sx={{ position: 'absolute', top: 12, right: 12, fontSize: 96, opacity: 0.16 }} />
                                </Button>
                            </Box>
                        </Tooltip>
                    </Grid>
                    )}
                    {canViewMensualidades && (
                    <Grid size={{ xs: 12, sm: 6, md: 3 }} sx={{ display: 'flex', flexDirection: 'column' }}>
                        <Box
                            component="button"
                            type="button"
                            onClick={() => navigate('/billeteras')}
                            sx={{
                                boxSizing: 'content-box',
                                flex: 1,
                                border: 0,
                                textAlign: 'left',
                                fontFamily: 'inherit',
                                borderRadius: 3,
                                minWidth: 160,
                                minHeight: 200,
                                boxShadow: 4,
                                background: 'linear-gradient(135deg, #0d9488 0%, #0f766e 100%)',
                                color: 'white',
                                p: 2,
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'flex-start',
                                justifyContent: 'space-between',
                                position: 'relative',
                                overflow: 'hidden',
                                cursor: 'pointer',
                                transition: 'transform 0.2s',
                                '& > *:not(.bg-icon)': { position: 'relative', zIndex: 1 },
                                '&:hover': { transform: 'scale(1.04)' }
                            }}
                        >
                            <Box component="span" sx={{ display: 'inline-flex', bgcolor: 'rgba(255,255,255,0.2)', borderRadius: '50%', p: 1, mb: 1 }}>
                                <AccountBalanceWalletOutlinedIcon sx={{ fontSize: 32, color: 'white' }} />
                            </Box>
                            <Typography variant="h6" sx={{ fontWeight: 700 }}>Billeteras / Saldos a favor</Typography>
                            <Typography variant="body2">Saldo por alumno</Typography>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>Ver billeteras →</Typography>
                            <AccountBalanceWalletOutlinedIcon
                                className="bg-icon"
                                sx={{
                                    position: 'absolute',
                                    top: 12,
                                    right: 12,
                                    fontSize: 96,
                                    opacity: 0.16,
                                    color: 'white'
                                }}
                            />
                        </Box>
                    </Grid>
                    )}
                    {canViewSolicitudesUniformes && (
                    <Grid item size={{ xs: 12, sm: 6, md: 3 }}>
                        <Box sx={{
                            borderRadius: 3,
                            minWidth: 160,
                            minHeight: 200,
                            boxShadow: 4,
                            background: 'linear-gradient(135deg, #7b5cff 0%, #5a34d6 100%)',
                            color: 'white',
                            p: 2,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'flex-start',
                            justifyContent: 'space-between',
                            position: 'relative',
                            overflow: 'hidden',
                            cursor: 'pointer',
                            transition: 'transform 0.2s',
                            '& > *:not(.bg-icon)': { position: 'relative', zIndex: 1 },
                            '&:hover': { transform: 'scale(1.04)' }
                        }} onClick={() => navigate('/listado-solicitudes-uniformes')}>
                            <IconButton sx={{ bgcolor: 'rgba(255,255,255,0.2)', mb: 1 }}>
                                <AddShoppingCartIcon sx={{ fontSize: 32, color: 'white' }} />
                            </IconButton>
                            <Typography variant="h6" sx={{ fontWeight: 700 }}>Solicitudes Uniforme</Typography>
                            <Typography variant="body2">Pedidos y pedidos</Typography>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                Revisar solicitudes →
                            </Typography>
                            <AddShoppingCartIcon
                                className="bg-icon"
                                sx={{
                                    position: 'absolute',
                                    top: 12,
                                    right: 12,
                                    fontSize: 96,
                                    opacity: 0.16,
                                    color: 'white'
                                }}
                            />
                        </Box>
                    </Grid>
                    )}
                    {canViewInscripciones && (
                    <Grid item size={{ xs: 12, sm: 6, md: 3 }}>
                        <Box sx={{
                            borderRadius: 3,
                            minWidth: 160,
                            minHeight: 200,
                            boxShadow: 4,
                            background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                            color: 'white',
                            p: 2,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'flex-start',
                            justifyContent: 'space-between',
                            position: 'relative',
                            overflow: 'hidden',
                            cursor: 'pointer',
                            transition: 'transform 0.2s',
                            '& > *:not(.bg-icon)': { position: 'relative', zIndex: 1 },
                            '&:hover': { transform: 'scale(1.04)' }
                        }} onClick={handleInscripcionesClick}>
                            <IconButton sx={{ bgcolor: 'rgba(255,255,255,0.2)', mb: 1 }}>
                                <AssignmentTurnedInIcon sx={{ fontSize: 32, color: 'white' }} />
                            </IconButton>
                            <Typography variant="h6" sx={{ fontWeight: 700 }}>Pagos de inscripciones</Typography>
                            <Typography variant="body2">Gestion de inscripciones</Typography>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                Ver modulo →
                            </Typography>
                            <AssignmentTurnedInIcon
                                className="bg-icon"
                                sx={{
                                    position: 'absolute',
                                    top: 12,
                                    right: 12,
                                    fontSize: 96,
                                    opacity: 0.16,
                                    color: 'white'
                                }}
                            />
                        </Box>
                    </Grid>
                    )}
                    {!canViewAlumnos && !canViewInscripciones && !canViewMensualidades && !canViewSolicitudesUniformes && !canViewAsistencias && (
                    <Grid item xs={12}>
                        <Box sx={{ border: '1px solid #e2e8f0', borderRadius: 3, p: 2, bgcolor: '#fff' }}>
                            <Typography sx={{ fontWeight: 800, color: '#0f172a', mb: 0.6 }}>
                                Sin modulos operativos habilitados
                            </Typography>
                            <Typography sx={{ color: '#64748b' }}>
                                Este rol no tiene acceso a alumnos, inscripciones, mensualidades ni solicitudes de uniformes.
                            </Typography>
                        </Box>
                    </Grid>
                    )}
                </Grid>
            </Box>
        );
}

export default PanelOpciones;