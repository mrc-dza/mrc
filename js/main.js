(() => {
  const { $ } = UI;
  let usuariosCargados = false;

  function mostrarLogin(mensaje) {
    $('#vistaApp').hidden = true;
    $('#vistaLogin').hidden = false;
    $('#loginPassword').value = '';
    const err = $('#loginError');
    err.hidden = !mensaje;
    err.textContent = mensaje || '';
    $('#loginPassword').focus();
  }

  function mostrarApp() {
    $('#vistaLogin').hidden = true;
    $('#vistaApp').hidden = false;
    $('#sesionUsuario').textContent = `Sesión: ${Api.cred.usuario}`;
    cambiarPanel('panelCapitulos');
    Capitulos.cargar();
  }

  function cambiarPanel(id) {
    document.querySelectorAll('.panel').forEach((p) => (p.hidden = p.id !== id));
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('activo', b.dataset.panel === id));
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
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    mostrarLogin(mensaje);
  }

  $('#formLogin').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#btnLogin');
    btn.disabled = true;
    btn.textContent = 'Entrando…';
    try {
      await Api.iniciarSesion($('#loginUsuario').value.trim(), $('#loginPassword').value);
      mostrarApp();
    } catch (err) {
      mostrarLogin(err.status === 403 ? 'Esta cuenta no tiene rol admin.' : err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Entrar';
    }
  });

  document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => cambiarPanel(b.dataset.panel)));
  $('#btnSalir').addEventListener('click', () => salir());
  Api.alExpirar = () => salir('Tu sesión ya no es válida. Entra de nuevo.');

  Capitulos.init();
  Usuarios.init();
  Extractor.init();
  $('#loginUsuario').focus();
})();
