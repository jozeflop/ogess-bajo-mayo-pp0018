import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { CircleMarker, MapContainer, Pane, TileLayer, useMap } from 'react-leaflet';
import { Info, X } from 'lucide-react';
import type { LatLngBoundsExpression, LatLngExpression } from 'leaflet';
import 'leaflet/dist/leaflet.css';

export function validGPS(e: any) {
  return e.latitud != null && e.longitud != null && String(e.latitud).trim() !== '' && String(e.longitud).trim() !== '' &&
    Number.isFinite(Number(e.latitud)) && Number.isFinite(Number(e.longitud)) && Number(e.latitud) >= -90 && Number(e.latitud) <= 90 &&
    Number(e.longitud) >= -180 && Number(e.longitud) <= 180 && !(Number(e.latitud) === 0 && Number(e.longitud) === 0);
}
const labelNumber=(n:any)=>new Intl.NumberFormat('es-PE').format(Number(n)||0);
const CENTERS:Record<string,LatLngExpression>={
  'PICOTA':[-6.92,-76.33], 'LAMAS':[-6.42,-76.52], 'SAN MARTIN':[-6.49,-76.37], 'EL DORADO':[-6.62,-76.70]
};

function cameraBounds(points:any[],province:string|null,district:string):LatLngBoundsExpression{
  const coordinates=points.map(e=>[Number(e.latitud),Number(e.longitud)] as [number,number]);
  if(!district && (province==='LAMAS'||province==='PICOTA') && coordinates.length>=20){
    // Unos pocos GPS alejados no deben determinar el zoom de toda la provincia.
    const inset=Math.max(1,Math.floor(coordinates.length*.05));
    const latitudes=coordinates.map(([lat])=>lat).sort((a,b)=>a-b);
    const longitudes=coordinates.map(([,lon])=>lon).sort((a,b)=>a-b);
    const last=coordinates.length-1-inset;
    return [[latitudes[inset],longitudes[inset]],[latitudes[last],longitudes[last]]];
  }
  return coordinates;
}

function Camera({province,district,points,selected,ready}:{province:string|null;district:string;points:any[];selected:any;ready:boolean}){
  const map=useMap();
  const positioned=useRef(false);
  useEffect(()=>{
    if(!ready)return;
    map.stop();
    if(selected&&!validGPS(selected))return;
    const pane=map.getPane('establecimientos');
    const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
    const animate=positioned.current&&!reducedMotion.matches&&!!pane;
    positioned.current=true;
    let frame=0;
    let timer=0;
    let flying=animate;
    const restore=()=>{
      window.cancelAnimationFrame(frame);
      // Leaflet reprojects its SVG paths at moveend; reveal after all listeners finish.
      frame=window.requestAnimationFrame(()=>{
        if(pane)pane.style.display='';
        flying=false;
        window.clearTimeout(timer);
      });
    };
    const interrupt=()=>{
      if(!flying)return;
      map.stop();
      restore();
    };
    const container=map.getContainer();
    if(animate){
      // Hide the entire SVG pane before flyTo can magnify fixed-pixel markers.
      pane.style.display='none';
      map.on('moveend',restore);
      container.addEventListener('pointerdown',interrupt,true);
      container.addEventListener('wheel',interrupt,{capture:true,passive:true});
      reducedMotion.addEventListener('change',interrupt);
      timer=window.setTimeout(interrupt,1800);
    }
    const options={animate,duration:1.5};
    if(selected){
      const center:LatLngExpression=[Number(selected.latitud),Number(selected.longitud)];
      const zoom=Math.min(17,Math.max(map.getZoom(),16));
      if(animate)map.flyTo(center,zoom,options);
      else map.setView(center,zoom,options);
    } else if(points.length){
      const bounds=cameraBounds(points,province,district);
      const boundsOptions={...options,padding:[36,36] as [number,number],maxZoom:district?14:province?12:9};
      if(animate)map.flyToBounds(bounds,boundsOptions);
      else map.fitBounds(bounds,boundsOptions);
    } else {
      const center:LatLngExpression=province?(CENTERS[province]||[-6.5,-76.6]):[-6.5,-76.6];
      const zoom=province?(district?12:10):7;
      if(animate)map.flyTo(center,zoom,options);
      else map.setView(center,zoom,options);
    }
    return()=>{
      map.off('moveend',restore);
      container.removeEventListener('pointerdown',interrupt,true);
      container.removeEventListener('wheel',interrupt,true);
      reducedMotion.removeEventListener('change',interrupt);
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
      map.stop();
      if(pane)pane.style.display='';
    };
  },[map,province,district,points,selected?.id,selected?.latitud,selected?.longitud,ready]);
  return null;
}

