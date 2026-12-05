import { describe, expect, it } from 'vitest';
import { CasosDeStack } from './casos-de-stack';
import { NoEstaEnTuStack } from './errores';
import type { PropuestaDeRelacion, RelacionDeStack, ServicioDeStack } from './puertos';

const ahora = new Date('2026-12-05T12:00:00Z');
const reloj = { ahora: () => ahora, hoy: () => '2026-12-05', fechaDe: () => '2026-12-05' } as never;

function rel(x: Partial<RelacionDeStack>): RelacionDeStack {
  return {
    id: 1,
    termino: 't',
    ficha: 'Claude Code',
    tipo: 'mismo',
    certeza: 0.8,
    origen: 'ia',
    estado: 'propuesta',
    aplicadaSola: false,
    ...x,
  };
}

function servicio(sobre: Partial<ServicioDeStack> = {}) {
  const propuestas: PropuestaDeRelacion[] = [];
  const llamadas: unknown[][] = [];
  let desde: Date | null = null;
  const s: ServicioDeStack = {
    stack: async () => ({
      anosTotales: 3,
      certezaParaAplicarSola: 0.9,
      fichas: [
        {
          id: 1,
          nombre: 'Claude Code',
          anos: 1,
          tipo: 'herramienta',
          nivel: 'personal',
          dominio: 'avanzado',
          proyectos: ['Brecha'],
          descripcion: '',
          deducida: false,
        },
        {
          id: 2,
          nombre: 'Angular',
          anos: 1,
          tipo: 'herramienta',
          nivel: null,
          proyectos: [],
          descripcion: 'SPA',
          deducida: true,
        },
      ],
    }),
    relaciones: async () => [rel({ id: 5, termino: 'coding agentico', impacto: 4 })],
    aplicadasSolas: async (d) => {
      desde = d;
      return [
        rel({ id: 6, estado: 'confirmada', aplicadaSola: true }),
        rel({ id: 7, estado: 'descartada', aplicadaSola: true }),
      ];
    },
    terminosEnRojo: async () => ({
      total: 3,
      items: [
        {
          termino: 'react',
          texto: 'React',
          avisosEnRojo: 5,
          propuestaPendiente: false,
          descartada: false,
          revisadoPorIa: true,
        },
        {
          termino: 'coding agentico',
          texto: 'Coding agéntico',
          avisosEnRojo: 4,
          propuestaPendiente: true,
          descartada: false,
          revisadoPorIa: true,
        },
        {
          termino: 'gcp',
          texto: 'GCP',
          avisosEnRojo: 2,
          propuestaPendiente: false,
          descartada: true,
          revisadoPorIa: true,
        },
      ],
    }),
    proponer: async (p) => {
      propuestas.push(p);
      const sola = p.tipo === 'mismo' && p.certeza >= 0.9;
      return {
        relacion: rel({
          id: 9,
          termino: p.termino.toLowerCase(),
          ficha: p.ficha,
          tipo: p.tipo,
          certeza: p.certeza,
          estado: sola ? 'confirmada' : 'propuesta',
          aplicadaSola: sola,
        }),
        recalculados: sola ? 2 : 0,
      };
    },
    loteDeFichas: async (l) => {
      llamadas.push(['lote', l]);
      return { lote: 'L1', creadas: [], editadas: [], sinCambios: [], recalculados: 1 };
    },
    quitarFicha: async (id, motivo) => {
      llamadas.push(['quitar', id, motivo]);
      return { borrada: id, recalculados: 2 };
    },
    cambios: async (origen, limite) => {
      llamadas.push(['cambios', origen, limite]);
      const c = {
        accion: 'editar' as const,
        origen: 'ia' as const,
        ficha: 'Angular',
        motivo: 'Lo pidió',
        lote: 'L1',
        campos: ['dominio'],
        antes: null,
        despues: null,
        revertidoEn: null,
      };
      return [
        { ...c, id: 2, creadoEn: '2026-12-04T10:00:00Z' },
        { ...c, id: 1, creadoEn: '2026-10-01T10:00:00Z' },
      ];
    },
    revertir: async (p) => {
      llamadas.push(['revertir', p]);
      return { revertidos: [1], conflictos: [], recalculados: 1 };
    },
    ...sobre,
  };
  return { s, propuestas, llamadas, desde: () => desde };
}

