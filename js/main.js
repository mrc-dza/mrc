(() => {
  const { $ } = UI;
  let usuariosCargados = false;

  const ICONO_SOL = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
  const ICONO_LUNA = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"/></svg>';

  function esOscuro() {
    const manual = document.documentElement.dataset.tema;
    if (manual === 'dark') return true;
    if (manual === 'light') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  function pintarBotonesTema() {
    const oscuro = esOscuro();
    const html = oscuro ? ICONO_SOL : ICONO_LUNA;
    const titulo = oscuro ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro';
    ['#btnTema', '#btnTemaMovil', '#btnTemaLogin'].forEach((id) => {
      const b = $(id);
      if (!b) return;
      b.innerHTML = html;
      b.title = titulo;
      b.setAttribute('aria-label', titulo);
    });
  }

  function alternarTema() {
    const siguiente = esOscuro() ? 'light' : 'dark';
    document.documentElement.dataset.tema = siguiente;
    localStorage.setItem('mrc-tema', siguiente);
    pintarBotonesTema();
  }

  function mostrarLogin(mensaje) {
    $('#vistaApp').hidden = true;
    $('#vistaLogin').hidden = false;
    $('#loginPassword').value = '';
    $('#loginPassword').type = 'password';
    const err = $('#loginError');
    err.hidden = !mensaje;
    err.textContent = mensaje || '';
    $('#loginPassword').focus();
  }

  function mostrarApp() {
    $('#vistaLogin').hidden = true;
    $('#vistaApp').hidden = false;
    $('#sesionUsuario').textContent = Api.sesion.usuario;
    cambiarPanel('panelCapitulos');
    Capitulos.cargar();
  }

  function actualizarCabeceraMovil(id) {
    const btn = document.querySelector(`.nav-btn[data-panel="${id}"]`);
    $('#tituloMovil').textContent = btn?.dataset.titulo || '';
    const mb = $('#movilTotal');
    if (id === 'panelCapitulos' && !$('#capTotal').hidden) {
      mb.textContent = Capitulos.total();
      mb.hidden = false;
    } else if (id === 'panelUsuarios' && !$('#usuTotal').hidden) {
      mb.textContent = Usuarios.total();
      mb.hidden = false;
    } else {
      mb.hidden = true;
    }
  }

  function cambiarPanel(id) {
    document.querySelectorAll('.panel').forEach((p) => (p.hidden = p.id !== id));
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('activo', b.dataset.panel === id));
    actualizarCabeceraMovil(id);
    if (id === 'panelUsuarios') {
      Usuarios.alEntrar();
      if (!usuariosCargados) {
        usuariosCargados = true;
        Usuarios.cargar();
      }
    }
  }

  function salir(mensaje) {
    Api.cerrarSesion();
    Capitulos.reiniciar();
    Usuarios.reiniciar();
    Extractor.reiniciar();
    usuariosCargados = false;
    $('#movilTotal').hidden = true;
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    mostrarLogin(mensaje);
  }

  $('#formLogin').addEventListener('submit', async (e) => {
    e.preventDefault();
    await UI.conCarga($('#btnLogin'), async () => {
      try {
        await Api.iniciarSesion($('#loginUsuario').value.trim(), $('#loginPassword').value);
        mostrarApp();
      } catch (err) {
        mostrarLogin(err.status === 403 ? 'Esta cuenta no tiene permisos suficientes.' : err.message);
      }
    }, 'Entrando…');
  });

  $('#btnVerClave').addEventListener('click', () => {
    const inp = $('#loginPassword');
    const mostrar = inp.type === 'password';
    inp.type = mostrar ? 'text' : 'password';
    $('#btnVerClave').setAttribute('aria-label', mostrar ? 'Ocultar contraseña' : 'Mostrar contraseña');
  });

  ['#btnTema', '#btnTemaMovil', '#btnTemaLogin'].forEach((id) => $(id).addEventListener('click', alternarTema));
  document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => cambiarPanel(b.dataset.panel)));
  ['#btnSalir', '#btnSalirMovil'].forEach((id) => $(id).addEventListener('click', () => salir()));
  document.querySelectorAll('dialog.dlg').forEach(UI.cerrarConFondo);

  window.addEventListener('beforeunload', (e) => {
    if (Api.enSesion && Extractor.tieneCambios()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  Api.alExpirar = () => salir('Tu sesión ya no es válida. Entra de nuevo.');

  pintarBotonesTema();
  Capitulos.init();
  Usuarios.init();
  Extractor.init();

  (async () => {
    if (await Api.restaurarSesion()) mostrarApp();
    else $('#loginUsuario').focus();
  })();
})();
