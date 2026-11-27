// A09 · Autenticación y sesiones (casos CP-01, CP-03, CP-04, CP-06, CP-26 y extras del A09 §9).
import { INestApplication } from '@nestjs/common';
import { authenticator } from 'otplib';
import request from 'supertest';
import { CLAVE, codigo, correos, crearApp, crearEmpresa, crearUsuario, eventos, ingresar, sql } from './apoyo';

let app: INestApplication;
const http = () => request(app.getHttpServer());

beforeAll(async () => {
  app = await crearApp();
});
afterAll(async () => {
  await app.close();
});

describe('F-01 ingreso', () => {
  it('mensaje único sin revelar qué falló', async () => {
    const u = await crearUsuario(['PRACTICANTE']);
    const malClave = await http().post('/api/sesiones').send({ correo: u.correo, contrasena: 'otra-clave-123' });
    const noExiste = await http().post('/api/sesiones').send({ correo: 'nadie@prueba.test', contrasena: 'otra-clave-123' });
    expect(malClave.status).toBe(401);
    expect(noExiste.status).toBe(401);
    expect(malClave.body.mensaje).toBe('Correo o contraseña incorrectos.');
    expect(noExiste.body.mensaje).toBe(malClave.body.mensaje);
    expect(await eventos(u.id, 'LOGIN_FALLIDO')).toHaveLength(1);
  });

  it('CP-01: cada rol recibe solo sus permisos en GET /api/mi-cuenta', async () => {
    const casos: Array<[Parameters<typeof crearUsuario>[0], string[], string[]]> = [
      [['PRACTICANTE'], ['periodo.enviar', 'datos.obtener'], ['periodo.validar', 'usuarios.gestionar', 'credenciales.registrar']],
      [['CONTADOR'], ['periodo.validar', 'credenciales.registrar', 'usuarios.ver'], ['usuarios.gestionar', 'empresas.gestionar']],
      [['ADMINISTRADOR'], ['usuarios.gestionar', 'empresas.gestionar'], ['datos.obtener', 'periodo.validar']],
    ];
    for (const [roles, tiene, noTiene] of casos) {
      const s = await ingresar(app, await crearUsuario(roles));
      const r = await s.con('get', '/api/mi-cuenta');
      expect(r.status).toBe(200);
      expect(r.body.roles).toEqual(roles);
      for (const p of tiene) expect(r.body.permisos).toContain(p);
      for (const p of noTiene) expect(r.body.permisos).not.toContain(p);
    }
  });
});

describe('F-02 segundo factor', () => {
  it('CP-04: un Contador sin código de verificación no obtiene token de acceso', async () => {
    const u = await crearUsuario(['CONTADOR']);
    const r = await http().post('/api/sesiones').send({ correo: u.correo, contrasena: CLAVE });
    expect(r.status).toBe(200);
    expect(r.body.paso).toBe('SEGUNDO_FACTOR');
    expect(r.body.tokenAcceso).toBeUndefined();
    const conParcial = await http().get('/api/mi-cuenta').set('Authorization', `Bearer ${r.body.tokenParcial}`);
    expect(conParcial.status).toBe(401);
    const malo = await http().post('/api/sesiones/segundo-factor').send({ tokenParcial: r.body.tokenParcial, codigo: '000000' });
    expect(malo.status).toBe(401);
    expect(await eventos(u.id, 'SEGUNDO_FACTOR_FALLIDO')).toHaveLength(1);
    const bueno = await http().post('/api/sesiones/segundo-factor').send({ tokenParcial: r.body.tokenParcial, codigo: codigo(u) });
    expect(bueno.body.paso).toBe('LISTO');
  });

  it('el Administrador sin código activado debe activarlo antes de entrar', async () => {
    const u = await crearUsuario(['ADMINISTRADOR'], { totp: false });
    const r = await http().post('/api/sesiones').send({ correo: u.correo, contrasena: CLAVE });
    expect(r.body.paso).toBe('ACTIVAR_SEGUNDO_FACTOR');
    const qr = await http().post('/api/sesiones/segundo-factor/activacion').send({ tokenParcial: r.body.tokenParcial });
    expect(qr.body.qr).toMatch(/^data:image\/png;base64,/);
    const listo = await http().post('/api/sesiones/segundo-factor')
      .send({ tokenParcial: r.body.tokenParcial, codigo: authenticator.generate(qr.body.secreto) });
    expect(listo.body.paso).toBe('LISTO');
    expect(listo.body.cuenta.totpActivo).toBe(true);
    expect(await eventos(u.id, 'SEGUNDO_FACTOR_ACTIVADO')).toHaveLength(1);
  });

  it('el practicante puede activarlo de forma opcional desde Mi cuenta', async () => {
    const u = await crearUsuario(['PRACTICANTE']);
    const s = await ingresar(app, u);
    const qr = await s.con('post', '/api/mi-cuenta/segundo-factor');
    const ok = await s.con('post', '/api/mi-cuenta/segundo-factor/confirmacion').send({ codigo: authenticator.generate(qr.body.secreto) });
    expect(ok.status).toBe(200);
    const r = await http().post('/api/sesiones').send({ correo: u.correo, contrasena: CLAVE });
    expect(r.body.paso).toBe('SEGUNDO_FACTOR');
  });
});

