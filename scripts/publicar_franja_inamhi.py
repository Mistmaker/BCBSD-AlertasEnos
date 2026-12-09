#!/usr/bin/env python3
"""Extrae imagen oficial de Santo Domingo (mapa vigente o PDF vigente).
Jamás produce estimaciones; DRY_RUN=true evita cualquier subida.
"""
import io
import json
import os
import re
import sys
import urllib.error
import urllib.request
from datetime import datetime
from zoneinfo import ZoneInfo

MAP = "https://servicios.inamhi.gob.ec/pronostico/"
PDF = "https://www.inamhi.gob.ec/pronostico/PronosticoEcuador.pdf"
WORKER = "https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev"
MONTHS = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split()
NOW = datetime.now(ZoneInfo("America/Guayaquil"))
DAY = NOW.strftime("%Y-%m-%d")
MAX_PDF = 12_000_000


MIN_CARD_BYTES = 15_000  # una tarjeta real con iconos pesa decenas de KB
PREVIEW_DIR = os.getenv("PREVIEW_DIR", "")  # solo para vistas previas (no publica)

# Retira la ventana del PDF nacional que "Ver pronóstico" abre encima de la
# tarjeta (y su desenfoque), sin alterar el contenido oficial de la tarjeta.
CLEAN_PAGE_JS = """() => {
  const card = document.querySelector('.inamhi-mapa__ciu');
  for (const el of [...document.querySelectorAll('body *')]) {
    if (card && el.contains(card)) continue;
    const cs = getComputedStyle(el);
    if (cs.position === 'fixed' || el.tagName === 'DIALOG' || el.getAttribute('role') === 'dialog') el.remove();
  }
  for (const el of document.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    if (cs.filter !== 'none') el.style.filter = 'none';
    if (cs.backdropFilter !== 'none') el.style.backdropFilter = 'none';
    if (cs.opacity !== '1' && card && el.contains(card)) el.style.opacity = '1';
  }
  document.documentElement.style.overflow = 'visible';
  document.body.style.overflow = 'visible';
}"""

# Presentación limpia: fondo blanco, márgenes y esquinas redondeadas; se
# ocultan botones/enlaces internos (p. ej. "Ver PDF") que no aportan a la imagen.
# Presentación limpia: la tarjeta oficial queda intacta (mismos estilos de la
# web); todo lo que la rodea (mapa, paneles) se oculta sobre fondo blanco y se
# retira el texto "Haz clic para abrir el PDF".
POLISH_JS = """el => {
  const set = (n, k, v) => n.style.setProperty(k, v, 'important');
  for (const n of document.querySelectorAll('body *')) {
    if (n === el || el.contains(n)) continue;
    if (n.contains(el)) { set(n, 'background', '#ffffff'); set(n, 'background-image', 'none'); set(n, 'box-shadow', 'none'); continue; }
    set(n, 'visibility', 'hidden');
  }
  set(document.documentElement, 'background', '#ffffff');
  set(document.body, 'background', '#ffffff');
  for (const n of el.querySelectorAll('*')) {
    if (n.closest('.inamhi-mapa__pers')) continue;
    const t = (n.textContent || '').trim();
    if (n.matches('button, a') || (/haz clic|abrir el pdf|ver pdf/i.test(t) && n.children.length === 0))
      set(n, 'display', 'none');
  }
  return Promise.all([
    ...[...el.querySelectorAll('img')].map(i => i.complete && i.naturalWidth ? 1 :
        new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 8000); })),
    document.fonts ? document.fonts.ready : 1]);
}"""


def _preview(name, data):
    if PREVIEW_DIR:
        os.makedirs(PREVIEW_DIR, exist_ok=True)
        with open(os.path.join(PREVIEW_DIR, name), "wb" if isinstance(data, bytes) else "w") as f:
            f.write(data)


