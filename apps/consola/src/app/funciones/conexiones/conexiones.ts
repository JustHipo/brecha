import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { HlmButton } from '@brecha/ui/button';
import { Formato } from '../../nucleo/idioma/idioma';
import { EstadoIaStore } from './estado-ia.store';

const TARJETA =
  'flex flex-col gap-3 rounded-[12px] border border-linea bg-fondo px-5 py-4 shadow-tarjeta';

/**
 * Conexiones (f2.md §8): correo, OpenAI y qué sale de tu máquina. El perfil vive en Mi stack. Las credenciales se
 * guardan en Ajustes: si faltan, se enlaza ahí.
 */
@Component({
  selector: 'b-conexiones',
  imports: [RouterLink, TranslocoPipe, HlmButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex flex-col gap-4 px-6 pt-[22px] pb-10' },
  template: `
    <div class="flex flex-wrap items-end gap-3">
      <div class="flex-1">
        <h1 class="titulo-pagina m-0">{{ 'conexiones.titulo' | transloco }}</h1>
        <p class="mt-0.5 mb-0 text-tinta-suave">{{ 'conexiones.resumen' | transloco }}</p>
      </div>
      <button
        hlmBtn
        variant="outline"
        size="sm"
        type="button"
        [disabled]="estado.cargando()"
        (click)="estado.cargar()"
      >
        {{ 'conexiones.actualizar' | transloco }}
      </button>
    </div>

    @if (estado.error(); as e) {
      <div
        role="alert"
        class="flex max-w-4xl flex-col gap-1 rounded-[10px] border border-aviso-borde bg-aviso-fondo px-3.5 py-3 text-aviso-tinta"
      >
        <span class="font-semibold">{{ e.clave | transloco }}</span>
        @if (estado.apagada()) {
          <span
            >{{ 'conexiones.encender' | transloco }}
            <code class="rounded bg-white/70 px-1">pnpm dev</code></span
          >
        }
      </div>
    }

    @if (estado.conexiones(); as c) {
      <div class="grid max-w-4xl grid-cols-2 gap-4">
        <section [class]="tarjeta" aria-labelledby="con-correo">
          <div class="flex items-center gap-2">
            <h2 id="con-correo" class="m-0 flex-1 text-lg font-extrabold">
              {{ 'conexiones.correo.titulo' | transloco }}
            </h2>
            <span
              class="flex items-center gap-1.5 font-semibold"
              [class]="claseEstado(c.correo.configurado)"
            >
              <span class="size-2 rounded-full bg-current" aria-hidden="true"></span>
              {{
                (c.correo.configurado ? 'conexiones.configurado' : 'conexiones.sinConfigurar')
                  | transloco
              }}
            </span>
          </div>
          <dl class="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt class="text-tinta-suave">{{ 'conexiones.correo.ultimaRevision' | transloco }}</dt>
            <dd class="m-0 tabular-nums">
              {{
                c.correo.ultimaRevision
                  ? formato.fechaHora(c.correo.ultimaRevision)
                  : ('conexiones.nunca' | transloco)
              }}
            </dd>
            <dt class="text-tinta-suave">{{ 'conexiones.correo.cada' | transloco }}</dt>
            <dd class="m-0">
              {{ 'conexiones.correo.minutos' | transloco: { n: c.correo.cadaMinutos } }}
            </dd>
            <dt class="text-tinta-suave">{{ 'conexiones.ultimoError' | transloco }}</dt>
            <dd class="m-0" [class.text-error]="c.correo.ultimoError">
              {{ c.correo.ultimoError || ('conexiones.sinErrores' | transloco) }}
            </dd>
          </dl>
          @if (!c.correo.configurado) {
            <p class="m-0 rounded-[10px] bg-superficie px-3 py-2.5 text-[12.5px]">
              {{ 'conexiones.faltaCredencial' | transloco }}
              <a
                routerLink="/ajustes"
                class="font-semibold text-acento underline-offset-2 hover:underline"
                >{{ 'conexiones.irAjustes' | transloco }}</a
              >
            </p>
          }
        </section>

        <section [class]="tarjeta" aria-labelledby="con-ia">
          <div class="flex items-center gap-2">
            <h2 id="con-ia" class="m-0 flex-1 text-lg font-extrabold">
              {{ 'conexiones.ia.titulo' | transloco }}
            </h2>
            <span
              class="flex items-center gap-1.5 font-semibold"
              [class]="claseEstado(c.ia.configurado)"
            >
              <span class="size-2 rounded-full bg-current" aria-hidden="true"></span>
              {{
                (c.ia.configurado ? 'conexiones.configurado' : 'conexiones.sinConfigurar')
                  | transloco
              }}
            </span>
          </div>
          <dl class="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt class="text-tinta-suave">{{ 'conexiones.ia.modelo' | transloco }}</dt>
            <dd class="m-0 font-mono text-[12.5px]">{{ c.ia.modelo }}</dd>
            <dt class="text-tinta-suave">{{ 'conexiones.ia.enCola' | transloco }}</dt>
            <dd class="m-0 tabular-nums">{{ c.ia.enCola }}</dd>
            <dt class="text-tinta-suave">{{ 'conexiones.ia.clasificados' | transloco }}</dt>
            <dd class="m-0 tabular-nums">{{ c.ia.clasificados }}</dd>
            <dt class="text-tinta-suave">{{ 'conexiones.ia.gasto' | transloco }}</dt>
            <dd class="m-0 tabular-nums">
              {{ formato.usd(c.ia.gastoMesUsd) }}
              <span class="text-tinta-suave"
                >· {{ 'conexiones.ia.llamadas' | transloco: { n: c.ia.llamadasMes } }}</span
              >
            </dd>
            <dt class="text-tinta-suave">{{ 'conexiones.ultimoError' | transloco }}</dt>
            <dd class="m-0" [class.text-error]="c.ia.ultimoError">
              {{ c.ia.ultimoError || ('conexiones.sinErrores' | transloco) }}
            </dd>
          </dl>
          @if (!c.ia.configurado) {
            <p class="m-0 rounded-[10px] bg-superficie px-3 py-2.5 text-[12.5px]">
              {{ 'conexiones.faltaCredencial' | transloco }}
              <a
                routerLink="/ajustes"
                class="font-semibold text-acento underline-offset-2 hover:underline"
                >{{ 'conexiones.irAjustes' | transloco }}</a
              >
            </p>
          }
        </section>

        <section [class]="tarjeta" class="col-span-2" aria-labelledby="con-salida">
          <h2 id="con-salida" class="m-0 text-lg font-extrabold">
            {{ 'conexiones.salida' | transloco }}
          </h2>
          <ul class="m-0 flex flex-col gap-1 pl-5">
            @for (s of c.salida; track s) {
              <li>{{ s }}</li>
            }
          </ul>
        </section>
      </div>
    } @else if (estado.cargando()) {
      <p class="m-0 text-tinta-suave" role="status">{{ 'conexiones.cargando' | transloco }}</p>
    }

    <section [class]="tarjeta" class="max-w-4xl" aria-labelledby="con-perfil">
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex-1">
          <h2 id="con-perfil" class="m-0 text-lg font-extrabold">
            {{ 'conexiones.perfil.titulo' | transloco }}
          </h2>
          <p class="m-0 text-tinta-suave">{{ 'conexiones.perfil.movido' | transloco }}</p>
        </div>
        <a hlmBtn variant="outline" routerLink="/mi-stack">{{ 'miStack.titulo' | transloco }}</a>
      </div>
    </section>
  `,
})
export class ConexionesPagina {
  protected readonly estado = inject(EstadoIaStore);
  protected readonly formato = inject(Formato);
  protected readonly tarjeta = TARJETA;

  constructor() {
    void this.estado.cargar();
  }

  protected claseEstado(ok: boolean): string {
    return ok ? 'text-[#1D6638]' : 'text-aviso-tinta';
  }
}