describe('F-03 bloqueo', () => {
  it('CP-03: 5 contraseñas incorrectas bloquean 15 minutos; el sexto intento correcto también se rechaza', async () => {
    const u = await crearUsuario(['PRACTICANTE']);
    for (let i = 0; i < 5; i++) {
      const r = await http().post('/api/sesiones').send({ correo: u.correo, contrasena: `incorrecta-${i}-xx` });
      expect(r.status).toBe(401);
    }
    const sexto = await http().post('/api/sesiones').send({ correo: u.correo, contrasena: CLAVE });
    expect(sexto.status).toBe(423);
    expect(sexto.body.tokenAcceso).toBeUndefined();
    const [bloqueo] = await eventos(u.id, 'CUENTA_BLOQUEADA');
    expect(bloqueo).toBeDefined();
    const [fila] = await sql(`SELECT bloqueado_hasta - now() > interval '14 minutes' AS ok FROM usuario WHERE id = $1`, [u.id]);
    expect(fila.ok).toBe(true);
  });
});

describe('F-04 primer ingreso', () => {
  it('la contraseña temporal obliga a crear una nueva que cumpla las reglas', async () => {
    const u = await crearUsuario(['PRACTICANTE'], { temporal: true });
    const r = await http().post('/api/sesiones').send({ correo: u.correo, contrasena: CLAVE });
    expect(r.body.paso).toBe('CAMBIAR_CONTRASENA');
    const corta = await http().post('/api/sesiones/primera-contrasena').send({ tokenParcial: r.body.tokenParcial, nueva: 'corta' });
    expect(corta.status).toBe(400);
    const comun = await http().post('/api/sesiones/primera-contrasena').send({ tokenParcial: r.body.tokenParcial, nueva: '1234567890' });
    expect(comun.status).toBe(400);
    const igual = await http().post('/api/sesiones/primera-contrasena').send({ tokenParcial: r.body.tokenParcial, nueva: CLAVE });
    expect(igual.status).toBe(400);
    const ok = await http().post('/api/sesiones/primera-contrasena').send({ tokenParcial: r.body.tokenParcial, nueva: 'Mi-Nueva.Clave-77' });
    expect(ok.body.paso).toBe('LISTO');
    const [fila] = await sql('SELECT debe_cambiar_contrasena FROM usuario WHERE id = $1', [u.id]);
    expect(fila.debe_cambiar_contrasena).toBe(false);
  });
});

describe('F-05 recuperación', () => {
  it('responde igual exista o no el correo; el enlace sirve una sola vez', async () => {
    const u = await crearUsuario(['PRACTICANTE']);
    const otra = await ingresar(app, u);
    const existe = await http().post('/api/contrasenas/recuperacion').send({ correo: u.correo });
    const noExiste = await http().post('/api/contrasenas/recuperacion').send({ correo: 'nadie@prueba.test' });
    expect(existe.status).toBe(202);
    expect(noExiste.status).toBe(202);
    expect(existe.body).toEqual(noExiste.body);
    const mensaje = correos.filter((m) => m.para === u.correo).pop()!;
    const token = /token=([\w-]+)/.exec(mensaje.texto)![1];
    const ok = await http().post('/api/contrasenas/restablecer').send({ token, nueva: 'Recuperada.Clave-55' });
    expect(ok.status).toBe(200);
    const otraVez = await http().post('/api/contrasenas/restablecer').send({ token, nueva: 'Recuperada.Clave-66' });
    expect(otraVez.status).toBe(400);
    expect((await otra.con('get', '/api/mi-cuenta')).status).toBe(401);
    const [evento] = await eventos(u.id, 'RECUPERACION_SOLICITADA');
    expect(JSON.stringify(evento.detalle)).not.toContain(token);
  });

  it('el enlace vencido no sirve', async () => {
    const u = await crearUsuario(['PRACTICANTE']);
    await http().post('/api/contrasenas/recuperacion').send({ correo: u.correo });
    const token = /token=([\w-]+)/.exec(correos.filter((m) => m.para === u.correo).pop()!.texto)![1];
    await sql(`UPDATE recuperacion_contrasena SET expira_en = now() - interval '1 minute' WHERE usuario_id = $1`, [u.id]);
    const r = await http().post('/api/contrasenas/restablecer').send({ token, nueva: 'Recuperada.Clave-55' });
    expect(r.status).toBe(400);
  });
});

