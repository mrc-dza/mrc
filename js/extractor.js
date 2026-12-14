// Extractor y fusionador de calculadoras y diagramas.
// Lee páginas .html (y .json previos), arma el JSON de un capítulo y lo sube a la base.
const Extractor = (() => {
  const { $, el } = UI;
  const TABLA = 'capitulos_json';
  const MAX_BYTES = 5.5 * 1024 * 1024; // el backend acepta 6 MB por petición

  let registros = [];
  let indice = -1;
  let ocupado = false;

  // ---------- Utilidades de texto ----------
  const sinTildes = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const limpiarSlug = (s) => sinTildes(s || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  const mismoContenido = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function claveVariante(n) {
    return n === null || n === undefined || Number.isNaN(Number(n)) ? 'default' : String(parseInt(n, 10));
  }

  function ordenarVariantes(keys) {
    return [...new Set(keys)].sort((a, b) => {
      if (a === 'default') return 1;
      if (b === 'default') return -1;
      return Number(a) - Number(b);
    });
  }

  function construirNombreArchivo(materia, cap) {
    return `${limpiarSlug(materia) || 'materia'}_${cap ? String(parseInt(cap, 10)) : '0'}.json`;
  }

  // ---------- Detección de materia y capítulo ----------
  function extraerMateriaYCap(doc, nombreArchivo, usarCampos = true) {
    let materia = '';
    let cap = '';

    const fuentes = [
      ...[...doc.querySelectorAll('script[src]')].map((e) => e.getAttribute('src') || ''),
      ...[...doc.querySelectorAll('base[href]')].map((e) => e.getAttribute('href') || ''),
      nombreArchivo || '',
    ];
    for (const src of fuentes) {
      const m = src.match(/materias\/([a-zA-Z0-9_-]+)\/capitulos\/capitulo(\d+)/i);
      if (m) {
        materia = materia || limpiarSlug(m[1]);
        cap = cap || String(parseInt(m[2], 10));
        break;
      }
    }

    if (!materia) {
      const m = (nombreArchivo || '').match(/^([a-zA-Z0-9_-]+?)[_\-\s]*(?:cap(?:itulo)?[_\-\s]*)?\d+\.(?:html?|json)$/i);
      if (m && !/^cap(?:itulo)?$/i.test(m[1])) materia = limpiarSlug(m[1]);
    }

    if (!cap) {
      const mTitulo = sinTildes(doc.title || '').match(/capitulo\s*(\d+)/i);
      const mArchivo = (nombreArchivo || '').match(/(?:cap(?:itulo)?[_\-\s]*)?(\d+)\.(?:html?|json)$/i);
      const raw = (mTitulo && mTitulo[1]) || (mArchivo && mArchivo[1]) || '';
      if (raw) cap = String(parseInt(raw, 10));
    }

    return {
      materia: materia || (usarCampos ? limpiarSlug($('#extMateria').value) : ''),
      cap: cap || (usarCampos && $('#extCap').value ? String(parseInt($('#extCap').value, 10)) : ''),
    };
  }

  // ---------- Extracción de calculadoras y diagramas ----------
  // Trabaja sobre un documento inerte (DOMParser): no ejecuta scripts ni carga recursos.
  function textoInstruccion(nodo) {
    const c = nodo.cloneNode(true);
    c.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
    c.querySelectorAll('p, div').forEach((b) => b.append('\n'));
    return c.textContent.replace(/\u200B/g, '').replace(/^\n+|\n+$/g, '');
  }

  function extraerModeloGoJS(texto) {
    if (!texto) return null;
    const ini = texto.lastIndexOf('{"class":"go.GraphLinksModel"');
    if (ini === -1) return null;

    let prof = 0, enCadena = false, escape = false;
    for (let i = ini; i < texto.length; i++) {
      const ch = texto[i];
      if (enCadena) {
        if (escape) escape = false;
        else if (ch === '\\') escape = true;
        else if (ch === '"') enCadena = false;
        continue;
      }
      if (ch === '"') { enCadena = true; continue; }
      if (ch === '{') prof++;
      else if (ch === '}' && --prof === 0) {
        try { return JSON.parse(texto.slice(ini, i + 1)); } catch { return null; }
      }
    }
    return null;
  }

  function extraerCalculadoras(ej) {
    return [...ej.querySelectorAll('.calculadora')].map((calc) => {
      const textoTotal = calc.textContent || '';
      const modelo = extraerModeloGoJS(textoTotal);
      const esDiagrama = !!modelo || /gojsGraph\s*\(/.test(textoTotal);
      const instrucciones = [...calc.querySelectorAll('.instruccion')].map(textoInstruccion).filter(Boolean);
      return esDiagrama ? { tipo: 'diagrama', modelo: modelo || null, instrucciones } : { tipo: 'codigo', instrucciones };
    });
  }

  // ---------- Estructura del capítulo ----------
  function crearPayloadVacio(materia = null, capitulo = null) {
    return {
      materia: materia || null,
      capitulo: capitulo ?? null,
      resumen: { ids_ejercicios: [], variantes_por_ejercicio: {} },
      ejercicios: {},
    };
  }

  function recalcularResumen(payload) {
    const ids = Object.keys(payload.ejercicios);
    const variantesPorEj = {};
    for (const id of ids) {
      const ej = payload.ejercicios[id];
      const vars = ordenarVariantes(Object.keys(ej.enunciados || {}));
      ej.id = id;
      ej.variantes_guardadas = vars;
      ej.enunciados = Object.fromEntries(vars.map((v) => [v, ej.enunciados[v]]));
      variantesPorEj[id] = vars;
    }
    payload.resumen = { ids_ejercicios: ids, variantes_por_ejercicio: variantesPorEj };
  }

  function normalizarPayloadExistente(raw, nombreArchivo) {
    const payload = crearPayloadVacio(
      limpiarSlug(raw && raw.materia) || null,
      raw && raw.capitulo !== undefined && raw.capitulo !== null && raw.capitulo !== '' && !isNaN(parseInt(raw.capitulo, 10)) ? parseInt(raw.capitulo, 10) : null,
    );

    if (!payload.materia || payload.capitulo === null) {
      const m = (nombreArchivo || '').match(/^([a-zA-Z0-9_-]+?)_(\d+)\.json$/i);
      if (m) {
        if (!payload.materia) payload.materia = limpiarSlug(m[1]);
        if (payload.capitulo === null) payload.capitulo = parseInt(m[2], 10);
      }
    }

    const srcEj = raw && raw.ejercicios && typeof raw.ejercicios === 'object' ? raw.ejercicios : {};
    for (const [id, info] of Object.entries(srcEj)) {
      if (!info || typeof info !== 'object') continue;
      const norm = {};

      // Formato nuevo: info.enunciados = { "0": [calcs], "1": [calcs] }
      if (info.enunciados && typeof info.enunciados === 'object') {
        for (const [kVar, calcs] of Object.entries(info.enunciados)) {
          if (Array.isArray(calcs) && calcs.length > 0) norm[claveVariante(kVar === 'default' ? null : kVar)] = calcs;
        }
      }
      // Formato anterior: info.calculadoras + info.enunciado
      if (Array.isArray(info.calculadoras) && info.calculadoras.length > 0) {
        const kVar = claveVariante(info.enunciado);
        if (!norm[kVar]) norm[kVar] = info.calculadoras;
      }

      if (Object.keys(norm).length > 0) {
        payload.ejercicios[id] = { id, variantes_guardadas: ordenarVariantes(Object.keys(norm)), enunciados: norm };
      }
    }

    recalcularResumen(payload);
    return payload;
  }

  const contarCalculadoras = (payload) =>
    Object.values(payload.ejercicios || {}).reduce(
      (t, ej) => t + Object.values(ej.enunciados || {}).reduce((s, c) => s + (Array.isArray(c) ? c.length : 0), 0),
      0,
    );

  // ---------- Fusión (nunca pisa una variante distinta sin avisar) ----------
  /** Devuelve 'nueva' | 'igual' | 'conflicto' */
  function aplicarEnunciado(reg, id, kVar, calcs, fuente) {
    const ejs = reg.payload.ejercicios;
    reg.conflictos = reg.conflictos || [];
    const idx = reg.conflictos.findIndex((c) => c.id === id && c.variante === kVar);
    if (!ejs[id]) ejs[id] = { id, variantes_guardadas: [], enunciados: {} };

    const actual = ejs[id].enunciados[kVar];
    if (!actual) {
      ejs[id].enunciados[kVar] = calcs;
      if (idx >= 0) reg.conflictos.splice(idx, 1);
      return 'nueva';
    }
    if (mismoContenido(actual, calcs)) {
      if (idx >= 0) reg.conflictos.splice(idx, 1);
      return 'igual';
    }
    const c = { id, variante: kVar, nuevo: calcs, fuente };
    if (idx >= 0) reg.conflictos[idx] = c;
    else reg.conflictos.push(c);
    return 'conflicto';
  }

  function sobrescribir(reg, c) {
    reg.payload.ejercicios[c.id].enunciados[c.variante] = c.nuevo;
    reg.conflictos = reg.conflictos.filter((x) => x !== c);
    recalcularResumen(reg.payload);
  }

  function fusionarHTML(reg, htmlTexto, nombreArchivo) {
    const payload = reg.payload;
    const conteo = { nueva: 0, igual: 0, conflicto: 0 };
    const doc = new DOMParser().parseFromString(htmlTexto, 'text/html');
    const det = extraerMateriaYCap(doc, nombreArchivo, false);

    if (!payload.materia && det.materia) payload.materia = det.materia;
    if (payload.capitulo === null && det.cap) payload.capitulo = parseInt(det.cap, 10);

    for (const ej of doc.querySelectorAll('div.ejercicio[id]')) {
      const calcs = extraerCalculadoras(ej);
      if (calcs.length === 0) continue;
      const attr = ej.getAttribute('enunciado');
      const num = attr !== null && attr !== '' && !Number.isNaN(parseInt(attr, 10)) ? parseInt(attr, 10) : null;
      conteo[aplicarEnunciado(reg, ej.id, claveVariante(num), calcs, nombreArchivo)]++;
    }

    recalcularResumen(payload);
    return conteo;
  }

  function buscarRegistroDestino(materia, cap) {
    const mat = limpiarSlug(materia);
    const num = cap ? parseInt(cap, 10) : null;
    if (!mat || num === null || num === undefined || isNaN(Number(num))) return null;
    return (
      registros.find(
        (r) => limpiarSlug(r.payload.materia || '') === mat && Number(r.payload.capitulo) === num,
      ) || null
    );
  }

  /** Incorpora un JSON (archivo o base). Si ya hay un registro de ese capítulo, fusiona sin pisar. */
  function incorporarJSON(parsed, nombre, total, porDefecto = {}) {
    const payload = normalizarPayloadExistente(parsed, nombre);
    if (!payload.materia && porDefecto.materia) payload.materia = porDefecto.materia;
    if (payload.capitulo === null && porDefecto.capitulo !== undefined && porDefecto.capitulo !== null) payload.capitulo = porDefecto.capitulo;

    let destino = buscarRegistroDestino(payload.materia, payload.capitulo);
    if (!destino) {
      destino = {
        fuentes: [nombre],
        nombreSalida: construirNombreArchivo(payload.materia, payload.capitulo),
        payload,
        conflictos: [],
      };
      registros.push(destino);
    } else {
      for (const [id, ej] of Object.entries(payload.ejercicios)) {
        for (const [k, calcs] of Object.entries(ej.enunciados)) total[aplicarEnunciado(destino, id, k, calcs, nombre)]++;
      }
      recalcularResumen(destino.payload);
      destino.fuentes.push(nombre);
    }
    return destino;
  }

  /** Recalcula el resumen y el nombre de salida de UN registro a partir de sus propios datos. */
  function sincronizarRegistro(reg) {
    recalcularResumen(reg.payload);
    reg.nombreSalida = construirNombreArchivo(reg.payload.materia, reg.payload.capitulo);
  }

  /** Muestra en los campos los datos del registro seleccionado. */
  function mostrarCampos(reg) {
    $('#extMateria').value = reg ? reg.payload.materia || '' : '';
    $('#extCap').value = reg && reg.payload.capitulo !== null && reg.payload.capitulo !== undefined ? String(reg.payload.capitulo) : '';
    $('#extNombre').value = reg ? reg.nombreSalida : '';
  }

  /** Lo escrito en Materia / Capítulo se aplica solo al registro seleccionado. */
  function aplicarCampos() {
    const reg = registros[indice];
    if (!reg) return;
    reg.payload.materia = limpiarSlug($('#extMateria').value) || null;
    reg.payload.capitulo = $('#extCap').value !== '' ? parseInt($('#extCap').value, 10) : null;
    sincronizarRegistro(reg);
    $('#extNombre').value = reg.nombreSalida;
    renderizar();
  }

  // ---------- Pantalla ----------
  function mostrarEstado(texto, tipo = '') {
    const p = $('#extEstado');
    p.textContent = texto;
    p.hidden = !texto;
    p.className = `estado ${tipo}`;
  }

  function actualizarBotones() {
    const hay = registros.length > 0;
    $('#extSubir').disabled = !hay;
    $('#extDescargar').disabled = !hay;
    $('#extSubirTodos').disabled = registros.length < 2;
    $('#extDescargarTodos').disabled = registros.length < 2;
  }

  function bloquear(valor) {
    document.querySelectorAll('#extAcciones button').forEach((b) => (b.disabled = valor));
    if (!valor) actualizarBotones();
  }

  function renderIds(payload) {
    const ids = payload.resumen ? payload.resumen.ids_ejercicios : [];
    $('#extIds').hidden = !ids.length;
    $('#extNIds').textContent = ids.length || '';
    $('#extGridIds').replaceChildren(
      ...ids.map((id) =>
        el('div', { class: 'chip' },
          el('span', { class: 'chip-id' }, `ID ${id}`),
          el('span', { class: 'chip-vars' }, `Variantes: ${payload.ejercicios[id].variantes_guardadas.join(', ')}`),
        ),
      ),
    );
  }

  function renderConflictos(reg) {
    const lista = reg ? reg.conflictos || [] : [];
    $('#extConflictos').hidden = !lista.length;
    $('#extNConf').textContent = lista.length || '';
    if (lista.length) $('#extConflictos').open = true;
    $('#extListaConflictos').replaceChildren(
      ...lista.map((c) =>
        el('div', { class: 'conflicto' },
          el('span', {}, `${c.id}, variante ${c.variante} (${c.fuente})`),
          el('button', { class: 'btn sec mini', type: 'button', onclick: () => { sobrescribir(reg, c); renderizar(); } }, 'Sobrescribir'),
        ),
      ),
    );
  }

  function renderizar() {
    $('#extArchivos').replaceChildren(
      ...registros.map((reg, i) => {
        const p = reg.payload;
        const listo = p.materia && p.capitulo !== null && p.capitulo !== undefined;
        const etiqueta = listo ? `${p.materia}, capítulo ${p.capitulo}` : 'Sin materia o capítulo';
        const nConf = (reg.conflictos || []).length;
        return el('li', { class: i === indice ? 'archivo activo' : 'archivo' },
          el('div', { class: 'archivo-meta' },
            el('span', { class: 'archivo-nombre' }, `${etiqueta} (${reg.nombreSalida})`),
            el('span', { class: 'suave' },
              `Fuentes: ${reg.fuentes.join(', ')}. ${Object.keys(p.ejercicios).length} IDs, ${contarCalculadoras(p)} calculadoras y diagramas. `,
              listo ? el('span', { class: 'ok-texto' }, 'Listo.') : el('span', { class: 'aviso-texto' }, 'Revisa materia y capítulo.'),
              nConf ? el('span', { class: 'aviso-texto' }, ` ${nConf} variantes distintas.`) : null,
            ),
          ),
          el('div', { class: 'acciones' },
            el('button', { class: 'btn sec mini', type: 'button', onclick: () => { indice = i; mostrarCampos(reg); renderizar(); } }, i === indice ? 'Viendo' : 'Ver JSON'),
            el('button', { class: 'btn sec mini', type: 'button', onclick: () => descargar(reg) }, 'Descargar'),
            el('button', { class: 'btn mini', type: 'button', onclick: () => subir([reg]) }, 'Subir'),
          ),
        );
      }),
    );

    actualizarBotones();

    if (registros.length) {
      if (indice < 0 || indice >= registros.length) indice = 0;
      const actual = registros[indice];
      renderIds(actual.payload);
      renderConflictos(actual);
      $('#extVista').textContent = JSON.stringify(actual.payload, null, 2);
    } else {
      renderIds(crearPayloadVacio());
      renderConflictos(null);
      $('#extVista').textContent = '{}';
    }
  }

  // ---------- Cargar archivos ----------
  async function procesarArchivos(lista) {
    const todos = [...lista];
    const jsons = todos.filter((f) => /\.json$/i.test(f.name));
    const htmls = todos.filter((f) => /\.(html?|xhtml)$/i.test(f.name));
    if (!jsons.length && !htmls.length) {
      mostrarEstado('Solo se aceptan archivos .html y .json.', 'aviso');
      return;
    }

    const total = { nueva: 0, igual: 0, conflicto: 0 };
    const fallidos = [];

    // 1. Los .json base primero, para fusionar los .html encima
    for (const jf of jsons) {
      try {
        const parsed = JSON.parse(await jf.text());
        // Un .json puede traer varios capítulos como lista
        for (const item of Array.isArray(parsed) ? parsed : [parsed]) incorporarJSON(item, jf.name, total);
      } catch {
        fallidos.push(jf.name);
      }
    }

    // 2. Los .html se fusionan en su capítulo (o crean uno nuevo)
    for (const hf of htmls) {
      const texto = await hf.text();
      const det = extraerMateriaYCap(new DOMParser().parseFromString(texto, 'text/html'), hf.name, htmls.length === 1);

      let destino = buscarRegistroDestino(det.materia, det.cap);
      if (!destino && htmls.length === 1 && registros.length === 1 && !det.materia && !det.cap) destino = registros[0];
      if (!destino) {
        destino = {
          fuentes: [],
          nombreSalida: construirNombreArchivo(det.materia, det.cap),
          payload: crearPayloadVacio(det.materia || null, det.cap ? parseInt(det.cap, 10) : null),
          conflictos: [],
        };
        registros.push(destino);
      }

      const conteo = fusionarHTML(destino, texto, hf.name);
      for (const k of Object.keys(total)) total[k] += conteo[k];
      destino.fuentes.push(hf.name);
    }

    const ultimo = registros[registros.length - 1];
    if (ultimo) {
      indice = registros.length - 1;
      registros.forEach(sincronizarRegistro);
      mostrarCampos(ultimo);
    }
    renderizar();

    const partes = [];
    if (total.nueva + total.igual + total.conflicto > 0) {
      partes.push(`${total.nueva} nuevas, ${total.igual} iguales, ${total.conflicto} distintas` + (total.conflicto ? ' (no se sobrescribieron, revísalas abajo).' : '.'));
    } else if (htmls.length && !fallidos.length) {
      partes.push('No se encontraron ejercicios con calculadoras o diagramas en los archivos.');
    }
    if (fallidos.length) partes.push(`No se pudieron leer como JSON: ${fallidos.join(', ')}.`);
    if (registros.length > 1) partes.push(`${registros.length} capítulos cargados (revisa la lista de abajo).`);
    if (partes.length) mostrarEstado(partes.join(' '), total.conflicto || fallidos.length || !total.nueva ? 'aviso' : 'ok');
  }

  // ---------- Base de datos ----------
  async function traerDeBase(materiaArg, capArg) {
    if (ocupado) return;
    const reg = registros[indice];
    const mat = limpiarSlug(materiaArg || $('#extMateria').value) || (reg ? limpiarSlug(reg.payload.materia) : '');
    const capRaw = (capArg !== undefined && capArg !== null && capArg !== '') ? capArg : ($('#extCap').value !== '' ? $('#extCap').value : (reg && reg.payload.capitulo !== null && reg.payload.capitulo !== undefined ? reg.payload.capitulo : ''));
    const cap = capRaw !== '' ? parseInt(capRaw, 10) : NaN;
    if (!mat || isNaN(cap)) {
      mostrarEstado('Escribe la materia y el capítulo para buscarlo en la base.', 'aviso');
      return;
    }

    ocupado = true;
    bloquear(true);
    mostrarEstado('Buscando en la base…');
    try {
      const r = await Api.obtener(TABLA, { materia: mat, capitulo: cap });
      const total = { nueva: 0, igual: 0, conflicto: 0 };
      const destino = incorporarJSON(r.fila.contenido, `Base:${mat}_${cap}`, total, { materia: mat, capitulo: cap });

      sincronizarRegistro(destino);
      indice = registros.indexOf(destino);
      mostrarCampos(destino);
      renderizar();

      const nIds = Object.keys(destino.payload.ejercicios).length;
      mostrarEstado(
        total.conflicto
          ? `${total.conflicto} variantes de la base son distintas a las que ya tenías (revísalas abajo).`
          : `Capítulo ${cap} de "${mat}" cargado desde la base: ${nIds} IDs.`,
        total.conflicto ? 'aviso' : 'ok',
      );
    } catch (e) {
      mostrarEstado(
        e.status === 404 ? `"${mat}", capítulo ${cap} todavía no existe en la base.` : e.message,
        'aviso',
      );
    } finally {
      ocupado = false;
      bloquear(false);
    }
  }

  /** Cantidad de variantes guardadas en la base que no están en `reg` (se perderían al subir). */
  async function variantesPerdidas(reg) {
    try {
      const r = await Api.obtener(TABLA, { materia: reg.payload.materia, capitulo: reg.payload.capitulo });
      const base = normalizarPayloadExistente(r.fila.contenido, '');
      let n = 0;
      for (const [id, ej] of Object.entries(base.ejercicios)) {
        for (const k of Object.keys(ej.enunciados)) {
          if (!reg.payload.ejercicios[id] || !reg.payload.ejercicios[id].enunciados[k]) n++;
        }
      }
      return n;
    } catch (e) {
      if (e.status === 404) return 0;
      throw e;
    }
  }

  async function subir(lista) {
    if (ocupado || !lista.length) return;
    ocupado = true;
    bloquear(true);
    try {
      const vistos = new Set();
      for (const reg of lista) {
        sincronizarRegistro(reg);
        const p = reg.payload;
        const clave = `${p.materia}#${p.capitulo}`;
        if (vistos.has(clave)) return mostrarEstado(`Hay dos capítulos cargados para ${p.materia}, capítulo ${p.capitulo}. Corrige uno antes de subir.`, 'aviso');
        vistos.add(clave);
        if (!p.materia || p.capitulo === null || p.capitulo === undefined) return mostrarEstado(`${reg.nombreSalida}: indica materia y capítulo.`, 'aviso');
        if (!Object.keys(p.ejercicios).length) return mostrarEstado(`${reg.nombreSalida}: no tiene ejercicios que subir.`, 'aviso');
        if (new Blob([JSON.stringify(p)]).size > MAX_BYTES) return mostrarEstado(`${reg.nombreSalida}: supera el tamaño máximo de 5,5 MB.`, 'aviso');
      }

      mostrarEstado('Comparando con la base…');
      const conflictos = lista.reduce((n, r) => n + (r.conflictos || []).length, 0);
      let perdidas = 0;
      for (const reg of lista) perdidas += await variantesPerdidas(reg);

      const avisos = [];
      if (perdidas) avisos.push(`La base tiene ${perdidas} variantes que no están aquí y se perderían (usa "Traer de la base" para conservarlas).`);
      if (conflictos) avisos.push(`Hay ${conflictos} variantes distintas sin resolver; se subirá la versión actual.`);
      if (avisos.length && !(await UI.confirmar(`${avisos.join(' ')} ¿Subir de todos modos?`, 'Subir'))) {
        return mostrarEstado('Subida cancelada.');
      }

      const hechos = [];
      const errores = [];
      for (const reg of lista) {
        try {
          const r = await Api.crear(TABLA, { contenido: reg.payload });
          hechos.push(`${r.fila.materia} capítulo ${r.fila.capitulo}`);
        } catch (e) {
          errores.push(`${reg.nombreSalida}: ${e.message}`);
        }
      }

      if (hechos.length) {
        UI.toast(hechos.length === 1 ? `Subido: ${hechos[0]}` : `${hechos.length} capítulos subidos`);
        Capitulos.cargar();
      }
      mostrarEstado(
        [hechos.length ? `Subido a la base: ${hechos.join(', ')}.` : '', ...errores].filter(Boolean).join(' '),
        errores.length ? 'aviso' : 'ok',
      );
    } catch (e) {
      mostrarEstado(e.message, 'aviso');
    } finally {
      ocupado = false;
      bloquear(false);
    }
  }

  // ---------- Descargas ----------
  function descargar(reg, nombrePersonalizado = '') {
    sincronizarRegistro(reg);
    const nombre = (nombrePersonalizado || reg.nombreSalida || 'recurso.json').trim();
    UI.descargar(nombre.toLowerCase().endsWith('.json') ? nombre : `${nombre}.json`, JSON.stringify(reg.payload, null, 2));
  }

  // ---------- API pública ----------
  function init() {
    const zona = $('#extDrop');
    const input = $('#extInput');

    zona.addEventListener('click', () => input.click());
    zona.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        input.click();
      }
    });
    ['dragenter', 'dragover'].forEach((ev) =>
      zona.addEventListener(ev, (e) => {
        e.preventDefault();
        zona.classList.add('activa');
      }),
    );
    ['dragleave', 'drop'].forEach((ev) =>
      zona.addEventListener(ev, (e) => {
        e.preventDefault();
        zona.classList.remove('activa');
      }),
    );
    zona.addEventListener('drop', (e) => {
      if (e.dataTransfer && e.dataTransfer.files) procesarArchivos(e.dataTransfer.files);
    });
    input.addEventListener('change', () => {
      if (input.files && input.files.length) procesarArchivos(input.files);
      input.value = '';
    });

    $('#extMateria').addEventListener('input', aplicarCampos);
    $('#extCap').addEventListener('input', aplicarCampos);

    $('#extSubir').addEventListener('click', () => registros[indice] && subir([registros[indice]]));
    $('#extSubirTodos').addEventListener('click', () => subir([...registros]));
    $('#extDescargar').addEventListener('click', () => registros[indice] && descargar(registros[indice], $('#extNombre').value));
    $('#extDescargarTodos').addEventListener('click', async () => {
      for (const reg of registros) {
        descargar(reg);
        await new Promise((r) => setTimeout(r, 180));
      }
    });
    $('#extTraer').addEventListener('click', () => traerDeBase());
    $('#extLimpiar').addEventListener('click', limpiar);

    $('#extSobrescribirTodos').addEventListener('click', () => {
      const reg = registros[indice];
      if (!reg) return;
      [...(reg.conflictos || [])].forEach((c) => sobrescribir(reg, c));
      mostrarEstado('Variantes sobrescritas.', 'ok');
      renderizar();
    });

    renderizar();
  }

  /** Lo usa la lista de capítulos: abre el extractor con ese capítulo ya cargado desde la base */
  function cargarDesdeBase(materia, capitulo) {
    document.querySelector('.nav-btn[data-panel="panelExtractor"]').click();
    $('#extMateria').value = materia;
    $('#extCap').value = String(capitulo);
    traerDeBase(materia, capitulo);
  }

  /** Deja todo en blanco: capítulos cargados, materia, capítulo, nombre, avisos y selector de archivos */
  function limpiar() {
    registros = [];
    indice = -1;
    $('#extMateria').value = '';
    $('#extCap').value = '';
    $('#extNombre').value = '';
    $('#extInput').value = '';
    mostrarEstado('');
    renderizar();
  }

  return { init, reiniciar: limpiar, cargarDesdeBase };
})();
