// Cliente de la Edge Function.
// Las credenciales viven solo en memoria: al recargar la página hay que volver a entrar.
const Api = {
  cred: null,
  enSesion: false,
  alExpirar: null,

  async llamar(accion, extra = {}) {
    if (!this.cred) throw new Error('Sesión no iniciada');

    let resp;
    try {
      resp = await fetch(CONFIG.URL_INYECTOR, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...this.cred, accion, ...extra }),
      });
    } catch {
      throw new Error('No se pudo conectar con el servidor. Revisa tu conexión.');
    }

    let data;
    try {
      data = await resp.json();
    } catch {
      throw new Error(`Respuesta inválida del servidor (${resp.status})`);
    }

    if (!resp.ok || !data.ok) {
      if (resp.status === 401 && this.enSesion && this.alExpirar) this.alExpirar();
      const err = new Error(data.error || `Error ${resp.status}`);
      err.status = resp.status;
      throw err;
    }
    return data;
  },

  // Comprueba que las credenciales son de un admin (la acción "tablas" es solo admin)
  async iniciarSesion(usuario, password) {
    this.cred = { usuario, password };
    this.enSesion = false;
    try {
      await this.llamar('tablas');
      this.enSesion = true;
    } catch (e) {
      this.cred = null;
      throw e;
    }
  },

  cerrarSesion() {
    this.cred = null;
    this.enSesion = false;
  },

  listar: (tabla, params = {}) => Api.llamar('tabla_listar', { tabla, ...params }),
  obtener: (tabla, clave) => Api.llamar('tabla_obtener', { tabla, clave }),
  crear: (tabla, datos) => Api.llamar('tabla_crear', { tabla, datos }),
  editar: (tabla, clave, datos) => Api.llamar('tabla_editar', { tabla, clave, datos }),
  eliminar: (tabla, clave) => Api.llamar('tabla_eliminar', { tabla, clave }),
};
