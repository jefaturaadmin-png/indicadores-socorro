/* Flujo completo: de la cotización a la factura ingresada en LolFar, en una sola línea.
   Tramo principal del medio: OC con conformidad → recepción (siempre, haya o no XML). La emisión de la factura
   solo se usa como detalle dentro de ese tramo cuando hay XML.
   Junta compras.json (Sistema de Compras) y datos.json (Observados).
   Unión orden → factura:
   - EXACTA cuando Recepción puso en Observados la orden de compra de la factura (campo «oc»: «686», «686, 690» o «S/OC»).
   - ESTIMADA para lo anterior a ese campo: a cada orden con conformidad se le asigna la primera factura sin OC del
     mismo distribuidor emitida desde ese día y hasta VENTANA días después (una factura por orden). */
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
  // La emisión de la factura (XML) no siempre existe: el tramo principal es OC → recepción;
  // la emisión queda como detalle dentro de ese tramo cuando hay XML.
  const HITOS = ['Cotización enviada', '1.ª respuesta', 'OC con conformidad', 'Llegó a almacén', 'Revisada', 'Conformidad de Compras', 'Ingresada en LolFar'];
  const TR = [
    { k: 's1', q: 'prov', n: 'Responde la cotización', u: 'órdenes' },
    { k: 's2', q: 'comp', n: 'Revisión y rondas de observación', u: 'órdenes' },
    { k: 's34', dia: 1, q: 'prov', n: 'De la OC a la recepción', u: 'facturas con OC', est: 1 },
    { k: 's5', dia: 1, q: 'rec', n: 'Revisión en recepción', u: 'facturas' },
    { k: 's6', dia: 1, q: 'comp', n: 'Conformidad de Compras', u: 'facturas' },
    { k: 's7', dia: 1, q: 'alm', n: 'Ingreso a LolFar', u: 'facturas' },
  ];
  const TRK = Object.fromEntries(TR.map((t) => [t.k, t]));
  const ETA = { T: 'En tránsito', R: 'Por revisar', V: 'Por dar conformidad', C: 'Por ingresar a LolFar', L: 'Ingresada en LolFar', X: 'Cerrada (devuelta/anulada)' };
  const ABIERTO_F = { R: ['s5', 'r'], V: ['s6', 'v'], C: ['s7', 'c'] }; // «En tránsito» (T) se arma en cadena(), desde la OC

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
  // OC → recepción: la OC tiene hora; la recepción hoy es solo día. Si la recepción no trae hora se cuentan
  // días calendario de Lima (mismo día = 0); si algún día trae hora (ISO), se usa el tiempo real.
  const soloDia = (f) => /^\d{4}-\d{2}-\d{2}$/.test(String(f || ''));
  // Tramo entre dos fechas: si las dos tienen hora, tiempo real (min/h/d); si alguna es solo día, días calendario.
  const span = (a, ha, b, hb) => (a === null || b === null ? null : ha && hb ? { d: dd(a, b), dia: 0 } : { d: Math.max(0, Math.round((t(diaLima(b)) - t(diaLima(a))) / 86400000)), dia: 1 });
  const ocRec = (apr, rTxt) => {
    const r = t(rTxt);
    if (apr === null || r === null) return null;
    return soloDia(rTxt) ? { d: Math.max(0, Math.round((r - t(diaLima(apr))) / 86400000)), dia: 1 } : { d: dd(apr, r), dia: 0 };
  };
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

  let ORD = [], FAC = [], NOMBRE = new Map(), MES = [], vista = 'fac', mostrar = 40, VIS = [], POR_NUM = new Map();

  /* ---------- armar ---------- */
  function deFactura(x) {
    // rh / ch: hora real de recepción y de conformidad (si el robot la encontró); si no, solo el día
    const p = { e: t(x.e), r: t(x.rh || x.r), v: t(x.v), c: t(x.ch || x.c), l: t(x.l) };
    const H = { e: 0, r: !!x.rh, v: 0, c: !!x.ch, l: 0 };
    const segs = [];
    let prev = p.r, prevK = 'r';
    [['v', 's5'], ['c', 's6'], ['l', 's7']].forEach(([k, s]) => {
      if (p[k] === null) return;
      if (prev !== null) { const z = span(prev, H[prevK], p[k], H[k]); segs.push({ k: s, a: prev, b: p[k], de: prevK, d: z.d, dia: z.dia, ha: H[prevK], hb: H[k] }); }
      prev = p[k]; prevK = k;
    });
    const ab = ABIERTO_F[x.s];
    if (ab && prev !== null) segs.push({ k: ab[0], a: prev, b: AHORA, d: dd(prev, AHORA), abierto: 1, txt: ETA[x.s], ha: H[prevK] });
    // Medianas con la misma regla que la sección de facturas
    const st = {
      s4: (span(p.e, 0, p.r, H.r) || {}).d ?? null, // detalle: emisión → recepción (solo con XML)
      s5: (span(p.r, H.r, p.v, H.v) || {}).d ?? null,
      s6: (span(p.v ?? p.r, p.v !== null ? H.v : H.r, p.c, H.c) || {}).d ?? null,
      s7: (span(p.c ?? p.r, p.c !== null ? H.c : H.r, p.l, H.l) || {}).d ?? null,
    };
    const oc = String(x.oc || '').trim(), sinOc = /^S\/?OC$/i.test(oc);
    const ocs = sinOc ? [] : (oc.match(/\d+/g) || []).map((n) => String(Number(n)));
    return { tipo: 'fac', id: x.d, prov: x.p || '(sin proveedor)', key: clave(x.p), emp: x.emp, s: x.s, p, H, rTxt: x.rh || x.r, segs, st, o: x.o || 0, oc, ocs, sinOc,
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
    const mNum = String(o.n || o.id || '').match(/^\s*OC[-\s]*0*(\d+)/i);
    return { tipo: 'ord', num: mNum ? String(Number(mNum[1])) : null, id: r.n, prov: r.dist, lab: r.lab, key: clave(r.dist), mes: r.mes, segs, ini, apr, rondas: r.rondas, sit: r.sit, aprox: r.aprox,
      st: { s1: resp1 !== null ? dd(ini, resp1) : null, s2: resp1 !== null && apr !== null ? dd(resp1, apr) : null }, fac: null };
  }

  function unir() {
    const usadas = new Set(), porNum = POR_NUM;
    ORD.forEach((o) => { if (o.num) porNum.set(o.num, o); });
    const atar = (o, f, exacta) => {
      if (!f.ord) {
        f.ord = o; f.exacta = exacta;
        const z = ocRec(o.apr, f.rTxt);
        if (z) f.st.s34 = z.d;
        if (o.apr !== null && f.p.e !== null) f.st.s3 = dd(o.apr, f.p.e); // detalle: OC → emisión (solo con XML)
      }
      if (!o.fac) { o.fac = f; o.exacta = exacta; }
      usadas.add(f.id);
    };
    // 1. Exacta: la orden que puso Recepción en Observados
    FAC.forEach((f) => f.ocs.forEach((n) => { const o = porNum.get(n); if (o) atar(o, f, true); }));
    // 2. Estimada: solo facturas sin OC registrada y órdenes que siguen sin factura
    const porKey = new Map();
    FAC.forEach((f) => { if (f.p.e === null || f.oc || usadas.has(f.id)) return; if (!porKey.has(f.key)) porKey.set(f.key, []); porKey.get(f.key).push(f); });
    porKey.forEach((L) => L.sort((a, b) => a.p.e - b.p.e || String(a.id).localeCompare(String(b.id))));
    ORD.filter((o) => o.apr !== null && !o.fac).sort((a, b) => a.apr - b.apr).forEach((o) => {
      const desde = diaLima(o.apr), hasta = diaLima(o.apr + VENTANA * 86400000);
      const f = (porKey.get(o.key) || []).find((x) => !usadas.has(x.id) && diaLima(x.p.e) >= desde && diaLima(x.p.e) <= hasta);
      if (f) atar(o, f, false);
    });
  }

  // Recorrido completo de una fila: orden (+ factura) o (orden +) factura
  function cadena(x) {
    const o = x.tipo === 'ord' ? x : x.ord, f = x.tipo === 'fac' ? x : x.fac;
    let segs = [];
    if (o) segs = segs.concat(o.segs.map((s) => ({ ...s, q: s.q || TRK[s.k].q })));
    const exacta = !!(o && f && f.ocs && f.ocs.includes(o.num));
    if (o && f && o.apr !== null) {
      const z = ocRec(o.apr, f.rTxt);
      if (z) segs.push({ k: 's34', q: 'prov', a: o.apr, b: f.p.r, d: z.d, dia: z.dia, est: !exacta, emi: f.p.e, ha: 1, hb: f.H.r });
      else if (f.s === 'T') segs.push({ k: 's34', q: 'prov', a: o.apr, b: AHORA, d: dd(o.apr, AHORA), abierto: 1, txt: ETA.T, emi: f.p.e, ha: 1 });
    } else if (f && !o && f.s === 'T' && f.p.e !== null) {
      segs.push({ k: 's34', q: 'prov', a: f.p.e, b: AHORA, d: dd(f.p.e, AHORA), abierto: 1, txt: 'En tránsito desde la emisión', emi: f.p.e, desdeEmi: 1 });
    }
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
    // Clic en una fila: factura (XML) y su(s) orden(es) de compra, lado a lado (detalle.js)
    $('gFilas').addEventListener('click', (ev) => {
      const li = ev.target.closest('li.clic'); if (!li || !window.DetalleAbrir) return;
      const it = VIS[Number(li.dataset.i)]; if (!it) return;
      const x = it.x, f = x.tipo === 'fac' ? x : x.fac;
      let ords = x.tipo === 'ord' ? [x] : (x.ocs || []).map((n) => POR_NUM.get(n)).filter(Boolean);
      if (!ords.length && x.ord) ords = [x.ord];
      window.DetalleAbrir({
        fac: f ? { id: f.id, prov: f.prov, oc: f.oc, sinOc: f.sinOc } : null,
        ords: ords.map((o) => ({ id: o.id, prov: o.prov, lab: o.lab, apr: o.apr, exacta: !!(f && f.ocs && f.ocs.includes(o.num)) })),
      });
    });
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
      const L = tr.k === 's1' || tr.k === 's2' ? O : F;
      const v = L.map((x) => x.st[tr.k]).filter((y) => y !== null && y !== undefined);
      return { ...tr, med: mediana(v), n: v.length, est: tr.est ? L.some((x) => x.ord && !x.exacta && x.st.s34 != null) : 0 };
    });
    // Detalle del tramo OC → recepción, solo con las facturas que tienen XML (fecha de emisión)
    const conXml = F.filter((x) => x.st.s34 != null && x.st.s3 != null && x.st.s4 != null);
    const det = conXml.length ? { a: mediana(conXml.map((x) => x.st.s3)), b: mediana(conXml.map((x) => x.st.s4)), n: conXml.length } : null;
    const suma = S.reduce((a, s) => a + (s.med || 0), 0);
    const cot = mediana(O.filter((x) => x.st.s1 !== null && x.st.s2 !== null).map((x) => x.st.s1 + x.st.s2));
    const facTot = mediana(F.filter((x) => x.p.e !== null && x.p.l !== null).map((x) => dd(x.p.e, x.p.l)));
    const compl = O.filter((x) => x.fac && x.fac.p.l !== null).map((x) => dd(x.ini, x.fac.p.l));
    const real = mediana(compl);

    $('gKpis').innerHTML =
      `<div class="kpi grande"><span>Ciclo completo</span><b>${durLargo(suma || null)}</b><small>Tiempo típico desde que se envía la cotización hasta que la factura entra a LolFar</small></div>`;

    // Estaciones a igual distancia
    $('gLinea').innerHTML = `<ol class="metro">${HITOS.map((h, i) => {
      const s = S[i];
      const extra = s && s.k === 's34' ? `<br>Con o sin XML: cuenta desde la OC hasta la recepción.${det ? `<br>Detalle con XML (${num(det.n, 0)} facturas): OC → emisión ${durLargo(det.a, 1)} · emisión → recepción ${durLargo(det.b, 1)}` : '<br>Aún no hay facturas con XML para el detalle.'}` : '';
      const tramo = s ? `<div class="tramoM${s.est ? ' est' : ''}" style="--c:${QUIEN[s.q].c}" data-tip="${esc(`<b>${s.n}</b><br>${HITOS[i]} → ${HITOS[i + 1]}<br>Mediana ${durLargo(s.med, s.dia)} · ${num(s.n, 0)} ${s.u}<br>Lo tiene: ${QUIEN[s.q].n}${extra}${s.est ? '<br><i>Incluye uniones orden–factura estimadas</i>' : ''}`)}">` +
        `<span class="dur">${dur(s.med, s.dia)}<em class="pct">${num(((s.med || 0) / (suma || 1)) * 100, 0)}%</em></span><span class="quien">${QUIEN[s.q].n}</span><span class="raya"></span></div>` : '';
      return `<li><div class="est"><span class="pto">${i + 1}</span><span class="nomH">${esc(h)}</span></div>${tramo}</li>`;
    }).join('')}</ol>`;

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
    const vis = L.slice(0, mostrar); VIS = vis;
    $('gCuenta').textContent = `${num(L.length, 0)} ${vista === 'ord' ? 'órdenes' : 'facturas'}${L.length > vis.length ? ` · se muestran ${vis.length}` : ''}`;
    $('gMas').hidden = L.length <= vis.length;
    $('gFilas').innerHTML = vis.map(({ x, c }, iFila) => {
      const tag = (e) => (e ? '' : ' <em>estimada</em>');
      const otro = x.tipo === 'ord' ? (x.fac ? `→ ${esc(x.fac.id)}${tag(x.exacta)}` : '') : x.ord ? `← ${esc(x.ord.id)}${tag(x.exacta)}` : x.sinOc ? 'Sin orden de compra' : x.oc ? `OC ${esc(x.oc)} · no está en Compras` : '';
      // 6 tramos fijos: hecho, en curso, sin fecha, pendiente o no aplica
      const T = TR.map((tr) => ({ tr, d: null, est: '', a: null, b: null, n: 0 }));
      c.segs.forEach((sg) => { const i = TR.findIndex((tr) => tr.k === sg.k); const o = T[i]; o.d = (o.d || 0) + sg.d; o.n++; o.a = o.a ?? sg.a; o.b = sg.b; if (sg.abierto) o.est = 'curso'; else if (!o.est) o.est = 'ok'; if (sg.est) o.estim = 1; if (sg.dia !== undefined) o.dia = sg.dia; if (o.n === 1) o.ha = sg.ha; o.hb = sg.hb; if (sg.k === 's34') { o.emi = sg.emi ?? null; o.desdeEmi = sg.desdeEmi; } });
      const ult = T.reduce((m, o, i) => (o.est ? i : m), -1);
      const sinOrden = x.tipo === 'fac' && !x.ord;
      T.forEach((o, i) => { if (!o.est) o.est = i < ult ? (sinOrden && i < 3 ? 'na' : 'sd') : sinOrden && i < 3 ? 'na' : 'pend'; });
      // Detalle de la emisión dentro de OC → recepción (solo si hay XML)
      const detEmi = (o) => {
        if (o.tr.k !== 's34' || o.est === 'na' || o.est === 'pend' || o.est === 'sd') return '';
        if (o.desdeEmi) return '<br>Sin orden de compra: se cuenta desde la emisión';
        if (o.emi === null || o.emi === undefined) return '<br>Sin fecha de emisión (no hay XML): no se separa';
        const a = o.a, b = o.est === 'curso' ? AHORA : o.b;
        if (o.emi < t(diaLima(a))) return `<br>Factura emitida: ${fTxt(o.emi)} (antes de la conformidad de la OC)`;
        return `<br>Factura emitida: ${fTxt(o.emi)}<br>OC → emisión: ${durLargo(dd(t(diaLima(a)), o.emi), 1)} · emisión → ${o.est === 'curso' ? 'hoy' : 'recepción'}: ${durLargo(dd(o.emi, b), 1)}`;
      };
      const ptoEmi = (o) => {
        if (o.tr.k !== 's34' || o.desdeEmi || o.emi === null || o.emi === undefined || !(o.est === 'ok' || o.est === 'curso')) return '';
        const a = t(diaLima(o.a)), b = o.est === 'curso' ? AHORA : o.b, w = b - a;
        const pc = w > 0 ? Math.min(100, Math.max(0, ((o.emi - a) / w) * 100)) : 50;
        return `<span class="emi" style="left:${pc.toFixed(1)}%"></span>`;
      };
      const tramos = T.map((o, i) => {
        const q = QUIEN[o.tr.q], vis2 = o.est === 'ok' || o.est === 'curso', dia = (o.dia ?? o.tr.dia) && o.est !== 'curso';
        const tip = `<b>${HITOS[i]} → ${HITOS[i + 1]}</b><br>${q.n}${vis2 ? ` · ${durLargo(o.d, dia)}` : ''}<br>` +
          (o.est === 'curso' ? `En curso desde ${o.ha ? fhTxt(o.a) : fTxt(o.a)}${detEmi(o)}` : o.est === 'ok' ? `${o.ha ? fhTxt(o.a) : fTxt(o.a)} → ${o.hb ? fhTxt(o.b) : fTxt(o.b)}${o.dia ? '<br><i>Sin hora en alguno de los dos pasos: se cuentan días</i>' : ''}${detEmi(o)}${o.estim ? '<br><i>Unión orden–factura estimada</i>' : ''}` : o.est === 'sd' ? 'Paso hecho, sin fecha registrada' : o.est === 'na' ? (x.sinOc ? 'Compra sin orden de compra (S/OC)' : x.oc ? `La OC ${esc(x.oc)} no está en el Sistema de Compras` : 'Factura sin orden de compra registrada en Observados') : 'Aún no llega a este paso');
        return `<div class="t8 ${o.est}${i <= ult && o.est !== 'na' ? ' a' : ''}${o.est === 'ok' || o.est === 'sd' ? ' b' : ''}" style="--c:${q.c}" data-tip="${esc(tip)}"><span class="lab">${vis2 ? dur(o.d, dia) : ''}</span><span class="ln">${ptoEmi(o)}</span></div>`;
      }).join('');
      const cls = c.enCurso ? 'curso' : x.tipo === 'fac' && x.s === 'X' ? 'cerr' : c.segs.length ? 'ok' : '';
      return `<li class="clic" data-i="${iFila}" title="Clic: ver la factura (XML) junto a su orden de compra"><div class="qui"><b>${esc(x.id)}</b><span>${esc(NOMBRE.get(x.key) || x.prov)}${x.lab ? ' · ' + esc(x.lab) : ''}</span>${otro ? `<span class="otro">${otro}</span>` : `<span>${fTxt(c.ini)}</span>`}</div>` +
        `<div class="mini8">${tramos}</div>` +
        `<div class="tot"><b>${dur(c.total, !c.o && !c.enCurso)}</b><span class="eta2 ${cls}">${esc(c.estado)}</span></div></li>`;
    }).join('') || '<li class="nada">Nada con estos filtros.</li>';
  }

  const CORTO = ['Envío', '1.ª resp.', 'OC', 'Recepción', 'Revisada', 'Conform.', 'LolFar'];
  function pintar() {
    const n = document.querySelector('.nombres8');
    if (n && !n.innerHTML) n.innerHTML = CORTO.map((h, i) => `<span style="left:${(i / (CORTO.length - 1)) * 100}%">${h}</span>`).join('');
    pintarLinea(); pintarLista();
  }

  cargar().then(() => {
    if (!FAC.length && !ORD.length) { $('gKpis').innerHTML = '<p class="sub">Aún no hay datos.</p>'; return; }
    armarFiltros(); pintar();
  }).catch((e) => { $('gKpis').innerHTML = `<p class="sub err">No se pudo armar el flujo: ${esc(e.message)}</p>`; });
})();
