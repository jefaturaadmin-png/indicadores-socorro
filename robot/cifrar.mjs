/* Cifra el detalle (líneas del XML de cada factura y productos de cada OC) para que la página pública no muestre
   precios a cualquiera. Usa la clave del secreto DETALLE_CLAVE: la página pide esa misma clave para abrirlo.
   Formato de detalle.enc: { v, it, s (sal), i (iv), d (datos) } en base64; dentro, JSON comprimido con gzip.
   Cifrado: PBKDF2-SHA256 (it iteraciones) → AES-GCM de 256 bits. Sin la clave no se puede leer. */
import fs from 'node:fs';
import zlib from 'node:zlib';
import { webcrypto as wc } from 'node:crypto';

const CLAVE = process.env.DETALLE_CLAVE;
if (!CLAVE) { console.warn('Falta el secreto DETALLE_CLAVE: no se genera el detalle cifrado.'); process.exit(0); }
const leer = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const xml = leer('.detalle-xml.json'), oc = leer('.detalle-oc.json');
if (!xml && !oc) { console.warn('No hay detalle que cifrar.'); process.exit(0); }
// Si un robot falló, se conserva lo anterior de esa parte

if ((!xml || !oc) && fs.existsSync('detalle.enc')) console.warn('Falta una parte del detalle; se publica solo la que hay.');
const datos = { act: new Date().toISOString(), xml: xml || {}, oc: oc || {} };

const IT = 250000;
const sal = wc.getRandomValues(new Uint8Array(16)), iv = wc.getRandomValues(new Uint8Array(12));
const base = await wc.subtle.importKey('raw', new TextEncoder().encode(CLAVE), 'PBKDF2', false, ['deriveKey']);
const llave = await wc.subtle.deriveKey({ name: 'PBKDF2', salt: sal, iterations: IT, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const plano = zlib.gzipSync(Buffer.from(JSON.stringify(datos)));
const cif = Buffer.from(await wc.subtle.encrypt({ name: 'AES-GCM', iv }, llave, plano));
const b64 = (u) => Buffer.from(u).toString('base64');
fs.writeFileSync('detalle.enc', JSON.stringify({ v: 1, it: IT, s: b64(sal), i: b64(iv), d: b64(cif) }));
console.log(`Detalle cifrado: ${Object.keys(datos.xml).length} facturas con XML, ${Object.keys(datos.oc).length} órdenes (${(cif.length / 1024).toFixed(0)} KB).`);
