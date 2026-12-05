import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';

// Mi stack y el detalle del aviso (docs/diseno/ficha-skills.md, F4). El servicio con IA no corre en el e2e:
// aquí se simula en memoria con las formas de `services/ia/src/ia/entradas/api.py`.

interface Relacion {
  id: number;
  termino: string;
  ficha: string;
  tipo: string;
  certeza: number;
  origen: string;
  estado: string;
  aplicadaSola: boolean;
}

function simular() {
  const fichas = [
    {
      id: 1,
      nombre: 'NestJS',
      anos: 2,
      tipo: 'herramienta',
      nivel: 'produccion',
      dominio: 'avanzado',
      proyectos: ['Ficticia SA'],
      descripcion: '',
      deducida: false,
    },
    {
      id: 2,
      nombre: 'Angular',
      anos: 1,
      tipo: 'herramienta',
      nivel: null,
      dominio: null as string | null,
      proyectos: ['Ficticia SA'],
      descripcion: '',
      deducida: false,
    },
    {
      id: 3,
      nombre: 'Claude Code',
      anos: 1,
      tipo: 'herramienta',
      nivel: 'personal',
      dominio: null,
      proyectos: ['Proyecto propio'],
      descripcion: 'Uso diario',
      deducida: false,
    },
  ];
  const relaciones: Relacion[] = [
    {
      id: 10,
      termino: 'coding agentico',
      ficha: 'Claude Code',
      tipo: 'mismo',
      certeza: 0.8,
      origen: 'ia',
      estado: 'propuesta',
      aplicadaSola: false,
    },
    {
      id: 11,
      termino: 'nestjs',
      ficha: 'NestJS',
      tipo: 'mismo',
      certeza: 0.97,
      origen: 'ia',
      estado: 'confirmada',
      aplicadaSola: true,
    },
  ];
  const calza = (termino: string) =>
    relaciones.find((r) => r.termino === termino && r.estado === 'confirmada');
  const detalle = () => [
    {
      requisito: 'NestJS',
      obligatorio: true,
      estado: 'cumple',
      ficha: 'NestJS',
      tipo: 'propia',
      por: 'nestjs',
      nivel: 'produccion',
      dominio: 'avanzado',
      origen: 'persona',
      anosTiene: 2,
      anosPide: 2,
      proyectos: ['Ficticia SA'],
      deducida: false,
      cita: 'al menos 2 años con NestJS',
    },
    calza('function calling')
      ? {
          requisito: 'Function calling',
          obligatorio: false,
          estado: 'cumple',
          ficha: 'Claude Code',
          tipo: 'mismo',
          por: 'function calling',
          nivel: 'personal',
          origen: 'persona',
          anosTiene: 1,
          anosPide: null,
          proyectos: ['Proyecto propio'],
          deducida: false,
          cita: null,
        }
      : {
          requisito: 'Function calling',
          obligatorio: false,
          estado: 'falta',
          ficha: null,
          tipo: null,
          por: null,
          nivel: null,
          origen: null,
          anosTiene: null,
          anosPide: null,
          proyectos: [],
          deducida: false,
          cita: null,
        },
  ];
  const aviso = () => ({
    id: 'a1',
    url: 'https://ejemplo.test/a1',
    titulo: 'Backend NestJS e IA',
    empresa: 'Ficticia Uno',
    plataforma: 'otra',
    modalidad: 'remoto',
    ubicacion: null,
    origen: 'manual',
    cita: null,
    stack: ['NestJS', 'Function calling'],
    sueldo: null,
    publicadoEn: null,
    analizado: true,
    calce: calza('function calling') ? 100 : 67,
    brechas: calza('function calling') ? [] : ['Function calling'],
    postulacionId: null,
    texto: 'Aviso ficticio de prueba.',
    cumple: [],
    requisitos: [],
    detalle: detalle(),
  });
  // Lo que una IA cambió por MCP (FS-D25): un lote de dos fichas.
  const cambios = [
    {
      id: 31,
      accion: 'editar',
      origen: 'ia',
      ficha: 'Claude Code',
      fichaId: 3,
      motivo: 'Juan dio sus dominios',
      lote: 'L1',
      campos: ['dominio'],
      antes: { dominio: null },
      despues: { dominio: 'avanzado' },
      creadoEn: new Date().toISOString(),
      revertidoEn: null as string | null,
    },
    {
      id: 30,
      accion: 'crear',
      origen: 'ia',
      ficha: 'Go',
      fichaId: 9,
      motivo: 'Juan dio sus dominios',
      lote: 'L1',
      campos: [],
      antes: null,
      despues: { nombre: 'Go' },
      creadoEn: new Date().toISOString(),
      revertidoEn: null as string | null,
    },
  ];
  const revertirPedidos: unknown[] = [];
  let siguiente = 20;
  return {
    fichas,
    relaciones,
    revertirPedidos,
    async rutas(page: Page) {
      await page.route('**/api/ia/stack**', async (r: Route) => {
        const url = new URL(r.request().url());
        const metodo = r.request().method();
        const ruta = url.pathname;
        if (ruta.endsWith('/api/ia/stack') && metodo === 'GET')
          return r.fulfill({
            json: {
              anosTotales: 3,
              fichas,
              proyectos: ['Ficticia SA', 'Proyecto propio'],
              niveles: ['produccion', 'personal', 'curso'],
              dominios: ['basico', 'intermedio', 'avanzado'],
              pesos: { nivel: { produccion: 1, personal: 0.8, curso: 0.5 }, parecido: 0.5 },
              certezaParaAplicarSola: 0.9,
            },
          });
        const editar = ruta.match(/\/fichas\/(\d+)$/);
        if (editar && metodo === 'PUT') {
          const b = r.request().postDataJSON();
          const f = fichas.find((x) => x.id === Number(editar[1]))!;
          Object.assign(f, b);
          return r.fulfill({ json: { ficha: f, recalculados: 4 } });
        }
        if (ruta.endsWith('/cambios') && metodo === 'GET')
          return r.fulfill({ json: { items: cambios.filter((c) => !c.revertidoEn) } });
        if (ruta.endsWith('/cambios/revertir')) {
          const b = r.request().postDataJSON();
          revertirPedidos.push(b);
          const hechos = cambios.filter((c) => (b.ids ? b.ids.includes(c.id) : c.lote === b.lote));
          for (const c of hechos) c.revertidoEn = '2026-12-05T16:00:00Z';
          return r.fulfill({
            json: { revertidos: hechos.map((c) => c.id), conflictos: [], recalculados: 2 },
          });
        }
        if (ruta.endsWith('/relaciones') && metodo === 'GET') {
          const estado = url.searchParams.get('estado');
          return r.fulfill({
            json: {
              items: relaciones
                .filter((x) => !estado || x.estado === estado)
                .map((x) => ({ ...x, impacto: 3 })),
            },
          });
        }
        if (ruta.endsWith('/relaciones') && metodo === 'POST') {
          const b = r.request().postDataJSON();
          const nueva = {
            id: siguiente++,
            termino: String(b.termino).toLowerCase(),
            ficha: b.ficha,
            tipo: b.tipo,
            certeza: 1,
            origen: 'persona',
            estado: 'confirmada',
            aplicadaSola: false,
          };
          relaciones.push(nueva);
          return r.fulfill({ status: 201, json: { relacion: nueva, recalculados: 1 } });
        }
        if (ruta.endsWith('/relaciones/decidir')) {
          const b = r.request().postDataJSON();
          for (const x of relaciones)
            if (b.ids.includes(x.id))
              x.estado = b.accion === 'confirmar' ? 'confirmada' : 'descartada';
          return r.fulfill({ json: { items: [], noEncontradas: 0, recalculados: 1 } });
        }
        if (ruta.endsWith('/aplicadas-solas'))
          return r.fulfill({ json: { items: relaciones.filter((x) => x.aplicadaSola) } });
        if (ruta.endsWith('/terminos'))
          return r.fulfill({
            json: {
              items: [
                {
                  termino: 'react',
                  texto: 'React',
                  avisosEnRojo: 5,
                  propuestaPendiente: false,
                  descartada: false,
                  revisadoPorIa: true,
                },
              ],
              total: 1,
            },
          });
        if (ruta.endsWith('/clasificar'))
          return r.fulfill({
            json: {
              estimado: true,
              terminos: 12,
              estimadoUsd: 0.004,
              llamadas: 1,
              propuestas: 0,
              aplicadasSolas: [],
              costoUsd: 0,
              error: null,
            },
          });
        return r.fulfill({ status: 404, json: { codigo: 'NO_ENCONTRADO', mensaje: ruta } });
      });
      await page.route('**/api/ia/avisos/a1', (r) => r.fulfill({ json: aviso() }));
    },
  };
}