describe('F-06 y F-07 sesiones', () => {
  it('cambiar la contraseña pide la actual y cierra las demás sesiones', async () => {
    const u = await crearUsuario(['PRACTICANTE']);
    const a = await ingresar(app, u);
    const b = await ingresar(app, u);
    const mal = await a.con('put', '/api/mi-cuenta/contrasena').send({ actual: 'no-es-la-clave', nueva: 'Otra.Clave-Nueva-1' });
    expect(mal.status).toBe(400);
    const ok = await a.con('put', '/api/mi-cuenta/contrasena').send({ actual: CLAVE, nueva: 'Otra.Clave-Nueva-1' });
    expect(ok.status).toBe(200);
    expect((await a.con('get', '/api/mi-cuenta')).status).toBe(200);
    expect((await b.con('get', '/api/mi-cuenta')).status).toBe(401);
  });

  it('cerrar sesión revoca el token de refresco', async () => {
    const s = await ingresar(app, await crearUsuario(['PRACTICANTE']));
    expect((await s.agente.post('/api/sesiones/refrescar')).status).toBe(200);
    const nuevo = await s.agente.post('/api/sesiones/refrescar');
    expect(nuevo.status).toBe(200);
    await s.agente.delete('/api/sesiones/actual').set('Authorization', `Bearer ${nuevo.body.tokenAcceso}`).expect(204);
    expect((await s.agente.post('/api/sesiones/refrescar')).status).toBe(401);
  });

  it('30 minutos sin actividad cierran la sesión', async () => {
    const u = await crearUsuario(['PRACTICANTE']);
    const s = await ingresar(app, u);
    await sql(`UPDATE sesion SET ultimo_uso = now() - interval '31 minutes' WHERE usuario_id = $1`, [u.id]);
    expect((await s.con('get', '/api/mi-cuenta')).status).toBe(401);
    expect(await eventos(u.id, 'SESION_VENCIDA')).toHaveLength(1);
    expect((await s.agente.post('/api/sesiones/refrescar')).status).toBe(401);
  });

  it('extra: un token de refresco reutilizado cierra todas las sesiones del usuario', async () => {
    const u = await crearUsuario(['PRACTICANTE']);
    const s = await ingresar(app, u);
    const otra = await ingresar(app, u);
    const cookieVieja = s.cookie;
    expect((await s.agente.post('/api/sesiones/refrescar')).status).toBe(200);
    const reuso = await http().post('/api/sesiones/refrescar').set('Cookie', cookieVieja);
    expect(reuso.status).toBe(401);
    expect(await eventos(u.id, 'REFRESCO_REUTILIZADO')).toHaveLength(1);
    expect((await otra.con('get', '/api/mi-cuenta')).status).toBe(401);
    expect((await s.agente.post('/api/sesiones/refrescar')).status).toBe(401);
  });

  it('extra: un usuario desactivado con sesión abierta recibe 401 en la siguiente petición', async () => {
    const admin = await ingresar(app, await crearUsuario(['ADMINISTRADOR']));
    const u = await crearUsuario(['PRACTICANTE']);
    const s = await ingresar(app, u);
    expect((await s.con('get', '/api/mi-cuenta')).status).toBe(200);
    const r = await admin.con('patch', `/api/usuarios/${u.id}`).send({ estado: 'INACTIVO' });
    expect(r.status).toBe(200);
    expect((await s.con('get', '/api/mi-cuenta')).status).toBe(401);
    const ingreso = await http().post('/api/sesiones').send({ correo: u.correo, contrasena: CLAVE });
    expect(ingreso.status).toBe(401);
  });
});

describe('CP-06 sin secretos en respuestas ni bitácora', () => {
  it('las respuestas y la bitácora no muestran contraseñas, hashes, tokens ni secretos', async () => {
    const u = await crearUsuario(['CONTADOR', 'ADMINISTRADOR']);
    const s = await ingresar(app, u);
    const respuestas = [
      await s.con('get', '/api/mi-cuenta'),
      await s.con('get', '/api/usuarios'),
      await s.con('get', '/api/bitacora'),
    ];
    const texto = JSON.stringify(respuestas.map((r) => r.body));
    expect(texto).not.toContain(CLAVE);
    expect(texto).not.toContain('$argon2');
    expect(texto).not.toContain(u.secreto!);
    expect(texto).not.toMatch(/hash_contrasena|totp_secreto|refresco_hash/);
    const bitacora = JSON.stringify(await sql('SELECT detalle FROM bitacora'));
    expect(bitacora).not.toContain(CLAVE);
    expect(bitacora).not.toContain(s.token);
    expect(bitacora).not.toContain('$argon2');
  });
});

