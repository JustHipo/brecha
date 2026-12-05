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
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { HlmButton } from '@brecha/ui/button';
import type { DetalleRequisito } from '../../nucleo/api/ia.service';
import { Formato } from '../../nucleo/idioma/idioma';
import { MarcaNivel } from '../stack/piezas';
import { Relacionar } from '../stack/relacionar';

const ICONO: Record<DetalleRequisito['estado'], string> = {
  cumple: '✓',
  parecido: '≈',
  menos_anos: '≈',
  falta: '✕',
};

/**
 * Un requisito del aviso con cómo calzó (F4): con qué ficha y por qué nombre, el nivel aparte del color
 * (FS-D10), el respaldo en proyectos (S1), si la ficha es deducida (S4) y la frase del aviso (S2).
 */
@Component({
  selector: 'b-requisito',
  imports: [TranslocoPipe, HlmButton, RouterLink, MarcaNivel, Relacionar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex flex-col gap-1 border-t border-linea py-2 first:border-t-0' },
  template: `
    @let d = detalle();
    <div class="flex flex-wrap items-center gap-2" [attr.data-requisito]="d.requisito">
      <span aria-hidden="true" class="w-4 text-center font-bold" [class]="claseIcono()">{{
        icono()
      }}</span>
      <span class="font-semibold">{{ d.requisito }}</span>
      <span
        class="etiqueta"
        [class.text-aviso-tinta]="d.obligatorio"
        [class.text-tinta-suave]="!d.obligatorio"
        >{{ (d.obligatorio ? 'avisos.obligatorio' : 'avisos.deseable') | transloco }}</span
      >
      @if (d.anosPide) {
        <span class="text-[12.5px] tabular-nums">{{
          'avisos.anos' | transloco: { n: formato.numero(d.anosPide) }
        }}</span>
      }
      <span class="ml-auto text-xs font-semibold" [class]="claseIcono()">{{
        'avisos.estados.' + d.estado | transloco
      }}</span>
    </div>
    @if (d.ficha) {
      <div class="flex flex-wrap items-center gap-1.5 pl-6 text-[12.5px] text-tinta-suave">
        <span>
          {{ 'avisos.con' | transloco }} <span class="font-semibold text-tinta">{{ d.ficha }}</span>
          @if (d.tipo && d.tipo !== 'propia') {
            <span class="ml-0.5">({{ relacion() }})</span>
          }
        </span>
        @if (d.nivel) {
          <b-nivel [nivel]="d.nivel" />
        }
        @if (d.dominio) {
          <span data-dominio>{{
            'avisos.dominio' | transloco: { dominio: ('miStack.dominios.' + d.dominio | transloco) }
          }}</span>
        }
        @if (d.anosTiene !== null) {
          <span class="tabular-nums">{{
            'avisos.anosTienes' | transloco: { n: formato.numero(d.anosTiene) }
          }}</span>
        }
        @if (d.deducida) {
          <span class="etiqueta text-aviso-tinta">{{ 'miStack.deducida' | transloco }}</span>
        }
        @for (p of d.proyectos; track p) {
          <span class="rounded-[5px] bg-superficie px-[7px] py-[1px] text-xs text-tinta">{{
            p
          }}</span>
        }
        <a
          class="font-semibold text-acento"
          routerLink="/mi-stack"
          [queryParams]="{ editar: d.ficha }"
          [attr.aria-label]="'avisos.agregarEvidenciaDe' | transloco: { ficha: d.ficha }"
          >+ {{ 'avisos.agregarEvidencia' | transloco }}</a
        >
      </div>
    }
    @if (d.cita) {
      <q class="pl-6 text-[12.5px] text-tinta-suave italic">{{ d.cita }}</q>
    }
    @if (d.estado === 'falta' || d.estado === 'parecido') {
      @if (abierto()) {
        <b-relacionar
          class="pl-6"
          [termino]="d.requisito"
          [fichas]="fichas()"
          (hecho)="abierto.set(false); cambio.emit()"
          (cerrar)="abierto.set(false)"
        />
      } @else {
        <div class="flex flex-wrap gap-1 pl-6">
          <button
            hlmBtn
            variant="outline"
            size="sm"
            type="button"
            class="h-7 text-[12.5px]"
            [attr.aria-label]="'avisos.loTengoDe' | transloco: { requisito: d.requisito }"
            (click)="abierto.set(true)"
          >
            {{ 'miStack.loTengo' | transloco }}
          </button>
          @if (d.estado === 'falta') {
            <a
              hlmBtn
              variant="ghost"
              size="sm"
              class="h-7 text-[12.5px]"
              routerLink="/mi-stack"
              [queryParams]="{ nueva: d.requisito }"
              >{{ 'miStack.agregarComoFicha' | transloco }}</a
            >
          }
        </div>
      }
    }
  `,
})
export class FilaRequisito {
  readonly detalle = input.required<DetalleRequisito>();
  readonly fichas = input.required<readonly string[]>();
  /** Se creó una relación: hay que recargar el aviso para ver el calce nuevo. */
  readonly cambio = output<void>();

  protected readonly formato = inject(Formato);
  protected readonly abierto = signal(false);
  private readonly t = inject(TranslocoService);
  /** «Es lo mismo · tuya»: el tipo de relación y de dónde salió, sin espacios sueltos en la plantilla. */
  protected readonly relacion = computed(() => {
    const d = this.detalle();
    const partes = [this.t.translate(`miStack.tipos.${d.tipo}`)];
    if (d.origen) partes.push(this.t.translate(`miStack.origenes.${d.origen}`));
    return partes.join(' · ');
  });
  protected readonly icono = computed(() => ICONO[this.detalle().estado]);
  protected readonly claseIcono = computed(() => {
    switch (this.detalle().estado) {
      case 'cumple':
        return 'text-[#1D6638]';
      case 'falta':
        return 'text-brecha';
      default:
        return 'text-aviso-tinta';
    }
  });
}
