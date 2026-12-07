import React, { useState, useEffect } from 'react';
import { supabase } from './supabase';
import Expedientes from './Expedientes';
import { InputDinero } from './dinero';
import { usePuede } from './PermisosContext';
import { cargarFirmantes, construirLiquidacionPdf } from './liquidacionPdf';

// FIX: Titulación ahora solo trabaja el Paso 2 (Titulación -> Escritura)
// — el Paso 1 (Avance de obra, DTU, Lista para avalúo) lo captura el
// módulo de Construcción, en la misma tabla titulacion_seguimiento, y
// aquí se muestra nada más como referencia (solo lectura). Además, la
// lista solo incluye unidades cuyo expediente (movimiento Apartado) ya
// tiene la casilla "Expediente completo" activada por su responsable en
// Expedientes — antes mostraba cualquier unidad Vendida sin importar el
// expediente.
const ROLES_GERENTE = ['Gerente Editor', 'Gerente Operador'];

const PASO2 = [
  { campo: 'saldo_cobrado', label: 'Saldo cobrado' },
  { campo: 'asignar_sofom', label: 'Asignar SOFOM' },
  { campo: 'autorizacion_financiera_1', label: 'Autorización financiera 1', campoPath: 'autorizacion_financiera_1_path', campoMonto: 'autorizacion_financiera_1_monto' },
  { campo: 'autorizacion_financiera_2', label: 'Autorización financiera 2', campoPath: 'autorizacion_financiera_2_path', campoMonto: 'autorizacion_financiera_2_monto' },
  // El archivo de la liquidación final lo genera Cobranza al marcarla completada; aquí solo se ve.
  { campo: 'liquidacion_final', label: 'Liquidación final', desdeCobranza: true },
  { campo: 'carta_liberacion', label: 'Carta liberación', campoPath: 'carta_liberacion_path' },
];
const TRAMITES = [
  { campo: 'cna_agua', label: 'CNA / Agua', campoPath: 'cna_agua_path' },
  { campo: 'cuotas_predial', label: 'Cuotas / Predial', campoPath: 'cuotas_predial_path' },
];

const VACIO = {
  avance_obra_pct: 0, dtu: false, lista_avaluo: false,
  fecha_solicitud_avaluo: '', fecha_terminacion_avaluo: '',
  fecha_solicitud_seguro_calidad: '', fecha_terminacion_seguro_calidad: '',
  saldo_cobrado: false, asignar_sofom: false,
  autorizacion_financiera_1: false, autorizacion_financiera_2: false,
  liquidacion_final: false, carta_liberacion: false,
  cna_agua: false, cuotas_predial: false,
  cna_agua_path: null, cuotas_predial_path: null, carta_liberacion_path: null, avaluo_path: null,
  autorizacion_financiera_1_path: null, autorizacion_financiera_2_path: null,
  autorizacion_financiera_1_monto: 0, autorizacion_financiera_2_monto: 0,
};

export function calcularEtapa(s) {
  const paso1 = s.dtu && s.lista_avaluo;
  const avaluoListo = !!s.fecha_terminacion_avaluo;
  const paso2 = paso1 && avaluoListo && PASO2.every(p => s[p.campo]);
  if (paso2) return 'Escriturado';
  if (paso1) return 'Titulación';
  return 'Contrato y Expediente';
}

const COLOR_ETAPA = {
  'Contrato y Expediente': '#F59E0B',
  'Titulación': '#3B82F6',
  'Escriturado': '#10B981',
};

function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState(window.innerWidth < 768);
  React.useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handler);
    return () => window.removeEventListener('resize', handler);
  }, []);
  return isMobile;
}

