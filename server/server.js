/**
 * server.js - API de supervision PP0018
 * ------------------------------------------------------------------------------------------
 * Endpoints:
 *   GET    /api/health
 *   POST   /api/auth/login
 *   GET    /api/auth/me
 *   GET    /api/usuarios                      (ADMIN)
 *   POST   /api/usuarios                      (ADMIN)
 *   PUT    /api/usuarios/:id                  (ADMIN)
 *   GET    /api/estrategias
 *   GET    /api/anios
 *   GET    /api/establecimientos
 *   GET    /api/reglas?estrategia=&buscar=&anio=&mes=&id_establecimiento=
 *   GET    /api/reglas/:id
 *   POST   /api/reglas                        (ADMIN)
 *   PUT    /api/reglas/:id                    (ADMIN)
 *   DELETE /api/reglas/:id                    (ADMIN)
 *   GET    /api/resumen?anio=&mes=&estrategia=&id_establecimiento=  (ADMIN)
 *   GET    /api/sync/estado?anio=
 *   POST   /api/sync            { anio }      (ADMIN)
 */
import express from 'express';
import crypto from 'node:crypto';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';
import dns from 'node:dns';
import { fileURLToPath } from 'node:url';

import { query, execute, ping, closePool } from './db.js';
import { correoOtpConfigurado, enviarCodigoOtp, enviarEnlaceCredencial } from './services/email-otp.js';
import { normalizarRegla, mapEstrategia, mapUnidad } from './services/normalizer.js';
import { importarReglas } from './services/importer.js';
import { sincronizar, ultimoSync, aniosDisponibles } from './services/engine.js';
import { listarActividades, obtenerActividad, listarPacientes } from './services/nominal.js';
import { catalogosMapa, resultadoPorProvincia, detalleProvinciaMapa } from './services/mapa.js';
import { importarTramaHIS, listarImportacionesHIS, listarIndicadoresNominales, analizarIndicadoresNominales, aplicarAnalisisNominal, actualizarIndicador, generarNominal, resumenNominal } from './services/nominal-reporte.js';
import {
  ROLES,
  hashPassword,
  verifyPassword,
  firmarToken,
  cargarUsuario,
  autenticar,
  soloAdmin,
  tieneEstrategia
} from './services/auth.js';

dotenv.config();
dns.setDefaultResultOrder('ipv4first');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 4000);
const CATALOG_DB = process.env.DB_CATALOG_DATABASE || 'OGESSBM';

const CORS_ORIGINS = String(process.env.CORS_ORIGIN || '').split(',').map((value) => value.trim()).filter(Boolean);
app.use(cors({ origin: CORS_ORIGINS.length ? CORS_ORIGINS : false, credentials: true }));
app.use(express.json({ limit: '50mb' }));

/* Sesion: todo /api exige token salvo health y login. */
app.use('/api', (req, res, next) => {
  const publicRoutes = ['/health', '/auth/config', '/auth/login', '/auth/verify-code', '/auth/resend-code', '/auth/activate', '/auth/password/forgot', '/auth/password/reset', '/auth/refresh', '/auth/logout'];
  if (publicRoutes.includes(req.path)) return next();
  return autenticar(req, res, next);
});

