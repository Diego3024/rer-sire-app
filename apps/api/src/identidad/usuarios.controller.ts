import { Body, Controller, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { esquemaCrearUsuario, esquemaEditarUsuario, esquemaRoles, Rol } from '@rer/compartido';
import { z } from 'zod';
import type { Contexto } from '../comun/db.service';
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
