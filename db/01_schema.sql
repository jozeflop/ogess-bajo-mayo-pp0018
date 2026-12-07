/* ============================================================================================
   BD_SUPERVISION_PP0018 - Esquema normalizado
   Modulos: Salud Bucal | Salud Ocular | Enfermedades No Transmisibles
   --------------------------------------------------------------------------------------------
   Fuente transaccional : DataHIS.dbo.HIS_Nominal   (ANIO, MES, CODIGO_ITEM, TIPO_DIAGNOSTICO,
                                                     VALOR_LAB, ID_FINANCIADOR, EDAD_REG,
                                                     TIPO_EDAD, CONDICION_GESTANTE)
   Catalogo pacientes   : DataHIS.dbo.PACIENTE      (GENERO)
   Catalogo establec.   : OGESSBM.dbo.Establecimientos
   ============================================================================================ */

IF DB_ID('BD_SUPERVISION_PP0018') IS NULL
    CREATE DATABASE BD_SUPERVISION_PP0018;
GO

USE BD_SUPERVISION_PP0018;
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

/* -------------------------------------------------------------------------------------------
   1. Catalogos maestros
   ------------------------------------------------------------------------------------------- */

IF OBJECT_ID('dbo.Estrategias','U') IS NULL
CREATE TABLE dbo.Estrategias (
    id_estrategia     INT IDENTITY(1,1) PRIMARY KEY,
    codigo            VARCHAR(40)  NOT NULL,
    nombre            NVARCHAR(150) NOT NULL,
    orden             INT          NOT NULL DEFAULT 0,
    activo            BIT          NOT NULL DEFAULT 1,
    CONSTRAINT UQ_Estrategias_codigo UNIQUE (codigo)
);
GO

IF OBJECT_ID('dbo.UnidadesMedida','U') IS NULL
CREATE TABLE dbo.UnidadesMedida (
    id_unidad         INT IDENTITY(1,1) PRIMARY KEY,
    codigo            VARCHAR(40)  NOT NULL,
    nombre            NVARCHAR(120) NOT NULL,
    tipo_agregacion   VARCHAR(30)  NOT NULL DEFAULT 'COUNT_ROWS',
    -- COUNT_ROWS | COUNT_CITAS | SUM_LAB
    CONSTRAINT UQ_UnidadesMedida_codigo UNIQUE (codigo)
);
GO

IF OBJECT_ID('dbo.Productos','U') IS NULL
CREATE TABLE dbo.Productos (
    id_producto       INT IDENTITY(1,1) PRIMARY KEY,
    id_estrategia     INT          NOT NULL,
    codigo            VARCHAR(40)  NULL,
    nombre            NVARCHAR(250) NOT NULL,
    tipo_atencion     NVARCHAR(100) NULL,
    CONSTRAINT FK_Productos_Estrategias FOREIGN KEY (id_estrategia)
        REFERENCES dbo.Estrategias(id_estrategia)
);
GO

IF OBJECT_ID('dbo.Subproductos','U') IS NULL
CREATE TABLE dbo.Subproductos (
    id_subproducto    INT IDENTITY(1,1) PRIMARY KEY,
    id_producto       INT          NULL,
    id_estrategia     INT          NOT NULL,
    codigo            VARCHAR(40)  NULL,
    nombre            NVARCHAR(500) NOT NULL,
    id_unidad         INT          NOT NULL,
    activo            BIT          NOT NULL DEFAULT 1,
    CONSTRAINT FK_Subproductos_Estrategias FOREIGN KEY (id_estrategia)
        REFERENCES dbo.Estrategias(id_estrategia),
    CONSTRAINT FK_Subproductos_Unidades FOREIGN KEY (id_unidad)
        REFERENCES dbo.UnidadesMedida(id_unidad),
    CONSTRAINT FK_Subproductos_Productos FOREIGN KEY (id_producto)
        REFERENCES dbo.Productos(id_producto)
);
GO

/* -------------------------------------------------------------------------------------------
   2. Reglas
   ------------------------------------------------------------------------------------------- */

