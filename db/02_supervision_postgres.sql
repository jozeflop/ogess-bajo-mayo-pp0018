-- Esquema de supervisión PP0018 dentro de la misma base PostgreSQL datahis.
CREATE SCHEMA IF NOT EXISTS dbo;
SET search_path TO dbo, public;

CREATE TABLE IF NOT EXISTS dbo.estrategias (
  id_estrategia integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo varchar(40) NOT NULL UNIQUE,
  nombre varchar(150) NOT NULL,
  orden integer NOT NULL DEFAULT 0,
  activo boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS dbo.unidadesmedida (
  id_unidad integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo varchar(40) NOT NULL UNIQUE,
  nombre varchar(120) NOT NULL,
  tipo_agregacion varchar(30) NOT NULL DEFAULT 'COUNT_ROWS'
);
CREATE TABLE IF NOT EXISTS dbo.productos (
  id_producto integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_estrategia integer NOT NULL REFERENCES dbo.estrategias(id_estrategia),
  codigo varchar(40), nombre varchar(250) NOT NULL, tipo_atencion varchar(100)
);
CREATE TABLE IF NOT EXISTS dbo.subproductos (
  id_subproducto integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_producto integer REFERENCES dbo.productos(id_producto),
  id_estrategia integer NOT NULL REFERENCES dbo.estrategias(id_estrategia),
  codigo varchar(40), nombre varchar(500) NOT NULL,
  id_unidad integer NOT NULL REFERENCES dbo.unidadesmedida(id_unidad),
  activo boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS dbo.reglas (
  id_regla integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo_origen varchar(60), id_subproducto integer NOT NULL REFERENCES dbo.subproductos(id_subproducto),
  fuente varchar(80), proceso varchar(150), tipo_dx varchar(10), valor_lab varchar(150), lab_modo varchar(20),
  lab_min numeric(12,2), lab_max numeric(12,2), lab_min_incl boolean, lab_max_incl boolean,
  edad_min_meses integer, edad_max_meses integer, condicion_sexo varchar(20),
  solo_gestante boolean NOT NULL DEFAULT false, excluir_gestante boolean NOT NULL DEFAULT false,
  id_financiador varchar(2), id_ups varchar(200), id_condicion_servicio varchar(10), requiere_dni boolean NOT NULL DEFAULT false,
  pab_op varchar(2), pab_femenino numeric(6,2), pab_masculino numeric(6,2),
  id_unidad integer REFERENCES dbo.unidadesmedida(id_unidad), restriccion varchar(500), nivel_restriccion varchar(120),
  regla_original text, activo boolean NOT NULL DEFAULT true,
  fecha_creacion timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fecha_modificacion timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS dbo.reglacodigos (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_regla integer NOT NULL REFERENCES dbo.reglas(id_regla) ON DELETE CASCADE,
  codigo varchar(30) NOT NULL, tipo_codigo varchar(10) NOT NULL DEFAULT 'CPMS',
  es_exclusion boolean NOT NULL DEFAULT false, es_requerido boolean NOT NULL DEFAULT false,
  grupo integer NOT NULL DEFAULT 1, valor_lab varchar(50), tipo_dx varchar(10)
);
ALTER TABLE dbo.reglacodigos ADD COLUMN IF NOT EXISTS codigo_norm varchar(30)
  GENERATED ALWAYS AS (upper(regexp_replace(btrim(codigo), '[-.\\s/''"]', '', 'g'))) STORED;
ALTER TABLE dbo.reglacodigos ADD COLUMN IF NOT EXISTS es_categoria boolean
  GENERATED ALWAYS AS (tipo_codigo = 'CIE10' AND length(regexp_replace(btrim(codigo), '[-.\\s/''"]', '', 'g')) <= 3) STORED;
CREATE TABLE IF NOT EXISTS dbo.stgatenciones (
  id_stg bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  anio integer NOT NULL, mes integer NOT NULL, id_cita varchar(50) NOT NULL,
  fecha_atencion date, id_establecimiento integer, id_paciente varchar(50), numero_documento varchar(15),
  paciente_nombre varchar(160), id_financiador varchar(2), id_ups integer, edad_meses integer, genero varchar(1),
  id_condicion_servicio varchar(1), codigo_item varchar(15) NOT NULL, tipo_diagnostico varchar(10), valor_lab varchar(50),
  perimetro_abdominal numeric(6,2), condicion_gestante varchar(50)
);
ALTER TABLE dbo.stgatenciones ADD COLUMN IF NOT EXISTS id_condicion_servicio varchar(1);
ALTER TABLE dbo.reglas ADD COLUMN IF NOT EXISTS id_condicion_servicio varchar(10);
ALTER TABLE dbo.reglas ADD COLUMN IF NOT EXISTS requiere_dni boolean NOT NULL DEFAULT false;
ALTER TABLE dbo.stgatenciones ADD COLUMN IF NOT EXISTS codigo_norm varchar(30)
  GENERATED ALWAYS AS (upper(regexp_replace(btrim(codigo_item), '[-.\\s/''"]', '', 'g'))) STORED;
CREATE TABLE IF NOT EXISTS dbo.supervisionresultados (
  id_resultado bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_regla integer NOT NULL REFERENCES dbo.reglas(id_regla) ON DELETE CASCADE,
  id_establecimiento integer, anio integer NOT NULL, mes integer,
  valor integer NOT NULL DEFAULT 0, fecha_calculo timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS dbo.syncestado (
  id_sync integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  anio integer NOT NULL, filas_staging integer NOT NULL DEFAULT 0, reglas_calculadas integer NOT NULL DEFAULT 0,
  duracion_ms integer NOT NULL DEFAULT 0, iniciado timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finalizado timestamptz, estado varchar(20) NOT NULL DEFAULT 'EN_PROCESO', mensaje text
);
CREATE TABLE IF NOT EXISTS dbo.aniosfuente (
  anio integer PRIMARY KEY, actualizado timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS dbo.usuarios (
  id_usuario integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario varchar(60) NOT NULL UNIQUE, nombre varchar(150) NOT NULL,
  password_hash varchar(128) NOT NULL, password_salt varchar(64) NOT NULL,
  rol varchar(20) NOT NULL DEFAULT 'COORDINADOR' CHECK (rol IN ('ADMIN','COORDINADOR')),
  activo boolean NOT NULL DEFAULT true, fecha_creacion timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fecha_modificacion timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP, ultimo_acceso timestamptz
);
ALTER TABLE dbo.usuarios ADD COLUMN IF NOT EXISTS profesion varchar(120);
CREATE SCHEMA IF NOT EXISTS dbo;
ALTER TABLE dbo.usuarios ADD COLUMN IF NOT EXISTS correo varchar(254);
ALTER TABLE dbo.usuarios ADD COLUMN IF NOT EXISTS correo_verificado_en timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS ux_usuarios_correo_lower ON dbo.usuarios (lower(correo))
  WHERE correo IS NOT NULL AND correo <> '';
CREATE TABLE IF NOT EXISTS dbo.auth_email_challenges (
  id uuid PRIMARY KEY,
  id_usuario integer NOT NULL REFERENCES dbo.usuarios(id_usuario) ON DELETE CASCADE,
  correo_destino varchar(254) NOT NULL,
  codigo_hash char(64) NOT NULL,
  expira_en timestamptz NOT NULL,
  intentos smallint NOT NULL DEFAULT 0 CHECK (intentos BETWEEN 0 AND 5),
  reenvios smallint NOT NULL DEFAULT 0 CHECK (reenvios BETWEEN 0 AND 3),
  creado_en timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ultimo_envio timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  consumido_en timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_auth_email_challenges_pending_user ON dbo.auth_email_challenges (id_usuario)
  WHERE consumido_en IS NULL;
CREATE INDEX IF NOT EXISTS ix_auth_email_challenges_user_created ON dbo.auth_email_challenges (id_usuario, creado_en DESC);
CREATE TABLE IF NOT EXISTS dbo.usuarioestrategias (
  id_usuario integer NOT NULL REFERENCES dbo.usuarios(id_usuario) ON DELETE CASCADE,
  codigo_estrategia varchar(40) NOT NULL REFERENCES dbo.estrategias(codigo),
  PRIMARY KEY (id_usuario, codigo_estrategia)
);

CREATE INDEX IF NOT EXISTS ix_reglacodigos_id_regla ON dbo.reglacodigos(id_regla);
CREATE INDEX IF NOT EXISTS ix_reglacodigos_codigo ON dbo.reglacodigos(codigo);
CREATE INDEX IF NOT EXISTS ix_reglacodigos_norm ON dbo.reglacodigos(tipo_codigo, codigo_norm);
CREATE INDEX IF NOT EXISTS ix_stgatenciones_anio ON dbo.stgatenciones(anio);
CREATE INDEX IF NOT EXISTS ix_stgatenciones_anio_norm ON dbo.stgatenciones(anio, codigo_norm);
CREATE INDEX IF NOT EXISTS ix_supervisionresultados_anio ON dbo.supervisionresultados(anio);

CREATE TABLE IF NOT EXISTS dbo.matriz_importaciones (
  id_importacion integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  archivo varchar(260) NOT NULL,
  anio integer NOT NULL,
  hoja varchar(120) NOT NULL,
  iniciada timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finalizada timestamptz,
  filas_leidas integer NOT NULL DEFAULT 0,
  filas_catalogo integer NOT NULL DEFAULT 0,
  filas_reglas integer NOT NULL DEFAULT 0,
  filas_pendientes integer NOT NULL DEFAULT 0,
  estado varchar(20) NOT NULL DEFAULT 'EN_PROCESO',
  mensaje text
);

CREATE TABLE IF NOT EXISTS dbo.matriz_pendientes (
  id_pendiente bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_importacion integer NOT NULL REFERENCES dbo.matriz_importaciones(id_importacion) ON DELETE CASCADE,
  fila_excel integer NOT NULL,
  codigo_producto varchar(60),
  codigo_subproducto varchar(60),
  nombre_subproducto varchar(500),
  motivo varchar(200) NOT NULL,
  detalle text,
  datos_originales jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_matriz_pendientes_importacion ON dbo.matriz_pendientes(id_importacion);

-- Importaciones HIS y reporte nominal compatible con el CSV de seguimiento.
CREATE TABLE IF NOT EXISTS dbo.his_importaciones (
  id_importacion bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  archivo varchar(260) NOT NULL,
  anio integer NOT NULL,
  mes integer,
  iniciada timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finalizada timestamptz,
  filas_leidas integer NOT NULL DEFAULT 0,
  filas_insertadas integer NOT NULL DEFAULT 0,
  filas_rechazadas integer NOT NULL DEFAULT 0,
  estado varchar(20) NOT NULL DEFAULT 'EN_PROCESO',
  mensaje text
);

CREATE TABLE IF NOT EXISTS dbo.his_rechazos (
  id_rechazo bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_importacion bigint NOT NULL REFERENCES dbo.his_importaciones(id_importacion) ON DELETE CASCADE,
  fila integer NOT NULL,
  motivo varchar(250) NOT NULL,
  datos_originales jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS dbo.establecimientos (
  id_establecimiento integer PRIMARY KEY,
  nombre varchar(250) NOT NULL,
  red varchar(120),
  microred varchar(120),
  categoria varchar(80),
  codigo_unico varchar(30),
  descripcion_sector varchar(120),
  activo boolean NOT NULL DEFAULT true,
  nombre_establecimiento varchar(250),
  ubigueo_establecimiento varchar(20),
  codigo_disa integer,
  disa varchar(120),
  codigo_red varchar(20),
  codigo_microred varchar(20),
  codigo_sector integer,
  departamento varchar(120),
  provincia varchar(120),
  latitud numeric(10,7),
  longitud numeric(10,7),
  distrito varchar(120),
  categoria_establecimiento varchar(80)
);

-- Mantiene compatibles catálogos ya creados y permite usar la provincia del maestro HIS.
ALTER TABLE dbo.establecimientos ADD COLUMN IF NOT EXISTS nombre_establecimiento varchar(250);
ALTER TABLE dbo.establecimientos ALTER COLUMN nombre DROP NOT NULL;
ALTER TABLE dbo.establecimientos ADD COLUMN IF NOT EXISTS ubigueo_establecimiento varchar(20);
ALTER TABLE dbo.establecimientos ADD COLUMN IF NOT EXISTS codigo_disa integer;
ALTER TABLE dbo.establecimientos ADD COLUMN IF NOT EXISTS disa varchar(120);
ALTER TABLE dbo.establecimientos ADD COLUMN IF NOT EXISTS codigo_red varchar(20);
ALTER TABLE dbo.establecimientos ADD COLUMN IF NOT EXISTS codigo_microred varchar(20);
ALTER TABLE dbo.establecimientos ADD COLUMN IF NOT EXISTS codigo_sector integer;
ALTER TABLE dbo.establecimientos ADD COLUMN IF NOT EXISTS departamento varchar(120);
ALTER TABLE dbo.establecimientos ADD COLUMN IF NOT EXISTS provincia varchar(120);
ALTER TABLE dbo.establecimientos ADD COLUMN IF NOT EXISTS latitud numeric(10,7);
ALTER TABLE dbo.establecimientos ADD COLUMN IF NOT EXISTS longitud numeric(10,7);
ALTER TABLE dbo.establecimientos ADD COLUMN IF NOT EXISTS distrito varchar(120);
ALTER TABLE dbo.establecimientos ADD COLUMN IF NOT EXISTS categoria_establecimiento varchar(80);
UPDATE dbo.establecimientos SET
  nombre_establecimiento = COALESCE(NULLIF(TRIM(nombre_establecimiento), ''), nombre),
  categoria_establecimiento = COALESCE(NULLIF(TRIM(categoria_establecimiento), ''), categoria);

CREATE TABLE IF NOT EXISTS dbo.indicadores_nominales (
  id_indicador integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo varchar(30) NOT NULL UNIQUE,
  nombre varchar(500),
  anio integer NOT NULL,
  subproducto_codigo varchar(60),
  codigo_principal varchar(30),
  tipo_diagnostico varchar(20),
  valor_lab varchar(80),
  granularidad varchar(20) NOT NULL DEFAULT 'CITA',
  estado varchar(30) NOT NULL DEFAULT 'PENDIENTE_REVISION',
  definicion text,
  expresion_origen text,
  observaciones text,
  activo boolean NOT NULL DEFAULT true,
  fecha_modificacion timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS dbo.nominal_resultados (
  id_resultado bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_indicador integer NOT NULL REFERENCES dbo.indicadores_nominales(id_indicador) ON DELETE CASCADE,
  anio integer NOT NULL,
  mes integer NOT NULL,
  id_establecimiento integer,
  id_paciente varchar(50) NOT NULL,
  numero_documento varchar(20),
  tipo_documento varchar(20),
  genero varchar(10),
  edad integer,
  edad_meses numeric(8,2),
  valor integer NOT NULL DEFAULT 0,
  lote_generado timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (id_indicador, anio, mes, id_establecimiento, id_paciente)
);

CREATE INDEX IF NOT EXISTS ix_his_importaciones_periodo ON dbo.his_importaciones(anio, mes);
CREATE INDEX IF NOT EXISTS ix_his_rechazos_importacion ON dbo.his_rechazos(id_importacion);
CREATE INDEX IF NOT EXISTS ix_stgatenciones_periodo_paciente ON dbo.stgatenciones(anio, mes, id_paciente);
CREATE INDEX IF NOT EXISTS ix_nominal_resultados_periodo ON dbo.nominal_resultados(anio, mes, id_establecimiento);

CREATE OR REPLACE VIEW dbo.vw_reglascompletas AS
SELECT r.id_regla, r.id_subproducto, r.codigo_origen, e.codigo AS estrategia_codigo, e.nombre AS estrategia,
       s.codigo AS subproducto_codigo, s.nombre AS subproducto, u.codigo AS unidad_codigo,
       u.nombre AS unidad_medida, u.tipo_agregacion, r.fuente, r.proceso, r.tipo_dx, r.valor_lab, r.lab_modo,
       r.lab_min, r.lab_max, r.lab_min_incl, r.lab_max_incl, r.edad_min_meses, r.edad_max_meses,
       r.condicion_sexo, r.solo_gestante, r.excluir_gestante, r.id_financiador, r.id_ups, r.pab_op,
       r.pab_femenino, r.pab_masculino, r.restriccion, r.nivel_restriccion, r.regla_original, r.activo,
       (SELECT string_agg(rc.codigo, ',' ORDER BY rc.tipo_codigo, rc.codigo)
          FROM dbo.reglacodigos rc WHERE rc.id_regla=r.id_regla AND NOT rc.es_exclusion AND NOT rc.es_requerido) AS codigos_inclusion,
       (SELECT string_agg(rc.codigo, ',' ORDER BY rc.codigo)
          FROM dbo.reglacodigos rc WHERE rc.id_regla=r.id_regla AND rc.es_exclusion) AS codigos_exclusion,
       (SELECT string_agg(g.grupo_texto, '|' ORDER BY g.grupo)
          FROM (SELECT rc.grupo, string_agg(rc.codigo ||
                 CASE WHEN coalesce(rc.valor_lab,'') <> '' OR coalesce(rc.tipo_dx,'') <> '' THEN ':' || coalesce(rc.valor_lab,'') ELSE '' END ||
                 CASE WHEN coalesce(rc.tipo_dx,'') <> '' THEN ':' || rc.tipo_dx ELSE '' END, ',' ORDER BY rc.codigo) AS grupo_texto
                  FROM dbo.reglacodigos rc WHERE rc.id_regla=r.id_regla AND rc.es_requerido GROUP BY rc.grupo) g) AS codigos_requeridos
  FROM dbo.reglas r
  JOIN dbo.subproductos s ON s.id_subproducto=r.id_subproducto
  JOIN dbo.estrategias e ON e.id_estrategia=s.id_estrategia
  JOIN dbo.unidadesmedida u ON u.id_unidad=coalesce(r.id_unidad,s.id_unidad);

INSERT INTO dbo.estrategias (codigo,nombre,orden) VALUES
 ('SALUD_BUCAL','Salud Bucal',1), ('SALUD_OCULAR','Salud Ocular',2),
 ('NO_TRANSMISIBLE','Daños No Transmisibles',3), ('METALES_PESADOS','Metales Pesados',4), ('PROMSA','PROMSA',5),
 ('DIABETES','Diabetes',90), ('HIPERTENSION','Hipertensión',91), ('OTRAS','Otras/Comunes',92)
ON CONFLICT (codigo) DO UPDATE SET nombre=EXCLUDED.nombre, orden=EXCLUDED.orden,
 activo=CASE WHEN EXCLUDED.codigo IN ('DIABETES','HIPERTENSION','OTRAS') THEN FALSE ELSE TRUE END;
INSERT INTO dbo.unidadesmedida (codigo,nombre,tipo_agregacion) VALUES
 ('ATENCION','Atención','COUNT_ROWS'), ('PERSONA','Persona','COUNT_PACIENTES'),
 ('CASO','Caso','COUNT_CITAS'), ('CASO_TRATADO','Caso Tratado','COUNT_CITAS'), ('SUMA_LAB','Sumar Lab (Piezas)','SUM_LAB'),
 ('PROCEDIMIENTO','Procedimiento','COUNT_ROWS'), ('NUMERO','Número','COUNT_ROWS'),
 ('NORMAL_ALT','Normal/Alt','COUNT_CITAS'), ('SIN_UNIDAD','-','COUNT_ROWS')
ON CONFLICT (codigo) DO NOTHING;
