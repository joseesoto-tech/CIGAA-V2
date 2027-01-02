/* CIGAA v2.6.0 · recepcion-programacion.js */
/*
 * CIGAA · recepcion/recepcion-programacion.js · Capítulo 2.1: Programación de recepción
 * --------------------------------------------------------------------------------------
 * Lista por remolque, 6 etiquetas que filtran (tocar otra vez quita el filtro) y búsqueda inmediata por
 * remisión, remolque y material (en el equipo).
 * Cero esperas (2.1.5):
 *   - Ver: siempre al instante con lo guardado en el equipo; Google actualiza por detrás.
 *   - Recibir: el recibo empieza al instante con lo descargado por adelantado (esperados + maestro) y queda
 *     como registro RECEPCION_INICIO; Google lo confirma por detrás con el estado real de la hoja.
 *     Si Google lo rechaza (p. ej. ya recibido), se avisa y el recibo local se anula.
 */
(function () {
  'use strict';
  const C = window.CIGAA;
  const esc = C.esc;
  C.versiones.Recepción = '2.6.0';

  const ETIQUETAS = [
    { id: 'ESPERA', titulo: 'En espera', texto: 'Pendientes por descargar', clase: 'espera' },
    { id: 'RECIBO', titulo: 'En recibo', texto: 'Se están recibiendo', clase: 'recibo' },
    { id: 'RECIBIDO', titulo: 'Recibidos', texto: 'Terminados hoy', clase: 'ok' },
    { id: 'BODEGA', titulo: 'En bodega', texto: 'Listos para descargar', clase: '' },
    { id: 'PARQUEADERO', titulo: 'Parqueadero', texto: 'Hay que acercarlos', clase: '' },
    { id: 'TRANSITO', titulo: 'Tránsito', texto: 'En camino, sin despachar o sin información', clase: '' }
  ];
  const NOMBRE_ESTADO = { ESPERA: 'En espera', RECIBO: 'En recibo', RECIBIDO: 'Recibido' };
  const NOMBRE_GRUPO = { BODEGA: 'EN BODEGA', PARQUEADERO: 'PARQUEADERO', TRANSITO: 'TRÁNSITO' };
  const TIPO_INICIO = 'RECEPCION_INICIO';
  const TIPO_ANULAR = 'RECEPCION_ANULAR';
  const TIPO_VALIDAR = 'RECEPCION_VALIDAR';
  const TIPO_REABRIR = 'RECEPCION_REABRIR', TIPO_REVERSAR = 'RECEPCION_REVERSAR';

  let datos = null;            // respuesta de recepcionProgramacion (+ recibos por confirmar de este equipo)
  let filtro = '';             // etiqueta activa
  let raiz = null;
  let memo = null;             // { cedi, dni, ts, datos } última consulta de esta sesión
  let base = null;             // maestro, embalajes, reglas y configuración (con su firma)
  let actualizando = false;
  let secuencia = 0;           // cada consulta lleva un número: una respuesta vieja nunca pisa una más nueva
  let aplicada = 0;

  const HTML = `
    <div class="rec-cab">
      <div><h2>Programación de recepción</h2><p data-r="subtitulo">Pedidos que vienen en camino · Toque una tarjeta para filtrar; tóquela otra vez para quitar el filtro.</p></div>
      <div class="rec-cab-der"><span class="rec-hora" data-r="hora"></span><button type="button" class="rec-bt sec" data-r="actualizar">↻ Actualizar</button></div>
    </div>
    <button type="button" class="rec-validar" data-r="validar" hidden></button>
    <div class="rec-kpis" data-r="kpis"></div>
    <div class="rec-busq">
      <div><label>Remisión</label><input data-r="remision" inputmode="search" placeholder="Número de remisión" autocomplete="off"></div>
      <div><label>Remolque</label><input data-r="remolque" inputmode="search" placeholder="Número de remolque" autocomplete="off"></div>
      <div><label>Material</label><input data-r="material" inputmode="search" placeholder="Código o descripción" autocomplete="off"></div>
    </div>
    <table class="rec-tabla">
      <thead><tr><th>Remolque · Placa</th><th>Remisiones / Documentos</th><th>Suministrador</th><th>Almac.</th><th>Llegada estimada</th><th>Ubicación</th><th>Estado</th><th></th></tr></thead>
      <tbody data-r="filas"></tbody>
    </table>
    <div class="rec-lista" data-r="lista"></div>
    <div class="rec-vacio" data-r="vacio" hidden></div>`;


  C.registrarVista('programacion', {
    titulo: 'Programación de recepción',
    html: HTML,
    alCrear: v => { raiz = v; conectar(); },
    alMostrar: op => cargar(op)
  });

  function el(nombre) { return raiz.querySelector('[data-r="' + nombre + '"]'); }
  function visible() { return raiz && !raiz.hidden; }
  function minutosPref() { return Number(C.Preferencias.leer('prog_refresco_min', 0.5)); }
  function clave(sufijo) { const s = C.Sesion.actual; return sufijo + '_' + s.contexto.cedi + (sufijo === 'programacion' ? '' : '_' + s.dni); }

  // ---------- Carga ----------
  // Se muestra al instante lo del equipo. Google se consulta (sin bloquear la pantalla) si la última consulta
  // es más vieja que la preferencia del usuario o si no hay nada guardado. Esta función corre dentro del
  // toque del menú: si hay que abrir el enlace con Google, Chrome lo permite.
  function cargar(op) {
    const s = C.Sesion.actual;
    // Maestro guardado en el equipo (para iniciar recibos sin esperar a Google).
    if (!base || base.dni !== s.dni) {
      base = null;
      C.Almacen.leer('estado', clave('recepcion_base')).then(x => { if (x && !base) base = Object.assign({ dni: s.dni }, x.base); }).catch(() => {});
    }
    const minutos = minutosPref();
    const propio = memo && memo.cedi === s.contexto.cedi && memo.dni === s.dni;
    // 2.3.17 (José, 31-dic): con conexión se muestra lo REAL. Mientras Google responde, lo guardado se ve atenuado,
    // con «Actualizando…», y no se puede tocar. Sin conexión se ve lo guardado con su hora.
    if (propio) {
      datos = memo.datos;
      // 2.4.0: si la última actualización tiene menos de 30 s, se muestra sin esperar a Google.
      const viejo = minutos !== 0 && Date.now() - memo.ts >= 30000;
      const consultar = viejo && navigator.onLine && !(op && op.rearmado);
      esperandoGoogle(consultar);
      pintar(consultar ? 'Datos de las ' + datos.hora : 'Actualizado a las ' + datos.hora);
      if (consultar) actualizar();
      return;
    }
    datos = null;
    const consultar = navigator.onLine && !(op && op.rearmado) && minutos !== 0;
    esperandoGoogle(consultar);
    if (consultar) actualizar();
    C.Almacen.leer('estado', clave('programacion')).then(async guardado => {
      if (guardado && !datos) {
        datos = guardado.datos;
        await marcarPorConfirmar();
        pintar('Datos de las ' + guardado.datos.hora + (navigator.onLine ? '' : ' · sin conexión'));
        if (actualizando) esperandoGoogle(true);
      } else if (!guardado && !datos) {
        mostrarVacio(!navigator.onLine ? 'Sin conexión y sin datos guardados en este equipo. Conéctese y toque Actualizar.'
          : minutos === 0 ? 'Toque Actualizar para consultar la programación.' : 'Consultando la programación…');
      }
    }).catch(() => {});
  }

  /**
   * 2.3.17: lo guardado en el equipo, atenuado y sin poder tocarse, mientras llega lo real de Google.
   * Nunca más de 30 s: si Google no responde, se libera y dice de qué hora son los datos.
   */
  let relojEspera = null;
  function esperandoGoogle(si) {
    if (!raiz) return;
    clearTimeout(relojEspera);
    raiz.classList.toggle('rec-esperando', !!si);
    let aviso = raiz.querySelector('.rec-esperando-aviso');
    if (si) {
      if (!aviso) { aviso = document.createElement('div'); aviso.className = 'rec-esperando-aviso'; raiz.insertBefore(aviso, el('kpis')); }
      aviso.textContent = '⏳ Actualizando la programación con Google…';
      relojEspera = setTimeout(() => {
        esperandoGoogle(false);
        if (visible() && datos) el('hora').textContent = 'Datos de las ' + datos.hora + ' · Google no respondió';
      }, 30000);
    } else if (aviso) aviso.remove();
  }

  /** Consulta a Google sin bloquear la pantalla (indicador «Google…» arriba). */
  function actualizar() {
    if (actualizando) return;
    actualizando = true;
    const s = C.Sesion.actual;
    C.conGoogle(llamar => traerConPendientes(llamar), { fondo: true, texto: 'Actualizando la programación' })
      .then(r => { esperandoGoogle(false); if (r.t && r.t.avisos.length) C.mensaje('Revise', r.t.avisos.join('\n'), 'error'); })
      .catch(err => {
        esperandoGoogle(false);
        if (datos && visible()) el('hora').textContent = 'Datos de las ' + datos.hora + ' · sin respuesta de Google';
        if (!datos) mostrarVacio('No se pudo consultar la programación. Se reintenta solo; también puede tocar Actualizar.');
        if (err && (err.tipo === 'SESION' || err.tipo === 'CLAVE' || err.tipo === 'PERMISO')) C.manejarError(err);
        else if (visible()) C.toast('Sin respuesta de Google: se muestra lo guardado y se reintenta solo.');
      })
      .finally(() => { actualizando = false; });
  }

  // Con el enlace abierto (PC o entrada por Google), la lista se mantiene al día sola mientras está a la vista.
  setInterval(() => {
    if (!visible() || !memo || !C.enlaceAbierto() || actualizando) return;
    const minutos = minutosPref();
    if (minutos !== 0 && Date.now() - memo.ts >= minutos * 60000) actualizar();
  }, 5000);
  // Al volver a CIGAA (pantalla encendida, otra aplicación, regresa la señal): refrescar ya.
  window.addEventListener('cigaa:volver', () => {
    if (visible() && memo && navigator.onLine && minutosPref() !== 0 && Date.now() - memo.ts >= 5000) actualizar();
  });

  /**
   * Un solo viaje: primero entrega a Google los registros pendientes del equipo (p. ej. recibos iniciados
   * sin enlace) y después trae la programación ya actualizada.
   */
  async function traerConPendientes(llamar) {
    const s = C.Sesion.actual;
    const hay = (await C.Pendientes.lista().catch(() => [])).length > 0;
    const t = hay ? await C.enviarPendientes(llamar) : null;
    const n = ++secuencia;
    const prog = await llamar('recepcionProgramacion', s.token, base ? base.firma : '');
    await recibirProgramacion(prog, n);
    return { t: t, prog: prog };
  }

  /** Guarda y pinta una programación recién traída de Google. n: número de la consulta (las viejas se ignoran). */
  async function recibirProgramacion(r, n) {
    const s = C.Sesion.actual;
    if (n) { if (n < aplicada) return; aplicada = n; }
    if (r.base) {
      base = Object.assign({ dni: s.dni }, r.base);
      await C.Almacen.guardar('estado', { clave: clave('recepcion_base'), base: r.base }).catch(() => {});
    }
    delete r.base;
    datos = r;
    memo = { cedi: s.contexto.cedi, dni: s.dni, ts: Date.now(), datos: r };
    await C.Almacen.guardar('estado', { clave: clave('programacion'), datos: r }).catch(() => {});
    await marcarPorConfirmar();
    await completarPaquetes();
    esperandoGoogle(false);
    if (visible()) pintar('Actualizado a las ' + r.hora);
  }

  /** Los recibos iniciados en este equipo que Google aún no confirma se ven «En recibo · por confirmar». */
  async function marcarPorConfirmar() {
    if (!datos) return;
    const pend = await C.Pendientes.lista().catch(() => []);
    datos.remolques.forEach(r => {
      const mios = pend.filter(p => p.datos && p.datos.clave === r.clave);
      const ultimo = mios[mios.length - 1];
      if (ultimo && ultimo.tipo === TIPO_INICIO) { r.porConfirmar = true; if (r.estado === 'ESPERA') r.estado = 'RECIBO'; }
      else if (ultimo && ultimo.tipo === TIPO_ANULAR) { r.porConfirmar = true; if (r.estado === 'RECIBO') r.estado = 'ESPERA'; delete r.recibo; }
      else delete r.porConfirmar;
    });
  }

  // ---------- Pintar ----------
  function pintar(hora) {
    if (!datos) return;
    el('hora').textContent = hora || '';
    el('subtitulo').textContent = 'Pedidos que vienen en camino a ' + C.Sesion.actual.contexto.nombreCedi + ' · Toque una tarjeta para filtrar; tóquela otra vez para quitar el filtro.';
    const lista = datos.remolques;
    const cuenta = id => ['ESPERA', 'RECIBO', 'RECIBIDO'].indexOf(id) !== -1
      ? lista.filter(r => r.estado === id).length
      : lista.filter(r => r.estado === 'ESPERA' && r.grupoUbicacion === id).length;
    el('kpis').innerHTML = ETIQUETAS.map(k =>
      '<button type="button" class="rec-k ' + k.clase + (filtro === k.id ? ' sel' : '') + '" data-filtro="' + k.id + '" aria-pressed="' + (filtro === k.id) + '">' +
      '<span>' + k.titulo + '</span><b>' + cuenta(k.id) + '</b><small>' + k.texto + '</small></button>').join('');
    const pv = (datos.porValidar || []).filter(x => !validadosLocal[x.idCaptura]);
    el('validar').hidden = !pv.length;
    el('validar').innerHTML = '⚠ <b>' + pv.length + ' conteo(s) esperan su validación</b> (material sin maestro o sin identificar) <span>Revisar</span>';
    if (capaValidar) pintarValidar();
    pintarLista();
  }

  function visibles() {
    const qRem = norm(el('remision').value), qTra = norm(el('remolque').value), qMat = norm(el('material').value);
    return datos.remolques.filter(r => {
      if (filtro) {
        if (['ESPERA', 'RECIBO', 'RECIBIDO'].indexOf(filtro) !== -1) { if (r.estado !== filtro) return false; }
        else if (r.estado !== 'ESPERA' || r.grupoUbicacion !== filtro) return false;
      }
      if (qRem && !r.remisiones.some(x => norm(x).indexOf(qRem) !== -1)) return false;
      if (qTra && norm(r.remolque).indexOf(qTra) === -1) return false;
      if (qMat && !coincidencias(r, qMat).length) return false;
      return true;
    }).sort((a, b) => orden(a) - orden(b));
  }

  function orden(r) { return (r.estado === 'RECIBO' ? 0 : r.estado === 'ESPERA' ? 1 : 2) * 10 + (r.hoy ? 0 : 1) + (r.grupoUbicacion === 'BODEGA' ? 0 : 0.5); }

  function pintarLista() {
    const lista = visibles();
    const puede = datos.puedeRecibir;
    // 2.2b-2: el líder puede reabrir un recibido o reversar un recibo (abierto o recibido), con motivo.
    const gestion = r => datos.puedeAnularOtros && (r.idRecibido || (r.recibo && r.recibo.id))
      ? '<button type="button" class="rec-gestion" data-gestion="' + esc(r.clave) + '">' + (r.estado === 'RECIBIDO' ? 'Reabrir o reversar' : 'Reversar recibo') + '</button>' : '';
    const boton = r => (!puede || r.estado === 'RECIBIDO' || (r.propietarioMixto && r.estado === 'ESPERA') ? '' :
      '<button type="button" class="rec-bt" data-recibir="' + esc(r.clave) + '">' + (r.estado === 'RECIBO' ? 'Continuar' : 'Recibir') + '</button>') + gestion(r);
    const docs = r => r.remisiones.length + (r.remisiones.length === 1 ? ' remisión' : ' remisiones') + ' · ' + r.documentos.length + (r.documentos.length === 1 ? ' documento' : ' documentos');
    const hoy = r => (r.entrega > 1 ? '<span class="rec-entrega">' + r.entrega + '.ª entrega</span>' : '') + (r.hoy ? '<span class="rec-hoy">HOY</span>' : '');
    // 2.3.12: aviso de la tarjeta (líneas copiadas que decían «Recibido», documentos ya recibidos en otro remolque).
    const aviso = r => (r.aviso ? '<div class="rec-aviso-l">⚠ ' + esc(r.aviso) + '</div>' : '') +
      // 2.6.0: documento con materiales de dos empresas: no se puede recibir hasta corregir la hoja o el maestro.
      (r.propietarioMixto ? '<div class="rec-aviso-l">⚠ El documento trae materiales de ' + esc(r.propietarioMixto.join(' y ')) + ': revise Productos_esperados o el maestro antes de recibir.</div>' : '');
    // 2.6.0 (José, 2-ene): con varias empresas en el CEDI, cada tarjeta dice de cuál es (un remolque mixto son dos recibos).
    const variasEmpresas = !!(base && base.config && base.config.variasEmpresas);
    const empresa = r => variasEmpresas && r.propietario ? '<span class="rec-emp' + (r.principal ? '' : ' otra') + '">' + esc(r.propietarioMixto ? 'REVISAR' : r.propietario) + '</span>' : '';
    const ubic = r => '<span class="rec-chip rec-c-' + r.grupoUbicacion + '">' + esc(r.observacion || NOMBRE_GRUPO[r.grupoUbicacion]) + '</span>';
    const est = r => '<span class="rec-est"><span class="rec-chip rec-c-' + r.estado + '">' + NOMBRE_ESTADO[r.estado] + '</span>' +
      (r.porConfirmar ? '<small class="rec-conf">por confirmar</small>' : '') + '</span>';
    // 2.3.3: avance real por unidades (solo líder y Key User: Google no se lo envía al auxiliar).
    const avance = r => r.estado === 'RECIBO' && r.recibo && r.recibo.avanceUnidades != null
      ? '<div class="rec-av"><span>' + String(r.recibo.avanceUnidades).replace('.', ',') + ' % de las unidades</span><i style="width:' + Math.min(100, r.recibo.avanceUnidades) + '%"></i></div>' : '';
    el('filas').innerHTML = lista.map(r => '<tr>' +
      '<td><b>' + esc(r.remolque || 'Sin remolque') + '</b>' + empresa(r) + hoy(r) + '<small>' + esc([r.placa, String(r.conductor || '').split('/').pop()].filter(Boolean).join(' · ')) + '</small></td>' +
      '<td><b>' + docs(r) + '</b><small>' + esc(r.remisiones.join(' · ')) + '</small>' + trae(r) + aviso(r) + '</td>' +
      '<td>' + esc([r.centro, r.suministrador].filter(Boolean).join(' ')) + '</td>' +
      '<td>' + esc(r.tipoAlmacenamiento) + '</td>' +
      '<td>' + esc(r.llegada) + '</td>' +
      '<td>' + ubic(r) + '</td><td>' + est(r) + avance(r) + '</td><td style="text-align:right">' + boton(r) + '</td></tr>').join('');
    el('lista').innerHTML = lista.map(r => '<div class="rec-card">' +
      '<div class="rec-f"><b>Remolque ' + esc(r.remolque || '—') + empresa(r) + hoy(r) + '</b>' + (r.estado === 'ESPERA' ? ubic(r) : est(r)) + '</div>' +
      '<div class="rec-det">' + docs(r) + '<br>' + esc([r.suministrador, r.tipoAlmacenamiento, r.llegada ? 'Llegada ' + r.llegada : ''].filter(Boolean).join(' · ')) + '</div>' +
      avance(r) + trae(r) + aviso(r) + boton(r) + '</div>').join('');
    if (!lista.length) mostrarVacio(datos.remolques.length ? 'No hay remolques con esos filtros.' : 'No hay pedidos programados.');
    else el('vacio').hidden = true;
  }

  function mostrarVacio(texto) {
    el('vacio').hidden = false;
    el('vacio').textContent = texto;
    el('filas').innerHTML = '';
    el('lista').innerHTML = '';
  }

  // Materiales del remolque que coinciden: código que empieza por el texto o descripción que lo contiene.
  function coincidencias(r, q) {
    return (r.materiales || []).filter(m => norm(m[0]).indexOf(q) === 0 || norm(m[1]).indexOf(q) !== -1);
  }

  // Línea "Trae: …" bajo el remolque cuando se filtra por material.
  function trae(r) {
    const q = norm(el('material').value);
    if (!q) return '';
    const c = coincidencias(r, q);
    return '<small class="rec-trae">Trae: ' + esc(c.slice(0, 2).map(m => m[0] + ' · ' + m[1]).join(' | ')) + (c.length > 2 ? ' y ' + (c.length - 2) + ' más' : '') + '</small>';
  }

  function norm(v) { return String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(); }

  // ---------- Eventos ----------
  function conectar() {
    raiz.addEventListener('click', e => {
      if (e.target.closest('[data-r="validar"]')) return abrirValidar();
      const gs = e.target.closest('[data-gestion]');
      if (gs) return gestionar((datos.remolques || []).find(x => x.clave === gs.dataset.gestion));
      const k = e.target.closest('[data-filtro]');
      if (k) { filtro = filtro === k.dataset.filtro ? '' : k.dataset.filtro; return pintar(el('hora').textContent); }
      const r = e.target.closest('[data-recibir]');
      if (r) return confirmar(datos.remolques.find(x => x.clave === r.dataset.recibir));
    });
    el('actualizar').addEventListener('click', () => actualizar());
    ['remision', 'remolque', 'material'].forEach(n => el(n).addEventListener('input', () => { if (datos) pintarLista(); }));
  }

  // ---------- Iniciar o continuar el recibo ----------
  /** El recibo abierto de esta persona en otro remolque (solo puede tener uno), o null. */
  async function otroReciboMio(r) {
    const s = C.Sesion.actual;
    const cruza = (a, b) => (a || []).some(x => (b || []).indexOf(x) !== -1);
    const pend = await C.Pendientes.lista().catch(() => []);
    // Inicios hechos en este equipo que Google aún no conoce.
    const local = pend.filter(p => p.tipo === TIPO_INICIO && p.datos.clave !== r.clave &&
      !pend.some(q => q.tipo === TIPO_ANULAR && q.datos.clave === p.datos.clave && q.creado > p.creado));
    if (local.length) return { remolque: local[0].datos.remolque || local[0].datos.clave.split('|')[0] };
    // Lo que dice Google (salvo que se haya anulado en este equipo y aún no llegue).
    const m = datos && datos.miRecibo;
    if (m && !cruza(m.documentos, r.documentos)) {
      const anulado = pend.some(q => q.tipo === TIPO_ANULAR && cruza(q.datos.documentos, m.documentos));
      if (!anulado) return { remolque: m.remolque };
    }
    return null;
  }

  async function confirmar(r) {
    if (!r) return;
    const s = C.Sesion.actual;
    const abierto = r.estado === 'RECIBO';
    // 2.3.6 (José, 22-dic): un auxiliar solo INICIA un recibo a la vez, pero puede unirse como colaborador
    // al recibo que abrió otra persona aunque tenga el suyo abierto.
    const otro = abierto ? null : await otroReciboMio(r);
    if (otro) return C.mensaje('Tiene un recibo pendiente', 'Tiene pendiente por concluir el recibo del remolque ' + otro.remolque + '. Termínelo o anúlelo antes de iniciar otro. (Sí puede ayudar en un recibo que ya abrió otra persona.)', 'error');
    // 2.3.6: temperatura del remolque, obligatoria al iniciar un recibo de FRÍO o MIXTO (queda en Historial_Recepcion).
    const pideTemp = !abierto && /FRIO|FRÍO|MIXTO/i.test(String(r.tipoAlmacenamiento || ''));
    const esMio = abierto && (r.porConfirmar || (r.recibo && r.recibo.auxiliar === String(s.dni)));
    const puedeAnular = abierto && (esMio || datos.puedeAnularOtros);
    const quien = abierto && r.recibo && r.recibo.auxiliar !== String(s.dni) ? 'Lo inició ' + esc(r.recibo.nombre) + '. ' : '';
    const capa = document.createElement('div');
    capa.className = 'rec-capa';
    capa.innerHTML = '<div class="rec-hoja" role="dialog" aria-modal="true">' +
      '<h3>¿' + (abierto ? 'Continuar' : 'Iniciar') + ' el recibo del remolque ' + esc(r.remolque) + '?</h3>' +
      '<p><b>' + r.remisiones.length + (r.remisiones.length === 1 ? ' remisión' : ' remisiones') + ' · ' + r.documentos.length + (r.documentos.length === 1 ? ' documento' : ' documentos') + '</b> en este remolque.<br>' +
      (abierto ? quien + 'El recibo ya está abierto: se continúa el mismo.' : 'El pedido pasará a «En recibo».') + '</p>' +
      (!abierto && (datos.lideres || []).length ? '<label class="rec-lider">Líder de turno<select data-r="lider"><option value="">Elija su líder de turno</option>' +
        datos.lideres.map(l => '<option value="' + esc(l.dni) + '"' + (l.dni === C.Preferencias.leer('lider_turno', '') ? ' selected' : '') + '>' + esc(l.nombre) + '</option>').join('') + '</select></label>' : '') +
      (pideTemp ? '<label class="rec-lider">Temperatura del remolque (°C)<input data-r="temp" inputmode="decimal" maxlength="6" placeholder="Ej.: 4,5"></label>' : '') +
      '<button type="button" class="btn" data-r="si">' + (abierto ? 'Continuar recibo' : 'Iniciar recibo') + '</button>' +
      (puedeAnular ? '<button type="button" class="btn sec rec-anular" data-r="anular">Anular inicio</button>' : '') +
      '<button type="button" class="btn sec" data-r="no">Cancelar</button></div>';
    document.body.appendChild(capa);
    const cerrar = () => capa.remove();
    capa.addEventListener('click', e => { if (e.target === capa) cerrar(); });
    capa.querySelector('[data-r="no"]').addEventListener('click', cerrar);
    capa.querySelector('[data-r="si"]').addEventListener('click', () => {
      const sel = capa.querySelector('[data-r="lider"]');
      if (sel && !sel.value) { sel.focus(); return C.toast('Indique quién es su líder de turno.'); }
      const lider = sel ? (datos.lideres || []).find(l => l.dni === sel.value) : null;
      let temperatura = null;
      const ti = capa.querySelector('[data-r="temp"]');
      if (ti) {
        const v = Number(String(ti.value).trim().replace(',', '.'));
        if (ti.value.trim() === '' || isNaN(v) || v < -30 || v > 40) { ti.focus(); return C.toast('Escriba la temperatura del remolque en °C (entre -30 y 40).'); }
        temperatura = Math.round(v * 10) / 10;
      }
      if (lider) C.Preferencias.guardar('lider_turno', lider.dni);
      cerrar();
      iniciar(r, lider, temperatura);
    });
    if (puedeAnular) capa.querySelector('[data-r="anular"]').addEventListener('click', () => { cerrar(); pedirMotivo(r); });
  }

  // ---------- Anular el inicio (sin conteos) ----------
  // ============================================================
  // POR VALIDAR (líder, 2.2b-1): material sin maestro o producto sin identificar
  // ============================================================
  let capaValidar = null;
  const validadosLocal = {};                 // ya decididos en este equipo (mientras Google los aplica)
  function abrirValidar() {
    capaValidar = document.createElement('div');
    capaValidar.className = 'rec-capa';
    capaValidar.innerHTML = '<div class="rec-hoja rec-val" role="dialog" aria-modal="true"></div>';
    document.body.appendChild(capaValidar);
    capaValidar.addEventListener('click', e => { if (e.target === capaValidar) { capaValidar.remove(); capaValidar = null; } });
    pintarValidar();
  }
  function pintarValidar() {
    if (!capaValidar || !document.body.contains(capaValidar)) { capaValidar = null; return; }
    const pv = (datos.porValidar || []).filter(x => !validadosLocal[x.idCaptura]);
    const caja = capaValidar.querySelector('.rec-hoja');
    caja.innerHTML = '<h3>Por validar (' + pv.length + ')</h3>' +
      '<p>El recibo no se puede finalizar hasta que usted resuelva estos conteos.</p>' +
      (pv.length ? pv.map(x => {
        const sinId = x.material === 'SIN IDENTIFICAR';
        return '<div class="rec-val-it" data-cap="' + esc(x.idCaptura) + '">' +
          '<b>' + (sinId ? 'Sin identificar: ' + esc(x.descripcion) : esc(x.material) + ' · no está en el maestro') + '</b>' +
          '<small>Remolque ' + esc(x.remolque) + ' · ' + esc(x.total) + ' und' + (x.embalaje ? ' en ' + esc(x.embalaje) : '') +
          (x.codigo ? ' · código ' + esc(x.codigo) : '') + (x.lote ? ' · lote ' + esc(x.lote) : '') + ' · contó ' + esc(x.nombre) + '</small>' +
          // 2.3.10 (José, 23-dic): lo que no está en el maestro no se asigna a otro material; se valida como novedad o se rechaza.
          '<div class="rec-val-acc">' +
          '<button type="button" class="btn" data-dec="VALIDAR">' + (sinId ? 'Validar novedad' : 'Validar') + '</button>' +
          '<button type="button" class="btn sec rec-peligro-t" data-dec="RECHAZAR">Rechazar</button></div></div>';
      }).join('') : '<p class="rec-nada">No hay conteos por validar.</p>') +
      '<button type="button" class="btn sec" data-r="cerrarVal">Cerrar</button>';
    caja.querySelector('[data-r="cerrarVal"]').addEventListener('click', () => { capaValidar.remove(); capaValidar = null; });
    caja.querySelectorAll('[data-dec]').forEach(b => b.addEventListener('click', () => {
      const it = b.closest('[data-cap]');
      const dec = b.dataset.dec;
      const datosVal = { idCaptura: it.dataset.cap, decision: dec };
      if (dec === 'ASIGNAR') {
        datosVal.material = it.querySelector('[data-mat]').value.trim();
        if (!/^\d{3,8}$/.test(datosVal.material)) { it.querySelector('[data-mat]').focus(); return C.toast('Escriba el código del material a asignar.'); }
      }
      if (dec === 'RECHAZAR') {
        const motivo = prompt('Motivo del rechazo (el conteo deja de contar en el recibo):');
        if (!motivo || motivo.trim().length < 3) return C.toast('Escriba el motivo del rechazo.');
        datosVal.motivo = motivo.trim();
      }
      validar(datosVal);
    }));
  }
  /** Al instante en pantalla; Google lo aplica por detrás (verifica permiso y que el material exista). */
  async function validar(d) {
    validadosLocal[d.idCaptura] = 1;
    await C.Pendientes.agregar(TIPO_VALIDAR, d);
    datos.porValidar = (datos.porValidar || []).filter(x => x.idCaptura !== d.idCaptura);
    pintar(el('hora').textContent);
    C.toast(d.decision === 'VALIDAR' ? 'Conteo validado.' : d.decision === 'ASIGNAR' ? 'Asignado al material ' + d.material + '.' : 'Conteo rechazado.');
    if (!navigator.onLine) return;
    C.conGoogle(llamar => traerConPendientes(llamar), { fondo: true, texto: 'Enviando la validación a Google' })
      .then(res => { if (res && res.t && res.t.avisos.length) C.mensaje('Revise', res.t.avisos.join('\n'), 'error'); })
      .catch(err => { if (err && (err.tipo === 'SESION' || err.tipo === 'CLAVE')) C.manejarError(err); });
  }
  C.trasSincronizar[TIPO_VALIDAR] = async () => {};

  // ============================================================
  // REABRIR / REVERSAR (líder, 2.2b-2). Nada se borra: todo queda en el historial y en la auditoría.
  // ============================================================
  function gestionar(r) {
    if (!r) return;
    const recibido = r.estado === 'RECIBIDO';
    const id = recibido ? r.idRecibido : r.recibo && r.recibo.id;
    const capa = document.createElement('div');
    capa.className = 'rec-capa';
    capa.innerHTML = '<div class="rec-hoja" role="dialog" aria-modal="true"><h3>Remolque ' + esc(r.remolque) + ' · ' + (recibido ? 'Recibido' : 'En recibo') + '</h3>' +
      '<p>' + (recibido ? '<b>Reabrir</b>: vuelve a «En recibo» con todos sus conteos para corregir y finalizar de nuevo (se envía otro correo).<br>' : '') +
      '<b>Reversar</b>: el recibo queda anulado, sus conteos dejan de contar y Programación vuelve a como estaba. Todo queda en el historial.</p>' +
      '<textarea data-h="txt" rows="3" maxlength="200" class="rc-txt" placeholder="Motivo (obligatorio)"></textarea>' +
      (recibido ? '<button type="button" class="btn" data-h="reabrir">Reabrir recibo</button>' : '') +
      '<button type="button" class="btn sec rec-peligro-t" data-h="reversar">Reversar recibo</button>' +
      '<button type="button" class="btn sec" data-h="no">Cancelar</button></div>';
    document.body.appendChild(capa);
    const txt = capa.querySelector('[data-h="txt"]');
    txt.focus();
    capa.addEventListener('click', e => { if (e.target === capa) capa.remove(); });
    capa.querySelector('[data-h="no"]').addEventListener('click', () => capa.remove());
    const hacer = async tipo => {
      const motivo = txt.value.trim();
      if (motivo.length < 3) { txt.focus(); return C.toast('Escriba el motivo.'); }
      capa.remove();
      await C.Pendientes.agregar(tipo, { idRecepcion: id, clave: r.clave, motivo: motivo });
      // 2.3.14 (José, 28-dic): pantalla de espera hasta que Google confirme (antes no se sabía si estaba pasando).
      const cerrar = espera(tipo === TIPO_REABRIR ? 'Reabriendo el recibo…' : 'Reversando el recibo…',
        navigator.onLine ? 'Remolque ' + r.remolque + ': esperando la confirmación de Google. Tarda unos segundos.' : 'Sin señal: se hará apenas vuelva la conexión.');
      C.conGoogle(llamar => traerConPendientes(llamar), { fondo: true, texto: 'Enviando a Google' })
        .then(res => {
          cerrar();
          if (res && res.t && res.t.avisos.length) C.mensaje('Revise', res.t.avisos.join('\n'), 'error');
          else C.mensaje(tipo === TIPO_REABRIR ? 'Recibo reabierto' : 'Recibo reversado', tipo === TIPO_REABRIR
            ? 'El remolque ' + r.remolque + ' quedó «En recibo» con todos sus conteos. Pulse «Continuar» para corregir y vuelva a finalizar: se enviará el ACTA CORREGIDA.'
            : 'El recibo del remolque ' + r.remolque + ' quedó anulado y Programación volvió a como estaba.');
        })
        .catch(err => { cerrar(); if (err && (err.tipo === 'SESION' || err.tipo === 'CLAVE')) C.manejarError(err); else C.toast('No se pudo confirmar con Google: queda pendiente y se reintenta solo.'); });
    };
    if (recibido) capa.querySelector('[data-h="reabrir"]').addEventListener('click', () => hacer(TIPO_REABRIR));
    capa.querySelector('[data-h="reversar"]').addEventListener('click', () => {
      if (!confirm('¿Reversar el recibo del remolque ' + r.remolque + '? Sus conteos dejarán de contar.')) return;
      hacer(TIPO_REVERSAR);
    });
  }
  /** Pantalla de espera (giro + texto) mientras Google confirma. Devuelve la función que la cierra. */
  function espera(titulo, texto) {
    const capa = document.createElement('div');
    capa.className = 'rc-finalizando';
    capa.innerHTML = '<div class="rc-fin-caja"><div class="rc-fin-giro" aria-hidden="true"></div><b>' + esc(titulo) + '</b><p>' + esc(texto) + '</p></div>';
    document.body.appendChild(capa);
    const t = setTimeout(() => capa.remove(), 60000);          // nunca deja la pantalla bloqueada
    return () => { clearTimeout(t); capa.remove(); };
  }
  C.trasSincronizar[TIPO_REABRIR] = async () => {};
  C.trasSincronizar[TIPO_REVERSAR] = async () => {};

  function pedirMotivo(r) {
    const capa = document.createElement('div');
    capa.className = 'rec-capa';
    capa.innerHTML = '<div class="rec-hoja" role="dialog" aria-modal="true">' +
      '<h3>Anular el inicio del recibo · remolque ' + esc(r.remolque) + '</h3>' +
      '<p>El pedido vuelve a «En espera» como estaba. En el historial queda anulado, con su nombre y el motivo.</p>' +
      '<textarea data-r="motivo" rows="3" maxlength="300" placeholder="Motivo (obligatorio)" style="width:100%;padding:10px;border:1px solid var(--borde);border-radius:8px;font:inherit"></textarea>' +
      '<button type="button" class="btn rec-peligro" data-r="si">Anular inicio</button>' +
      '<button type="button" class="btn sec" data-r="no">Volver</button></div>';
    document.body.appendChild(capa);
    const cerrar = () => capa.remove();
    const motivo = capa.querySelector('[data-r="motivo"]');
    motivo.focus();
    capa.querySelector('[data-r="no"]').addEventListener('click', cerrar);
    capa.querySelector('[data-r="si"]').addEventListener('click', () => {
      if (motivo.value.trim().length < 3) { motivo.focus(); return C.toast('Escriba el motivo de la anulación.'); }
      cerrar();
      anular(r, motivo.value.trim());
    });
  }

  /** Al instante en el equipo; Google lo confirma por detrás (validando permisos y que no haya conteos). */
  function anular(r, motivo) {
    const s = C.Sesion.actual;
    const local = (async () => {
      const pend = await C.Pendientes.lista();
      const inicio = pend.find(p => p.tipo === TIPO_INICIO && p.datos.clave === r.clave);
      const recibos = (await C.Almacen.porDni('recibos', s.dni)) || [];
      for (const rec of recibos.filter(x => x.recepcion && x.recepcion.clave === r.clave && !x.anulado)) {
        rec.anulado = 'Anulado en el equipo: ' + motivo;
        await C.Almacen.guardar('recibos', rec);
        const activo = await C.Almacen.leer('estado', 'recibo_activo_' + s.dni);
        if (activo && activo.id === rec.id) await C.Almacen.borrar('estado', 'recibo_activo_' + s.dni);
      }
      if (inicio && !(r.recibo && r.recibo.id)) {
        await C.Almacen.borrar('pendientes', inicio.id);           // Google nunca lo supo: basta con quitarlo
        C.Interfaz && C.Interfaz.pintarPendientes && C.Interfaz.pintarPendientes();
        return false;
      }
      if (inicio) await C.Almacen.borrar('pendientes', inicio.id);
      await C.Pendientes.agregar(TIPO_ANULAR, { clave: r.clave, documentos: r.documentos, remolque: r.remolque, motivo: motivo });
      return true;
    })();
    r.estado = 'ESPERA';
    r.porConfirmar = true;
    delete r.recibo;
    if (datos.miRecibo && r.documentos.some(d => datos.miRecibo.documentos.indexOf(d) !== -1)) delete datos.miRecibo;
    pintar(el('hora').textContent);
    C.toast('Inicio del recibo de ' + (r.remolque || 'remolque') + ' anulado.');
    const enviarYa = navigator.onLine && (C.enlaceAbierto() || C.Puerta.mantener());
    local.then(async hayQueEnviar => {
      if (!hayQueEnviar) { delete r.porConfirmar; return pintar(el('hora').textContent); }
      if (!enviarYa) return;
      return C.conGoogle(llamar => traerConPendientes(llamar), { fondo: true, texto: 'Confirmando la anulación con Google' })
        .then(res => { if (res.t && res.t.avisos.length) C.mensaje('Revise', res.t.avisos.join('\n'), 'error'); });
    }).catch(err => C.manejarError(err));
  }

  /**
   * Recibir nunca espera: el recibo queda iniciado en el equipo al instante y como registro para Google.
   * - Enlace con Google abierto (PC, o entrada por el /exec): se confirma de inmediato, por detrás.
   * - PC sin enlace: se abre la ventanita de Google en este mismo toque, sin bloquear la pantalla.
   * - Celular sin enlace: no se abre nada (no se pierde la pantalla); se confirma en el siguiente viaje
   *   a Google (Actualizar, volver a Programación o Sincronizar).
   */
  function iniciar(r, lider, temperatura) {
    const local = guardarLocal(r, paqueteLocal(r), lider, temperatura);
    local.then(() => C.mostrarVista('recibo')).catch(() => {});   // directo a la pantalla de conteo
    r.estado = 'RECIBO';
    r.porConfirmar = true;
    pintar(el('hora').textContent);
    const enviarYa = navigator.onLine && (C.enlaceAbierto() || C.Puerta.mantener());
    C.toast('Recibo de ' + (r.remolque || 'remolque') + ' iniciado. Listo para trabajar sin conexión.' + (enviarYa ? '' : ' Se confirma con Google en la próxima actualización.'));
    if (!enviarYa) { local.catch(err => C.manejarError(err)); return; }
    C.conGoogle(async llamar => { await local; return traerConPendientes(llamar); }, { fondo: true, texto: 'Confirmando el recibo con Google' })
      .then(res => { if (res.t && res.t.avisos.length) C.mensaje('Revise el recibo', res.t.avisos.join('\n'), 'error'); })
      .catch(err => {
        if (err && (err.tipo === 'SESION' || err.tipo === 'CLAVE')) return C.manejarError(err);
        C.toast('El recibo quedó guardado en el equipo; se confirmará con Google en la próxima actualización.');
      });
  }

  function datosRecepcion(r) {
    return {
      clave: r.clave, remolque: r.remolque, placa: r.placa, remisiones: r.remisiones, documentos: r.documentos,
      suministrador: r.suministrador, tipoAlmacenamiento: r.tipoAlmacenamiento, envasesEsperados: r.envases,
      propietario: r.propietario || ''           // 2.6.0: el recibo es de una sola empresa
    };
  }

  /** Completa los recibos del equipo que empezaron sin datos por adelantado. */
  async function completarPaquetes() {
    if (!datos || !base) return;
    const s = C.Sesion.actual;
    const lista = (await C.Almacen.porDni('recibos', s.dni).catch(() => [])) || [];
    for (const rec of lista.filter(x => x.sinPaquete && !x.anulado)) {
      const r = datos.remolques.find(x => x.clave === rec.recepcion.clave);
      const p = r && paqueteLocal(r);
      if (!p) continue;
      const id = rec.id;
      Object.assign(rec, p, { id: id });
      rec.recepcion.id = id;
      await C.Almacen.guardar('recibos', rec);
    }
  }

  // La pantalla de conteo (recepcion-recibo.js) completa su paquete con esto si empezó sin datos.
  C.Recepcion = {
    /** 2.3.14: el recibo se finalizó en este equipo → la tarjeta pasa ya a Recibido y se consulta a Google. */
    marcarRecibido: (clave, idRecepcion) => {
      if (datos && datos.remolques) {
        datos.remolques.forEach(r => {
          if (r.clave !== clave) return;
          r.estado = 'RECIBIDO'; delete r.recibo; delete r.porConfirmar;
          if (idRecepcion) r.idRecibido = idRecepcion;
          r.fechaFin = new Date().toISOString().slice(0, 10);
        });
        if (datos.miRecibo && datos.miRecibo.clave === clave) delete datos.miRecibo;
        if (memo) memo.ts = 0;                       // lo guardado ya no vale: se pide de nuevo a Google
        if (visible()) pintar('Recibo finalizado · actualizando con Google…');
      }
      if (navigator.onLine && C.enlaceAbierto()) setTimeout(actualizar, 300);
    },
    completar: async () => {
      if (navigator.onLine && C.enlaceAbierto()) await C.conGoogle(llamar => traerConPendientes(llamar), { fondo: true, texto: 'Preparando los datos del remolque' }).catch(() => {});
      await completarPaquetes();
    }
  };

  // Respuesta de Google a una anulación: si la rechazó (p. ej. ya hay conteos), el aviso lo muestra la sincronización.
  C.trasSincronizar[TIPO_ANULAR] = async (res, item) => {
    if (res.estado === 'CONFIRMADO' && datos && datos.miRecibo && (item.datos.documentos || []).some(d => datos.miRecibo.documentos.indexOf(d) !== -1)) delete datos.miRecibo;
  };

  /** Arma el paquete con lo descargado por adelantado; null si falta algo. */
  function paqueteLocal(r) {
    if (!base || !datos || !datos.esperados) return null;
    const esperados = [];
    for (const d of r.documentos) {
      if ((r.consumidos || []).indexOf(d) !== -1) continue;   // 2.3.12: ya recibido en otro remolque: aquí no se espera
      const lista = datos.esperados[d];
      if (!lista || !lista.length) return null;
      lista.forEach(e => esperados.push({ d: d, m: e[0], n: e[1], c: e[2], u: e[3] }));
    }
    const s = C.Sesion.actual;
    return {
      version: C.versiones.Recepción, descargado: Date.now(), dni: s.dni, cedi: s.contexto.cedi,
      recepcion: datosRecepcion(r), sinPaquete: false,
      esperados: esperados,   // solo para la validación interna: nunca se muestran
      puedeAnularOtros: !!datos.puedeAnularOtros,
      maestro: base.maestro, embalajes: base.embalajes, reglasCodigo: base.reglasCodigo, codigos: base.codigos || [], config: base.config
    };
  }

  /** Guarda el recibo en el equipo y deja el registro para Google (uno solo por remolque mientras no se confirme). */
  async function guardarLocal(r, paquete, lider, temperatura) {
    const s = C.Sesion.actual;
    // Sin datos por adelantado (p. ej. justo después de instalar): el recibo igual empieza; el paquete
    // se completa solo cuando llegue la siguiente programación.
    if (!paquete) paquete = { sinPaquete: true, dni: s.dni, cedi: s.contexto.cedi, recepcion: datosRecepcion(r) };
    const pend = (await C.Pendientes.lista()).find(p => p.tipo === TIPO_INICIO && p.datos.clave === r.clave);
    const existentes = (await C.Almacen.porDni('recibos', s.dni)) || [];
    let rec = existentes.find(x => x.recepcion && x.recepcion.clave === r.clave && !x.anulado && !x.cerrado);
    if (!rec) {
      const id = 'L-' + crypto.randomUUID();
      rec = Object.assign({ id: id, dni: s.dni, guardado: Date.now(), idServidor: null, confirmado: false }, paquete);
      rec.recepcion.id = id;
    } else if (!paquete.sinPaquete) {
      const id = rec.id;
      Object.assign(rec, paquete, { id: id, guardado: Date.now() });
      rec.recepcion.id = id;
    }
    await C.Almacen.guardar('recibos', rec);
    await C.Almacen.guardar('estado', { clave: 'recibo_activo_' + s.dni, id: rec.id });
    // Cada toque en Recibir/Continuar se confirma con Google (es idempotente: si el recibo ya está abierto lo
    // continúa). Así, si alguien cambió la hoja a mano, Google vuelve a dejar el estado correcto.
    if (!pend) {
      rec.confirmado = false;
      await C.Almacen.guardar('recibos', rec);
      if (lider) rec.lider = lider;
      if (temperatura !== null && temperatura !== undefined) rec.temperatura = temperatura;
      await C.Almacen.guardar('recibos', rec);
      await C.Pendientes.agregar(TIPO_INICIO, { clave: r.clave, documentos: r.documentos, remolque: r.remolque, idLocal: rec.id, inicio: new Date().toISOString(), lider: lider || rec.lider || null,
        temperatura: rec.temperatura !== undefined ? rec.temperatura : null });
    }
    return rec;
  }

  // Respuesta de Google al registro RECEPCION_INICIO (por detrás o al tocar Sincronizar).
  C.trasSincronizar[TIPO_INICIO] = async (res, item) => {
    const rec = await C.Almacen.leer('recibos', item.datos.idLocal);
    if (!rec) return;
    if (res.avisos && res.avisos.length) C.mensaje('Aviso del recibo', res.avisos.join('\n'));
    if (res.estado === 'CONFIRMADO' || res.estado === 'DUPLICADO') {
      // Desde ya este es «mi recibo abierto» (un auxiliar solo puede tener uno), aunque la lista no se haya refrescado.
      if (datos && rec.dni === C.Sesion.actual.dni) datos.miRecibo = { id: res.idRecepcion, remolque: item.datos.remolque || '', documentos: item.datos.documentos || rec.recepcion.documentos || [] };
      // Otro recibo en Google para el mismo remolque (el anterior se anuló o se borró): lo viejo del equipo no sirve.
      if (rec.idServidor && res.idRecepcion && rec.idServidor !== res.idRecepcion) {
        rec.capturas = (rec.capturas || []).filter(c => !c.enviada);
        rec.estibas = {};
      }
      rec.idServidor = res.idRecepcion || rec.idServidor;
      rec.confirmado = true;
      rec.iniciadoPor = res.continua ? res.iniciadoPor : '';
    } else if (res.estado === 'REVISAR') {
      rec.anulado = res.mensaje || 'Google no confirmó el recibo.';
      const activo = await C.Almacen.leer('estado', 'recibo_activo_' + rec.dni);
      if (activo && activo.id === rec.id) await C.Almacen.borrar('estado', 'recibo_activo_' + rec.dni);
    } else return;
    await C.Almacen.guardar('recibos', rec);
  };

})();
