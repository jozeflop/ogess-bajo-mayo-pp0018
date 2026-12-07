/** Consultas del mapa provincial con la métrica oficial del sistema. */
import { query } from '../db.js';

const DEPARTAMENTO = 'SAN MARTIN';
const SECTOR = 'GOBIERNO REGIONAL';
const vacio = () => ({ estrategias: [], productos: [], subproductos: [], redes: [], microredes: [], establecimientos: [], pacientesDisponibles: false });

export async function catalogosMapa(permitidas) {
  if (permitidas !== null && !permitidas.length) return vacio();
  const estrategiaFilter = permitidas === null ? '' : ` AND e.codigo IN (${permitidas.map(() => '?').join(',')})`;
  const estrategiaParams = permitidas === null ? [] : permitidas;
  const estWhere = `UPPER(TRIM(COALESCE(departamento, ''))) = ? AND UPPER(TRIM(COALESCE(descripcion_sector, ''))) = ?`;
  const estParams = [DEPARTAMENTO, SECTOR];
  const [estrategias, productos, subproductos, redes, microredes, establecimientos] = await Promise.all([
    query(`SELECT e.codigo, e.nombre FROM dbo.estrategias e WHERE e.activo = TRUE${estrategiaFilter} ORDER BY e.orden`, estrategiaParams),
    query(`SELECT DISTINCT e.codigo AS estrategia_codigo, s.id_producto AS id,
                  COALESCE(p.nombre, 'Sin producto asignado') AS nombre
           FROM dbo.subproductos s JOIN dbo.estrategias e ON e.id_estrategia=s.id_estrategia
           LEFT JOIN dbo.productos p ON p.id_producto=s.id_producto
           WHERE TRUE${estrategiaFilter} ORDER BY nombre`, estrategiaParams),
    query(`SELECT DISTINCT e.codigo AS estrategia_codigo, s.id_producto, s.id_subproducto AS id, s.codigo, s.nombre
           FROM dbo.subproductos s JOIN dbo.estrategias e ON e.id_estrategia=s.id_estrategia
           WHERE TRUE${estrategiaFilter} ORDER BY s.codigo, s.nombre`, estrategiaParams),
    query(`SELECT DISTINCT red AS nombre FROM dbo.establecimientos WHERE ${estWhere} AND NULLIF(TRIM(red), '') IS NOT NULL ORDER BY red`, estParams),
    query(`SELECT DISTINCT microred AS nombre, red FROM dbo.establecimientos WHERE ${estWhere} AND NULLIF(TRIM(microred), '') IS NOT NULL ORDER BY microred`, estParams),
    query(`SELECT id_establecimiento AS id, nombre_establecimiento AS nombre, red, microred, provincia
           FROM dbo.establecimientos WHERE ${estWhere} ORDER BY nombre_establecimiento`, estParams)
  ]);
  return { estrategias, productos, subproductos, redes, microredes, establecimientos, pacientesDisponibles: permitidas === null };
}

export async function resultadoPorProvincia(f, permitidas) {
  if (permitidas !== null && !permitidas.length) return { provincias: [], total: 0, establecimientos: 0, reglas: 0, pacientes: null, pacientesDisponibles: false };
  const where = [
    'r.anio = ?',
    `UPPER(TRIM(COALESCE(e.departamento, ''))) = ?`,
    `UPPER(TRIM(COALESCE(e.descripcion_sector, ''))) = ?`
  ];
  const params = [f.anio, DEPARTAMENTO, SECTOR];
  if (f.idEstablecimiento) { where.push('r.id_establecimiento = ?'); params.push(f.idEstablecimiento); }
  if (f.provincia) { where.push('UPPER(TRIM(e.provincia)) = ?'); params.push(String(f.provincia).toUpperCase()); }
  if (f.estrategia) { where.push('UPPER(v.estrategia_codigo) = ?'); params.push(String(f.estrategia).toUpperCase()); }
  else if (permitidas !== null) { where.push(`UPPER(v.estrategia_codigo) IN (${permitidas.map(() => '?').join(',')})`); params.push(...permitidas); }
  if (f.idProducto) { where.push('s.id_producto = ?'); params.push(f.idProducto); }
  if (f.idSubproducto) { where.push('s.id_subproducto = ?'); params.push(f.idSubproducto); }
  if (f.red) { where.push('e.red = ?'); params.push(f.red); }
  if (f.microred) { where.push('e.microred = ?'); params.push(f.microred); }
  const rows = await query(`
    SELECT UPPER(COALESCE(NULLIF(TRIM(e.provincia), ''), 'SIN PROVINCIA')) AS provincia,
           SUM(r.valor) AS total,
           COUNT(DISTINCT r.id_establecimiento) AS establecimientos,
           COUNT(DISTINCT r.id_regla) AS reglas
    FROM dbo.supervisionresultados r
      JOIN dbo.vw_reglascompletas v ON v.id_regla=r.id_regla
      JOIN dbo.reglas regla ON regla.id_regla=r.id_regla
      JOIN dbo.subproductos s ON s.id_subproducto=regla.id_subproducto
      JOIN dbo.establecimientos e ON e.id_establecimiento=r.id_establecimiento
    WHERE ${where.join('\n      AND ')}
    GROUP BY UPPER(COALESCE(NULLIF(TRIM(e.provincia), ''), 'SIN PROVINCIA'))
    ORDER BY total DESC`, params);
  const patientWhere = ['st.anio = ?', "UPPER(TRIM(COALESCE(e.departamento, ''))) = ?", "UPPER(TRIM(COALESCE(e.descripcion_sector, ''))) = ?"];
  const patientParams = [f.anio, DEPARTAMENTO, SECTOR];
  if (f.provincia) { patientWhere.push('UPPER(TRIM(e.provincia)) = ?'); patientParams.push(String(f.provincia).toUpperCase()); }
  if (f.idEstablecimiento) { patientWhere.push('st.id_establecimiento = ?'); patientParams.push(f.idEstablecimiento); }
  if (f.red) { patientWhere.push('e.red = ?'); patientParams.push(f.red); }
  if (f.microred) { patientWhere.push('e.microred = ?'); patientParams.push(f.microred); }
  const patients = permitidas === null ? await query(`SELECT UPPER(TRIM(e.provincia)) AS provincia, COUNT(DISTINCT st.id_paciente) AS pacientes FROM dbo.stgatenciones st JOIN dbo.establecimientos e ON e.id_establecimiento=st.id_establecimiento WHERE ${patientWhere.join(' AND ')} AND NULLIF(TRIM(COALESCE(st.id_paciente, '')), '') IS NOT NULL GROUP BY UPPER(TRIM(e.provincia))`, patientParams) : [];
  const patientsByProvince = new Map(patients.map((r) => [r.provincia, Number(r.pacientes) || 0]));
  const provincias = rows.map((r) => ({
    provincia: r.provincia,
    total: Number(r.total) || 0,
    establecimientos: Number(r.establecimientos) || 0,
    reglas: Number(r.reglas) || 0,
    pacientes: permitidas === null ? (patientsByProvince.get(r.provincia) || 0) : null
  }));
  return {
    provincias,
    total: provincias.reduce((sum, row) => sum + row.total, 0),
    establecimientos: provincias.reduce((sum, row) => sum + row.establecimientos, 0),
    reglas: provincias.reduce((sum, row) => sum + row.reglas, 0),
    pacientes: permitidas === null ? provincias.reduce((sum, row) => sum + row.pacientes, 0) : null,
    pacientesDisponibles: permitidas === null
  };
}

