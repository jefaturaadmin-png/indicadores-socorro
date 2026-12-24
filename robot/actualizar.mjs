/* Robot de indicadores: entra a Observados como un usuario más (solo consulta), abre «Seguimiento de compras»
   y guarda lo que la propia página calcula en datos.json. No cambia nada en Observados.
   Lecturas: la carpeta .perfil (el navegador del robot) se guarda entre ejecuciones, así que Observados
   solo descarga lo que cambió desde la vez anterior, igual que una PC que ya lo usa. */
import { chromium } from 'playwright';
import fs from 'node:fs';

const USUARIO = process.env.OBS_USUARIO, CLAVE = process.env.OBS_CLAVE;
if (!USUARIO || !CLAVE) { console.error('Faltan los secretos OBS_USUARIO y OBS_CLAVE.'); process.exit(1); }
const URL = 'https://observados.fssocorro.com/';
const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
const inicio = Date.now();

const ctx = await chromium.launchPersistentContext('.perfil', { headless: true, viewport: { width: 1366, height: 900 } });
const page = ctx.pages()[0] || await ctx.newPage();
page.on('pageerror', (e) => console.warn('[página]', e.message));

await page.goto(URL, { waitUntil: 'domcontentloaded' });
const visible = (sel) => page.locator(sel).isVisible().catch(() => false);
// Espera la pantalla de ingreso o la aplicación (si la sesión quedó guardada)
for (let i = 0; i < 120 && !(await visible('#login')) && !(await visible('#app')); i++) await page.waitForTimeout(1000);
if (await visible('#login')) {
  console.log('Iniciando sesión…');
  await page.fill('#lu', USUARIO);
  await page.fill('#lc', CLAVE);
  await page.locator('#fLogin').evaluate((f) => f.requestSubmit());
}
for (let i = 0; i < 120 && !(await visible('#app')); i++) {
  if (await visible('#cambio')) throw new Error('Observados pide cambiar la contraseña temporal: entra una vez como el robot, crea su contraseña y actualiza el secreto OBS_CLAVE.');
  const m = (await page.locator('#loginMsg').innerText().catch(() => '')).trim();
  if (m && i > 5) throw new Error('No se pudo iniciar sesión: ' + m);
  await page.waitForTimeout(1000);
}
if (!(await visible('#app'))) throw new Error('Observados no abrió después de iniciar sesión.');
// Antes de abrir el seguimiento, esperar a que Observados cargue su configuración (lista de empresas)
await page.waitForFunction(() => document.querySelectorAll('#gEmp option').length > 0, null, { timeout: 120000 })
  .catch(() => { throw new Error('Observados no cargó la lista de empresas (config/pagos).'); });
await page.waitForTimeout(2000);
const tab = page.locator('nav button[data-v="vSegC"]');
if (!(await tab.count())) throw new Error('El usuario no tiene el permiso «Seguimiento de compras».');
await tab.first().click();

// Cada empresa: Observados guarda en el navegador lo calculado (segC3:<uid>:<empresa>) cuando termina de cargar
await page.locator('#scEmp option').first().waitFor({ state: 'attached', timeout: 60000 });
const empresas = await page.$$eval('#scEmp option', (os) => os.map((o) => ({ k: o.value, nombre: o.textContent.trim() })));
const leerSnap = (emp, desde) => page.evaluate(([emp, desde]) => {
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k.startsWith('segC3:') && k.endsWith(':' + emp)) { const v = JSON.parse(localStorage.getItem(k)); if (v && v.t >= desde) return v; }
  }
  return null;
}, [emp, desde]);
const filas = [];
for (const e of empresas) {
  await page.selectOption('#scEmp', e.k);
  let snap = null;
  for (let i = 0; i < 600 && !snap; i++) { snap = await leerSnap(e.k, inicio); if (!snap) await page.waitForTimeout(1000); }
  if (!snap) throw new Error(`No terminó de cargar el seguimiento de ${e.nombre}.`);
  console.log(`${e.nombre}: ${snap.filas.length} facturas`);
  snap.filas.forEach((x) => {
    const r = { d: x.doc, p: x.prov || '', s: x.est, emp: e.k };
    [['e', x.fEmi], ['r', x.fRec], ['v', x.fRev], ['c', x.fConf], ['l', x.fLf]].forEach(([c, v]) => { if (v) r[c] = String(v).slice(0, 10); });
    if (x.ped && x.ped.oc) r.oc = String(x.ped.oc).slice(0, 40); // orden de compra que puso Recepción («686, 690» o «S/OC»)
    filas.push(r);
  });
}

