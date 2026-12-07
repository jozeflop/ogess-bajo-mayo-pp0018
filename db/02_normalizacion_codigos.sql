/* ==========================================================================================
 * 02_normalizacion_codigos.sql
 * Normaliza los códigos para compararlos con el HIS.
 *
 * HIS registra CIE10 sin punto y con relleno X (I10X, E119, H259), mientras las reglas
 * usan el formato con punto (I10, E11.9, H25.9). Los CPT/CPMS sí conservan el punto.
 *
 * Se usan columnas calculadas PERSISTED: cualquier importación futura queda normalizada
 * automáticamente sin tocar el código de importación.
 * ========================================================================================== */

/* ---------- ReglaCodigos: código normalizado + marca de categoría ---------- */
IF EXISTS (SELECT 1 FROM sys.indexes
           WHERE object_id = OBJECT_ID('dbo.ReglaCodigos') AND name = 'IX_ReglaCodigos_norm')
    DROP INDEX IX_ReglaCodigos_norm ON dbo.ReglaCodigos;
GO
IF COL_LENGTH('dbo.ReglaCodigos', 'codigo_norm') IS NOT NULL
    ALTER TABLE dbo.ReglaCodigos DROP COLUMN codigo_norm;
IF COL_LENGTH('dbo.ReglaCodigos', 'es_categoria') IS NOT NULL
    ALTER TABLE dbo.ReglaCodigos DROP COLUMN es_categoria;
GO

ALTER TABLE dbo.ReglaCodigos ADD codigo_norm AS (
    CAST(
        CASE
            WHEN tipo_codigo = 'CIE10'
                THEN UPPER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
                         LTRIM(RTRIM(codigo)), '.', ''), ' ', ''), '-', ''), '/', ''), '''', ''))
            ELSE UPPER(LTRIM(RTRIM(codigo)))
        END
    AS varchar(30))
) PERSISTED;
GO

ALTER TABLE dbo.ReglaCodigos ADD es_categoria AS (
    CASE
        WHEN tipo_codigo = 'CIE10'
         AND LEN(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
                 LTRIM(RTRIM(codigo)), '.', ''), ' ', ''), '-', ''), '/', ''), '''', '')) <= 3
            THEN 1
        ELSE 0
    END
) PERSISTED;
GO

CREATE INDEX IX_ReglaCodigos_norm
    ON dbo.ReglaCodigos (tipo_codigo, codigo_norm)
    INCLUDE (id_regla, es_exclusion, es_requerido, grupo);
GO

/* ---------- StgAtenciones: código CIE normalizado para prefijos ---------- */
IF EXISTS (SELECT 1 FROM sys.indexes
           WHERE object_id = OBJECT_ID('dbo.StgAtenciones') AND name = 'IX_Stg_codigo_norm')
    DROP INDEX IX_Stg_codigo_norm ON dbo.StgAtenciones;
GO
IF COL_LENGTH('dbo.StgAtenciones', 'codigo_norm') IS NOT NULL
    ALTER TABLE dbo.StgAtenciones DROP COLUMN codigo_norm;
GO

ALTER TABLE dbo.StgAtenciones ADD codigo_norm AS (
    CAST(UPPER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
             LTRIM(RTRIM(codigo_item)), '.', ''), ' ', ''), '-', ''), '/', ''), '''', ''))
    AS varchar(30))
) PERSISTED;
GO

CREATE INDEX IX_Stg_codigo_norm
    ON dbo.StgAtenciones (codigo_norm)
    INCLUDE (anio, mes, id_establecimiento, id_cita);
GO

/* Diagnóstico rápido: cuántos códigos quedan con formato HIS. */
SELECT tipo_codigo,
       COUNT(*) AS codigos,
       SUM(CASE WHEN codigo <> codigo_norm THEN 1 ELSE 0 END) AS normalizados,
       SUM(es_categoria) AS categorias
FROM dbo.ReglaCodigos
GROUP BY tipo_codigo;
GO
