import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { Ia, type MiStack, type RelacionStack } from '../../nucleo/api/ia.service';
import { ErrorDeApi } from '../../nucleo/errores/error-de-api';
import { MiStackStore } from './mi-stack.store';

const STACK: MiStack = {
  anosTotales: 3,
  fichas: [
    {
      id: 1,
      nombre: 'NestJS',
      anos: 2,
      tipo: 'herramienta',
      nivel: 'produccion',
      dominio: 'avanzado',
      proyectos: ['Ficticia'],
      descripcion: '',
      deducida: false,
    },
    {
      id: 2,
      nombre: 'Angular',
      anos: 1,
      tipo: 'herramienta',
      nivel: null,
      dominio: null,
      proyectos: [],
      descripcion: '',
      deducida: false,
    },
  ],
  proyectos: ['Ficticia'],
  niveles: ['produccion', 'personal', 'curso'],
  dominios: ['basico', 'intermedio', 'avanzado'],
  pesos: { nivel: { produccion: 1 }, parecido: 0.5 },
  certezaParaAplicarSola: 0.9,
};

const rel = (id: number, extra: Partial<RelacionStack> = {}): RelacionStack => ({
  id,
  termino: 'nest',
  ficha: 'NestJS',
  tipo: 'mismo',
  certeza: 0.7,
  origen: 'ia',
  estado: 'propuesta',
  aplicadaSola: false,
  ...extra,
});

describe('MiStackStore', () => {
  let ia: Record<string, ReturnType<typeof vi.fn>>;
  let store: MiStackStore;

  beforeEach(() => {
    ia = {
      miStack: vi.fn(() => of(STACK)),
      relaciones: vi.fn((estado: string) =>
        of({
          items:
            estado === 'propuesta'
              ? [rel(1, { impacto: 4 })]
              : [
                  rel(2, { estado: 'confirmada', origen: 'regla' }),
                  rel(3, { estado: 'confirmada' }),
                ],
        }),
      ),
      aplicadasSolas: vi.fn(() =>
        of({
          items: [
            rel(4, { estado: 'confirmada', aplicadaSola: true }),
            rel(5, { estado: 'descartada' }),
          ],
        }),
      ),
      terminosEnRojo: vi.fn(() =>
        of({
          items: [
            {
              termino: 'react',
              texto: 'React',
              avisosEnRojo: 9,
              propuestaPendiente: false,
              descartada: false,
              revisadoPorIa: true,
            },
          ],
          total: 1,
        }),
      ),
      cambiosDeFichas: vi.fn(() =>
        of({
          items: [
            {
              id: 9,
              accion: 'editar',
              origen: 'ia',
              ficha: 'NestJS',
              fichaId: 1,
              motivo: 'Lo pidió la persona',
              lote: 'L1',
              campos: ['dominio'],
              antes: { dominio: null },
              despues: { dominio: 'avanzado' },
              creadoEn: new Date().toISOString(),
              revertidoEn: null,
            },
            {
              id: 2,
              accion: 'crear',
              origen: 'ia',
              ficha: 'Vieja',
              fichaId: 7,
              motivo: 'x',
              lote: null,
              campos: [],
              antes: null,
              despues: {},
              creadoEn: '2020-01-01T00:00:00Z',
              revertidoEn: null,
            },
          ],
        }),
      ),
      revertirCambios: vi.fn(() =>
        of({
          revertidos: [9],
          conflictos: [{ id: 8, ficha: 'Angular', mensaje: 'cambió' }],
          recalculados: 2,
        }),
      ),
      crearRelacion: vi.fn(() => of({ relacion: rel(6), recalculados: 7 })),
      decidirRelaciones: vi.fn(() => of({ items: [], noEncontradas: 0, recalculados: 3 })),
      clasificarTerminos: vi.fn((estimar: boolean) =>
        of({
          estimado: estimar,
          terminos: 12,
          estimadoUsd: 0.01,
          llamadas: 1,
          propuestas: 0,
          aplicadasSolas: [],
          costoUsd: 0,
          error: null,
        }),
      ),
    };
    TestBed.configureTestingModule({ providers: [{ provide: Ia, useValue: ia }] });
    store = TestBed.inject(MiStackStore);
  });

  it('carga fichas, propuestas y lo aplicado solo, sin las reglas de Brecha ni lo ya revertido', async () => {
    await store.cargar();
    expect(store.nombresDeFichas()).toEqual(['Angular', 'NestJS']);
    expect(store.propuestas().map((r) => r.id)).toEqual([1]);
    expect(store.confirmadas().map((r) => r.id)).toEqual([3]);
    expect(store.aplicadasSolas().map((r) => r.id)).toEqual([4]);
    expect(store.terminos()[0]?.texto).toBe('React');
    expect(ia['aplicadasSolas']).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d\d-\d\dT/));
    // Los cambios que hizo una IA por MCP, para revisarlos y revertirlos (FS-D25).
    expect(ia['cambiosDeFichas']).toHaveBeenCalledWith('ia');
    expect(store.cambiosIa().map((c) => c.id)).toEqual([9]);
  });

  it('revertir devuelve lo revertido y los conflictos, y recarga', async () => {
    const r = await store.revertirCambios({ lote: 'L1' });
    expect(r.ok && r.valor.revertidos).toEqual([9]);
    expect(r.ok && r.valor.conflictos[0]?.ficha).toBe('Angular');
    expect(ia['revertirCambios']).toHaveBeenCalledWith({ lote: 'L1' });
    expect(ia['miStack']).toHaveBeenCalled();
  });

  it('lo que relaciona la persona va confirmado y devuelve los recalculados', async () => {
    const r = await store.relacionar({ termino: 'Nest.js', ficha: 'NestJS', tipo: 'mismo' });
    expect(r).toEqual({ ok: true, valor: 7 });
    expect(ia['crearRelacion']).toHaveBeenCalledWith({
      termino: 'Nest.js',
      ficha: 'NestJS',
      tipo: 'mismo',
      origen: 'persona',
    });
    expect(ia['miStack']).toHaveBeenCalled();
  });

  it('estimar no gasta: pide solo el estimado', async () => {
    const r = await store.estimar();
    expect(r.ok && r.valor.terminos).toBe(12);
    expect(ia['clasificarTerminos']).toHaveBeenCalledWith(true);
  });

  it('un error vuelve tipado y no rompe', async () => {
    ia['decidirRelaciones']!.mockReturnValue(
      throwError(() => new ErrorDeApi('IA_NO_DISPONIBLE', 'no', 503)),
    );
    const r = await store.decidir([1], 'confirmar');
    expect(r.ok).toBe(false);
  });

  it('el detalle del aviso carga solo las fichas, una vez', async () => {
    await store.cargarFichas();
    await store.cargarFichas();
    expect(ia['miStack']).toHaveBeenCalledTimes(1);
    expect(ia['relaciones']).not.toHaveBeenCalled();
  });
});
