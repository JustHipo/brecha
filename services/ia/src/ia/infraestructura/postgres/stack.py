"""Fichas, términos y relaciones de la ficha por skill (docs/diseno/ficha-skills.md §4)."""

import uuid
from dataclasses import replace
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import Connection, Engine, Row, delete, func, select, update
from sqlalchemy.dialects.postgresql import insert

from ia.dominio.calce import Ficha, Relacion
from ia.infraestructura.postgres.tablas import cambio_ficha as tc
from ia.infraestructura.postgres.tablas import ficha as tf
from ia.infraestructura.postgres.tablas import perfil as tp
from ia.infraestructura.postgres.tablas import relacion as tr
from ia.infraestructura.postgres.tablas import termino as tt


class FichaRepetida(Exception):
    pass


class FichaNoExiste(Exception):
    pass


# Lo que una edición parcial puede tocar (ficha-skills.md, F8): el resto de la ficha queda igual.
CAMPOS_EDITABLES = ("nombre", "anos", "tipo", "nivel", "dominio", "proyectos", "descripcion")


def _ficha(f: Row[Any]) -> Ficha:
    return Ficha(
        f.nombre,
        f.anos,
        f.tipo,
        f.nivel,
        tuple(f.proyectos or ()),
        f.descripcion or "",
        f.deducida,
        f.id,
        f.dominio,
    )


def _relacion(f: Row[Any]) -> Relacion:
    return Relacion(f.termino, f.nombre, f.tipo, f.certeza, f.origen, f.estado, f.aplicada_sola, f.id)


def _valores(x: Ficha) -> dict[str, Any]:
    return {
        "nombre": x.nombre,
        "anos": x.anos,
        "tipo": x.tipo,
        "nivel": x.nivel,
        "dominio": x.dominio,
        "proyectos": list(x.proyectos),
        "descripcion": x.descripcion,
        "deducida": x.deducida,
    }


def _foto(c: Connection, id: int) -> dict[str, Any] | None:
    f = c.execute(select(tf).where(tf.c.id == id)).first()
    return _valores(_ficha(f)) if f else None


def _relaciones_de(c: Connection, ficha_id: int) -> list[dict[str, Any]]:
    filas = c.execute(select(tr).where(tr.c.ficha_id == ficha_id).order_by(tr.c.id)).all()
    return [
        {
            "termino": r.termino,
            "tipo": r.tipo,
            "certeza": r.certeza,
            "origen": r.origen,
            "estado": r.estado,
            "aplicada_sola": r.aplicada_sola,
            "motivo": r.motivo,
            "creada_en": r.creada_en.isoformat(),
            "decidida_en": r.decidida_en.isoformat() if r.decidida_en else None,
        }
        for r in filas
    ]


def _anotar(
    c: Connection,
    accion: str,
    origen: str,
    motivo: str | None,
    lote: str | None,
    ficha_id: int,
    nombre: str,
    antes: dict[str, Any] | None,
    despues: dict[str, Any] | None,
) -> None:
    c.execute(
        insert(tc).values(
            accion=accion,
            origen=origen,
            ficha_id=ficha_id,
            ficha=nombre[:80],
            antes=antes,
            despues=despues,
            motivo=(motivo or None) and motivo[:300],
            lote=lote,
            creado_en=datetime.now(UTC),
        )
    )


def _sin_relaciones(v: dict[str, Any] | None) -> dict[str, Any] | None:
    return None if v is None else {k: x for k, x in v.items() if k != "relaciones"}


def _cambio(f: Row[Any]) -> dict[str, Any]:
    antes, despues = _sin_relaciones(f.antes), _sin_relaciones(f.despues)
    campos = sorted(k for k in (despues or {}) if antes and antes.get(k) != despues.get(k))  # type: ignore[union-attr]
    return {
        "id": f.id,
        "accion": f.accion,
        "origen": f.origen,
        "ficha": f.ficha,
        "fichaId": f.ficha_id,
        "motivo": f.motivo,
        "lote": f.lote,
        "antes": antes,
        "despues": despues,
        "campos": campos,
        "creadoEn": f.creado_en.isoformat(),
        "revertidoEn": f.revertido_en.isoformat() if f.revertido_en else None,
    }


