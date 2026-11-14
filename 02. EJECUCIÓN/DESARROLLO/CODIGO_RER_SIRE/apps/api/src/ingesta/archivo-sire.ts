import AdmZip from 'adm-zip';
import { BadRequestException } from '@nestjs/common';

export const TAMANO_MAXIMO = 10 * 1024 * 1024;
const EXTENSIONES = /\.(txt|csv|zip)$/i;

function decodificar(contenido: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(contenido);
  } catch {
    return new TextDecoder('latin1').decode(contenido);
  }
}

function indiceParte(nombre: string): number {
  const ultimo = [...nombre.matchAll(/(?:part|parte|_|-)(\d+)(?:\D|$)/gi)].at(-1)?.[1];
  return ultimo ? Number(ultimo) : 0;
}

/** Texto del archivo de SIRE: .txt o .csv tal cual; un .zip se descomprime y sus partes se unen en orden. */
export function textoDelArchivo(nombre: string, contenido: Buffer): string {
  if (!EXTENSIONES.test(nombre)) {
    throw new BadRequestException({ mensaje: 'Solo se aceptan archivos .txt, .csv o .zip descargados de SIRE.' });
  }
  if (contenido.length > TAMANO_MAXIMO) {
    throw new BadRequestException({ mensaje: 'El archivo pasa los 10 MB permitidos.' });
  }
  if (!/\.zip$/i.test(nombre)) return decodificar(contenido);

  let entradas: AdmZip.IZipEntry[];
  try {
    entradas = new AdmZip(contenido).getEntries();
  } catch {
    throw new BadRequestException({ mensaje: 'El .zip está dañado o no se puede abrir.' });
  }
  const partes = entradas
    .filter((e) => !e.isDirectory && /\.(txt|csv)$/i.test(e.entryName))
    .sort((a, b) => indiceParte(a.entryName) - indiceParte(b.entryName) || a.entryName.localeCompare(b.entryName));
  if (partes.length === 0) throw new BadRequestException({ mensaje: 'El .zip no tiene ningún archivo .txt ni .csv.' });
  const textos = partes.map((e) => decodificar(e.getData()).replace(/^﻿/, '').trim());
  const cabecera = textos[0].split(/\r?\n/)[0];
  return textos
    .map((t, i) => (i > 0 && t.split(/\r?\n/)[0] === cabecera ? t.split(/\r?\n/).slice(1).join('\n') : t))
    .join('\n');
}
