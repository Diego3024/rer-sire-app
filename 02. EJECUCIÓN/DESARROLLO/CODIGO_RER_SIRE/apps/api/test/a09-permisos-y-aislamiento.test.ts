// A09 · Matriz de permisos y separación de datos entre clientes (CP-02, CP-05, CP-27, CP-31).
import { INestApplication } from '@nestjs/common';
import { PERMISOS, Permiso, Rol, ROLES } from '@rer/compartido';
import { Client } from 'pg';
import { codigo, crearApp, crearEmpresa, crearUsuario, eventos, ingresar, sql } from './apoyo';

let app: INestApplication;

beforeAll(async () => {
  app = await crearApp();
});
afterAll(async () => {
  await app.close();
});

/** Rutas construidas hasta A10, con el permiso que exige cada una. */
function rutas(clienteId: string, usuarioId: string): Array<{ permiso: Permiso; metodo: 'get' | 'post' | 'put' | 'patch'; ruta: string; cuerpo?: object }> {
  return [
    { permiso: 'usuarios.ver', metodo: 'get', ruta: '/api/usuarios' },
    { permiso: 'usuarios.gestionar', metodo: 'post', ruta: '/api/usuarios', cuerpo: { nombre: 'Usuario Repetido', correo: 'x@prueba.test', roles: ['PRACTICANTE'] } },
    { permiso: 'usuarios.gestionar', metodo: 'patch', ruta: `/api/usuarios/${usuarioId}`, cuerpo: { nombre: 'Otro nombre' } },
    { permiso: 'usuarios.gestionar', metodo: 'put', ruta: `/api/usuarios/${usuarioId}/roles`, cuerpo: { roles: ['PRACTICANTE'] } },
    { permiso: 'empresas.gestionar', metodo: 'post', ruta: '/api/empresas', cuerpo: { ruc: '20999000038', razonSocial: 'EMPRESA DE PRUEBA S.A.C.' } },
    { permiso: 'empresas.gestionar', metodo: 'patch', ruta: `/api/empresas/${clienteId}`, cuerpo: { razonSocial: 'Y' } },
    { permiso: 'empresas.gestionar', metodo: 'post', ruta: `/api/empresas/${clienteId}/baja`, cuerpo: { fechaBaja: '2026-10-29', motivo: 'm' } },
    { permiso: 'empresas.gestionar', metodo: 'post', ruta: `/api/empresas/${clienteId}/reactivacion`, cuerpo: { motivo: 'm' } },
    { permiso: 'cartera.asignar', metodo: 'post', ruta: `/api/empresas/${clienteId}/asignaciones`, cuerpo: { usuarioId, tipo: 'APOYO', motivo: 'm' } },
    { permiso: 'credenciales.registrar', metodo: 'put', ruta: `/api/empresas/${clienteId}/credencial-sire`, cuerpo: { clientId: 'a', clientSecret: 'b', usuarioSol: 'c', claveSol: 'd', codigo: '123456' } },
    { permiso: 'periodo.crear', metodo: 'post', ruta: `/api/empresas/${clienteId}/periodos`, cuerpo: { anioMes: '202608' } },
  ];
}

