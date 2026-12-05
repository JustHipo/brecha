import type { Reloj } from '../../compartido/dominio/puertos';
import { DatoDeStackInvalido, NoEstaEnTuStack } from './errores';
import type { PropuestaDeRelacion, RelacionDeStack, ServicioDeStack, TipoDeRelacion } from './puertos';

const TIPOS: readonly TipoDeRelacion[] = ['mismo', 'parecido', 'cubre'];
const DIAS_APLICADAS_SOLAS = 30;
const MAXIMO_PROPUESTAS = 30;
const MAXIMO_ROJOS = 25;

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

/**
 * Lo que una IA conectada por MCP puede hacer con «Mi stack» (docs/diseno/ficha-skills.md, F5): leerlo y
 * proponer que un término de los avisos es una ficha tuya. No crea fichas ni cambia niveles, años o proyectos:
 * eso es experiencia y la decide la persona (FS-D7).
 */
export class CasosDeStack {
  constructor(private readonly d: { stack: ServicioDeStack; reloj: Reloj }) {}

  async verMiStack() {
    const desde = new Date(this.d.reloj.ahora().getTime() - DIAS_APLICADAS_SOLAS * 86_400_000);
    const [stack, propuestas, solas, rojos] = await Promise.all([
      this.d.stack.stack(),
      this.d.stack.relaciones('propuesta'),
      this.d.stack.aplicadasSolas(desde),
      this.d.stack.terminosEnRojo(100),
    ]);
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
      terminosEnRojo: {
        total: rojos.total,
        sinRelacion: libres.slice(0, MAXIMO_ROJOS).map((t) => ({ termino: t.texto, avisos: t.avisosEnRojo })),
      },
    };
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
