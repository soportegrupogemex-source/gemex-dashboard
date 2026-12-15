import { EMPRESA } from './empresa';
import React, { useState, useEffect, useRef } from 'react';
import { enviarPush } from './enviarPush';
import { supabase } from './supabase';
import { usePuede } from './PermisosContext';

// FIX: "validacion_ine" y "comprobante_apartado" ahora aceptan imagen
// además de PDF (aceptaImagen). "comprobante_apartado" además admite
// varios archivos (hasta 10) — muchas veces el apartado se hace en
// varios movimientos/transferencias distintas.
// Equipo adicional: el asesor indica que la unidad lo lleva, Admin describe el equipo y un Super Admin lo autoriza;
// al autorizarlo, Construcción recibe una alerta y lo ve marcado en "Avance por unidad".
const estadoEquipo = (m) => {
  if (!m?.equipo_adicional) return null;
  if (m.equipo_adicional_autorizacion === 'autorizado') return { clave: 'autorizado', txt: 'Autorizado', fondo: '#EAF3DE', color: '#27500A' };
  if (m.equipo_adicional_autorizacion === 'rechazado') return { clave: 'rechazado', txt: 'Rechazado', fondo: '#FDECEC', color: '#C0392B' };
  if ((m.equipo_adicional_detalle || '').trim()) return { clave: 'por_autorizar', txt: 'Por autorizar', fondo: '#FFF4E5', color: '#B45309' };
  return { clave: 'por_detallar', txt: 'Por describir', fondo: '#FFF8E1', color: '#856404' };
};
const correosDeRoles = async (roles) => {
  const { data } = await supabase.from('agentes').select('correo').in('rol', roles).eq('activo', true);
  return (data || []).map(a => a.correo).filter(Boolean);
};

const DOCS_ASESOR = [
  { id: 'ine_pasaporte', label: 'INE o Pasaporte (ambas hojas)', multiple: true, maxArchivos: 4, nota: 'Hasta 4 archivos (ambas hojas del INE, o pasaporte + hojas adicionales)', avisoRojo: 'SOLO DOCUMENTOS ESCANEADOS A COLOR, NO SE ACEPTARÁN ESCANEOS CON EL CELULAR O FOTOGRAFIAS' },
  { id: 'validacion_ine', label: 'Validación INE lista nominal', nota: 'Solo si subiste INE (no aplica si subiste Pasaporte)', aceptaImagen: true },
  { id: 'comprobante_domicilio', label: 'Comprobante de domicilio (no mayor a 3 meses)', avisoRojo: 'RECIBO DESCARGADO PDF O ESCANEO DEL RECIBO FISICO, NO FOTOS O ESCANEO DE CELULAR' },
  { id: 'acta_nacimiento', label: 'Acta de nacimiento', avisoRojo: 'ACTA DESCARGADA EN PDF O ESCANEO DEL ACTA FISICA, NO FOTOS O ESCANEO DE CELULAR' },
  { id: 'acta_matrimonio', label: 'Acta de matrimonio', avisoRojo: 'ACTA DESCARGADA EN PDF O ESCANEO DEL ACTA FISICA, NO FOTOS O ESCANEO DE CELULAR' },
  { id: 'curp', label: 'CURP', avisoRojo: 'CURP DESCARGADA EN PDF O ESCANEO DE LA CURP FISICA, NO FOTOS O ESCANEO DE CELULAR' },
  { id: 'constancia_fiscal', label: 'Constancia de situación fiscal (no mayor a 3 meses)', avisoRojo: 'CONSTANCIA DESCARGADA EN PDF O ESCANEO DE LA CONSTANCIA FISICA COMPLETA, NO FOTOS O ESCANEO DE CELULAR' },
  { id: 'cotizacion', label: 'Cotización del día del apartado (a nombre del cliente)', multiple: true, maxArchivos: 3, nota: 'Hasta 3 archivos', avisoRojo: 'DESCARGADA EN PDF' },
  { id: 'comprobante_apartado', label: 'Comprobante de apartado', aceptaImagen: true, multiple: true, maxArchivos: 10, nota: 'Puedes subir hasta 10 archivos si el apartado se hizo en varios movimientos', avisoRojo: 'ARCHIVO DESCARGADO EN PDF O FOTO LEGIBLE' },
  { id: 'kyc', label: 'KYC firmado', aceptaImagen: true, avisoRojo: 'ARCHIVO EN PDF O FOTO LEGIBLE' },
  { id: 'documentos_generales', label: 'Documentos generales del cliente', avisoRojo: 'ARCHIVO EN PDF' },
  { id: 'liquidacion_gemex', label: `Preliquidación ${EMPRESA.nombreCorto}`, avisoRojo: 'ARCHIVO EN PDF' },
  { id: 'documento_adicional', label: 'Documento adicional', opcional: true, multiple: true, maxArchivos: 15, aceptaImagen: true, nota: 'Solo si aplica algún documento adicional no contemplado arriba' },
];
const DOC_ORDEN_CONTRATO = { id: 'orden_contrato', label: 'Contrato firmado' };

// FIX: checklist de documentos por tipo de compra (Infonavit, Fovissste,
// Bancario, Cofinavit) — viene del checklist oficial de Los Arrayanes.
// Contado sigue usando DOCS_ASESOR tal cual (sin Titular/Coacreditado).
// Los documentos base de identidad se repiten para Titular y, si aplica,
// Coacreditado — con id prefijado `coac_` para el coacreditado, así el
// resto del sistema (que indexa documentos por `tipo_documento` en un
// mapa plano) no necesita cambiar de forma.
const docsBaseIdentidad = (prefix) => [
  { id: `${prefix}ine_pasaporte`, label: 'Identificación Oficial Vigente (INE o Pasaporte)', multiple: true, maxArchivos: 4, nota: 'Hasta 4 archivos (ambas hojas del INE, o pasaporte + hojas adicionales)', avisoRojo: 'SOLO DOCUMENTOS ESCANEADOS A COLOR, NO SE ACEPTARÁN ESCANEOS CON EL CELULAR O FOTOGRAFIAS' },
  { id: `${prefix}acta_nacimiento`, label: 'Acta de Nacimiento', avisoRojo: 'ACTA DESCARGADA EN PDF O ESCANEO DEL ACTA FISICA, NO FOTOS O ESCANEO DE CELULAR' },
  { id: `${prefix}acta_matrimonio`, label: 'Acta de Matrimonio (si aplica)', opcional: true, avisoRojo: 'ACTA DESCARGADA EN PDF O ESCANEO DEL ACTA FISICA, NO FOTOS O ESCANEO DE CELULAR' },
  { id: `${prefix}curp`, label: 'CURP', avisoRojo: 'CURP DESCARGADA EN PDF O ESCANEO DE LA CURP FISICA, NO FOTOS O ESCANEO DE CELULAR' },
  { id: `${prefix}constancia_fiscal`, label: 'Constancia de Situación Fiscal (RFC)', avisoRojo: 'CONSTANCIA DESCARGADA EN PDF O ESCANEO DE LA CONSTANCIA FISICA COMPLETA, NO FOTOS O ESCANEO DE CELULAR' },
  { id: `${prefix}comprobante_domicilio`, label: 'Comprobante de Domicilio (no mayor a 3 meses)', avisoRojo: 'RECIBO DESCARGADO PDF O ESCANEO DEL RECIBO FISICO, NO FOTOS O ESCANEO DE CELULAR' },
];

const DOC_DEFS_FINANCIADO = {
  precalificacion_infonavit: { label: 'Precalificación Infonavit' },
  constancia_taller: { label: 'Constancia del Taller "Saber Más para Decidir Mejor"' },
  estado_cuenta_afore: { label: 'Estado de Cuenta de AFORE' },
  validacion_credito_sofom: { label: 'Validación Crédito SOFOM' },
  ultimo_talon_pago: { label: 'Último Talón de Pago' },
  recibo_nomina: { label: 'Recibo de Nómina' },
  solicitud_credito: { label: 'Solicitud de Crédito' },
  cfdi_nomina: { label: '2 últimos Comprobantes Fiscales Digitales de Nómina (CFDI)', opcional: true, multiple: true, maxArchivos: 2, nota: 'Solo para la Armada; anteriores a la fecha de la Solicitud de Crédito' },
  identificacion_militar: { label: 'Identificación Militar', nota: 'La sucursal cotejará la copia contra el original' },
  validacion_identidad_ine: { label: 'Comprobante de Validación de Identidad "INE"', opcional: true, nota: 'Lo genera la sucursal, solo cuando el cliente se identifique con INE' },
  anexo_datos_inmueble: { label: 'Formato de Anexo de Datos del Inmueble a Adquirir y Datos del Vendedor' },
  carta_designacion_notario: { label: 'Formato de Carta de Designación de Notario', nota: 'Domicilio completo: calle, número, colonia, estado, C.P., teléfonos. La fecha de emisión debe ser posterior a la pre-autorización' },
  certificado_servicios: { label: 'Certificado de Servicios', nota: 'Cofinanciamiento ISSFAM-Banjercito' },
  carta_autorizacion_banco: { label: 'Carta Autorización Banco' },
  carta_autorizacion_cofinavit: { label: 'Carta Autorización Cofinavit' },
  cotizacion: { label: 'Cotización del día del apartado (a nombre del cliente)', multiple: true, maxArchivos: 3, nota: 'Hasta 3 archivos', avisoRojo: 'DESCARGADA EN PDF' },
  liquidacion_gemex: { label: `Preliquidación ${EMPRESA.nombreCorto}` },
  documentos_generales: { label: 'Documentos generales del cliente', avisoRojo: 'ARCHIVO EN PDF' },
};

// Por tipo de compra: qué documentos específicos van para Titular y
// Coacreditado (además de los de identidad, que siempre van), y cuáles
// son EXCLUSIVOS del Titular (no se piden al coacreditado).
// FIX: "documentos_generales" (antes "Referencia bancaria") aplica a
// TODOS los tipos de compra, no solo Contado — se agrega como
// soloTitular en los 4 financiados también.
const DOCS_FINANCIADO_ESPECIFICOS = {
  Infonavit: {
    comunes: ['precalificacion_infonavit', 'constancia_taller', 'estado_cuenta_afore'],
    soloTitular: ['cotizacion', 'liquidacion_gemex', 'documentos_generales'],
    referenciasPersonales: true,
  },
  Fovissste: {
    comunes: ['validacion_credito_sofom', 'ultimo_talon_pago'],
    soloTitular: ['cotizacion', 'liquidacion_gemex', 'documentos_generales'],
    referenciasPersonales: false,
  },
  Bancario: {
    comunes: ['carta_autorizacion_banco'],
    soloTitular: ['cotizacion', 'liquidacion_gemex', 'documentos_generales'],
    referenciasPersonales: false,
  },
  // Caja Popular: todo lo de Bancario + recibo de nómina.
  'Caja Popular': {
    comunes: ['carta_autorizacion_banco', 'recibo_nomina'],
    soloTitular: ['cotizacion', 'liquidacion_gemex', 'documentos_generales'],
    referenciasPersonales: false,
  },
  // Banjercito (checklist Banje-Terreno). Los documentos de identidad del titular y,
  // si está casado, del cónyuge salen de la base de identidad (INE, acta, CURP, constancia fiscal,
  // comprobante de domicilio, acta de matrimonio).
  Banjercito: {
    comunes: [],
    soloTitular: ['solicitud_credito', 'cfdi_nomina', 'identificacion_militar', 'validacion_identidad_ine', 'anexo_datos_inmueble', 'carta_designacion_notario', 'cotizacion', 'liquidacion_gemex', 'documentos_generales'],
    referenciasPersonales: false,
  },
  Cofinavit: {
    comunes: ['precalificacion_infonavit', 'constancia_taller', 'estado_cuenta_afore'],
    soloTitular: ['carta_autorizacion_cofinavit', 'cotizacion', 'liquidacion_gemex', 'documentos_generales'],
    referenciasPersonales: true,
  },
};

// Lista de documentos a pedir para una persona (titular/coacreditado) de
// un movimiento, según su tipo_compra. Contado (o sin tipo_compra, para
// movimientos viejos de antes de este cambio) sigue usando DOCS_ASESOR.
// Banjercito con la casilla "+ ISSFAM" (cofinanciamiento ISSFAM-Banjercito) pide, además, el Certificado de Servicios.
const cfgFinanciadoDe = (movimiento) => {
  const cfg = DOCS_FINANCIADO_ESPECIFICOS[movimiento?.tipo_compra];
  if (cfg && movimiento.tipo_compra === 'Banjercito' && movimiento.tiene_issfam) return { ...cfg, soloTitular: ['certificado_servicios', ...cfg.soloTitular] };
  return cfg;
};
const docsRequeridos = (movimiento, persona = 'titular') => {
  const cfg = cfgFinanciadoDe(movimiento);
  if (!cfg) return persona === 'titular' ? DOCS_ASESOR : [];
  const prefix = persona === 'coacreditado' ? 'coac_' : '';
  const base = docsBaseIdentidad(prefix);
  const comunes = cfg.comunes.map(id => ({ id: `${prefix}${id}`, ...DOC_DEFS_FINANCIADO[id] }));
  const soloTitular = persona === 'titular' ? cfg.soloTitular.map(id => ({ id, ...DOC_DEFS_FINANCIADO[id] })) : [];
  return [...base, ...comunes, ...soloTitular];
};

// Coacreditado y Conyugal piden exactamente los mismos documentos (la segunda
// persona del crédito); solo cambia cómo se nombra el tipo de crédito.
const hayOtraPersona = (m) => !!(m?.tiene_coacreditado || m?.tiene_conyugal);
const etiquetaCredito = (m) => {
  if (!m?.tipo_compra) return '';
  if (m.tipo_compra === 'Banjercito' && m.tiene_issfam) return 'Banjercito + ISSFAM' + (m.tiene_conyugal ? ' conyugal' : m.tiene_coacreditado ? ' coacreditado' : '');
  if (m.tiene_conyugal) return `${m.tipo_compra} conyugal`;
  if (m.tiene_coacreditado) return `${m.tipo_compra} coacreditado`;
  return m.tipo_compra;
};

// Lista completa para conteos/ZIP: Titular + Coacreditado (si aplica) +
// Contrato firmado.
const docsRequeridosCompletos = (movimiento) => {
  const titular = docsRequeridos(movimiento, 'titular');
  const coacreditado = hayOtraPersona(movimiento) ? docsRequeridos(movimiento, 'coacreditado') : [];
  return [...titular, ...coacreditado, DOC_ORDEN_CONTRATO];
};

const ROLES_GERENTE = ['Gerente Editor', 'Gerente Operador'];
const ROLES_ADMIN = ['Super Admin', 'Admin'];
const MESES_PARA_ARCHIVAR = 6;

