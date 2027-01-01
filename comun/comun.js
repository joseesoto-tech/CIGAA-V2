/* CIGAA v2.4.0 · comun.js */
/*
 * CIGAA · comun/comun.js · Núcleo de la app (transversal)
 * --------------------------------------------------------
 * - Almacen: IndexedDB del dispositivo (sesiones por usuario y registros pendientes).
 * - Puerta: conexión con Google (Apps Script) por postMessage, en sus dos modos.
 * - Sesion: sesión activa del dispositivo y su vigencia sin conexión.
 * - Interfaz: encabezado, menú, vistas, pie, sincronización, mensajes.
 * Cada capítulo registra sus pantallas con CIGAA.registrarVista(id, {titulo, alMostrar}).
 */
(function () {
  'use strict';
  const CONF = window.CIGAA_CONFIG;
  const VERSION_APP = '2.4.0';
  const $ = id => document.getElementById(id);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ORIGEN_PUERTA = new RegExp(CONF.ORIGEN_PUERTA);

  const ICONOS = {
    inicio: '<path d="M3 11 12 4l9 7v9H3z"/>',
    camion: '<path d="M3 7h11v10H3zM14 10h4l3 3v4h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    usuarios: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a6 6 0 0 0-4-5.6"/>',
    clave: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    calendario: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>',
    caja: '<path d="M4 7l8-4 8 4v10l-8 4-8-4z"/><path d="M4 7l8 4 8-4M12 11v10"/>'
  };
  const icono = nombre => '<svg viewBox="0 0 24 24" aria-hidden="true">' + (ICONOS[nombre] || ICONOS.caja) + '</svg>';

  // ============================================================
  // ALMACÉN EN EL DISPOSITIVO (IndexedDB)
  // ============================================================
  const Almacen = {
    db: null,
    abrir() {
      if (this.db) return Promise.resolve(this.db);
      return new Promise((ok, falla) => {
        const req = indexedDB.open('cigaa', 2);
        req.onupgradeneeded = () => {
          const db = req.result;
          const existe = n => db.objectStoreNames.contains(n);
          if (!existe('sesiones')) db.createObjectStore('sesiones', { keyPath: 'dni' });     // una por usuario del dispositivo
          if (!existe('estado')) db.createObjectStore('estado', { keyPath: 'clave' });       // usuario activo, cachés de pantallas
          if (!existe('pendientes')) {
            const p = db.createObjectStore('pendientes', { keyPath: 'id' });
            p.createIndex('dni', 'dni', { unique: false });
          }
          if (!existe('recibos')) {                                                          // paquetes para trabajar sin conexión (Cap. 2)
            const r = db.createObjectStore('recibos', { keyPath: 'id' });
            r.createIndex('dni', 'dni', { unique: false });
          }
        };
        req.onsuccess = () => { this.db = req.result; ok(this.db); };
        req.onerror = () => falla(req.error);
      });
    },
    async op(store, modo, fn) {
      const db = await this.abrir();
      return new Promise((ok, falla) => {
        const tx = db.transaction(store, modo);
        const r = fn(tx.objectStore(store));
        tx.oncomplete = () => ok(r && 'result' in r ? r.result : undefined);
        tx.onerror = () => falla(tx.error);
        tx.onabort = () => falla(tx.error);
      });
    },
    leer(store, clave) { return this.op(store, 'readonly', s => s.get(clave)); },
    guardar(store, valor) { return this.op(store, 'readwrite', s => s.put(valor)); },
    borrar(store, clave) { return this.op(store, 'readwrite', s => s.delete(clave)); },
    porDni(store, dni) { return this.op(store, 'readonly', s => s.index('dni').getAll(dni)); }
  };

  // ============================================================
  // REGISTROS PENDIENTES DE SINCRONIZAR (los generan los capítulos operativos)
  // ============================================================
  // ---------- 2.3.15: «Actualice CIGAA» ----------
  /** 2.3.15 > 2.3.9 (compara número por número). */
  function versionMenor_(a, b) {
    const x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number);
    for (let k = 0; k < Math.max(x.length, y.length); k++) { if ((x[k] || 0) !== (y[k] || 0)) return (x[k] || 0) < (y[k] || 0); }
    return false;
  }
  /** Si Google pide una app más nueva, barra fija arriba con «Actualizar ahora» (no bloquea: los datos no se pierden). */
  function revisarVersion_(contexto) {
    // 2.3.17: verificador de instalación. Si Google tiene una versión anterior a la app, al Key User (R01)
    // se le avisa que falta pegar o publicar en Apps Script («Nueva versión»).
    let av = document.getElementById('avisoPublicar');
    const srv = contexto && contexto.version;
    if (contexto && contexto.rol === 'R01' && srv && versionMenor_(srv, VERSION_APP)) {
      if (!av) {
        av = document.createElement('div');
        av.id = 'avisoPublicar';
        av.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:200;background:#E5A000;color:#17212B;font:700 13px Arial,sans-serif;padding:8px 12px;text-align:center';
        document.body.appendChild(av);
      }
      av.textContent = '⚠ Key User: la app es v' + VERSION_APP + ' pero Google responde con v' + srv + '. Falta pegar los archivos de Apps Script o publicar la «Nueva versión».';
    } else if (av) av.remove();
    const min = contexto && contexto.versionMinApp;
    let barra = document.getElementById('avisoVersion');
    if (!min || !versionMenor_(VERSION_APP, min)) { if (barra) barra.remove(); return; }
    if (barra) return;
    barra = document.createElement('div');
    barra.id = 'avisoVersion';
    barra.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:200;background:#C0392B;color:#fff;font:700 14px Arial,sans-serif;padding:10px 12px;display:flex;gap:10px;align-items:center;justify-content:space-between;box-shadow:0 2px 8px rgba(0,0,0,.25)';
    barra.innerHTML = '<span>⚠ Actualice CIGAA: este equipo tiene la v' + VERSION_APP + ' y se necesita la v' + min + '.</span><button type="button" style="background:#fff;color:#C0392B;border:0;border-radius:6px;padding:7px 10px;font-weight:700">Actualizar ahora</button>';
    barra.querySelector('button').addEventListener('click', async () => {
      if (!navigator.onLine) { alert('Conéctese a internet para actualizar. Sus datos pendientes no se pierden.'); return; }
      try { const r = await navigator.serviceWorker.getRegistration(); if (r) await r.update(); } catch (e) { /* sin service worker */ }
      try { const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k))); } catch (e) { /* sin caché */ }
      location.reload();
    });
    document.body.appendChild(barra);
  }

  let contadorN_ = 0;
  function siguienteN_() { contadorN_ = Math.max(contadorN_ + 1, Date.now() * 1000); return contadorN_; }
  const Pendientes = {
    async agregar(tipo, datos) {
      const s = Sesion.actual;
      if (!s) throw new Error('No hay sesión activa.');
      // 2.3.14: «n» guarda el ORDEN en que se crearon (el id es aleatorio y no sirve para ordenar).
      // 2.4.0: cada pendiente recuerda el CEDI donde se hizo; Google lo aplica en ese CEDI aunque después se cambie.
      const item = { id: crypto.randomUUID(), dni: s.dni, tipo: tipo, datos: datos, creado: new Date().toISOString(), n: siguienteN_(), estado: 'PENDIENTE', error: '',
        cedi: (s.contexto && s.contexto.cedi) || '' };
      await Almacen.guardar('pendientes', item);
      Interfaz.pintarPendientes();
      return item;
    },
    /**
     * Pendientes EN EL ORDEN EN QUE SE CREARON (2.3.14, José 28-dic). Antes salían en el orden del id aleatorio y
     * Google podía recibir «Finalizar recibo» antes que unas estibas o un conteo hechos justo antes.
     */
    lista(dni) {
      return Almacen.porDni('pendientes', dni || (Sesion.actual && Sesion.actual.dni)).then(l => (l || []).sort((a, b) =>
        String(a.creado || '').localeCompare(String(b.creado || '')) || (Number(a.n) || 0) - (Number(b.n) || 0)));
    },
    async contar() { return Sesion.actual ? (await this.lista()).length : 0; }
  };

  // ============================================================
  // PUERTA: conexión con Google (Apps Script)
  // ============================================================
  const Puerta = {
    modo: null,          // 'app' (la app abre la Puerta) o 'directo' (la Puerta abrió la app)
    destino: null,       // ventana de la Puerta que responde (iframe de Google)
    origen: null,        // origen exacto de esa ventana
    nonce: '',
    popup: null,         // pestaña abierta por la app (modo app)
    soportaPing: false,  // la Puerta responde CIGAA_PING (desde 2.1.5)
    abriendo: null,      // promesa mientras se abre la ventana
    activos: 0,          // trabajos en curso
    pings: new Map(),
    tiempos: [],         // últimas solicitudes a Google y cuánto tardaron (se ven en Preferencias)
    anotar(que, ms) { this.tiempos.unshift({ que: que, ms: ms, hora: new Date().toLocaleTimeString('es-CO') }); this.tiempos.length = Math.min(this.tiempos.length, 15); },
    listo: null,         // promesa: Puerta conectada
    alListo: null,
    pendientes: new Map(),

    /** Modo directo: la app fue abierta por la Puerta de Google. */
    detectarDirecto() {
      const q = new URLSearchParams(location.search);
      let n = q.get('n'), po = q.get('po');
      if (n && po) sessionStorage.setItem('cigaa_puerta', JSON.stringify({ n: n, po: po }));
      else { const g = JSON.parse(sessionStorage.getItem('cigaa_puerta') || 'null'); if (g) { n = g.n; po = g.po; } }
      if (q.has('n')) history.replaceState(null, '', location.pathname);
      if (!window.opener || !n || !po || !ORIGEN_PUERTA.test(po) || !/^[A-Za-z0-9]{16,64}$/.test(n)) return;
      this.modo = 'directo';
      this.nonce = n;
      this.destino = window.opener;
      this.origen = po;
      this.prepararEspera();
      try { this.destino.postMessage({ tipo: 'CIGAA_HOLA', n: n }, po); } catch (e) { this.modo = null; }
    },

    prepararEspera() {
      this.listo = new Promise((ok) => { this.alListo = ok; });
    },

    conectado() {
      if (this.modo === 'directo') return this.destino && !this.destino.closed;
      return this.popup && !this.popup.closed && this.origen;
    },

    /**
     * Abre (o reutiliza) la conexión. DEBE llamarse directamente dentro del clic del usuario,
     * porque Chrome solo permite abrir pestañas como respuesta a un toque.
     */
    abrir() {
      if (this.modo === 'directo') {
        if (!this.destino || this.destino.closed) return Promise.reject(new Error('PUERTA: Se cerró la pestaña de Google que conecta CIGAA. Ábrala de nuevo desde la dirección de CIGAA.'));
        return this.listo;
      }
      if (this.conectado()) return this.listo;
      if (this.abriendo && this.popup && !this.popup.closed) return this.abriendo;
      if (!CONF.URL_PUERTA || CONF.URL_PUERTA.indexOf('http') !== 0) return Promise.reject(new Error('PUERTA: Falta configurar la dirección de Google (comun/config.js).'));
      const azar = new Uint8Array(16);
      crypto.getRandomValues(azar);
      this.nonce = Array.from(azar, b => ('0' + b.toString(16)).slice(-2)).join('');
      this.modo = 'app';
      this.origen = null;
      this.destino = null;
      this.prepararEspera();
      const url = CONF.URL_PUERTA + (CONF.URL_PUERTA.indexOf('?') === -1 ? '?' : '&') +
        'modo=app&n=' + this.nonce + '&ao=' + encodeURIComponent(location.origin);
      // En PC: ventana pequeña en la esquina (la app sigue a la vista con su mensaje de espera), no una pestaña nueva.
      // En celular el navegador siempre usa una pestaña.
      let rasgos;
      if (window.matchMedia('(min-width: 901px)').matches) {
        const an = 420, al = 330;
        const x = Math.max(0, (window.screenX || 0) + (window.outerWidth || screen.width) - an - 24);
        const y = Math.max(0, (window.screenY || 0) + (window.outerHeight || screen.height) - al - 48);
        rasgos = 'popup=yes,width=' + an + ',height=' + al + ',left=' + x + ',top=' + y;
      }
      this.popup = rasgos ? window.open(url, 'cigaa_puerta', rasgos) : window.open(url, 'cigaa_puerta');
      if (!this.popup) return Promise.reject(new Error('PUERTA: Chrome bloqueó la ventana de Google. Permita las ventanas emergentes para CIGAA e intente de nuevo.'));
      const espera = this.listo;
      const t0 = Date.now();
      this.abriendo = new Promise((ok, falla) => {
        const limite = setTimeout(() => falla(new Error('PUERTA: Google no respondió. Revise la conexión o abra CIGAA desde la dirección de Google.')), 180000);
        const vigila = setInterval(() => {
          if (this.popup && this.popup.closed && !this.origen) { clearInterval(vigila); clearTimeout(limite); falla(new Error('PUERTA: Se cerró la ventana de Google antes de conectar. Si vuelve a pasar, entre a CIGAA por la dirección de Google (la que termina en /exec) y toque «Abrir CIGAA».')); }
        }, 700);
        espera.then(() => { clearTimeout(limite); clearInterval(vigila); this.anotar('Abrir el enlace con Google', Date.now() - t0); ok(); });
      }).finally(() => { this.abriendo = null; });
      return this.abriendo;
    },

    /** ¿El enlace se mantiene abierto entre acciones? Sí en PC y en modo directo; en celular se cierra (vuelve a CIGAA). */
    mantener() {
      if (this.modo === 'directo') return true;
      if (Api.disponible()) return false;            // con vía directa la ventana solo se usa para la contraseña
      return window.matchMedia('(min-width: 901px)').matches;
    },

    /** Comprueba en ~2 s que la ventana de Google sigue respondiendo (el celular puede suspender pestañas). */
    vivo(ms) {
      if (!this.conectado()) return Promise.resolve(false);
      if (!this.soportaPing) return Promise.resolve(true);
      return new Promise(ok => {
        const id = crypto.randomUUID();
        const t = setTimeout(() => { this.pings.delete(id); ok(false); }, ms || 2500);
        this.pings.set(id, () => { clearTimeout(t); ok(true); });
        try { this.destino.postMessage({ tipo: 'CIGAA_PING', n: this.nonce, id: id }, this.origen); }
        catch (e) { clearTimeout(t); this.pings.delete(id); ok(false); }
      });
    },

    /** Olvida un enlace que dejó de responder: el siguiente toque abre uno nuevo. */
    olvidar() {
      try { if (this.popup && !this.popup.closed) this.popup.close(); } catch (e) { /* sin acción */ }
      this.popup = null; this.destino = null; this.origen = null; this.modo = null; this.soportaPing = false;
      Interfaz.pintarEnlace();
    },

    llamar(fn, ...args) {
      const t0 = Date.now();
      return new Promise((ok, falla) => {
        if (!this.destino) return falla(new Error('PUERTA: Sin conexión con Google.'));
        const id = crypto.randomUUID();
        const limite = setTimeout(() => { this.pendientes.delete(id); falla(new Error('PUERTA: Google tardó demasiado en responder. Intente de nuevo.')); }, 120000);
        this.pendientes.set(id, { ok: r => { this.anotar(fn, Date.now() - t0); ok(r); }, falla: e => { this.anotar(fn + ' (error)', Date.now() - t0); falla(e); }, limite: limite });
        try {
          this.destino.postMessage({ tipo: 'CIGAA_SOLICITUD', n: this.nonce, id: id, fn: fn, args: args }, this.origen);
        } catch (e) {
          clearTimeout(limite); this.pendientes.delete(id);
          falla(new Error('PUERTA: Se perdió la conexión con Google.'));
        }
      });
    },

    /** Modo app: cierra la pestaña de Google (al cerrar sesión, o en celular al terminar). */
    cerrar(forzar) {
      if (this.modo !== 'app') return;
      if (!forzar && (this.mantener() || this.activos > 0)) return;
      try { if (this.destino) this.destino.postMessage({ tipo: 'CIGAA_CERRAR', n: this.nonce }, this.origen); } catch (e) { /* ya cerrada */ }
      try { if (this.popup && !this.popup.closed) this.popup.close(); } catch (e) { /* sin acción */ }
      this.popup = null; this.destino = null; this.origen = null; this.modo = null; this.soportaPing = false;
      Interfaz.pintarEnlace();
    },

    alMensaje(e) {
      if (!ORIGEN_PUERTA.test(e.origin)) return;
      const m = e.data || {};
      if (!m || m.n !== this.nonce) return;
      if (m.tipo === 'CIGAA_PUERTA_LISTA') {
        if (this.modo === 'directo' && e.source !== this.destino) return;
        this.destino = e.source;
        this.origen = e.origin;
        this.soportaPing = !!m.ping;
        if (this.alListo) this.alListo();
        Interfaz.pintarEnlace();
      } else if (m.tipo === 'CIGAA_PONG') {
        if (e.source !== this.destino) return;
        const f = this.pings.get(m.id);
        if (f) { this.pings.delete(m.id); f(); }
      } else if (m.tipo === 'CIGAA_RESPUESTA') {
        if (e.source !== this.destino) return;
        const p = this.pendientes.get(m.id);
        if (!p) return;
        clearTimeout(p.limite);
        this.pendientes.delete(m.id);
        if (m.ok) p.ok(m.resultado); else p.falla(new Error(m.error || 'Error en Google.'));
      }
    }
  };
  window.addEventListener('message', e => Puerta.alMensaje(e));

  // ============================================================
  // CONEXIÓN DIRECTA (desde 2.1.7): la app habla con Google sin ventanas (Comun_Api.gs › doPost).
  // Si config.js no tiene URL_API, se usa la Puerta como antes.
  // ============================================================
  const Api = {
    // Una falla suelta (señal débil en la cava) NO cambia de vía: solo 3 seguidas, y aun así por 2 minutos;
    // después se vuelve a intentar la vía directa. Lo que va por detrás nunca abre la ventana de Google.
    fallos: 0,
    falloHasta: 0,
    get fallo() { return Date.now() < this.falloHasta; },
    /** 'post' (servicio «Cualquier persona», si algún día se publica), 'script' (cuenta Alpina del equipo) o ''. */
    modo() {
      if (typeof CONF.URL_API === 'string' && /^https?:\/\//.test(CONF.URL_API)) return 'post';
      if (Date.now() >= this.falloHasta && typeof CONF.URL_PUERTA === 'string' && /^https?:\/\//.test(CONF.URL_PUERTA)) return 'script';
      return '';
    },
    disponible() { return !!this.modo(); },
    llamar(fn, ...args) { return this.modo() === 'post' ? this.porPost(fn, args) : this.porScript(fn, args); },

    /**
     * Vía directa con la cuenta Alpina del equipo (probada por José el 18-dic en PC y celular: ~1,2 s).
     * Carga …/exec?api=1&cb=…&q=… como <script>; Google responde cb({ok, resultado|error}).
     */
    porScript(fn, args) {
      const t0 = Date.now();
      const q = encodeURIComponent(JSON.stringify({ fn: fn, args: args }));
      if (q.length > 7000) return Promise.reject(new Error('PUERTA: La solicitud es demasiado grande para enviarla de una vez.'));
      return new Promise((ok, falla) => {
        const cb = 'cigaaR_' + crypto.randomUUID().replace(/-/g, '').slice(0, 24);
        const s = document.createElement('script');
        const limpiar = () => { clearTimeout(limite); try { delete window[cb]; } catch (e) { window[cb] = undefined; } s.remove(); };
        const limite = setTimeout(() => {
          limpiar(); Puerta.anotar(fn + ' (sin respuesta)', Date.now() - t0);
          // 2.3.17: si la respuesta llega tarde (señal muy lenta), se ignora sin error de JavaScript.
          window[cb] = () => {}; setTimeout(() => { try { delete window[cb]; } catch (e) { window[cb] = undefined; } }, 300000);
          falla(new Error('PUERTA: Google tardó demasiado en responder. Intente de nuevo.'));
        }, 60000);
        window[cb] = r => {
          limpiar(); Puerta.anotar(fn, Date.now() - t0);
          Api.fallos = 0;
          if (r && r.ok) ok(r.resultado); else falla(new Error((r && r.error) || 'Error en Google.'));
        };
        s.onerror = () => {
          limpiar(); Puerta.anotar(fn + ' (sin respuesta)', Date.now() - t0);
          // Casi siempre es señal débil: se reintenta solo. Tres fallas seguidas con señal → 2 minutos por la ventana
          // (solo para lo que el usuario toca a propósito, como Sincronizar).
          if (navigator.onLine && ++Api.fallos >= 3) { Api.falloHasta = Date.now() + 120000; Api.fallos = 0; }
          falla(error_('SINENLACE', 'Sin respuesta de Google (señal débil). Lo guardado en el equipo se envía solo cuando vuelva.'));
        };
        s.src = CONF.URL_PUERTA + (CONF.URL_PUERTA.indexOf('?') === -1 ? '?' : '&') + 'api=1&cb=' + cb + '&q=' + q;
        document.head.appendChild(s);
      });
    },

    /** Servicio publicado con acceso «Cualquier persona» (hoy no permitido por TI; queda listo). */
    porPost(fn, args) {
      const t0 = Date.now();
      const ctrl = new AbortController();
      const limite = setTimeout(() => ctrl.abort(), 90000);
      return fetch(CONF.URL_API, {
        method: 'POST', body: JSON.stringify({ fn: fn, args: args }), redirect: 'follow', cache: 'no-store',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: ctrl.signal
      })
        .then(r => { if (!r.ok) throw new Error('PUERTA: Google respondió con error ' + r.status + '. Intente de nuevo.'); return r.text(); })
        .then(t => {
          let m;
          try { m = JSON.parse(t); } catch (e) { throw new Error('PUERTA: Respuesta inesperada de Google.'); }
          Puerta.anotar(fn, Date.now() - t0);
          if (m.ok) return m.resultado;
          throw new Error(m.error || 'Error en Google.');
        }, err => {
          Puerta.anotar(fn + ' (sin respuesta)', Date.now() - t0);
          if (err && err.name === 'AbortError') throw new Error('PUERTA: Google tardó demasiado en responder. Intente de nuevo.');
          throw new Error('PUERTA: No fue posible comunicarse con Google. Revise la señal.');
        })
        .finally(() => clearTimeout(limite));
    }
  };

  /**
   * Ejecuta trabajo con Google. Llamar DENTRO del toque del usuario (si hay que abrir el enlace, Chrome
   * solo lo permite en el mismo toque). trabajo(llamar) recibe la función llamar(fn, ...args).
   * opciones.fondo: no bloquea la pantalla; solo muestra «Google…» pequeño arriba.
   * Si el enlace ya está abierto no se abre ninguna ventana: la solicitud va directa.
   */
  function conGoogle(trabajo, opciones) {
    opciones = opciones || {};
    if (!navigator.onLine) return Promise.reject(error_('SINRED', 'Necesita conexión a internet para esta acción.'));
    // Contraseñas y respuestas de seguridad nunca viajan en una dirección web: van por la ventana de Google
    // (opciones.sensible). Todo lo demás va por la vía directa, sin ventanas.
    // Lo que va por detrás nunca abre la ventana de Google: si la vía directa no está disponible, espera.
    if (opciones.fondo && !Api.disponible() && !Puerta.conectado()) {
      return Promise.reject(error_('SINENLACE', 'Sin respuesta de Google por ahora. Se reintenta solo.'));
    }
    if (Api.disponible() && !(opciones.sensible && Api.modo() === 'script')) {
      // Conexión directa: sin ventanas. Solo bloquea la pantalla lo que de verdad necesita esperar (p. ej. ingresar).
      const bloquea = !opciones.fondo;
      if (bloquea) mostrarConectando(true, opciones.texto); else trabajando(+1, opciones.texto);
      return Promise.resolve()
        .then(() => trabajo((fn, ...args) => Api.llamar(fn, ...args)))
        .then(r => r, err => { throw normalizarError_(err); })
        .finally(() => { if (bloquea) mostrarConectando(false); else trabajando(-1); });
    }
    const yaAbierto = Puerta.conectado();
    const apertura = yaAbierto
      ? Puerta.vivo().then(v => { if (!v) { Puerta.olvidar(); throw error_('PUERTA', 'Se perdió el enlace con Google (el equipo lo suspendió). Toque de nuevo y se reconecta.'); } })
      : Puerta.abrir();                            // síncrono dentro del toque
    const bloquea = !opciones.fondo && !yaAbierto;
    Puerta.activos++;
    if (bloquea) mostrarConectando(true, opciones.texto); else trabajando(+1, opciones.texto);
    const aviso = bloquea ? setTimeout(() => mostrarConectando(true, 'Si se abrió una ventana de Google que pide iniciar sesión, complete el ingreso con la cuenta del CEDI.'), 8000) : null;
    return apertura
      .then(() => trabajo((fn, ...args) => Puerta.llamar(fn, ...args)))
      .then(r => r, err => { throw normalizarError_(err); })
      .finally(() => {
        clearTimeout(aviso);
        Puerta.activos--;
        if (bloquea) mostrarConectando(false); else trabajando(-1);
        Puerta.cerrar();
      });
  }

  /** ¿Se puede hablar con Google ahora mismo sin abrir ninguna ventana? */
  function enlaceAbierto() { return navigator.onLine && (Api.disponible() || Puerta.conectado()); }

  // Indicador pequeño «Google…» en el encabezado mientras hay solicitudes por detrás.
  let enCurso = 0;
  function trabajando(delta, texto) {
    enCurso = Math.max(0, enCurso + delta);
    const chip = $('chipGoogle');
    if (!chip) return;
    chip.hidden = enCurso === 0;
    if (delta > 0) chip.title = texto || 'Consultando a Google';
  }

  function error_(tipo, mensaje) { const e = new Error(mensaje); e.tipo = tipo; return e; }

  /** Convierte «TIPO: mensaje» del servidor en error con tipo. */
  function normalizarError_(err) {
    if (err && err.tipo) return err;
    const texto = String((err && err.message) || err || 'Error desconocido.');
    const m = texto.match(/^(SESION|CLAVE|PERMISO|CUENTA|DATOS|PUERTA): ?([\s\S]*)$/);
    return m ? error_(m[1], m[2]) : error_('OTRO', texto);
  }

  // ============================================================
  // SESIÓN DEL DISPOSITIVO
  // ============================================================
  const Sesion = {
    actual: null,   // { dni, token, contexto, expira, ultimaSinc }

    async cargar() {
      const activa = await Almacen.leer('estado', 'activa');
      if (!activa) return null;
      const s = await Almacen.leer('sesiones', activa.dni);
      if (!s || !s.token) return null;
      if (s.expira <= Date.now()) return { vencida: true, dni: s.dni };
      this.actual = s;
      return s;
    },

    /** Guarda la sesión que entregó Google (respuesta de ingreso o de sincronizar). */
    async guardar(token, contexto) {
      revisarVersion_(contexto);
      // 2.4.0: la lista de CEDI y el último usado quedan en el equipo para la pantalla de ingreso.
      try {
        if (Array.isArray(contexto.cedis) && contexto.cedis.length) localStorage.setItem('cigaa_cedis', JSON.stringify(contexto.cedis));
        if (contexto.cedi) localStorage.setItem('cigaa_cedi', contexto.cedi);
      } catch (e) { /* sin almacenamiento */ }
      const desfase = Date.now() - (contexto.horaServidor || Date.now());
      const tope = Date.now() + CONF.HORAS_SIN_CONEXION * 3600000;
      const expira = Math.min((contexto.expiraSinConexion || tope) + desfase, tope);
      const previa = this.actual && this.actual.dni === contexto.dni ? this.actual : await Almacen.leer('sesiones', contexto.dni);
      this.actual = { dni: contexto.dni, token: token, contexto: contexto, expira: expira, ultimaSinc: (previa && previa.ultimaSinc) || null };
      await Almacen.guardar('sesiones', this.actual);
      await Almacen.guardar('estado', { clave: 'activa', dni: contexto.dni });
      return this.actual;
    },

    async actualizarContexto(contexto, sincronizo) {
      if (!this.actual) return;
      await this.guardar(this.actual.token, contexto);
      if (sincronizo) {
        this.actual.ultimaSinc = Date.now();
        await Almacen.guardar('sesiones', this.actual);
      }
    },

    /** Cierra la sesión en el dispositivo. Los registros pendientes NO se borran. */
    async cerrarLocal() {
      Puerta.cerrar(true);
      if (this.actual) await Almacen.borrar('sesiones', this.actual.dni);
      await Almacen.borrar('estado', 'activa');
      this.actual = null;
    }
  };

  // ============================================================
  // INTERFAZ
  // ============================================================
  const vistas = {};
  let vistaActual = null;

  const Interfaz = {
    armar() {
      const c = Sesion.actual.contexto;
      $('pantallaAcceso').hidden = true;
      $('pantallaApp').hidden = false;
      $('avatar').textContent = iniciales_(c.nombre);
      $('nombreUsuario').textContent = c.nombre;
      $('rolUsuario').textContent = c.nombreRol;
      $('muAvatar').textContent = iniciales_(c.nombre);
      $('muNombre').textContent = c.nombre;
      $('muRol').textContent = c.nombreRol;
      $('muCedi').textContent = c.nombreCedi;
      $('menuNombre').textContent = c.nombre;
      $('menuRol').textContent = c.nombreRol;
      this.pintarCedis();
      this.pintarMenu();
      this.pintarInicio();
      this.pintarConexion();
      this.pintarPendientes();
      if (localStorage.getItem('cigaa_menu') === 'contraido') document.body.classList.add('menu-contraido');
      // Al rearmar (después de sincronizar o cambiar CEDI) la vista no vuelve a consultar Google por sí sola.
      this.mostrarVista(vistaActual && vistas[vistaActual] ? vistaActual : 'inicio', { rearmado: true });
    },

    pintarCedis() {
      const c = Sesion.actual.contexto;
      const html = c.cedis.map(x => '<option value="' + esc(x.id) + '">' + esc(x.nombre) + '</option>').join('');
      ['selectorCedi', 'selectorCediMovil'].forEach(id => { $(id).innerHTML = html; $(id).value = c.cedi; $(id).disabled = c.cedis.length < 2; });
    },

    pintarMenu() {
      const menu = Sesion.actual.contexto.menu;
      let grupo = null;
      $('menuItems').innerHTML = menu.map(m => {
        let h = '';
        if (m.grupo && m.grupo !== grupo) { h += '<h6>' + esc(m.grupo) + '</h6>'; grupo = m.grupo; }
        return h + '<button type="button" class="item' + (m.listo ? '' : ' off') + '" data-vista="' + esc(m.id) + '" title="' + esc(m.titulo) + '">' +
          icono(m.icono) + '<span class="txt">' + esc(m.titulo) + '</span>' + (m.listo ? '' : '<small class="nota">' + esc(m.nota) + '</small>') + '</button>';
      }).join('');
    },

    pintarInicio() {
      const c = Sesion.actual.contexto;
      const h = new Date().getHours();
      $('saludo').textContent = (h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches') + ', ' + primerNombre_(c.nombre);
      $('saludoSub').textContent = 'Estos son los módulos que tiene autorizados en ' + c.nombreCedi + '.';
      const tarjetas = c.menu.filter(m => m.id !== 'inicio').map(m =>
        '<button type="button" class="mod' + (m.listo ? '' : ' off') + '" data-vista="' + esc(m.id) + '"><div class="ic">' + icono(m.icono) + '</div><b>' +
        esc(m.titulo) + '</b><span>' + esc(m.listo ? m.descripcion : 'Disponible en ' + m.nota.toLowerCase().replace('capítulo', 'el capítulo').replace('entrega', 'la entrega')) + '</span></button>');
      $('tarjetasModulos').innerHTML = tarjetas.join('');
    },

    mostrarVista(id, opciones) {
      const item = (Sesion.actual.contexto.menu || []).find(m => m.id === id);
      if (item && !item.listo) return toast(item.titulo + ': disponible en ' + item.nota + '.');
      if (!vistas[id]) return;
      document.querySelectorAll('.vista').forEach(v => { v.hidden = v.id !== 'vista-' + id; });
      document.querySelectorAll('.menu .item[data-vista]').forEach(b => b.classList.toggle('on', b.dataset.vista === id));
      $('tituloVista').textContent = '· ' + vistas[id].titulo;
      vistaActual = id;
      document.body.classList.remove('menu-abierto');
      if (vistas[id].alMostrar) vistas[id].alMostrar(opciones || {});
    },

    /** Punto en el chip de conexión: enlace con Google abierto (sin esperas) o no. */
    pintarEnlace() {
      const chip = $('chipConexion');
      if (chip) chip.classList.toggle('enlace', !!Puerta.conectado());
    },

    pintarConexion() {
      const en = navigator.onLine;
      $('chipConexion').classList.toggle('off', !en);
      $('chipConexion').lastElementChild.textContent = en ? 'Con conexión' : 'Sin conexión';
      $('puntoAcceso').classList.toggle('off', !en);
      $('textoAcceso').textContent = (en ? 'Con conexión' : 'Sin conexión') + ' · Versión ' + VERSION_APP;
      this.pintarPie();
    },

    async pintarPendientes() {
      if (!Sesion.actual) return;
      const n = await Pendientes.contar();
      $('badgePendientes').hidden = !n;
      $('badgePendientes').textContent = n;
      const u = Sesion.actual.ultimaSinc;
      $('ultimaSinc').textContent = u ? 'Última: ' + hora_(u) : 'Sin sincronizar';
      this.pintarPie(n);
    },

    pintarPie(n) {
      if (!Sesion.actual) return;
      if (n === undefined) n = Number($('badgePendientes').textContent) || 0;
      const en = navigator.onLine;
      const hasta = hora_(Sesion.actual.expira);
      const mods = Object.keys(window.CIGAA.versiones || {}).map(k => k + ' ' + window.CIGAA.versiones[k]).join(' · ');
      $('pieIzq').textContent = 'CIGAA – Control Interno de Gestión de Almacenamiento Alpina · Versión ' + VERSION_APP + (mods ? ' · ' + mods : '');
      $('pieDer').innerHTML = '<i class="' + (en ? '' : 'off') + '"></i><span>' +
        (en ? '<span class="largo">Puede trabajar sin conexión hasta </span><span class="solo-corto">Sesión hasta </span>' : 'Sesión sin conexión hasta ') +
        '<b>' + esc(hasta) + '</b><span class="sep2"> | </span><b>' + n + '</b> pendientes<span class="largo"> por sincronizar</span>' +
        '<span class="solo-corto"> | v' + esc(VERSION_APP) + '</span></span>';
    }
  };

  // ---------- eventos de la interfaz ----------
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-vista]');
    if (b && Sesion.actual && $('pantallaApp').contains(b)) Interfaz.mostrarVista(b.dataset.vista);
  });

  // Menú del usuario (nombre o iniciales, arriba a la derecha)
  function menuUsuario(abrir) {
    $('menuUsuario').hidden = !abrir;
    $('btnUsuario').setAttribute('aria-expanded', String(abrir));
  }
  $('btnUsuario').addEventListener('click', e => { e.stopPropagation(); menuUsuario($('menuUsuario').hidden); });
  document.addEventListener('click', e => { if (!$('menuUsuario').hidden && !e.target.closest('.usuario-caja')) menuUsuario(false); });
  $('menuUsuario').addEventListener('click', e => { if (e.target.closest('[data-vista]')) menuUsuario(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') menuUsuario(false); });

  $('btnMenu').addEventListener('click', () => {
    if (window.matchMedia('(max-width: 900px)').matches) document.body.classList.toggle('menu-abierto');
    else {
      const c = document.body.classList.toggle('menu-contraido');
      localStorage.setItem('cigaa_menu', c ? 'contraido' : 'abierto');
    }
  });
  $('capaMenu').addEventListener('click', () => document.body.classList.remove('menu-abierto'));

  ['selectorCedi', 'selectorCediMovil'].forEach(id => $(id).addEventListener('change', e => {
    const cedi = e.target.value;
    const anterior = Sesion.actual.contexto.cedi;
    conGoogle(llamar => llamar('comunCambiarCedi', Sesion.actual.token, cedi), { texto: 'Cambiando de CEDI…' })
      .then(async ctx => {
        await Sesion.actualizarContexto(ctx);
        try { localStorage.setItem('cigaa_cedi', ctx.cedi); } catch (x) { /* */ }
        Interfaz.armar();
        // 2.4.0: los pendientes del CEDI anterior siguen viajando por debajo, cada uno a su CEDI.
        const quedan = await Pendientes.contar();
        toast('CEDI activo: ' + ctx.nombreCedi + (quedan ? ' · enviando ' + quedan + ' pendiente(s) por debajo' : ''));
        if (quedan) autoSincronizar();
      })
      .catch(err => { e.target.value = anterior; manejarError(err); });
  }));

  $('btnSincronizar').addEventListener('click', () => sincronizar());

  window.addEventListener('online', () => Interfaz.pintarConexion());
  window.addEventListener('offline', () => Interfaz.pintarConexion());
  document.querySelectorAll('[data-ojo]').forEach(b => b.addEventListener('click', () => {
    const i = $(b.dataset.ojo);
    i.type = i.type === 'password' ? 'text' : 'password';
    b.textContent = i.type === 'password' ? 'Mostrar' : 'Ocultar';
  }));
  document.querySelectorAll('[data-ojo]').forEach(b => $(b.dataset.ojo).setAttribute('data-con-ojo', ''));
  setInterval(() => { if (Sesion.actual) { verificarVigencia(); Interfaz.pintarPie(); } }, 60000);
  // Con conexión directa, lo pendiente viaja solo: al volver la señal y cada minuto (sin tocar Sincronizar).
  async function autoSincronizar() {
    if (!Api.disponible() || !navigator.onLine || !Sesion.actual || envioEnCurso) return;
    if (!(await Pendientes.contar().catch(() => 0))) return;
    conGoogle(llamar => enviarPendientes(llamar), { fondo: true, texto: 'Enviando lo pendiente' })
      .then(t => { if (t.avisos.length) mensaje('Revise', t.avisos.join('\n'), 'error'); })
      .catch(err => { if (err && (err.tipo === 'SESION' || err.tipo === 'CLAVE')) manejarError(err); });
  }
  window.addEventListener('online', () => setTimeout(autoSincronizar, 1500));
  // 2.3.1: el celular pausa los relojes con la pantalla apagada o en otra aplicación. Al volver a CIGAA
  // (o al volver la señal) se envía lo pendiente y la vista abierta se refresca de inmediato, por detrás.
  let ultimoVolver = 0;
  const volver = () => {
    if (!Sesion.actual || document.hidden || Date.now() - ultimoVolver < 3000) return;
    ultimoVolver = Date.now();
    autoSincronizar();
    window.dispatchEvent(new Event('cigaa:volver'));
  };
  document.addEventListener('visibilitychange', volver);
  window.addEventListener('focus', volver);
  window.addEventListener('online', () => setTimeout(volver, 1500));
  setInterval(autoSincronizar, 60000);

  // Indicador «Google…» (solicitudes por detrás) junto al chip de conexión.
  (function () {
    const chip = document.createElement('div');
    chip.className = 'chip-google'; chip.id = 'chipGoogle'; chip.hidden = true;
    chip.innerHTML = '<i></i><span>Google…</span>';
    const con = $('chipConexion');
    if (con && con.parentNode) con.parentNode.insertBefore(chip, con);
  })();
  // Cada 30 s se comprueba que el enlace con Google siga vivo; si no, se olvida y el próximo toque lo reabre.
  setInterval(() => {
    if (!Puerta.conectado() || Puerta.activos > 0) return Interfaz.pintarEnlace();
    Puerta.vivo().then(v => { if (!v) Puerta.olvidar(); else Interfaz.pintarEnlace(); });
  }, 30000);

  // ============================================================
  // SINCRONIZAR
  // ============================================================
  // Cada capítulo puede reaccionar al resultado de sus registros: trasSincronizar[tipo](resultado, registro).
  const trasSincronizar = {};

  /** Envía los pendientes por un enlace ya abierto (llamar) y procesa las respuestas. Uno a la vez. */
  let envioEnCurso = null;
  function enviarPendientes(llamar) {
    if (!envioEnCurso) envioEnCurso = enviarPendientes_(llamar).finally(() => { envioEnCurso = null; });
    return envioEnCurso;
  }
  async function enviarPendientes_(llamar) {
    const items = await Pendientes.lista().catch(() => []);
    const lote = items.map(p => ({ id: p.id, tipo: p.tipo, datos: p.datos, creado: p.creado, cedi: p.cedi || '' }));
    // Por la vía directa cada envío va en una dirección web: se parte en tandas pequeñas.
    const tandas = [];
    let actual = [];
    for (const x of lote) {
      if (actual.length && encodeURIComponent(JSON.stringify(actual.concat([x]))).length > 5500) { tandas.push(actual); actual = []; }
      actual.push(x);
    }
    if (actual.length || !tandas.length) tandas.push(actual);
    const r = { resultados: [], contexto: null };
    for (const t of tandas) {
      const parcial = await llamar('comunSincronizar', Sesion.actual.token, t);
      r.resultados = r.resultados.concat(parcial.resultados || []);
      r.contexto = parcial.contexto;
    }
    let revisar = 0, errores = 0;
    const avisos = [];
    for (const res of r.resultados || []) {
      const item = items.find(p => p.id === res.id);
      if (res.estado === 'CONFIRMADO' || res.estado === 'DUPLICADO' || res.estado === 'REVISAR') {
        if (res.estado === 'REVISAR') { revisar++; if (res.mensaje) avisos.push(res.mensaje); }
        await Almacen.borrar('pendientes', res.id);
      } else {
        errores++;
        if (res.mensaje) avisos.push(res.mensaje + ' (queda pendiente; se reintenta en la próxima sincronización)');
        if (item) { item.estado = 'ERROR'; item.error = res.mensaje || ''; await Almacen.guardar('pendientes', item); }
      }
      const f = item && trasSincronizar[item.tipo];
      if (f) { try { await f(res, item); } catch (e) { /* el capítulo maneja sus errores */ } }
    }
    await Sesion.actualizarContexto(r.contexto, true);
    Interfaz.pintarPendientes();
    Interfaz.pintarPie();
    return { enviados: lote.length, revisar: revisar, errores: errores, avisos: avisos };
  }

  async function sincronizar() {
    if (!Sesion.actual) return;
    const boton = $('btnSincronizar');
    if (boton.classList.contains('girando')) return;
    boton.classList.add('girando');
    try {
      // conGoogle se llama de inmediato (mismo toque); el lote se arma mientras Google conecta.
      const t = await conGoogle(llamar => enviarPendientes(llamar), { texto: 'Sincronizando con Google…', fondo: Api.disponible() });
      Interfaz.armar();
      if (t.avisos.length) mensaje('Registros para revisar', t.avisos.join('\n'), 'error');
      else toast(t.enviados ? (t.enviados - t.errores) + ' registro(s) sincronizados' + (t.errores ? '; ' + t.errores + ' con error' : '') : 'Sincronizado. Su sesión se renovó.');
    } catch (err) {
      manejarError(err);
    } finally {
      boton.classList.remove('girando');
    }
  }

  // ============================================================
  // ERRORES, MENSAJES Y VIGENCIA
  // ============================================================
  function manejarError(err) {
    err = normalizarError_(err);
    if (err.tipo === 'SESION') {
      Sesion.cerrarLocal().then(() => window.CIGAA.acceso.mostrarIngreso(err.message + ' Sus registros pendientes se conservan.', 'info'));
      return;
    }
    if (err.tipo === 'CLAVE') return window.CIGAA.acceso.mostrarCambioObligatorio();
    if (err.tipo === 'SINENLACE') return toast(err.message);         // no interrumpe: se reintenta solo
    mensaje(err.tipo === 'SINRED' ? 'Sin conexión' : err.tipo === 'PERMISO' ? 'Sin permiso' : 'No se pudo completar', err.message, 'error');
  }

  async function verificarVigencia() {
    if (Sesion.actual && Sesion.actual.expira <= Date.now()) {
      await Sesion.cerrarLocal();
      window.CIGAA.acceso.mostrarIngreso('Su sesión terminó (dura máximo ' + CONF.HORAS_SIN_CONEXION + ' horas). Ingrese de nuevo; sus registros pendientes se conservan.', 'info');
    }
  }

  function mensaje(titulo, texto, tipo) {
    $('msgTitulo').textContent = titulo;
    $('msgTexto').textContent = texto;
    document.querySelector('#msgbox .msg').classList.toggle('error', tipo === 'error');
    $('msgbox').hidden = false;
    $('msgAceptar').focus();
  }
  $('msgAceptar').addEventListener('click', () => { $('msgbox').hidden = true; });

  let tToast = null;
  function toast(texto) {
    $('toast').textContent = texto;
    $('toast').hidden = false;
    clearTimeout(tToast);
    tToast = setTimeout(() => { $('toast').hidden = true; }, 3200);
  }

  function mostrarConectando(si, texto) {
    $('conectando').hidden = !si;
    if (si) $('conectandoTexto').textContent = texto || 'Un momento, por favor.';
  }

  function mensajeEn(id, texto, tipo) {
    const el = $(id);
    el.hidden = !texto;
    el.textContent = texto || '';
    el.className = 'mensaje ' + (tipo || 'error');
  }

  function hora_(ms) {
    return new Date(ms).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', hour12: true });
  }
  function iniciales_(nombre) {
    return String(nombre || '').trim().split(/\s+/).slice(0, 2).map(p => p.charAt(0)).join('').toUpperCase() || '--';
  }
  function primerNombre_(nombre) {
    const p = String(nombre || '').trim().split(/\s+/)[0] || '';
    return p.charAt(0) + p.slice(1).toLowerCase();
  }

  // ============================================================
  // ARRANQUE
  // ============================================================
  async function iniciar() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(() => { /* sin trabajo sin conexión en este navegador */ });
    }
    Puerta.detectarDirecto();
    Interfaz.pintarConexion();
    let s = null;
    try { s = await Sesion.cargar(); } catch (e) { s = null; }
    if (s && !s.vencida) {
      if (s.contexto.debeCambiarClave) return window.CIGAA.acceso.mostrarCambioObligatorio();
      return Interfaz.armar();
    }
    if (s && s.vencida) {
      await Almacen.borrar('estado', 'activa');
      return window.CIGAA.acceso.mostrarIngreso('Su sesión terminó (dura máximo ' + CONF.HORAS_SIN_CONEXION + ' horas). Ingrese de nuevo; sus registros pendientes se conservan.', 'info');
    }
    window.CIGAA.acceso.mostrarIngreso();
  }

  window.CIGAA = {
    $: $, esc: esc, conGoogle: conGoogle, Api: Api, autoSincronizar: () => autoSincronizar(), enlaceAbierto: enlaceAbierto, enviarPendientes: enviarPendientes, trasSincronizar: trasSincronizar, Sesion: Sesion, Pendientes: Pendientes, Interfaz: Interfaz, Puerta: Puerta, Almacen: Almacen,
    registrarVista: (id, def) => {
      // Cada capítulo puede traer su propia pantalla: si no existe en index.html, se crea aquí.
      if (!document.getElementById('vista-' + id)) {
        const s = document.createElement('section');
        s.className = 'vista';
        s.id = 'vista-' + id;
        s.hidden = true;
        if (def.html) s.innerHTML = def.html;
        $('contenido').appendChild(s);
      }
      vistas[id] = def;
      if (def.alCrear) def.alCrear(document.getElementById('vista-' + id));
    },
    icono: icono,
    versiones: {},          // cada capítulo anota su versión (se ve en el pie)
    mostrarVista: id => Interfaz.mostrarVista(id),
    manejarError: manejarError, normalizarError: normalizarError_, mensaje: mensaje, mensajeEn: mensajeEn, toast: toast,
    acceso: null,           // lo define usuarios-acceso.js
    iniciar: iniciar
  };
  vistas.inicio = { titulo: 'Inicio' };

  // ---------- Preferencias del usuario en este equipo ----------
  const Preferencias = {
    clave_() { return 'cigaa_pref_' + (Sesion.actual ? Sesion.actual.dni : ''); },
    todas_() { try { return JSON.parse(localStorage.getItem(this.clave_()) || '{}'); } catch (e) { return {}; } },
    leer(nombre, defecto) { const v = this.todas_()[nombre]; return v === undefined ? defecto : v; },
    guardar(nombre, valor) { const t = this.todas_(); t[nombre] = valor; try { localStorage.setItem(this.clave_(), JSON.stringify(t)); } catch (e) { /* sin acción */ } }
  };
  window.CIGAA.Preferencias = Preferencias;
  vistas.preferencias = {
    titulo: 'Preferencias',
    alMostrar() {
      $('prefProgramacion').value = String(Preferencias.leer('prog_refresco_min', 0.5));
      $('msjPref').hidden = true;
      // Tiempos reales de Google en este equipo (para encontrar dónde se pierde tiempo).
      let caja = $('prefTiempos');
      if (!caja) {
        caja = document.createElement('div');
        caja.id = 'prefTiempos';
        caja.className = 'tiempos';
        $('msjPref').parentNode.appendChild(caja);
      }
      const filas = Puerta.tiempos.map(t => '<tr><td>' + esc(t.hora) + '</td><td>' + esc(t.que) + '</td><td>' + (t.ms / 1000).toFixed(1) + ' s</td></tr>').join('');
      caja.innerHTML = '<h3>Tiempos de Google en este equipo</h3><p class="sub">Conexión: ' + (Api.disponible() ? 'directa (sin ventanas' + (Api.modo() === 'script' ? ', con la cuenta Alpina del equipo' : '') + ')' : 'por ventana de Google · enlace ' + (Puerta.conectado() ? 'abierto' : 'cerrado')) + '</p>' +
        (filas ? '<table>' + filas + '</table>' : '<p class="sub">Aún no hay consultas en esta sesión.</p>');
    }
  };
  document.addEventListener('DOMContentLoaded', () => {
    $('prefProgramacion').addEventListener('change', e => {
      Preferencias.guardar('prog_refresco_min', Number(e.target.value));
      mensajeEn('msjPref', 'Guardado.', 'ok');
    });
  });
  document.addEventListener('DOMContentLoaded', () => window.CIGAA.iniciar());
})();
