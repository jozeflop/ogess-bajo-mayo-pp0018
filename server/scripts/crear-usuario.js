/**
 * Crea o actualiza un usuario que ingresará con un código enviado a su correo.
 * Uso:
 *   node scripts/crear-usuario.js --usuario admin --nombre "Administrador" --correo admin@ejemplo.com --rol ADMIN
 *   node scripts/crear-usuario.js --usuario ocular --nombre "Coordinador Salud Ocular" --correo ocular@ejemplo.com --rol COORDINADOR --estrategias SALUD_OCULAR
 */
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { query, execute, closePool } from '../db.js';
import { ROLES, hashPassword } from '../services/auth.js';

dotenv.config();

function args() {
  const out = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith('--')) continue;
    const name = key.slice(2);
    const value = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : '1';
    out[name] = value;
  }
  return out;
}

async function main() {
  const a = args();
  const usuario = String(a.usuario || '').trim();
  const nombre = String(a.nombre || '').trim();
  const correo = String(a.correo || '').trim().toLowerCase();
  const rol = String(a.rol || ROLES.COORDINADOR).toUpperCase();
  const activo = String(a.activo ?? '1') !== '0';
  const estrategias = String(a.estrategias || '').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);

  if (!usuario || !/^[A-Za-z0-9._-]{3,60}$/.test(usuario)) throw new Error('Indique --usuario válido (3-60 caracteres)');
  if (!nombre) throw new Error('Indique --nombre');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) throw new Error('Indique --correo válido');
  if (![ROLES.ADMIN, ROLES.COORDINADOR].includes(rol)) throw new Error('--rol debe ser ADMIN o COORDINADOR');
  if (rol === ROLES.COORDINADOR && !estrategias.length) throw new Error('Un COORDINADOR requiere --estrategias');

  if (estrategias.length) {
    const validas = await query(`SELECT codigo FROM dbo.Estrategias WHERE codigo IN (${estrategias.map(() => '?').join(',')})`, estrategias);
    const set = new Set(validas.map((r) => r.codigo));
    const invalidas = estrategias.filter((e) => !set.has(e));
    if (invalidas.length) throw new Error(`Estrategias inválidas: ${invalidas.join(', ')}`);
  }

  const existe = await query('SELECT id_usuario, correo FROM dbo.Usuarios WHERE usuario = ?', [usuario]);
  const duplicadoCorreo = existe.length
    ? await query('SELECT 1 AS x FROM dbo.Usuarios WHERE lower(correo) = ? AND id_usuario <> ?', [correo, existe[0].id_usuario])
    : await query('SELECT 1 AS x FROM dbo.Usuarios WHERE lower(correo) = ?', [correo]);
  if (duplicadoCorreo.length) throw new Error('Ese correo ya está asociado a otra cuenta.');

  let idUsuario;
  if (existe.length) {
    idUsuario = existe[0].id_usuario;
    await execute(
      "UPDATE dbo.Usuarios SET nombre = ?, correo = ?, correo_verificado_en = CASE WHEN lower(COALESCE(correo, '')) <> lower(?) THEN NULL ELSE correo_verificado_en END, rol = ?, activo = ?, fecha_modificacion = CURRENT_TIMESTAMP WHERE id_usuario = ?",
      [nombre, correo, correo, rol, activo, idUsuario]
    );
    await execute('DELETE FROM dbo.UsuarioEstrategias WHERE id_usuario = ?', [idUsuario]);
  } else {
    const { hash, salt } = hashPassword(crypto.randomBytes(32).toString('hex'));
    const rows = await query(
      `INSERT INTO dbo.Usuarios (usuario, nombre, correo, password_hash, password_salt, rol, activo)
       OUTPUT INSERTED.id_usuario
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [usuario, nombre, correo, hash, salt, rol, activo ? 1 : 0]
    );
    idUsuario = rows[0].id_usuario;
  }

  if (rol !== ROLES.ADMIN) {
    for (const codigo of estrategias) await execute('INSERT INTO dbo.UsuarioEstrategias (id_usuario, codigo_estrategia) VALUES (?, ?)', [idUsuario, codigo]);
  }
  console.log(`Usuario ${existe.length ? 'actualizado' : 'creado'}: ${usuario} (${rol}) id=${idUsuario}`);
  console.log(`  Correo de acceso: ${correo}`);
  console.log(rol === ROLES.ADMIN ? '  Estrategias: TODAS' : `  Estrategias: ${estrategias.join(', ')}`);
}

main()
  .then(async () => { await closePool(); process.exit(0); })
  .catch(async (err) => {
    console.error('ERROR:', err.message);
    try { await closePool(); } catch { /* ignore */ }
    process.exit(1);
  });
