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
  'Nunca inventes experiencia: no propongas relaciones para cubrir lo que la persona no ha usado. Si una relación ya fue confirmada o descartada, no insistas. ' +
  'Puedes crear, editar y quitar fichas (crear_fichas, editar_fichas, quitar_ficha) solo con lo que la persona te pidió o aprobó en esta conversación: ' +
  'no subas niveles, años ni dominios por tu cuenta. Antes de tocar varias fichas, muéstrale la lista de cambios y espera su sí. ' +
  'Cada cambio lleva tu motivo, queda en el historial (ver_cambios_de_stack) y ella lo revierte desde Mi stack o te pide revertir_cambios_de_stack.';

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
        'las relaciones propuestas por revisar, lo que se aplicó solo y los cambios de fichas hechos por una IA en los últimos 30 días ' +
        '(cambiosRecientes), y los términos que más salen en rojo ' +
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
        'solo un «mismo» con certeza ≥ 0,9 se aplica solo. No crea fichas: si la ficha no existe, responde NO_ENCONTRADO ' +
        'con la lista de fichas (para crearla está crear_fichas, con el sí de la persona).',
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

  const motivo = z
    .string()
    .min(1)
    .max(300)
    .describe('Qué te pidió o aprobó la persona, en una frase que lea al revisar el cambio');
  const nivel = z
    .enum(['produccion', 'personal', 'curso'])
    .nullable()
    .describe('Nivel de uso: produccion, personal (proyecto propio) o curso; null lo borra');
  const dominio = z
    .enum(['basico', 'intermedio', 'avanzado'])
    .nullable()
    .describe('Dominio, informativo (no pesa en el calce); null lo borra');
  const proyectos = z.array(z.string().min(1).max(60)).max(20).describe('Dónde la usó, como etiquetas');
  const escribe = {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  };

  s.registerTool(
    'crear_fichas',
    {
      title: 'Crear fichas de stack',
      description:
        'Crea una o varias fichas en Mi stack (todo o nada), solo con lo que la persona pidió o aprobó. ' +
        'Si ya hay una ficha con ese nombre responde YA_EXISTE: edítala con editar_fichas. Quedan con origen ia y tu motivo.',
      inputSchema: {
        fichas: z
          .array(
            z.object({
              nombre: z.string().min(1).max(80),
              anos: z.number().min(0).max(60).describe('Años de uso'),
              tipo: z.enum(['herramienta', 'practica']).optional(),
              nivel: nivel.optional(),
              dominio: dominio.optional(),
              proyectos: proyectos.optional(),
              descripcion: z.string().max(2000).optional(),
            }),
          )
          .min(1)
          .max(100),
        motivo,
      },
      annotations: escribe,
    },
    (a) =>
      correr(async () => {
        const r = await casos.crearFichas(a.fichas, a.motivo);
        return ok(`Fichas creadas: ${r.creadas.length}. Calce rehecho en ${r.recalculados} avisos.`, r);
      }),
  );

  s.registerTool(
    'editar_fichas',
    {
      title: 'Editar fichas de stack',
      description:
        'Edita una o varias fichas de una vez (todo o nada, un solo recálculo). Cada edición nombra la ficha y trae solo ' +
        'lo que cambia; lo demás queda igual. Sirve para cargar dominios, niveles, años o proyectos que la persona te dio. ' +
        'Las que ya estaban así salen en sinCambios.',
      inputSchema: {
        ediciones: z
          .array(
            z.object({
              ficha: z.string().min(1).max(80).describe('Nombre actual, como sale en ver_mi_stack'),
              nombre: z.string().min(1).max(80).optional().describe('Nombre nuevo, si se renombra'),
              anos: z.number().min(0).max(60).optional(),
              tipo: z.enum(['herramienta', 'practica']).optional(),
              nivel: nivel.optional(),
              dominio: dominio.optional(),
              proyectos: proyectos.optional().describe('Reemplaza la lista entera'),
              descripcion: z.string().max(2000).optional(),
            }),
          )
          .min(1)
          .max(200),
        motivo,
      },
      annotations: { ...escribe, idempotentHint: true },
    },
    (a) =>
      correr(async () => {
        const r = await casos.editarFichas(a.ediciones, a.motivo);
        return ok(
          `Fichas editadas: ${r.editadas.length}; sin cambios: ${r.sinCambios.length}. Calce rehecho en ${r.recalculados} avisos.`,
          r,
        );
      }),
  );

  s.registerTool(
    'quitar_ficha',
    {
      title: 'Quitar ficha de stack',
      description:
        'Quita una ficha de Mi stack y sus relaciones, solo si la persona lo pidió. Queda en el historial y se puede ' +
        'revertir (vuelve con sus relaciones).',
      inputSchema: { ficha: z.string().min(1).max(80).describe('Nombre como sale en ver_mi_stack'), motivo },
      annotations: { ...escribe, destructiveHint: true },
    },
    (a) =>
      correr(async () => {
        const r = await casos.quitarFicha(a.ficha, a.motivo);
        return ok(`Se quitó ${r.quitada}. Calce rehecho en ${r.recalculados} avisos.`, r);
      }),
  );

  s.registerTool(
    'ver_cambios_de_stack',
    {
      title: 'Ver cambios de stack',
      description:
        'Los últimos 30 cambios de fichas sin revertir: qué ficha, qué campos, cómo estaba antes y después, el motivo y el lote. ' +
        'Por defecto solo los hechos por una IA; con todos, también los de la persona.',
      inputSchema: { todos: z.boolean().optional().describe('Incluir los cambios hechos por la persona') },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (a) => correr(async () => ok('Cambios de fichas', await casos.verCambios(a.todos ?? false))),
  );

  s.registerTool(
    'revertir_cambios_de_stack',
    {
      title: 'Revertir cambios de stack',
      description:
        'Deshace cambios de fichas por id o un lote entero (de ver_cambios_de_stack), del más nuevo al más viejo, solo si la ' +
        'persona lo pidió. Si la ficha se cambió después, ese cambio no se pisa y sale en conflictos.',
      inputSchema: {
        ids: z.array(z.number().int().positive()).min(1).max(200).optional(),
        lote: z.string().min(1).max(36).optional(),
      },
      annotations: { ...escribe, destructiveHint: true, idempotentHint: true },
    },
    (a) =>
      correr(async () => {
        const r = await casos.revertirCambios(a);
        const extra = r.conflictos.length ? `; ${r.conflictos.length} en conflicto, no se tocaron` : '';
        return ok(`Revertidos: ${r.revertidos.length}${extra}.`, r);
      }),
  );
}
