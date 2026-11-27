import { Body, Controller, Get, Param, Put, Query, StreamableFile } from '@nestjs/common';
import { anioMes, esquemaLiquidacion, type GuardarLiquidacion } from '@rer/compartido';
import { z } from 'zod';
import type { Contexto } from '../comun/db.service';
import { Ctx, Origen, OrigenPeticion, RequierePermiso, Usuario, UsuarioActual } from '../comun/peticion';
import { Valida } from '../comun/zod.pipe';
import { LiquidacionService } from './liquidacion.service';

const mes = new Valida(anioMes);
const filtroExportacion = z.object({
  registro: z.enum(['COMPRA', 'VENTA'], { message: 'Elige Compras o Ventas' }),
  estado: z.enum(['POR_REVISAR', 'CONTABILIZADA', 'EXCLUIDA']).optional(),
});

/** A15 y A16: listas en Excel (RF-25). A17: liquidación del FV 621 y contraste con SUNAT (RF-13 y RF-14). */
@Controller('empresas/:clienteId/periodos/:anioMes')
export class LiquidacionController {
  constructor(private readonly liquidacion: LiquidacionService) {}

  @Get('exportacion')
  @RequierePermiso('comprobantes.exportar')
  async exportar(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('anioMes', mes) am: string,
    @Query(new Valida(filtroExportacion)) f: z.infer<typeof filtroExportacion>, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    const { libro, archivo } = await this.liquidacion.exportar(ctx, clienteId, am, f.registro, f.estado, u, o);
    return new StreamableFile(libro, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="${archivo}"`,
      length: libro.length,
    });
  }

  @Get('liquidacion')
  @RequierePermiso('empresas.ver')
  obtener(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('anioMes', mes) am: string) {
    return this.liquidacion.obtener(ctx, clienteId, am);
  }

  @Put('liquidacion')
  @RequierePermiso('calculo.comparar')
  guardar(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('anioMes', mes) am: string,
    @Body(new Valida(esquemaLiquidacion)) d: GuardarLiquidacion, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.liquidacion.guardar(ctx, clienteId, am, d, u, o);
  }
}
