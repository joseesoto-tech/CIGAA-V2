/*
 * CIGAA · recepcion/recepcion-programacion.js · Capítulo 2.1: Programación de recepción
 * --------------------------------------------------------------------------------------
 * Lista por remolque, 6 etiquetas que filtran (tocar otra vez quita el filtro),
 * búsqueda inmediata por remisión, remolque y material (en el equipo, sin consultar a Google), e inicio del recibo con descarga
 * al celular de todo lo necesario para trabajar sin internet.
 */
(function () {
  'use strict';
  const C = window.CIGAA;
  const esc = C.esc;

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

  let datos = null;            // respuesta de recepcionProgramacion
  let filtro = '';             // etiqueta activa
  let raiz = null;
  const $ = sel => raiz.querySelector(sel);

  const HTML = `
    <div class="rec-cab">
      <div><h2>Programación de recepción</h2><p data-r="subtitulo">Pedidos que vienen en camino · Toque una tarjeta para filtrar; tóquela otra vez para quitar el filtro.</p></div>
      <div class="rec-cab-der"><span class="rec-hora" data-r="hora"></span><button type="button" class="rec-bt sec" data-r="actualizar">↻ Actualizar</button></div>
    </div>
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

  C.versiones.Recepción = '2.1.4';

  C.registrarVista('programacion', {
    titulo: 'Programación de recepción',
    html: HTML,
    alCrear: v => { raiz = v; conectar(); },
    alMostrar: op => cargar(op)
  });

  function el(nombre) { return raiz.querySelector('[data-r="' + nombre + '"]'); }

  // ---------- Carga ----------
  // La consulta a Google se lanza de inmediato (Chrome solo permite abrir la ventana de Google en el mismo toque);
  // mientras responde, se muestra lo último guardado en el equipo.
  // Al volver a Programación no se consulta Google si la última consulta es más reciente que la preferencia
  // del usuario (Preferencias, 10 minutos por defecto; 0 = solo con Actualizar): se muestra al instante.
  let memo = null;             // { cedi, dni, ts, datos } última consulta de esta sesión

  function cargar(op) {
    const s = C.Sesion.actual;
    const claveCache = 'programacion_' + s.contexto.cedi;
    const minutos = Number(C.Preferencias.leer('programacion_min', 10));
    const propio = memo && memo.cedi === s.contexto.cedi && memo.dni === s.dni;
    if (propio && (minutos === 0 || Date.now() - memo.ts < minutos * 60000)) {
      datos = memo.datos;
      return pintar('Actualizado a las ' + datos.hora);
    }
    datos = null;
    if (navigator.onLine && !(op && op.rearmado) && minutos !== 0) actualizar();
    leerCache(claveCache).then(guardado => {
      if (guardado && !datos) {
        datos = guardado.datos;
        pintar('Datos de las ' + guardado.datos.hora + (navigator.onLine ? '' : ' · sin conexión'));
      } else if (!guardado && !navigator.onLine) {
        mostrarVacio('Sin conexión y sin datos guardados en este equipo. Conéctese y toque Actualizar.');
      } else if (!guardado && minutos === 0 && !datos) {
        mostrarVacio('Toque Actualizar para consultar la programación.');
      }
    }).catch(() => {});
  }

  function actualizar() {
    const s = C.Sesion.actual;
    C.conGoogle(llamar => llamar('recepcionProgramacion', s.token), { texto: 'Consultando la programación…' })
      .then(r => recibirProgramacion(r))
      .catch(err => {
        if (!datos) mostrarVacio('No se pudo consultar la programación.');
        C.manejarError(err);
      });
  }

  // Guarda y pinta una programación recién traída de Google (de Actualizar o de cualquier acción).
  function recibirProgramacion(r) {
    const s = C.Sesion.actual;
    datos = r;
    memo = { cedi: s.contexto.cedi, dni: s.dni, ts: Date.now(), datos: r };
    C.Almacen.guardar('estado', { clave: 'programacion_' + s.contexto.cedi, datos: r }).catch(() => {});
    pintar('Actualizado a las ' + r.hora);
  }

  function leerCache(clave) { return C.Almacen.leer('estado', clave); }

  // ---------- Pintar ----------
  function pintar(hora) {
    el('hora').textContent = hora || '';
    el('subtitulo').textContent = 'Pedidos que vienen en camino a ' + C.Sesion.actual.contexto.nombreCedi + ' · Toque una tarjeta para filtrar; tóquela otra vez para quitar el filtro.';
    const lista = datos.remolques;
    const cuenta = id => ['ESPERA', 'RECIBO', 'RECIBIDO'].indexOf(id) !== -1
      ? lista.filter(r => r.estado === id).length
      : lista.filter(r => r.estado === 'ESPERA' && r.grupoUbicacion === id).length;
    el('kpis').innerHTML = ETIQUETAS.map(k =>
      '<button type="button" class="rec-k ' + k.clase + (filtro === k.id ? ' sel' : '') + '" data-filtro="' + k.id + '" aria-pressed="' + (filtro === k.id) + '">' +
      '<span>' + k.titulo + '</span><b>' + cuenta(k.id) + '</b><small>' + k.texto + '</small></button>').join('');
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
    const boton = r => !puede || r.estado === 'RECIBIDO' ? '' :
      '<button type="button" class="rec-bt" data-recibir="' + esc(r.clave) + '">' + (r.estado === 'RECIBO' ? 'Continuar' : 'Recibir') + '</button>';
    const docs = r => r.remisiones.length + (r.remisiones.length === 1 ? ' remisión' : ' remisiones') + ' · ' + r.documentos.length + (r.documentos.length === 1 ? ' documento' : ' documentos');
    const hoy = r => r.hoy ? '<span class="rec-hoy">HOY</span>' : '';
    const ubic = r => '<span class="rec-chip rec-c-' + r.grupoUbicacion + '">' + esc(r.observacion || NOMBRE_GRUPO[r.grupoUbicacion]) + '</span>';
    const est = r => '<span class="rec-chip rec-c-' + r.estado + '">' + NOMBRE_ESTADO[r.estado] + '</span>';
    el('filas').innerHTML = lista.map(r => '<tr>' +
      '<td><b>' + esc(r.remolque || 'Sin remolque') + '</b>' + hoy(r) + '<small>' + esc([r.placa, r.conductor.split('/').pop()].filter(Boolean).join(' · ')) + '</small></td>' +
      '<td><b>' + docs(r) + '</b><small>' + esc(r.remisiones.join(' · ')) + '</small>' + trae(r) + '</td>' +
      '<td>' + esc([r.centro, r.suministrador].filter(Boolean).join(' ')) + '</td>' +
      '<td>' + esc(r.tipoAlmacenamiento) + '</td>' +
      '<td>' + esc(r.llegada) + '</td>' +
      '<td>' + ubic(r) + '</td><td>' + est(r) + '</td><td style="text-align:right">' + boton(r) + '</td></tr>').join('');
    el('lista').innerHTML = lista.map(r => '<div class="rec-card">' +
      '<div class="rec-f"><b>Remolque ' + esc(r.remolque || '—') + hoy(r) + '</b>' + (r.estado === 'ESPERA' ? ubic(r) : est(r)) + '</div>' +
      '<div class="rec-det">' + docs(r) + '<br>' + esc([r.suministrador, r.tipoAlmacenamiento, r.llegada ? 'Llegada ' + r.llegada : ''].filter(Boolean).join(' · ')) + '</div>' +
      trae(r) + boton(r) + '</div>').join('');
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
      const k = e.target.closest('[data-filtro]');
      if (k) { filtro = filtro === k.dataset.filtro ? '' : k.dataset.filtro; return pintar(el('hora').textContent); }
      const r = e.target.closest('[data-recibir]');
      if (r) return confirmar(datos.remolques.find(x => x.clave === r.dataset.recibir));
    });
    el('actualizar').addEventListener('click', () => actualizar());
    ['remision', 'remolque', 'material'].forEach(n => el(n).addEventListener('input', () => { if (datos) pintarLista(); }));
  }

  // ---------- Iniciar o continuar el recibo ----------
  function confirmar(r) {
    if (!r) return;
    const capa = document.createElement('div');
    capa.className = 'rec-capa';
    capa.innerHTML = '<div class="rec-hoja" role="dialog" aria-modal="true">' +
      '<h3>¿' + (r.estado === 'RECIBO' ? 'Continuar' : 'Iniciar') + ' el recibo del remolque ' + esc(r.remolque) + '?</h3>' +
      '<p><b>' + r.remisiones.length + (r.remisiones.length === 1 ? ' remisión' : ' remisiones') + ' · ' + r.documentos.length + (r.documentos.length === 1 ? ' documento' : ' documentos') + '</b> en este remolque.<br>' +
      (r.estado === 'RECIBO' ? 'El recibo ya está abierto: se continúa el mismo.' : 'El pedido pasará a «En recibo».') +
      ' CIGAA guardará en este celular lo necesario para trabajar sin internet.</p>' +
      '<div data-r="resultado"></div>' +
      '<button type="button" class="btn" data-r="si">' + (r.estado === 'RECIBO' ? 'Continuar recibo' : 'Iniciar recibo') + '</button>' +
      '<button type="button" class="btn sec" data-r="no">Cancelar</button></div>';
    document.body.appendChild(capa);
    const cerrar = () => capa.remove();
    capa.addEventListener('click', e => { if (e.target === capa) cerrar(); });
    capa.querySelector('[data-r="no"]').addEventListener('click', cerrar);
    const si = capa.querySelector('[data-r="si"]');
    si.addEventListener('click', () => {
      if (si.dataset.listo) return cerrar();
      si.disabled = true;
      C.conGoogle(llamar => llamar('recepcionIniciar', C.Sesion.actual.token, r.clave), { texto: 'Preparando el recibo para trabajar sin conexión…' })
        .then(async res => {
          if (res.programacion) recibirProgramacion(res.programacion);   // la lista queda al día en el mismo viaje
          if (res.rechazo) { cerrar(); return C.mensaje('No se pudo iniciar el recibo', res.rechazo); }
          const p = res.paquete;
          await C.Almacen.guardar('recibos', Object.assign({ id: p.recepcion.id, dni: C.Sesion.actual.dni, guardado: Date.now() }, p));
          await C.Almacen.guardar('estado', { clave: 'recibo_activo_' + C.Sesion.actual.dni, id: p.recepcion.id });
          if (!res.programacion) { r.estado = 'RECIBO'; pintar(el('hora').textContent); }
          const union = res.continua && res.iniciadoPor && res.iniciadoPor !== C.Sesion.actual.contexto.nombre
            ? 'Se unió al recibo que inició ' + esc(res.iniciadoPor) + '.<br>' : '';
          capa.querySelector('[data-r="resultado"]').innerHTML = '<div class="rec-listo">✓<span>' + union + '<b>Datos guardados en el celular.</b> Listo para trabajar sin conexión: ' +
            p.maestro.length + ' materiales del maestro y ' + p.recepcion.documentos.length + ' documento(s) para la validación interna.<br>El conteo en ciego llega en la entrega 2.2.</span></div>';
          capa.querySelector('[data-r="no"]').hidden = true;
          si.textContent = 'Aceptar';
          si.dataset.listo = '1';
        })
        .catch(err => { cerrar(); C.manejarError(err); })
        .finally(() => { si.disabled = false; });
    });
  }
})();
