"""Tablas del esquema `ia` con SQLAlchemy Core. Las crea Alembic (alembic/versions)."""

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    BigInteger,
    Boolean,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    MetaData,
    Numeric,
    String,
    Table,
    Text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

metadata = MetaData(schema="ia")

correo = Table(
    "correo",
    metadata,
    Column("message_id", String(998), primary_key=True),
    Column("uid", BigInteger, nullable=False),
    Column("remitente", String(320), nullable=False),
    Column("recibido_en", DateTime(timezone=True), nullable=False),
    Column("estado", String(20), nullable=False),
    Column("plataforma", String(30)),
    Column("motivo", String(200), nullable=False),
    Column("asunto", String(500)),
    Column("fragmento", Text),
    Column("intentos", Integer, nullable=False, server_default="0"),
    Column("creado_en", DateTime(timezone=True), nullable=False),
    Column("en_respuesta_a", String(998)),
    Column("referencias", JSONB),
    Column("enlaces", JSONB),
)

estado_vigia = Table(
    "estado_vigia",
    metadata,
    Column("id", Integer, primary_key=True),
    Column("uidvalidity", BigInteger),
    Column("ultimo_uid", BigInteger),
    Column("ultima_revision", DateTime(timezone=True)),
    Column("ultimo_error", Text),
    Column("ultimo_error_ia", Text),
)

clasificacion = Table(
    "clasificacion",
    metadata,
    Column("message_id", String(998), ForeignKey("ia.correo.message_id"), primary_key=True),
    Column("resultado", JSONB, nullable=False),
    Column("modelo", String(100), nullable=False),
    Column("confianza", Float, nullable=False),
    Column("postulacion_id", String(36)),
    Column("postulacion_ids", ARRAY(String(36)), nullable=False, server_default="{}"),
    Column("enviada_al_nucleo", Boolean, nullable=False, server_default="false"),
    Column("creada_en", DateTime(timezone=True), nullable=False),
)

traza = Table(
    "traza",
    metadata,
    Column("id", BigInteger, primary_key=True, autoincrement=True),
    Column("caso", String(50), nullable=False),
    Column("modelo", String(100), nullable=False),
    Column("tokens_entrada", Integer, nullable=False),
    Column("tokens_salida", Integer, nullable=False),
    Column("costo_usd", Numeric(12, 6), nullable=False),
    Column("duracion_ms", Integer, nullable=False),
    Column("resultado", String(30), nullable=False),
    Column("creada_en", DateTime(timezone=True), nullable=False),
)

aviso = Table(
    "aviso",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("url", String(2000), nullable=False),
    Column("url_clave", String(2000), nullable=False, unique=True),
    Column("titulo", String(300), nullable=False),
    Column("empresa", String(200), nullable=False),
    Column("plataforma", String(30), nullable=False),
    Column("modalidad", String(20), nullable=False),
    Column("origen", String(20), nullable=False),
    Column("texto", Text, nullable=False),
    Column("ubicacion", String(200)),
    Column("stack", JSONB, nullable=False),
    Column("sueldo", String(200)),
    Column("usd_mes", Integer),
    Column("publicado_en", Date),
    Column("cierre", Date),
    Column("cita", String(300)),
    Column("requisitos", JSONB),
    Column("calce", Integer),
    Column("brechas", JSONB),
    Column("cumple", JSONB),
    Column("analizado_con", String(100)),
    Column("postulacion_id", String(36)),
    Column("vinculo_enviado", String(60)),
    Column("embedding", Vector(1536)),
    Column("embedding_modelo", String(100)),
    Column("detalle", JSONB),  # el calce requisito por requisito (ficha-skills.md, F2)
    Column("creado_en", DateTime(timezone=True), nullable=False),
    Column("actualizado_en", DateTime(timezone=True), nullable=False),
)

perfil = Table(
    "perfil",
    metadata,
    Column("id", Integer, primary_key=True),
    Column("herramientas", JSONB, nullable=False),
    Column("anos_totales", Float, nullable=False),
    Column("actualizado_en", DateTime(timezone=True), nullable=False),
)

# ── Ficha por skill (docs/diseno/ficha-skills.md §4) ──────────────────────────────

ficha = Table(
    "ficha",
    metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("nombre", String(80), nullable=False, unique=True),
    Column("tipo", String(20), nullable=False, server_default="herramienta"),
    Column("nivel", String(20)),
    Column("dominio", String(20)),
    Column("anos", Float, nullable=False),
    Column("proyectos", JSONB, nullable=False, server_default="[]"),
    Column("descripcion", Text, nullable=False, server_default=""),
    Column("deducida", Boolean, nullable=False, server_default="false"),
    Column("creada_en", DateTime(timezone=True), nullable=False),
    Column("actualizada_en", DateTime(timezone=True), nullable=False),
)

termino = Table(
    "termino",
    metadata,
    Column("clave", String(200), primary_key=True),
    Column("texto", String(200), nullable=False),
    Column("apariciones", Integer, nullable=False, server_default="0"),
    Column("visto_en", DateTime(timezone=True), nullable=False),
    Column("clasificado_en", DateTime(timezone=True)),  # la IA ya lo miró, haya o no propuesto algo
)

relacion = Table(
    "relacion",
    metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("termino", String(200), nullable=False),
    Column("ficha_id", Integer, ForeignKey("ia.ficha.id", ondelete="CASCADE"), nullable=False),
    Column("tipo", String(20), nullable=False),
    Column("certeza", Float, nullable=False),
    Column("origen", String(20), nullable=False),
    Column("estado", String(20), nullable=False),
    Column("aplicada_sola", Boolean, nullable=False, server_default="false"),
    Column("motivo", String(300)),
    Column("creada_en", DateTime(timezone=True), nullable=False),
    Column("decidida_en", DateTime(timezone=True)),
)

# Historial de cambios de fichas (ficha-skills.md, F8): se revisa y se revierte desde Mi stack.
cambio_ficha = Table(
    "cambio_ficha",
    metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("accion", String(10), nullable=False),  # crear, editar o quitar
    Column("origen", String(20), nullable=False),  # persona o ia
    Column("ficha_id", Integer),  # sin FK: la ficha puede ya no existir
    Column("ficha", String(80), nullable=False),
    Column("antes", JSONB),  # la ficha (y sus relaciones, si se quitó) antes del cambio
    Column("despues", JSONB),
    Column("motivo", String(300)),
    Column("lote", String(36)),
    Column("creado_en", DateTime(timezone=True), nullable=False),
    Column("revertido_en", DateTime(timezone=True)),
)

aviso_red = Table(
    "aviso_red",
    metadata,
    Column("message_id", String(998), primary_key=True),
    Column("indice", Integer, primary_key=True),
    Column("tipo", String(30), nullable=False),
    Column("nombre", String(200), nullable=False),
    Column("perfil_url", String(500), nullable=False),
    Column("titular", String(300)),
    Column("empresa", String(200)),
    Column("recibido_en", DateTime(timezone=True), nullable=False),
    Column("enviado", Boolean, nullable=False, server_default="false"),
    Column("contacto_id", String(36)),
    Column("postulacion_id", String(36)),
    Column("creado_en", DateTime(timezone=True), nullable=False),
)
