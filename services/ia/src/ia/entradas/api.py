"""API de IA (FastAPI): Conexiones, Avisos y Preguntar. Escucha solo en 127.0.0.1 (ADR 0010 y 0019)."""

from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from openai import OpenAI
from pydantic import BaseModel, Field, model_validator

from ia.aplicacion.casos.stack import contar_terminos, impacto, rojos
from ia.aplicacion.puertos import (
    AvisoGuardado,
    ConsultaDeEstado,
    Credenciales,
    ErrorDeModelo,
    FiltrosDeAvisos,
    NucleoNoDisponible,
    TipoDeCredencial,
    estado_de,
)
from ia.dominio.arriendo import PropuestaDePropiedad
from ia.dominio.aviso import Aviso, AvisoInvalido
from ia.dominio.calce import (
    CERTEZA_PARA_APLICAR_SOLA,
    DOMINIOS,
    NIVELES,
    PESO_NIVEL,
    PESO_PARECIDO,
    Ficha,
    Perfil,
    Relacion,
    clave_de_termino,
)
from ia.dominio.whatsapp import ChatInvalido, autores, leer_chat
from ia.entradas.servicios import Servicios
from ia.infraestructura.config import Config, cargar_config
from ia.infraestructura.imap import LectorImap
from ia.infraestructura.llavero import Llavero
from ia.infraestructura.postgres.avisos import detalle_a_json
from ia.infraestructura.postgres.correos import RepositorioPostgresDeCorreos
from ia.infraestructura.postgres.motor import crear_motor
from ia.infraestructura.postgres.stack import FichaNoExiste, FichaRepetida
from ia.infraestructura.verificador import VerificadorDeTokens

HOSTS = {"127.0.0.1", "localhost"}

Plataforma = Literal[
    "linkedin", "trabajando", "getonboard", "computrabajo", "chiletrabajos", "indeed", "sitio_empresa", "otra"
]


class AvisoPegado(BaseModel):
    url: str = Field(max_length=2000)
    titulo: str = Field(min_length=1, max_length=300)
    empresa: str = Field(min_length=1, max_length=200)
    texto: str = Field(min_length=20, max_length=20000)
    plataforma: Plataforma = "otra"
    modalidad: Literal["remoto", "hibrido", "presencial", "no_indica"] = "no_indica"
    stack: list[str] = Field(default_factory=list, max_length=40)


class Busqueda(BaseModel):
    consulta: str = Field(min_length=2, max_length=100)
    maximo: int = Field(default=40, ge=1, le=100)


class Vinculo(BaseModel):
    postulacionId: str = Field(min_length=1, max_length=36)


class PerfilEntrada(BaseModel):
    herramientas: dict[str, float] = Field(max_length=200)
    anosTotales: float = Field(ge=0, le=60)


Proyectos = list[Annotated[str, Field(min_length=1, max_length=60, pattern=r"\S")]]


class FichaDatos(BaseModel):
    nombre: str = Field(min_length=1, max_length=80)
    anos: float = Field(ge=0, le=60)
    tipo: Literal["herramienta", "practica"] = "herramienta"
    nivel: Literal["produccion", "personal", "curso"] | None = None
    # Informativo (FS-D24): lo escribe la persona; no cambia el calce.
    dominio: Literal["basico", "intermedio", "avanzado"] | None = None
    proyectos: Proyectos = Field(default_factory=list, max_length=20)
    descripcion: str = Field("", max_length=2000)


def _con_motivo_si_es_ia(origen: str, motivo: str | None) -> None:
    # Lo que escribe una IA lleva su motivo: así la persona entiende el cambio antes de revertirlo (FS-D25).
    if origen == "ia" and not (motivo or "").strip():
        raise ValueError("Un cambio con origen ia necesita motivo")


class Autoria(BaseModel):
    # persona: la consola. ia: una IA por MCP, solo con lo que la persona pidió o aprobó (FS-D25).
    origen: Literal["persona", "ia"] = "persona"
    motivo: str | None = Field(None, max_length=300)

    @model_validator(mode="after")
    def _motivo(self) -> "Autoria":
        _con_motivo_si_es_ia(self.origen, self.motivo)
        return self


class FichaEntrada(FichaDatos, Autoria):
    pass


class EdicionDeFicha(BaseModel):
    """Una edición parcial: solo cambia lo que viene. nivel o dominio en null los borra."""

    ficha: str = Field(min_length=1, max_length=80)
    nombre: str | None = Field(None, min_length=1, max_length=80)
    anos: float | None = Field(None, ge=0, le=60)
    tipo: Literal["herramienta", "practica"] | None = None
    nivel: Literal["produccion", "personal", "curso"] | None = None
    dominio: Literal["basico", "intermedio", "avanzado"] | None = None
    proyectos: Proyectos | None = Field(None, max_length=20)
    descripcion: str | None = Field(None, max_length=2000)

    @model_validator(mode="after")
    def _algo(self) -> "EdicionDeFicha":
        no_nulos = {"nombre", "anos", "tipo", "proyectos", "descripcion"}
        for k in self.model_fields_set & no_nulos:
            if getattr(self, k) is None:
                raise ValueError(f"{k} no puede ser null")
        if not self.model_fields_set - {"ficha"}:
            raise ValueError(f"Nada que cambiar en {self.ficha}")
        return self

    def campos(self) -> dict[str, Any]:
        v: dict[str, Any] = {k: getattr(self, k) for k in self.model_fields_set if k != "ficha"}
        if "nombre" in v:
            v["nombre"] = v["nombre"].strip()
        if "descripcion" in v:
            v["descripcion"] = v["descripcion"].strip()
        if "proyectos" in v:
            v["proyectos"] = tuple(dict.fromkeys(p.strip() for p in v["proyectos"] if p.strip()))
        return v


