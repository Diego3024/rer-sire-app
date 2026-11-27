// A12 · Pruebas del adaptador de la API de SIRE contra un SUNAT simulado (F05-01 y F05-03).
// La prueba completa usa la base de pruebas, que preparan antes las pruebas de la API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { createCipheriv, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import PgBoss from 'pg-boss';
import { Pool } from 'pg';
import { descargarSire } from './descarga';
import { Cortocircuito, ErrorSire, MENSAJE_SIRE_CAIDO, SireCliente } from './sire-cliente';

const env = path.resolve(__dirname, '..', '..', '..', '.env');
if (existsSync(env)) process.loadEnvFile(env);

const CREDENCIAL = { client_id: 'id-demo', client_secret: 'secreto-demo', usuario_sol: 'USUARIO1', clave_sol: 'clave-sol-demo' };
const TXT = 'RUC|Periodo|CAR SUNAT\n20999000011|202609|ABC\n';

interface Simulacion {
  tokenEstado: number;
  propuestaEstado: number;
  consultasHastaListo: number;
  pedidos: string[];
  cuerpoToken: string;
  ticketNoVisible: boolean;
  periodosEstado: number;
}
const sim: Simulacion = { tokenEstado: 200, propuestaEstado: 200, consultasHastaListo: 2, pedidos: [], cuerpoToken: '', ticketNoVisible: false, periodosEstado: 200 };
let servidor: Server;
let base = '';

before(async () => {
  servidor = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    sim.pedidos.push(url.pathname);
    let cuerpo = '';
    req.on('data', (c) => (cuerpo += c));
    req.on('end', () => {
      const json = (estado: number, datos: unknown) => {
        res.writeHead(estado, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(datos));
      };
      if (url.pathname.endsWith('/oauth2/token/')) {
        sim.cuerpoToken = cuerpo;
        return sim.tokenEstado === 200
          ? json(200, { access_token: 'token-demo', expires_in: 3600 })
          : json(sim.tokenEstado, { error: 'invalid_grant', error_description: 'Usuario o clave SOL incorrectos para clave-sol-demo' });
      }
      if (req.headers.authorization !== 'Bearer token-demo') return json(401, {});
      if (url.pathname.endsWith('/periodos')) {
        if (sim.periodosEstado !== 200) {
          res.writeHead(sim.periodosEstado, { 'Content-Type': 'text/html' });
          return res.end('<html><body>Request Rejected</body></html>');
        }
        return json(200, [{ numEjercicio: '2026', lisPeriodos: [{ perTributario: '202609' }, { perTributario: '202610' }] }]);
      }
      if (url.pathname.includes('/propuesta/')) {
        return sim.propuestaEstado === 200 ? json(200, { numTicket: '20260900000123' }) : json(sim.propuestaEstado, {});
      }
      if (url.pathname.endsWith('/consultaestadotickets')) {
        if (sim.ticketNoVisible) {
          sim.ticketNoVisible = false;
          return json(422, { cod: 422, errors: [{ cod: 1070, msg: 'Aún no visible' }] });
        }
        sim.consultasHastaListo--;
        if (sim.consultasHastaListo > 0) return json(200, { registros: [{ numTicket: '20260900000123', desEstadoProceso: 'En proceso' }] });
        return json(200, { registros: [{ numTicket: '20260900000123', codProceso: '10', archivoReporte: [{ nomArchivoReporte: 'LE2099900001120260900140400001EXP2.zip', codTipoAchivoReporte: '00' }] }] });
      }
      if (url.pathname.endsWith('/archivoreporte')) {
        const zip = new AdmZip();
        zip.addFile('propuesta.txt', Buffer.from(TXT));
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        return res.end(zip.toBuffer());
      }
      json(404, {});
    });
  });
  await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
after(() => servidor.close());

const cliente = () => new SireCliente({ apiUrl: base, tokenUrl: `${base}/v1/clientessol`, esperas: [10], permitirLocal: true });

