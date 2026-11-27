// A10 · Cartera de clientes y periodos (RF-02, RF-03, RF-16, RF-19, RF-20, RF-21, RS-02; HU-02 y HU-19).
import { INestApplication } from '@nestjs/common';
import { codigo, crearApp, crearEmpresa, crearUsuario, ingresar, rucAleatorio, sql } from './apoyo';

let app: INestApplication;
let admin: Awaited<ReturnType<typeof ingresar>>;
let contador: Awaited<ReturnType<typeof ingresar>>;
let contadorUsuario: Awaited<ReturnType<typeof crearUsuario>>;
let adminId: string;

beforeAll(async () => {
  app = await crearApp();
  const a = await crearUsuario(['ADMINISTRADOR']);
  adminId = a.id;
  admin = await ingresar(app, a);
  contadorUsuario = await crearUsuario(['CONTADOR']);
  contador = await ingresar(app, contadorUsuario);
});
afterAll(async () => {
  await app.close();
});

describe('empresas (RF-02, RF-20)', () => {
  it('registra una empresa RER con RUC válido y la deja en la bitácora', async () => {
    const ruc = rucAleatorio();
    const r = await admin.con('post', '/api/empresas').send({ ruc, razonSocial: 'NUEVA EMPRESA DEMO S.A.C.', domicilioFiscal: 'Av. Lima 123' });
    expect(r.status).toBe(201);
    const [fila] = await sql('SELECT regimen, estado, ultimo_digito_ruc FROM cliente WHERE id = $1', [r.body.id]);
    expect(fila).toEqual({ regimen: 'RER', estado: 'ACTIVO', ultimo_digito_ruc: Number(ruc[10]) });
    const [ev] = await sql(`SELECT detalle FROM bitacora WHERE cliente_id = $1 AND evento = 'EMPRESA_REGISTRADA'`, [r.body.id]);
    expect(ev.detalle.ruc).toBe(ruc);
  });

  it('rechaza un RUC con dígito verificador inválido y un RUC repetido', async () => {
    const invalido = await admin.con('post', '/api/empresas').send({ ruc: '20999000034', razonSocial: 'EMPRESA DE PRUEBA S.A.C.' });
    expect(invalido.status).toBe(400);
    expect(invalido.body.errores[0].campo).toBe('ruc');
    const e = await crearEmpresa(adminId);
    const repetido = await admin.con('post', '/api/empresas').send({ ruc: e.ruc, razonSocial: 'EMPRESA DE PRUEBA S.A.C.' });
    expect(repetido.status).toBe(409);
  });

  it('la base también rechaza un RUC inválido aunque se salte la API', async () => {
    await expect(sql(`INSERT INTO cliente (ruc, razon_social, creado_por) VALUES ('20999000022', 'X', $1)`, [adminId])).rejects.toThrow(/check/i);
  });

  it('edita la razón social con valor anterior y nuevo en la bitácora', async () => {
    const e = await crearEmpresa(adminId);
    const r = await admin.con('patch', `/api/empresas/${e.id}`).send({ razonSocial: 'NOMBRE CORREGIDO S.A.C.' });
    expect(r.status).toBe(200);
    const [ev] = await sql(`SELECT detalle FROM bitacora WHERE cliente_id = $1 AND evento = 'EMPRESA_EDITADA'`, [e.id]);
    expect(ev.detalle).toMatchObject({ campo: 'razon_social', nuevo: 'NOMBRE CORREGIDO S.A.C.' });
  });

  it('la baja conserva el historial, retira asignaciones y elimina la credencial; se puede reactivar', async () => {
    const p = await crearUsuario(['PRACTICANTE']);
    const e = await crearEmpresa(adminId, p.id);
    const cred = await contador.con('put', `/api/empresas/${e.id}/credencial-sire`)
      .send({ clientId: 'cid', clientSecret: 'csecret', usuarioSol: 'USUARIO1', claveSol: 'clave-sol', codigo: codigo(contadorUsuario) });
    expect(cred.status).toBe(200);
    await contador.con('post', `/api/empresas/${e.id}/periodos`).send({ anioMes: '202609' }).expect(201);

    const baja = await admin.con('post', `/api/empresas/${e.id}/baja`).send({ fechaBaja: '2026-10-29', motivo: 'Dejó de ser cliente del estudio' });
    expect(baja.status).toBe(201);
    expect(await sql('SELECT 1 FROM asignacion WHERE cliente_id = $1 AND vigente_hasta IS NULL', [e.id])).toHaveLength(0);
    expect(await sql('SELECT 1 FROM credencial_sire WHERE cliente_id = $1', [e.id])).toHaveLength(0);
    expect(await sql('SELECT 1 FROM periodo WHERE cliente_id = $1', [e.id])).toHaveLength(1);

    const activas = await admin.con('get', '/api/empresas');
    expect(activas.body.some((x: { id: string }) => x.id === e.id)).toBe(false);
    const bajas = await admin.con('get', `/api/empresas?estado=BAJA&buscar=${e.ruc}`);
    expect(bajas.body.map((x: { id: string }) => x.id)).toEqual([e.id]);
    const ficha = await contador.con('get', `/api/empresas/${e.id}`);
    expect(ficha.body.estado).toBe('BAJA');
    expect(ficha.body.asignaciones[0].motivoFin).toBe('Baja de la empresa');
    expect(ficha.body.periodos).toHaveLength(1);

    const sp = await ingresar(app, p);
    expect((await sp.con('get', `/api/empresas/${e.id}`)).status).toBe(403);
    expect((await contador.con('post', `/api/empresas/${e.id}/periodos`).send({ anioMes: '202608' })).status).toBe(409);

    const reactivar = await admin.con('post', `/api/empresas/${e.id}/reactivacion`).send({ motivo: 'Volvió a contratar el servicio' });
    expect(reactivar.status).toBe(201);
    const eventos = await sql(`SELECT evento FROM bitacora WHERE cliente_id = $1 AND categoria = 'EMPRESA' ORDER BY id`, [e.id]);
    expect(eventos.map((x) => x.evento)).toEqual(['EMPRESA_BAJA', 'EMPRESA_REACTIVADA']);
    expect(await sql(`SELECT 1 FROM bitacora WHERE cliente_id = $1 AND evento = 'CREDENCIAL_ELIMINADA'`, [e.id])).toHaveLength(1);
  });

  it('la base no permite borrar una empresa: solo darla de baja', async () => {
    const e = await crearEmpresa(adminId);
    const { Client } = await import('pg');
    const db = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await db.connect();
    try {
      await expect(db.query('DELETE FROM cliente WHERE id = $1', [e.id])).rejects.toThrow(/permission denied/);
    } finally {
      await db.end();
    }
  });
});

