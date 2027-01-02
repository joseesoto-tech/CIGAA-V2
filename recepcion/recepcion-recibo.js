/* CIGAA v2.6.0 · recepcion-recibo.js */
/*
 * CIGAA · recepcion/recepcion-recibo.js · Capítulo 2.3: Recibo en ciego (conteo)
 * 2.3 (José, 21-dic): sin Ubicación (todo queda en RECIBO; las alertas de fecha siguen) · el ✓ junto a la
 *   cantidad confirma, con «Deshacer» 5 s · la × borra todo (confirma si hay datos) · teclado numérico con
 *   botón ABC · búsqueda por nombre y código, hasta 50 resultados · lector: EAN Alpina (770 2001) a la primera,
 *   otros códigos con doble lectura; código ajeno → no se acepta (2.3.10: no se asocia a otro material) o
 *   «Producto sin identificar» · acumulado de embalajes recibidos.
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
  C.versiones.Recibo = '2.6.0';

  const T_CAPTURA = 'RECEPCION_CAPTURA', T_ANULAR = 'RECEPCION_CAPTURA_ANULAR', T_ESTIBAS = 'RECEPCION_ESTIBAS', T_CIERRE = 'RECEPCION_CIERRE';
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
      sueltasOtroEmb: true, reemplaza: null, conteo: 1, codigoAsociado: false, sinIdentificar: false, ajeno: '', ajenoDigitado: false, lote: '', calculos: {} };
  }

  const HTML = `
  <div class="rc-cab">
    <div><span>REMOLQUE</span><b data-r="remolque">—</b><small data-r="docs"></small>
      <button type="button" class="rc-cambiar" data-r="cambiar" hidden></button></div>
    <div class="rc-der"><b data-r="avance">0%</b><small>avance</small></div>
  </div>
  <div class="rc-cuerpo" data-r="cuerpo">
    <div class="rc-finalizando" data-r="finalizando" hidden><div class="rc-fin-caja">
      <div class="rc-fin-giro" aria-hidden="true"></div>
      <b>Finalizando el recibo…</b>
      <p data-r="finTexto">Google está cerrando el recibo, armando el acta y enviando el correo. Tarda unos segundos: no cierre la app.</p>
      <button type="button" class="btn sec" data-r="finOcultar">Seguir en otra pantalla</button></div></div>
    <div class="rc-recontando" data-r="recontando" hidden></div>
    <div class="rc-corrigiendo" data-r="corrigiendo" hidden>Corrigiendo un conteo · el ✓ guarda la corrección, la × la cancela</div>
    <label class="rc-et"><span class="rc-paso">1</span> Material</label>
    <div class="rc-scan">
      <input data-r="material" inputmode="numeric" autocomplete="off" placeholder="Escanee o digite">
      <button type="button" class="rc-abc" data-r="abc" aria-label="Cambiar a letras">ABC</button>
      <button type="button" class="rc-borrar" data-r="borrarMat" aria-label="Borrar todo">×</button>
      <button type="button" data-r="camara" aria-label="Escanear con la cámara"><svg viewBox="0 0 24 24"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M14 8v8M17 8v8"/></svg></button>
    </div>
    <div data-r="cuenta" class="rc-cuenta" hidden></div>
    <div data-r="resultados" class="rc-resultados" hidden></div>
    <div data-r="matcard" class="rc-mat" hidden></div>

    <div class="rc-sec"><label class="rc-et"><span class="rc-paso">2</span> Fecha de vencimiento</label>
      <div class="rc-fecha">
        <div><small>DÍA</small><select data-r="dia"></select></div>
        <div><small>MES</small><select data-r="mes"></select></div>
        <div><small>AÑO</small><select data-r="anio"></select></div>
      </div>
      <label class="rc-check" data-r="noAplicaFila" hidden><input type="checkbox" data-r="noAplica"> No aplica (este material no lleva fecha)</label>
      <div class="rc-lote" data-r="loteFila" hidden><small>LOTE · producto no esperado (obligatorio)</small>
        <input data-r="lote" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="40" placeholder="Escriba el lote"></div>
      <div data-r="alertaFecha" class="rc-alerta" hidden></div>
    </div>

    <div class="rc-sec"><label class="rc-et"><span class="rc-paso">3</span> Tipo de embalaje</label>
      <div class="rc-opc" data-r="embalajes"></div>
      <div class="rc-acum" data-r="acumulado"></div></div>

    <div class="rc-sec"><label class="rc-et"><span class="rc-paso">4</span> Cantidad y confirmar
        <button type="button" class="rc-calc" data-r="calc" aria-label="Calculadora">🧮</button></label>
      <div class="rc-total" data-r="total">Total: <b>0 unidades</b></div>
      <div class="rc-cant">
        <div><small>Und. x embalaje</small><input data-r="uEmb" inputmode="numeric" maxlength="6"></div><i>×</i>
        <div><small data-r="lblEmb">Embalajes</small><input data-r="nEmb" inputmode="numeric" maxlength="6"></div><i>+</i>
        <div><small>Und. sueltas</small><input data-r="sueltas" inputmode="numeric" maxlength="6"></div>
        <button type="button" class="rc-ok-btn" data-r="confirmar" aria-label="Confirmar el conteo"><small>&nbsp;</small><span>✓</span></button>
      </div>
      <label class="rc-interruptor" data-r="otroFila" hidden><input type="checkbox" data-r="otroEmb" checked><span></span> Las sueltas vienen en otro embalaje (suma 1 envase)</label>
    </div>

    <div class="rc-reg"><h4>LO CONTADO EN ESTE REMOLQUE</h4><div data-r="lista"></div></div>
    <button type="button" class="btn rc-finalizar" data-r="terminar">Finalizar recibo</button>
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

  // 2.3.6: colaborador. Si el auxiliar tiene otro recibo abierto en este equipo (el suyo o uno donde ayuda),
  // puede pasar de uno a otro con un toque. Cada conteo queda en el recibo donde se hizo.
  let otrosRecibos = [];
  async function pintarCambiar(s) {
    const todos = (await C.Almacen.porDni('recibos', s.dni).catch(() => [])) || [];
    otrosRecibos = todos.filter(x => x.id !== rec.id && !x.anulado && !x.cerrado && x.recepcion && x.recepcion.remolque);
    const b = el('cambiar');
    b.hidden = !otrosRecibos.length;
    if (otrosRecibos.length) b.textContent = '↔ Ir a ' + otrosRecibos.map(x => x.recepcion.remolque).join(', ');
  }
  async function cambiarRecibo() {
    const destino = otrosRecibos[0];
    if (!destino) return;
    if (conDatos() && !confirm('Tiene un conteo sin confirmar. ¿Cambiar de recibo de todas formas? (se borra lo escrito)')) return;
    f = nuevoFormulario(); limpiarFormulario();
    await C.Almacen.guardar('estado', { clave: 'recibo_activo_' + C.Sesion.actual.dni, id: destino.id });
    servidor = [];
    await cargar();
    C.toast('Ahora cuenta en el remolque ' + destino.recepcion.remolque + '.');
  }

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
    pintarCambiar(s);
    pintarOpciones();
    el('finalizando').hidden = !rec.finalizando;
    if (rec.finalizando) el('finTexto').textContent = navigator.onLine ? 'Esperando la confirmación de Google. Tarda unos segundos: no cierre la app.' : 'Sin señal: el recibo se finaliza apenas vuelva la conexión. Puede seguir en otra pantalla.';
    pintarEstibas();
    // 2.3.14: mientras llegan los conteos de Google (otro equipo, recibo reabierto) la lista lo dice,
    // en vez de verse vacía.
    cargandoServidor = navigator.onLine && C.enlaceAbierto();
    pintarTodo();
    traerDelServidor().finally(() => { if (cargandoServidor) { cargandoServidor = false; if (visible() && rec) pintarTodo(); } });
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
    if (!rec || !navigator.onLine || !C.enlaceAbierto()) return Promise.resolve();
    const s = C.Sesion.actual;
    if (trayendo) return trayendo;
    trayendo = C.conGoogle(llamar => llamar('recepcionCapturas', s.token, rec.recepcion.documentos, rec.idServidor || ''), { fondo: true, texto: 'Trayendo los conteos del remolque' })
      .then(async r => { await aplicarServidor(r); return true; })
      .catch(() => false)
      .finally(() => { trayendo = null; });
    return trayendo;
  }
  let trayendo = null;
  let cargandoServidor = false;

  /** Google es la verdad de lo ya enviado: conteos vigentes, estibas y si el recibo sigue abierto. */
  async function aplicarServidor(r) {
    if (!r || !rec) return;
    const pendientes = await C.Pendientes.lista().catch(() => []);
    if (!r.abierto) {
      // El recibo ya no está abierto en Google (anulado, terminado o borrado de la hoja) y no hay un inicio por confirmar.
      const inicio = pendientes.some(p => p.tipo === 'RECEPCION_INICIO' && p.datos.clave === rec.recepcion.clave);
      if (!inicio && rec.confirmado) {
        rec.cerrado = 'Google';
        await C.Almacen.guardar('recibos', rec);
        if (visible()) vacio('Este recibo ya no está abierto en Google (se anuló, se terminó o se quitó de la hoja). En <b>Programación</b> pulse <b>Recibir</b> para empezar o continuar.');
      }
      return;
    }
    servidor = r.capturas || [];
    // Lo enviado que Google ya no tiene vigente (anulado desde otro equipo o de un recibo anterior) sale del equipo.
    const enGoogle = {};
    servidor.forEach(c => { enGoogle[c.id] = 1; });
    const enCola = {};
    pendientes.forEach(p => { if (p.datos && p.datos.id) enCola[p.datos.id] = 1; });
    // Lo ya enviado: manda la copia de Google (el líder pudo validarlo o asignarlo); en el equipo solo queda
    // lo que falta por enviar o lo que tiene una acción en cola.
    rec.capturas = (rec.capturas || []).filter(c => !c.enviada || enCola[c.id] || (!enGoogle[c.id] && (c.anulada || c.reemplazada)));
    // Estibas: las de Google, salvo que este equipo tenga unas por enviar.
    if (r.estibas && !pendientes.some(p => p.tipo === T_ESTIBAS)) rec.estibas = r.estibas;
    // 2.3.12: si al recibo se le sumaron líneas (otra remisión del mismo remolque), llega lo esperado actualizado.
    if (Array.isArray(r.esperados) && r.esperados.length) rec.esperados = r.esperados.map(e => ({ d: e[0], m: e[1], n: e[2], c: e[3], u: e[4] }));
    if (Array.isArray(r.documentos) && r.documentos.length) rec.recepcion.documentos = r.documentos;
    if (r.idRecepcion && !rec.idServidor) rec.idServidor = r.idRecepcion;
    await C.Almacen.guardar('recibos', rec);
    if (visible()) { pintarEstibas(); pintarTodo(); if (capaRevision) pintarRevision(); }
  }
  // 2.3.1: cada 20 s mientras se ve el recibo, y al volver a CIGAA.
  setInterval(() => { if (visible() && rec) traerDelServidor(); }, 20000);
  window.addEventListener('cigaa:volver', () => { if (visible() && rec) traerDelServidor(); });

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
    // 2.3.13 (José, 28-dic): cada embalaje con su figura (las cubetas en tres tamaños) y la palabra que los
    // diferencia en grande, para no tocar una cubeta por otra.
    el('embalajes').innerHTML = emb.map(e => {
      const n = String(e.nombre || '').trim(), cub = /^cubeta\s+/i.test(n);
      return '<button type="button" data-emb="' + esc(clave(e.clave)) + '" data-nombre="' + esc(e.nombre) + '">' + iconoEmbalaje(clave(e.clave)) +
        (cub ? '<span class="rc-e1">CUBETA</span><span class="rc-e2">' + esc(n.replace(/^cubeta\s+/i, '').toUpperCase()) + '</span>' : '<span class="rc-e2">' + esc(n.toUpperCase()) + '</span>') + '</button>';
    }).join('') +
      '<button type="button" class="rc-btn-est" data-r="estibas">' + iconoEmbalaje('ESTIBAS') + '<span class="rc-e2">ESTIBAS</span><small data-r="estResumen">sin registrar</small></button>';
    el('anio').value = f.anio || '';
  }

  // ============================================================
  // CALCULADORA (2.3.13, José 28-dic): hace la cuenta y pega el resultado en la casilla donde surgió la duda.
  // La cuenta queda con el conteo (Observación: «Calculado: 21 × 70 = 1470»).
  // ============================================================
  let ultimaCasilla = 'nEmb';
  function evaluarCuenta(expr) {
    const t = String(expr).replace(/\s/g, '').match(/\d+(?:[.,]\d+)?|[+\-×÷]/g);
    if (!t || !t.length) return null;
    const n = []; const op = [];
    const prio = o => (o === '×' || o === '÷') ? 2 : 1;
    const aplicar = () => { const b = n.pop(), a = n.pop(), o = op.pop(); if (a === undefined || b === undefined) throw 0; n.push(o === '+' ? a + b : o === '-' ? a - b : o === '×' ? a * b : b === 0 ? NaN : a / b); };
    try {
      t.forEach(x => {
        if (/\d/.test(x)) n.push(Number(x.replace(',', '.')));
        else { while (op.length && prio(op[op.length - 1]) >= prio(x)) aplicar(); op.push(x); }
      });
      while (op.length) aplicar();
    } catch (e) { return null; }
    return n.length === 1 && isFinite(n[0]) ? Math.round(n[0] * 1000) / 1000 : null;
  }
  function calculoVigente() {
    return Object.keys(f.calculos || {}).filter(k => el(k) && String(el(k).value) === String(f.calculos[k].res))
      .map(k => f.calculos[k].expr + ' = ' + f.calculos[k].res).join('; ');
  }
  function calculadora() {
    const campo = ultimaCasilla;
    try { if (document.activeElement) document.activeElement.blur(); } catch (e) { /* sin foco */ }   // 2.3.14: sin teclado detrás
    const nombre = { uEmb: 'Und. x embalaje', nEmb: (el('lblEmb') && el('lblEmb').textContent) || 'Embalajes', sueltas: 'Und. sueltas' }[campo];
    let expr = '';
    const teclas = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '-', 'C', '0', '⌫', '+'];
    const capa = hoja('<h3>Calculadora <small class="rc-calc-para">→ ' + esc(nombre) + '</small></h3>' +
      '<div class="rc-calc-pant"><div data-h="expr">0</div><b data-h="res"></b></div>' +
      '<div class="rc-calc-tec">' + teclas.map(k => '<button type="button" data-k="' + k + '"' + (/[÷×+\-]/.test(k) ? ' class="op"' : k === 'C' || k === '⌫' ? ' class="bo"' : '') + '>' + (k === '-' ? '−' : k) + '</button>').join('') + '</div>' +
      '<button type="button" class="btn" data-h="usar" disabled>Usar</button><button type="button" class="btn sec" data-h="no">Cancelar</button>');
    const pintar = () => {
      capa.querySelector('[data-h="expr"]').textContent = expr ? expr.replace(/-/g, '−') : '0';
      const r = evaluarCuenta(expr);
      const ok = r !== null && Number.isInteger(r) && r >= 0;
      capa.querySelector('[data-h="res"]').textContent = r === null ? '' : '= ' + fmt(r) + (ok ? '' : ' (no es un número entero)');
      const u = capa.querySelector('[data-h="usar"]');
      u.disabled = !ok;
      u.textContent = ok ? 'Usar ' + fmt(r) + ' en ' + nombre : 'Usar';
    };
    capa.querySelector('.rc-calc-tec').addEventListener('click', e => {
      const b = e.target.closest('[data-k]'); if (!b) return;
      const k = b.dataset.k;
      if (k === 'C') expr = '';
      else if (k === '⌫') expr = expr.slice(0, -1);
      else if (/[÷×+\-]/.test(k)) { if (expr && !/[÷×+\-]$/.test(expr)) expr += k; else if (expr) expr = expr.slice(0, -1) + k; }
      else if (expr.length < 30) expr += k;
      pintar();
    });
    capa.querySelector('[data-h="usar"]').addEventListener('click', () => {
      const r = evaluarCuenta(expr);
      if (r === null || !Number.isInteger(r) || r < 0) return;
      const i = el(campo);
      i.value = String(r);
      i.dispatchEvent(new Event('input', { bubbles: true }));
      f.calculos = f.calculos || {};
      f.calculos[campo] = { expr: expr.replace(/-/g, '−'), res: String(r) };
      guardarBorrador();
      capa.remove();
      i.focus();
    });
    pintar();
  }

  /** Figura de cada embalaje (SVG en línea: funciona sin internet). */
  function iconoEmbalaje(k) {
    const sv = d => '<svg class="rc-ico" viewBox="0 0 40 30" aria-hidden="true">' + d + '</svg>';
    const st = 'fill="none" stroke="currentColor" stroke-linejoin="round"';
    if (/GRANDE/.test(k)) return sv('<rect x="2" y="6" width="36" height="20" rx="2" ' + st + ' stroke-width="3"/><path d="M8 12h24M8 18h24" ' + st + ' stroke-width="2"/>');
    if (/MEDIANA/.test(k)) return sv('<rect x="7" y="10" width="26" height="15" rx="2" ' + st + ' stroke-width="3"/><path d="M12 16h16" ' + st + ' stroke-width="2"/>');
    if (/PEQUE/.test(k)) return sv('<rect x="12" y="14" width="16" height="11" rx="2" ' + st + ' stroke-width="3"/>');
    if (/CAJA/.test(k)) return sv('<path d="M6 10l14-6 14 6v14l-14 5-14-5z M6 10l14 6 14-6 M20 16v13" ' + st + ' stroke-width="2.5"/>');
    if (/FARDO/.test(k)) return sv('<rect x="5" y="6" width="30" height="20" rx="7" ' + st + ' stroke-width="3"/><path d="M15 6v20M25 6v20" ' + st + ' stroke-width="2"/>');
    if (/ESTIBA/.test(k)) return sv('<path d="M3 20h34M3 26h34M6 20v6M20 20v6M34 20v6" ' + st + ' stroke-width="3"/><rect x="7" y="5" width="26" height="13" ' + st + ' stroke-width="2.5"/>');
    return sv('<rect x="6" y="8" width="28" height="16" rx="2" ' + st + ' stroke-width="3"/>');
  }

  // ============================================================
  // MATERIAL
  // ============================================================
  /** EAN → material con Reglas_Codigo (Alpina: 7702001 + 5 dígitos + verificador, sin ceros a la izquierda). '' si no aplica. */
  function materialDeEan(codigo) {
    const c = String(codigo).replace(/\D/g, '');
    for (const r of rec.reglasCodigo || []) {
      if (c.length === Number(r.longitud) && c.indexOf(String(r.prefijo)) === 0) {
        let m = c.slice(Number(r.desde) - 1, Number(r.hasta));
        if (r.ceros) m = m.replace(/^0+/, '');
        return m;
      }
    }
    return '';
  }
  /** Dígito de control EAN-8/EAN-13/UPC-A correcto. */
  function digitoOk(c) {
    if (!/^\d{8}$|^\d{12,14}$/.test(c)) return false;
    const d = c.split('').map(Number), ctrl = d.pop();
    const suma = d.reverse().reduce((a, n, i) => a + n * (i % 2 === 0 ? 3 : 1), 0);
    return (10 - suma % 10) % 10 === ctrl;
  }
  /** EAN de Alpina válido (770 2001 + material + verificador): se acepta a la primera lectura. */
  function esEanAlpina(c) { return !!materialDeEan(c) && digitoOk(String(c)); }
  /** Código ya asociado a un material: validado por el Key User o asociado en este recibo. */
  function materialAsociado(c) {
    const v = (rec.codigos || []).find(x => x.c === c);       // solo asociaciones ya validadas (2.3.10: no se crean nuevas)
    return v ? v.m : '';
  }

  function maestroDe(m) { return (rec.maestro || []).find(x => x.m === m) || null; }
  // 2.6.0 (José, 2-ene): cada recibo es de UNA empresa; en él solo entra producto de esa empresa (el maestro dice de quién es).
  function principal() { return (rec.config && rec.config.propietarioPrincipal) || 'ALPINA'; }
  function empresaRecibo() { return (rec.recepcion && rec.recepcion.propietario) || principal(); }
  function empresaDe(x) { return x ? (x.p || principal()) : null; }
  function otraEmpresa(m) { const e = empresaDe(maestroDe(m)); return e && e !== empresaRecibo() ? e : ''; }
  function esperadoDe(m) { return (rec.esperados || []).filter(e => e.m === m).reduce((a, e) => a + Number(e.c || 0), 0); }
  function esEsperado(m) { return (rec.esperados || []).some(e => e.m === m); }

  /** Búsqueda por nombre y código, palabras en cualquier orden, hasta 50 resultados. */
  function buscar(t) {
    const palabras = clave(t).split(/\s+/).filter(Boolean);
    if (!palabras.length) return [];
    const digitos = /^\d+$/.test(t.trim());
    // 2.3.14 (José, 29-dic): el maestro puede tener una fila por embalaje del mismo material; en la búsqueda
    // el material sale UNA sola vez.
    const vistos = {};
    return (rec.maestro || []).filter(x => {
      if (vistos[x.m] || empresaDe(x) !== empresaRecibo()) return false;      // 2.6.0: solo lo de la empresa del recibo
      const ok = digitos ? x.m.indexOf(t.trim()) === 0 : palabras.every(w => clave(x.m + ' ' + x.n + ' ' + (x.f || '')).indexOf(w) !== -1);
      if (ok) vistos[x.m] = 1;
      return ok;
    }).sort((a, b) => a.m.length - b.m.length || a.m.localeCompare(b.m));
  }

  function pintarResultados(lista) {
    const tope = lista.slice(0, 50);
    el('resultados').hidden = !tope.length;
    el('cuenta').hidden = !lista.length;
    el('cuenta').textContent = lista.length + ' resultado(s)' + (lista.length > 50 ? ' · se muestran 50, escriba más para afinar' : '') + '';
    el('resultados').innerHTML = tope.map(x => '<button type="button" data-mat="' + esc(x.m) + '"><b>' + esc(x.m) + '</b> · ' + esc(x.n) + '</button>').join('');
  }

  function alEscribirMaterial(enter) {
    const t = el('material').value.trim();
    el('resultados').hidden = true; el('cuenta').hidden = true;
    if (!t) { if (!f.ajeno) limpiarMaterial(); return; }
    if (/^\d+$/.test(t)) {
      if (t.length >= 8) return elegirPorCodigo(t, false);           // EAN digitado completo
      const exacto = maestroDe(t.replace(/^0+(?=\d{3})/, ''));
      const lista = buscar(t);
      // Código exacto: se elige solo si ningún otro código empieza igual (o con Enter).
      if (exacto && (enter || lista.length === 1)) return elegirMaterial(exacto.m, f.ajeno || t);
      if (enter && t.length >= 3) return elegirPorCodigo(t, false);
      if (t.length >= 2) pintarResultados(lista);
      return;
    }
    if (clave(t).length >= 2) pintarResultados(buscar(t));
  }

  /**
   * Un código leído o digitado (decisión de José, 21-dic):
   *  A. EAN de Alpina → su material; si no está en el maestro se captura igual y se avisa para actualizarlo.
   *  B. Código asociado (validado o en este recibo) → su material.
   *  C. Código de 3 a 6 dígitos: material del maestro, o esperado en el remolque aunque falte en el maestro.
   *  D. Otro código → NO se acepta: escanear el EAN de la unidad o «sin identificar» con ese código y su lote.
   */
  function elegirPorCodigo(codigo, escaneado) {
    const c = String(codigo).trim();
    const asociado = materialAsociado(c);
    if (asociado) { elegirMaterial(asociado, c); f.codigoAsociado = false; return pintarMaterial(); }
    const m = esEanAlpina(c) ? materialDeEan(c) : (/^\d{3,6}$/.test(c) ? c.replace(/^0+(?=\d{3})/, '') : '');
    if (m && maestroDe(m)) return elegirMaterial(m, c);
    if (m && (esEanAlpina(c) || esEsperado(m))) {
      limpiarMaterial();
      f.material = m; f.codigoLeido = c; f.encontrado = false; f.descripcion = 'Pendiente por ingresar a la base de datos';
      f.esperado = esEsperado(m); f.almac = ''; f.noAplica = false;
      el('material').value = m;
      return pintarMaterial();
    }
    limpiarMaterial();
    f.ajeno = c;
    f.ajenoDigitado = !escaneado && /^\d{3,6}$/.test(c);       // código de material digitado que no existe
    if (navigator.vibrate) navigator.vibrate([60, 80, 60]);
    pintarMaterial();
  }

  function elegirMaterial(m, leido) {
    const x = maestroDe(m);
    const otra = otraEmpresa(m);
    if (otra) {                                              // 2.6.0: producto de otra empresa: no se cuenta aquí
      limpiarMaterial();
      f.otraEmpresa = otra; f.otraMaterial = m + (x ? ' · ' + x.n : '');
      el('material').value = m;
      el('resultados').hidden = true; el('cuenta').hidden = true;
      if (navigator.vibrate) navigator.vibrate([60, 80, 60]);
      return pintarMaterial();
    }
    const ajeno = f.ajeno;
    f.material = m; f.codigoLeido = ajeno || leido || m; f.encontrado = !!x; f.descripcion = x ? x.n : '';
    f.esperado = esEsperado(m); f.almac = x ? x.a : ''; f.noAplica = !!(x && x.v === false);
    f.sinIdentificar = false; f.otraEmpresa = ''; f.otraMaterial = '';
    if (ajeno) {                                             // 2.3.10: elegido por nombre: el código ajeno no se liga
      f.ajeno = ''; f.codigoLeido = leido || m;
      C.Almacen.guardar('recibos', rec).catch(() => {});
    }
    el('material').value = m;
    el('resultados').hidden = true; el('cuenta').hidden = true;
    pintarMaterial();
    calcularUnidades();
    pintarFecha();
  }

  function limpiarMaterial(mantenerTexto) {
    const t = el('material').value;
    const r = f.reemplaza, cn = f.conteo;
    f.material = ''; f.descripcion = ''; f.codigoLeido = ''; f.encontrado = true; f.esperado = false; f.almac = '';
    f.codigoAsociado = false; f.sinIdentificar = false; f.ajeno = ''; f.ajenoDigitado = false; f.otraEmpresa = ''; f.otraMaterial = '';
    f.reemplaza = r; f.conteo = cn;
    if (mantenerTexto) el('material').value = t;
    el('matcard').hidden = true;
  }

  /** Producto que nadie identifica: queda como novedad con descripción; el recibo no cierra sin el líder. */
  function sinIdentificar() {
    const capa = hoja('<h3>Producto sin identificar</h3><p>Código del empaque: <b>' + esc(f.ajeno) + '</b>. Describa lo que ve (marca, sabor, tamaño); después escriba el lote. Se registra como novedad con este código, se avisa al líder y el recibo no se cierra hasta que él lo resuelva.</p>' +
      '<textarea data-h="txt" maxlength="120" rows="3" class="rc-txt" placeholder="Ej.: bolsa leche sabor fresa 200 ml"></textarea>' +
      '<button type="button" class="btn" data-h="ok">Registrar sin identificar</button><button type="button" class="btn sec" data-h="no">Volver</button>');
    const txt = capa.querySelector('[data-h="txt"]');
    txt.focus();
    capa.querySelector('[data-h="ok"]').addEventListener('click', () => {
      const d = txt.value.trim();
      if (d.length < 3) return C.toast('Escriba una descripción corta del producto.');
      const leido = f.ajeno;
      limpiarMaterial();
      f.sinIdentificar = true; f.material = 'SIN IDENTIFICAR'; f.descripcion = d; f.codigoLeido = leido || ''; f.encontrado = false;
      el('material').value = '';
      capa.remove();
      pintarMaterial();
      pintarFecha();
    });
  }

  function pintarMaterial() {
    const card = el('matcard');
    card.hidden = !(f.material || f.ajeno || f.otraEmpresa);
    el('noAplicaFila').hidden = !(f.noAplica || f.sinIdentificar);
    el('noAplica').checked = f.noAplica;
    el('loteFila').hidden = !necesitaLote();
    el('loteFila').querySelector('small').textContent = f.sinIdentificar ? 'LOTE · producto sin identificar (obligatorio)' :
      loteDelCedi() ? 'LOTE (obligatorio en el recibo de este CEDI)' : 'LOTE · producto no esperado (obligatorio)';
    if (el('lote').value !== (f.lote || '')) el('lote').value = f.lote || '';
    if (f.otraEmpresa) {
      card.className = 'rc-mat mal';
      card.innerHTML = '<b>Este producto es de ' + esc(f.otraEmpresa) + '</b>' + esc(f.otraMaterial) + '<br>Este recibo es de ' + esc(empresaRecibo()) +
        ': cuéntelo en el recibo de ' + esc(f.otraEmpresa) + '.';
      return guardarBorrador();
    }
    if (f.ajeno) {
      card.className = 'rc-mat mal';
      if (f.ajenoDigitado) {
        card.innerHTML = '<b>El material ' + esc(f.ajeno) + ' no existe en el maestro</b>Revise el código, escanee el empaque o búsquelo por nombre (botón ABC).' +
          '<span class="rc-acc"><button type="button" data-accion="sinid">Sin identificar</button></span>';
        return guardarBorrador();
      }
      // 2.3.10 (José, 23-dic): un código es de un solo producto; no se asocia a otro material.
      card.innerHTML = '<b>Código ' + esc(f.ajeno) + ': no está en el maestro</b>Escanee el código de barras de la unidad (empieza por <b class="rc-in">770</b>). Si el producto no tiene otro código, regístrelo como sin identificar con este código y su lote:' +
        '<span class="rc-acc"><button type="button" data-accion="sinid">Sin identificar</button></span>';
      return guardarBorrador();
    }
    if (!f.material) return guardarBorrador();
    const x = maestroDe(f.material);
    card.className = 'rc-mat' + (!f.encontrado ? ' desc' : '');
    // Solo las propiedades del material (decisión de José): nada sobre si viene o no en el remolque.
    card.innerHTML = f.sinIdentificar
      ? '<b>Producto sin identificar</b>' + esc(f.descripcion) + (f.codigoLeido ? ' · código ' + esc(f.codigoLeido) : '') + '<br>Queda como novedad para el líder.'
      : !f.encontrado
        ? '<b>' + esc(f.material) + '</b>⚠ No está en el maestro. Puede continuar: se avisa para actualizarlo y el líder lo valida.'
        : '<b>' + esc(f.material) + ' · ' + esc(f.descripcion) + '</b>' +
          [x && x.a, x && x.f].concat(embalajesConocidos(f.material))
            .filter(Boolean).map(esc).join(' · ') +
          (f.codigoLeido && f.codigoLeido !== f.material ? '<br>Leído: ' + esc(f.codigoLeido) + (f.codigoAsociado ? ' · asociación por validar' : '') : '');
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
    else if (d !== null && d < 0) { txt = '⛔ VENCIDO hace ' + (-d) + ' día(s). Avise al líder.'; tipo = 'mal'; }
    else if (d !== null && d < almacen) { txt = '⚠ Fecha corta: vence en ' + d + ' día(s) (menos de ' + almacen + ').'; tipo = 'mal'; }
    else if (d !== null && d < corta) { txt = '⚠ Riesgo de fecha corta: vence en ' + d + ' días (' + (f.almac || 'material') + ': menos de ' + corta + ').'; tipo = 'adv'; }
    a.hidden = !txt;
    a.className = 'rc-alerta' + (tipo === 'mal' ? ' mal' : '');
    a.textContent = txt;
  }

  /**
   * Unidades por embalaje que CIGAA conoce. 2.3.16 (José, 30-dic): SOLO el maestro, una fila por material + embalaje.
   * Sin coincidencia queda vacío y el auxiliar las escribe (lo nuevo queda como aviso para el Key User, nunca se sugiere).
   */
  function unidadesConocidas(material, emb) {
    const m = (rec.maestro || []).find(x => x.m === material && clave(x.e) === emb && x.uc);
    return m ? m.uc : '';
  }
  /** Embalajes del maestro para la tarjeta del material: «Cubeta grande de 4 und · Cajas de 3 und». */
  function embalajesConocidos(material) {
    const l = [], visto = {};
    const poner = (e, u) => { const k = clave(e); if (!e || visto[k]) return; visto[k] = 1; l.push(e.charAt(0).toUpperCase() + e.slice(1).toLowerCase() + (u ? ' de ' + u + ' und' : '')); };
    (rec.maestro || []).filter(x => x.m === material).forEach(x => poner(x.e, x.uc));
    return l;
  }

  function calcularUnidades() {
    if (!f.material || !f.embalaje) return;
    const u = unidadesConocidas(f.material, f.embalaje);
    f.unidadesEmb = u === '' ? '' : String(u);           // 2.3.13: sin coincidencia queda VACÍA (no 0) y el cursor va ahí
    el('uEmb').value = f.unidadesEmb;
    pintarTotal();
  }

  function total() { return num(f.embalajes) * num(f.unidadesEmb) + num(f.sueltas); }
  function envases() { return num(f.embalajes) + (f.sueltasOtroEmb && num(f.sueltas) > 0 ? 1 : 0); }

  function pintarTotal() {
    const emb = raiz.querySelector('[data-emb="' + f.embalaje + '"]');
    el('otroFila').hidden = !(num(f.sueltas) > 0);
    const t = total();
    const caja = el('total');
    let clase = '', nota = '', acumulado = null;
    // El estado va pegado al ACUMULADO del material (lo ya contado + este conteo) contra lo esperado.
    if (f.material && !f.sinIdentificar && t > 0) {
      // En un recuento solo cuenta el recuento (nunca la suma con el primer conteo).
      const dos = conteoPara() >= 2;
      const ya = vigentes().filter(c => c.material === f.material && c.id !== f.reemplaza && (Number(c.conteo) >= 2) === dos)
        .reduce((a, c) => a + (Number(c.total) || 0), 0);
      const esp = esperadoDe(f.material), suma = ya + t;
      acumulado = suma;
      if (suma === esp) { clase = ' ok'; nota = 'Completo'; }
      else if (suma < esp) { clase = ' fal'; nota = 'Faltante'; }
      else { clase = ' sob'; nota = 'Sobrante'; }
    }
    caja.className = 'rc-total' + clase;
    const lbl = el('lblEmb');
    if (lbl) { lbl.textContent = emb ? emb.dataset.nombre : 'Embalajes'; lbl.classList.toggle('rc-lbl-sel', !!emb); }
    // 2.3.4 (José, 22-dic): se ven las dos cifras, este conteo y el acumulado del material.
    caja.innerHTML = '<span class="rc-t1">Este conteo: <b>' + fmt(t) + ' unidades</b>' +
      (f.embalaje && envases() ? ' · embalajes: <b>' + envases() + ' ' + esc(emb ? emb.dataset.nombre.toLowerCase() : '') + '</b>' : '') + '</span>' +
      (acumulado !== null ? '<span class="rc-t2">' + (conteoPara() >= 2 ? 'Acumulado del recuento' : 'Acumulado del material') + ': <b>' + fmt(acumulado) + ' und</b>' +
        '<span class="rc-nov">' + nota + '</span></span>' : '');
    guardarBorrador();
  }

  // ---------- Conteo en curso: no se pierde si la página se recarga ----------
  function claveBorrador() { return 'cigaa_borrador_' + (C.Sesion.actual ? C.Sesion.actual.dni : ''); }
  function conDatos() { return !!(f.material || f.ajeno || num(f.embalajes) || num(f.sueltas) || f.dia || f.embalaje); }
  /** ¿Hay algo escrito además del material? (la × pide confirmación solo en ese caso) */
  function conMasDatos() { return !!(num(f.embalajes) || num(f.sueltas) || f.dia || f.mes || f.embalaje || f.reemplaza); }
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
    if (g.material && !g.sinIdentificar) { elegirMaterial(g.material, g.codigoLeido); if (g.encontrado === false) { f.material = g.material; f.descripcion = g.descripcion; f.encontrado = false; } }
    Object.assign(f, { dia: g.dia, mes: g.mes, anio: g.anio, noAplica: g.noAplica, embalaje: g.embalaje, unidadesEmb: g.unidadesEmb,
      embalajes: g.embalajes, sueltas: g.sueltas, sueltasOtroEmb: g.sueltasOtroEmb, reemplaza: g.reemplaza, conteo: g.conteo,
      codigoAsociado: !!g.codigoAsociado, sinIdentificar: !!g.sinIdentificar, ajeno: g.ajeno || '', lote: g.lote || '' });
    if (g.sinIdentificar) Object.assign(f, { material: g.material, descripcion: g.descripcion, codigoLeido: g.codigoLeido, encontrado: false });
    pintarMaterial();
    el('dia').value = f.dia || ''; el('mes').value = f.mes || ''; el('anio').value = f.anio || '';
    el('uEmb').value = f.unidadesEmb || ''; el('nEmb').value = f.embalajes || ''; el('sueltas').value = f.sueltas || '';
    el('otroEmb').checked = f.sueltasOtroEmb !== false;
    raiz.querySelectorAll('[data-emb]').forEach(x => x.classList.toggle('sel', x.dataset.emb === f.embalaje));
    el('corrigiendo').hidden = !f.reemplaza;
    pintarFecha(); pintarTotal();
  }
  // Si la página se va a recargar o cerrar con un conteo a medio llenar, Chrome pide confirmarlo.
  window.addEventListener('beforeunload', e => { if (visible() && conDatos()) { e.preventDefault(); e.returnValue = ''; } });

  // ============================================================
  // CONFIRMAR
  // ============================================================
  /** 2.3.9 (José, 23-dic): el producto que no viene en los documentos del remolque lleva lote (no el sin identificar). */
  function necesitaLote() { return !!f.material && !f.ajeno && (f.sinIdentificar || !esEsperado(f.material) || loteDelCedi()); }
  /** 2.6.0 (José, 2-ene): el lote depende del CEDI y de la operación: aquí, el recibo (Cigaa_Cedis › Exige_Lote_Recibo). No se pre-llena. */
  function loteDelCedi() { return !!(rec && rec.config && rec.config.loteRecibo); }

  function validar() {
    if (f.otraEmpresa) return 'Este producto es de ' + f.otraEmpresa + ': cuéntelo en el recibo de ' + f.otraEmpresa + '.';
    if (f.ajeno) return 'El código ' + f.ajeno + ' no está en el maestro: escanee el EAN 770… o márquelo sin identificar.';
    if (f.sinIdentificar && !f.codigoLeido) return 'El producto sin identificar debe tener el código que trae el empaque.';
    if (!f.material) return 'Indique el material (escanee, digite el código o búsquelo por nombre).';
    if (!f.noAplica && !(f.sinIdentificar && !f.dia && !f.mes)) {
      const d = diasDeVida();
      if (d === null) return 'Indique la fecha de vencimiento (o «No aplica» si el material no lleva fecha).';
      if (isNaN(d)) return 'La fecha de vencimiento no existe. Revísela.';
    }
    if (necesitaLote() && !String(f.lote || '').trim()) return f.sinIdentificar ? 'Producto sin identificar: escriba el lote.' : loteDelCedi() ? 'Escriba el lote (obligatorio en el recibo de este CEDI).' : 'Este material no viene en el remolque: escriba el lote.';
    if (num(f.embalajes) > 0 && !f.embalaje) return 'Elija el tipo de embalaje.';
    if (num(f.embalajes) > 0 && !num(f.unidadesEmb)) return 'Indique las unidades por embalaje.';
    if (!(total() > 0)) return 'La cantidad recibida debe ser mayor que cero.';
    return '';
  }

  function confirmar() {
    if (rec && rec.finalizando) return C.toast('El recibo se está finalizando: ya no se pueden agregar conteos.');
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

  /** Una corrección conserva su conteo; si el material ya tiene recuento, lo nuevo también es recuento. */
  function conteoPara() {
    if (f.reemplaza) { const v = vigentes().find(c => c.id === f.reemplaza); return v ? (Number(v.conteo) || 1) : (f.conteo || 1); }
    if (f.conteo >= 2) return 2;
    return vigentes().some(c => c.material === f.material && Number(c.conteo) >= 2) ? 2 : 1;
  }

  async function guardar() {
    const s = C.Sesion.actual;
    const d = diasDeVida();
    const cfg = rec.config || {};
    const corta = ((cfg.diasFechaCorta || {})[f.almac] || (f.almac === 'SECO' ? 30 : 20));
    const emb = raiz.querySelector('[data-emb="' + f.embalaje + '"]');
    const cap = {
      id: crypto.randomUUID(), clave: rec.recepcion.clave, documentos: rec.recepcion.documentos, remolque: rec.recepcion.remolque,
      idRecepcion: rec.idServidor || '',          // 2.3.12: Google ubica el recibo por su ID (un documento puede ir en varios remolques)
      material: f.material, descripcion: f.descripcion, codigoLeido: f.codigoLeido, encontrado: f.encontrado,
      vence: f.noAplica || (f.sinIdentificar && !f.dia) ? 'NA' : f.anio + '-' + String(f.mes).padStart(2, '0') + '-' + String(f.dia).padStart(2, '0'),
      dias: f.noAplica ? null : d,
      alerta: f.noAplica || d === null ? '' : d < 0 ? 'VENCIDO' : d < corta ? 'FECHA_CORTA' : '',
      embalaje: emb ? emb.dataset.nombre : '', embalajes: num(f.embalajes), unidadesEmb: num(f.unidadesEmb),
      sueltas: num(f.sueltas), sueltasOtroEmb: !!f.sueltasOtroEmb && num(f.sueltas) > 0, total: total(), envases: envases(),
      ubicacion: 'RECIBO', conteo: conteoPara(), reemplaza: f.reemplaza || null,
      codigoAsociado: !!f.codigoAsociado, sinIdentificar: !!f.sinIdentificar,
      lote: necesitaLote() ? String(f.lote || '').trim().toUpperCase() : '',
      calculo: calculoVigente(),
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
    f = nuevoFormulario();
    limpiarFormulario();
    el('recontando').hidden = true;
    pintarTodo();
    el('material').focus();
    deshacerPor(cap);
    enviar();                                               // 2.3.1: viaja a Google al instante
  }

  // ---------- «Guardado ✓ · Deshacer» durante 5 segundos; después viaja a Google ----------
  let deshacer = null;
  function deshacerPor(cap) {
    cerrarDeshacer();
    const barra = document.createElement('div');
    // 2.3.13: la barra toma el color del resultado del material y el celular vibra (1 = completo, 2 = novedad).
    const g = resumen().find(x => x.material === cap.material && (!cap.sinIdentificar || x.capturas.some(c => c.id === cap.id)));
    const k = g ? ({ OK: 'ok', FALTANTE: 'fal', SOBRANTE: 'sob' }[g.estado] || '') : '';
    const txt = { ok: 'COMPLETO', fal: 'FALTANTE', sob: 'SOBRANTE' }[k];
    barra.className = 'rc-deshacer' + (k ? ' k-' + k : '');
    barra.innerHTML = '<span>✓ Guardado: <b>' + fmt(cap.total) + ' und</b> de ' + esc(cap.sinIdentificar ? 'producto sin identificar' : cap.material) + (txt && !cap.sinIdentificar ? ' · <b>' + txt + '</b>' : '') + '</span><button type="button">Deshacer</button><i></i>';
    try { if (navigator.vibrate) navigator.vibrate(k === 'ok' ? 70 : k ? [90, 70, 90] : 40); } catch (e) { /* sin vibración */ }
    document.body.appendChild(barra);
    const t = setTimeout(() => cerrarDeshacer(), 5000);
    deshacer = { barra: barra, t: t, cap: cap };
    barra.querySelector('button').addEventListener('click', () => deshacerCaptura(cap));
  }
  function cerrarDeshacer() {
    if (!deshacer) return;
    clearTimeout(deshacer.t);
    deshacer.barra.remove();
    deshacer = null;
  }
  async function deshacerCaptura(cap) {
    cerrarDeshacer();
    const pend = (await C.Pendientes.lista()).find(p => p.tipo === T_CAPTURA && p.datos.id === cap.id);
    let restituir = null;
    if (!pend) {
      // Ya viajó a Google: se anula (queda en el historial como «Deshecho por el auxiliar»).
      await C.Pendientes.agregar(T_ANULAR, { id: cap.id, documentos: rec.recepcion.documentos, idRecepcion: rec.idServidor || '', motivo: 'Deshecho por el auxiliar' });
      // Si era una corrección, Google ya dejó el conteo anterior en Vigente = NO: se vuelve a registrar igual.
      if (cap.reemplaza) {
        const viejo = (rec.capturas || []).concat(servidor).find(x => x.id === cap.reemplaza);
        if (viejo) {
          restituir = Object.assign({}, viejo, { id: crypto.randomUUID(), reemplaza: null, clave: rec.recepcion.clave, documentos: rec.recepcion.documentos, idRecepcion: rec.idServidor || '', remolque: rec.recepcion.remolque, reemplazada: undefined, anulada: false, enviada: false, fechaDispositivo: new Date().toISOString() });
          viejo.anulada = true;
        }
      }
    } else await C.Almacen.borrar('pendientes', pend.id);
    const i = rec.capturas.findIndex(x => x.id === cap.id);
    if (i !== -1) { if (pend) rec.capturas.splice(i, 1); else rec.capturas[i].anulada = true; }
    if (restituir) { rec.capturas.push(restituir); await C.Pendientes.agregar(T_CAPTURA, restituir); }
    else if (cap.reemplaza) {
      const viejo = rec.capturas.find(x => x.id === cap.reemplaza);
      if (viejo && viejo.reemplazada === cap.id) delete viejo.reemplazada;
      servidor.forEach(x => { if (x.id === cap.reemplaza && x.reemplazada === cap.id) delete x.reemplazada; });
    }
    await C.Almacen.guardar('recibos', rec);
    C.Interfaz.pintarPendientes();
    pintarTodo();
    C.toast('Se deshizo el conteo de ' + (cap.sinIdentificar ? 'producto sin identificar' : cap.material) + '.');
    enviar();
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
    el('lote').value = ''; el('loteFila').hidden = true;
    el('matcard').hidden = true;
    el('resultados').hidden = true;
    el('cuenta').hidden = true;
    el('corrigiendo').hidden = true;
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

  /** 2.3.10 (José, 23-dic): el sin identificar solo se acumula con el mismo código y el mismo lote. */
  function claveGrupo(c) {
    return c.material === 'SIN IDENTIFICAR' ? 'SIN IDENTIFICAR · ' + (c.codigoLeido || '¿?') + ' · Lote ' + (c.lote || '¿?') : c.material;
  }

  function resumen() {
    const grupos = {};
    vigentes().forEach(c => {
      const k = claveGrupo(c);
      const g = grupos[k] = grupos[k] || { material: c.material, clave: k, descripcion: c.descripcion, total: 0, c1: 0, c2: 0, recontado: false, capturas: [], encontrado: c.encontrado !== false };
      if (Number(c.conteo) >= 2) { g.c2 += Number(c.total) || 0; g.recontado = true; } else g.c1 += Number(c.total) || 0;
      g.capturas.push(c);
    });
    return Object.keys(grupos).map(k => {
      const g = grupos[k];
      g.total = g.recontado ? g.c2 : g.c1;                  // vale el recuento, nunca la suma de los dos conteos
      const esp = esperadoDe(g.material);
      g.estado = g.total === esp ? 'OK' : g.total < esp ? 'FALTANTE' : 'SOBRANTE';
      return g;
    }).sort((a, b) => String(b.capturas[b.capturas.length - 1].fechaDispositivo || '').localeCompare(String(a.capturas[a.capturas.length - 1].fechaDispositivo || '')));
  }

  function pintarTodo() {
    if (!rec) return;
    pintarLista();
    pintarAcumulado();
  }

  /** Envases recibidos por tipo (incluye el envase extra de las sueltas) + estibas. */
  function pintarAcumulado() {
    const porTipo = {};
    vigentes().forEach(c => {
      const n = (Number(c.embalajes) || 0) + (c.sueltasOtroEmb && Number(c.sueltas) > 0 ? 1 : 0);
      if (!n) return;
      const k = c.embalaje || 'Otro';
      porTipo[k] = (porTipo[k] || 0) + n;
    });
    const e = rec.estibas || {};
    const est = Object.keys(e).reduce((a, k) => a + (Number(e[k]) || 0), 0);
    const partes = Object.keys(porTipo).map(k => esc(k) + ' <b>' + fmt(porTipo[k]) + '</b>');
    if (est) partes.push('Estibas <b>' + est + '</b>');
    el('acumulado').innerHTML = partes.length ? 'Recibidos: ' + partes.join(' · ') : 'Recibidos: aún nada';
  }

  function pintarLista() {
    const g = resumen();
    const esperados = {};
    (rec.esperados || []).forEach(e => { esperados[e.m] = 1; });
    const totalMat = Object.keys(esperados).length;
    const conConteo = g.filter(x => esperados[x.material]).length;
    el('avance').textContent = totalMat ? Math.round(conConteo * 100 / totalMat) + '%' : '—';
    // 2.3.13: franja de color y etiqueta con símbolo (se ve de lejos qué quedó completo y qué no).
    const NOM = { OK: ['✔ Completo', 'ok'], FALTANTE: ['▼ Faltante', 'fal'], SOBRANTE: ['▲ Sobrante', 'sob'] };
    const s = C.Sesion.actual;
    const puedeOtros = !!(rec.puedeAnularOtros);
    el('lista').innerHTML = g.length ? g.map(x => {
      const e = NOM[x.estado];
      const abierto = abiertos[x.clave];
      return '<div class="rc-item k-' + e[1] + (abierto ? ' abierto' : '') + '" data-grupo="' + esc(x.clave) + '">' +
        '<div class="rc-fila"><b>' + esc(x.clave) + ' · ' + esc(x.descripcion || '') + '</b><span class="rc-chip rc-' + e[1] + '">' + e[0] + '</span></div>' +
        '<small>' + fmt(x.total) + ' und' + (x.recontado ? ' (recuento; el primer conteo fue ' + fmt(x.c1) + ')' : ' en ' + x.capturas.length + ' conteo(s)') + (x.encontrado ? '' : ' · ⚠ ' + (x.material === 'SIN IDENTIFICAR' ? 'novedad para el líder' : 'no está en el maestro')) + '</small>' +
        (abierto ? x.capturas.map(c => '<div class="rc-cap">' +
          (Number(c.conteo) >= 2 ? '<b class="rc-rec">Recuento</b> · ' : '') + esc(c.embalaje || 'Sueltas') + ' · ' + (c.embalajes ? c.embalajes + ' × ' + c.unidadesEmb + (c.sueltas ? ' + ' + c.sueltas : '') : c.sueltas) + ' = <b>' + fmt(c.total) + '</b>' +
          ' · ' + (c.vence === 'NA' ? 'sin fecha' : 'vence ' + esc(String(c.vence).split('-').reverse().join('/'))) +
          (c.alerta ? ' · <b class="rc-rojo">' + esc(c.alerta.replace('_', ' ')) + '</b>' : '') +
          '<br><span class="rc-quien">' + esc(c.nombre || '') + (c.enviada ? '' : ' · por enviar') + '</span>' +
          ((c.dni === s.dni || puedeOtros) ? '<span class="rc-acc"><button type="button" data-corregir="' + esc(c.id) + '">Corregir</button><button type="button" data-anular="' + esc(c.id) + '">Anular</button></span>' : '') +
          '</div>').join('') : '') +
        '</div>';
    }).join('') : (cargandoServidor ? '<p class="rc-nada rc-cargando">⏳ Trayendo los conteos de este remolque desde Google…</p>' : '<p class="rc-nada">Aún no hay conteos. Empiece por el paso 1.</p>');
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
    if (c.material === 'SIN IDENTIFICAR') { Object.assign(f, { sinIdentificar: true, material: c.material, descripcion: c.descripcion, codigoLeido: c.codigoLeido || '', encontrado: false, lote: c.lote || '' }); pintarMaterial(); }
    else {
      elegirMaterial(c.material, c.codigoLeido);
      if (!f.encontrado) { f.material = c.material; f.descripcion = c.descripcion; f.encontrado = false; pintarMaterial(); }
    }
    f.lote = c.lote || ''; pintarMaterial();
    if (c.vence === 'NA') { f.noAplica = true; el('noAplica').checked = true; el('noAplicaFila').hidden = false; }
    else if (c.vence) { const p = String(c.vence).split('-'); f.anio = p[0]; f.mes = String(Number(p[1])); f.dia = String(Number(p[2])); el('anio').value = f.anio; el('mes').value = f.mes; el('dia').value = f.dia; }
    const b = Array.from(raiz.querySelectorAll('[data-emb]')).find(x => x.dataset.nombre === c.embalaje);
    raiz.querySelectorAll('[data-emb]').forEach(x => x.classList.toggle('sel', x === b));
    f.embalaje = b ? b.dataset.emb : '';
    f.embalajes = String(c.embalajes || ''); f.unidadesEmb = String(c.unidadesEmb || ''); f.sueltas = String(c.sueltas || '');
    f.sueltasOtroEmb = !!c.sueltasOtroEmb || !num(c.sueltas);
    el('nEmb').value = f.embalajes; el('uEmb').value = f.unidadesEmb; el('sueltas').value = f.sueltas; el('otroEmb').checked = f.sueltasOtroEmb || !num(f.sueltas);
    pintarFecha(); pintarTotal();
    el('corrigiendo').hidden = false;
    raiz.scrollIntoView({ behavior: 'smooth' });
    C.toast('Corrija lo necesario y toque ✓. El conteo anterior queda en el historial.');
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
      else await C.Pendientes.agregar(T_ANULAR, { id: id, documentos: rec.recepcion.documentos, idRecepcion: rec.idServidor || '', motivo: 'Anulado por el auxiliar' });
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
    // 2.3.17 (José, 31-dic): lo digitado se guarda solo al salir (Cerrar, tocar fuera o cambiar de vista), sin preguntar.
    const capa = hoja('<h3>Estibas recibidas en el remolque</h3><p>Solo informa cuántas llegaron de cada tipo. Se compara con Programación. Lo que digite se guarda al cerrar.</p>' +
      tipos.map(t => '<div class="rc-est"><b>' + esc(t.nombre) + '</b><input inputmode="numeric" maxlength="3" data-est="' + esc(t.nombre) + '" value="' + (actual[t.nombre] || '') + '"></div>').join('') +
      '<div class="rc-total" data-r="totalEst"></div>' +
      '<button type="button" class="btn" data-h="ok">Guardar estibas</button><button type="button" class="btn sec" data-h="no">Cerrar</button>');
    const prog = (rec.recepcion.envasesEsperados || {}).estibas;
    const leer = () => { const est = {}; capa.querySelectorAll('[data-est]').forEach(i => { est[i.dataset.est] = num(i.value); }); return est; };
    const igual = (a, b) => Object.keys(Object.assign({}, a, b)).every(k => num(a[k]) === num(b[k]));
    const sumar = () => { const t = Array.from(capa.querySelectorAll('[data-est]')).reduce((a, i) => a + num(i.value), 0); capa.querySelector('[data-r="totalEst"]').innerHTML = 'Total: <b>' + t + ' estibas</b>' + (prog ? ' · Programadas: ' + prog : ''); };
    capa.addEventListener('input', sumar); sumar();
    let guardado = false;
    const recDe = rec;
    const guardar = async (siempre) => {
      if (guardado) return;
      guardado = true;
      const est = leer();
      if (!siempre && igual(est, actual)) return;         // nada nuevo: no se envía otra vez
      recDe.estibas = est;
      await C.Almacen.guardar('recibos', recDe);
      await C.Pendientes.agregar(T_ESTIBAS, { documentos: recDe.recepcion.documentos, idRecepcion: recDe.idServidor || '', estibas: est });
      if (rec === recDe) { pintarEstibas(); pintarAcumulado(); }
      C.toast('Estibas guardadas: ' + (Object.keys(est).filter(k => est[k]).map(k => est[k] + ' ' + k).join(', ') || '0'));
      if (capaRevision) pintarRevision();
      enviar();
    };
    capa.querySelector('[data-h="ok"]').addEventListener('click', () => { guardar(true); capa.remove(); });
    // Cualquier otra forma de cerrar (Cerrar, tocar fuera, salir de la vista) también guarda lo nuevo.
    const vigia = new MutationObserver(() => { if (!document.body.contains(capa)) { vigia.disconnect(); guardar(false); } });
    vigia.observe(document.body, { childList: true });
    window.addEventListener('pagehide', () => guardar(false), { once: true });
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
      // EAN de Alpina con dígito correcto: a la primera. Cualquier otro código: dos lecturas iguales seguidas.
      let anterior = '';
      const leer = async () => {
        if (!activo) return;
        try {
          const r = await lector.detect(video);
          if (r && r.length) {
            const codigo = String(r[0].rawValue || '').trim();
            if (esEanAlpina(codigo) || codigo === anterior) {
              cerrar();
              if (navigator.vibrate) navigator.vibrate(80);
              el('material').value = codigo;
              return elegirPorCodigo(codigo, true);
            }
            anterior = codigo;
          }
        } catch (e) { /* se intenta de nuevo */ }
        setTimeout(leer, 150);
      };
      leer();
    } catch (e) {
      cerrar();
      C.toast('No fue posible abrir la cámara: digite el código o búsquelo por nombre.');
    }
  }

  // ============================================================
  // FINALIZAR RECIBO (2.2b-1): revisión → recuento → confirmar diferencias → Google cierra
  // ============================================================
  let capaRevision = null;
  function revision() {
    if (rec.finalizando) return C.toast('El recibo ya se está finalizando.');
    Object.keys(embConf).forEach(k => delete embConf[k]);       // cada revisión decide de nuevo
    capaRevision = hoja('<div data-h="rev"></div>');
    capaRevision.querySelector('.rec-hoja').classList.add('rc-revision');
    capaRevision.addEventListener('click', e => { if (e.target === capaRevision) capaRevision = null; });
    // 2.3.14: la revisión espera lo último de Google (otros equipos, un recibo reabierto) antes de dejar finalizar.
    revisionAlDia = !(navigator.onLine && C.enlaceAbierto());
    leerEnvasesProgramados().then(() => pintarRevision());
    if (!revisionAlDia) traerRevision();
  }
  let revisionAlDia = true, revisionLenta = false, relojRevision = null;
  /** 2.3.17: trae lo último de Google para la revisión. Si en 30 s no llega (o falla), ofrece Reintentar. */
  function traerRevision() {
    const revisionLentaAntes = revisionLenta;
    revisionAlDia = false; revisionLenta = false;
    clearTimeout(relojRevision);
    if (capaRevision) pintarRevision();
    const intento = {};
    traerRevision.ultimo = intento;
    relojRevision = setTimeout(() => { if (traerRevision.ultimo === intento && !revisionAlDia) { revisionLenta = true; if (capaRevision) pintarRevision(); } }, ESPERA_REVISION_MS);
    if (revisionLentaAntes) trayendo = null;     // Reintentar: una consulta nueva, sin esperar la que no respondió
    traerDelServidor(true).then(ok => {
      if (traerRevision.ultimo !== intento) return;
      clearTimeout(relojRevision);
      if (ok === false) revisionLenta = true; else revisionAlDia = true;
      if (capaRevision) pintarRevision();
    });
  }
  const ESPERA_REVISION_MS = 30000;

  /** Lo que la revisión necesita, calculado en el equipo (instantáneo) con lo último de Google. */
  function datosRevision() {
    const r = resumen();
    const porMat = {};
    r.forEach(g => { porMat[g.material] = g; });
    const novedades = [], completos = [];
    r.forEach(g => {
      if (g.material === 'SIN IDENTIFICAR') return;
      if (g.estado === 'OK') completos.push(g); else novedades.push(g);
    });
    const vistos = {};
    (rec.esperados || []).forEach(e => {
      if (porMat[e.m] || vistos[e.m]) return;
      vistos[e.m] = 1;
      novedades.push({ material: e.m, descripcion: e.n, total: 0, estado: 'NO_LLEGO', capturas: [] });
    });
    // Esperan al líder: sin identificar o sin maestro, sin validar todavía.
    const bloqueos = vigentes().filter(c => c.material === 'SIN IDENTIFICAR' || c.encontrado === false)
      .filter(c => !c.validacionLider || /^PENDIENTE/i.test(c.validacionLider));
    return { novedades: novedades, completos: completos, bloqueos: bloqueos, envases: envasesRevision(r) };
  }

  /**
   * Envases recibidos por tipo (embalajes + envase extra de las sueltas; con la regla del recuento) contra los de
   * Programación (las cubetas, cajas y fardos por tipo; las estibas contra el total). Si Programación no trae
   * envases para el remolque, se muestra solo lo contado («Sin programar»).
   */
  const TIPOS_ENVASE = [['grandes', 'Cubeta Grande', /GRANDE/], ['medianas', 'Cubeta Mediana', /MEDIANA/], ['pequenas', 'Cubeta Pequeña', /PEQUE/],
    ['cajas', 'Cajas', /CAJA/], ['fardos', 'Fardos', /FARDO/]];
  function envasesRevision(resumenMat) {
    const rec2 = {};
    resumenMat.forEach(g => g.capturas.filter(c => (Number(c.conteo) >= 2) === !!g.recontado).forEach(c => {
      const t = TIPOS_ENVASE.find(x => x[2].test(clave(c.embalaje)));
      if (!t) return;
      rec2[t[0]] = (rec2[t[0]] || 0) + (Number(c.embalajes) || 0) + (c.sueltasOtroEmb && Number(c.sueltas) > 0 ? 1 : 0);
    }));
    const e = rec.estibas || {};
    rec2.estibas = Object.keys(e).reduce((a, k) => a + (Number(e[k]) || 0), 0);
    const esp = envasesProgramados || rec.recepcion.envasesEsperados || {};
    const programado = ['grandes', 'medianas', 'pequenas', 'cajas', 'fardos', 'estibas'].some(k => Number(esp[k]) > 0);
    return TIPOS_ENVASE.map(t => [t[0], t[1]]).concat([['estibas', 'Estibas (total)']]).map(t => {
      const r = rec2[t[0]] || 0, x = Number(esp[t[0]]) || 0;
      const estado = !programado ? 'SIN' : r === x ? 'OK' : r < x ? 'FALTANTE' : 'SOBRANTE';
      return { tipo: t[1], recibido: r, estado: estado };
    }).filter(x => x.recibido > 0 || x.estado !== 'SIN' && x.estado !== 'OK');
  }
  let envasesProgramados = null;
  async function leerEnvasesProgramados() {
    try {
      const d = await C.Almacen.leer('estado', 'programacion_' + C.Sesion.actual.contexto.cedi);
      const g = d && d.datos && (d.datos.remolques || []).find(x => x.clave === rec.recepcion.clave);
      envasesProgramados = g && g.envases ? g.envases : null;
    } catch (e) { envasesProgramados = null; }
  }

  const embConf = {};          // 2.3.13: diferencias de embalajes confirmadas en la revisión (tipo → true)
  async function pintarRevision() {
    if (!capaRevision || !document.body.contains(capaRevision)) { capaRevision = null; return; }
    const d = datosRevision();
    const porEnviar = (await C.Pendientes.lista()).filter(p => p.tipo === T_CAPTURA || p.tipo === T_ANULAR).length;
    const NOM = { FALTANTE: ['Faltante', 'fal'], SOBRANTE: ['Sobrante', 'sob'], NO_LLEGO: ['No llegó', 'fal'] };
    const caja = capaRevision.querySelector('[data-h="rev"]');
    if (!caja) return;
    const marcado = caja.querySelector('[data-h="conf"]') && caja.querySelector('[data-h="conf"]').checked;
    const difEmb = d.envases.filter(x => x.estado === 'FALTANTE' || x.estado === 'SOBRANTE').length;
    const embFal = d.envases.filter(x => x.estado === 'FALTANTE').length, embSob = d.envases.filter(x => x.estado === 'SOBRANTE').length;
    caja.innerHTML = '<h3>Finalizar recibo · ' + esc(rec.recepcion.remolque || '') + '</h3>' +
      (revisionAlDia ? '' : '<p class="rc-rev-al">⏳ Trayendo lo último de Google (conteos y estibas de todos los equipos)…</p>') +
      // 2.3.17 (José, 31-dic): materiales y embalajes por separado, y el resumen cuenta los dos.
      '<p class="rc-rev-res">Materiales: <b class="rc-ok-t">' + d.completos.length + ' completo(s)</b> · <b class="rc-fal-t">' + d.novedades.length + ' con diferencia</b>' +
      // 2.6.0 (José, 2-ene): faltantes y sobrantes de embalaje se distinguen por color, como en la vista del recibo.
      (difEmb ? ' <span class="rc-env-cuenta">· Embalajes: ' + (embFal ? '<span class="rc-pill fal">▼ ' + embFal + ' faltante' + (embFal > 1 ? 's' : '') + '</span>' : '') +
        (embSob ? '<span class="rc-pill sob">▲ ' + embSob + ' sobrante' + (embSob > 1 ? 's' : '') + '</span>' : '') + '</span>' : '') +
      (porEnviar ? ' · <b>' + porEnviar + ' por enviar</b>' : '') + '</p>' +
      (d.novedades.length ? '<p class="rc-rev-aviso">Revise: ' + d.novedades.length + ' diferencia(s) en materiales.</p>' : '') +
      (d.bloqueos.length ? '<div class="rc-bloq"><b>⛔ Esperando validación del líder (' + d.bloqueos.length + ')</b>' +
        d.bloqueos.map(c => '<div>' + esc(c.material === 'SIN IDENTIFICAR' ? 'Sin identificar: ' + (c.descripcion || '') + ' · código ' + (c.codigoLeido || '') + ' · lote ' + (c.lote || '') : c.material + ' (sin maestro)') + ' · ' + fmt(c.total) + ' und</div>').join('') +
        '<small>El líder lo resuelve desde su CIGAA (Programación › Por validar). Esta pantalla se actualiza sola.</small></div>' : '') +
      (d.novedades.length ? '<h4>Materiales con diferencia</h4>' + d.novedades.map(g => {
        const e = NOM[g.estado] || NOM.FALTANTE;
        return '<div class="rc-rev-it"><div><b>' + esc(g.material) + '</b> ' + esc(g.descripcion || '') +
          '<small>Contado: ' + fmt(g.total) + ' und' + (g.recontado ? ' · ya recontado' : '') + '</small></div>' +
          '<span class="rc-chip rc-' + e[1] + '">' + e[0] + '</span>' +
          '<button type="button" class="rc-recontar" data-recontar="' + esc(g.material) + '">Recontar</button></div>';
      }).join('') : '<p class="rc-nada">Materiales: sin diferencias, todo lo esperado está completo.</p>') +
      // 2.3.13 (José, 28-dic): los embalajes con diferencia se deciden como los materiales: se registran
      // (estibas) o se confirma que llegaron así. Sin decidir no se finaliza.
      (d.envases.length ? '<h4>Embalajes</h4>' + d.envases.map(x => {
        const n = { OK: ['✔ Completo', 'ok'], FALTANTE: ['▼ Faltante', 'fal'], SOBRANTE: ['▲ Sobrante', 'sob'], SIN: ['Sin programar', 'sin'] }[x.estado];
        const dif = x.estado === 'FALTANTE' || x.estado === 'SOBRANTE';
        // 2.6.0: sin lo programado (recibo en ciego); el color dice si falta (rojo) o sobra (naranja).
        return '<div class="rc-rev-it rc-env' + (dif ? ' rc-env-dif k-' + n[1] : '') + '"><div><b>' + esc(x.tipo) + '</b><small>Recibido: ' + fmt(x.recibido) + '</small></div><span class="rc-chip rc-' + n[1] + '">' + n[0] + '</span>' +
          (dif ? '<div class="rc-env-dec">' + (/estiba/i.test(x.tipo) ? '<button type="button" class="rc-recontar" data-h="regEst">Registrar estibas</button>' : '') +
            '<label class="rc-check"><input type="checkbox" data-emb-conf="' + esc(x.tipo) + '"' + (embConf[x.tipo] ? ' checked' : '') + '> Confirmo: ' + (x.estado === 'FALTANTE' ? 'no llegaron más' : 'llegaron de más') + '</label></div>' : '') + '</div>';
      }).join('') : '') +
      (d.completos.length ? '<details class="rc-rev-ok"><summary>Completos (' + d.completos.length + ')</summary>' +
        d.completos.map(g => '<div>' + esc(g.material) + ' · ' + esc(g.descripcion || '') + ' · ' + fmt(g.total) + ' und</div>').join('') + '</details>' : '') +
      (d.novedades.length ? '<label class="rc-check rc-conf"><input type="checkbox" data-h="conf"' + (marcado ? ' checked' : '') + '> Revisé y confirmo las ' + d.novedades.length + ' diferencia(s) en materiales: los faltantes, lo que no llegó y los sobrantes.</label>' : '') +
      // 2.3.17 (José, 31-dic): mientras llega lo último de Google el botón lo dice y no responde; a los 30 s, Reintentar.
      (revisionAlDia ? '<button type="button" class="btn rc-finalizar" data-h="fin">Finalizar recibo</button>'
        : revisionLenta ? '<button type="button" class="btn rc-finalizar" data-h="reintentar">↻ Reintentar: Google no respondió</button>'
        : '<button type="button" class="btn rc-finalizar" data-h="fin" disabled>⏳ Trayendo lo último de Google…</button>') +
      '<button type="button" class="btn sec" data-h="no">Seguir contando</button>';
    caja.querySelector('[data-h="no"]').addEventListener('click', () => { capaRevision.remove(); capaRevision = null; });
    caja.querySelectorAll('[data-recontar]').forEach(b => b.addEventListener('click', () => recontar(b.dataset.recontar)));
    caja.querySelectorAll('[data-emb-conf]').forEach(c => c.addEventListener('change', () => { embConf[c.dataset.embConf] = c.checked; }));
    const regEst = caja.querySelector('[data-h="regEst"]');
    if (regEst) regEst.addEventListener('click', () => estibas());
    const reint = caja.querySelector('[data-h="reintentar"]');
    if (reint) reint.addEventListener('click', () => traerRevision());
    const btnFin = caja.querySelector('[data-h="fin"]');
    if (btnFin) btnFin.addEventListener('click', () => {
      if (!revisionAlDia) return;
      if (d.bloqueos.length) return C.toast('Primero el líder debe validar ' + d.bloqueos.length + ' conteo(s).');
      const sinDecidir = d.envases.filter(x => (x.estado === 'FALTANTE' || x.estado === 'SOBRANTE') && !embConf[x.tipo]);
      if (sinDecidir.length) return C.toast('Embalajes con diferencia: ' + sinDecidir.map(x => x.tipo).join(', ') + '. Regístrelos o confirme que llegaron así.');
      const conf = caja.querySelector('[data-h="conf"]');
      if (conf && !conf.checked) return C.toast('Confirme las diferencias para finalizar.');
      d.embalajesConfirmados = d.envases.filter(x => (x.estado === 'FALTANTE' || x.estado === 'SOBRANTE') && embConf[x.tipo]).map(x => x.tipo + ' ' + (x.estado === 'FALTANTE' ? 'faltante' : 'sobrante'));
      finalizar(d);
    });
  }

  /** Recuento: se cuenta TODO el material otra vez; vale el recuento y el primer conteo queda en el historial. */
  function recontar(material) {
    if (capaRevision) { capaRevision.remove(); capaRevision = null; }
    f = nuevoFormulario();
    limpiarFormulario();
    f.conteo = 2;
    const x = maestroDe(material);
    if (x) elegirMaterial(material, material);
    else { el('material').value = material; elegirPorCodigo(material, false); }
    // 2.3.3: se conserva lo del último conteo de ese material (fecha, embalaje y Und. x embalaje).
    // Las cantidades quedan vacías: el recuento es a ciegas, para que sea una verificación de verdad.
    const ult = vigentes().filter(c => c.material === material).sort((a, b) => String(b.fechaDispositivo || '').localeCompare(String(a.fechaDispositivo || '')))[0];
    if (ult) {
      if (ult.lote) { f.lote = ult.lote; pintarMaterial(); }
      if (ult.vence === 'NA') { f.noAplica = true; el('noAplicaFila').hidden = false; el('noAplica').checked = true; }
      else if (/^\d{4}-\d{2}-\d{2}$/.test(String(ult.vence))) {
        const p = String(ult.vence).split('-');
        f.anio = p[0]; f.mes = String(Number(p[1])); f.dia = String(Number(p[2]));
        el('anio').value = f.anio; el('mes').value = f.mes; el('dia').value = f.dia;
      }
      if (ult.embalaje) {
        f.embalaje = ult.embalaje;
        raiz.querySelectorAll('[data-emb]').forEach(b => b.classList.toggle('sel', b.dataset.emb === clave(ult.embalaje) || b.dataset.nombre === ult.embalaje));
        const sel = raiz.querySelector('[data-emb].sel');
        if (sel) f.embalaje = sel.dataset.emb;
      }
      if (ult.unidadesEmb) { f.unidadesEmb = String(ult.unidadesEmb); el('uEmb').value = f.unidadesEmb; }
      pintarFecha(); pintarTotal();
    }
    el('recontando').hidden = false;
    el('recontando').innerHTML = '🔁 <b>Recuento de ' + esc(material) + '</b>: cuente todo el material otra vez. Vale el recuento; el primer conteo queda en el historial.';
    raiz.scrollIntoView({ behavior: 'smooth' });
  }

  async function finalizar(d) {
    capaRevision.remove(); capaRevision = null;
    rec.finalizando = true;
    await C.Almacen.guardar('recibos', rec);
    await C.Pendientes.agregar(T_CIERRE, { clave: rec.recepcion.clave, documentos: rec.recepcion.documentos, idRecepcion: rec.idServidor || '', remolque: rec.recepcion.remolque, confirmado: true,
      embalajesConfirmados: d.embalajesConfirmados || [] });
    C.Interfaz.pintarPendientes();
    // 2.3.14 (José, 28-dic): pantalla de espera clara mientras Google cierra, arma el acta y envía el correo.
    el('finTexto').textContent = navigator.onLine ? 'Google está cerrando el recibo, armando el acta y enviando el correo. Tarda unos segundos: no cierre la app.'
      : 'Sin señal: el recibo se finaliza apenas vuelva la conexión. Puede seguir en otra pantalla.';
    el('finalizando').hidden = false;
    enviar();
  }

  C.trasSincronizar[T_CIERRE] = async (res, item) => {
    const recibos = (await C.Almacen.porDni('recibos', C.Sesion.actual.dni).catch(() => [])) || [];
    const r = (rec && rec.recepcion && rec.recepcion.clave === item.datos.clave) ? rec : recibos.find(x => x.recepcion && x.recepcion.clave === item.datos.clave && !x.cerrado);
    if (!r) return;
    if (res.estado === 'CONFIRMADO' || res.estado === 'DUPLICADO') {
      r.cerrado = 'Recibido';
      r.finalizando = false;
      await C.Almacen.guardar('recibos', r);
      const activo = await C.Almacen.leer('estado', 'recibo_activo_' + C.Sesion.actual.dni).catch(() => null);
      if (activo && activo.id === r.id) await C.Almacen.borrar('estado', 'recibo_activo_' + C.Sesion.actual.dni);
      try { localStorage.removeItem(claveBorrador()); } catch (e) { /* sin acción */ }
      const z = res.resumen;
      C.mensaje('Recibo finalizado', 'Remolque ' + (res.remolque || r.recepcion.remolque) + (z ? ': ' + z.materiales + ' referencias esperadas, ' + z.completos + ' exactas y ' + z.novedad + ' con novedad' + (z.exactitud != null ? '. Exactitud de la remisión: ' + String(z.exactitud).replace('.', ',') + ' %' : '') + (z.envases ? '. Embalajes: ' + z.envases : '') + '.' : '.') + (res.correo === 'enviado' ? ' Se envió el correo con el acta.' : res.correo === 'en_cola' ? ' El acta y el correo salen en el próximo minuto.' : res.correo === 'error' ? ' ⚠ El correo no se pudo enviar (quedó registrado).' : '') + ' Quedó «Recibido» en Programación.');
      if (rec === r) { rec = null; servidor = []; }
      // 2.3.14 (video del 28-dic): Programación no debe seguir mostrando «En recibo / Continuar / Reversar».
      if (C.Recepcion && C.Recepcion.marcarRecibido) C.Recepcion.marcarRecibido(item.datos.clave, res.idRecepcion || item.datos.idRecepcion || '');
      if (visible()) C.mostrarVista('programacion');
    } else {
      r.finalizando = false;                                // Google no lo aceptó (p. ej., falta el líder): se sigue
      await C.Almacen.guardar('recibos', r);
      if (visible() && rec === r) el('finalizando').hidden = true;
    }
  };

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
    el('material').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(espera); alEscribirMaterial(true); } });
    el('abc').addEventListener('click', () => {
      const letras = el('material').getAttribute('inputmode') !== 'text';
      el('material').setAttribute('inputmode', letras ? 'text' : 'numeric');
      el('material').placeholder = letras ? 'Escriba el nombre o el código' : 'Escanee o digite';
      el('abc').textContent = letras ? '123' : 'ABC';
      el('material').blur();
      setTimeout(() => el('material').focus(), 30);         // el teclado cambia al volver a enfocar
    });
    el('matcard').addEventListener('click', e => {
      const b = e.target.closest('[data-accion]');
      if (!b) return;
      if (b.dataset.accion === 'sinid') return sinIdentificar();
    });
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
    el('lote').addEventListener('input', () => { f.lote = el('lote').value; guardarBorrador(); });
    ['uEmb', 'nEmb', 'sueltas'].forEach(k => el(k).addEventListener('focus', () => { ultimaCasilla = k; }));
    el('calc').addEventListener('click', e => { e.preventDefault(); calculadora(); });
    el('otroEmb').addEventListener('change', () => { f.sueltasOtroEmb = el('otroEmb').checked; pintarTotal(); });
    el('confirmar').addEventListener('click', confirmar);
    // La × borra todo lo que hay en pantalla; si hay datos además del material, lo confirma.
    el('borrarMat').addEventListener('click', () => {
      const limpiar = () => { f = nuevoFormulario(); limpiarFormulario(); el('material').focus(); };
      if (!conMasDatos()) return limpiar();
      preguntar(f.reemplaza ? '¿Cancelar la corrección?' : '¿Borrar este conteo?', 'Se borra lo que lleva escrito en pantalla. No se envía nada a Google.', 'Sí, borrar', limpiar, true);
    });
    el('embalajes').addEventListener('click', e => { if (e.target.closest('[data-r="estibas"]') && rec) estibas(); });
    el('terminar').addEventListener('click', () => { if (rec) revision(); });
    el('finOcultar').addEventListener('click', () => { el('finalizando').hidden = true; C.mostrarVista('programacion'); });
    el('cambiar').addEventListener('click', cambiarRecibo);
    el('lista').addEventListener('click', e => {
      const c = e.target.closest('[data-corregir]'), a = e.target.closest('[data-anular]');
      if (c) return corregir(c.dataset.corregir);
      if (a) return anular(a.dataset.anular);
      const g = e.target.closest('[data-grupo]');
      if (g) { abiertos[g.dataset.grupo] = !abiertos[g.dataset.grupo]; pintarLista(); }
    });
  }
})();
