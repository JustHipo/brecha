/**
 * Puerto hacia «Mi stack», que vive en el servicio con IA (docs/diseno/ficha-skills.md, F5 y F8). El núcleo no
 * guarda fichas ni relaciones: las lee, deja propuestas y, con el sí de la persona, escribe fichas con origen
 * «ia» y su motivo, para que se puedan revisar y revertir (FS-D25).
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

export type NivelDeFicha = 'produccion' | 'personal' | 'curso';
export type DominioDeFicha = 'basico' | 'intermedio' | 'avanzado';

export interface DatosDeFicha {
  nombre: string;
  anos: number;
  tipo?: 'herramienta' | 'practica';
  nivel?: NivelDeFicha | null;
  dominio?: DominioDeFicha | null;
  proyectos?: string[];
  descripcion?: string;
}

/** Edición parcial: `ficha` es el nombre actual y solo cambia lo que viene; nivel o dominio en null los borra. */
export interface EdicionDeFicha extends Partial<Omit<DatosDeFicha, 'nombre'>> {
  ficha: string;
  nombre?: string;
}

export interface CambioDeFicha {
  id: number;
  accion: 'crear' | 'editar' | 'quitar';
  origen: 'persona' | 'ia';
  ficha: string;
  motivo: string | null;
  lote: string | null;
  campos: string[];
  antes: Record<string, unknown> | null;
  despues: Record<string, unknown> | null;
  creadoEn: string;
  revertidoEn: string | null;
}

export interface ResultadoDeLote {
  lote: string | null;
  creadas: FichaDeStack[];
  editadas: FichaDeStack[];
  sinCambios: string[];
  recalculados: number;
}

export interface ResultadoDeRevertir {
  revertidos: number[];
  conflictos: { id: number; ficha: string; mensaje: string }[];
  recalculados: number;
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
  /** Siempre con origen «ia» y motivo: todo o nada, con un solo recálculo del calce. */
  loteDeFichas(l: {
    crear: DatosDeFicha[];
    editar: EdicionDeFicha[];
    motivo: string;
  }): Promise<ResultadoDeLote>;
  quitarFicha(id: number, motivo: string): Promise<{ borrada: number; recalculados: number }>;
  cambios(origen: 'persona' | 'ia' | undefined, limite: number): Promise<CambioDeFicha[]>;
  revertir(p: { ids: number[] } | { lote: string }): Promise<ResultadoDeRevertir>;
}