export default function MapaLeaflet({provincia,distrito,establecimientos,metric,selected,ready=true,onProvince,onSelect,onLoadingChange}:any){
  const [heat,setHeat]=useState(true),[initialTilesLoading,setInitialTilesLoading]=useState(true),[tileError,setTileError]=useState(false);
  const initialTilesLoaded=useRef(false);
  const [mostrarInfoCalor,setMostrarInfoCalor]=useState(false);
  const points=useMemo(()=>establecimientos.filter(validGPS),[establecimientos]);
  const maximum=Math.max(1,...points.map((e:any)=>Number(metric==='pacientes'?e.pacientes:e.resultado_oficial)||0));
  useEffect(()=>{onLoadingChange?.(initialTilesLoading);return()=>onLoadingChange?.(false)},[initialTilesLoading,onLoadingChange]);
  useEffect(()=>{
    if(!mostrarInfoCalor)return;
    const cerrarConEscape=(event:KeyboardEvent)=>{if(event.key==='Escape')setMostrarInfoCalor(false)};
    window.addEventListener('keydown',cerrarConEscape);
    return()=>window.removeEventListener('keydown',cerrarConEscape);
  },[mostrarInfoCalor]);
  const value=(e:any)=>Math.max(0,Number(metric==='pacientes'?e.pacientes:e.resultado_oficial)||0);
  const heatColor=(e:any)=>{const t=value(e)/maximum;return t>.75?'#dc2626':t>.5?'#f97316':t>.25?'#eab308':'#14b8a6'};
  return <div className="relative isolate">
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600"><span>{points.length} de {establecimientos.length} establecimientos con GPS{provincia?` · ${distrito||provincia}`:''}</span><div className="flex items-center gap-2"><label className="flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5"><input type="checkbox" checked={heat} onChange={e=>setHeat(e.target.checked)}/>Mapa de calor</label><button type="button" onClick={()=>setMostrarInfoCalor(true)} className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-teal-800 hover:bg-teal-50" aria-label="Información del mapa de calor"><Info size={15}/>¿Qué representa?</button></div></div>
    {tileError&&<p role="status" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">No se pudo cargar alguna imagen del mapa. Revisa la conexión a Internet; los datos y establecimientos siguen disponibles.</p>}
    <div className="overflow-hidden rounded-xl border bg-slate-100"><MapContainer center={[-6.5,-76.6]} zoom={7} scrollWheelZoom zoomAnimation={false} markerZoomAnimation={false} fadeAnimation={false} className="h-[500px] min-h-80 w-full" zoomControl>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" eventHandlers={{loading:()=>{if(!initialTilesLoaded.current)setInitialTilesLoading(true)},load:()=>{if(!initialTilesLoaded.current){initialTilesLoaded.current=true;setInitialTilesLoading(false)}},tileerror:()=>{setTileError(true);if(!initialTilesLoaded.current){initialTilesLoaded.current=true;setInitialTilesLoading(false)}}}}/>
      <Pane name="establecimientos" style={{zIndex:450}}>
      <Camera province={provincia} district={distrito} points={points} selected={selected} ready={ready}/>
      {points.map((e:any)=>{const position:[number,number]=[Number(e.latitud),Number(e.longitud)];const intensity=value(e)/maximum;const isSelected=String(e.id)===String(selected?.id);return <Fragment key={e.id}>
        {isSelected&&<CircleMarker center={position} radius={10} pathOptions={{color:'#0f766e',weight:2,fillColor:'#14b8a6',fillOpacity:.1,interactive:false}}/>}
        {heat&&intensity>0&&<CircleMarker center={position} radius={8+Math.round(10*Math.sqrt(intensity))} pathOptions={{color:heatColor(e),weight:0,fillColor:heatColor(e),fillOpacity:.07,interactive:false}}/>}
        <CircleMarker center={position} radius={isSelected?6.5:4.5} pathOptions={{color:'#fff',weight:isSelected?2:1.5,fillColor:isSelected?'#0f766e':heatColor(e),fillOpacity:.96}} eventHandlers={{click:()=>onSelect(e)}}><title>{e.nombre} · {labelNumber(value(e))}</title></CircleMarker>
      </Fragment>})}
      </Pane>
    </MapContainer></div>
    {heat&&<div className="mt-3 flex items-center gap-3 text-xs text-slate-600"><span>Menor concentración</span><span className="h-2 w-32 rounded-full" style={{background:'linear-gradient(90deg,#14b8a6,#eab308,#f97316,#dc2626)'}}/><span>Mayor concentración</span></div>}
    {mostrarInfoCalor&&<div className="absolute inset-0 z-[1000] flex items-center justify-center rounded-xl bg-slate-950/35 p-4 backdrop-blur-[2px]" onClick={()=>setMostrarInfoCalor(false)}>
      <section role="dialog" aria-modal="true" aria-labelledby="mapa-calor-titulo" className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl" onClick={event=>event.stopPropagation()}>
        <div className="flex items-start justify-between gap-4"><div><div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700"><Info size={19}/></div><h4 id="mapa-calor-titulo" className="text-base font-semibold text-slate-900">Qué muestra el mapa de calor</h4></div><button type="button" onClick={()=>setMostrarInfoCalor(false)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Cerrar"><X size={18}/></button></div>
        <p className="mt-3 text-sm leading-6 text-slate-600">La intensidad y el color comparan los valores registrados por establecimiento dentro de la selección actual. Puedes elegir resultados oficiales o pacientes únicos HIS cuando esa información está disponible.</p>
        <div className="mt-3 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900"><strong>No es temperatura:</strong> el sistema no tiene una fuente meteorológica conectada. Los colores no indican grados, clima ni riesgo de salud.</div>
        {selected&&<div className="mt-3 rounded-xl border border-slate-200 px-3 py-2.5 text-sm"><div className="font-semibold text-slate-800">{selected.nombre}</div><div className="mt-1 text-slate-600">{metric==='pacientes'?'Pacientes únicos HIS':'Resultado oficial'}: <strong>{labelNumber(value(selected))}</strong></div><div className="text-xs text-slate-500">GPS: {selected.latitud}, {selected.longitud}</div></div>}
        <div className="mt-4 flex items-center justify-between gap-2 text-xs text-slate-500"><span>Menor concentración</span><span className="h-2 flex-1 rounded-full" style={{background:'linear-gradient(90deg,#14b8a6,#eab308,#f97316,#dc2626)'}}/><span>Mayor concentración</span></div>
        <button type="button" onClick={()=>setMostrarInfoCalor(false)} className="mt-5 w-full rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800">Entendido</button>
      </section>
    </div>}
  </div>;
}
