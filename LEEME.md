# Indicadores · Ciclo de compra

Página aparte, sin usuarios ni contraseñas, que muestra los tiempos del ciclo de compra con filtros.
Solo lee datos; no escribe nada.

## De dónde salen los datos

| Tramo | Fuente | Estado |
|---|---|---|
| Envío de cotización → 1.ª respuesta del proveedor | Sistema de Compras | ✅ |
| Respuesta → observación del admin (cada ronda) | Sistema de Compras | ✅ |
| Observación → nueva respuesta del proveedor (cada ronda) | Sistema de Compras | ✅ |
| Última respuesta → conformidad (aprobación de la OC) | Sistema de Compras | ✅ |
| **Global:** envío de cotización → conformidad | Sistema de Compras | ✅ |
| Emisión de la factura → llegada | Observados | ✅ |
| Llegada → revisado | Observados | ✅ |
| Revisado → conformidad de Compras | Observados | ✅ |
| Conformidad → factura ingresada (LolFar) | Observados | ✅ |

**Observados no se modifica.** Un robot (`robot/actualizar.mjs`, GitHub Actions `actualizar.yml`) entra a
observados.fssocorro.com con un usuario solo de consulta, abre **Seguimiento de compras** y guarda lo que la
propia página calcula en `datos.json` (fechas por etapa, proveedor, etapa y cantidad de productos observados;
**sin montos**). La página lee solo ese archivo: abrirla no gasta lecturas de Firebase.

**Sistema de Compras no se modifica desde aquí.** Otro robot (`robot/compras.mjs`) inicia sesión en Firebase con un
usuario de consulta y hace un solo GET a `/api/shared-state/sistema_compras_ordenes_v1` (une los trozos si la clave
viene partida). Guarda en `compras.json` solo número de orden, distribuidor, laboratorio, estado y fechas
(**sin precios, montos ni correos**). Desde el 19/12/2026 el Sistema de Compras guarda en cada orden un `historial`
(envío, respuesta, observación, conformidad, rechazo), así que cada ronda queda medida aunque haya 3 o más.
Las órdenes anteriores solo tienen la última ronda y salen marcadas «aprox.». La lógica de la página está en
`compras.js`; los plazos de cada tramo (para el «% dentro del plazo») se ponen en `TRAMOS` (`lim`, hoy sin plazo).

Lecturas: el navegador del robot (carpeta `.perfil`) se guarda entre ejecuciones con la caché de GitHub Actions,
así que Observados solo descarga lo que cambió desde la vez anterior (la primera vez lee todo, como una PC nueva).
`datos.json` trae `lecturasHoy`, el contador de lecturas que lleva Observados.

Plazos usados para el "% dentro del plazo": llegada 7 días, revisión 2, conformidad 3, ingreso 3, total 8
(los mismos que marca Observados). Se cambian en `app.js` (`TRAMOS`).

## Flujo completo (arriba de la página)

`flujo.js` junta `compras.json` y `datos.json` y muestra el ciclo en una sola línea de 7 hitos
(cotización enviada → 1.ª respuesta → OC con conformidad → recepción → revisada →
conformidad de Compras → ingresada en LolFar), con la mediana de cada tramo, quién lo tiene y cuánto pesa
en el total; debajo, el recorrido de cada factura u orden en una sola barra, en la misma escala.

El tramo del medio es **OC con conformidad → recepción** y se mide siempre, haya o no XML (no todas las facturas
lo tienen). Como la recepción hoy es solo día, se cuentan días calendario de Lima (mismo día = «mismo día»); si
algún día la recepción trae hora, se usa el tiempo real. Cuando hay XML, la fecha de emisión aparece como un punto
dentro del tramo y su desglose (OC → emisión, emisión → recepción) en el tooltip; es solo un detalle.

Unión orden → factura: **solo la orden de compra que Recepción pone en Observados** (desde el 19/12/2026 la
revisión no se puede registrar sin ella: correlativo «686», «686, 690» si son varias, o «S/OC»). El robot la guarda
en `datos.json` (`oc`). No se estima ninguna unión: las facturas sin ese dato quedan sin orden.

