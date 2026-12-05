import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import type { NivelFicha } from '../../nucleo/api/ia.service';

/**
 * Marca del nivel de uso (FS-D10): el color dice si lo tienes; esta marca, aparte, dice dónde lo usaste.
 * Con texto siempre, no solo color (ui.md §8).
 */
@Component({
  selector: 'b-nivel',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex' },
  template: `<span
    class="inline-flex items-center rounded-[5px] border px-1.5 py-[1px] text-[11.5px] font-semibold whitespace-nowrap"
    [class]="clase()"
    [attr.data-nivel]="nivel()"
    >{{ 'miStack.niveles.' + nivel() | transloco }}</span
  >`,
})
export class MarcaNivel {
  readonly nivel = input.required<NivelFicha>();
  protected readonly clase = computed(() => {
    switch (this.nivel()) {
      case 'produccion':
        return 'border-[#C9D6F7] bg-acento-suave text-acento-hover';
      case 'personal':
        return 'border-linea bg-superficie text-tinta';
      default:
        return 'border-linea bg-fondo text-tinta-suave';
    }
  });
}
