/* CIGAA v2.4.0 · usuarios-acceso.js */
/*
 * CIGAA · usuarios/usuarios-acceso.js · Capítulo 1: ingreso y contraseñas
 * ------------------------------------------------------------------------
 * Ingreso, recuperación (3 pasos), cambio obligatorio, cambio voluntario y cierre de sesión.
 * Todo lo que va a Google pasa por CIGAA.conGoogle (Puerta), que se llama dentro del clic.
 */
(function () {
  'use strict';
  const C = window.CIGAA;
  const $ = C.$;
  const soloNumeros = v => String(v || '').replace(/\D/g, '');
  const TIPOS_SANGRE = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

  function validarClave(clave, confirma) {
    if (clave.length < 8) return 'La contraseña debe tener mínimo 8 caracteres.';
    if (!/[A-Z]/.test(clave)) return 'La contraseña debe tener al menos una mayúscula.';
    if (!/[0-9]/.test(clave)) return 'La contraseña debe tener al menos un número.';
    if (confirma !== undefined && clave !== confirma) return 'Las contraseñas no coinciden.';
    return '';
  }

  function mostrarTarjeta(id) {
    $('pantallaApp').hidden = true;
    $('pantallaAcceso').hidden = false;
    ['tarjetaIngreso', 'tarjetaRecuperar', 'tarjetaCambio'].forEach(t => { $(t).hidden = t !== id; });
    $('pieAcceso').hidden = id !== 'tarjetaIngreso';
    C.Interfaz.pintarConexion();
  }

  function ocupado(boton, si, texto) {
    boton.disabled = si;
    if (texto) boton.textContent = texto;
  }

  // ============================================================
  // INGRESO
  // ============================================================
  // 2.4.0 (José, 31-dic): se ingresa a UN CEDI. La lista sale de Google (Cigaa_Cedis) y queda en el equipo.
  function leerLocal(clave, defecto) { try { return JSON.parse(localStorage.getItem(clave)) || defecto; } catch (e) { return defecto; } }
  function pintarCedisIngreso(lista) {
    const sel = $('ingCedi');
    const ultimo = localStorage.getItem('cigaa_cedi') || '';
    if (!lista.length) { sel.innerHTML = '<option value="">' + (navigator.onLine ? 'Cargando CEDI…' : 'Sin conexión') + '</option>'; return; }
    sel.innerHTML = lista.map(c => '<option value="' + C.esc(c.id) + '">' + C.esc(c.nombre) + '</option>').join('');
    if (lista.some(c => c.id === ultimo)) sel.value = ultimo;
  }
  function cargarCedisIngreso() {
    pintarCedisIngreso(leerLocal('cigaa_cedis', []));
    if (!navigator.onLine) return;
    C.conGoogle(llamar => llamar('usuariosCedisIngreso'), { fondo: true, texto: 'Consultando los CEDI' })
      .then(r => {
        if (!r || !r.ok || !Array.isArray(r.cedis)) return;
        try { localStorage.setItem('cigaa_cedis', JSON.stringify(r.cedis)); } catch (e) { /* */ }
        pintarCedisIngreso(r.cedis);
      })
      .catch(() => { /* con la lista guardada, o Google escoge el único CEDI activo */ });
  }

  function mostrarIngreso(texto, tipo) {
    cargarCedisIngreso();
    mostrarTarjeta('tarjetaIngreso');
    $('ingClave').value = '';
    C.mensajeEn('msjIngreso', texto || '', tipo);
    ($('ingCelular').value ? $('ingClave') : $('ingCelular')).focus();
  }

  $('tarjetaIngreso').addEventListener('submit', e => {
    e.preventDefault();
    const celular = soloNumeros($('ingCelular').value);
    const clave = $('ingClave').value;
    if (!celular || !clave) return C.mensajeEn('msjIngreso', 'Ingrese su celular y su contraseña.');
    C.mensajeEn('msjIngreso', '');
    const boton = $('btnIngresar');
    ocupado(boton, true, 'Ingresando…');
    const cedi = $('ingCedi').value;
    if (cedi) { try { localStorage.setItem('cigaa_cedi', cedi); } catch (x) { /* */ } }
    C.conGoogle(llamar => llamar('usuariosIniciarSesion', celular, clave, cedi), { texto: 'Verificando sus datos…', sensible: true })
      .then(async r => {
        if (!r || !r.ok) return C.mensajeEn('msjIngreso', (r && r.mensaje) || 'No fue posible ingresar.');
        $('ingClave').value = '';
        await C.Sesion.guardar(r.token, r.contexto);
        if (r.contexto.debeCambiarClave) mostrarCambioObligatorio(clave);
        else C.Interfaz.armar();
      })
      .catch(err => C.mensajeEn('msjIngreso', C.normalizarError(err).message))
      .finally(() => ocupado(boton, false, 'Ingresar'));
  });

  // ============================================================
  // RECUPERAR CONTRASEÑA (paso 1: datos · paso 2: preguntas · paso 3: nueva contraseña)
  // ============================================================
  const rec = { paso: 1, reto: null, preguntas: [] };

  function pasoRecuperar(n, subtitulo) {
    rec.paso = n;
    [1, 2, 3].forEach(k => { $('recPaso' + k).hidden = k !== n; });
    document.querySelectorAll('#tarjetaRecuperar .pasos i').forEach(i => i.classList.toggle('on', Number(i.dataset.paso) <= n));
    $('recSub').textContent = subtitulo;
    $('btnRecuperar').textContent = n === 3 ? 'Guardar contraseña' : 'Continuar';
  }

  function reiniciarRecuperacion(texto) {
    rec.reto = null;
    rec.preguntas = [];
    $('recPreguntas').innerHTML = '';
    $('recClave').value = '';
    $('recConfirma').value = '';
    pasoRecuperar(1, 'Paso 1 de 3 · Ingrese su celular y su documento.');
    C.mensajeEn('msjRecuperar', texto || '', 'error');
  }

  $('btnOlvido').addEventListener('click', () => {
    $('recCelular').value = $('ingCelular').value;
    $('recDocumento').value = '';
    reiniciarRecuperacion();
    mostrarTarjeta('tarjetaRecuperar');
    ($('recCelular').value ? $('recDocumento') : $('recCelular')).focus();
  });

  $('btnRecVolver').addEventListener('click', () => { reiniciarRecuperacion(); mostrarIngreso(); });

  $('tarjetaRecuperar').addEventListener('submit', e => {
    e.preventDefault();
    C.mensajeEn('msjRecuperar', '');
    const boton = $('btnRecuperar');

    if (rec.paso === 1) {
      const celular = soloNumeros($('recCelular').value), documento = soloNumeros($('recDocumento').value);
      if (!celular || !documento) return C.mensajeEn('msjRecuperar', 'Ingrese su celular y su documento.');
      ocupado(boton, true);
      C.conGoogle(llamar => llamar('usuariosIniciarRecuperacion', celular, documento, $('ingCedi').value), { texto: 'Verificando sus datos…' })
        .then(r => {
          if (!r || !r.ok) return C.mensajeEn('msjRecuperar', (r && r.mensaje) || 'No fue posible continuar.');
          rec.reto = r.reto;
          rec.preguntas = r.preguntas;
          pintarPreguntas(r.preguntas);
          $('recAviso').textContent = 'Tiene ' + r.minutos + ' minutos. Si las respuestas no coinciden, deberá empezar de nuevo.';
          pasoRecuperar(2, 'Paso 2 de 3 · Hola, ' + capital(r.nombre) + '. Responda estas preguntas.');
          const primero = $('recPreguntas').querySelector('[data-pregunta]');
          if (primero) primero.focus();
        })
        .catch(err => C.mensajeEn('msjRecuperar', C.normalizarError(err).message))
        .finally(() => ocupado(boton, false));
      return;
    }

    if (rec.paso === 2) {
      const vacia = Array.from($('recPreguntas').querySelectorAll('[data-pregunta]')).some(c => !String(c.value).trim());
      if (vacia) return C.mensajeEn('msjRecuperar', 'Responda todas las preguntas.');
      pasoRecuperar(3, 'Paso 3 de 3 · Cree su nueva contraseña.');
      $('recClave').focus();
      return;
    }

    const clave = $('recClave').value, confirma = $('recConfirma').value;
    const problema = validarClave(clave, confirma);
    if (problema) return C.mensajeEn('msjRecuperar', problema);
    const respuestas = {};
    $('recPreguntas').querySelectorAll('[data-pregunta]').forEach(c => { respuestas[c.dataset.pregunta] = c.value; });
    ocupado(boton, true);
    C.conGoogle(llamar => llamar('usuariosCompletarRecuperacion', rec.reto, respuestas, clave), { texto: 'Guardando su contraseña…', sensible: true })
      .then(r => {
        if (r && r.ok) {
          const celular = $('recCelular').value;
          reiniciarRecuperacion();
          $('ingCelular').value = celular;
          return mostrarIngreso(r.mensaje, 'ok');
        }
        if (r && r.reiniciar) return reiniciarRecuperacion(r.mensaje);
        C.mensajeEn('msjRecuperar', (r && r.mensaje) || 'No fue posible guardar la contraseña.');
      })
      .catch(err => C.mensajeEn('msjRecuperar', C.normalizarError(err).message))
      .finally(() => ocupado(boton, false, rec.paso === 3 ? 'Guardar contraseña' : 'Continuar'));
  });

  function pintarPreguntas(preguntas) {
    const caja = $('recPreguntas');
    caja.innerHTML = '';
    preguntas.forEach((p, k) => {
      const id = 'recResp' + k;
      const etiqueta = document.createElement('label');
      etiqueta.htmlFor = id;
      etiqueta.textContent = p.texto;
      const campo = document.createElement('div');
      campo.className = 'campo simple';
      let control;
      if (p.tipo === 'SANGRE') {
        control = document.createElement('select');
        control.innerHTML = '<option value="">Seleccione…</option>' + TIPOS_SANGRE.map(s => '<option>' + s + '</option>').join('');
      } else {
        control = document.createElement('input');
        control.type = p.tipo === 'FECHA' ? 'date' : 'text';
        control.autocomplete = 'off';
        control.maxLength = 60;
      }
      control.id = id;
      control.dataset.pregunta = p.id;
      campo.appendChild(control);
      caja.appendChild(etiqueta);
      caja.appendChild(campo);
    });
  }

  function capital(t) { t = String(t || ''); return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase(); }

  // ============================================================
  // CAMBIO OBLIGATORIO (contraseña temporal)
  // ============================================================
  function mostrarCambioObligatorio(claveTemporal) {
    mostrarTarjeta('tarjetaCambio');
    $('camActual').value = claveTemporal || '';
    $('camNueva').value = '';
    $('camConfirma').value = '';
    C.mensajeEn('msjCambio', '');
    (claveTemporal ? $('camNueva') : $('camActual')).focus();
  }

  $('tarjetaCambio').addEventListener('submit', e => {
    e.preventDefault();
    const actual = $('camActual').value, nueva = $('camNueva').value, confirma = $('camConfirma').value;
    if (!actual) return C.mensajeEn('msjCambio', 'Ingrese la contraseña temporal.');
    const problema = validarClave(nueva, confirma);
    if (problema) return C.mensajeEn('msjCambio', problema);
    const boton = $('btnCambiar');
    ocupado(boton, true);
    C.conGoogle(llamar => llamar('usuariosCambiarClave', C.Sesion.actual.token, actual, nueva), { texto: 'Guardando su contraseña…', sensible: true })
      .then(async r => {
        if (!r || !r.ok) return C.mensajeEn('msjCambio', (r && r.mensaje) || 'No fue posible guardar.');
        await C.Sesion.actualizarContexto(r.contexto);
        C.Interfaz.armar();
        C.toast('Contraseña creada. Bienvenido a CIGAA.');
      })
      .catch(err => {
        err = C.normalizarError(err);
        if (err.tipo === 'SESION') return C.manejarError(err);
        C.mensajeEn('msjCambio', err.message);
      })
      .finally(() => ocupado(boton, false));
  });

  $('btnCambioSalir').addEventListener('click', () => cerrarSesion());

  // ============================================================
  // CAMBIAR CONTRASEÑA (desde el menú)
  // ============================================================
  C.registrarVista('clave', {
    titulo: 'Cambiar contraseña',
    alMostrar: () => {
      $('formClave').reset();
      C.mensajeEn('msjClave', navigator.onLine ? '' : 'Necesita conexión para cambiar la contraseña.', 'info');
    }
  });

  $('formClave').addEventListener('submit', e => {
    e.preventDefault();
    const actual = $('clvActual').value, nueva = $('clvNueva').value, confirma = $('clvConfirma').value;
    if (!actual) return C.mensajeEn('msjClave', 'Ingrese su contraseña actual.');
    const problema = validarClave(nueva, confirma);
    if (problema) return C.mensajeEn('msjClave', problema);
    const boton = $('btnGuardarClave');
    ocupado(boton, true);
    C.conGoogle(llamar => llamar('usuariosCambiarClave', C.Sesion.actual.token, actual, nueva), { texto: 'Guardando su contraseña…', sensible: true })
      .then(async r => {
        if (!r || !r.ok) return C.mensajeEn('msjClave', (r && r.mensaje) || 'No fue posible guardar.');
        await C.Sesion.actualizarContexto(r.contexto);
        $('formClave').reset();
        C.mensajeEn('msjClave', 'Contraseña actualizada.', 'ok');
      })
      .catch(err => {
        err = C.normalizarError(err);
        if (err.tipo === 'SESION') return C.manejarError(err);
        C.mensajeEn('msjClave', err.message);
      })
      .finally(() => ocupado(boton, false));
  });

  // ============================================================
  // CERRAR SESIÓN
  // ============================================================
  async function cerrarSesion() {
    const s = C.Sesion.actual;
    // Primero se abre la conexión con Google (debe ser en el mismo toque) para invalidar la sesión allá.
    // Si no se logra, la sesión vence sola en Google y el token se borra de este equipo.
    const enGoogle = s && navigator.onLine
      ? C.conGoogle(llamar => llamar('usuariosCerrarSesion', s.token), { texto: 'Cerrando sesión…' }).catch(() => {})
      : Promise.resolve();
    const pendientes = await C.Pendientes.contar().catch(() => 0);
    await enGoogle;
    await C.Sesion.cerrarLocal();
    mostrarIngreso(pendientes ? 'Sesión cerrada. Quedan ' + pendientes + ' registro(s) sin sincronizar en este equipo; se enviarán cuando vuelva a ingresar.' : 'Sesión cerrada.', pendientes ? 'info' : 'ok');
  }
  $('btnCerrarSesion').addEventListener('click', () => cerrarSesion());

  C.acceso = { mostrarIngreso: mostrarIngreso, mostrarCambioObligatorio: mostrarCambioObligatorio, cerrarSesion: cerrarSesion };
})();
