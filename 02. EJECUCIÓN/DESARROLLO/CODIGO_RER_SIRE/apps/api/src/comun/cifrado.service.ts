import { Inject, Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { CONFIG, Config } from '../config';

/** AES-256-GCM: iv (12 bytes) | etiqueta (16 bytes) | texto cifrado. */
export function cifrar(datos: Buffer, clave: Buffer): Buffer {
  const iv = randomBytes(12);
  const cifrador = createCipheriv('aes-256-gcm', clave, iv);
  const texto = Buffer.concat([cifrador.update(datos), cifrador.final()]);
  return Buffer.concat([iv, cifrador.getAuthTag(), texto]);
}

export function descifrar(paquete: Buffer, clave: Buffer): Buffer {
  const descifrador = createDecipheriv('aes-256-gcm', clave, paquete.subarray(0, 12));
  descifrador.setAuthTag(paquete.subarray(12, 28));
  return Buffer.concat([descifrador.update(paquete.subarray(28)), descifrador.final()]);
}

@Injectable()
export class CifradoService {
  constructor(@Inject(CONFIG) private readonly config: Config) {}

  cifrarConClaveMaestra(texto: string): Buffer {
    return cifrar(Buffer.from(texto, 'utf8'), this.config.claveMaestra);
  }

  descifrarConClaveMaestra(paquete: Buffer): string {
    return descifrar(paquete, this.config.claveMaestra).toString('utf8');
  }

  cifrarBytes(datos: Buffer): Buffer {
    return cifrar(datos, this.config.claveMaestra);
  }

  descifrarBytes(paquete: Buffer): Buffer {
    return descifrar(paquete, this.config.claveMaestra);
  }

  /** Cifrado de sobre (A05 §8.4): los valores con una clave de datos nueva y esa clave con la clave maestra. */
  cifrarSobre(valores: Record<string, string>): { valores: Buffer; claveDatos: Buffer } {
    const claveDatos = randomBytes(32);
    const resultado = {
      valores: cifrar(Buffer.from(JSON.stringify(valores), 'utf8'), claveDatos),
      claveDatos: cifrar(claveDatos, this.config.claveMaestra),
    };
    claveDatos.fill(0);
    return resultado;
  }
}
