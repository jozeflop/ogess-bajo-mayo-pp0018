/**
 * auth.js - Autenticacion y autorizacion por roles.
 * ------------------------------------------------------------------------------------------
 * - Password: scrypt con sal aleatoria (sin dependencias externas).
 * - Sesion: token firmado con HMAC-SHA256 (Bearer token).
 * - Roles: ADMIN (todo) | COORDINADOR (solo estrategias asignadas, sin reporte).
 *
 * Variables de entorno:
 *   AUTH_SECRET        secreto para firmar tokens (obligatorio en produccion)
 *   AUTH_EXPIRA_HORAS  duracion del token, por defecto 12 horas
 */
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';

import { query } from '../db.js';

dotenv.config();

const SECRET = String(process.env.AUTH_SECRET || '');
const EXPIRA_HORAS = Number(process.env.AUTH_EXPIRA_HORAS || 12);
if (Buffer.byteLength(SECRET, 'utf8') < 32) {
  throw new Error('AUTH_SECRET debe tener al menos 32 bytes aleatorios y ser persistente.');
}
if (!Number.isFinite(EXPIRA_HORAS) || EXPIRA_HORAS < 1 || EXPIRA_HORAS > 168) {
  throw new Error('AUTH_EXPIRA_HORAS debe estar entre 1 y 168.');
}
export const ROLES = {
  ADMIN: 'ADMIN',
  COORDINADOR: 'COORDINADOR'
};

/* Password -------------------------------------------------------------------------------- */

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password, hash, salt) {
  try {
    const esperado = Buffer.from(String(hash), 'hex');
    const calculado = crypto.scryptSync(String(password), String(salt), 64);
    return esperado.length === calculado.length && crypto.timingSafeEqual(esperado, calculado);
  } catch {
    return false;
  }
}

/* Token ----------------------------------------------------------------------------------- */

export function firmarToken(idUsuario, sessionId) {
  return jwt.sign({ sid: String(sessionId) }, SECRET, {
    algorithm: 'HS256',
    subject: String(Number(idUsuario)),
    expiresIn: '5m',
    issuer: 'pp0018-api',
    audience: 'pp0018-app'
  });
}

export function verificarToken(token) {
  try {
    const data = jwt.verify(String(token || ''), SECRET, {
      algorithms: ['HS256'], issuer: 'pp0018-api', audience: 'pp0018-app'
    });
    const sub = Number(data?.sub);
    const sid = String(data?.sid || '');
    return Number.isInteger(sub) && sub > 0 && /^[0-9a-f-]{36}$/i.test(sid) ? { ...data, sub, sid } : null;
  } catch { return null; }
}

/* Usuario --------------------------------------------------------------------------------- */

export async function cargarUsuario(idUsuario) {
  const rows = await query(
    `SELECT id_usuario, usuario, nombre, profesion, correo, rol, activo, foto_perfil
     FROM dbo.Usuarios WHERE id_usuario = ?`,
    [Number(idUsuario)]
  );
  if (!rows.length || !rows[0].activo) return null;

  const user = rows[0];
  const asignadas = user.rol === ROLES.ADMIN
    ? await query('SELECT codigo FROM dbo.Estrategias WHERE activo = 1 ORDER BY orden')
    : await query(
        `SELECT e.codigo
         FROM dbo.UsuarioEstrategias ue
           INNER JOIN dbo.Estrategias e ON e.codigo = ue.codigo_estrategia
         WHERE ue.id_usuario = ? AND e.activo = 1
         ORDER BY e.orden`,
        [user.id_usuario]
      );

  return {
    id_usuario: user.id_usuario,
    usuario: user.usuario,
    nombre: user.nombre,
    profesion: user.profesion || '',
    correo: user.correo || null,
    foto_perfil: user.foto_perfil || null,
    rol: user.rol,
    estrategias: asignadas.map((r) => r.codigo)
  };
}

export function codigosPermitidos(usuario) {
  return (usuario?.estrategias || []).map((c) => String(c).toUpperCase());
}

export function tieneEstrategia(usuario, codigo) {
  if (!usuario) return false;
  if (usuario.rol === ROLES.ADMIN) return true;
  const buscado = String(codigo || '').toUpperCase();
  const permitidos = codigosPermitidos(usuario);
  if (buscado === 'NO_TRANSMISIBLE') {
    return ['NO_TRANSMISIBLE', 'DIABETES', 'HIPERTENSION'].some((codigoLegacy) => permitidos.includes(codigoLegacy));
  }
  return permitidos.includes(buscado);
}

/* Middleware ------------------------------------------------------------------------------ */

export async function autenticar(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) return res.status(401).json({ error: 'Sesion requerida' });

    const data = verificarToken(token);
    if (!data) return res.status(401).json({ error: 'Sesion invalida o expirada' });

    const sesion = await query(
      "UPDATE dbo.auth_sessions SET last_activity = CURRENT_TIMESTAMP WHERE id = ? AND id_usuario = ? AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP AND last_activity > CURRENT_TIMESTAMP - INTERVAL '15 minutes' RETURNING id",
      [data.sid, data.sub]
    );
    if (!sesion.length) return res.status(401).json({ error: 'Sesion vencida o cerrada' });

    const usuario = await cargarUsuario(data.sub);
    if (!usuario) return res.status(401).json({ error: 'Usuario inactivo o inexistente' });

    req.usuario = usuario;
    req.sessionId = data.sid;
    next();
  } catch (err) {
    next(err);
  }
}

export function soloAdmin(req, res, next) {
  if (req.usuario?.rol !== ROLES.ADMIN) {
    return res.status(403).json({ error: 'Se requiere rol ADMIN' });
  }
  next();
}
