"""Ficha por skill (docs/diseno/ficha-skills.md §6): el diccionario de términos que aprende.

Cada término de los avisos se decide una vez. La IA propone a qué ficha corresponde y con qué certeza;
solo un «mismo» con certeza alta se aplica solo (FS-D7), con aviso. La persona revisa el resto en lote,
ordenado por cuántas marcas rojas arregla cada propuesta.
"""

import re
from collections import Counter
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Protocol

from ia.aplicacion.casos.avisos import Precios, _ConTrazas
from ia.aplicacion.puertos import (
    AvisoGuardado,
    ClasificadorDeTerminos,
    ErrorDeModelo,
    PropuestaDeTermino,
    RegistroDeTrazas,
)
from ia.dominio.calce import (
    CERTEZA_PARA_APLICAR_SOLA,
    TIPOS_DE_RELACION,
    Ficha,
    Relacion,
    clave_de_termino,
    opciones,
)
from ia.dominio.clasificacion import costo_usd

TERMINOS_POR_LLAMADA = 60
# Sin pedir permiso, al procesar avisos nuevos, solo se clasifican hasta estos términos;
# una tanda mayor (la primera, con los avisos viejos) se estima y la confirma la persona (FS-D19).
MAXIMO_AUTOMATICO = 40
# Para estimar el costo antes de llamar: tokens del prompt fijo, por ficha y por término.
_TOKENS_FIJOS = 450
_TOKENS_POR_FICHA = 12
_TOKENS_POR_TERMINO_ENTRADA = 8
_TOKENS_POR_TERMINO_SALIDA = 40


def claves_de_requisito(nombre: str) -> tuple[str, ...]:
    """Las claves de término que trae un requisito: «React o Angular» trae react y angular."""
    return tuple(dict.fromkeys((clave_de_termino(nombre), *opciones(nombre))))


def contar_terminos(avisos: Iterable[AvisoGuardado]) -> dict[str, tuple[str, int]]:
    """clave → (texto como apareció, en cuántos avisos)."""
    n: Counter[str] = Counter()
    texto: dict[str, str] = {}
    for g in avisos:
        vistas: set[str] = set()
        for r in g.requisitos or ():
            for k in claves_de_requisito(r.nombre):
                if k and k not in vistas:
                    vistas.add(k)
                    n[k] += 1
                    texto.setdefault(k, _como_se_escribio(k, r.nombre))
    return {k: (texto[k], c) for k, c in n.items()}


_PARTES = re.compile(r"[(),]|\s*/\s*|\s+o\s+|\s+or\s+|\s*\|\s*")


def _como_se_escribio(clave: str, nombre: str) -> str:
    """El trozo del requisito con esa clave, como lo escribió el aviso: en «AWS (ECS)», ecs es «ECS»."""
    if clave == clave_de_termino(nombre):
        return nombre
    for parte in _PARTES.split(nombre):
        if parte.strip() and clave_de_termino(parte) == clave:
            return parte.strip()
    return clave


def rojos(avisos: Iterable[AvisoGuardado]) -> Counter[str]:
    """Cuántos avisos tienen en rojo cada término (requisitos que faltan, con sus alternativas)."""
    c: Counter[str] = Counter()
    for g in avisos:
        if g.calce is None:
            continue
        vistas: set[str] = set()
        for d in g.calce.detalle:
            if d.estado == "falta":
                vistas.update(k for k in claves_de_requisito(d.requisito) if k)
        c.update(vistas)
    return c


@dataclass
class ResultadoDeClasificacion:
    terminos: int = 0
    llamadas: int = 0
    propuestas: int = 0
    aplicadas_solas: list[Relacion] = field(default_factory=list)
    costo_usd: float = 0.0
    estimado_usd: float = 0.0
    error: str | None = None
    estimado: bool = False