def browser_graphic():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            page = browser.new_page(viewport={"width": 1280, "height": 1100}, device_scale_factor=2)
            page.goto(MAP, wait_until="networkidle", timeout=60000)
            page.locator("#inamhi-provincia").select_option("santo-domingo")
            page.get_by_role("button", name=re.compile(r"ver pronóstico", re.I)).first.click(timeout=8000)
            fecha = page.locator(".inamhi-mapa__ciu-fecha").first
            fecha.wait_for(state="attached", timeout=15000)
            date = fecha.inner_text(timeout=8000).strip()
            # Las tarjetas del mapa pueden continuar con la fecha de otro día.
            expected = f"{NOW.day} {MONTHS[NOW.month-1][:3]}"
            if not re.search(r"\b"+re.escape(expected)+r"\b",date,re.I):
                print("MAPA_FECHA_NO_VIGENTE",repr(date),"esperado",repr(expected),flush=True)
                return None
            page.wait_for_timeout(1500)
            page.keyboard.press("Escape")
            page.evaluate(CLEAN_PAGE_JS)
            ciu = page.locator(".inamhi-mapa__ciu").first
            if not all(w in ciu.inner_text(timeout=5000).upper() for w in ("MADRUGADA", "TARDE", "NOCHE")):
                print("MAPA_TARJETA_INCOMPLETA", flush=True)
                return None
            # Incluir el encabezado "Santo Domingo de los Tsáchilas · Pronóstico
            # del Tiempo Nacional" si está en el contenedor inmediato.
            card = ciu
            for level in range(1, 4):
                cand = ciu.locator("xpath=" + "/".join([".."] * level))
                t = cand.inner_text(timeout=5000).upper()
                if "TSÁCHILAS" in t or "TSACHILAS" in t:
                    box = cand.bounding_box()
                    if box and box["height"] < 900 and box["width"] < 900:
                        card = cand
                    break
            card.scroll_into_view_if_needed(timeout=5000)
            image = None
            for attempt in range(3):
                page.wait_for_load_state("networkidle", timeout=15000)
                card.evaluate(POLISH_JS)
                page.wait_for_timeout(800 + attempt * 1500)
                box = card.bounding_box()
                pad = 18  # margen blanco alrededor de la tarjeta
                image = page.screenshot(type="png", animations="disabled", timeout=15000,
                    clip={"x": max(0, box["x"] - pad), "y": max(0, box["y"] - pad),
                          "width": box["width"] + 2 * pad, "height": box["height"] + 2 * pad})
                print("MAPA_INTENTO", attempt + 1, "PNG_BYTES", len(image), flush=True)
                if len(image) >= MIN_CARD_BYTES:
                    break
            _preview("tarjeta.png", image or b"")
            _preview("pagina.png", page.screenshot(type="png"))
            if not image or len(image) < MIN_CARD_BYTES:
                print("MAPA_CAPTURA_VACIA", len(image or b""), flush=True)
                return None
            print("MAPA_VIGENTE",repr(date),"PNG_BYTES",len(image),flush=True)
            return image
        finally:
            browser.close()


