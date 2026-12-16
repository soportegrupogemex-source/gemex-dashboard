import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { supabase } from './supabase';
import { usePuede } from './PermisosContext';
import { enviarPush } from './enviarPush';
import { traerTodo, useIsMobile, $, btn, inp } from './ObraTorres';

// Programa de obra — replica el Excel de cada torre (ARRAYANES 2 EDIF. TORRE L):
//  - Un frente (Torre L) se trabaja por ETAPA (Cimentación, Planta Baja...).
//  - Cada etapa tiene partidas en 5 categorías (hojas del Excel): mano de obra, materiales,
//    subcontratos, maquinaria e indirectos, con unidad, precio y cantidad (= presupuesto).
//  - La ejecución se captura por semana (unidades y, si cambió, el precio real).
//  - La etapa pasa de "por abrir" a "abierta" (se congela su tope) y luego "cerrada".
//    Con la etapa abierta no se puede pasar del tope: más presupuesto es una ampliación que
//    solo autoriza el Gerente de Construcción (reglas en la base de datos: scripts/programa_obra.sql).

const CATEGORIAS = [
  { id: 'mano_obra', label: 'Mano de obra' },
  { id: 'materiales', label: 'Materiales' },
  { id: 'subcontratos', label: 'Subcontratos' },
  { id: 'maquinaria', label: 'Maquinaria' },
  { id: 'indirectos', label: 'Indirectos' },
];
const ESTATUS = {
  presupuesto: { txt: 'Por abrir', color: '#B45309', fondo: '#FFF4E5' },
  abierta: { txt: 'Abierta', color: '#27500A', fondo: '#EAF3DE' },
  cerrada: { txt: 'Cerrada', color: '#475569', fondo: '#EEF2F6' },
};
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fechaCorta = (s) => { if (!s) return ''; const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return `${d} ${MESES[m - 1]} ${String(y).slice(2)}`; };
const sumaDias = (s, n) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); const f = new Date(y, m - 1, d + n); return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`; };
const trozos = (arr, n) => { const r = []; for (let i = 0; i < arr.length; i += n) r.push(arr.slice(i, i + n)); return r; };
const fechaHora = (ts) => { if (!ts) return ''; const f = new Date(ts); return `${f.getDate()} ${MESES[f.getMonth()]} ${f.getFullYear()} ${String(f.getHours()).padStart(2, '0')}:${String(f.getMinutes()).padStart(2, '0')}`; };
const Testigo = ({ por, en, claro }) => (por ? <div style={{ fontSize: 11, color: claro ? 'rgba(255,255,255,0.75)' : '#888', fontWeight: 400 }}>Última actualización: {por} · {fechaHora(en)}</div> : null);
const fmtN = (n) => Number(n || 0).toLocaleString('es-MX', { maximumFractionDigits: 2 });
const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const pct = (a, b) => (Number(b) > 0 ? Math.round((Number(a) / Number(b)) * 1000) / 10 : 0);

async function correosDeRoles(roles) {
  const { data } = await supabase.from('agentes').select('correo').in('rol', roles).eq('activo', true);
  return (data || []).map(a => a.correo).filter(Boolean);
}

function Chip({ estatus }) {
  const s = ESTATUS[estatus] || ESTATUS.presupuesto;
  return <span style={{ fontSize: 11, padding: '2px 10px', borderRadius: 20, background: s.fondo, color: s.color, fontWeight: 600, whiteSpace: 'nowrap' }}>{s.txt}</span>;
}

// Celda editable: guarda al salir del campo (o con Enter). Si la base rechaza el cambio, regresa al valor anterior.
// Cantidades, precios y unidades admiten hasta 8 decimales.
const DEC = 1e8;
const a8 = (n) => Math.round(n * DEC) / DEC;
function Celda({ valor, onGuardar, numero = false, disabled = false, ancho = 74, placeholder = '', alinear = 'right', title }) {
  const mostrar = (v) => (numero && v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? String(a8(Number(v))) : (v ?? ''));
  const [t, setT] = useState(mostrar(valor));
  useEffect(() => { setT(mostrar(valor)); }, [valor]); // eslint-disable-line react-hooks/exhaustive-deps
  const confirmar = async () => {
    const limpio = String(t).trim();
    if (numero) {
      const crudo = limpio === '' ? null : Number(limpio.replace(/,/g, ''));
      const n = crudo === null || !Number.isFinite(crudo) ? crudo : a8(crudo);
      if (limpio !== '' && !Number.isFinite(n)) { setT(mostrar(valor)); return; }
      const antes = valor === null || valor === undefined || valor === '' ? null : Number(valor);
      if (n === antes || (n !== null && antes !== null && Math.abs(n - antes) < 0.5 / DEC)) return;
      const ok = await onGuardar(n);
      if (ok === false) setT(mostrar(valor));
    } else {
      if (limpio === String(valor ?? '')) return;
      const ok = await onGuardar(limpio);
      if (ok === false) setT(valor ?? '');
    }
  };
  return (
    <input value={t} disabled={disabled} placeholder={placeholder} title={title || (numero && t !== '' ? String(t) : undefined)}
      inputMode={numero ? 'decimal' : undefined}
      onChange={e => setT(e.target.value)} onBlur={confirmar}
      onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { setT(mostrar(valor)); e.target.blur(); } }}
      style={{ ...inp, width: ancho, textAlign: alinear, padding: '4px 6px', background: disabled ? 'transparent' : '#FFFBEA', border: disabled ? '0.5px solid transparent' : '0.5px solid #E5DDB0' }} />
  );
}

// ---------------------------------------------------------------- Lista de frentes
function ModalFrente({ onCerrar, onCreado }) {
  const [desarrollos, setDesarrollos] = useState([]);
  const [f, setF] = useState({ nombre: '', desarrollo_id: '', etapa_desarrollo: '', lugar: '', viviendas: '' });
  const [guardando, setGuardando] = useState(false);
  useEffect(() => { supabase.from('desarrollos').select('id, nombre, ciudad').order('nombre').then(({ data }) => setDesarrollos(data || [])); }, []);
  const guardar = async () => {
    if (!f.nombre.trim()) { alert('Escribe el nombre del frente (por ejemplo Torre M)'); return; }
    setGuardando(true);
    const { data: { user } } = await supabase.auth.getUser();
    const { data, error } = await supabase.from('prog_frentes').insert({
      nombre: f.nombre.trim(), desarrollo_id: f.desarrollo_id || null, etapa_desarrollo: f.etapa_desarrollo.trim() || null,
      lugar: f.lugar.trim() || null, viviendas: f.viviendas === '' ? null : Number(f.viviendas), creado_por: user?.email || null,
    }).select().single();
    setGuardando(false);
    if (error) { alert('No se pudo crear: ' + error.message); return; }
    onCreado(data);
  };
  const campo = (k, label, props = {}) => (
    <div style={{ marginBottom: 10 }}>
      <label style={{ fontSize: 12, color: '#555', display: 'block', marginBottom: 4 }}>{label}</label>
      <input value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} {...props} style={{ ...inp, width: '100%', padding: '8px 10px' }} />
    </div>
  );
  return (
    <div onClick={onCerrar} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 14, padding: 20, width: '100%', maxWidth: 420 }}>
        <div style={{ fontSize: 16, fontWeight: 700, color: '#1a1a2e', marginBottom: 12 }}>Nuevo frente</div>
        {campo('nombre', 'Nombre (Torre M, Manzana 3...)', { placeholder: 'Torre M' })}
        <div style={{ marginBottom: 10 }}>
          <label style={{ fontSize: 12, color: '#555', display: 'block', marginBottom: 4 }}>Desarrollo</label>
          <select value={f.desarrollo_id} onChange={e => setF({ ...f, desarrollo_id: e.target.value })} style={{ ...inp, width: '100%', padding: '8px 10px' }}>
            <option value=''>Sin asignar</option>
            {desarrollos.map(d => <option key={d.id} value={d.id}>{d.nombre}</option>)}
          </select>
        </div>
        {campo('etapa_desarrollo', 'Etapa del desarrollo', { placeholder: 'Etapa 2' })}
        {campo('lugar', 'Lugar', { placeholder: 'Tlaquepaque, Jalisco' })}
        {campo('viviendas', 'Viviendas', { type: 'number', min: 0 })}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
          <button onClick={onCerrar} style={btn}>Cancelar</button>
          <button onClick={guardar} disabled={guardando} style={{ ...btn, background: '#1a1a2e', color: '#fff', border: 'none' }}>{guardando ? 'Creando...' : 'Crear frente'}</button>
        </div>
      </div>
    </div>
  );
}

function ListaFrentes({ onAbrir }) {
  const puede = usePuede();
  const [frentes, setFrentes] = useState(null);
  const [datos, setDatos] = useState({ etapas: [], partidas: [], ejec: [], cargos: [] });
  const [error, setError] = useState('');
  const [nuevo, setNuevo] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const [fr, et, pa] = await Promise.all([
        supabase.from('prog_frentes').select('*, desarrollos(nombre)').order('created_at'),
        traerTodo(() => supabase.from('prog_etapas').select('id, frente_id, estatus').order('id')),
        traerTodo(() => supabase.from('prog_partidas').select('id, etapa_id, cantidad, precio').order('id')),
      ]);
      if (fr.error) throw fr.error;
      let ejec = [];
      for (const lote of trozos(pa.map(p => p.id), 120)) ejec = ejec.concat(await traerTodo(() => supabase.from('prog_ejecucion').select('partida_id, unidades, precio').in('partida_id', lote).order('id')));
      const cargos = await traerTodo(() => supabase.from('obra_requisicion_cargos').select('prog_partida_id, monto, obra_requisiciones!inner(estatus)').not('prog_partida_id', 'is', null).order('id')).catch(() => []);
      setFrentes(fr.data || []); setDatos({ etapas: et, partidas: pa, ejec, cargos });
    } catch (e) { setError(e.message || String(e)); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const resumenDe = (f) => {
    const et = datos.etapas.filter(e => e.frente_id === f.id);
    const ids = new Set(et.map(e => e.id));
    const ps = datos.partidas.filter(p => ids.has(p.etapa_id));
    const pm = new Map(ps.map(p => [p.id, p]));
    const pres = ps.reduce((s, p) => s + Number(p.cantidad) * Number(p.precio), 0);
    const ejc = datos.ejec.reduce((s, r) => { const p = pm.get(r.partida_id); return p ? s + Number(r.unidades) * Number(r.precio ?? p.precio) : s; }, 0);
    const pagado = datos.cargos.reduce((s, k) => (pm.has(k.prog_partida_id) && k.obra_requisiciones?.estatus === 'pagada' ? s + Number(k.monto || 0) : s), 0);
    return { etapas: et.length, abiertas: et.filter(e => e.estatus === 'abierta').length, pres, ejc, pagado };
  };

  if (error) return <div style={{ color: '#C0392B', fontSize: 13 }}>No se pudo cargar el programa: {error}. Si es la primera vez, falta aplicar la estructura en la base de datos.</div>;
  if (!frentes) return <div style={{ color: '#888', fontSize: 13 }}>Cargando...</div>;
  return (
    <div>
      {puede('construccion.programa_cargar') && <div style={{ marginBottom: 14 }}><button onClick={() => setNuevo(true)} style={{ ...btn, background: '#1a1a2e', color: '#fff', border: 'none', padding: '8px 14px' }}>Nuevo frente</button></div>}
      {frentes.length === 0 && <div style={{ color: '#888', fontSize: 13 }}>Todavía no hay frentes. Crea el primero con "Nuevo frente".</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {frentes.map(f => {
          const r = resumenDe(f);
          return (
            <div key={f.id} onClick={() => onAbrir(f)} style={{ background: '#fff', border: '0.5px solid #e0e0e0', borderRadius: 10, padding: '14px 16px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 600, color: '#1a1a2e' }}>{f.nombre}</div>
                <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>{[f.desarrollos?.nombre, f.etapa_desarrollo, f.viviendas ? `${f.viviendas} viviendas` : null, f.lugar].filter(Boolean).join(' · ')}</div>
                <Testigo por={f.ult_act_por} en={f.ult_act_en} />
              </div>
              <div style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ fontSize: 12, color: '#888' }}>{r.etapas} {r.etapas === 1 ? 'etapa' : 'etapas'} · {r.abiertas} {r.abiertas === 1 ? 'abierta' : 'abiertas'}</div>
                <div style={{ fontSize: 12 }}><span style={{ color: '#888' }}>Programado</span> <strong>{$(r.pres)}</strong></div>
                <div style={{ fontSize: 12 }}><span style={{ color: '#888' }}>Avanzado</span> <strong>{$(r.ejc)}</strong> <span style={{ color: '#888' }}>({pct(r.ejc, r.pres)}%)</span></div>
                <div style={{ fontSize: 12 }}><span style={{ color: '#888' }}>Pagado</span> <strong>{$(r.pagado)}</strong></div>
                <div style={{ fontSize: 12 }}><span style={{ color: '#888' }}>Por devengar</span> <strong style={{ color: r.pres - r.ejc < 0 ? '#C0392B' : undefined }}>{$(r.pres - r.ejc)}</strong></div>
              </div>
            </div>
          );
        })}
      </div>
      {nuevo && <ModalFrente onCerrar={() => setNuevo(false)} onCreado={(f) => { setNuevo(false); onAbrir(f); }} />}
    </div>
  );
}

// ---------------------------------------------------------------- Detalle de un frente
// Copia partidas de otra etapa del mismo frente (Cimentación -> Planta baja -> Nivel 1...).
function ModalCopiarPartidas({ destino, etapas, partidas, categoriaInicial, puedeCompras, onCerrar, onCopiado }) {
  const origenes = etapas.filter(e => e.id !== destino.id && partidas.some(p => p.etapa_id === e.id));
  const [origenId, setOrigenId] = useState(origenes.length ? origenes[origenes.length - 1].id : '');
  const [cats, setCats] = useState(() => new Set(categoriaInicial ? [categoriaInicial] : CATEGORIAS.map(c => c.id)));
  const [conCantidad, setConCantidad] = useState(true);
  const [conProveedor, setConProveedor] = useState(true);
  const [sel, setSel] = useState(new Set());
  const [guardando, setGuardando] = useState(false);
  const clave = (p) => `${p.categoria}|${(p.descripcion || '').trim().toLowerCase()}`;
  const yaEstan = useMemo(() => new Set(partidas.filter(p => p.etapa_id === destino.id).map(clave)), [partidas, destino.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const lista = useMemo(() => partidas.filter(p => p.etapa_id === origenId && cats.has(p.categoria)).sort((a, b) => a.orden - b.orden), [partidas, origenId, cats]);
  // Al cambiar de origen o categorías se marcan todas, menos las que ya están en la etapa destino.
  useEffect(() => { setSel(new Set(lista.filter(p => !yaEstan.has(clave(p))).map(p => p.id))); }, [lista, yaEstan]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (set, setter, v) => { const n = new Set(set); if (n.has(v)) n.delete(v); else n.add(v); setter(n); };
  const elegidas = lista.filter(p => sel.has(p.id));
  const totalPres = elegidas.reduce((s, p) => s + (conCantidad ? Number(p.cantidad || 0) * Number(p.precio || 0) : 0), 0);

  const copiar = async () => {
    if (!elegidas.length) return;
    setGuardando(true);
    const { data: { user } } = await supabase.auth.getUser();
    let orden = partidas.filter(p => p.etapa_id === destino.id).reduce((m, p) => Math.max(m, p.orden || 0), 0);
    const filas = elegidas.map(p => ({
      etapa_id: destino.id, categoria: p.categoria, grupo: p.grupo, descripcion: p.descripcion, unidad: p.unidad,
      precio: p.precio, cantidad: conCantidad ? p.cantidad : 0, orden: ++orden, creado_por: user?.email || null,
      ...(puedeCompras && conProveedor && p.proveedor_id ? { proveedor_id: p.proveedor_id } : {}),
    }));
    const { error } = await supabase.from('prog_partidas').insert(filas);
    setGuardando(false);
    if (error) { alert('No se pudieron copiar: ' + error.message); return; }
    onCopiado(filas.length);
  };

  const origen = etapas.find(e => e.id === origenId);
  let catPrev = '';
  return (
    <div onClick={onCerrar} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 14, padding: 20, width: '100%', maxWidth: 640, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
        <div style={{ fontSize: 16, fontWeight: 700, color: '#1a1a2e', marginBottom: 4 }}>Copiar partidas a {destino.nombre}</div>
        <div style={{ fontSize: 12, color: '#888', marginBottom: 12 }}>Elige de qué etapa copiar y qué partidas. Después puedes ajustar cantidades y precios en {destino.nombre}.</div>
        {origenes.length === 0 ? <div style={{ fontSize: 13, color: '#888', marginBottom: 12 }}>No hay otra etapa con partidas para copiar.</div> : (<>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 10 }}>
            <div>
              <label style={{ fontSize: 12, color: '#555', display: 'block', marginBottom: 4 }}>Copiar desde</label>
              <select value={origenId} onChange={e => setOrigenId(e.target.value)} style={{ ...inp, padding: '7px 10px', minWidth: 200 }}>
                {origenes.map(e => <option key={e.id} value={e.id}>{e.nombre} ({partidas.filter(p => p.etapa_id === e.id).length} partidas)</option>)}
              </select>
            </div>
            <label style={{ fontSize: 12, display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={conCantidad} onChange={e => setConCantidad(e.target.checked)} /> Copiar cantidades (si no, quedan en 0)</label>
            {puedeCompras && <label style={{ fontSize: 12, display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={conProveedor} onChange={e => setConProveedor(e.target.checked)} /> Copiar proveedor asignado</label>}
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
            {CATEGORIAS.map(c => {
              const n = partidas.filter(p => p.etapa_id === origenId && p.categoria === c.id).length;
              const on = cats.has(c.id);
              return <button key={c.id} type="button" onClick={() => toggle(cats, setCats, c.id)} disabled={!n}
                style={{ ...btn, padding: '5px 10px', background: on && n ? '#1a1a2e' : '#fff', color: on && n ? '#fff' : (n ? '#555' : '#bbb'), border: on && n ? 'none' : btn.border }}>{c.label} {n}</button>;
            })}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, marginBottom: 6 }}>
            <span style={{ color: '#555' }}>{elegidas.length} de {lista.length} seleccionadas{conCantidad && elegidas.length ? ` · presupuesto ${$(totalPres)}` : ''}</span>
            <span style={{ display: 'flex', gap: 6 }}>
              <button type="button" onClick={() => setSel(new Set(lista.map(p => p.id)))} style={{ ...btn, padding: '3px 8px', fontSize: 11 }}>Todas</button>
              <button type="button" onClick={() => setSel(new Set())} style={{ ...btn, padding: '3px 8px', fontSize: 11 }}>Ninguna</button>
            </span>
          </div>
          <div style={{ overflowY: 'auto', border: '0.5px solid #e0e0e0', borderRadius: 8, flex: 1, minHeight: 120 }}>
            {lista.length === 0 && <div style={{ padding: 12, fontSize: 12, color: '#888' }}>{origen?.nombre} no tiene partidas en las categorías elegidas.</div>}
            {lista.map(p => {
              const cab = p.categoria !== catPrev; catPrev = p.categoria;
              const repetida = yaEstan.has(clave(p));
              return (
                <React.Fragment key={p.id}>
                  {cab && <div style={{ padding: '6px 10px', fontSize: 11, fontWeight: 700, color: '#555', background: '#f6f6f6' }}>{CATEGORIAS.find(c => c.id === p.categoria)?.label}</div>}
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '5px 10px', fontSize: 12, borderTop: '0.5px solid #f3f3f3', cursor: 'pointer' }}>
                    <input type="checkbox" checked={sel.has(p.id)} onChange={() => toggle(sel, setSel, p.id)} />
                    <span style={{ flex: 1, minWidth: 0 }}>{p.grupo ? <span style={{ color: '#999' }}>{p.grupo} · </span> : null}{p.descripcion}{repetida && <span style={{ marginLeft: 6, fontSize: 10, color: '#B45309', background: '#FFF4E5', padding: '1px 6px', borderRadius: 10 }}>ya está en {destino.nombre}</span>}</span>
                    <span style={{ color: '#888', whiteSpace: 'nowrap' }}>{conCantidad ? `${Number(p.cantidad)} ${p.unidad || ''} × ` : ''}{$(p.precio)}</span>
                  </label>
                </React.Fragment>
              );
            })}
          </div>
        </>)}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
          <button onClick={onCerrar} style={btn}>Cancelar</button>
          <button onClick={copiar} disabled={guardando || !elegidas.length} style={{ ...btn, background: '#1a1a2e', color: '#fff', border: 'none' }}>{guardando ? 'Copiando...' : `Copiar ${elegidas.length} ${elegidas.length === 1 ? 'partida' : 'partidas'}`}</button>
        </div>
      </div>
    </div>
  );
}

function ModalAmpliacion({ etapa, ejecutado, onCerrar, onListo }) {
  const [monto, setMonto] = useState('');
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const enviar = async () => {
    setGuardando(true);
    const { error } = await supabase.rpc('prog_solicitar_ampliacion', { p_etapa: etapa.id, p_monto: Number(monto), p_motivo: motivo });
    setGuardando(false);
    if (error) { alert(error.message); return; }
    onListo(Number(monto), motivo);
  };
  return (
    <div onClick={onCerrar} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 14, padding: 20, width: '100%', maxWidth: 420 }}>
        <div style={{ fontSize: 16, fontWeight: 700, color: '#1a1a2e', marginBottom: 4 }}>Solicitar más presupuesto</div>
        <div style={{ fontSize: 12, color: '#888', marginBottom: 12 }}>{etapa.nombre} · ejecutado {$(ejecutado)}. Lo autoriza el Gerente de Construcción.</div>
        <label style={{ fontSize: 12, color: '#555', display: 'block', marginBottom: 4 }}>Monto adicional</label>
        <input type="number" min="0" value={monto} onChange={e => setMonto(e.target.value)} style={{ ...inp, width: '100%', padding: '8px 10px', marginBottom: 10 }} />
        <label style={{ fontSize: 12, color: '#555', display: 'block', marginBottom: 4 }}>Motivo</label>
        <textarea value={motivo} onChange={e => setMotivo(e.target.value)} rows={3} style={{ ...inp, width: '100%', padding: '8px 10px', resize: 'vertical' }} />
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
          <button onClick={onCerrar} style={btn}>Cancelar</button>
          <button onClick={enviar} disabled={guardando || !(Number(monto) > 0) || !motivo.trim()} style={{ ...btn, background: '#1a1a2e', color: '#fff', border: 'none' }}>{guardando ? 'Enviando...' : 'Solicitar'}</button>
        </div>
      </div>
    </div>
  );
}

function DetalleFrente({ frente, onVolver }) {
  const isMobile = useIsMobile();
  const puede = usePuede();
  const puedeCargar = puede('construccion.programa_cargar');
  const puedeEjec = puede('construccion.programa_ejecucion');
  const puedeAbrir = puede('construccion.programa_abrir_etapa');
  const puedePedir = puede('construccion.programa_ampliar_solicitar');
  const puedeAutorizar = puede('construccion.programa_ampliar_autorizar');
  const puedeCompras = puede('construccion.solicitar_requisiciones');

  const [tab, setTab] = useState('resumen');
  const [etapas, setEtapas] = useState([]);
  const [semanas, setSemanas] = useState([]);
  const [partidas, setPartidas] = useState([]);
  const [ejec, setEjec] = useState([]);
  const [progr, setProgr] = useState([]);
  const [amp, setAmp] = useState([]);
  const [provs, setProvs] = useState([]);
  const [cargosP, setCargosP] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [modalAmp, setModalAmp] = useState(null);
  const [copiarA, setCopiarA] = useState(null); // { etapa, categoria? }
  const [cerradas, setCerradas] = useState({});
  const [nuevaEtapa, setNuevaEtapa] = useState('');
  const [nuevaSemana, setNuevaSemana] = useState({ etiqueta: '', fecha: '', cuantas: 1 });
  const emailRef = useRef('');
  const nombreRef = useRef('');
  const [ultAct, setUltAct] = useState({ por: frente.ult_act_por, en: frente.ult_act_en });
  useEffect(() => {
    supabase.auth.getUser().then(async ({ data }) => {
      const email = data?.user?.email || '';
      emailRef.current = email;
      if (!email) return;
      const { data: ag } = await supabase.from('agentes').select('nombre, apellidos').eq('correo', email).maybeSingle();
      nombreRef.current = [ag?.nombre, ag?.apellidos].filter(Boolean).join(' ').trim() || email.split('@')[0];
    });
  }, []);
  // El testigo lo escribe la base; aquí solo se refleja al momento sin recargar todo.
  const marcarLocal = (etapaId) => {
    const por = nombreRef.current || emailRef.current.split('@')[0];
    const en = new Date().toISOString();
    setUltAct({ por, en });
    if (etapaId) setEtapas(prev => prev.map(x => (x.id === etapaId ? { ...x, ult_act_por: por, ult_act_en: en } : x)));
  };

  const cargar = useCallback(async () => {
    try {
      const [et, se, fr] = await Promise.all([
        supabase.from('prog_etapas').select('*').eq('frente_id', frente.id).order('orden').order('created_at'),
        supabase.from('prog_semanas').select('*').eq('frente_id', frente.id).order('orden'),
        supabase.from('prog_frentes').select('*').eq('id', frente.id).maybeSingle(),
      ]);
      if (et.error) throw et.error; if (se.error) throw se.error;
      if (fr.data) setUltAct({ por: fr.data.ult_act_por, en: fr.data.ult_act_en });
      const ids = et.data.map(e => e.id);
      let ps = [], am = [], ej = [], cg = [], pg = [];
      const pr = await supabase.from('obra_proveedores').select('id, nombre, activo, desarrollo_id').order('nombre');
      if (ids.length) {
        ps = await traerTodo(() => supabase.from('prog_partidas').select('*').in('etapa_id', ids).order('orden').order('created_at'));
        const a = await supabase.from('prog_ampliaciones').select('*').in('etapa_id', ids).order('solicitada_en', { ascending: false });
        if (a.error) throw a.error; am = a.data || [];
        for (const lote of trozos(ps.map(p => p.id), 120)) {
          ej = ej.concat(await traerTodo(() => supabase.from('prog_ejecucion').select('*').in('partida_id', lote).order('id')));
          pg = pg.concat(await traerTodo(() => supabase.from('prog_programado').select('*').in('partida_id', lote).order('id')).catch(() => []));
          cg = cg.concat(await traerTodo(() => supabase.from('obra_requisicion_cargos').select('prog_partida_id, monto, obra_requisiciones!inner(estatus)').in('prog_partida_id', lote).order('id')));
        }
      }
      setEtapas(et.data); setSemanas(se.data); setPartidas(ps); setAmp(am); setEjec(ej); setProgr(pg); setProvs(pr.data || []); setCargosP(cg); setError('');
    } catch (e) { setError(e.message || String(e)); } finally { setCargando(false); }
  }, [frente.id]);
  useEffect(() => { cargar(); }, [cargar]);

  // ---- cálculos
  const ejPor = useMemo(() => {
    const m = new Map();
    ejec.forEach(r => { if (!m.has(r.partida_id)) m.set(r.partida_id, new Map()); m.get(r.partida_id).set(r.semana_id, r); });
    return m;
  }, [ejec]);
  const valor = useCallback((p, sid) => { const r = ejPor.get(p.id)?.get(sid); return r ? Number(r.unidades || 0) * Number(r.precio ?? p.precio ?? 0) : 0; }, [ejPor]);
  const presP = (p) => Number(p.cantidad || 0) * Number(p.precio || 0) + Number(p.ampliado || 0);
  const pagos = useMemo(() => {
    const m = new Map();
    cargosP.forEach(k => {
      const est = k.obra_requisiciones?.estatus;
      const v = m.get(k.prog_partida_id) || { pagado: 0, porPagar: 0 };
      if (est === 'pagada') v.pagado += Number(k.monto || 0); else if (est === 'solicitada' || est === 'autorizada') v.porPagar += Number(k.monto || 0);
      m.set(k.prog_partida_id, v);
    });
    return m;
  }, [cargosP]);
  const pagadoP = (p) => pagos.get(p.id)?.pagado || 0;
  const porPagarP = (p) => pagos.get(p.id)?.porPagar || 0;
  const ejecP = useCallback((p) => semanas.reduce((s, w) => s + valor(p, w.id), 0), [semanas, valor]);
  // Programa semanal (lo planeado) y avance en unidades
  const progPor = useMemo(() => {
    const m = new Map();
    progr.forEach(r => { if (!m.has(r.partida_id)) m.set(r.partida_id, new Map()); m.get(r.partida_id).set(r.semana_id, r); });
    return m;
  }, [progr]);
  const hoy = hoyISO();
  const semHoy = useMemo(() => new Set(semanas.filter(w => w.fecha && String(w.fecha).slice(0, 10) <= hoy).map(w => w.id)), [semanas, hoy]);
  const uProg = (p, sid) => Number(progPor.get(p.id)?.get(sid)?.unidades || 0);
  const vProg = (p, sid) => uProg(p, sid) * Number(p.precio || 0);
  const progUP = (p) => semanas.reduce((s, w) => s + uProg(p, w.id), 0);
  const progUHoy = (p) => semanas.reduce((s, w) => s + (semHoy.has(w.id) ? uProg(p, w.id) : 0), 0);
  const progVHoy = (p) => progUHoy(p) * Number(p.precio || 0);
  const ejUP = (p) => { const m = ejPor.get(p.id); let t = 0; if (m) m.forEach(r => { t += Number(r.unidades || 0); }); return t; };
  const porEtapa = useMemo(() => etapas.map(e => {
    const ps = partidas.filter(p => p.etapa_id === e.id);
    const ampliado = amp.filter(a => a.etapa_id === e.id && a.estatus === 'autorizada').reduce((s, a) => s + Number(a.monto), 0);
    return { ...e, ps, pres: ps.reduce((s, p) => s + presP(p), 0), ejc: ps.reduce((s, p) => s + ejecP(p), 0), pagado: ps.reduce((s, p) => s + pagadoP(p), 0), ampliado, tope: e.estatus === 'presupuesto' ? null : Number(e.tope || 0) + ampliado,
      progTot: ps.reduce((s, p) => s + progUP(p) * Number(p.precio || 0), 0), progHoy: ps.reduce((s, p) => s + progVHoy(p), 0) };
  }), [etapas, partidas, amp, ejecP, pagos, progPor, semHoy]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = useMemo(() => ({ pres: porEtapa.reduce((s, e) => s + e.pres, 0), ejc: porEtapa.reduce((s, e) => s + e.ejc, 0) }), [porEtapa]);

  // ---- acciones
  const avisar = (roles, title, body) => correosDeRoles(roles).then(correos => enviarPush({ correos, title, body, url: '/' }));
  const rpc = async (fn, args) => {
    const { data, error: er } = await supabase.rpc(fn, args);
    if (er) { alert(er.message); return null; }
    await cargar();
    return data;
  };
  const abrirEtapa = async (e) => {
    if (!window.confirm(`Abrir la etapa ${e.nombre} con un tope de ${$(e.pres)} (el presupuesto cargado).\n\nDespués no se podrá pasar de ese monto: más presupuesto solo con una ampliación que autoriza el Gerente de Construcción.`)) return;
    await rpc('prog_abrir_etapa', { p_etapa: e.id });
  };
  const cerrarEtapa = async (e) => { if (window.confirm(`¿Cerrar la etapa ${e.nombre}? Ya no se podrá modificar.`)) await rpc('prog_cerrar_etapa', { p_etapa: e.id }); };
  const reabrirEtapa = async (e) => { if (window.confirm(`¿Reabrir la etapa ${e.nombre}?`)) await rpc('prog_reabrir_etapa', { p_etapa: e.id }); };
  const resolver = async (a, autorizar) => {
    const nota = window.prompt(autorizar ? 'Nota (opcional):' : 'Motivo del rechazo (opcional):', '');
    if (nota === null) return;
    const r = await rpc('prog_resolver_ampliacion', { p_id: a.id, p_autorizar: autorizar, p_nota: nota });
    const e = etapas.find(x => x.id === a.etapa_id);
    if (r && a.solicitada_por) enviarPush({ correos: [a.solicitada_por], title: `Ampliación ${autorizar ? 'autorizada' : 'rechazada'}`, body: `${frente.nombre} · ${e?.nombre || ''} · ${$(a.monto)}`, url: '/' });
  };
  const agregarEtapa = async () => {
    const nombre = nuevaEtapa.trim().toUpperCase();
    if (!nombre) return;
    const { error: er } = await supabase.from('prog_etapas').insert({ frente_id: frente.id, nombre, orden: etapas.reduce((m, e) => Math.max(m, e.orden), 0) + 1 });
    if (er) { alert(er.message.includes('duplicate') ? 'Esa etapa ya existe' : er.message); return; }
    setNuevaEtapa(''); cargar();
  };
  const eliminarEtapa = async (e) => {
    if (!window.confirm(`¿Eliminar la etapa ${e.nombre} y todas sus partidas?`)) return;
    const { error: er } = await supabase.from('prog_etapas').delete().eq('id', e.id);
    if (er) alert(er.message); else cargar();
  };
  const agregarSemana = async () => {
    // Se pueden agregar varias de una vez, para programar las semanas que vienen.
    const n = Math.max(1, Math.min(104, parseInt(nuevaSemana.cuantas, 10) || 1));
    const ult = semanas[semanas.length - 1];
    const orden0 = semanas.reduce((m, s) => Math.max(m, Number(s.orden)), 0);
    const fecha0 = nuevaSemana.fecha || (ult?.fecha ? sumaDias(ult.fecha, 7) : (frente.fecha_arranque || null));
    const filas = Array.from({ length: n }, (_, i) => ({
      frente_id: frente.id, orden: orden0 + i + 1,
      etiqueta: n === 1 && nuevaSemana.etiqueta.trim() ? nuevaSemana.etiqueta.trim() : `Semana ${semanas.length + i + 1}`,
      fecha: fecha0 ? sumaDias(fecha0, 7 * i) : null,
    }));
    const { error: er } = await supabase.from('prog_semanas').insert(filas);
    if (er) { alert(er.message); return; }
    setNuevaSemana({ etiqueta: '', fecha: '', cuantas: 1 }); cargar();
  };
  const eliminarFrente = async () => {
    if (!window.confirm(`¿Eliminar el frente ${frente.nombre} con todo lo que tiene cargado? Solo se puede si ninguna etapa está abierta.`)) return;
    const { error: er } = await supabase.from('prog_frentes').delete().eq('id', frente.id);
    if (er) { alert(er.message); return; }
    onVolver();
  };
  const guardarPartida = async (p, campo, v) => {
    const { error: er } = await supabase.from('prog_partidas').update({ [campo]: campo === 'cantidad' || campo === 'precio' ? (v ?? 0) : v }).eq('id', p.id);
    if (er) { alert(er.message); return false; }
    setPartidas(prev => prev.map(x => (x.id === p.id ? { ...x, [campo]: campo === 'cantidad' || campo === 'precio' ? (v ?? 0) : v } : x)));
    marcarLocal(p.etapa_id);
    return true;
  };
  // Cambia el título de TODAS las partidas que lo comparten (en esa etapa y categoría).
  const renombrarGrupo = async (e, cat, viejo, nuevo) => {
    const valor = String(nuevo || '').trim() || null;
    const { error: er } = await supabase.from('prog_partidas').update({ grupo: valor }).eq('etapa_id', e.id).eq('categoria', cat).eq('grupo', viejo);
    if (er) { alert(er.message); return false; }
    setPartidas(prev => prev.map(x => (x.etapa_id === e.id && x.categoria === cat && x.grupo === viejo ? { ...x, grupo: valor } : x)));
    marcarLocal(e.id);
    return true;
  };
  const asignarProveedor = async (p, provId) => {
    const { error: er } = await supabase.rpc('prog_asignar_proveedor', { p_partidas: [p.id], p_proveedor: provId || null });
    if (er) { alert(er.message); return; }
    setPartidas(prev => prev.map(x => (x.id === p.id ? { ...x, proveedor_id: provId || null } : x)));
    marcarLocal(p.etapa_id);
  };
  const agregarPartida = async (e, cat) => {
    const previas = partidas.filter(p => p.etapa_id === e.id && p.categoria === cat);
    const { data, error: er } = await supabase.from('prog_partidas').insert({
      etapa_id: e.id, categoria: cat, grupo: previas.length ? previas[previas.length - 1].grupo : null, descripcion: 'Nueva partida', unidad: '', cantidad: 0, precio: 0,
      orden: partidas.filter(p => p.etapa_id === e.id).reduce((m, p) => Math.max(m, p.orden), 0) + 1, creado_por: emailRef.current || null,
    }).select().single();
    if (er) { alert(er.message); return; }
    setPartidas(prev => [...prev, data]);
    marcarLocal(e.id);
  };
  const eliminarPartida = async (p) => {
    if (!window.confirm(`¿Eliminar "${p.descripcion}"?`)) return;
    const { error: er } = await supabase.from('prog_partidas').delete().eq('id', p.id);
    if (er) { alert(er.message); return; }
    setPartidas(prev => prev.filter(x => x.id !== p.id));
    marcarLocal(p.etapa_id);
  };
  const guardarEj = async (p, sem, campo, v) => {
    const act = ejPor.get(p.id)?.get(sem.id);
    const fila = { partida_id: p.id, semana_id: sem.id, unidades: campo === 'unidades' ? (v ?? 0) : Number(act?.unidades || 0), precio: campo === 'precio' ? v : (act?.precio ?? null), actualizado_por: emailRef.current || null, updated_at: new Date().toISOString() };
    const { data, error: er } = await supabase.from('prog_ejecucion').upsert(fila, { onConflict: 'partida_id,semana_id' }).select().single();
    if (er) { alert(er.message); return false; }
    setEjec(prev => [...prev.filter(r => !(r.partida_id === p.id && r.semana_id === sem.id)), data]);
    marcarLocal(p.etapa_id);
    return true;
  };
  const guardarProg = async (p, sem, v) => {
    const fila = { partida_id: p.id, semana_id: sem.id, unidades: v ?? 0, actualizado_por: emailRef.current || null, updated_at: new Date().toISOString() };
    const { data, error: er } = await supabase.from('prog_programado').upsert(fila, { onConflict: 'partida_id,semana_id' }).select().single();
    if (er) { alert(er.message); return false; }
    setProgr(prev => [...prev.filter(r => !(r.partida_id === p.id && r.semana_id === sem.id)), data]);
    marcarLocal(p.etapa_id);
    return true;
  };

  if (cargando) return <div style={{ color: '#888', fontSize: 13 }}>Cargando...</div>;
  if (error) return <div style={{ color: '#C0392B', fontSize: 13 }}>{error}</div>;

  const th = { padding: '6px 8px', fontSize: 11, fontWeight: 600, color: '#555', background: '#f6f6f6', borderBottom: '0.5px solid #e0e0e0', whiteSpace: 'nowrap', textAlign: 'right' };
  const td = { padding: '3px 6px', fontSize: 12, borderBottom: '0.5px solid #f0f0f0', whiteSpace: 'nowrap', textAlign: 'right' };
  const sticky = { position: 'sticky', left: 0, background: '#fff', zIndex: 1, textAlign: 'left' };

  // ---------------- RESUMEN
  const pendientes = amp.filter(a => a.estatus === 'solicitada');
  const totPagado = partidas.reduce((a, p) => a + pagadoP(p), 0);
  const resumenTab = (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(5, 1fr)', gap: 10, marginBottom: 16, maxWidth: 980 }}>
        {[['Programado', $(total.pres)], ['Avanzado', `${$(total.ejc)} · ${pct(total.ejc, total.pres)}%`], ['Pagado', $(totPagado)], ['Por devengar', $(total.pres - total.ejc)], ['Avanzado sin pagar', $(total.ejc - totPagado)]].map(([l, v]) => (
          <div key={l} style={{ background: '#fff', border: '0.5px solid #e0e0e0', borderRadius: 10, padding: '10px 14px' }}>
            <div style={{ fontSize: 11, color: '#888' }}>{l}</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: '#1a1a2e' }}>{v}</div>
          </div>
        ))}
      </div>

      {pendientes.length > 0 && (
        <div style={{ background: '#FFF4E5', border: '0.5px solid #F5D9A8', borderRadius: 10, padding: '10px 14px', marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: '#B45309', marginBottom: 6 }}>Ampliaciones de presupuesto por autorizar</div>
          {pendientes.map(a => {
            const e = etapas.find(x => x.id === a.etapa_id);
            return (
              <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '6px 0', borderTop: '0.5px solid #F5D9A8' }}>
                <div style={{ fontSize: 12, color: '#333' }}><strong>{e?.nombre}</strong> · {$(a.monto)} · {a.motivo}<div style={{ color: '#888', fontSize: 11 }}>Pidió {(a.solicitada_por || '').split('@')[0]} con {$(a.ejecutado_al_solicitar)} ejecutados</div></div>
                {puedeAutorizar
                  ? <div style={{ display: 'flex', gap: 6 }}><button onClick={() => resolver(a, true)} style={{ ...btn, background: '#10B981', color: '#fff', border: 'none' }}>Autorizar</button><button onClick={() => resolver(a, false)} style={btn}>Rechazar</button></div>
                  : <span style={{ fontSize: 11, color: '#B45309' }}>Pendiente del Gerente de Construcción</span>}
              </div>
            );
          })}
        </div>
      )}

      <div style={{ fontSize: 13, fontWeight: 600, color: '#1a1a2e', marginBottom: 8 }}>Etapas</div>
      <div style={{ overflowX: 'auto', border: '0.5px solid #e0e0e0', borderRadius: 10, background: '#fff', marginBottom: 10 }}>
        <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 900 }}>
          <thead><tr>
            <th style={{ ...th, textAlign: 'left' }}>Etapa</th><th style={{ ...th, textAlign: 'left' }}>Estado</th><th style={th}>Programado</th><th style={th}>Tope</th><th style={th}>Avanzado</th><th style={th}>Pagado</th><th style={th} title="Programado menos lo avanzado">Por devengar</th><th style={th} title="Avanzado que todavía no se paga">Avanzado sin pagar</th><th style={th} title="Tope menos lo ejecutado">Disponible del tope</th><th style={th}>Avance</th><th style={th}></th>
          </tr></thead>
          <tbody>
            {porEtapa.map(e => {
              const base = e.tope ?? e.pres;
              const cerca = e.estatus === 'abierta' && e.tope > 0 && e.ejc / e.tope >= 0.9;
              return (
                <tr key={e.id}>
                  <td style={{ ...td, textAlign: 'left', fontWeight: 600 }}>{e.nombre}<Testigo por={e.ult_act_por} en={e.ult_act_en} /></td>
                  <td style={{ ...td, textAlign: 'left' }}><Chip estatus={e.estatus} />{cerca && <span style={{ marginLeft: 6, fontSize: 11, color: '#C0392B', fontWeight: 600 }}>Cerca del tope</span>}</td>
                  <td style={td}>{$(e.pres)}</td>
                  <td style={td}>{e.tope === null ? '—' : $(e.tope)}{e.ampliado > 0 && <div style={{ fontSize: 10, color: '#888' }}>incluye {$(e.ampliado)} de ampliación</div>}</td>
                  <td style={td}>{$(e.ejc)}{e.progTot > 0 && <div style={{ fontSize: 10, color: e.ejc + 0.5 < e.progHoy ? '#C0392B' : '#888' }}>programa a hoy {$(e.progHoy)}{e.ejc + 0.5 < e.progHoy ? ` · atraso ${$(e.progHoy - e.ejc)}` : ''}</div>}</td>
                  <td style={td}>{$(e.pagado)}</td>
                  <td style={{ ...td, fontWeight: 600, color: e.pres - e.ejc < 0 ? '#C0392B' : undefined }}>{$(e.pres - e.ejc)}</td>
                  <td style={td}>{$(e.ejc - e.pagado)}</td>
                  <td style={td}>{$(base - e.ejc)}</td>
                  <td style={td}>{pct(e.ejc, base)}%</td>
                  <td style={{ ...td, textAlign: 'right' }}>
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      {e.estatus === 'presupuesto' && puedeAbrir && <button onClick={() => abrirEtapa(e)} style={{ ...btn, background: '#1a1a2e', color: '#fff', border: 'none' }}>Abrir etapa</button>}
                      {e.estatus !== 'cerrada' && puedeCargar && porEtapa.some(o => o.id !== e.id && o.ps.length > 0) && <button onClick={() => setCopiarA({ etapa: e })} style={btn}>Copiar partidas</button>}
                      {e.estatus === 'presupuesto' && puedeCargar && e.ps.length === 0 && <button onClick={() => eliminarEtapa(e)} style={btn}>Eliminar</button>}
                      {e.estatus === 'abierta' && puedePedir && e.ejc > 0 && !pendientes.some(a => a.etapa_id === e.id) && <button onClick={() => setModalAmp(e)} style={btn}>Pedir más presupuesto</button>}
                      {e.estatus === 'abierta' && puedeAbrir && <button onClick={() => cerrarEtapa(e)} style={btn}>Cerrar</button>}
                      {e.estatus === 'cerrada' && puedeAutorizar && <button onClick={() => reabrirEtapa(e)} style={btn}>Reabrir</button>}
                    </div>
                  </td>
                </tr>
              );
            })}
            {porEtapa.length === 0 && <tr><td colSpan={11} style={{ ...td, textAlign: 'left', color: '#888', padding: 14 }}>Sin etapas. Agrega la primera abajo.</td></tr>}
          </tbody>
        </table>
      </div>
      {puedeCargar && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
          <input value={nuevaEtapa} onChange={e => setNuevaEtapa(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') agregarEtapa(); }} placeholder="Nueva etapa (PLANTA BAJA, NIVEL 1...)" style={{ ...inp, padding: '8px 10px', width: 280 }} />
          <button onClick={agregarEtapa} style={btn}>Agregar etapa</button>
        </div>
      )}

      <div style={{ fontSize: 13, fontWeight: 600, color: '#1a1a2e', marginBottom: 8 }}>Programado, avanzado y pagado por categoría</div>
      <div style={{ overflowX: 'auto', border: '0.5px solid #e0e0e0', borderRadius: 10, background: '#fff', marginBottom: 10 }}>
        <table style={{ borderCollapse: 'collapse', minWidth: 740 + semanas.length * 100 }}>
          <thead><tr>
            <th style={{ ...th, ...sticky, background: '#f6f6f6', minWidth: 140 }}>Categoría</th><th style={th}>Programado</th><th style={th}>%</th><th style={th}>Avanzado</th><th style={th}>Pagado</th><th style={th}>Por devengar</th>
            {semanas.map(s => <th key={s.id} style={th}>{s.etiqueta}<div style={{ fontWeight: 400, color: '#999' }}>{fechaCorta(s.fecha)}</div></th>)}
          </tr></thead>
          <tbody>
            {CATEGORIAS.map(c => {
              const ps = partidas.filter(p => p.categoria === c.id);
              const pres = ps.reduce((s, p) => s + presP(p), 0);
              return (
                <tr key={c.id}>
                  <td style={{ ...td, ...sticky }}>{c.label}</td>
                  <td style={td}>{$(pres)}</td><td style={td}>{pct(pres, total.pres)}%</td><td style={td}>{$(ps.reduce((s, p) => s + ejecP(p), 0))}</td><td style={td}>{$(ps.reduce((s, p) => s + pagadoP(p), 0))}</td><td style={td}>{$(pres - ps.reduce((s, p) => s + ejecP(p), 0))}</td>
                  {semanas.map(s => <td key={s.id} style={td}>{$(ps.reduce((a, p) => a + valor(p, s.id), 0))}</td>)}
                </tr>
              );
            })}
            <tr>
              <td style={{ ...td, ...sticky, fontWeight: 700 }}>Total</td>
              <td style={{ ...td, fontWeight: 700 }}>{$(total.pres)}</td><td style={td}>100%</td><td style={{ ...td, fontWeight: 700 }}>{$(total.ejc)}</td><td style={{ ...td, fontWeight: 700 }}>{$(totPagado)}</td><td style={{ ...td, fontWeight: 700 }}>{$(total.pres - total.ejc)}</td>
              {semanas.map(s => <td key={s.id} style={{ ...td, fontWeight: 700 }}>{$(partidas.reduce((a, p) => a + valor(p, s.id), 0))}</td>)}
            </tr>
            {semanas.length > 0 && (() => {
              let acum = 0, acumP = 0;
              const acums = semanas.map(s => (acum += partidas.reduce((a, p) => a + valor(p, s.id), 0)));
              const progSem = semanas.map(s => partidas.reduce((a, p) => a + vProg(p, s.id), 0));
              const acumsP = progSem.map(v => (acumP += v));
              const vacias = <td style={td}></td>;
              return (
                <>
                  <tr>
                    <td style={{ ...td, ...sticky, color: '#555' }}>Programado de la semana</td>{vacias}{vacias}{vacias}{vacias}{vacias}
                    {progSem.map((v, i) => <td key={semanas[i].id} style={{ ...td, color: '#555' }}>{v ? $(v) : '-'}</td>)}
                  </tr>
                  <tr>
                    <td style={{ ...td, ...sticky, color: '#555' }}>Programado acumulado</td>{vacias}{vacias}{vacias}{vacias}{vacias}
                    {acumsP.map((v, i) => <td key={semanas[i].id} style={{ ...td, color: '#555' }}>{$(v)}</td>)}
                  </tr>
                  <tr>
                    <td style={{ ...td, ...sticky, color: '#555' }}>Avanzado acumulado</td>{vacias}{vacias}{vacias}{vacias}{vacias}
                    {acums.map((v, i) => <td key={semanas[i].id} style={{ ...td, color: '#555' }}>{$(v)}</td>)}
                  </tr>
                  <tr>
                    <td style={{ ...td, ...sticky, fontWeight: 600 }} title="Avanzado acumulado menos programado acumulado">Avanzado vs programa</td>{vacias}{vacias}{vacias}{vacias}{vacias}
                    {acums.map((v, i) => { const d = v - acumsP[i]; return <td key={semanas[i].id} style={{ ...td, fontWeight: 600, color: d < -0.5 ? '#C0392B' : d > 0.5 ? '#27500A' : '#555' }}>{acumsP[i] ? `${d > 0 ? '+' : ''}${$(d)}` : '-'}</td>; })}
                  </tr>
                  <tr>
                    <td style={{ ...td, ...sticky, fontWeight: 700 }}>Por devengar al cierre</td>{vacias}{vacias}{vacias}{vacias}{vacias}
                    {acums.map((v, i) => <td key={semanas[i].id} style={{ ...td, fontWeight: 700, color: total.pres - v < 0 ? '#C0392B' : '#1a1a2e' }}>{$(total.pres - v)}</td>)}
                  </tr>
                </>
              );
            })()}
          </tbody>
        </table>
      </div>

      <div style={{ fontSize: 13, fontWeight: 600, color: '#1a1a2e', margin: '16px 0 8px' }}>Semanas</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
        {semanas.length === 0 && <span style={{ fontSize: 12, color: '#888' }}>Todavía no hay semanas. Agrega la primera para empezar a capturar la ejecución.</span>}
        {semanas.map(s => <span key={s.id} style={{ fontSize: 11, padding: '3px 10px', borderRadius: 20, background: '#f1f1f1', color: '#555' }}>{s.etiqueta}{s.fecha ? ` · ${fechaCorta(s.fecha)}` : ''}</span>)}
      </div>
      {(puedeCargar || puedeEjec) && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input value={nuevaSemana.etiqueta} onChange={e => setNuevaSemana({ ...nuevaSemana, etiqueta: e.target.value })} placeholder={`Semana ${semanas.length + 1}`} style={{ ...inp, padding: '8px 10px', width: 150 }} />
          <input type="date" value={nuevaSemana.fecha} onChange={e => setNuevaSemana({ ...nuevaSemana, fecha: e.target.value })} style={{ ...inp, padding: '7px 10px' }} />
          <input type="number" min={1} max={104} value={nuevaSemana.cuantas} onChange={e => setNuevaSemana({ ...nuevaSemana, cuantas: e.target.value })} title="Cuántas semanas agregar (cada una 7 días después de la anterior)" style={{ ...inp, padding: '8px 10px', width: 64 }} />
          <button onClick={agregarSemana} style={btn}>{Number(nuevaSemana.cuantas) > 1 ? `Agregar ${nuevaSemana.cuantas} semanas` : 'Agregar semana'}</button>
        </div>
      )}
      {puedeCargar && <div style={{ marginTop: 28 }}><button onClick={eliminarFrente} style={{ ...btn, color: '#C0392B' }}>Eliminar frente</button></div>}
    </div>
  );

  // ---------------- GANTT (plan por etapa contra semanas con avance real)
  const ganttTab = (() => {
    const hoy = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
    const dia = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
    const lunes = (s) => { const n = dia(s); const dow = (new Date(n * 86400000).getUTCDay() + 6) % 7; return sumaDias(s, -dow); };
    // Semanas reales con avance, por etapa
    const filas = porEtapa.map(e => {
      const reales = new Set();
      semanas.forEach(s => { if (s.fecha && e.ps.some(p => valor(p, s.id) > 0)) reales.add(lunes(s.fecha)); });
      const base = e.tope ?? e.pres;
      const real = base > 0 ? Math.min(100, (e.ejc / base) * 100) : 0;
      let esperado = null, estado = null;
      // Con programa semanal cargado, lo esperado a hoy sale de ahí; si no, del tiempo transcurrido entre inicio y fin planeados.
      if (e.progTot > 0) esperado = Math.max(0, Math.min(100, (e.progHoy / e.progTot) * 100));
      else if (e.plan_inicio && e.plan_fin) {
        const total = dia(e.plan_fin) - dia(e.plan_inicio) + 1;
        esperado = Math.max(0, Math.min(100, ((dia(hoy) - dia(e.plan_inicio) + 1) / total) * 100));
      }
      if (esperado !== null) {
        if (e.estatus === 'cerrada') estado = { txt: 'Terminada', color: '#475569', fondo: '#EEF2F6' };
        else if (e.plan_inicio && hoy < e.plan_inicio && real === 0) estado = { txt: 'Por iniciar', color: '#555', fondo: '#f1f1f1' };
        else if ((e.plan_fin && hoy > e.plan_fin && real < 99.5) || real + (e.progTot > 0 ? 5 : 10) < esperado) estado = { txt: 'Atrasada', color: '#C0392B', fondo: '#FDECEC' };
        else estado = { txt: 'En tiempo', color: '#27500A', fondo: '#EAF3DE' };
      }
      return { ...e, reales, real, esperado, estado };
    });
    // Rango de semanas a mostrar
    const fechas = [hoy, frente.fecha_arranque, ...semanas.map(s => s.fecha), ...etapas.flatMap(e => [e.plan_inicio, e.plan_fin])].filter(Boolean).sort();
    const ini = lunes(fechas[0]);
    const fin = sumaDias(lunes(fechas[fechas.length - 1]), 7);
    const cols = [];
    for (let s = ini; s <= fin && cols.length < 260; s = sumaDias(s, 7)) cols.push(s);
    const meses = [];
    cols.forEach(c => { const k = c.slice(0, 7); if (meses.length && meses[meses.length - 1].k === k) meses[meses.length - 1].n += 1; else meses.push({ k, n: 1 }); });
    const lunesHoy = lunes(hoy);
    const W = 30;
    const guardarPlan = async (e, campo, v) => {
      const inicio = campo === 'inicio' ? (v || null) : (e.plan_inicio || null);
      const fin2 = campo === 'fin' ? (v || null) : (e.plan_fin || null);
      if (inicio && fin2 && fin2 < inicio) { alert('La fecha de fin no puede ser antes del inicio.'); return; }
      await rpc('prog_planear_etapa', { p_etapa: e.id, p_inicio: inicio, p_fin: fin2 });
    };
    const celdaFecha = (e, campo) => {
      const v = campo === 'inicio' ? e.plan_inicio : e.plan_fin;
      return puedeCargar
        ? <input type="date" defaultValue={v || ''} key={`${e.id}-${campo}-${v || ''}`} onBlur={ev => { if ((ev.target.value || null) !== (v || null)) guardarPlan(e, campo, ev.target.value); }} style={{ ...inp, padding: '3px 4px', width: 122 }} />
        : <span>{v ? fechaCorta(v) : '—'}</span>;
    };
    return (
      <div>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', fontSize: 11, color: '#555', marginBottom: 10 }}>
          <span style={{ display: 'flex', gap: 5, alignItems: 'center' }}><span style={{ width: 22, height: 12, background: '#D6E2F3', borderRadius: 3 }} /> Planeado</span>
          <span style={{ display: 'flex', gap: 5, alignItems: 'center' }}><span style={{ width: 22, height: 6, background: '#1a1a2e', borderRadius: 3 }} /> Semanas con avance real</span>
          <span style={{ display: 'flex', gap: 5, alignItems: 'center' }}><span style={{ width: 2, height: 14, background: '#C0203A' }} /> Hoy</span>
          <span style={{ color: '#888' }}>"Atrasada": el avance en dinero va más de 10 puntos detrás del tiempo transcurrido, o ya pasó la fecha de fin.</span>
        </div>
        {porEtapa.length === 0 ? <div style={{ color: '#888', fontSize: 13 }}>Primero agrega una etapa en Resumen.</div> : (
          <div style={{ overflowX: 'auto', border: '0.5px solid #e0e0e0', borderRadius: 10, background: '#fff' }}>
            <table style={{ borderCollapse: 'collapse', tableLayout: 'fixed' }}>
              <thead>
                <tr>
                  <th style={{ ...th, ...sticky, background: '#f6f6f6', minWidth: 170, width: 170 }} rowSpan={2}>Etapa</th>
                  <th style={{ ...th, textAlign: 'left', width: 132 }} rowSpan={2}>Inicio planeado</th>
                  <th style={{ ...th, textAlign: 'left', width: 132 }} rowSpan={2}>Fin planeado</th>
                  <th style={{ ...th, width: 110 }} rowSpan={2}>Avance</th>
                  {meses.map(m => <th key={m.k} colSpan={m.n} style={{ ...th, textAlign: 'left', borderLeft: '0.5px solid #e0e0e0' }}>{MESES[Number(m.k.slice(5, 7)) - 1]} {m.k.slice(2, 4)}</th>)}
                </tr>
                <tr>
                  {cols.map(c => <th key={c} title={`Semana del ${fechaCorta(c)}`} style={{ ...th, width: W, minWidth: W, padding: '4px 0', textAlign: 'center', fontWeight: 400, color: c === lunesHoy ? '#C0203A' : '#999' }}>{Number(c.slice(8, 10))}</th>)}
                </tr>
              </thead>
              <tbody>
                {filas.map(e => (
                  <tr key={e.id}>
                    <td style={{ ...td, ...sticky, fontWeight: 600, verticalAlign: 'middle' }}>
                      <div>{e.nombre}</div>
                      <div style={{ display: 'flex', gap: 4, marginTop: 3 }}><Chip estatus={e.estatus} />{e.estado && <span style={{ fontSize: 10, padding: '2px 8px', borderRadius: 20, background: e.estado.fondo, color: e.estado.color, fontWeight: 600 }}>{e.estado.txt}</span>}</div>
                    </td>
                    <td style={{ ...td, textAlign: 'left' }}>{celdaFecha(e, 'inicio')}</td>
                    <td style={{ ...td, textAlign: 'left' }}>{celdaFecha(e, 'fin')}</td>
                    <td style={{ ...td, fontSize: 11, lineHeight: 1.5 }}>
                      <div>Real <b>{Math.round(e.real)}%</b></div>
                      {e.esperado !== null && <div style={{ color: '#888' }}>Plan {Math.round(e.esperado)}%</div>}
                    </td>
                    {cols.map(c => {
                      const finSem = sumaDias(c, 6);
                      const plan = e.plan_inicio && e.plan_fin && e.plan_inicio <= finSem && e.plan_fin >= c;
                      const primero = plan && e.plan_inicio >= c;
                      const ultimo = plan && e.plan_fin <= finSem;
                      return (
                        <td key={c} style={{ padding: 0, height: 40, borderBottom: '0.5px solid #f0f0f0', borderLeft: c.slice(8, 10) <= '07' ? '0.5px solid #f0f0f0' : 'none', position: 'relative', background: c === lunesHoy ? '#FFF7F7' : 'transparent' }}>
                          {plan && <div style={{ position: 'absolute', top: 10, bottom: 10, left: primero ? 3 : 0, right: ultimo ? 3 : 0, background: '#D6E2F3', borderRadius: `${primero ? 4 : 0}px ${ultimo ? 4 : 0}px ${ultimo ? 4 : 0}px ${primero ? 4 : 0}px` }} />}
                          {e.reales.has(c) && <div title={`Avance capturado la semana del ${fechaCorta(c)}`} style={{ position: 'absolute', top: 17, height: 6, left: 2, right: 2, background: '#1a1a2e', borderRadius: 3 }} />}
                          {c === lunesHoy && <div style={{ position: 'absolute', top: 0, bottom: 0, left: Math.round(((dia(hoy) - dia(c)) / 7) * W), width: 2, background: '#C0203A' }} />}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {puedeCargar && filas.some(e => !e.plan_inicio || !e.plan_fin) && <div style={{ fontSize: 11, color: '#888', marginTop: 8 }}>Captura el inicio y fin planeados de cada etapa para ver su barra y si va atrasada.</div>}
      </div>
    );
  })();

  // ---------------- HOJA DE UNA CATEGORÍA (como cada pestaña del Excel)
  const hojaCategoria = (cat) => {
    const conPrecioSemana = cat.id !== 'mano_obra';
    const colsSem = conPrecioSemana ? 4 : 3;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {porEtapa.length === 0 && <div style={{ color: '#888', fontSize: 13 }}>Primero agrega una etapa en Resumen.</div>}
        {porEtapa.map(e => {
          const ps = e.ps.filter(p => p.categoria === cat.id);
          const pres = ps.reduce((s, p) => s + presP(p), 0);
          const ejc = ps.reduce((s, p) => s + ejecP(p), 0);
          const pag = ps.reduce((s, p) => s + pagadoP(p), 0);
          const editaPres = puedeCargar && e.estatus !== 'cerrada';
          const editaEj = puedeEjec && e.estatus === 'abierta';
          const plegada = cerradas[`${e.id}-${cat.id}`];
          let grupoPrev = '__';
          return (
            <div key={e.id} style={{ border: '0.5px solid #e0e0e0', borderRadius: 10, overflow: 'hidden', background: '#fff' }}>
              <div onClick={() => setCerradas({ ...cerradas, [`${e.id}-${cat.id}`]: !plegada })} style={{ background: '#1a1a2e', color: '#fff', padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', cursor: 'pointer' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>{e.nombre}</span><Chip estatus={e.estatus} />
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 12, opacity: 0.9 }}>{cat.label}: programado {$(pres)} · avanzado {$(ejc)} · pagado {$(pag)} · por devengar {$(pres - ejc)} · {ps.length} {ps.length === 1 ? 'partida' : 'partidas'}</div>
                  <Testigo por={e.ult_act_por} en={e.ult_act_en} claro />
                </div>
              </div>
              {!plegada && (
                <div>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ borderCollapse: 'collapse', minWidth: 900 + semanas.length * (colsSem * 78) }}>
                      <thead>
                        <tr>
                          <th style={{ ...th, ...sticky, background: '#f6f6f6', minWidth: 230 }} rowSpan={2}>Descripción</th>
                          <th style={th} rowSpan={2}>Unidad</th><th style={th} rowSpan={2}>Precio</th><th style={th} rowSpan={2}>Cantidad</th><th style={th} rowSpan={2}>Programado</th><th style={{ ...th, textAlign: 'left' }} rowSpan={2}>Proveedor</th>
                          {semanas.map(s => <th key={s.id} style={{ ...th, textAlign: 'center', borderLeft: '0.5px solid #e0e0e0' }} colSpan={colsSem}>{s.etiqueta} <span style={{ fontWeight: 400, color: '#999' }}>{fechaCorta(s.fecha)}</span></th>)}
                          <th style={{ ...th, borderLeft: '0.5px solid #e0e0e0' }} rowSpan={2}>Avanzado</th><th style={th} rowSpan={2} title="Unidades reales acumuladas contra la cantidad de la partida, y lo programado a hoy">Avance en unidades</th><th style={th} rowSpan={2} title="Requisiciones pagadas cargadas a la partida">Pagado</th><th style={th} rowSpan={2} title="Programado menos lo avanzado">Por devengar</th><th style={th} rowSpan={2} title="Avanzado que todavía no se paga">Avanzado sin pagar</th>
                        </tr>
                        <tr>{semanas.map(s => (
                          <React.Fragment key={s.id}>
                            <th style={{ ...th, borderLeft: '0.5px solid #e0e0e0', color: '#1D4ED8' }} title="Unidades programadas para esa semana">Prog.</th><th style={th} title="Unidades reales de esa semana">Real</th>{conPrecioSemana && <th style={th}>Precio</th>}<th style={th}>Valor</th>
                          </React.Fragment>
                        ))}</tr>
                      </thead>
                      <tbody>
                        {ps.map(p => {
                          const filaGrupo = p.grupo && p.grupo !== grupoPrev ? <tr key={`g-${p.id}`}><td colSpan={11 + semanas.length * colsSem} style={{ ...td, textAlign: 'left', fontSize: 11, fontWeight: 700, color: '#888', background: '#fafafa' }}>{editaPres ? <Celda valor={p.grupo} onGuardar={v => renombrarGrupo(e, cat.id, p.grupo, v)} ancho={260} alinear="left" title="Cambia el título de todas las partidas de este grupo" /> : p.grupo}</td></tr> : null;
                          grupoPrev = p.grupo || '__';
                          return (
                            <React.Fragment key={p.id}>
                              {filaGrupo}
                              <tr>
                                <td style={{ ...td, ...sticky }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                    <Celda valor={p.descripcion} onGuardar={v => guardarPartida(p, 'descripcion', v)} disabled={!editaPres} ancho={190} alinear="left" />
                                    {editaPres && <button onClick={() => eliminarPartida(p)} title="Eliminar partida" style={{ border: 'none', background: 'none', color: '#bbb', cursor: 'pointer', fontSize: 11 }}>Quitar</button>}
                                  </div>
                                  {editaPres && <div style={{ marginTop: 3 }}><Celda valor={p.grupo || ''} onGuardar={v => guardarPartida(p, 'grupo', v || null)} ancho={190} alinear="left" placeholder="Título (opcional)" title="Las partidas seguidas con el mismo título quedan juntas bajo una franja gris" /></div>}
                                </td>
                                <td style={td}><Celda valor={p.unidad} onGuardar={v => guardarPartida(p, 'unidad', v)} disabled={!editaPres} ancho={60} alinear="left" /></td>
                                <td style={td}><Celda valor={p.precio} numero onGuardar={v => guardarPartida(p, 'precio', v)} disabled={!editaPres} ancho={104} /></td>
                                <td style={td}><Celda valor={p.cantidad} numero onGuardar={v => guardarPartida(p, 'cantidad', v)} disabled={!editaPres} ancho={104} /></td>
                                <td style={{ ...td, fontWeight: 600 }}>{$(presP(p))}{Number(p.ampliado) > 0 && <div style={{ fontSize: 10, color: '#B45309', fontWeight: 400 }} title="Presupuesto extra autorizado por una requisición que rebasó">+{$(p.ampliado)}</div>}</td>
                                <td style={{ ...td, textAlign: 'left' }}>
                                  {puedeCompras && e.estatus !== 'cerrada'
                                    ? <select value={p.proveedor_id || ''} onChange={ev => asignarProveedor(p, ev.target.value)} style={{ ...inp, width: 140, padding: '3px 4px' }}>
                                        <option value="">Sin proveedor</option>{provs.filter(x => x.id === p.proveedor_id || (x.activo && (!x.desarrollo_id || !frente.desarrollo_id || x.desarrollo_id === frente.desarrollo_id))).map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}
                                      </select>
                                    : <span style={{ fontSize: 11, color: '#555' }}>{provs.find(x => x.id === p.proveedor_id)?.nombre || '—'}</span>}
                                </td>
                                {semanas.map(s => {
                                  const r = ejPor.get(p.id)?.get(s.id);
                                  return (
                                    <React.Fragment key={s.id}>
                                      <td style={{ ...td, borderLeft: '0.5px solid #f0f0f0', background: '#F5F8FD' }}><Celda valor={uProg(p, s.id) || ''} numero onGuardar={v => guardarProg(p, s, v)} disabled={!editaPres} ancho={58} title="Unidades programadas para esa semana" /></td>
                                      <td style={td}><Celda valor={r ? Number(r.unidades) || '' : ''} numero onGuardar={v => guardarEj(p, s, 'unidades', v)} disabled={!editaEj} ancho={62} /></td>
                                      {conPrecioSemana && <td style={td}><Celda valor={r?.precio ?? ''} numero placeholder={String(p.precio)} onGuardar={v => guardarEj(p, s, 'precio', v)} disabled={!editaEj} ancho={62} title="Precio real de esa semana (si es distinto al presupuestado)" /></td>}
                                      <td style={{ ...td, color: valor(p, s.id) ? '#1a1a2e' : '#ccc' }}>{valor(p, s.id) ? $(valor(p, s.id)) : '-'}{vProg(p, s.id) > 0 && <div style={{ fontSize: 10, color: '#1D4ED8' }}>prog. {$(vProg(p, s.id))}</div>}</td>
                                    </React.Fragment>
                                  );
                                })}
                                <td style={{ ...td, fontWeight: 600, borderLeft: '0.5px solid #f0f0f0' }}>{$(ejecP(p))}</td>
                                <td style={{ ...td, minWidth: 150 }}>{(() => {
                                  const cant = Number(p.cantidad || 0), real = ejUP(p), prog = progUP(p), progHoy = progUHoy(p);
                                  const atraso = prog > 0 && real + 1e-9 < progHoy;
                                  return (
                                    <>
                                      <div><strong style={{ color: cant > 0 && real > cant ? '#C0392B' : '#1a1a2e' }}>{cant > 0 ? `${pct(real, cant)}%` : '-'}</strong> <span style={{ color: '#555' }}>{fmtN(real)} de {fmtN(cant)} {p.unidad || ''}</span></div>
                                      {prog > 0 && <div style={{ fontSize: 10, color: atraso ? '#C0392B' : '#1D4ED8' }}>programa a hoy {fmtN(progHoy)}{atraso ? ` · faltan ${fmtN(progHoy - real)}` : ''}</div>}
                                      {prog > 0 && Math.abs(prog - cant) > 1e-6 && <div style={{ fontSize: 10, color: prog > cant ? '#C0392B' : '#888' }}>{prog > cant ? `programado ${fmtN(prog)}, más que la cantidad` : `sin programar ${fmtN(cant - prog)}`}</div>}
                                    </>
                                  );
                                })()}</td>
                                <td style={td} title={porPagarP(p) > 0 ? `En trámite de pago: ${$(porPagarP(p))}` : ''}>{pagadoP(p) ? $(pagadoP(p)) : '-'}{porPagarP(p) > 0 && <div style={{ fontSize: 10, color: '#1D4ED8' }}>en trámite {$(porPagarP(p))}</div>}</td>
                                <td style={{ ...td, color: presP(p) - ejecP(p) < 0 ? '#C0392B' : '#555' }}>{$(presP(p) - ejecP(p))}</td>
                                <td style={{ ...td, color: '#555' }}>{ejecP(p) - pagadoP(p) ? $(ejecP(p) - pagadoP(p)) : '-'}</td>
                              </tr>
                            </React.Fragment>
                          );
                        })}
                        {ps.length === 0 && <tr><td colSpan={11 + semanas.length * colsSem} style={{ ...td, textAlign: 'left', color: '#888', padding: 12 }}>Sin partidas en esta categoría.</td></tr>}
                        <tr>
                          <td style={{ ...td, ...sticky, fontWeight: 700 }}>Total</td><td style={td}></td><td style={td}></td><td style={td}></td><td style={{ ...td, fontWeight: 700 }}>{$(pres)}</td><td style={td}></td>
                          {semanas.map(s => (
                            <React.Fragment key={s.id}><td style={{ ...td, background: '#F5F8FD', fontSize: 10, color: '#1D4ED8' }}>{ps.reduce((a, p) => a + vProg(p, s.id), 0) ? $(ps.reduce((a, p) => a + vProg(p, s.id), 0)) : ''}</td><td style={td}></td>{conPrecioSemana && <td style={td}></td>}<td style={{ ...td, fontWeight: 700 }}>{$(ps.reduce((a, p) => a + valor(p, s.id), 0))}</td></React.Fragment>
                          ))}
                          <td style={{ ...td, fontWeight: 700 }}>{$(ejc)}</td><td style={{ ...td, fontWeight: 700 }}>{pct(ejc, pres)}%</td><td style={{ ...td, fontWeight: 700 }}>{$(pag)}</td><td style={{ ...td, fontWeight: 700, color: pres - ejc < 0 ? '#C0392B' : undefined }}>{$(pres - ejc)}</td><td style={{ ...td, fontWeight: 700 }}>{$(ejc - pag)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  {editaPres && <div style={{ padding: '8px 14px', display: 'flex', gap: 8, flexWrap: 'wrap' }}><button onClick={() => agregarPartida(e, cat.id)} style={btn}>Agregar partida</button>{porEtapa.some(o => o.id !== e.id && o.ps.some(p => p.categoria === cat.id)) && <button onClick={() => setCopiarA({ etapa: e, categoria: cat.id })} style={btn}>Copiar de otra etapa</button>}</div>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div>
      <button onClick={onVolver} style={{ ...btn, marginBottom: 12 }}>Volver a los frentes</button>
      <div style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 18, fontWeight: 700, color: '#1a1a2e' }}>{frente.nombre}</div>
        <div style={{ fontSize: 12, color: '#888' }}>{[frente.desarrollos?.nombre, frente.etapa_desarrollo, frente.viviendas ? `${frente.viviendas} viviendas` : null, frente.lugar].filter(Boolean).join(' · ')}</div>
        <Testigo por={ultAct.por} en={ultAct.en} />
      </div>
      <div style={{ display: 'flex', gap: 2, borderBottom: '0.5px solid #e0e0e0', marginBottom: 16, overflowX: 'auto' }}>
        {[{ id: 'resumen', label: 'Resumen' }, { id: 'gantt', label: 'Gantt' }, ...CATEGORIAS].map(t => (
          <button key={t.id} onClick={() => setTab(t.id)} style={{ padding: '9px 16px', border: 'none', background: 'none', cursor: 'pointer', fontSize: 13, whiteSpace: 'nowrap', fontWeight: tab === t.id ? 600 : 400, color: tab === t.id ? '#1a1a2e' : '#888', borderBottom: tab === t.id ? '2px solid #1a1a2e' : '2px solid transparent' }}>{t.label}</button>
        ))}
      </div>
      {tab === 'resumen' ? resumenTab : tab === 'gantt' ? ganttTab : hojaCategoria(CATEGORIAS.find(c => c.id === tab))}
      {copiarA && (
        <ModalCopiarPartidas destino={copiarA.etapa} etapas={etapas} partidas={partidas} categoriaInicial={copiarA.categoria} puedeCompras={puedeCompras}
          onCerrar={() => setCopiarA(null)} onCopiado={() => { setCopiarA(null); cargar(); }} />
      )}
      {modalAmp && (
        <ModalAmpliacion etapa={modalAmp} ejecutado={modalAmp.ejc} onCerrar={() => setModalAmp(null)}
          onListo={(monto, motivo) => { avisar(['Gerente de Construcción', 'Super Admin'], 'Ampliación de presupuesto por autorizar', `${frente.nombre} · ${modalAmp.nombre} · ${$(monto)} · ${motivo}`); setModalAmp(null); cargar(); }} />
      )}
    </div>
  );
}

export default function Programa() {
  const isMobile = useIsMobile();
  const [frente, setFrente] = useState(null);
  return (
    <div style={{ padding: isMobile ? '1rem' : '2rem' }}>
      <h2 style={{ fontSize: isMobile ? '16px' : '20px', fontWeight: '500', color: '#1a1a2e', marginBottom: '4px' }}>Programa</h2>
      <div style={{ fontSize: '12px', color: '#888', marginBottom: '1rem' }}>Programa de obra por torre y etapa: presupuesto por categoría y ejecución semanal</div>
      {frente ? <DetalleFrente key={frente.id} frente={frente} onVolver={() => setFrente(null)} /> : <ListaFrentes onAbrir={setFrente} />}
    </div>
  );
}
