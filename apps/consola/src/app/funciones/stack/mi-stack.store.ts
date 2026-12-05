import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import {
  Ia,
  type CambioFicha,
  type Clasificacion,
  type FichaEntrada,
  type MiStack,
  type NuevaRelacion,
  type RelacionStack,
  type Revertidos,
  type TerminoEnRojo,
  type TipoRelacion,
} from '../../nucleo/api/ia.service';
import { ErrorDeApi } from '../../nucleo/errores/error-de-api';
import { haceDias } from './reglas';

export type Resultado<T = number> = { ok: true; valor: T } | { ok: false; error: ErrorDeApi };

function aError(e: unknown): ErrorDeApi {
  return e instanceof ErrorDeApi ? e : new ErrorDeApi('IA_APAGADA', String(e), 0);
}

/** Cuántos días atrás se muestran las relaciones que la IA aplicó sola (FS-D7: con aviso e historial). */
export const DIAS_APLICADAS_SOLAS = 30;

/**
 * Mi stack (ficha-skills.md §7, F4): fichas, relaciones por revisar, las que la IA aplicó sola y los
 * términos que más salen en rojo. Tras cada cambio se recarga todo: son pocas filas.
 */
@Injectable({ providedIn: 'root' })
export class MiStackStore {
  private readonly ia = inject(Ia);

  readonly stack = signal<MiStack | null>(null);
  readonly propuestas = signal<RelacionStack[]>([]);
  readonly confirmadas = signal<RelacionStack[]>([]);
  readonly aplicadasSolas = signal<RelacionStack[]>([]);
  /** Lo que una IA cambió en tus fichas por MCP y sigue sin revertir (FS-D25). */
  readonly cambiosIa = signal<CambioFicha[]>([]);
  readonly terminos = signal<TerminoEnRojo[]>([]);
  readonly totalTerminos = signal(0);
  readonly cargando = signal(false);
  readonly error = signal<ErrorDeApi | null>(null);

  readonly fichas = computed(() => this.stack()?.fichas ?? []);
  readonly nombresDeFichas = computed(() =>
    this.fichas()
      .map((f) => f.nombre)
      .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })),
  );

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const [stack, propuestas, confirmadas, solas, terminos, cambios] = await Promise.all([
        firstValueFrom(this.ia.miStack()),
        firstValueFrom(this.ia.relaciones('propuesta')),
        firstValueFrom(this.ia.relaciones('confirmada')),
        firstValueFrom(this.ia.aplicadasSolas(haceDias(DIAS_APLICADAS_SOLAS))),
        firstValueFrom(this.ia.terminosEnRojo(30)),
        firstValueFrom(this.ia.cambiosDeFichas('ia')),
      ]);
      this.stack.set(stack);
      this.propuestas.set(propuestas.items);
      this.confirmadas.set(confirmadas.items.filter((r) => r.origen !== 'regla'));
      this.aplicadasSolas.set(solas.items.filter((r) => r.estado === 'confirmada'));
      this.terminos.set(terminos.items);
      this.totalTerminos.set(terminos.total);
      // Como lo aplicado solo: lo de los últimos días, para que la lista no crezca sin fin.
      const desde = Date.parse(haceDias(DIAS_APLICADAS_SOLAS));
      this.cambiosIa.set(cambios.items.filter((c) => Date.parse(c.creadoEn) >= desde));
      this.error.set(null);
    } catch (e) {
      this.error.set(aError(e));
    } finally {
      this.cargando.set(false);
    }
  }

  /** Solo las fichas, para el detalle de un aviso («Lo tengo con otro nombre»). */
  async cargarFichas(): Promise<void> {
    if (this.stack()) return;
    try {
      this.stack.set(await firstValueFrom(this.ia.miStack()));
    } catch {
      // Sin servicio con IA no hay fichas que ofrecer; el aviso ya muestra su propio error.
    }
  }

  /** Corre el cambio, recarga y devuelve cuántos avisos recalcularon su calce. */
  private async cambiar(pedido: Observable<{ recalculados: number }>): Promise<Resultado> {
    try {
      const r = await firstValueFrom(pedido);
      await this.cargar();
      return { ok: true, valor: r.recalculados };
    } catch (e) {
      return { ok: false, error: aError(e) };
    }
  }

  guardarFicha(id: number | null, f: FichaEntrada): Promise<Resultado> {
    return this.cambiar(id === null ? this.ia.crearFicha(f) : this.ia.editarFicha(id, f));
  }

  borrarFicha(id: number): Promise<Resultado> {
    return this.cambiar(this.ia.borrarFicha(id));
  }

  /** Deshace cambios de la IA; los que chocan con algo que cambiaste después vuelven en `conflictos`. */
  async revertirCambios(p: { ids: number[] } | { lote: string }): Promise<Resultado<Revertidos>> {
    try {
      const r = await firstValueFrom(this.ia.revertirCambios(p));
      await this.cargar();
      return { ok: true, valor: r };
    } catch (e) {
      return { ok: false, error: aError(e) };
    }
  }

  fijarAnosTotales(n: number): Promise<Resultado> {
    return this.cambiar(this.ia.fijarAnosTotales(n));
  }

  /** Lo que escribe la persona queda confirmado al tiro (FS-D7). */
  relacionar(r: NuevaRelacion): Promise<Resultado> {
    return this.cambiar(this.ia.crearRelacion({ ...r, origen: 'persona' }));
  }

  decidir(
    ids: number[],
    accion: 'confirmar' | 'descartar',
    tipo?: TipoRelacion,
  ): Promise<Resultado> {
    return this.cambiar(this.ia.decidirRelaciones(ids, accion, tipo));
  }

  /** Cuenta los términos sin revisar y lo que costaría clasificarlos: no gasta nada. */
  async estimar(): Promise<Resultado<Clasificacion>> {
    try {
      return { ok: true, valor: await firstValueFrom(this.ia.clasificarTerminos(true)) };
    } catch (e) {
      return { ok: false, error: aError(e) };
    }
  }

  /** Gasta la llave de OpenAI: solo después de mostrar el estimado y con el sí de la persona (FS-D19). */
  async clasificar(): Promise<Resultado<Clasificacion>> {
    try {
      const r = await firstValueFrom(this.ia.clasificarTerminos(false));
      await this.cargar();
      return { ok: true, valor: r };
    } catch (e) {
      return { ok: false, error: aError(e) };
    }
  }
}