/* Utilidades ------------------------------------------------------------------------------ */

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function num(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function texto(value, max = 500) {
  if (value === undefined || value === null) return null;
  const t = String(value).trim();
  return t ? t.slice(0, max) : null;
}

/** Devuelve la estrategia a partir de su codigo o de su nombre visible. */
async function resolverEstrategia(entrada) {
  const valor = texto(entrada, 60);
  if (!valor) return null;
  const rows = await query(
    `SELECT id_estrategia, codigo, nombre FROM dbo.Estrategias
     WHERE codigo = ? OR nombre = ?`,
    [valor.toUpperCase(), valor]
  );
  if (rows.length) return rows[0];
  const codigo = mapEstrategia(valor);
  const alt = await query('SELECT id_estrategia, codigo, nombre FROM dbo.Estrategias WHERE codigo = ?', [codigo]);
  return alt[0] || null;
}

/** Busca o crea el subproducto (la unidad se actualiza si viene informada). */
async function upsertSubproducto(idEstrategia, nombre, codigo, unidadCodigo) {
  const existente = await query(
    'SELECT id_subproducto FROM dbo.Subproductos WHERE id_estrategia = ? AND nombre = ? LIMIT 1',
    [idEstrategia, nombre]
  );

  const unidad = await query('SELECT id_unidad FROM dbo.UnidadesMedida WHERE codigo = ?', [unidadCodigo]);
  const idUnidad = unidad[0]?.id_unidad;
  if (!idUnidad) throw new Error(`Unidad de medida no valida: ${unidadCodigo}`);

  if (existente.length) {
    await execute('UPDATE dbo.Subproductos SET id_unidad = ? WHERE id_subproducto = ?', [idUnidad, existente[0].id_subproducto]);
    return { idSubproducto: existente[0].id_subproducto, idUnidad };
  }

  const rows = await query(
    `INSERT INTO dbo.Subproductos (id_estrategia, codigo, nombre, id_unidad)
     OUTPUT INSERTED.id_subproducto VALUES (?, ?, ?, ?)`,
    [idEstrategia, codigo, nombre, idUnidad]
  );
  return { idSubproducto: rows[0].id_subproducto, idUnidad };
}

function mapReglaApi(r) {
  return {
    id: r.id_regla,
    id_regla: r.id_regla,
    codigo_origen: r.codigo_origen,
    estrategia: r.estrategia,
    estrategia_codigo: r.estrategia_codigo,
    id_producto: r.id_producto ?? null,
    producto: r.producto || null,
    id_subproducto: r.id_subproducto ?? null,
    codigo_subproducto: r.subproducto_codigo || null,
    subproducto: r.subproducto,
    unidad_medida: r.unidad_medida,
    tipo_agregacion: r.tipo_agregacion,
    fuente: r.fuente,
    proceso: r.proceso,
    codigos: r.codigos_inclusion || '',
    codigos_exclusion: r.codigos_exclusion || '',
    codigos_requeridos: r.codigos_requeridos || '',
    tipo_dx: r.tipo_dx,
    valor_lab: r.valor_lab,
    lab_modo: r.lab_modo,
    lab_min: r.lab_min,
    lab_max: r.lab_max,
    lab_min_incl: r.lab_min_incl,
    lab_max_incl: r.lab_max_incl,
    rango_edad: grupoEdadFuente(r.regla_original) || formatearEdad(r.edad_min_meses, r.edad_max_meses),
    edad_min_meses: r.edad_min_meses,
    edad_max_meses: r.edad_max_meses,
    condicion_sexo: r.condicion_sexo || 'Ambos',
    solo_gestante: !!r.solo_gestante,
    excluir_gestante: !!r.excluir_gestante,
    id_ups: r.id_ups || '',
    pab_op: r.pab_op || '',
    pab_femenino: r.pab_femenino,
    pab_masculino: r.pab_masculino,
    restriccion: r.restriccion,
    nivel_restriccion: r.nivel_restriccion,
    regla_original: r.regla_original,
    activo: !!r.activo,
    ...(r.valor !== undefined ? { valor: r.valor } : {})
  };
}

function grupoEdadFuente(reglaOriginal) {
  const match = String(reglaOriginal || '').match(/\|\s*Grupo de edad:\s*(.+)$/i);
  return match?.[1]?.trim() || '';
}

function formatearEdad(min, max) {
  if (min === null && max === null) return '';
  if (max !== null && min === null) return max < 12 ? `<= ${max} meses` : `<= ${Math.floor(max / 12)} años`;
  if (min !== null && max === null) return min < 12 ? `>= ${min} meses` : `>= ${Math.floor(min / 12)} años`;
  if (max < 12) return min === max ? `${min} meses` : `${min} - ${max} meses`;
  const yearsMin = Math.floor(min / 12);
  const yearsMax = Math.floor(max / 12);
  if (yearsMin === yearsMax) return `${yearsMin} ${yearsMin === 1 ? 'año' : 'años'}`;
  return `${yearsMin} - ${yearsMax} años`;
}

/* Health ----------------------------------------------------------------------------------- */

app.get('/api/health', asyncHandler(async (_req, res) => {
  const info = await ping();
  res.json({
    status: 'ok',
    database: info.database_name,
    server: info.server_name,
    fuente: process.env.DB_SOURCE_DATABASE || 'DataHIS',
    timestamp: new Date().toISOString()
  });
}));

/* Autenticacion --------------------------------------------------------------------------- */

app.get('/api/auth/config', (_req, res) => {
  const listo = Boolean(String(process.env.TURNSTILE_SITE_KEY || '').trim() && String(process.env.TURNSTILE_SECRET_KEY || '').trim());
  res.set('Cache-Control', 'no-store');
  res.json({ otpEnabled: true, emailDeliveryReady: correoOtpConfigurado(), turnstileSiteKey: listo ? String(process.env.TURNSTILE_SITE_KEY).trim() : '' });
});

const REFRESH_COOKIE = 'pp0018_refresh';
const REFRESH_MAX_AGE_MS = 8 * 60 * 60 * 1000;
const OTP_ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function normalizarCorreo(value) {
  const correo = String(value || '').trim().toLowerCase();
  return correo || null;
}
function correoValido(value) {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
function enmascararCorreo(value) {
  const partes = String(value || '').split('@');
  if (partes.length !== 2) return 'correo registrado';
  const dominio = partes[1].split('.');
  const usuario = partes[0].length < 2 ? '*' : partes[0].slice(0, 1) + '•••';
  return usuario + '@' + dominio[0].slice(0, 1) + '•••' + (dominio.length > 1 ? '.' + dominio.slice(1).join('.') : '');
}
function generarCodigoOtp() {
  return Array.from({ length: 8 }, () => OTP_ALFABETO[crypto.randomInt(0, OTP_ALFABETO.length)]).join('');
}
function hashCodigoOtp(id, codigo) {
  return crypto.createHmac('sha256', process.env.AUTH_SECRET).update(String(id) + ':' + String(codigo)).digest('hex');
}
function hashRefreshToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}
function hashTokenCuenta(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}
function urlEnlaceCuenta(req, proposito, token) {
  const configurado = String(process.env.APP_BASE_URL || '').trim();
  const origenSolicitado = String(req.headers.origin || '').trim();
  let base = configurado || (CORS_ORIGINS.includes(origenSolicitado) ? origenSolicitado : '');
  if (!base) {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    if (host && origenSeguro(req)) base = `${proto}://${host}`;
  }
  if (!base) throw new Error('APP_BASE_URL_NOT_CONFIGURED');
  const parsed = new URL(base);
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('APP_BASE_URL_INVALID');
  const ruta = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${ruta}/#${proposito === 'ACTIVACION' ? 'activar' : 'restablecer'}=${encodeURIComponent(token)}`;
}
async function emitirEnlaceCredencial(idUsuario, req, proposito) {
  let tokenHash = '';
  try {
    const rows = await query('SELECT id_usuario, usuario, nombre, correo, activo FROM dbo.Usuarios WHERE id_usuario = ? LIMIT 1', [idUsuario]);
    const usuario = rows[0];
    if (!usuario || !usuario.activo || !correoValido(normalizarCorreo(usuario.correo))) return { sent: false };
    const solicitudes = await query("SELECT COUNT(*)::int AS total FROM dbo.auth_account_tokens WHERE id_usuario = ? AND proposito = ? AND creado_en > CURRENT_TIMESTAMP - INTERVAL '15 minutes'", [idUsuario, proposito]);
    if (Number(solicitudes[0]?.total || 0) >= 5) return { sent: false };
    const token = crypto.randomBytes(32).toString('base64url');
    tokenHash = hashTokenCuenta(token);
    await execute('UPDATE dbo.auth_account_tokens SET consumido_en = CURRENT_TIMESTAMP WHERE id_usuario = ? AND proposito = ? AND consumido_en IS NULL', [idUsuario, proposito]);
    await execute(
      "INSERT INTO dbo.auth_account_tokens (id, id_usuario, token_hash, proposito, expira_en) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP + CASE WHEN ? = 'ACTIVACION' THEN INTERVAL '24 hours' ELSE INTERVAL '30 minutes' END)",
      [crypto.randomUUID(), idUsuario, tokenHash, proposito, proposito]
    );
    await enviarEnlaceCredencial({ destinatario: normalizarCorreo(usuario.correo), nombre: usuario.nombre, usuario: usuario.usuario, url: urlEnlaceCuenta(req, proposito, token), proposito });
    return { sent: true };
  } catch (error) {
    if (tokenHash) await execute('UPDATE dbo.auth_account_tokens SET consumido_en = CURRENT_TIMESTAMP WHERE token_hash = ? AND consumido_en IS NULL', [tokenHash]).catch(() => {});
    console.error(error?.code ? 'Fallo de envío de enlace de cuenta. Código SMTP: ' + error.code : 'Fallo de envío de enlace de cuenta.');
    return { sent: false };
  }
}
function validarNuevaPassword(password) {
  return typeof password === 'string' && password.length >= 15 && password.length <= 1024;
}
function compararHashSeguro(a, b) {
  const esperado = Buffer.from(String(a || '').trim(), 'hex');
  const recibido = Buffer.from(String(b || '').trim(), 'hex');
  return esperado.length > 0 && esperado.length === recibido.length && crypto.timingSafeEqual(esperado, recibido);
}
function cookieRefresh(req, res, token) {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const secure = process.env.NODE_ENV === 'production' || req.secure || forwardedProto === 'https' || String(req.headers.origin || '').startsWith('https://');
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true, secure, sameSite: 'lax', path: '/api/auth', maxAge: REFRESH_MAX_AGE_MS
  });
}
function borrarCookieRefresh(req, res) {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const secure = process.env.NODE_ENV === 'production' || req.secure || forwardedProto === 'https' || String(req.headers.origin || '').startsWith('https://');
  res.clearCookie(REFRESH_COOKIE, { httpOnly: true, secure, sameSite: 'lax', path: '/api/auth' });
}
function leerCookie(req, nombre) {
  const prefijo = nombre + '=';
  const segmento = String(req.headers.cookie || '').split(';').map((item) => item.trim()).find((item) => item.startsWith(prefijo));
  if (!segmento) return '';
  try { return decodeURIComponent(segmento.slice(prefijo.length)); } catch { return ''; }
}
function parseRefreshToken(value) {
  const partes = String(value || '').split('.');
  if (partes.length !== 2 || !/^[0-9a-f-]{36}$/i.test(partes[0]) || !/^[A-Za-z0-9_-]{43}$/.test(partes[1])) return null;
  return { sessionId: partes[0], token: value };
}
function turnstileConfigurado() {
  return Boolean(String(process.env.TURNSTILE_SITE_KEY || '').trim() && String(process.env.TURNSTILE_SECRET_KEY || '').trim());
}
async function validarTurnstile(token) {
  if (!turnstileConfigurado() || typeof token !== 'string' || token.length < 10 || token.length > 2048) return false;
  const controller = new AbortController();
  const inicio = Date.now();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const body = new URLSearchParams({ secret: String(process.env.TURNSTILE_SECRET_KEY).trim(), response: token });
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, signal: controller.signal
    });
    if (!response.ok) {
      console.error('Turnstile: Siteverify respondio con HTTP', response.status);
      return false;
    }
    const result = await response.json();
    if (!result?.success) {
      console.error('Turnstile: token rechazado', result?.['error-codes'] || []);
      return false;
    }
    const permitidos = String(process.env.TURNSTILE_ALLOWED_HOSTNAMES || '').split(',').map((host) => host.trim().toLowerCase()).filter(Boolean);
    const hostname = String(result.hostname || '').toLowerCase();
    if (permitidos.length && !permitidos.includes(hostname)) {
      console.error('Turnstile: hostname no autorizado', hostname);
      return false;
    }
    return true;
  } catch (error) {
    console.error('Turnstile: no se pudo consultar Siteverify', error?.cause?.code || error?.name || 'error', `${Date.now() - inicio}ms`);
    const indisponible = new Error('No se pudo contactar la verificacion de seguridad. Intenta nuevamente en unos minutos.');
    indisponible.status = 503;
    throw indisponible;
  } finally {
    clearTimeout(timer);
  }
}
function origenSeguro(req) {
  if (String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site') return false;
  const origin = String(req.headers.origin || '').trim();
  if (!origin || String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'same-origin') return true;
  if (CORS_ORIGINS.includes(origin)) return true;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return Boolean(host && origin === proto + '://' + host);
}
function crearCredencialRefresh(sessionId) {
  return String(sessionId) + '.' + crypto.randomBytes(32).toString('base64url');
}
async function crearSesionAutenticacion(idUsuario, req, res) {
  await execute("DELETE FROM dbo.auth_sessions WHERE expires_at < CURRENT_TIMESTAMP - INTERVAL '30 days' OR revoked_at < CURRENT_TIMESTAMP - INTERVAL '30 days'");
  const sessionId = crypto.randomUUID();
  const refreshToken = crearCredencialRefresh(sessionId);
  await execute(
    "INSERT INTO dbo.auth_sessions (id, id_usuario, refresh_hash, created_at, last_activity, expires_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '8 hours')",
    [sessionId, idUsuario, hashRefreshToken(refreshToken)]
  );
  cookieRefresh(req, res, refreshToken);
  return firmarToken(idUsuario, sessionId);
}
async function enviarCodigoDesafio(id, correo, codigo) {
  try {
    await enviarCodigoOtp(correo, codigo, 10);
    return true;
  } catch (error) {
    try { await execute('UPDATE dbo.auth_email_challenges SET consumido_en = CURRENT_TIMESTAMP WHERE id = ? AND consumido_en IS NULL', [id]); } catch { /* no registrar OTP ni datos SMTP */ }
    console.error(error?.code ? 'Fallo de envío OTP. Código SMTP: ' + error.code : 'Fallo de envío OTP.');
    return false;
  }
}
function responderCaptchaNoConfigurado(res) {
  return res.status(503).json({ error: 'La verificación de seguridad todavía no está configurada.' });
}

app.post('/api/auth/login', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!turnstileConfigurado()) return responderCaptchaNoConfigurado(res);
  if (!await validarTurnstile(req.body?.captchaToken)) return res.status(403).json({ error: 'Completa nuevamente la verificación de seguridad.' });
  const identificador = texto(req.body?.identificador || req.body?.usuario, 60);
  const password = String(req.body?.password || '');
  if (!identificador) return res.status(400).json({ error: 'Ingresa tu usuario.' });
  const rows = await query("SELECT id_usuario, usuario, correo, correo_verificado_en, password_hash, password_salt, credenciales_activadas_en, activo FROM dbo.Usuarios WHERE lower(usuario) = lower(?) LIMIT 1", [identificador]);
  const row = rows[0];
  if (!row || !row.activo) return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });

  if (row.credenciales_activadas_en) {
    if (!password || !verifyPassword(password, row.password_hash, row.password_salt)) return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
    if (!row.correo_verificado_en || !correoValido(normalizarCorreo(row.correo))) return res.status(403).json({ error: 'El correo de esta cuenta debe verificarse. Contacta al administrador para recibir un enlace.' });
    await execute('UPDATE dbo.Usuarios SET ultimo_acceso = CURRENT_TIMESTAMP WHERE id_usuario = ?', [row.id_usuario]);
    const usuario = await cargarUsuario(row.id_usuario);
    const token = await crearSesionAutenticacion(row.id_usuario, req, res);
    return res.json({ token, usuario });
  }

  if (!correoOtpConfigurado()) return res.status(503).json({ error: 'El acceso temporal por correo no está configurado. Solicita al administrador un enlace de activación.' });
  if (!correoValido(normalizarCorreo(row.correo))) return res.status(401).json({ error: 'No se pudo iniciar sesión. Contacta al administrador.' });
  const correoCuenta = normalizarCorreo(row.correo);
  const pendientes = await query(
    "SELECT id, GREATEST(0, CEIL(EXTRACT(EPOCH FROM (expira_en - CURRENT_TIMESTAMP)))::int) AS segundos_expiracion, GREATEST(0, CEIL(EXTRACT(EPOCH FROM (ultimo_envio + INTERVAL '60 seconds' - CURRENT_TIMESTAMP)))::int) AS espera_reenvio_segundos FROM dbo.auth_email_challenges WHERE id_usuario = ? AND consumido_en IS NULL AND expira_en > CURRENT_TIMESTAMP ORDER BY creado_en DESC LIMIT 1",
    [row.id_usuario]
  );
  if (pendientes.length) {
    const pendiente = pendientes[0];
    return res.json({ requiresCode: true, cuentaPendienteActivacion: true, challengeId: pendiente.id, correoMascarado: enmascararCorreo(correoCuenta), esperaReenvioSegundos: Number(pendiente.espera_reenvio_segundos || 0), segundosExpiracion: Number(pendiente.segundos_expiracion || 0) });
  }
  const solicitudes = await query("SELECT COUNT(*)::int AS total FROM dbo.auth_email_challenges WHERE id_usuario = ? AND creado_en > CURRENT_TIMESTAMP - INTERVAL '15 minutes'", [row.id_usuario]);
  if (Number(solicitudes[0]?.total || 0) >= 5) return res.status(429).json({ error: 'Se alcanzó el límite de solicitudes. Intenta más tarde.' });

  const id = crypto.randomUUID();
  const codigo = generarCodigoOtp();
  const codigoHash = hashCodigoOtp(id, codigo);
  await execute('UPDATE dbo.auth_email_challenges SET consumido_en = CURRENT_TIMESTAMP WHERE id_usuario = ? AND consumido_en IS NULL', [row.id_usuario]);
  try {
    await execute("INSERT INTO dbo.auth_email_challenges (id, id_usuario, correo_destino, codigo_hash, expira_en, creado_en, ultimo_envio) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP + INTERVAL '10 minutes', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)", [id, row.id_usuario, correoCuenta, codigoHash]);
  } catch (error) {
    if (error?.code === '23505') return res.status(429).json({ error: 'Ya existe un inicio de sesión en curso. Intenta nuevamente.' });
    throw error;
  }
  if (!await enviarCodigoDesafio(id, correoCuenta, codigo)) return res.status(503).json({ error: 'No se pudo enviar el código. Revisa la configuración SMTP.' });
  res.json({ requiresCode: true, cuentaPendienteActivacion: true, challengeId: id, correoMascarado: enmascararCorreo(correoCuenta), esperaReenvioSegundos: 60, segundosExpiracion: 600 });
}));

