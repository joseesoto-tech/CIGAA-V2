/*
 * CIGAA · recepcion/recepcion-programacion.js · Capítulo 2.1: Programación de recepción
 * --------------------------------------------------------------------------------------
 * Lista por remolque, 6 etiquetas que filtran (tocar otra vez quita el filtro),
 * búsqueda por remisión, remolque y material, e inicio del recibo con descarga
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
  let materialFiltro = null;   // { material, descripcion, documentos }
  let materiales = [];         // resultados de la búsqueda por material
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
      <div><label>Material</label><div class="rec-mat"><input data-r="material" inputmode="search" placeholder="Código o descripción" autocomplete="off"><button type="button" class="rec-bt" data-r="buscarMat">Buscar</button></div></div>
    </div>
    <div class="rec-filtro-mat" data-r="filtroMat" hidden></div>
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

  // ---------- Carga ----------
  // La consulta a Google se lanza de inmediato (Chrome solo permite abrir la ventana de Google en el mismo toque);
  // mientras responde, se muestra lo último guardado en el equipo.
  function cargar(op) {
    const s = C.Sesion.actual;
    const claveCache = 'programacion_' + s.contexto.cedi;
    datos = null;
    if (navigator.onLine && !(op && op.rearmado)) actualizar();
    leerCache(claveCache).then(guardado => {
      if (guardado && !datos) {
        datos = guardado.datos;
        pintar('Datos de las ' + guardado.datos.hora + (navigator.onLine ? '' : ' · sin conexión'));
      } else if (!guardado && !navigator.onLine) {
        mostrarVacio('Sin conexión y sin datos guardados en este equipo. Conéctese y toque Actualizar.');
      }
    }).catch(() => {});
  }

  function actualizar() {
    const s = C.Sesion.actual;
    C.conGoogle(llamar => llamar('recepcionProgramacion', s.token), { texto: 'Consultando la programación…' })
      .then(r => {
        datos = r;
        C.Almacen.guardar('estado', { clave: 'programacion_' + s.contexto.cedi, datos: r }).catch(() => {});
        pintar('Actualizado a las ' + r.hora);
      })
      .catch(err => {
        if (!datos) mostrarVacio('No se pudo consultar la programación.');
        C.manejarError(err);
      });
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
    pintarFiltroMaterial();
    pintarLista();
  }

  function visibles() {
    const qRem = norm(el('remision').value), qTra = norm(el('remolque').value);
    return datos.remolques.filter(r => {
      if (filtro) {
        if (['ESPERA', 'RECIBO', 'RECIBIDO'].indexOf(filtro) !== -1) { if (r.estado !== filtro) return false; }
        else if (r.estado !== 'ESPERA' || r.grupoUbicacion !== filtro) return false;
      }
      if (qRem && !r.remisiones.some(x => norm(x).indexOf(qRem) !== -1)) return false;
      if (qTra && norm(r.remolque).indexOf(qTra) === -1) return false;
      if (materialFiltro && !r.documentos.some(d => materialFiltro.documentos.indexOf(d) !== -1)) return false;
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
      '<td><b>' + docs(r) + '</b><small>' + esc(r.remisiones.join(' · ')) + '</small></td>' +
      '<td>' + esc([r.centro, r.suministrador].filter(Boolean).join(' ')) + '</td>' +
      '<td>' + esc(r.tipoAlmacenamiento) + '</td>' +
      '<td>' + esc(r.llegada) + '</td>' +
      '<td>' + ubic(r) + '</td><td>' + est(r) + '</td><td style="text-align:right">' + boton(r) + '</td></tr>').join('');
    el('lista').innerHTML = lista.map(r => '<div class="rec-card">' +
      '<div class="rec-f"><b>Remolque ' + esc(r.remolque || '—') + hoy(r) + '</b>' + (r.estado === 'ESPERA' ? ubic(r) : est(r)) + '</div>' +
      '<div class="rec-det">' + docs(r) + '<br>' + esc([r.suministrador, r.tipoAlmacenamiento, r.llegada ? 'Llegada ' + r.llegada : ''].filter(Boolean).join(' · ')) + '</div>' +
      boton(r) + '</div>').join('');
    if (!lista.length) mostrarVacio(datos.remolques.length ? 'No hay remolques con esos filtros.' : 'No hay pedidos programados.');
    else el('vacio').hidden = true;
  }

  function mostrarVacio(texto) {
    el('vacio').hidden = false;
    el('vacio').textContent = texto;
    el('filas').innerHTML = '';
    el('lista').innerHTML = '';
  }

  function pintarFiltroMaterial() {
    const caja = el('filtroMat');
    if (!materiales.length && !materialFiltro) { caja.hidden = true; return; }
    caja.hidden = false;
    caja.innerHTML = 'Material: ' + materiales.map(m =>
      '<button type="button" data-mat="' + esc(m.material) + '" class="' + (materialFiltro && materialFiltro.material === m.material ? 'sel' : '') + '">' +
      esc(m.material + ' · ' + m.descripcion) + ' (' + m.documentos.length + ' doc.)</button>').join('') +
      ' <button type="button" data-mat="">✕ Quitar</button>';
  }

  function norm(v) { return String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(); }

  // ---------- Eventos ----------
  function conectar() {
    raiz.addEventListener('click', e => {
      const k = e.target.closest('[data-filtro]');
      if (k) { filtro = filtro === k.dataset.filtro ? '' : k.dataset.filtro; return pintar(el('hora').textContent); }
      const m = e.target.closest('[data-mat]');
      if (m) {
        if (!m.dataset.mat) { materiales = []; materialFiltro = null; el('material').value = ''; }
        else materialFiltro = materiales.find(x => x.material === m.dataset.mat) || null;
        return pintar(el('hora').textContent);
      }
      const r = e.target.closest('[data-recibir]');
      if (r) return confirmar(datos.remolques.find(x => x.clave === r.dataset.recibir));
    });
    el('actualizar').addEventListener('click', () => actualizar());
    ['remision', 'remolque'].forEach(n => el(n).addEventListener('input', () => { if (datos) pintarLista(); }));
    el('buscarMat').addEventListener('click', buscarMaterial);
    el('material').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); buscarMaterial(); } });
  }

  function buscarMaterial() {
    const q = el('material').value.trim();
    if (q.length < 2) return C.toast('Escriba al menos 2 caracteres del material.');
    C.conGoogle(llamar => llamar('recepcionBuscarMaterial', C.Sesion.actual.token, q), { texto: 'Buscando el material…' })
      .then(r => {
        materiales = r.materiales || [];
        materialFiltro = materiales.length === 1 ? materiales[0] : null;
        if (!materiales.length) C.toast('Ningún pedido trae ese material.');
        pintar(el('hora').textContent);
      })
      .catch(err => C.manejarError(err));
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
          const p = res.paquete;
          await C.Almacen.guardar('recibos', Object.assign({ id: p.recepcion.id, dni: C.Sesion.actual.dni, guardado: Date.now() }, p));
          await C.Almacen.guardar('estado', { clave: 'recibo_activo_' + C.Sesion.actual.dni, id: p.recepcion.id });
          r.estado = 'RECIBO';
          pintar(el('hora').textContent);
          capa.querySelector('[data-r="resultado"]').innerHTML = '<div class="rec-listo">✓<span><b>Datos guardados en el celular.</b> Listo para trabajar sin conexión: ' +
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