test('F05-01: descarga en 4 pasos con ticket y devuelve el .zip', async () => {
  Object.assign(sim, { tokenEstado: 200, propuestaEstado: 200, consultasHastaListo: 2, pedidos: [] });
  const pasos: string[] = [];
  const r = await cliente().descargarPropuesta('20999000011', 'COMPRA', '202609', CREDENCIAL, async (p) => void pasos.push(p));
  assert.equal(pasos.length, 4);
  assert.match(pasos[2], /ticket 20260900000123/);
  assert.equal(r.ticket, '20260900000123');
  assert.equal(new AdmZip(r.contenido).getEntries()[0].getData().toString(), TXT);
  assert.ok(sim.pedidos.some((p) => p.includes('/rce/propuesta/web/propuesta/202609/exportacioncomprobantepropuesta')));
  const token = new URLSearchParams(sim.cuerpoToken);
  assert.equal(token.get('username'), '20999000011USUARIO1');
  assert.equal(token.get('grant_type'), 'password');
});

test('las ventas usan la ruta de la propuesta RVIE', async () => {
  Object.assign(sim, { tokenEstado: 200, propuestaEstado: 200, consultasHastaListo: 1, pedidos: [] });
  await cliente().descargarPropuesta('20999000011', 'VENTA', '202609', CREDENCIAL);
  assert.ok(sim.pedidos.some((p) => p.includes('/rvie/propuesta/web/propuesta/202609/exportapropuesta')));
});

test('espera cuando el ticket recién emitido aún no aparece en SUNAT', async () => {
  Object.assign(sim, { tokenEstado: 200, propuestaEstado: 200, consultasHastaListo: 1, ticketNoVisible: true, pedidos: [] });
  const resultado = await cliente().descargarPropuesta('20999000011', 'COMPRA', '202609', CREDENCIAL);
  assert.equal(resultado.ticket, '20260900000123');
  assert.equal(sim.pedidos.filter((p) => p.endsWith('/consultaestadotickets')).length, 2);
});

test('credenciales rechazadas por SUNAT dan un mensaje claro y sin secretos', async () => {
  Object.assign(sim, { tokenEstado: 401 });
  await assert.rejects(cliente().descargarPropuesta('20999000011', 'COMPRA', '202609', CREDENCIAL), (e: ErrorSire) => {
    assert.equal(e.tipo, 'CREDENCIALES');
    assert.ok(!e.message.includes(CREDENCIAL.clave_sol) && !e.message.includes(CREDENCIAL.client_secret));
    return true;
  });
});

test('F05-03: SIRE caído responde «SUNAT no responde. Importa el archivo .txt del registro elegido»', async () => {
  Object.assign(sim, { tokenEstado: 200, propuestaEstado: 503 });
  await assert.rejects(cliente().descargarPropuesta('20999000011', 'COMPRA', '202609', CREDENCIAL), (e: ErrorSire) => e.tipo === 'NO_DISPONIBLE' && e.message === MENSAJE_SIRE_CAIDO);
  const apagado = new SireCliente({ apiUrl: 'http://127.0.0.1:9', tokenUrl: 'http://127.0.0.1:9/v1/clientessol', permitirLocal: true });
  await assert.rejects(apagado.descargarPropuesta('20999000011', 'COMPRA', '202609', CREDENCIAL), (e: ErrorSire) => e.tipo === 'NO_DISPONIBLE');
});

test('Probar conexión: con token y periodos de RCE y RVIE la conexión queda lista, sin pedir propuestas', async () => {
  Object.assign(sim, { tokenEstado: 200, periodosEstado: 200, pedidos: [] });
  const r = await cliente().probar('20999000011', CREDENCIAL);
  assert.equal(r.ok, true);
  assert.equal(r.autenticacion.ok, true);
  assert.match(r.autorizacion.detalle, /Compras \(RCE\): SUNAT respondió con 2 periodos/);
  assert.ok(sim.pedidos.some((p) => p.includes('/padron/web/omisos/080000/periodos')));
  assert.ok(sim.pedidos.some((p) => p.includes('/padron/web/omisos/140000/periodos')));
  assert.ok(!sim.pedidos.some((p) => p.includes('/propuesta/')));
});

