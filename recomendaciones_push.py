"""Recomendaciones preventivas basadas en los criterios cualitativos aportados.

Las mediciones no prueban anegamiento, desbordamiento ni inestabilidad de laderas.
"""
import unicodedata


def lluvia(rank):
    return {
        1: "Lluvia leve · Informativo: mantente informado por fuentes oficiales y observa cambios en la lluvia. Prepara tu plan familiar y evita zonas de riesgo.",
        2: "Lluvia moderada · Aviso preventivo: precaución por posible menor visibilidad y acumulación de agua en calles. Reduce la velocidad, evita pasos anegados y vigila cauces y drenajes.",
        3: "Lluvia fuerte · Advertencia preventiva: vigila posibles anegamientos, aumento del nivel de ríos y dificultades de movilidad. Evita riberas y cruces inundados. Si observas grietas o caída de tierra o piedras, aléjate y reporta a las autoridades.",
        4: "Lluvia muy fuerte · Atención prioritaria: evita zonas bajas, riberas y cruces inundados ante posibles crecidas rápidas. Si observas aumento de grietas, árboles o postes inclinados o deslizamientos, aléjate. Sigue las instrucciones de evacuación de las autoridades.",
        5: "Lluvia extrema · Atención prioritaria: evita riberas, zonas inundables y laderas inestables. No cruces corrientes de agua. Ante crecidas rápidas, grietas o caída de material, aléjate y reporta. Ten listo tu plan familiar y evacúa si las autoridades lo indican."
    }[rank]


def sat():
    return ("Umbral SAT alcanzado: verifica si el nivel continúa aumentando y activa el protocolo local. "
            "Evita riberas, zonas bajas y cruces de agua. Reporta agua fuera del cauce o afectación de caminos. "
            "Sigue instrucciones oficiales de evacuación; la cota del sensor no confirma desbordamiento.")


def uv():
    return "Índice UV alto o superior: busca sombra, usa sombrero, ropa que proteja la piel y protector solar. Reduce la exposición al sol y sigue los avisos oficiales."


def amenaza(text, finalizado=False):
    if finalizado:
        return "Revisa nuevas advertencias y las instrucciones de las autoridades. El fin de vigencia de un boletín no confirma que terminó el riesgo."
    value = "".join(c for c in unicodedata.normalize("NFD", text.lower()) if unicodedata.category(c) != "Mn")
    if any(k in value for k in ("desliz", "aluvion", "socava", "derrum", "movimiento en masa")):
        return "Vigila grietas, caída de tierra o piedras, árboles o postes inclinados y filtraciones en taludes. Si aparecen, aléjate de la ladera y reporta. Evita los tramos afectados y sigue las instrucciones oficiales de evacuación."
    if any(k in value for k in ("cierre", "accidente", "colapso", "restriccion vial")):
        return "Confirma el tramo y su estado antes de circular. Evita vías cerradas, anegadas o con caída de material. Usa únicamente rutas alternas habilitadas por las autoridades y respeta restricciones."
    if any(k in value for k in ("lluvia", "inund", "crecida", "rio", "tormenta")):
        return "Vigila acumulación de agua, menor visibilidad, aumento del nivel de ríos y señales de inestabilidad en laderas. Evita riberas y cruces inundados; aléjate ante grietas o caída de material. Prepara tu plan familiar y sigue las instrucciones oficiales."
    if any(k in value for k in ("ola de calor", "temperatura", "estres termico")):
        return "Ante calor elevado o persistente, busca lugares frescos, hidrátate y reduce actividades al sol. Presta atención a niños y adultos mayores y sigue recomendaciones oficiales."
    if any(k in value for k in ("deficit hidrico", "sequia", "racionamiento")):
        return "Cuida el agua, evita desperdicios y revisa los horarios e instrucciones del prestador del servicio. Reporta interrupciones y sigue la información oficial sobre abastecimiento."
    return "Infórmate por fuentes oficiales, prepara tu plan familiar, evita zonas de riesgo y sigue las recomendaciones de las autoridades."
