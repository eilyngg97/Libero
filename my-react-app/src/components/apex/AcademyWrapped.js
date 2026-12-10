import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Alert, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Button } from '@mui/material';
import AutoAwesomeRounded from '@mui/icons-material/AutoAwesomeRounded';
import ArrowBackRounded from '@mui/icons-material/ArrowBackRounded';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded';
import PauseRounded from '@mui/icons-material/PauseRounded';
import IosShareRounded from '@mui/icons-material/IosShareRounded';
import DownloadRounded from '@mui/icons-material/DownloadRounded';
import { toBlob } from 'html-to-image';
import { mediaUrl } from '../../utils/mediaUrl';
import './AcademyWrapped.css';

const STORIES = ['Nuestro año', 'Atletas en formación', 'Modo torneo', 'Menos trámites', 'El resumen'];
const formatNumber = (value) => new Intl.NumberFormat('es-VE').format(value);

function WrappedCard({ data, story, exporting = false }) {
  const [logoError, setLogoError] = useState(false);
  const { academia, anio, atletasActivos, torneosCreados, constanciasGeneradas, rostersDescargados } = data;
  const logo = mediaUrl(academia.logoUrl);
  const cutoff = new Date(data.generadoEn).toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit', year: 'numeric' });

  return (
    <article className={`wrapped-card wrapped-card-${story}`} data-export={exporting ? 'true' : undefined} aria-label={`${STORIES[story]} ${anio}`}>
      <div className="wrapped-orbit wrapped-orbit-one" aria-hidden="true" />
      <div className="wrapped-orbit wrapped-orbit-two" aria-hidden="true" />
      <div className="wrapped-grain" aria-hidden="true" />
      <div className="wrapped-card-content">
        <div className="wrapped-card-brand"><AutoAwesomeRounded aria-hidden="true" /><b>APEX</b><span>WRAPPED / {anio}</span></div>
        <div className="wrapped-academy">
          {logo && !logoError && <img src={logo} alt={`Logo de ${academia.nombre}`} onError={() => setLogoError(true)} crossOrigin="anonymous" />}
          <span>{academia.nombre}</span>
        </div>
        <div className="wrapped-card-main">
          {story === 0 && <>
            <p className="wrapped-kicker">LO QUE CONSTRUIMOS JUNTOS</p>
            <h2>Esto no fue<br />solo un año.<br /><em>Fue nuestro<br />año.</em></h2>
            <div className="wrapped-year" aria-hidden="true">{anio}</div>
            <p className="wrapped-card-copy">Nuestra academia.<br />Nuestra gente. Nuestra historia.</p>
          </>}
          {story === 1 && <>
            <p className="wrapped-kicker">EL TALENTO QUE NOS MUEVE</p>
            <div className="wrapped-big-number">{formatNumber(atletasActivos)}</div>
            <h2>atletas<br /><em>en formación.</em></h2>
            <p className="wrapped-card-copy">Hoy acompañamos su desarrollo<br />dentro y fuera de la cancha.</p>
            <p className="wrapped-footnote">Atletas activos de la academia al {cutoff}, sin importar su fecha de inscripción.</p>
          </>}
          {story === 2 && <>
            <p className="wrapped-kicker">MODO TORNEO: ACTIVADO ↗</p>
            <div className="wrapped-big-number">{formatNumber(torneosCreados)}</div>
            <h2>torneos<br /><em>creados.</em></h2>
            <p className="wrapped-card-copy">Registrados en APEX durante {anio}.<br />Organizar también es parte del juego.</p>
            <div className="wrapped-roster-stat">
              <b>{formatNumber(rostersDescargados)}</b>
              <div><span>rosters descargados</span><small>PDF + DOC · {anio}</small></div>
            </div>
          </>}
          {story === 3 && <>
            <p className="wrapped-kicker">LA GESTIÓN TAMBIÉN JUEGA</p>
            <h2>Menos trámites.<br /><em>Más deporte.</em></h2>
            <div className="wrapped-big-number">{formatNumber(constanciasGeneradas)}</div>
            <p className="wrapped-number-label">constancias generadas</p>
            <p className="wrapped-card-copy">Por administradores y usuarios.<br />Más tiempo para lo que nos mueve.</p>
            <span className="wrapped-sticker">DEL PAPEL A LA CANCHA ↗</span>
            <p className="wrapped-footnote">Generaciones registradas en APEX durante {anio}.</p>
          </>}
          {story === 4 && <>
            <p className="wrapped-kicker">NUESTRO AÑO, EN UNA IMAGEN</p>
            <h2>Somos<br /><em>{academia.nombre}.</em></h2>
            <div className="wrapped-summary-grid">
              <div><b>{formatNumber(atletasActivos)}</b><span>atletas en formación</span></div>
              <div><b>{formatNumber(torneosCreados)}</b><span>torneos creados</span></div>
              <div><b>{formatNumber(constanciasGeneradas)}</b><span>constancias generadas</span></div>
              <div><b>{formatNumber(rostersDescargados)}</b><span>rosters descargados</span></div>
            </div>
            <p className="wrapped-card-copy">Gracias por ser parte.<br /><strong>Lo que viene, lo jugamos juntos.</strong></p>
            <p className="wrapped-footnote">Atletas activos al corte. Torneos creados, constancias generadas y descargas de rosters registrados en APEX durante {anio}.</p>
          </>}
        </div>
        <footer className="wrapped-card-footer"><span>Datos de {anio} · corte {cutoff}</span><b>apex.com.ve</b></footer>
      </div>
    </article>
  );
}