describe('F-08 a F-10 gestión de usuarios', () => {
  it('CP-26: un Contador-Administrador gestiona usuarios y valida periodos con el mismo ingreso', async () => {
    const javier = await crearUsuario(['CONTADOR', 'ADMINISTRADOR']);
    const s = await ingresar(app, javier);
    const nuevo = await s.con('post', '/api/usuarios').send({ nombre: 'Practicante Nueva', correo: `NUEVA${Date.now()}@Prueba.test`, roles: ['PRACTICANTE'] });
    expect(nuevo.status).toBe(201);
    expect(nuevo.body.contrasenaTemporal).toMatch(/^\w{4}-\w{4}-\w{4}$/);
    const [fila] = await sql('SELECT correo, debe_cambiar_contrasena FROM usuario WHERE id = $1', [nuevo.body.id]);
    expect(fila.correo).toBe(fila.correo.toLowerCase());
    expect(fila.debe_cambiar_contrasena).toBe(true);
    expect(await eventos(javier.id, 'USUARIO_CREADO')).toHaveLength(1);
    expect(await eventos(javier.id, 'ROL_ASIGNADO')).toHaveLength(1);

    const empresa = await crearEmpresa(javier.id);
    await sql(`INSERT INTO periodo (cliente_id, anio_mes, estado, creado_por) VALUES ($1, '202609', 'EN_REVISION_HUMANA', $2)`, [empresa.id, javier.id]);
    const validar = await s.con('post', `/api/empresas/${empresa.id}/periodos/202609/transiciones`).send({ hacia: 'VALIDADO' });
    expect(validar.status).toBe(201);
  });

  it('el correo duplicado se rechaza y los roles cambian con registro anterior y nuevo', async () => {
    const admin = await crearUsuario(['ADMINISTRADOR']);
    const s = await ingresar(app, admin);
    const otro = await crearUsuario(['PRACTICANTE']);
    expect((await s.con('post', '/api/usuarios').send({ nombre: 'Usuario Repetido', correo: otro.correo, roles: ['PRACTICANTE'] })).status).toBe(409);
    const r = await s.con('put', `/api/usuarios/${otro.id}/roles`).send({ roles: ['CONTADOR'] });
    expect(r.status).toBe(200);
    const [quitado] = await eventos(admin.id, 'ROL_QUITADO');
    expect(quitado.detalle).toMatchObject({ usuario: otro.id, rol: 'PRACTICANTE', anterior: ['PRACTICANTE'], nuevo: ['CONTADOR'] });
  });

  it('rechaza nombres repetidos al crear y editar sin distinguir mayúsculas ni espacios', async () => {
    const admin = await crearUsuario(['ADMINISTRADOR']);
    const sesion = await ingresar(app, admin);
    const nuevo = await sesion.con('post', '/api/usuarios').send({
      nombre: 'Nombre Único De Prueba', correo: `nombre${Date.now()}@prueba.test`, roles: ['PRACTICANTE'],
    });
    expect(nuevo.status).toBe(201);
    const duplicado = await sesion.con('post', '/api/usuarios').send({
      nombre: '  NOMBRE   ÚNICO de prueba  ', correo: `otro${Date.now()}@prueba.test`, roles: ['PRACTICANTE'],
    });
    expect(duplicado.status).toBe(409);
    expect(duplicado.body.mensaje).toMatch(/nombre/);
    const otro = await crearUsuario(['PRACTICANTE']);
    const edicion = await sesion.con('patch', `/api/usuarios/${otro.id}`).send({ nombre: 'nombre único de prueba' });
    expect(edicion.status).toBe(409);
    expect(edicion.body.mensaje).toMatch(/nombre/);
    const mismo = await sesion.con('patch', `/api/usuarios/${nuevo.body.id}`).send({ nombre: 'NOMBRE ÚNICO DE PRUEBA' });
    expect(mismo.status).toBe(200);
    const concurrentes = await Promise.all(['a', 'b'].map((sufijo) =>
      sesion.con('post', '/api/usuarios').send({
        nombre: 'Nombre concurrente', correo: `simultaneo-${sufijo}@prueba.test`, roles: ['PRACTICANTE'],
      })));
    expect(concurrentes.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('no se desactiva a quien tiene cartera vigente ni a uno mismo', async () => {
    const admin = await crearUsuario(['ADMINISTRADOR']);
    const s = await ingresar(app, admin);
    const practicante = await crearUsuario(['PRACTICANTE']);
    await crearEmpresa(admin.id, practicante.id);
    const r = await s.con('patch', `/api/usuarios/${practicante.id}`).send({ estado: 'INACTIVO' });
    expect(r.status).toBe(409);
    expect(r.body.mensaje).toMatch(/reasigna su cartera/);
    expect((await s.con('patch', `/api/usuarios/${admin.id}`).send({ estado: 'INACTIVO' })).status).toBe(409);
  });
});
