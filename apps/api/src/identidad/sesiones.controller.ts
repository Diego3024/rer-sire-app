import { Body, Controller, Delete, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { esquemaCodigo, esquemaIngreso, esquemaPrimeraContrasena } from '@rer/compartido';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { SESION } from '../config';
import { Origen, OrigenPeticion, Publico, Usuario, UsuarioActual } from '../comun/peticion';
import { Valida } from '../comun/zod.pipe';
import { SesionesService } from './sesiones.service';

const conParcial = <T extends z.ZodRawShape>(forma: T) => z.object({ tokenParcial: z.string().min(10).max(2000), ...forma });

@Controller('sesiones')
export class SesionesController {
  constructor(private readonly sesiones: SesionesService) {}

  @Post()
  @Publico()
  @UseGuards(ThrottlerGuard)
  @HttpCode(200)
  ingresar(
    @Body(new Valida(esquemaIngreso)) datos: z.infer<typeof esquemaIngreso>,
    @Origen() origen: OrigenPeticion,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.sesiones.ingresar(datos.correo, datos.contrasena, origen, res);
  }

  @Post('primera-contrasena')
  @Publico()
  @HttpCode(200)
  primeraContrasena(
    @Body(new Valida(conParcial(esquemaPrimeraContrasena.shape))) datos: { tokenParcial: string; nueva: string },
    @Origen() origen: OrigenPeticion,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.sesiones.primeraContrasena(datos.tokenParcial, datos.nueva, origen, res);
  }

  @Post('segundo-factor/activacion')
  @Publico()
  @HttpCode(200)
  activacion(@Body(new Valida(conParcial({}))) datos: { tokenParcial: string }) {
    return this.sesiones.iniciarActivacionEnIngreso(datos.tokenParcial);
  }

  @Post('segundo-factor')
  @Publico()
  @UseGuards(ThrottlerGuard)
  @HttpCode(200)
  segundoFactor(
    @Body(new Valida(conParcial(esquemaCodigo.shape))) datos: { tokenParcial: string; codigo: string },
    @Origen() origen: OrigenPeticion,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.sesiones.verificarSegundoFactor(datos.tokenParcial, datos.codigo, origen, res);
  }

  @Post('refrescar')
  @Publico()
  @HttpCode(200)
  refrescar(@Req() req: Request, @Origen() origen: OrigenPeticion, @Res({ passthrough: true }) res: Response) {
    return this.sesiones.refrescar(req.cookies?.[SESION.cookie], origen, res);
  }

  @Delete('actual')
  @HttpCode(204)
  async cerrar(@Usuario() u: UsuarioActual, @Origen() origen: OrigenPeticion, @Res({ passthrough: true }) res: Response) {
    await this.sesiones.cerrar(u.id, u.sesionId, origen, res);
  }
}