IF OBJECT_ID('dbo.Reglas','U') IS NULL
CREATE TABLE dbo.Reglas (
    id_regla              INT IDENTITY(1,1) PRIMARY KEY,
    codigo_origen         VARCHAR(60)  NULL,       -- id original del JSON (rule_40)
    id_subproducto        INT          NOT NULL,
    fuente                NVARCHAR(80) NULL,       -- Sintaxis PPR | Operacional | Manual
    proceso               NVARCHAR(150) NULL,
    tipo_dx               VARCHAR(10)  NULL,       -- D | P | R | combinaciones: 'D,R'
    valor_lab             NVARCHAR(150) NULL,
    lab_modo              VARCHAR(20)  NULL,       -- IGUAL | EN | RANGO | NUMERO | DISTINTO
    lab_min               DECIMAL(12,2) NULL,      -- limite inferior (RANGO)
    lab_max               DECIMAL(12,2) NULL,      -- limite superior (RANGO)
    lab_min_incl          BIT          NULL,       -- 1 = >=, 0 = >
    lab_max_incl          BIT          NULL,       -- 1 = <=, 0 = <
    edad_min_meses        INT          NULL,       -- edad minima inclusiva, expresada en meses
    edad_max_meses        INT          NULL,       -- edad maxima inclusiva, expresada en meses
    condicion_sexo        NVARCHAR(20) NULL,       -- Ambos | Femenino | Masculino
    solo_gestante         BIT          NOT NULL DEFAULT 0,
    excluir_gestante      BIT          NOT NULL DEFAULT 0,
    id_financiador        VARCHAR(2)   NULL,       -- '2' = SIS
    id_ups                VARCHAR(200) NULL,       -- lista de ID_UPS separada por comas
    pab_op                VARCHAR(2)   NULL,       -- <= | >  (perimetro abdominal)
    pab_femenino          DECIMAL(6,2) NULL,
    pab_masculino         DECIMAL(6,2) NULL,
    id_unidad             INT          NULL,       -- unidad/agregacion propia de la regla (si NULL usa la del subproducto)
    restriccion           NVARCHAR(500) NULL,
    nivel_restriccion     NVARCHAR(120) NULL,
    regla_original        NVARCHAR(MAX) NULL,
    activo                BIT          NOT NULL DEFAULT 1,
    fecha_creacion        DATETIME2    NOT NULL DEFAULT SYSUTCDATETIME(),
    fecha_modificacion    DATETIME2    NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_Reglas_Subproductos FOREIGN KEY (id_subproducto)
        REFERENCES dbo.Subproductos(id_subproducto)
);
GO

/* Migracion: unidad por regla (las reglas de un mismo subproducto pueden agregar distinto). */
IF OBJECT_ID('dbo.Reglas','U') IS NOT NULL AND COL_LENGTH('dbo.Reglas','id_unidad') IS NULL
    ALTER TABLE dbo.Reglas ADD id_unidad INT NULL;
