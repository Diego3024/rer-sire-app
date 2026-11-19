import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { anioMes, esquemaDecision, esquemaEliminacion, esquemaProveedorObservado, esquemaVersionRegla } from '@rer/compartido';
import { z } from 'zod';
import type { Contexto } from '../comun/db.service';
import { Ctx, Origen, OrigenPeticion, RequierePermiso, Usuario, UsuarioActual } from '../comun/peticion';
import { IdValido } from '../comun/uuid.pipe';
import { Valida } from '../comun/zod.pipe';
import { ReglasService } from './reglas.service';
import { RevisionService } from './revision.service';

const mes = new Valida(anioMes);
const ruc = new Valida(z.string().regex(/^\d{11}$/, 'El RUC tiene 11 dígitos'));
const codigo = new Valida(z.string().regex(/^[A-Z0-9_]{2,20}$/, 'Código de regla no válido'));
const conMotivo = z.object({ motivo: z.string().trim().min(3, 'Escribe el motivo').max(500) });

/** A14 · Revisión de comprobantes del mes: decisiones individuales y masivas, eliminación y reglas. */
@Controller('empresas/:clienteId/periodos/:anioMes')
export class RevisionController {
  constructor(private readonly revision: RevisionService) {}

  @Post('comprobantes/decision')
  @RequierePermiso('comprobantes.decidir')
  decidir(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('anioMes', mes) am: string,
    @Body(new Valida(esquemaDecision)) d: z.infer<typeof esquemaDecision>, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.revision.decidir(ctx, clienteId, am, d, u, o);
  }

  @Post('comprobantes/eliminacion')
  @RequierePermiso('comprobantes.decidir')
  eliminar(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('anioMes', mes) am: string,
    @Body(new Valida(esquemaEliminacion)) d: z.infer<typeof esquemaEliminacion>, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.revision.eliminar(ctx, clienteId, am, d.ids, u, o);
  }

  @Post('alertas/evaluacion')
  @RequierePermiso('comprobantes.decidir')
  reaplicar(@Ctx() ctx: Contexto, @Param('clienteId') clienteId: string, @Param('anioMes', mes) am: string, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.revision.reaplicarReglas(ctx, clienteId, am, u, o);
  }
}

/** A14 · Reglas versionadas (las ve todo el equipo; las propone el administrador o el contador y las aprueba el contador). */
@Controller('reglas')
export class ReglasController {
  constructor(private readonly reglas: ReglasService) {}

  @Get()
  @RequierePermiso('empresas.ver')
  listar(@Ctx() ctx: Contexto) {
    return this.reglas.listar(ctx);
  }

  @Post(':codigo/versiones')
  @RequierePermiso('reglas.configurar')
  proponer(@Ctx() ctx: Contexto, @Param('codigo', codigo) c: string, @Body(new Valida(esquemaVersionRegla)) d: z.infer<typeof esquemaVersionRegla>, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.reglas.proponer(ctx, c, d, u, o);
  }

  @Post('versiones/:id/aprobacion')
  @RequierePermiso('reglas.aprobar')
  aprobar(@Ctx() ctx: Contexto, @Param('id', IdValido) id: string, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.reglas.aprobar(ctx, id, u, o);
  }

  @Post('versiones/:id/rechazo')
  @RequierePermiso('reglas.aprobar')
  rechazar(@Ctx() ctx: Contexto, @Param('id', IdValido) id: string, @Body(new Valida(conMotivo)) d: z.infer<typeof conMotivo>, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.reglas.rechazar(ctx, id, d.motivo, u, o);
  }

  @Get('proveedores-observados')
  @RequierePermiso('empresas.ver')
  proveedores(@Ctx() ctx: Contexto) {
    return this.reglas.proveedores(ctx);
  }

  @Post('proveedores-observados')
  @RequierePermiso('reglas.configurar')
  agregar(@Ctx() ctx: Contexto, @Body(new Valida(esquemaProveedorObservado)) d: z.infer<typeof esquemaProveedorObservado>, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.reglas.agregarProveedor(ctx, d, u, o);
  }

  @Delete('proveedores-observados/:ruc')
  @RequierePermiso('reglas.configurar')
  quitar(@Ctx() ctx: Contexto, @Param('ruc', ruc) r: string, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.reglas.quitarProveedor(ctx, r, u, o);
  }
}
