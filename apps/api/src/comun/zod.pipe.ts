import { BadRequestException, PipeTransform } from '@nestjs/common';
import type { ZodTypeAny, z } from 'zod';

/** Paso 5 del A09 §5: el cuerpo cumple el esquema o responde 400 con el campo que falla. */
export class Valida<T extends ZodTypeAny> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly esquema: T) {}

  transform(valor: unknown): z.infer<T> {
    const r = this.esquema.safeParse(valor ?? {});
    if (r.success) return r.data;
    const errores = r.error.issues.map((i) => ({ campo: i.path.join('.') || null, mensaje: i.message }));
    throw new BadRequestException({ mensaje: errores[0]?.mensaje ?? 'Revisa los datos ingresados.', errores });
  }
}
