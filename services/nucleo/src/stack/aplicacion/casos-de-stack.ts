import { ErrorDeDominio } from '../../compartido/dominio/error-de-dominio';
import type { Reloj } from '../../compartido/dominio/puertos';
import { DatoDeStackInvalido, NoEstaEnTuStack } from './errores';
import type {
  DatosDeFicha,
  EdicionDeFicha,
  PropuestaDeRelacion,
  RelacionDeStack,
  ServicioDeStack,
  TipoDeRelacion,
} from './puertos';

const TIPOS: readonly TipoDeRelacion[] = ['mismo', 'parecido', 'cubre'];
const DIAS_APLICADAS_SOLAS = 30;
const MAXIMO_PROPUESTAS = 30;
const MAXIMO_ROJOS = 25;
const MAXIMO_CREAR = 100;
const MAXIMO_EDITAR = 200;
const MAXIMO_CAMBIOS = 30;

export type ResultadoDePropuesta = 'propuesta' | 'aplicada_sola' | 'ya_decidida';

const relacion = (r: RelacionDeStack) => ({
  id: r.id,
  termino: r.termino,
  ficha: r.ficha,
  tipo: r.tipo,
  certeza: r.certeza,
  origen: r.origen,
  ...(r.impacto !== undefined ? { avisos: r.impacto } : {}),
});

/** El motivo de lo que escribe una IA: obligatorio, para que la persona entienda el cambio al revisarlo. */
function motivoDe(m: string | undefined): string {
  const t = (m ?? '').trim();
  if (!t || t.length > 300)
    throw new DatoDeStackInvalido(
      'El motivo va de 1 a 300 caracteres: di qué te pidió o aprobó la persona',
      'motivo',
    );
  return t;
}

/**
 * Lo que una IA conectada por MCP puede hacer con «Mi stack» (docs/diseno/ficha-skills.md, F5 y F8): leerlo,
 * proponer que un término de los avisos es una ficha tuya y, solo con lo que la persona pidió o aprobó, crear,
 * editar y quitar fichas. Todo lo que escribe queda con origen «ia» y su motivo, y se revierte (FS-D25).
 */
export class CasosDeStack {
  constructor(private readonly d: { stack: ServicioDeStack; reloj: Reloj }) {}

  async verMiStack() {
    const desde = new Date(this.d.reloj.ahora().getTime() - DIAS_APLICADAS_SOLAS * 86_400_000);
    const [stack, propuestas, solas, rojos, cambios] = await Promise.all([
      this.d.stack.stack(),
      this.d.stack.relaciones('propuesta'),
      this.d.stack.aplicadasSolas(desde),
      this.d.stack.terminosEnRojo(100),
      this.d.stack.cambios('ia', MAXIMO_CAMBIOS),
    ]);
    const recientes = cambios.filter((c) => Date.parse(c.creadoEn) >= desde.getTime());
    const libres = rojos.items.filter((t) => !t.propuestaPendiente && !t.descartada);
    return {
      anosTotales: stack.anosTotales,
      certezaParaAplicarSola: stack.certezaParaAplicarSola,
      fichas: stack.fichas.map((f) => ({
        nombre: f.nombre,
        tipo: f.tipo,
        anos: f.anos,
        nivel: f.nivel,
        dominio: f.dominio ?? null,
        proyectos: f.proyectos,
        ...(f.descripcion ? { descripcion: f.descripcion } : {}),
        ...(f.deducida ? { deducida: true } : {}),
      })),
      sinNivel: stack.fichas.filter((f) => !f.nivel).map((f) => f.nombre),
      sinDominio: stack.fichas.filter((f) => !f.dominio).map((f) => f.nombre),
      propuestasPorRevisar: {
        total: propuestas.length,
        items: propuestas.slice(0, MAXIMO_PROPUESTAS).map(relacion),
      },
      aplicadasSolas: solas.filter((r) => r.estado === 'confirmada').map(relacion),
      // Lo que una IA escribió en las fichas y sigue sin revertir (FS-D25); el detalle, en ver_cambios_de_stack.
      cambiosRecientes: {
        total: recientes.length,
        items: recientes.slice(0, 10).map((c) => ({
          id: c.id,
          accion: c.accion,
          ficha: c.ficha,
          campos: c.campos,
          motivo: c.motivo,
          lote: c.lote,
          creadoEn: c.creadoEn,
        })),
      },
      terminosEnRojo: {
        total: rojos.total,
        sinRelacion: libres.slice(0, MAXIMO_ROJOS).map((t) => ({ termino: t.texto, avisos: t.avisosEnRojo })),
      },
    };
  }

