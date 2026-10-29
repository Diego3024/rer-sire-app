import { Body, Controller, Get, HttpCode, Post, Put, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { esquemaCambioContrasena, esquemaCodigo, esquemaRecuperacion, esquemaRestablecer } from '@rer/compartido';
import { z } from 'zod';
import { Origen, OrigenPeticion, Publico, Usuario, UsuarioActual } from '../comun/peticion';
import { Valida } from '../comun/zod.pipe';
import { ContrasenasService } from './contrasenas.service';
import { SesionesService } from './sesiones.service';

@Controller('contrasenas')
export class ContrasenasController {
  constructor(private readonly contrasenas: ContrasenasService) {}

  @Post('recuperacion')
  @Publico()
  @UseGuards(ThrottlerGuard)
  @HttpCode(202)
  recuperacion(@Body(new Valida(esquemaRecuperacion)) d: z.infer<typeof esquemaRecuperacion>, @Origen() origen: OrigenPeticion) {
    return this.contrasenas.solicitarRecuperacion(d.correo, origen);
  }

  @Post('restablecer')
  @Publico()
  @UseGuards(ThrottlerGuard)
  @HttpCode(200)
  restablecer(@Body(new Valida(esquemaRestablecer)) d: z.infer<typeof esquemaRestablecer>, @Origen() origen: OrigenPeticion) {
    return this.contrasenas.restablecer(d.token, d.nueva, origen);
  }
}

@Controller('mi-cuenta')
export class MiCuentaController {
  constructor(private readonly sesiones: SesionesService, private readonly contrasenas: ContrasenasService) {}

  @Get()
  cuenta(@Usuario() u: UsuarioActual) {
    return this.sesiones.cuenta(u.id);
  }

  @Put('contrasena')
  cambiarContrasena(
    @Usuario() u: UsuarioActual,
    @Body(new Valida(esquemaCambioContrasena)) d: z.infer<typeof esquemaCambioContrasena>,
    @Origen() origen: OrigenPeticion,
  ) {
    return this.contrasenas.cambiar(u.id, u.sesionId, d.actual, d.nueva, origen);
  }

  @Post('segundo-factor')
  @HttpCode(200)
  activarSegundoFactor(@Usuario() u: UsuarioActual) {
    if (u.totpActivo) return { activo: true };
    return this.sesiones.prepararSegundoFactor(u.id, u.correo);
  }

  @Post('segundo-factor/confirmacion')
  @HttpCode(200)
  async confirmar(@Usuario() u: UsuarioActual, @Body(new Valida(esquemaCodigo)) d: { codigo: string }, @Origen() origen: OrigenPeticion) {
    await this.sesiones.confirmarSegundoFactor(u.id, d.codigo, origen);
    return { mensaje: 'Código de verificación activado.' };
  }
}
