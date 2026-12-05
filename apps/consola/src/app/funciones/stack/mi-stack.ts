import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { HlmButton } from '@brecha/ui/button';
import { HlmInput } from '@brecha/ui/input';
import type {
  CambioFicha,
  Clasificacion,
  Ficha,
  FichaEntrada,
  NivelFicha,
  DominioFicha,
  RelacionStack,
  TipoFicha,
  TipoRelacion,
} from '../../nucleo/api/ia.service';
import { Avisos } from '../../nucleo/avisos';
import { Formato } from '../../nucleo/idioma/idioma';
import { DIAS_APLICADAS_SOLAS, MiStackStore } from './mi-stack.store';
import { DOMINIOS, NIVELES, nivelSugerido, proyectosDe } from './reglas';
import { Relacionar, SELECT } from './relacionar';
import { MarcaNivel } from './piezas';

const TARJETA =
  'flex max-w-5xl flex-col gap-3 rounded-[12px] border border-linea bg-fondo px-5 py-4 shadow-tarjeta';

interface Borrador {
  id: number | null;
  nombre: string;
  tipo: TipoFicha;
  nivel: NivelFicha | null;
  dominio: DominioFicha | null;
  anos: number;
  proyectos: string;
  descripcion: string;
}

const VACIO: Borrador = {
  id: null,
  nombre: '',
  tipo: 'herramienta',
  nivel: null,
  dominio: null,
  anos: 1,
  proyectos: '',
  descripcion: '',
};

/**
 * Mi stack (ficha-skills.md, FS-D9): tus fichas con nivel, años y proyectos, lo que la IA propone, lo que
 * aplicó sola y lo que más sale en rojo en tus avisos. Nada cambia tu experiencia sin tu sí (FS-D7).
 */