function validateWrapped(data, year) {
  const counts = [data?.atletasActivos, data?.torneosCreados, data?.constanciasGeneradas, data?.rostersDescargados];
  if (data?.anio !== year || !data?.academia?.nombre || !Number.isFinite(Date.parse(data?.generadoEn))
    || counts.some((value) => !Number.isSafeInteger(value) || value < 0)) {
    throw new Error('El servidor devolvió un resumen anual incompleto. Intenta de nuevo.');
  }
  return data;
}

export default function AcademyWrapped() {
  const year = new Date().getUTCFullYear();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [story, setStory] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [sharing, setSharing] = useState(false);
  const [exportError, setExportError] = useState('');
  const exportRef = useRef(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError('');
    setStory(0);
    setPlaying(false);
    setFile(null);
    setExportError('');
    async function load() {
      try {
        const apiBase = (process.env.REACT_APP_API_URL || window.location.origin).replace(/\/$/, '');
        const response = await fetch(`${apiBase}/api/wrapped?anio=${year}`, {
          signal: controller.signal,
          headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` }
        });
        if (response.status === 404) throw new Error('El Wrapped aún no está disponible en este servidor. Actualiza o reinicia el backend.');
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || result.msg || 'No se pudo cargar tu Wrapped.');
        if (!controller.signal.aborted) setData(validateWrapped(result, year));
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message || 'No se pudo cargar tu Wrapped.');
      }
    }
    load();
    return () => controller.abort();
  }, [year, attempt]);

  useEffect(() => {
    if (!playing || !data || preparing || file) return undefined;
    const timer = setTimeout(() => {
      if (story === STORIES.length - 1) setPlaying(false);
      else setStory((value) => value + 1);
    }, 6500);
    return () => clearTimeout(timer);
  }, [playing, story, data, preparing, file]);

  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (reduceMotion) setPlaying(false);
  }, [reduceMotion]);

  function goTo(index) {
    setStory(index);
    setPlaying(false);
    setExportError('');
  }

  async function prepareImage() {
    setPreparing(true);
    setPlaying(false);
    setExportError('');
    try {
      const node = exportRef.current;
      if (!node) throw new Error('La historia todavía no está lista.');
      await Promise.all(Array.from(node.querySelectorAll('img')).map((image) => image.decode()));
      const blob = await toBlob(node, { width: 360, height: 640, pixelRatio: 3, cacheBust: true, skipFonts: true });
      if (!blob) throw new Error('No se pudo generar la imagen. Intenta de nuevo.');
      setFile(new File([blob], `apex-wrapped-${year}-${story + 1}.png`, { type: 'image/png' }));
    } catch (err) {
      setExportError(err.message || 'No se pudo preparar la imagen para compartir.');
    } finally {
      setPreparing(false);
    }
  }

  function downloadImage() {
    const link = document.createElement('a');
    link.href = previewUrl;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async function shareImage() {
    setSharing(true);
    setExportError('');
    try {
      await navigator.share({ files: [file], title: `Nuestro APEX Wrapped ${year}` });
    } catch (err) {
      if (err.name !== 'AbortError') setExportError('No se pudo compartir. Descarga la imagen y súbela a tu estado de WhatsApp.');
    } finally {
      setSharing(false);
    }
  }

  const hasData = data && (data.atletasActivos > 0 || data.torneosCreados > 0 || data.constanciasGeneradas > 0 || data.rostersDescargados > 0);
  const canShare = file && typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });

  return (
    <section className="academy-wrapped" aria-labelledby="academy-wrapped-title">
      <header className="wrapped-heading">
        <div><p className="wrapped-eyebrow"><AutoAwesomeRounded /> LA TEMPORADA MERECE SU MOMENTO</p><h1 id="academy-wrapped-title">Tu academia.<br /><span>En modo Wrapped.</span></h1><p>No son solo números. Es todo lo que construyeron juntos.</p></div>
      </header>
      {error ? <div className="wrapped-state" role="alert"><h2>No pudimos abrir tu año</h2><p>{error}</p><button className="wrapped-button" onClick={() => setAttempt((value) => value + 1)}>Reintentar</button></div>
        : !data ? <div className="wrapped-state" role="status"><CircularProgress color="inherit" /><p>Reuniendo la historia de tu academia…</p></div>
          : !hasData ? <div className="wrapped-state"><AutoAwesomeRounded /><h2>Este año aún espera su historia</h2><p>No hay atletas activos actualmente ni torneos creados, constancias generadas o descargas de rosters registrados en {year}. Tu Wrapped estará disponible cuando haya actividad registrada.</p></div>
            : <div className="wrapped-layout">
              <aside className="wrapped-sidebar">
                <span className="wrapped-live-label"><i /> DATOS REALES · {data.academia.nombre}</span>
                <h2>Un año que vale<br />la pena contar.</h2>
                <p>Cinco historias. Un equipo.<br />Dale play y vuelve a vivirlo.</p>
                <nav aria-label="Historias del Wrapped" className="wrapped-story-list">
                  {STORIES.map((title, index) => <button key={title} aria-current={story === index ? 'step' : undefined} disabled={preparing} onClick={() => goTo(index)}><span>0{index + 1}</span>{title}<ArrowForwardRounded aria-hidden="true" /></button>)}
                </nav>
                <div className="wrapped-share-note"><IosShareRounded /><div><b>De APEX a tu estado</b><p>Prepara cada historia como imagen vertical 1080 × 1920. Compártela desde tu teléfono o descárgala para WhatsApp.</p></div></div>
                <p className="wrapped-source-note">Toda la academia, sin filtro de sede. Atletas activos actualmente, sin importar cuándo se inscribieron. Solo cifras agregadas: sin datos personales ni financieros. Los torneos se cuentan por creación, no por partidos jugados.</p>
              </aside>
              <div className="wrapped-player">
                <div className="wrapped-progress" aria-label={`Historia ${story + 1} de ${STORIES.length}`}>
                  {STORIES.map((title, index) => <span key={title} className={index < story ? 'is-complete' : ''}><i key={`${story}-${playing}`} className={index === story ? (playing && !reduceMotion ? 'is-playing' : 'is-current') : ''} /></span>)}
                </div>
                <div className="wrapped-stage" tabIndex={0} aria-label="Visor de historias. Usa las flechas izquierda y derecha para navegar." onKeyDown={(event) => {
                  if (event.target !== event.currentTarget || preparing) return;
                  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                    event.preventDefault();
                    goTo(Math.max(0, Math.min(STORIES.length - 1, story + (event.key === 'ArrowRight' ? 1 : -1))));
                  }
                }}>
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div key={`${year}-${story}`} className="wrapped-motion" initial={reduceMotion ? false : { opacity: 0, scale: 0.96, y: 18 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={reduceMotion ? { opacity: 1 } : { opacity: 0, scale: 1.025, y: -12 }} transition={{ duration: reduceMotion ? 0 : 0.3 }}>
                      <WrappedCard data={data} story={story} />
                    </motion.div>
                  </AnimatePresence>
                </div>
                <div className="wrapped-player-controls">
                  <button aria-label="Historia anterior" disabled={story === 0 || preparing} onClick={() => goTo(story - 1)}><ArrowBackRounded /></button>
                  <button aria-label={playing ? 'Pausar historias' : 'Reproducir historias'} disabled={preparing} onClick={() => { if (!playing && story === STORIES.length - 1) setStory(0); setPlaying(!playing); }}>{playing ? <PauseRounded /> : <PlayArrowRounded />}</button>
                  <span aria-live={playing ? 'off' : 'polite'}>{String(story + 1).padStart(2, '0')} / 05</span>
                  <button aria-label="Historia siguiente" disabled={story === STORIES.length - 1 || preparing} onClick={() => goTo(story + 1)}><ArrowForwardRounded /></button>
                </div>
                <button className="wrapped-button wrapped-export-button" disabled={preparing} onClick={prepareImage}>{preparing ? <CircularProgress size={18} color="inherit" /> : <IosShareRounded />}{preparing ? 'Preparando imagen…' : 'Preparar para WhatsApp'}</button>
                <span className="wrapped-export-hint">Esta historia · PNG · 9:16 · sin controles</span>
                {exportError && !file && <Alert severity="error">{exportError}</Alert>}
              </div>
              <div className="wrapped-export-stage" aria-hidden="true"><div ref={exportRef} className="wrapped-export-canvas"><WrappedCard data={data} story={story} exporting /></div></div>
            </div>}
      <Dialog open={Boolean(file)} onClose={sharing ? undefined : () => setFile(null)} maxWidth="xs" fullWidth
        aria-labelledby="wrapped-share-title" aria-describedby="wrapped-share-description"
        PaperProps={{ className: 'wrapped-share-dialog' }}>
        <DialogTitle id="wrapped-share-heading" component="div" className="wrapped-share-heading">
          <span className="wrapped-share-eyebrow"><AutoAwesomeRounded aria-hidden="true" /> APEX WRAPPED</span>
          <h2 id="wrapped-share-title">Tu año merece <span>compartirse.</span></h2>
          <p id="wrapped-share-description">Lleva el orgullo de tu academia a tu estado.</p>
        </DialogTitle>
        <DialogContent className="wrapped-share-content">
          <div className="wrapped-share-preview">
            {previewUrl && <img className="wrapped-export-preview" src={previewUrl} alt="Historia preparada para compartir" />}
            <span>1080 × 1920 · PNG · LISTA PARA TU ESTADO</span>
          </div>
          <p className="wrapped-share-instructions">En WhatsApp, elige <strong>Mi estado</strong>. Si no aparece, descarga la imagen y súbela desde <strong>Novedades → Mi estado</strong>.</p>
          {exportError && <Alert severity="error">{exportError}</Alert>}
        </DialogContent>
        <DialogActions className={`wrapped-share-actions${canShare ? '' : ' is-download-only'}`} disableSpacing>
          {canShare && <Button className="wrapped-share-primary" disabled={sharing} startIcon={<IosShareRounded />} onClick={shareImage}>Compartir imagen</Button>}
          <Button className={canShare ? 'wrapped-share-secondary' : 'wrapped-share-primary'} disabled={!previewUrl || sharing} startIcon={<DownloadRounded />} onClick={downloadImage}>Descargar</Button>
          <Button className="wrapped-share-close" disabled={sharing} onClick={() => setFile(null)}>Cerrar</Button>
        </DialogActions>
      </Dialog>
    </section>
  );
}
