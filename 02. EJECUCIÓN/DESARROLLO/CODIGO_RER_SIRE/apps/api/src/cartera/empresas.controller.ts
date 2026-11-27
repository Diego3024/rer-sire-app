import { BadGatewayException, BadRequestException, Body, Controller, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import {
  anioMes, esquemaAsignar, esquemaBaja, esquemaCrearEmpresa, esquemaCredencialSire, esquemaCrearPeriodo,
  esquemaEditarEmpresa, esquemaMotivo, esquemaTransicion, rucValido,
} from '@rer/compartido';
import { z } from 'zod';
import type { Contexto } from '../comun/db.service';
import { consultarApisPeru } from '../comun/apisperu';
import { Ctx, Origen, OrigenPeticion, RequierePermiso, Usuario, UsuarioActual } from '../comun/peticion';
import { IdValido } from '../comun/uuid.pipe';
import { Valida } from '../comun/zod.pipe';
import { AsignacionesService } from './asignaciones.service';
import { EmpresasService } from './empresas.service';
import { CredencialesService, PeriodosService } from './periodos.service';

const filtroLista = z.object({
  estado: z.enum(['ACTIVO', 'BAJA']).default('ACTIVO'),
  buscar: z.string().max(200).optional(),
  periodo: anioMes.optional(),
});
const motivo = new Valida(esquemaMotivo);

/** Toda ruta con :clienteId pasa por el paso 3 del A09 §5 (acceso al cliente) en el AccesoGuard. */
@Controller('empresas')
export class EmpresasController {
  constructor(
    private readonly empresas: EmpresasService,
    private readonly asignaciones: AsignacionesService,
    private readonly periodos: PeriodosService,
    private readonly credenciales: CredencialesService,
  ) {}

  @Get()
  @RequierePermiso('empresas.ver')
  listar(@Ctx() ctx: Contexto, @Query(new Valida(filtroLista)) filtro: z.infer<typeof filtroLista>) {
    return this.empresas.listar(ctx, filtro);
  }

  @Get('consulta-ruc/:ruc')
  @RequierePermiso('empresas.gestionar')
  async consultarRuc(@Param('ruc') ruc: string) {
    if (!rucValido(ruc)) throw new BadRequestException({ mensaje: 'El RUC no es válido.' });
    const contenido = await consultarApisPeru('ruc', ruc);
    const esquema = z.object({
      ruc: z.string(),
      razonSocial: z.string().trim().min(1).max(200),
      direccion: z.string().nullish(),
      departamento: z.string().nullish(),
      provincia: z.string().nullish(),
      distrito: z.string().nullish(),
      estado: z.string().nullish(),
      condicion: z.string().nullish(),
    }).safeParse(contenido);
    if (!esquema.success || esquema.data.ruc !== ruc) {
      throw new BadGatewayException({ mensaje: 'APIs Perú devolvió una respuesta no válida para el RUC.' });
    }
    const datos = esquema.data;
    const domicilio = [datos.direccion, [datos.departamento, datos.provincia, datos.distrito].filter(Boolean).join(' - ')].filter(Boolean).join(', ');
    return {
      ruc: datos.ruc,
      razonSocial: datos.razonSocial,
      domicilioFiscal: domicilio.trim(),
      estado: datos.estado ?? null,
      condicion: datos.condicion ?? null,
    };
  }

  @Post()
  @RequierePermiso('empresas.gestionar')
  registrar(@Ctx() ctx: Contexto, @Body(new Valida(esquemaCrearEmpresa)) d: z.infer<typeof esquemaCrearEmpresa>, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.empresas.registrar(ctx, d, u, o);
  }

  @Get(':clienteId')
  @RequierePermiso('empresas.ver')
  ficha(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string) {
    return this.empresas.ficha(ctx, clienteId);
  }

  @Patch(':clienteId')
  @RequierePermiso('empresas.gestionar')
  editar(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Body(new Valida(esquemaEditarEmpresa)) d: z.infer<typeof esquemaEditarEmpresa>, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.empresas.editar(ctx, clienteId, d, u, o);
  }

  @Post(':clienteId/baja')
  @RequierePermiso('empresas.gestionar')
  baja(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Body(new Valida(esquemaBaja)) d: z.infer<typeof esquemaBaja>, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.empresas.darDeBaja(ctx, clienteId, d.fechaBaja, d.motivo, u, o);
  }

  @Post(':clienteId/reactivacion')
  @RequierePermiso('empresas.gestionar')
  reactivar(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Body(motivo) d: { motivo: string }, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.empresas.reactivar(ctx, clienteId, d.motivo, u, o);
  }

  @Post(':clienteId/asignaciones')
  @RequierePermiso('cartera.asignar')
  asignar(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Body(new Valida(esquemaAsignar)) d: z.infer<typeof esquemaAsignar>, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.asignaciones.asignar(ctx, clienteId, d, u, o);
  }

  @Post(':clienteId/asignaciones/:asignacionId/retiro')
  @RequierePermiso('cartera.asignar')
  retirar(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('asignacionId', IdValido) asignacionId: string, @Body(motivo) d: { motivo: string }, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.asignaciones.retirar(ctx, clienteId, asignacionId, d.motivo, u, o);
  }

  @Post(':clienteId/asignaciones/:asignacionId/promocion')
  @RequierePermiso('cartera.asignar')
  promover(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('asignacionId', IdValido) asignacionId: string, @Body(motivo) d: { motivo: string }, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.asignaciones.promover(ctx, clienteId, asignacionId, d.motivo, u, o);
  }

  @Get(':clienteId/credencial-sire')
  @RequierePermiso('empresas.ver')
  credencial(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string) {
    return this.credenciales.estado(ctx, clienteId);
  }

  @Put(':clienteId/credencial-sire')
  @RequierePermiso('credenciales.registrar')
  registrarCredencial(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Body(new Valida(esquemaCredencialSire)) d: z.infer<typeof esquemaCredencialSire>, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.credenciales.registrar(ctx, clienteId, d, u, o);
  }

  @Post(':clienteId/credencial-sire/prueba')
  @RequierePermiso('empresas.ver')
  probarCredencial(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Usuario() u: UsuarioActual) {
    return this.credenciales.probar(ctx, clienteId, u);
  }

  @Post(':clienteId/periodos')
  @RequierePermiso('periodo.crear')
  crearPeriodo(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Body(new Valida(esquemaCrearPeriodo)) d: { anioMes: string }) {
    return this.periodos.crear(ctx, clienteId, d.anioMes);
  }

  @Get(':clienteId/periodos/:anioMes')
  @RequierePermiso('empresas.ver')
  periodo(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('anioMes', new Valida(anioMes)) mes: string) {
    return this.periodos.detalle(ctx, clienteId, mes);
  }

  @Post(':clienteId/periodos/:anioMes/transiciones')
  @RequierePermiso('empresas.ver')
  transicion(
    @Ctx() ctx: Contexto,
    @Param('clienteId') clienteId: string,
    @Param('anioMes', new Valida(anioMes)) mes: string,
    @Body(new Valida(esquemaTransicion)) d: z.infer<typeof esquemaTransicion>,
    @Usuario() u: UsuarioActual,
    @Origen() o: OrigenPeticion,
  ) {
    return this.periodos.cambiarEstado(ctx, clienteId, mes, d, u, o);
  }
}
