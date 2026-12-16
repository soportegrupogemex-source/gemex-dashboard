import { useEffect } from 'react';
import { supabase } from './supabase';

// Cierra la sesión después de 24 horas sin actividad (clics, teclas, toques, scroll o mover el mouse).
// La última actividad se guarda en localStorage para que cuente igual con varias pestañas abiertas y para
// que, si alguien cierra la pestaña y vuelve horas después, la sesión guardada se cierre al abrir.
export const LIMITE_INACTIVIDAD_MS = 24 * 60 * 60 * 1000;
const CLAVE = 'gemex_ultima_actividad';
const AVISO = 'gemex_cerrada_por_inactividad';
const REVISAR_CADA_MS = 30 * 1000;
const GUARDAR_CADA_MS = 15 * 1000;
const EVENTOS = ['mousedown', 'mousemove', 'keydown', 'touchstart', 'scroll', 'click', 'wheel'];

export const olvidarActividad = () => { try { localStorage.removeItem(CLAVE); } catch (e) { /* sin almacenamiento */ } };
export const consumirAvisoInactividad = () => {
  try { const v = sessionStorage.getItem(AVISO) === '1'; sessionStorage.removeItem(AVISO); return v; } catch (e) { return false; }
};

export default function CierreInactividad() {
  useEffect(() => {
    const leer = () => { try { return Number(localStorage.getItem(CLAVE)) || 0; } catch (e) { return 0; } };
    const guardar = () => { try { localStorage.setItem(CLAVE, String(Date.now())); } catch (e) { /* sin almacenamiento */ } };
    let ultimoGuardado = 0;
    let cerrando = false;

    const cerrarSiVencio = () => {
      if (cerrando) return;
      const ultima = leer();
      if (ultima && Date.now() - ultima > LIMITE_INACTIVIDAD_MS) {
        cerrando = true;
        try { sessionStorage.setItem(AVISO, '1'); } catch (e) { /* sin almacenamiento */ }
        olvidarActividad();
        supabase.auth.signOut();
      }
    };

    // Al abrir: si no hay registro es un inicio de sesión nuevo; si hay y ya venció, se cierra.
    if (!leer()) guardar(); else cerrarSiVencio();
    if (!cerrando) { guardar(); ultimoGuardado = Date.now(); }

    const alActividad = () => {
      const ahora = Date.now();
      if (ahora - ultimoGuardado < GUARDAR_CADA_MS) return;
      // si la pestaña estuvo dormida más de 24 horas, esto ya no cuenta como actividad: se cierra
      cerrarSiVencio();
      if (cerrando) return;
      ultimoGuardado = ahora;
      guardar();
    };
    const alVolver = () => { if (document.visibilityState === 'visible') cerrarSiVencio(); };

    EVENTOS.forEach(e => window.addEventListener(e, alActividad, { passive: true, capture: true }));
    document.addEventListener('visibilitychange', alVolver);
    window.addEventListener('focus', cerrarSiVencio);
    const t = setInterval(cerrarSiVencio, REVISAR_CADA_MS);
    return () => {
      EVENTOS.forEach(e => window.removeEventListener(e, alActividad, { capture: true }));
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener('focus', cerrarSiVencio);
      clearInterval(t);
    };
  }, []);

  return null;
}
