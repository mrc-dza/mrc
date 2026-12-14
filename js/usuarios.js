const Usuarios = (() => {
  const { $, el } = UI;
  const TABLA = 'usuarios_acceso';
  const estado = { pagina: 1, porPagina: 25, buscar: '', rol: '', orden: 'id', direccion: 'asc', total: 0 };
  let peticion = 0;
  let editando = null;
  let datosCreados = '';
  let selNuevo = null;
  let selEditar = null;

  function estadoDe(u) {
    const ahora = Date.now();
    if (u.bloqueado_hasta && Date.parse(u.bloqueado_hasta) > ahora) return ['Bloqueado', 'peligro'];
    if (!u.activo) return ['Inactivo', 'aviso'];
    if (u.vence_en && Date.parse(u.vence_en) <= ahora) return ['Vencido', 'aviso'];
    return ['Activo', 'ok'];
  }

  function generarClave(n = 10) {
    const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const r = crypto.getRandomValues(new Uint32Array(n));
    return Array.from(r, (x) => abc[x % abc.length]).join('');
  }

  function celdaAcceso(u) {
    const texto = Permisos.resumen(u.rol, u.permisos);
    const sin = texto === 'Sin acceso';
    return el('td', { class: 'celda-acceso', title: texto }, el('span', { class: sin ? 'aviso-texto' : '' }, texto));
  }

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
        filtros: estado.rol ? { rol: estado.rol } : undefined,
      });
      if (id !== peticion) return;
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
    const tbody = $('#tbodyUsuarios');
    if (!filas.length) {
      const msg = estado.buscar || estado.rol ? 'Ningún usuario coincide con el filtro.' : 'Aún no hay usuarios. Pulsa + para crear el primero.';
      tbody.replaceChildren(el('tr', {}, el('td', { class: 'vacio', colSpan: 7 }, msg)));
    } else {
      tbody.replaceChildren(
        ...filas.map((u) => {
          const [texto, clase] = estadoDe(u);
          const esYo = u.usuario === Api.cred?.usuario;
          return el('tr', {},
            el('td', {}, u.id),
            el('td', {}, u.usuario, esYo ? el('span', { class: 'suave' }, ' (tú)') : null),
            el('td', {}, u.rol),
            el('td', {}, el('span', { class: `insignia ${clase}` }, texto)),
            el('td', {}, u.vence_en ? UI.fecha(u.vence_en) : 'Sin límite'),
            celdaAcceso(u),
            el('td', {},
              el('div', { class: 'acciones' },
                el('button', { class: 'btn mini', type: 'button', onclick: () => abrirEditar(u) }, 'Editar'),
                el('button', { class: 'btn sec mini peligro-texto', type: 'button', onclick: () => eliminar(u) }, 'Eliminar'),
              ),
            ),
          );
        }),
      );
    }
    UI.paginador($('#pagUsuarios'), estado, (p) => {
      estado.pagina = p;
      cargar();
    });
  }

  // ---------- Crear ----------
  async function abrirNuevo() {
    $('#avisoCreado').hidden = true;
    $('#formUsuario').reset();
    selNuevo.alCambiarRol('usuario');
    selNuevo.limpiar();
    $('#dlgNuevo').showModal();
    $('#nuevoUsuario').focus();
    try {
      await Permisos.cargarCatalogo();
      selNuevo.repintar();
    } catch (err) {
      UI.toast(`No se pudo leer la lista de capítulos: ${err.message}`, 'error');
    }
  }

  async function crear(e) {
    e.preventDefault();
    const usuario = $('#nuevoUsuario').value.trim();
    const password = $('#nuevoPassword').value;
    const rol = $('#nuevoRol').value;
    const venceEn = UI.deLocal($('#nuevoVence').value);
    const permisos = rol === 'admin' ? null : selNuevo.valor();

    if (rol !== 'admin' && selNuevo.vacio()) {
      const ok = await UI.confirmar('No marcaste ningún capítulo: este usuario no podrá abrir ninguno. ¿Crearlo igual?', 'Crear');
      if (!ok) return;
    }
    try {
      await Api.crear(TABLA, { usuario, password, rol, vence_en: venceEn, permisos });
      datosCreados = `Usuario: ${usuario}\nContraseña: ${password}`;
      $('#avisoTexto').textContent = `Usuario creado. Usuario: ${usuario}. Contraseña: ${password}. No se podrá ver de nuevo.`;
      $('#avisoCreado').hidden = false;
      $('#formUsuario').reset();
      selNuevo.alCambiarRol('usuario');
      selNuevo.limpiar();
      $('#dlgNuevo').close();
      UI.toast('Usuario creado');
      estado.pagina = 1;
      cargar();
    } catch (err) {
      UI.toast(err.message, 'error');
    }
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(datosCreados);
      UI.toast('Datos copiados');
    } catch {
      UI.toast('No se pudo copiar. Selecciona el texto manualmente.', 'error');
    }
  }

  // ---------- Editar ----------
  async function abrirEditar(u) {
    editando = u;
    $('#usuTitulo').textContent = `Editar a ${u.usuario}`;
    $('#usuNombre').value = u.usuario;
    $('#usuClave').value = '';
    $('#usuRol').value = u.rol;
    $('#usuActivo').value = String(!!u.activo);
    $('#usuVence').value = UI.aLocal(u.vence_en);
    $('#usuDesbloquear').checked = false;
    $('#usuDesbloquearFila').hidden = !((u.intentos_fallidos ?? 0) > 0 || u.bloqueado_hasta);
    $('#usuError').hidden = true;
    selEditar.alCambiarRol(u.rol);
    selEditar.poner(u.permisos);
    $('#dlgUsuario').showModal();
    // Refresca el catálogo por si se subieron capítulos nuevos desde la última vez
    try {
      await Permisos.cargarCatalogo();
      if (editando === u) selEditar.repintar();
    } catch (err) {
      UI.toast(`No se pudo actualizar la lista de capítulos: ${err.message}`, 'error');
    }
  }

  function errorEditar(msg) {
    const p = $('#usuError');
    p.textContent = msg;
    p.hidden = false;
  }

  async function guardar(e) {
    e.preventDefault();
    const nombre = $('#usuNombre').value.trim();
    const clave = $('#usuClave').value;
    if (!nombre) return errorEditar('El usuario no puede estar vacío.');
    if (clave && clave.length < 6) return errorEditar('La contraseña debe tener al menos 6 caracteres.');

    const datos = {
      usuario: nombre,
      rol: $('#usuRol').value,
      activo: $('#usuActivo').value === 'true',
      vence_en: UI.deLocal($('#usuVence').value),
    };
    if (clave) datos.password = clave;
    if ($('#usuDesbloquear').checked) datos.desbloquear = true;
    // Admin: los permisos no aplican, se dejan como estaban
    if (datos.rol !== 'admin') {
      if (selEditar.vacio()) {
        const ok = await UI.confirmar('No hay ningún capítulo marcado: este usuario no podrá abrir ninguno. ¿Guardar igual?', 'Guardar');
        if (!ok) return;
      }
      datos.permisos = selEditar.valor();
    }

    try {
      await Api.editar(TABLA, { id: editando.id }, datos);
      // Si te editas a ti mismo, actualiza las credenciales en memoria para no perder la sesión
      if (editando.usuario === Api.cred?.usuario) {
        if (clave) Api.cred.password = clave;
        if (nombre !== editando.usuario) Api.cred.usuario = nombre;
        $('#sesionUsuario').textContent = `Sesión: ${Api.cred.usuario}`;
      }
      $('#dlgUsuario').close();
      UI.toast('Usuario guardado');
      cargar();
    } catch (err) {
      errorEditar(err.message);
    }
  }

  // ---------- Eliminar ----------
  async function eliminar(u) {
    const ok = await UI.confirmar(`¿Eliminar al usuario "${u.usuario}"? Esta acción no se puede deshacer.`);
    if (!ok) return;
    try {
      await Api.eliminar(TABLA, { id: u.id });
      UI.toast('Usuario eliminado');
      cargar();
    } catch (err) {
      UI.toast(err.message, 'error');
    }
  }

  // ---------- Inicio ----------
  function init() {
    selNuevo = Permisos.crearSelector($('#nuevoPermisos'));
    selEditar = Permisos.crearSelector($('#usuPermisos'));
    selNuevo.poner(null);
    selEditar.poner(null);
    $('#nuevoRol').addEventListener('change', (e) => selNuevo.alCambiarRol(e.target.value));
    $('#usuRol').addEventListener('change', (e) => selEditar.alCambiarRol(e.target.value));

    $('#btnNuevoUsuario').addEventListener('click', abrirNuevo);
    $('#nuevoCerrar').addEventListener('click', () => $('#dlgNuevo').close());
    $('#nuevoCancelar').addEventListener('click', () => $('#dlgNuevo').close());
    $('#formUsuario').addEventListener('submit', crear);
    $('#btnGenerar').addEventListener('click', () => ($('#nuevoPassword').value = generarClave()));
    $('#btnCopiar').addEventListener('click', copiar);

    $('#usuBuscar').addEventListener('input', UI.debounce((e) => {
      estado.buscar = e.target.value.trim();
      estado.pagina = 1;
      cargar();
    }));
    $('#usuFiltroRol').addEventListener('change', (e) => {
      estado.rol = e.target.value;
      estado.pagina = 1;
      cargar();
    });
    $('#usuRecargar').addEventListener('click', cargar);
    UI.activarOrden($('#usuHead'), estado, cargar);

    $('#formEditar').addEventListener('submit', guardar);
    $('#usuCerrar').addEventListener('click', () => $('#dlgUsuario').close());
  }

  /** Al entrar a la sección: refresca el catálogo de capítulos para los selectores. */
  async function alEntrar() {
    try {
      await Permisos.cargarCatalogo();
      selNuevo.repintar();
    } catch (err) {
      UI.toast(`No se pudo leer la lista de capítulos: ${err.message}`, 'error');
    }
  }

  function reiniciar() {
    datosCreados = '';
    editando = null;
    $('#avisoCreado').hidden = true;
    $('#avisoTexto').textContent = '';
    $('#formUsuario').reset();
    $('#tbodyUsuarios').replaceChildren();
    $('#usuBuscar').value = '';
    $('#usuFiltroRol').value = '';
    selNuevo.alCambiarRol('usuario');
    selNuevo.limpiar();
    Object.assign(estado, { pagina: 1, buscar: '', rol: '', total: 0 });
  }

  return { init, cargar, reiniciar, alEntrar };
})();
