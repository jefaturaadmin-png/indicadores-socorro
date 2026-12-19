/* Botón «Actualizar ahora»: lanza el robot (workflow actualizar.yml) sin esperar a las 6 a. m.
   GitHub solo deja lanzarlo con una llave (token) que tenga permiso «Actions: Read and write» en este repositorio.
   La llave se pide una vez y se guarda solo en este navegador (localStorage); nunca va en el código de la página. */
(() => {
  const REPO = 'jefaturaadmin-png/indicadores-socorro';
  const WF = 'actualizar.yml';
  const API = `https://api.github.com/repos/${REPO}/actions`;
  const LLAVE = 'indicadores.llaveGithub';
  const $ = (id) => document.getElementById(id);
  const btn = $('bAct'), msg = $('actMsg'), dlg = $('dlgLlave');
  let ocupado = false, huella0 = null;

  const leer = () => { try { return localStorage.getItem(LLAVE) || ''; } catch { return ''; } };
  const guardar = (v) => { try { v ? localStorage.setItem(LLAVE, v) : localStorage.removeItem(LLAVE); } catch {} };
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const aviso = (t, tipo = '') => { msg.textContent = t; msg.className = 'actMsg ' + tipo; msg.hidden = !t; };

  async function gh(ruta, opc = {}) {
    const r = await fetch(API + ruta, { ...opc, cache: 'no-store', headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + leer(), 'X-GitHub-Api-Version': '2022-11-28' } });
    if (r.status === 401) { guardar(''); throw new Error('La llave no es válida o venció. Vuelve a ingresarla.'); }
    if (r.status === 403 || r.status === 404) { guardar(''); throw new Error('La llave no tiene permiso para lanzar el robot (necesita «Actions: Read and write» en indicadores-socorro). Pulsa de nuevo para poner otra.'); }
    if (!r.ok) throw new Error('GitHub respondió ' + r.status);
    return r.status === 204 ? null : r.json();
  }

  // Huella de los datos que se ven ahora, para saber cuándo GitHub Pages ya publicó los nuevos
  async function huella() {
    const t = await Promise.all(['datos.json', 'compras.json'].map((f) => fetch(f + '?v=' + Date.now(), { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).catch(() => '')));
    return t.map((x) => x.length + ':' + x.slice(-200)).join('|');
  }

  const enCurso = async () => {
    const j = await gh(`/workflows/${WF}/runs?per_page=5`);
    return (j.workflow_runs || []).find((x) => x.status !== 'completed') || null;
  };

  function pedirLlave() {
    return new Promise((ok) => {
      const inp = $('llaveTxt');
      inp.value = ''; dlg.returnValue = '';
      dlg.showModal();
      inp.focus();
      dlg.onclose = () => { const v = dlg.returnValue === 'ok' ? inp.value.trim() : ''; if (v) guardar(v); ok(v); };
    });
  }

  async function seguir(run) {
    const t0 = Date.parse(run.created_at) || Date.now();
    btn.disabled = true;
    while (true) {
      const r = await gh(`/runs/${run.id}`);
      const seg = (Date.now() - t0) / 1000;
      if (r.status !== 'completed') {
        aviso(`${r.status === 'in_progress' ? 'Leyendo los sistemas' : 'En cola'}… ${mmss(seg)} (suele tardar 3–6 min)`, 'prog');
        await dormir(10000);
        continue;
      }
      if (r.conclusion !== 'success') throw new Error(`El robot terminó con error (${r.conclusion}). Revisa la pestaña Actions del repositorio.`);
      break;
    }
    // El robot ya guardó; GitHub Pages tarda ~1 min en publicar los archivos nuevos
    aviso('Datos guardados. Publicando…', 'prog');
    for (let i = 0; i < 18; i++) {
      await dormir(10000);
      if ((await huella()) !== huella0) break;
    }
    aviso('Listo. Recargando…', 'ok');
    await dormir(800);
    location.reload();
  }

  async function actualizar() {
    if (ocupado) return;
    if (!leer() && !(await pedirLlave())) return;
    ocupado = true; btn.disabled = true;
    try {
      huella0 = await huella();
      let run = await enCurso();
      if (!run) {
        const desde = Date.now() - 5000;
        aviso('Lanzando el robot…', 'prog');
        await gh(`/workflows/${WF}/dispatches`, { method: 'POST', body: JSON.stringify({ ref: 'main' }) });
        for (let i = 0; i < 12 && !run; i++) {   // GitHub tarda unos segundos en registrar la ejecución
          await dormir(3000);
          const j = await gh(`/workflows/${WF}/runs?event=workflow_dispatch&per_page=3`);
          run = (j.workflow_runs || []).find((x) => Date.parse(x.created_at) >= desde) || null;
        }
        if (!run) throw new Error('GitHub no confirmó la ejecución. Prueba de nuevo en un minuto.');
      }
      await seguir(run);
    } catch (e) {
      aviso(e.message, 'err');
      btn.disabled = false;
    } finally { ocupado = false; }
  }

  btn.addEventListener('click', actualizar);

  // Si al abrir la página ya hay una actualización corriendo (la de las 6 a. m. u otra), se muestra su avance
  if (leer()) enCurso().then((run) => { if (run && !ocupado) { ocupado = true; huella().then((h) => { huella0 = h; return seguir(run); }).catch((e) => { aviso(e.message, 'err'); btn.disabled = false; ocupado = false; }); } }).catch(() => {});
})();