function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState(window.innerWidth < 768);
  React.useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handler);
    return () => window.removeEventListener('resize', handler);
  }, []);
  return isMobile;
}

function parseFechaLocal(fechaStr) {
  if (!fechaStr) return null;
  if (typeof fechaStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fechaStr)) {
    const [y, m, d] = fechaStr.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(fechaStr);
}

const fmtFechaHora = (f) => f ? new Date(f).toLocaleString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

const ESTADO_COLOR = {
  pendiente: { bg: '#F0F0F0', color: '#888', label: 'Pendiente de revisión' },
  aprobado: { bg: '#EAF3DE', color: '#27500A', label: 'Aprobado' },
  rechazado: { bg: '#FCEBEB', color: '#A32D2D', label: 'Rechazado' },
};

// FIX: extrae la lista de archivos de un documento — si tiene varios
// (archivos_json, ej. comprobante_apartado) los regresa todos; si no,
// regresa un arreglo de un solo elemento con el archivo_path clásico.
const getArchivosDoc = (doc) => {
  if (!doc) return [];
  if (doc.archivos_json) {
    try {
      const arr = JSON.parse(doc.archivos_json);
      if (Array.isArray(arr) && arr.length > 0) return arr;
    } catch { /* si el JSON está corrupto, cae al archivo_path clásico */ }
  }
  return doc.archivo_path ? [{ path: doc.archivo_path, nombre: doc.nombre_archivo }] : [];
};

