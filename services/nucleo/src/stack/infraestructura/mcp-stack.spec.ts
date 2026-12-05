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