app.post('/api/auth/password/forgot', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!turnstileConfigurado()) return responderCaptchaNoConfigurado(res);
  if (!await validarTurnstile(req.body?.captchaToken)) return res.status(403).json({ error: 'Completa nuevamente la verificación de seguridad.' });
  const identificador = texto(req.body?.identificador, 254);
  if (identificador) {
    const rows = await query('SELECT id_usuario, credenciales_activadas_en, correo_verificado_en, activo FROM dbo.Usuarios WHERE lower(usuario) = lower(?) OR lower(correo) = lower(?) LIMIT 1', [identificador, identificador]);
    const row = rows[0];
    if (row?.activo) await emitirEnlaceCredencial(row.id_usuario, req, row.credenciales_activadas_en && row.correo_verificado_en ? 'RECUPERACION' : 'ACTIVACION');
  }
  res.json({ ok: true, mensaje: 'Si la cuenta existe y está activa, enviaremos instrucciones al correo registrado.' });
}));

app.post('/api/auth/activate', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const token = String(req.body?.token || '');
  const password = String(req.body?.password || '');
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return res.status(400).json({ error: 'El enlace no es válido o ya venció.' });
  if (!validarNuevaPassword(password)) return res.status(400).json({ error: 'Usa una contraseña de al menos 15 caracteres.' });
  const { hash, salt } = hashPassword(password);
  const rows = await query(
    "WITH t AS (UPDATE dbo.auth_account_tokens SET consumido_en = CURRENT_TIMESTAMP WHERE token_hash = ? AND proposito = 'ACTIVACION' AND consumido_en IS NULL AND expira_en > CURRENT_TIMESTAMP RETURNING id_usuario) UPDATE dbo.Usuarios u SET password_hash = ?, password_salt = ?, correo_verificado_en = COALESCE(u.correo_verificado_en, CURRENT_TIMESTAMP), credenciales_activadas_en = CURRENT_TIMESTAMP, fecha_modificacion = CURRENT_TIMESTAMP FROM t WHERE u.id_usuario = t.id_usuario AND u.activo = TRUE RETURNING u.id_usuario",
    [hashTokenCuenta(token), hash, salt]
  );
  if (!rows.length) return res.status(410).json({ error: 'El enlace venció o ya fue utilizado. Solicita uno nuevo.' });
  const idUsuario = rows[0].id_usuario;
  await execute("UPDATE dbo.auth_account_tokens SET consumido_en = CURRENT_TIMESTAMP WHERE id_usuario = ? AND consumido_en IS NULL", [idUsuario]);
  await execute('UPDATE dbo.auth_email_challenges SET consumido_en = CURRENT_TIMESTAMP WHERE id_usuario = ? AND consumido_en IS NULL', [idUsuario]);
  await execute('UPDATE dbo.auth_sessions SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE id_usuario = ? AND revoked_at IS NULL', [idUsuario]);
  res.json({ ok: true });
}));

app.post('/api/auth/password/reset', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const token = String(req.body?.token || '');
  const password = String(req.body?.password || '');
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return res.status(400).json({ error: 'El enlace no es válido o ya venció.' });
  if (!validarNuevaPassword(password)) return res.status(400).json({ error: 'Usa una contraseña de al menos 15 caracteres.' });
  const { hash, salt } = hashPassword(password);
  const rows = await query(
    "WITH t AS (UPDATE dbo.auth_account_tokens SET consumido_en = CURRENT_TIMESTAMP WHERE token_hash = ? AND proposito = 'RECUPERACION' AND consumido_en IS NULL AND expira_en > CURRENT_TIMESTAMP RETURNING id_usuario) UPDATE dbo.Usuarios u SET password_hash = ?, password_salt = ?, fecha_modificacion = CURRENT_TIMESTAMP FROM t WHERE u.id_usuario = t.id_usuario AND u.activo = TRUE AND u.credenciales_activadas_en IS NOT NULL AND u.correo_verificado_en IS NOT NULL RETURNING u.id_usuario",
    [hashTokenCuenta(token), hash, salt]
  );
  if (!rows.length) return res.status(410).json({ error: 'El enlace venció o ya fue utilizado. Solicita uno nuevo.' });
  const idUsuario = rows[0].id_usuario;
  await execute('UPDATE dbo.auth_sessions SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE id_usuario = ? AND revoked_at IS NULL', [idUsuario]);
  await execute("UPDATE dbo.auth_account_tokens SET consumido_en = CURRENT_TIMESTAMP WHERE id_usuario = ? AND consumido_en IS NULL", [idUsuario]);
  await execute('UPDATE dbo.auth_email_challenges SET consumido_en = CURRENT_TIMESTAMP WHERE id_usuario = ? AND consumido_en IS NULL', [idUsuario]);
  res.json({ ok: true });
}));

app.post('/api/auth/verify-code', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const id = texto(req.body?.challengeId, 36);
  const codigo = String(req.body?.codigo || '').trim().toUpperCase();
  if (!id || !/^[0-9a-f-]{36}$/i.test(id) || !/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/.test(codigo)) return res.status(400).json({ error: 'Ingresa el código de 8 caracteres.' });
  const rows = await query('SELECT id, codigo_hash, expira_en, intentos, consumido_en FROM dbo.auth_email_challenges WHERE id = ? LIMIT 1', [id]);
  const challenge = rows[0];
  if (!challenge || challenge.consumido_en || new Date(challenge.expira_en).getTime() <= Date.now() || Number(challenge.intentos) >= 5) return res.status(410).json({ error: 'El código venció o ya fue usado. Inicia sesión de nuevo.' });
  const hash = hashCodigoOtp(id, codigo);
  if (!compararHashSeguro(challenge.codigo_hash, hash)) {
    const intentos = await query('UPDATE dbo.auth_email_challenges SET intentos = intentos + 1, consumido_en = CASE WHEN intentos + 1 >= 5 THEN CURRENT_TIMESTAMP ELSE consumido_en END WHERE id = ? AND consumido_en IS NULL AND expira_en > CURRENT_TIMESTAMP AND intentos < 5 RETURNING intentos', [id]);
    const restantes = Math.max(0, 5 - Number(intentos[0]?.intentos || 5));
    return res.status(401).json({ error: restantes ? 'Código incorrecto. Quedan ' + restantes + ' intentos.' : 'Se agotaron los intentos. Inicia sesión de nuevo.' });
  }
  const consumido = await query(
    'WITH c AS (UPDATE dbo.auth_email_challenges x SET consumido_en = CURRENT_TIMESTAMP WHERE x.id = ? AND x.codigo_hash = ? AND x.consumido_en IS NULL AND x.expira_en > CURRENT_TIMESTAMP AND x.intentos < 5 AND EXISTS (SELECT 1 FROM dbo.usuarios u WHERE u.id_usuario = x.id_usuario AND u.activo = TRUE AND lower(u.correo) = lower(x.correo_destino)) RETURNING x.id_usuario) UPDATE dbo.usuarios u SET correo_verificado_en = COALESCE(u.correo_verificado_en, CURRENT_TIMESTAMP), ultimo_acceso = CURRENT_TIMESTAMP FROM c WHERE u.id_usuario = c.id_usuario AND u.activo = TRUE RETURNING u.id_usuario',
    [id, hash]
  );
  if (!consumido.length) return res.status(410).json({ error: 'El código venció, cambió o ya fue usado. Solicita uno nuevo.' });
  const usuario = await cargarUsuario(consumido[0].id_usuario);
  const token = await crearSesionAutenticacion(consumido[0].id_usuario, req, res);
  res.json({ token, usuario });
}));

app.post('/api/auth/resend-code', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!turnstileConfigurado()) return responderCaptchaNoConfigurado(res);
  if (!await validarTurnstile(req.body?.captchaToken)) return res.status(403).json({ error: 'Completa nuevamente la verificación de seguridad.' });
  const id = texto(req.body?.challengeId, 36);
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: 'Solicitud de verificación no válida.' });
  if (!correoOtpConfigurado()) return res.status(503).json({ error: 'El envío de correo todavía no está configurado.' });
  const rows = await query('SELECT expira_en, reenvios, ultimo_envio, consumido_en FROM dbo.auth_email_challenges WHERE id = ? LIMIT 1', [id]);
  const challenge = rows[0];
  if (!challenge || challenge.consumido_en || new Date(challenge.expira_en).getTime() <= Date.now()) return res.status(410).json({ error: 'La solicitud venció. Inicia sesión nuevamente.' });
  if (Number(challenge.reenvios) >= 3) return res.status(429).json({ error: 'Se agotaron los reenvíos. Inicia sesión nuevamente.' });
  const espera = Math.ceil((new Date(challenge.ultimo_envio).getTime() + 60000 - Date.now()) / 1000);
  if (espera > 0) return res.status(429).json({ error: 'Espera ' + espera + ' segundos para reenviar.' });
  const codigo = generarCodigoOtp();
  const hash = hashCodigoOtp(id, codigo);
  const actualizado = await query("UPDATE dbo.auth_email_challenges SET codigo_hash = ?, expira_en = CURRENT_TIMESTAMP + INTERVAL '10 minutes', intentos = 0, reenvios = reenvios + 1, ultimo_envio = CURRENT_TIMESTAMP WHERE id = ? AND consumido_en IS NULL AND expira_en > CURRENT_TIMESTAMP AND reenvios < 3 AND ultimo_envio <= CURRENT_TIMESTAMP - INTERVAL '60 seconds' RETURNING correo_destino", [hash, id]);
  if (!actualizado.length) return res.status(409).json({ error: 'La solicitud cambió. Vuelve a iniciar sesión.' });
  if (!await enviarCodigoDesafio(id, actualizado[0].correo_destino, codigo)) return res.status(503).json({ error: 'No se pudo enviar el nuevo código.' });
  res.json({ ok: true, esperaReenvioSegundos: 60, segundosExpiracion: 600 });
}));