def pdf_graphic():
    import fitz
    req=urllib.request.Request(PDF+"?fecha="+DAY,headers={
       "Cache-Control":"no-cache","User-Agent":"BCBSD-GraphicForecast/1.0"})
    with urllib.request.urlopen(req,timeout=35) as response:
        if not str(response.url).startswith(("https://www.inamhi.gob.ec/","https://inamhi.gob.ec/")):
            raise ValueError("Origen PDF no autorizado")
        data=response.read(MAX_PDF+1)
    if len(data)>MAX_PDF or not data.startswith(b"%PDF-"):
        raise ValueError("PDF INAMHI ausente o fuera de tamaño")
    doc=fitz.open(stream=data,filetype="pdf")
    try:
        page=doc[0]
        txt=page.get_text("text")
        expected=f"{NOW.day} de {MONTHS[NOW.month-1]} de {NOW.year}"
        if expected.lower() not in txt.lower() or "LITORAL" not in txt.upper():
            raise ValueError("Fecha o Región Litoral no corresponden al día vigente")
        # La fila 2 corresponde a Santo Domingo en el diseño oficial regional.
        # Verificar el formato y ambas temperaturas, nunca recortar a ciegas.
        if page.rect.width!=2000 or page.rect.height!=2000:
            raise ValueError("Formato PDF cambió: se requiere recalibrar la franja")
        words=page.get_text("words")
        upper=[str(w[4]) for w in words if 625<w[1]<710 and 1100<w[0]<1300]
        lower=[str(w[4]) for w in words if 710<w[1]<797 and 1100<w[0]<1300]
        if not any("°C" in t for t in upper) or not any("°C" in t for t in lower):
            raise ValueError("Las temperaturas de Santo Domingo no pudieron verificarse")
        rect=fitz.Rect(995,609,1900,807)
        pix=page.get_pixmap(matrix=fitz.Matrix(1.35,1.35),clip=rect,alpha=False)
        image=pix.tobytes("png")
        print("PDF_VIGENTE",DAY,"SIZE",len(data),"PNG_BYTES",len(image),flush=True)
        return image
    finally:
        doc.close()


def upload(image,source):
    if os.getenv("DRY_RUN","").lower()=="true":
        with open("/tmp/franja-inamhi-preview.png","wb") as preview:preview.write(image)
        print("DRY_RUN_SIN_PUBLICACION",json.dumps({"date":DAY,"source":source,"bytes":len(image)}))
        return
    secret=os.environ.get("ADMIN_TOKEN","").strip()
    if not secret:
        raise ValueError("ADMIN_TOKEN no configurado")
    req=urllib.request.Request(WORKER+"/api/admin/forecast-graphic",data=image,method="POST",
        headers={"x-admin-token":secret,"content-type":"image/png",
                 "x-forecast-date":DAY,"x-forecast-source":source,
                 "user-agent":"BCBSD-OfficialGraphic/1.0"})
    with urllib.request.urlopen(req,timeout=30) as resp:
        result=json.load(resp)
    if not result.get("ok") or (not result.get("stored") and not result.get("duplicate")):
        raise RuntimeError("Cloudflare rechazó franja verificada")
    print("GRAFICO_GUARDADO",json.dumps(result,ensure_ascii=False))


def already_published():
    """Evita recapturas: si Cloudflare ya tiene la imagen de hoy, terminar."""
    if os.getenv("DRY_RUN","").lower()=="true":
        return False
    try:
        req=urllib.request.Request(WORKER+"/api/forecast-graphic/status?date="+DAY,
            headers={"user-agent":"BCBSD-OfficialGraphic/1.0","cache-control":"no-cache"})
        with urllib.request.urlopen(req,timeout=20) as resp:
            data=json.load(resp)
        return data.get("available") is True and data.get("date")==DAY
    except Exception as e:
        print("ESTADO_NO_CONSULTADO",type(e).__name__,flush=True)
        return False


def main():
    if already_published():
        print("IMAGEN_DEL_DIA_YA_PUBLICADA",DAY,flush=True)
        return
    image=None;source=None
    try:
        image=browser_graphic()
        if image:source="map"
    except Exception as e:
        print("MAPA_NO_DISPONIBLE",type(e).__name__,str(e)[:120],flush=True)
    if not image:
        try:
            image=pdf_graphic();source="pdf"
        except Exception as e:
            print("PDF_NO_DISPONIBLE",type(e).__name__,str(e)[:160],flush=True)
            raise RuntimeError("No existe imagen gráfica oficial validada para el día; se reintentará") from None
    if not 1000<len(image)<1_800_000 or not image.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("La franja gráfica no es un PNG válido")
    upload(image,source)

if __name__=="__main__":
    main()