describe('CasosDeStack (F5)', () => {
  it('ver_mi_stack junta fichas, sin nivel, propuestas, lo aplicado solo y el rojo sin relación', async () => {
    const f = servicio();
    const v = await new CasosDeStack({ stack: f.s, reloj }).verMiStack();
    expect(v.fichas.map((x) => x.nombre)).toEqual(['Claude Code', 'Angular']);
    expect(v.fichas[1]).toMatchObject({ descripcion: 'SPA', deducida: true });
    expect(v.sinNivel).toEqual(['Angular']);
    // El dominio es informativo (FS-D24): se lee tal cual y se listan las fichas sin él.
    expect(v.fichas.map((x) => x.dominio)).toEqual(['avanzado', null]);
    expect(v.sinDominio).toEqual(['Angular']);
    // Los cambios de la IA de los últimos 30 días; el más viejo no.
    expect(v.cambiosRecientes).toEqual({
      total: 1,
      items: [expect.objectContaining({ id: 2, ficha: 'Angular', campos: ['dominio'], lote: 'L1' })],
    });
    expect(v.propuestasPorRevisar).toEqual({
      total: 1,
      items: [expect.objectContaining({ id: 5, avisos: 4 })],
    });
    // Solo lo que sigue aplicado; lo revertido no.
    expect(v.aplicadasSolas.map((r) => r.id)).toEqual([6]);
    expect(f.desde()?.toISOString()).toBe('2026-11-05T12:00:00.000Z');
    // Con propuesta pendiente o descartado no es candidato.
    expect(v.terminosEnRojo).toEqual({ total: 3, sinRelacion: [{ termino: 'React', avisos: 5 }] });
  });

  it('propone con el nombre canónico de la ficha y dice si quedó por revisar o se aplicó sola', async () => {
    const f = servicio();
    const c = new CasosDeStack({ stack: f.s, reloj });
    const a = await c.proponerRelacion({
      termino: ' Coding agéntico ',
      ficha: 'claude code',
      tipo: 'mismo',
      certeza: 0.8,
      motivo: ' Es el agente ',
    });
    expect(a.resultado).toBe('propuesta');
    expect(f.propuestas[0]).toEqual({
      termino: 'Coding agéntico',
      ficha: 'Claude Code',
      tipo: 'mismo',
      certeza: 0.8,
      motivo: 'Es el agente',
    });
    const b = await c.proponerRelacion({
      termino: 'AI coding tools',
      ficha: 'Claude Code',
      tipo: 'mismo',
      certeza: 0.95,
    });
    expect(b).toMatchObject({
      resultado: 'aplicada_sola',
      recalculados: 2,
      relacion: { estado: 'confirmada' },
    });
  });

  it('no inventa fichas ni pisa lo decidido', async () => {
    const f = servicio({
      proponer: async () => ({ relacion: rel({ estado: 'descartada' }), recalculados: 0, yaDecidida: true }),
    });
    const c = new CasosDeStack({ stack: f.s, reloj });
    await expect(
      c.proponerRelacion({ termino: 'React', ficha: 'React', tipo: 'mismo', certeza: 1 }),
    ).rejects.toMatchObject({
      codigo: 'NO_ENCONTRADO',
      campo: 'ficha',
      message: expect.stringContaining('Claude Code, Angular'),
    });
    expect(
      (await c.proponerRelacion({ termino: 'x', ficha: 'Angular', tipo: 'cubre', certeza: 0.5 })).resultado,
    ).toBe('ya_decidida');
  });

  it('valida término, tipo, certeza y motivo antes de llamar al servicio', async () => {
    const f = servicio();
    const c = new CasosDeStack({ stack: f.s, reloj });
    const base = { termino: 'x', ficha: 'Angular', tipo: 'mismo' as const, certeza: 0.5 };
    for (const [malo, campo] of [
      [{ termino: '  ' }, 'termino'],
      [{ tipo: 'igual' }, 'tipo'],
      [{ certeza: 1.5 }, 'certeza'],
      [{ certeza: Number.NaN }, 'certeza'],
      [{ motivo: 'x'.repeat(301) }, 'motivo'],
    ] as const)
      await expect(
        c.proponerRelacion({ ...base, ...(malo as object) } as PropuestaDeRelacion),
      ).rejects.toMatchObject({ codigo: 'VALIDACION', campo });
    expect(f.propuestas).toHaveLength(0);
  });
});