async function sinViolaciones(page: Page): Promise<void> {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .exclude('[data-sonner-toaster]')
    .analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual(
    [],
  );
}

test('Mi stack: sugiere nivel, revisa propuestas, estima sin gastar y revierte lo aplicado solo', async ({
  page,
}) => {
  const sim = simular();
  await sim.rutas(page);
  await page.goto('/mi-stack');

  await expect(page.getByRole('heading', { name: 'Mi stack', level: 1 })).toBeVisible();
  await expect(page.locator('[data-ficha="Angular"]')).toContainText('Sin nivel');
  await expect(
    page.getByRole('button', { name: 'Usar Producción (por Ficticia SA)' }),
  ).toBeVisible();
  await sinViolaciones(page);

  // Dominio (FS-D24): se elige a mano y «Usar sugerido» no lo borra.
  await expect(page.locator('[data-ficha="NestJS"] [data-dominio]')).toHaveText('Avanzado');
  await page
    .locator('[data-ficha="Angular"]')
    .getByRole('button', { name: /Editar/ })
    .click();
  await page.locator('[data-form-ficha] select[name=dominio]').selectOption('intermedio');
  await page.locator('[data-form-ficha]').getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('[data-ficha="Angular"] [data-dominio]')).toHaveText('Intermedio');
  await page.getByRole('button', { name: 'Usar Producción (por Ficticia SA)' }).click();
  await expect(page.locator('[data-ficha="Angular"]')).toContainText('Producción');
  expect(sim.fichas.find((x) => x.nombre === 'Angular')).toMatchObject({
    nivel: 'produccion',
    dominio: 'intermedio',
  });

  // Lo que cambió la IA por MCP: se ve con su motivo y se revierte (FS-D25).
  const cambiosIa = page.locator('[data-cambios-ia]');
  await expect(cambiosIa).toContainText('motivo: Juan dio sus dominios');
  await expect(
    cambiosIa.locator('[data-cambio="Claude Code"] [data-campo="dominio"]'),
  ).toContainText('dominio: — → pasó a Avanzado');
  await expect(cambiosIa.getByRole('button', { name: 'Revertir los 2' })).toBeVisible();
  await sinViolaciones(page);
  await cambiosIa.getByRole('button', { name: 'Revertir: Creó Go' }).click();
  await expect(cambiosIa.locator('[data-cambio="Go"]')).toHaveCount(0);
  await expect(cambiosIa.getByRole('button', { name: 'Revertir los 2' })).toHaveCount(0);
  await cambiosIa.getByRole('button', { name: 'Revertir: Editó Claude Code' }).click();
  await expect(cambiosIa).toHaveCount(0);
  expect(sim.revertirPedidos).toEqual([{ ids: [30] }, { ids: [31] }]);

  // La cola por revisar: confirmar cambia el estado y la saca de la lista.
  const propuesta = page.locator('[data-propuesta="coding agentico"]');
  await expect(propuesta).toContainText('en 3 avisos');
  await propuesta.getByRole('button', { name: 'Confirmar' }).click();
  await expect(propuesta).toHaveCount(0);
  expect(sim.relaciones.find((x) => x.id === 10)?.estado).toBe('confirmada');

  // Estimar no clasifica: muestra el costo y espera el sí.
  await page.getByRole('button', { name: 'Revisar con IA…' }).click();
  await expect(page.getByRole('status').filter({ hasText: '12 términos' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Revisar ahora (US$ < 0,01)' })).toBeVisible();

  // Lo que la IA aplicó sola se puede revertir.
  await page.locator('[data-aplicadas-solas]').getByRole('button', { name: 'Revertir' }).click();
  await expect(page.locator('[data-aplicadas-solas]')).toHaveCount(0);
  expect(sim.relaciones.find((x) => x.id === 11)?.estado).toBe('descartada');
});

test('Aviso: una brecha falsa pasa a «Cumples» con «Lo tengo con otro nombre»', async ({
  page,
}) => {
  const sim = simular();
  await sim.rutas(page);
  await page.goto('/avisos/a1');

  await expect(page.locator('[data-grupo="porCubrir"]')).toContainText('Por cubrir (1)');
  await expect(page.getByText('al menos 2 años con NestJS')).toBeVisible();
  await expect(page.locator('[data-requisito="NestJS"] ~ div [data-dominio]')).toHaveText(
    'dominio Avanzado',
  );
  await expect(
    page.locator('[data-requisito="NestJS"] ~ div [data-nivel="produccion"]'),
  ).toHaveCount(1);
  await sinViolaciones(page);

  await page.getByRole('button', { name: 'Lo tengo con otro nombre: Function calling' }).click();
  await page.locator('[data-relacionar-ficha]').selectOption('Claude Code');
  await page.getByRole('button', { name: 'Guardar' }).click();

  await expect(page.locator('[data-grupo="porCubrir"]')).toHaveCount(0);
  await expect(page.locator('[data-grupo="cumples"]')).toContainText('Cumples (2)');
  expect(sim.relaciones.at(-1)).toMatchObject({
    termino: 'function calling',
    ficha: 'Claude Code',
    tipo: 'mismo',
  });
  await sinViolaciones(page);
});
