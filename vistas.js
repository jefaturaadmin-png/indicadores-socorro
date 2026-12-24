/* Pestañas: «Flujo completo», «1. Cotización y OC» y «2. Facturas» se ven por separado, una a la vez.
   La pestaña elegida va en la dirección (#flujo, #bloqueCompras, #bloqueFacturas), así se puede recargar o compartir. */
(() => {
  'use strict';
  const vistas = [...document.querySelectorAll('.vista')], links = [...document.querySelectorAll('.saltos a')];
  const ids = vistas.map((v) => v.dataset.vista);
  function mostrar(id, subir) {
    if (!ids.includes(id)) id = ids[0];
    vistas.forEach((v) => { v.hidden = v.dataset.vista !== id; });
    links.forEach((a) => a.classList.toggle('activa', a.getAttribute('href') === '#' + id));
    window.dispatchEvent(new Event('resize')); // por si algún gráfico se mide al verse
    if (subir) window.scrollTo({ top: 0 });
  }
  links.forEach((a) => a.addEventListener('click', (ev) => {
    ev.preventDefault();
    const id = a.getAttribute('href').slice(1);
    history.replaceState(null, '', '#' + id);
    mostrar(id, true);
  }));
  window.addEventListener('hashchange', () => mostrar(location.hash.slice(1), true));
  mostrar(location.hash.slice(1), false);
})();