class ClasificarTerminos(_ConTrazas):
    """Manda a la IA los términos en rojo que nunca se miraron, junto con las fichas de la persona."""

    def __init__(
        self,
        modelo: ClasificadorDeTerminos,
        stack: "RepositorioDeStackParaClasificar",
        trazas: RegistroDeTrazas,
        ahora: Callable[[], datetime],
        precios: Precios,
    ) -> None:
        super().__init__(trazas, ahora, precios)
        self.modelo = modelo
        self.stack = stack

    def pendientes(self, avisos: list[AvisoGuardado]) -> list[str]:
        en_rojo = rojos(avisos)
        ya = self.stack.terminos_clasificados() | self.stack.terminos_decididos()
        return [k for k, _ in en_rojo.most_common() if k not in ya]

    def estimar(self, n_terminos: int, n_fichas: int) -> float:
        llamadas = -(-n_terminos // TERMINOS_POR_LLAMADA)
        entrada = (
            llamadas * (_TOKENS_FIJOS + n_fichas * _TOKENS_POR_FICHA)
            + n_terminos * _TOKENS_POR_TERMINO_ENTRADA
        )
        salida = n_terminos * _TOKENS_POR_TERMINO_SALIDA
        return costo_usd(entrada, salida, *self.precios)

    def ejecutar(
        self, avisos: list[AvisoGuardado], estimar: bool = False, maximo: int | None = None
    ) -> ResultadoDeClasificacion:
        fichas = self.stack.fichas()
        terminos = self.pendientes(avisos)
        r = ResultadoDeClasificacion(terminos=len(terminos), estimado=estimar)
        r.estimado_usd = round(self.estimar(len(terminos), len(fichas)), 4)
        if estimar or not terminos or not fichas:
            return r
        if maximo is not None and len(terminos) > maximo:
            r.error = "demasiados_terminos"
            return r
        lista = [(f.nombre, f.descripcion[:160]) for f in fichas]
        nombres = {f.nombre for f in fichas}
        for i in range(0, len(terminos), TERMINOS_POR_LLAMADA):
            tanda = terminos[i : i + TERMINOS_POR_LLAMADA]
            try:
                propuestas, uso = self.modelo.clasificar_terminos(tanda, lista)
            except ErrorDeModelo as e:
                self._fallo("clasificar_terminos", e)
                r.error = f"{e.tipo}: {e}"
                break
            r.llamadas += 1
            r.costo_usd = round(r.costo_usd + self._ok("clasificar_terminos", uso), 6)
            validas = {p.termino: p for p in propuestas if p.termino in tanda}
            for p in validas.values():
                rel = relacion_desde_propuesta(p, nombres)
                if rel is None:
                    continue
                guardada = self.stack.guardar_relacion(rel, p.motivo)
                if guardada is None:
                    continue
                r.propuestas += 1
                if guardada.aplicada_sola:
                    r.aplicadas_solas.append(guardada)
            self.stack.marcar_clasificados(tanda)
        return r


def relacion_desde_propuesta(p: PropuestaDeTermino, fichas: set[str]) -> Relacion | None:
    """Una propuesta válida de la IA. Se aplica sola solo un «mismo» con certeza alta (FS-D7)."""
    if not p.ficha or p.ficha not in fichas or p.tipo not in TIPOS_DE_RELACION:
        return None
    certeza = max(0.0, min(1.0, p.certeza))
    sola = p.tipo == "mismo" and certeza >= CERTEZA_PARA_APLICAR_SOLA
    return Relacion(
        clave_de_termino(p.termino),
        p.ficha,
        p.tipo,
        certeza,
        "ia",
        "confirmada" if sola else "propuesta",
        aplicada_sola=sola,
    )


def impacto(propuestas: list[Relacion], avisos: list[AvisoGuardado]) -> dict[int, int]:
    """id de la relación → cuántos avisos dejarían de tener ese término en rojo."""
    en_rojo = rojos(avisos)
    return {r.id: en_rojo.get(r.termino, 0) for r in propuestas if r.id is not None}


class RepositorioDeStackParaClasificar(Protocol):
    def fichas(self) -> list[Ficha]: ...
    def terminos_clasificados(self) -> set[str]: ...
    def terminos_decididos(self) -> set[str]: ...
    def guardar_relacion(self, r: Relacion, motivo: str | None = None) -> Relacion | None: ...
    def marcar_clasificados(self, claves: list[str]) -> None: ...
