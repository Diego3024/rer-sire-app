import { Inject, Injectable, Logger } from '@nestjs/common';
import nodemailer, { Transporter } from 'nodemailer';
import { CONFIG, Config } from '../config';

export interface Mensaje {
  para: string;
  asunto: string;
  texto: string;
}

@Injectable()
export class CorreoService {
  private readonly transporte: Transporter;

  constructor(@Inject(CONFIG) private readonly config: Config) {
    this.transporte = nodemailer.createTransport({ host: config.smtpHost, port: config.smtpPuerto, secure: false });
  }

  async enviar(m: Mensaje): Promise<void> {
    if (this.config.smtpHost === 'desactivado') {
      new Logger('Correo').warn(`Correo a ${m.para} no enviado: el envío está desactivado en este despliegue.`);
      return;
    }
    await this.transporte.sendMail({ from: this.config.remitente, to: m.para, subject: m.asunto, text: m.texto });
  }
}
