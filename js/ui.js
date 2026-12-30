// Utilidades de interfaz. Todo el texto dinámico se inserta como texto (nunca como HTML).
const UI = (() => {
  const $ = (sel) => document.querySelector(sel);

  function el(tag, props = {}, ...hijos) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k in n) n[k] = v;
      else n.setAttribute(k, v === true ? '' : v);
    }
    hijos.flat().forEach((h) => {
      if (h != null && h !== false) n.append(h.nodeType ? h : document.createTextNode(String(h)));
    });
    return n;
  }

  function toast(mensaje, tipo = 'ok') {
    const t = el('div', { class: `toast${tipo === 'error' ? ' error' : ''}`, role: 'status' }, mensaje);
    $('#toasts').append(t);
    setTimeout(() => t.remove(), tipo === 'error' ? 6000 : 3500);
  }

  async function conCarga(btn, fn, textoCarga) {
    if (!btn || btn.disabled) return;
    const prevTexto = btn.textContent;
    btn.disabled = true;
    if (textoCarga) btn.textContent = textoCarga;
    try {
      return await fn();
    } finally {
      btn.disabled = false;
      if (textoCarga) btn.textContent = prevTexto;
    }
  }

  function cerrarConFondo(dlg) {
    let inicioFondo = false;
    dlg.addEventListener('pointerdown', (e) => { inicioFondo = e.target === dlg; });
    dlg.addEventListener('click', (e) => {
      if (inicioFondo && e.target === dlg) dlg.close();
      inicioFondo = false;
    });
  }

  function confirmar(mensaje, textoOk = 'Eliminar', { peligro = true } = {}) {
    return new Promise((resolver) => {
      const dlg = $('#dlgConfirmar');
      const ok = $('#confOk');
      const no = $('#confCancelar');
      $('#confMensaje').textContent = mensaje;
      ok.textContent = textoOk;
      ok.className = peligro ? 'btn peligro' : 'btn';

      let terminado = false;
      const cerrar = (valor) => {
        if (terminado) return;
        terminado = true;
        ok.onclick = no.onclick = dlg.onclose = null;
        if (dlg.open) dlg.close();
        resolver(valor);
      };
      ok.onclick = () => cerrar(true);
      no.onclick = () => cerrar(false);
      dlg.onclose = () => cerrar(false);
      dlg.showModal();
    });
  }

  function activarDrop(zona, input, alElegir) {
    let prof = 0;
    zona.addEventListener('click', () => input.click());
    zona.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        input.click();
      }
    });
    zona.addEventListener('dragenter', (e) => {
      e.preventDefault();
      if (++prof === 1) zona.classList.add('activa');
    });
    zona.addEventListener('dragover', (e) => e.preventDefault());
    zona.addEventListener('dragleave', () => {
      if (--prof <= 0) {
        prof = 0;
        zona.classList.remove('activa');
      }
    });
    zona.addEventListener('drop', (e) => {
      e.preventDefault();
      prof = 0;
      zona.classList.remove('activa');
      if (e.dataTransfer?.files?.length) alElegir([...e.dataTransfer.files]);
    });
    input.addEventListener('change', () => {
      if (input.files?.length) alElegir([...input.files]);
      input.value = '';
    });
  }

  const fecha = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
  };

  function aLocal(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  const deLocal = (valor) => (valor ? new Date(valor).toISOString() : null);

  function debounce(fn, ms = 250) {
    let t;
    return (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
  }

  function descargar(nombre, texto, tipo = 'application/json') {
    const url = URL.createObjectURL(new Blob([texto], { type: tipo }));
    const a = el('a', { href: url, download: nombre });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function paginador(contenedor, { pagina, porPagina, total }, irA) {
    const paginas = Math.max(1, Math.ceil(total / porPagina));
    const desde = total ? (pagina - 1) * porPagina + 1 : 0;
    const hasta = Math.min(total, pagina * porPagina);
    contenedor.replaceChildren(
      el('span', { class: 'pag-info' }, `${desde}–${hasta} de ${total}`),
      el('button', { class: 'btn sec mini', type: 'button', disabled: pagina <= 1, onclick: () => irA(pagina - 1) }, 'Anterior'),
      el('span', {}, `${pagina} / ${paginas}`),
      el('button', { class: 'btn sec mini', type: 'button', disabled: pagina >= paginas, onclick: () => irA(pagina + 1) }, 'Siguiente'),
    );
  }

  function activarOrden(thead, estado, alCambiar) {
    const ths = [...thead.querySelectorAll('th[data-col]')];
    const marcar = () =>
      ths.forEach((th) => {
        const activo = th.dataset.col === estado.orden;
        th.setAttribute('aria-sort', activo ? (estado.direccion === 'asc' ? 'ascending' : 'descending') : 'none');
      });
    const alternar = (th) => {
      const col = th.dataset.col;
      if (estado.orden === col) estado.direccion = estado.direccion === 'asc' ? 'desc' : 'asc';
      else {
        estado.orden = col;
        estado.direccion = 'asc';
      }
      estado.pagina = 1;
      marcar();
      alCambiar();
    };
    ths.forEach((th) => {
      th.tabIndex = 0;
      th.addEventListener('click', () => alternar(th));
      th.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          alternar(th);
        }
      });
    });
    marcar();
  }

  return {
    $, el, toast, conCarga, cerrarConFondo, confirmar, activarDrop,
    fecha, aLocal, deLocal, debounce, descargar, paginador, activarOrden,
  };
})();
