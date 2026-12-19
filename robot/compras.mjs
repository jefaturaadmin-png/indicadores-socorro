/* Robot de indicadores · Sistema de Compras.
   Inicia sesión en Firebase con un usuario solo de consulta, hace GET a /api/shared-state de la clave
   «sistema_compras_ordenes_v1» y guarda en compras.json solo fechas, estados y nombres (sin precios ni correos).
   No escribe nada en el Sistema de Compras: solo usa GET.
   Secretos (GitHub → Settings → Secrets → Actions):
     COMPRAS_URL      dirección del Sistema de Compras, por ejemplo https://xxxx.vercel.app
     COMPRAS_API_KEY  clave web de Firebase (NEXT_PUBLIC_FIREBASE_API_KEY)
     COMPRAS_USUARIO  correo del usuario del robot en Firebase Authentication
     COMPRAS_CLAVE    su contraseña */
import fs from 'node:fs';

const { COMPRAS_URL, COMPRAS_API_KEY, COMPRAS_USUARIO, COMPRAS_CLAVE } = process.env;
if (!COMPRAS_URL || !COMPRAS_API_KEY || !COMPRAS_USUARIO || !COMPRAS_CLAVE) {
  console.warn('Faltan los secretos del Sistema de Compras (COMPRAS_URL, COMPRAS_API_KEY, COMPRAS_USUARIO, COMPRAS_CLAVE): se omite.');
  process.exit(0);
}
const BASE = COMPRAS_URL.trim().replace(/\/+$/, '');
const CLAVE_ORDENES = 'sistema_compras_ordenes_v1';

// 1. Iniciar sesión en Firebase (solo autentica; no cambia datos del sistema)
const login = await fetch(
  'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(COMPRAS_API_KEY),
  {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: COMPRAS_USUARIO.trim(), password: COMPRAS_CLAVE, returnSecureToken: true }),
  },
);
const sesion = await login.json().catch(() => ({}));
if (!login.ok || !sesion.idToken) {
  throw new Error('No se pudo iniciar sesión en el Sistema de Compras: ' + (sesion.error?.message || `error ${login.status}`));
}
const headers = { Authorization: `Bearer ${sesion.idToken}` };

// 2. Leer la clave compartida (unir los trozos si viene partida)
async function pedir(clave, extra = '') {
  const url = `${BASE}/api/shared-state/${encodeURIComponent(clave)}?v=2${extra}`;
  return fetch(url, { headers, cache: 'no-store' });
}
async function leer(clave) {
  for (let intento = 1; intento <= 3; intento++) {
    const r = await pedir(clave);
    if (!r.ok) throw new Error(`No se pudo leer ${clave}: error ${r.status}`);
    const estado = await r.json();
    if (!estado.chunkCount) return estado.value ?? null;
    const partes = [];
    for (let i = 0; i < estado.chunkCount; i++) {
      const p = await pedir(clave, `&part=${i}&uploadId=${encodeURIComponent(estado.uploadId || '')}`);
      if (p.status === 404) break; // alguien guardó mientras se leía: se vuelve a intentar
      if (!p.ok) throw new Error(`No se pudo leer la parte ${i} de ${clave}: error ${p.status}`);
      partes.push((await p.json()).part);
    }
    if (partes.length === estado.chunkCount) return partes.join('');
    console.warn(`${clave} cambió mientras se leía (intento ${intento}), se repite.`);
  }
  throw new Error(`${clave} cambió varias veces mientras se leía.`);
}

const texto = await leer(CLAVE_ORDENES);
const ordenes = texto ? JSON.parse(texto) : [];
if (!Array.isArray(ordenes)) throw new Error('El formato de las órdenes no es una lista.');

// 3. Guardar solo lo necesario para los tiempos (sin precios, montos ni correos)
const TIPOS = new Set(['envio', 'respuesta', 'observacion', 'conformidad', 'rechazo']);
const txt = (v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const salida = ordenes
  .filter((o) => o && typeof o === 'object' && typeof o.id === 'string')
  .map((o) => {
    const h = Array.isArray(o.historial)
      ? o.historial.filter((e) => e && TIPOS.has(e.tipo) && typeof e.fecha === 'string').map((e) => [e.tipo, e.fecha])
      : [];
    return {
      id: o.id,
      n: txt(o.numeroOrden),
      lab: txt(o.laboratorio),
      dist: txt(o.distribuidor),
      est: txt(o.estado),
      fc: txt(o.fechaCreacion),
      it: typeof o.totalItems === 'number' ? o.totalItems : undefined,
      h: h.length ? h : undefined,
      // Respaldo para órdenes creadas antes de que el sistema guardara el historial
      env: txt(o.fechaSolicitudEnviada),
      resp: txt(o.fechaRespuesta),
      apr: txt(o.fechaAprobacion),
      rech: txt(o.fechaRechazo),
    };
  });

fs.writeFileSync('compras.json', JSON.stringify({ act: new Date().toISOString(), ordenes: salida }));
const conHist = salida.filter((o) => o.h).length;
console.log(`Listo: ${salida.length} órdenes del Sistema de Compras (${conHist} con historial completo).`);
