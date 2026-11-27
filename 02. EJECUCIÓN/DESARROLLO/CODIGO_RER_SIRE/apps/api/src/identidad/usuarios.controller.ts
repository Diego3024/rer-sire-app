import { BadGatewayException, BadRequestException, Body, Controller, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { esquemaCrearUsuario, esquemaEditarUsuario, esquemaRoles, Rol } from '@rer/compartido';
import { z } from 'zod';
import type { Contexto } from '../comun/db.service';
import { consultarApisPeru } from '../comun/apisperu';
import { Ctx, Origen, OrigenPeticion, RequierePermiso, Usuario, UsuarioActual } from '../comun/peticion';
import { IdValido } from '../comun/uuid.pipe';
import { Valida } from '../comun/zod.pipe';
import { UsuariosService } from './usuarios.service';

@Controller('usuarios')
export class UsuariosController {
  constructor(private readonly usuarios: UsuariosService) {}

  @Get()
  @RequierePermiso('usuarios.ver')
  listar(@Ctx() ctx: Contexto) {
    return this.usuarios.listar(ctx);
  }

  @Get('consulta-dni/:dni')
  @RequierePermiso('usuarios.gestionar')
  async consultarDni(@Param('dni') dni: string) {
    if (!/^\d{8}$/.test(dni)) throw new BadRequestException({ mensaje: 'El DNI debe tener 8 dígitos.' });
    const contenido = await consultarApisPeru('dni', dni);
    const datos = z.object({
      dni: z.string(),
      nombres: z.string().trim().min(1),
      apellidoPaterno: z.string().nullish(),
      apellidoMaterno: z.string().nullish(),
    }).safeParse(contenido);
    if (!datos.success || datos.data.dni !== dni) {
      throw new BadGatewayException({ mensaje: 'APIs Perú devolvió una respuesta no válida para el DNI.' });
    }
    const nombre = [datos.data.nombres, datos.data.apellidoPaterno, datos.data.apellidoMaterno]
      .map((parte) => parte?.trim()).filter(Boolean).join(' ');
    if (nombre.length > 120) throw new BadGatewayException({ mensaje: 'El nombre obtenido supera la longitud permitida.' });
    return { dni, nombre };
  }

  @Post()
  @RequierePermiso('usuarios.gestionar')
  crear(@Body(new Valida(esquemaCrearUsuario)) d: z.infer<typeof esquemaCrearUsuario>, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.usuarios.crear(d, u, o);
  }

  @Patch(':id')
  @RequierePermiso('usuarios.gestionar')
  editar(
    @Param('id', IdValido) id: string,
    @Body(new Valida(esquemaEditarUsuario)) d: z.infer<typeof esquemaEditarUsuario>,
    @Usuario() u: UsuarioActual,
    @Origen() o: OrigenPeticion,
  ) {
    return this.usuarios.editar(id, d, u, o);
  }

  @Put(':id/roles')
  @RequierePermiso('usuarios.gestionar')
  roles(@Param('id', IdValido) id: string, @Body(new Valida(esquemaRoles)) d: { roles: Rol[] }, @Usuario() u: UsuarioActual, @Origen() o: OrigenPeticion) {
    return this.usuarios.cambiarRoles(id, d.roles, u, o);
  }
}
