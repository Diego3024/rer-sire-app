import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Permiso, Rol } from '@rer/compartido';
import type { Request } from 'express';
import type { Contexto } from './db.service';

export interface UsuarioActual {
  id: string;
  nombre: string;
  correo: string;
  roles: Rol[];
  sesionId: string;
  totpActivo: boolean;
}

export interface Peticion extends Request {
  usuario?: UsuarioActual;
  contexto?: Contexto;
}

export const ES_PUBLICO = 'rer:publico';
export const PERMISO = 'rer:permiso';

/** Ruta sin sesión (ingreso, recuperación). */
export const Publico = () => SetMetadata(ES_PUBLICO, true);
/** Permiso de la matriz del A09 §4 que exige la ruta. */
export const RequierePermiso = (permiso: Permiso) => SetMetadata(PERMISO, permiso);

export const Usuario = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<Peticion>().usuario!,
);
export const Ctx = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<Peticion>().contexto!,
);
export const Origen = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  const p = ctx.switchToHttp().getRequest<Peticion>();
  return { ip: p.ip ?? null, agente: p.get('user-agent') ?? null } as OrigenPeticion;
});

export interface OrigenPeticion {
  ip: string | null;
  agente: string | null;
}