app.post('/api/auth/refresh', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!origenSeguro(req)) { borrarCookieRefresh(req, res); return res.status(403).json({ error: 'Origen no permitido.' }); }
  const parsed = parseRefreshToken(leerCookie(req, REFRESH_COOKIE));
  if (!parsed) { borrarCookieRefresh(req, res); return res.status(401).json({ error: 'Sesion requerida' }); }
  const rows = await query('SELECT id_usuario, refresh_hash, expires_at, last_activity, revoked_at FROM dbo.auth_sessions WHERE id = ? LIMIT 1', [parsed.sessionId]);
  const session = rows[0];
  if (!session || session.revoked_at || new Date(session.expires_at).getTime() <= Date.now() || Date.now() - new Date(session.last_activity).getTime() > 15 * 60 * 1000) {
    if (session) await execute('UPDATE dbo.auth_sessions SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE id = ?', [parsed.sessionId]);
    borrarCookieRefresh(req, res);
    return res.status(401).json({ error: 'La sesión venció. Inicia sesión nuevamente.' });
  }
  const usuarioActivo = await cargarUsuario(session.id_usuario);
  if (!usuarioActivo) {
    await execute('UPDATE dbo.auth_sessions SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE id = ?', [parsed.sessionId]);
    borrarCookieRefresh(req, res);
    return res.status(401).json({ error: 'La cuenta ya no está activa.' });
  }
  const currentHash = hashRefreshToken(parsed.token);
  if (!compararHashSeguro(session.refresh_hash, currentHash)) {
    await execute('UPDATE dbo.auth_sessions SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE id = ?', [parsed.sessionId]);
    borrarCookieRefresh(req, res);
    return res.status(401).json({ error: 'La sesión ya no es válida. Inicia sesión nuevamente.' });
  }
  const nextToken = crearCredencialRefresh(parsed.sessionId);
  const rotated = await query("UPDATE dbo.auth_sessions SET refresh_hash = ?, last_activity = CURRENT_TIMESTAMP WHERE id = ? AND refresh_hash = ? AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP AND last_activity > CURRENT_TIMESTAMP - INTERVAL '15 minutes' RETURNING id_usuario", [hashRefreshToken(nextToken), parsed.sessionId, currentHash]);
  if (!rotated.length) {
    await execute('UPDATE dbo.auth_sessions SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE id = ?', [parsed.sessionId]);
    borrarCookieRefresh(req, res);
    return res.status(401).json({ error: 'La sesión cambió. Inicia sesión nuevamente.' });
  }
  cookieRefresh(req, res, nextToken);
  res.json({ token: firmarToken(rotated[0].id_usuario, parsed.sessionId) });
}));

app.post('/api/auth/logout', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!origenSeguro(req)) { borrarCookieRefresh(req, res); return res.status(403).json({ error: 'Origen no permitido.' }); }
  const parsed = parseRefreshToken(leerCookie(req, REFRESH_COOKIE));
  if (parsed) await execute('UPDATE dbo.auth_sessions SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE id = ?', [parsed.sessionId]);
  borrarCookieRefresh(req, res);
  res.json({ ok: true });
}));

app.get('/api/auth/me', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ usuario: req.usuario });
}));

app.get('/api/auth/profile', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const rows = await query('SELECT id_usuario, usuario, nombre, profesion, correo, rol, foto_perfil FROM dbo.Usuarios WHERE id_usuario = ?', [req.usuario.id_usuario]);
  if (!rows.length) return res.status(404).json({ error: 'No se encontró el perfil.' });
  res.json({ perfil: { ...req.usuario, nombre: rows[0].nombre, profesion: rows[0].profesion || '', foto_perfil: rows[0].foto_perfil || null } });
}));

function leerDimensionesJpeg(bytes) {
  const marcadoresSof = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) return null;
    const marcador = bytes[offset++];
    if (marcador === 0xda || marcador === 0xd9) break;
    if (marcador === 0x01 || (marcador >= 0xd0 && marcador <= 0xd7)) continue;
    if (offset + 2 > bytes.length) return null;
    const largo = bytes.readUInt16BE(offset);
    if (largo < 2 || offset + largo > bytes.length) return null;
    if (marcadoresSof.has(marcador)) {
      if (largo < 7) return null;
      return { alto: bytes.readUInt16BE(offset + 3), ancho: bytes.readUInt16BE(offset + 5) };
    }
    offset += largo;
  }
  return null;
}

app.put('/api/auth/profile', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const nombre = texto(req.body?.nombre, 150);
  const profesionIncluida = Object.prototype.hasOwnProperty.call(req.body || {}, 'profesion');
  const profesion = texto(req.body?.profesion, 120);
  if (!nombre) return res.status(400).json({ error: 'El nombre es obligatorio.' });

  const fotoIncluida = Object.prototype.hasOwnProperty.call(req.body || {}, 'fotoPerfil');
  let fotoPerfil = null;
  if (fotoIncluida && req.body.fotoPerfil !== null) {
    const dataUrl = String(req.body.fotoPerfil || '');
    const match = dataUrl.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!match) return res.status(400).json({ error: 'La foto debe ser una imagen JPEG válida.' });
    const bytes = Buffer.from(match[1], 'base64');
    if (bytes.length > 256 * 1024 || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) {
      return res.status(400).json({ error: 'La foto supera 250 KB o no es un JPEG válido.' });
    }
    const dimensiones = leerDimensionesJpeg(bytes);
    if (!dimensiones || dimensiones.ancho > 512 || dimensiones.alto > 512) {
      return res.status(400).json({ error: 'La foto debe ser de hasta 512 x 512 pixeles.' });
    }
    fotoPerfil = dataUrl;
  }

  if (fotoIncluida && profesionIncluida) {
    await execute('UPDATE dbo.Usuarios SET nombre = ?, profesion = ?, foto_perfil = ?, fecha_modificacion = CURRENT_TIMESTAMP WHERE id_usuario = ?', [nombre, profesion, fotoPerfil, req.usuario.id_usuario]);
  } else if (fotoIncluida) {
    await execute('UPDATE dbo.Usuarios SET nombre = ?, foto_perfil = ?, fecha_modificacion = CURRENT_TIMESTAMP WHERE id_usuario = ?', [nombre, fotoPerfil, req.usuario.id_usuario]);
  } else if (profesionIncluida) {
    await execute('UPDATE dbo.Usuarios SET nombre = ?, profesion = ?, fecha_modificacion = CURRENT_TIMESTAMP WHERE id_usuario = ?', [nombre, profesion, req.usuario.id_usuario]);
  } else {
    await execute('UPDATE dbo.Usuarios SET nombre = ?, fecha_modificacion = CURRENT_TIMESTAMP WHERE id_usuario = ?', [nombre, req.usuario.id_usuario]);
  }
  const usuario = await cargarUsuario(req.usuario.id_usuario);
  res.json({ perfil: usuario });
}));

/* Usuarios (solo ADMIN) ------------------------------------------------------------------- */

function mapUsuarioApi(u) {
  return {
    id_usuario: u.id_usuario,
    usuario: u.usuario,
    nombre: u.nombre,
    profesion: u.profesion || '',
    correo: u.correo || null,
    correo_verificado_en: u.correo_verificado_en || null,
    credenciales_activadas_en: u.credenciales_activadas_en || null,
    rol: u.rol,
    activo: !!u.activo,
    estrategias: u.estrategias ? String(u.estrategias).split(',').filter(Boolean) : [],
    fecha_creacion: u.fecha_creacion,
    ultimo_acceso: u.ultimo_acceso
  };
}

async function normalizarEstrategias(entrada) {
  const lista = Array.isArray(entrada) ? entrada : String(entrada || '').split(',');
  const codigos = [...new Set(lista.map((x) => String(x).trim().toUpperCase()).filter(Boolean))];
  if (!codigos.length) return [];
  const rows = await query(
    `SELECT codigo FROM dbo.Estrategias WHERE codigo IN (${codigos.map(() => '?').join(',')})`,
    codigos
  );
  return rows.map((r) => r.codigo);
}

async function contarOtrosAdmins(idExcluir) {
  const rows = await query(
    `SELECT COUNT(*) AS n FROM dbo.Usuarios
     WHERE rol = 'ADMIN' AND activo = 1 AND id_usuario <> ?`,
    [Number(idExcluir)]
  );
  return rows[0]?.n || 0;
}

app.get('/api/usuarios', soloAdmin, asyncHandler(async (_req, res) => {
  const rows = await query(`
    SELECT u.id_usuario, u.usuario, u.nombre, u.profesion, u.correo, u.correo_verificado_en, u.credenciales_activadas_en, u.rol, u.activo, u.fecha_creacion, u.ultimo_acceso,
           (SELECT string_agg(ue.codigo_estrategia, ',' ORDER BY ue.codigo_estrategia)
              FROM dbo.UsuarioEstrategias ue WHERE ue.id_usuario = u.id_usuario) AS estrategias
    FROM dbo.Usuarios u
    ORDER BY u.nombre, u.usuario`);
  res.json({ usuarios: rows.map(mapUsuarioApi) });
}));