describe('cartera: titular y apoyo temporal (RF-19)', () => {
  it('asigna titular, cambia de titular y conserva el historial con motivo', async () => {
    const [p1, p2] = [await crearUsuario(['PRACTICANTE']), await crearUsuario(['PRACTICANTE'])];
    const e = await crearEmpresa(adminId);
    await contador.con('post', `/api/empresas/${e.id}/asignaciones`).send({ usuarioId: p1.id, tipo: 'TITULAR', motivo: 'Inicio' }).expect(201);
    await contador.con('post', `/api/empresas/${e.id}/asignaciones`).send({ usuarioId: p2.id, tipo: 'TITULAR', motivo: 'Redistribución de cartera' }).expect(201);
    const ficha = await contador.con('get', `/api/empresas/${e.id}`);
    expect(ficha.body.titular.usuarioId).toBe(p2.id);
    const historial = ficha.body.asignaciones;
    expect(historial).toHaveLength(2);
    expect(historial[1].motivoFin).toBe('Cambio de titular: Redistribución de cartera');
  });

  it('el titular debe ser practicante; el apoyo puede ser el contador; solo un apoyo a la vez', async () => {
    const p = await crearUsuario(['PRACTICANTE']);
    const p2 = await crearUsuario(['PRACTICANTE']);
    const e = await crearEmpresa(adminId, p.id);
    const titularContador = await contador.con('post', `/api/empresas/${e.id}/asignaciones`).send({ usuarioId: contadorUsuario.id, tipo: 'TITULAR', motivo: 'Cambio de cartera' });
    expect(titularContador.status).toBe(409);
    const apoyo = await contador.con('post', `/api/empresas/${e.id}/asignaciones`).send({ usuarioId: contadorUsuario.id, tipo: 'APOYO', motivo: 'Cierre de mes' });
    expect(apoyo.status).toBe(201);
    const segundo = await contador.con('post', `/api/empresas/${e.id}/asignaciones`).send({ usuarioId: p2.id, tipo: 'APOYO', motivo: 'Cambio de cartera' });
    expect(segundo.status).toBe(409);
    const titularComoApoyo = await contador.con('post', `/api/empresas/${e.id}/asignaciones`).send({ usuarioId: p.id, tipo: 'APOYO', motivo: 'Cambio de cartera' });
    expect(titularComoApoyo.status).toBe(409);
  });

  it('si el titular no vuelve, el apoyo pasa a titular', async () => {
    const p1 = await crearUsuario(['PRACTICANTE']);
    const p2 = await crearUsuario(['PRACTICANTE']);
    const e = await crearEmpresa(adminId, p1.id);
    const apoyo = await contador.con('post', `/api/empresas/${e.id}/asignaciones`).send({ usuarioId: p2.id, tipo: 'APOYO', motivo: 'Licencia de la titular' });
    const r = await contador.con('post', `/api/empresas/${e.id}/asignaciones/${apoyo.body.id}/promocion`).send({ motivo: 'La titular terminó sus prácticas' });
    expect(r.status).toBe(201);
    const ficha = await contador.con('get', `/api/empresas/${e.id}`);
    expect(ficha.body.titular.usuarioId).toBe(p2.id);
    expect(ficha.body.apoyo).toBeNull();
    const vigentes = await sql('SELECT usuario_id, tipo FROM asignacion WHERE cliente_id = $1 AND vigente_hasta IS NULL', [e.id]);
    expect(vigentes).toEqual([{ usuario_id: p2.id, tipo: 'TITULAR' }]);
  });

  it('el practicante solo ve sus empresas en la lista', async () => {
    const p = await crearUsuario(['PRACTICANTE']);
    const mia = await crearEmpresa(adminId, p.id);
    await crearEmpresa(adminId);
    const s = await ingresar(app, p);
    const r = await s.con('get', '/api/empresas');
    expect(r.body.map((x: { id: string }) => x.id)).toEqual([mia.id]);
  });
});

