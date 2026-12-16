/*
 * CIGAA · comun/config.js · Configuración de la app
 * -------------------------------------------------
 * URL_PUERTA: dirección de la aplicación web de Apps Script (termina en /exec).
 * Se copia de: Apps Script › Implementar › Gestionar implementaciones › URL de la aplicación web.
 * Es la ÚNICA línea que hay que editar al instalar.
 */
window.CIGAA_CONFIG = Object.freeze({
  VERSION: '1.1.0',
  URL_PUERTA: 'PEGAR_AQUI_LA_URL_EXEC',
  // Origen de las páginas de Apps Script (las sirve Google desde *.googleusercontent.com).
  ORIGEN_PUERTA: '^https://[a-z0-9-]+-script\\.googleusercontent\\.com$',
  HORAS_SIN_CONEXION: 12
});