@Component({
  selector: 'b-mi-stack',
  imports: [TranslocoPipe, HlmButton, HlmInput, Relacionar, MarcaNivel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex flex-col gap-4 px-6 pt-[22px] pb-10' },
  template: `
    <div class="flex max-w-5xl flex-wrap items-end gap-3">
      <div class="flex-1">
        <h1 class="titulo-pagina m-0">{{ 'miStack.titulo' | transloco }}</h1>
        <p class="mt-0.5 mb-0 text-tinta-suave">{{ 'miStack.resumen' | transloco }}</p>
      </div>
      <button
        hlmBtn
        variant="outline"
        size="sm"
        type="button"
        [disabled]="store.cargando()"
        (click)="store.cargar()"
      >
        {{ 'conexiones.actualizar' | transloco }}
      </button>
    </div>

    @if (store.error(); as e) {
      <p
        role="alert"
        class="m-0 max-w-5xl rounded-[10px] border border-aviso-borde bg-aviso-fondo px-3.5 py-3 text-aviso-tinta"
      >
        {{ e.clave | transloco }}
      </p>
    }

    @if (store.stack(); as st) {
      <!-- Fichas -->
      <section [class]="tarjeta" aria-labelledby="ms-fichas">
        <div class="flex flex-wrap items-end gap-3">
          <div class="flex-1">
            <h2 id="ms-fichas" class="m-0 text-lg font-extrabold">
              {{ 'miStack.fichas.titulo' | transloco }}
            </h2>
            <p class="m-0 text-tinta-suave">{{ 'miStack.fichas.texto' | transloco }}</p>
          </div>
          <form
            class="flex items-end gap-2"
            (submit)="$event.preventDefault(); guardarAnosTotales()"
          >
            <label class="flex flex-col gap-1">
              <span class="text-[12.5px] font-semibold">{{
                'conexiones.perfil.anosTotales' | transloco
              }}</span>
              <input
                hlmInput
                type="number"
                min="0"
                max="60"
                step="0.5"
                class="w-24"
                [value]="anosTotales() ?? st.anosTotales"
                (input)="anosTotales.set(numero($any($event.target).value))"
              />
            </label>
            @if (anosTotales() !== null && anosTotales() !== st.anosTotales) {
              <button hlmBtn size="sm" type="submit">{{ 'miStack.guardar' | transloco }}</button>
            }
          </form>
        </div>

        <table class="w-full border-collapse text-left" data-fichas>
          <caption class="solo-lector">
            {{
              'miStack.fichas.titulo' | transloco
            }}
          </caption>
          <thead>
            <tr class="text-xs text-tinta-suave">
              <th scope="col" class="py-1 font-semibold">{{ 'miStack.ficha' | transloco }}</th>
              <th scope="col" class="py-1 font-semibold">{{ 'miStack.nivel' | transloco }}</th>
              <th scope="col" class="py-1 font-semibold">{{ 'miStack.dominio' | transloco }}</th>
              <th scope="col" class="py-1 font-semibold">
                {{ 'conexiones.perfil.anos' | transloco }}
              </th>
              <th scope="col" class="py-1 font-semibold">
                {{ 'miStack.proyectos' | transloco }}
              </th>
              <th scope="col" class="py-1">
                <span class="solo-lector">{{ 'conexiones.perfil.acciones' | transloco }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            @for (f of st.fichas; track f.id) {
              <tr class="border-t border-linea align-top" [attr.data-ficha]="f.nombre">
                <td class="py-2 pr-3">
                  <span class="font-semibold">{{ f.nombre }}</span>
                  @if (f.tipo === 'practica') {
                    <span class="etiqueta ml-1 text-tinta-suave">{{
                      'miStack.tiposFicha.practica' | transloco
                    }}</span>
                  }
                  @if (f.deducida) {
                    <span class="etiqueta ml-1 text-aviso-tinta">{{
                      'miStack.deducida' | transloco
                    }}</span>
                  }
                  @if (f.descripcion) {
                    <p class="m-0 mt-0.5 max-w-xs text-[12.5px] text-tinta-suave">
                      {{ f.descripcion }}
                    </p>
                  }
                </td>
                <td class="py-2 pr-3">
                  @if (f.nivel) {
                    <b-nivel [nivel]="f.nivel" />
                  } @else {
                    <span class="text-[12.5px] text-tinta-suave">{{
                      'miStack.sinNivel' | transloco
                    }}</span>
                    @if (sugerido(f); as s) {
                      <button
                        hlmBtn
                        variant="link"
                        size="sm"
                        type="button"
                        class="block h-auto p-0 text-[12.5px]"
                        (click)="usarSugerido(f, s.nivel)"
                      >
                        {{
                          'miStack.usarSugerido'
                            | transloco
                              : {
                                  nivel: ('miStack.niveles.' + s.nivel | transloco),
                                  proyecto: s.proyecto,
                                }
                        }}
                      </button>
                    }
                  }
                </td>
                <td class="py-2 pr-3 text-[12.5px]" [attr.data-dominio]="f.dominio">
                  @if (f.dominio) {
                    {{ 'miStack.dominios.' + f.dominio | transloco }}
                  } @else {
                    <span class="text-tinta-suave">{{ 'miStack.sinDominio' | transloco }}</span>
                  }
                </td>
                <td class="py-2 pr-3 tabular-nums">{{ formato.numero(f.anos) }}</td>
                <td class="py-2 pr-3">
                  <ul class="m-0 flex list-none flex-wrap gap-1 p-0">
                    @for (p of f.proyectos; track p) {
                      <li class="rounded-[5px] bg-superficie px-[7px] py-[1px] text-xs">{{ p }}</li>
                    } @empty {
                      <li class="text-[12.5px] text-tinta-suave">
                        {{ 'miStack.sinProyectos' | transloco }}
                      </li>
                    }
                  </ul>
                </td>
                <td class="py-2 text-right whitespace-nowrap">
                  @if (porQuitar() === f.id) {
                    <span class="mr-1 text-[12.5px]">{{ 'miStack.quitarSeguro' | transloco }}</span>
                    <button
                      hlmBtn
                      variant="destructive"
                      size="sm"
                      type="button"
                      (click)="quitar(f)"
                    >
                      {{ 'miStack.si' | transloco }}
                    </button>
                    <button
                      hlmBtn
                      variant="ghost"
                      size="sm"
                      type="button"
                      (click)="porQuitar.set(null)"
                    >
                      {{ 'miStack.no' | transloco }}
                    </button>
                  } @else {
                    <button
                      hlmBtn
                      variant="ghost"
                      size="sm"
                      type="button"
                      [attr.aria-label]="'miStack.editarDe' | transloco: { ficha: f.nombre }"
                      (click)="abrirEdicion(f)"
                    >
                      {{ 'miStack.editar' | transloco }}
                    </button>
                    <button
                      hlmBtn
                      variant="ghost"
                      size="sm"
                      type="button"
                      [attr.aria-label]="
                        'conexiones.perfil.quitarDe' | transloco: { herramienta: f.nombre }
                      "
                      (click)="porQuitar.set(f.id)"
                    >
                      {{ 'conexiones.perfil.quitar' | transloco }}
                    </button>
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="5" class="py-3 text-tinta-suave">
                  {{ 'conexiones.perfil.vacio' | transloco }}
                </td>
              </tr>
            }
          </tbody>
        </table>

        @if (borrador(); as b) {
          <form
            class="flex flex-col gap-3 rounded-[10px] border border-linea bg-superficie-panel px-4 py-3"
            aria-labelledby="ms-form"
            (submit)="$event.preventDefault(); guardarFicha()"
            data-form-ficha
          >
            <h3 id="ms-form" class="m-0 text-base font-extrabold">
              {{ (b.id === null ? 'miStack.nuevaFicha' : 'miStack.editarFicha') | transloco }}
            </h3>
            <div class="flex flex-wrap items-end gap-3">
              <label class="flex flex-col gap-1">
                <span class="font-semibold">{{ 'miStack.nombre' | transloco }}</span>
                <input
                  hlmInput
                  class="w-56"
                  maxlength="80"
                  required
                  name="nombre"
                  [value]="b.nombre"
                  (input)="cambiar({ nombre: $any($event.target).value })"
                />
              </label>
              <label class="flex flex-col gap-1">
                <span class="font-semibold">{{ 'miStack.tipo' | transloco }}</span>
                <select
                  [class]="select"
                  name="tipo"
                  (change)="cambiar({ tipo: $any($event.target).value })"
                >
                  @for (t of tiposFicha; track t) {
                    <option [value]="t" [selected]="t === b.tipo">
                      {{ 'miStack.tiposFicha.' + t | transloco }}
                    </option>
                  }
                </select>
              </label>
              <label class="flex flex-col gap-1">
                <span class="font-semibold">{{ 'miStack.nivel' | transloco }}</span>
                <select
                  [class]="select"
                  name="nivel"
                  (change)="cambiar({ nivel: $any($event.target).value || null })"
                >
                  <option value="" [selected]="!b.nivel">
                    {{ 'miStack.sinNivel' | transloco }}
                  </option>
                  @for (n of niveles; track n) {
                    <option [value]="n" [selected]="n === b.nivel">
                      {{ 'miStack.niveles.' + n | transloco }}
                    </option>
                  }
                </select>
              </label>
              <label class="flex flex-col gap-1">
                <span class="font-semibold">{{ 'miStack.dominio' | transloco }}</span>
                <select
                  [class]="select"
                  name="dominio"
                  aria-describedby="ms-dominio-ayuda"
                  (change)="cambiar({ dominio: $any($event.target).value || null })"
                >
                  <option value="" [selected]="!b.dominio">
                    {{ 'miStack.sinDominio' | transloco }}
                  </option>
                  @for (d of dominios; track d) {
                    <option [value]="d" [selected]="d === b.dominio">
                      {{ 'miStack.dominios.' + d | transloco }}
                    </option>
                  }
                </select>
              </label>
              <label class="flex flex-col gap-1">
                <span class="font-semibold">{{ 'conexiones.perfil.anos' | transloco }}</span>
                <input
                  hlmInput
                  type="number"
                  min="0"
                  max="60"
                  step="0.5"
                  class="w-24"
                  name="anos"
                  [value]="b.anos"
                  (input)="cambiar({ anos: numero($any($event.target).value) })"
                />
              </label>
            </div>
            <p id="ms-dominio-ayuda" class="m-0 text-[12.5px] text-tinta-suave">
              {{ 'miStack.dominioAyuda' | transloco }}
            </p>
            @if (sugeridoBorrador(); as s) {
              <p class="m-0 text-[12.5px] text-tinta-suave">
                {{
                  'miStack.sugerido'
                    | transloco
                      : { nivel: ('miStack.niveles.' + s.nivel | transloco), proyecto: s.proyecto }
                }}
                <button
                  hlmBtn
                  variant="link"
                  size="sm"
                  type="button"
                  class="h-auto p-0 text-[12.5px]"
                  (click)="cambiar({ nivel: s.nivel })"
                >
                  {{ 'miStack.usar' | transloco }}
                </button>
              </p>
            }
            <label class="flex flex-col gap-1">
              <span class="font-semibold">{{ 'miStack.proyectos' | transloco }}</span>
              <input
                hlmInput
                name="proyectos"
                [value]="b.proyectos"
                (input)="cambiar({ proyectos: $any($event.target).value })"
              />
              <span class="text-[12.5px] text-tinta-suave">{{
                'miStack.proyectosAyuda' | transloco
              }}</span>
            </label>
            @if (proyectosParaSumar().length) {
              <div class="flex flex-wrap items-center gap-1">
                <span class="text-[12.5px] text-tinta-suave">{{
                  'miStack.proyectosConocidos' | transloco
                }}</span>
                @for (p of proyectosParaSumar(); track p) {
                  <button
                    hlmBtn
                    variant="outline"
                    size="sm"
                    type="button"
                    class="h-6 px-2 text-xs"
                    [attr.aria-label]="'miStack.sumarProyecto' | transloco: { proyecto: p }"
                    (click)="sumarProyecto(p)"
                  >
                    + {{ p }}
                  </button>
                }
              </div>
            }
            <label class="flex flex-col gap-1">
              <span class="font-semibold">{{ 'miStack.descripcion' | transloco }}</span>
              <textarea
                hlmInput
                rows="2"
                maxlength="2000"
                name="descripcion"
                [value]="b.descripcion"
                (input)="cambiar({ descripcion: $any($event.target).value })"
              ></textarea>
            </label>
            <div class="flex gap-2">
              <button hlmBtn type="submit" [disabled]="!b.nombre.trim() || guardando()">
                {{ 'miStack.guardar' | transloco }}
              </button>
              <button hlmBtn variant="ghost" type="button" (click)="borrador.set(null)">
                {{ 'miStack.cancelar' | transloco }}
              </button>
            </div>
          </form>
        } @else {
          <button hlmBtn variant="outline" type="button" class="w-fit" (click)="nuevaFicha('')">
            {{ 'miStack.nuevaFicha' | transloco }}
          </button>
        }
      </section>

      <!-- Por revisar -->
      <section [class]="tarjeta" aria-labelledby="ms-propuestas" data-propuestas>
        <div>
          <h2 id="ms-propuestas" class="m-0 text-lg font-extrabold">
            {{ 'miStack.propuestas.titulo' | transloco }}
            @if (store.propuestas().length) {
              <span class="font-normal text-tinta-suave">({{ store.propuestas().length }})</span>
            }
          </h2>
          <p class="m-0 text-tinta-suave">{{ 'miStack.propuestas.texto' | transloco }}</p>
        </div>
        @if (store.propuestas().length) {
          <div class="flex flex-wrap items-center gap-2">
            <label class="flex items-center gap-1.5 text-[12.5px]">
              <input
                type="checkbox"
                [checked]="todasMarcadas()"
                (change)="marcarTodas($any($event.target).checked)"
              />
              {{ 'miStack.propuestas.todas' | transloco }}
            </label>
            <button
              hlmBtn
              size="sm"
              type="button"
              [disabled]="!marcadas().size || decidiendo()"
              (click)="decidirMarcadas('confirmar')"
            >
              {{ 'miStack.propuestas.confirmarMarcadas' | transloco: { n: marcadas().size } }}
            </button>
            <button
              hlmBtn
              variant="outline"
              size="sm"
              type="button"
              [disabled]="!marcadas().size || decidiendo()"
              (click)="decidirMarcadas('descartar')"
            >
              {{ 'miStack.propuestas.descartarMarcadas' | transloco: { n: marcadas().size } }}
            </button>
          </div>
          <ul class="m-0 flex list-none flex-col p-0">
            @for (r of store.propuestas(); track r.id) {
              <li
                class="flex flex-wrap items-center gap-2 border-t border-linea py-2"
                [attr.data-propuesta]="r.termino"
              >
                <input
                  type="checkbox"
                  [checked]="marcadas().has(r.id)"
                  [attr.aria-label]="
                    'miStack.propuestas.marcar' | transloco: { termino: r.termino, ficha: r.ficha }
                  "
                  (change)="marcar(r.id, $any($event.target).checked)"
                />
                <span class="min-w-0 flex-1">
                  <span class="font-semibold">{{ r.termino }}</span>
                  <span aria-hidden="true"> → </span>
                  <span class="solo-lector">{{ 'miStack.hacia' | transloco }}</span>
                  <span class="font-semibold">{{ r.ficha }}</span>
                  <span class="ml-1 text-[12.5px] text-tinta-suave">
                    {{ 'miStack.origenes.' + r.origen | transloco }} ·
                    {{ 'miStack.certeza' | transloco: { n: porcentaje(r.certeza) } }} ·
                    {{ 'miStack.impacto' | transloco: { n: r.impacto ?? 0 } }}
                  </span>
                </span>
                <select
                  [class]="select"
                  class="h-8 text-[12.5px]"
                  [attr.aria-label]="'miStack.relacionar.tipo' | transloco"
                  (change)="cambiarTipo(r.id, $any($event.target).value)"
                >
                  @for (t of tiposRelacion; track t) {
                    <option [value]="t" [selected]="t === tipoDe(r)">
                      {{ 'miStack.tipos.' + t | transloco }}
                    </option>
                  }
                </select>
                <button
                  hlmBtn
                  size="sm"
                  type="button"
                  [disabled]="decidiendo()"
                  (click)="decidirUna(r, 'confirmar')"
                >
                  {{ 'miStack.confirmar' | transloco }}
                </button>
                <button
                  hlmBtn
                  variant="ghost"
                  size="sm"
                  type="button"
                  [disabled]="decidiendo()"
                  (click)="decidirUna(r, 'descartar')"
                >
                  {{ 'miStack.descartar' | transloco }}
                </button>
              </li>
            }
          </ul>
        } @else {
          <p class="m-0 text-tinta-suave">{{ 'miStack.propuestas.vacio' | transloco }}</p>
        }
      </section>

      <!-- Aplicadas solas -->
      @if (store.aplicadasSolas().length) {
        <section [class]="tarjeta" aria-labelledby="ms-solas" data-aplicadas-solas>
          <div>
            <h2 id="ms-solas" class="m-0 text-lg font-extrabold">
              {{ 'miStack.solas.titulo' | transloco }}
            </h2>
            <p class="m-0 text-tinta-suave">
              {{ 'miStack.solas.texto' | transloco: { dias: diasSolas } }}
            </p>
          </div>
          <ul class="m-0 flex list-none flex-col p-0">
            @for (r of store.aplicadasSolas(); track r.id) {
              <li class="flex flex-wrap items-center gap-2 border-t border-linea py-2">
                <span class="flex-1">
                  <span class="font-semibold">{{ r.termino }}</span>
                  <span aria-hidden="true"> → </span>
                  <span class="solo-lector">{{ 'miStack.hacia' | transloco }}</span>
                  <span class="font-semibold">{{ r.ficha }}</span>
                  <span class="ml-1 text-[12.5px] text-tinta-suave">
                    {{ 'miStack.tipos.' + r.tipo | transloco }} ·
                    {{ 'miStack.certeza' | transloco: { n: porcentaje(r.certeza) } }}
                  </span>
                </span>
                <button
                  hlmBtn
                  variant="outline"
                  size="sm"
                  type="button"
                  [disabled]="decidiendo()"
                  (click)="decidirUna(r, 'descartar')"
                >
                  {{ 'miStack.revertir' | transloco }}
                </button>
              </li>
            }
          </ul>
        </section>
      }

      <!-- Cambios hechos por la IA (FS-D25) -->
      @if (gruposDeCambios().length) {
        <section [class]="tarjeta" aria-labelledby="ms-cambios" data-cambios-ia>
          <div>
            <h2 id="ms-cambios" class="m-0 text-lg font-extrabold">
              {{ 'miStack.cambios.titulo' | transloco }}
            </h2>
            <p class="m-0 text-tinta-suave">
              {{ 'miStack.cambios.texto' | transloco: { dias: diasSolas } }}
            </p>
          </div>
          @for (g of gruposDeCambios(); track g.clave) {
            <div class="flex flex-col border-t border-linea pt-2" [attr.data-lote]="g.lote">
              <div class="flex flex-wrap items-center gap-2">
                <p class="m-0 flex-1 text-[12.5px] text-tinta-suave">
                  {{ formato.fechaHora(g.creadoEn) }}
                  @if (g.motivo) {
                    · {{ 'miStack.cambios.motivo' | transloco: { motivo: g.motivo } }}
                  }
                </p>
                @if (g.lote && g.cambios.length > 1) {
                  <button
                    hlmBtn
                    variant="outline"
                    size="sm"
                    type="button"
                    [disabled]="revirtiendo()"
                    (click)="revertir({ lote: g.lote })"
                  >
                    {{ 'miStack.cambios.revertirLote' | transloco: { n: g.cambios.length } }}
                  </button>
                }
              </div>
              <ul class="m-0 flex list-none flex-col p-0">
                @for (c of g.cambios; track c.id) {
                  <li class="flex flex-wrap items-center gap-2 py-1.5" [attr.data-cambio]="c.ficha">
                    <span class="flex-1">
                      <span class="etiqueta text-tinta-suave">{{
                        'miStack.cambios.acciones.' + c.accion | transloco
                      }}</span>
                      {{ ' ' }}<span class="font-semibold">{{ c.ficha }}</span>
                      @for (campo of c.campos; track campo) {
                        {{ ' '
                        }}<span
                          class="ml-2 text-[12.5px] text-tinta-suave"
                          [attr.data-campo]="campo"
                        >
                          {{ 'miStack.cambios.campos.' + campo | transloco }}:
                          {{ valorDe(campo, c.antes?.[campo]) }}
                          <span aria-hidden="true"> → </span>
                          <span class="solo-lector"> {{ 'miStack.cambios.a' | transloco }} </span>
                          <span class="text-tinta">{{ valorDe(campo, c.despues?.[campo]) }}</span>
                        </span>
                      }
                    </span>
                    <button
                      hlmBtn
                      variant="ghost"
                      size="sm"
                      type="button"
                      [disabled]="revirtiendo()"
                      [attr.aria-label]="
                        'miStack.cambios.revertirDe'
                          | transloco
                            : {
                                accion: ('miStack.cambios.acciones.' + c.accion | transloco),
                                ficha: c.ficha,
                              }
                      "
                      (click)="revertir({ ids: [c.id] })"
                    >
                      {{ 'miStack.revertir' | transloco }}
                    </button>
                  </li>
                }
              </ul>
            </div>
          }
        </section>
      }

      <!-- Lo que más sale en rojo -->
      <section [class]="tarjeta" aria-labelledby="ms-rojo" data-terminos>
        <div class="flex flex-wrap items-end gap-3">
          <div class="flex-1">
            <h2 id="ms-rojo" class="m-0 text-lg font-extrabold">
              {{ 'miStack.rojo.titulo' | transloco }}
            </h2>
            <p class="m-0 text-tinta-suave">
              {{ 'miStack.rojo.texto' | transloco: { total: store.totalTerminos() } }}
            </p>
          </div>
          <button
            hlmBtn
            variant="outline"
            size="sm"
            type="button"
            [disabled]="estimando()"
            (click)="estimar()"
          >
            {{ 'miStack.rojo.estimar' | transloco }}
          </button>
        </div>
        @if (estimado(); as e) {
          <div
            class="flex flex-wrap items-center gap-3 rounded-[10px] border border-linea bg-superficie-panel px-3.5 py-2.5"
            role="status"
          >
            @if (e.error === 'nada_por_clasificar' || e.terminos === 0) {
              <span>{{ 'miStack.rojo.nada' | transloco }}</span>
            } @else {
              <span class="flex-1">{{
                'miStack.rojo.estimado'
                  | transloco: { n: e.terminos, llamadas: e.llamadas, usd: usd(e.estimadoUsd) }
              }}</span>
              <button
                hlmBtn
                size="sm"
                type="button"
                [disabled]="clasificando()"
                (click)="clasificar()"
              >
                {{ 'miStack.rojo.clasificar' | transloco: { usd: usd(e.estimadoUsd) } }}
              </button>
            }
          </div>
        }
        <ul class="m-0 flex list-none flex-col p-0">
          @for (t of store.terminos(); track t.termino) {
            <li
              class="flex flex-col gap-1.5 border-t border-linea py-2"
              [attr.data-termino]="t.termino"
            >
              <div class="flex flex-wrap items-center gap-2">
                <span class="flex-1">
                  <span class="font-semibold">{{ t.texto }}</span>
                  <span class="ml-1 text-[12.5px] text-tinta-suave">
                    {{ 'miStack.rojo.enAvisos' | transloco: { n: t.avisosEnRojo } }}
                    @if (t.propuestaPendiente) {
                      · {{ 'miStack.rojo.propuestaPendiente' | transloco }}
                    } @else if (t.descartada) {
                      · {{ 'miStack.rojo.descartada' | transloco }}
                    } @else if (t.revisadoPorIa) {
                      · {{ 'miStack.rojo.revisado' | transloco }}
                    }
                  </span>
                </span>
                @if (abierto() !== t.termino) {
                  <button
                    hlmBtn
                    variant="outline"
                    size="sm"
                    type="button"
                    (click)="abierto.set(t.termino)"
                  >
                    {{ 'miStack.loTengo' | transloco }}
                  </button>
                  <button
                    hlmBtn
                    variant="ghost"
                    size="sm"
                    type="button"
                    (click)="nuevaFicha(t.texto)"
                  >
                    {{ 'miStack.agregarComoFicha' | transloco }}
                  </button>
                }
              </div>
              @if (abierto() === t.termino) {
                <b-relacionar
                  [termino]="t.texto"
                  [fichas]="store.nombresDeFichas()"
                  (hecho)="abierto.set(null)"
                  (cerrar)="abierto.set(null)"
                />
              }
            </li>
          } @empty {
            <li class="text-tinta-suave">{{ 'miStack.rojo.vacio' | transloco }}</li>
          }
        </ul>
      </section>

      <!-- Confirmadas -->
      @if (store.confirmadas().length) {
        <details [class]="tarjeta" data-confirmadas>
          <summary class="cursor-pointer text-lg font-extrabold">
            {{ 'miStack.confirmadas.titulo' | transloco: { n: store.confirmadas().length } }}
          </summary>
          <p class="m-0 text-tinta-suave">{{ 'miStack.confirmadas.texto' | transloco }}</p>
          <ul class="m-0 flex list-none flex-col p-0">
            @for (r of store.confirmadas(); track r.id) {
              <li class="flex flex-wrap items-center gap-2 border-t border-linea py-1.5">
                <span class="flex-1">
                  <span class="font-semibold">{{ r.termino }}</span>
                  <span aria-hidden="true"> → </span>
                  <span class="solo-lector">{{ 'miStack.hacia' | transloco }}</span>
                  <span class="font-semibold">{{ r.ficha }}</span>
                  <span class="ml-1 text-[12.5px] text-tinta-suave">
                    {{ 'miStack.tipos.' + r.tipo | transloco }} ·
                    {{ 'miStack.origenes.' + r.origen | transloco }}
                  </span>
                </span>
                <button
                  hlmBtn
                  variant="ghost"
                  size="sm"
                  type="button"
                  [disabled]="decidiendo()"
                  (click)="decidirUna(r, 'descartar')"
                >
                  {{ 'conexiones.perfil.quitar' | transloco }}
                </button>
              </li>
            }
          </ul>
        </details>
      }
    } @else if (!store.error()) {
      <p class="m-0 text-tinta-suave" role="status">{{ 'tablero.cargando' | transloco }}</p>
    }
  `,
})
export class MiStackPagina {
  /** `?editar=Nombre` abre esa ficha; `?nueva=Nombre` abre una ficha nueva con ese nombre. */
  readonly editar = input<string | undefined>(undefined);
  readonly nueva = input<string | undefined>(undefined);

  protected readonly store = inject(MiStackStore);
  protected readonly formato = inject(Formato);
  private readonly avisos = inject(Avisos);
  private readonly t = inject(TranslocoService);
  protected readonly tarjeta = TARJETA;
  protected readonly select = SELECT;
  protected readonly niveles = NIVELES;
  protected readonly dominios = DOMINIOS;
  protected readonly diasSolas = DIAS_APLICADAS_SOLAS;
  protected readonly tiposFicha: readonly TipoFicha[] = ['herramienta', 'practica'];
  protected readonly tiposRelacion: readonly TipoRelacion[] = ['mismo', 'cubre', 'parecido'];

  protected readonly anosTotales = signal<number | null>(null);
  protected readonly borrador = signal<Borrador | null>(null);
  protected readonly guardando = signal(false);
  protected readonly porQuitar = signal<number | null>(null);
  protected readonly marcadas = signal<ReadonlySet<number>>(new Set());
  private readonly tipos = signal<ReadonlyMap<number, TipoRelacion>>(new Map());
  protected readonly decidiendo = signal(false);
  protected readonly revirtiendo = signal(false);
  protected readonly abierto = signal<string | null>(null);
  protected readonly estimado = signal<Clasificacion | null>(null);
  protected readonly estimando = signal(false);
  protected readonly clasificando = signal(false);
  private abrioDesdeRuta = false;

  protected readonly todasMarcadas = computed(
    () =>
      this.store.propuestas().length > 0 &&
      this.store.propuestas().every((r) => this.marcadas().has(r.id)),
  );

  protected readonly sugeridoBorrador = computed(() => {
    const b = this.borrador();
    if (!b) return null;
    return nivelSugerido(
      { nombre: b.nombre, nivel: b.nivel, proyectos: proyectosDe(b.proyectos) },
      this.store.fichas(),
    );
  });

  /** Proyectos de tus otras fichas que esta todavía no tiene, para sumarlos con un clic. */
  protected readonly proyectosParaSumar = computed(() => {
    const b = this.borrador();
    if (!b) return [];
    const ya = new Set(proyectosDe(b.proyectos).map((p) => p.toLowerCase()));
    return (this.store.stack()?.proyectos ?? []).filter((p) => !ya.has(p.toLowerCase()));
  });

  constructor() {
    void this.store.cargar();
    effect(() => {
      const st = this.store.stack();
      if (!st || this.abrioDesdeRuta) return;
      const editar = this.editar();
      const nueva = this.nueva();
      if (editar) {
        const f = st.fichas.find((x) => x.nombre.toLowerCase() === editar.toLowerCase());
        if (f) this.abrirEdicion(f);
        else this.nuevaFicha(editar);
        this.abrioDesdeRuta = true;
      } else if (nueva) {
        this.nuevaFicha(nueva);
        this.abrioDesdeRuta = true;
      }
    });
  }

  protected numero(v: string): number {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.min(n, 60) : 0;
  }

  protected porcentaje(x: number): number {
    return Math.round(x * 100);
  }

  protected usd(x: number): string {
    return x < 0.01 ? '< 0,01' : this.formato.numero(Math.round(x * 100) / 100);
  }

  protected sugerido(f: Ficha) {
    return nivelSugerido(f, this.store.fichas());
  }

  // Fichas

  protected nuevaFicha(nombre: string): void {
    this.borrador.set({ ...VACIO, nombre: nombre.slice(0, 80) });
    this.enfocarFormulario();
  }

  protected abrirEdicion(f: Ficha): void {
    this.borrador.set({
      id: f.id,
      nombre: f.nombre,
      tipo: f.tipo,
      nivel: f.nivel,
      dominio: f.dominio,
      anos: f.anos,
      proyectos: f.proyectos.join(', '),
      descripcion: f.descripcion,
    });
    this.enfocarFormulario();
  }

  private enfocarFormulario(): void {
    setTimeout(() => {
      const el = document.querySelector<HTMLInputElement>('[data-form-ficha] input[name=nombre]');
      el?.scrollIntoView({ block: 'center' });
      el?.focus();
    });
  }

  protected cambiar(parte: Partial<Borrador>): void {
    this.borrador.update((b) => (b ? { ...b, ...parte } : b));
  }

  protected sumarProyecto(p: string): void {
    const b = this.borrador();
    if (!b) return;
    this.cambiar({ proyectos: proyectosDe(`${b.proyectos},${p}`).join(', ') });
  }

  private entrada(b: Borrador): FichaEntrada {
    return {
      nombre: b.nombre.trim().slice(0, 80),
      anos: b.anos,
      tipo: b.tipo,
      nivel: b.nivel,
      dominio: b.dominio,
      proyectos: proyectosDe(b.proyectos),
      descripcion: b.descripcion.trim().slice(0, 2000),
    };
  }

  protected async guardarFicha(): Promise<void> {
    const b = this.borrador();
    if (!b || !b.nombre.trim()) return;
    this.guardando.set(true);
    const r = await this.store.guardarFicha(b.id, this.entrada(b));
    this.guardando.set(false);
    if (r.ok) {
      this.borrador.set(null);
      this.avisos.exito('miStack.fichaGuardada', { ficha: b.nombre.trim(), n: r.valor });
    } else this.avisos.error(r.error);
  }

  protected async usarSugerido(f: Ficha, nivel: NivelFicha): Promise<void> {
    const r = await this.store.guardarFicha(f.id, {
      nombre: f.nombre,
      anos: f.anos,
      tipo: f.tipo,
      nivel,
      dominio: f.dominio,
      proyectos: f.proyectos,
      descripcion: f.descripcion,
    });
    if (r.ok) this.avisos.exito('miStack.fichaGuardada', { ficha: f.nombre, n: r.valor });
    else this.avisos.error(r.error);
  }

  protected async quitar(f: Ficha): Promise<void> {
    this.porQuitar.set(null);
    const r = await this.store.borrarFicha(f.id);
    if (r.ok) this.avisos.exito('miStack.fichaQuitada', { ficha: f.nombre, n: r.valor });
    else this.avisos.error(r.error);
  }

  protected async guardarAnosTotales(): Promise<void> {
    const n = this.anosTotales();
    if (n === null) return;
    const r = await this.store.fijarAnosTotales(n);
    if (r.ok) {
      this.anosTotales.set(null);
      this.avisos.exito('conexiones.perfil.guardado', { n: r.valor });
    } else this.avisos.error(r.error);
  }

  // Propuestas

  protected marcar(id: number, si: boolean): void {
    this.marcadas.update((m) => {
      const n = new Set(m);
      if (si) n.add(id);
      else n.delete(id);
      return n;
    });
  }

  protected marcarTodas(si: boolean): void {
    this.marcadas.set(si ? new Set(this.store.propuestas().map((r) => r.id)) : new Set());
  }

  protected tipoDe(r: RelacionStack): TipoRelacion {
    return this.tipos().get(r.id) ?? r.tipo;
  }

  protected cambiarTipo(id: number, tipo: TipoRelacion): void {
    this.tipos.update((m) => new Map(m).set(id, tipo));
  }

  protected async decidirUna(r: RelacionStack, accion: 'confirmar' | 'descartar'): Promise<void> {
    const tipo = this.tipoDe(r);
    await this.decidir(
      [r.id],
      accion,
      accion === 'confirmar' && tipo !== r.tipo ? tipo : undefined,
    );
  }

  /** Confirma en grupos por tipo: la API recibe un solo tipo por pedido. */
  protected async decidirMarcadas(accion: 'confirmar' | 'descartar'): Promise<void> {
    const elegidas = this.store.propuestas().filter((r) => this.marcadas().has(r.id));
    if (accion === 'descartar') {
      await this.decidir(
        elegidas.map((r) => r.id),
        accion,
      );
      return;
    }
    const grupos = new Map<string, number[]>();
    for (const r of elegidas) {
      const t = this.tipoDe(r);
      const clave = t === r.tipo ? '' : t;
      grupos.set(clave, [...(grupos.get(clave) ?? []), r.id]);
    }
    for (const [tipo, ids] of grupos)
      await this.decidir(ids, accion, (tipo || undefined) as TipoRelacion | undefined);
  }

  private async decidir(
    ids: number[],
    accion: 'confirmar' | 'descartar',
    tipo?: TipoRelacion,
  ): Promise<void> {
    if (!ids.length) return;
    this.decidiendo.set(true);
    const r = await this.store.decidir(ids, accion, tipo);
    this.decidiendo.set(false);
    if (r.ok) {
      this.marcadas.update((m) => new Set([...m].filter((id) => !ids.includes(id))));
      this.avisos.exito(accion === 'confirmar' ? 'miStack.confirmadasN' : 'miStack.descartadasN', {
        k: ids.length,
        n: r.valor,
      });
    } else this.avisos.error(r.error);
  }

  // Cambios hechos por la IA (FS-D25)

  /** Los cambios de un mismo lote van juntos, con su motivo y la hora del primero. */
  protected readonly gruposDeCambios = computed(() => {
    const grupos: {
      clave: string;
      lote: string | null;
      motivo: string | null;
      creadoEn: string;
      cambios: CambioFicha[];
    }[] = [];
    for (const c of this.store.cambiosIa()) {
      const clave = c.lote ?? `c${c.id}`;
      const g = grupos.find((x) => x.clave === clave);
      if (g) g.cambios.push(c);
      else
        grupos.push({ clave, lote: c.lote, motivo: c.motivo, creadoEn: c.creadoEn, cambios: [c] });
    }
    return grupos;
  });

  protected valorDe(campo: string, v: unknown): string {
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length))
      return this.t.translate('miStack.cambios.vacio');
    if (campo === 'nivel') return this.t.translate(`miStack.niveles.${String(v)}`);
    if (campo === 'dominio') return this.t.translate(`miStack.dominios.${String(v)}`);
    if (campo === 'anos' && typeof v === 'number') return this.formato.numero(v);
    if (Array.isArray(v)) return v.join(', ');
    return String(v);
  }

  protected async revertir(p: { ids: number[] } | { lote: string }): Promise<void> {
    this.revirtiendo.set(true);
    const r = await this.store.revertirCambios(p);
    this.revirtiendo.set(false);
    if (!r.ok) {
      this.avisos.error(r.error);
      return;
    }
    if (r.valor.revertidos.length)
      this.avisos.exito('miStack.cambios.revertidos', {
        k: r.valor.revertidos.length,
        n: r.valor.recalculados,
      });
    if (r.valor.conflictos.length)
      this.avisos.aviso('miStack.cambios.conflictos', {
        fichas: [...new Set(r.valor.conflictos.map((c) => c.ficha))].join(', '),
      });
  }

  // Clasificar con IA (FS-D19: primero el estimado, después el sí)

  protected async estimar(): Promise<void> {
    this.estimando.set(true);
    const r = await this.store.estimar();
    this.estimando.set(false);
    if (r.ok) this.estimado.set(r.valor);
    else this.avisos.error(r.error);
  }

  protected async clasificar(): Promise<void> {
    this.clasificando.set(true);
    const r = await this.store.clasificar();
    this.clasificando.set(false);
    this.estimado.set(null);
    if (!r.ok) {
      this.avisos.error(r.error);
      return;
    }
    if (r.valor.error) this.avisos.aviso('miStack.rojo.error', { error: r.valor.error });
    else
      this.avisos.exito('miStack.rojo.clasificado', {
        propuestas: r.valor.propuestas,
        solas: r.valor.aplicadasSolas.length,
        usd: this.usd(r.valor.costoUsd),
      });
  }
}
