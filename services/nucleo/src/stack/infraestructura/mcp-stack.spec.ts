import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appDePrueba, type AppDePrueba } from '../../compartido/infraestructura/app-de-pruebas.prueba';

// El servicio con IA simulado: verifica el token de servicio del núcleo y aplica la misma regla que
// services/ia (solo un «mismo» con certeza ≥ 0,9 se aplica solo; no pisa lo decidido).
const relaciones: {
  id: number;
  termino: string;
  ficha: string;
  tipo: string;
  certeza: number;
  origen: string;
  estado: string;
  aplicadaSola: boolean;
}[] = [
  {
    id: 1,
    termino: 'react',
    ficha: 'Angular',
    tipo: 'parecido',
    certeza: 0.6,
    origen: 'ia',
    estado: 'descartada',
    aplicadaSola: false,
  },
];
let ia: Server;
let t: AppDePrueba;
let url: URL;
let tokenVisto: string | undefined;
const escrito: { metodo: string; ruta: string; cuerpo: unknown }[] = [];
const NOMBRES = ['Claude Code', 'Angular'];

beforeAll(async () => {
  ia = createServer((req, res) => {
    let cuerpo = '';
    req.on('data', (c) => (cuerpo += c));
    req.on('end', () => {
      tokenVisto = req.headers.authorization;
      const r = (status: number, json: unknown) =>
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json));
      if (req.headers.authorization !== `Bearer ${t.token('servicio')}`)
        return r(401, { codigo: 'NO_AUTENTICADO', mensaje: 'Token inválido' });
      const ruta = new URL(req.url!, 'http://x');
      if (ruta.pathname === '/api/ia/stack')
        return r(200, {
          anosTotales: 3,
          certezaParaAplicarSola: 0.9,
          fichas: [
            {
              id: 1,
              nombre: 'Claude Code',
              anos: 1,
              tipo: 'herramienta',
              nivel: 'personal',
              dominio: 'intermedio',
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
              proyectos: [],
              descripcion: '',
              deducida: false,
            },
          ],
        });
      if (ruta.pathname === '/api/ia/stack/relaciones' && req.method === 'GET')
        return r(200, {
          items: relaciones
            .filter((x) => x.estado === ruta.searchParams.get('estado'))
            .map((x) => ({ ...x, impacto: 2 })),
        });
      if (ruta.pathname === '/api/ia/stack/aplicadas-solas')
        return r(200, { items: relaciones.filter((x) => x.aplicadaSola) });
      if (ruta.pathname === '/api/ia/stack/terminos')
        return r(200, {
          total: 1,
          items: [
            {
              termino: 'react',
              texto: 'React',
              avisosEnRojo: 5,
              propuestaPendiente: false,
              descartada: true,
              revisadoPorIa: true,
            },
          ],
        });
      if (ruta.pathname === '/api/ia/stack/relaciones' && req.method === 'POST') {
        const b = JSON.parse(cuerpo);
        const termino = String(b.termino).toLowerCase();
        const previa = relaciones.find((x) => x.termino === termino && x.ficha === b.ficha);
        if (previa && previa.estado !== 'propuesta')
          return r(201, { relacion: previa, recalculados: 0, yaDecidida: true });
        const sola = b.tipo === 'mismo' && b.certeza >= 0.9;
        const nueva = {
          id: relaciones.length + 1,
          termino,
          ficha: b.ficha,
          tipo: b.tipo,
          certeza: b.certeza,
          origen: b.origen,
          estado: sola ? 'confirmada' : 'propuesta',
          aplicadaSola: sola,
        };
        relaciones.push(nueva);
        return r(201, { relacion: nueva, recalculados: sola ? 3 : 0 });
      }
      // Mi stack editable (F8): lo que llega se anota para revisar origen, motivo y forma.
      if (ruta.pathname === '/api/ia/stack/fichas/lote') {
        const b = JSON.parse(cuerpo);
        escrito.push({ metodo: 'POST', ruta: ruta.pathname, cuerpo: b });
        const existe = (n: string) => NOMBRES.some((x) => x.toLowerCase() === n.toLowerCase());
        const falta = b.editar.find((x: { ficha: string }) => !existe(x.ficha));
        if (falta)
          return r(404, {
            codigo: 'NO_ENCONTRADO',
            mensaje: `No hay una ficha llamada ${falta.ficha}`,
            campo: 'ficha',
          });
        const repetida = b.crear.find((x: { nombre: string }) => existe(x.nombre));
        if (repetida)
          return r(409, { codigo: 'FICHA_REPETIDA', mensaje: `Ya hay una ficha llamada ${repetida.nombre}` });
        return r(200, {
          lote: 'lote-1',
          creadas: b.crear.map((x: object, i: number) => ({ id: 10 + i, ...x })),
          editadas: [],
          sinCambios: [],
          recalculados: 2,
        });
      }
      if (ruta.pathname === '/api/ia/stack/fichas/2' && req.method === 'DELETE') {
        escrito.push({ metodo: 'DELETE', ruta: `${ruta.pathname}${ruta.search}`, cuerpo: null });
        return r(200, { borrada: 2, recalculados: 1 });
      }
      if (ruta.pathname === '/api/ia/stack/cambios')
        return r(200, {
          items: [
            {
              id: 7,
              accion: 'editar',
              origen: ruta.searchParams.get('origen') ?? 'persona',
              ficha: 'Angular',
              motivo: 'Carga de dominios',
              lote: 'lote-1',
              campos: ['dominio'],
              antes: { dominio: null },
              despues: { dominio: 'intermedio' },
              creadoEn: '2026-12-05T12:00:00Z',
              revertidoEn: null,
            },
          ],
        });
      if (ruta.pathname === '/api/ia/stack/cambios/revertir') {
        escrito.push({ metodo: 'POST', ruta: ruta.pathname, cuerpo: JSON.parse(cuerpo) });
        return r(200, {
          revertidos: [7],
          conflictos: [{ id: 6, ficha: 'Angular', mensaje: 'La ficha cambió después' }],
          recalculados: 1,
        });
      }
      return r(404, { codigo: 'NO_ENCONTRADO', mensaje: ruta.pathname });
    });
  });
  await new Promise<void>((r) => ia.listen(0, '127.0.0.1', r));
  t = await appDePrueba({ iaUrl: `http://127.0.0.1:${(ia.address() as AddressInfo).port}` });
  await t.app.listen(0, '127.0.0.1');
  url = new URL(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/mcp`);
});
afterAll(async () => {
  await t.app.close();
  await new Promise<void>((r) => ia.close(() => r()));
});

async function cliente() {
  const c = new Client({ name: 'prueba', version: '1.0.0' });
  await c.connect(
    new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { Authorization: `Bearer ${t.token('mcp')}` } },
    }),
  );
  return c;
}
type Texto = { content: { text: string }[]; isError?: boolean };
const texto = (r: unknown) => (r as Texto).content[0]!.text;
const json = (r: unknown) => JSON.parse(texto(r).slice(texto(r).indexOf('{')));

describe('Mi stack por MCP (ficha-skills F5)', () => {
  it('las instrucciones del servidor explican el protocolo y el límite de experiencia', async () => {
    const c = await cliente();
    expect(c.getInstructions()).toContain('Nunca inventes experiencia');
    await c.close();
  });

  it('ver_mi_stack lee del servicio con IA con el token de servicio del núcleo', async () => {
    const c = await cliente();
    const v = json(await c.callTool({ name: 'ver_mi_stack', arguments: {} }));
    expect(tokenVisto).toBe(`Bearer ${t.token('servicio')}`);
    expect(v.sinNivel).toEqual(['Angular']);
    expect(v.fichas[0]).toMatchObject({ nombre: 'Claude Code', dominio: 'intermedio' });
    expect(v.sinDominio).toEqual(['Angular']);
    expect(v.terminosEnRojo).toEqual({ total: 1, sinRelacion: [] });
    await c.close();
  });

  it('proponer_relacion: queda propuesta, un mismo seguro se aplica solo y lo descartado no se pisa', async () => {
    const c = await cliente();
    const a = await c.callTool({
      name: 'proponer_relacion',
      arguments: {
        termino: 'Coding agéntico',
        ficha: 'claude code',
        tipo: 'mismo',
        certeza: 0.8,
        motivo: 'Usa agentes de código',
      },
    });
    expect(texto(a)).toContain('Quedó por revisar');
    expect(json(a).relacion).toMatchObject({ ficha: 'Claude Code', origen: 'ia', estado: 'propuesta' });

    const b = await c.callTool({
      name: 'proponer_relacion',
      arguments: { termino: 'AI coding tools', ficha: 'Claude Code', tipo: 'mismo', certeza: 0.95 },
    });
    expect(json(b)).toMatchObject({ resultado: 'aplicada_sola', recalculados: 3 });

    const d = await c.callTool({
      name: 'proponer_relacion',
      arguments: { termino: 'React', ficha: 'Angular', tipo: 'parecido', certeza: 0.7 },
    });
    expect(json(d).resultado).toBe('ya_decidida');

    const e = (await c.callTool({
      name: 'proponer_relacion',
      arguments: { termino: 'React', ficha: 'React', tipo: 'mismo', certeza: 1 },
    })) as Texto;
    expect(e.isError).toBe(true);
    expect(JSON.parse(e.content[0]!.text)).toMatchObject({ codigo: 'NO_ENCONTRADO', campo: 'ficha' });
    expect(relaciones.filter((x) => x.ficha === 'React')).toHaveLength(0);
    await c.close();
  });
});

describe('Mi stack editable por MCP (ficha-skills F8, FS-D25)', () => {
  it('las instrucciones piden el sí de la persona antes de escribir', async () => {
    const c = await cliente();
    expect(c.getInstructions()).toContain('solo con lo que la persona te pidió o aprobó');
    await c.close();
  });

  it('crear_fichas y editar_fichas mandan un lote con origen ia y el motivo', async () => {
    const c = await cliente();
    const a = await c.callTool({
      name: 'crear_fichas',
      arguments: { fichas: [{ nombre: 'Go', anos: 0.5, dominio: 'basico' }], motivo: 'Juan lo pidió' },
    });
    expect(texto(a)).toContain('Fichas creadas: 1');
    const e = await c.callTool({
      name: 'editar_fichas',
      arguments: {
        ediciones: [
          { ficha: 'angular', dominio: 'intermedio' },
          { ficha: 'Claude Code', nivel: null },
        ],
        motivo: 'Carga de dominios',
      },
    });
    expect(e.isError).toBeFalsy();
    expect(escrito.slice(-2)).toEqual([
      {
        metodo: 'POST',
        ruta: '/api/ia/stack/fichas/lote',
        cuerpo: {
          crear: [{ nombre: 'Go', anos: 0.5, dominio: 'basico' }],
          editar: [],
          motivo: 'Juan lo pidió',
          origen: 'ia',
        },
      },
      {
        metodo: 'POST',
        ruta: '/api/ia/stack/fichas/lote',
        cuerpo: {
          crear: [],
          editar: [
            { ficha: 'angular', dominio: 'intermedio' },
            { ficha: 'Claude Code', nivel: null },
          ],
          motivo: 'Carga de dominios',
          origen: 'ia',
        },
      },
    ]);
    await c.close();
  });

  it('una ficha repetida llega como YA_EXISTE y una que no existe trae la lista de fichas', async () => {
    const c = await cliente();
    const a = (await c.callTool({
      name: 'crear_fichas',
      arguments: { fichas: [{ nombre: 'angular', anos: 1 }], motivo: 'x' },
    })) as Texto;
    expect(a.isError).toBe(true);
    expect(JSON.parse(a.content[0]!.text).codigo).toBe('YA_EXISTE');
    const b = (await c.callTool({
      name: 'editar_fichas',
      arguments: { ediciones: [{ ficha: 'Rust', nivel: 'curso' }], motivo: 'x' },
    })) as Texto;
    expect(JSON.parse(b.content[0]!.text)).toMatchObject({
      codigo: 'NO_ENCONTRADO',
      mensaje: expect.stringContaining('Fichas: Claude Code, Angular'),
    });
    // Sin motivo no pasa ni del esquema.
    const m = (await c.callTool({
      name: 'editar_fichas',
      arguments: { ediciones: [{ ficha: 'Angular', nivel: 'curso' }] },
    })) as Texto;
    expect(m.isError).toBe(true);
    await c.close();
  });

  it('quitar_ficha borra por id con origen ia y motivo; ver y revertir cambios', async () => {
    const c = await cliente();
    const q = await c.callTool({
      name: 'quitar_ficha',
      arguments: { ficha: 'angular', motivo: 'Duplicada' },
    });
    expect(texto(q)).toContain('Se quitó Angular');
    expect(escrito.at(-1)).toEqual({
      metodo: 'DELETE',
      ruta: '/api/ia/stack/fichas/2?origen=ia&motivo=Duplicada',
      cuerpo: null,
    });
    const v = json(await c.callTool({ name: 'ver_cambios_de_stack', arguments: {} }));
    expect(v.items[0]).toMatchObject({ origen: 'ia', ficha: 'Angular', campos: ['dominio'] });
    const r = await c.callTool({ name: 'revertir_cambios_de_stack', arguments: { lote: 'lote-1' } });
    expect(texto(r)).toContain('Revertidos: 1; 1 en conflicto');
    expect(escrito.at(-1)).toMatchObject({ cuerpo: { lote: 'lote-1' } });
    await c.close();
  });
});

describe('sin servicio con IA', () => {
  it('ver_mi_stack responde IA_NO_DISPONIBLE como error de herramienta', async () => {
    const sin = await appDePrueba();
    await sin.app.listen(0, '127.0.0.1');
    const u = new URL(`http://127.0.0.1:${(sin.app.getHttpServer().address() as AddressInfo).port}/mcp`);
    const c = new Client({ name: 'prueba', version: '1.0.0' });
    await c.connect(
      new StreamableHTTPClientTransport(u, {
        requestInit: { headers: { Authorization: `Bearer ${sin.token('mcp')}` } },
      }),
    );
    const r = (await c.callTool({ name: 'ver_mi_stack', arguments: {} })) as Texto;
    expect(r.isError).toBe(true);
    expect(JSON.parse(r.content[0]!.text).codigo).toBe('IA_NO_DISPONIBLE');
    await c.close();
    await sin.app.close();
  });
});