// Las recepciones sin XML no dicen de qué empresa son, y Observados las repite en cada empresa.
// Se deja una sola: si alguna empresa tiene el XML de esa factura, sobra; si no, va a la empresa en cuyo
// LolFar aparece; si tampoco, a «Empresa no identificada».
{
  const clave = (r) => String(r.d).toUpperCase().replace(/[\s-]+/g, '').replace(/^([A-Z]+\d*?)0+/, '$1');
  const conXml = new Set(filas.filter((r) => r.e).map(clave)), sinXml = new Map();
  const n = (r) => ['r', 'v', 'c', 'l'].filter((c) => r[c]).length + (r.s === 'L' ? 1 : 0);
  for (let i = filas.length - 1; i >= 0; i--) {
    const r = filas[i]; if (r.e) continue;
    filas.splice(i, 1);
    const k = clave(r); if (conXml.has(k)) continue;
    const a = sinXml.get(k); if (!a || n(r) > n(a)) sinXml.set(k, r);
  }
  sinXml.forEach((r) => { if (!r.l) r.emp = 'NA'; filas.push(r); });
  if ([...sinXml.values()].some((r) => r.emp === 'NA')) empresas.push({ k: 'NA', nombre: 'Empresa no identificada (sin XML)' });
  console.log(`Recepciones sin XML, sin repetir: ${sinXml.size}`);
}

// Productos observados por factura: de la copia que Observados ya tiene en el navegador (0 lecturas)
await page.waitForTimeout(3000);
const obs = await page.evaluate(async (SDK) => {
  const { getApp } = await import(SDK + 'firebase-app.js');
  const f = await import(SDK + 'firebase-firestore.js');
  const s = await f.getDocsFromCache(f.collection(f.getFirestore(getApp()), 'observaciones'));
  const m = {};
  s.docs.forEach((d) => {
    const o = d.data();
    if (!['Por devolver', 'Devuelto', 'NC recibida'].includes(o.estado)) return;
    const t = String(o.factura ?? '').toUpperCase().trim();
    let k = (t.match(/([A-Z]{1,3}\d{1,4})\s*[- ]\s*0*(\d{2,})/) || []).slice(1).join('-');
    if (!k) k = (t.match(/^0*(\d{2,})$/) || [])[1] || '';
    if (k) m[k] = (m[k] || 0) + 1;
  });
  return { n: s.size, m };
}, SDK).catch((e) => { console.warn('Sin observaciones:', e.message); return { n: 0, m: {} }; });
filas.forEach((r) => {
  const t = String(r.d).toUpperCase(), mm = t.match(/([A-Z]{1,3}\d{1,4})\s*[- ]\s*0*(\d{2,})/);
  const k = mm ? `${mm[1]}-${mm[2]}` : ((t.match(/^0*(\d{2,})$/) || [])[1] || '');
  if (k && obs.m[k]) r.o = obs.m[k];
});

// Horas reales de recepción y conformidad: de la copia de «pedidos» que Observados ya tiene en el navegador (0 lecturas).
// Recepción = cuándo se registró el pedido (creado); conformidad = conformeFecha. Las filas importadas de la hoja
// tienen horas puestas a mano (12:00) y no se usan. La revisión (f2) solo guarda el día: no hay hora que copiar.
const horas = await page.evaluate(async (SDK) => {
  const { getApp } = await import(SDK + 'firebase-app.js');
  const f = await import(SDK + 'firebase-firestore.js');
  const s = await f.getDocsFromCache(f.collection(f.getFirestore(getApp()), 'pedidos'));
  const ms = (x) => (!x ? 0 : x.toMillis ? x.toMillis() : typeof x === 'string' ? Date.parse(x) || 0 : x instanceof Date ? x.getTime() : 0);
  const m = {};
  s.docs.forEach((d) => {
    const p = d.data(), t = String(p.factura ?? '').toUpperCase().trim();
    let k = (t.match(/([A-Z]{1,3}\d{1,4})\s*[- ]\s*0*(\d{2,})/) || []).slice(1).join('-');
    if (!k) k = (t.match(/^0*(\d{2,})$/) || [])[1] || '';
    if (!k) return;
    const h = {};
    if (!/\(hoja\)\s*$/.test(String(p.recibidoPor || '')) && ms(p.creado)) h.rh = new Date(ms(p.creado)).toISOString();
    if (p.conforme && !/firma en la hoja/.test(String(p.conformePor || '')) && ms(p.conformeFecha)) h.ch = new Date(ms(p.conformeFecha)).toISOString();
    if (!m[k] || (h.rh && (!m[k].rh || h.rh > m[k].rh))) m[k] = h; // si se repite, la recepción más reciente
  });
  return { n: s.size, m };
}, SDK).catch((e) => { console.warn('Sin horas de pedidos:', e.message); return { n: 0, m: {} }; });
filas.forEach((r) => {
  const t = String(r.d).toUpperCase(), mm = t.match(/([A-Z]{1,3}\d{1,4})\s*[- ]\s*0*(\d{2,})/);
  const k = mm ? `${mm[1]}-${mm[2]}` : ((t.match(/^0*(\d{2,})$/) || [])[1] || '');
  const h = k && horas.m[k];
  if (!h) return;
  // Solo si es el mismo día que ya calcula Observados (evita cruzar con otra recepción de igual número)
  const diaLima = (iso) => new Date(Date.parse(iso) - 5 * 3600000).toISOString().slice(0, 10);
  if (h.rh && r.r && diaLima(h.rh) === r.r) r.rh = h.rh;
  if (h.ch && r.c && diaLima(h.ch) === r.c) r.ch = h.ch;
});
console.log(`Horas: ${horas.n} pedidos en copia local; ${filas.filter((r) => r.rh).length} recepciones y ${filas.filter((r) => r.ch).length} conformidades con hora`);

