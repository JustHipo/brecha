import { ErrorDeDominio, type CodigoError } from '../../compartido/dominio/error-de-dominio';
import { IaNoDisponible } from '../aplicacion/errores';
import type {
  CambioDeFicha,
  DatosDeFicha,
  EdicionDeFicha,
  EstadoDeRelacion,
  FichaDeStack,
  PropuestaDeRelacion,
  RelacionDeStack,
  ResultadoDeLote,
  ResultadoDeRevertir,
  ServicioDeStack,
  TerminoEnRojo,
} from '../aplicacion/puertos';

/** Un error que devolvió el servicio con IA, con su mismo código (los dos usan `{codigo, mensaje, campo}`). */
class ErrorDelServicioDeIa extends ErrorDeDominio {
  constructor(
    readonly codigo: CodigoError,
    mensaje: string,
    campo?: string,
  ) {
    super(mensaje, campo);
  }
}

const CODIGOS_QUE_PASAN: readonly CodigoError[] = ['VALIDACION', 'NO_ENCONTRADO', 'YA_EXISTE', 'CONFLICTO'];
/** Códigos propios del servicio con IA que tienen su equivalente en el núcleo. */
const EQUIVALENTES: Record<string, CodigoError> = { FICHA_REPETIDA: 'YA_EXISTE' };

/**
 * Adaptador del puerto de «Mi stack» por HTTP hacia el servicio con IA (`/api/ia/stack…`). Se autentica con el
 * token `servicio` del núcleo, que el servicio con IA verifica contra el mismo núcleo (ADR 0019).
 */
export class StackPorHttp implements ServicioDeStack {
  constructor(
    private readonly base: string,
    private readonly token: () => string,
    private readonly pedirHttp: typeof fetch = fetch,
    private readonly esperaMs = 15_000,
  ) {}

  stack() {
    return this.pedir<{ anosTotales: number; fichas: FichaDeStack[]; certezaParaAplicarSola: number }>(
      '/api/ia/stack',
    );
  }

  async relaciones(estado: EstadoDeRelacion) {
    return (await this.pedir<{ items: RelacionDeStack[] }>(`/api/ia/stack/relaciones?estado=${estado}`))
      .items;
  }

  async aplicadasSolas(desde: Date) {
    const q = encodeURIComponent(desde.toISOString());
    return (await this.pedir<{ items: RelacionDeStack[] }>(`/api/ia/stack/aplicadas-solas?desde=${q}`)).items;
  }

  terminosEnRojo(limite: number) {
    return this.pedir<{ items: TerminoEnRojo[]; total: number }>(`/api/ia/stack/terminos?limite=${limite}`);
  }

  proponer(p: PropuestaDeRelacion) {
    return this.pedir<{ relacion: RelacionDeStack; recalculados: number; yaDecidida?: boolean }>(
      '/api/ia/stack/relaciones',
      { ...p, origen: 'ia' },
    );
  }

  loteDeFichas(l: { crear: DatosDeFicha[]; editar: EdicionDeFicha[]; motivo: string }) {
    return this.pedir<ResultadoDeLote>('/api/ia/stack/fichas/lote', { ...l, origen: 'ia' });
  }

  quitarFicha(id: number, motivo: string) {
    const q = new URLSearchParams({ origen: 'ia', motivo });
    return this.pedir<{ borrada: number; recalculados: number }>(
      `/api/ia/stack/fichas/${id}?${q}`,
      undefined,
      'DELETE',
    );
  }

  async cambios(origen: 'persona' | 'ia' | undefined, limite: number) {
    const q = new URLSearchParams({ limite: String(limite), ...(origen ? { origen } : {}) });
    return (await this.pedir<{ items: CambioDeFicha[] }>(`/api/ia/stack/cambios?${q}`)).items;
  }

  revertir(p: { ids: number[] } | { lote: string }) {
    return this.pedir<ResultadoDeRevertir>('/api/ia/stack/cambios/revertir', p);
  }

  private async pedir<T>(ruta: string, cuerpo?: unknown, metodo?: 'DELETE'): Promise<T> {
    let r: Response;
    try {
      r = await this.pedirHttp(new URL(ruta, this.base), {
        method: metodo ?? (cuerpo === undefined ? 'GET' : 'POST'),
        headers: {
          Authorization: `Bearer ${this.token()}`,
          ...(cuerpo === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }),
        signal: AbortSignal.timeout(this.esperaMs),
      });
    } catch {
      throw new IaNoDisponible();
    }
    if (r.ok) return (await r.json()) as T;
    const e = (await r.json().catch(() => null)) as {
      codigo?: string;
      mensaje?: string;
      campo?: string;
    } | null;
    const codigo = (e?.codigo && EQUIVALENTES[e.codigo]) || (e?.codigo as CodigoError | undefined);
    if (codigo && CODIGOS_QUE_PASAN.includes(codigo))
      throw new ErrorDelServicioDeIa(
        codigo,
        e?.mensaje ?? 'Error del servicio con IA',
        e?.campo ?? undefined,
      );
    // 401/403 (token), 5xx o una forma rara: para la IA cliente es lo mismo, el servicio no está disponible.
    throw new IaNoDisponible(`El servicio con IA respondió ${r.status}${e?.mensaje ? `: ${e.mensaje}` : ''}`);
  }
}