describe('matriz de permisos', () => {
  it('pruebas negativas: cada rol sin el permiso recibe 403 y queda ACCION_DENEGADA', async () => {
    const dueno = await crearUsuario(['ADMINISTRADOR']);
    const sesiones = {} as Record<Rol, Awaited<ReturnType<typeof ingresar>> & { id: string }>;
    for (const rol of ROLES) {
      const u = await crearUsuario([rol]);
      sesiones[rol] = { ...(await ingresar(app, u)), id: u.id };
    }
    const empresa = await crearEmpresa(dueno.id, sesiones.PRACTICANTE.id);
    let revisadas = 0;
    for (const r of rutas(empresa.id, dueno.id)) {
      for (const rol of ROLES.filter((x) => !(PERMISOS[r.permiso] as readonly Rol[]).includes(x))) {
        const s = sesiones[rol];
        const res = await s.con(r.metodo, r.ruta).send(r.cuerpo ?? {});
        expect([res.status, rol, r.ruta]).toEqual([403, rol, r.ruta]);
        expect(res.body.mensaje).toBe('No tienes permiso para esta acción.');
        revisadas++;
      }
    }
    expect(revisadas).toBeGreaterThanOrEqual(15);
    const denegadas = await sql(`SELECT count(*)::int AS n FROM bitacora WHERE evento = 'ACCION_DENEGADA' AND usuario_id = ANY($1)`, [
      ROLES.map((r) => sesiones[r].id),
    ]);
    expect(denegadas[0].n).toBe(revisadas);
  });

  it('CP-02: un practicante que pide validar el periodo recibe 403 y queda ACCION_DENEGADA', async () => {
    const admin = await crearUsuario(['ADMINISTRADOR']);
    const p = await crearUsuario(['PRACTICANTE']);
    const empresa = await crearEmpresa(admin.id, p.id);
    await sql(`INSERT INTO periodo (cliente_id, anio_mes, estado, creado_por) VALUES ($1, '202609', 'EN_REVISION_HUMANA', $2)`, [empresa.id, admin.id]);
    const s = await ingresar(app, p);
    const r = await s.con('post', `/api/empresas/${empresa.id}/periodos/202609/transiciones`).send({ hacia: 'VALIDADO' });
    expect(r.status).toBe(403);
    const [ev] = await eventos(p.id, 'ACCION_DENEGADA');
    expect(ev.detalle).toMatchObject({ permiso: 'periodo.validar', cliente_pedido: empresa.id });
    const [fila] = await sql(`SELECT estado FROM periodo WHERE cliente_id = $1`, [empresa.id]);
    expect(fila.estado).toBe('EN_REVISION_HUMANA');
  });

  it('el Administrador solo lee los datos tributarios: no cambia estados de periodo', async () => {
    const admin = await crearUsuario(['ADMINISTRADOR']);
    const empresa = await crearEmpresa(admin.id);
    await sql(`INSERT INTO periodo (cliente_id, anio_mes, creado_por) VALUES ($1, '202609', $2)`, [empresa.id, admin.id]);
    const s = await ingresar(app, admin);
    expect((await s.con('get', `/api/empresas/${empresa.id}/periodos/202609`)).status).toBe(200);
    const r = await s.con('post', `/api/empresas/${empresa.id}/periodos/202609/transiciones`).send({ hacia: 'EN_REVISION_HUMANA' });
    expect(r.status).toBe(403);
  });

  it('CP-31: un practicante que intenta registrar credenciales SIRE recibe 403 y queda ACCION_DENEGADA', async () => {
    const admin = await crearUsuario(['ADMINISTRADOR']);
    const p = await crearUsuario(['PRACTICANTE']);
    const empresa = await crearEmpresa(admin.id, p.id);
    const s = await ingresar(app, p);
    const r = await s.con('put', `/api/empresas/${empresa.id}/credencial-sire`)
      .send({ clientId: 'id', clientSecret: 'secreto', usuarioSol: 'USUARIO1', claveSol: 'clave', codigo: '123456' });
    expect(r.status).toBe(403);
    const [ev] = await eventos(p.id, 'ACCION_DENEGADA');
    expect(ev.detalle.permiso).toBe('credenciales.registrar');
    expect(await sql('SELECT 1 FROM credencial_sire WHERE cliente_id = $1', [empresa.id])).toHaveLength(0);
  });
});