app.post('/api/usuarios', soloAdmin, asyncHandler(async (req, res) => {
  const usuario = texto(req.body?.usuario, 60);
  const nombre = texto(req.body?.nombre, 150);
  const profesion = texto(req.body?.profesion, 120);
  const correo = normalizarCorreo(req.body?.correo);
  const rol = String(req.body?.rol || ROLES.COORDINADOR).toUpperCase();

  if (!usuario || !/^[A-Za-z0-9._-]{3,60}$/.test(usuario)) {
    return res.status(400).json({ error: 'Usuario inválido (3-60 caracteres: letras, números, punto, guion o guion bajo)' });
  }
  if (!nombre) return res.status(400).json({ error: 'El nombre es obligatorio' });
  if (!correoValido(correo)) return res.status(400).json({ error: 'Ingresa un correo válido para esta cuenta.' });
  if (![ROLES.ADMIN, ROLES.COORDINADOR].includes(rol)) {
    return res.status(400).json({ error: 'Rol inválido' });
  }

  const existe = await query('SELECT 1 AS x FROM dbo.Usuarios WHERE usuario = ?', [usuario]);
  if (existe.length) return res.status(409).json({ error: 'Ese nombre de usuario ya existe' });
  const correoExiste = await query('SELECT 1 AS x FROM dbo.Usuarios WHERE lower(correo) = ?', [correo]);
  if (correoExiste.length) return res.status(409).json({ error: 'Ese correo ya está asociado a otra cuenta.' });

  const estrategias = rol === ROLES.ADMIN ? [] : await normalizarEstrategias(req.body?.estrategias);
  if (rol !== ROLES.ADMIN && !estrategias.length) {
    return res.status(400).json({ error: 'Asigne al menos una estrategia al coordinador' });
  }

  const { hash, salt } = hashPassword(crypto.randomBytes(32).toString('hex'));
  await execute('BEGIN TRANSACTION');
  try {
    const rows = await query(
      `INSERT INTO dbo.Usuarios (usuario, nombre, profesion, correo, password_hash, password_salt, rol, activo)
       OUTPUT INSERTED.id_usuario
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [usuario, nombre, profesion, correo, hash, salt, rol, req.body?.activo === false ? 0 : 1]
    );
    const id = rows[0].id_usuario;
    for (const codigo of estrategias) {
      await execute(
        'INSERT INTO dbo.UsuarioEstrategias (id_usuario, codigo_estrategia) VALUES (?, ?)',
        [id, codigo]
      );
    }
    await execute('COMMIT');
    const invitationSent = req.body?.activo === false ? false : (await emitirEnlaceCredencial(id, req, 'ACTIVACION')).sent;
    res.status(201).json({ ok: true, invitationSent, usuario: await cargarUsuario(id) });
  } catch (err) {
    try { await execute('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
}));

app.post('/api/usuarios/:id/enviar-enlace', soloAdmin, asyncHandler(async (req, res) => {
  const id = num(req.params.id);
  if (!id) return res.status(400).json({ error: 'Id inválido' });
  const rows = await query('SELECT id_usuario, credenciales_activadas_en, correo_verificado_en, activo FROM dbo.Usuarios WHERE id_usuario = ? LIMIT 1', [id]);
  if (!rows.length) return res.status(404).json({ error: 'Usuario no encontrado' });
  if (!rows[0].activo) return res.status(400).json({ error: 'Activa el usuario antes de enviar el enlace.' });
  const proposito = rows[0].credenciales_activadas_en && rows[0].correo_verificado_en ? 'RECUPERACION' : 'ACTIVACION';
  const resultado = await emitirEnlaceCredencial(id, req, proposito);
  if (!resultado.sent) return res.status(503).json({ error: 'No se pudo enviar el enlace. Verifica correo y configuración, o espera unos minutos si alcanzaste el límite de envíos.' });
  res.json({ ok: true, proposito });
}));

app.put('/api/usuarios/:id', soloAdmin, asyncHandler(async (req, res) => {
  const id = num(req.params.id);
  if (!id) return res.status(400).json({ error: 'Id inválido' });

  const actual = await query(
    'SELECT id_usuario, usuario, nombre, profesion, correo, correo_verificado_en, rol, activo FROM dbo.Usuarios WHERE id_usuario = ?',
    [id]
  );
  if (!actual.length) return res.status(404).json({ error: 'Usuario no encontrado' });

  const usuario = texto(req.body?.usuario, 60) || actual[0].usuario;
  const nombre = texto(req.body?.nombre, 150);
  const profesion = Object.prototype.hasOwnProperty.call(req.body || {}, 'profesion') ? texto(req.body?.profesion, 120) : (actual[0].profesion || '');
  const correoSolicitado = Object.prototype.hasOwnProperty.call(req.body || {}, 'correo') ? normalizarCorreo(req.body.correo) : null;
  const correo = correoSolicitado || normalizarCorreo(actual[0].correo);
  const correoCambio = correo !== normalizarCorreo(actual[0].correo);
  const rol = String(req.body?.rol || actual[0].rol).toUpperCase();
  const activo = req.body?.activo === false ? 0 : 1;

  if (!/^[A-Za-z0-9._-]{3,60}$/.test(usuario)) {
    return res.status(400).json({ error: 'Usuario inválido' });
  }
  if (!nombre) return res.status(400).json({ error: 'El nombre es obligatorio' });
  if (correo && !correoValido(correo)) return res.status(400).json({ error: 'Se requiere un correo válido para el acceso.' });
  if (![ROLES.ADMIN, ROLES.COORDINADOR].includes(rol)) {
    return res.status(400).json({ error: 'Rol inválido' });
  }

  const duplicado = await query('SELECT 1 AS x FROM dbo.Usuarios WHERE usuario = ? AND id_usuario <> ?', [usuario, id]);
  if (duplicado.length) return res.status(409).json({ error: 'Ese nombre de usuario ya existe' });
  if (correo) {
    const correoDuplicado = await query('SELECT 1 AS x FROM dbo.Usuarios WHERE lower(correo) = ? AND id_usuario <> ?', [correo, id]);
    if (correoDuplicado.length) return res.status(409).json({ error: 'Ese correo ya está asociado a otra cuenta.' });
  }

  if (id === req.usuario.id_usuario && (rol !== ROLES.ADMIN || !activo)) {
    return res.status(400).json({ error: 'No puedes quitarte el rol ADMIN ni desactivar tu propio usuario' });
  }
  if (actual[0].rol === ROLES.ADMIN && (rol !== ROLES.ADMIN || !activo)) {
    if (Number(await contarOtrosAdmins(id)) === 0) {
      return res.status(400).json({ error: 'Debe existir al menos un administrador activo' });
    }
  }

  const estrategias = rol === ROLES.ADMIN ? [] : await normalizarEstrategias(req.body?.estrategias);
  if (rol !== ROLES.ADMIN && !estrategias.length) {
    return res.status(400).json({ error: 'Asigne al menos una estrategia al coordinador' });
  }

  await execute('BEGIN TRANSACTION');
  try {
    await execute(
      "UPDATE dbo.Usuarios SET usuario = ?, nombre = ?, profesion = ?, correo = ?, rol = ?, activo = ?, correo_verificado_en = CASE WHEN lower(COALESCE(correo, '')) <> lower(COALESCE(?, '')) THEN NULL ELSE correo_verificado_en END, credenciales_activadas_en = CASE WHEN lower(COALESCE(correo, '')) <> lower(COALESCE(?, '')) THEN NULL ELSE credenciales_activadas_en END, fecha_modificacion = CURRENT_TIMESTAMP WHERE id_usuario = ?",
      [usuario, nombre, profesion, correo, rol, activo, correo, correo, id]
    );

    if (correoCambio) {
      await execute('UPDATE dbo.auth_email_challenges SET consumido_en = CURRENT_TIMESTAMP WHERE id_usuario = ? AND consumido_en IS NULL', [id]);
      await execute('UPDATE dbo.auth_account_tokens SET consumido_en = CURRENT_TIMESTAMP WHERE id_usuario = ? AND consumido_en IS NULL', [id]);
      await execute('UPDATE dbo.auth_sessions SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE id_usuario = ? AND revoked_at IS NULL', [id]);
    }
    await execute('DELETE FROM dbo.UsuarioEstrategias WHERE id_usuario = ?', [id]);
    for (const codigo of estrategias) {
      await execute(
        'INSERT INTO dbo.UsuarioEstrategias (id_usuario, codigo_estrategia) VALUES (?, ?)',
        [id, codigo]
      );
    }
    await execute('COMMIT');
    res.json({ ok: true, usuario: await cargarUsuario(id) });
  } catch (err) {
    try { await execute('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
}));

app.delete('/api/usuarios/:id', soloAdmin, asyncHandler(async (req, res) => {
  const id = num(req.params.id);
  if (!id) return res.status(400).json({ error: 'Id inválido' });

  const rows = await query('SELECT id_usuario, usuario, rol, activo FROM dbo.Usuarios WHERE id_usuario = ?', [id]);
  if (!rows.length) return res.status(404).json({ error: 'Usuario no encontrado' });
  const usuario = rows[0];

  if (id === req.usuario.id_usuario) {
    return res.status(400).json({ error: 'No puedes eliminar tu propia cuenta' });
  }
  if (usuario.rol === ROLES.ADMIN && usuario.activo && Number(await contarOtrosAdmins(id)) === 0) {
    return res.status(400).json({ error: 'Debe existir al menos un administrador activo' });
  }

  const result = await execute('DELETE FROM dbo.Usuarios WHERE id_usuario = ?', [id]);
  if (result?.rowCount === 0) return res.status(404).json({ error: 'Usuario no encontrado' });
  res.json({ ok: true, id_usuario: id, usuario: usuario.usuario, affected: result?.rowCount ?? null });
}));

/* Catalogos -------------------------------------------------------------------------------- */

app.get('/api/estrategias', asyncHandler(async (req, res) => {
  const rows = await query(`
    SELECT e.id_estrategia, e.codigo, e.nombre, e.orden,
           COUNT(DISTINCT r.id_regla) AS reglas,
           COUNT(DISTINCT CASE WHEN r.activo = 1 THEN r.id_regla END) AS reglas_activas
    FROM dbo.Estrategias e
      LEFT JOIN dbo.Subproductos s ON s.id_estrategia = e.id_estrategia
      LEFT JOIN dbo.Reglas r ON r.id_subproducto = s.id_subproducto
    WHERE e.activo = 1 OR e.codigo IN ('DIABETES', 'HIPERTENSION')
    GROUP BY e.id_estrategia, e.codigo, e.nombre, e.orden
    ORDER BY e.orden`);

  const porCodigo = new Map(rows.map((e) => [String(e.codigo).toUpperCase(), e]));
  const canonicas = [
    porCodigo.get('SALUD_BUCAL'),
    porCodigo.get('SALUD_OCULAR'),
    porCodigo.get('NO_TRANSMISIBLE') && {
      ...porCodigo.get('NO_TRANSMISIBLE'),
      nombre: 'Daños No Transmisibles',
      reglas: ['NO_TRANSMISIBLE', 'DIABETES', 'HIPERTENSION']
        .reduce((total, codigo) => total + Number(porCodigo.get(codigo)?.reglas || 0), 0),
      reglas_activas: ['NO_TRANSMISIBLE', 'DIABETES', 'HIPERTENSION']
        .reduce((total, codigo) => total + Number(porCodigo.get(codigo)?.reglas_activas || 0), 0),
    },
    porCodigo.get('METALES_PESADOS'),
    porCodigo.get('PROMSA'),
  ].filter(Boolean);
  const visibles = req.usuario.rol === ROLES.ADMIN
    ? canonicas
    : canonicas.filter((e) => tieneEstrategia(req.usuario, e.codigo));
  res.json(visibles);
}));

app.get('/api/anios', asyncHandler(async (_req, res) => {
  const rows = await aniosDisponibles();
  res.json(rows.map((r) => r.anio));
}));

app.get('/api/establecimientos', asyncHandler(async (_req, res) => {
  const rows = await query(`
    SELECT id_establecimiento AS id, nombre_establecimiento AS nombre,
           red, microred, categoria_establecimiento AS categoria,
           descripcion_sector, departamento, codigo_unico
    FROM dbo.establecimientos
    WHERE UPPER(TRIM(COALESCE(descripcion_sector, ''))) = 'GOBIERNO REGIONAL'
      AND UPPER(TRIM(COALESCE(departamento, ''))) = 'SAN MARTIN'
      AND UPPER(TRIM(COALESCE(red, ''))) IN ('EL DORADO', 'LAMAS', 'PICOTA', 'SAN MARTIN')
    ORDER BY nombre_establecimiento`);
  res.json(rows);
}));

/* Mapa por provincias ---------------------------------------------------------------------- */
function estrategiasPermitidas(usuario) {
  return usuario?.rol === ROLES.ADMIN ? null : (usuario?.estrategias || []).map((codigo) => String(codigo).toUpperCase());
}

app.get('/api/mapa/catalogos', asyncHandler(async (req, res) => {
  res.json(await catalogosMapa(estrategiasPermitidas(req.usuario)));
}));

app.get('/api/mapa/provincias', asyncHandler(async (req, res) => {
  const anio = num(req.query.anio);
  const estrategia = texto(req.query.estrategia, 60);
  const permitidas = estrategiasPermitidas(req.usuario);
  if (!anio) return res.status(400).json({ error: 'Debe indicar el año' });
  if (estrategia && !tieneEstrategia(req.usuario, estrategia)) return res.status(403).json({ error: 'No tiene acceso a esta estrategia' });
  const filtros = {
    anio, estrategia,
    idProducto: num(req.query.id_producto),
    idSubproducto: num(req.query.id_subproducto),
    provincia: texto(req.query.provincia, 120),
    red: texto(req.query.red, 120),
    microred: texto(req.query.microred, 120),
    idEstablecimiento: num(req.query.id_establecimiento)
  };
  const redKey = String(filtros.red || '').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('_', ' ').replaceAll('-', ' ').replace(/\s+/g, ' ').replace(/^RED(?: DE)?\s+/, '').replaceAll(' ', '_');
  const provinceMap = { PICOTA: 'PICOTA', LAMAS: 'LAMAS', SAN_MARTIN: 'SAN MARTIN', EL_DORADO: 'EL DORADO' };
  const provinciaRed = provinceMap[redKey] || null;
  if (provinciaRed) filtros.provincia = provinciaRed;
  const data = await resultadoPorProvincia(filtros, permitidas);
  res.json({ filtros: { anio, estrategia: estrategia || null, provincia: filtros.provincia || null, id_producto: filtros.idProducto,
    id_subproducto: filtros.idSubproducto, red: filtros.red, microred: filtros.microred,
    id_establecimiento: filtros.idEstablecimiento }, ...data });
}));

app.get('/api/mapa/detalle', asyncHandler(async (req, res) => {
  const anio = num(req.query.anio);
  const provincia = texto(req.query.provincia, 120);
  if (!anio) return res.status(400).json({ error: 'Debe indicar año' });
  if (provincia && !['PICOTA','LAMAS','SAN MARTIN','EL DORADO'].includes(provincia.toUpperCase())) return res.status(400).json({ error: 'Provincia fuera de las cuatro redes del mapa' });
  const permitidas = estrategiasPermitidas(req.usuario);
  const red = texto(req.query.red, 120);
  res.json(await detalleProvinciaMapa({ anio, provincia, red }, permitidas));
}));

/* Reporte nominal PostgreSQL -------------------------------------------------------------- */

app.get('/api/nominal/importaciones', asyncHandler(async (_req, res) => {
  res.json(await listarImportacionesHIS());
}));

app.post('/api/nominal/importaciones', soloAdmin, asyncHandler(async (req, res) => {
  const archivo = texto(req.body?.archivo, 260) || 'trama.csv';
  const contenido = String(req.body?.contenido || '');
  if (!contenido.trim()) return res.status(400).json({ error: 'Debe enviar el contenido del CSV' });
  const resultado = await importarTramaHIS({ archivo, contenido, anio: num(req.body?.anio), mes: num(req.body?.mes) });
  res.status(201).json({ ok: true, ...resultado });
}));

app.get('/api/nominal/indicadores', asyncHandler(async (_req, res) => {
  res.json(await listarIndicadoresNominales());
}));

app.get('/api/nominal/indicadores/analisis', asyncHandler(async (req, res) => {
  const anio = num(req.query.anio);
  if (!anio) return res.status(400).json({ error: 'Debe indicar el año' });
  res.json(await analizarIndicadoresNominales(anio));
}));

app.post('/api/nominal/indicadores/aplicar-analisis', soloAdmin, asyncHandler(async (req, res) => {
  const anio = num(req.body?.anio);
  if (!anio) return res.status(400).json({ error: 'Debe indicar el año' });
  res.json({ ok: true, ...(await aplicarAnalisisNominal(anio)) });
}));

app.put('/api/nominal/indicadores/:codigo', soloAdmin, asyncHandler(async (req, res) => {
  const codigo = texto(req.params.codigo, 30);
  if (!codigo) return res.status(400).json({ error: 'Código de indicador inválido' });
  const indicador = await actualizarIndicador(codigo, req.body || {});
  if (!indicador) return res.status(404).json({ error: 'Indicador no encontrado' });
  res.json(indicador);
}));

app.post('/api/nominal/generar', soloAdmin, asyncHandler(async (req, res) => {
  res.json({ ok: true, ...(await generarNominal({ anio: num(req.body?.anio), mes: num(req.body?.mes) })) });
}));

function csvCell(value) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

app.get('/api/nominal/reporte', asyncHandler(async (req, res) => {
  const formato = String(req.query.formato || '').toLowerCase();
  const paginaSolicitada = formato !== 'csv' && num(req.query.pagina) > 0;
  const pagina = paginaSolicitada ? num(req.query.pagina) : undefined;
  const limite = paginaSolicitada ? Math.min(200, Math.max(25, num(req.query.limite) || 100)) : undefined;
  const resultado = await resumenNominal({
    anio: num(req.query.anio),
    mes: num(req.query.mes),
    idEstablecimiento: num(req.query.id_establecimiento),
    red: texto(req.query.red, 80),
    microred: texto(req.query.microred, 100),
    dni: texto(req.query.dni, 30),
    codigoIndicador: texto(req.query.codigo_indicador, 40),
    pagina,
    limite
  });
  const rows = Array.isArray(resultado) ? resultado : resultado.rows;
  const indicators = await listarIndicadoresNominales();
  const grouped = new Map();
  for (const row of rows) {
    const key = [row.anio, row.mes, row.id_establecimiento, row.id_paciente].join('|');
    if (!grouped.has(key)) grouped.set(key, { ...row, indicadores_marcados: 0 });
    const item = grouped.get(key);
    item[row.indicador] = row.estado === 'CONFIRMADA' ? Number(row.valor) || 0 : null;
    if (row.estado === 'CONFIRMADA') item.indicadores_marcados += Number(row.valor) || 0;
  }
  const data = [...grouped.values()].map((item) => {
    const output = {
      DNI: item.numero_documento, Tipo_Doc: item.tipo_documento, Genero: item.genero,
      Edad: item.edad, Establecimiento: item.establecimiento, Anio: item.anio, Mes: item.mes,
      Indicadores_Marcados: item.indicadores_marcados
    };
    for (const indicator of indicators) output[indicator.codigo] = item[indicator.codigo] ?? null;
    return output;
  });
  if (formato === 'csv') {
    const columns = ['DNI', 'Tipo_Doc', 'Genero', 'Edad', 'Establecimiento', 'Anio', 'Mes', ...indicators.map((i) => i.codigo), 'Indicadores_Marcados'];
    const csv = [columns.join(';'), ...data.map((row) => columns.map((column) => csvCell(row[column])).join(';'))].join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="reporte_nominal_pp0018.csv"');
    return res.send(`\uFEFF${csv}`);
  }
  const total = Array.isArray(resultado) ? data.length : resultado.total;
  res.json({ indicadores: indicators, total, pagina: resultado.pagina || null, limite: resultado.limite || null, filas: data });
}));

/* Reporte nominal -------------------------------------------------------------------------- */

app.get('/api/nominal/actividades', asyncHandler(async (req, res) => {
  const estrategia = texto(req.query.estrategia, 60);
  const anio = num(req.query.anio);
  const filtros = {
    mes: num(req.query.mes) || null,
    red: texto(req.query.red, 80),
    microred: texto(req.query.microred, 100),
    idEstablecimiento: num(req.query.id_establecimiento) || null
  };

  if (!estrategia) return res.status(400).json({ error: 'Debe indicar la estrategia' });
  if (!anio) return res.status(400).json({ error: 'Debe indicar el año' });
  if (!tieneEstrategia(req.usuario, estrategia)) {
    return res.status(403).json({ error: 'No tiene acceso a esta estrategia' });
  }

  const data = await listarActividades(estrategia, anio, filtros);
  if (!data) return res.status(404).json({ error: 'Estrategia no encontrada' });
  res.json(data);
}));

app.get('/api/nominal/pacientes', asyncHandler(async (req, res) => {
  const idSubproducto = num(req.query.id_subproducto);
  const anio = num(req.query.anio);
  const mes = num(req.query.mes);
  const idEstablecimiento = num(req.query.id_establecimiento);
  const red = texto(req.query.red, 80);
  const microred = texto(req.query.microred, 100);
  const buscar = texto(req.query.buscar, 80);
  const page = Math.max(1, num(req.query.page) || 1);
  const pageSize = Math.min(200, Math.max(1, num(req.query.pageSize) || 50));

  if (!idSubproducto) return res.status(400).json({ error: 'Debe indicar la actividad' });
  if (!anio) return res.status(400).json({ error: 'Debe indicar el año' });

  const actividad = await obtenerActividad(idSubproducto);
  if (!actividad) return res.status(404).json({ error: 'Actividad no encontrada' });
  if (!tieneEstrategia(req.usuario, actividad.estrategia_codigo)) {
    return res.status(403).json({ error: 'No tiene acceso a esta estrategia' });
  }

  const data = await listarPacientes(actividad, {
    anio, mes, red, microred, idEstablecimiento, buscar, page, pageSize
  });
  res.json(data);
}));

/* Reglas ----------------------------------------------------------------------------------- */

app.get('/api/reglas', asyncHandler(async (req, res) => {
  const { estrategia, buscar } = req.query;
  const anio = num(req.query.anio);
  const mes = num(req.query.mes);
  const idEst = num(req.query.id_establecimiento);
  const soloActivas = String(req.query.activo || '') === '1';

  const where = [];
  const params = [];

  if (estrategia && estrategia !== 'Todas') {
    if (!tieneEstrategia(req.usuario, estrategia)) {
      return res.status(403).json({ error: 'No tiene acceso a esta estrategia' });
    }
    if (String(estrategia).toUpperCase() === 'NO_TRANSMISIBLE') {
      where.push('(v.estrategia_codigo IN (?, ?, ?) OR v.estrategia IN (?, ?, ?))');
      params.push('NO_TRANSMISIBLE', 'DIABETES', 'HIPERTENSION', 'Daños No Transmisibles', 'Diabetes', 'Hipertensión');
    } else {
      where.push('(v.estrategia_codigo = ? OR v.estrategia = ?)');
      params.push(String(estrategia).toUpperCase(), String(estrategia));
    }
  } else if (req.usuario.rol !== ROLES.ADMIN) {
    const permitidas = (req.usuario.estrategias || []).map((c) => String(c).toUpperCase());
    if (!permitidas.length) return res.json({ total: 0, reglas: [] });
    where.push(`v.estrategia_codigo IN (${permitidas.map(() => '?').join(',')})`);
    params.push(...permitidas);
  }
  if (buscar) {
    where.push('(v.subproducto LIKE ? OR v.regla_original LIKE ? OR v.codigos_inclusion LIKE ? OR v.proceso LIKE ?)');
    const like = `%${buscar}%`;
    params.push(like, like, like, like);
  }
  if (soloActivas) where.push('v.activo = 1');

  let valorSelect = '';
  let valorJoin = '';
  const valorParams = [];
  if (anio) {
    let filtro = 'vr.anio = ?';
    valorParams.push(anio);
    if (mes) { filtro += ' AND vr.mes = ?'; valorParams.push(mes); }
    if (idEst) { filtro += ' AND vr.id_establecimiento = ?'; valorParams.push(idEst); }
    valorSelect = ', ISNULL(val.valor, 0) AS valor';
    valorJoin = `LEFT JOIN (
        SELECT id_regla, SUM(valor) AS valor FROM dbo.SupervisionResultados vr
        WHERE ${filtro} GROUP BY id_regla
      ) val ON val.id_regla = v.id_regla`;
  }

  const sql = `
    SELECT v.*, s.id_producto, p.nombre AS producto${valorSelect}
    FROM dbo.vw_ReglasCompletas v
      LEFT JOIN dbo.Subproductos s ON s.id_subproducto = v.id_subproducto
      LEFT JOIN dbo.Productos p ON p.id_producto = s.id_producto
    ${valorJoin}
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY v.estrategia, v.subproducto, v.id_regla`;

  // El orden de los parametros sigue el orden textual del SQL: JOIN primero, WHERE despues.
  const rows = await query(sql, [...valorParams, ...params]);
  res.json({ total: rows.length, reglas: rows.map(mapReglaApi) });
}));

app.get('/api/reglas/:id', asyncHandler(async (req, res) => {
  const id = num(req.params.id);
  if (!id) return res.status(400).json({ error: 'Id invalido' });

  const rows = await query('SELECT * FROM dbo.vw_ReglasCompletas WHERE id_regla = ?', [id]);
  if (!rows.length) return res.status(404).json({ error: 'Regla no encontrada' });
  if (!tieneEstrategia(req.usuario, rows[0].estrategia_codigo)) {
    return res.status(403).json({ error: 'No tiene acceso a esta estrategia' });
  }

  const codigos = await query(
    `SELECT codigo, tipo_codigo, es_exclusion, es_requerido, grupo, valor_lab, tipo_dx
     FROM dbo.ReglaCodigos WHERE id_regla = ?
     ORDER BY es_exclusion, es_requerido, grupo, tipo_codigo, codigo`,
    [id]
  );
  res.json({ ...mapReglaApi(rows[0]), detalle_codigos: codigos });
}));

app.post('/api/reglas', soloAdmin, asyncHandler(async (req, res) => {
  const body = req.body || {};
  const estrategia = await resolverEstrategia(body.estrategia_codigo || body.estrategia);
  if (!estrategia) return res.status(400).json({ error: 'Estrategia no valida' });

  const subproducto = texto(body.subproducto, 500);
  if (!subproducto) return res.status(400).json({ error: 'El subproducto es obligatorio' });

  const n = normalizarRegla(body, estrategia.codigo);

  await execute('BEGIN TRANSACTION');
  try {
    const { idSubproducto, idUnidad } = await upsertSubproducto(
      estrategia.id_estrategia,
      subproducto,
      n.subproducto.codigo,
      n.subproducto.unidadCodigo
    );

    const rows = await query(
      `INSERT INTO dbo.Reglas (
          codigo_origen, id_subproducto, fuente, proceso, tipo_dx, valor_lab, lab_modo,
          lab_min, lab_max, lab_min_incl, lab_max_incl,
          edad_min_meses, edad_max_meses, condicion_sexo, solo_gestante, excluir_gestante,
          id_financiador, id_ups, pab_op, pab_femenino, pab_masculino,
          id_unidad, restriccion, nivel_restriccion, regla_original
       )
       OUTPUT INSERTED.id_regla
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        n.codigo_origen || body.codigo_origen || null,
        idSubproducto, n.fuente, n.proceso, n.tipo_dx, n.valor_lab, n.lab_modo,
        n.lab_min, n.lab_max, n.lab_min_incl, n.lab_max_incl,
        n.edad_min_meses, n.edad_max_meses, n.condicion_sexo, n.solo_gestante,
        n.excluir_gestante, n.id_financiador,
        n.id_ups, n.pab_op, n.pab_femenino, n.pab_masculino,
        idUnidad, n.restriccion, n.nivel_restriccion, n.regla_original
      ]
    );
    const idRegla = rows[0].id_regla;

    for (const inc of n.inclusiones) {
      await execute(
        'INSERT INTO dbo.ReglaCodigos (id_regla, codigo, tipo_codigo, es_exclusion) VALUES (?, ?, ?, 0)',
        [idRegla, inc.code, inc.tipo]
      );
    }
    for (const exc of n.exclusiones) {
      await execute(
        'INSERT INTO dbo.ReglaCodigos (id_regla, codigo, tipo_codigo, es_exclusion) VALUES (?, ?, ?, 1)',
        [idRegla, exc, 'CPT']
      );
    }
    for (const req of n.requeridos) {
      await execute(
        `INSERT INTO dbo.ReglaCodigos
           (id_regla, codigo, tipo_codigo, es_exclusion, es_requerido, grupo, valor_lab, tipo_dx)
         VALUES (?, ?, ?, 0, 1, ?, ?, ?)`,
        [idRegla, req.codigo, req.tipo, req.grupo, req.valor_lab, req.tipo_dx]
      );
    }

    await execute('COMMIT');
    res.status(201).json({ ok: true, id_regla: idRegla, recalcular: true });
  } catch (err) {
    try { await execute('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
}));

app.put('/api/reglas/:id', soloAdmin, asyncHandler(async (req, res) => {
  const id = num(req.params.id);
  if (!id) return res.status(400).json({ error: 'Id invalido' });

  const existente = await query('SELECT id_regla FROM dbo.Reglas WHERE id_regla = ?', [id]);
  if (!existente.length) return res.status(404).json({ error: 'Regla no encontrada' });

  const body = req.body || {};
  const estrategia = await resolverEstrategia(body.estrategia_codigo || body.estrategia);
  if (!estrategia) return res.status(400).json({ error: 'Estrategia no valida' });

  const subproducto = texto(body.subproducto, 500);
  if (!subproducto) return res.status(400).json({ error: 'El subproducto es obligatorio' });

  const n = normalizarRegla(body, estrategia.codigo);

  await execute('BEGIN TRANSACTION');
  try {
    const { idSubproducto, idUnidad } = await upsertSubproducto(
      estrategia.id_estrategia,
      subproducto,
      n.subproducto.codigo,
      n.subproducto.unidadCodigo
    );

    await execute(
      `UPDATE dbo.Reglas SET
          id_subproducto = ?, fuente = ?, proceso = ?, tipo_dx = ?, valor_lab = ?, lab_modo = ?,
          lab_min = ?, lab_max = ?, lab_min_incl = ?, lab_max_incl = ?,
          edad_min_meses = ?, edad_max_meses = ?, condicion_sexo = ?, solo_gestante = ?,
          excluir_gestante = ?, id_financiador = ?, id_ups = ?, pab_op = ?, pab_femenino = ?,
          pab_masculino = ?, id_unidad = ?, restriccion = ?, nivel_restriccion = ?,
          regla_original = ?, fecha_modificacion = SYSUTCDATETIME()
       WHERE id_regla = ?`,
      [
        idSubproducto, n.fuente, n.proceso, n.tipo_dx, n.valor_lab, n.lab_modo,
        n.lab_min, n.lab_max, n.lab_min_incl, n.lab_max_incl,
        n.edad_min_meses, n.edad_max_meses, n.condicion_sexo, n.solo_gestante,
        n.excluir_gestante, n.id_financiador, n.id_ups, n.pab_op, n.pab_femenino,
        n.pab_masculino, idUnidad, n.restriccion, n.nivel_restriccion, n.regla_original, id
      ]
    );

    await execute('DELETE FROM dbo.ReglaCodigos WHERE id_regla = ?', [id]);
    for (const inc of n.inclusiones) {
      await execute(
        'INSERT INTO dbo.ReglaCodigos (id_regla, codigo, tipo_codigo, es_exclusion) VALUES (?, ?, ?, 0)',
        [id, inc.code, inc.tipo]
      );
    }
    for (const exc of n.exclusiones) {
      await execute(
        'INSERT INTO dbo.ReglaCodigos (id_regla, codigo, tipo_codigo, es_exclusion) VALUES (?, ?, ?, 1)',
        [id, exc, 'CPT']
      );
    }
    for (const req of n.requeridos) {
      await execute(
        `INSERT INTO dbo.ReglaCodigos
           (id_regla, codigo, tipo_codigo, es_exclusion, es_requerido, grupo, valor_lab, tipo_dx)
         VALUES (?, ?, ?, 0, 1, ?, ?, ?)`,
        [id, req.codigo, req.tipo, req.grupo, req.valor_lab, req.tipo_dx]
      );
    }

    // Los resultados previos de esta regla quedan obsoletos.
    await execute('DELETE FROM dbo.SupervisionResultados WHERE id_regla = ?', [id]);

    await execute('COMMIT');
    res.json({ ok: true, id_regla: id, recalcular: true });
  } catch (err) {
    try { await execute('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
}));

app.delete('/api/reglas/:id', soloAdmin, asyncHandler(async (req, res) => {
  const id = num(req.params.id);
  if (!id) return res.status(400).json({ error: 'Id invalido' });
  const result = await execute('DELETE FROM dbo.Reglas WHERE id_regla = ?', [id]);
  // Limpia subproductos que quedaron sin reglas (los que crea el formulario).
  await execute(`
    DELETE FROM dbo.Subproductos
    WHERE NOT EXISTS (SELECT 1 FROM dbo.Reglas r WHERE r.id_subproducto = dbo.Subproductos.id_subproducto)`);
  res.json({ ok: true, id_regla: id, affected: result?.rowCount ?? null });
}));

/* Importación masiva ---------------------------------------------------------------------- */

app.post('/api/importar', soloAdmin, asyncHandler(async (req, res) => {
  const lista = req.body?.reglas;
  if (!Array.isArray(lista) || lista.length === 0) {
    return res.status(400).json({ error: 'Debe enviar un arreglo "reglas" con al menos una regla' });
  }
  const stats = await importarReglas(lista, { reemplazar: true });
  res.json({ ok: true, ...stats, recalcular: true });
}));

/* Resumen / dashboard ---------------------------------------------------------------------- */

app.get('/api/resumen', soloAdmin, asyncHandler(async (req, res) => {
  const anio = num(req.query.anio);
  const mes = num(req.query.mes);
  const idEst = num(req.query.id_establecimiento);
  const red = String(req.query.red || '').trim();
  const microred = String(req.query.microred || '').trim();
  const estrategia = req.query.estrategia;
  const usarEstrategia = estrategia && estrategia !== 'Todas';

  const filtros = [];
  const params = [];
  if (anio) { filtros.push('r.anio = ?'); params.push(anio); }
  if (mes) { filtros.push('r.mes = ?'); params.push(mes); }
  if (idEst) { filtros.push('r.id_establecimiento = ?'); params.push(idEst); }
  if (red) {
    filtros.push(`EXISTS (SELECT 1 FROM dbo.establecimientos e WHERE e.id_establecimiento = r.id_establecimiento AND LOWER(COALESCE(e.red, '')) = LOWER(?))`);
    params.push(red);
  }
  if (microred) {
    filtros.push(`EXISTS (SELECT 1 FROM dbo.establecimientos e WHERE e.id_establecimiento = r.id_establecimiento AND LOWER(COALESCE(e.microred, '')) = LOWER(?))`);
    params.push(microred);
  }
  const whereRes = filtros.length ? `WHERE ${filtros.join(' AND ')}` : '';

  const whereEst = usarEstrategia ? 'AND (v.estrategia_codigo = ? OR v.estrategia = ?)' : '';
  const paramsEst = usarEstrategia ? [String(estrategia).toUpperCase(), String(estrategia)] : [];

  const [kpis] = await query(`
    WITH agg AS (
      SELECT r.id_regla, SUM(r.valor) AS total
      FROM dbo.SupervisionResultados r
      ${whereRes}
      GROUP BY r.id_regla
    )
    SELECT
      COUNT(*) AS reglas_con_datos,
      ISNULL(SUM(CASE WHEN v.tipo_agregacion = 'SUM_LAB' THEN 0 ELSE a.total END), 0) AS total_registros,
      ISNULL(SUM(CASE WHEN v.tipo_agregacion = 'SUM_LAB' THEN a.total ELSE 0 END), 0) AS total_piezas
    FROM agg a
      JOIN dbo.vw_ReglasCompletas v ON v.id_regla = a.id_regla
    WHERE 1 = 1 ${whereEst}`,
    [...params, ...paramsEst]);

  const [reglas] = await query(`
    SELECT COUNT(*) AS reglas_totales
    FROM dbo.vw_ReglasCompletas v
    WHERE v.activo = 1 ${whereEst}`,
    [...paramsEst]);

  const porMes = await query(`
    SELECT r.mes,
           ISNULL(SUM(CASE WHEN v.tipo_agregacion = 'SUM_LAB' THEN 0 ELSE r.valor END), 0) AS total,
           COUNT(DISTINCT r.id_regla) AS reglas
    FROM dbo.SupervisionResultados r
      JOIN dbo.vw_ReglasCompletas v ON v.id_regla = r.id_regla
    ${whereRes} ${whereEst}
    GROUP BY r.mes ORDER BY r.mes`,
    [...params, ...paramsEst]);

  const porEstrategia = await query(`
    SELECT v.estrategia_codigo, v.estrategia,
           ISNULL(SUM(CASE WHEN v.tipo_agregacion = 'SUM_LAB' THEN 0 ELSE r.valor END), 0) AS total,
           COUNT(DISTINCT r.id_regla) AS reglas
    FROM dbo.SupervisionResultados r
      JOIN dbo.vw_ReglasCompletas v ON v.id_regla = r.id_regla
    ${whereRes} ${whereEst}
    GROUP BY v.estrategia_codigo, v.estrategia
    ORDER BY total DESC`,
    [...params, ...paramsEst]);

  const topSubproductos = await query(`
    SELECT v.estrategia, v.subproducto, v.unidad_medida, v.tipo_agregacion,
           SUM(r.valor) AS total
    FROM dbo.SupervisionResultados r
      JOIN dbo.vw_ReglasCompletas v ON v.id_regla = r.id_regla
    ${whereRes} ${whereEst}
    GROUP BY v.estrategia, v.subproducto, v.unidad_medida, v.tipo_agregacion
    ORDER BY total DESC
    LIMIT 15`,
    [...params, ...paramsEst]);

  const porEstablecimiento = await query(`
    SELECT r.id_establecimiento,
           ISNULL(e.Nombre_Establecimiento, CONCAT('EESS ', r.id_establecimiento)) AS establecimiento,
           ISNULL(SUM(CASE WHEN v.tipo_agregacion = 'SUM_LAB' THEN 0 ELSE r.valor END), 0) AS total
    FROM dbo.SupervisionResultados r
      JOIN dbo.vw_ReglasCompletas v ON v.id_regla = r.id_regla
      LEFT JOIN [${CATALOG_DB}].[dbo].[Establecimientos] e ON e.Id_Establecimiento = r.id_establecimiento
    ${whereRes} ${whereEst}
    GROUP BY r.id_establecimiento, e.Nombre_Establecimiento
    ORDER BY total DESC`,
    [...params, ...paramsEst]);

  res.json({
    filtros: { anio, mes, estrategia: usarEstrategia ? estrategia : null, red: red || null, microred: microred || null, id_establecimiento: idEst },
    kpis: {
      reglas_totales: reglas?.reglas_totales || 0,
      reglas_con_datos: kpis?.reglas_con_datos || 0,
      total_registros: kpis?.total_registros || 0,
      total_piezas: kpis?.total_piezas || 0
    },
    porMes,
    porEstrategia,
    topSubproductos,
    porEstablecimiento
  });
}));

/* Sincronizacion --------------------------------------------------------------------------- */

let sincronizando = false;
let progresoSync = null;

app.get('/api/sync/estado', asyncHandler(async (req, res) => {
  const anio = num(req.query.anio) || new Date().getFullYear();
  if (sincronizando && progresoSync) {
    return res.json({ anio, en_proceso: true, estado: null, progreso: progresoSync });
  }
  const estado = await ultimoSync(anio);
  const progreso = progresoSync?.anio === anio ? progresoSync : null;
  res.json({ anio, en_proceso: false, estado, progreso });
}));

app.post('/api/sync', soloAdmin, asyncHandler(async (req, res) => {
  if (sincronizando) {
    return res.status(409).json({ error: 'Ya hay una sincronizacion en curso' });
  }
  let anio = num(req.body?.anio);
  if (!anio) {
    const rows = await query(`
      SELECT MAX(anio) AS anio FROM (
        SELECT CAST(ANIO AS INT) AS anio FROM [${process.env.DB_SOURCE_DATABASE || 'DataHIS'}].[dbo].[HIS_Nominal]
      ) t`);
    anio = rows[0]?.anio || new Date().getFullYear();
  }

  sincronizando = true;
  progresoSync = {
    anio, porcentaje: 1, etapa: 'his', mensaje: 'Iniciando sincronización',
    detalle: 'Preparando el procesamiento del año seleccionado.',
    filas_procesadas: 0, reglas_completadas: 0, reglas_totales: 0,
    en_proceso: true, actualizado: new Date().toISOString()
  };
  res.status(202).json({ ok: true, anio, estado: 'EN_PROCESO' });

  // Se difiere para que la respuesta 202 salga antes de que el motor acapare el event loop.
  setImmediate(() => {
    sincronizar(anio, {
      onProgress: (avance) => {
        progresoSync = { ...progresoSync, ...avance, anio, en_proceso: true, actualizado: new Date().toISOString() };
      }
    })
      .then((resultado) => {
        console.log('Sincronizacion OK:', JSON.stringify(resultado));
        progresoSync = {
          ...progresoSync, porcentaje: 99, etapa: 'resumen', mensaje: 'Sincronización finalizada',
          detalle: 'Datos calculados; el reporte está actualizando sus resultados.',
          filas_procesadas: resultado.filas_staging,
          reglas_completadas: resultado.reglas_ejecutadas, reglas_totales: resultado.reglas_totales,
          en_proceso: false, actualizado: new Date().toISOString()
        };
      })
      .catch((error) => {
        console.error('Sincronizacion ERROR:', error.message);
        progresoSync = {
          ...progresoSync, etapa: 'error', mensaje: 'La sincronización no se pudo completar',
          detalle: String(error.message || error), error: true, en_proceso: false,
          actualizado: new Date().toISOString()
        };
      })
      .finally(() => {
        sincronizando = false;
        if (progresoSync) progresoSync.en_proceso = false;
      });
  });
}));

/* Frontend compilado (produccion) ---------------------------------------------------------- */

const distPath = path.resolve(__dirname, '..', 'client', 'dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
}

/* Manejo de errores ------------------------------------------------------------------------ */

app.use((err, _req, res, _next) => {
  console.error('API ERROR:', err);
  const status = err.status || 500;
  res.status(status).json({ error: err.message || 'Error interno del servidor' });
});

/* Arranque --------------------------------------------------------------------------------- */

const server = app.listen(PORT, async () => {
  console.log(`API PP0018 escuchando en http://localhost:${PORT}`);
  try {
    await query(`INSERT INTO dbo.estrategias (codigo, nombre, orden, activo)
      VALUES ('METALES_PESADOS', 'Metales Pesados', 4, TRUE), ('PROMSA', 'PROMSA', 5, TRUE)
      ON CONFLICT (codigo) DO UPDATE SET nombre = EXCLUDED.nombre, orden = EXCLUDED.orden, activo = TRUE`);
    await query("UPDATE dbo.estrategias SET nombre = 'Daños No Transmisibles', orden = 3, activo = TRUE WHERE codigo = 'NO_TRANSMISIBLE'");
    await query("UPDATE dbo.estrategias SET activo = FALSE WHERE codigo IN ('DIABETES', 'HIPERTENSION', 'OTRAS')");
    const info = await ping();
    console.log(`PostgreSQL OK -> ${info.server_name || 'localhost'} / ${info.database_name}`);
  } catch (err) {
    console.error('No se pudo conectar a PostgreSQL:', err.message);
  }
});

async function shutdown(signal) {
  console.log(`\n${signal} recibido, cerrando...`);
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

export { app };
