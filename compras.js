/* Indicadores · Cotización y orden de compra (Sistema de Compras).
   Lee compras.json, que arma el robot (robot/compras.mjs) con solo GET al Sistema de Compras.
   Cada orden: id, n número, lab laboratorio, dist distribuidor, est estado, fc creación,
   h historial [[tipo, fechaISO]] con tipo envio | respuesta | observacion | conformidad | rechazo.
   Las órdenes anteriores al historial traen solo env, resp, apr, rech (una ronda, aproximada). */
(() => {
  'use strict';
  // Tramos que se miden. «lim» es el plazo en días para el % dentro del plazo (null = sin plazo).
  const TRAMOS = [
    { k: 'r1', eti: 'Proveedor', nom: 'Envío de cotización → 1.ª respuesta', corto: '1.ª respuesta', lim: null },
    { k: 'obs', eti: 'Compras', nom: 'Respuesta → observación del admin', corto: 'Observación', lim: null },
    { k: 'rN', eti: 'Proveedor', nom: 'Observación → nueva respuesta', corto: 'Nueva respuesta', lim: null },
    { k: 'conf', eti: 'Compras', nom: 'Última respuesta → conformidad', corto: 'Conformidad', lim: null },
  ];
  const GLOBAL = { k: 'glob', eti: 'Global', nom: 'Envío de cotización → conformidad', corto: 'Global', lim: null };
  const NOMBRE_EVENTO = { envio: 'Envío', respuesta: 'R', observacion: 'Obs', conformidad: 'Conformidad', rechazo: 'Cerrada sin compra' };
  const SITUACION = [
    ['sin', 'Sin enviar'],
    ['prov', 'Esperando respuesta del proveedor'],
    ['comp', 'Respuesta por revisar (Compras)'],
    ['ok', 'Con conformidad'],
    ['rech', 'Cerrada sin compra'],
  ];
  const SIT = Object.fromEntries(SITUACION);

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
  const mesTxt = (m) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
  const num = (v, d = 1) => (v === null || v === undefined || Number.isNaN(v) ? '—' : Number(v).toLocaleString('es-PE', { maximumFractionDigits: d }));
  const ms = (f) => { const t = Date.parse(f); return Number.isNaN(t) ? null : t; };
  const dias = (a, b) => { const x = ms(a), y = ms(b); return x === null || y === null ? null : (y - x) / 86400000; };
  // Duración legible: menos de un día en horas
  const dur = (v) => (v === null || v === undefined ? '—' : v < 1 ? `${num(v * 24, 0)} h` : `${num(v, 1)} d`);
  const lima = (f) => (ms(f) === null ? '' : new Date(ms(f) - 5 * 3600000).toISOString());
  const fechaHora = (f) => (ms(f) === null ? '' : new Date(ms(f)).toLocaleString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }));
  const mediana = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const promedio = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

  let TODAS = [], MES_LIST = [];
  const orden = { dist: { col: 'n', dir: -1 }, det: { col: 'ini', dir: -1 } };

  /* ---------- armar el recorrido de cada orden ---------- */
  function recorrido(o) {
    let ev, aprox = false;
    if (Array.isArray(o.h) && o.h.length) ev = o.h.map(([t, f]) => ({ t, f }));
    else {
      aprox = true;
      ev = [];
      if (o.env) ev.push({ t: 'envio', f: o.env });
      if (o.resp) ev.push({ t: 'respuesta', f: o.resp });
      if (o.apr) ev.push({ t: 'conformidad', f: o.apr });
      if (o.rech) ev.push({ t: 'rechazo', f: o.rech });
    }
    ev = ev.filter((e) => ms(e.f) !== null).map((e, i) => ({ ...e, i })).sort((a, b) => ms(a.f) - ms(b.f) || a.i - b.i);

    let inicio = null, ultimo = null, fin = null, nResp = 0, nObs = 0;
    const hitos = [], pasos = [];
    for (const e0 of ev) {
      let e = e0;
      if (!inicio) { if (e.t === 'envio') { inicio = ultimo = e; hitos.push({ t: 'envio', f: e.f, eti: 'Envío' }); } continue; }
      if (fin) break;
      // Un reenvío después de una respuesta reabre la cotización: cuenta como observación. Antes de responder, se ignora.
      if (e.t === 'envio') { if (ultimo.t !== 'respuesta') continue; e = { t: 'observacion', f: e.f }; }
      if (e.t === ultimo.t && e.t !== 'conformidad') continue; // repetido (dos reaperturas seguidas, etc.)
      let k = null;
      if (e.t === 'respuesta') k = ultimo.t === 'envio' ? 'r1' : 'rN';
      else if (e.t === 'observacion') { if (ultimo.t !== 'respuesta') continue; k = 'obs'; }
      else if (e.t === 'conformidad') { k = ultimo.t === 'respuesta' ? 'conf' : null; fin = e; }
      else if (e.t === 'rechazo') fin = e;
      if (e.t === 'respuesta') nResp++;
      if (e.t === 'observacion') nObs++;
      const eti = e.t === 'respuesta' ? `R${nResp}` : e.t === 'observacion' ? `Obs ${nObs}` : NOMBRE_EVENTO[e.t];
      pasos.push({ k, d: Math.max(0, dias(ultimo.f, e.f)) });
      hitos.push({ t: e.t, f: e.f, eti });
      ultimo = e;
    }

    const x = {
      id: o.id, n: o.n || o.id, lab: o.lab || '', dist: o.dist || '(sin distribuidor)', aprox, hitos, pasos,
      ini: inicio ? inicio.f : null, fin: fin ? fin.f : null, rondas: nObs, resp: nResp,
      mes: (lima(inicio ? inicio.f : o.fc) || '').slice(0, 7),
    };
    TRAMOS.forEach((t) => { const v = pasos.filter((p) => p.k === t.k).map((p) => p.d); x['v_' + t.k] = v; x[t.k] = v.length ? v.reduce((a, b) => a + b, 0) : null; });
    x.glob = inicio && fin && fin.t === 'conformidad' ? Math.max(0, dias(inicio.f, fin.f)) : null;
    x.tProv = x.r1 !== null || x.rN !== null ? (x.r1 || 0) + (x.rN || 0) : null;
    x.tComp = x.obs !== null || x.conf !== null ? (x.obs || 0) + (x.conf || 0) : null;
    x.rec = hitos.length;
    x.sit = !inicio ? (o.est === 'rechazada' ? 'rech' : 'sin') : fin ? (fin.t === 'rechazo' ? 'rech' : 'ok') : ultimo.t === 'respuesta' ? 'comp' : 'prov';
    x.espera = !fin && ultimo ? Math.max(0, (Date.now() - ms(ultimo.f)) / 86400000) : null;
    return x;
  }

  window.ComprasRecorrido = recorrido; // lo usa flujo.js (recorrido completo)

  /* ---------- lectura ---------- */
  async function cargar() {
    const r = await fetch('compras.json?v=' + Date.now(), { cache: 'no-store' });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`error ${r.status}`);
    const datos = await r.json();
    TODAS = (datos.ordenes || []).map(recorrido).filter((x) => x.mes);
    MES_LIST = [...new Set(TODAS.map((x) => x.mes))].sort();
    return { ultima: datos.act || '', n: TODAS.length };
  }

  /* ---------- filtros ---------- */
  function opciones(id, valores, todos) {
    const sel = $(id).value, cnt = new Map();
    valores.forEach((v) => cnt.set(v, (cnt.get(v) || 0) + 1));
    $(id).innerHTML = `<option value="">${todos}</option>` + [...cnt].sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([v, n]) => `<option value="${esc(v)}">${esc(v)} (${n})</option>`).join('');
    if (cnt.has(sel)) $(id).value = sel;
  }
  function base() {
    const d = $('cDesde').value, h = $('cHasta').value;
    return TODAS.filter((x) => (!d || x.mes >= d) && (!h || x.mes <= h));
  }
  function listas() {
    const B = base();
    opciones('cDist', B.map((x) => x.dist), 'Todos');
    opciones('cLab', B.filter((x) => !$('cDist').value || x.dist === $('cDist').value).map((x) => x.lab || '(sin laboratorio)'), 'Todos');
  }
  function armarFiltros() {
    const opc = MES_LIST.map((m) => `<option value="${m}">${mesTxt(m)}</option>`).join('');
    $('cDesde').innerHTML = opc; $('cHasta').innerHTML = opc;
    const def = () => { $('cDesde').value = MES_LIST[Math.max(0, MES_LIST.length - 3)] || ''; $('cHasta').value = MES_LIST[MES_LIST.length - 1] || ''; };
    def();
    $('cSit').innerHTML = '<option value="">Todas</option>' + SITUACION.map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('');
    listas();
    ['cDesde', 'cHasta', 'cDist', 'cLab', 'cSit', 'cObs'].forEach((id) => $(id).addEventListener('change', () => { if (id !== 'cLab') listas(); pintar(); }));
    let t; $('cTxt').addEventListener('input', () => { clearTimeout(t); t = setTimeout(pintar, 250); });
    $('cLimpiar').addEventListener('click', () => { def(); ['cDist', 'cLab', 'cSit', 'cTxt'].forEach((id) => { $(id).value = ''; }); $('cObs').checked = false; listas(); pintar(); });
  }
  function filtradas() {
    const di = $('cDist').value, la = $('cLab').value, si = $('cSit').value, ob = $('cObs').checked;
    const txt = $('cTxt').value.trim().toUpperCase().replace(/\s+/g, '');
    return base().filter((x) => (!di || x.dist === di) && (!la || (x.lab || '(sin laboratorio)') === la) && (!si || x.sit === si) && (!ob || x.rondas > 0) &&
      (!txt || String(x.n).toUpperCase().replace(/\s+/g, '').includes(txt)));
  }

  /* ---------- pintar ---------- */
  // Los tramos por ronda (observación, nueva respuesta) cuentan cada ronda por separado
  function stats(L, t) {
    const v = t === GLOBAL ? L.map((x) => x.glob).filter((y) => y !== null) : L.flatMap((x) => x['v_' + t.k]);
    return { n: v.length, med: mediana(v), prom: promedio(v), ok: t.lim && v.length ? v.filter((y) => y <= t.lim).length / v.length : null };
  }
  const estadoPlazo = (ok) => (ok === null ? null : ok >= 0.8 ? ['good', '✓', 'Bien'] : ok >= 0.5 ? ['warning', '!', 'Regular'] : ['critical', '✕', 'Lento']);
  const UNID = { r1: 'órdenes', obs: 'observaciones', rN: 'respuestas corregidas', conf: 'órdenes', glob: 'órdenes con conformidad' };

  function pintarTramos(L) {
    $('cTramos').innerHTML = TRAMOS.concat(GLOBAL).map((t, i) => {
      const s = stats(L, t), st = estadoPlazo(s.ok), med = s.med;
      const hero = med === null ? '—' : med < 1 ? `${num(med * 24, 0)} <small>horas</small>` : `${num(med)} <small>días</small>`;
      return `<div class="tramo${t === GLOBAL ? ' total' : ''}"><div class="eti">${t === GLOBAL ? 'Total' : i + 1 + '.'} ${esc(t.eti)}</div><div class="nom">${esc(t.nom)}</div>` +
        `<div class="hero">${hero}</div>` +
        `<div class="det">${s.n ? `Mediana · promedio ${dur(s.prom)} · ${num(s.n, 0)} ${UNID[t.k]}` : 'Sin datos en el periodo'}</div>` +
        (st ? `<div class="plazo"><span class="ico ${st[0]}" aria-hidden="true">${st[1]}</span><span><b>${num(s.ok * 100, 0)}%</b> en ${t.lim} días o menos · ${st[2]}</span></div>` : '') +
        '</div>';
    }).join('');
  }

  function hbars(filas) {
    const max = Math.max(1, ...filas.map((f) => f[1]));
    return `<div class="hbars">${filas.map(([n, v, tip]) => `<span>${esc(n)}</span><div class="pista" data-tip="${esc(tip)}"><div class="relleno" style="width:${(v / max) * 100}%"></div></div><span class="v">${num(v, 0)}</span>`).join('')}</div>`;
  }
  function pintarSituacion(L) {
    const abiertas = L.filter((x) => x.sit === 'prov' || x.sit === 'comp'), tot = L.length || 1;
    const esp = mediana(abiertas.map((x) => x.espera));
    $('cEstados').innerHTML = `<div class="kpis"><div><b>${num(L.length, 0)}</b><span>órdenes en el periodo</span></div><div><b>${num(abiertas.length, 0)}</b><span>en curso${esp !== null ? ` · llevan ${dur(esp)} esperando (mediana)` : ''}</span></div></div>` +
      hbars(SITUACION.map(([k, n]) => {
        const A = L.filter((x) => x.sit === k), e = mediana(A.map((x) => x.espera).filter((y) => y !== null));
        return [n, A.length, `<b>${n}</b><br>${num(A.length, 0)} órdenes (${num((A.length / tot) * 100, 0)}%)${(k === 'prov' || k === 'comp') && e !== null ? `<br>Esperando hace ${dur(e)} (mediana)` : ''}`];
      }));
  }
  function pintarRondas(L) {
    const C = L.filter((x) => x.glob !== null), tot = C.length || 1;
    const grupos = [['Sin observaciones', (x) => x.rondas === 0], ['1 observación', (x) => x.rondas === 1], ['2 observaciones', (x) => x.rondas === 2], ['3 o más', (x) => x.rondas >= 3]];
    const conObs = C.filter((x) => x.rondas > 0).length;
    $('cRondas').innerHTML = `<div class="kpis"><div><b>${num(C.length, 0)}</b><span>órdenes con conformidad</span></div><div><b>${num(C.length ? (conObs / tot) * 100 : 0, 0)}%</b><span>necesitaron al menos una observación</span></div></div>` +
      (C.length ? hbars(grupos.map(([n, f]) => {
        const A = C.filter(f), g = mediana(A.map((x) => x.glob));
        return [n, A.length, `<b>${n}</b><br>${num(A.length, 0)} órdenes${g !== null ? `<br>Tiempo global ${dur(g)} (mediana)` : ''}`];
      })) : '<p class="sub">Aún no hay órdenes con conformidad en el periodo.</p>');
  }

  function tablaOrdenable(id, cols, filas, est, render) {
    const c = cols.find((x) => x.k === est.col) || cols[0];
    filas.sort((a, b) => { const va = a[c.k], vb = b[c.k]; if (va === vb) return 0; if (va === null || va === undefined || va === '') return 1; if (vb === null || vb === undefined || vb === '') return -1; return (va > vb ? 1 : -1) * est.dir; });
    $(id).innerHTML = `<thead><tr>${cols.map((x) => `<th scope="col" data-k="${x.k}" class="${x.num ? 'num' : ''}"${x.k === c.k ? ` aria-sort="${est.dir > 0 ? 'ascending' : 'descending'}"` : ''} title="Ordenar">${esc(x.n)}</th>`).join('')}</tr></thead><tbody>${render(filas)}</tbody>`;
    $(id).querySelector('thead').onclick = (e) => { const th = e.target.closest('th'); if (!th) return; est.dir = est.col === th.dataset.k ? -est.dir : (cols.find((x) => x.k === th.dataset.k).num ? -1 : 1); est.col = th.dataset.k; pintar(); };
  }
  const celda = (v, lim) => `<td class="num${lim && v !== null && v !== undefined && v > lim ? ' lento' : ''}">${dur(v)}</td>`;

  function pintarDist(L) {
    const g = new Map();
    L.forEach((x) => { if (!g.has(x.dist)) g.set(x.dist, []); g.get(x.dist).push(x); });
    const filas = [...g].map(([d, A]) => {
      const f = { d, n: A.length, ab: A.filter((x) => x.sit === 'prov' || x.sit === 'comp').length, ron: promedio(A.filter((x) => x.glob !== null).map((x) => x.rondas)) };
      TRAMOS.concat(GLOBAL).forEach((t) => { f[t.k] = stats(A, t).med; });
      return f;
    });
    const cols = [{ k: 'd', n: 'Distribuidor' }, { k: 'n', n: 'Órdenes', num: 1 }, ...TRAMOS.concat(GLOBAL).map((t) => ({ k: t.k, n: t.corto, num: 1 })), { k: 'ron', n: 'Obs. por orden', num: 1 }, { k: 'ab', n: 'En curso', num: 1 }];
    tablaOrdenable('cTablaDist', cols, filas, orden.dist, (F) => F.map((f) => `<tr><td><button type="button" class="link" data-d="${esc(f.d)}">${esc(f.d)}</button></td><td class="num">${f.n}</td>${TRAMOS.concat(GLOBAL).map((t) => celda(f[t.k], t.lim)).join('')}<td class="num">${num(f.ron)}</td><td class="num">${f.ab}</td></tr>`).join('') || '<tr><td colspan="9">Sin órdenes en el periodo.</td></tr>');
    $('cTablaDist').querySelector('tbody').onclick = (e) => { const b = e.target.closest('button[data-d]'); if (!b) return; $('cDist').value = b.dataset.d; listas(); pintar(); $('cDist').focus(); };
  }

  function cadena(x) {
    return x.hitos.map((h, i) => (i ? `<span class="paso${x.pasos[i - 1].k === 'r1' || x.pasos[i - 1].k === 'rN' ? ' prov' : ' comp'}">${dur(x.pasos[i - 1].d)}</span>` : '') +
      `<span class="hito h-${h.t}" data-tip="${esc(`<b>${h.eti}</b><br>${fechaHora(h.f)}`)}">${esc(h.eti)}</span>`).join('') + (x.aprox ? ' <span class="aprox" data-tip="Orden anterior al historial: solo se conoce la última ronda.">aprox.</span>' : '');
  }
  const cadenaTxt = (x) => x.hitos.map((h, i) => (i ? ` →(${dur(x.pasos[i - 1].d)})→ ` : '') + `${h.eti} ${fechaHora(h.f)}`).join('') + (x.aprox ? ' [aprox.]' : '');

  const DET_MAX = 500;
  function pintarDet(L) {
    const cols = [{ k: 'n', n: 'Orden' }, { k: 'dist', n: 'Distribuidor' }, { k: 'glob', n: 'Global', num: 1 }, { k: 'rondas', n: 'Obs.', num: 1 }, { k: 'rec', n: 'Recorrido' },
      { k: 'tProv', n: 'Tiempo proveedor', num: 1 }, { k: 'tComp', n: 'Tiempo Compras', num: 1 },
      { k: 'sit', n: 'Situación' }, { k: 'ini', n: 'Enviada' }, { k: 'fin', n: 'Cierre' }, { k: 'lab', n: 'Laboratorio' }];
    const F = L.slice();
    tablaOrdenable('cTablaDet', cols, F, orden.det, (A) => A.slice(0, DET_MAX).map((x) => `<tr><td>${esc(x.n)}</td><td>${esc(x.dist)}</td><td class="num"><b>${dur(x.glob)}</b></td><td class="num">${x.ini ? x.rondas : ''}</td>` +
      `<td class="recorrido">${cadena(x)}</td><td class="num">${dur(x.tProv)}</td><td class="num">${dur(x.tComp)}</td>` +
      `<td><span class="eta">${esc(SIT[x.sit])}${x.espera !== null && (x.sit === 'prov' || x.sit === 'comp') ? ` · ${dur(x.espera)}` : ''}</span></td><td>${fechaHora(x.ini)}</td><td>${fechaHora(x.fin)}</td><td>${esc(x.lab)}</td></tr>`).join('') || '<tr><td colspan="11">Sin órdenes con estos filtros.</td></tr>');
    $('cDetSub').textContent = (L.length > DET_MAX ? `Se muestran ${DET_MAX} de ${L.length} órdenes; el CSV trae todas. ` : `${L.length} órdenes. `) +
      'En el recorrido, los tiempos azules son del proveedor y los naranjas de Compras. Pasa el mouse sobre un paso para ver la fecha y hora.';
    $('cCsv').onclick = () => {
      const cab = ['Orden', 'Distribuidor', 'Laboratorio', 'Enviada', 'Cierre', 'Observaciones', 'Días proveedor', 'Días Compras', 'Días global', ...TRAMOS.map((t) => 'Días ' + t.nom), 'Situación', 'Recorrido'];
      const d = (v) => (v === null || v === undefined ? '' : String(Math.round(v * 100) / 100).replace('.', ','));
      const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const txt = [cab, ...F.map((x) => [x.n, x.dist, x.lab, fechaHora(x.ini), fechaHora(x.fin), x.ini ? x.rondas : '', d(x.tProv), d(x.tComp), d(x.glob), ...TRAMOS.map((t) => d(x[t.k])), SIT[x.sit], cadenaTxt(x)])].map((r) => r.map(q).join(';')).join('\r\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + txt], { type: 'text/csv;charset=utf-8' })); a.download = `indicadores-ordenes-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
  }

  function pintar() {
    const L = filtradas();
    pintarTramos(L); pintarSituacion(L); pintarRondas(L); pintarDist(L); pintarDet(L);
  }

  function sinDatos(msg) {
    $('cEstado').textContent = msg; $('cEstado').classList.add('err');
    ['cTramos', 'cEstados', 'cRondas'].forEach((id) => { $(id).innerHTML = ''; });
    $('bloqueCompras').classList.add('vacio');
  }

  cargar().then((r) => {
    if (!r) return sinDatos('Aún no hay datos del Sistema de Compras: falta configurar los secretos COMPRAS_* del robot (ver LEEME).');
    if (!r.n) return sinDatos('El Sistema de Compras no tiene órdenes enviadas todavía.');
    $('cEstado').textContent = `${num(r.n, 0)} órdenes · datos al ${r.ultima ? new Date(r.ultima).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}`;
    armarFiltros(); pintar();
  }).catch((e) => sinDatos('No se pudieron leer los datos del Sistema de Compras: ' + e.message));
})();
