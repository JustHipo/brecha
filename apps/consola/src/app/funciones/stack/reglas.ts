import type { DominioFicha, Ficha, NivelFicha } from '../../nucleo/api/ia.service';

/** De más a menos peso (FS-D15): producción 1, proyecto personal 0,8, curso 0,5. */
export const NIVELES: readonly NivelFicha[] = ['produccion', 'personal', 'curso'];

/** Qué tan bien la dominas, de menos a más (FS-D24). Informativo: no pesa en el calce. */
export const DOMINIOS: readonly DominioFicha[] = ['basico', 'intermedio', 'avanzado'];

/**
 * Nivel sugerido para una ficha sin nivel (FS-D13, S5): el que más se repite entre tus otras fichas que
 * comparten algún proyecto con ella; si empatan, el de más peso. Sin proyectos en común, ninguno.
 */
export function nivelSugerido(
  ficha: Pick<Ficha, 'nombre' | 'nivel' | 'proyectos'>,
  fichas: readonly Pick<Ficha, 'nombre' | 'nivel' | 'proyectos'>[],
): { nivel: NivelFicha; proyecto: string } | null {
  if (ficha.nivel || !ficha.proyectos.length) return null;
  const propios = new Set(ficha.proyectos.map((p) => p.toLowerCase()));
  const votos = new Map<NivelFicha, { n: number; proyecto: string }>();
  for (const f of fichas) {
    if (!f.nivel || f.nombre.toLowerCase() === ficha.nombre.toLowerCase()) continue;
    const comun = f.proyectos.find((p) => propios.has(p.toLowerCase()));
    if (!comun) continue;
    const v = votos.get(f.nivel);
    votos.set(f.nivel, { n: (v?.n ?? 0) + 1, proyecto: v?.proyecto ?? comun });
  }
  let mejor: { nivel: NivelFicha; proyecto: string; n: number } | null = null;
  for (const nivel of NIVELES) {
    const v = votos.get(nivel);
    if (v && (!mejor || v.n > mejor.n)) mejor = { nivel, ...v };
  }
  return mejor ? { nivel: mejor.nivel, proyecto: mejor.proyecto } : null;
}

/** «uPlanner, Brecha ,, uplanner» → ["uPlanner", "Brecha"]: sin vacíos ni repetidos, máximo 20 de 60. */
export function proyectosDe(texto: string): string[] {
  const vistos = new Set<string>();
  const salida: string[] = [];
  for (const crudo of texto.split(',')) {
    const p = crudo.trim().slice(0, 60);
    if (!p || vistos.has(p.toLowerCase())) continue;
    vistos.add(p.toLowerCase());
    salida.push(p);
  }
  return salida.slice(0, 20);
}

/** Fecha ISO de hace `dias` días, para «aplicadas solas» recientes. */
export function haceDias(dias: number, hoy: Date = new Date()): string {
  return new Date(hoy.getTime() - dias * 86_400_000).toISOString();
}
