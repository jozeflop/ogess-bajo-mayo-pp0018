import fs from 'node:fs';
import { closePool, execute } from '../db.js';

function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let quoted = false;
  const input = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i += 1) {
    const c = input[i], next = input[i + 1];
    if (c === '"' && quoted && next === '"') { cell += '"'; i += 1; }
    else if (c === '"') quoted = !quoted;
    else if (!quoted && c === ',') { row.push(cell.trim()); cell = ''; }
    else if (!quoted && (c === '\n' || c === '\r')) { if (c === '\r' && next === '\n') i += 1; row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell.length || row.length) { row.push(cell.trim()); rows.push(row); }
  if (!rows.length) return [];
  const headers = rows.shift().map((h) => h.trim().toLowerCase());
  return rows.map((values) => Object.fromEntries(headers.map((h, i) => [h, values[i] || ''])));
}

const file = process.argv[2];
if (!file) throw new Error('Uso: node scripts/import-coordenadas-eess.js <coordenadas.csv>');
const rows = parseCsv(fs.readFileSync(file, 'utf8'));
const ids = new Set();
let updated = 0, missing = 0;
try {
  await execute('BEGIN');
  for (const row of rows) {
    const id = Number(row.id_establecimiento), lat = Number(row.latitud), lon = Number(row.longitud);
    if (!Number.isInteger(id) || !Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180)
      throw new Error('CSV inválido: use id_establecimiento, latitud y longitud dentro de rango.');
    if (ids.has(id)) throw new Error(`CSV inválido: ID duplicado ${id}`);
    ids.add(id);
    const result = await execute('UPDATE dbo.establecimientos SET latitud = ?, longitud = ? WHERE id_establecimiento = ?', [lat, lon, id]);
    if (result.rowCount) updated += 1; else missing += 1;
  }
  await execute('COMMIT');
  console.log(JSON.stringify({ leidos: rows.length, actualizados: updated, ids_no_encontrados: missing }));
} catch (error) {
  try { await execute('ROLLBACK'); } catch {}
  throw error;
} finally { await closePool(); }