describe('credenciales SIRE (RS-02)', () => {
  it('se guardan cifradas, nunca se devuelven y el reemplazo queda en la bitácora', async () => {
    const e = await crearEmpresa(adminId);
    const datos = { clientId: 'client-id-demo', clientSecret: 'client-secret-demo', usuarioSol: 'USUARIO1', claveSol: 'clave-sol-demo' };
    await contador.con('put', `/api/empresas/${e.id}/credencial-sire`).send({ ...datos, codigo: codigo(contadorUsuario) }).expect(200);
    await contador.con('put', `/api/empresas/${e.id}/credencial-sire`).send({ ...datos, codigo: codigo(contadorUsuario) }).expect(200);
    const estado = await contador.con('get', `/api/empresas/${e.id}/credencial-sire`);
    expect(estado.body.configurada).toBe(true);
    const respuestas = JSON.stringify([estado.body, (await contador.con('get', `/api/empresas/${e.id}`)).body]);
    for (const valor of Object.values(datos)) expect(respuestas).not.toContain(valor);
    const [fila] = await sql('SELECT valores_cifrados, clave_datos_cifrada FROM credencial_sire WHERE cliente_id = $1', [e.id]);
    for (const valor of Object.values(datos)) expect(fila.valores_cifrados.toString('latin1')).not.toContain(valor);
    const eventos = await sql(`SELECT evento, detalle FROM bitacora WHERE cliente_id = $1 AND categoria = 'SEGURIDAD' ORDER BY id`, [e.id]);
    expect(eventos.map((x) => x.evento)).toEqual(['CREDENCIAL_REGISTRADA', 'CREDENCIAL_REEMPLAZADA']);
    expect(JSON.stringify(eventos)).not.toContain('clave-sol-demo');
  });

  it('«Probar conexión» pide credenciales registradas y respeta el acceso por cliente', async () => {
    const p = await crearUsuario(['PRACTICANTE']);
    const ajena = await crearEmpresa(adminId);
    const e = await crearEmpresa(adminId, p.id);
    const s = await ingresar(app, p);
    const sin = await s.con('post', `/api/empresas/${e.id}/credencial-sire/prueba`);
    expect(sin.status).toBe(409);
    expect(sin.body.mensaje).toMatch(/no tiene credenciales SIRE/);
    const otra = await s.con('post', `/api/empresas/${ajena.id}/credencial-sire/prueba`);
    expect(otra.status).toBe(403);
  });
});

