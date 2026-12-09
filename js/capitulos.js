const Capitulos = (() => {
  const { $, el } = UI;
  const TABLA = 'capitulos_json';
  const estado = { pagina: 1, porPagina: 25, buscar: '', orden: 'materia', direccion: 'asc', total: 0 };
  let peticion = 0;

  // ---------- Lista ----------
  async function cargar() {
    const id = ++peticion;
    try {
      const r = await Api.listar(TABLA, {
        pagina: estado.pagina,
        por_pagina: estado.porPagina,
        buscar: estado.buscar,
        orden: estado.orden,
        direccion: estado.direccion,
      });
      if (id !== peticion) return; // llegó una respuesta más nueva
      estado.total = r.total;
      if (!r.filas.length && estado.pagina > 1) {
        estado.pagina = Math.max(1, Math.ceil(r.total / estado.porPagina));
        return cargar();
      }
      pintar(r.filas);
    } catch (e) {
      if (id === peticion) UI.toast(e.message, 'error');
    }
  }

  function pintar(filas) {
    const tbody = $('#tbodyCapitulos');
    if (!filas.length) {
      const msg = estado.buscar
        ? 'Ningún capítulo coincide con la búsqueda.'
        : 'Todavía no hay capítulos. Sube un archivo .json para crear el primero.';
      tbody.replaceChildren(el('tr', {}, el('td', { class: 'vacio', colSpan: 4 }, msg)));
    } else {
      tbody.replaceChildren(
        ...filas.map((f) =>
          el('tr', {},
            el('td', {}, f.materia),
            el('td', {}, f.capitulo),
            el('td', {}, UI.fecha(f.actualizado_en)),
            el('td', {},
              el('div', { class: 'acciones' },
                el('button', { class: 'btn mini', type: 'button', onclick: () => Extractor.cargarDesdeBase(f.materia, f.capitulo) }, 'Fusionar'),
                el('button', { class: 'btn sec mini', type: 'button', onclick: () => descargar(f) }, 'Descargar'),
                el('button', { class: 'btn sec mini peligro-texto', type: 'button', onclick: () => eliminar(f) }, 'Eliminar'),
              ),
            ),
          ),
        ),
      );
    }
    UI.paginador($('#pagCapitulos'), estado, (p) => {
      estado.pagina = p;
      cargar();
    });
  }

  // ---------- Subida de archivos ----------
  function registrar(nombre, detalle, ok) {
    $('#resultadosSubida').prepend(
      el('li', {}, el('span', {}, nombre), el('span', { class: ok ? 'ok' : 'fallo' }, ok ? `Guardado: ${detalle}` : detalle)),
    );
  }

  async function subir(archivos) {
    $('#detSubida').open = true;
    for (const archivo of archivos) {
      try {
        const contenido = JSON.parse(await archivo.text());
        const r = await Api.crear(TABLA, { contenido });
        registrar(archivo.name, `${r.fila.materia}, capítulo ${r.fila.capitulo}`, true);
      } catch (e) {
        registrar(archivo.name, e instanceof SyntaxError ? 'El archivo no es un JSON válido' : e.message, false);
      }
    }
    await cargar();
  }

  // ---------- Descargar y eliminar ----------
  async function descargar(fila) {
    try {
      const r = await Api.obtener(TABLA, { materia: fila.materia, capitulo: fila.capitulo });
      const nombre = `${fila.materia}-cap${fila.capitulo}.json`.replace(/[^\w.\-áéíóúüñ]+/gi, '_');
      UI.descargar(nombre, JSON.stringify(r.fila.contenido, null, 2));
    } catch (e) {
      UI.toast(e.message, 'error');
    }
  }

  async function eliminar(fila) {
    const ok = await UI.confirmar(`¿Eliminar el capítulo ${fila.capitulo} de "${fila.materia}"? Esta acción no se puede deshacer.`);
    if (!ok) return;
    try {
      await Api.eliminar(TABLA, { materia: fila.materia, capitulo: fila.capitulo });
      UI.toast('Capítulo eliminado');
      cargar();
    } catch (e) {
      UI.toast(e.message, 'error');
    }
  }

  // ---------- Inicio ----------
  function init() {
    const zona = $('#zonaDrop');
    const input = $('#inputArchivo');

    zona.addEventListener('click', () => input.click());
    zona.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        input.click();
      }
    });
    zona.addEventListener('dragover', (e) => {
      e.preventDefault();
      zona.classList.add('activa');
    });
    zona.addEventListener('dragleave', () => zona.classList.remove('activa'));
    zona.addEventListener('drop', (e) => {
      e.preventDefault();
      zona.classList.remove('activa');
      if (e.dataTransfer?.files?.length) subir(e.dataTransfer.files);
    });
    input.addEventListener('change', () => {
      if (input.files?.length) subir([...input.files]);
      input.value = '';
    });

    $('#capBuscar').addEventListener('input', UI.debounce((e) => {
      estado.buscar = e.target.value.trim();
      estado.pagina = 1;
      cargar();
    }));
    $('#capRecargar').addEventListener('click', cargar);
    UI.activarOrden($('#capHead'), estado, cargar);
  }

  function reiniciar() {
    $('#resultadosSubida').replaceChildren();
    $('#detSubida').open = false;
    $('#tbodyCapitulos').replaceChildren();
    $('#capBuscar').value = '';
    Object.assign(estado, { pagina: 1, buscar: '', total: 0 });
  }

  return { init, cargar, reiniciar };
})();
