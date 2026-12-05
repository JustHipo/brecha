import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { StackPorHttp } from './stack-http';

let servidor: Server | null = null;

async function ia(
  responder: (metodo: string, url: string, cuerpo: string, auth: string | undefined) => [number, unknown],
) {
  servidor = createServer((req, res) => {
    let cuerpo = '';
    req.on('data', (c) => (cuerpo += c));
    req.on('end', () => {
      const [status, json] = responder(req.method!, req.url!, cuerpo, req.headers.authorization);
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json));
    });
  });
  await new Promise<void>((r) => servidor!.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
}

afterEach(() => new Promise<void>((r) => (servidor ? servidor.close(() => r()) : r())));

describe('StackPorHttp', () => {
  it('manda el token de servicio, arma las rutas y propone siempre con origen ia', async () => {
    const vistos: string[] = [];
    const base = await ia((m, url, cuerpo, auth) => {
      vistos.push(`${m} ${url} ${auth} ${cuerpo}`);
      if (url.startsWith('/api/ia/stack/relaciones') && m === 'POST')
        return [201, { relacion: { id: 1, aplicadaSola: false }, recalculados: 0 }];
      if (url.startsWith('/api/ia/stack/terminos')) return [200, { items: [], total: 0 }];
      return [200, { items: [] }];
    });
    const s = new StackPorHttp(base, () => 'tok-servicio');
    await s.relaciones('propuesta');
    await s.aplicadasSolas(new Date('2026-11-05T12:00:00Z'));
    await s.terminosEnRojo(100);
    await s.proponer({ termino: 'X', ficha: 'Y', tipo: 'mismo', certeza: 0.5 });
    expect(vistos).toEqual([
      'GET /api/ia/stack/relaciones?estado=propuesta Bearer tok-servicio ',
      'GET /api/ia/stack/aplicadas-solas?desde=2026-11-05T12%3A00%3A00.000Z Bearer tok-servicio ',
      'GET /api/ia/stack/terminos?limite=100 Bearer tok-servicio ',
      'POST /api/ia/stack/relaciones Bearer tok-servicio {"termino":"X","ficha":"Y","tipo":"mismo","certeza":0.5,"origen":"ia"}',
    ]);
  });

  it('pasa los errores con código del servicio y el resto es IA_NO_DISPONIBLE', async () => {
    let respuesta: [number, unknown] = [404, { codigo: 'NO_ENCONTRADO', mensaje: 'No existe esa ficha' }];
    const base = await ia(() => respuesta);
    const s = new StackPorHttp(base, () => 't');
    await expect(s.stack()).rejects.toMatchObject({
      codigo: 'NO_ENCONTRADO',
      message: 'No existe esa ficha',
    });
    respuesta = [400, { codigo: 'VALIDACION', mensaje: 'mal', campo: 'termino' }];
    await expect(s.stack()).rejects.toMatchObject({ codigo: 'VALIDACION', campo: 'termino' });
    respuesta = [401, { codigo: 'NO_AUTENTICADO', mensaje: 'Token inválido' }];
    await expect(s.stack()).rejects.toMatchObject({
      codigo: 'IA_NO_DISPONIBLE',
      message: expect.stringContaining('401'),
    });
    respuesta = [503, { codigo: 'IA_NO_DISPONIBLE', mensaje: 'Falta la llave' }];
    await expect(s.stack()).rejects.toMatchObject({ codigo: 'IA_NO_DISPONIBLE' });
  });

  it('sin servicio levantado da IA_NO_DISPONIBLE', async () => {
    await expect(
      new StackPorHttp('http://127.0.0.1:9', () => 't', fetch, 2000).stack(),
    ).rejects.toMatchObject({
      codigo: 'IA_NO_DISPONIBLE',
    });
  });
});