  async crearFichas(fichas: DatosDeFicha[], motivo: string | undefined) {
    const m = motivoDe(motivo);
    if (!fichas.length || fichas.length > MAXIMO_CREAR)
      throw new DatoDeStackInvalido(`Van de 1 a ${MAXIMO_CREAR} fichas por llamada`, 'fichas');
    return this.d.stack.loteDeFichas({ crear: fichas, editar: [], motivo: m });
  }

  async editarFichas(ediciones: EdicionDeFicha[], motivo: string | undefined) {
    const m = motivoDe(motivo);
    if (!ediciones.length || ediciones.length > MAXIMO_EDITAR)
      throw new DatoDeStackInvalido(`Van de 1 a ${MAXIMO_EDITAR} ediciones por llamada`, 'ediciones');
    try {
      return await this.d.stack.loteDeFichas({ crear: [], editar: ediciones, motivo: m });
    } catch (e) {
      // Una ficha que no existe: se devuelve la lista para que la IA corrija el nombre.
      if (e instanceof ErrorDeDominio && e.codigo === 'NO_ENCONTRADO')
        throw new NoEstaEnTuStack(`${e.message}. Fichas: ${await this.nombres()}`, 'ficha');
      throw e;
    }
  }

  async quitarFicha(nombre: string, motivo: string | undefined) {
    const m = motivoDe(motivo);
    const { fichas } = await this.d.stack.stack();
    const ficha = fichas.find((f) => f.nombre.toLowerCase() === nombre.trim().toLowerCase());
    if (!ficha)
      throw new NoEstaEnTuStack(
        `«${nombre}» no es una ficha de tu stack. Fichas: ${fichas.map((f) => f.nombre).join(', ') || 'ninguna'}`,
        'ficha',
      );
    const r = await this.d.stack.quitarFicha(ficha.id, m);
    return { quitada: ficha.nombre, recalculados: r.recalculados };
  }

  async verCambios(todos: boolean) {
    const items = await this.d.stack.cambios(todos ? undefined : 'ia', MAXIMO_CAMBIOS);
    return { items };
  }

  async revertirCambios(p: { ids?: number[]; lote?: string }) {
    const ids = p.ids?.filter((x) => Number.isInteger(x) && x > 0);
    const lote = p.lote?.trim();
    if (!!ids?.length === !!lote)
      throw new DatoDeStackInvalido('Indica ids o lote (de ver_cambios_de_stack), uno de los dos', 'ids');
    return this.d.stack.revertir(ids?.length ? { ids } : { lote: lote! });
  }

  private async nombres() {
    const { fichas } = await this.d.stack.stack();
    return fichas.map((f) => f.nombre).join(', ') || 'ninguna';
  }

  async proponerRelacion(p: PropuestaDeRelacion) {
    const termino = p.termino.trim();
    if (!termino || termino.length > 200)
      throw new DatoDeStackInvalido('El término va de 1 a 200 caracteres', 'termino');
    if (!TIPOS.includes(p.tipo)) throw new DatoDeStackInvalido('tipo es mismo, parecido o cubre', 'tipo');
    if (!(p.certeza >= 0 && p.certeza <= 1)) throw new DatoDeStackInvalido('certeza va de 0 a 1', 'certeza');
    const motivo = p.motivo?.trim();
    if (motivo && motivo.length > 300)
      throw new DatoDeStackInvalido('El motivo va hasta 300 caracteres', 'motivo');
    // La ficha tiene que existir: proponer una relación no puede inventar una skill (FS-D7).
    const { fichas } = await this.d.stack.stack();
    const ficha = fichas.find((f) => f.nombre.toLowerCase() === p.ficha.trim().toLowerCase());
    if (!ficha)
      throw new NoEstaEnTuStack(
        `«${p.ficha}» no es una ficha de tu stack. Fichas: ${fichas.map((f) => f.nombre).join(', ') || 'ninguna'}`,
        'ficha',
      );
    const r = await this.d.stack.proponer({
      termino,
      ficha: ficha.nombre,
      tipo: p.tipo,
      certeza: p.certeza,
      ...(motivo ? { motivo } : {}),
    });
    const resultado: ResultadoDePropuesta = r.yaDecidida
      ? 'ya_decidida'
      : r.relacion.aplicadaSola
        ? 'aplicada_sola'
        : 'propuesta';
    return {
      resultado,
      relacion: { ...relacion(r.relacion), estado: r.relacion.estado },
      recalculados: r.recalculados,
    };
  }
}
