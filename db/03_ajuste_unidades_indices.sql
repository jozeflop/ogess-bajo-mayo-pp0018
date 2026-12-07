/* -------------------------------------------------------------------------------------------
   03_ajuste_unidades_indices.sql
   Consolidacion PP0018 - correcciones aplicadas el 07/11/2026.
   Idempotente: se puede ejecutar varias veces.
   ------------------------------------------------------------------------------------------- */

SET NOCOUNT ON;
GO

/* 1. Unidad FAMILIA (la matriz la usa para 4398801 y no existia en el catalogo). */
IF NOT EXISTS (SELECT 1 FROM dbo.UnidadesMedida WHERE codigo = 'FAMILIA')
  INSERT INTO dbo.UnidadesMedida (codigo, nombre, tipo_agregacion)
  VALUES ('FAMILIA', 'Familia', 'COUNT_PACIENTES');
GO

/* 2. Alinear la agregacion con la matriz.
      vw_ReglasCompletas usa COALESCE(r.id_unidad, s.id_unidad): hay que corregir ambos niveles. */
DECLARE @persona INT = (SELECT id_unidad FROM dbo.UnidadesMedida WHERE codigo = 'PERSONA');
DECLARE @familia INT = (SELECT id_unidad FROM dbo.UnidadesMedida WHERE codigo = 'FAMILIA');

UPDATE dbo.Subproductos SET id_unidad = @persona WHERE codigo IN ('5001605', '5001508');
UPDATE dbo.Subproductos SET id_unidad = @familia WHERE codigo = '4398801';

UPDATE r SET id_unidad = s.id_unidad
FROM dbo.Reglas r
  JOIN dbo.Subproductos s ON s.id_subproducto = r.id_subproducto
WHERE s.codigo IN ('5001605', '5001508', '4398801');
GO

/* 3. Indices de apoyo para busqueda por codigo y EXISTS por cita. */
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.StgAtenciones') AND name = 'IX_Stg_anio_norm')
  CREATE INDEX IX_Stg_anio_norm ON dbo.StgAtenciones (anio, codigo_norm)
    INCLUDE (id_cita, id_paciente, mes, id_establecimiento);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.StgAtenciones') AND name = 'IX_Stg_anio_cita')
  CREATE INDEX IX_Stg_anio_cita ON dbo.StgAtenciones (anio, id_cita)
    INCLUDE (codigo_norm, tipo_diagnostico, id_financiador, valor_lab, edad_meses, genero,
             condicion_gestante, id_ups, perimetro_abdominal);
GO

/* 4. Verificacion. */
SELECT s.codigo, s.unidad_negocio, u.codigo AS unidad, u.tipo_agregacion
FROM dbo.Subproductos s
  JOIN dbo.UnidadesMedida u ON u.id_unidad = s.id_unidad
WHERE s.codigo IN ('5001605', '4398801', '5001508')
ORDER BY s.codigo;
GO
