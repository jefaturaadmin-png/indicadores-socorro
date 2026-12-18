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

**Observados no se modifica.** Un robot (`robot/actualizar.mjs`, GitHub Actions `actualizar.yml`) entra a
observados.fssocorro.com con un usuario solo de consulta, abre **Seguimiento de compras** y guarda lo que la
propia página calcula en `datos.json` (fechas por etapa, proveedor, etapa y cantidad de productos observados;
**sin montos**). La página lee solo ese archivo: abrirla no gasta lecturas de Firebase.

Lecturas: el navegador del robot (carpeta `.perfil`) se guarda entre ejecuciones con la caché de GitHub Actions,
así que Observados solo descarga lo que cambió desde la vez anterior (la primera vez lee todo, como una PC nueva).
`datos.json` trae `lecturasHoy`, el contador de lecturas que lleva Observados.

Plazos usados para el "% dentro del plazo": llegada 7 días, revisión 2, conformidad 3, ingreso 3, total 8
(los mismos que marca Observados). Se cambian en `app.js` (`TRAMOS`).

## Puesta en marcha

1. En Observados, crear un usuario para el robot con permiso solo de **ver** «Seguimiento de compras»
   y «Observaciones» (nada de crear, cambiar ni borrar).
2. GitHub → este repositorio → Settings → Secrets and variables → Actions → **New repository secret**:
   `OBS_USUARIO` (el usuario, sin @) y `OBS_CLAVE` (su contraseña).
3. Settings → Pages → rama `main`, carpeta `/ (root)`.
4. Actions → **Actualizar indicadores** → **Run workflow** para la primera carga.
   Después se actualiza solo todos los días a las 6:17 a. m. (hora de Lima).
