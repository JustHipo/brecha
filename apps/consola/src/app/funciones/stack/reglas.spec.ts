import { describe, expect, it } from 'vitest';
import { haceDias, nivelSugerido, proyectosDe } from './reglas';

const f = (
  nombre: string,
  nivel: 'produccion' | 'personal' | 'curso' | null,
  proyectos: string[],
) => ({
  nombre,
  nivel,
  proyectos,
});

describe('nivel sugerido (S5)', () => {
  const fichas = [
    f('NestJS', 'produccion', ['uPlanner']),
    f('Angular', 'produccion', ['uPlanner', 'Brecha']),
    f('FastAPI', 'personal', ['Brecha']),
    f('Python', 'curso', ['Universidad']),
  ];

  it('sugiere el nivel que más se repite entre las fichas del mismo proyecto', () => {
    expect(nivelSugerido(f('Prisma', null, ['uPlanner']), fichas)).toEqual({
      nivel: 'produccion',
      proyecto: 'uPlanner',
    });
  });

  it('en empate gana el de más peso y no cuenta la misma ficha', () => {
    expect(nivelSugerido(f('pytest', null, ['brecha']), fichas)?.nivel).toBe('produccion');
    expect(nivelSugerido(f('FastAPI', null, ['Brecha']), fichas)?.nivel).toBe('produccion');
  });

  it('no sugiere si ya tiene nivel o no comparte proyectos', () => {
    expect(nivelSugerido(f('Prisma', 'curso', ['uPlanner']), fichas)).toBeNull();
    expect(nivelSugerido(f('Go', null, ['Otro']), fichas)).toBeNull();
    expect(nivelSugerido(f('Go', null, []), fichas)).toBeNull();
  });
});

describe('proyectos escritos con comas', () => {
  it('limpia vacíos y repetidos sin importar mayúsculas', () => {
    expect(proyectosDe(' uPlanner, Brecha ,, uplanner,')).toEqual(['uPlanner', 'Brecha']);
    expect(proyectosDe('')).toEqual([]);
  });
});

describe('haceDias', () => {
  it('resta días en UTC', () => {
    expect(haceDias(30, new Date('2026-12-05T12:00:00Z'))).toBe('2026-11-05T12:00:00.000Z');
  });
});
