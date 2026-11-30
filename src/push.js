// FIX: llave pública VAPID — no es secreta, es la que usa el navegador
// para verificar que las notificaciones vengan realmente de nuestro
// servidor. La llave privada correspondiente vive SOLO en el Edge
// Function de Supabase (nunca en el frontend).
// Debe ser la misma que PUSH_VAPID_PUBLIC_KEY del Edge Function: si no coinciden, el servicio de
// notificaciones rechaza los envíos (VapidPkHashMismatch).
const VAPID_PUBLIC_KEY = 'BPMetmcm0_FjXccItgpISkwxHwMREVTEBPsT18jkl8S_B_kDha2JwxtLxOz2-sgfQa6YtynOukOcvtKtJDI63lA';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

// Una suscripción hecha con otra llave ya no sirve: hay que renovarla. Además se anota en el
// dispositivo con qué llave se activó, porque no todos los navegadores permiten consultarlo.
const MARCA_LLAVE = 'gemex_push_llave';
function usaLlaveActual(sub) {
  let marca = null;
  try { marca = window.localStorage.getItem(MARCA_LLAVE); } catch (e) { /* sin almacenamiento */ }
  if (marca !== VAPID_PUBLIC_KEY) return false;
  const k = sub?.options?.applicationServerKey;
  if (!k) return true;
  const usada = new Uint8Array(k);
  const actual = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
  return usada.length === actual.length && usada.every((b, i) => b === actual[i]);
}

// FIX: true si el navegador/dispositivo soporta push (en iOS solo
// funciona si el CRM ya está agregado a la pantalla de inicio).
export function pushEsCompatible() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export async function estaSuscrito() {
  if (!pushEsCompatible()) return false;
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return false;
  const sub = await reg.pushManager.getSubscription();
  return !!sub && usaLlaveActual(sub);
}

// FIX: pide permiso, se suscribe, y guarda la suscripción ligada al
// correo del agente en `push_subscriptions` — de ahí es de donde el
// servidor saca a quién avisarle.
export async function activarNotificaciones(supabase, correo) {
  if (!pushEsCompatible()) return { ok: false, error: 'Este navegador o dispositivo no soporta notificaciones push.' };

  // FIX: respaldo — si no llega el correo por parámetro (por ejemplo, un
  // problema de props/timing), se busca directo de la sesión activa.
  let correoFinal = correo;
  if (!correoFinal) {
    const { data: { user } } = await supabase.auth.getUser();
    correoFinal = user?.email;
  }
  if (!correoFinal) return { ok: false, error: 'No se pudo identificar tu correo — intenta cerrar sesión y volver a entrar.' };

  try {
    const reg = await navigator.serviceWorker.register('/service-worker.js');
    await navigator.serviceWorker.ready;

    const permiso = await Notification.requestPermission();
    if (permiso !== 'granted') return { ok: false, error: 'No se concedió el permiso de notificaciones.' };

    // Siempre se crea una suscripción nueva: reutilizar una anterior podía dejarla ligada a otra llave.
    const anterior = await reg.pushManager.getSubscription();
    if (anterior) await anterior.unsubscribe();
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
    const subJson = sub.toJSON();

    const { error } = await supabase.from('push_subscriptions').upsert({
      agente_correo: correoFinal,
      endpoint: subJson.endpoint,
      p256dh: subJson.keys.p256dh,
      auth: subJson.keys.auth,
    }, { onConflict: 'endpoint' });
    if (error) return { ok: false, error: error.message };

    if (anterior && anterior.endpoint !== subJson.endpoint) await supabase.from('push_subscriptions').delete().eq('endpoint', anterior.endpoint);
    try { window.localStorage.setItem(MARCA_LLAVE, VAPID_PUBLIC_KEY); } catch (e) { /* sin almacenamiento */ }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e?.message || 'No se pudo activar. Cierra el CRM, ábrelo de nuevo e inténtalo otra vez.' };
  }
}

export async function desactivarNotificaciones(supabase) {
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return { ok: true };
  const sub = await reg.pushManager.getSubscription();
  if (sub) {
    await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe();
  }
  return { ok: true };
}