test('Probar conexión: si SUNAT rechaza el token muestra su mensaje sin las claves', async () => {
  Object.assign(sim, { tokenEstado: 401 });
  const r = await cliente().probar('20999000011', CREDENCIAL);
  assert.equal(r.ok, false);
  assert.equal(r.autenticacion.ok, false);
  assert.match(r.autenticacion.detalle, /HTTP 401.*Usuario o clave SOL incorrectos/);
  assert.ok(!JSON.stringify(r).includes(CREDENCIAL.clave_sol) && !JSON.stringify(r).includes(CREDENCIAL.client_secret));
});

test('Probar conexión: token correcto pero SIRE bloqueado indica qué revisar en Menú SOL', async () => {
  Object.assign(sim, { tokenEstado: 200, periodosEstado: 403 });
  const r = await cliente().probar('20999000011', CREDENCIAL);
  assert.equal(r.ok, false);
  assert.equal(r.autenticacion.ok, true);
  assert.match(r.autorizacion.detalle, /código 403.*filtro de seguridad/);
  assert.match(r.autorizacion.detalle, /MIGE RCE y RVIE/);
  sim.periodosEstado = 200;
});

test('solo se permite hablar con servidores de SUNAT', () => {
  assert.throws(() => new SireCliente({ apiUrl: 'https://evil.example.com', tokenUrl: 'https://api-seguridad.sunat.gob.pe/v1/clientessol' }));
  assert.throws(() => new SireCliente({ apiUrl: 'http://127.0.0.1:1', tokenUrl: 'http://127.0.0.1:1' }));
  assert.doesNotThrow(() => new SireCliente({ apiUrl: 'https://api-sire.sunat.gob.pe', tokenUrl: 'https://api-seguridad.sunat.gob.pe/v1/clientessol' }));
});

test('el cortocircuito se abre tras 3 caídas en 10 minutos y se cierra a los 5', () => {
  const c = new Cortocircuito();
  const t = 1_000_000;
  c.falla(t); c.falla(t + 1000);
  assert.equal(c.permitido(t + 2000), true);
  c.falla(t + 2000);
  assert.equal(c.permitido(t + 3000), false);
  assert.equal(c.permitido(t + 2000 + 5 * 60_000), true);
});