export async function detalleProvinciaMapa({ anio, provincia, red }, permitidas) {
  if (permitidas !== null && !permitidas.length) return { establecimientos: [] };
  const geoWhere = [
    "UPPER(TRIM(COALESCE(departamento, ''))) = ?",
    "UPPER(TRIM(COALESCE(descripcion_sector, ''))) = ?",
    "UPPER(TRIM(COALESCE(provincia, ''))) IN ('PICOTA','LAMAS','SAN MARTIN','EL DORADO')"
  ];
  const geoParams = [DEPARTAMENTO, SECTOR];
  if (provincia) { geoWhere.push("UPPER(TRIM(provincia)) = ?"); geoParams.push(String(provincia).toUpperCase()); }
  if (red) { geoWhere.push("UPPER(TRIM(COALESCE(red, ''))) = ?"); geoParams.push(String(red).toUpperCase()); }
  const eess = await query(`SELECT id_establecimiento AS id, nombre_establecimiento AS nombre, red, microred, provincia, distrito, latitud, longitud
    FROM dbo.establecimientos WHERE ${geoWhere.join(' AND ')} ORDER BY nombre_establecimiento`, geoParams);
  if (!eess.length) return { establecimientos: [], pacientesDisponibles: permitidas === null };
  const ids = eess.map((row) => row.id);
  const marks = ids.map(() => '?').join(',');
  const resultWhere = ['r.anio = ?', `r.id_establecimiento IN (${marks})`];
  const resultParams = [anio, ...ids];
  if (permitidas !== null) { resultWhere.push(`UPPER(v.estrategia_codigo) IN (${permitidas.map(() => '?').join(',')})`); resultParams.push(...permitidas); }
  const [official, patientRows] = await Promise.all([
    query(`SELECT r.id_establecimiento AS id, SUM(r.valor) AS resultado_oficial
      FROM dbo.supervisionresultados r JOIN dbo.vw_reglascompletas v ON v.id_regla=r.id_regla
      WHERE ${resultWhere.join(' AND ')} GROUP BY r.id_establecimiento`, resultParams),
    permitidas === null ? query(`SELECT id_establecimiento AS id, COUNT(DISTINCT id_paciente) AS pacientes
      FROM dbo.stgatenciones WHERE anio = ? AND id_establecimiento IN (${marks})
        AND NULLIF(TRIM(COALESCE(id_paciente, '')), '') IS NOT NULL GROUP BY id_establecimiento`, [anio, ...ids]) : Promise.resolve([])
  ]);
  const officialById = new Map(official.map((row) => [String(row.id), Number(row.resultado_oficial) || 0]));
  const patientsById = new Map(patientRows.map((row) => [String(row.id), Number(row.pacientes) || 0]));
  return { pacientesDisponibles: permitidas === null, establecimientos: eess.map((row) => ({ ...row, resultado_oficial: officialById.get(String(row.id)) || 0, pacientes: permitidas === null ? (patientsById.get(String(row.id)) || 0) : null })) };
}
