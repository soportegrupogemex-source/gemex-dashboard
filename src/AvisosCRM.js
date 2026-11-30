import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Bell, X } from 'lucide-react';
import { supabase } from './supabase';

// Mensajes dentro del CRM (tabla avisos_crm). Se muestran mientras no se marquen como leídos: la campana
// solo aparece si hay pendientes y el panel se abre solo cuando llega uno nuevo. Se revisa cada minuto
// y al volver a la ventana.
const CADA_MS = 60000;
const cuando = (iso) => new Date(iso).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export default function AvisosCRM({ correo, onIr }) {
  const [avisos, setAvisos] = useState([]);
  const [abierto, setAbierto] = useState(false);
  const vistos = useRef(new Set());

  const cargar = useCallback(async () => {
    if (!correo) { setAvisos([]); return; }
    const { data, error } = await supabase.from('avisos_crm')
      .select('id, titulo, cuerpo, hoja, creado_en')
      .eq('correo', correo.toLowerCase()).is('leido_en', null)
      .order('creado_en', { ascending: false }).limit(50);
    if (error) return;
    const nuevos = (data || []).filter(a => !vistos.current.has(a.id));
    (data || []).forEach(a => vistos.current.add(a.id));
    setAvisos(data || []);
    if (nuevos.length > 0) setAbierto(true);
  }, [correo]);

  useEffect(() => {
    vistos.current = new Set();
    cargar();
    const t = setInterval(cargar, CADA_MS);
    window.addEventListener('focus', cargar);
    return () => { clearInterval(t); window.removeEventListener('focus', cargar); };
  }, [cargar]);

  const marcarLeidos = async (ids) => {
    const { error } = await supabase.from('avisos_crm').update({ leido_en: new Date().toISOString() }).in('id', ids);
    if (error) { alert('No se pudo marcar como leído: ' + error.message); return; }
    setAvisos(prev => prev.filter(a => !ids.includes(a.id)));
  };

  if (avisos.length === 0) return null;

  return (
    <div style={{ position: 'fixed', right: '16px', bottom: '16px', zIndex: 1500, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '10px' }}>
      {abierto && (
        <div style={{ width: 'min(360px, calc(100vw - 32px))', maxHeight: '60vh', display: 'flex', flexDirection: 'column', background: '#fff', border: '0.5px solid #ddd', borderRadius: '12px', boxShadow: '0 10px 32px rgba(0,0,0,0.18)', overflow: 'hidden' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', borderBottom: '0.5px solid #eee' }}>
            <span style={{ fontSize: '14px', fontWeight: '600', color: '#1a1a2e' }}>Avisos ({avisos.length})</span>
            <button onClick={() => setAbierto(false)} aria-label="Cerrar avisos" style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#888', padding: '2px', display: 'flex' }}><X size={18} /></button>
          </div>
          <div style={{ overflowY: 'auto' }}>
            {avisos.map(a => (
              <div key={a.id} style={{ padding: '10px 14px', borderBottom: '0.5px solid #f0f0f0' }}>
                <div style={{ fontSize: '13px', fontWeight: '600', color: '#1a1a2e' }}>{a.titulo}</div>
                <div style={{ fontSize: '13px', color: '#555', margin: '2px 0' }}>{a.cuerpo}</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
                  <span style={{ fontSize: '11px', color: '#999' }}>{cuando(a.creado_en)}</span>
                  <span style={{ display: 'flex', gap: '12px' }}>
                    {a.hoja && <button onClick={() => { onIr(a.hoja); setAbierto(false); marcarLeidos([a.id]); }} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#C0203A', fontSize: '12px', fontWeight: '600', padding: 0 }}>Ver</button>}
                    <button onClick={() => marcarLeidos([a.id])} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#666', fontSize: '12px', padding: 0 }}>Marcar leído</button>
                  </span>
                </div>
              </div>
            ))}
          </div>
          {avisos.length > 1 && (
            <button onClick={() => marcarLeidos(avisos.map(a => a.id))} style={{ border: 'none', borderTop: '0.5px solid #eee', background: '#fafafa', cursor: 'pointer', color: '#444', fontSize: '12px', padding: '10px' }}>
              Marcar todos como leídos
            </button>
          )}
        </div>
      )}
      <button onClick={() => setAbierto(o => !o)} aria-label={`Avisos pendientes: ${avisos.length}`}
        style={{ position: 'relative', width: '48px', height: '48px', borderRadius: '50%', border: 'none', background: '#6B1524', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 14px rgba(0,0,0,0.25)' }}>
        <Bell size={20} />
        <span style={{ position: 'absolute', top: '-2px', right: '-2px', minWidth: '20px', height: '20px', borderRadius: '10px', background: '#E53935', color: '#fff', fontSize: '11px', fontWeight: '700', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 5px', boxSizing: 'border-box' }}>{avisos.length}</span>
      </button>
    </div>
  );
}
