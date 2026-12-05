import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

/*
 * Cliente de la API de IA (`services/ia`, docs/diseno/f2.md §8). No hay contrato generado para
 * esta API: las interfaces de abajo copian las formas que responde FastAPI (`entradas/api.py`).
 * Si cambian allá, hay que cambiarlas aquí a mano.
 */

export type PlataformaIa =
  | 'linkedin'
  | 'trabajando'
  | 'getonboard'
  | 'computrabajo'
  | 'chiletrabajos'
  | 'indeed'
  | 'sitio_empresa'
  | 'otra';
export type ModalidadIa = 'remoto' | 'hibrido' | 'presencial' | 'no_indica';
export type OrigenAviso = 'importado' | 'getonboard' | 'manual';

export interface Conexiones {
  correo: {
    configurado: boolean;
    ultimaRevision: string | null;
    ultimoError: string | null;
    cadaMinutos: number;
  };
  ia: {
    proveedor: 'openai';
    configurado: boolean;
    modelo: string;
    ultimoError: string | null;
    enCola: number;
    clasificados: number;
    gastoMesUsd: number;
    llamadasMes: number;
  };
  salida: string[];
}

export interface Perfil {
  /** Años de experiencia por herramienta. */
  herramientas: Record<string, number>;
  anosTotales: number;
}

export interface PerfilGuardado extends Perfil {
  /** Cuántos avisos recalcularon su calce con el perfil nuevo. */
  recalculados: number;
}

export interface AvisoIa {
  id: string;
  url: string;
  titulo: string;
  empresa: string;
  plataforma: string;
  modalidad: string;
  ubicacion: string | null;
  origen: OrigenAviso;
  /** De dónde viene el aviso: se muestra siempre junto al enlace (Get on Board lo pide). */
  cita: string | null;
  stack: string[];
  sueldo: string | null;
  publicadoEn: string | null;
  analizado: boolean;
  /** Calce de 0 a 100, o null si todavía no se analiza. */
  calce: number | null;
  brechas: string[];
  postulacionId: string | null;
}

export interface Requisito {
  nombre: string;
  obligatorio: boolean;
  anos: number | null;
  /** La frase del aviso de donde salió el requisito (ficha-skills.md, FS-D18). */
  cita?: string | null;
}

export type EstadoRequisito = 'cumple' | 'parecido' | 'menos_anos' | 'falta';

/** Cómo calzó cada requisito con tu stack: con qué ficha, por qué nombre y con qué respaldo. */
export interface DetalleRequisito {
  requisito: string;
  obligatorio: boolean;
  estado: EstadoRequisito;
  ficha: string | null;
  /** propia, mismo, cubre o parecido. */
  tipo: string | null;
  /** El nombre con que calzó («ecs» en «AWS (ECS)»). */
  por: string | null;
  nivel: NivelFicha | null;
  /** persona, regla, ia o wikidata. */
  origen: string | null;
  anosTiene: number | null;
  anosPide: number | null;
  proyectos: string[];
  deducida: boolean;
  cita: string | null;
  /** Qué tan bien la dominas (FS-D24); falta en los calces guardados antes de la 0.2.6. */
  dominio?: DominioFicha | null;
}

export interface AvisoIaDetalle extends AvisoIa {
  texto: string;
  cumple: string[];
  requisitos: Requisito[];
  /** Vacío en avisos analizados antes de la ficha por skill hasta que se recalculan. */
  detalle?: DetalleRequisito[];
}

// Mi stack (docs/diseno/ficha-skills.md): fichas, relaciones y lo que más sale en rojo.
export type NivelFicha = 'produccion' | 'personal' | 'curso';
/** Informativo, lo escribe la persona (FS-D24): no cambia el calce. */
export type DominioFicha = 'basico' | 'intermedio' | 'avanzado';
export type TipoFicha = 'herramienta' | 'practica';
export type TipoRelacion = 'mismo' | 'parecido' | 'cubre';
export type EstadoRelacion = 'propuesta' | 'confirmada' | 'descartada';

export interface FichaEntrada {
  nombre: string;
  anos: number;
  tipo: TipoFicha;
  nivel: NivelFicha | null;
  dominio: DominioFicha | null;
  proyectos: string[];
  descripcion: string;
}

export interface Ficha extends FichaEntrada {
  id: number;
  /** La dedujo la IA y no la has confirmado: cuenta, pero se muestra aparte. */
  deducida: boolean;
}

export interface MiStack {
  anosTotales: number;
  fichas: Ficha[];
  /** Todos los proyectos usados en tus fichas, para sugerir al escribir. */
  proyectos: string[];
  niveles: NivelFicha[];
  dominios: DominioFicha[];
  pesos: { nivel: Record<string, number>; parecido: number };
  certezaParaAplicarSola: number;
}

