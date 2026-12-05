"""Raíz de composición: arma los casos de uso con sus adaptadores (vigía, API y línea de comandos)."""

from datetime import UTC, datetime
from functools import cached_property
from typing import Any

from sqlalchemy import Engine, text

from ia.aplicacion.casos.arriendos import ExtraerArriendos, PreguntarArriendos, RespuestaDeArriendos
from ia.aplicacion.casos.avisos import (
    AnalizarAvisos,
    AnalizarSinModelo,
    BuscarAvisos,
    IndexarAvisos,
    Preguntar,
    RecalcularCalces,
    ResultadoDePregunta,
    TraerAvisosDelNucleo,
    VincularConPostulaciones,
)
from ia.aplicacion.casos.stack import (
    MAXIMO_AUTOMATICO,
    ClasificarTerminos,
    ResultadoDeClasificacion,
    contar_terminos,
)
from ia.aplicacion.puertos import (
    Credenciales,
    EnlaceConNucleo,
    FuenteDeAvisos,
    NucleoNoDisponible,
    TipoDeCredencial,
)
from ia.infraestructura.config import Config
from ia.infraestructura.getonboard import GetOnBoard
from ia.infraestructura.nucleo_http import NucleoHttp, leer_token
from ia.infraestructura.openai_modelo import ModeloOpenAI
from ia.infraestructura.postgres.avisos import RepositorioPostgresDeAvisos, RepositorioPostgresDePerfil
from ia.infraestructura.postgres.correos import TrazasPostgres
from ia.infraestructura.postgres.motor import crear_motor
from ia.infraestructura.postgres.stack import RepositorioPostgresDeStack

CANDADO_AVISOS = 0x42524543  # «BREC»


def ahora() -> datetime:
    return datetime.now(UTC)


