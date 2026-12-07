# PP0018 en PostgreSQL

La versión objetivo usa una sola base PostgreSQL llamada `datahis`.

## Orden de instalación de la base

1. Ejecutar los scripts PostgreSQL de `HIS_postgres.rar` en este orden:
   - `0_crear_base_postgres.sql`
   - `0_vistas_postgres.sql`
   - `0_funciones_postgres.sql`
2. Ejecutar `db/02_supervision_postgres.sql` conectado a la base `datahis`.
3. Extraer los maestros en `D:\HISMINSA\MAESTROS`.
4. Adaptar las rutas de carga antes de importar CSV; los archivos entregados traen rutas antiguas del equipo del ingeniero.

## Configuración del backend

Copiar `server/.env.example` a `server/.env` y completar `PGPASSWORD` con la contraseña local del usuario `postgres`.

```text
PGHOST=localhost
PGPORT=5432
PGDATABASE=datahis
PGUSER=postgres
PGPASSWORD=...         # local; no subir al repositorio
HIS_ROOT=D:\HISMINSA
```

El backend usa `pg` y conserva las rutas HTTP existentes. La capa de datos convierte los parámetros heredados (`?`) a parámetros PostgreSQL y normaliza las expresiones SQL Server que aún quedan en el código durante la migración.

## Datos de las redes

La carga inicial debe usar:

- `MaestrosHisCsv.rar`: maestros nacionales.
- `Maestros x Red.rar`: `Dorado`, `Lamas`, `Picota` y `SanMartin`, con paciente, personal y registrador.
- Las tramas nominales que las redes entregan lunes, miércoles y viernes.

No se debe ejecutar una carga si falta el CSV de una red o si sus encabezados no coinciden; el importador debe registrar el archivo, periodo, filas leídas, filas rechazadas y motivo.

## Carga de la matriz PP0018 2027

La matriz activa es `Matriz_pp108_2027.xlsx`; aunque el nombre contiene `pp108`, la hoja `2027` corresponde al programa PP0018.

Desde la carpeta `server` ejecutar:

```powershell
npm.cmd run import:matriz-2027
```

## Reporte nominal PostgreSQL

El script `script_nt_detalle_csv (1).sql` se registra como catálogo de 46 indicadores, inicialmente en estado `PENDIENTE_REVISION`. Así se conserva la lógica del ingeniero sin activar sintaxis contradictorias.

Desde **Reportes Nominales > Abrir matriz de indicadores** se puede importar una trama CSV, consultar las filas cargadas y descargar el CSV compatible.

Endpoints disponibles: `POST /api/nominal/importaciones`, `GET /api/nominal/importaciones`, `GET /api/nominal/indicadores` y `GET /api/nominal/reporte?anio=2027&formato=csv`.

Para registrar nuevamente los indicadores del script:

```powershell
npm.cmd run import:indicadores
```

El importador crea o actualiza productos y subproductos, genera reglas cuando encuentra códigos identificables en el criterio de avance y registra los casos incompletos en `dbo.matriz_pendientes`. La matriz 2026 se conserva como referencia y no se mezcla automáticamente.
