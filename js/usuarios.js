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
    return el('td', { class: 'celda-acceso', title: texto },
      el('span', { class: sin ? 'aviso-texto' : '' }, texto),
    );
  }

  async function cargar() {
    const id = ++peticion;
    const tbody = $('#tbodyUsuarios');
    if (!tbody.children.length) {
      tbody.replaceChildren(el('tr', {}, el('td', { class: 'vacio', colSpan: 7 }, 'Cargando usuarios…')));
    }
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
      const badge = $('#usuTotal');
      badge.textContent = r.total;
      badge.hidden = false;
      if (!$('#panelUsuarios').hidden) {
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
    const tbody = $('#tbodyUsuarios');
    if (!filas.length) {
      const msg = estado.buscar || estado.rol
        ? 'Ningún usuario coincide con el filtro.'
        : 'Aún no hay usuarios. Pulsa "Nuevo" para crear el primero.';
      tbody.replaceChildren(el('tr', {}, el('td', { class: 'vacio', colSpan: 7 }, msg)));
    } else {
      tbody.replaceChildren(
        ...filas.map((u) => {
          const [texto, clase] = estadoDe(u);
          const esYo = (Api.sesion?.id > 0 && u.id === Api.sesion.id) || u.usuario === Api.sesion?.usuario;
          return el('tr', {},
            el('td', { class: 'u-id' }, u.id),
            el('td', { class: 'u-nom' }, el('strong', {}, u.usuario), esYo ? el('span', { class: 'suave' }, ' (tú)') : null),
            el('td', { class: 'u-rol' }, u.rol),
            el('td', { class: 'u-est' }, el('span', { class: `insignia ${clase}` }, texto)),
            el('td', { class: 'u-vence' }, u.vence_en ? UI.fecha(u.vence_en) : 'Sin límite'),
            celdaAcceso(u),
            el('td', { class: 'celda-acciones' },
              el('div', { class: 'acciones' },
                el('button', { class: 'btn mini', type: 'button', onclick: () => abrirEditar(u) }, 'Editar'),
                !esYo
                  ? el('button', { class: 'btn sec mini peligro-texto', type: 'button', onclick: (e) => UI.conCarga(e.currentTarget, () => eliminar(u)) }, 'Eliminar')
                  : null,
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
      const ok = await UI.confirmar(
        'No marcaste ningún capítulo: este usuario no podrá abrir ninguno. ¿Crearlo igual?',
        'Crear',
        { peligro: false },
      );
      if (!ok) return;
    }

    await UI.conCarga($('#nuevoSubmit'), async () => {
      try {
        await Api.crear(TABLA, { usuario, password, rol, vence_en: venceEn, permisos });
        datosCreados = `Usuario: ${usuario}\nContraseña: ${password}`;
        $('#avisoTexto').textContent = `Creado · ${usuario} / ${password} (no se volverá a mostrar)`;
        $('#avisoCreado').hidden = false;
        $('#formUsuario').reset();
        selNuevo.alCambiarRol('usuario');
        selNuevo.limpiar();
        $('#dlgNuevo').close();
        UI.toast('Usuario creado');
        estado.pagina = 1;
        await cargar();
      } catch (err) {
        UI.toast(err.message, 'error');
      }
    }, 'Creando…');
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(datosCreados);
      UI.toast('Datos copiados');
    } catch {
      UI.toast('No se pudo copiar. Selecciona el texto manualmente.', 'error');
    }
  }

  async function abrirEditar(u) {
    editando = u;
    const esYo = (Api.sesion?.id > 0 && u.id === Api.sesion.id) || u.usuario === Api.sesion?.usuario;
    $('#usuTitulo').textContent = `Editar a ${u.usuario}`;
    $('#usuNombre').value = u.usuario;
    $('#usuClave').value = '';
    $('#usuRol').value = u.rol;
    $('#usuActivo').value = String(!!u.activo);
    $('#usuRol').disabled = esYo;
    $('#usuActivo').disabled = esYo;
    $('#usuSelfNota').hidden = !esYo;
    $('#usuVence').value = UI.aLocal(u.vence_en);
    $('#usuDesbloquear').checked = false;
    $('#usuDesbloquearFila').hidden = !((u.intentos_fallidos ?? 0) > 0 || u.bloqueado_hasta);
    $('#usuError').hidden = true;
    selEditar.alCambiarRol(u.rol);
    selEditar.poner(u.permisos);
    $('#dlgUsuario').showModal();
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
    const esYo = (Api.sesion?.id > 0 && editando.id === Api.sesion.id) || editando.usuario === Api.sesion?.usuario;
    const nombre = $('#usuNombre').value.trim();
    const clave = $('#usuClave').value;
    if (!nombre) return errorEditar('El usuario no puede estar vacío.');
    if (clave && clave.length < 6) return errorEditar('La contraseña debe tener al menos 6 caracteres.');

    const rol = esYo ? 'admin' : $('#usuRol').value;
    const activo = esYo ? true : $('#usuActivo').value === 'true';
    const datos = {
      usuario: nombre,
      rol,
      activo,
      vence_en: UI.deLocal($('#usuVence').value),
    };
    if (clave) datos.password = clave;
    if ($('#usuDesbloquear').checked) datos.desbloquear = true;

    if (datos.rol !== 'admin') {
      if (selEditar.vacio()) {
        const ok = await UI.confirmar(
          'No hay ningún capítulo marcado: este usuario no podrá abrir ninguno. ¿Guardar igual?',
          'Guardar',
          { peligro: false },
        );
        if (!ok) return;
      }
      datos.permisos = selEditar.valor();
    }

    await UI.conCarga($('#usuSubmit'), async () => {
      try {
        const res = await Api.editar(TABLA, { id: editando.id }, datos);
        if (esYo) {
          const upd = { usuario: nombre };
          if (res.nuevo_token) upd.token = res.nuevo_token;
          Api.actualizarSesion(upd);
          $('#sesionUsuario').textContent = Api.sesion.usuario;
        }
        $('#dlgUsuario').close();
        UI.toast('Usuario guardado');
        await cargar();
      } catch (err) {
        errorEditar(err.message);
      }
    }, 'Guardando…');
  }

  async function eliminar(u) {
    if ((Api.sesion?.id > 0 && u.id === Api.sesion.id) || u.usuario === Api.sesion?.usuario) {
      UI.toast('No puedes eliminar tu propia cuenta activa.', 'error');
      return;
    }
    const ok = await UI.confirmar(`¿Eliminar al usuario "${u.usuario}"? Esta acción no se puede deshacer.`);
    if (!ok) return;
    try {
      await Api.eliminar(TABLA, { id: u.id });
      UI.toast('Usuario eliminado');
      await cargar();
    } catch (err) {
      UI.toast(err.message, 'error');
    }
  }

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
    $('#btnCerrarAviso').addEventListener('click', () => ($('#avisoCreado').hidden = true));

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
    $('#usuRecargar').addEventListener('click', (e) => UI.conCarga(e.currentTarget, cargar));
    UI.activarOrden($('#usuHead'), estado, cargar);

    $('#formEditar').addEventListener('submit', guardar);
    $('#usuCerrar').addEventListener('click', () => $('#dlgUsuario').close());
    $('#usuCancelar').addEventListener('click', () => $('#dlgUsuario').close());
  }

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
    $('#usuTotal').hidden = true;
    selNuevo.alCambiarRol('usuario');
    selNuevo.limpiar();
    Permisos.invalidarCatalogo();
    Object.assign(estado, { pagina: 1, buscar: '', rol: '', total: 0 });
  }

  return { init, cargar, reiniciar, alEntrar, total: () => estado.total };
})();
