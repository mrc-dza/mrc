const Usuarios = (() => {
  const { $, el } = UI;
  const TABLA = 'usuarios_acceso';
  const estado = { pagina: 1, porPagina: 25, buscar: '', rol: '', orden: 'id', direccion: 'asc', total: 0 };
  let peticion = 0;
  let editando = null;
  let datosCreados = '';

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
      const msg = estado.buscar || estado.rol ? 'Ningún usuario coincide con el filtro.' : 'Aún no hay usuarios. Crea el primero arriba.';
      tbody.replaceChildren(el('tr', {}, el('td', { class: 'vacio', colSpan: 6 }, msg)));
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
  async function crear(e) {
    e.preventDefault();
    const usuario = $('#nuevoUsuario').value.trim();
    const password = $('#nuevoPassword').value;
    const rol = $('#nuevoRol').value;
    const venceEn = UI.deLocal($('#nuevoVence').value);
    try {
      await Api.crear(TABLA, { usuario, password, rol, vence_en: venceEn });
      datosCreados = `Usuario: ${usuario}\nContraseña: ${password}`;
      $('#avisoTexto').textContent = `Usuario creado. Usuario: ${usuario}. Contraseña: ${password}. No se podrá ver de nuevo.`;
      $('#avisoCreado').hidden = false;
      $('#formUsuario').reset();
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
  function abrirEditar(u) {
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
    $('#dlgUsuario').showModal();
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

    try {
      await Api.editar(TABLA, { id: editando.id }, datos);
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

  function reiniciar() {
    datosCreados = '';
    editando = null;
    $('#avisoCreado').hidden = true;
    $('#avisoTexto').textContent = '';
    $('#formUsuario').reset();
    $('#tbodyUsuarios').replaceChildren();
    $('#usuBuscar').value = '';
    $('#usuFiltroRol').value = '';
    Object.assign(estado, { pagina: 1, buscar: '', rol: '', total: 0 });
  }

  return { init, cargar, reiniciar };
})();