// Detalle de cada factura (líneas del XML) para comparar con su OC: de la copia local de «xmlf» (0 lecturas).
// Se guarda aparte (.detalle-xml.json, no se publica); robot/cifrar.mjs lo cifra con la clave DETALLE_CLAVE.
const docsIndic = new Set(filas.map((r) => String(r.d).toUpperCase().replace(/[\s-]+/g, '').replace(/^([A-Z]+\d*?)0+/, '$1')));
const xml = await page.evaluate(async ([SDK, desde]) => {
  const { getApp } = await import(SDK + 'firebase-app.js');
  const f = await import(SDK + 'firebase-firestore.js');
  const s = await f.getDocsFromCache(f.collection(f.getFirestore(getApp()), 'xmlf'));
  const out = []; let sinLineas = 0;
  s.docs.forEach((d) => {
    const x = d.data();
    if (x.tipo !== 'FACTURA' || String(x.fecha || '') < desde) return;
    if (!Array.isArray(x.lineas) || !x.lineas.length) { sinLineas++; return; }
    out.push({ s: x.serie, n: x.num, f: x.fecha, t: x.total ?? null, em: (x.emisor && x.emisor.nom) || '', ruc: (x.emisor && x.emisor.ruc) || '', cl: (x.cliente && x.cliente.nom) || '',
      ls: x.lineas.map((l) => ({ c: l.cod || '', p: l.desc || '', lo: l.lote || '', fv: l.fv || '', q: l.cant ?? null, u: l.um || '', t: l.total ?? null, b: l.bonif ? 1 : 0 })) });
  });
  return { n: s.size, out, sinLineas };
}, [SDK, new Date(Date.now() - 150 * 86400000).toISOString().slice(0, 10)]).catch((e) => { console.warn('Sin XML en copia local:', e.message); return { n: 0, out: [], sinLineas: 0 }; });
{
  const numDoc = (n) => String(n ?? '').replace(/^0+(?=\d)/, '');
  const det = {};
  xml.out.forEach((x) => {
    const k = `${x.s}${numDoc(x.n)}`.toUpperCase().replace(/[\s-]+/g, '').replace(/^([A-Z]+\d*?)0+/, '$1');
    if (docsIndic.has(k)) det[k] = x;
  });
  fs.writeFileSync('.detalle-xml.json', JSON.stringify(det));
  console.log(`XML: ${xml.n} en copia local; ${Object.keys(det).length} facturas con detalle (últimos 150 días)${xml.sinLineas ? `, ${xml.sinLineas} sin líneas en la copia` : ''}`);
}

const lecturas = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('lecturas') || 'null'); } catch (e) { return null; } });
await ctx.close();

const datos = { act: new Date().toISOString(), empresas, filas, lecturasHoy: lecturas ? lecturas.total : null };
fs.writeFileSync('datos.json', JSON.stringify(datos));
console.log(`Listo: ${filas.length} facturas, ${obs.n} observaciones en copia local, lecturas de Firebase hoy: ${datos.lecturasHoy ?? '?'}`);