describe('CasosDeStack: Mi stack editable (F8, FS-D25)', () => {
  it('crear y editar van en lote con origen ia y el motivo limpio', async () => {
    const f = servicio();
    const c = new CasosDeStack({ stack: f.s, reloj });
    await c.crearFichas([{ nombre: 'Go', anos: 1 }], ' Me lo pidió ');
    await c.editarFichas([{ ficha: 'Angular', dominio: 'intermedio' }], 'Carga de dominios');
    expect(f.llamadas).toEqual([
      ['lote', { crear: [{ nombre: 'Go', anos: 1 }], editar: [], motivo: 'Me lo pidió' }],
      [
        'lote',
        { crear: [], editar: [{ ficha: 'Angular', dominio: 'intermedio' }], motivo: 'Carga de dominios' },
      ],
    ]);
  });

  it('sin motivo, vacío o de más no llama al servicio', async () => {
    const f = servicio();
    const c = new CasosDeStack({ stack: f.s, reloj });
    await expect(c.crearFichas([{ nombre: 'Go', anos: 1 }], '  ')).rejects.toMatchObject({
      codigo: 'VALIDACION',
      campo: 'motivo',
    });
    await expect(c.editarFichas([], 'x')).rejects.toMatchObject({ campo: 'ediciones' });
    const muchas = Array.from({ length: 101 }, (_, i) => ({ nombre: `F${i}`, anos: 1 }));
    await expect(c.crearFichas(muchas, 'x')).rejects.toMatchObject({ campo: 'fichas' });
    await expect(c.quitarFicha('Angular', undefined)).rejects.toMatchObject({ campo: 'motivo' });
    await expect(c.revertirCambios({})).rejects.toMatchObject({ campo: 'ids' });
    await expect(c.revertirCambios({ ids: [1], lote: 'L' })).rejects.toMatchObject({ campo: 'ids' });
    expect(f.llamadas).toEqual([]);
  });

  it('quitar busca la ficha por nombre y, si no está, lista las fichas', async () => {
    const f = servicio();
    const c = new CasosDeStack({ stack: f.s, reloj });
    expect(await c.quitarFicha('angular', 'Duplicada')).toEqual({ quitada: 'Angular', recalculados: 2 });
    expect(f.llamadas).toEqual([['quitar', 2, 'Duplicada']]);
    await expect(c.quitarFicha('Rust', 'x')).rejects.toMatchObject({
      codigo: 'NO_ENCONTRADO',
      message: expect.stringContaining('Claude Code, Angular'),
    });
  });

  it('una edición de una ficha que no existe devuelve la lista para corregir el nombre', async () => {
    const f = servicio({
      loteDeFichas: async () => {
        throw new NoEstaEnTuStack('No hay una ficha llamada Rust', 'ficha');
      },
    });
    const c = new CasosDeStack({ stack: f.s, reloj });
    await expect(c.editarFichas([{ ficha: 'Rust', nivel: 'curso' }], 'x')).rejects.toMatchObject({
      codigo: 'NO_ENCONTRADO',
      message: expect.stringContaining('Fichas: Claude Code, Angular'),
    });
  });

  it('ver cambios: por defecto los de la IA; revertir por ids o por lote', async () => {
    const f = servicio();
    const c = new CasosDeStack({ stack: f.s, reloj });
    f.llamadas.length = 0;
    await c.verCambios(false);
    await c.verCambios(true);
    await c.revertirCambios({ ids: [3, 4] });
    await c.revertirCambios({ lote: ' L1 ' });
    expect(f.llamadas).toEqual([
      ['cambios', 'ia', 30],
      ['cambios', undefined, 30],
      ['revertir', { ids: [3, 4] }],
      ['revertir', { lote: 'L1' }],
    ]);
  });
});