describe('periodos (RF-03, RF-16, RF-21)', () => {
  it('crea el mes con el vencimiento del cronograma SUNAT según el último dígito del RUC', async () => {
    const p = await crearUsuario(['PRACTICANTE']);
    const e = await crearEmpresa(adminId, p.id);
    const s = await ingresar(app, p);
    expect((await s.con('post', `/api/empresas/${e.id}/periodos`).send({ anioMes: '202609' })).status).toBe(201);
    const esperado = await sql(`SELECT to_char(fecha, 'YYYY-MM-DD') AS f FROM cronograma_vencimiento WHERE anio_mes = '202609' AND ultimo_digito = $1`, [Number(e.ruc[10])]);
    const detalle = await s.con('get', `/api/empresas/${e.id}/periodos/202609`);
    expect(detalle.body.estado).toBe('PENDIENTE');
    expect(detalle.body.vencimiento).toBe(esperado[0].f);
    expect(detalle.body.historial).toEqual([expect.objectContaining({ desde: null, hacia: 'PENDIENTE' })]);
    expect((await s.con('post', `/api/empresas/${e.id}/periodos`).send({ anioMes: '202609' })).status).toBe(409);
    expect((await s.con('post', `/api/empresas/${e.id}/periodos`).send({ anioMes: '209912' })).status).toBe(400);
    expect((await s.con('post', `/api/empresas/${e.id}/periodos`).send({ anioMes: '202613' })).status).toBe(400);
  });

  it('vencimientos 2026 conocidos: setiembre con dígito 0 vence el 16/10 y con 9 el 23/10', async () => {
    const [d0] = await sql(`SELECT to_char(vencimiento_de('202609', 0::smallint), 'YYYY-MM-DD') AS f`);
    const [d9] = await sql(`SELECT to_char(vencimiento_de('202609', 9::smallint), 'YYYY-MM-DD') AS f`);
    expect([d0.f, d9.f]).toEqual(['2026-10-16', '2026-10-23']);
  });

  it('RF-21: el proceso del día 1 crea el mes de todas las empresas activas, una sola vez y sin las dadas de baja', async () => {
    const activa = await crearEmpresa(adminId);
    const deBaja = await crearEmpresa(adminId);
    await sql(`UPDATE cliente SET estado = 'BAJA', fecha_baja = '2026-10-01', motivo_baja = 'Prueba' WHERE id = $1`, [deBaja.id]);
    const [mes] = await sql(`SELECT periodo_a_abrir('2026-11-01') AS m`);
    expect(mes.m).toBe('202610');
    const [primera] = await sql(`SELECT crear_periodos_del_mes('202610') AS n`);
    const [segunda] = await sql(`SELECT crear_periodos_del_mes('202610') AS n`);
    expect(primera.n).toBeGreaterThan(0);
    expect(segunda.n).toBe(0);
    const [p] = await sql(`SELECT estado, creado_por_sistema, fecha_vencimiento IS NOT NULL AS con_vencimiento FROM periodo WHERE cliente_id = $1 AND anio_mes = '202610'`, [activa.id]);
    expect(p).toEqual({ estado: 'PENDIENTE', creado_por_sistema: true, con_vencimiento: true });
    expect(await sql(`SELECT 1 FROM periodo WHERE cliente_id = $1`, [deBaja.id])).toHaveLength(0);
    const [ev] = await sql(`SELECT usuario_id, detalle FROM bitacora WHERE cliente_id = $1 AND evento = 'PERIODO_CREADO'`, [activa.id]);
    expect(ev).toEqual({ usuario_id: null, detalle: { anio_mes: '202610', automatico: true } });
  });

  it('RF-16: recorre los estados con motivo obligatorio al devolver y al reabrir', async () => {
    const p = await crearUsuario(['PRACTICANTE']);
    const e = await crearEmpresa(adminId, p.id);
    const s = await ingresar(app, p);
    await s.con('post', `/api/empresas/${e.id}/periodos`).send({ anioMes: '202609' }).expect(201);
    const ruta = `/api/empresas/${e.id}/periodos/202609/transiciones`;
    expect((await s.con('post', ruta).send({ hacia: 'VALIDADO' })).status).toBe(409);
    await s.con('post', ruta).send({ hacia: 'EN_REVISION_HUMANA' }).expect(201);
    expect((await contador.con('post', ruta).send({ hacia: 'PROCESADO_CON_OBSERVACIONES' })).status).toBe(400);
    await contador.con('post', ruta).send({ hacia: 'PROCESADO_CON_OBSERVACIONES', motivo: 'Falta revisar dos facturas' }).expect(201);
    await s.con('post', ruta).send({ hacia: 'EN_REVISION_HUMANA' }).expect(201);
    await contador.con('post', ruta).send({ hacia: 'VALIDADO' }).expect(201);
    await contador.con('post', ruta).send({ hacia: 'DECLARADO', numeroOrden: '1234567890' }).expect(201);
    expect((await contador.con('post', ruta).send({ hacia: 'EN_REVISION_HUMANA' })).status).toBe(400);
    await contador.con('post', ruta).send({ hacia: 'EN_REVISION_HUMANA', motivo: 'Rectificatoria' }).expect(201);

    const detalle = await contador.con('get', `/api/empresas/${e.id}/periodos/202609`);
    expect(detalle.body.numeroOrden).toBe('1234567890');
    expect(detalle.body.historial.map((h: { hacia: string }) => h.hacia)).toEqual([
      'PENDIENTE', 'EN_REVISION_HUMANA', 'PROCESADO_CON_OBSERVACIONES', 'EN_REVISION_HUMANA', 'VALIDADO', 'DECLARADO', 'EN_REVISION_HUMANA',
    ]);
    expect(detalle.body.historial[2].motivo).toBe('Falta revisar dos facturas');
    const estados = await sql(`SELECT count(*)::int AS n FROM bitacora WHERE cliente_id = $1 AND evento = 'PERIODO_ESTADO_CAMBIADO'`, [e.id]);
    expect(estados[0].n).toBe(6);
  });

  it('la lista muestra el estado y el vencimiento del periodo elegido en la barra superior', async () => {
    const p = await crearUsuario(['PRACTICANTE']);
    const e = await crearEmpresa(adminId, p.id);
    const s = await ingresar(app, p);
    const antes = await s.con('get', '/api/empresas?periodo=202608');
    expect(antes.body[0].periodo).toBeNull();
    expect(antes.body[0].vencimiento).toBeTruthy();
    await s.con('post', `/api/empresas/${e.id}/periodos`).send({ anioMes: '202608' }).expect(201);
    const despues = await s.con('get', '/api/empresas?periodo=202608');
    expect(despues.body[0].periodo.estado).toBe('PENDIENTE');
    expect(despues.body[0].titular.usuarioId).toBe(p.id);
  });
});
