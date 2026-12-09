# Reglas para asistentes de IA (ChatGPT, Claude u otros) — Vigilancia BCB-SD

Este repositorio publica alertas reales a la ciudadanía (app y Telegram).
Varios asistentes trabajan sobre la misma rama `main`. Un error de prueba
**bloquea todas las publicaciones**, no solo la propia. Sigue estas reglas.

## 1. Antes de cada `git push` (obligatorio)

```bash
cd piloto-push
npm ci
npm test            # node --test test/*.test.mjs  → debe terminar con "fail 0"
cd ..
python3 -m unittest discover -p "test_*.py" -q   # debe terminar en OK
```

- Si una prueba falla, **no subas**: corrige el código o actualiza la prueba
  correspondiente en el mismo commit.
- `git pull --rebase origin main` justo antes de subir: otro asistente pudo
  haber cambiado los mismos archivos.

## 2. Cambios frecuentes que exigen actualizar pruebas

- **Nueva tarea en `scheduled()` de `src/worker.js`** (cron por minuto): agrega
  la función como simulación en `piloto-push/test/minute-schedule.test.mjs`
  (en el objeto que se pasa a `vm.runInNewContext`), p. ej.
  `miNuevaTarea:async()=>({skipped:true}),`. Si no, fallan 3 pruebas.
- **Textos visibles** (encabezado, Situación, Telegram): busca el texto anterior
  en `piloto-push/test/` y actualiza las aserciones.
- **Comunicados temporales**: deben caducar solos (fecha límite en el código);
  no dejes avisos fijos sin vencimiento.

## 3. Reglas de contenido que no deben revertirse

- Estaciones vigiladas: **8** (5 BCB-SD + 3 complementarias: Portón del Consejo
  Provincial, Plan Piloto y Concordia como referencia de San Jacinto del Búa).
  **Mindo y Los Bancos fueron retirados** (no reincorporar sin orden expresa).
- Nombre oficial: **Santa María del Toachi** (la fuente dice «Santa del Toachi»).
- Pronóstico diario 08:00: **solo con la imagen oficial INAMHI** (sin respaldo
  solo-texto). Una publicación por día.
- Waze: no avisar **accidentes leves** ni **semáforos dañados**.
- Novedades: noticias automáticas caducan a las 48 h; reportes de campo a las 72 h.
- Formato Ecuador: coma decimal, fechas «19 oct 2026», hora America/Guayaquil.

## 4. Higiene del repositorio

- No subir `node_modules/`, `__pycache__/`, `*.pyc` ni carpetas temporales.
- Mensajes de commit claros en español que expliquen el porqué.
- No imprimir ni subir secretos (tokens de Telegram, VAPID, ADMIN_TOKEN,
  GH_DISPATCH_TOKEN).

## 5. Después de subir

Revisa que el flujo **«Publicar Vigilancia SD en Cloudflare»** termine en
verde. Si falla en «Ejecutar pruebas», corrígelo de inmediato: mientras esté
en rojo, ningún cambio llega a producción.
