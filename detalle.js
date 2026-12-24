/* Detalle al hacer clic en una factura: su XML (Observados) y su(s) orden(es) de compra (Sistema de Compras),
   lado a lado, con la comparación de productos, cantidades, bonificaciones y totales.
   Los datos van cifrados en detalle.enc (la página es pública): se abren con la clave DETALLE_CLAVE,
   que se pide una vez y queda guardada solo en este navegador. */
(() => {
  'use strict';
  const LLAVE = 'indicadores.claveDetalle';
  const IGV = 1.18;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mil = (v) => (v === null || v === undefined || Number.isNaN(v) ? '—' : Number(v).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const ent = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('es-PE', { maximumFractionDigits: 2 }));
  const leerClave = () => { try { return localStorage.getItem(LLAVE) || ''; } catch { return ''; } };
  const guardarClave = (v) => { try { v ? localStorage.setItem(LLAVE, v) : localStorage.removeItem(LLAVE); } catch {} };
  // Misma clave de factura que usa el robot
  const kDoc = (d) => String(d || '').toUpperCase().replace(/[\s-]+/g, '').replace(/^([A-Z]+\d*?)0+/, '$1');
  const fecha = (v) => { if (!v) return ''; const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(v) ? v + 'T00:00:00-05:00' : v); return Number.isNaN(t) ? v : new Date(t).toLocaleString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', year: 'numeric', ...(/T/.test(v) ? { hour: '2-digit', minute: '2-digit' } : {}) }); };

  let DATA = null, cargando = null, ultimo = null;

  /* ---------- descifrar ---------- */
  const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function descifrar(clave) {
    const r = await fetch('detalle.enc?v=' + Date.now(), { cache: 'no-store' });
    if (r.status === 404) throw Object.assign(new Error('falta'), { falta: 1 });
    if (!r.ok) throw new Error('No se pudo descargar el detalle (' + r.status + ').');
    const e = await r.json();
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(clave), 'PBKDF2', false, ['deriveKey']);
    const llave = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: deB64(e.s), iterations: e.it, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    let plano;
    try { plano = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(e.i) }, llave, deB64(e.d)); } catch { throw Object.assign(new Error('Clave incorrecta.'), { mala: 1 }); }
    const txt = await new Response(new Blob([plano]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    return JSON.parse(txt);
  }

  /* ---------- emparejar productos: nombre + presentación + cantidad (en cualquier orden) ---------- */
  const RUIDO = new Set(['X', 'DE', 'EN', 'CON', 'Y', 'LA', 'EL', 'POR', 'PARA', 'UND', 'UNID', 'CAJA', 'B', 'FCO', 'FRASCO', 'TUBO']);
  const UNI = { GR: 'G', GRS: 'G', G: 'G', MG: 'MG', MCG: 'MCG', UG: 'MCG', ML: 'ML', L: 'L', UI: 'UI', '%': '%', CAP: 'CAP', CAPS: 'CAP', TAB: 'TAB', TABS: 'TAB', COMP: 'TAB', SOB: 'SOB' };
  function rasgos(s) {
    let t = String(s || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/(\d),(\d)/g, '$1.$2');
    t = t.replace(/(\d)([A-Z%])/g, '$1 $2').replace(/([A-Z])(\d)/g, '$1 $2'); // X14GR → X 14 GR
    const med = new Set(), pal = [];
    const re = /(\d+(?:\.\d+)?)\s*(GRS|GR|G|MCG|MG|UG|ML|L|UI|%|CAPS|CAP|TABS|TAB|COMP|SOB)\b|(\d+(?:\.\d+)?)|([A-Z]+)/g;
    let m;
    while ((m = re.exec(t))) {
      if (m[1]) med.add(Number(m[1]) + UNI[m[2]]);
      else if (m[3]) med.add(String(Number(m[3])));
      else if (m[4] && m[4].length >= 2 && !RUIDO.has(m[4])) pal.push(m[4]);
    }
    return { pal: new Set(pal), med, p0: pal[0] || '' };
  }
  function puntaje(x, o, lx, po) {
    let n = 0; x.pal.forEach((w) => { if (o.pal.has(w)) n++; });
    const nom = x.pal.size && o.pal.size ? n / Math.min(x.pal.size, o.pal.size) : 0;
    if (nom < 0.5 || (x.p0 && o.p0 && x.p0 !== o.p0)) return 0; // otro producto
    let s = nom * 2;
    // Presentación: si las dos la dicen y no coincide ninguna medida con unidad, es otro producto
    const conU = (S) => [...S].filter((v) => /[A-Z%]$/.test(v));
    const mx = conU(x.med), mo = conU(o.med);
    if (mx.length && mo.length) { const c = mx.filter((v) => o.med.has(v)).length; if (!c) return 0; s += 2 * (c / Math.min(mx.length, mo.length)); }
    // Cantidad que coincide: desempata (vendido con la cantidad; bonificación con la bonificación)
    const q = Number(lx.q) || 0;
    if (lx.b ? q === (po.b || 0) : q === (po.qa || 0)) s += 1;
    return s;
  }
  function emparejar(xls, ops) {
    const rx = xls.map((l) => rasgos(l.p)), ro = ops.map((p) => rasgos(p.p));
    const pares = [];
    ops.forEach((p, j) => xls.forEach((l, i) => { const v = puntaje(rx[i], ro[j], l, p); if (v > 0) pares.push([v, i, j]); }));
    pares.sort((a, b) => b[0] - a[0]);
    const xa = new Map(), oa = new Map(); // línea XML → producto OC; producto OC → [líneas XML]
    // Cada producto de la OC recibe a lo más una línea vendida y una de bonificación
    pares.forEach(([, i, j]) => {
      if (xa.has(i)) return;
      const bon = xls[i].b ? 1 : 0, ya = oa.get(j) || [];
      if (ya.some((k) => (xls[k].b ? 1 : 0) === bon)) return;
      xa.set(i, j); oa.set(j, [...ya, i]);
    });
    return { xa, oa };
  }

  /* ---------- pintar ---------- */
  const caja = (html) => { $('detCuerpo').innerHTML = html; };
  function pedirClave(motivo) {
    caja(`<div class="detLlave"><p>${motivo || 'El detalle (productos y precios) está protegido porque esta página es pública.'}</p>
      <form id="detForm"><label>Clave del detalle<input id="detClave" type="password" autocomplete="current-password" required></label>
      <button class="prim">Abrir</button></form>
      <p class="sub">Es la clave que guardaste en GitHub como secreto <b>DETALLE_CLAVE</b>. Queda guardada solo en este navegador.</p></div>`);
    $('detClave').focus();
    $('detForm').onsubmit = (ev) => { ev.preventDefault(); const v = $('detClave').value; if (v) { guardarClave(v); abrir(ultimo); } };
  }

  async function asegurar() {
    if (DATA) return DATA;
    const c = leerClave(); if (!c) return null;
    cargando = cargando || descifrar(c).finally(() => { cargando = null; });
    DATA = await cargando;
    return DATA;
  }

  function tarjetaXml(fac, x) {
    if (!fac) return '<div class="detCol"><h3>Factura</h3><p class="sub">Esta orden aún no tiene factura ubicada.</p></div>';
    if (!x) return `<div class="detCol"><h3>Factura ${esc(fac.id)}</h3><p class="sub">No hay XML de esta factura en Observados (o es de hace más de 150 días). Sin XML no se pueden ver sus productos.</p></div>`;
    return `<div class="detCol"><h3>Factura ${esc(fac.id)} <span class="detFuente">XML · Observados</span></h3>
      <div class="detDatos"><span><small>Emisor</small><b>${esc(x.em)}</b>${x.ruc ? `<em>RUC ${esc(x.ruc)}</em>` : ''}</span><span><small>Emitida</small><b>${esc(fecha(x.f))}</b></span><span><small>Cliente</small><b>${esc(x.cl)}</b></span></div>
      <div class="tabla"><table class="detT"><tr><th>#</th><th>Código</th><th>Producto</th><th>Lote</th><th>Venc.</th><th class="num">Cant.</th><th class="num">Total</th></tr>
      ${x.ls.map((l, i) => `<tr data-x="${i}" class="${l.b ? 'bon ' : ''}${l._par === undefined ? 'sinPar' : ''}" ${l._par !== undefined ? `data-par="${l._par}"` : ''}><td>${l._par !== undefined ? `<span class="par">${l._par + 1}</span>` : '<span class="par no" title="No está en la orden de compra">!</span>'}</td><td>${esc(l.c)}</td><td>${esc(l.p)}${l.b ? ' <span class="chip ok">Bonif.</span>' : ''}</td><td>${esc(l.lo)}</td><td>${esc(l.fv)}</td><td class="num">${ent(l.q)} <span class="u">${esc(l.u)}</span></td><td class="num">${mil(l.t)}</td></tr>`).join('')}
      </table></div>
      <div class="detPie"><span>Total factura</span><b>S/ ${mil(x.t)}</b></div></div>`;
  }

  function tarjetaOc(o, d) {
    if (!d) return `<div class="detCol"><h3>${esc(o.id)}</h3><p class="sub">Esta orden no está en el detalle del Sistema de Compras.</p></div>`;
    const ps = d.ps.filter((p) => p.ap && (p.qa || 0) > 0);
    const tot = ps.reduce((a, p) => a + (p.qa || 0) * (p.pr || 0), 0), und = ps.reduce((a, p) => a + (p.qa || 0) + (p.b || 0), 0);
    return `<div class="detCol"><h3>${esc(d.n || o.id)} <span class="detFuente">Sistema de Compras${o.exacta ? '' : ' · unión estimada'}</span></h3>
      <div class="detDatos"><span><small>Distribuidor</small><b>${esc(d.dist)}</b></span><span><small>Laboratorio</small><b>${esc(d.lab)}</b></span><span><small>Aprobada</small><b>${esc(fecha(d.apr))}</b></span></div>
      <div class="tabla"><table class="detT"><tr><th>#</th><th>SKU</th><th>Producto</th><th class="num">Cant.</th><th class="num">Bonif.</th><th class="num">Precio c/IGV</th><th class="num">Subtotal</th></tr>
      ${ps.map((p) => `<tr ${p._par !== undefined ? `data-par="${p._par}"` : ''} class="${p._cmp ? p._cmp.c : ''}"><td>${p._par !== undefined ? `<span class="par">${p._par + 1}</span>` : ''}</td><td>${esc(p.sku)}</td><td${p.fv ? ` title="Vencimiento ofertado: ${esc(p.fv)}"` : ''}>${esc(p.p)}${p._cmp ? `<div>${p._cmp.h}</div>` : ''}</td><td class="num">${ent(p.qa)}</td><td class="num">${ent(p.b)}</td><td class="num">${mil(p.pr)}</td><td class="num">${mil((p.qa || 0) * (p.pr || 0))}</td></tr>`).join('') || '<tr><td colspan="7" class="sub">Sin productos aprobados.</td></tr>'}
      </table></div>
      <div class="detPie"><span>${ent(und)} und. a recibir (${ent(ps.reduce((a, p) => a + (p.qa || 0), 0))} + ${ent(ps.reduce((a, p) => a + (p.b || 0), 0))} bonif.)</span><b>S/ ${mil(tot)}</b></div></div>`;
  }

  function pintar(sel) {
    const fac = sel.fac, x = fac ? DATA.xml[kDoc(fac.id)] : null;
    const ocs = sel.ords.map((o) => ({ o, d: DATA.oc[o.id] || null }));
    const xls = x ? x.ls.map((l) => ({ ...l })) : [];
    const ops = []; ocs.forEach(({ d }) => d && d.ps.forEach((p) => { if (p.ap && (p.qa || 0) > 0) ops.push(p); }));
    ops.forEach((p) => { delete p._par; delete p._cmp; });
    let resumen = '';
    // ¿Los totales de línea del XML ya traen IGV? Se ve comparando su suma con el total de la factura.
    const sumL = xls.filter((l) => !l.b).reduce((a, l) => a + (Number(l.t) || 0), 0), totF = Number(x && x.t) || 0;
    const fIgv = totF && Math.abs(sumL - totF) <= Math.abs(sumL * IGV - totF) ? 1 : IGV;
    if (x && ops.length) {
      const { xa, oa } = emparejar(xls, ops);
      let n = 0;
      ops.forEach((p, j) => {
        const ls = (oa.get(j) || []).map((i) => xls[i]);
        if (!ls.length) { p._cmp = { c: 'mal', h: '<span class="chip mal">No está en la factura</span>' }; return; }
        p._par = n; (oa.get(j) || []).forEach((i) => { xls[i]._par = n; }); n++;
        const q = ls.filter((l) => !l.b).reduce((a, l) => a + (Number(l.q) || 0), 0), b = ls.filter((l) => l.b).reduce((a, l) => a + (Number(l.q) || 0), 0);
        const vt = ls.filter((l) => !l.b).reduce((a, l) => a + (Number(l.t) || 0), 0);
        const pu = q ? (vt / q) * fIgv : null, okQ = q === (p.qa || 0), okB = b === (p.b || 0);
        const dp = pu !== null && p.pr ? (pu - p.pr) / p.pr : 0, okP = Math.abs(dp) <= 0.02;
        const notas = [];
        if (!okQ) notas.push(`XML ${ent(q)} (OC ${ent(p.qa)})`);
        if (!okB) notas.push(`bonif. XML ${ent(b)} (OC ${ent(p.b || 0)})`);
        if (!okP) notas.push(`precio XML ≈ S/ ${mil(pu)} c/IGV`);
        p._cmp = notas.length ? { c: 'dif', h: `<span class="chip dif">${esc(notas.join(' · '))}</span>` } : { c: 'ok', h: '<span class="chip ok">Igual</span>' };
      });
      const totOc = ops.reduce((a, p) => a + (p.qa || 0) * (p.pr || 0), 0), totX = Number(x.t) || 0, dif = totX - totOc;
      const undOc = ops.reduce((a, p) => a + (p.qa || 0) + (p.b || 0), 0), undX = xls.reduce((a, l) => a + (Number(l.q) || 0), 0);
      const nOk = ops.filter((p) => p._cmp && p._cmp.c === 'ok').length, nDif = ops.filter((p) => p._cmp && p._cmp.c === 'dif').length, nFal = ops.filter((p) => p._cmp && p._cmp.c === 'mal').length, nSob = xls.filter((l) => l._par === undefined).length;
      const okTot = Math.abs(dif) <= 1;
      resumen = `<div class="detRes">
        <div class="${okTot ? 'ok' : 'dif'}"><small>Total factura vs. OC</small><b>S/ ${mil(totX)} <i>vs.</i> S/ ${mil(totOc)}</b><em>${okTot ? 'Coinciden' : `${dif > 0 ? 'Factura cobra' : 'Factura es menor por'} S/ ${mil(Math.abs(dif))}`}</em></div>
        <div class="${undX === undOc ? 'ok' : 'dif'}"><small>Unidades (con bonif.)</small><b>${ent(undX)} <i>vs.</i> ${ent(undOc)}</b><em>${undX === undOc ? 'Coinciden' : `Diferencia ${ent(undX - undOc)}`}</em></div>
        <div class="${nDif || nFal || nSob ? 'dif' : 'ok'}"><small>Productos</small><b>${nOk} iguales</b><em>${[nDif && `${nDif} con diferencia`, nFal && `${nFal} faltan en la factura`, nSob && `${nSob} línea(s) del XML no están en la OC`].filter(Boolean).join(' · ') || 'Todo coincide'}</em></div>
      </div><p class="sub detNota">Los productos se emparejan por nombre, presentación (g, mg, ml…) y cantidad, en cualquier orden (los códigos del XML y de la OC son distintos); el número # une cada línea con la suya. El precio del XML con IGV = total de la línea ÷ cantidad${fIgv === 1 ? ' (en esta factura las líneas ya traen IGV)' : ' × 1.18'}.</p>`;
    }
    const xFinal = x ? { ...x, ls: xls } : null;
    $('detTit').textContent = fac ? `Factura ${fac.id}` : `Orden ${sel.ords[0] ? sel.ords[0].id : ''}`;
    caja(resumen + `<div class="detCols">${tarjetaXml(fac, xFinal)}<div class="detOcs">${ocs.length ? ocs.map(({ o, d }) => tarjetaOc(o, d)).join('') : `<div class="detCol"><h3>Orden de compra</h3><p class="sub">${fac && fac.sinOc ? 'Compra sin orden de compra (S/OC).' : fac && fac.oc ? `La OC ${esc(fac.oc)} no está en el Sistema de Compras.` : 'Esta factura no tiene orden de compra registrada en Observados.'}</p></div>`}</div></div>
      <p class="sub detAct">Detalle actualizado: ${esc(fecha(DATA.act))}</p>`);
    // resaltar el par al pasar el mouse
    $('detCuerpo').querySelectorAll('tr[data-par]').forEach((tr) => {
      tr.onmouseenter = () => $('detCuerpo').querySelectorAll(`tr[data-par="${tr.dataset.par}"]`).forEach((t) => t.classList.add('hl'));
      tr.onmouseleave = () => $('detCuerpo').querySelectorAll('tr.hl').forEach((t) => t.classList.remove('hl'));
    });
  }

  async function abrir(sel) {
    ultimo = sel;
    const dlg = $('dlgDet');
    if (!dlg.open) dlg.showModal();
    $('detTit').textContent = sel.fac ? `Factura ${sel.fac.id}` : 'Orden de compra';
    if (!leerClave()) return pedirClave();
    caja('<p class="sub">Abriendo el detalle…</p>');
    try {
      await asegurar();
      pintar(sel);
    } catch (e) {
      if (e.falta) return caja('<div class="detLlave"><p>El detalle todavía no se ha generado.</p><p class="sub">Falta crear en GitHub el secreto <b>DETALLE_CLAVE</b> (Settings → Secrets and variables → Actions) y volver a actualizar.</p></div>');
      if (e.mala) { guardarClave(''); DATA = null; return pedirClave('La clave no es correcta. Vuelve a escribirla.'); }
      caja(`<p class="sub err">${esc(e.message)}</p>`);
    }
  }

  window.DetalleAbrir = abrir;
  const iniciar = () => {
    const dlg = $('dlgDet'); if (!dlg) return;
    $('detCerrar').onclick = () => dlg.close();
    dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
