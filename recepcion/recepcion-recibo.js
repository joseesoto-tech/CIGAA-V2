/*
 * CIGAA · recepcion/recepcion-recibo.js · Capítulo 2.2a: Recibo en ciego (conteo)
 * --------------------------------------------------------------------------------
 * Pantalla del auxiliar en el celular. Decisiones de José (18-dic, documento «CIGAA 2.2 – Recibo en ciego»):
 *   1. Material: escanear (un toque abre la cámara), digitar 3 a 5 dígitos o buscar por nombre.
 *      EAN → material con Reglas_Codigo. Desconocido: «Validar el material, no está en la base de datos».
 *   2. Vencimiento: ruedas día/mes/año, SIN sugerir fecha. «No aplica» si el maestro dice Lleva_Vencimiento = NO.
 *      Aviso de fecha corta (frío < 20 días, seco < 30). Vencido o < 15 días → ubicación FECHA CORTA.
 *   3. Tipo de embalaje: el auxiliar lo elige cada vez (nada preseleccionado).
 *   4. Cantidad: embalajes × unidades por embalaje (Material + embalaje; se puede corregir) + sueltas.
 *   5. Ubicación: Recibo (por defecto), Picking o Fecha corta.
 *   6. Confirmar: se guarda en el celular al instante y viaja a Google por detrás (RECEPCION_CAPTURA).
 *   Debajo, lo contado acumulado por material: Completo (verde), Faltante (rojo), Sobrante (naranja).
 *   Encabezado: remolque y % de avance (materiales con conteo ÷ materiales esperados).
 *   Correcciones y anulaciones quedan en la historia (el conteo anterior pasa a Vigente = NO).
 */