export interface RelacionStack {
  id: number;
  /** El término normalizado, como sale en los avisos. */
  termino: string;
  ficha: string;
  tipo: TipoRelacion;
  certeza: number;
  origen: 'persona' | 'ia' | 'regla' | 'wikidata';
  estado: EstadoRelacion;
  aplicadaSola: boolean;
  /** En cuántos avisos cambiaría el calce (solo en la lista de relaciones). */
  impacto?: number;
}

export interface NuevaRelacion {
  termino: string;
  ficha: string;
  tipo: TipoRelacion;
  origen?: 'persona' | 'ia';
  certeza?: number;
  motivo?: string;
}

export interface TerminoEnRojo {
  termino: string;
  texto: string;
  avisosEnRojo: number;
  /** Hay una propuesta esperando tu sí en «Por revisar». */
  propuestaPendiente: boolean;
  /** Descartaste alguna relación para este término. */
  descartada: boolean;
  revisadoPorIa: boolean;
}

export interface Clasificacion {
  estimado: boolean;
  terminos: number;
  estimadoUsd: number;
  llamadas: number;
  propuestas: number;
  aplicadasSolas: RelacionStack[];
  costoUsd: number;
  error: string | null;
}

export interface ConRecalculo {
  recalculados: number;
}

/** Un cambio en una ficha, con quién lo hizo y cómo estaba antes (ficha-skills.md, F8; FS-D25). */
export interface CambioFicha {
  id: number;
  accion: 'crear' | 'editar' | 'quitar';
  origen: 'persona' | 'ia';
  ficha: string;
  fichaId: number | null;
  motivo: string | null;
  lote: string | null;
  /** Solo en una edición: los campos que cambiaron. */
  campos: string[];
  antes: Record<string, unknown> | null;
  despues: Record<string, unknown> | null;
  creadoEn: string;
  revertidoEn: string | null;
}

export interface Revertidos extends ConRecalculo {
  revertidos: number[];
  /** Cambios que no se deshicieron porque la ficha se tocó después. */
  conflictos: { id: number; ficha: string; mensaje: string }[];
}

export interface ConteoAvisos {
  total: number;
  analizados: number;
  conVector: number;
  vinculados: number;
}

export interface ListaAvisos {
  items: AvisoIa[];
  conteo: ConteoAvisos;
}

export interface FiltrosAvisos {
  texto?: string;
  modalidad?: string;
  plataforma?: string;
  calceMinimo?: number | null;
  limite?: number;
}

export interface ResultadoBusqueda {
  encontrados: number;
  nuevos: number;
  error: string | null;
}

export interface AvisoPegado {
  url: string;
  titulo: string;
  empresa: string;
  /** Al menos 20 caracteres. */
  texto: string;
  plataforma?: PlataformaIa;
  modalidad?: ModalidadIa;
  stack?: string[];
}

export interface Respuesta {
  respuesta: string;
  citados: AvisoIa[];
  descartados: number;
  costoUsd: number;
}

/** Qué credenciales hay guardadas. Los secretos nunca vuelven: solo el usuario enmascarado. */
export interface Credenciales {
  correo: { configurado: boolean; usuario: string | null };
  openai: { configurado: boolean };
}

export interface CredencialGuardada {
  configurado: boolean;
  usuario?: string | null;
}

export type TipoDeCredencial = 'correo' | 'openai';

export const BASE_IA = '/api/ia';

/** Cliente delgado de la API de IA. Usa el mismo token que el núcleo (la API lo verifica allá). */
@Injectable({ providedIn: 'root' })
export class Ia {
  private readonly http = inject(HttpClient);

  conexiones() {
    return this.http.get<Conexiones>(`${BASE_IA}/conexiones`);
  }

  // Credenciales (Ajustes): la API las prueba antes de guardarlas y nunca las devuelve.
  credenciales() {
    return this.http.get<Credenciales>(`${BASE_IA}/credenciales`);
  }
  guardarCorreo(usuario: string, clave: string) {
    return this.http.put<CredencialGuardada>(`${BASE_IA}/credenciales/correo`, { usuario, clave });
  }
  guardarOpenai(llave: string) {
    return this.http.put<CredencialGuardada>(`${BASE_IA}/credenciales/openai`, { llave });
  }
  borrarCredencial(tipo: TipoDeCredencial) {
    return this.http.delete<void>(`${BASE_IA}/credenciales/${tipo}`);
  }

