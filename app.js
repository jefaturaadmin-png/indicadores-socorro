/* Indicadores del ciclo de compra.
   Lee, sin iniciar sesión, el resumen que publica Observados (Seguimiento de compras → «Publicar indicadores»)
   en la colección pública indPub de Firestore. No escribe nada.
   Cada documento segC_<empresa>_<AAAA-MM> trae en `j` la lista de facturas de ese mes:
     d: factura, p: proveedor, s: etapa (T R V C L X), e: emitida (XML), r: recibida, v: revisada,
     c: conformidad de Compras, l: ingresada a LolFar, o: productos observados */
(() => {
  'use strict';
  const FS = 'https://firestore.googleapis.com/v1/projects/socorro-19056/databases/(default)/documents/indPub';
  const KEY = 'AIzaSyBpWaXWJ1S7AEd9H44v6BYxz3nJLw0MoaA'; // clave pública de la web de Observados

  // Tramos del ciclo. Los de Compras quedan a la espera de conectar el Sistema de Compras.
  const TRAMOS = [
    { k: 'oc', eti: 'Compras', nom: 'Orden de compra → primera respuesta', pend: true },
    { k: 'resp', eti: 'Compras', nom: 'Respuestas → conformidad de la orden', pend: true },
    { k: 'tr', eti: 'Observados', nom: 'Emisión de la factura → llegada', lim: 7, de: (x) => x.e, a: (x) => x.r },
    { k: 'rev', eti: 'Observados', nom: 'Llegada → revisado', lim: 2, de: (x) => x.r, a: (x) => x.v },
    { k: 'conf', eti: 'Observados', nom: 'Revisado → conformidad de Compras', lim: 3, de: (x) => x.v || x.r, a: (x) => x.c },
    { k: 'lf', eti: 'Observados', nom: 'Conformidad → factura ingresada (LolFar)', lim: 3, de: (x) => x.c || x.r, a: (x) => x.l },
  ];
  const TOTAL = { k: 'tot', eti: 'Ciclo', nom: 'Llegada → factura ingresada', lim: 8, de: (x) => x.r, a: (x) => x.l };
  const MEDIBLES = TRAMOS.filter((t) => !t.pend);
  const ETAPAS = [['T', 'En tránsito'], ['R', 'Recibida, falta revisar'], ['V', 'Revisada, falta conformidad'], ['C', 'Con conformidad, falta LolFar'], ['L', 'Ingresada a LolFar'], ['X', 'Cerrada (devuelta, anulada…)']];
  const ETA = Object.fromEntries(ETAPAS);

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
  const mesTxt = (m) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
  const dia = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : '');
  const dias = (a, b) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 86400000) : null);
  const num = (v, d = 1) => (v === null || v === undefined || Number.isNaN(v) ? '—' : Number(v).toLocaleString('es-PE', { maximumFractionDigits: d }));
  const mediana = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const promedio = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

  let TODAS = [], EMPRESAS = [], MES_LIST = [];
  const orden = { prov: { col: 'n', dir: -1 }, det: { col: 'r', dir: -1 } };

  /* ---------- lectura ---------- */
  const valor = (v) => { // valor de la API REST de Firestore → JS
    if (!v) return null;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return v.doubleValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('timestampValue' in v) return v.timestampValue;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(valor);
    if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, valor(x)]));
    return null;
  };
  async function cargar() {
    const docs = []; let token = '';
    do {
      const r = await fetch(`${FS}?pageSize=300&key=${KEY}${token ? '&pageToken=' + encodeURIComponent(token) : ''}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status === 403 ? 'sin permiso de lectura (falta publicar la regla de indPub en Firebase)' : `error ${r.status}`);
      const j = await r.json();
      (j.documents || []).forEach((d) => docs.push({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, valor(v)])) }));
      token = j.nextPageToken || '';
    } while (token);
    const info = docs.find((d) => d.id === 'info') || {};
    EMPRESAS = info.empresas || [];
    let ultima = '';
    docs.filter((d) => d.tipo === 'segC').forEach((d) => {
      if (d.act > ultima) ultima = d.act;
      if (!EMPRESAS.some((e) => e.k === d.emp)) EMPRESAS.push({ k: d.emp, nombre: d.empNom || d.emp });
      let filas = []; try { filas = JSON.parse(d.j || '[]'); } catch (e) { filas = []; }
      filas.forEach((x) => TODAS.push({ ...x, emp: d.emp, mes: d.mes }));
    });
    TODAS.forEach((x) => { MEDIBLES.concat(TOTAL).forEach((t) => { const v = dias(t.de(x), t.a(x)); x['d_' + t.k] = v !== null && v >= 0 ? v : null; }); });
    MES_LIST = [...new Set(TODAS.map((x) => x.mes))].sort();
    return { ultima: info.act > ultima ? info.act : ultima, n: TODAS.length };
  }

  /* ---------- filtros ---------- */
  function armarFiltros() {
    $('fEmp').innerHTML = '<option value="">Todas</option>' + EMPRESAS.map((e) => `<option value="${esc(e.k)}">${esc(e.nombre)}</option>`).join('');
    const ms = MES_LIST.map((m) => `<option value="${m}">${mesTxt(m)}</option>`).join('');
    $('fDesde').innerHTML = ms; $('fHasta').innerHTML = ms;
    $('fDesde').value = MES_LIST[Math.max(0, MES_LIST.length - 3)] || ''; $('fHasta').value = MES_LIST[MES_LIST.length - 1] || '';
    $('fEta').innerHTML = '<option value="">Todas</option>' + ETAPAS.map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('');
    provOpciones();
    ['fEmp', 'fDesde', 'fHasta', 'fProv', 'fEta', 'fObs'].forEach((id) => $(id).addEventListener('change', () => { if (id !== 'fProv') provOpciones(); pintar(); }));
    let t; $('fTxt').addEventListener('input', () => { clearTimeout(t); t = setTimeout(pintar, 250); });
    $('fLimpiar').addEventListener('click', () => { $('fEmp').value = ''; $('fEta').value = ''; $('fTxt').value = ''; $('fObs').checked = false; $('fDesde').value = MES_LIST[Math.max(0, MES_LIST.length - 3)] || ''; $('fHasta').value = MES_LIST[MES_LIST.length - 1] || ''; provOpciones(); $('fProv').value = ''; pintar(); });
  }
  function base() { // filtros sin proveedor (para la lista de proveedores)
    const emp = $('fEmp').value, d = $('fDesde').value, h = $('fHasta').value;
    return TODAS.filter((x) => (!emp || x.emp === emp) && (!d || x.mes >= d) && (!h || x.mes <= h));
  }
  function provOpciones() {
    const sel = $('fProv').value, cnt = new Map();
    base().forEach((x) => cnt.set(x.p || '(sin proveedor)', (cnt.get(x.p || '(sin proveedor)') || 0) + 1));
    const L = [...cnt].sort((a, b) => a[0].localeCompare(b[0], 'es'));
    $('fProv').innerHTML = '<option value="">Todos</option>' + L.map(([p, n]) => `<option value="${esc(p)}">${esc(p)} (${n})</option>`).join('');
    if (cnt.has(sel)) $('fProv').value = sel;
  }
  function filtradas() {
    const p = $('fProv').value, e = $('fEta').value, txt = $('fTxt').value.trim().toUpperCase().replace(/\s+/g, ''), ob = $('fObs').checked;
    return base().filter((x) => (!p || (x.p || '(sin proveedor)') === p) && (!e || x.s === e) && (!txt || String(x.d).toUpperCase().includes(txt)) && (!ob || x.o));
  }

  /* ---------- pintar ---------- */
  function stats(L, t) {
    const v = L.map((x) => x['d_' + t.k]).filter((y) => y !== null);
    return { n: v.length, med: mediana(v), prom: promedio(v), ok: v.length ? v.filter((y) => y <= t.lim).length / v.length : null };
  }
  const estadoPlazo = (ok) => (ok === null ? null : ok >= 0.8 ? ['good', '✓', 'Bien'] : ok >= 0.5 ? ['warning', '!', 'Regular'] : ['critical', '✕', 'Lento']);

  function pintarCiclo(L) {
    $('ciclo').innerHTML = TRAMOS.concat(TOTAL).map((t, i) => {
      if (t.pend) return `<div class="tramo pend"><div class="eti">${i + 1}. ${esc(t.eti)}</div><div class="nom">${esc(t.nom)}</div><div class="hero">Pendiente</div><div class="det">Falta conectar el Sistema de Compras.</div></div>`;
      const s = stats(L, t), st = estadoPlazo(s.ok);
      return `<div class="tramo${t === TOTAL ? ' total' : ''}"><div class="eti">${t === TOTAL ? 'Total' : i + 1 + '.'} ${esc(t.eti)}</div><div class="nom">${esc(t.nom)}</div>` +
        `<div class="hero">${num(s.med)} <small>días</small></div>` +
        `<div class="det">Promedio ${num(s.prom)} días · ${num(s.n, 0)} facturas</div>` +
        (st ? `<div class="plazo"><span class="ico ${st[0]}" aria-hidden="true">${st[1]}</span><span><b>${num(s.ok * 100, 0)}%</b> en ${t.lim} días o menos · ${st[2]}</span></div>` : '<div class="plazo">Sin datos en el periodo</div>') +
        '</div>';
    }).join('');
  }

  function pintarMeses(L) {
    const meses = MES_LIST.filter((m) => (!$('fDesde').value || m >= $('fDesde').value) && (!$('fHasta').value || m <= $('fHasta').value));
    $('meses').innerHTML = MEDIBLES.concat(TOTAL).map((t) => {
      const pts = meses.map((m) => { const s = stats(L.filter((x) => x.mes === m), t); return { m, med: s.med, n: s.n, prom: s.prom }; });
      const conDato = pts.filter((p) => p.med !== null);
      if (!conDato.length) return `<div class="mini"><h3>${esc(t.nom)}</h3><div class="vacio">Sin datos en el periodo</div></div>`;
      const W = 300, H = 170, ml = 28, mr = 6, mt = 8, mb = 22, iw = W - ml - mr, ih = H - mt - mb;
      const max = Math.max(t.lim, ...conDato.map((p) => p.med)) * 1.15, paso = max > 20 ? 10 : max > 8 ? 4 : 2;
      const y = (v) => mt + ih - (v / max) * ih, bw = iw / pts.length, w = Math.max(4, Math.min(28, bw - 6));
      let g = '';
      for (let v = 0; v <= max; v += paso) g += `<line class="grid" x1="${ml}" x2="${W - mr}" y1="${y(v)}" y2="${y(v)}"/><text x="${ml - 5}" y="${y(v) + 3.5}" text-anchor="end">${v}</text>`;
      const cada = Math.ceil(pts.length / 6);
      pts.forEach((p, i) => {
        const cx = ml + bw * i + bw / 2;
        if (p.med !== null) { const top = y(p.med), h = Math.max(1, mt + ih - top), r = Math.min(4, w / 2, h); g += `<path class="barra" data-i="${i}" d="M${cx - w / 2},${mt + ih}V${top + r}q0,-${r} ${r},-${r}H${cx + w / 2 - r}q${r},0 ${r},${r}V${mt + ih}Z"/>`; }
        if (i % cada === 0 || i === pts.length - 1) g += `<text x="${cx}" y="${H - 6}" text-anchor="middle">${mesTxt(p.m).replace(' 20', ' ')}</text>`;
        g += `<rect class="hit" x="${ml + bw * i}" y="${mt}" width="${bw}" height="${ih}" data-tip="${esc(`<b>${mesTxt(p.m)}</b><br>${p.med === null ? 'Sin datos' : `Mediana ${num(p.med)} días · promedio ${num(p.prom)}<br>${p.n} facturas`}`)}" data-i="${i}"/>`;
      });
      g += `<line class="limite" x1="${ml}" x2="${W - mr}" y1="${y(t.lim)}" y2="${y(t.lim)}"/><text x="${W - mr}" y="${y(t.lim) - 4}" text-anchor="end">plazo ${t.lim} d</text>`;
      g += `<line class="eje" x1="${ml}" x2="${W - mr}" y1="${mt + ih}" y2="${mt + ih}"/>`;
      return `<div class="mini"><h3>${esc(t.nom)}</h3><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t.nom)}: mediana de días por mes">${g}</svg></div>`;
    }).join('');
  }

  function hbars(filas) {
    const max = Math.max(1, ...filas.map((f) => f[1]));
    return `<div class="hbars">${filas.map(([n, v, tip]) => `<span>${esc(n)}</span><div class="pista" data-tip="${esc(tip || `<b>${n}</b><br>${num(v, 0)}`)}"><div class="relleno" style="width:${(v / max) * 100}%"></div></div><span class="v">${num(v, 0)}</span>`).join('')}</div>`;
  }
  function pintarEtapas(L) {
    const tot = L.length || 1;
    $('etapas').innerHTML = `<div class="kpis"><div><b>${num(L.length, 0)}</b><span>facturas en el periodo</span></div><div><b>${num(L.filter((x) => x.s !== 'L' && x.s !== 'X').length, 0)}</b><span>aún sin cerrar el ciclo</span></div></div>` +
      hbars(ETAPAS.map(([k, n]) => { const v = L.filter((x) => x.s === k).length; return [n, v, `<b>${n}</b><br>${num(v, 0)} facturas (${num((v / tot) * 100, 0)}%)`]; }));
  }
  function pintarObs(L) {
    const con = L.filter((x) => x.o), prods = con.reduce((a, x) => a + x.o, 0), porProv = new Map();
    con.forEach((x) => { const p = x.p || '(sin proveedor)', a = porProv.get(p) || [0, 0]; a[0]++; a[1] += x.o; porProv.set(p, a); });
    const top = [...porProv].sort((a, b) => b[1][0] - a[1][0]).slice(0, 8);
    $('observ').innerHTML = `<div class="kpis"><div><b>${num(con.length, 0)}</b><span>facturas con observados (${num(L.length ? (con.length / L.length) * 100 : 0, 0)}%)</span></div><div><b>${num(prods, 0)}</b><span>productos observados</span></div></div>` +
      (top.length ? '<p class="sub" style="margin-bottom:6px">Proveedores con más facturas observadas</p>' + hbars(top.map(([p, [f, o]]) => [p, f, `<b>${p}</b><br>${f} facturas · ${o} productos observados`])) : '<p class="sub">Sin productos observados en el periodo.</p>');
  }

  function tablaOrdenable(id, cols, filas, est, render) {
    const c = cols.find((x) => x.k === est.col) || cols[0];
    filas.sort((a, b) => { const va = a[c.k], vb = b[c.k]; if (va === vb) return 0; if (va === null || va === undefined || va === '') return 1; if (vb === null || vb === undefined || vb === '') return -1; return (va > vb ? 1 : -1) * est.dir; });
    $(id).innerHTML = `<thead><tr>${cols.map((x) => `<th scope="col" data-k="${x.k}" class="${x.num ? 'num' : ''}"${x.k === c.k ? ` aria-sort="${est.dir > 0 ? 'ascending' : 'descending'}"` : ''} title="Ordenar">${esc(x.n)}</th>`).join('')}</tr></thead><tbody>${render(filas)}</tbody>`;
    $(id).querySelector('thead').onclick = (e) => { const th = e.target.closest('th'); if (!th) return; est.dir = est.col === th.dataset.k ? -est.dir : (cols.find((x) => x.k === th.dataset.k).num ? -1 : 1); est.col = th.dataset.k; pintar(); };
  }
  const celdaDias = (v, lim) => `<td class="num${v !== null && v !== undefined && v > lim ? ' lento' : ''}">${num(v)}</td>`;

  function pintarProv(L) {
    const g = new Map();
    L.forEach((x) => { const p = x.p || '(sin proveedor)'; if (!g.has(p)) g.set(p, []); g.get(p).push(x); });
    const filas = [...g].map(([p, A]) => { const f = { p, n: A.length, o: A.filter((x) => x.o).length, ab: A.filter((x) => x.s !== 'L' && x.s !== 'X').length }; MEDIBLES.concat(TOTAL).forEach((t) => { f[t.k] = stats(A, t).med; }); return f; });
    const cols = [{ k: 'p', n: 'Proveedor' }, { k: 'n', n: 'Facturas', num: 1 }, ...MEDIBLES.concat(TOTAL).map((t) => ({ k: t.k, n: t.nom.replace(' (LolFar)', ''), num: 1, lim: t.lim })), { k: 'ab', n: 'Sin cerrar', num: 1 }, { k: 'o', n: 'Con observados', num: 1 }];
    tablaOrdenable('tablaProv', cols, filas, orden.prov, (F) => F.map((f) => `<tr><td><button type="button" class="link" data-p="${esc(f.p)}">${esc(f.p)}</button></td><td class="num">${f.n}</td>${MEDIBLES.concat(TOTAL).map((t) => celdaDias(f[t.k], t.lim)).join('')}<td class="num">${f.ab}</td><td class="num">${f.o}</td></tr>`).join('') || '<tr><td colspan="9">Sin facturas en el periodo.</td></tr>');
    $('tablaProv').querySelector('tbody').onclick = (e) => { const b = e.target.closest('button[data-p]'); if (!b) return; $('fProv').value = b.dataset.p; pintar(); $('fProv').focus(); };
  }

  const empNom = (k) => (EMPRESAS.find((e) => e.k === k) || {}).nombre || k;
  const DET_MAX = 500;
  function pintarDet(L) {
    const cols = [{ k: 'd', n: 'Factura' }, { k: 'p', n: 'Proveedor' }, { k: 'emp', n: 'Empresa' }, { k: 'e', n: 'Emitida' }, { k: 'r', n: 'Llegó' }, { k: 'v', n: 'Revisada' }, { k: 'c', n: 'Conformidad' }, { k: 'l', n: 'En LolFar' },
      ...MEDIBLES.map((t) => ({ k: 'd_' + t.k, n: 'Días ' + ['llegada', 'revisión', 'conformidad', 'ingreso'][MEDIBLES.indexOf(t)], num: 1, lim: t.lim })), { k: 's', n: 'Etapa' }, { k: 'o', n: 'Observados', num: 1 }];
    const F = L.slice();
    tablaOrdenable('tablaDet', cols, F, orden.det, (A) => A.slice(0, DET_MAX).map((x) => `<tr><td>${esc(x.d)}</td><td>${esc(x.p)}</td><td>${esc(empNom(x.emp))}</td><td>${dia(x.e)}</td><td>${dia(x.r)}</td><td>${dia(x.v)}</td><td>${dia(x.c)}</td><td>${dia(x.l)}</td>${MEDIBLES.map((t) => celdaDias(x['d_' + t.k], t.lim)).join('')}<td><span class="eta">${esc(ETA[x.s] || x.s)}</span></td><td class="num">${x.o || ''}</td></tr>`).join('') || '<tr><td colspan="14">Sin facturas con estos filtros.</td></tr>');
    $('detSub').textContent = L.length > DET_MAX ? `Se muestran ${DET_MAX} de ${L.length} facturas; el CSV trae todas. Las cifras en rojo pasan el plazo del tramo.` : `${L.length} facturas. Las cifras en rojo pasan el plazo del tramo.`;
    $('bCsv').onclick = () => {
      const cab = ['Factura', 'Proveedor', 'Empresa', 'Emitida', 'Llegó', 'Revisada', 'Conformidad', 'En LolFar', ...MEDIBLES.map((t) => 'Días ' + t.nom), 'Etapa', 'Productos observados'];
      const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const txt = [cab, ...F.map((x) => [x.d, x.p, empNom(x.emp), x.e, x.r, x.v, x.c, x.l, ...MEDIBLES.map((t) => x['d_' + t.k] ?? ''), ETA[x.s] || x.s, x.o || 0])].map((r) => r.map(q).join(';')).join('\r\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + txt], { type: 'text/csv;charset=utf-8' })); a.download = `indicadores-facturas-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
  }

  function pintar() {
    const L = filtradas();
    pintarCiclo(L); pintarMeses(L); pintarEtapas(L); pintarObs(L); pintarProv(L); pintarDet(L);
  }

  /* ---------- tooltip ---------- */
  const tip = $('tip');
  document.addEventListener('mousemove', (e) => {
    const el = e.target.closest && e.target.closest('[data-tip]');
    document.querySelectorAll('.barra.on').forEach((b) => b.classList.remove('on'));
    if (!el) { tip.hidden = true; return; }
    if (el.dataset.i !== undefined) { const b = el.parentNode.querySelector(`.barra[data-i="${el.dataset.i}"]`); if (b) b.classList.add('on'); }
    tip.innerHTML = el.dataset.tip; tip.hidden = false;
    const r = tip.getBoundingClientRect(); let x = e.clientX + 14, y = e.clientY + 14;
    if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14; if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  });

  cargar().then(({ ultima, n }) => {
    if (!n) { $('estado').textContent = 'Aún no hay datos publicados. En Observados → Seguimiento de compras, pulsa «Publicar indicadores».'; $('estado').classList.add('err'); }
    else $('estado').textContent = `${num(n, 0)} facturas · datos al ${ultima ? new Date(ultima).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}`;
    armarFiltros(); pintar();
  }).catch((e) => { $('estado').textContent = 'No se pudieron leer los datos: ' + e.message; $('estado').classList.add('err'); armarFiltros(); pintar(); });
})();
