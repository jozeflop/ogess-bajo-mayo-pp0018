import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, Loader2, MapPin, Navigation, RefreshCw, ShieldCheck, UsersRound } from 'lucide-react';
import MapaLeaflet, { validGPS } from './MapaLeaflet';

function provinciaDeRed(nombre: string) {
  const clave = nombre.trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[_-]/g, ' ').replace(/\s+/g, ' ').replace(/^RED(?: DE)?\s+/, '');
  const provincias: Record<string, string> = { PICOTA: 'PICOTA', LAMAS: 'LAMAS', 'SAN MARTIN': 'SAN MARTIN', 'EL DORADO': 'EL DORADO' };
  return provincias[clave] || null;
}
const HEAT = ['#fef3c7', '#fdba74', '#f97316', '#dc2626', '#991b1b'];
const fmt = (n: unknown) => new Intl.NumberFormat('es-PE').format(Number(n) || 0);

export default function MapaDrilldown({ apiGet, anio, anios, setAnio, puedeRecalcular, recalculando, onRecalcular, onError, onOpenNominal, onLoadingChange }: any) {
  const [distrito, setDistrito] = useState('');
  const [todosEstablecimientos, setTodosEstablecimientos] = useState<any[]>([]);
  const [loadedScope, setLoadedScope] = useState('');
  const [catalogos, setCatalogos] = useState<any>(null);
  const [red, setRed] = useState('');
  const [provincia, setProvincia] = useState<string | null>(null);
  const [metric, setMetric] = useState<'oficial' | 'pacientes'>('oficial');
  const [resumen, setResumen] = useState<any>(null);
  const establecimientos = useMemo(() => todosEstablecimientos.filter(e => !distrito || (e.distrito?.trim() || 'Sin distrito') === distrito), [todosEstablecimientos, distrito]);
  const distritos = useMemo(() => [...new Set(todosEstablecimientos.map(e => e.distrito?.trim() || 'Sin distrito'))].sort(), [todosEstablecimientos]);
  const [eess, setEess] = useState<any>(null);
  const [cargandoGeo, setCargandoGeo] = useState(true);
  const [cargandoCatalogos, setCargandoCatalogos] = useState(true);
  const [cargandoResumen, setCargandoResumen] = useState(true);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [errorMapa, setErrorMapa] = useState('');
  const notificarError = useCallback((error: unknown) => {
    const mensaje = error instanceof Error ? error.message : String(error);
    setErrorMapa(mensaje);
    onError?.(mensaje);
  }, [onError]);
  const provinceForRed = provinciaDeRed(red);
  const focus = provinceForRed || provincia;
  const detailScope = `${anio}|${provincia || ''}|${red}`;
  const redesMapa = (catalogos?.redes || []).filter((r: any) => provinciaDeRed(r.nombre));
  const cargandoMapa = cargandoGeo || cargandoCatalogos || cargandoResumen || cargandoDetalle;
  useEffect(() => { onLoadingChange?.(cargandoMapa); return () => onLoadingChange?.(false); }, [cargandoMapa, onLoadingChange]);

  useEffect(() => {
    let live = true;
    setCargandoCatalogos(true);
    apiGet('/mapa/catalogos').then((data: any) => { if (live) setCatalogos(data); })
      .catch((error: unknown) => { if (live) notificarError(error); })
      .finally(() => { if (live) setCargandoCatalogos(false); });
    return () => { live = false; };
  }, [apiGet, notificarError]);
  useEffect(() => {
    let live = true;
    setCargandoResumen(true);
    setErrorMapa('');
    setResumen(null);
    const p = new URLSearchParams({ anio: String(anio) });
    if (red) p.set('red', red);
    if (provinceForRed) p.set('provincia', provinceForRed);
    apiGet(`/mapa/provincias?${p}`).then((d: any) => { if (live) setResumen(d); })
      .catch((error: unknown) => { if (live) notificarError(error); })
      .finally(() => { if (live) setCargandoResumen(false); });
    return () => { live = false; };
  }, [apiGet, anio, red, provinceForRed, notificarError]);
  useEffect(() => {
    let live = true;
    setCargandoDetalle(true);
    setErrorMapa('');
    setLoadedScope('');
    setTodosEstablecimientos([]);
    setEess(null);
    const p = new URLSearchParams({ anio: String(anio) });
    if (provincia) p.set('provincia', provincia);
    if (red) p.set('red', red);
    apiGet(`/mapa/detalle?${p}`).then((d: any) => { if (live) { setTodosEstablecimientos(d.establecimientos || []); setLoadedScope(detailScope); } })
      .catch((error: unknown) => { if (live) notificarError(error); })
      .finally(() => { if (live) setCargandoDetalle(false); });
    return () => { live = false; };
  }, [apiGet, anio, provincia, red, detailScope, notificarError]);

  const rows = (resumen?.provincias || []).filter((p: any) => provinciaDeRed(p.provincia) && (!focus || p.provincia === focus));
  const maxProvince = Math.max(1, ...rows.map((p: any) => Number(p.total) || 0));
  const maxHeat = Math.max(1, ...establecimientos.map((e) => metric === 'pacientes' ? Number(e.pacientes) : Number(e.resultado_oficial)));
  const color = (v: number, max: number) => ['#e2e8f0', '#ccfbf1', '#5eead4', '#14b8a6', '#0f766e'][Math.min(4, Math.floor(v / max * 4))];
  const heat = (v: number) => HEAT[Math.min(4, Math.floor(v / maxHeat * 4))];
  const totalPatients = establecimientos.reduce((s, e) => s + Number(e.pacientes || 0), 0);
  const totalOfficial = establecimientos.reduce((s, e) => s + Number(e.resultado_oficial || 0), 0);

  const limpiarSeleccion = () => { setDistrito(''); setRed(''); setProvincia(null); setEess(null); };
  return <div aria-busy={cargandoMapa} className="relative flex min-h-0 flex-1 flex-col gap-3 overflow-auto bg-slate-50 p-4 sm:p-6">
    {errorMapa && !cargandoMapa && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">No se pudo completar la carga del mapa: {errorMapa}</div>}
    <section className="shrink-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm" aria-label="Filtros del mapa por provincias">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-slate-700">Filtros del mapa por provincias</h2>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Kpi label="Resultado oficial" value={fmt(totalOfficial)} />
          {(resumen?.pacientesDisponibles ?? catalogos?.pacientesDisponibles) && <Kpi label="Pacientes HIS (suma por EESS)" value={fmt(totalPatients)} />}
          {(provincia || red || distrito || eess) && <button type="button" onClick={limpiarSeleccion} className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-50">Limpiar selección</button>}
          {puedeRecalcular && <button onClick={onRecalcular} disabled={recalculando} title="Recalcular reglas contra el HIS" className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:cursor-wait disabled:opacity-60">{recalculando ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}{recalculando ? 'Recalculando…' : 'Recalcular'}</button>}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <label className="min-w-0 text-xs font-semibold text-slate-500">AÑO
          <select value={anio} onChange={(e) => setAnio(Number(e.target.value))} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500">
            {anios.map((valor: number) => <option key={valor} value={valor}>Año {valor}</option>)}
          </select>
        </label>
        <label className="min-w-0 text-xs font-semibold text-slate-500">RED
          <select className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500" value={red} onChange={(e) => { const value = e.target.value; setDistrito(''); setRed(value); setProvincia(provinciaDeRed(value)); setEess(null); }}><option value="">Todas las redes</option>{redesMapa.map((r: any) => <option key={r.nombre} value={r.nombre}>{r.nombre}</option>)}</select>
        </label>
        <label className="min-w-0 text-xs font-semibold text-slate-500">DISTRITO
          <select className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500" value={distrito} onChange={e => { setDistrito(e.target.value); setEess(null); }}><option value="">Todos los distritos</option>{distritos.map(d => <option key={d} value={d}>{d}</option>)}</select>
        </label>
        <label className="min-w-0 text-xs font-semibold text-slate-500">INTENSIDAD POR
          <select className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500" value={metric} onChange={(e) => setMetric(e.target.value as any)}><option value="oficial">Resultado oficial</option>{(resumen?.pacientesDisponibles ?? catalogos?.pacientesDisponibles) && <option value="pacientes">Pacientes únicos HIS</option>}</select>
        </label>
      </div>
    </section>
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_350px]">
      <section className="rounded-xl border bg-white p-3 shadow-sm"><h3 className="font-semibold text-slate-800">{provincia ? `Resultados y establecimientos en ${provincia}` : 'Resultados y establecimientos por provincia'}</h3>{provincia && <p className="mb-2 text-xs text-slate-500">Distribución territorial por distrito con ubicaciones GPS registradas.</p>}
        <MapaLeaflet provincia={provincia} distrito={distrito === 'Sin distrito' ? '' : distrito} establecimientos={establecimientos} metric={metric} selected={eess} ready={loadedScope === detailScope} onSelect={setEess} onLoadingChange={setCargandoGeo} />
        {provincia && <p className="mt-2 text-[11px] text-slate-500">Datos HIS agrupados por EESS; no se muestran ubicaciones personales.</p>}
      </section>
      <section className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-teal-700">{eess ? 'Ficha del establecimiento' : 'Directorio territorial'}</p>
            <h3 className="mt-0.5 truncate text-sm font-semibold text-slate-900">{eess?.nombre || (provincia ? `Establecimientos · ${distrito || provincia}` : 'Detalle por provincia')}</h3>
            {eess && <p className="mt-0.5 truncate text-xs text-slate-500">{[eess.distrito, eess.microred, eess.red].filter(Boolean).join(' · ') || 'Red no especificada'}</p>}
          </div>
          {eess && !validGPS(eess) && <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-medium text-amber-700"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" />GPS pendiente</span>}
        </div>
        {(provincia || eess) ? <>
        {eess && <div className="mb-3 rounded-xl border border-teal-100 bg-gradient-to-br from-teal-50 via-white to-slate-50 p-3">
          <div className={`grid gap-2 ${(resumen?.pacientesDisponibles ?? catalogos?.pacientesDisponibles) ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <div className="rounded-lg border border-white bg-white/90 p-2.5 shadow-sm"><div className="flex items-center gap-1.5 text-[10px] font-medium text-slate-500"><Activity size={13} className="text-teal-700"/>Resultado oficial</div><div className="mt-1 text-lg font-semibold leading-tight text-slate-900">{fmt(eess.resultado_oficial)}</div><p className="mt-0.5 text-[10px] text-slate-400">Atenciones registradas</p></div>
            {(resumen?.pacientesDisponibles ?? catalogos?.pacientesDisponibles) && <div className="rounded-lg border border-white bg-white/90 p-2.5 shadow-sm"><div className="flex items-center gap-1.5 text-[10px] font-medium text-slate-500"><UsersRound size={13} className="text-indigo-600"/>Pacientes HIS</div><div className="mt-1 text-lg font-semibold leading-tight text-slate-900">{fmt(eess.pacientes)}</div><p className="mt-0.5 text-[10px] text-slate-400">Personas únicas</p></div>}
          </div>
          <div className="mt-2.5 flex min-w-0 items-center gap-2 rounded-lg bg-white/75 px-2.5 py-2"><MapPin size={15} className="shrink-0 text-teal-700"/><div className="min-w-0"><p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Ubicación GPS</p><p className="truncate font-mono text-[10px] text-slate-600">{validGPS(eess) ? `${Number(eess.latitud).toFixed(6)}, ${Number(eess.longitud).toFixed(6)}` : 'Sin coordenadas verificadas'}</p></div>{validGPS(eess) && <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-[10px] font-medium text-teal-700"><Navigation size={12}/>En el mapa</span>}</div>
          <button onClick={() => onOpenNominal?.(eess)} className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-3 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-800 hover:shadow-md"><ShieldCheck size={15}/>Abrir reporte nominal protegido</button>
        </div>}
        <div className="max-h-[520px] overflow-auto"><table className="w-full text-xs"><thead className="sticky top-0 bg-white"><tr className="border-b text-slate-500"><th className="py-2 text-left">Establecimiento</th><th className="text-right">Oficial</th>{(resumen?.pacientesDisponibles ?? catalogos?.pacientesDisponibles) && <th className="text-right">Pacientes HIS</th>}</tr></thead><tbody>{!establecimientos.length && <tr><td colSpan={3} className="py-6 text-slate-500">No hay establecimientos registrados para esta selección.</td></tr>}{establecimientos.map((e) => <tr key={e.id} onClick={() => setEess(e)} className="cursor-pointer border-b hover:bg-teal-50"><td className="py-2 pr-2 font-medium">{e.nombre}<div className="text-[10px] font-normal text-slate-400">{e.latitud == null ? 'GPS pendiente' : `${e.red} · ${e.microred || ''}`}</div></td><td className="text-right">{fmt(e.resultado_oficial)}</td>{(resumen?.pacientesDisponibles ?? catalogos?.pacientesDisponibles) && <td className="text-right">{fmt(e.pacientes)}</td>}</tr>)}</tbody></table></div>
      </> : <div className="max-h-[520px] overflow-auto"><table className="w-full text-sm"><thead><tr className="border-b text-xs text-slate-500"><th className="py-2 text-left">Provincia</th><th className="text-right">EESS</th><th className="text-right">Resultado</th></tr></thead><tbody>{rows.map((r: any) => <tr key={r.provincia} onClick={() => { setDistrito(''); setProvincia(r.provincia); }} className="cursor-pointer border-b hover:bg-teal-50"><td className="py-2 font-medium">{r.provincia}</td><td className="text-right">{fmt(r.establecimientos)}</td><td className="text-right font-semibold">{fmt(r.total)}</td></tr>)}</tbody></table></div>}</section>
    </div>
  </div>;
}

function Kpi({ label, value }: any) { return <div className="rounded-lg border bg-white px-3 py-1.5"><div className="text-[9px] font-semibold uppercase tracking-wide text-slate-500">{label}</div><div className="text-lg font-bold leading-tight text-teal-700">{value || '0'}</div></div>; }
