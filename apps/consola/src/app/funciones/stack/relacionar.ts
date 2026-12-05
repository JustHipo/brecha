import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { HlmButton } from '@brecha/ui/button';
import type { TipoRelacion } from '../../nucleo/api/ia.service';
import { Avisos } from '../../nucleo/avisos';
import { MiStackStore } from './mi-stack.store';

export const SELECT = 'h-9 rounded-md border border-linea bg-fondo px-2';

/**
 * «Lo tengo con otro nombre» (F4): liga un término del aviso a una de tus fichas. Lo que eliges queda
 * confirmado y recalcula el calce de todos los avisos que lo piden.
 */
@Component({
  selector: 'b-relacionar',
  imports: [TranslocoPipe, HlmButton, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (fichas().length) {
      <form
        class="flex flex-wrap items-end gap-2 rounded-[10px] border border-linea bg-superficie px-3 py-2"
        (submit)="$event.preventDefault(); guardar()"
      >
        <label class="flex flex-col gap-0.5 text-[12.5px]">
          <span class="font-semibold">{{
            'miStack.relacionar.ficha' | transloco: { termino: termino() }
          }}</span>
          <select
            [class]="select"
            (change)="ficha.set($any($event.target).value)"
            data-relacionar-ficha
          >
            <option value="" disabled [selected]="!ficha()">
              {{ 'miStack.relacionar.elegir' | transloco }}
            </option>
            @for (f of fichas(); track f) {
              <option [value]="f" [selected]="f === ficha()">{{ f }}</option>
            }
          </select>
        </label>
        <label class="flex flex-col gap-0.5 text-[12.5px]">
          <span class="font-semibold">{{ 'miStack.relacionar.tipo' | transloco }}</span>
          <select [class]="select" (change)="tipo.set($any($event.target).value)">
            @for (t of tipos; track t) {
              <option [value]="t" [selected]="t === tipo()">
                {{ 'miStack.tipos.' + t | transloco }}
              </option>
            }
          </select>
        </label>
        <button hlmBtn size="sm" type="submit" [disabled]="!ficha() || guardando()">
          {{ 'miStack.relacionar.guardar' | transloco }}
        </button>
        <button hlmBtn size="sm" variant="ghost" type="button" (click)="cerrar.emit()">
          {{ 'miStack.cancelar' | transloco }}
        </button>
        <p class="m-0 basis-full text-[12px] text-tinta-suave">
          {{ 'miStack.tiposAyuda.' + tipo() | transloco }}
        </p>
      </form>
    } @else {
      <p class="m-0 text-[12.5px] text-tinta-suave">
        {{ 'miStack.relacionar.sinFichas' | transloco }}
        <a routerLink="/mi-stack" class="font-semibold text-acento">{{
          'miStack.titulo' | transloco
        }}</a>
      </p>
    }
  `,
})
export class Relacionar {
  /** El término tal como sale en el aviso. */
  readonly termino = input.required<string>();
  readonly fichas = input.required<readonly string[]>();
  readonly hecho = output<number>();
  readonly cerrar = output<void>();

  private readonly store = inject(MiStackStore);
  private readonly avisos = inject(Avisos);
  protected readonly select = SELECT;
  protected readonly tipos: readonly TipoRelacion[] = ['mismo', 'cubre', 'parecido'];
  protected readonly ficha = signal('');
  protected readonly tipo = signal<TipoRelacion>('mismo');
  protected readonly guardando = signal(false);
  protected readonly listo = computed(() => !!this.ficha());

  protected async guardar(): Promise<void> {
    if (!this.listo()) return;
    this.guardando.set(true);
    const r = await this.store.relacionar({
      termino: this.termino(),
      ficha: this.ficha(),
      tipo: this.tipo(),
    });
    this.guardando.set(false);
    if (r.ok) {
      this.avisos.exito('miStack.relacionar.hecho', {
        termino: this.termino(),
        ficha: this.ficha(),
        n: r.valor,
      });
      this.hecho.emit(r.valor);
    } else this.avisos.error(r.error);
  }
}
