import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { ErrorDeDominio } from '../../compartido/dominio/error-de-dominio';
import type { CasosDeStack } from '../aplicacion/casos-de-stack';

/** Protocolo de «Mi stack» para la IA (docs/diseno/ficha-skills.md, F5 y FS-D7). */
export const INSTRUCCIONES_STACK =
  'Mi stack: las skills de la persona (fichas con años, nivel y proyectos) contra las que Brecha calcula el calce de cada aviso. ' +
  'Cada ficha puede traer además su dominio (básico, intermedio o avanzado): es informativo, no pesa en el calce, y sirve para preparar postulaciones y entrevistas. ' +
  'Léelo con ver_mi_stack. Cuando un aviso pide algo con otro nombre que una ficha (por ejemplo «Coding agéntico» y la ficha Claude Code), ' +
  'propónlo con proponer_relacion: mismo (es lo mismo), cubre (la ficha incluye lo pedido) o parecido (se le parece; vale la mitad). ' +
  'Solo un «mismo» con certeza 0,9 o más se aplica solo, y la persona lo ve y lo puede revertir; lo demás queda por revisar en Mi stack. ' +
  'Nunca inventes experiencia: no propongas relaciones para cubrir lo que la persona no ha usado, y las fichas, niveles, años y proyectos ' +
  'los escribe ella en la consola (tú puedes sugerírselos en la conversación). Si una relación ya fue confirmada o descartada, no insistas.';

function ok(texto: string, d?: unknown): CallToolResult {
  return {
    content: [{ type: 'text', text: d === undefined ? texto : `${texto}\n\n${JSON.stringify(d, null, 2)}` }],
  };
}

async function correr(f: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await f();
  } catch (e) {
    const cuerpo =
      e instanceof ErrorDeDominio
        ? { codigo: e.codigo, mensaje: e.message, ...(e.campo ? { campo: e.campo } : {}) }
        : { codigo: 'ERROR_INTERNO', mensaje: 'Error interno' };
    return { isError: true, content: [{ type: 'text', text: JSON.stringify(cuerpo) }] };
  }
}

const RESULTADO = {
  propuesta: 'Quedó por revisar en Mi stack: la persona la confirma o la descarta.',
  aplicada_sola:
    'Se aplicó sola (mismo con certeza alta): ya cuenta en el calce y la persona la puede revertir.',
  ya_decidida: 'La persona ya había decidido esta relación: no se cambió.',
} as const;

export function registrarHerramientasDeStack(s: McpServer, casos: CasosDeStack): void {
  s.registerTool(
    'ver_mi_stack',
    {
      title: 'Ver mi stack',
      description:
        'Las fichas de la persona (nombre, tipo, años, nivel de uso, dominio y proyectos), sus años totales, las fichas sin nivel y sin dominio, ' +
        'las relaciones propuestas por revisar, lo que se aplicó solo en los últimos 30 días y los términos que más salen en rojo ' +
        'en los avisos sin relación todavía (candidatos para proponer_relacion).',
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => correr(async () => ok('Mi stack', await casos.verMiStack())),
  );

  s.registerTool(
    'proponer_relacion',
    {
      title: 'Proponer relación de stack',
      description:
        'Propone que un término de los avisos corresponde a una ficha existente. Siempre queda con origen ia; ' +
        'solo un «mismo» con certeza ≥ 0,9 se aplica solo. No crea fichas ni escribe experiencia: si la ficha no existe, ' +
        'responde NO_ENCONTRADO con la lista de fichas.',
      inputSchema: {
        termino: z
          .string()
          .min(1)
          .max(200)
          .describe('Como lo escribe el aviso, por ejemplo «Coding agéntico»'),
        ficha: z.string().min(1).max(80).describe('Nombre exacto de una ficha de ver_mi_stack'),
        tipo: z
          .enum(['mismo', 'cubre', 'parecido'])
          .describe(
            'mismo: es lo mismo · cubre: la ficha incluye lo pedido · parecido: se le parece (vale la mitad)',
          ),
        certeza: z.number().min(0).max(1).describe('Qué tan seguro estás, de 0 a 1'),
        motivo: z
          .string()
          .max(300)
          .optional()
          .describe('Por qué, en una frase que la persona lea al revisar'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (a) =>
      correr(async () => {
        const r = await casos.proponerRelacion(a);
        return ok(RESULTADO[r.resultado], r);
      }),
  );
}
