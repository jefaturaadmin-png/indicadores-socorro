/* Flujo completo: de la cotización a la factura ingresada en LolFar, en una sola línea.
   Junta compras.json (Sistema de Compras) y datos.json (Observados).
   La unión orden → factura es ESTIMADA: el Sistema de Compras no guarda el número de factura,
   así que a cada orden con conformidad se le asigna la primera factura del mismo distribuidor
   emitida desde ese día y hasta VENTANA días después (una factura por orden). */
(() => {
  'use strict';
  const VENTANA = 10; // días para buscar la factura después de la conformidad de la OC
  const QUIEN = {
    prov: { n: 'Proveedor', c: 'var(--q-prov)' },
    comp: { n: 'Compras', c: 'var(--q-comp)' },
    rec: { n: 'Recepción', c: 'var(--q-rec)' },
    alm: { n: 'Ingreso LolFar', c: 'var(--q-alm)' },
  };
  // Hitos (estaciones) y tramos entre ellos, en orden
  const HITOS = ['Cotización enviada', '1.ª respuesta', 'OC con conformidad', 'Factura emitida', 'Llegó a almacén', 'Revisada', 'Conformidad de Compras', 'Ingresada en LolFar'];
  const TR = [
    { k: 's1', q: 'prov', n: 'Responde la cotización', u: 'órdenes' },
    { k: 's2', q: 'comp', n: 'Revisión y rondas de observación', u: 'órdenes' },
    { k: 's3', q: 'prov', n: 'Emite la factura', u: 'órdenes con factura (estimada)', est: 1 },
    { k: 's4', dia: 1, q: 'prov', n: 'Despacho hasta la llegada', u: 'facturas' },
    { k: 's5', dia: 1, q: 'rec', n: 'Revisión en recepción', u: 'facturas' },
    { k: 's6', dia: 1, q: 'comp', n: 'Conformidad de Compras', u: 'facturas' },
    { k: 's7', dia: 1, q: 'alm', n: 'Ingreso a LolFar', u: 'facturas' },
  ];
  const TRK = Object.fromEntries(TR.map((t) => [t.k, t]));
  const ETA = { T: 'En tránsito', R: 'Por revisar', V: 'Por dar conformidad', C: 'Por ingresar a LolFar', L: 'Ingresada en LolFar', X: 'Cerrada (devuelta/anulada)' };
  const ABIERTO_F = { T: ['s4', 'e'], R: ['s5', 'r'], V: ['s6', 'v'], C: ['s7', 'c'] };

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
  const mesTxt = (m) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
  const num = (v, d = 1) => (v === null || v === undefined || Number.isNaN(v) ? '—' : Number(v).toLocaleString('es-PE', { maximumFractionDigits: d }));
  // dia = el dato solo tiene fecha (facturas): no se muestran horas
  const dur = (v, dia) => (v === null || v === undefined ? '—' : dia ? (v < 0.05 ? 'mismo día' : `${num(v, 1)} d`) : v < 1 / 24 ? `${num(Math.max(1, v * 1440), 0)} min` : v < 1 ? `${num(v * 24, 0)} h` : `${num(v, 1)} d`);
  const durLargo = (v, dia) => (v === null || v === undefined ? '—' : dia ? (v < 0.05 ? 'mismo día' : `${num(v, 1)} ${v === 1 ? 'día' : 'días'}`) : v < 1 / 24 ? `${num(Math.max(1, v * 1440), 0)} min` : v < 1 ? `${num(v * 24, 0)} horas` : `${num(v, 1)} días`);
  // Fechas: las de facturas son días (AAAA-MM-DD, hora de Lima); las de órdenes, ISO con hora
  const t = (f) => { if (!f) return null; const x = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(f) ? f + 'T00:00:00-05:00' : f); return Number.isNaN(x) ? null : x; };
  const dd = (a, b) => (a === null || b === null ? null : Math.max(0, (b - a) / 86400000));
  const diaLima = (ms) => new Date(ms - 5 * 3600000).toISOString().slice(0, 10);
  const fTxt = (ms) => (ms === null ? '' : new Date(ms).toLocaleString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', year: '2-digit' }));
  const fhTxt = (ms) => (ms === null ? '' : new Date(ms).toLocaleString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }));
  const mediana = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const AHORA = Date.now();

  // Mismo distribuidor en los dos sistemas: «DIMEXA» = «DIMEXA S.A.», «DISTRIBUIDORA DROGUERIA ALFARO S.A.C.» = «ALFARO»
  const RUIDO = new Set(['S', 'A', 'SA', 'SAC', 'SRL', 'EIRL', 'SAA', 'DE', 'DEL', 'LA', 'LOS', 'Y', 'E', 'DISTRIBUIDORA', 'DISTRIBUIDOR', 'DISTRIBUCIONES', 'DROGUERIA', 'REPRESENTACIONES', 'CORPORACION', 'GRUPO', 'LABORATORIO', 'LABORATORIOS', 'PERU', 'PERÚ', 'MEDIC', 'COMERCIAL', 'INVERSIONES', 'IMPORTACIONES', 'NEGOCIACIONES', 'EMPRESA']);
  const clave = (n) => {
    const w = String(n || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\./g, '').replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter((x) => x && !RUIDO.has(x));
    return w[0] || String(n || '').toUpperCase().trim() || '(sin distribuidor)';
  };

  let ORD = [], FAC = [], NOMBRE = new Map(), MES = [], vista = 'fac', mostrar = 40;

  /* ---------- armar ---------- */
  function deFactura(x) {
    const p = { e: t(x.e), r: t(x.r), v: t(x.v), c: t(x.c), l: t(x.l) };
    const segs = [];
    let prev = p.e, prevK = 'e';
    [['r', 's4'], ['v', 's5'], ['c', 's6'], ['l', 's7']].forEach(([k, s]) => {
      if (p[k] === null) return;
      if (prev !== null) segs.push({ k: s, a: prev, b: p[k], de: prevK, d: dd(prev, p[k]) });
      prev = p[k]; prevK = k;
    });
    const ab = ABIERTO_F[x.s];
    if (ab && prev !== null) segs.push({ k: ab[0], a: prev, b: AHORA, d: dd(prev, AHORA), abierto: 1, txt: ETA[x.s] });
    // Medianas con la misma regla que la sección de facturas
    const st = {
      s4: p.e !== null && p.r !== null ? dd(p.e, p.r) : null,
      s5: p.r !== null && p.v !== null ? dd(p.r, p.v) : null,
      s6: (p.v ?? p.r) !== null && p.c !== null ? dd(p.v ?? p.r, p.c) : null,
      s7: (p.c ?? p.r) !== null && p.l !== null ? dd(p.c ?? p.r, p.l) : null,
    };
    return { tipo: 'fac', id: x.d, prov: x.p || '(sin proveedor)', key: clave(x.p), emp: x.emp, s: x.s, p, segs, st, o: x.o || 0,
      mes: String(x.e || x.r || '').slice(0, 7), ini: p.e ?? p.r, fin: p.l, cerrada: x.s === 'L' || x.s === 'X' };
  }

  function deOrden(o) {
    const r = window.ComprasRecorrido(o);
    if (!r.ini) return null;
    const segs = [];
    let resp1 = null, apr = null;
    r.hitos.forEach((h, i) => {
      if (h.t === 'respuesta' && resp1 === null) resp1 = t(h.f);
      if (h.t === 'conformidad') apr = t(h.f);
      if (!i) return;
      const pa = r.pasos[i - 1], a = t(r.hitos[i - 1].f), b = t(h.f);
      const k = pa.k === 'r1' ? 's1' : 's2';
      const q = pa.k === 'r1' || pa.k === 'rN' ? 'prov' : 'comp';
      segs.push({ k, q, a, b, d: dd(a, b), txt: `${r.hitos[i - 1].eti} → ${h.eti}` });
    });
    if (!r.fin && (r.sit === 'prov' || r.sit === 'comp')) {
      const a = t(r.hitos[r.hitos.length - 1].f);
      segs.push({ k: r.sit === 'prov' ? (resp1 === null ? 's1' : 's2') : 's2', q: r.sit, a, b: AHORA, d: dd(a, AHORA), abierto: 1, txt: r.sit === 'prov' ? 'Esperando al proveedor' : 'Respuesta por revisar' });
    }
    const ini = t(r.ini);
    return { tipo: 'ord', id: r.n, prov: r.dist, lab: r.lab, key: clave(r.dist), mes: r.mes, segs, ini, apr, rondas: r.rondas, sit: r.sit, aprox: r.aprox,
      st: { s1: resp1 !== null ? dd(ini, resp1) : null, s2: resp1 !== null && apr !== null ? dd(resp1, apr) : null }, fac: null };
  }

  function unir() {
    const porKey = new Map();
    FAC.forEach((f) => { if (f.p.e === null) return; if (!porKey.has(f.key)) porKey.set(f.key, []); porKey.get(f.key).push(f); });
    porKey.forEach((L) => L.sort((a, b) => a.p.e - b.p.e || String(a.id).localeCompare(String(b.id))));
    const usadas = new Set();
    ORD.filter((o) => o.apr !== null).sort((a, b) => a.apr - b.apr).forEach((o) => {
      const desde = diaLima(o.apr), hasta = diaLima(o.apr + VENTANA * 86400000);
      const f = (porKey.get(o.key) || []).find((x) => !usadas.has(x.id) && diaLima(x.p.e) >= desde && diaLima(x.p.e) <= hasta);
      if (!f) return;
      usadas.add(f.id); o.fac = f; f.ord = o;
      o.st.s3 = dd(o.apr, f.p.e);
    });
  }

  // Recorrido completo de una fila: orden (+ factura) o (orden +) factura
  function cadena(x) {
    const o = x.tipo === 'ord' ? x : x.ord, f = x.tipo === 'fac' ? x : x.fac;
    let segs = [];
    if (o) segs = segs.concat(o.segs.map((s) => ({ ...s, q: s.q || TRK[s.k].q })));
    if (o && f && o.apr !== null && f.p.e !== null) segs.push({ k: 's3', q: 'prov', a: o.apr, b: f.p.e, d: o.st.s3, est: 1 });
    if (f) segs = segs.concat(f.segs.map((s) => ({ ...s, q: TRK[s.k].q })));
    const ini = o ? o.ini : f.ini;
    const ult = segs.length ? segs[segs.length - 1] : null;
    const total = ult ? dd(ini, ult.b) : 0;
    const completa = !!(o && f && f.p.l !== null);
    const enCurso = ult ? !!ult.abierto : false;
    let estado;
    if (f) estado = ETA[f.s] || f.s; else estado = o.sit === 'ok' ? 'OC con conformidad · factura no ubicada' : o.sit === 'rech' ? 'Cerrada sin compra' : o.sit === 'comp' ? 'Respuesta por revisar' : o.sit === 'prov' ? 'Esperando al proveedor' : 'Sin enviar';
    return { segs, ini, total, completa, enCurso, estado, o, f };
  }

  /* ---------- cargar ---------- */
  async function json(u) { const r = await fetch(u + '?v=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return null; return r.json(); }
  async function cargar() {
    const [c, d] = await Promise.all([json('compras.json').catch(() => null), json('datos.json').catch(() => null)]);
    FAC = ((d && d.filas) || []).map(deFactura).filter((x) => x.mes);
    ORD = ((c && c.ordenes) || []).map((o) => { try { return deOrden(o); } catch (e) { return null; } }).filter(Boolean);
    FAC.concat(ORD).forEach((x) => { if (!NOMBRE.has(x.key) || x.tipo === 'fac') NOMBRE.set(x.key, x.prov); });
    unir();
    MES = [...new Set(FAC.map((x) => x.mes).concat(ORD.map((x) => x.mes)))].filter(Boolean).sort();
  }

  /* ---------- filtros ---------- */
  function armarFiltros() {
    const opc = MES.map((m) => `<option value="${m}">${mesTxt(m)}</option>`).join('');
    $('gDesde').innerHTML = opc; $('gHasta').innerHTML = opc;
    const def = () => { $('gDesde').value = MES[Math.max(0, MES.length - 3)] || ''; $('gHasta').value = MES[MES.length - 1] || ''; };
    def(); listaDist();
    ['gDesde', 'gHasta'].forEach((id) => $(id).addEventListener('change', () => { listaDist(); mostrar = 40; pintar(); }));
    ['gDist', 'gEst', 'gOrd'].forEach((id) => $(id).addEventListener('change', () => { mostrar = 40; pintar(); }));
    let tm; $('gTxt').addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { mostrar = 40; pintar(); }, 250); });
    $('gLimpiar').addEventListener('click', () => { def(); $('gDist').value = ''; $('gEst').value = ''; $('gTxt').value = ''; $('gOrd').value = 'rec'; listaDist(); mostrar = 40; pintar(); });
    document.querySelectorAll('#gVista button').forEach((b) => b.addEventListener('click', () => {
      vista = b.dataset.v; mostrar = 40;
      document.querySelectorAll('#gVista button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      pintarLista();
    }));
    $('gMas').addEventListener('click', () => { mostrar += 40; pintarLista(); });
  }
  const enPeriodo = (x) => { const d = $('gDesde').value, h = $('gHasta').value; return (!d || x.mes >= d) && (!h || x.mes <= h); };
  function listaDist() {
    const sel = $('gDist').value, cnt = new Map();
    FAC.concat(ORD).filter(enPeriodo).forEach((x) => cnt.set(x.key, (cnt.get(x.key) || 0) + 1));
    $('gDist').innerHTML = '<option value="">Todos</option>' + [...cnt].sort((a, b) => (NOMBRE.get(a[0]) || a[0]).localeCompare(NOMBRE.get(b[0]) || b[0], 'es')).map(([k]) => `<option value="${esc(k)}">${esc(NOMBRE.get(k) || k)}</option>`).join('');
    if (cnt.has(sel)) $('gDist').value = sel;
  }
  const filtro = (L) => { const di = $('gDist').value; return L.filter((x) => enPeriodo(x) && (!di || x.key === di)); };

  /* ---------- 1. la línea general ---------- */
  function pintarLinea() {
    const O = filtro(ORD), F = filtro(FAC);
    const S = TR.map((tr) => {
      const L = tr.k <= 's3' ? O : F;
      const v = L.map((x) => x.st[tr.k]).filter((y) => y !== null && y !== undefined);
      return { ...tr, med: mediana(v), n: v.length };
    });
    const suma = S.reduce((a, s) => a + (s.med || 0), 0);
    const cot = mediana(O.filter((x) => x.st.s1 !== null && x.st.s2 !== null).map((x) => x.st.s1 + x.st.s2));
    const facTot = mediana(F.filter((x) => x.p.e !== null && x.p.l !== null).map((x) => dd(x.p.e, x.p.l)));
    const compl = O.filter((x) => x.fac && x.fac.p.l !== null).map((x) => dd(x.ini, x.fac.p.l));
    const real = mediana(compl);

    $('gKpis').innerHTML =
      `<div class="kpi grande"><span>Ciclo completo</span><b>${durLargo(suma || null)}</b><small>Suma de las medianas de los 7 tramos${real !== null ? ` · medido de punta a punta: <b>${durLargo(real)}</b> (${compl.length} órdenes)` : ''}</small></div>` +
      `<div class="kpi"><span>Cotización → OC</span><b>${durLargo(cot)}</b><small>Sistema de Compras · ${O.filter((x) => x.st.s2 !== null).length} órdenes</small></div>` +
      `<div class="kpi"><span>OC → factura emitida</span><b>${durLargo(S[2].med)}</b><small>Estimado · ${S[2].n} órdenes ubicadas</small></div>` +
      `<div class="kpi"><span>Factura → LolFar</span><b>${durLargo(facTot, 1)}</b><small>Observados · ${F.filter((x) => x.p.l !== null).length} facturas</small></div>`;

    // Estaciones a igual distancia
    $('gLinea').innerHTML = `<ol class="metro">${HITOS.map((h, i) => {
      const s = S[i];
      const tramo = s ? `<div class="tramoM${s.est ? ' est' : ''}" style="--c:${QUIEN[s.q].c}" data-tip="${esc(`<b>${s.n}</b><br>${HITOS[i]} → ${HITOS[i + 1]}<br>Mediana ${durLargo(s.med, s.dia)} · ${num(s.n, 0)} ${s.u}<br>Lo tiene: ${QUIEN[s.q].n}${s.est ? '<br><i>Unión orden–factura estimada</i>' : ''}`)}">` +
        `<span class="dur">${dur(s.med, s.dia)}</span><span class="quien">${QUIEN[s.q].n}</span><span class="raya"></span></div>` : '';
      return `<li><div class="est"><span class="pto">${i + 1}</span><span class="nomH">${esc(h)}</span></div>${tramo}</li>`;
    }).join('')}</ol>`;

    // ¿Dónde se va el tiempo? barra proporcional
    const tot = suma || 1;
    $('gProp').innerHTML = `<div class="prop">${S.map((s) => `<div class="pseg${s.est ? ' est' : ''}" style="flex-grow:${Math.max(s.med || 0, tot * 0.012)};--c:${QUIEN[s.q].c}" data-tip="${esc(`<b>${s.n}</b><br>${durLargo(s.med, s.dia)} · ${num(((s.med || 0) / tot) * 100, 0)}% del ciclo`)}"><span>${(s.med || 0) / tot >= 0.07 ? `${num(((s.med || 0) / tot) * 100, 0)}%` : ''}</span></div>`).join('')}</div>` +
      `<div class="leyenda">${Object.entries(QUIEN).map(([k, q]) => { const d = S.filter((s) => s.q === k).reduce((a, s) => a + (s.med || 0), 0); return `<span><i style="background:${q.c}"></i>${q.n} <b>${dur(d)}</b> · ${num((d / tot) * 100, 0)}%</span>`; }).join('')}</div>`;
  }

  /* ---------- 2. recorrido de cada orden o factura ---------- */
  function pintarLista() {
    const base = vista === 'ord' ? filtro(ORD) : filtro(FAC);
    const est = $('gEst').value, txt = $('gTxt').value.trim().toUpperCase().replace(/\s+/g, '');
    let L = base.map((x) => ({ x, c: cadena(x) })).filter(({ x, c }) =>
      (!est || (est === 'comp' && c.completa) || (est === 'curso' && c.enCurso) || (est === 'cerr' && !c.enCurso) || (est === 'vinc' && (x.tipo === 'ord' ? x.fac : x.ord))) &&
      (!txt || [x.id, x.fac && x.fac.id, x.ord && x.ord.id].some((v) => v && String(v).toUpperCase().replace(/\s+/g, '').includes(txt))));
    const ord = $('gOrd').value;
    L.sort((a, b) => (ord === 'lento' ? b.c.total - a.c.total : (b.c.ini || 0) - (a.c.ini || 0)));
    const vis = L.slice(0, mostrar);
    const escala = Math.max(1, ...vis.map((r) => r.c.total));
    $('gCuenta').textContent = `${num(L.length, 0)} ${vista === 'ord' ? 'órdenes' : 'facturas'}${L.length > vis.length ? ` · se muestran ${vis.length}` : ''}`;
    $('gMas').hidden = L.length <= vis.length;
    $('gFilas').innerHTML = vis.map(({ x, c }) => {
      const otro = x.tipo === 'ord' ? (x.fac ? `→ ${esc(x.fac.id)} <em>estimada</em>` : '') : (x.ord ? `← ${esc(x.ord.id)} <em>estimada</em>` : '');
      const barras = c.segs.map((s) => {
        const w = (s.d / escala) * 100;
        const tip = `<b>${esc(s.txt || TRK[s.k].n)}</b><br>${QUIEN[s.q].n} · ${durLargo(s.d, TRK[s.k].dia && !s.abierto)}<br>${s.b - s.a < 86400000 && s.k <= 's3' ? fhTxt(s.a) + ' → ' + fhTxt(s.b) : fTxt(s.a) + ' → ' + (s.abierto ? 'hoy' : fTxt(s.b))}${s.est ? '<br><i>Unión estimada</i>' : ''}${s.abierto ? '<br><i>En curso</i>' : ''}`;
        return `<span class="seg${s.abierto ? ' abierto' : ''}${s.est ? ' est' : ''}" style="width:${w}%;--c:${QUIEN[s.q].c}" data-tip="${esc(tip)}"></span>`;
      }).join('');
      const cls = c.enCurso ? 'curso' : x.tipo === 'fac' && x.s === 'X' ? 'cerr' : c.segs.length ? 'ok' : '';
      return `<li><div class="qui"><b>${esc(x.id)}</b><span>${esc(NOMBRE.get(x.key) || x.prov)}${x.lab ? ' · ' + esc(x.lab) : ''}</span>${otro ? `<span class="otro">${otro}</span>` : ''}</div>` +
        `<div class="pista2"><div class="barra2">${barras || '<span class="vac">Sin fechas</span>'}</div><span class="desde">${fTxt(c.ini)}</span></div>` +
        `<div class="tot"><b>${dur(c.total, !c.o && !c.enCurso)}</b><span class="eta2 ${cls}">${esc(c.estado)}</span></div></li>`;
    }).join('') || '<li class="nada">Nada con estos filtros.</li>';
  }

  function pintar() { pintarLinea(); pintarLista(); }

  cargar().then(() => {
    if (!FAC.length && !ORD.length) { $('gKpis').innerHTML = '<p class="sub">Aún no hay datos.</p>'; return; }
    armarFiltros(); pintar();
  }).catch((e) => { $('gKpis').innerHTML = `<p class="sub err">No se pudo armar el flujo: ${esc(e.message)}</p>`; });
})();
