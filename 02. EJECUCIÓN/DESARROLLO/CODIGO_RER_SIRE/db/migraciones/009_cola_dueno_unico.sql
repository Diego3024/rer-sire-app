-- La cola pg-boss debe pertenecer a rer_app: la API encola y el worker atiende. Si el worker la creó con su
-- propio rol, la API no podía usarla («permission denied for table version»). Se rehace el esquema vacío; la
-- API y el worker vuelven a crear sus tablas al arrancar, ahora siempre como rer_app.
DROP SCHEMA pgboss CASCADE;
CREATE SCHEMA pgboss;
GRANT USAGE, CREATE ON SCHEMA pgboss TO rer_app;

SELECT set_config('app.alcance', 'TODOS', true);
UPDATE lote_ingesta
   SET estado = 'FALLIDO', mensaje = 'La descarga no llegó a enviarse a SUNAT por una falla del sistema. Vuelve a intentarlo.'
 WHERE origen = 'API' AND estado = 'EN_PROCESO';
