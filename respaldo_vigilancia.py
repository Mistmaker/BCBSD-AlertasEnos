"""Decide si debe activarse la vigilancia de respaldo en GitHub Actions.

Usa únicamente el historial de ejecuciones programadas de vigilancia-push.yml.
La decisión nunca modifica los umbrales ni crea notificaciones directamente.
"""
import json
import sys
from datetime import datetime, timedelta, timezone

# vigilancia-push.yml corre cada 3 h (12 */3); margen de 20 min para retrasos de GitHub.
MAX_GAP = timedelta(minutes=200)


def parse_timestamp(value):
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else None


def decision(runs, now=None):
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        raise ValueError("Hora UTC sin zona horaria")
    if not isinstance(runs, list):
        raise ValueError("Historial de ejecuciones inválido")
    recent = []
    for run in runs:
        if not isinstance(run, dict):
            continue
        stamp = parse_timestamp(run.get("createdAt"))
        if stamp is None:
            continue
        age = now - stamp
        if -timedelta(minutes=5) <= age <= MAX_GAP:
            recent.append(run)
    if not recent:
        return True, "No consta vigilancia programada en las últimas 3 h 20 min"

    for run in recent:
        state = str(run.get("status") or "")
        conclusion = run.get("conclusion")
        if conclusion == "success":
            return False, "Vigilancia programada reciente completada"
        if state in {"queued", "waiting", "pending", "requested", "in_progress"}:
            return False, "Vigilancia programada reciente en proceso"
    return True, "Las vigilancias programadas recientes fallaron o fueron canceladas"


def main():
    try:
        runs = json.load(sys.stdin)
        dispatch, reason = decision(runs)
    except (ValueError, json.JSONDecodeError) as exc:
        print(f"No se pudo comprobar el historial: {exc}", file=sys.stderr)
        return 2  # Fallar de forma explícita en lugar de simular buen funcionamiento
    print(f"RESUMEN: {reason}", file=sys.stderr)
    print("DISPATCH" if dispatch else "SKIP")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