class Servicios:
    def __init__(
        self,
        cfg: Config,
        credenciales: Credenciales,
        motor: Engine | None = None,
        modelo: Any = None,
        fuente: FuenteDeAvisos | None = None,
        nucleo: EnlaceConNucleo | None = None,
    ) -> None:
        """`modelo`, `fuente` y `nucleo` reemplazan a OpenAI, Get on Board y el núcleo en las pruebas."""
        self.cfg = cfg
        self.credenciales = credenciales
        self._motor = motor
        self._modelo = modelo
        self._fuente = fuente
        self._nucleo = nucleo

    @cached_property
    def motor(self) -> Engine:
        return self._motor or crear_motor(self.cfg.ia_database_url)

    @cached_property
    def avisos(self) -> RepositorioPostgresDeAvisos:
        return RepositorioPostgresDeAvisos(self.motor)

    @cached_property
    def perfiles(self) -> RepositorioPostgresDePerfil:
        return RepositorioPostgresDePerfil(self.motor)

    @cached_property
    def stack(self) -> RepositorioPostgresDeStack:
        return RepositorioPostgresDeStack(self.motor)

    @cached_property
    def trazas(self) -> TrazasPostgres:
        return TrazasPostgres(self.motor)

    @property
    def precios(self) -> tuple[float, float]:
        return (self.cfg.openai_precio_entrada, self.cfg.openai_precio_salida)

    def hay_modelo(self) -> bool:
        return self._modelo is not None or bool(self.credenciales.obtener(TipoDeCredencial.OPENAI))

    def modelo(self) -> Any:
        if self._modelo is not None:
            return self._modelo
        return ModeloOpenAI(
            self.credenciales.obtener(TipoDeCredencial.OPENAI) or "",
            self.cfg.openai_modelo,
            modelo_embeddings=self.cfg.openai_modelo_embeddings,
        )

    def nucleo(self) -> EnlaceConNucleo:
        return self._nucleo if self._nucleo is not None else self.nucleo_http()

    def nucleo_http(self) -> NucleoHttp:
        return NucleoHttp(self.cfg.nucleo_url, leer_token(self.cfg.carpeta_instancia))

    def buscar_getonboard(self, consultas: list[str], maximo: int = 40) -> dict[str, Any]:
        r = BuscarAvisos(self._fuente or GetOnBoard(), self.avisos).ejecutar(consultas, maximo)
        return {"encontrados": r.encontrados, "nuevos": r.nuevos, "error": r.error}

    def procesar_avisos(self) -> dict[str, Any]:
        """Analiza, calcula el calce, indexa y liga con las postulaciones lo que falte.

        Un candado de PostgreSQL evita que el vigía, la API y la línea de comandos procesen lo mismo a la vez
        (cada uno pagaría el mismo análisis).
        """
        with self.motor.connect() as candado:
            if not candado.execute(text("SELECT pg_try_advisory_lock(:k)"), {"k": CANDADO_AVISOS}).scalar():
                return {"ocupado": True}
            try:
                return self._procesar_avisos()
            finally:
                candado.execute(text("SELECT pg_advisory_unlock(:k)"), {"k": CANDADO_AVISOS})

    def _procesar_avisos(self) -> dict[str, Any]:
        salida: dict[str, Any] = {}
        t = TraerAvisosDelNucleo(self.avisos, self.nucleo()).ejecutar()
        salida["desdeNucleo"] = {"nuevos": t.nuevos, "invalidos": t.invalidos, "error": t.error}
        if not self.hay_modelo():
            s = AnalizarSinModelo(self.avisos, self.perfiles).ejecutar()
            salida["analisis"] = {"analizados": s.analizados, "sinPerfil": s.sin_perfil, "sinModelo": True}
        if self.hay_modelo():
            m = self.modelo()
            a = AnalizarAvisos(m, self.avisos, self.perfiles, self.trazas, ahora, self.precios).ejecutar()
            salida["analisis"] = {
                "analizados": a.analizados,
                "sinPerfil": a.sin_perfil,
                "fallidos": a.fallidos,
                "costoUsd": a.costo_usd,
                "error": a.error,
            }
            i = IndexarAvisos(
                m, self.avisos, self.trazas, ahora, self.cfg.openai_precio_embeddings
            ).ejecutar()
            salida["indexado"] = {"indexados": i.indexados, "costoUsd": i.costo_usd, "error": i.error}
        salida["stack"] = self._aprender_terminos()
        try:
            v = VincularConPostulaciones(self.avisos, self.nucleo()).ejecutar()
            salida["vinculos"] = {
                "vinculados": v.vinculados,
                "calcesEnviados": v.calces_enviados,
                "error": v.error,
            }
        except NucleoNoDisponible as e:
            salida["vinculos"] = {"vinculados": 0, "calcesEnviados": 0, "error": str(e)}
        return salida

    def recalcular_calces(self) -> int:
        return RecalcularCalces(self.avisos, self.perfiles).ejecutar()

    # ── Ficha por skill (docs/diseno/ficha-skills.md §6) ────────────────────────

    def registrar_terminos(self) -> int:
        conteo = contar_terminos(self.avisos.analizados())
        self.stack.registrar_terminos(conteo)
        return len(conteo)

    def clasificar_terminos(self, estimar: bool, maximo: int | None = None) -> ResultadoDeClasificacion:
        caso = ClasificarTerminos(self.modelo(), self.stack, self.trazas, ahora, self.precios)
        r = caso.ejecutar(self.avisos.analizados(), estimar=estimar, maximo=maximo)
        if r.propuestas:
            self.recalcular_calces()
        return r

    def _aprender_terminos(self) -> dict[str, Any]:
        """Tras analizar: cuenta los términos y, si son pocos los nuevos en rojo, los clasifica sin preguntar.
        La primera tanda grande (avisos viejos) se estima y la confirma la persona (FS-D19)."""
        n = self.registrar_terminos()
        if not self.hay_modelo():
            return {"terminos": n}
        r = self.clasificar_terminos(estimar=False, maximo=MAXIMO_AUTOMATICO)
        return {
            "terminos": n,
            "pendientes": r.terminos,
            "propuestas": r.propuestas,
            "aplicadasSolas": [a.termino for a in r.aplicadas_solas],
            "costoUsd": r.costo_usd,
            "error": r.error,
        }

    def preguntar(self, pregunta: str) -> ResultadoDePregunta:
        m = self.modelo()
        return Preguntar(
            m, m, self.avisos, self.trazas, ahora, self.precios, self.cfg.openai_precio_embeddings
        ).ejecutar(pregunta)

    # ── Arriendos (docs/diseno/arriendos.md §7) ─────────────────────────────────

    def extraer_arriendos(self) -> ExtraerArriendos:
        return ExtraerArriendos(self.modelo(), self.trazas, ahora, self.precios)

    def preguntar_arriendos(self, pregunta: str) -> RespuestaDeArriendos:
        return PreguntarArriendos(
            self.modelo(), self.nucleo_http(), self.trazas, ahora, self.precios
        ).ejecutar(pregunta)
