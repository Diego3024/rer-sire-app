import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { CONFIG, Config, leerConfig } from './config';
import { BitacoraController } from './cartera/bitacora.controller';
import { AsignacionesService } from './cartera/asignaciones.service';
import { EmpresasController } from './cartera/empresas.controller';
import { EmpresasService } from './cartera/empresas.service';
import { CredencialesService, PeriodosService } from './cartera/periodos.service';
import { AccesoGuard } from './comun/acceso.guard';
import { BitacoraService } from './comun/bitacora.service';
import { CifradoService } from './comun/cifrado.service';
import { CorreoService } from './comun/correo.service';
import { DbService } from './comun/db.service';
import { FiltroErrores } from './comun/errores.filter';
import { SaludController } from './comun/salud.controller';
import { ColaService } from './ingesta/cola.service';
import { IngestaController } from './ingesta/ingesta.controller';
import { IngestaService } from './ingesta/ingesta.service';
import { ContrasenasController, MiCuentaController } from './identidad/cuenta.controller';
import { ContrasenasService } from './identidad/contrasenas.service';
import { SesionesController } from './identidad/sesiones.controller';
import { SesionesService } from './identidad/sesiones.service';
import { UsuariosController } from './identidad/usuarios.controller';
import { UsuariosService } from './identidad/usuarios.service';
import { LiquidacionController } from './liquidacion/liquidacion.controller';
import { LiquidacionService } from './liquidacion/liquidacion.service';
import { ReglasService } from './revision/reglas.service';
import { ReglasController, RevisionController } from './revision/revision.controller';
import { RevisionService } from './revision/revision.service';

const config = leerConfig();

@Module({
  imports: [
    JwtModule.register({ secret: config.jwtSecreto, signOptions: { algorithm: 'HS256' }, verifyOptions: { algorithms: ['HS256'] } }),
    ThrottlerModule.forRoot([{ name: 'ingreso', ttl: 60_000, limit: config.limiteIngresosPorMinuto }]),
  ],
  controllers: [SaludController, SesionesController, ContrasenasController, MiCuentaController, UsuariosController, EmpresasController, BitacoraController, IngestaController, RevisionController, ReglasController, LiquidacionController],
  providers: [
    { provide: CONFIG, useValue: config satisfies Config },
    DbService, BitacoraService, CifradoService, CorreoService,
    SesionesService, ContrasenasService, UsuariosService,
    EmpresasService, AsignacionesService, PeriodosService, CredencialesService,
    IngestaService, ColaService, RevisionService, ReglasService, LiquidacionService,
    { provide: APP_GUARD, useClass: AccesoGuard },
    { provide: APP_FILTER, useClass: FiltroErrores },
  ],
})
export class AppModule {}