## Puesta en marcha

1. En Observados, crear un usuario para el robot con permiso solo de **ver** «Seguimiento de compras»
   y «Observaciones» (nada de crear, cambiar ni borrar).
2. GitHub → este repositorio → Settings → Secrets and variables → Actions → **New repository secret**:
   `OBS_USUARIO` (el usuario, sin @) y `OBS_CLAVE` (su contraseña).
3. Settings → Pages → rama `main`, carpeta `/ (root)`.
4. Para el Sistema de Compras:
   - Firebase Console del Sistema de Compras → Authentication → **Add user**: un correo y contraseña solo para el robot.
     No hace falta darle permisos en la pantalla de accesos: el robot solo lee por la API.
     Ojo: hoy la API del Sistema de Compras acepta guardar a cualquier usuario con sesión, así que esa contraseña
     se cuida igual que la de un usuario normal.
   - Secretos nuevos: `COMPRAS_URL` (la dirección del Sistema de Compras, p. ej. `https://….vercel.app`),
     `COMPRAS_API_KEY` (Firebase → Configuración del proyecto → «Clave de API web», la misma que
     `NEXT_PUBLIC_FIREBASE_API_KEY`), `COMPRAS_USUARIO` (correo del robot) y `COMPRAS_CLAVE` (su contraseña).
   - Si faltan estos secretos, el robot salta esta parte y Observados se sigue actualizando igual.
5. Actions → **Actualizar indicadores** → **Run workflow** para la primera carga.
   Después se actualiza solo todos los días a las 6:17 a. m. (hora de Lima).

## Actualizar a mano (botón «↻ Actualizar ahora»)

Arriba a la derecha. Lanza el mismo robot de las 6 a. m. (`actualizar.yml`), muestra el avance y recarga la página
cuando GitHub Pages publica los datos nuevos (en total suele tardar 4–7 min). Si ya hay una actualización en curso,
la sigue en vez de lanzar otra.

GitHub solo deja lanzarlo con un **token fine-grained** (Only select repositories → `indicadores-socorro`;
Permissions → **Actions: Read and write**, nada más). La primera vez que se pulsa el botón la página lo pide y lo guarda
solo en ese navegador (`localStorage`); nunca se escribe en el código. Si vence o no tiene permiso, se borra y se vuelve a pedir.
Lógica en `actualizar.js`.


## Factura y orden de compra lado a lado (clic en una fila)

Al hacer clic en una factura del «Recorrido de cada una» se abre su XML (Observados) junto a su orden u órdenes de
compra (Sistema de Compras), con los productos emparejados por nombre (#), las diferencias de cantidad,
bonificación y precio, y la comparación de totales y unidades.

Como esta página es pública, ese detalle (productos y precios) **no** va en `datos.json` ni en `compras.json`:
los robots lo dejan en archivos que no se publican (`.detalle-xml.json`, `.detalle-oc.json`) y `robot/cifrar.mjs`
los publica cifrados en `detalle.enc` (AES-GCM, clave derivada con PBKDF2). La página pide la clave una vez y la
guarda solo en ese navegador. Para activarlo: GitHub → Settings → Secrets and variables → Actions → secreto
**DETALLE_CLAVE** con la clave que quieras, y actualizar. Los XML salen de la copia que Observados ya tiene en el
navegador del robot (0 lecturas) y abarcan los últimos 150 días.


## Fecha de inicio (clic en el logo «fs»)

Toda la página cuenta solo desde una fecha (por defecto **22/12/2026**, `INICIO_DEF` en `inicio.js`): facturas
recibidas desde ese día (o emitidas, si aún no llegan) y órdenes cuya cotización empezó desde ese día. Se cambia
con un clic en el logo «fs» y queda guardada en ese navegador; «Ver todo» quita el límite. Para cambiarla para
todos, se cambia `INICIO_DEF`.
