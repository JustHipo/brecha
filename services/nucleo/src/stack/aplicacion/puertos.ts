/**
 * Puerto hacia «Mi stack», que vive en el servicio con IA (docs/diseno/ficha-skills.md, F5). El núcleo no guarda
 * fichas ni relaciones: solo las lee y deja propuestas, para que una IA conectada por MCP ayude sin escribir
 * experiencia (FS-D7).
 */
export type TipoDeRelacion = 'mismo' | 'parecido' | 'cubre';
export type EstadoDeRelacion = 'propuesta' | 'confirmada' | 'descartada';

export interface FichaDeStack {
  id: number;
  nombre: string;
  anos: number | null;
  tipo: string;
  nivel: string | null;
  /** Informativo (FS-D24): lo escribe la persona y no pesa en el calce. */
  dominio?: string | null;
  proyectos: string[];
  descripcion: string;
  deducida: boolean;
}

export interface RelacionDeStack {
  id: number;
  termino: string;
  ficha: string;
  tipo: TipoDeRelacion;
  certeza: number;
  origen: string;
  estado: EstadoDeRelacion;
  aplicadaSola: boolean;
  impacto?: number;
}

export interface TerminoEnRojo {
  termino: string;
  texto: string;
  avisosEnRojo: number;
  propuestaPendiente: boolean;
  descartada: boolean;
  revisadoPorIa: boolean;
}

export interface PropuestaDeRelacion {
  termino: string;
  ficha: string;
  tipo: TipoDeRelacion;
  certeza: number;
  motivo?: string;
}

export interface ServicioDeStack {
  stack(): Promise<{ anosTotales: number; fichas: FichaDeStack[]; certezaParaAplicarSola: number }>;
  relaciones(estado: EstadoDeRelacion): Promise<RelacionDeStack[]>;
  aplicadasSolas(desde: Date): Promise<RelacionDeStack[]>;
  terminosEnRojo(limite: number): Promise<{ items: TerminoEnRojo[]; total: number }>;
  /** Siempre con origen «ia»: el servicio decide si queda propuesta o se aplica sola. */
  proponer(
    p: PropuestaDeRelacion,
  ): Promise<{ relacion: RelacionDeStack; recalculados: number; yaDecidida?: boolean }>;
}