def _deshacer(c: Connection, f: Row[Any]) -> str | None:
    """Deja la ficha como estaba antes del cambio. Devuelve el problema si no se puede."""
    ahora = datetime.now(UTC)
    if f.accion in ("crear", "editar"):
        actual = _foto(c, f.ficha_id) if f.ficha_id is not None else None
        if actual is None:
            return "La ficha ya no existe"
        if actual != f.despues:
            return "La ficha cambió después de este cambio; revísala a mano"
        if f.accion == "crear":
            c.execute(delete(tf).where(tf.c.id == f.ficha_id))
            return None
        nombre = f.antes["nombre"]
        if c.execute(
            select(tf.c.id).where(func.lower(tf.c.nombre) == nombre.lower(), tf.c.id != f.ficha_id)
        ).first():
            return f"Ya hay otra ficha llamada {nombre}"
        c.execute(update(tf).where(tf.c.id == f.ficha_id).values(**dict(f.antes), actualizada_en=ahora))
        return None
    # quitar: vuelve la ficha con sus relaciones
    antes = dict(f.antes)
    relaciones = antes.pop("relaciones", [])
    if c.execute(select(tf.c.id).where(func.lower(tf.c.nombre) == antes["nombre"].lower())).first():
        return f"Ya hay otra ficha llamada {antes['nombre']}"
    id = c.execute(
        insert(tf).values(**antes, creada_en=ahora, actualizada_en=ahora).returning(tf.c.id)
    ).scalar_one()
    for r in relaciones:
        c.execute(
            insert(tr).values(
                **r
                | {
                    "ficha_id": id,
                    "creada_en": datetime.fromisoformat(r["creada_en"]),
                    "decidida_en": datetime.fromisoformat(r["decidida_en"]) if r["decidida_en"] else None,
                }
            )
        )
    return None


