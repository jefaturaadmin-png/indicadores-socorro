# Indicadores · Ciclo de compra

Página aparte, sin usuarios ni contraseñas, que muestra los tiempos del ciclo de compra con filtros.
Solo lee datos; no escribe nada.

## De dónde salen los datos

| Tramo | Fuente | Estado |
|---|---|---|
| Orden de compra → primera respuesta | Sistema de Compras | Pendiente (falta acceso al código) |
| Respuestas → conformidad de la orden | Sistema de Compras | Pendiente |
| Emisión de la factura → llegada | Observados | ✅ |
| Llegada → revisado | Observados | ✅ |
| Revisado → conformidad de Compras | Observados | ✅ |
| Conformidad → factura ingresada (LolFar) | Observados | ✅ |

Observados (pestaña **Seguimiento de compras**) publica un resumen en la colección pública `indPub`
de Firestore (proyecto `socorro-19056`): solo fechas por etapa, proveedor, etapa y cantidad de productos
observados; **sin montos**. Se publica solo al cargar el seguimiento (como mucho cada 20 minutos) o con el
botón **Publicar indicadores**. Esta página lee ese resumen por la API REST de Firestore.

Plazos usados para el "% dentro del plazo": llegada 7 días, revisión 2, conformidad 3, ingreso 3, total 8
(los mismos que marca Observados). Se cambian en `app.js` (`TRAMOS`).

## Puesta en marcha

1. En Observados, publicar la versión que trae el botón **Publicar indicadores**.
2. Firebase (proyecto socorro-19056) → Firestore → **Reglas**: pegar el `firestore.rules` de Observados → **Publicar**
   (agrega `match /indPub/{id}` con lectura pública).
3. Entrar a Observados → Seguimiento de compras → **Publicar indicadores**.
4. Esta página se publica con GitHub Pages (rama `main`, carpeta raíz).