// FIX: `soloEnviadosATitulacion` — modo embebido usado por el nuevo
// apartado "Expedientes" dentro de Titulación (el rol Titulación no
// tiene acceso al módulo de Expedientes por su cuenta, solo puede ver,
// de solo lectura, los expedientes ya enviados a Titulación). En este
// modo se oculta el selector de pestañas Cargar/Descargar/Contratos,
// se fuerza la vista de solo lectura ("descargar") y la lista se
// limita a movimientos con enviar_titulacion=true.
export default function Expedientes({ miRol, miAgente, soloEnviadosATitulacion = false }) {
  const isMobile = useIsMobile();
  const [tab, setTab] = useState(soloEnviadosATitulacion ? 'descargar' : 'cargar');
  const [movimientos, setMovimientos] = useState([]);
  const [docsPorMovimiento, setDocsPorMovimiento] = useState({});
  const [loading, setLoading] = useState(true);
  const [buscar, setBuscar] = useState('');
  const [desarrollos, setDesarrollos] = useState([]);
  const [filtroDesarrollo, setFiltroDesarrollo] = useState('');
  const [filtroTipoCompra, setFiltroTipoCompra] = useState('');
  const [filtroCompleto, setFiltroCompleto] = useState(''); // '', 'completos' o 'incompletos'
  const [movSel, setMovSel] = useState(null);
  const [subiendoTipo, setSubiendoTipo] = useState(null);
  const [generandoZip, setGenerandoZip] = useState(null);
  const [archivandoId, setArchivandoId] = useState(null);
  const [subiendoContrato, setSubiendoContrato] = useState(null);
  const [responsables, setResponsables] = useState([]);
  const [superAdmins, setSuperAdmins] = useState([]);
  const [showConfigResponsable, setShowConfigResponsable] = useState(false);
  const [nuevosResponsables, setNuevosResponsables] = useState([]);
  const [revisando, setRevisando] = useState(null);
  // FIX: Buyer Persona — 4 campos capturados en el contacto (no en el
  // expediente) justo después de "Documentos generales del cliente". Obligatorios
  // para poder aprobar los 11 documentos, pero SOLO en apartados creados
  // después de la fecha de corte (buyer_persona_activo_desde) — lo que
  // ya estaba en proceso antes de este cambio queda exento.
  const [ocupaciones, setOcupaciones] = useState([]);
  const [cutoffBuyerPersona, setCutoffBuyerPersona] = useState(null);
  const [contactoBuyerPersona, setContactoBuyerPersona] = useState(null);
  // FIX: los 4 campos ahora se editan en memoria (formBP) y solo se
  // mandan a la base cuando se da click en "Guardar" — antes cada campo
  // se guardaba solo con el onChange, sin ninguna confirmación visible
  // de que sí quedó bien guardado.
  const [formBP, setFormBP] = useState({ genero: '', estado_civil: '', edad: '', ocupacion_clave: null, ocupacion_texto: '', ocupacion_categoria: '' });
  const [guardandoBP, setGuardandoBP] = useState(false);
  const [msgBP, setMsgBP] = useState('');
  const [buscarOcupacion, setBuscarOcupacion] = useState('');
  const [showOcupaciones, setShowOcupaciones] = useState(false);
  // FIX: coacreditado (solo aplica a compras financiadas) y referencias
  // personales (solo Infonavit/Cofinavit) — igual que Buyer Persona, se
  // editan en memoria y solo se guardan al dar click en "Guardar".
  const [formCoacreditado, setFormCoacreditado] = useState({ tiene_coacreditado: false, coacreditado_nombre: '' });
  const [formReferencias, setFormReferencias] = useState({ referencia1_nombre: '', referencia1_telefono: '', referencia2_nombre: '', referencia2_telefono: '' });
  const [guardandoExtra, setGuardandoExtra] = useState(false);
  const [msgExtra, setMsgExtra] = useState('');
  const [formObservaciones, setFormObservaciones] = useState('');
  const [guardandoObs, setGuardandoObs] = useState(false);
  const [msgObs, setMsgObs] = useState('');
  // FIX: mapa correo -> nombre completo, para mostrar quién aprobó/rechazó
  // cada documento (registro de validación, por temas de manipulación de
  // información).
  const [agentesPorCorreo, setAgentesPorCorreo] = useState({});

  const nombreCompleto = miAgente ? `${miAgente.nombre} ${miAgente.apellidos}`.trim() : '';
  const esGerente = ROLES_GERENTE.includes(miRol);
  // FIX: Mesa de Control es quien revisa expedientes — a diferencia de los
  // demás Gerentes, ve y revisa TODOS los expedientes de la empresa, sin
  // restricción de desarrollo o equipo (confirmado con el cliente).
  const esMesaControl = miRol === 'Mesa de Control';
  // FIX: rol Titulación — de un solo módulo, solo ve (sin poder revisar
  // ni cargar) los expedientes ya enviados a Titulación, dentro del
  // apartado "Expedientes" embebido en esa pantalla.
  const esTitulacionRol = miRol === 'Titulación';
  // Asesor Premium: igual que un asesor, pero puede cargar los documentos
  // de los expedientes de CUALQUIER asesor.
  const esAdmin = ROLES_ADMIN.includes(miRol);
  // FIX: Mesa de Control es quien valida expedientes — siempre puede
  // prender/apagar "Expediente completo", además de quien esté configurado
  // como responsable.
  const puede = usePuede();
  // Cada acción tiene su interruptor en el panel Permisos; además, quien esté
  // en la lista de "Responsables" (por persona) puede marcar completo, enviar
  // a Titulación y archivar, sin importar su rol.
  const enListaResponsables = !!(miAgente?.correo && responsables.includes(miAgente.correo));
  const puedoMarcarCompleto = puede('expedientes.marcar_completo') || enListaResponsables;
  const puedoEnviarTitulacion = puede('expedientes.enviar_titulacion') || enListaResponsables;
  const puedoEquipoSolicitar = puede('expedientes.equipo_adicional_solicitar');
  const puedoEquipoDetallar = puede('expedientes.equipo_adicional_detallar');
  const puedoEquipoAutorizar = puede('expedientes.equipo_adicional_autorizar');
  const [detalleEquipo, setDetalleEquipo] = useState('');
  useEffect(() => { setDetalleEquipo(movSel?.equipo_adicional_detalle || ''); }, [movSel?.id, movSel?.equipo_adicional_detalle]);
  const actualizarEquipo = async (mov, cambios) => {
    const { data, error } = await supabase.from('movimientos').update(cambios).eq('id', mov.id).select().single();
    if (error) { alert('No se pudo guardar: ' + error.message); return null; }
    setMovSel(data);
    setMovimientos(prev => prev.map(m => m.id === data.id ? data : m));
    return data;
  };
  const puedoLiberarContado = puede('expedientes.liberar_contado');
  // Contado "por liberar": Titulación ya lo ve pero no avanza hasta que se libere.
  const liberarContado = async (mov) => {
    if (!puedoLiberarContado) return;
    if (!window.confirm(`¿Liberar ${mov.unidad_numero || 'esta unidad'}? Titulación podrá avanzar con este expediente.`)) return;
    const { data, error } = await supabase.from('movimientos').update({ titulacion_por_liberar: false }).eq('id', mov.id).select().single();
    if (error) { alert('No se pudo liberar: ' + error.message); return; }
    setMovSel(data);
    setMovimientos(prev => prev.map(m => m.id === data.id ? data : m));
    enviarPush({ correos: await correosDeRoles(['Titulación']), title: 'Contado liberado para Titulación', body: `${mov.unidad_numero || ''} — ${mov.desarrollo_nombre || ''}: ya puede avanzar`, url: '/' });
  };
  const textoUnidad = (m) => `${m.unidad_numero || ''} — ${m.desarrollo_nombre || ''}`;
  const toggleEquipo = async (mov, valor) => {
    const data = await actualizarEquipo(mov, { equipo_adicional: valor });
    if (data && valor) enviarPush({ correos: await correosDeRoles(['Admin', 'Super Admin']), title: 'Equipo adicional por describir', body: `${textoUnidad(mov)}: el asesor indicó que lleva equipo adicional`, url: '/' });
  };
  const guardarDetalleEquipo = async (mov) => {
    const data = await actualizarEquipo(mov, { equipo_adicional_detalle: detalleEquipo.trim() || null });
    if (data && detalleEquipo.trim()) enviarPush({ correos: await correosDeRoles(['Super Admin']), title: 'Equipo adicional por autorizar', body: `${textoUnidad(mov)}: ${detalleEquipo.trim()}`, url: '/' });
  };
  const resolverEquipo = async (mov, autorizacion) => {
    if (!window.confirm(autorizacion === 'autorizado' ? '¿Autorizar el equipo adicional? Construcción recibirá una alerta.' : '¿Rechazar el equipo adicional?')) return;
    const data = await actualizarEquipo(mov, { equipo_adicional_autorizacion: autorizacion });
    if (data && autorizacion === 'autorizado') {
      enviarPush({ correos: await correosDeRoles(['Construcción']), title: 'Unidad con equipo adicional', body: `${textoUnidad(mov)}: ${data.equipo_adicional_detalle}`, url: '/' });
    }
  };
  const puedoArchivar = puede('expedientes.archivar') || enListaResponsables;
  const puedeRevisarDocs = puede('expedientes.revisar_documentos');
  // FIX: pestaña "Contratos" — solo Gerentes, Admin y Super Admin pueden
  // subir el contrato ya firmado (Mesa de Control puede entrar a verla,
  // igual que ya hace con "Descargar", pero sin poder cargar el archivo).
  const puedeCargarContrato = puede('expedientes.cargar_contrato');
  // FIX: aviso a los responsables de expedientes con documentos por
  // revisar — se muestra una sola vez por sesión (no cada vez que se
  // actualiza algo en pantalla), con el mismo estilo que ya usa el aviso
  // de vigencia en Contactos.
  const [showAlertaPendientes, setShowAlertaPendientes] = useState(false);
  const yaAvisoPendientesRef = useRef(false);
  const misProyectos = miAgente?.desarrollos_cargo || [];

  const puedeVerDescarga = puede('expedientes.ver_descargar');

  useEffect(() => {
    cargarMovimientos();
    cargarAgentesPorCorreo();
    cargarOcupaciones();
    cargarCutoffBuyerPersona();
    cargarDesarrollos();
    if (esAdmin || puede('expedientes.configurar_responsables')) { cargarResponsables(); cargarSuperAdmins(); }
  }, [miRol, miAgente]);

  useEffect(() => { cargarContactoBuyerPersona(movSel?.contacto_id); setBuscarOcupacion(''); setShowOcupaciones(false); }, [movSel]);

  useEffect(() => {
    setFormCoacreditado({ tiene_coacreditado: !!movSel?.tiene_coacreditado, coacreditado_nombre: movSel?.coacreditado_nombre || '' });
    setFormReferencias({
      referencia1_nombre: movSel?.referencia1_nombre || '', referencia1_telefono: movSel?.referencia1_telefono || '',
      referencia2_nombre: movSel?.referencia2_nombre || '', referencia2_telefono: movSel?.referencia2_telefono || '',
    });
    setMsgExtra('');
    setFormObservaciones(movSel?.observaciones_expediente || '');
    setMsgObs('');
  }, [movSel?.id]);

  const cargarMovimientos = async () => {
    setLoading(true);
    // FIX: el expediente vive en el movimiento de Apartado, pero ese
    // MISMO registro se convierte en "Vendida" editando su tipo en
    // Historial de Movimientos (no se crea una fila nueva) — si aquí
    // solo se pedía tipo='Apartado', el expediente completo (con todos
    // sus documentos, ligados por movimiento_id) desaparecía de la
    // lista en cuanto se registraba la venta. Se incluyen ambos tipos.
    const { data } = await supabase.from('movimientos').select('*').in('tipo', ['Apartado', 'Vendida']).order('created_at', { ascending: false });
    setMovimientos(data || []);
    if (data && data.length > 0) {
      // FIX: el servidor entrega máximo 1,000 filas por consulta y ya hay
      // más de 1,000 documentos en total — los últimos (los de los
      // expedientes más recientes) quedaban fuera y se veían VACÍOS, como
      // si el asesor no hubiera subido nada. Se piden por tandas de
      // expedientes (cada tanda cabe holgada en el límite).
      const ids = data.map(m => m.id);
      const docs = [];
      for (let i = 0; i < ids.length; i += 25) {
        const { data: tanda } = await supabase.from('expediente_documentos').select('*').in('movimiento_id', ids.slice(i, i + 25));
        if (tanda) docs.push(...tanda);
      }
      const mapa = {};
      (docs || []).forEach(d => {
        if (!mapa[d.movimiento_id]) mapa[d.movimiento_id] = {};
        mapa[d.movimiento_id][d.tipo_documento] = d;
      });
      setDocsPorMovimiento(mapa);
    }
    setLoading(false);
  };

  // FIX: lista de desarrollos para el filtro — Gerente Editor/Operador
  // solo ven los suyos (desarrollos_cargo), igual que ya limita el resto
  // de la pantalla; Admin/Super Admin/Agente/Mesa de Control ven todos.
  const cargarDesarrollos = async () => {
    let query = supabase.from('desarrollos').select('id, nombre, ciudad').eq('activo', true).order('nombre');
    if (esGerente) {
      if (misProyectos.length === 0) { setDesarrollos([]); return; }
      query = query.in('nombre', misProyectos);
    }
    const { data } = await query;
    setDesarrollos(data || []);
  };

  const cargarAgentesPorCorreo = async () => {
    const { data } = await supabase.from('agentes').select('correo, nombre, apellidos');
    const map = {};
    (data || []).forEach(a => { map[a.correo] = `${a.nombre || ''} ${a.apellidos || ''}`.trim() || a.correo; });
    setAgentesPorCorreo(map);
  };

  const nombrePorCorreo = (correo) => correo ? (agentesPorCorreo[correo] || correo) : null;

  // FIX: catálogo de ocupaciones (Ley Antilavado) y fecha de corte del
  // Buyer Persona — se cargan una sola vez.
  const cargarOcupaciones = async () => {
    const { data } = await supabase.from('ocupaciones_catalogo').select('*').order('ocupacion');
    setOcupaciones(data || []);
  };

  const cargarCutoffBuyerPersona = async () => {
    const { data } = await supabase.from('configuracion').select('valor').eq('clave', 'buyer_persona_activo_desde').limit(1);
    if (data && data.length > 0) setCutoffBuyerPersona(data[0].valor);
  };

  // FIX: trae los 4 campos del comprador desde `contactos` (no desde el
  // expediente) cada vez que se abre el detalle de un movimiento, y
  // llena el formulario local (formBP) con lo que ya está guardado.
  const cargarContactoBuyerPersona = async (contactoId) => {
    if (!contactoId) { setContactoBuyerPersona(null); setFormBP({ genero: '', estado_civil: '', edad: '', ocupacion_clave: null, ocupacion_texto: '', ocupacion_categoria: '' }); return; }
    const { data } = await supabase.from('contactos').select('id, genero, estado_civil, edad, ocupacion_clave, ocupacion_texto, ocupacion_categoria').eq('id', contactoId).single();
    setContactoBuyerPersona(data || null);
    setFormBP({
      genero: data?.genero || '', estado_civil: data?.estado_civil || '', edad: data?.edad || '',
      ocupacion_clave: data?.ocupacion_clave || null, ocupacion_texto: data?.ocupacion_texto || '', ocupacion_categoria: data?.ocupacion_categoria || '',
    });
    setMsgBP('');
  };

  // FIX: ¿este movimiento cae dentro de la ventana en que el Buyer
  // Persona es obligatorio? (creado después de la fecha de corte)
  const aplicaBuyerPersona = (m) => {
    if (!cutoffBuyerPersona || !m?.created_at) return false;
    return new Date(m.created_at) >= new Date(cutoffBuyerPersona);
  };

  // FIX: el candado de aprobación revisa lo que ya está GUARDADO
  // (contactoBuyerPersona), no lo que el asesor tiene tecleado sin
  // guardar (formBP) — así se obliga a dar click en "Guardar".
  const buyerPersonaCompleto = !!(contactoBuyerPersona?.genero && contactoBuyerPersona?.estado_civil && contactoBuyerPersona?.edad && contactoBuyerPersona?.ocupacion_clave);
  const formBPModificado = contactoBuyerPersona
    ? (formBP.genero !== (contactoBuyerPersona.genero || '') || formBP.estado_civil !== (contactoBuyerPersona.estado_civil || '') ||
       String(formBP.edad || '') !== String(contactoBuyerPersona.edad || '') || formBP.ocupacion_clave !== (contactoBuyerPersona.ocupacion_clave || null))
    : (formBP.genero || formBP.estado_civil || formBP.edad || formBP.ocupacion_clave);

  const handleSeleccionarOcupacion = (op) => {
    setFormBP(f => ({ ...f, ocupacion_clave: op.clave, ocupacion_texto: op.ocupacion, ocupacion_categoria: op.categoria }));
    setBuscarOcupacion(''); setShowOcupaciones(false);
  };

  const handleGuardarBuyerPersona = async () => {
    if (!movSel?.contacto_id) return;
    setGuardandoBP(true); setMsgBP('');
    const { data, error } = await supabase.from('contactos').update({
      genero: formBP.genero || null, estado_civil: formBP.estado_civil || null,
      edad: formBP.edad ? parseInt(formBP.edad) : null,
      ocupacion_clave: formBP.ocupacion_clave || null, ocupacion_texto: formBP.ocupacion_texto || null, ocupacion_categoria: formBP.ocupacion_categoria || null,
    }).eq('id', movSel.contacto_id).select('id, genero, estado_civil, edad, ocupacion_clave, ocupacion_texto, ocupacion_categoria').single();
    setGuardandoBP(false);
    if (error) { setMsgBP('Error al guardar: ' + error.message); return; }
    setContactoBuyerPersona(data);
    setMsgBP('Guardado correctamente');
    setTimeout(() => setMsgBP(''), 3000);
  };

  // FIX: borra los 4 campos del comprador (ej. para limpiar pruebas) —
  // el dato vive en el CONTACTO, no en el expediente, así que borrar el
  // expediente/movimiento no lo quita del dashboard de Buyer Persona.
  // Esto sí lo quita.
  const handleBorrarBuyerPersona = async () => {
    if (!movSel?.contacto_id) return;
    if (!window.confirm('¿Borrar los datos del comprador de este contacto? Esto también lo quita del dashboard de Buyer Persona.')) return;
    setGuardandoBP(true); setMsgBP('');
    const { data, error } = await supabase.from('contactos').update({
      genero: null, estado_civil: null, edad: null, ocupacion_clave: null, ocupacion_texto: null, ocupacion_categoria: null,
    }).eq('id', movSel.contacto_id).select('id, genero, estado_civil, edad, ocupacion_clave, ocupacion_texto, ocupacion_categoria').single();
    setGuardandoBP(false);
    if (error) { setMsgBP('Error al borrar: ' + error.message); return; }
    setContactoBuyerPersona(data);
    setFormBP({ genero: '', estado_civil: '', edad: '', ocupacion_clave: null, ocupacion_texto: '', ocupacion_categoria: '' });
    setMsgBP('Datos borrados');
    setTimeout(() => setMsgBP(''), 3000);
  };

  // FIX: el checkbox "¿Hay coacreditado?" guarda al instante (como "No
  // aplica" en el resto del checklist) — al marcarlo, la segunda columna
  // de documentos debe aparecer de inmediato, sin un paso extra de
  // "Guardar" en medio.
  // 'coacreditado' y 'conyugal' son excluyentes (la segunda persona es una u
  // otra); los documentos que se piden son los mismos.
  const handleToggleCoacreditado = async (campo, valor) => {
    if (!movSel) return;
    const otro = campo === 'tiene_coacreditado' ? 'tiene_conyugal' : 'tiene_coacreditado';
    const cambios = { [campo]: valor };
    if (valor) cambios[otro] = false;
    const sigueHabiendo = valor || !!movSel[otro];
    cambios.coacreditado_nombre = sigueHabiendo ? movSel.coacreditado_nombre : null;
    const { data, error } = await supabase.from('movimientos').update(cambios).eq('id', movSel.id).select().single();
    if (error) { alert('No se pudo guardar: ' + error.message); return; }
    setMovSel(data);
    setMovimientos(prev => prev.map(m => m.id === data.id ? data : m));
    setFormCoacreditado(f => ({ ...f, tiene_coacreditado: !!data.tiene_coacreditado, coacreditado_nombre: data.coacreditado_nombre || '' }));
  };

  // Casilla "+ ISSFAM" (solo Banjercito): guarda al instante y cambia la lista de documentos.
  const handleToggleIssfam = async (valor) => {
    if (!movSel) return;
    const { data, error } = await supabase.from('movimientos').update({ tiene_issfam: valor }).eq('id', movSel.id).select().single();
    if (error) { alert('No se pudo guardar: ' + error.message); return; }
    setMovSel(data);
    setMovimientos(prev => prev.map(m => m.id === data.id ? data : m));
  };

  // FIX: el nombre del coacreditado sí se edita en memoria y se guarda
  // aparte (con botón), para no mandar un update por cada letra tecleada.
  const handleGuardarCoacreditado = async () => {
    if (!movSel) return;
    setGuardandoExtra(true); setMsgExtra('');
    const { data, error } = await supabase.from('movimientos').update({
      coacreditado_nombre: formCoacreditado.coacreditado_nombre || null,
    }).eq('id', movSel.id).select().single();
    setGuardandoExtra(false);
    if (error) { setMsgExtra('Error al guardar: ' + error.message); return; }
    setMovSel(data);
    setMovimientos(prev => prev.map(m => m.id === data.id ? data : m));
    setMsgExtra('Guardado correctamente');
    setTimeout(() => setMsgExtra(''), 3000);
  };

  // FIX: guarda las dos referencias personales (nombre + teléfono) — solo
  // texto, no es un documento, así que vive en el movimiento directamente.
  const handleGuardarReferencias = async () => {
    if (!movSel) return;
    setGuardandoExtra(true); setMsgExtra('');
    const { data, error } = await supabase.from('movimientos').update({
      referencia1_nombre: formReferencias.referencia1_nombre || null, referencia1_telefono: formReferencias.referencia1_telefono || null,
      referencia2_nombre: formReferencias.referencia2_nombre || null, referencia2_telefono: formReferencias.referencia2_telefono || null,
    }).eq('id', movSel.id).select().single();
    setGuardandoExtra(false);
    if (error) { setMsgExtra('Error al guardar: ' + error.message); return; }
    setMovSel(data);
    setMovimientos(prev => prev.map(m => m.id === data.id ? data : m));
    setMsgExtra('Guardado correctamente');
    setTimeout(() => setMsgExtra(''), 3000);
  };

  // FIX: "Observaciones" — nota libre del asesor sobre el expediente, para
  // que Mesa de Control y Titulación sepan qué trae. Aplica a todos los tipos
  // de compra (incluido Contado) y la ven todos los que abren el expediente.
  const handleGuardarObservaciones = async () => {
    if (!movSel) return;
    setGuardandoObs(true); setMsgObs('');
    const texto = formObservaciones.trim();
    const { data, error } = await supabase.from('movimientos').update({ observaciones_expediente: texto || null }).eq('id', movSel.id).select().single();
    setGuardandoObs(false);
    if (error) { setMsgObs('Error al guardar: ' + error.message); return; }
    setMovSel(data);
    setMovimientos(prev => prev.map(m => m.id === data.id ? data : m));
    setFormObservaciones(data.observaciones_expediente || '');
    setMsgObs('Guardado correctamente');
    setTimeout(() => setMsgObs(''), 3000);
  };

  // FIX: "Expediente completo" — casilla que solo el responsable puede
  // prender/apagar. Marca que la documentación ya está lista.
  const handleToggleExpedienteCompleto = async (mov, valor) => {
    if (!puedoMarcarCompleto) return;
    const { data, error } = await supabase.from('movimientos').update({ expediente_completo: valor }).eq('id', mov.id).select().single();
    if (error) return;
    setMovSel(data);
    setMovimientos(prev => prev.map(m => m.id === data.id ? data : m));
  };

  // FIX: "Enviar a Titulación" — casilla independiente de "Expediente
  // completo": no todos los expedientes completos pasan a Titulación
  // de inmediato, así que el responsable decide por separado cuándo
  // mandarlo (Titulación filtra por esta casilla, no por la anterior).
  const handleToggleEnviarTitulacion = async (mov, valor) => {
    if (!puedoEnviarTitulacion) return;
    // Contado: se manda a Titulación aunque todavía no se pueda titular y allá aparece "Por liberar".
    const payload = { enviar_titulacion: valor, titulacion_por_liberar: mov.tipo_compra === 'Contado' ? valor : false };
    const { data, error } = await supabase.from('movimientos').update(payload).eq('id', mov.id).select().single();
    if (error) return;
    setMovSel(data);
    setMovimientos(prev => prev.map(m => m.id === data.id ? data : m));
  };

  // FIX: pestaña "Contratos" — sube el contrato ya firmado (solo
  // Gerentes/Admin/Super Admin, verificado también aquí y no solo en la
  // UI, por si acaso) al bucket "contratos" y guarda la ruta en el mismo
  // movimiento de Apartado.
  const handleSubirContrato = async (mov, archivo) => {
    if (!archivo || !puedeCargarContrato) return;
    setSubiendoContrato(mov.id);
    const ext = archivo.name.split('.').pop();
    const path = `${mov.id}/${Date.now()}.${ext}`;
    const { error: errUpload } = await supabase.storage.from('contratos').upload(path, archivo);
    if (errUpload) { setSubiendoContrato(null); alert('No se pudo subir el archivo: ' + errUpload.message); return; }
    const { data, error } = await supabase.from('movimientos').update({ contrato_firmado_path: path }).eq('id', mov.id).select().single();
    setSubiendoContrato(null);
    if (!error && data) setMovimientos(prev => prev.map(m => m.id === data.id ? data : m));
  };

  const verContrato = async (path) => {
    const { data } = await supabase.storage.from('contratos').createSignedUrl(path, 300);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank');
  };

  const cargarResponsables = async () => {
    const { data } = await supabase.from('configuracion').select('valor').eq('clave', 'expedientes_responsables_correos').limit(1);
    const lista = data && data.length > 0 && data[0].valor ? data[0].valor.split(',').map(s => s.trim()).filter(Boolean) : [];
    setResponsables(lista);
    setNuevosResponsables(lista);
  };

  // FIX: los responsables de expedientes ahora también pueden ser Admin
  // o Mesa de Control, no solo Super Admin.
  const cargarSuperAdmins = async () => {
    const { data } = await supabase.from('agentes').select('correo, nombre, apellidos, rol').in('rol', ['Super Admin', 'Admin', 'Mesa de Control']).eq('activo', true).order('nombre');
    setSuperAdmins(data || []);
  };

  const guardarResponsables = async () => {
    await supabase.from('configuracion').upsert({ clave: 'expedientes_responsables_correos', valor: nuevosResponsables.join(',') }, { onConflict: 'clave' });
    setResponsables(nuevosResponsables);
    setShowConfigResponsable(false);
  };

  const toggleResponsableSel = (correo) => {
    setNuevosResponsables(prev => {
      if (prev.includes(correo)) return prev.filter(c => c !== correo);
      if (prev.length >= 4) return prev; // máximo 4
      return [...prev, correo];
    });
  };

  const docsDe = (movimientoId) => docsPorMovimiento[movimientoId] || {};

  // FIX: "por revisar" solo cuenta los documentos que el expediente pide hoy
  // (según su tipo de compra y si tiene coacreditado/conyugal) y que no están
  // marcados "no aplica". Antes miraba TODOS los registros guardados, y un
  // documento viejo en "pendiente" (de un tipo de crédito anterior o de un
  // coacreditado quitado) dejaba el expediente en "Por revisar" para siempre,
  // sin forma de aprobarlo porque ya no se muestra.
  const tienePendientesDeRevisar = (movimiento) => {
    const docs = docsDe(movimiento.id);
    return docsRequeridosCompletos(movimiento).some(t => {
      const d = docs[t.id];
      return d && !d.no_aplica && getArchivosDoc(d).length > 0 && (d.estado_revision || 'pendiente') === 'pendiente';
    });
  };

  // FIX: comparar por correo (estable) en vez de solo por nombre — si el
  // agente corrige su nombre/apellidos en "Mi cuenta" después de registrar
  // un movimiento, el nombre guardado ahí deja de coincidir con el actual
  // y el expediente se queda huérfano (esMio pasa a false sin motivo).
  const esVendedorDe = (m) => (miAgente?.correo && m.vendedor_correo === miAgente.correo) || (nombreCompleto && m.vendedor === nombreCompleto);
  const esDeMiProyecto = (m) => misProyectos.includes(m.desarrollo_nombre);

  // FIX: los 11 documentos del asesor se dan por completos cuando están
  // subidos Y aprobados (documento_adicional puede estar marcado "no aplica").
  const docsAsesorCompletos = (movimiento) => {
    const docs = docsDe(movimiento.id);
    return docsRequeridos(movimiento, 'titular').every(t => {
      const d = docs[t.id];
      if (t.opcional && d?.no_aplica) return true;
      return d?.archivo_path && d.estado_revision === 'aprobado';
    });
  };

  const contarAprobados = (movimiento) => {
    const docs = docsDe(movimiento.id);
    let n = 0;
    docsRequeridosCompletos(movimiento).forEach(t => {
      const d = docs[t.id];
      if (d && ((t.opcional && d.no_aplica) || (d.archivo_path && d.estado_revision === 'aprobado'))) n++;
    });
    return n;
  };

  // Meses calendario completos transcurridos (antes se dividían los días
  // entre 30, y "6 meses" llegaba a los 180 días en vez de a los 6 meses).
  const mesesDesde = (fecha) => {
    const f = parseFechaLocal(fecha);
    if (!f) return 0;
    const hoy = new Date();
    let meses = (hoy.getFullYear() - f.getFullYear()) * 12 + (hoy.getMonth() - f.getMonth());
    if (hoy.getDate() < f.getDate()) meses -= 1;
    return Math.max(meses, 0);
  };

  const expedienteArchivado = (movimientoId) => Object.values(docsDe(movimientoId)).some(d => d.archivado);
  // La antigüedad corre desde que el expediente entró al sistema (created_at),
  // no desde fecha_apartado: los apartados históricos cargados después traen
  // fechas de apartado de hace más de 6 meses sin que el expediente lleve
  // ese tiempo en el CRM.
  const necesitaArchivar = (m) => !expedienteArchivado(m.id) && mesesDesde(m.created_at) >= MESES_PARA_ARCHIVAR;

  // FIX: aviso de rechazo — cualquier documento mío que haya sido
  // rechazado y todavía no lo haya vuelto a subir.
  const misDocumentosRechazados = () => {
    const lista = [];
    movimientos.forEach(m => {
      const docs = docsDe(m.id);
      Object.values(docs).forEach(d => {
        if (d.estado_revision === 'rechazado' && d.subido_por === miAgente?.correo) {
          lista.push({ movimiento: m, doc: d });
        }
      });
    });
    return lista;
  };

  // FIX: para documentos "multiple" (comprobante_apartado), sube y AGREGA
  // al arreglo de archivos en vez de reemplazar el anterior. También ya no
  // fuerza extensión .pdf — usa la extensión real del archivo, para poder
  // aceptar imágenes.
  // FIX: notifica por push a todos los Admin/Super Admin activos cuando
  // un asesor sube un documento que queda pendiente de revisar.
  // FIX: cuenta documentos pendientes de revisar en TODO el sistema (no
  // solo lo que ve el asesor que está subiendo, que normalmente no tiene
  // ni visibilidad de eso) — es lo que se manda como número de la burbuja.
  const contarPendientesGlobal = async () => {
    const { count } = await supabase.from('expediente_documentos').select('id', { count: 'exact', head: true }).eq('estado_revision', 'pendiente').eq('archivado', false);
    return count || 0;
  };

  const notificarAdminsDocumentoPendiente = async (movimientoId) => {
    const mov = movimientos.find(m => m.id === movimientoId);
    const { data: admins } = await supabase.from('agentes').select('correo').in('rol', ['Super Admin', 'Admin', 'Mesa de Control']).eq('activo', true);
    const correos = (admins || []).map(a => a.correo).filter(Boolean);
    const badgeCount = await contarPendientesGlobal();
    enviarPush({
      correos,
      title: 'Documento por revisar',
      body: mov ? `${mov.contacto_nombre} — ${mov.desarrollo_nombre}` : 'Un expediente tiene un documento nuevo por revisar',
      url: '/',
      badgeCount,
    });
  };

  const handleSubirDocumento = async (movimientoId, tipoId, file) => {
    if (!file) return;
    const tipoInfo = docsRequeridosCompletos(movSel).find(t => t.id === tipoId);
    setSubiendoTipo(tipoId);
    const ext = file.name.split('.').pop();
    const path = `${movimientoId}/${tipoId}_${Date.now()}.${ext}`;
    const { error: errUpload } = await supabase.storage.from('expedientes').upload(path, file, { upsert: true });
    if (errUpload) { alert('Error al subir: ' + errUpload.message); setSubiendoTipo(null); return; }

    if (tipoInfo?.multiple) {
      const existente = docsDe(movimientoId)[tipoId];
      const archivosActuales = getArchivosDoc(existente);
      if (archivosActuales.length >= (tipoInfo.maxArchivos || 10)) {
        alert(`Máximo ${tipoInfo.maxArchivos || 10} archivos para este documento`);
        await supabase.storage.from('expedientes').remove([path]);
        setSubiendoTipo(null);
        return;
      }
      const nuevosArchivos = [...archivosActuales, { path, nombre: file.name }];
      const { data, error } = await supabase.from('expediente_documentos').upsert({
        movimiento_id: movimientoId, tipo_documento: tipoId,
        archivo_path: nuevosArchivos[0].path, nombre_archivo: nuevosArchivos[0].nombre,
        archivos_json: JSON.stringify(nuevosArchivos),
        no_aplica: false, subido_por: miAgente?.correo || '',
        fecha_subida: new Date().toISOString(), estado_revision: 'pendiente',
        motivo_rechazo: null, revisado_por: null, fecha_revision: null,
        archivado: false, fecha_archivado: null,
      }, { onConflict: 'movimiento_id,tipo_documento' }).select().single();
      setSubiendoTipo(null);
      if (!error && data) { setDocsPorMovimiento(prev => ({ ...prev, [movimientoId]: { ...(prev[movimientoId] || {}), [tipoId]: data } })); notificarAdminsDocumentoPendiente(movimientoId); }
      else if (error) alert('El archivo se subió pero no se pudo registrar: ' + error.message);
      return;
    }

    const existente = docsDe(movimientoId)[tipoId];
    if (existente?.archivo_path) await supabase.storage.from('expedientes').remove([existente.archivo_path]);

    // FIX: al volver a subir, regresa a "pendiente" para que se revise de nuevo
    const { data, error } = await supabase.from('expediente_documentos').upsert({
      movimiento_id: movimientoId, tipo_documento: tipoId, archivo_path: path,
      nombre_archivo: file.name, no_aplica: false, subido_por: miAgente?.correo || '',
      fecha_subida: new Date().toISOString(), estado_revision: 'pendiente',
      motivo_rechazo: null, revisado_por: null, fecha_revision: null,
      archivado: false, fecha_archivado: null, archivos_json: null,
    }, { onConflict: 'movimiento_id,tipo_documento' }).select().single();

    setSubiendoTipo(null);
    if (!error && data) { setDocsPorMovimiento(prev => ({ ...prev, [movimientoId]: { ...(prev[movimientoId] || {}), [tipoId]: data } })); notificarAdminsDocumentoPendiente(movimientoId); }
    else if (error) alert('El archivo se subió pero no se pudo registrar: ' + error.message);
  };

  // FIX: quita un archivo individual de un documento de varios archivos
  // (comprobante_apartado) — vuelve a "pendiente" el estado de revisión.
  const handleQuitarArchivoComprobante = async (movimientoId, tipoId, index) => {
    const doc = docsDe(movimientoId)[tipoId];
    const archivos = getArchivosDoc(doc);
    const removido = archivos[index];
    const restantes = archivos.filter((_, i) => i !== index);
    if (removido?.path) await supabase.storage.from('expedientes').remove([removido.path]);
    const { data, error } = await supabase.from('expediente_documentos').upsert({
      movimiento_id: movimientoId, tipo_documento: tipoId,
      archivo_path: restantes[0]?.path || null, nombre_archivo: restantes[0]?.nombre || null,
      archivos_json: restantes.length > 0 ? JSON.stringify(restantes) : null,
      subido_por: miAgente?.correo || '', fecha_subida: new Date().toISOString(),
      estado_revision: 'pendiente', motivo_rechazo: null, revisado_por: null, fecha_revision: null,
    }, { onConflict: 'movimiento_id,tipo_documento' }).select().single();
    if (!error && data) setDocsPorMovimiento(prev => ({ ...prev, [movimientoId]: { ...(prev[movimientoId] || {}), [tipoId]: data } }));
    else if (error) alert('No se pudo actualizar el documento: ' + error.message);
  };

  const handleToggleNoAplica = async (movimientoId, tipoId, valor) => {
    const { data, error } = await supabase.from('expediente_documentos').upsert({
      movimiento_id: movimientoId, tipo_documento: tipoId, no_aplica: valor,
      subido_por: miAgente?.correo || '', fecha_subida: new Date().toISOString(),
    }, { onConflict: 'movimiento_id,tipo_documento' }).select().single();
    if (!error && data) setDocsPorMovimiento(prev => ({ ...prev, [movimientoId]: { ...(prev[movimientoId] || {}), [tipoId]: data } }));
    else if (error) alert('No se pudo guardar: ' + error.message);
  };

  const handleVerDocumento = async (path) => {
    const { data, error } = await supabase.storage.from('expedientes').createSignedUrl(path, 300);
    if (error) { alert('No se pudo abrir el archivo: ' + error.message); return; }
    window.open(data.signedUrl, '_blank');
  };

  // FIX: Admin y Super Admin revisan — aprueban o rechazan con motivo.
  // Queda registrado quién lo hizo (revisado_por) y cuándo (fecha_revision),
  // y ahora ese registro SÍ se muestra en pantalla (antes se guardaba pero
  // nunca se veía).
  const handleAprobar = async (movimientoId, tipoId) => {
    // FIX: respaldo — aunque el botón esté oculto, nunca aprobar si el
    // Buyer Persona es obligatorio y no está completo.
    if (movSel && aplicaBuyerPersona(movSel) && !buyerPersonaCompleto) return;
    setRevisando(tipoId);
    const { data, error } = await supabase.from('expediente_documentos').update({
      estado_revision: 'aprobado', motivo_rechazo: null, revisado_por: miAgente?.correo || '', fecha_revision: new Date().toISOString(),
    }).eq('movimiento_id', movimientoId).eq('tipo_documento', tipoId).select().single();
    setRevisando(null);
    if (!error && data) setDocsPorMovimiento(prev => ({ ...prev, [movimientoId]: { ...(prev[movimientoId] || {}), [tipoId]: data } }));
  };

  const handleRechazar = async (movimientoId, tipoId) => {
    const motivo = window.prompt('¿Qué está mal con este documento? (el asesor verá este motivo)');
    if (!motivo || !motivo.trim()) return;
    setRevisando(tipoId);
    const { data, error } = await supabase.from('expediente_documentos').update({
      estado_revision: 'rechazado', motivo_rechazo: motivo.trim(), revisado_por: miAgente?.correo || '', fecha_revision: new Date().toISOString(),
    }).eq('movimiento_id', movimientoId).eq('tipo_documento', tipoId).select().single();
    setRevisando(null);
    if (!error && data) {
      setDocsPorMovimiento(prev => ({ ...prev, [movimientoId]: { ...(prev[movimientoId] || {}), [tipoId]: data } }));
      if (data.subido_por) {
        const mov = movimientos.find(m => m.id === movimientoId);
        const tipoInfo = docsRequeridosCompletos(movSel).find(t => t.id === tipoId);
        const { count } = await supabase.from('expediente_documentos').select('id', { count: 'exact', head: true }).eq('subido_por', data.subido_por).eq('estado_revision', 'rechazado');
        enviarPush({
          correos: [data.subido_por],
          title: 'Documento rechazado',
          body: `${tipoInfo?.label || 'Un documento'} — ${mov?.contacto_nombre || ''}: ${motivo.trim()}`,
          url: '/',
          badgeCount: count || 0,
        });
      }
    }
  };

  // FIX: incluye TODOS los archivos de documentos con varios (comprobante
  // de apartado), no solo el primero. Ya no fuerza extensión .pdf en el zip.
  const handleDescargarZip = async (movimiento) => {
    setGenerandoZip(movimiento.id);
    try {
      const JSZip = (await import('jszip')).default;
      const zip = new JSZip();
      const docs = docsDe(movimiento.id);
      const otraPersona = hayOtraPersona(movimiento);
      const carpetaOtra = movimiento.tiene_conyugal ? 'Conyuge' : 'Coacreditado';
      // Titular y coacreditado/cónyuge comparten los mismos nombres de documento (INE, acta, CURP...): cada quien va en
      // su carpeta; si no, el segundo pisaba al primero y el ZIP salía incompleto.
      const vistos = new Set();
      const lista = [];
      docsRequeridosCompletos(movimiento).forEach(t => { vistos.add(t.id); lista.push(t); });
      // También lo subido que ya no está en la lista requerida (p. ej. "Documento adicional", o el tipo de compra cambió).
      Object.keys(docs).filter(id => !vistos.has(id) && getArchivosDoc(docs[id]).length > 0)
        .forEach(id => lista.push({ id, label: id.replace(/^coac_/, '').replace(/_/g, ' ') }));
      const nombresUsados = new Set();
      let algunoAgregado = false;
      for (const tipo of lista) {
        const doc = docs[tipo.id];
        const archivos = getArchivosDoc(doc);
        const carpeta = tipo.id === 'orden_contrato' ? '' : (tipo.id.startsWith('coac_') ? `${carpetaOtra}/` : (otraPersona ? 'Titular/' : ''));
        for (let i = 0; i < archivos.length; i++) {
          const a = archivos[i];
          const { data: urlData } = await supabase.storage.from('expedientes').createSignedUrl(a.path, 300);
          if (!urlData?.signedUrl) continue;
          const res = await fetch(urlData.signedUrl);
          if (!res.ok) continue;
          const blob = await res.blob();
          const ext = a.path.split('.').pop();
          const nombreBase = tipo.label.replace(/[^\p{L}\p{N}\s]/gu, '').trim();
          let nombreArchivo = `${carpeta}${nombreBase}${archivos.length > 1 ? `_${i + 1}` : ''}.${ext}`;
          for (let n = 2; nombresUsados.has(nombreArchivo); n++) nombreArchivo = `${carpeta}${nombreBase}_${n}.${ext}`;
          nombresUsados.add(nombreArchivo);
          zip.file(nombreArchivo, blob);
          algunoAgregado = true;
        }
      }
      if (!algunoAgregado) { alert('Este expediente todavía no tiene documentos subidos'); setGenerandoZip(null); return; }
      // Datos del expediente en texto (cónyuge/coacreditado y referencias personales no son archivos).
      const datos = [
        `Cliente: ${movimiento.contacto_nombre || ''}`,
        `Unidad: ${movimiento.desarrollo_nombre || ''} — ${movimiento.unidad_numero || ''}`,
        `Tipo de compra: ${etiquetaCredito(movimiento)}`,
        otraPersona ? `${movimiento.tiene_conyugal ? 'Cónyuge' : 'Coacreditado'}: ${movimiento.coacreditado_nombre || ''}` : null,
        movimiento.referencia1_nombre ? `Referencia 1: ${movimiento.referencia1_nombre} — ${movimiento.referencia1_telefono || ''}` : null,
        movimiento.referencia2_nombre ? `Referencia 2: ${movimiento.referencia2_nombre} — ${movimiento.referencia2_telefono || ''}` : null,
      ].filter(Boolean).join('\n');
      zip.file('Datos del expediente.txt', datos);
      const contenido = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(contenido);
      const a = document.createElement('a');
      a.href = url; a.download = `Expediente_${movimiento.contacto_nombre?.replace(/\s/g, '_') || movimiento.id}.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert('Error al generar el ZIP: ' + err.message);
    }
    setGenerandoZip(null);
  };

  const handleArchivar = async (movimiento) => {
    if (!window.confirm('¿Ya respaldaste este expediente fuera de Supabase? Esta acción borra los archivos de aquí para liberar espacio — no se pueden recuperar desde el CRM después.')) return;
    setArchivandoId(movimiento.id);
    const docs = docsDe(movimiento.id);
    const paths = Object.values(docs).flatMap(d => getArchivosDoc(d).map(a => a.path));
    if (paths.length > 0) await supabase.storage.from('expedientes').remove(paths);
    await supabase.from('expediente_documentos').update({ archivado: true, fecha_archivado: new Date().toISOString() }).eq('movimiento_id', movimiento.id);
    setArchivandoId(null);
    cargarMovimientos();
  };

  // ============ Listas filtradas por pestaña y rol ============

  const movimientosCargar = movimientos.filter(m => {
    if (esVendedorDe(m) || puede('expedientes.cargar_de_cualquier_asesor')) return true;
    if (esMesaControl) return true;
    if (esGerente && esDeMiProyecto(m)) return true;
    if (esAdmin) return true;
    return false;
  });

  const movimientosDescarga = movimientos.filter(m => {
    if (soloEnviadosATitulacion && m.enviar_titulacion !== true) return false;
    if (esAdmin) return true;
    if (esMesaControl) return true;
    if (esTitulacionRol) return true;
    if (esGerente && esDeMiProyecto(m)) return true;
    // Otro rol al que el Super Admin le encendió "Ver Descargar": ve todos.
    return puedeVerDescarga && !esGerente;
  });

  // FIX: "Contratos" — mismo criterio de visibilidad que "Descargar",
  // pero solo expedientes ya marcados "Expediente completo" (los mismos
  // que ya pasaron a Titulación).
  const movimientosContratos = movimientosDescarga.filter(m => m.expediente_completo === true);

  const listaBase = tab === 'cargar' ? movimientosCargar : tab === 'contratos' ? movimientosContratos : movimientosDescarga;
  const listaActual = listaBase.filter(m =>
    (!buscar || m.contacto_nombre?.toLowerCase().includes(buscar.toLowerCase()) ||
      m.desarrollo_nombre?.toLowerCase().includes(buscar.toLowerCase()) ||
      m.unidad_numero?.toLowerCase().includes(buscar.toLowerCase())) &&
    (!filtroDesarrollo || m.desarrollo_nombre === filtroDesarrollo) &&
    (!filtroTipoCompra || m.tipo_compra === filtroTipoCompra || etiquetaCredito(m) === filtroTipoCompra || (filtroTipoCompra === 'Banjercito + ISSFAM' && m.tipo_compra === 'Banjercito' && !!m.tiene_issfam)) &&
    (!filtroCompleto || (filtroCompleto === 'completos' ? m.expediente_completo === true : m.expediente_completo !== true))
  ).sort((a, b) => String(a.desarrollo_nombre || '').localeCompare(String(b.desarrollo_nombre || ''), 'es', { numeric: true, sensitivity: 'base' })
    || String(a.unidad_numero || '').localeCompare(String(b.unidad_numero || ''), 'es', { numeric: true, sensitivity: 'base' }));

  const rechazados = misDocumentosRechazados();
  const pendientesDeArchivar = movimientosDescarga.filter(necesitaArchivar);
  // FIX: expedientes con al menos un documento subido y todavía "pendiente"
  // de revisar (no aprobado ni rechazado) — para avisarle a los
  // responsables que tienen trabajo por hacer.
  const expedientesPorRevisar = movimientosDescarga.filter(m =>
    !expedienteArchivado(m.id) && tienePendientesDeRevisar(m)
  );

  useEffect(() => {
    if (!soloEnviadosATitulacion && puedeRevisarDocs && !yaAvisoPendientesRef.current && expedientesPorRevisar.length > 0) {
      yaAvisoPendientesRef.current = true;
      setShowAlertaPendientes(true);
    }
  }, [puedeRevisarDocs, expedientesPorRevisar.length, soloEnviadosATitulacion]);

  // FIX: bloque reutilizable que muestra quién aprobó/rechazó el
  // documento y cuándo — registro visible SOLO para Super Admin (no
  // Admin ni otros roles), por temas de manipulación de información.
  const RegistroValidacion = ({ doc }) => {
    if (miRol !== 'Super Admin') return null;
    if (!doc?.revisado_por || (doc.estado_revision !== 'aprobado' && doc.estado_revision !== 'rechazado')) return null;
    const accion = doc.estado_revision === 'aprobado' ? 'Aprobado' : 'Rechazado';
    return (
      <div style={{ fontSize: '11px', color: '#aaa', marginTop: '4px' }}>
        {accion} por {nombrePorCorreo(doc.revisado_por)}{doc.fecha_revision ? ` — ${fmtFechaHora(doc.fecha_revision)}` : ''}
      </div>
    );
  };

  // ============ Vista de detalle de un expediente ============

  if (movSel) {
    const docs = docsDe(movSel.id);
    const archivado = expedienteArchivado(movSel.id);
    const esMio = (puede('expedientes.cargar_documentos') && esVendedorDe(movSel)) || puede('expedientes.cargar_de_cualquier_asesor');
    const soloLectura11 = tab === 'cargar' && !esMio; // Gerente/Admin viendo lo de otros: solo lectura de los 11
    // FIX: "Contrato firmado" lo sube el asesor (antes el Gerente), y
    // solo hasta que el expediente ya esté aprobado ("Expediente
    // completo" activo) — no antes.
    const puedoSubirOrden = esMio && !!movSel.expediente_completo;
    // FIX: Mesa de Control también puede aprobar/rechazar — es quien
    // revisa expedientes ahora, no solo Admin/Super Admin.
    // FIX: dentro de Titulación (soloEnviadosATitulacion) el expediente ya
    // pasó el filtro de Mesa de Control — ni se vuelve a aprobar/rechazar
    // documentos, ni se tocan las casillas "Expediente completo"/"Enviar
    // a Titulación", solo se puede ver y descargar.
    const puedoRevisar = tab === 'descargar' && !soloEnviadosATitulacion && puedeRevisarDocs;
    const cfgFinanciado = cfgFinanciadoDe(movSel);
    const esFinanciado = !!cfgFinanciado;
    const docsTitular = docsRequeridos(movSel, 'titular');
    const docsCoacreditado = hayOtraPersona(movSel) ? docsRequeridos(movSel, 'coacreditado') : [];

    // Equipo adicional: el asesor lo indica al CARGAR el expediente; Admin describe qué equipo es; el Super Admin lo autoriza en DESCARGAR.
    const renderEquipo = () => {
      const enCargar = tab === 'cargar';
      const puedoMarcar = enCargar && puedoEquipoSolicitar && esMio && !(movSel.equipo_adicional_autorizacion === 'autorizado' && !puedoEquipoAutorizar);
      if (!movSel.equipo_adicional && !puedoMarcar) return null;
      const est = estadoEquipo(movSel);
      return (
        <div style={{ padding: '12px 16px', background: est ? est.fondo : '#F7F7F9', border: `1px solid ${est ? est.color + '55' : '#eee'}`, borderRadius: '8px', marginBottom: '14px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: puedoMarcar ? 'pointer' : 'default' }}>
            <input type='checkbox' checked={!!movSel.equipo_adicional} disabled={!puedoMarcar}
              onChange={e => toggleEquipo(movSel, e.target.checked)} />
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '13px', fontWeight: '600', color: est ? est.color : '#444' }}>
                Equipo adicional
                {est && <span style={{ marginLeft: '8px', fontSize: '10px', padding: '2px 8px', borderRadius: '20px', background: '#fff', border: `1px solid ${est.color}55` }}>{est.txt}</span>}
              </div>
              <div style={{ fontSize: '11px', color: '#888' }}>
                {enCargar ? 'Marca si la unidad lleva equipamiento extra que depende de Construcción. Admin indicará qué equipo es y un Super Admin lo autoriza.' : 'Lo indicó el asesor al cargar el expediente. Admin describe el equipo y el Super Admin lo autoriza aquí.'}
              </div>
            </div>
          </label>
          {movSel.equipo_adicional && (
            <div style={{ marginTop: '10px' }}>
              <textarea value={detalleEquipo} onChange={e => setDetalleEquipo(e.target.value)} disabled={!puedoEquipoDetallar} rows={3}
                placeholder={puedoEquipoDetallar ? 'Describe el equipo adicional (qué es, dónde va, observaciones)…' : 'Admin describirá el equipo adicional'}
                style={{ width: '100%', padding: '8px 10px', border: '0.5px solid #ddd', borderRadius: '6px', fontSize: '12px', boxSizing: 'border-box', resize: 'vertical', background: puedoEquipoDetallar ? '#fff' : '#fafafa' }} />
              <div style={{ display: 'flex', gap: '8px', marginTop: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                {puedoEquipoDetallar && (detalleEquipo.trim() !== (movSel.equipo_adicional_detalle || '').trim()) && (
                  <button onClick={() => guardarDetalleEquipo(movSel)} style={{ padding: '6px 14px', background: '#1a1a2e', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>Guardar descripción</button>
                )}
                {!enCargar && puedoEquipoAutorizar && est && (est.clave === 'por_autorizar' || est.clave === 'rechazado') && (<>
                  <button onClick={() => resolverEquipo(movSel, 'autorizado')} style={{ padding: '6px 14px', background: '#10B981', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>Autorizar</button>
                  {est.clave === 'por_autorizar' && <button onClick={() => resolverEquipo(movSel, 'rechazado')} style={{ padding: '6px 14px', background: '#fff', color: '#C0392B', border: '0.5px solid #C0392B', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>Rechazar</button>}
                </>)}
                {enCargar && puedoEquipoAutorizar && est?.clave === 'por_autorizar' && <span style={{ fontSize: '11px', color: '#B45309' }}>Se autoriza en la pestaña Descargar.</span>}
                {est?.clave === 'autorizado' && <span style={{ fontSize: '11px', color: '#27500A' }}>Autorizado por {(movSel.equipo_adicional_autorizado_por || '').split('@')[0]}{movSel.equipo_adicional_autorizado_en ? ` el ${new Date(movSel.equipo_adicional_autorizado_en).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}` : ''}. Construcción ya fue avisada.</span>}
                {est?.clave === 'por_detallar' && !puedoEquipoDetallar && <span style={{ fontSize: '11px', color: '#856404' }}>Pendiente de que Admin describa el equipo.</span>}
              </div>
            </div>
          )}
        </div>
      );
    };

    // FIX: card de un documento — se reutiliza para Titular y Coacreditado,
    // ya que ambos viven en el mismo mapa plano de documentos (el id del
    // coacreditado viene prefijado `coac_`).
    const renderDocCard = (tipo) => {
      const doc = docs[tipo.id];
      const archivosMultiples = tipo.multiple ? getArchivosDoc(doc) : null;
      const tieneArchivo = tipo.multiple ? archivosMultiples.length > 0 : !!doc?.archivo_path;
      const estado = doc?.no_aplica ? null : (tieneArchivo ? (doc.estado_revision || 'pendiente') : null);
      const puedeSubirEste = esMio && !archivado;
      const aceptar = tipo.aceptaImagen ? 'application/pdf,image/*' : 'application/pdf';
      return (
        <div key={tipo.id} style={{ background: '#fff', border: '0.5px solid #e0e0e0', borderRadius: '10px', padding: '14px 16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: '200px' }}>
              <div style={{ fontSize: '13px', fontWeight: '600', color: '#1a1a2e' }}>{tipo.label}</div>
              {tipo.nota && <div style={{ fontSize: '11px', color: '#aaa', marginTop: '2px' }}>{tipo.nota}</div>}
              {tipo.avisoRojo && <div style={{ fontSize: '11px', color: '#A32D2D', fontWeight: '700', textTransform: 'uppercase', marginTop: '4px' }}>{tipo.avisoRojo}</div>}

              {/* FIX: lista de archivos — varios para tipo.multiple, uno para el resto */}
              {tipo.multiple ? (
                archivosMultiples.length > 0 && (
                  <div style={{ marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {archivosMultiples.map((a, i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', color: '#888' }}>
                        <span>{a.nombre}</span>
                        <button onClick={() => handleVerDocumento(a.path)} style={{ background: 'none', border: 'none', color: '#C0203A', textDecoration: 'underline', cursor: 'pointer', fontSize: '11px', padding: 0 }}>Ver</button>
                        {puedeSubirEste && (
                          <button onClick={() => handleQuitarArchivoComprobante(movSel.id, tipo.id, i)} style={{ background: 'none', border: 'none', color: '#e53935', cursor: 'pointer', fontSize: '11px', padding: 0 }}>✕ Quitar</button>
                        )}
                      </div>
                    ))}
                  </div>
                )
              ) : (
                doc?.nombre_archivo && <div style={{ fontSize: '11px', color: '#888', marginTop: '4px' }}>{doc.nombre_archivo}</div>
              )}

              {doc?.no_aplica && <div style={{ fontSize: '11px', color: '#888', marginTop: '4px' }}>Marcado como "No aplica"</div>}
              {estado && (
                <span style={{ display: 'inline-block', marginTop: '6px', fontSize: '11px', padding: '2px 10px', borderRadius: '20px', background: ESTADO_COLOR[estado].bg, color: ESTADO_COLOR[estado].color, fontWeight: '500' }}>
                  {ESTADO_COLOR[estado].label}
                </span>
              )}
              <RegistroValidacion doc={doc} />
              {doc?.estado_revision === 'rechazado' && doc.motivo_rechazo && (
                <div style={{ fontSize: '12px', color: '#A32D2D', marginTop: '6px', background: '#FCEBEB', padding: '8px 10px', borderRadius: '6px' }}>
                  ✗ {doc.motivo_rechazo}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              {!tipo.multiple && doc?.archivo_path && (
                <button onClick={() => handleVerDocumento(doc.archivo_path)}
                  style={{ padding: '6px 12px', background: '#f5f5f5', color: '#333', border: 'none', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>
                  Ver
                </button>
              )}
              {puedeSubirEste && (!tipo.multiple || archivosMultiples.length < (tipo.maxArchivos || 10)) && (
                <label style={{ padding: '6px 12px', background: '#C0203A', color: '#fff', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>
                  {subiendoTipo === tipo.id ? 'Subiendo...' : tipo.multiple ? '+ Agregar archivo' : doc?.archivo_path ? 'Reemplazar' : 'Subir archivo'}
                  <input type='file' accept={aceptar} style={{ display: 'none' }}
                    onChange={e => handleSubirDocumento(movSel.id, tipo.id, e.target.files[0])} />
                </label>
              )}
              {puedeSubirEste && tipo.opcional && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#888', cursor: 'pointer' }}>
                  <input type='checkbox' checked={!!doc?.no_aplica} onChange={e => handleToggleNoAplica(movSel.id, tipo.id, e.target.checked)} />
                  No aplica
                </label>
              )}
              {puedoRevisar && tieneArchivo && (
                <>
                  {(!aplicaBuyerPersona(movSel) || buyerPersonaCompleto) && (
                    <button onClick={() => handleAprobar(movSel.id, tipo.id)} disabled={revisando === tipo.id}
                      style={{ padding: '6px 12px', background: '#EAF3DE', color: '#27500A', border: 'none', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>
                      ✓ Aprobar
                    </button>
                  )}
                  <button onClick={() => handleRechazar(movSel.id, tipo.id)} disabled={revisando === tipo.id}
                    style={{ padding: '6px 12px', background: '#FCEBEB', color: '#A32D2D', border: 'none', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>
                    ✗ Rechazar
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      );
    };

    return (
      <div style={{ padding: isMobile ? '1rem' : '2rem', maxWidth: '780px' }}>
        <button onClick={() => setMovSel(null)} style={{ background: 'none', border: 'none', color: '#C0203A', fontSize: '13px', cursor: 'pointer', marginBottom: '1rem', padding: 0 }}>
          ← Volver
        </button>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '4px', flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <h2 style={{ fontSize: isMobile ? '17px' : '20px', fontWeight: '700', color: '#1a1a2e', marginBottom: '4px' }}>Unidad {movSel.unidad_numero || '—'} <span style={{ fontSize: '13px', fontWeight: '400', color: '#888' }}>{movSel.desarrollo_nombre}</span></h2>
            <div style={{ fontSize: '14px', color: '#555' }}>{movSel.contacto_nombre} <span style={{ fontSize: '13px', color: '#888' }}>— Vendedor: {movSel.vendedor}</span></div>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            {puede('expedientes.descargar_zip') && (!esGerente || esDeMiProyecto(movSel)) && (
              <button onClick={() => handleDescargarZip(movSel)} disabled={generandoZip === movSel.id}
                style={{ padding: '8px 16px', background: '#C0203A', color: '#fff', border: 'none', borderRadius: '8px', fontSize: '13px', cursor: 'pointer' }}>
                {generandoZip === movSel.id ? 'Generando ZIP...' : 'Descargar todo (ZIP)'}
              </button>
            )}
            {puedoArchivar && !archivado && tab === 'descargar' && (
              <button onClick={() => handleArchivar(movSel)} disabled={archivandoId === movSel.id}
                style={{ padding: '8px 16px', background: '#FFF8E1', color: '#856404', border: 'none', borderRadius: '8px', fontSize: '13px', cursor: 'pointer' }}>
                {archivandoId === movSel.id ? 'Archivando...' : 'Archivar (ya respaldado)'}
              </button>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '1.5rem 0 1rem', flexWrap: 'wrap' }}>
          <div style={{ fontSize: '15px', fontWeight: '600', color: '#1a1a2e' }}>EXPEDIENTE PERSONA FÍSICA</div>
          {movSel.tipo_compra && (
            <span style={{ fontSize: '14px', padding: '5px 14px', borderRadius: '20px', background: '#F3F0FF', color: '#8B5CF6', fontWeight: '600' }}>{etiquetaCredito(movSel)}</span>
          )}
        </div>

        {archivado && (
          <div style={{ padding: '12px 16px', background: '#EAF3DE', color: '#27500A', borderRadius: '8px', fontSize: '13px', marginBottom: '1.5rem' }}>
            Este expediente ya fue archivado y respaldado fuera de Supabase.
          </div>
        )}

        {/* FIX: observaciones del asesor — visible en todas las pestañas y
            tipos de compra (también para Mesa de Control y Titulación); solo
            el asesor del expediente la edita. Sin texto y sin poder editar,
            no ocupa espacio. */}
        {((esMio && !archivado) || movSel.observaciones_expediente) && (
          <div style={{ background: movSel.observaciones_expediente ? '#FFF8E1' : '#fff', border: '0.5px solid #e0e0e0', borderRadius: '10px', padding: '14px 16px', marginBottom: '1.5rem' }}>
            <div style={{ fontSize: '13px', fontWeight: '600', color: '#1a1a2e', marginBottom: '6px' }}>Observaciones</div>
            <textarea rows={3} placeholder={esMio && !archivado ? 'Si este expediente tiene alguna observación, escríbela aquí (Mesa de Control y Titulación la verán)' : ''}
              disabled={!esMio || archivado} value={formObservaciones}
              onChange={e => setFormObservaciones(e.target.value)}
              style={{ width: '100%', padding: '8px', border: '0.5px solid #ddd', borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box', resize: 'vertical', fontFamily: 'inherit', background: (!esMio || archivado) ? '#f9f9f9' : '#fff' }} />
            {esMio && !archivado && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '8px' }}>
                <button onClick={handleGuardarObservaciones} disabled={guardandoObs || formObservaciones.trim() === (movSel.observaciones_expediente || '').trim()}
                  style={{ padding: '8px 18px', background: (guardandoObs || formObservaciones.trim() === (movSel.observaciones_expediente || '').trim()) ? '#ccc' : '#C0203A', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '13px', cursor: guardandoObs ? 'default' : 'pointer' }}>
                  {guardandoObs ? 'Guardando...' : 'Guardar'}
                </button>
                {msgObs && <span style={{ fontSize: '12px', color: !msgObs.startsWith('Error') ? '#27500A' : '#A32D2D' }}>{msgObs}</span>}
              </div>
            )}
          </div>
        )}

        {tab === 'descargar' && !soloEnviadosATitulacion && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '1.5rem' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 16px', background: movSel.expediente_completo ? '#EAF3DE' : '#FFF8E1', borderRadius: '8px', cursor: puedoMarcarCompleto ? 'pointer' : 'default' }}>
              <input type='checkbox' checked={!!movSel.expediente_completo} disabled={!puedoMarcarCompleto}
                onChange={e => handleToggleExpedienteCompleto(movSel, e.target.checked)} />
              <div>
                <div style={{ fontSize: '13px', fontWeight: '600', color: movSel.expediente_completo ? '#27500A' : '#856404' }}>
                  Expediente completo{!puedoMarcarCompleto ? ' — solo el responsable puede cambiarlo' : ''}
                </div>
                <div style={{ fontSize: '11px', color: '#888' }}>La documentación ya está lista.</div>
              </div>
            </label>
            {movSel.tipo_compra === 'Contado' ? (
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 16px', background: movSel.enviar_titulacion ? '#FFF4E5' : '#F3F0FF', border: `1px solid ${movSel.enviar_titulacion ? '#F59E0B' : 'transparent'}`, borderRadius: '8px', cursor: puedoEnviarTitulacion ? 'pointer' : 'default' }}>
                <input type='checkbox' checked={!!movSel.enviar_titulacion} disabled={!puedoEnviarTitulacion}
                  onChange={e => handleToggleEnviarTitulacion(movSel, e.target.checked)} />
                <div>
                  <div style={{ fontSize: '13px', fontWeight: '600', color: movSel.enviar_titulacion ? '#B45309' : '#5B21B6' }}>
                    Enviar a Titulación — por liberar{!puedoEnviarTitulacion ? ' — solo el responsable puede cambiarlo' : ''}
                  </div>
                  <div style={{ fontSize: '11px', color: '#888' }}>Contado: la unidad ya se ve en Titulación como "Por liberar", pero Titulación no avanza con ella hasta que se libere.</div>
                  {movSel.enviar_titulacion && movSel.titulacion_por_liberar && puedoLiberarContado && (
                    <button type='button' onClick={(e) => { e.preventDefault(); liberarContado(movSel); }}
                      style={{ marginTop: '8px', padding: '6px 14px', background: '#10B981', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>
                      Liberar para Titulación
                    </button>
                  )}
                  {movSel.enviar_titulacion && movSel.titulacion_por_liberar && !puedoLiberarContado && <div style={{ fontSize: '11px', color: '#B45309', marginTop: '6px' }}>Pendiente de liberar; lo libera Admin o Tesorería.</div>}
                  {movSel.enviar_titulacion && !movSel.titulacion_por_liberar && <div style={{ fontSize: '11px', color: '#27500A', marginTop: '6px' }}>✓ Liberado: Titulación ya puede avanzar.</div>}
                </div>
              </label>
            ) : (
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 16px', background: movSel.enviar_titulacion ? '#EAF3DE' : '#F3F0FF', borderRadius: '8px', cursor: puedoEnviarTitulacion ? 'pointer' : 'default' }}>
                <input type='checkbox' checked={!!movSel.enviar_titulacion} disabled={!puedoEnviarTitulacion}
                  onChange={e => handleToggleEnviarTitulacion(movSel, e.target.checked)} />
                <div>
                  <div style={{ fontSize: '13px', fontWeight: '600', color: movSel.enviar_titulacion ? '#27500A' : '#5B21B6' }}>
                    Enviar a Titulación{!puedoEnviarTitulacion ? ' — solo el responsable puede cambiarlo' : ''}
                  </div>
                  <div style={{ fontSize: '11px', color: '#888' }}>Al activarla, la unidad pasa a Titulación.</div>
                </div>
              </label>
            )}
          </div>
        )}

        {!soloEnviadosATitulacion && (tab === 'cargar' || tab === 'descargar') && renderEquipo()}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {esFinanciado && (
            <div style={{ fontSize: '12px', fontWeight: '700', color: '#666', textTransform: 'uppercase', marginTop: '4px' }}>Documentación del Titular</div>
          )}
          {docsTitular.map(renderDocCard)}

          {/* FIX: referencias personales — solo texto (nombre + teléfono),
              no es un documento que se sube. Solo aplica al Titular, en
              Infonavit/Cofinavit según el checklist oficial. */}
          {cfgFinanciado?.referenciasPersonales && (
            <div style={{ background: '#fff', border: '0.5px solid #e0e0e0', borderRadius: '10px', padding: '14px 16px' }}>
              <div style={{ fontSize: '13px', fontWeight: '600', color: '#1a1a2e', marginBottom: '10px' }}>Dos Referencias Personales</div>
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '10px' }}>
                {[1, 2].map(n => (
                  <div key={n} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <input placeholder={`Nombre — referencia ${n}`} disabled={!esMio || archivado}
                      value={formReferencias[`referencia${n}_nombre`]}
                      onChange={e => setFormReferencias(f => ({ ...f, [`referencia${n}_nombre`]: e.target.value }))}
                      style={{ padding: '8px', border: '0.5px solid #ddd', borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box', background: (!esMio || archivado) ? '#f9f9f9' : '#fff' }} />
                    <input placeholder={`Teléfono — referencia ${n}`} disabled={!esMio || archivado}
                      value={formReferencias[`referencia${n}_telefono`]}
                      onChange={e => setFormReferencias(f => ({ ...f, [`referencia${n}_telefono`]: e.target.value }))}
                      style={{ padding: '8px', border: '0.5px solid #ddd', borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box', background: (!esMio || archivado) ? '#f9f9f9' : '#fff' }} />
                  </div>
                ))}
              </div>
              {esMio && !archivado && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '10px' }}>
                  <button onClick={handleGuardarReferencias} disabled={guardandoExtra}
                    style={{ padding: '8px 18px', background: guardandoExtra ? '#ccc' : '#C0203A', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '13px', cursor: guardandoExtra ? 'default' : 'pointer' }}>
                    {guardandoExtra ? 'Guardando...' : 'Guardar'}
                  </button>
                  {msgExtra && <span style={{ fontSize: '12px', color: !msgExtra.startsWith('Error') ? '#27500A' : '#A32D2D' }}>{msgExtra}</span>}
                </div>
              )}
            </div>
          )}

          {/* FIX: coacreditado — solo aplica a compras financiadas. El
              vendedor marca si hay coacreditado y su nombre; al activarlo
              aparece una segunda columna de documentos (mismo checklist,
              menos los que son exclusivos del Titular). */}
          {esFinanciado && (
            <div style={{ background: '#fff', border: '0.5px solid #e0e0e0', borderRadius: '10px', padding: '14px 16px' }}>
              <div style={{ display: 'flex', gap: '22px', flexWrap: 'wrap' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: '600', color: '#1a1a2e', cursor: (esMio && !archivado) ? 'pointer' : 'default' }}>
                  <input type='checkbox' disabled={!esMio || archivado} checked={!!movSel.tiene_coacreditado}
                    onChange={e => handleToggleCoacreditado('tiene_coacreditado', e.target.checked)} />
                  ¿Hay coacreditado?
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: '600', color: '#1a1a2e', cursor: (esMio && !archivado) ? 'pointer' : 'default' }}>
                  <input type='checkbox' disabled={!esMio || archivado} checked={!!movSel.tiene_conyugal}
                    onChange={e => handleToggleCoacreditado('tiene_conyugal', e.target.checked)} />
                  ¿Es conyugal?
                </label>
                {movSel.tipo_compra === 'Banjercito' && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: '600', color: '#1a1a2e', cursor: (esMio && !archivado) ? 'pointer' : 'default' }}>
                    <input type='checkbox' disabled={!esMio || archivado} checked={!!movSel.tiene_issfam}
                      onChange={e => handleToggleIssfam(e.target.checked)} />
                    + ISSFAM
                  </label>
                )}
              </div>
              {hayOtraPersona(movSel) && (
                <>
                  <input placeholder={movSel.tiene_conyugal ? 'Nombre del cónyuge' : 'Nombre del coacreditado'} disabled={!esMio || archivado}
                    value={formCoacreditado.coacreditado_nombre}
                    onChange={e => setFormCoacreditado(f => ({ ...f, coacreditado_nombre: e.target.value }))}
                    style={{ width: '100%', padding: '8px', border: '0.5px solid #ddd', borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box', marginTop: '10px', background: (!esMio || archivado) ? '#f9f9f9' : '#fff' }} />
                  {esMio && !archivado && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '10px' }}>
                      <button onClick={handleGuardarCoacreditado} disabled={guardandoExtra}
                        style={{ padding: '8px 18px', background: guardandoExtra ? '#ccc' : '#C0203A', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '13px', cursor: guardandoExtra ? 'default' : 'pointer' }}>
                        {guardandoExtra ? 'Guardando...' : 'Guardar nombre'}
                      </button>
                      {msgExtra && <span style={{ fontSize: '12px', color: !msgExtra.startsWith('Error') ? '#27500A' : '#A32D2D' }}>{msgExtra}</span>}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {docsCoacreditado.length > 0 && (
            <>
              <div style={{ fontSize: '12px', fontWeight: '700', color: '#666', textTransform: 'uppercase', marginTop: '10px' }}>
                Documentación del {movSel.tiene_conyugal ? 'Cónyuge' : 'Coacreditado'}{movSel.coacreditado_nombre ? ` — ${movSel.coacreditado_nombre}` : ''}
              </div>
              {docsCoacreditado.map(renderDocCard)}
            </>
          )}

          {/* FIX: Buyer Persona — solo aparece si el apartado cae después de
              la fecha de corte. Se edita en memoria (formBP) y solo se
              guarda en el contacto al dar click en "Guardar", con mensaje
              de confirmación — así queda claro que sí se guardó. */}
          {aplicaBuyerPersona(movSel) && (
            <div style={{ background: buyerPersonaCompleto ? '#fff' : '#FFFDF0', border: `0.5px solid ${buyerPersonaCompleto ? '#e0e0e0' : '#FFE082'}`, borderRadius: '10px', padding: '14px 16px' }}>
              <div style={{ fontSize: '13px', fontWeight: '600', color: '#1a1a2e' }}>
                Datos del comprador
                {!buyerPersonaCompleto && <span style={{ color: '#856404', fontWeight: '400', fontSize: '11px', marginLeft: '6px' }}>— obligatorio para poder aprobar los documentos</span>}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(4, 1fr)', gap: '10px', marginTop: '10px' }}>
                <div>
                  <label style={{ fontSize: '11px', color: '#888', display: 'block', marginBottom: '4px' }}>Género</label>
                  <select disabled={!esMio || archivado} value={formBP.genero} onChange={e => setFormBP(f => ({ ...f, genero: e.target.value }))}
                    style={{ width: '100%', padding: '8px', border: '0.5px solid #ddd', borderRadius: '6px', fontSize: '13px', background: (!esMio || archivado) ? '#f9f9f9' : '#fff' }}>
                    <option value=''>Elige...</option>
                    <option value='Hombre'>Hombre</option>
                    <option value='Mujer'>Mujer</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: '11px', color: '#888', display: 'block', marginBottom: '4px' }}>Estado civil</label>
                  <select disabled={!esMio || archivado} value={formBP.estado_civil} onChange={e => setFormBP(f => ({ ...f, estado_civil: e.target.value }))}
                    style={{ width: '100%', padding: '8px', border: '0.5px solid #ddd', borderRadius: '6px', fontSize: '13px', background: (!esMio || archivado) ? '#f9f9f9' : '#fff' }}>
                    <option value=''>Elige...</option>
                    <option value='Casado'>Casado</option>
                    <option value='Soltero'>Soltero</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: '11px', color: '#888', display: 'block', marginBottom: '4px' }}>Edad</label>
                  <input type='number' min='18' max='110' disabled={!esMio || archivado} value={formBP.edad}
                    onChange={e => setFormBP(f => ({ ...f, edad: e.target.value }))}
                    style={{ width: '100%', padding: '8px', border: '0.5px solid #ddd', borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box', background: (!esMio || archivado) ? '#f9f9f9' : '#fff' }} />
                </div>
                <div style={{ position: 'relative' }}>
                  <label style={{ fontSize: '11px', color: '#888', display: 'block', marginBottom: '4px' }}>Ocupación</label>
                  <input placeholder='Buscar...' disabled={!esMio || archivado}
                    value={formBP.ocupacion_texto && !showOcupaciones ? formBP.ocupacion_texto : buscarOcupacion}
                    onChange={e => { setBuscarOcupacion(e.target.value); setShowOcupaciones(true); }}
                    onFocus={() => { setBuscarOcupacion(''); setShowOcupaciones(true); }}
                    style={{ width: '100%', padding: '8px', border: '0.5px solid #ddd', borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box', background: (!esMio || archivado) ? '#f9f9f9' : '#fff' }} />
                  {showOcupaciones && esMio && !archivado && (
                    <div onMouseLeave={() => setShowOcupaciones(false)}
                      style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 200, background: '#fff', border: '0.5px solid #ddd', borderRadius: '8px', boxShadow: '0 4px 16px rgba(0,0,0,0.12)', maxHeight: '240px', overflowY: 'auto' }}>
                      {ocupaciones
                        .filter(o => !buscarOcupacion || o.ocupacion.toLowerCase().includes(buscarOcupacion.toLowerCase()) || o.categoria.toLowerCase().includes(buscarOcupacion.toLowerCase()))
                        .map(o => (
                          <button key={o.id} type="button" onClick={() => handleSeleccionarOcupacion(o)}
                            style={{ display: 'block', width: '100%', padding: '8px 12px', border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '12px', textAlign: 'left', borderBottom: '0.5px solid #f5f5f5' }}>
                            <div style={{ color: '#1a1a2e' }}>{o.ocupacion}</div>
                            <div style={{ color: '#aaa', fontSize: '10px' }}>{o.categoria}</div>
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              </div>
              {(esMio || miRol === 'Super Admin') && !archivado && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '12px', flexWrap: 'wrap' }}>
                  {esMio && (
                    <button onClick={handleGuardarBuyerPersona} disabled={guardandoBP || !formBPModificado}
                      style={{ padding: '8px 18px', background: (guardandoBP || !formBPModificado) ? '#ccc' : '#C0203A', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '13px', cursor: (guardandoBP || !formBPModificado) ? 'default' : 'pointer' }}>
                      {guardandoBP ? 'Guardando...' : 'Guardar'}
                    </button>
                  )}
                  {(contactoBuyerPersona?.genero || contactoBuyerPersona?.estado_civil || contactoBuyerPersona?.edad || contactoBuyerPersona?.ocupacion_clave) && (
                    <button onClick={handleBorrarBuyerPersona} disabled={guardandoBP}
                      title="Quita estos datos del contacto y del dashboard de Buyer Persona"
                      style={{ padding: '8px 18px', background: '#FCEBEB', color: '#A32D2D', border: 'none', borderRadius: '6px', fontSize: '13px', cursor: guardandoBP ? 'default' : 'pointer' }}>
                      Borrar datos
                    </button>
                  )}
                  {msgBP && (
                    <span style={{ fontSize: '12px', color: !msgBP.startsWith('Error') ? '#27500A' : '#A32D2D' }}>{msgBP}</span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Contrato firmado — separado, lo sube el asesor una vez que
              el expediente ya está aprobado */}
          <div style={{ marginTop: '10px', paddingTop: '14px', borderTop: '1px dashed #ddd' }}>
            {(() => {
              const doc = docs['orden_contrato'];
              const estado = doc?.archivo_path ? (doc.estado_revision || 'pendiente') : null;
              return (
                <div style={{ background: '#fff', border: '0.5px solid #e0e0e0', borderRadius: '10px', padding: '14px 16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: '200px' }}>
                      <div style={{ fontSize: '13px', fontWeight: '600', color: '#1a1a2e' }}>{DOC_ORDEN_CONTRATO.label}</div>
                      {doc?.nombre_archivo && <div style={{ fontSize: '11px', color: '#888', marginTop: '4px' }}>{doc.nombre_archivo}</div>}
                      {estado && (
                        <span style={{ display: 'inline-block', marginTop: '6px', fontSize: '11px', padding: '2px 10px', borderRadius: '20px', background: ESTADO_COLOR[estado].bg, color: ESTADO_COLOR[estado].color, fontWeight: '500' }}>
                          {ESTADO_COLOR[estado].label}
                        </span>
                      )}
                      <RegistroValidacion doc={doc} />
                      {!doc && !puedoSubirOrden && (
                        <div style={{ fontSize: '11px', color: '#aaa', marginTop: '4px' }}>
                          {!esMio ? 'Solo el asesor del expediente puede subirlo' : 'Se habilita cuando el expediente esté aprobado (Expediente completo)'}
                        </div>
                      )}
                      {doc?.estado_revision === 'rechazado' && doc.motivo_rechazo && (
                        <div style={{ fontSize: '12px', color: '#A32D2D', marginTop: '6px', background: '#FCEBEB', padding: '8px 10px', borderRadius: '6px' }}>
                          ✗ {doc.motivo_rechazo}
                        </div>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                      {doc?.archivo_path && (
                        <button onClick={() => handleVerDocumento(doc.archivo_path)}
                          style={{ padding: '6px 12px', background: '#f5f5f5', color: '#333', border: 'none', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>
                          Ver
                        </button>
                      )}
                      {puedoSubirOrden && !archivado && (
                        <label style={{ padding: '6px 12px', background: '#C0203A', color: '#fff', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>
                          {subiendoTipo === 'orden_contrato' ? 'Subiendo...' : doc?.archivo_path ? 'Reemplazar' : 'Subir PDF'}
                          <input type='file' accept='application/pdf' style={{ display: 'none' }}
                            onChange={e => handleSubirDocumento(movSel.id, 'orden_contrato', e.target.files[0])} />
                        </label>
                      )}
                      {puedoRevisar && doc?.archivo_path && (
                        <>
                          {(!aplicaBuyerPersona(movSel) || buyerPersonaCompleto) && (
                            <button onClick={() => handleAprobar(movSel.id, 'orden_contrato')} disabled={revisando === 'orden_contrato'}
                              style={{ padding: '6px 12px', background: '#EAF3DE', color: '#27500A', border: 'none', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>
                              ✓ Aprobar
                            </button>
                          )}
                          <button onClick={() => handleRechazar(movSel.id, 'orden_contrato')} disabled={revisando === 'orden_contrato'}
                            style={{ padding: '6px 12px', background: '#FCEBEB', color: '#A32D2D', border: 'none', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>
                            ✗ Rechazar
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      </div>
    );
  }

  // ============ Vista de lista ============

  return (
    <div style={{ padding: isMobile ? '1rem' : '2rem' }}>
      {!soloEnviadosATitulacion && (
        <div style={{ marginBottom: '1rem' }}>
          <h2 style={{ fontSize: isMobile ? '17px' : '20px', fontWeight: '500', color: '#1a1a2e', marginBottom: '4px' }}>Expedientes</h2>
          <div style={{ fontSize: '13px', color: '#888' }}>Expediente Persona Física</div>
        </div>
      )}

      {/* Pestañas — ocultas en el modo embebido dentro de Titulación */}
      {!soloEnviadosATitulacion && (
        <div style={{ display: 'flex', gap: '4px', marginBottom: '1.25rem', borderBottom: '1px solid #e0e0e0' }}>
          <button onClick={() => { setTab('cargar'); setBuscar(''); }}
            style={{ padding: '10px 18px', border: 'none', background: 'none', cursor: 'pointer', fontSize: '14px', fontWeight: tab === 'cargar' ? '600' : '400', color: tab === 'cargar' ? '#1a1a2e' : '#888', borderBottom: tab === 'cargar' ? '2px solid #1a1a2e' : '2px solid transparent' }}>
            Cargar
          </button>
          {puedeVerDescarga && (
            <button onClick={() => { setTab('descargar'); setBuscar(''); }}
              style={{ padding: '10px 18px', border: 'none', background: 'none', cursor: 'pointer', fontSize: '14px', fontWeight: tab === 'descargar' ? '600' : '400', color: tab === 'descargar' ? '#1a1a2e' : '#888', borderBottom: tab === 'descargar' ? '2px solid #1a1a2e' : '2px solid transparent' }}>
              Descargar
            </button>
          )}
          {puedeVerDescarga && (
            <button onClick={() => { setTab('contratos'); setBuscar(''); }}
              style={{ padding: '10px 18px', border: 'none', background: 'none', cursor: 'pointer', fontSize: '14px', fontWeight: tab === 'contratos' ? '600' : '400', color: tab === 'contratos' ? '#1a1a2e' : '#888', borderBottom: tab === 'contratos' ? '2px solid #1a1a2e' : '2px solid transparent' }}>
              Contratos
            </button>
          )}
        </div>
      )}

      {tab === 'cargar' && rechazados.length > 0 && (
        <div style={{ padding: '12px 16px', background: '#FCEBEB', color: '#A32D2D', borderRadius: '8px', fontSize: '13px', marginBottom: '1.25rem' }}>
          ✗ Tienes {rechazados.length} documento{rechazados.length !== 1 ? 's' : ''} rechazado{rechazados.length !== 1 ? 's' : ''} — entra al expediente correspondiente para ver el motivo y volver a subirlo.
        </div>
      )}

      {tab === 'descargar' && !soloEnviadosATitulacion && puede('expedientes.configurar_responsables') && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '1rem' }}>
          <button onClick={() => setShowConfigResponsable(true)}
            style={{ padding: '8px 14px', border: '0.5px solid #ddd', borderRadius: '8px', background: '#fff', fontSize: '12px', cursor: 'pointer', color: '#333' }}>
            Responsables: {responsables.length > 0 ? responsables.map(c => superAdmins.find(a => a.correo === c)?.nombre || c).join(', ') : 'Sin asignar'}
          </button>
        </div>
      )}

      {tab === 'descargar' && !soloEnviadosATitulacion && puedoArchivar && pendientesDeArchivar.length > 0 && (
        <div style={{ padding: '12px 16px', background: '#FFF8E1', color: '#856404', borderRadius: '8px', fontSize: '13px', marginBottom: '1.25rem' }}>
          Tienes {pendientesDeArchivar.length} expediente{pendientesDeArchivar.length !== 1 ? 's' : ''} con más de {MESES_PARA_ARCHIVAR} meses sin archivar.
        </div>
      )}

      {/* FIX: banner permanente (se ve cada vez que estás en "Descargar")
          + modal que solo aparece una vez por sesión, avisando que hay
          documentos subidos esperando revisión. */}
      {tab === 'descargar' && !soloEnviadosATitulacion && puedeRevisarDocs && expedientesPorRevisar.length > 0 && (
        <div style={{ padding: '12px 16px', background: '#EAF3DE', color: '#27500A', borderRadius: '8px', fontSize: '13px', marginBottom: '1.25rem' }}>
          Tienes {expedientesPorRevisar.length} expediente{expedientesPorRevisar.length !== 1 ? 's' : ''} con documentos por revisar.
        </div>
      )}

      {showAlertaPendientes && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ background: '#fff', borderRadius: '12px', padding: '2rem', maxWidth: '440px', width: '100%', boxShadow: '0 8px 32px rgba(0,0,0,0.2)' }}>
            <div style={{ fontSize: '24px', marginBottom: '8px' }}></div>
            <div style={{ fontSize: '16px', fontWeight: '600', color: '#1a1a2e', marginBottom: '8px' }}>Expedientes por revisar</div>
            <div style={{ fontSize: '13px', color: '#666', marginBottom: '1rem' }}>
              Tienes {expedientesPorRevisar.length} expediente{expedientesPorRevisar.length !== 1 ? 's' : ''} con documentos subidos esperando tu revisión:
            </div>
            <div style={{ maxHeight: '220px', overflowY: 'auto', marginBottom: '1.5rem' }}>
              {expedientesPorRevisar.map(m => (
                <div key={m.id} onClick={() => { setShowAlertaPendientes(false); setTab('descargar'); setMovSel(m); }}
                  style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: '#EAF3DE', borderRadius: '8px', marginBottom: '6px', fontSize: '13px', cursor: 'pointer' }}>
                  <span><b>Unidad {m.unidad_numero || '—'}</b><br /><span style={{ fontSize: '12px', color: '#555' }}>{m.contacto_nombre}</span></span>
                  <span style={{ color: '#27500A' }}>{m.desarrollo_nombre}</span>
                </div>
              ))}
            </div>
            <button onClick={() => setShowAlertaPendientes(false)}
              style={{ width: '100%', padding: '12px', background: '#C0203A', color: '#fff', border: 'none', borderRadius: '8px', fontSize: '14px', cursor: 'pointer', fontWeight: '500' }}>
              Entendido
            </button>
          </div>
        </div>
      )}

      {showConfigResponsable && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
          onClick={() => setShowConfigResponsable(false)}>
          <div style={{ background: '#fff', borderRadius: '12px', padding: '2rem', maxWidth: '380px', width: '100%' }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: '16px', fontWeight: '600', color: '#1a1a2e', marginBottom: '8px' }}>Responsables de expedientes</div>
            <div style={{ fontSize: '13px', color: '#666', marginBottom: '1.25rem' }}>
              Elige hasta 4 (Super Admin, Admin o Mesa de Control). Reciben el aviso cuando un expediente lleva más de {MESES_PARA_ARCHIVAR} meses sin archivar.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '1.5rem', maxHeight: '240px', overflowY: 'auto' }}>
              {superAdmins.map(a => (
                <label key={a.correo} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', padding: '8px 10px', background: nuevosResponsables.includes(a.correo) ? '#f5f5f5' : 'transparent', borderRadius: '6px', cursor: 'pointer' }}>
                  <input type='checkbox' checked={nuevosResponsables.includes(a.correo)} onChange={() => toggleResponsableSel(a.correo)} />
                  {a.nombre} {a.apellidos} <span style={{ fontSize: '11px', color: '#aaa' }}>({a.rol})</span>
                </label>
              ))}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button onClick={() => setShowConfigResponsable(false)} style={{ flex: 1, padding: '10px', background: '#f5f5f5', border: 'none', borderRadius: '8px', fontSize: '13px', cursor: 'pointer' }}>Cancelar</button>
              <button onClick={guardarResponsables} style={{ flex: 1, padding: '10px', background: '#C0203A', color: '#fff', border: 'none', borderRadius: '8px', fontSize: '13px', cursor: 'pointer', fontWeight: '500' }}>Guardar</button>
            </div>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '1rem' }}>
        <input placeholder='Buscar por cliente, desarrollo o unidad...' value={buscar} onChange={e => setBuscar(e.target.value)}
          style={{ width: isMobile ? '100%' : '280px', padding: '10px 12px', border: '0.5px solid #ddd', borderRadius: '8px', fontSize: '13px', boxSizing: 'border-box' }} />
        <select value={filtroDesarrollo} onChange={e => setFiltroDesarrollo(e.target.value)}
          style={{ width: isMobile ? '100%' : '220px', padding: '10px 12px', border: '0.5px solid #ddd', borderRadius: '8px', fontSize: '13px', background: '#fff', boxSizing: 'border-box' }}>
          <option value=''>Todos los desarrollos</option>
          {desarrollos.map(d => <option key={d.id} value={d.nombre}>{d.nombre}</option>)}
        </select>
        <select value={filtroTipoCompra} onChange={e => setFiltroTipoCompra(e.target.value)}
          style={{ width: isMobile ? '100%' : '200px', padding: '10px 12px', border: '0.5px solid #ddd', borderRadius: '8px', fontSize: '13px', background: '#fff', boxSizing: 'border-box' }}>
          <option value=''>Todos los tipos de crédito</option>
          {['Contado', 'Infonavit', 'Infonavit coacreditado', 'Infonavit conyugal', 'Fovissste', 'Bancario', 'Cofinavit', 'Caja Popular', 'Banjercito', 'Banjercito + ISSFAM'].map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={filtroCompleto} onChange={e => setFiltroCompleto(e.target.value)}
          style={{ width: isMobile ? '100%' : '200px', padding: '10px 12px', border: '0.5px solid #ddd', borderRadius: '8px', fontSize: '13px', background: filtroCompleto ? '#EAF3DE' : '#fff', boxSizing: 'border-box' }}>
          <option value=''>Todos los expedientes</option>
          <option value='completos'>Solo completos</option>
          <option value='incompletos'>Solo incompletos</option>
        </select>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', color: '#888', padding: '2rem' }}>Cargando...</div>
      ) : listaActual.length === 0 ? (
        <div style={{ textAlign: 'center', color: '#888', padding: '2rem' }}>Sin apartados{tab === 'cargar' ? ' a tu nombre' : ''}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {(() => {
          const renderFila = (m, num) => {
            const aprobados = contarAprobados(m);
            const total = docsRequeridosCompletos(m).length;
            const archivado = expedienteArchivado(m.id);
            const pendiente = necesitaArchivar(m);
            const soyElVendedor = esVendedorDe(m);
            // FIX: para Mesa de Control y Super Admin (quienes revisan
            // documentos), un aviso junto al tipo de compra que identifique
            // de un vistazo qué expedientes tienen documentos subidos sin
            // revisar todavía — mismo criterio que expedientesPorRevisar,
            // como refuerzo visual además de la notificación push.
            const porRevisar = !soloEnviadosATitulacion && puedeRevisarDocs && !archivado && tienePendientesDeRevisar(m);
            return (
              <div key={m.id} onClick={() => setMovSel(m)}
                style={{ background: '#fff', border: '0.5px solid #e0e0e0', borderRadius: '10px', padding: '14px 16px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: '200px' }}>
                  <div style={{ fontWeight: '700', fontSize: '15px', color: '#1a1a2e' }}>
                    {num != null && <span style={{ display: 'inline-block', minWidth: '26px', marginRight: '8px', textAlign: 'center', fontSize: '11px', fontWeight: '700', color: '#fff', background: '#1a1a2e', borderRadius: '20px', padding: '2px 8px' }}>{num}</span>}
                    Unidad {m.unidad_numero || '—'}
                    <span style={{ fontSize: '12px', fontWeight: '400', color: '#888', marginLeft: '8px' }}>{m.desarrollo_nombre}</span>
                  </div>
                  <div style={{ fontSize: '13px', color: '#555', marginTop: '2px' }}>
                    {m.contacto_nombre}{!soyElVendedor && <span style={{ color: '#888' }}>{` — ${m.vendedor}`}</span>}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  {m.tipo_compra && <span style={{ fontSize: '13px', padding: '4px 12px', borderRadius: '20px', background: '#F3F0FF', color: '#8B5CF6', fontWeight: '600' }}>{etiquetaCredito(m)}</span>}
                  {tab === 'contratos' ? (
                    <>
                      {m.contrato_firmado_path && (
                        <button type="button" onClick={e => { e.stopPropagation(); verContrato(m.contrato_firmado_path); }}
                          style={{ fontSize: '12px', padding: '4px 10px', border: '0.5px solid #ddd', borderRadius: '6px', background: '#fff', color: '#3B82F6', cursor: 'pointer' }}>
                          Ver contrato
                        </button>
                      )}
                      {puedeCargarContrato ? (
                        <label onClick={e => e.stopPropagation()}
                          style={{ fontSize: '12px', padding: '4px 10px', border: '0.5px solid #ddd', borderRadius: '6px', background: '#fff', color: '#555', cursor: 'pointer' }}>
                          {subiendoContrato === m.id ? 'Subiendo...' : (m.contrato_firmado_path ? 'Reemplazar' : 'Cargar contrato')}
                          <input type="file" style={{ display: 'none' }} disabled={subiendoContrato === m.id}
                            onChange={e => handleSubirContrato(m, e.target.files[0])} />
                        </label>
                      ) : (!m.contrato_firmado_path && (
                        <span style={{ fontSize: '11px', color: '#aaa' }}>Sin contrato cargado</span>
                      ))}
                    </>
                  ) : (
                    <>
                      {m.expediente_completo && <span style={{ fontSize: '11px', padding: '3px 10px', borderRadius: '20px', background: '#EAF3DE', color: '#27500A', fontWeight: '600' }}>Completo</span>}
                      {estadoEquipo(m) && <span style={{ fontSize: '11px', padding: '3px 10px', borderRadius: '20px', background: estadoEquipo(m).fondo, color: estadoEquipo(m).color, fontWeight: '600' }}>Equipo adicional · {estadoEquipo(m).txt}</span>}
                      {m.tipo_compra === 'Contado' && m.enviar_titulacion && m.titulacion_por_liberar && <span style={{ fontSize: '11px', padding: '3px 10px', borderRadius: '20px', background: '#FFF4E5', color: '#B45309', fontWeight: '600' }}>En Titulación · por liberar</span>}
                      {m.observaciones_expediente && <span title={m.observaciones_expediente} style={{ fontSize: '11px', padding: '3px 10px', borderRadius: '20px', background: '#FFF3CD', color: '#856404', fontWeight: '600' }}>Observaciones</span>}
                      {porRevisar && <span style={{ fontSize: '11px', padding: '3px 10px', borderRadius: '20px', background: '#FDECEC', color: '#C0392B', fontWeight: '600' }}>Por revisar</span>}
                      {soyElVendedor && <span style={{ fontSize: '11px', padding: '3px 10px', borderRadius: '20px', background: '#F3F0FF', color: '#8B5CF6' }}>Mío</span>}
                      {archivado && <span style={{ fontSize: '11px', padding: '3px 10px', borderRadius: '20px', background: '#EAF3DE', color: '#27500A' }}>Archivado</span>}
                      {!archivado && pendiente && puedoArchivar && tab === 'descargar' && <span style={{ fontSize: '11px', padding: '3px 10px', borderRadius: '20px', background: '#FFF3CD', color: '#856404' }}>Archivar</span>}
                      <span style={{ fontSize: '12px', fontWeight: '600', color: aprobados === total ? '#2E7D4F' : '#888' }}>{aprobados}/{total}</span>
                    </>
                  )}
                </div>
              </div>
            );
          };
          // Solo completos: enumerados y acomodados por ubicación (ciudad del desarrollo), como en Titulación.
          if (filtroCompleto === 'completos') {
            const ciudadDe = (m) => desarrollos.find(d => d.nombre === m.desarrollo_nombre)?.ciudad || m.desarrollo_nombre || 'Sin ubicación';
            const natural = (x, y) => String(x || '').localeCompare(String(y || ''), 'es', { numeric: true });
            const grupos = {};
            listaActual.forEach(m => { (grupos[ciudadDe(m)] = grupos[ciudadDe(m)] || []).push(m); });
            return (<>
              <div style={{ fontSize: '12px', color: '#888' }}>{listaActual.length} {listaActual.length === 1 ? 'expediente completo' : 'expedientes completos'}</div>
              {Object.keys(grupos).sort(natural).map(ciudad => {
                const lista = grupos[ciudad].slice().sort((a, b) => natural(a.desarrollo_nombre, b.desarrollo_nombre) || natural(a.unidad_numero, b.unidad_numero));
                const desarrollosDe = [...new Set(lista.map(m => m.desarrollo_nombre))];
                return (
                  <div key={ciudad} style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
                    <div style={{ background: '#1a1a2e', color: '#fff', borderRadius: '10px', padding: '10px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ fontSize: '14px', fontWeight: '600' }}>{ciudad}</span>
                        <span style={{ fontSize: '11px', background: 'rgba(255,255,255,0.18)', borderRadius: '20px', padding: '2px 10px' }}>{lista.length} {lista.length === 1 ? 'expediente' : 'expedientes'}</span>
                      </div>
                      <div style={{ fontSize: '12px', opacity: 0.85 }}>{desarrollosDe.join(' · ')}</div>
                    </div>
                    {lista.map((m, i) => renderFila(m, i + 1))}
                  </div>
                );
              })}
            </>);
          }
          return (<>
            <div style={{ fontSize: '12px', color: '#888' }}>{listaActual.length} {listaActual.length === 1 ? 'expediente' : 'expedientes'}</div>
            {listaActual.map((m, i) => renderFila(m, i + 1))}
          </>);
          })()}
        </div>
      )}
    </div>
  );
}