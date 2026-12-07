import { useEffect, useState } from 'react';

// Aviso de versión nueva: el CRM es una sola página y no se recarga solo, así que quien lo tiene abierto
// (pestaña o app en el celular) se queda con la versión vieja después de publicar. Cada pocos minutos, y al
// volver a la pestaña, se compara el archivo principal que sirve el sitio con el que está cargado.
const CADA_MS = 5 * 60 * 1000;
const RE_MAIN = /static\/js\/main\.[a-z0-9]+\.js/;

const mainCargado = () => {
  const s = [...document.scripts].map(x => x.src).find(src => RE_MAIN.test(src));
  return s ? s.match(RE_MAIN)[0] : null;
};

export default function AvisoVersion() {
  const [nueva, setNueva] = useState(false);

  useEffect(() => {
    const actual = mainCargado();
    if (!actual) return undefined; // en desarrollo no hay archivo con huella
    let vivo = true;
    const revisar = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const html = await fetch(`/?v=${Date.now()}`, { cache: 'no-store' }).then(r => (r.ok ? r.text() : ''));
        const enSitio = (html.match(RE_MAIN) || [])[0];
        if (vivo && enSitio && enSitio !== actual) setNueva(true);
      } catch (e) { /* sin conexión: se vuelve a intentar después */ }
    };
    const t = setInterval(revisar, CADA_MS);
    document.addEventListener('visibilitychange', revisar);
    window.addEventListener('focus', revisar);
    return () => { vivo = false; clearInterval(t); document.removeEventListener('visibilitychange', revisar); window.removeEventListener('focus', revisar); };
  }, []);

  if (!nueva) return null;
  return (
    <div role="status" style={{
      position: 'fixed', left: '50%', bottom: 'calc(16px + env(safe-area-inset-bottom, 0px))', transform: 'translateX(-50%)', zIndex: 10000,
      background: '#1a1a2e', color: '#fff', borderRadius: 12, padding: '10px 12px 10px 16px', display: 'flex', alignItems: 'center', gap: 12,
      boxShadow: '0 6px 24px rgba(0,0,0,0.25)', fontSize: 13, maxWidth: 'calc(100vw - 24px)',
    }}>
      <span>Hay una versión nueva del CRM.</span>
      <button onClick={() => window.location.reload()} style={{ background: '#fff', color: '#1a1a2e', border: 'none', borderRadius: 8, padding: '7px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>Actualizar</button>
      <button onClick={() => setNueva(false)} aria-label="Cerrar aviso" style={{ background: 'none', color: 'rgba(255,255,255,0.7)', border: 'none', fontSize: 12, cursor: 'pointer', padding: '4px 6px' }}>Después</button>
    </div>
  );
}