class LoteDeFichas(Autoria):
    crear: list[FichaDatos] = Field(default_factory=list, max_length=100)
    editar: list[EdicionDeFicha] = Field(default_factory=list, max_length=200)

    @model_validator(mode="after")
    def _no_vacio(self) -> "LoteDeFichas":
        if not self.crear and not self.editar:
            raise ValueError("El lote viene vacío")
        return self


class RevertirEntrada(BaseModel):
    ids: list[int] | None = Field(None, min_length=1, max_length=200)
    lote: str | None = Field(None, min_length=1, max_length=36)

    @model_validator(mode="after")
    def _uno(self) -> "RevertirEntrada":
        if (self.ids is None) == (self.lote is None):
            raise ValueError("Indica ids o lote, uno de los dos")
        return self


class AnosTotalesEntrada(BaseModel):
    anosTotales: float = Field(ge=0, le=60)


class RelacionEntrada(BaseModel):
    termino: str = Field(min_length=1, max_length=200)
    ficha: str = Field(min_length=1, max_length=80)
    tipo: Literal["mismo", "parecido", "cubre"]
    # persona: la confirma quien la escribe. ia: una propuesta (Claude por MCP); se aplica sola solo un
    # «mismo» con certeza 0,9 o más (FS-D7).
    origen: Literal["persona", "ia"] = "persona"
    certeza: float = Field(1.0, ge=0, le=1)
    motivo: str | None = Field(None, max_length=300)


class DecisionEntrada(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=200)
    accion: Literal["confirmar", "descartar"]
    tipo: Literal["mismo", "parecido", "cubre"] | None = None
    motivo: str | None = Field(None, max_length=300)


class ClasificarEntrada(BaseModel):
    estimar: bool = True


class PreguntaEntrada(BaseModel):
    pregunta: str = Field(min_length=3, max_length=500)


class ChatEntrada(BaseModel):
    chat: str = Field(min_length=1, max_length=5_000_000)


class ExtraerEntrada(BaseModel):
    """Un texto pegado, o un chat exportado de WhatsApp con quién eres tú en él."""

    texto: str | None = Field(default=None, max_length=200_000)
    chat: str | None = Field(default=None, max_length=5_000_000)
    yo: str | None = Field(default=None, max_length=200)


def vista_propuesta(p: PropuestaDePropiedad) -> dict[str, Any]:
    c = p.contacto
    return {
        "titulo": p.titulo,
        "tipo": p.tipo,
        "direccion": p.direccion,
        "comuna": p.comuna,
        "precio": {"monto": p.precio.monto, "moneda": p.precio.moneda} if p.precio else None,
        "gastosComunes": p.gastos_comunes,
        "dormitorios": p.dormitorios,
        "banos": p.banos,
        "m2": p.m2,
        "estacionamientos": p.estacionamientos,
        "mascotas": p.mascotas,
        "amoblado": p.amoblado,
        "url": p.url,
        "requisitos": {"rentaVeces": p.renta_veces, "aval": p.aval, "mesesGarantia": p.meses_garantia},
        "estadoSugerido": p.estado_sugerido,
        "contacto": {"nombre": c.nombre, "telefono": c.telefono, "correo": c.correo, "rol": c.rol}
        if c
        else None,
        "nota": p.nota,
        "mensajes": list(p.mensajes),
    }


class CredencialCorreo(BaseModel):
    usuario: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=320)
    clave: str = Field(min_length=16, max_length=64)


class CredencialOpenAI(BaseModel):
    llave: str = Field(pattern=r"^sk-", min_length=20, max_length=300)


def enmascarar(correo: str) -> str:
    nombre, _, dominio = correo.partition("@")
    return f"{nombre[:2]}{'•' * max(len(nombre) - 2, 1)}@{dominio}"


def _probar_correo(usuario: str, clave: str) -> str | None:
    """Abre la carpeta en solo lectura y la cierra: no marca nada."""
    lector = LectorImap(usuario, clave)
    try:
        lector.uidvalidity()
        return None
    except Exception as e:
        return f"Gmail no aceptó el correo y la contraseña de aplicación ({type(e).__name__})"
    finally:
        lector.cerrar()


