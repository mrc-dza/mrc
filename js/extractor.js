// Extractor y fusionador de calculadoras y diagramas.
// Lee páginas .html (y .json previos), arma el JSON de un capítulo y lo sube a la base.
const Extractor = (() => {
  const { $, el } = UI;
  const TABLA = 'capitulos_json';
  const MAX_BYTES = 5.5 * 1024 * 1024; // el backend acepta 6 MB por petición

  let registros = [];
  let indice = -1;
  let ocupado = false;
  let tabActiva = 'ids';

  const sinTildes = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const limpiarSlug = (s) => sinTildes(s || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  const mismoContenido = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function parseCap(val) {
    if (val === null || val === undefined || val === '') return null;
    const n = Number.parseInt(String(val).trim(), 10);
    return Number.isInteger(n) && n >= 0 ? n : null;
  }

  function claveVariante(n) {
    const v = parseCap(n);
    return v === null ? 'default' : String(v);
  }

  function ordenarVariantes(keys) {
    return [...new Set(keys)].sort((a, b) => {
      if (a === 'default') return 1;
      if (b === 'default') return -1;
      return Number(a) - Number(b);
    });
  }

  function construirNombreArchivo(materia, cap) {
    const c = parseCap(cap);
    return `${limpiarSlug(materia) || 'materia'}_${c !== null ? c : '0'}.json`;
  }

  function extraerMateriaYCap(doc, nombreArchivo, usarCampos = true) {
    let materia = '';
    let cap = null;

    const fuentes = [
      ...[...doc.querySelectorAll('script[src]')].map((e) => e.getAttribute('src') || ''),
      ...[...doc.querySelectorAll('base[href]')].map((e) => e.getAttribute('href') || ''),
      nombreArchivo || '',
    ];
    for (const src of fuentes) {
      const m = src.match(/materias\/([a-zA-Z0-9_-]+)\/capitulos\/capitulo(\d+)/i);
      if (m) {
        materia = materia || limpiarSlug(m[1]);
        cap = cap ?? parseCap(m[2]);
        break;
      }
    }

    if (!materia) {
      const m = (nombreArchivo || '').match(/^([a-zA-Z0-9_-]+?)[_\-\s]*(?:cap(?:itulo)?[_\-\s]*)?\d+\.(?:html?|json)$/i);
      if (m && !/^cap(?:itulo)?$/i.test(m[1])) materia = limpiarSlug(m[1]);
    }

    if (cap === null) {
      const mTitulo = sinTildes(doc.title || '').match(/capitulo\s*(\d+)/i);
      const mArchivo = (nombreArchivo || '').match(/(?:cap(?:itulo)?[_\-\s]*)?(\d+)\.(?:html?|json)$/i);
      cap = parseCap((mTitulo && mTitulo[1]) || (mArchivo && mArchivo[1]));
    }

    return {
      materia: materia || (usarCampos ? limpiarSlug($('#extMateria').value) : ''),
      cap: cap !== null ? cap : (usarCampos ? parseCap($('#extCap').value) : null),
    };
  }

  function textoInstruccion(nodo) {
    const c = nodo.cloneNode(true);
    c.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
    c.querySelectorAll('p, div').forEach((b) => b.append('\n'));
    return c.textContent.replace(/\u200B/g, '').replace(/^\n+|\n+$/g, '');
  }

  function extraerModeloGoJS(texto) {
    if (!texto) return null;
    const re = /\{\s*"class"\s*:\s*"go\.GraphLinksModel"/g;
    let ini = -1;
    let m;
    while ((m = re.exec(texto)) !== null) ini = m.index;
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

  function crearPayloadVacio(materia = null, capitulo = null) {
    return {
      materia: materia || null,
      capitulo: parseCap(capitulo),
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
      raw ? parseCap(raw.capitulo) : null,
    );

    if (!payload.materia || payload.capitulo === null) {
      const m = (nombreArchivo || '').match(/^([a-zA-Z0-9_-]+?)(?:_|[-_]?cap)(\d+)\.json$/i);
      if (m) {
        if (!payload.materia) payload.materia = limpiarSlug(m[1]);
        if (payload.capitulo === null) payload.capitulo = parseCap(m[2]);
      }
    }

    const srcEj = raw && raw.ejercicios && typeof raw.ejercicios === 'object' ? raw.ejercicios : {};
    for (const [id, info] of Object.entries(srcEj)) {
      if (!info || typeof info !== 'object') continue;
      const norm = {};

      if (info.enunciados && typeof info.enunciados === 'object') {
        for (const [kVar, calcs] of Object.entries(info.enunciados)) {
          if (Array.isArray(calcs) && calcs.length > 0) norm[claveVariante(kVar === 'default' ? null : kVar)] = calcs;
        }
      }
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

  function fusionarHTML(reg, doc, det, nombreArchivo) {
    const payload = reg.payload;
    const conteo = { nueva: 0, igual: 0, conflicto: 0 };

    if (!payload.materia && det.materia) payload.materia = det.materia;
    if (payload.capitulo === null && det.cap !== null) payload.capitulo = det.cap;

    for (const ej of doc.querySelectorAll('div.ejercicio[id]')) {
      const calcs = extraerCalculadoras(ej);
      if (calcs.length === 0) continue;
      const num = parseCap(ej.getAttribute('enunciado'));
      conteo[aplicarEnunciado(reg, ej.id, claveVariante(num), calcs, nombreArchivo)]++;
    }

    recalcularResumen(payload);
    return conteo;
  }

  function buscarRegistroDestino(materia, cap) {
    const mat = limpiarSlug(materia);
    const num = parseCap(cap);
    if (!mat || num === null) return null;
    return registros.find((r) => limpiarSlug(r.payload.materia || '') === mat && r.payload.capitulo === num) || null;
  }

  function incorporarJSON(parsed, nombre, total, porDefecto = {}) {
    const payload = normalizarPayloadExistente(parsed, nombre);
    if (!payload.materia && porDefecto.materia) payload.materia = porDefecto.materia;
    if (payload.capitulo === null && porDefecto.capitulo !== undefined && porDefecto.capitulo !== null) {
      payload.capitulo = parseCap(porDefecto.capitulo);
    }

    let destino = buscarRegistroDestino(payload.materia, payload.capitulo);
    if (!destino) {
      destino = {
        fuentes: [nombre],
        nombreSalida: construirNombreArchivo(payload.materia, payload.capitulo),
        nombreManual: false,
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

  function sincronizarRegistro(reg) {
    recalcularResumen(reg.payload);
    if (!reg.nombreManual) reg.nombreSalida = construirNombreArchivo(reg.payload.materia, reg.payload.capitulo);
  }

  function mostrarCampos(reg) {
    $('#extMateria').value = reg ? reg.payload.materia || '' : '';
    $('#extCap').value = reg && reg.payload.capitulo !== null ? String(reg.payload.capitulo) : '';
    $('#extNombre').value = reg ? reg.nombreSalida : '';
  }

  const actualizarVistaDebounced = UI.debounce(() => {
    const actual = registros[indice];
    if (tabActiva === 'json') {
      $('#extVista').textContent = actual ? JSON.stringify(actual.payload, null, 2) : '{}';
    }
  }, 180);

  function aplicarCampos() {
    const reg = registros[indice];
    if (!reg) return;
    reg.payload.materia = limpiarSlug($('#extMateria').value) || null;
    reg.payload.capitulo = parseCap($('#extCap').value);
    sincronizarRegistro(reg);
    if (!reg.nombreManual) $('#extNombre').value = reg.nombreSalida;
    renderLista();
    actualizarVistaDebounced();
  }

  function cambiarTab(nombre) {
    tabActiva = nombre;
    document.querySelectorAll('#extTabs .tab-btn').forEach((b) => {
      const on = b.dataset.tab === nombre;
      b.classList.toggle('activo', on);
      b.setAttribute('aria-selected', String(on));
    });
    $('#extTabIds').hidden = nombre !== 'ids';
    $('#extTabConflictos').hidden = nombre !== 'conflictos';
    $('#extTabJson').hidden = nombre !== 'json';
    if (nombre === 'json') {
      const actual = registros[indice];
      $('#extVista').textContent = actual ? JSON.stringify(actual.payload, null, 2) : '{}';
    }
  }

  function mostrarEstado(texto, tipo = '') {
    const p = $('#extEstado');
    p.textContent = texto;
    p.hidden = !texto;
    p.className = `estado${tipo ? ` ${tipo}` : ''}`;
  }

  function actualizarBotones() {
    const hay = registros.length > 0;
    const varios = registros.length >= 2;
    $('#extSubir').disabled = !hay;
    $('#extDescargar').disabled = !hay;
    $('#extSubirTodos').hidden = !varios;
    $('#extDescargarTodos').hidden = !varios;
    $('#extSubirTodos').disabled = !varios;
    $('#extDescargarTodos').disabled = !varios;
  }

  function bloquear(valor) {
    document.querySelectorAll('#extAcciones button').forEach((b) => (b.disabled = valor));
    if (!valor) actualizarBotones();
  }

  function renderIds(payload) {
    const ids = payload.resumen ? payload.resumen.ids_ejercicios : [];
    $('#extNIds').textContent = ids.length;
    $('#extSinIds').hidden = ids.length > 0;
    $('#extGridIds').replaceChildren(
      ...ids.map((id) =>
        el('div', { class: 'chip' },
          el('span', { class: 'chip-id' }, `ID ${id}`),
          el('span', { class: 'chip-vars' }, `Var: ${payload.ejercicios[id].variantes_guardadas.join(', ')}`),
        ),
      ),
    );
  }

  function renderConflictos(reg) {
    const lista = reg ? reg.conflictos || [] : [];
    const badge = $('#extNConf');
    badge.textContent = lista.length;
    badge.hidden = !lista.length;
    $('#extConfAcciones').hidden = !lista.length;
    $('#extSinConf').hidden = lista.length > 0;

    $('#extListaConflictos').replaceChildren(
      ...lista.map((c) =>
        el('div', { class: 'conflicto' },
          el('span', {}, `${c.id} · var ${c.variante} (${c.fuente})`),
          el('button', { class: 'btn sec mini', type: 'button', onclick: () => { sobrescribir(reg, c); renderizar(); } }, 'Sobrescribir'),
        ),
      ),
    );
  }

  function quitarRegistro(i) {
    registros.splice(i, 1);
    if (!registros.length) {
      indice = -1;
      mostrarCampos(null);
    } else {
      indice = Math.min(indice, registros.length - 1);
      mostrarCampos(registros[indice]);
    }
    renderizar();
  }

  function renderLista() {
    $('#extArchivos').replaceChildren(
      ...registros.map((reg, i) => {
        const p = reg.payload;
        const listo = Boolean(p.materia) && p.capitulo !== null;
        const etiqueta = listo ? `${p.materia} · cap. ${p.capitulo}` : 'Sin materia o capítulo';
        const nConf = (reg.conflictos || []).length;
        return el('li', {
          class: i === indice ? 'archivo activo' : 'archivo',
          onclick: () => {
            if (indice === i) return;
            indice = i;
            mostrarCampos(reg);
            renderizar();
          },
        },
          el('div', { class: 'archivo-meta' },
            el('span', { class: 'archivo-nombre' }, `${etiqueta} (${reg.nombreSalida})`),
            el('span', { class: 'suave archivo-det' },
              `${Object.keys(p.ejercicios).length} IDs · ${contarCalculadoras(p)} elem. `,
              listo ? el('span', { class: 'ok-texto' }, 'Listo.') : el('span', { class: 'aviso-texto' }, 'Falta materia/cap.'),
              nConf ? el('span', { class: 'aviso-texto' }, ` · ${nConf} conf.`) : null,
            ),
          ),
          el('div', { class: 'acciones' },
            el('button', { class: 'btn sec mini', type: 'button', onclick: (e) => { e.stopPropagation(); descargar(reg); } }, 'JSON'),
            el('button', { class: 'btn mini', type: 'button', onclick: (e) => { e.stopPropagation(); subir([reg]); } }, 'Subir'),
            el('button', { class: 'btn sec mini peligro-texto', type: 'button', 'aria-label': 'Quitar', onclick: (e) => { e.stopPropagation(); quitarRegistro(i); } }, '×'),
          ),
        );
      }),
    );
  }

  function renderizar() {
    renderLista();
    actualizarBotones();

    if (registros.length) {
      if (indice < 0 || indice >= registros.length) indice = 0;
      const actual = registros[indice];
      renderIds(actual.payload);
      renderConflictos(actual);
      if (tabActiva === 'json') $('#extVista').textContent = JSON.stringify(actual.payload, null, 2);
    } else {
      renderIds(crearPayloadVacio());
      renderConflictos(null);
      $('#extVista').textContent = '{}';
    }
  }

  async function procesarArchivos(lista) {
    const jsons = lista.filter((f) => /\.json$/i.test(f.name));
    const htmls = lista.filter((f) => /\.(html?|xhtml)$/i.test(f.name));
    if (!jsons.length && !htmls.length) {
      mostrarEstado('Solo se aceptan archivos .html y .json.', 'aviso');
      return;
    }

    const total = { nueva: 0, igual: 0, conflicto: 0 };
    const fallidos = [];
    const parser = new DOMParser();

    for (const jf of jsons) {
      try {
        const parsed = JSON.parse(await jf.text());
        for (const item of Array.isArray(parsed) ? parsed : [parsed]) incorporarJSON(item, jf.name, total);
      } catch {
        fallidos.push(jf.name);
      }
    }

    for (const hf of htmls) {
      const doc = parser.parseFromString(await hf.text(), 'text/html');
      const det = extraerMateriaYCap(doc, hf.name, htmls.length === 1);

      let destino = buscarRegistroDestino(det.materia, det.cap);
      if (!destino && htmls.length === 1 && registros.length === 1 && !det.materia && det.cap === null) destino = registros[0];
      if (!destino) {
        destino = {
          fuentes: [],
          nombreSalida: construirNombreArchivo(det.materia, det.cap),
          nombreManual: false,
          payload: crearPayloadVacio(det.materia || null, det.cap),
          conflictos: [],
        };
        registros.push(destino);
      }

      const conteo = fusionarHTML(destino, doc, det, hf.name);
      for (const k of Object.keys(total)) total[k] += conteo[k];
      destino.fuentes.push(hf.name);
    }

    const ultimo = registros[registros.length - 1];
    if (ultimo) {
      indice = registros.length - 1;
      registros.forEach(sincronizarRegistro);
      mostrarCampos(ultimo);
    }
    if (total.conflicto > 0) cambiarTab('conflictos');
    renderizar();

    const partes = [];
    if (total.nueva + total.igual + total.conflicto > 0) {
      partes.push(
        `${total.nueva} nuevas, ${total.igual} iguales, ${total.conflicto} distintas` +
        (total.conflicto ? ' (revisa Conflictos).' : '.'),
      );
    } else if (htmls.length && !fallidos.length) {
      partes.push('No se encontraron ejercicios con calculadoras o diagramas.');
    }
    if (fallidos.length) partes.push(`JSON inválido: ${fallidos.join(', ')}.`);
    if (registros.length > 1) partes.push(`${registros.length} capítulos cargados.`);
    if (partes.length) mostrarEstado(partes.join(' '), total.conflicto || fallidos.length || !total.nueva ? 'aviso' : 'ok');
  }

  async function traerDeBase(materiaArg, capArg) {
    if (ocupado) return;
    const reg = registros[indice];
    const mat = limpiarSlug(materiaArg || $('#extMateria').value) || (reg ? limpiarSlug(reg.payload.materia) : '');
    const cap = parseCap(capArg) ?? parseCap($('#extCap').value) ?? (reg ? reg.payload.capitulo : null);
    if (!mat || cap === null) {
      mostrarEstado('Escribe materia y capítulo para buscar en la base.', 'aviso');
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
      if (total.conflicto > 0) cambiarTab('conflictos');
      renderizar();

      const nIds = Object.keys(destino.payload.ejercicios).length;
      mostrarEstado(
        total.conflicto
          ? `${total.conflicto} variantes distintas a las tuyas (revisa Conflictos).`
          : `Cargado "${mat}" cap. ${cap}: ${nIds} IDs.`,
        total.conflicto ? 'aviso' : 'ok',
      );
    } catch (e) {
      mostrarEstado(
        e.status === 404 ? `"${mat}", capítulo ${cap} no existe en la base.` : e.message,
        'aviso',
      );
    } finally {
      ocupado = false;
      bloquear(false);
    }
  }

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
        if (!p.materia || p.capitulo === null) return mostrarEstado(`${reg.nombreSalida}: indica materia y capítulo.`, 'aviso');
        const clave = `${p.materia}#${p.capitulo}`;
        if (vistos.has(clave)) return mostrarEstado(`Hay dos capítulos cargados para ${p.materia}, cap. ${p.capitulo}.`, 'aviso');
        vistos.add(clave);
        if (!Object.keys(p.ejercicios).length) return mostrarEstado(`${reg.nombreSalida}: no tiene ejercicios que subir.`, 'aviso');
        if (new Blob([JSON.stringify(p)]).size > MAX_BYTES) return mostrarEstado(`${reg.nombreSalida}: supera el límite de 5,5 MB.`, 'aviso');
      }

      mostrarEstado('Comparando con la base…');
      const conflictos = lista.reduce((n, r) => n + (r.conflictos || []).length, 0);
      const perdidas = (await Promise.all(lista.map(variantesPerdidas))).reduce((a, b) => a + b, 0);

      const avisos = [];
      if (perdidas) avisos.push(`La base tiene ${perdidas} variantes que no están aquí y se perderían.`);
      if (conflictos) avisos.push(`Hay ${conflictos} variantes distintas sin resolver; se subirá la versión actual.`);
      if (avisos.length && !(await UI.confirmar(`${avisos.join(' ')} ¿Subir de todos modos?`, 'Subir', { peligro: false }))) {
        return mostrarEstado('Subida cancelada.');
      }

      const hechos = [];
      const errores = [];
      for (const reg of lista) {
        try {
          const r = await Api.crear(TABLA, { contenido: reg.payload });
          hechos.push(`${r.fila.materia} cap. ${r.fila.capitulo}`);
        } catch (e) {
          errores.push(`${reg.nombreSalida}: ${e.message}`);
        }
      }

      if (hechos.length) {
        Permisos.invalidarCatalogo();
        UI.toast(hechos.length === 1 ? `Subido: ${hechos[0]}` : `${hechos.length} capítulos subidos`);
        Capitulos.cargar();
      }
      mostrarEstado(
        [hechos.length ? `Subido: ${hechos.join(', ')}.` : '', ...errores].filter(Boolean).join(' '),
        errores.length ? 'aviso' : 'ok',
      );
    } catch (e) {
      mostrarEstado(e.message, 'aviso');
    } finally {
      ocupado = false;
      bloquear(false);
    }
  }

  function nombreSeguro(nombre) {
    const limpio = (nombre || 'recurso.json').trim();
    return limpio.toLowerCase().endsWith('.json') ? limpio : `${limpio}.json`;
  }

  function descargar(reg) {
    sincronizarRegistro(reg);
    UI.descargar(nombreSeguro(reg.nombreSalida), JSON.stringify(reg.payload, null, 2));
  }

  async function descargarTodos() {
    for (const reg of registros) {
      descargar(reg);
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  function init() {
    UI.activarDrop($('#extDrop'), $('#extInput'), procesarArchivos);

    $('#extMateria').addEventListener('input', aplicarCampos);
    $('#extCap').addEventListener('input', aplicarCampos);
    $('#extNombre').addEventListener('input', (e) => {
      const reg = registros[indice];
      if (!reg) return;
      const v = e.target.value.trim();
      reg.nombreManual = v.length > 0;
      reg.nombreSalida = v || construirNombreArchivo(reg.payload.materia, reg.payload.capitulo);
      renderLista();
    });

    document.querySelectorAll('#extTabs .tab-btn').forEach((b) =>
      b.addEventListener('click', () => cambiarTab(b.dataset.tab)),
    );

    $('#extCopiarJson').addEventListener('click', async () => {
      const actual = registros[indice];
      if (!actual) return;
      try {
        await navigator.clipboard.writeText(JSON.stringify(actual.payload, null, 2));
        UI.toast('JSON copiado');
      } catch {
        UI.toast('No se pudo copiar el JSON.', 'error');
      }
    });

    $('#extSubir').addEventListener('click', () => registros[indice] && subir([registros[indice]]));
    $('#extSubirTodos').addEventListener('click', () => subir([...registros]));
    $('#extDescargar').addEventListener('click', () => registros[indice] && descargar(registros[indice]));
    $('#extDescargarTodos').addEventListener('click', descargarTodos);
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

  function cargarDesdeBase(materia, capitulo) {
    document.querySelector('.nav-btn[data-panel="panelExtractor"]').click();
    $('#extMateria').value = materia;
    $('#extCap').value = String(capitulo);
    traerDeBase(materia, capitulo);
  }

  function limpiar() {
    registros = [];
    indice = -1;
    $('#extMateria').value = '';
    $('#extCap').value = '';
    $('#extNombre').value = '';
    $('#extInput').value = '';
    mostrarEstado('');
    cambiarTab('ids');
    renderizar();
  }

  const tieneCambios = () => registros.length > 0;

  return { init, reiniciar: limpiar, cargarDesdeBase, tieneCambios };
})();