describe('separación de datos entre clientes', () => {
  it('CP-05: un practicante que pide un cliente no asignado recibe 403; con su contexto la base devuelve 0 filas', async () => {
    const admin = await crearUsuario(['ADMINISTRADOR']);
    const pA = await crearUsuario(['PRACTICANTE']);
    const pB = await crearUsuario(['PRACTICANTE']);
    const empresaA = await crearEmpresa(admin.id, pA.id);
    const empresaB = await crearEmpresa(admin.id, pB.id);
    for (const e of [empresaA, empresaB]) {
      const [per] = await sql(`INSERT INTO periodo (cliente_id, anio_mes, creado_por) VALUES ($1, '202609', $2) RETURNING id`, [e.id, admin.id]);
      await sql(`INSERT INTO historial_estado (cliente_id, periodo_id, estado_hacia, usuario_id) VALUES ($1, $2, 'PENDIENTE', $3)`, [e.id, per.id, admin.id]);
    }
    await sql(`INSERT INTO credencial_sire (cliente_id, valores_cifrados, clave_datos_cifrada, registrada_por) VALUES ($1, '\\x00', '\\x00', $2)`, [empresaB.id, admin.id]);
    const s = await ingresar(app, pA);
    for (const ruta of [`/api/empresas/${empresaB.id}`, `/api/empresas/${empresaB.id}/periodos/202609`, `/api/empresas/${empresaB.id}/credencial-sire`]) {
      const r = await s.con('get', ruta);
      expect(r.status).toBe(403);
      expect(r.body.mensaje).toBe('No tienes acceso a este cliente.');
    }
    const lista = await s.con('get', '/api/empresas?periodo=202609');
    expect(lista.body.map((e: { id: string }) => e.id)).toEqual([empresaA.id]);

    // Consulta directa a la base con el rol de la aplicación y el contexto de pA.
    const db = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await db.connect();
    try {
      await db.query('BEGIN');
      await db.query(`SELECT set_config('app.usuario_id', $1, true), set_config('app.clientes_permitidos', $2, true)`, [pA.id, `{${empresaA.id}}`]);
      for (const tabla of ['cliente', 'asignacion', 'periodo', 'historial_estado', 'credencial_sire']) {
        const columna = tabla === 'cliente' ? 'id' : 'cliente_id';
        const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${tabla} WHERE ${columna} = $1`, [empresaB.id]);
        expect([tabla, rows[0].n]).toEqual([tabla, 0]);
      }
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM bitacora WHERE usuario_id <> $1`, [pA.id]);
      expect(rows[0].n).toBe(0);
      await db.query('ROLLBACK');
      const sinContexto = await db.query('SELECT count(*)::int AS n FROM cliente');
      expect(sinContexto.rows[0].n).toBe(0);
    } finally {
      await db.end();
    }
  });

  it('CP-05: un identificador de cliente inventado o mal formado también responde 403', async () => {
    const p = await crearUsuario(['PRACTICANTE']);
    const s = await ingresar(app, p);
    expect((await s.con('get', '/api/empresas/00000000-0000-0000-0000-000000000000')).status).toBe(403);
    expect((await s.con('get', `/api/empresas/1%20OR%201=1`)).status).toBe(403);
  });

  it('CP-27: con apoyo temporal vigente hay acceso; al retirarlo, 403 de nuevo', async () => {
    const contador = await crearUsuario(['CONTADOR']);
    const pA = await crearUsuario(['PRACTICANTE']);
    const pB = await crearUsuario(['PRACTICANTE']);
    const empresaB = await crearEmpresa(contador.id, pB.id);
    const sA = await ingresar(app, pA);
    const sC = await ingresar(app, contador);
    expect((await sA.con('get', `/api/empresas/${empresaB.id}`)).status).toBe(403);

    const apoyo = await sC.con('post', `/api/empresas/${empresaB.id}/asignaciones`).send({ usuarioId: pA.id, tipo: 'APOYO', motivo: 'Vacaciones de la titular' });
    expect(apoyo.status).toBe(201);
    const ficha = await sA.con('get', `/api/empresas/${empresaB.id}`);
    expect(ficha.status).toBe(200);
    expect(ficha.body.apoyo.usuarioId).toBe(pA.id);

    const retiro = await sC.con('post', `/api/empresas/${empresaB.id}/asignaciones/${apoyo.body.id}/retiro`).send({ motivo: 'Volvió la titular' });
    expect(retiro.status).toBe(201);
    expect((await sA.con('get', `/api/empresas/${empresaB.id}`)).status).toBe(403);
    const asignaciones = await sql(`SELECT * FROM bitacora WHERE cliente_id = $1 AND categoria = 'ASIGNACION' ORDER BY id`, [empresaB.id]);
    expect(asignaciones.map((e) => e.evento)).toEqual(['ASIGNACION_CREADA', 'ASIGNACION_RETIRADA']);
    expect(asignaciones[1].detalle.motivo).toBe('Volvió la titular');
  });

  it('el practicante solo consulta en la bitácora sus propias acciones', async () => {
    const p = await crearUsuario(['PRACTICANTE']);
    const s = await ingresar(app, p);
    const r = await s.con('get', '/api/bitacora');
    expect(r.status).toBe(200);
    expect(r.body.length).toBeGreaterThan(0);
    const [propias] = await sql(`SELECT count(*)::int AS n FROM bitacora WHERE usuario_id = $1`, [p.id]);
    expect(r.body.length).toBe(propias.n);
    const [todas] = await sql(`SELECT count(*)::int AS n FROM bitacora`);
    expect(todas.n).toBeGreaterThan(propias.n);
  });

  it('el código de verificación del contador se exige de nuevo al registrar credenciales', async () => {
    const contador = await crearUsuario(['CONTADOR']);
    const empresa = await crearEmpresa(contador.id);
    const s = await ingresar(app, contador);
    const r = await s.con('put', `/api/empresas/${empresa.id}/credencial-sire`)
      .send({ clientId: 'id', clientSecret: 'secreto', usuarioSol: 'USUARIO1', claveSol: 'clave', codigo: codigo(contador) === '000000' ? '111111' : '000000' });
    expect(r.status).toBe(403);
    expect(r.body.mensaje).toBe('El código de verificación no es correcto.');
  });
});
