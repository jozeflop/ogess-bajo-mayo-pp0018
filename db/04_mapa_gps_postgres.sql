-- Coordenadas de establecimientos para el módulo Mapa por Provincias.
-- Ejecutar una sola vez sobre la base existente; no requiere recrear tablas.
ALTER TABLE dbo.establecimientos ADD COLUMN IF NOT EXISTS latitud numeric(10,7);
ALTER TABLE dbo.establecimientos ADD COLUMN IF NOT EXISTS longitud numeric(10,7);