def _probar_openai(llave: str) -> str | None:
    try:
        OpenAI(api_key=llave, timeout=20, max_retries=0).models.list()
        return None
    except Exception as e:
        return f"OpenAI no aceptó la llave ({type(e).__name__})"


def vista_ficha(f: Ficha) -> dict[str, Any]:
    return {
        "id": f.id,
        "nombre": f.nombre,
        "anos": f.anos,
        "tipo": f.tipo,
        "nivel": f.nivel,
        "dominio": f.dominio,
        "proyectos": list(f.proyectos),
        "descripcion": f.descripcion,
        "deducida": f.deducida,
    }


def vista_relacion(r: Relacion, impacto: int | None = None) -> dict[str, Any]:
    v: dict[str, Any] = {
        "id": r.id,
        "termino": r.termino,
        "ficha": r.ficha,
        "tipo": r.tipo,
        "certeza": r.certeza,
        "origen": r.origen,
        "estado": r.estado,
        "aplicadaSola": r.aplicada_sola,
    }
    if impacto is not None:
        v["impacto"] = impacto
    return v


def vista_aviso(g: AvisoGuardado, detalle: bool = False) -> dict[str, Any]:
    a = g.aviso
    v: dict[str, Any] = {
        "id": g.id,
        "url": a.url,
        "titulo": a.titulo,
        "empresa": a.empresa,
        "plataforma": a.plataforma,
        "modalidad": a.modalidad,
        "ubicacion": a.ubicacion,
        "origen": a.origen,
        "cita": a.cita,
        "stack": list(a.stack),
        "sueldo": a.sueldo,
        "publicadoEn": a.publicado_en.isoformat() if a.publicado_en else None,
        "analizado": g.requisitos is not None,
        "calce": g.calce.puntaje if g.calce else None,
        "brechas": list(g.calce.brechas) if g.calce else [],
        "postulacionId": g.postulacion_id,
    }
    if detalle:
        v["detalle"] = [detalle_a_json(d) for d in g.calce.detalle] if g.calce else []
        v["texto"] = a.texto
        v["cumple"] = list(g.calce.cumple) if g.calce else []
        v["requisitos"] = [
            {"nombre": r.nombre, "obligatorio": r.obligatorio, "anos": r.anos, "cita": r.cita}
            for r in (g.requisitos or ())
        ]
    return v


