/* Fecha de inicio de los indicadores: todo lo anterior a esta fecha se ignora en TODA la página
   (flujo completo, cotización y OC, facturas). Por defecto INICIO_DEF; se cambia con un clic en el logo «fs»
   y queda guardada en este navegador. Se aplica al leer datos.json y compras.json, antes que el resto. */
(() => {
  'use strict';
  const INICIO_DEF = '2026-12-22';
  const LLAVE = 'indicadores.inicio';
  const leer = () => { try { const v = localStorage.getItem(LLAVE); return v === null ? INICIO_DEF : v; } catch { return INICIO_DEF; } };
  const guardar = (v) => { try { localStorage.setItem(LLAVE, v); } catch {} };
  const INICIO = leer(); // '' = sin límite
  window.INICIO = INICIO;
  // Día en Lima de una fecha (AAAA-MM-DD tal cual; ISO con hora → día de Lima)
  const dia = (f) => { if (!f) return ''; const s = String(f); if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s; const t = Date.parse(s); return Number.isNaN(t) ? s.slice(0, 10) : new Date(t - 5 * 3600000).toISOString().slice(0, 10); };

  // Factura: cuenta desde que llegó (o, si aún no llega, desde que se emitió)
  const filtrarDatos = (d) => ({ ...d, filas: (d.filas || []).filter((x) => dia(x.r || x.e) >= INICIO) });
  // Orden: entra si su cotización empezó desde INICIO, o si sigue en proceso: aprobada y su factura aún no llega
  // (ninguna factura de Observados tiene su número en «oc»), o si su factura llegó desde INICIO.
  const numOc = (o) => { const m = String(o.n || o.id || '').match(/^\s*OC[-\s]*0*(\d+)/i); return m ? String(Number(m[1])) : null; };
  const filtrarCompras = (c, d) => {
    const llegada = new Map(); // n.º de OC → recepción más reciente de sus facturas
    ((d && d.filas) || []).forEach((x) => {
      if (/^S\/?OC$/i.test(String(x.oc || '').trim())) return;
      (String(x.oc || '').match(/\d+/g) || []).forEach((n) => { const k = String(Number(n)), r = dia(x.r || x.e); if (!llegada.has(k) || r > llegada.get(k)) llegada.set(k, r); });
    });
    return { ...c, ordenes: (c.ordenes || []).filter((o) => {
      const f = [o.fc, o.env, o.h && o.h[0] && o.h[0][1]].filter(Boolean).map(dia).sort()[0] || '';
      if (f >= INICIO) return true;
      const n = numOc(o), lleg = n ? llegada.get(n) : undefined;
      if (o.est === 'aprobada' && lleg === undefined) return true; // en proceso: esperando la llegada
      return lleg !== undefined && lleg >= INICIO;
    }) };
  };

  if (INICIO) {
    const fetch0 = window.fetch.bind(window);
    let crudo = null; // datos.json sin filtrar, para saber qué OC ya tienen factura
    const datosCrudos = () => (crudo = crudo || fetch0('datos.json?v=' + Date.now(), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
    window.fetch = async (u, opc) => {
      const r = await fetch0(u, opc);
      const url = typeof u === 'string' ? u : (u && u.url) || '';
      const nom = url.split('?')[0].split('/').pop();
      if (!r.ok || (nom !== 'datos.json' && nom !== 'compras.json')) return r;
      const j = await r.json();
      const out = nom === 'datos.json' ? filtrarDatos(j) : filtrarCompras(j, await datosCrudos());
      return new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
  }

  const fTxt = (v) => (v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : '');
  function iniciar() {
    const logo = document.querySelector('.marca .logo'), sub = document.querySelector('.marca div span');
    if (sub) sub.textContent = INICIO ? `Datos desde el ${fTxt(INICIO)}` : '';
    const dlg = document.getElementById('dlgInicio');
    if (!logo || !dlg) return;
    logo.style.cursor = 'pointer';
    logo.addEventListener('click', () => {
      document.getElementById('inicioFecha').value = INICIO;
      dlg.showModal();
    });
    dlg.addEventListener('close', () => {
      if (dlg.returnValue === 'ok') { const v = document.getElementById('inicioFecha').value; if (v && v !== INICIO) { guardar(v); location.reload(); } }
      if (dlg.returnValue === 'todo') { guardar(''); location.reload(); }
      if (dlg.returnValue === 'def') { try { localStorage.removeItem(LLAVE); } catch {} location.reload(); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
