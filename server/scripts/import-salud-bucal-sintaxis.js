/**
 * Importa las reglas PP0018 de Salud Bucal desde la matriz normalizada del ingeniero.
 * Solo reemplaza las reglas generadas previamente por las cargas de Salud Bucal.
 *
 * Uso: node scripts/import-salud-bucal-sintaxis.js [ruta-al-xlsx]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import XLSX from 'xlsx';
import { query, execute, closePool } from '../db.js';
import { clasificarCodigo } from '../services/normalizer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SOURCE_DEFAULT = path.resolve(__dirname, '../../../../Sintaxis_Salud_Bucal_2025_Normalizado.xlsx');
const SOURCE_PATH = process.argv[2] || SOURCE_DEFAULT;
const BLOCK = 'PP 0018 - Salud Bucal (Metas Físicas)';
const EXPECTED_RULES = 208;
const EXPECTED_SUBPRODUCTS = 19;
const PREFIX_OLD = 'salud_bucal_sintaxis_2026_';
const PREFIX_NEW = 'salud_bucal_sintaxis_2025_';

function text(value) {
  return String(value ?? '').trim();
}

function titleCase(value) {
  return text(value).toLocaleLowerCase('es-PE').replace(/(^|\s)[\p{L}]/gu, (letter) => letter.toLocaleUpperCase('es-PE'));
}

function ageRange(label) {
  const value = text(label).toLocaleLowerCase('es-PE').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
  if (/^0 a 28 dias$/.test(value)) return { min: 0, max: 0 };
  if (/^29 dias a 5 meses/.test(value)) return { min: 1, max: 5 };
  if (/^6 meses a 11 meses/.test(value)) return { min: 6, max: 11 };
  if (/^1\s*ano a 1\s*ano/.test(value)) return { min: 12, max: 23 };
  if (/^2\s*anos a 2\s*anos/.test(value)) return { min: 24, max: 35 };
  if (/^3\s*anos a 5\s*anos/.test(value)) return { min: 36, max: 71 };
  if (/^6\s*anos a 11\s*anos/.test(value)) return { min: 72, max: 143 };
  if (/^12\s*anos a 17\s*anos/.test(value)) return { min: 144, max: 215 };
  if (/^18\s*anos a 29\s*anos/.test(value)) return { min: 216, max: 359 };
  if (/^30 anos a 59 anos/.test(value)) return { min: 360, max: 719 };
  if (/^60 anos a mas$/.test(value)) return { min: 720, max: null };
  throw new Error(`Grupo de edad sin equivalencia: ${label}`);
}

function parseCodes(value) {
  return [...new Set(text(value).split(/[,;|]/).map((code) => code.trim()).filter(Boolean))];
}

function parseExclusions(value) {
  const raw = text(value);
  if (!raw) return [];
  const expanded = raw.replace(/(\d{5})\.(\d{2})\s+al\s+(\d{5})\.(\d{2})/gi, (_m, prefixA, from, prefixB, to) => {
    if (prefixA !== prefixB) throw new Error(`Rango de exclusión inválido: ${_m}`);
    const codes = [];
    for (let current = Number(from); current <= Number(to); current++) {
      codes.push(`${prefixA}.${String(current).padStart(2, '0')}`);
    }
    return codes.join(',');
  });
  return [...new Set(expanded.split(/[,;|]/).map((code) => code.trim()).filter(Boolean))];
}

function parseLab(value) {
  const condition = text(value);
  const match = condition.match(/(?:^|\|)\s*Lab\s*=\s*([^|]+)/i);
  if (!match) return { values: null, mode: null };
  const values = match[1].trim().split(',').map((lab) => lab.trim()).filter(Boolean);
  if (!values.length) return { values: null, mode: null };
  return { values, mode: values.length > 1 ? 'EN' : 'IGUAL' };
}

function unsupportedLabReason(value) {
  const condition = text(value);
  if (/valor_1[°º]?lab\s*\+\s*2[°º]?lab/i.test(condition)) {
    return 'Pendiente: la sintaxis combina el primer y segundo laboratorio; el HIS disponible solo conserva un valor LAB por fila.';
  }
  if (/Cualquier_Lab\s*=\s*FIN/i.test(condition)) {
    return 'Pendiente: requiere verificar Lab=FIN en otra fila de la misma atención.';
  }
  return null;
}

function serviceConditions(value) {
  return [...new Set(text(value).split(',').map((item) => item.trim().toUpperCase()).filter(Boolean))].join(',') || null;
}

function sourceRules(sourcePath) {
  if (!fs.existsSync(sourcePath)) throw new Error(`No se encuentra el archivo de sintaxis: ${sourcePath}`);
  const workbook = XLSX.readFile(sourcePath, { cellDates: false });
  const sheet = workbook.Sheets.Base_Normalizada;
  if (!sheet) throw new Error('El archivo no contiene la hoja Base_Normalizada.');
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' })
    .filter((row) => text(row.bloque_reporte) === BLOCK)
    .sort((a, b) => Number(a.id_regla) - Number(b.id_regla));

  if (rows.length !== EXPECTED_RULES) {
    throw new Error(`Se esperaban ${EXPECTED_RULES} reglas PP0018 y se encontraron ${rows.length}; no se importó nada.`);
  }
  const subproducts = new Map();
  const ids = new Set();
  for (const row of rows) {
    if (ids.has(String(row.id_regla))) throw new Error(`id_regla duplicado en la fuente: ${row.id_regla}`);
    ids.add(String(row.id_regla));
    const code = text(row.codigo_subproducto);
    const productCode = text(row.codigo_producto);
    if (!code || !productCode || !text(row.subproducto) || !text(row.producto)) {
      throw new Error(`Falta producto o subproducto en la regla ${row.id_regla}.`);
    }
    if (!subproducts.has(code)) subproducts.set(code, { code, productCode, name: titleCase(row.subproducto), unit: text(row.unidad_medida) });
    const range = ageRange(row.grupo_edad);
    const codes = parseCodes(row.codigos_cie_cpms);
    if (!codes.length) throw new Error(`La regla ${row.id_regla} no tiene códigos de inclusión.`);
    if (!range || !row.sintaxis_regla_completa) throw new Error(`La regla ${row.id_regla} está incompleta.`);
  }
  if (subproducts.size !== EXPECTED_SUBPRODUCTS) {
    throw new Error(`Se esperaban ${EXPECTED_SUBPRODUCTS} subproductos PP0018 y se encontraron ${subproducts.size}; no se importó nada.`);
  }
  return { rows, subproducts: [...subproducts.values()] };
}

async function eraseRulesByOrigin(prefix) {
  const pattern = `${prefix.replace(/[!%_]/g, (character) => `!${character}`)}%`;
  const old = await query("SELECT id_regla FROM dbo.Reglas WHERE codigo_origen LIKE ? ESCAPE '!'", [pattern]);
  const ids = old.map((row) => Number(row.id_regla));
  if (!ids.length) return 0;
  const marks = ids.map(() => '?').join(',');
  await execute(`DELETE FROM dbo.SupervisionResultados WHERE id_regla IN (${marks})`, ids);
  await execute(`DELETE FROM dbo.ReglaCodigos WHERE id_regla IN (${marks})`, ids);
  await execute(`DELETE FROM dbo.Reglas WHERE id_regla IN (${marks})`, ids);
  return ids.length;
}

async function main() {
  const { rows, subproducts } = sourceRules(SOURCE_PATH);
  const productNames = new Map();
  for (const row of rows) {
    const code = text(row.codigo_producto);
    if (!productNames.has(code)) productNames.set(code, titleCase(row.producto));
  }
  const unsupported = rows.filter((row) => unsupportedLabReason(row.condicion_lab));
  if (unsupported.length !== 16) {
    throw new Error(`La fuente cambió: se esperaban 16 condiciones LAB que requieren revisión y se encontraron ${unsupported.length}.`);
  }

  await execute('BEGIN');
  try {
    const strategy = (await query("SELECT id_estrategia FROM dbo.Estrategias WHERE codigo = 'SALUD_BUCAL' LIMIT 1"))[0];
    if (!strategy) throw new Error('No existe la estrategia SALUD_BUCAL.');
    const units = new Map((await query('SELECT id_unidad, codigo FROM dbo.UnidadesMedida')).map((row) => [row.codigo, row.id_unidad]));
    const products = new Map();

    for (const [code, name] of productNames) {
      let found = (await query('SELECT id_producto FROM dbo.Productos WHERE id_estrategia = ? AND codigo = ? LIMIT 1', [strategy.id_estrategia, code]))[0];
      if (!found && code === '5006276') {
        const legacy = (await query('SELECT id_producto FROM dbo.Productos WHERE id_estrategia = ? AND codigo = ?', [strategy.id_estrategia, '3000681']))[0];
        if (legacy) {
          await execute('UPDATE dbo.Productos SET codigo = ?, nombre = ?, tipo_atencion = ? WHERE id_producto = ?', [code, name, 'CASO_TRATADO', legacy.id_producto]);
          found = legacy;
        }
      }
      const tipo = code === '3000680' ? 'PERSONA' : 'CASO_TRATADO';
      if (found) {
        await execute('UPDATE dbo.Productos SET nombre = ?, tipo_atencion = ? WHERE id_producto = ?', [name, tipo, found.id_producto]);
        products.set(code, found.id_producto);
      } else {
        const created = (await query('INSERT INTO dbo.Productos (id_estrategia, codigo, nombre, tipo_atencion) VALUES (?, ?, ?, ?) RETURNING id_producto', [strategy.id_estrategia, code, name, tipo]))[0];
        products.set(code, created.id_producto);
      }
    }

    const subproductIds = new Map();
    for (const item of subproducts) {
      const unitCode = /PERSONA/i.test(item.unit) ? 'PERSONA' : 'CASO_TRATADO';
      const unitId = units.get(unitCode);
      if (!unitId) throw new Error(`Falta la unidad de medida ${unitCode}.`);
      let found = (await query('SELECT id_subproducto FROM dbo.Subproductos WHERE id_estrategia = ? AND codigo = ? LIMIT 1', [strategy.id_estrategia, item.code]))[0];
      if (found) {
        await execute('UPDATE dbo.Subproductos SET id_producto = ?, nombre = ?, id_unidad = ? WHERE id_subproducto = ?', [products.get(item.productCode), item.name, unitId, found.id_subproducto]);
        subproductIds.set(item.code, found.id_subproducto);
      } else {
        found = (await query('INSERT INTO dbo.Subproductos (id_producto, id_estrategia, codigo, nombre, id_unidad) VALUES (?, ?, ?, ?, ?) RETURNING id_subproducto', [products.get(item.productCode), strategy.id_estrategia, item.code, item.name, unitId]))[0];
        subproductIds.set(item.code, found.id_subproducto);
      }
    }

    const removedPrevious = await eraseRulesByOrigin(PREFIX_NEW);
    const removedLegacy = await eraseRulesByOrigin(PREFIX_OLD);
    let inserted = 0;
    let active = 0;
    let needsReview = 0;
    for (const row of rows) {
      const idSubproducto = subproductIds.get(text(row.codigo_subproducto));
      const unitCode = /PERSONA/i.test(text(row.unidad_medida)) ? 'PERSONA' : 'CASO_TRATADO';
      const lab = parseLab(row.condicion_lab);
      const reviewReason = unsupportedLabReason(row.condicion_lab);
      const age = ageRange(row.grupo_edad);
      const noGestante = /NO\s+GESTANTE/i.test(text(row.condicion_gestante)) || /Cualquier_Lab\s*<>\s*G/i.test(text(row.condicion_lab));
      const gestante = /^GESTANTE$/i.test(text(row.condicion_gestante)) || /Cualquier_Lab\s*=\s*G/i.test(text(row.condicion_lab));
      const original = `${text(row.sintaxis_regla_completa)} | Curso de vida: ${text(row.curso_vida)} | Grupo de edad: ${text(row.grupo_edad)}`;
      const rule = (await query(
        `INSERT INTO dbo.Reglas (
           codigo_origen, id_subproducto, fuente, proceso, tipo_dx, valor_lab, lab_modo,
           edad_min_meses, edad_max_meses, condicion_sexo, solo_gestante, excluir_gestante,
           id_financiador, id_condicion_servicio, requiere_dni, id_unidad, restriccion, regla_original, activo
         ) VALUES (?, ?, 'Sintaxis PPR', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING id_regla`,
        [
          `${PREFIX_NEW}${row.id_regla}`,
          idSubproducto,
          text(row.codigo_producto) === '3000680' ? 'Preventiva' : (text(row.codigo_producto) === '5006276' ? 'Recuperativa' : 'Especializada'),
          text(row.tipo_diagnostico_td) || null,
          lab.values ? lab.values.join(',') : null,
          lab.mode,
          age.min,
          age.max,
          gestante ? 'Femenino' : 'Ambos',
          gestante,
          noGestante,
          text(row.id_financiador) || null,
          serviceConditions(row.condicion_establec_servicio),
          /\bDNI\b/i.test(text(row.sintaxis_regla_completa)),
          units.get(unitCode),
          reviewReason,
          original,
          !reviewReason
        ]
      ))[0];

      for (const code of parseCodes(row.codigos_cie_cpms)) {
        await execute('INSERT INTO dbo.ReglaCodigos (id_regla, codigo, tipo_codigo, es_exclusion) VALUES (?, ?, ?, FALSE)', [rule.id_regla, code, clasificarCodigo(code)]);
      }
      for (const code of parseExclusions(row.exclusiones_cpms_lab)) {
        await execute('INSERT INTO dbo.ReglaCodigos (id_regla, codigo, tipo_codigo, es_exclusion) VALUES (?, ?, ?, TRUE)', [rule.id_regla, code, clasificarCodigo(code)]);
      }
      inserted++;
      if (reviewReason) needsReview++;
      else active++;
    }

    await execute('COMMIT');
    console.log(JSON.stringify({ fuente: path.basename(SOURCE_PATH), bloque: BLOCK, reglas_importadas: inserted, reglas_activas: active, pendientes_revision_laboratorio: needsReview, subproductos: subproducts.length, productos: productNames.size, reglas_anteriores_reemplazadas: removedPrevious + removedLegacy }, null, 2));
  } catch (error) {
    try { await execute('ROLLBACK'); } catch { /* ignore */ }
    throw error;
  }
}

main()
  .catch((error) => { console.error('ERROR:', error.message); process.exitCode = 1; })
  .finally(async () => { await closePool(); });