export default function Titulacion({ miRol, miAgente }) {
  const isMobile = useIsMobile();
  const [desarrollos, setDesarrollos] = useState([]);
  const [unidades, setUnidades] = useState([]);
  const [seguimientos, setSeguimientos] = useState({});
  const [compradores, setCompradores] = useState({});
  const [tiposCompra, setTiposCompra] = useState({});
  const [desarrolloSel, setDesarrolloSel] = useState('');
  const [etapaSel, setEtapaSel] = useState('');
  const [buscar, setBuscar] = useState('');
  // Contado enviado a Titulación antes de poder titularse: "Por liberar".
  const [porLiberar, setPorLiberar] = useState({});
  // Lo libera Admin/Tesorería en Expedientes. Mientras tanto Titulación lo ve pero no avanza.
  const esPorLiberar = (id) => !!porLiberar[id];
  const [semanaSel, setSemanaSel] = useState(''); // '', 'actual' o 'anterior': solo las escrituradas en esa semana (lunes a domingo)
  const [cotejoSel, setCotejoSel] = useState('');
  const [generandoEstado, setGenerandoEstado] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [unidadAbierta, setUnidadAbierta] = useState(null);
  const [form, setForm] = useState(VACIO);
  const [liquidacionesCobranza, setLiquidacionesCobranza] = useState({});
  const [guardando, setGuardando] = useState(false);
  const [subiendoTramite, setSubiendoTramite] = useState(null);
  // FIX: apartado "Expedientes" dentro de Titulación — de solo lectura,
  // muestra los expedientes ya enviados a Titulación (embebe el
  // componente Expedientes en modo soloEnviadosATitulacion). Pensado
  // sobre todo para el rol Titulación, que no tiene acceso al módulo
  // de Expedientes por su cuenta.
  const [vista, setVista] = useState('seguimiento');

  useEffect(() => { cargarTodo(); }, []);

  const desarrollosPermitidos = ROLES_GERENTE.includes(miRol)
    ? desarrollos.filter(d => (miAgente?.desarrollos_cargo || []).includes(d.nombre))
    : desarrollos;
  const idsPermitidos = desarrollosPermitidos.map(d => d.id);
  // FIX: el Gerente Operador solo puede VER Titulación (sin editar
  // fechas, casillas ni cargar archivos).
  const puede = usePuede();
  const puedeEditarSeg = puede('titulacion.editar_seguimiento');
  const puedeArchivos = puede('titulacion.cargar_archivos');
  const puedeMontos = puede('titulacion.capturar_montos');
  const puedeVerLiquidacion = puede('titulacion.ver_liquidacion');
  const soloLectura = !puedeEditarSeg && !puedeArchivos && !puedeMontos;

  const cargarTodo = async () => {
    setCargando(true);
    const { data: des } = await supabase.from('desarrollos').select('id, nombre').eq('activo', true).order('nombre');
    setDesarrollos(des || []);
    const mapaNombres = {};
    (des || []).forEach(d => { mapaNombres[d.id] = d.nombre; });

    // FIX: el expediente vive en el movimiento de Apartado — pero ese
    // MISMO registro se convierte en 'Vendida' editando su tipo en
    // Historial de Movimientos (no se crea una fila nueva), así que hay
    // que seguir tomándolo en cuenta con tipo 'Apartado' O 'Vendida' o
    // desaparece de Titulación en cuanto se registra la venta. Se
    // filtra por "enviar_titulacion" (casilla independiente de
    // "expediente completo" que solo el responsable enciende/apaga en
    // Expedientes) sin esperar a que la unidad tenga estatus='Vendido'.
    const { data: apartados } = await supabase.from('movimientos')
      .select('id, unidad_id, contacto_nombre, tipo_compra, enviar_titulacion, titulacion_por_liberar, created_at')
      .in('tipo', ['Apartado', 'Vendida']).eq('enviar_titulacion', true)
      .order('created_at', { ascending: false });
    const apartadoPorUnidad = {};
    (apartados || []).forEach(m => { if (!apartadoPorUnidad[m.unidad_id]) apartadoPorUnidad[m.unidad_id] = m; });
    const idsConExpediente = Object.keys(apartadoPorUnidad);
    if (idsConExpediente.length === 0) {
      setUnidades([]); setSeguimientos({}); setCompradores({}); setTiposCompra({}); setCargando(false);
      return;
    }
    const mapaTipos = {};
    const mapaPorLiberar = {};
    idsConExpediente.forEach(id => { mapaTipos[id] = apartadoPorUnidad[id]?.tipo_compra; mapaPorLiberar[id] = !!apartadoPorUnidad[id]?.titulacion_por_liberar && apartadoPorUnidad[id]?.tipo_compra === 'Contado'; });
    setTiposCompra(mapaTipos);
    setPorLiberar(mapaPorLiberar);

    const { data: inv } = await supabase.from('inventario')
      .select('id, numero, desarrollo_id, precio_lista_respaldo')
      .in('id', idsConExpediente)
      .order('numero');
    const invConExpediente = (inv || []).map(u => ({ ...u, desarrollo_nombre: mapaNombres[u.desarrollo_id] || '' }));
    setUnidades(invConExpediente);

    const { data: seg } = await supabase.from('titulacion_seguimiento').select('*').in('unidad_id', idsConExpediente);
    const mapa = {};
    (seg || []).forEach(s => { mapa[s.unidad_id] = s; });
    setSeguimientos(mapa);

    // Liquidación final que Cobranza marcó como completada (archivo para ver).
    const { data: liqs } = await supabase.from('cobranza_seguimiento')
      .select('unidad_id, liquidacion_final_completada, liquidacion_final_path')
      .in('unidad_id', idsConExpediente);
    const mapaLiq = {};
    (liqs || []).forEach(l => { if (l.liquidacion_final_completada && l.liquidacion_final_path) mapaLiq[l.unidad_id] = l.liquidacion_final_path; });
    setLiquidacionesCobranza(mapaLiq);

    // FIX: el contacto ya viene directo del mismo registro (Apartado o
    // Vendida, según en qué vaya la unidad) — antes se buscaba aparte
    // un movimiento 'Vendida' distinto, pero ambos son la misma fila.
    const mapaComp = {};
    idsConExpediente.forEach(id => { mapaComp[id] = apartadoPorUnidad[id]?.contacto_nombre; });
    setCompradores(mapaComp);

    setCargando(false);
  };

  // Unidades que cumplen los filtros de proyecto y cotejo (las tarjetas de etapa cuentan sobre estas, para que
  // al elegir una etapa las otras tarjetas no se pongan en cero).
  const unidadesSinEtapa = unidades.filter(u => {
    if (ROLES_GERENTE.includes(miRol) && !idsPermitidos.includes(u.desarrollo_id)) return false;
    if (desarrolloSel && u.desarrollo_nombre !== desarrolloSel) return false;
    if (buscar.trim()) {
      const q = buscar.trim().toLowerCase();
      const texto = `${compradores[u.id] || ''} ${u.desarrollo_nombre || ''} ${u.numero || ''}`.toLowerCase();
      if (!texto.includes(q)) return false;
    }
    if (cotejoSel === 'cotejadas' && !liquidacionesCobranza[u.id]) return false;
    if (cotejoSel === 'sin_cotejar' && liquidacionesCobranza[u.id]) return false;
    return true;
  });
  // Semana de lunes a domingo (0 = la actual, -1 = la anterior) y cuándo se escrituró cada unidad
  // (el sistema estampa la fecha en el momento en que la unidad pasa a Escriturado).
  const rangoSemana = (offset) => {
    const ini = new Date(); ini.setHours(0, 0, 0, 0); ini.setDate(ini.getDate() - ((ini.getDay() + 6) % 7) + offset * 7);
    const fin = new Date(ini); fin.setDate(fin.getDate() + 6); fin.setHours(23, 59, 59, 999);
    return { ini, fin };
  };
  const semanas = { actual: rangoSemana(0), anterior: rangoSemana(-1) };
  const escrituradaEn = (u, r) => {
    const f = seguimientos[u.id]?.escriturado_en;
    if (!f) return false;
    const d = new Date(f);
    return d >= r.ini && d <= r.fin;
  };
  const porEtapa = etapaSel ? unidadesSinEtapa.filter(u => calcularEtapa(seguimientos[u.id] || VACIO) === etapaSel) : unidadesSinEtapa;
  const unidadesVisibles = semanaSel ? porEtapa.filter(u => escrituradaEn(u, semanas[semanaSel])) : porEtapa;
  const escritasSemana = { actual: unidadesSinEtapa.filter(u => escrituradaEn(u, semanas.actual)).length, anterior: unidadesSinEtapa.filter(u => escrituradaEn(u, semanas.anterior)).length };
  const fechaSemana = (r) => `${r.ini.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).replace('.', '')} – ${r.fin.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).replace('.', '')}`;

  const abrirUnidad = async (u) => {
    setUnidadAbierta(u);
    setForm({ ...VACIO, ...(seguimientos[u.id] || {}) });
    // La liquidación final la sube Cobranza en cualquier momento: se vuelve a
    // consultar al abrir la unidad para no depender de lo cargado antes.
    const { data } = await supabase.from('cobranza_seguimiento')
      .select('liquidacion_final_completada, liquidacion_final_path').eq('unidad_id', u.id).maybeSingle();
    setLiquidacionesCobranza(prev => {
      const n = { ...prev };
      if (data?.liquidacion_final_completada && data?.liquidacion_final_path) n[u.id] = data.liquidacion_final_path;
      else delete n[u.id];
      return n;
    });
  };

  const guardar = async () => {
    if (!puedeEditarSeg && !puedeMontos) return;
    // Por liberar: se pueden cargar los documentos y capturar el seguimiento, pero no se cierra como Escriturado hasta liberarlo.
    if (esPorLiberar(unidadAbierta.id) && calcularEtapa(form) === 'Escriturado') { alert('Este contado está POR LIBERAR: puedes cargar los documentos, pero no se puede dejar como Escriturado hasta que Admin o Tesorería lo liberen en Expedientes.'); return; }
    setGuardando(true);
    const { data: { user } } = await supabase.auth.getUser();
    const payload = {
      unidad_id: unidadAbierta.id,
      desarrollo_id: unidadAbierta.desarrollo_id,
      fecha_solicitud_avaluo: form.fecha_solicitud_avaluo || null,
      fecha_terminacion_avaluo: form.fecha_terminacion_avaluo || null,
      fecha_solicitud_seguro_calidad: form.fecha_solicitud_seguro_calidad || null,
      fecha_terminacion_seguro_calidad: form.fecha_terminacion_seguro_calidad || null,
      saldo_cobrado: !!form.saldo_cobrado,
      asignar_sofom: !!form.asignar_sofom,
      autorizacion_financiera_1: !!form.autorizacion_financiera_1,
      autorizacion_financiera_2: !!form.autorizacion_financiera_2,
      // Estos montos se reflejan solos en Cobranza (Financiera 1 y 2).
      autorizacion_financiera_1_monto: Math.round((Number(form.autorizacion_financiera_1_monto) || 0) * 100) / 100,
      autorizacion_financiera_2_monto: Math.round((Number(form.autorizacion_financiera_2_monto) || 0) * 100) / 100,
      liquidacion_final: !!form.liquidacion_final,
      carta_liberacion: !!form.carta_liberacion,
      cna_agua: !!form.cna_agua,
      cuotas_predial: !!form.cuotas_predial,
      actualizado_por: user?.email || null,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase.from('titulacion_seguimiento')
      .upsert(payload, { onConflict: 'unidad_id' })
      .select().single();
    setGuardando(false);
    if (!error && data) {
      setSeguimientos(prev => ({ ...prev, [unidadAbierta.id]: data }));
      setUnidadAbierta(null);
    }
  };

  // FIX: subir el comprobante de un trámite (CNA/Agua, Cuotas/Predial) —
  // guarda de inmediato en Storage + titulacion_seguimiento, sin esperar
  // al botón "Guardar" general (mismo patrón que el comprobante de pago
  // en Cobranza).
  const handleSubirTramite = async (campoPath, archivo) => {
    if (!archivo || !puedeArchivos) return;
    setSubiendoTramite(campoPath);
    const ext = archivo.name.split('.').pop();
    const path = `${unidadAbierta.id}/${campoPath}-${Date.now()}.${ext}`;
    const { error: errUpload } = await supabase.storage.from('titulacion').upload(path, archivo);
    if (errUpload) { setSubiendoTramite(null); alert('No se pudo subir el archivo: ' + errUpload.message); return; }
    const { data: { user } } = await supabase.auth.getUser();
    const { data, error } = await supabase.from('titulacion_seguimiento')
      .upsert({
        unidad_id: unidadAbierta.id, desarrollo_id: unidadAbierta.desarrollo_id,
        [campoPath]: path, actualizado_por: user?.email || null, updated_at: new Date().toISOString(),
      }, { onConflict: 'unidad_id' })
      .select().single();
    setSubiendoTramite(null);
    if (!error && data) {
      setForm(f => ({ ...f, [campoPath]: path }));
      setSeguimientos(prev => ({ ...prev, [unidadAbierta.id]: data }));
    }
  };

  const verArchivoTramite = async (path) => {
    const { data } = await supabase.storage.from('titulacion').createSignedUrl(path, 300);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank');
  };

  const verLiquidacionFinal = async (path) => {
    const { data } = await supabase.storage.from('cobranza').createSignedUrl(path, 300);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank');
  };

  const descargarLiquidacionFinal = async (path, unidad) => {
    const nombre = `Liquidación final ${unidad?.numero || ''}${compradores[unidad?.id] ? ' - ' + compradores[unidad.id] : ''}.pdf`.replace(/\s+/g, ' ');
    const { data, error } = await supabase.storage.from('cobranza').createSignedUrl(path, 300, { download: nombre });
    if (error || !data?.signedUrl) { alert('No se pudo descargar el archivo: ' + (error?.message || '')); return; }
    const a = document.createElement('a');
    a.href = data.signedUrl;
    a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
  };

  // Estado de cuenta en vivo: arma la liquidación con lo que Cobranza lleve
  // capturado hasta hoy (pagos, cuotas) y los montos de autorización
  // financiera de esta misma pantalla — sin esperar a que Cobranza coteje.
  const generarEstadoDeCuenta = async (unidad, accion) => {
    if (generandoEstado) return;
    // La pestaña se abre antes del await para que el navegador no la bloquee.
    const ventana = accion === 'ver' ? window.open('', '_blank') : null;
    setGenerandoEstado(true);
    try {
      const [{ data: movs }, { data: pagos }, { data: cob }, { data: tit }, firmantes] = await Promise.all([
        supabase.from('movimientos').select('tipo, contacto_nombre, monto, tipo_compra, created_at')
          .eq('unidad_id', unidad.id).in('tipo', ['Vendida', 'Apartado']).order('created_at', { ascending: false }),
        supabase.from('cobranza_pagos').select('monto, fecha, tipo_pago').eq('unidad_id', unidad.id).order('fecha'),
        supabase.from('cobranza_seguimiento').select('cuotas_condominales, financiera_1_recibido, financiera_2_recibido').eq('unidad_id', unidad.id).maybeSingle(),
        supabase.from('titulacion_seguimiento').select('autorizacion_financiera_1_monto, autorizacion_financiera_2_monto').eq('unidad_id', unidad.id).maybeSingle(),
        cargarFirmantes(supabase),
      ]);
      const venta = (movs || []).find(m => m.tipo === 'Vendida') || (movs || [])[0] || {};
      const { doc, cliente } = await construirLiquidacionPdf({
        cliente: venta.contacto_nombre || compradores[unidad.id], tipoCompra: venta.tipo_compra || tiposCompra[unidad.id],
        unidadNumero: unidad.numero, desarrolloNombre: unidad.desarrollo_nombre,
        valorVenta: Number(venta.monto || 0),
        pagado: (pagos || []).reduce((t, p) => t + Number(p.monto || 0), 0), pagos: pagos || [],
        // En el estado de cuenta de Titulación, lo autorizado a la financiera ya aparece como abonado para que el
        // cliente vea cuánto le presta la institución y cuánto le queda por pagar. Cuando Tesorería registra lo
        // recibido en bancos, se usa ese monto en lugar del autorizado.
        f1: cob?.financiera_1_recibido ?? tit?.autorizacion_financiera_1_monto ?? 0,
        f2: cob?.financiera_2_recibido ?? tit?.autorizacion_financiera_2_monto ?? 0,
        f1Autorizado: tit?.autorizacion_financiera_1_monto, f2Autorizado: tit?.autorizacion_financiera_2_monto,
        cuotas: cob?.cuotas_condominales, firmantes, preliminar: true,
      });
      if (accion === 'ver') {
        const url = URL.createObjectURL(doc.output('blob'));
        if (ventana) ventana.location.href = url; else window.open(url, '_blank');
      } else {
        doc.save(`${cliente} - Estado de cuenta.pdf`);
      }
    } catch (err) {
      if (ventana) ventana.close();
      alert('No se pudo generar el estado de cuenta: ' + (err?.message || err));
    } finally {
      setGenerandoEstado(false);
    }
  };

  const conteos = { 'Contrato y Expediente': 0, 'Titulación': 0, 'Escriturado': 0 };
  unidadesSinEtapa.forEach(u => { conteos[calcularEtapa(seguimientos[u.id] || VACIO)]++; });

  return (
    <div style={{ padding: isMobile ? '1rem' : '2rem' }}>
      <h2 style={{ fontSize: isMobile ? '16px' : '20px', fontWeight: '500', color: '#1a1a2e', marginBottom: '4px' }}>Titulación</h2>
      <div style={{ fontSize: '12px', color: '#888', marginBottom: '1rem' }}>Unidades vendidas con expediente completo, hasta escrituración</div>

      {/* Pestañas: seguimiento del Paso 2, o los expedientes ya enviados
          (de solo lectura) */}
      <div style={{ display: 'flex', gap: '4px', marginBottom: '1.25rem', borderBottom: '1px solid #e0e0e0' }}>
        <button onClick={() => setVista('seguimiento')}
          style={{ padding: '10px 18px', border: 'none', background: 'none', cursor: 'pointer', fontSize: '14px', fontWeight: vista === 'seguimiento' ? '600' : '400', color: vista === 'seguimiento' ? '#1a1a2e' : '#888', borderBottom: vista === 'seguimiento' ? '2px solid #1a1a2e' : '2px solid transparent' }}>
          Seguimiento
        </button>
        <button onClick={() => setVista('expedientes')}
          style={{ padding: '10px 18px', border: 'none', background: 'none', cursor: 'pointer', fontSize: '14px', fontWeight: vista === 'expedientes' ? '600' : '400', color: vista === 'expedientes' ? '#1a1a2e' : '#888', borderBottom: vista === 'expedientes' ? '2px solid #1a1a2e' : '2px solid transparent' }}>
          Expedientes
        </button>
      </div>

      {vista === 'expedientes' && <Expedientes miRol={miRol} miAgente={miAgente} soloEnviadosATitulacion />}

      {vista === 'seguimiento' && (<>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '1rem' }}>
        <input placeholder='Buscar por cliente, desarrollo o unidad...' value={buscar} onChange={e => setBuscar(e.target.value)}
          style={{ width: isMobile ? '100%' : '280px', padding: '10px 12px', border: '0.5px solid #ddd', borderRadius: '8px', fontSize: '13px', boxSizing: 'border-box', background: '#fff' }} />
        <select value={desarrolloSel} onChange={e => setDesarrolloSel(e.target.value)}
          style={{ padding: '8px 12px', border: '0.5px solid #ddd', borderRadius: '8px', fontSize: '13px', background: '#fff' }}>
          <option value=''>Todos los proyectos</option>
          {desarrollosPermitidos.map(d => <option key={d.id} value={d.nombre}>{d.nombre}</option>)}
        </select>
        <select value={etapaSel} onChange={e => setEtapaSel(e.target.value)}
          style={{ padding: '8px 12px', border: '0.5px solid #ddd', borderRadius: '8px', fontSize: '13px', background: '#fff' }}>
          <option value=''>Todas las etapas</option>
          {Object.keys(COLOR_ETAPA).map(e => <option key={e} value={e}>{e}</option>)}
        </select>
        <select value={semanaSel} onChange={e => setSemanaSel(e.target.value)}
          style={{ padding: '8px 12px', border: '0.5px solid #ddd', borderRadius: '8px', fontSize: '13px', background: semanaSel ? '#EEF2FF' : '#fff' }}>
          <option value=''>Escrituradas: todas</option>
          <option value='actual'>Escrituradas esta semana</option>
          <option value='anterior'>Escrituradas la semana anterior</option>
        </select>
        <select value={cotejoSel} onChange={e => setCotejoSel(e.target.value)}
          style={{ padding: '8px 12px', border: '0.5px solid #ddd', borderRadius: '8px', fontSize: '13px', background: '#fff' }}>
          <option value=''>Cotejo: todas</option>
          <option value='cotejadas'>Unidad cotejada</option>
          <option value='sin_cotejar'>Sin cotejar</option>
        </select>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr 1fr' : 'repeat(3, 1fr)', gap: '10px', marginBottom: '1.5rem', maxWidth: isMobile ? 'none' : '600px' }}>
        {Object.entries(conteos).map(([etapa, n]) => (
          <div key={etapa} role="button" tabIndex={0} title={etapaSel === etapa ? 'Quitar el filtro' : `Ver solo ${etapa}`}
            onClick={() => setEtapaSel(etapaSel === etapa ? '' : etapa)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') setEtapaSel(etapaSel === etapa ? '' : etapa); }}
            style={{ background: etapaSel === etapa ? COLOR_ETAPA[etapa] + '1A' : '#fff', border: `2px solid ${COLOR_ETAPA[etapa]}`, borderRadius: '12px', padding: '12px', cursor: 'pointer', opacity: etapaSel && etapaSel !== etapa ? 0.55 : 1, boxShadow: etapaSel === etapa ? `0 0 0 2px ${COLOR_ETAPA[etapa]}33` : 'none', transition: 'opacity .15s' }}>
            <div style={{ fontSize: '20px', fontWeight: '700', color: '#1a1a2e' }}>{n}</div>
            <div style={{ fontSize: '11px', color: '#888' }}>{etapa}</div>
          </div>
        ))}
      </div>

      {(() => {
        const dif = escritasSemana.actual - escritasSemana.anterior;
        const pctDif = escritasSemana.anterior > 0 ? Math.round((dif / escritasSemana.anterior) * 100) : null;
        const colorDif = dif > 0 ? '#10B981' : dif < 0 ? '#EF4444' : '#888';
        const bloque = (clave, titulo) => (
          <div role="button" tabIndex={0} onClick={() => setSemanaSel(semanaSel === clave ? '' : clave)} title={semanaSel === clave ? 'Quitar el filtro' : 'Ver estas unidades'}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') setSemanaSel(semanaSel === clave ? '' : clave); }}
            style={{ flex: '1 1 150px', background: semanaSel === clave ? '#EEF2FF' : '#fff', border: `1.5px solid ${semanaSel === clave ? '#6366F1' : '#e0e0e0'}`, borderRadius: '10px', padding: '10px 14px', cursor: 'pointer' }}>
            <div style={{ fontSize: '11px', color: '#888' }}>{titulo} <span style={{ color: '#bbb' }}>({fechaSemana(semanas[clave])})</span></div>
            <div style={{ fontSize: '22px', fontWeight: '700', color: '#1a1a2e' }}>{escritasSemana[clave]}</div>
          </div>
        );
        return (
          <div style={{ display: 'flex', gap: '10px', alignItems: 'stretch', flexWrap: 'wrap', marginBottom: '1.25rem', maxWidth: isMobile ? 'none' : '720px' }}>
            {bloque('anterior', 'Escrituradas semana anterior')}
            {bloque('actual', 'Escrituradas esta semana')}
            <div style={{ flex: '1 1 150px', background: '#fafafa', border: '0.5px solid #e0e0e0', borderRadius: '10px', padding: '10px 14px' }}>
              <div style={{ fontSize: '11px', color: '#888' }}>Comparativa (semana lunes a domingo)</div>
              <div style={{ fontSize: '22px', fontWeight: '700', color: colorDif }}>{dif > 0 ? '▲ +' : dif < 0 ? '▼ ' : '= '}{dif}</div>
              <div style={{ fontSize: '11px', color: colorDif }}>{pctDif === null ? (escritasSemana.actual > 0 ? 'sin escrituradas la semana anterior' : 'sin cambios') : `${pctDif > 0 ? '+' : ''}${pctDif}% vs semana anterior`}</div>
            </div>
          </div>
        );
      })()}

      {cargando ? (
        <div style={{ color: '#888', fontSize: '13px' }}>Cargando...</div>
      ) : unidadesVisibles.length === 0 ? (
        <div style={{ color: '#888', fontSize: '13px' }}>No hay unidades con expediente completo que coincidan con el filtro.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ fontSize: '12px', color: '#888' }}>{unidadesVisibles.length} {unidadesVisibles.length === 1 ? 'unidad' : 'unidades'}</div>
          {unidadesVisibles.map((u, idx) => {
            const s = seguimientos[u.id] || VACIO;
            const etapa = calcularEtapa(s);
            const totalItems = PASO2.length + 1; // +1 por avalúo (fechas)
            const hechos = PASO2.filter(p => s[p.campo]).length + (s.fecha_terminacion_avaluo ? 1 : 0);
            return (
              <div key={u.id} onClick={() => abrirUnidad(u)}
                style={{ background: esPorLiberar(u.id) ? '#FFFBF3' : '#fff', border: '0.5px solid #e0e0e0', borderRadius: '10px', padding: '12px 16px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: '15px', fontWeight: '700', color: '#1a1a2e' }}>
                    <span style={{ display: 'inline-block', minWidth: '26px', marginRight: '8px', textAlign: 'center', fontSize: '11px', fontWeight: '700', color: '#fff', background: '#1a1a2e', borderRadius: '20px', padding: '2px 8px' }}>{idx + 1}</span>
                    Unidad {u.numero || '—'}
                    <span style={{ fontSize: '12px', fontWeight: '400', color: '#888', marginLeft: '8px' }}>{u.desarrollo_nombre}</span>
                  </div>
                  <div style={{ fontSize: '13px', color: '#555', marginTop: '2px' }}>{compradores[u.id] || 'Sin comprador registrado'}</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  {esPorLiberar(u.id) && <span title="Contado enviado a Titulación. Se pueden cargar documentos; no se cierra como Escriturado hasta que se libere." style={{ fontSize: '11px', padding: '4px 10px', borderRadius: '20px', background: '#FFF4E5', color: '#B45309', fontWeight: '700' }}>Por liberar</span>}
                  {liquidacionesCobranza[u.id] && <span style={{ fontSize: '11px', padding: '4px 10px', borderRadius: '20px', background: '#EAF3DE', color: '#3B6D11', fontWeight: '700' }}>✓ Unidad cotejada</span>}
                  {tiposCompra[u.id] && <span style={{ fontSize: '13px', padding: '4px 12px', borderRadius: '20px', background: '#F3F0FF', color: '#8B5CF6', fontWeight: '600' }}>{tiposCompra[u.id]}</span>}
                  <div style={{ fontSize: '11px', color: '#888' }}>Paso 2: {hechos}/{totalItems}</div>
                  {etapa === 'Escriturado' && s.escriturado_en && <div style={{ fontSize: '11px', color: '#888' }}>Escriturada el {new Date(s.escriturado_en).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).replace('.', '')}</div>}
                  <div style={{ fontSize: '11px', fontWeight: '700', color: '#fff', background: COLOR_ETAPA[etapa], borderRadius: '20px', padding: '4px 12px' }}>{etapa}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      </>)}

      {unidadAbierta && (
        <div onClick={() => setUnidadAbierta(null)}
          style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div onClick={e => e.stopPropagation()}
            style={{ background: '#fff', borderRadius: '14px', padding: '1.5rem', width: '100%', maxWidth: '480px', maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ fontSize: '17px', fontWeight: '700', color: '#1a1a2e', marginBottom: '2px' }}>Unidad {unidadAbierta.numero || '—'} <span style={{ fontSize: '12px', fontWeight: '400', color: '#888' }}>{unidadAbierta.desarrollo_nombre}</span></div>
            <div style={{ fontSize: '13px', color: '#555', marginBottom: '6px' }}>{compradores[unidadAbierta.id] || 'Sin comprador registrado'}</div>
            <div style={{ fontSize: '11px', fontWeight: '700', color: '#fff', background: COLOR_ETAPA[calcularEtapa(form)], borderRadius: '20px', padding: '4px 12px', display: 'inline-block', marginBottom: '16px' }}>
              {calcularEtapa(form)}
            </div>

            <div style={{ background: '#f9f9f9', borderRadius: '10px', padding: '12px', marginBottom: '16px' }}>
              <div style={{ fontSize: '12px', fontWeight: '600', color: '#888', marginBottom: '6px' }}>Paso 1 (Construcción) — solo lectura</div>
              <div style={{ fontSize: '13px', color: '#333' }}>Avance de obra: <strong>{Number(form.avance_obra_pct || 0)}%</strong></div>
              <div style={{ fontSize: '13px', color: '#333' }}>DTU: <strong>{form.dtu ? 'Sí' : 'No'}</strong> · Lista para avalúo: <strong>{form.lista_avaluo ? 'Sí' : 'No'}</strong></div>
            </div>

            <div style={{ fontSize: '13px', fontWeight: '600', color: '#1a1a2e', marginBottom: '8px' }}>Avalúo</div>
            <div style={{ display: 'flex', gap: '10px', marginBottom: '16px' }}>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: '12px', color: '#555', display: 'block', marginBottom: '4px' }}>Fecha de solicitud</label>
                <input type="date" disabled={!puedeEditarSeg} value={form.fecha_solicitud_avaluo || ''}
                  onChange={e => setForm(f => ({ ...f, fecha_solicitud_avaluo: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', border: '0.5px solid #ddd', borderRadius: '8px', fontSize: '13px', boxSizing: 'border-box' }} />
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: '12px', color: '#555', display: 'block', marginBottom: '4px' }}>Fecha de terminación</label>
                <input type="date" disabled={!puedeEditarSeg} value={form.fecha_terminacion_avaluo || ''}
                  onChange={e => setForm(f => ({ ...f, fecha_terminacion_avaluo: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', border: '0.5px solid #ddd', borderRadius: '8px', fontSize: '13px', boxSizing: 'border-box' }} />
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', flexWrap: 'wrap' }}>
              {form.avaluo_path && (
                <button type="button" onClick={() => verArchivoTramite(form.avaluo_path)}
                  style={{ fontSize: '12px', padding: '4px 10px', border: '0.5px solid #ddd', borderRadius: '6px', background: '#fff', color: '#3B82F6', cursor: 'pointer' }}>
                  Ver avalúo
                </button>
              )}
              {puedeArchivos && <label style={{ fontSize: '12px', padding: '4px 10px', border: '0.5px solid #ddd', borderRadius: '6px', background: '#fff', color: '#555', cursor: 'pointer' }}>
                {subiendoTramite === 'avaluo_path' ? 'Subiendo...' : (form.avaluo_path ? 'Reemplazar avalúo' : 'Cargar avalúo')}
                <input type="file" style={{ display: 'none' }} disabled={subiendoTramite === 'avaluo_path'}
                  onChange={e => handleSubirTramite('avaluo_path', e.target.files[0])} />
              </label>}
            </div>

            <div style={{ fontSize: '13px', fontWeight: '600', color: '#1a1a2e', marginBottom: '8px' }}>Seguro de calidad</div>
            <div style={{ display: 'flex', gap: '10px', marginBottom: '16px' }}>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: '12px', color: '#555', display: 'block', marginBottom: '4px' }}>Fecha de solicitud</label>
                <input type="date" disabled={!puedeEditarSeg} value={form.fecha_solicitud_seguro_calidad || ''}
                  onChange={e => setForm(f => ({ ...f, fecha_solicitud_seguro_calidad: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', border: '0.5px solid #ddd', borderRadius: '8px', fontSize: '13px', boxSizing: 'border-box' }} />
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: '12px', color: '#555', display: 'block', marginBottom: '4px' }}>Fecha de terminación</label>
                <input type="date" disabled={!puedeEditarSeg} value={form.fecha_terminacion_seguro_calidad || ''}
                  onChange={e => setForm(f => ({ ...f, fecha_terminacion_seguro_calidad: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', border: '0.5px solid #ddd', borderRadius: '8px', fontSize: '13px', boxSizing: 'border-box' }} />
              </div>
            </div>

            <div style={{ fontSize: '13px', fontWeight: '600', color: '#1a1a2e', marginBottom: '8px' }}>Paso 2 — Titulación a Escritura</div>
            {PASO2.map(p => (
              <div key={p.campo} style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px', flexWrap: 'wrap' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#333', cursor: 'pointer' }}>
                  <input type="checkbox" disabled={!puedeEditarSeg} checked={!!form[p.campo]} onChange={e => setForm(f => ({ ...f, [p.campo]: e.target.checked }))} />
                  {p.label}
                </label>
                {p.campoMonto && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#555' }}>
                    Monto $
                    <InputDinero disabled={!puedeMontos} value={form[p.campoMonto] === 0 ? '' : form[p.campoMonto]} placeholder="0.00"
                      onChange={e => setForm(f => ({ ...f, [p.campoMonto]: e.target.value }))}
                      style={{ width: '120px', padding: '4px 8px', border: '0.5px solid #ddd', borderRadius: '6px', fontSize: '12px' }} />
                  </span>
                )}
                {p.desdeCobranza && (liquidacionesCobranza[unidadAbierta.id] ? (
                  <>
                    <span style={{ fontSize: '11px', padding: '3px 10px', borderRadius: '20px', background: '#EAF3DE', color: '#3B6D11', fontWeight: '700' }}>✓ Unidad cotejada</span>
                    {puedeVerLiquidacion && <>
                      <button type="button" onClick={() => verLiquidacionFinal(liquidacionesCobranza[unidadAbierta.id])}
                        style={{ fontSize: '12px', padding: '4px 10px', border: '0.5px solid #ddd', borderRadius: '6px', background: '#fff', color: '#3B82F6', cursor: 'pointer' }}>
                        Ver liquidación final
                      </button>
                      <button type="button" onClick={() => descargarLiquidacionFinal(liquidacionesCobranza[unidadAbierta.id], unidadAbierta)}
                        style={{ fontSize: '12px', padding: '4px 10px', border: '0.5px solid #ddd', borderRadius: '6px', background: '#fff', color: '#555', cursor: 'pointer' }}>
                        Descargar
                      </button>
                    </>}
                  </>
                ) : (
                  <>
                    <span style={{ fontSize: '11px', color: '#aaa' }}>Sin cotejar por Cobranza</span>
                    {puedeVerLiquidacion && <>
                      <button type="button" disabled={generandoEstado} onClick={() => generarEstadoDeCuenta(unidadAbierta, 'ver')}
                        style={{ fontSize: '12px', padding: '4px 10px', border: '0.5px solid #ddd', borderRadius: '6px', background: '#fff', color: '#3B82F6', cursor: 'pointer' }}>
                        {generandoEstado ? 'Generando...' : 'Ver estado de cuenta'}
                      </button>
                      <button type="button" disabled={generandoEstado} onClick={() => generarEstadoDeCuenta(unidadAbierta, 'descargar')}
                        style={{ fontSize: '12px', padding: '4px 10px', border: '0.5px solid #ddd', borderRadius: '6px', background: '#fff', color: '#555', cursor: 'pointer' }}>
                        Descargar
                      </button>
                    </>}
                  </>
                ))}
                {p.campoPath && (form[p.campoPath] ? (
                  <button type="button" onClick={() => verArchivoTramite(form[p.campoPath])}
                    style={{ fontSize: '12px', padding: '4px 10px', border: '0.5px solid #ddd', borderRadius: '6px', background: '#fff', color: '#3B82F6', cursor: 'pointer' }}>
                    Ver archivo
                  </button>
                ) : null)}
                {p.campoPath && puedeArchivos && (
                  <label style={{ fontSize: '12px', padding: '4px 10px', border: '0.5px solid #ddd', borderRadius: '6px', background: '#fff', color: '#555', cursor: 'pointer' }}>
                    {subiendoTramite === p.campoPath ? 'Subiendo...' : (form[p.campoPath] ? 'Reemplazar archivo' : 'Cargar archivo')}
                    <input type="file" style={{ display: 'none' }} disabled={subiendoTramite === p.campoPath}
                      onChange={e => handleSubirTramite(p.campoPath, e.target.files[0])} />
                  </label>
                )}
              </div>
            ))}

            <div style={{ fontSize: '13px', fontWeight: '600', color: '#1a1a2e', margin: '16px 0 8px' }}>Trámites tras carta de liberación</div>
            {TRAMITES.map(p => (
              <div key={p.campo} style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px', flexWrap: 'wrap' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#333', cursor: 'pointer' }}>
                  <input type="checkbox" disabled={!puedeEditarSeg} checked={!!form[p.campo]} onChange={e => setForm(f => ({ ...f, [p.campo]: e.target.checked }))} />
                  {p.label}
                </label>
                {form[p.campoPath] ? (
                  <button type="button" onClick={() => verArchivoTramite(form[p.campoPath])}
                    style={{ fontSize: '12px', padding: '4px 10px', border: '0.5px solid #ddd', borderRadius: '6px', background: '#fff', color: '#3B82F6', cursor: 'pointer' }}>
                    Ver archivo
                  </button>
                ) : null}
                {puedeArchivos && (
                <label style={{ fontSize: '12px', padding: '4px 10px', border: '0.5px solid #ddd', borderRadius: '6px', background: '#fff', color: '#555', cursor: 'pointer' }}>
                  {subiendoTramite === p.campoPath ? 'Subiendo...' : (form[p.campoPath] ? 'Reemplazar archivo' : 'Cargar archivo')}
                  <input type="file" style={{ display: 'none' }} disabled={subiendoTramite === p.campoPath}
                    onChange={e => handleSubirTramite(p.campoPath, e.target.files[0])} />
                </label>
                )}
              </div>
            ))}

            <div style={{ display: 'flex', gap: '8px', marginTop: '20px' }}>
              <button onClick={() => setUnidadAbierta(null)}
                style={{ flex: 1, padding: '10px', background: '#fff', color: '#666', border: '0.5px solid #ddd', borderRadius: '8px', fontSize: '13px', cursor: 'pointer' }}>
                {soloLectura ? 'Cerrar' : 'Cancelar'}
              </button>
              {(puedeEditarSeg || puedeMontos) && <button onClick={guardar} disabled={guardando}
                style={{ flex: 1, padding: '10px', background: '#C0203A', color: '#fff', border: 'none', borderRadius: '8px', fontSize: '13px', cursor: 'pointer' }}>
                {guardando ? 'Guardando...' : 'Guardar'}
              </button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
