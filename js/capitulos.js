const Capitulos = (() => {
  const { $, el } = UI;
  const TABLA = 'capitulos_json';
  const estado = { pagina: 1, porPagina: 25, buscar: '', orden: 'materia', direccion: 'asc', total: 0 };
  let peticion = 0;
  let subiendo = false;

  async function cargar() {
    const id = ++peticion;
    const tbody = $('#tbodyCapitulos');
    if (!tbody.children.length) {
      tbody.replaceChildren(el('tr', {}, el('td', { class: 'vacio', colSpan: 4 }, 'Cargando capítulos…')));
    }
    try {
      const r = await Api.listar(TABLA, {
        pagina: estado.pagina,
        por_pagina: estado.porPagina,
        buscar: estado.buscar,
        orden: estado.orden,
        direccion: estado.direccion,
      });
      if (id !== peticion) return;
      estado.total = r.total;
      const badge = $('#capTotal');
      badge.textContent = r.total;
      badge.hidden = false;
      if (!$('#panelCapitulos').hidden) {
        const mb = $('#movilTotal');
        mb.textContent = r.total;
        mb.hidden = false;
      }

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
        : 'Todavía no hay capítulos. Sube un .json para crear el primero.';
      tbody.replaceChildren(el('tr', {}, el('td', { class: 'vacio', colSpan: 4 }, msg)));
    } else {
      tbody.replaceChildren(
        ...filas.map((f) =>
          el('tr', {},
            el('td', { class: 'c-mat' }, el('strong', {}, f.materia)),
            el('td', { class: 'c-cap' }, f.capitulo),
            el('td', { class: 'c-fecha' }, UI.fecha(f.actualizado_en)),
            el('td', { class: 'celda-acciones' },
              el('div', { class: 'acciones' },
                el('button', { class: 'btn mini', type: 'button', onclick: () => Extractor.cargarDesdeBase(f.materia, f.capitulo) }, 'Fusionar'),
                el('button', { class: 'btn sec mini', type: 'button', onclick: (e) => UI.conCarga(e.currentTarget, () => descargar(f)) }, 'Descargar'),
                el('button', { class: 'btn sec mini peligro-texto', type: 'button', onclick: (e) => UI.conCarga(e.currentTarget, () => eliminar(f)) }, 'Eliminar'),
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

  function registrar(nombre, detalle, ok) {
    $('#resultadosSubida').prepend(
      el('li', {}, el('span', {}, nombre), el('span', { class: ok ? 'ok' : 'fallo' }, ok ? `Guardado: ${detalle}` : detalle)),
    );
  }

  async function subir(archivos) {
    if (subiendo) return;
    subiendo = true;
    $('#detSubida').open = true;
    let huboCambios = false;
    try {
      for (const archivo of archivos) {
        try {
          const contenido = JSON.parse(await archivo.text());
          const r = await Api.crear(TABLA, { contenido });
          registrar(archivo.name, `${r.fila.materia}, cap. ${r.fila.capitulo}`, true);
          huboCambios = true;
        } catch (e) {
          registrar(archivo.name, e instanceof SyntaxError ? 'El archivo no es un JSON válido' : e.message, false);
        }
      }
      if (huboCambios) Permisos.invalidarCatalogo();
      await cargar();
    } finally {
      subiendo = false;
    }
  }

  async function descargar(fila) {
    try {
      const r = await Api.obtener(TABLA, { materia: fila.materia, capitulo: fila.capitulo });
      const nombre = `${fila.materia}_${fila.capitulo}.json`.replace(/[^\w.\-áéíóúüñ]+/gi, '_');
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
      Permisos.invalidarCatalogo();
      UI.toast('Capítulo eliminado');
      await cargar();
    } catch (e) {
      UI.toast(e.message, 'error');
    }
  }

  function init() {
    UI.activarDrop($('#zonaDrop'), $('#inputArchivo'), subir);
    $('#capBuscar').addEventListener('input', UI.debounce((e) => {
      estado.buscar = e.target.value.trim();
      estado.pagina = 1;
      cargar();
    }));
    $('#capRecargar').addEventListener('click', (e) => UI.conCarga(e.currentTarget, cargar));
    UI.activarOrden($('#capHead'), estado, cargar);
  }

  function reiniciar() {
    $('#resultadosSubida').replaceChildren();
    $('#detSubida').open = false;
    $('#tbodyCapitulos').replaceChildren();
    $('#capBuscar').value = '';
    $('#capTotal').hidden = true;
    Object.assign(estado, { pagina: 1, buscar: '', total: 0 });
  }

  return { init, cargar, reiniciar, total: () => estado.total };
})();
