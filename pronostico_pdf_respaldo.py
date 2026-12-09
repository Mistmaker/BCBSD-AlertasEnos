import io,json,re,os,urllib.request,urllib.error,subprocess
from datetime import datetime
from zoneinfo import ZoneInfo
from pypdf import PdfReader
PDF='https://www.inamhi.gob.ec/pronostico/PronosticoEcuador.pdf'
BASE='https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev'
def worker_json(path,payload=None,token=None):
    args=['curl','--silent','--show-error','--connect-timeout','10','--max-time','40',
          '--max-filesize','1048576','--write-out','\\n%{http_code}',BASE+path]
    data=None
    if payload is not None:
        args+=['-X','POST','-H','content-type: application/json','-H','x-admin-token: '+token,'--data-binary','@-']
        data=json.dumps(payload)
    try:
        result=subprocess.run(args,input=data,text=True,capture_output=True,timeout=45)
    except (OSError,subprocess.TimeoutExpired):
        raise RuntimeError('No se pudo conectar con el Worker') from None
    if result.returncode:
        raise RuntimeError('Fallo de transporte al Worker: curl '+str(result.returncode))
    body,_,code=result.stdout.rpartition(chr(10))
    if not code.isdigit() or not 200<=int(code)<300:
        raise RuntimeError('Worker HTTP '+code)
    parsed=json.loads(body)
    if not isinstance(parsed,dict):raise ValueError('Respuesta Worker inválida')
    return parsed
def pdf_date(text):
    months='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split()
    m=re.search(r'(\d{1,2})\s+de\s+('+'|'.join(months)+r')\s+de\s+(\d{4})',text,re.I)
    if not m:return None
    try:return datetime(int(m[3]),months.index(m[2].lower())+1,int(m[1])).date()
    except ValueError:return None
def run():
    now=datetime.now(ZoneInfo('America/Guayaquil'))
    if now.hour<8:print('Antes de las 08:00 Ecuador');return
    # El primario Cloudflare puede haber completado el reporte estructurado.
    try:
        status=worker_json('/api/forecast-daily/status')
        status=status.get('status',status)
        if status.get('date')==now.date().isoformat() and status.get('state') in ('publicado','ya_publicado','reintento_pendiente'):
            print('Cloudflare ya publicó o está completando el reporte del día');return
    except (OSError,ValueError,RuntimeError):
        pass
    req=urllib.request.Request(PDF+'?revision='+now.strftime('%Y%m%d%H'),headers={'Cache-Control':'no-cache','User-Agent':'BCBSD-Forecast/1.0'})
    try:
        with urllib.request.urlopen(req,timeout=30) as r:
            data=r.read(12_000_001)
    except (urllib.error.HTTPError,urllib.error.URLError,TimeoutError,OSError) as exc:
        # HTTP 403 puede ser una restricción de INAMHI al entorno GitHub.
        # Cloudflare comprueba el pronóstico de forma independiente.
        code=getattr(exc,'code',None)
        print('FUENTE_INAMHI_NO_DISPONIBLE:', 'HTTP '+str(code) if code else type(exc).__name__,
              '— sin publicación; nuevo intento en el siguiente corte.')
        return
    if len(data)>12_000_000 or not data.startswith(b'%PDF-'):
        print('FUENTE_INAMHI_FORMATO_INVALIDO: no se publicó; próximo corte reintentará.')
        return
    page=PdfReader(io.BytesIO(data)).pages[0].extract_text()
    if pdf_date(page)!=now.date():print('PDF aún no actualizado; se revisará en la próxima ejecución');return
    if 'LITORAL' not in page.upper():raise ValueError('No se identificó la lámina Litoral')
    # Los símbolos meteorológicos no son texto: no inferir condiciones ni UV.
    stamp=now.date().isoformat()
    body={'verified':True,'category':'actualizacion_pronostico','importance':'informativa','level':'nuevo',
      'eventKey':'pronostico-pdf-inamhi-'+stamp,
      'title':'🌦️ PRONÓSTICO OFICIAL INAMHI · '+stamp,
      'body':'Ya está disponible el pronóstico oficial del '+stamp+'. Consulta Santo Domingo en la lámina de la región Litoral. La fecha fue verificada dentro del PDF. Es pronóstico, no lluvia observada.',
      'location':'Santo Domingo, Ecuador','source':PDF,'observedAt':now.isoformat(),
      'recommendation':'Consulta el boletín oficial, revisa tu plan familiar y comunitario y mantén preparada la mochila de emergencia.'}
    if os.getenv('DRY_RUN')=='true':print(json.dumps(body,ensure_ascii=False));return
    token=os.environ.get('ADMIN_TOKEN')
    if not token:raise ValueError('ADMIN_TOKEN no configurado; envío no ejecutado')
    result=worker_json('/api/publish',body,token)
    if result.get('ok') is not True:raise ValueError('Publicación no aceptada')
    d=result.get('delivery',{})
    print(json.dumps({'ok':True,'alertId':result.get('alertId'),'acceptedByPushService':d.get('acceptedByPushService',0),'failed':d.get('failed',0),'alreadyAccepted':d.get('alreadyAccepted',0),'duplicate':result.get('duplicate',False)}))
    if d.get('failed',0):raise RuntimeError('Entregas pendientes; se reintentará sin duplicar las aceptadas')
if __name__=='__main__':run()