test('el trabajo completo deja el archivo cifrado en el lote, registra el uso de la credencial y nunca la expone', { skip: !process.env.TEST_WORKER_DATABASE_URL }, async () => {
  Object.assign(sim, { tokenEstado: 200, propuestaEstado: 200, consultasHastaListo: 1 });
  const kek = Buffer.from(process.env.CLAVE_MAESTRA!, 'base64');
  const cifrar = (d: Buffer, k: Buffer) => {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', k, iv);
    const t = Buffer.concat([c.update(d), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), t]);
  };
  const migracion = new Pool({ connectionString: process.env.TEST_MIGRACION_URL });
  const worker = new Pool({ connectionString: process.env.TEST_WORKER_DATABASE_URL });
  try {
    const q = async (sql: string, p: unknown[] = []) => (await migracion.query(sql, p)).rows;
    const [u] = await q(`INSERT INTO usuario (nombre, correo, hash_contrasena) VALUES ('Worker ' || gen_random_uuid(), 'w' || floor(random()*1e9) || '@prueba.test', 'x') RETURNING id`);
    const ruc = '20999000038';
    const existente = await q(`SELECT id FROM cliente WHERE ruc = $1`, [ruc]);
    const clienteId = existente[0]?.id ?? (await q(`INSERT INTO cliente (ruc, razon_social, creado_por) VALUES ($1, 'WORKER DEMO', $2) RETURNING id`, [ruc, u.id]))[0].id;
    const [p] = await q(`INSERT INTO periodo (cliente_id, anio_mes, creado_por) VALUES ($1, '202605', $2) ON CONFLICT (cliente_id, anio_mes) DO UPDATE SET estado = 'PENDIENTE' RETURNING id`, [clienteId, u.id]);
    const dek = randomBytes(32);
    await q(`DELETE FROM credencial_sire WHERE cliente_id = $1`, [clienteId]);
    await q(`INSERT INTO credencial_sire (cliente_id, valores_cifrados, clave_datos_cifrada, registrada_por) VALUES ($1, $2, $3, $4)`,
      [clienteId, cifrar(Buffer.from(JSON.stringify(CREDENCIAL)), dek), cifrar(dek, kek), u.id]);
    await q(`UPDATE lote_ingesta SET estado = 'DESCARTADO' WHERE cliente_id = $1 AND estado IN ('EN_PROCESO', 'DESCARGADO', 'PREVIA')`, [clienteId]);
    const [lote] = await q(`INSERT INTO lote_ingesta (cliente_id, periodo_id, registro, origen, estado, usuario_id) VALUES ($1, $2, 'COMPRA', 'API', 'EN_PROCESO', $3) RETURNING id`, [clienteId, p.id, u.id]);

    await descargarSire(worker, kek, cliente(), lote.id);

    const [l] = await q(`SELECT estado, num_ticket, nombre_archivo, mensaje FROM lote_ingesta WHERE id = $1`, [lote.id]);
    assert.equal(l.estado, 'DESCARGADO');
    assert.equal(l.num_ticket, '20260900000123');
    const [a] = await q(`SELECT contenido_cifrado FROM lote_archivo WHERE lote_id = $1`, [lote.id]);
    assert.ok(!a.contenido_cifrado.toString('latin1').includes('propuesta.txt'));
    const [cr] = await q(`SELECT resultado_ultimo_uso FROM credencial_sire WHERE cliente_id = $1`, [clienteId]);
    assert.equal(cr.resultado_ultimo_uso, 'OK');
    const eventos = await q(`SELECT evento, detalle::text AS d FROM bitacora WHERE detalle->>'lote' = $1 ORDER BY id`, [lote.id]);
    assert.deepEqual(eventos.map((e) => e.evento), ['USO_CREDENCIAL', 'DESCARGA_SIRE_RECIBIDA']);
    assert.ok(eventos.every((e) => !e.d.includes(CREDENCIAL.clave_sol) && !e.d.includes('token-demo')));

    // Con SIRE caído el lote queda FALLIDO con el mensaje para usar el archivo.
    Object.assign(sim, { propuestaEstado: 503 });
    const [lote2] = await q(`INSERT INTO lote_ingesta (cliente_id, periodo_id, registro, origen, estado, usuario_id) VALUES ($1, $2, 'VENTA', 'API', 'EN_PROCESO', $3) RETURNING id`, [clienteId, p.id, u.id]);
    await descargarSire(worker, kek, cliente(), lote2.id);
    const [l2] = await q(`SELECT estado, mensaje FROM lote_ingesta WHERE id = $1`, [lote2.id]);
    assert.deepEqual(l2, { estado: 'FALLIDO', mensaje: MENSAJE_SIRE_CAIDO });
  } finally {
    await migracion.end();
    await worker.end();
  }
});

test('la cola que crea el worker la puede usar la API (falla vista en Render el 19/11)', { skip: !process.env.TEST_WORKER_DATABASE_URL }, async () => {
  const esquema = `cola_prueba_${Date.now()}`;
  const urlWorker = new URL(process.env.TEST_WORKER_DATABASE_URL!);
  urlWorker.searchParams.set('options', '-c role=rer_app');
  const delWorker = new PgBoss({ connectionString: urlWorker.toString(), schema: esquema, max: 1, supervise: false, schedule: false });
  const deLaApi = new PgBoss({ connectionString: process.env.TEST_DATABASE_URL!, schema: esquema, max: 1, supervise: false, schedule: false });
  const api = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  try {
    await delWorker.start();
    await delWorker.createQueue('descargar-sire');
    await deLaApi.start();
    assert.ok(await deLaApi.send('descargar-sire', { loteId: 'x' }));
  } finally {
    await delWorker.stop({ graceful: false });
    await deLaApi.stop({ graceful: false });
    await api.query(`DROP SCHEMA IF EXISTS ${esquema} CASCADE`).catch(() => undefined);
    await api.end();
  }
});