  perfil() {
    return this.http.get<Perfil>(`${BASE_IA}/perfil`);
  }
  guardarPerfil(perfil: Perfil) {
    return this.http.put<PerfilGuardado>(`${BASE_IA}/perfil`, perfil);
  }

  // Mi stack. Cada cambio devuelve cuántos avisos recalcularon su calce.
  miStack() {
    return this.http.get<MiStack>(`${BASE_IA}/stack`);
  }
  fijarAnosTotales(anosTotales: number) {
    return this.http.put<ConRecalculo & { anosTotales: number }>(`${BASE_IA}/stack/anos-totales`, {
      anosTotales,
    });
  }
  crearFicha(f: FichaEntrada) {
    return this.http.post<ConRecalculo & { ficha: Ficha }>(`${BASE_IA}/stack/fichas`, f);
  }
  editarFicha(id: number, f: FichaEntrada) {
    return this.http.put<ConRecalculo & { ficha: Ficha }>(`${BASE_IA}/stack/fichas/${id}`, f);
  }
  borrarFicha(id: number) {
    return this.http.delete<ConRecalculo & { borrada: number }>(`${BASE_IA}/stack/fichas/${id}`);
  }
  relaciones(estado?: EstadoRelacion) {
    const params = estado ? new HttpParams().set('estado', estado) : undefined;
    return this.http.get<{ items: RelacionStack[] }>(`${BASE_IA}/stack/relaciones`, { params });
  }
  crearRelacion(r: NuevaRelacion) {
    return this.http.post<ConRecalculo & { relacion: RelacionStack; yaDecidida?: boolean }>(
      `${BASE_IA}/stack/relaciones`,
      r,
    );
  }
  decidirRelaciones(ids: number[], accion: 'confirmar' | 'descartar', tipo?: TipoRelacion) {
    return this.http.post<ConRecalculo & { items: RelacionStack[]; noEncontradas: number }>(
      `${BASE_IA}/stack/relaciones/decidir`,
      { ids, accion, ...(tipo ? { tipo } : {}) },
    );
  }
  aplicadasSolas(desde?: string) {
    const params = desde ? new HttpParams().set('desde', desde) : undefined;
    return this.http.get<{ items: RelacionStack[] }>(`${BASE_IA}/stack/aplicadas-solas`, {
      params,
    });
  }
  cambiosDeFichas(origen: 'persona' | 'ia' = 'ia', limite = 50) {
    return this.http.get<{ items: CambioFicha[] }>(`${BASE_IA}/stack/cambios`, {
      params: new HttpParams().set('origen', origen).set('limite', limite),
    });
  }
  revertirCambios(p: { ids: number[] } | { lote: string }) {
    return this.http.post<Revertidos>(`${BASE_IA}/stack/cambios/revertir`, p);
  }
  terminosEnRojo(limite = 30) {
    return this.http.get<{ items: TerminoEnRojo[]; total: number }>(`${BASE_IA}/stack/terminos`, {
      params: new HttpParams().set('limite', limite),
    });
  }
  /** Con `estimar` solo cuenta términos y costo; sin él, gasta la llave de OpenAI. */
  clasificarTerminos(estimar: boolean) {
    return this.http.post<Clasificacion>(`${BASE_IA}/stack/clasificar`, { estimar });
  }

  avisos(f: FiltrosAvisos = {}) {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(f)) {
      if (v === undefined || v === null || v === '') continue;
      params = params.set(k, String(v));
    }
    return this.http.get<ListaAvisos>(`${BASE_IA}/avisos`, { params });
  }
  aviso(id: string) {
    return this.http.get<AvisoIaDetalle>(`${BASE_IA}/avisos/${encodeURIComponent(id)}`);
  }
  pegarAviso(cuerpo: AvisoPegado) {
    return this.http.post<AvisoIaDetalle>(`${BASE_IA}/avisos`, cuerpo);
  }
  buscarEnGetOnBoard(consulta: string, maximo?: number) {
    return this.http.post<ResultadoBusqueda>(`${BASE_IA}/avisos/buscar`, {
      consulta,
      ...(maximo ? { maximo } : {}),
    });
  }
  vincular(id: string, postulacionId: string) {
    return this.http.post<AvisoIaDetalle>(`${BASE_IA}/avisos/${encodeURIComponent(id)}/vincular`, {
      postulacionId,
    });
  }

  /** Trae del núcleo los avisos de las postulaciones nuevas (por ejemplo, recién importadas). */
  procesarAvisos() {
    return this.http.post<{ encolado: boolean }>(`${BASE_IA}/avisos/procesar`, {});
  }
  preguntar(pregunta: string) {
    return this.http.post<Respuesta>(`${BASE_IA}/preguntas`, { pregunta });
  }
}
