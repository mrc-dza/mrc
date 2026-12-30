// Cliente de la Edge Function.
// Usa un token temporal firmado (HMAC) en sessionStorage: la contraseña solo se envía al iniciar sesión.
const Api = {
  CLAVE_SESION: 'mrc-sesion',
  sesion: null, // { token, id, usuario }
  enSesion: false,
  alExpirar: null,

  guardarSesion(sesion) {
    this.sesion = sesion;
    this.enSesion = Boolean(sesion);
    try {
      if (sesion) sessionStorage.setItem(this.CLAVE_SESION, JSON.stringify(sesion));
      else sessionStorage.removeItem(this.CLAVE_SESION);
    } catch { /* modo privado restringido */ }
  },

  leerSesionGuardada() {
    try {
      const raw = sessionStorage.getItem(this.CLAVE_SESION);
      if (!raw) return null;
      const s = JSON.parse(raw);
      return s && typeof s.token === 'string' && typeof s.usuario === 'string' ? s : null;
    } catch {
      return null;
    }
  },

  async enviar(cuerpo) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), CONFIG.TIMEOUT_MS || 25000);
    let resp;
    try {
      resp = await fetch(CONFIG.URL_INYECTOR, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
        signal: ctrl.signal,
      });
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('Tiempo de espera agotado. Revisa tu conexión.');
      throw new Error('No se pudo conectar con el servidor. Revisa tu conexión.');
    } finally {
      clearTimeout(timer);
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

  async llamar(accion, extra = {}) {
    if (!this.sesion?.token) throw new Error('Sesión no iniciada');
    return this.enviar({ token: this.sesion.token, accion, ...extra });
  },

  async iniciarSesion(usuario, password) {
    this.enSesion = false;
    const data = await this.enviar({ accion: 'login', usuario, password });
    if (data.rol !== 'admin') {
      const err = new Error('Esta cuenta no tiene permisos suficientes.');
      err.status = 403;
      throw err;
    }
    this.guardarSesion({ token: data.token, id: data.id ?? 0, usuario: data.usuario });
  },

  async restaurarSesion() {
    const guardada = this.leerSesionGuardada();
    if (!guardada) return false;
    this.sesion = guardada;
    this.enSesion = false;
    try {
      await this.llamar('tablas');
      this.enSesion = true;
      return true;
    } catch {
      this.cerrarSesion();
      return false;
    }
  },

  actualizarSesion(cambios) {
    if (!this.sesion) return;
    this.guardarSesion({ ...this.sesion, ...cambios });
  },

  cerrarSesion() {
    this.guardarSesion(null);
  },

  listar: (tabla, params = {}) => Api.llamar('tabla_listar', { tabla, ...params }),
  obtener: (tabla, clave) => Api.llamar('tabla_obtener', { tabla, clave }),
  crear: (tabla, datos) => Api.llamar('tabla_crear', { tabla, datos }),
  editar: (tabla, clave, datos) => Api.llamar('tabla_editar', { tabla, clave, datos }),
  eliminar: (tabla, clave) => Api.llamar('tabla_eliminar', { tabla, clave }),
};
