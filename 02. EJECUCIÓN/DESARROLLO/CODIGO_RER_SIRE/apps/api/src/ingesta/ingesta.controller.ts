import { BadRequestException, Body, Controller, Get, Param, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { anioMes } from '@rer/compartido';
import { z } from 'zod';
import type { Contexto } from '../comun/db.service';
import { Ctx, Origen, OrigenPeticion, RequierePermiso, Usuario, UsuarioActual } from '../comun/peticion';
import { IdValido } from '../comun/uuid.pipe';
import { Valida } from '../comun/zod.pipe';
import { TAMANO_MAXIMO } from './archivo-sire';
import { IngestaService } from './ingesta.service';

const registro = z.object({ registro: z.enum(['COMPRA', 'VENTA'], { message: 'Elige Compras o Ventas' }) });
const descarga = registro.extend({ soloComparar: z.boolean().optional() });
const filtro = z.object({
  registro: z.enum(['COMPRA', 'VENTA']),
  estado: z.enum(['POR_REVISAR', 'CONTABILIZADA', 'EXCLUIDA']).optional(),
  alerta: z.string().regex(/^[A-Z0-9_]{2,20}$/).optional(),
  buscar: z.string().max(60).optional(),
  orden: z.enum(['fecha', 'total_desc', 'total_asc', 'tercero']).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(200).default(50),
});
const mes = new Valida(anioMes);

/** A11 y A12: obtener los comprobantes del mes por archivo o por la API de SIRE. */
@Controller('empresas/:clienteId/periodos/:anioMes')
export class IngestaController {
  constructor(private readonly ingesta: IngestaService) {}

  @Post('importaciones')
  @RequierePermiso('datos.obtener')
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: TAMANO_MAXIMO + 1, files: 1 } }))
  importar(
    @Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('anioMes', mes) am: string,
    @Body(new Valida(registro)) d: z.infer<typeof registro>,
    @UploadedFile() archivo: Express.Multer.File | undefined,
    @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion,
  ) {
    if (!archivo) throw new BadRequestException({ mensaje: 'Elige el archivo .txt, .csv o .zip de SIRE.' });
    return this.ingesta.importarArchivo(ctx, clienteId, am, d.registro, Buffer.from(archivo.originalname, 'latin1').toString('utf8'), archivo.buffer, u, o);
  }

  @Post('descargas-sire')
  @RequierePermiso('datos.obtener')
  descargar(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('anioMes', mes) am: string, @Body(new Valida(descarga)) d: z.infer<typeof descarga>, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.ingesta.solicitarDescarga(ctx, clienteId, am, d.registro, u, o, d.soloComparar ?? false);
  }

  @Get('importaciones/:loteId/comparacion')
  @RequierePermiso('empresas.ver')
  comparar(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('anioMes', mes) am: string, @Param('loteId', IdValido) loteId: string, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.ingesta.compararLote(ctx, clienteId, am, loteId, u, o);
  }

  @Get('importaciones')
  @RequierePermiso('empresas.ver')
  lotes(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('anioMes', mes) am: string) {
    return this.ingesta.lotes(ctx, clienteId, am);
  }

  @Get('importaciones/:loteId')
  @RequierePermiso('datos.obtener')
  lote(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('anioMes', mes) am: string, @Param('loteId', IdValido) loteId: string, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.ingesta.lote(ctx, clienteId, am, loteId, u, o);
  }

  @Post('importaciones/:loteId/aplicacion')
  @RequierePermiso('datos.obtener')
  aplicar(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('anioMes', mes) am: string, @Param('loteId', IdValido) loteId: string, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.ingesta.aplicar(ctx, clienteId, am, loteId, u, o);
  }

  @Post('importaciones/:loteId/descarte')
  @RequierePermiso('datos.obtener')
  descartar(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('anioMes', mes) am: string, @Param('loteId', IdValido) loteId: string, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.ingesta.descartar(ctx, clienteId, am, loteId, u, o);
  }

  @Get('comprobantes/:comprobanteId')
  @RequierePermiso('empresas.ver')
  comprobante(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('anioMes', mes) am: string, @Param('comprobanteId', IdValido) id: string) {
    return this.ingesta.comprobante(ctx, clienteId, am, id);
  }

  @Get('comprobantes')
  @RequierePermiso('empresas.ver')
  comprobantes(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('anioMes', mes) am: string, @Query(new Valida(filtro)) f: z.infer<typeof filtro>) {
    return this.ingesta.comprobantes(ctx, clienteId, am, f);
  }
}