(function () {
  'use strict';
  const C = window.CIGAA;
  const esc = C.esc;
  C.versiones.Recibo = '2.2.3';

  const T_CAPTURA = 'RECEPCION_CAPTURA', T_ANULAR = 'RECEPCION_CAPTURA_ANULAR', T_ESTIBAS = 'RECEPCION_ESTIBAS';
  const MESES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];

  let raiz = null;
  let rec = null;              // recibo activo de este equipo (paquete + capturas locales)
  let servidor = [];           // conteos vigentes en Google (de todos los auxiliares del recibo)
  let f = nuevoFormulario();   // conteo en curso
  let abiertos = {};           // materiales desplegados en la lista

  /** Año precargado: el año en curso; desde el 1 de diciembre, el siguiente (la mercancía ya vence el otro año). */
  function anioSugerido() { const h = new Date(); return String(h.getMonth() === 11 ? h.getFullYear() + 1 : h.getFullYear()); }
  function nuevoFormulario() {
    return { material: '', descripcion: '', codigoLeido: '', encontrado: true, esperado: false, almac: '',
      dia: '', mes: '', anio: anioSugerido(), noAplica: false, embalaje: '', unidadesEmb: '', embalajes: '', sueltas: '',
      sueltasOtroEmb: true, ubicacion: 'RECIBO', reemplaza: null, conteo: 1 };
  }

  const HTML = `
  <div class="rc-cab">
    <div><span>REMOLQUE</span><b data-r="remolque">—</b><small data-r="docs"></small></div>
    <div class="rc-der"><b data-r="avance">0%</b><small>avance</small></div>
  </div>
  <div class="rc-cuerpo" data-r="cuerpo">
    <label class="rc-et"><span class="rc-paso">1</span> Material</label>
    <div class="rc-scan">
      <input data-r="material" inputmode="search" autocomplete="off" placeholder="Escanee, código o nombre">
      <button type="button" class="rc-borrar" data-r="borrarMat" aria-label="Borrar el material">×</button>
      <button type="button" data-r="camara" aria-label="Escanear con la cámara"><svg viewBox="0 0 24 24"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M14 8v8M17 8v8"/></svg></button>
    </div>
    <div data-r="resultados" class="rc-resultados" hidden></div>
    <div data-r="matcard" class="rc-mat" hidden></div>

    <div class="rc-sec"><label class="rc-et"><span class="rc-paso">2</span> Fecha de vencimiento</label>
      <div class="rc-fecha">
        <div><small>DÍA</small><select data-r="dia"></select></div>
        <div><small>MES</small><select data-r="mes"></select></div>
        <div><small>AÑO</small><select data-r="anio"></select></div>
      </div>
      <label class="rc-check" data-r="noAplicaFila" hidden><input type="checkbox" data-r="noAplica"> No aplica (este material no lleva fecha)</label>
      <div data-r="alertaFecha" class="rc-alerta" hidden></div>
    </div>

    <div class="rc-sec"><label class="rc-et"><span class="rc-paso">3</span> Tipo de embalaje</label>
      <div class="rc-opc" data-r="embalajes"></div></div>

    <div class="rc-sec"><label class="rc-et"><span class="rc-paso">4</span> Cantidad</label>
      <div class="rc-cant">
        <div><small>Und. x embalaje</small><input data-r="uEmb" inputmode="numeric" maxlength="6"></div><i>×</i>
        <div><small>Embalajes</small><input data-r="nEmb" inputmode="numeric" maxlength="6"></div><i>+</i>
        <div><small>Und. sueltas</small><input data-r="sueltas" inputmode="numeric" maxlength="6"></div>
        <label class="rc-caja" data-r="otroFila" title="Las sueltas llegaron en otro embalaje: suma 1 envase"><small>Envase</small><input type="checkbox" data-r="otroEmb" checked><span>✓</span></label>
      </div>
      <div class="rc-total" data-r="total">Total: <b>0 unidades</b></div>
    </div>

    <div class="rc-sec"><label class="rc-et"><span class="rc-paso">5</span> Ubicación</label>
      <div class="rc-opc rc-opc3" data-r="ubicaciones"></div></div>

    <div class="rc-botones">
      <button type="button" class="btn sec rc-cancelar" data-r="cancelar">Cancelar</button>
      <button type="button" class="btn rc-confirmar" data-r="confirmar"><span class="rc-paso rc-paso-b">6</span> <span data-r="txtConfirmar">Confirmar recibido</span></button>
    </div>

    <div class="rc-reg"><h4>LO CONTADO EN ESTE REMOLQUE</h4><div data-r="lista"></div></div>
    <button type="button" class="btn sec" data-r="terminar">Terminar conteo</button>
  </div>
  <div class="rec-vacio" data-r="vacio" hidden></div>`;

  C.registrarVista('recibo', {
    titulo: 'Recibo en ciego',
    html: HTML,
    alCrear: v => { raiz = v; conectar(); },
    alMostrar: () => cargar()
  });

  function el(n) { return raiz.querySelector('[data-r="' + n + '"]'); }
  function visible() { return raiz && !raiz.hidden; }
  function num(v) { const n = Number(String(v == null ? '' : v).replace(/\D/g, '')); return isNaN(n) ? 0 : n; }
  function fmt(n) { return Number(n || 0).toLocaleString('es-CO'); }
  function clave(t) { return String(t || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(); }

  // ============================================================
  // CARGA
  // ============================================================
  async function cargar() {
    const s = C.Sesion.actual;
    const activo = await C.Almacen.leer('estado', 'recibo_activo_' + s.dni).catch(() => null);
    rec = activo ? await C.Almacen.leer('recibos', activo.id).catch(() => null) : null;
    if (!rec || rec.anulado || rec.cerrado) return vacio('No tiene un recibo abierto. En <b>Programación</b> pulse <b>Recibir</b> en el remolque que va a descargar.');
    if (rec.sinPaquete || !rec.maestro) {
      if (C.Recepcion && C.Recepcion.completar) await C.Recepcion.completar().catch(() => {});
      rec = await C.Almacen.leer('recibos', activo.id).catch(() => rec);
      if (rec.sinPaquete || !rec.maestro) return vacio('Preparando los datos del remolque ' + esc(rec.recepcion.remolque) + '. Con señal, vaya a <b>Programación</b>, pulse <b>Actualizar</b> y vuelva aquí.');
    }
    rec.capturas = rec.capturas || [];
    el('vacio').hidden = true;
    el('cuerpo').hidden = false;
    el('remolque').textContent = rec.recepcion.remolque || '—';
    el('docs').textContent = (rec.recepcion.documentos || []).length + ' documento(s)';
    pintarOpciones();
    pintarEstibas();
    pintarTodo();
    traerDelServidor();
    // Conteo a medio llenar antes de una recarga: continuar o descartar.
    const b = leerBorrador();
    if (b && b.clave === rec.recepcion.clave && b.f && (b.f.material || b.f.embalajes || b.f.sueltas)) {
      preguntar('Tiene un conteo sin confirmar', (b.f.material ? 'Material ' + b.f.material + '. ' : '') + '¿Lo continúa o lo descarta?', 'Continuar el conteo', () => restaurar(b));
      const capa = document.querySelector('.rec-capa:last-child');
      const no = capa && capa.querySelector('[data-h="no"]');
      if (no) { no.textContent = 'Descartar'; no.addEventListener('click', () => { try { localStorage.removeItem(claveBorrador()); } catch (e) { /* sin acción */ } }); }
    }
  }

  function vacio(html) {
    el('cuerpo').hidden = true;
    el('vacio').hidden = false;
    el('vacio').innerHTML = html;
    el('remolque').textContent = '—';
    el('avance').textContent = '';
  }

  /** Conteos vigentes en Google (otro celular u otro auxiliar del mismo remolque). Por detrás, sin esperas. */
  function traerDelServidor() {
    if (!rec || !navigator.onLine || !C.enlaceAbierto()) return;
    const s = C.Sesion.actual;
    C.conGoogle(llamar => llamar('recepcionCapturas', s.token, rec.recepcion.documentos), { fondo: true, texto: 'Trayendo los conteos del remolque' })
      .then(r => { if (r && r.abierto) { servidor = r.capturas || []; if (visible()) pintarLista(); } })
      .catch(() => {});
  }
  setInterval(() => { if (visible() && rec) traerDelServidor(); }, 60000);

  // ============================================================
  // OPCIONES (fecha, embalajes, ubicaciones)
  // ============================================================
  function pintarOpciones() {
    const hoy = new Date();
    el('dia').innerHTML = '<option value="">—</option>' + Array.from({ length: 31 }, (_, i) => '<option>' + (i + 1) + '</option>').join('');
    el('mes').innerHTML = '<option value="">—</option>' + MESES.map((m, i) => '<option value="' + (i + 1) + '">' + m + '</option>').join('');
    el('anio').innerHTML = '<option value="">—</option>' + Array.from({ length: 8 }, (_, i) => hoy.getFullYear() - 2 + i).map(a => '<option>' + a + '</option>').join('');
    const cfg = rec.config || {};
    const emb = (cfg.embalajes && cfg.embalajes.length ? cfg.embalajes : [{ clave: 'CUBETA GRANDE', nombre: 'Cubeta grande' }, { clave: 'CUBETA MEDIANA', nombre: 'Cubeta mediana' }, { clave: 'CUBETA PEQUENA', nombre: 'Cubeta pequeña' }, { clave: 'CAJAS', nombre: 'Cajas' }, { clave: 'FARDOS', nombre: 'Fardos' }]);
    el('embalajes').innerHTML = emb.map(e => '<button type="button" data-emb="' + esc(clave(e.clave)) + '" data-nombre="' + esc(e.nombre) + '">' + esc(e.nombre) + '</button>').join('') +
      '<button type="button" class="rc-btn-est" data-r="estibas">Estibas<small data-r="estResumen">sin registrar</small></button>';
    el('anio').value = f.anio || '';
    el('ubicaciones').innerHTML = [['RECIBO', 'Recibo'], ['PICKING', 'Picking'], ['FECHA CORTA', 'Fecha corta']]
      .map(u => '<button type="button" data-ubic="' + u[0] + '">' + u[1] + '</button>').join('');
  }

  // ============================================================
  // MATERIAL
  // ============================================================
  /** EAN → material con Reglas_Codigo (Alpina: 7702001 + 5 dígitos + verificador, sin ceros a la izquierda). */
  function materialDeCodigo(codigo) {
    const c = String(codigo).replace(/\D/g, '');
    for (const r of rec.reglasCodigo || []) {
      if (c.length === Number(r.longitud) && c.indexOf(String(r.prefijo)) === 0) {
        let m = c.slice(Number(r.desde) - 1, Number(r.hasta));
        if (r.ceros) m = m.replace(/^0+/, '');
        return m;
      }
    }
    return c.length >= 3 && c.length <= 6 ? c.replace(/^0+(?=\d{3})/, '') : '';
  }

  function maestroDe(m) { return (rec.maestro || []).find(x => x.m === m) || null; }
  function esperadoDe(m) { return (rec.esperados || []).filter(e => e.m === m).reduce((a, e) => a + Number(e.c || 0), 0); }
  function esEsperado(m) { return (rec.esperados || []).some(e => e.m === m); }

  function alEscribirMaterial() {
    const t = el('material').value.trim();
    el('resultados').hidden = true;
    if (!t) return limpiarMaterial();
    if (/^\d+$/.test(t)) {
      if (t.length >= 8) return elegirPorCodigo(t);            // EAN escaneado o digitado completo
      if (t.length >= 3) {
        const m = maestroDe(t.replace(/^0+(?=\d{3})/, ''));
        if (m) return elegirMaterial(m.m, t);
        if (t.length >= 5) return elegirPorCodigo(t);
      }
      return limpiarMaterial(true);
    }
    // Búsqueda por nombre (y por código parcial)
    const q = clave(t);
    if (q.length < 2) return;
    const lista = (rec.maestro || []).filter(x => clave(x.n).indexOf(q) !== -1).slice(0, 8);
    el('resultados').hidden = !lista.length;
    el('resultados').innerHTML = lista.map(x => '<button type="button" data-mat="' + esc(x.m) + '"><b>' + esc(x.m) + '</b> · ' + esc(x.n) + '</button>').join('');
  }

  function elegirPorCodigo(codigo) {
    const m = materialDeCodigo(codigo);
    const enMaestro = m && maestroDe(m);
    if (enMaestro) return elegirMaterial(m, codigo);
    f.material = m || codigo; f.codigoLeido = codigo; f.encontrado = false; f.descripcion = 'Pendiente por ingresar a la base de datos';
    f.esperado = esEsperado(f.material); f.almac = ''; f.noAplica = false;
    pintarMaterial();
  }

  function elegirMaterial(m, leido) {
    const x = maestroDe(m);
    f.material = m; f.codigoLeido = leido || m; f.encontrado = !!x; f.descripcion = x ? x.n : '';
    f.esperado = esEsperado(m); f.almac = x ? x.a : ''; f.noAplica = !!(x && x.v === false);
    el('material').value = m;
    el('resultados').hidden = true;
    pintarMaterial();
    calcularUnidades();
    pintarFecha();
  }

  function limpiarMaterial(mantenerTexto) {
    const t = el('material').value;
    const r = f.reemplaza, cn = f.conteo;
    f.material = ''; f.descripcion = ''; f.codigoLeido = ''; f.encontrado = true; f.esperado = false; f.almac = '';
    f.reemplaza = r; f.conteo = cn;
    if (mantenerTexto) el('material').value = t;
    el('matcard').hidden = true;
  }

  function pintarMaterial() {
    const card = el('matcard');
    card.hidden = !f.material;
    if (!f.material) return;
    const x = maestroDe(f.material);
    card.className = 'rc-mat' + (!f.encontrado ? ' desc' : '');
    // Solo las propiedades del material (decisión de José): nada sobre si viene o no en el remolque.
    card.innerHTML = !f.encontrado
      ? '<b>' + esc(f.material) + '</b>⚠ Validar el material, no está en la base de datos. Puede continuar: se avisa al líder y queda como novedad.'
      : '<b>' + esc(f.material) + ' · ' + esc(f.descripcion) + '</b>' +
        [x && x.a, x && x.f, x && x.e ? x.e.charAt(0) + x.e.slice(1).toLowerCase() + (x.uc ? ' de ' + x.uc + ' und' : '') : '']
          .filter(Boolean).map(esc).join(' · ') +
        (f.codigoLeido && f.codigoLeido !== f.material ? '<br>Leído: ' + esc(f.codigoLeido) : '');
    el('noAplicaFila').hidden = !(f.noAplica);
    el('noAplica').checked = f.noAplica;
    guardarBorrador();
  }

  // ============================================================
  // FECHA, EMBALAJE, CANTIDAD, UBICACIÓN
  // ============================================================
  function diasDeVida() {
    if (f.noAplica || !f.dia || !f.mes || !f.anio) return null;
    const v = new Date(Number(f.anio), Number(f.mes) - 1, Number(f.dia));
    if (v.getDate() !== Number(f.dia)) return NaN;                // 31 de febrero
    const h = new Date(); h.setHours(0, 0, 0, 0);
    return Math.round((v - h) / 864e5);
  }

  function pintarFecha() {
    const d = diasDeVida();
    const a = el('alertaFecha');
    ['dia', 'mes', 'anio'].forEach(k => { el(k).disabled = f.noAplica; });
    let txt = '', tipo = '';
    const cfg = rec.config || {};
    const corta = ((cfg.diasFechaCorta || {})[f.almac] || (f.almac === 'SECO' ? 30 : 20));
    const almacen = cfg.diasAlmacenFechaCorta || 15;
    if (d !== null && isNaN(d)) { txt = 'Esa fecha no existe.'; tipo = 'mal'; }
    else if (d !== null && d < 0) { txt = '⛔ VENCIDO hace ' + (-d) + ' día(s): va a Fecha corta.'; tipo = 'mal'; }
    else if (d !== null && d < almacen) { txt = '⚠ Vence en ' + d + ' día(s): va a Fecha corta (menos de ' + almacen + ').'; tipo = 'mal'; }
    else if (d !== null && d < corta) { txt = '⚠ Riesgo de fecha corta: vence en ' + d + ' días (' + (f.almac || 'material') + ': menos de ' + corta + ').'; tipo = 'adv'; }
    a.hidden = !txt;
    a.className = 'rc-alerta' + (tipo === 'mal' ? ' mal' : '');
    a.textContent = txt;
    // Vencido o con menos de 15 días: solo Fecha corta.
    const forzar = d !== null && !isNaN(d) && d < almacen;
    if (forzar) f.ubicacion = 'FECHA CORTA';
    else if (f.ubicacion === 'FECHA CORTA' && f._forzada) f.ubicacion = 'RECIBO';
    f._forzada = forzar;
    pintarUbicacion(forzar);
  }

  function pintarUbicacion(forzar) {
    raiz.querySelectorAll('[data-ubic]').forEach(b => {
      b.classList.toggle('sel', b.dataset.ubic === f.ubicacion);
      b.disabled = !!forzar && b.dataset.ubic !== 'FECHA CORTA';
    });
  }

  /** Unidades por embalaje: Embalajes_Material VALIDADO (Material + embalaje), si no el maestro. */
  function unidadesConocidas(material, emb) {
    const v = (rec.embalajes || []).find(x => x.m === material && clave(x.e) === emb);
    if (v) return v.u;
    const m = maestroDe(material);
    if (m && clave(m.e) === emb && m.uc) return m.uc;
    return '';
  }

  function calcularUnidades() {
    if (!f.material || !f.embalaje) return;
    const u = unidadesConocidas(f.material, f.embalaje);
    f.unidadesEmb = u === '' ? '0' : String(u);          // sin coincidencia: cero y el cursor va a Und. x embalaje
    el('uEmb').value = f.unidadesEmb;
    pintarTotal();
  }

  function total() { return num(f.embalajes) * num(f.unidadesEmb) + num(f.sueltas); }
  function envases() { return num(f.embalajes) + (f.sueltasOtroEmb && num(f.sueltas) > 0 ? 1 : 0); }

  function pintarTotal() {
    const emb = raiz.querySelector('[data-emb="' + f.embalaje + '"]');
    el('otroFila').classList.toggle('apagada', !(num(f.sueltas) > 0));
    const t = total();
    const caja = el('total');
    let clase = '', nota = '';
    // El total cambia de color con la novedad del material (lo ya contado + este conteo vs lo esperado).
    if (f.material && t > 0) {
      const ya = vigentes().filter(c => c.material === f.material && c.id !== f.reemplaza).reduce((a, c) => a + (Number(c.total) || 0), 0);
      const esp = esperadoDe(f.material), suma = ya + t;
      if (suma === esp) { clase = ' ok'; nota = 'Completo'; }
      else if (suma < esp) { clase = ' fal'; nota = 'Faltante'; }
      else { clase = ' sob'; nota = 'Sobrante'; }
    }
    caja.className = 'rc-total' + clase;
    caja.innerHTML = 'Total: <b>' + fmt(t) + ' unidades</b>' +
      (f.embalaje && envases() ? ' · envases: <b>' + envases() + ' ' + esc(emb ? emb.dataset.nombre.toLowerCase() : '') + '</b>' : '') +
      (nota ? '<span class="rc-nov">' + nota + '</span>' : '');
    guardarBorrador();
  }

  // ---------- Conteo en curso: no se pierde si la página se recarga ----------
  function claveBorrador() { return 'cigaa_borrador_' + (C.Sesion.actual ? C.Sesion.actual.dni : ''); }
  function conDatos() { return !!(f.material || num(f.embalajes) || num(f.sueltas) || f.dia || f.embalaje); }
  function guardarBorrador() {
    try {
      if (rec && conDatos()) localStorage.setItem(claveBorrador(), JSON.stringify({ clave: rec.recepcion.clave, f: f }));
      else localStorage.removeItem(claveBorrador());
    } catch (e) { /* sin acción */ }
  }
  function leerBorrador() { try { return JSON.parse(localStorage.getItem(claveBorrador()) || 'null'); } catch (e) { return null; } }
  function restaurar(b) {
    const g = b.f;
    f = nuevoFormulario();
    if (g.material) { elegirMaterial(g.material, g.codigoLeido); if (g.encontrado === false) { f.material = g.material; f.descripcion = g.descripcion; f.encontrado = false; pintarMaterial(); } }
    Object.assign(f, { dia: g.dia, mes: g.mes, anio: g.anio, noAplica: g.noAplica, embalaje: g.embalaje, unidadesEmb: g.unidadesEmb,
      embalajes: g.embalajes, sueltas: g.sueltas, sueltasOtroEmb: g.sueltasOtroEmb, ubicacion: g.ubicacion, reemplaza: g.reemplaza, conteo: g.conteo });
    el('dia').value = f.dia || ''; el('mes').value = f.mes || ''; el('anio').value = f.anio || '';
    el('uEmb').value = f.unidadesEmb || ''; el('nEmb').value = f.embalajes || ''; el('sueltas').value = f.sueltas || '';
    el('otroEmb').checked = f.sueltasOtroEmb !== false;
    raiz.querySelectorAll('[data-emb]').forEach(x => x.classList.toggle('sel', x.dataset.emb === f.embalaje));
    el('txtConfirmar').textContent = f.reemplaza ? 'Guardar la corrección' : 'Confirmar recibido';
    pintarFecha(); pintarTotal();
  }
  // Si la página se va a recargar o cerrar con un conteo a medio llenar, Chrome pide confirmarlo.
  window.addEventListener('beforeunload', e => { if (visible() && conDatos()) { e.preventDefault(); e.returnValue = ''; } });

  // ============================================================
  // CONFIRMAR
  // ============================================================
  function validar() {
    if (!f.material) return 'Indique el material (escanee, digite el código o búsquelo por nombre).';
    if (!f.noAplica) {
      const d = diasDeVida();
      if (d === null) return 'Indique la fecha de vencimiento (o «No aplica» si el material no lleva fecha).';
      if (isNaN(d)) return 'La fecha de vencimiento no existe. Revísela.';
    }
    if (num(f.embalajes) > 0 && !f.embalaje) return 'Elija el tipo de embalaje.';
    if (num(f.embalajes) > 0 && !num(f.unidadesEmb)) return 'Indique las unidades por embalaje.';
    if (!(total() > 0)) return 'La cantidad recibida debe ser mayor que cero.';
    return '';
  }

  function confirmar() {
    const error = validar();
    if (error) return C.toast(error);
    const d = diasDeVida();
    // Fecha muy lejana o vencida hace mucho: que la confirme (decisión E4).
    if (d !== null && (d > 5 * 365 || d < -365)) {
      return preguntar('¿La fecha es correcta?', 'El ' + f.dia + ' ' + MESES[Number(f.mes) - 1] + ' ' + f.anio + ' ' +
        (d > 0 ? 'vence en más de 5 años.' : 'venció hace más de un año.') + ' Confirme que leyó bien la fecha.', 'Sí, es correcta', () => guardar());
    }
    guardar();
  }

  async function guardar() {
    const s = C.Sesion.actual;
    const d = diasDeVida();
    const cfg = rec.config || {};
    const corta = ((cfg.diasFechaCorta || {})[f.almac] || (f.almac === 'SECO' ? 30 : 20));
    const emb = raiz.querySelector('[data-emb="' + f.embalaje + '"]');
    const cap = {
      id: crypto.randomUUID(), clave: rec.recepcion.clave, documentos: rec.recepcion.documentos, remolque: rec.recepcion.remolque,
      material: f.material, descripcion: f.descripcion, codigoLeido: f.codigoLeido, encontrado: f.encontrado,
      vence: f.noAplica ? 'NA' : f.anio + '-' + String(f.mes).padStart(2, '0') + '-' + String(f.dia).padStart(2, '0'),
      dias: f.noAplica ? null : d,
      alerta: f.noAplica || d === null ? '' : d < 0 ? 'VENCIDO' : d < corta ? 'FECHA_CORTA' : '',
      embalaje: emb ? emb.dataset.nombre : '', embalajes: num(f.embalajes), unidadesEmb: num(f.unidadesEmb),
      sueltas: num(f.sueltas), sueltasOtroEmb: !!f.sueltasOtroEmb && num(f.sueltas) > 0, total: total(), envases: envases(),
      ubicacion: f.ubicacion, conteo: f.conteo || 1, reemplaza: f.reemplaza || null,
      dni: s.dni, nombre: s.contexto.nombre, fechaDispositivo: new Date().toISOString(), enviada: false
    };
    // Corrección: el conteo anterior deja de contar (queda en la historia).
    if (cap.reemplaza) {
      const viejo = rec.capturas.find(x => x.id === cap.reemplaza);
      if (viejo) viejo.reemplazada = cap.id;
      else servidor.forEach(x => { if (x.id === cap.reemplaza) x.reemplazada = cap.id; });
    }
    rec.capturas.push(cap);
    await C.Almacen.guardar('recibos', rec);
    await C.Pendientes.agregar(T_CAPTURA, cap);
    C.toast('Guardado: ' + fmt(cap.total) + ' und de ' + cap.material + (cap.ubicacion !== 'RECIBO' ? ' · ' + cap.ubicacion : ''));
    f = nuevoFormulario();
    limpiarFormulario();
    pintarTodo();
    enviar();
    el('material').focus();
  }

  /** Lo pendiente viaja a Google por detrás (si hay enlace sin ventanas). */
  function enviar() {
    if (!navigator.onLine || !C.enlaceAbierto()) return;
    C.conGoogle(llamar => C.enviarPendientes(llamar), { fondo: true, texto: 'Enviando los conteos' })
      .then(t => { if (t.avisos.length) C.mensaje('Revise', t.avisos.join('\n'), 'error'); pintarTodo(); })
      .catch(err => { if (err && (err.tipo === 'SESION' || err.tipo === 'CLAVE')) C.manejarError(err); });
  }

  // Respuestas de Google
  C.trasSincronizar[T_CAPTURA] = async (res, item) => {
    let r = rec && rec.capturas ? rec : null;
    if (!r) {
      const activo = await C.Almacen.leer('estado', 'recibo_activo_' + C.Sesion.actual.dni).catch(() => null);
      r = activo ? await C.Almacen.leer('recibos', activo.id).catch(() => null) : null;
    }
    const lista = r && r.capturas ? r.capturas : [];
    const c = lista.find(x => x.id === item.datos.id);
    if (!c) return;
    if (res.estado === 'CONFIRMADO' || res.estado === 'DUPLICADO') c.enviada = true;
    else if (res.estado === 'REVISAR') c.rechazada = res.mensaje || 'Google no lo aceptó';
    await C.Almacen.guardar('recibos', r);
  };
  C.trasSincronizar[T_ANULAR] = async () => {};
  C.trasSincronizar[T_ESTIBAS] = async () => {};

  function limpiarFormulario() {
    ['material', 'nEmb', 'uEmb', 'sueltas'].forEach(k => { el(k).value = ''; });
    ['dia', 'mes'].forEach(k => { el(k).value = ''; });
    el('anio').value = f.anio || '';
    el('otroEmb').checked = true;
    el('noAplica').checked = false;
    el('noAplicaFila').hidden = true;
    el('matcard').hidden = true;
    el('resultados').hidden = true;
    el('txtConfirmar').textContent = 'Confirmar recibido';
    try { localStorage.removeItem(claveBorrador()); } catch (e) { /* sin acción */ }
    raiz.querySelectorAll('[data-emb]').forEach(b => b.classList.remove('sel'));
    pintarFecha();
    pintarTotal();
  }

  // ============================================================
  // LO CONTADO (acumulado por material)
  // ============================================================
  /** Conteos que valen: los de Google + los de este equipo aún no enviados, sin anulados ni reemplazados. */
  function vigentes() {
    const porId = {};
    servidor.forEach(c => { porId[c.id] = c; });
    (rec.capturas || []).forEach(c => { porId[c.id] = Object.assign({}, porId[c.id] || {}, c); });
    const todos = Object.keys(porId).map(k => porId[k]);
    const reemplazados = {};
    todos.forEach(c => { if (c.reemplaza) reemplazados[c.reemplaza] = 1; });
    return todos.filter(c => !c.anulada && !c.reemplazada && !reemplazados[c.id] && !c.rechazada);
  }

  function resumen() {
    const grupos = {};
    vigentes().forEach(c => {
      const g = grupos[c.material] = grupos[c.material] || { material: c.material, descripcion: c.descripcion, total: 0, capturas: [], encontrado: c.encontrado !== false };
      g.total += Number(c.total) || 0;
      g.capturas.push(c);
    });
    return Object.keys(grupos).map(k => {
      const g = grupos[k];
      const esp = esperadoDe(g.material);
      g.estado = g.total === esp ? 'OK' : g.total < esp ? 'FALTANTE' : 'SOBRANTE';
      return g;
    }).sort((a, b) => b.capturas[b.capturas.length - 1].fechaDispositivo.localeCompare(a.capturas[a.capturas.length - 1].fechaDispositivo));
  }

  function pintarTodo() {
    if (!rec) return;
    pintarLista();
    pintarUbicacion(f._forzada);
  }

  function pintarLista() {
    const g = resumen();
    const esperados = {};
    (rec.esperados || []).forEach(e => { esperados[e.m] = 1; });
    const totalMat = Object.keys(esperados).length;
    const conConteo = g.filter(x => esperados[x.material]).length;
    el('avance').textContent = totalMat ? Math.round(conConteo * 100 / totalMat) + '%' : '—';
    const NOM = { OK: ['Completo', 'ok'], FALTANTE: ['Faltante', 'fal'], SOBRANTE: ['Sobrante', 'sob'] };
    const s = C.Sesion.actual;
    const puedeOtros = !!(rec.puedeAnularOtros);
    el('lista').innerHTML = g.length ? g.map(x => {
      const e = NOM[x.estado];
      const abierto = abiertos[x.material];
      return '<div class="rc-item' + (abierto ? ' abierto' : '') + '" data-grupo="' + esc(x.material) + '">' +
        '<div class="rc-fila"><b>' + esc(x.material) + ' · ' + esc(x.descripcion || '') + '</b><span class="rc-chip rc-' + e[1] + '">' + e[0] + '</span></div>' +
        '<small>' + fmt(x.total) + ' und en ' + x.capturas.length + ' conteo(s)' + (x.encontrado ? '' : ' · ⚠ no está en la base de datos') + '</small>' +
        (abierto ? x.capturas.map(c => '<div class="rc-cap">' +
          esc(c.embalaje || 'Sueltas') + ' · ' + (c.embalajes ? c.embalajes + ' × ' + c.unidadesEmb + (c.sueltas ? ' + ' + c.sueltas : '') : c.sueltas) + ' = <b>' + fmt(c.total) + '</b>' +
          ' · ' + (c.vence === 'NA' ? 'sin fecha' : 'vence ' + esc(String(c.vence).split('-').reverse().join('/'))) + ' · ' + esc(c.ubicacion || 'RECIBO') +
          (c.alerta ? ' · <b class="rc-rojo">' + esc(c.alerta.replace('_', ' ')) + '</b>' : '') +
          '<br><span class="rc-quien">' + esc(c.nombre || '') + (c.enviada ? '' : ' · por enviar') + '</span>' +
          ((c.dni === s.dni || puedeOtros) ? '<span class="rc-acc"><button type="button" data-corregir="' + esc(c.id) + '">Corregir</button><button type="button" data-anular="' + esc(c.id) + '">Anular</button></span>' : '') +
          '</div>').join('') : '') +
        '</div>';
    }).join('') : '<p class="rc-nada">Aún no hay conteos. Empiece por el paso 1.</p>';
  }

  // ============================================================
  // CORREGIR / ANULAR
  // ============================================================
  function buscarCaptura(id) { return vigentes().find(c => c.id === id); }

  function corregir(id) {
    const c = buscarCaptura(id);
    if (!c) return;
    f = nuevoFormulario();
    f.reemplaza = c.id;
    elegirMaterial(c.material, c.codigoLeido);
    if (!f.encontrado) { f.material = c.material; f.descripcion = c.descripcion; f.encontrado = false; pintarMaterial(); }
    if (c.vence === 'NA') { f.noAplica = true; el('noAplica').checked = true; el('noAplicaFila').hidden = false; }
    else if (c.vence) { const p = String(c.vence).split('-'); f.anio = p[0]; f.mes = String(Number(p[1])); f.dia = String(Number(p[2])); el('anio').value = f.anio; el('mes').value = f.mes; el('dia').value = f.dia; }
    const b = Array.from(raiz.querySelectorAll('[data-emb]')).find(x => x.dataset.nombre === c.embalaje);
    raiz.querySelectorAll('[data-emb]').forEach(x => x.classList.toggle('sel', x === b));
    f.embalaje = b ? b.dataset.emb : '';
    f.embalajes = String(c.embalajes || ''); f.unidadesEmb = String(c.unidadesEmb || ''); f.sueltas = String(c.sueltas || '');
    f.sueltasOtroEmb = !!c.sueltasOtroEmb; f.ubicacion = c.ubicacion || 'RECIBO';
    el('nEmb').value = f.embalajes; el('uEmb').value = f.unidadesEmb; el('sueltas').value = f.sueltas; el('otroEmb').checked = f.sueltasOtroEmb || !num(f.sueltas);
    pintarFecha(); pintarTotal();
    el('txtConfirmar').textContent = 'Guardar la corrección';
    raiz.scrollIntoView({ behavior: 'smooth' });
    C.toast('Corrija lo necesario y guarde. El conteo anterior queda en el historial.');
  }

  function anular(id) {
    const c = buscarCaptura(id);
    if (!c) return;
    preguntar('¿Anular este conteo?', fmt(c.total) + ' und de ' + c.material + '. Deja de contar en el recibo; en el historial queda anulado.', 'Anular', async () => {
      const pend = (await C.Pendientes.lista()).find(p => p.tipo === T_CAPTURA && p.datos.id === id);
      const local = rec.capturas.find(x => x.id === id);
      if (local) local.anulada = true;
      servidor.forEach(x => { if (x.id === id) x.anulada = true; });
      await C.Almacen.guardar('recibos', rec);
      if (pend) await C.Almacen.borrar('pendientes', pend.id);      // nunca llegó a Google: basta con quitarlo
      else await C.Pendientes.agregar(T_ANULAR, { id: id, documentos: rec.recepcion.documentos, motivo: 'Anulado por el auxiliar' });
      C.Interfaz.pintarPendientes();
      pintarTodo();
      enviar();
    }, true);
  }

  // ============================================================
  // ESTIBAS (informativo)
  // ============================================================
  function estibas() {
    const tipos = ((rec.config || {}).estibas || []);
    const actual = rec.estibas || {};
    const capa = hoja('<h3>Estibas recibidas en el remolque</h3><p>Solo informa cuántas llegaron de cada tipo. Se compara con Programación.</p>' +
      tipos.map(t => '<div class="rc-est"><b>' + esc(t.nombre) + '</b><input inputmode="numeric" maxlength="3" data-est="' + esc(t.nombre) + '" value="' + (actual[t.nombre] || '') + '"></div>').join('') +
      '<div class="rc-total" data-r="totalEst"></div>' +
      '<button type="button" class="btn" data-h="ok">Guardar estibas</button><button type="button" class="btn sec" data-h="no">Cancelar</button>');
    const prog = (rec.recepcion.envasesEsperados || {}).estibas;
    const sumar = () => { const t = Array.from(capa.querySelectorAll('[data-est]')).reduce((a, i) => a + num(i.value), 0); capa.querySelector('[data-r="totalEst"]').innerHTML = 'Total: <b>' + t + ' estibas</b>' + (prog ? ' · Programadas: ' + prog : ''); };
    capa.addEventListener('input', sumar); sumar();
    capa.querySelector('[data-h="ok"]').addEventListener('click', async () => {
      const est = {};
      capa.querySelectorAll('[data-est]').forEach(i => { est[i.dataset.est] = num(i.value); });
      rec.estibas = est;
      await C.Almacen.guardar('recibos', rec);
      pintarEstibas();
      await C.Pendientes.agregar(T_ESTIBAS, { documentos: rec.recepcion.documentos, estibas: est });
      capa.remove();
      C.toast('Estibas guardadas.');
      enviar();
    });
  }

  function pintarEstibas() {
    const e = rec.estibas || {};
    const t = Object.keys(e).reduce((a, k) => a + (Number(e[k]) || 0), 0);
    const r = el('estResumen');
    if (r) r.textContent = t ? t + ' registradas' : 'sin registrar';
    const b = el('estibas');
    if (b) { b.classList.toggle('con', !!t); b.title = t ? Object.keys(e).filter(k => e[k]).map(k => k + ' ' + e[k]).join(', ') : ''; }
  }

  // ============================================================
  // CÁMARA (un toque la abre; lee EAN y CODE 128)
  // ============================================================
  async function escanear() {
    if (!('BarcodeDetector' in window) || !navigator.mediaDevices) return C.toast('Este celular no lee códigos con la cámara: digite el código o búsquelo por nombre.');
    let flujo;
    const capa = document.createElement('div');
    capa.className = 'rc-camara';
    capa.innerHTML = '<video playsinline muted></video><div class="rc-marco"></div><button type="button" class="btn sec">Cerrar cámara</button>';
    document.body.appendChild(capa);
    const video = capa.querySelector('video');
    let activo = true;
    const cerrar = () => { activo = false; if (flujo) flujo.getTracks().forEach(t => t.stop()); capa.remove(); };
    capa.querySelector('button').addEventListener('click', cerrar);
    try {
      flujo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      video.srcObject = flujo;
      await video.play();
      const lector = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'code_128', 'upc_a', 'itf'] });
      const leer = async () => {
        if (!activo) return;
        try {
          const r = await lector.detect(video);
          if (r && r.length) {
            const codigo = r[0].rawValue;
            cerrar();
            if (navigator.vibrate) navigator.vibrate(80);
            el('material').value = codigo;
            return elegirPorCodigo(codigo);
          }
        } catch (e) { /* se intenta de nuevo */ }
        setTimeout(leer, 180);
      };
      leer();
    } catch (e) {
      cerrar();
      C.toast('No fue posible abrir la cámara: digite el código o búsquelo por nombre.');
    }
  }

  // ============================================================
  // VENTANAS
  // ============================================================
  function hoja(html) {
    const capa = document.createElement('div');
    capa.className = 'rec-capa';
    capa.innerHTML = '<div class="rec-hoja" role="dialog" aria-modal="true">' + html + '</div>';
    document.body.appendChild(capa);
    capa.addEventListener('click', e => { if (e.target === capa || (e.target.dataset && e.target.dataset.h === 'no')) capa.remove(); });
    return capa;
  }

  function preguntar(titulo, texto, si, alSi, peligro) {
    const capa = hoja('<h3>' + esc(titulo) + '</h3><p>' + esc(texto) + '</p>' +
      '<button type="button" class="btn' + (peligro ? ' rec-peligro' : '') + '" data-h="si">' + esc(si) + '</button><button type="button" class="btn sec" data-h="no">Volver</button>');
    capa.querySelector('[data-h="si"]').addEventListener('click', () => { capa.remove(); alSi(); });
  }

  // ============================================================
  // EVENTOS
  // ============================================================
  function conectar() {
    let espera = null;
    el('material').addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(alEscribirMaterial, 250); });
    el('material').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(espera); alEscribirMaterial(); } });
    el('camara').addEventListener('click', escanear);
    el('resultados').addEventListener('click', e => { const b = e.target.closest('[data-mat]'); if (b) elegirMaterial(b.dataset.mat); });
    ['dia', 'mes', 'anio'].forEach(k => el(k).addEventListener('change', () => { f[k] = el(k).value; pintarFecha(); }));
    el('noAplica').addEventListener('change', () => { f.noAplica = el('noAplica').checked; pintarFecha(); });
    el('embalajes').addEventListener('click', e => {
      const b = e.target.closest('[data-emb]');
      if (!b) return;
      f.embalaje = b.dataset.emb;
      raiz.querySelectorAll('[data-emb]').forEach(x => x.classList.toggle('sel', x === b));
      calcularUnidades();
      if (!num(f.unidadesEmb)) { el('uEmb').focus(); el('uEmb').select(); } else el('nEmb').focus();
      pintarTotal();
    });
    el('nEmb').addEventListener('input', () => { f.embalajes = el('nEmb').value; pintarTotal(); });
    ['dia', 'mes', 'anio'].forEach(k => el(k).addEventListener('change', () => guardarBorrador()));
    el('uEmb').addEventListener('input', () => { f.unidadesEmb = el('uEmb').value; pintarTotal(); });
    el('sueltas').addEventListener('input', () => { f.sueltas = el('sueltas').value; pintarTotal(); });
    el('otroEmb').addEventListener('change', () => { f.sueltasOtroEmb = el('otroEmb').checked; pintarTotal(); });
    el('ubicaciones').addEventListener('click', e => { const b = e.target.closest('[data-ubic]'); if (b && !b.disabled) { f.ubicacion = b.dataset.ubic; pintarUbicacion(f._forzada); } });
    el('confirmar').addEventListener('click', confirmar);
    el('cancelar').addEventListener('click', () => {
      if (!conDatos()) return el('material').focus();
      preguntar(f.reemplaza ? '¿Cancelar la corrección?' : '¿Cancelar este conteo?', 'Se borra lo que lleva escrito en pantalla. No se envía nada a Google.', 'Sí, cancelar', () => { f = nuevoFormulario(); limpiarFormulario(); el('material').focus(); });
    });
    el('borrarMat').addEventListener('click', () => { el('material').value = ''; limpiarMaterial(); el('resultados').hidden = true; pintarTotal(); el('material').focus(); });
    el('embalajes').addEventListener('click', e => { if (e.target.closest('[data-r="estibas"]') && rec) estibas(); });
    el('terminar').addEventListener('click', () => C.mensaje('Terminar conteo', 'La revisión del conteo y el cierre del recibo llegan en la entrega 2.2b. Por ahora todo lo contado ya queda guardado en Google.'));
    el('lista').addEventListener('click', e => {
      const c = e.target.closest('[data-corregir]'), a = e.target.closest('[data-anular]');
      if (c) return corregir(c.dataset.corregir);
      if (a) return anular(a.dataset.anular);
      const g = e.target.closest('[data-grupo]');
      if (g) { abiertos[g.dataset.grupo] = !abiertos[g.dataset.grupo]; pintarLista(); }
    });
  }
})();
