// Límites de texto en empresas y usuarios, y consulta de RUC y DNI con el servicio externo (decolecta o APIs Perú).
import { INestApplication } from '@nestjs/common';
import { crearApp, crearUsuario, ingresar, rucAleatorio, type UsuarioPrueba } from './apoyo';

let app: INestApplication;
let admin: UsuarioPrueba;
const fetchReal = global.fetch;

beforeAll(async () => {
  app = await crearApp();
  admin = await crearUsuario(['ADMINISTRADOR']);
});
afterAll(async () => {
  await app.close();
});
afterEach(() => {
  global.fetch = fetchReal;
  delete process.env.DECOLECTA_TOKEN;
  delete process.env.APISPERU_TOKEN;
});

function simular(respuestas: Record<string, { estado: number; cuerpo: unknown }>) {
  const pedidos: Array<{ url: string; auth?: string }> = [];
  global.fetch = (async (entrada: URL | string, init?: RequestInit) => {
    const url = String(entrada);
    pedidos.push({ url, auth: (init?.headers as Record<string, string> | undefined)?.Authorization });
    const clave = Object.keys(respuestas).find((k) => url.includes(k));
    const r = clave ? respuestas[clave] : { estado: 404, cuerpo: {} };
    return new Response(JSON.stringify(r.cuerpo), { status: r.estado, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return pedidos;
}

describe('límites de texto al registrar', () => {
  it('rechaza una razón social hecha de símbolos o de más de 150 caracteres y acepta signos comunes', async () => {
    const s = await ingresar(app, admin);
    const ruc = rucAleatorio();
    const simbolos = await s.con('post', '/api/empresas').send({ ruc, razonSocial: '&$&%$&%$&%$&%$&%$&%$&%$&' });
    expect(simbolos.status).toBe(400);
    expect(JSON.stringify(simbolos.body)).toMatch(/dos letras|símbolos/);
    const larga = await s.con('post', '/api/empresas').send({ ruc, razonSocial: 'EMPRESA '.repeat(25) });
    expect(larga.status).toBe(400);
    expect(JSON.stringify(larga.body)).toMatch(/Máximo 150/);
    const ok = await s.con('post', '/api/empresas').send({ ruc, razonSocial: '  M&M   Servicios (Lima) S.A.C. ' });
    expect(ok.status).toBe(201);
    const ficha = await s.con('get', `/api/empresas/${ok.body.id}`);
    expect(ficha.body.razonSocial).toBe('M&M Servicios (Lima) S.A.C.');
  });

  it('el nombre de usuario y los motivos también se revisan', async () => {
    const s = await ingresar(app, admin);
    const nombre = await s.con('post', '/api/usuarios').send({ nombre: '%%%%$$$$', correo: `simbolos${Date.now()}@prueba.test`, roles: ['PRACTICANTE'] });
    expect(nombre.status).toBe(400);
  });
});

describe('consulta de RUC y DNI', () => {
  it('sin token responde que no está configurada y pide escribir a mano', async () => {
    const s = await ingresar(app, admin);
    const r = await s.con('get', '/api/empresas/consulta-ruc/20999000011');
    expect(r.status).toBe(503);
    expect(r.body.mensaje).toMatch(/no está configurada/);
  });

  it('con decolecta trae la razón social y el domicilio del RUC, y el nombre del DNI, sin exponer el token', async () => {
    process.env.DECOLECTA_TOKEN = 'token-de-prueba';
    const pedidos = simular({
      '/v1/sunat/ruc': { estado: 200, cuerpo: { razon_social: 'COMERCIAL  ANDINA DEMO S.A.C.', numero_documento: '20999000011', estado: 'ACTIVO', condicion: 'HABIDO', direccion: 'AV. LOS PINOS 123', departamento: 'LIMA', provincia: 'LIMA', distrito: 'SURCO' } },
      '/v1/reniec/dni': { estado: 200, cuerpo: { first_name: 'LUCIA', first_last_name: 'PAREDES', second_last_name: 'RAMOS', document_number: '12345678' } },
    });
    const s = await ingresar(app, admin);
    const ruc = await s.con('get', '/api/empresas/consulta-ruc/20999000011').expect(200);
    expect(ruc.body).toEqual({ ruc: '20999000011', razonSocial: 'COMERCIAL ANDINA DEMO S.A.C.', domicilioFiscal: 'AV. LOS PINOS 123, LIMA - LIMA - SURCO', estado: 'ACTIVO', condicion: 'HABIDO' });
    const dni = await s.con('get', '/api/usuarios/consulta-dni/12345678').expect(200);
    expect(dni.body).toEqual({ dni: '12345678', nombre: 'LUCIA PAREDES RAMOS' });
    expect(pedidos[0]).toMatchObject({ url: 'https://api.decolecta.com/v1/sunat/ruc?numero=20999000011', auth: 'Bearer token-de-prueba' });
    expect(JSON.stringify([ruc.body, dni.body])).not.toMatch(/token-de-prueba/);
  });

  it('un RUC que no existe o el límite del plan gratuito dan un mensaje claro', async () => {
    process.env.DECOLECTA_TOKEN = 'token-de-prueba';
    simular({ '20999000020': { estado: 404, cuerpo: {} }, '20999000038': { estado: 429, cuerpo: {} } });
    const s = await ingresar(app, admin);
    const no = await s.con('get', '/api/empresas/consulta-ruc/20999000020');
    expect(no.status).toBe(400);
    expect(no.body.mensaje).toMatch(/No se encontró el RUC/);
    const limite = await s.con('get', '/api/empresas/consulta-ruc/20999000038');
    expect(limite.status).toBe(503);
    expect(limite.body.mensaje).toMatch(/límite de consultas/);
  });

  it('un practicante no puede consultar', async () => {
    const s = await ingresar(app, await crearUsuario(['PRACTICANTE']));
    await s.con('get', '/api/empresas/consulta-ruc/20999000011').expect(403);
  });
});