def crear_app(
    config: Config | None = None,
    verificador: VerificadorDeTokens | None = None,
    estado: ConsultaDeEstado | None = None,
    credenciales: Credenciales | None = None,
    servicios: Servicios | None = None,
    probar_correo: Callable[[str, str], str | None] | None = None,
    probar_openai: Callable[[str], str | None] | None = None,
) -> FastAPI:
    cfg = config or cargar_config()
    ver = verificador or VerificadorDeTokens(cfg.nucleo_url)
    consulta = estado or RepositorioPostgresDeCorreos(crear_motor(cfg.ia_database_url))
    llavero = credenciales or Llavero()
    _s: list[Servicios] = [servicios] if servicios else []

    def srv() -> Servicios:
        if not _s:
            _s.append(Servicios(cfg, llavero))
        return _s[0]

    app = FastAPI(
        title="Brecha · servicio con IA", version="1", docs_url="/docs", openapi_url="/openapi.json"
    )

    # En desarrollo la consola se abre como localhost o 127.0.0.1; en la app, el origen es el núcleo.
    origenes = {cfg.consola_origen, cfg.consola_origen.replace("localhost", "127.0.0.1"), cfg.nucleo_url}

    @app.middleware("http")
    async def host_y_origen(
        peticion: Request, siguiente: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        host = (peticion.headers.get("host") or "").rsplit(":", 1)[0].lower()
        if host not in HOSTS:
            return JSONResponse({"codigo": "NO_AUTENTICADO", "mensaje": "Host no permitido"}, status_code=401)
        origen = peticion.headers.get("origin")
        if origen is not None and origen not in origenes:
            return JSONResponse(
                {"codigo": "NO_AUTENTICADO", "mensaje": "Origen no permitido"}, status_code=401
            )
        return await siguiente(peticion)

    @app.exception_handler(RequestValidationError)
    async def error_de_validacion(_: Request, e: RequestValidationError) -> JSONResponse:
        """Mismo formato que el núcleo: {codigo, mensaje, campo}."""
        primero = e.errors()[0] if e.errors() else {}
        campo = ".".join(str(x) for x in primero.get("loc", ())[1:]) or None
        return JSONResponse(
            {"codigo": "VALIDACION", "mensaje": str(primero.get("msg", "Datos inválidos")), "campo": campo},
            status_code=400,
        )

    @app.exception_handler(HTTPException)
    async def error_http(_: Request, e: HTTPException) -> JSONResponse:
        return JSONResponse(
            e.detail if isinstance(e.detail, dict) else {"codigo": "ERROR_INTERNO"}, status_code=e.status_code
        )

    def con_token(authorization: Annotated[str | None, Header()] = None) -> str:
        token = authorization[7:].strip() if authorization and authorization.startswith("Bearer ") else None
        tipo = ver.tipo(token)
        if tipo is None:
            raise HTTPException(401, {"codigo": "NO_AUTENTICADO", "mensaje": "Hace falta un token válido"})
        return tipo

    @app.get("/api/ia/salud")
    def salud() -> dict[str, bool]:
        return {"ok": True}

    @app.get("/api/ia/conexiones")
    def conexiones(_: Annotated[str, Depends(con_token)]) -> dict[str, Any]:
        ahora = datetime.now(UTC)
        e = consulta.estado(ahora.replace(day=1, hour=0, minute=0, second=0, microsecond=0))
        cred = estado_de(llavero)
        return {
            "correo": {
                "configurado": cred.correo,
                "ultimaRevision": e.ultima_revision.isoformat() if e.ultima_revision else None,
                "ultimoError": e.ultimo_error_correo,
                "cadaMinutos": cfg.vigia_minutos,
            },
            "ia": {
                "proveedor": "openai",
                "configurado": cred.openai,
                "modelo": cfg.openai_modelo,
                "ultimoError": e.ultimo_error_ia,
                "enCola": e.en_cola,
                "clasificados": e.clasificados,
                "gastoMesUsd": round(e.gasto_mes_usd, 6),
                "llamadasMes": e.llamadas_mes,
            },
            "salida": [
                "Solo los correos que pasan el filtro: un fragmento de hasta 4.000 caracteres va a OpenAI, "
                "con el dominio del remitente y nunca su dirección.",
                "El resto del correo no sale de tu máquina.",
                "El texto de cada aviso va a OpenAI una vez, para sacar sus requisitos y su vector.",
                "Tus preguntas en Preguntar van a OpenAI junto con los 8 avisos más cercanos.",
                "Tu perfil y tus postulaciones no salen: el calce se calcula en tu máquina.",
                "Las búsquedas de Get on Board van a su API pública (solo el texto que buscas).",
            ],
        }

    # ── Credenciales desde Ajustes (F3): se prueban antes de guardarlas y nunca se devuelven ──

    def solo_la_persona(tipo: Annotated[str, Depends(con_token)]) -> str:
        if tipo in {"mcp", "servicio"}:
            raise HTTPException(
                403, {"codigo": "PROHIBIDO", "mensaje": "Las credenciales solo se cambian desde la consola"}
            )
        return tipo

    @app.get("/api/ia/credenciales")
    def ver_credenciales(_: Annotated[str, Depends(con_token)]) -> dict[str, Any]:
        usuario = llavero.obtener(TipoDeCredencial.CORREO_USUARIO)
        e = estado_de(llavero)
        return {
            "correo": {"configurado": e.correo, "usuario": enmascarar(usuario) if usuario else None},
            "openai": {"configurado": e.openai},
        }

    @app.put("/api/ia/credenciales/correo")
    def guardar_correo(
        cuerpo: CredencialCorreo, _: Annotated[str, Depends(solo_la_persona)]
    ) -> dict[str, Any]:
        usuario = cuerpo.usuario.strip().lower()
        clave = cuerpo.clave.replace(" ", "")
        error = (probar_correo or _probar_correo)(usuario, clave)
        if error:
            raise HTTPException(400, {"codigo": "CREDENCIAL_INVALIDA", "mensaje": error, "campo": "clave"})
        llavero.guardar(TipoDeCredencial.CORREO_USUARIO, usuario)
        llavero.guardar(TipoDeCredencial.CORREO_CLAVE, clave)
        return {"configurado": True, "usuario": enmascarar(usuario)}

    @app.put("/api/ia/credenciales/openai")
    def guardar_openai(
        cuerpo: CredencialOpenAI, _: Annotated[str, Depends(solo_la_persona)]
    ) -> dict[str, Any]:
        llave = cuerpo.llave.strip()
        error = (probar_openai or _probar_openai)(llave)
        if error:
            raise HTTPException(400, {"codigo": "CREDENCIAL_INVALIDA", "mensaje": error, "campo": "llave"})
        llavero.guardar(TipoDeCredencial.OPENAI, llave)
        return {"configurado": True}

    @app.delete("/api/ia/credenciales/{tipo}", status_code=204)
    def borrar_credencial(
        tipo: Literal["correo", "openai"], _: Annotated[str, Depends(solo_la_persona)]
    ) -> Response:
        tipos = (
            [TipoDeCredencial.CORREO_USUARIO, TipoDeCredencial.CORREO_CLAVE]
            if tipo == "correo"
            else [TipoDeCredencial.OPENAI]
        )
        for t in tipos:
            llavero.borrar(t)
        return Response(status_code=204)

    # ── Avisos, perfil y Preguntar (F2-09 a F2-12) ─────────────────────────────

    @app.get("/api/ia/avisos")
    def listar_avisos(
        _: Annotated[str, Depends(con_token)],
        texto: str | None = None,
        modalidad: str | None = None,
        plataforma: str | None = None,
        calceMinimo: Annotated[int | None, Query(ge=0, le=100)] = None,
        limite: Annotated[int, Query(ge=1, le=500)] = 200,
    ) -> dict[str, Any]:
        f = FiltrosDeAvisos(texto, modalidad, plataforma, calceMinimo, None, limite)
        s = srv()
        return {"items": [vista_aviso(g) for g in s.avisos.listar(f)], "conteo": s.avisos.contar()}

    @app.get("/api/ia/avisos/{id}")
    def ver_aviso(id: str, _: Annotated[str, Depends(con_token)]) -> dict[str, Any]:
        g = srv().avisos.por_id(id)
        if g is None:
            raise HTTPException(404, {"codigo": "NO_ENCONTRADO", "mensaje": "No existe ese aviso"})
        return vista_aviso(g, detalle=True)

    @app.post("/api/ia/avisos", status_code=201)
    def pegar_aviso(
        cuerpo: AvisoPegado, tareas: BackgroundTasks, _: Annotated[str, Depends(con_token)]
    ) -> dict[str, Any]:
        try:
            a = Aviso(
                url=cuerpo.url.strip(),
                titulo=cuerpo.titulo.strip(),
                empresa=cuerpo.empresa.strip(),
                plataforma=cuerpo.plataforma,
                modalidad=cuerpo.modalidad,
                origen="manual",
                texto=cuerpo.texto.strip(),
                stack=tuple(cuerpo.stack),
                cita="Pegado a mano",
            )
        except AvisoInvalido as e:
            raise HTTPException(400, {"codigo": "VALIDACION", "mensaje": str(e)}) from e
        s = srv()
        id, _nuevo = s.avisos.guardar(a)
        tareas.add_task(s.procesar_avisos)
        g = s.avisos.por_id(id)
        assert g is not None
        return vista_aviso(g, detalle=True)

    @app.post("/api/ia/avisos/buscar")
    def buscar_avisos(
        cuerpo: Busqueda, tareas: BackgroundTasks, _: Annotated[str, Depends(con_token)]
    ) -> dict[str, Any]:
        s = srv()
        r = s.buscar_getonboard([cuerpo.consulta.strip()], cuerpo.maximo)
        if r["nuevos"]:
            tareas.add_task(s.procesar_avisos)
        return r

    @app.post("/api/ia/avisos/procesar", status_code=202)
    def procesar_avisos(tareas: BackgroundTasks, _: Annotated[str, Depends(con_token)]) -> dict[str, bool]:
        """Trae del núcleo los avisos de las postulaciones nuevas (por ejemplo, recién importadas por CSV),
        los analiza y liga, sin esperar la vuelta del vigía (docs/diseno/csv.md §5)."""
        tareas.add_task(srv().procesar_avisos)
        return {"encolado": True}

    @app.post("/api/ia/avisos/{id}/vincular")
    def vincular_aviso(id: str, cuerpo: Vinculo, _: Annotated[str, Depends(con_token)]) -> dict[str, Any]:
        s = srv()
        g = s.avisos.por_id(id)
        if g is None:
            raise HTTPException(404, {"codigo": "NO_ENCONTRADO", "mensaje": "No existe ese aviso"})
        s.avisos.vincular(id, cuerpo.postulacionId)
        try:
            calce = g.calce.puntaje if g.calce else None
            s.nucleo().vincular_aviso(cuerpo.postulacionId, id, calce / 100 if calce is not None else None)
            s.avisos.marcar_vinculo_enviado(id, f"{cuerpo.postulacionId}:{calce}")
        except NucleoNoDisponible as e:
            raise HTTPException(503, {"codigo": "NUCLEO_NO_DISPONIBLE", "mensaje": str(e)}) from e
        g2 = s.avisos.por_id(id)
        assert g2 is not None
        return vista_aviso(g2, detalle=True)

    @app.get("/api/ia/perfil")
    def ver_perfil(_: Annotated[str, Depends(con_token)]) -> dict[str, Any]:
        p = srv().perfiles.perfil()
        return {"herramientas": p.herramientas if p else {}, "anosTotales": p.anos_totales if p else 0}

    @app.put("/api/ia/perfil")
    def guardar_perfil(cuerpo: PerfilEntrada, _: Annotated[str, Depends(con_token)]) -> dict[str, Any]:
        s = srv()
        herramientas = {k.strip()[:80]: v for k, v in cuerpo.herramientas.items() if k.strip()}
        s.perfiles.guardar(Perfil(herramientas, cuerpo.anosTotales))
        n = s.recalcular_calces()
        return {"herramientas": herramientas, "anosTotales": cuerpo.anosTotales, "recalculados": n}

    # ── Mi stack: fichas, relaciones y diccionario (docs/diseno/ficha-skills.md) ──

    def _no_encontrado(que: str) -> HTTPException:
        return HTTPException(404, {"codigo": "NO_ENCONTRADO", "mensaje": f"No existe esa {que}"})

    def _repetida(e: FichaRepetida) -> HTTPException:
        return HTTPException(409, {"codigo": "FICHA_REPETIDA", "mensaje": f"Ya hay una ficha llamada {e}"})

    def _ficha(cuerpo: FichaDatos) -> Ficha:
        proyectos = tuple(dict.fromkeys(p.strip() for p in cuerpo.proyectos if p.strip()))
        return Ficha(
            cuerpo.nombre.strip(),
            cuerpo.anos,
            cuerpo.tipo,
            cuerpo.nivel,
            proyectos,
            cuerpo.descripcion.strip(),
            deducida=False,  # la escribe o la confirma la persona
            dominio=cuerpo.dominio,
        )

    @app.get("/api/ia/stack")
    def ver_stack(_: Annotated[str, Depends(con_token)]) -> dict[str, Any]:
        s = srv()
        fichas = s.stack.fichas()
        return {
            "anosTotales": s.stack.anos_totales(),
            "fichas": [vista_ficha(f) for f in fichas],
            "proyectos": sorted({p for f in fichas for p in f.proyectos}, key=str.lower),
            "niveles": list(NIVELES),
            "dominios": list(DOMINIOS),
            "pesos": {
                "nivel": {k or "sinNivel": v for k, v in PESO_NIVEL.items()},
                "parecido": PESO_PARECIDO,
            },
            "certezaParaAplicarSola": CERTEZA_PARA_APLICAR_SOLA,
        }

    @app.put("/api/ia/stack/anos-totales")
    def fijar_anos_totales(
        cuerpo: AnosTotalesEntrada, _: Annotated[str, Depends(con_token)]
    ) -> dict[str, Any]:
        s = srv()
        s.stack.fijar_anos_totales(cuerpo.anosTotales)
        return {"anosTotales": cuerpo.anosTotales, "recalculados": s.recalcular_calces()}

    @app.post("/api/ia/stack/fichas", status_code=201)
    def crear_ficha(cuerpo: FichaEntrada, _: Annotated[str, Depends(con_token)]) -> dict[str, Any]:
        s = srv()
        try:
            f = s.stack.crear_ficha(_ficha(cuerpo), cuerpo.origen, cuerpo.motivo)
        except FichaRepetida as e:
            raise _repetida(e) from e
        return {"ficha": vista_ficha(f), "recalculados": s.recalcular_calces()}

    @app.put("/api/ia/stack/fichas/{id}")
    def editar_ficha(id: int, cuerpo: FichaEntrada, _: Annotated[str, Depends(con_token)]) -> dict[str, Any]:
        s = srv()
        try:
            f = s.stack.editar_ficha(id, _ficha(cuerpo), cuerpo.origen, cuerpo.motivo)
        except FichaRepetida as e:
            raise _repetida(e) from e
        if f is None:
            raise _no_encontrado("ficha")
        return {"ficha": vista_ficha(f), "recalculados": s.recalcular_calces()}

    @app.delete("/api/ia/stack/fichas/{id}")
    def borrar_ficha(
        id: int,
        _: Annotated[str, Depends(con_token)],
        origen: Literal["persona", "ia"] = "persona",
        motivo: Annotated[str | None, Query(max_length=300)] = None,
    ) -> dict[str, Any]:
        try:
            _con_motivo_si_es_ia(origen, motivo)
        except ValueError as e:
            raise HTTPException(400, {"codigo": "VALIDACION", "mensaje": str(e), "campo": "motivo"}) from e
        s = srv()
        if not s.stack.borrar_ficha(id, origen, motivo):
            raise _no_encontrado("ficha")
        return {"borrada": id, "recalculados": s.recalcular_calces()}

    @app.post("/api/ia/stack/fichas/lote")
    def lote_de_fichas(cuerpo: LoteDeFichas, _: Annotated[str, Depends(con_token)]) -> dict[str, Any]:
        """Crea y edita varias fichas de una vez, todo o nada, con un solo recálculo (ficha-skills.md, F8)."""
        s = srv()
        try:
            lote, creadas, editadas, iguales = s.stack.aplicar_lote(
                [_ficha(x) for x in cuerpo.crear],
                [(x.ficha, x.campos()) for x in cuerpo.editar],
                cuerpo.origen,
                cuerpo.motivo,
            )
        except FichaRepetida as e:
            raise _repetida(e) from e
        except FichaNoExiste as e:
            raise HTTPException(
                404, {"codigo": "NO_ENCONTRADO", "mensaje": f"No hay una ficha llamada {e}", "campo": "ficha"}
            ) from e
        hubo = bool(creadas or editadas)
        return {
            "lote": lote if hubo else None,
            "creadas": [vista_ficha(f) for f in creadas],
            "editadas": [vista_ficha(f) for f in editadas],
            "sinCambios": iguales,
            "recalculados": s.recalcular_calces() if hubo else 0,
        }

    @app.get("/api/ia/stack/cambios")
    def cambios_de_fichas(
        _: Annotated[str, Depends(con_token)],
        origen: Literal["persona", "ia"] | None = None,
        limite: Annotated[int, Query(ge=1, le=500)] = 50,
        revertidos: bool = False,
    ) -> dict[str, Any]:
        return {"items": srv().stack.cambios(origen, limite, revertidos)}

    @app.post("/api/ia/stack/cambios/revertir")
    def revertir_cambios(cuerpo: RevertirEntrada, _: Annotated[str, Depends(con_token)]) -> dict[str, Any]:
        s = srv()
        hechos, conflictos = s.stack.revertir(cuerpo.ids, cuerpo.lote)
        return {
            "revertidos": hechos,
            "conflictos": conflictos,
            "recalculados": s.recalcular_calces() if hechos else 0,
        }

    @app.get("/api/ia/stack/relaciones")
    def listar_relaciones(
        _: Annotated[str, Depends(con_token)],
        estado: Literal["propuesta", "confirmada", "descartada"] | None = None,
    ) -> dict[str, Any]:
        s = srv()
        rels = s.stack.relaciones(estado)
        imp = impacto(rels, s.avisos.analizados())
        items = [vista_relacion(r, imp.get(r.id or 0, 0)) for r in rels]
        if estado == "propuesta":
            items.sort(key=lambda x: (-x["impacto"], -x["certeza"]))
        return {"items": items}

    @app.post("/api/ia/stack/relaciones", status_code=201)
    def crear_relacion(cuerpo: RelacionEntrada, _: Annotated[str, Depends(con_token)]) -> dict[str, Any]:
        s = srv()
        clave = clave_de_termino(cuerpo.termino)
        if not clave:
            raise HTTPException(400, {"codigo": "VALIDACION", "mensaje": "El término quedó vacío"})
        if cuerpo.origen == "persona":
            r = Relacion(clave, cuerpo.ficha, cuerpo.tipo, 1.0, "persona", "confirmada")
        else:
            sola = cuerpo.tipo == "mismo" and cuerpo.certeza >= CERTEZA_PARA_APLICAR_SOLA
            previas = [x for x in s.stack.relaciones_de_termino(clave) if x.ficha == cuerpo.ficha]
            if previas and previas[0].estado != "propuesta":
                # La IA no pisa lo que la persona ya decidió (confirmada o descartada).
                return {"relacion": vista_relacion(previas[0]), "recalculados": 0, "yaDecidida": True}
            r = Relacion(
                clave,
                cuerpo.ficha,
                cuerpo.tipo,
                cuerpo.certeza,
                "ia",
                "confirmada" if sola else "propuesta",
                aplicada_sola=sola,
            )
        g = s.stack.guardar_relacion(r, cuerpo.motivo)
        if g is None:
            raise _no_encontrado("ficha")
        n = s.recalcular_calces() if g.estado == "confirmada" else 0
        return {"relacion": vista_relacion(g), "recalculados": n}

    @app.post("/api/ia/stack/relaciones/decidir")
    def decidir_relaciones(cuerpo: DecisionEntrada, _: Annotated[str, Depends(con_token)]) -> dict[str, Any]:
        s = srv()
        estado = "confirmada" if cuerpo.accion == "confirmar" else "descartada"
        hechas = [s.stack.decidir(i, estado, cuerpo.tipo, cuerpo.motivo) for i in cuerpo.ids]
        items = [vista_relacion(r) for r in hechas if r is not None]
        return {
            "items": items,
            "noEncontradas": len(cuerpo.ids) - len(items),
            "recalculados": s.recalcular_calces(),
        }

    @app.get("/api/ia/stack/aplicadas-solas")
    def aplicadas_solas(
        _: Annotated[str, Depends(con_token)], desde: datetime | None = None
    ) -> dict[str, Any]:
        return {"items": [vista_relacion(r) for r in srv().stack.aplicadas_solas(desde)]}

    @app.get("/api/ia/stack/terminos")
    def terminos_en_rojo(
        _: Annotated[str, Depends(con_token)], limite: Annotated[int, Query(ge=1, le=500)] = 100
    ) -> dict[str, Any]:
        """Lo que más sale en rojo en los avisos, con lo que ya se sabe de cada término."""
        s = srv()
        analizados = s.avisos.analizados()
        en_rojo = rojos(analizados)
        # El texto como lo escribió el aviso: lo registrado o, si aún no se registra, lo de los avisos.
        textos = {**contar_terminos(analizados), **s.stack.terminos()}
        estados: dict[str, set[str]] = {}
        for r in s.stack.relaciones(None):
            estados.setdefault(r.termino, set()).add(r.estado)
        clasificados = s.stack.terminos_clasificados()
        items = [
            {
                "termino": k,
                "texto": textos.get(k, (k, 0))[0],
                "avisosEnRojo": n,
                "propuestaPendiente": "propuesta" in estados.get(k, ()),
                "descartada": "descartada" in estados.get(k, ()),
                "revisadoPorIa": k in clasificados,
            }
            for k, n in en_rojo.most_common(limite)
        ]
        return {"items": items, "total": len(en_rojo)}

    @app.post("/api/ia/stack/clasificar")
    def clasificar_terminos(
        cuerpo: ClasificarEntrada, _: Annotated[str, Depends(con_token)]
    ) -> dict[str, Any]:
        """Con estimar (por defecto) dice cuántos términos y cuánto costaría; sin estimar, los clasifica."""
        s = srv()
        if not s.hay_modelo():
            raise HTTPException(503, {"codigo": "IA_NO_DISPONIBLE", "mensaje": "Falta la llave de OpenAI"})
        s.registrar_terminos()
        r = s.clasificar_terminos(estimar=cuerpo.estimar)
        return {
            "estimado": r.estimado,
            "terminos": r.terminos,
            "estimadoUsd": r.estimado_usd,
            "llamadas": r.llamadas,
            "propuestas": r.propuestas,
            "aplicadasSolas": [vista_relacion(a) for a in r.aplicadas_solas],
            "costoUsd": r.costo_usd,
            "error": r.error,
        }

    @app.post("/api/ia/preguntas")
    def preguntar(cuerpo: PreguntaEntrada, _: Annotated[str, Depends(con_token)]) -> dict[str, Any]:
        s = srv()
        if not s.hay_modelo():
            raise HTTPException(503, {"codigo": "IA_NO_DISPONIBLE", "mensaje": "Falta la llave de OpenAI"})
        r = s.preguntar(cuerpo.pregunta.strip())
        if r.error:
            raise HTTPException(503, {"codigo": "IA_NO_DISPONIBLE", "mensaje": r.error})
        return {
            "respuesta": r.respuesta.texto,
            "citados": [vista_aviso(g) for g in r.avisos],
            "descartados": len(r.respuesta.descartados),
            "costoUsd": r.costo_usd,
        }

    # ── Arriendos (docs/diseno/arriendos.md §7, A5) ─────────────────────────────

    @app.post("/api/ia/arriendos/chat")
    def leer_chat_arriendo(cuerpo: ChatEntrada, _: Annotated[str, Depends(con_token)]) -> dict[str, Any]:
        """Lee un chat exportado sin IA: quiénes hablan, para que la persona diga cuál es ella."""
        try:
            mensajes = leer_chat(cuerpo.chat)
            quienes = autores(mensajes)
        except ChatInvalido as e:
            raise HTTPException(400, {"codigo": "VALIDACION", "mensaje": str(e), "campo": "chat"}) from e
        return {
            "autores": quienes,
            "mensajes": len(mensajes),
            "desde": mensajes[0].fecha.isoformat(),
            "hasta": mensajes[-1].fecha.isoformat(),
        }

    @app.post("/api/ia/arriendos/extraer")
    def extraer_arriendo(cuerpo: ExtraerEntrada, _: Annotated[str, Depends(con_token)]) -> dict[str, Any]:
        """Propiedades sacadas de un texto o de un chat. No guarda: la consola muestra una vista previa."""
        if not (cuerpo.texto or cuerpo.chat) or (cuerpo.texto and cuerpo.chat):
            raise HTTPException(
                400, {"codigo": "VALIDACION", "mensaje": "Manda un texto o un chat", "campo": "texto"}
            )
        s = srv()
        if not s.hay_modelo():
            raise HTTPException(503, {"codigo": "IA_NO_DISPONIBLE", "mensaje": "Falta la llave de OpenAI"})
        try:
            ex = s.extraer_arriendos()
            r = ex.desde_chat(cuerpo.chat, cuerpo.yo) if cuerpo.chat else ex.desde_texto(cuerpo.texto or "")
        except ChatInvalido as e:
            raise HTTPException(400, {"codigo": "VALIDACION", "mensaje": str(e), "campo": "chat"}) from e
        except ErrorDeModelo as e:
            raise HTTPException(503, {"codigo": "IA_NO_DISPONIBLE", "mensaje": f"{e.tipo}: {e}"}) from e
        return {
            "propuestas": [vista_propuesta(p) for p in r.propuestas],
            "mensajes": [
                {
                    "indice": m.indice,
                    "fecha": m.fecha.isoformat(),
                    "autor": m.autor,
                    "texto": m.texto,
                    "tuyo": bool(r.yo) and m.autor == r.yo,
                }
                for m in r.mensajes
            ],
            "recortado": r.recortado,
            "costoUsd": r.costo_usd,
        }

    @app.post("/api/ia/arriendos/preguntas")
    def preguntar_arriendos(cuerpo: PreguntaEntrada, _: Annotated[str, Depends(con_token)]) -> dict[str, Any]:
        s = srv()
        if not s.hay_modelo():
            raise HTTPException(503, {"codigo": "IA_NO_DISPONIBLE", "mensaje": "Falta la llave de OpenAI"})
        try:
            r = s.preguntar_arriendos(cuerpo.pregunta.strip())
        except (ErrorDeModelo, NucleoNoDisponible) as e:
            raise HTTPException(503, {"codigo": "IA_NO_DISPONIBLE", "mensaje": str(e)[:300]}) from e
        return {
            "respuesta": r.texto,
            "citados": r.citados,
            "descartados": r.descartados,
            "costoUsd": r.costo_usd,
        }

    return app


app = crear_app() if __name__ != "__main__" else None
