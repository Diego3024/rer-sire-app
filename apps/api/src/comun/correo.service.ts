import { Inject, Injectable } from '@nestjs/common';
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
    await this.transporte.sendMail({ from: this.config.remitente, to: m.para, subject: m.asunto, text: m.texto });
  }
}
