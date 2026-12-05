import { ErrorDeDominio } from '../../compartido/dominio/error-de-dominio';

export class IaNoDisponible extends ErrorDeDominio {
  readonly codigo = 'IA_NO_DISPONIBLE';
  constructor(detalle = 'El servicio con IA no responde: abre Brecha o levanta services/ia') {
    super(detalle);
  }
}

export class DatoDeStackInvalido extends ErrorDeDominio {
  readonly codigo = 'VALIDACION';
}

export class NoEstaEnTuStack extends ErrorDeDominio {
  readonly codigo = 'NO_ENCONTRADO';
}