GO
IF OBJECT_ID('dbo.Reglas','U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name='FK_Reglas_Unidades')
    ALTER TABLE dbo.Reglas ADD CONSTRAINT FK_Reglas_Unidades FOREIGN KEY (id_unidad)
        REFERENCES dbo.UnidadesMedida(id_unidad);
GO

/* Migracion: soporte para la matriz No Transmisible / Hipertension.
   - tipo_dx admite conjuntos ('D,R')
   - laboratorio por rango numerico
   - filtro por ID_UPS
   - perimetro abdominal con umbrales por sexo */
IF OBJECT_ID('dbo.Reglas','U') IS NOT NULL AND COL_LENGTH('dbo.Reglas','tipo_dx') < 10
    ALTER TABLE dbo.Reglas ALTER COLUMN tipo_dx VARCHAR(10) NULL;
GO
IF OBJECT_ID('dbo.Reglas','U') IS NOT NULL AND COL_LENGTH('dbo.Reglas','lab_min') IS NULL
    ALTER TABLE dbo.Reglas ADD lab_min DECIMAL(12,2) NULL;
GO
IF OBJECT_ID('dbo.Reglas','U') IS NOT NULL AND COL_LENGTH('dbo.Reglas','lab_max') IS NULL
    ALTER TABLE dbo.Reglas ADD lab_max DECIMAL(12,2) NULL;
GO
IF OBJECT_ID('dbo.Reglas','U') IS NOT NULL AND COL_LENGTH('dbo.Reglas','lab_min_incl') IS NULL
    ALTER TABLE dbo.Reglas ADD lab_min_incl BIT NULL;
GO
IF OBJECT_ID('dbo.Reglas','U') IS NOT NULL AND COL_LENGTH('dbo.Reglas','lab_max_incl') IS NULL
    ALTER TABLE dbo.Reglas ADD lab_max_incl BIT NULL;
GO
IF OBJECT_ID('dbo.Reglas','U') IS NOT NULL AND COL_LENGTH('dbo.Reglas','id_ups') IS NULL
    ALTER TABLE dbo.Reglas ADD id_ups VARCHAR(200) NULL;
GO
IF OBJECT_ID('dbo.Reglas','U') IS NOT NULL AND COL_LENGTH('dbo.Reglas','pab_op') IS NULL
    ALTER TABLE dbo.Reglas ADD pab_op VARCHAR(2) NULL;
GO
IF OBJECT_ID('dbo.Reglas','U') IS NOT NULL AND COL_LENGTH('dbo.Reglas','pab_femenino') IS NULL
    ALTER TABLE dbo.Reglas ADD pab_femenino DECIMAL(6,2) NULL;
GO
IF OBJECT_ID('dbo.Reglas','U') IS NOT NULL AND COL_LENGTH('dbo.Reglas','pab_masculino') IS NULL
    ALTER TABLE dbo.Reglas ADD pab_masculino DECIMAL(6,2) NULL;
GO
IF OBJECT_ID('dbo.Reglas','U') IS NOT NULL AND COL_LENGTH('dbo.Reglas','restriccion') < 1000
    ALTER TABLE dbo.Reglas ALTER COLUMN restriccion NVARCHAR(500) NULL;
GO

IF OBJECT_ID('dbo.ReglaCodigos','U') IS NULL
CREATE TABLE dbo.ReglaCodigos (
    id                INT IDENTITY(1,1) PRIMARY KEY,
    id_regla          INT          NOT NULL,
    codigo            VARCHAR(30)  NOT NULL,
    tipo_codigo       VARCHAR(10)  NOT NULL DEFAULT 'CPMS',   -- CPMS | CPT | CIE10
    es_exclusion      BIT          NOT NULL DEFAULT 0,
    es_requerido      BIT          NOT NULL DEFAULT 0,        -- 1 = codigo companero ("con")
    grupo             INT          NOT NULL DEFAULT 1,        -- requeridos: dentro del grupo = O, entre grupos = Y
    valor_lab         VARCHAR(50)  NULL,                     -- laboratorio esperado en ese codigo requerido
    tipo_dx           VARCHAR(10)  NULL,                     -- TD esperado en ese codigo requerido
    CONSTRAINT FK_ReglaCodigos_Reglas FOREIGN KEY (id_regla)
        REFERENCES dbo.Reglas(id_regla) ON DELETE CASCADE
);
GO

IF OBJECT_ID('dbo.ReglaCodigos','U') IS NOT NULL AND COL_LENGTH('dbo.ReglaCodigos','es_requerido') IS NULL
    ALTER TABLE dbo.ReglaCodigos ADD es_requerido BIT NOT NULL DEFAULT 0;
GO
IF OBJECT_ID('dbo.ReglaCodigos','U') IS NOT NULL AND COL_LENGTH('dbo.ReglaCodigos','grupo') IS NULL
    ALTER TABLE dbo.ReglaCodigos ADD grupo INT NOT NULL DEFAULT 1;
GO
IF OBJECT_ID('dbo.ReglaCodigos','U') IS NOT NULL AND COL_LENGTH('dbo.ReglaCodigos','valor_lab') IS NULL
    ALTER TABLE dbo.ReglaCodigos ADD valor_lab VARCHAR(50) NULL;
GO
IF OBJECT_ID('dbo.ReglaCodigos','U') IS NOT NULL AND COL_LENGTH('dbo.ReglaCodigos','tipo_dx') IS NULL
    ALTER TABLE dbo.ReglaCodigos ADD tipo_dx VARCHAR(10) NULL;
GO

IF OBJECT_ID('dbo.ReglaCodigos','U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_ReglaCodigos_id_regla' AND object_id=OBJECT_ID('dbo.ReglaCodigos'))
    CREATE INDEX IX_ReglaCodigos_id_regla ON dbo.ReglaCodigos(id_regla);
GO
IF OBJECT_ID('dbo.ReglaCodigos','U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_ReglaCodigos_codigo' AND object_id=OBJECT_ID('dbo.ReglaCodigos'))
    CREATE INDEX IX_ReglaCodigos_codigo ON dbo.ReglaCodigos(codigo);
GO

/* -------------------------------------------------------------------------------------------
   3. Staging: subconjunto del HIS que interesa a las reglas (para calculo rapido)
   ------------------------------------------------------------------------------------------- */

IF OBJECT_ID('dbo.StgAtenciones','U') IS NULL
CREATE TABLE dbo.StgAtenciones (
    id_stg                BIGINT IDENTITY(1,1) PRIMARY KEY,
    anio                  INT          NOT NULL,
    mes                   INT          NOT NULL,
    id_cita               VARCHAR(50)  NOT NULL,
    fecha_atencion        DATE         NULL,
    id_establecimiento    INT          NULL,
    id_paciente           VARCHAR(50)  NULL,
    numero_documento      VARCHAR(15)  NULL,
    paciente_nombre       NVARCHAR(160) NULL,
    id_financiador        VARCHAR(2)   NULL,
    id_ups                INT          NULL,
    edad_meses            INT          NULL,
    genero                VARCHAR(1)   NULL,
    codigo_item           VARCHAR(15)  NOT NULL,
    tipo_diagnostico      VARCHAR(10)  NULL,
    valor_lab             VARCHAR(50)  NULL,
    perimetro_abdominal   DECIMAL(6,2) NULL,
    condicion_gestante    NVARCHAR(50) NULL
);
GO

IF OBJECT_ID('dbo.StgAtenciones','U') IS NOT NULL AND COL_LENGTH('dbo.StgAtenciones','id_ups') IS NULL
    ALTER TABLE dbo.StgAtenciones ADD id_ups INT NULL;
GO
IF OBJECT_ID('dbo.StgAtenciones','U') IS NOT NULL AND COL_LENGTH('dbo.StgAtenciones','perimetro_abdominal') IS NULL
    ALTER TABLE dbo.StgAtenciones ADD perimetro_abdominal DECIMAL(6,2) NULL;
GO
IF OBJECT_ID('dbo.StgAtenciones','U') IS NOT NULL AND COL_LENGTH('dbo.StgAtenciones','fecha_atencion') IS NULL
    ALTER TABLE dbo.StgAtenciones ADD fecha_atencion DATE NULL;
GO
IF OBJECT_ID('dbo.StgAtenciones','U') IS NOT NULL AND COL_LENGTH('dbo.StgAtenciones','numero_documento') IS NULL
    ALTER TABLE dbo.StgAtenciones ADD numero_documento VARCHAR(15) NULL;
GO
IF OBJECT_ID('dbo.StgAtenciones','U') IS NOT NULL AND COL_LENGTH('dbo.StgAtenciones','paciente_nombre') IS NULL
    ALTER TABLE dbo.StgAtenciones ADD paciente_nombre NVARCHAR(160) NULL;
GO
IF OBJECT_ID('dbo.StgAtenciones','U') IS NOT NULL
   AND EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.StgAtenciones') AND name = 'valor_lab' AND max_length < 50)
    ALTER TABLE dbo.StgAtenciones ALTER COLUMN valor_lab VARCHAR(50) NULL;
GO

IF OBJECT_ID('dbo.StgAtenciones','U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_Stg_codigo' AND object_id=OBJECT_ID('dbo.StgAtenciones'))
    CREATE INDEX IX_Stg_codigo ON dbo.StgAtenciones(codigo_item) INCLUDE (anio, mes, id_cita);
GO
IF OBJECT_ID('dbo.StgAtenciones','U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_Stg_cita' AND object_id=OBJECT_ID('dbo.StgAtenciones'))
    CREATE INDEX IX_Stg_cita ON dbo.StgAtenciones(id_cita) INCLUDE (codigo_item, tipo_diagnostico);
GO
IF OBJECT_ID('dbo.StgAtenciones','U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_Stg_periodo' AND object_id=OBJECT_ID('dbo.StgAtenciones'))
    CREATE INDEX IX_Stg_periodo ON dbo.StgAtenciones(anio, mes, id_establecimiento);
GO

/* -------------------------------------------------------------------------------------------
   4. Resultados calculados (cache de supervision)
   ------------------------------------------------------------------------------------------- */

IF OBJECT_ID('dbo.SupervisionResultados','U') IS NULL
CREATE TABLE dbo.SupervisionResultados (
    id_resultado       BIGINT IDENTITY(1,1) PRIMARY KEY,
    id_regla           INT          NOT NULL,
    id_establecimiento INT          NULL,
    anio               INT          NOT NULL,
    mes                INT          NULL,
    valor              INT          NOT NULL DEFAULT 0,
    fecha_calculo      DATETIME2    NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_Resultados_Reglas FOREIGN KEY (id_regla)
        REFERENCES dbo.Reglas(id_regla) ON DELETE CASCADE
);
GO

IF OBJECT_ID('dbo.SupervisionResultados','U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_Resultados_periodo' AND object_id=OBJECT_ID('dbo.SupervisionResultados'))
    CREATE INDEX IX_Resultados_periodo ON dbo.SupervisionResultados(anio, mes, id_regla, id_establecimiento);
GO

IF OBJECT_ID('dbo.SyncEstado','U') IS NULL
CREATE TABLE dbo.SyncEstado (
    id_sync           INT IDENTITY(1,1) PRIMARY KEY,
    anio              INT          NOT NULL,
    filas_staging     INT          NOT NULL DEFAULT 0,
    reglas_calculadas INT          NOT NULL DEFAULT 0,
    duracion_ms       INT          NOT NULL DEFAULT 0,
    iniciado          DATETIME2    NOT NULL DEFAULT SYSUTCDATETIME(),
    finalizado        DATETIME2    NULL,
    estado            VARCHAR(20)  NOT NULL DEFAULT 'EN_PROCESO', -- OK | ERROR | EN_PROCESO
    mensaje           NVARCHAR(MAX) NULL
);
GO

/* Cache de anios con datos en el HIS.
   Evita escanear DataHIS.dbo.HIS_Nominal (2.9M filas sin indice) en cada carga de la app.
   Se refresca al finalizar cada sincronizacion. */
IF OBJECT_ID('dbo.AniosFuente','U') IS NULL
CREATE TABLE dbo.AniosFuente (
    anio        INT       NOT NULL PRIMARY KEY,
    actualizado DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);
GO

/* -------------------------------------------------------------------------------------------
   5. Vista de apoyo: reglas con sus codigos agregados
   ------------------------------------------------------------------------------------------- */

CREATE OR ALTER VIEW dbo.vw_ReglasCompletas
AS
SELECT
    r.id_regla,
    r.id_subproducto,
    r.codigo_origen,
    e.codigo                AS estrategia_codigo,
    e.nombre                AS estrategia,
    s.codigo                AS subproducto_codigo,
    s.nombre                AS subproducto,
    u.codigo                AS unidad_codigo,
    u.nombre                AS unidad_medida,
    u.tipo_agregacion,
    r.fuente,
    r.proceso,
    r.tipo_dx,
    r.valor_lab,
    r.lab_modo,
    r.lab_min,
    r.lab_max,
    r.lab_min_incl,
    r.lab_max_incl,
    r.edad_min_meses,
    r.edad_max_meses,
    r.condicion_sexo,
    r.solo_gestante,
    r.excluir_gestante,
    r.id_financiador,
    r.id_ups,
    r.pab_op,
    r.pab_femenino,
    r.pab_masculino,
    r.restriccion,
    r.nivel_restriccion,
    r.regla_original,
    r.activo,
    STUFF((
        SELECT ',' + rc.codigo
        FROM dbo.ReglaCodigos rc
        WHERE rc.id_regla = r.id_regla AND rc.es_exclusion = 0 AND rc.es_requerido = 0
        ORDER BY rc.tipo_codigo, rc.codigo
        FOR XML PATH(''), TYPE).value('.', 'varchar(max)'), 1, 1, '') AS codigos_inclusion,
    STUFF((
        SELECT ',' + rc.codigo
        FROM dbo.ReglaCodigos rc
        WHERE rc.id_regla = r.id_regla AND rc.es_exclusion = 1
        ORDER BY rc.codigo
        FOR XML PATH(''), TYPE).value('.', 'varchar(max)'), 1, 1, '') AS codigos_exclusion,
    STUFF((
        SELECT '|' + STUFF((
            SELECT ',' + rc.codigo +
                   CASE WHEN (rc.valor_lab IS NOT NULL AND rc.valor_lab <> '')
                              OR (rc.tipo_dx IS NOT NULL AND rc.tipo_dx <> '')
                        THEN ':' + ISNULL(rc.valor_lab, '') ELSE '' END +
                   CASE WHEN rc.tipo_dx IS NOT NULL AND rc.tipo_dx <> ''
                        THEN ':' + rc.tipo_dx ELSE '' END
            FROM dbo.ReglaCodigos rc
            WHERE rc.id_regla = r.id_regla AND rc.es_requerido = 1 AND rc.grupo = g.grupo
            ORDER BY rc.codigo
            FOR XML PATH(''), TYPE).value('.', 'varchar(max)'), 1, 1, '')
        FROM (SELECT DISTINCT grupo FROM dbo.ReglaCodigos WHERE id_regla = r.id_regla AND es_requerido = 1) g
        ORDER BY g.grupo
        FOR XML PATH(''), TYPE).value('.', 'varchar(max)'), 1, 1, '') AS codigos_requeridos
FROM dbo.Reglas r
    INNER JOIN dbo.Subproductos s ON s.id_subproducto = r.id_subproducto
    INNER JOIN dbo.Estrategias  e ON e.id_estrategia = s.id_estrategia
    INNER JOIN dbo.UnidadesMedida u ON u.id_unidad = COALESCE(r.id_unidad, s.id_unidad);
GO

/* -------------------------------------------------------------------------------------------
   6. Catalogos semilla
   ------------------------------------------------------------------------------------------- */

MERGE dbo.Estrategias AS tgt
USING (VALUES
    ('SALUD_BUCAL',      N'Salud Bucal',                   1),
    ('SALUD_OCULAR',     N'Salud Ocular',                  2),
    ('NO_TRANSMISIBLE',  N'Daños No Transmisibles',  3),
    ('METALES_PESADOS',  N'Metales Pesados',               4),
    ('PROMSA',           N'PROMSA',                        5),
    ('DIABETES',         N'Diabetes',                     90),
    ('HIPERTENSION',     N'Hipertensión',          91),
    ('OTRAS',            N'Otras/Comunes',                 92)
) AS src (codigo, nombre, orden)
ON tgt.codigo = src.codigo
WHEN MATCHED THEN UPDATE SET nombre = src.nombre, orden = src.orden
WHEN NOT MATCHED THEN INSERT (codigo, nombre, orden) VALUES (src.codigo, src.nombre, src.orden);
GO

/* Retain legacy catalog rows for historical references, outside the active menu. */
UPDATE dbo.Estrategias SET nombre = N'Daños No Transmisibles', orden = 3, activo = 1 WHERE codigo = 'NO_TRANSMISIBLE';
UPDATE dbo.Estrategias SET orden = 90, activo = 0 WHERE codigo = 'DIABETES';
UPDATE dbo.Estrategias SET orden = 91, activo = 0 WHERE codigo = 'HIPERTENSION';
UPDATE dbo.Estrategias SET orden = 92, activo = 0 WHERE codigo = 'OTRAS';
GO

MERGE dbo.UnidadesMedida AS tgt
USING (VALUES
    ('ATENCION',      N'Atención',                  'COUNT_ROWS'),
    ('PERSONA',       N'Persona',                   'COUNT_PACIENTES'),
    ('CASO',          N'Caso',                      'COUNT_CITAS'),
    ('CASO_TRATADO',  N'Caso Tratado',              'COUNT_CITAS'),
    ('SUMA_LAB',      N'Sumar Lab (Piezas)',        'SUM_LAB'),
    ('PROCEDIMIENTO', N'Procedimiento',             'COUNT_ROWS'),
    ('NUMERO',        N'Número',                    'COUNT_ROWS'),
    ('NORMAL_ALT',    N'Normal/Alt',                'COUNT_CITAS'),
    ('SIN_UNIDAD',    N'-',                         'COUNT_ROWS')
) AS src (codigo, nombre, tipo_agregacion)
ON tgt.codigo = src.codigo
WHEN MATCHED THEN UPDATE SET nombre = src.nombre, tipo_agregacion = src.tipo_agregacion
WHEN NOT MATCHED THEN INSERT (codigo, nombre, tipo_agregacion)
     VALUES (src.codigo, src.nombre, src.tipo_agregacion);
GO

/* -------------------------------------------------------------------------------------------
   7. Seguridad: usuarios y estrategias permitidas por rol
   ------------------------------------------------------------------------------------------- */

IF OBJECT_ID('dbo.Usuarios','U') IS NULL
CREATE TABLE dbo.Usuarios (
    id_usuario        INT IDENTITY(1,1) PRIMARY KEY,
    usuario           VARCHAR(60)  NOT NULL,
    nombre            NVARCHAR(150) NOT NULL,
    password_hash     VARCHAR(128) NOT NULL,
    password_salt     VARCHAR(64)  NOT NULL,
    rol               VARCHAR(20)  NOT NULL DEFAULT 'COORDINADOR',  -- ADMIN | COORDINADOR
    activo            BIT          NOT NULL DEFAULT 1,
    fecha_creacion    DATETIME2    NOT NULL DEFAULT SYSUTCDATETIME(),
    fecha_modificacion DATETIME2   NOT NULL DEFAULT SYSUTCDATETIME(),
    ultimo_acceso     DATETIME2    NULL,
    CONSTRAINT UQ_Usuarios_usuario UNIQUE (usuario),
    CONSTRAINT CK_Usuarios_rol CHECK (rol IN ('ADMIN','COORDINADOR'))
);
GO

IF OBJECT_ID('dbo.Usuarios','U') IS NOT NULL AND COL_LENGTH('dbo.Usuarios','fecha_modificacion') IS NULL
    ALTER TABLE dbo.Usuarios ADD fecha_modificacion DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME();
GO

IF OBJECT_ID('dbo.UsuarioEstrategias','U') IS NULL
CREATE TABLE dbo.UsuarioEstrategias (
    id_usuario         INT          NOT NULL,
    codigo_estrategia  VARCHAR(40)  NOT NULL,
    CONSTRAINT PK_UsuarioEstrategias PRIMARY KEY (id_usuario, codigo_estrategia),
    CONSTRAINT FK_UsuarioEstrategias_Usuarios FOREIGN KEY (id_usuario)
        REFERENCES dbo.Usuarios(id_usuario) ON DELETE CASCADE,
    CONSTRAINT FK_UsuarioEstrategias_Estrategias FOREIGN KEY (codigo_estrategia)
        REFERENCES dbo.Estrategias(codigo)
);
GO

IF OBJECT_ID('dbo.UsuarioEstrategias','U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_UsuarioEstrategias_codigo' AND object_id=OBJECT_ID('dbo.UsuarioEstrategias'))
    CREATE INDEX IX_UsuarioEstrategias_codigo ON dbo.UsuarioEstrategias(codigo_estrategia);
GO

PRINT 'Esquema BD_SUPERVISION_PP0018 creado/actualizado correctamente.';
GO