class RepositorioPostgresDeStack:
    def __init__(self, motor: Engine) -> None:
        self.motor = motor

    # ── Fichas ──────────────────────────────────────────────────────────────

    def fichas(self) -> list[Ficha]:
        with self.motor.connect() as c:
            return [_ficha(f) for f in c.execute(select(tf).order_by(func.lower(tf.c.nombre)))]

    def ficha(self, id: int) -> Ficha | None:
        with self.motor.connect() as c:
            f = c.execute(select(tf).where(tf.c.id == id)).first()
        return _ficha(f) if f else None

    def crear_ficha(self, x: Ficha, origen: str = "persona", motivo: str | None = None) -> Ficha:
        with self.motor.begin() as c:
            id = self._crear(c, x, origen, motivo, None)
        f = self.ficha(id)
        assert f is not None
        return f

    def editar_ficha(
        self, id: int, x: Ficha, origen: str = "persona", motivo: str | None = None
    ) -> Ficha | None:
        with self.motor.begin() as c:
            if not self._editar(c, id, x, origen, motivo, None):
                return None
        return self.ficha(id)

    def borrar_ficha(self, id: int, origen: str = "persona", motivo: str | None = None) -> bool:
        with self.motor.begin() as c:
            antes = _foto(c, id)
            if antes is None:
                return False
            antes["relaciones"] = _relaciones_de(c, id)
            c.execute(delete(tf).where(tf.c.id == id))
            _anotar(c, "quitar", origen, motivo, None, id, antes["nombre"], antes, None)
            return True

    def aplicar_lote(
        self,
        crear: list[Ficha],
        editar: list[tuple[str, dict[str, Any]]],
        origen: str,
        motivo: str | None,
    ) -> tuple[str, list[Ficha], list[Ficha], list[str]]:
        """Todo o nada, en una transacción. editar: (nombre actual, campos a cambiar).
        Devuelve (lote, creadas, editadas, sin cambios)."""
        lote = str(uuid.uuid4())
        creadas: list[int] = []
        editadas: list[int] = []
        iguales: list[str] = []
        with self.motor.begin() as c:
            for x in crear:
                creadas.append(self._crear(c, x, origen, motivo, lote))
            for nombre, campos in editar:
                f = c.execute(select(tf).where(func.lower(tf.c.nombre) == nombre.strip().lower())).first()
                if f is None:
                    raise FichaNoExiste(nombre)
                actual = _ficha(f)
                nueva = replace(actual, **{k: v for k, v in campos.items() if k in CAMPOS_EDITABLES})
                if nueva == actual:
                    iguales.append(actual.nombre)
                    continue
                self._editar(c, f.id, nueva, origen, motivo, lote)
                editadas.append(f.id)
        return lote, self._por_ids(creadas), self._por_ids(editadas), iguales

    def _por_ids(self, ids: list[int]) -> list[Ficha]:
        if not ids:
            return []
        with self.motor.connect() as c:
            por_id = {f.id: _ficha(f) for f in c.execute(select(tf).where(tf.c.id.in_(ids)))}
        return [por_id[i] for i in ids if i in por_id]

    def _crear(self, c: Connection, x: Ficha, origen: str, motivo: str | None, lote: str | None) -> int:
        if c.execute(select(tf.c.id).where(func.lower(tf.c.nombre) == x.nombre.lower())).first():
            raise FichaRepetida(x.nombre)
        ahora = datetime.now(UTC)
        q = insert(tf).values(**_valores(x), creada_en=ahora, actualizada_en=ahora)
        id = int(c.execute(q.returning(tf.c.id)).scalar_one())
        _anotar(c, "crear", origen, motivo, lote, id, x.nombre, None, _foto(c, id))
        return id

    def _editar(
        self, c: Connection, id: int, x: Ficha, origen: str, motivo: str | None, lote: str | None
    ) -> bool:
        otra = c.execute(
            select(tf.c.id).where(func.lower(tf.c.nombre) == x.nombre.lower(), tf.c.id != id)
        ).first()
        if otra:
            raise FichaRepetida(x.nombre)
        antes = _foto(c, id)
        if antes is None:
            return False
        c.execute(update(tf).where(tf.c.id == id).values(**_valores(x), actualizada_en=datetime.now(UTC)))
        despues = _foto(c, id)
        if despues != antes:
            _anotar(c, "editar", origen, motivo, lote, id, x.nombre, antes, despues)
        return True

    # ── Historial y revertir (ficha-skills.md, F8) ──────────────────────────

    def cambios(
        self, origen: str | None = None, limite: int = 50, revertidos: bool = False
    ) -> list[dict[str, Any]]:
        q = select(tc)
        if origen:
            q = q.where(tc.c.origen == origen)
        if not revertidos:
            q = q.where(tc.c.revertido_en.is_(None))
        with self.motor.connect() as c:
            return [_cambio(f) for f in c.execute(q.order_by(tc.c.id.desc()).limit(limite))]

    def revertir(
        self, ids: list[int] | None = None, lote: str | None = None
    ) -> tuple[list[int], list[dict[str, Any]]]:
        """Deshace los cambios, del más nuevo al más viejo. Un cambio cuya ficha se tocó después no se
        pisa: queda en conflictos, para que la persona lo resuelva a mano."""
        q = select(tc).where(tc.c.revertido_en.is_(None))
        if ids is not None:
            q = q.where(tc.c.id.in_(ids))
        if lote is not None:
            q = q.where(tc.c.lote == lote)
        hechos: list[int] = []
        conflictos: list[dict[str, Any]] = []
        with self.motor.begin() as c:
            for f in c.execute(q.order_by(tc.c.id.desc())).all():
                problema = _deshacer(c, f)
                if problema:
                    conflictos.append({"id": f.id, "ficha": f.ficha, "mensaje": problema})
                    continue
                c.execute(update(tc).where(tc.c.id == f.id).values(revertido_en=datetime.now(UTC)))
                hechos.append(f.id)
        return hechos, conflictos

    def reemplazar_anos(self, anos: dict[str, float], fichas: dict[str, Ficha]) -> None:
        """Deja exactamente esas herramientas con esos años; conserva lo demás de las que siguen."""
        ahora = datetime.now(UTC)
        with self.motor.begin() as c:
            actuales = {f.nombre: f.id for f in c.execute(select(tf.c.nombre, tf.c.id))}
            for nombre, id in actuales.items():
                if nombre not in anos:
                    c.execute(delete(tf).where(tf.c.id == id))
            for nombre, a in anos.items():
                if nombre in actuales:
                    c.execute(
                        update(tf).where(tf.c.id == actuales[nombre]).values(anos=a, actualizada_en=ahora)
                    )
                else:
                    base = fichas.get(nombre) or Ficha(nombre, a)
                    v = _valores(base) | {"nombre": nombre[:80], "anos": a}
                    c.execute(insert(tf).values(**v, creada_en=ahora, actualizada_en=ahora))

    def anos_totales(self) -> float:
        with self.motor.connect() as c:
            f = c.execute(select(tp.c.anos_totales).where(tp.c.id == 1)).first()
        return f.anos_totales if f else 0

    def fijar_anos_totales(self, anos: float) -> None:
        ahora = datetime.now(UTC)
        q = insert(tp).values(id=1, herramientas={}, anos_totales=anos, actualizado_en=ahora)
        with self.motor.begin() as c:
            c.execute(
                q.on_conflict_do_update(
                    index_elements=["id"], set_={"anos_totales": anos, "actualizado_en": ahora}
                )
            )

    # ── Relaciones ──────────────────────────────────────────────────────────

    def _select_relaciones(self) -> Any:
        return select(tr, tf.c.nombre).join(tf, tf.c.id == tr.c.ficha_id)

    def relaciones(self, estado: str | None = None) -> list[Relacion]:
        q = self._select_relaciones()
        if estado:
            q = q.where(tr.c.estado == estado)
        with self.motor.connect() as c:
            return [_relacion(f) for f in c.execute(q.order_by(tr.c.id))]

    def relacion(self, id: int) -> Relacion | None:
        with self.motor.connect() as c:
            f = c.execute(self._select_relaciones().where(tr.c.id == id)).first()
        return _relacion(f) if f else None

    def relaciones_de_termino(self, termino: str) -> list[Relacion]:
        with self.motor.connect() as c:
            return [_relacion(f) for f in c.execute(self._select_relaciones().where(tr.c.termino == termino))]

    def guardar_relacion(self, r: Relacion, motivo: str | None = None) -> Relacion | None:
        """Crea o reemplaza la relación de ese término con esa ficha. None si la ficha no existe."""
        ahora = datetime.now(UTC)
        with self.motor.begin() as c:
            ficha_id = c.execute(select(tf.c.id).where(tf.c.nombre == r.ficha)).scalar()
            if ficha_id is None:
                return None
            v = {
                "termino": r.termino[:200],
                "ficha_id": ficha_id,
                "tipo": r.tipo,
                "certeza": r.certeza,
                "origen": r.origen,
                "estado": r.estado,
                "aplicada_sola": r.aplicada_sola,
                "motivo": (motivo or None) and motivo[:300],
                "decidida_en": ahora if r.estado != "propuesta" else None,
            }
            id = c.execute(
                insert(tr)
                .values(**v, creada_en=ahora)
                .on_conflict_do_update(constraint="relacion_termino_ficha_uq", set_=v)
                .returning(tr.c.id)
            ).scalar_one()
        return self.relacion(id)

    def decidir(
        self, id: int, estado: str, tipo: str | None = None, motivo: str | None = None
    ) -> Relacion | None:
        v: dict[str, Any] = {"estado": estado, "decidida_en": datetime.now(UTC), "aplicada_sola": False}
        if tipo:
            v["tipo"] = tipo
        if motivo:
            v["motivo"] = motivo[:300]
        if estado == "confirmada":
            v["origen"] = "persona"
            v["certeza"] = 1.0
        with self.motor.begin() as c:
            n = c.execute(update(tr).where(tr.c.id == id).values(**v)).rowcount
        return self.relacion(id) if n else None

    def aplicadas_solas(self, desde: datetime | None = None) -> list[Relacion]:
        q = self._select_relaciones().where(tr.c.aplicada_sola.is_(True), tr.c.estado == "confirmada")
        if desde:
            q = q.where(tr.c.decidida_en >= desde)
        with self.motor.connect() as c:
            return [_relacion(f) for f in c.execute(q.order_by(tr.c.decidida_en.desc()))]

    # ── Términos ────────────────────────────────────────────────────────────

    def registrar_terminos(self, conteo: dict[str, tuple[str, int]]) -> None:
        """clave → (texto, apariciones). Reemplaza el conteo: se calcula sobre todos los avisos."""
        if not conteo:
            return
        ahora = datetime.now(UTC)
        filas = [
            {"clave": k[:200], "texto": t[:200], "apariciones": n, "visto_en": ahora}
            for k, (t, n) in conteo.items()
        ]
        q = insert(tt).values(filas)
        with self.motor.begin() as c:
            c.execute(
                q.on_conflict_do_update(
                    index_elements=["clave"],
                    set_={"apariciones": q.excluded.apariciones, "texto": q.excluded.texto},
                )
            )

    def terminos(self) -> dict[str, tuple[str, int]]:
        with self.motor.connect() as c:
            return {f.clave: (f.texto, f.apariciones) for f in c.execute(select(tt))}

    def marcar_clasificados(self, claves: list[str]) -> None:
        if not claves:
            return
        with self.motor.begin() as c:
            c.execute(update(tt).where(tt.c.clave.in_(claves)).values(clasificado_en=datetime.now(UTC)))

    def terminos_clasificados(self) -> set[str]:
        with self.motor.connect() as c:
            return {f.clave for f in c.execute(select(tt.c.clave).where(tt.c.clasificado_en.is_not(None)))}

    def terminos_decididos(self) -> set[str]:
        with self.motor.connect() as c:
            return {f.termino for f in c.execute(select(tr.c.termino).distinct())}
