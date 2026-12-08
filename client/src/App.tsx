import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import MapaDrilldown from './MapaDrilldown';
import Swal from 'sweetalert2';
import 'sweetalert2/dist/sweetalert2.min.css';
import {
  Stethoscope,
  Activity,
  Eye,
  Droplet,
  HeartPulse,
  Network,
  BarChart3,
  Plus,
  Edit2,
  Trash2,
  X,
  EyeOff,
  Save,
  Search,
  Download,
  Upload,
  Database,
  Users,
  AlertCircle,
  FileText,
  RefreshCw,
  Loader2,
  CheckCircle2,
  ChevronRight,
  ChevronLeft,
  Menu,
  Table2,
  LogOut,
  UserCog,
  ShieldCheck,
  Lock,
  Mail,
  User as UserIcon,
  Power,
  Map as MapIcon
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell
} from 'recharts';

const API = import.meta.env.VITE_API_URL || '/api';

const ICONOS: Record<string, any> = {
  SALUD_BUCAL: Stethoscope,
  SALUD_OCULAR: Eye,
  NO_TRANSMISIBLE: Activity,
  PROMSA: Users,
  METALES_PESADOS: Droplet,
  DIABETES: Droplet,
  HIPERTENSION: HeartPulse,
  OTRAS: FileText
};

const TITULOS_FILTROS_AMPLIOS: Record<string, string> = {
  PROMSA: 'Filtros de PROMSA',
  METALES_PESADOS: 'Filtros de Metales Pesados',
  NO_TRANSMISIBLE: 'Filtros de Daños No Transmisibles',
  SALUD_OCULAR: 'Filtros de Salud Ocular',
  SALUD_BUCAL: 'Filtros de Salud Bucal'
};

const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

const FILTROS_MATRIZ_INICIALES = { mes: '', red: '', microred: '', idEstablecimiento: '', dni: '', codigoIndicador: '' };

const UNIDADES = ['Atención', 'Persona', 'Caso', 'Caso Tratado', 'Procedimiento', 'Número', 'Normal/Alt', 'Sumar Lab (Piezas)'];
const FUENTES = ['Operacional', 'Sintaxis PPR', 'Manual'];
const SEXOS = ['Ambos', 'Femenino', 'Masculino'];

const fmt = (n: any) => new Intl.NumberFormat('es-PE').format(Number(n) || 0);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Etiqueta de la unidad de medida segun el catalogo UnidadesMedida. */
function etiquetaUnidad(item: any) {
  const unidad = String(item?.unidad || '').toUpperCase();
  const total = Number(item?.total) || 0;
  const plural = total === 1 ? '' : 's';
  if (unidad === 'PERSONA') return total === 1 ? 'persona' : 'personas';
  if (unidad === 'CASO') return total === 1 ? 'caso' : 'casos';
  if (unidad === 'FAMILIA') return total === 1 ? 'familia' : 'familias';
  if (unidad === 'ATENCION' || unidad === 'ATENCIÓN') return total === 1 ? 'atención' : 'atenciones';
  if (unidad === 'SUMA_LAB') return 'suma lab';
  return `registro${plural}`;
}

const TIPO_DX_LABEL = {
  D: 'D (Definitivo)',
  P: 'P (Presuntivo)',
  R: 'R (Reiterativo)'
};

const TOKEN_KEY = 'pp0018.token';
const USUARIO_KEY = 'pp0018.usuario';
const OTP_CHALLENGE_KEY = 'pp0018.auth.challenge';
const OTP_CHALLENGE_TTL_MS = 10 * 60 * 1000;

function leerDesafioOtpPendiente() {
  try {
    const pendiente = JSON.parse(localStorage.getItem(OTP_CHALLENGE_KEY) || 'null');
    if (!pendiente?.challengeId || !Number.isFinite(Number(pendiente.expiraEn)) || Number(pendiente.expiraEn) <= Date.now()) {
      localStorage.removeItem(OTP_CHALLENGE_KEY);
      return null;
    }
    return pendiente;
  } catch { return null; }
}
function guardarDesafioOtpPendiente(desafio: any) {
  try { localStorage.setItem(OTP_CHALLENGE_KEY, JSON.stringify(desafio)); } catch { /* almacenamiento opcional */ }
}
function borrarDesafioOtpPendiente() {
  try { localStorage.removeItem(OTP_CHALLENGE_KEY); } catch { /* ignorar */ }
}
function segundosParaReenviar(desafio: any) {
  return Math.max(0, Math.ceil((Number(desafio?.reenviarEn || 0) - Date.now()) / 1000));
}

let tokenActual = '';
let refreshPromise: Promise<boolean> | null = null;
let alExpirarSesion: (() => void) | null = null;
try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USUARIO_KEY); } catch { /* limpia JWT antiguo */ }

export function registrarExpiracionSesion(fn: () => void) {
  alExpirarSesion = fn;
}
function guardarSesion(token: string) {
  tokenActual = token;
  try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USUARIO_KEY); } catch { /* el JWT nunca se persiste */ }
}
function olvidarSesion() {
  tokenActual = '';
  try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USUARIO_KEY); } catch { /* ignorar */ }
}
function cabeceras(extra: Record<string, string> = {}) {
  return tokenActual ? { ...extra, Authorization: 'Bearer ' + tokenActual } : extra;
}
async function renovarAcceso(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  const ejecutar = async () => {
    try {
      const res = await fetch(API + '/auth/refresh', { method: 'POST', credentials: 'include' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        if (res.status === 401) tokenActual = '';
        return false;
      }
      tokenActual = data.token;
      return true;
    } catch { return false; }
  };
  const locks = (navigator as any).locks;
  refreshPromise = Promise.resolve(locks?.request
    ? locks.request('pp0018-auth-refresh', ejecutar)
    : ejecutar()).then(Boolean).catch(() => false).finally(() => { refreshPromise = null; });
  return refreshPromise;
}
async function fetchAutenticado(path: string, init: RequestInit = {}, renovar = true): Promise<Response> {
  const enviar = () => {
    const headers = new Headers(init.headers || {});
    if (tokenActual) headers.set('Authorization', 'Bearer ' + tokenActual);
    return fetch(API + path, { ...init, headers, credentials: 'include' });
  };
  let res = await enviar();
  const rutaPublica = ['/auth/login', '/auth/verify-code', '/auth/resend-code', '/auth/refresh', '/auth/logout'].some((route) => path.startsWith(route));
  if (res.status === 401 && renovar && tokenActual && !rutaPublica) {
    if (await renovarAcceso()) res = await enviar();
    else { olvidarSesion(); alExpirarSesion?.(); }
  }
  if (res.status === 401 && tokenActual && !rutaPublica) {
    olvidarSesion();
    alExpirarSesion?.();
  }
  return res;
}
async function apiGet(path: string): Promise<any> {
  const res = await fetchAutenticado(path);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error ' + res.status);
  return data;
}
async function apiSend(path: string, method: string, body?: any): Promise<any> {
  const res = await fetchAutenticado(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error ' + res.status);
  return data;
}

const SidebarItem = ({ icon: Icon, label, isActive, onClick, badge, compact = false }: any) => (
  <button
    onClick={onClick}
    title={compact ? label : undefined}
    className={`w-full flex items-center ${compact ? 'justify-center px-2' : 'gap-2 px-3 ml-2 w-[calc(100%-0.5rem)]'} py-1.5 rounded-lg text-xs font-medium transition-colors ${
      isActive
        ? 'bg-teal-600 text-white shadow-md'
        : 'text-slate-300 hover:bg-slate-800/60 hover:text-teal-300'
    }`}
  >
    <Icon size={16} className={`shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
    {!compact && <span className="truncate flex-1 text-left">{label}</span>}
    {!compact && badge !== undefined && (
      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${isActive ? 'bg-teal-700 text-teal-100' : 'bg-slate-800 text-slate-400'}`}>
        {badge}
      </span>
    )}
  </button>
);

const SidebarSeccion = ({ titulo, abierta, onToggle, children, icono: Icono, compact = false }: any) => (
  <div className="pt-2">
    <button
      onClick={onToggle}
      className={`w-full flex items-center ${compact ? 'justify-center px-2' : 'gap-2 px-2'} rounded-lg py-1.5 text-sm font-bold text-slate-400 hover:bg-slate-800/50 hover:text-slate-200 uppercase tracking-wider transition-colors`}
      title={`${titulo}: ${abierta ? 'contraer sección' : 'expandir sección'}`}
      aria-expanded={abierta}
      aria-label={titulo}
    >
      {Icono && <Icono size={14} className="shrink-0" />}
      {!compact && <span className="flex-1 text-left whitespace-nowrap">{titulo}</span>}
    </button>
    {abierta && (
      <div className={`mt-1 space-y-0.5 ${compact ? '' : 'ml-2'}`}>
        {children}
      </div>
    )}
  </div>
);

function BadgeFuente({ fuente }: any) {
  let style = 'bg-slate-100 text-slate-700 border-slate-200';
  if (fuente === 'Operacional') style = 'bg-blue-50 text-blue-700 border-blue-200';
  if (fuente === 'Sintaxis PPR') style = 'bg-purple-50 text-purple-700 border-purple-200';
  if (fuente === 'Manual') style = 'bg-orange-50 text-orange-700 border-orange-200';
  return (
    <span title={fuente || 'Sin fuente'} className={`inline-flex max-w-full items-center whitespace-nowrap px-2 py-0.5 rounded text-[10px] font-bold border uppercase tracking-wider ${style}`}>
      <Database size={10} className="mr-1 shrink-0 opacity-70" />
      <span className="truncate">{fuente || '—'}</span>
    </span>
  );
}

export default function App() {
  const [usuario, setUsuario] = useState<any>(null);
  const [verificandoSesion, setVerificandoSesion] = useState(true);
  const [cargandoInicial, setCargandoInicial] = useState(false);
  const [estrategias, setEstrategias] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState('SALUD_BUCAL');
  const [secciones, setSecciones] = useState<Record<string, boolean>>(() => {
    try {
      return { estrategias: true, reportes: true, analisis: true, administracion: true, ...JSON.parse(localStorage.getItem('pp0018.secciones') || '{}') };
    } catch {
      return { estrategias: true, reportes: true, analisis: true, administracion: true };
    }
  });
  const [sidebarCompact, setSidebarCompact] = useState(false);
  const [menuMovilAbierto, setMenuMovilAbierto] = useState(false);
  const [menuPerfilAbierto, setMenuPerfilAbierto] = useState(false);
  const [perfilAbierto, setPerfilAbierto] = useState(false);
  const [anio, setAnio] = useState(new Date().getFullYear());
  const [anios, setAnios] = useState<any[]>([]);
  const [reglas, setReglas] = useState<any[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filtroProducto, setFiltroProducto] = useState('');
  const [filtroSubproducto, setFiltroSubproducto] = useState('');

  useEffect(() => {
    if (!menuMovilAbierto) return;
    const cerrarConEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuMovilAbierto(false);
    };
    window.addEventListener('keydown', cerrarConEscape);
    return () => window.removeEventListener('keydown', cerrarConEscape);
  }, [menuMovilAbierto]);

  const navegarDesdeSidebar = (tab: string) => {
    setActiveTab(tab);
    setMenuMovilAbierto(false);
    setPerfilAbierto(false);
  };

  const [resumen, setResumen] = useState<any>(null);
  const [establecimientos, setEstablecimientos] = useState<any[]>([]);
  const [filtroEstId, setFiltroEstId] = useState('');
  const [filtroRed, setFiltroRed] = useState('');
  const [filtroMicrored, setFiltroMicrored] = useState('');
  // Solo establecimientos públicos. Se excluye explícitamente PRIVADO y, si el
  // catálogo no trae sector, no se descarta el registro.
  const establecimientosFiltrados = useMemo(
    () => establecimientos.filter((e: any) => {
      const sector = String(e.descripcion_sector || '').trim();
      if (!sector) return true;
      if (/privado/i.test(sector)) return false;
      return /gobierno regional/i.test(sector);
    }),
    [establecimientos]
  );
  const redesDisponibles = useMemo(
    () => [...new Set(establecimientosFiltrados.map((e: any) => String(e.red || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')),
    [establecimientosFiltrados]
  );
  const microredesDisponibles = useMemo(
    () => [...new Set(establecimientosFiltrados
      .filter((e: any) => !filtroRed || String(e.red || '').trim() === filtroRed)
      .map((e: any) => String(e.microred || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')),
    [establecimientosFiltrados, filtroRed]
  );
  const establecimientosDisponibles = useMemo(
    () => establecimientosFiltrados.filter((e: any) =>
      (!filtroRed || String(e.red || '').trim() === filtroRed) &&
      (!filtroMicrored || String(e.microred || '').trim() === filtroMicrored)
    ),
    [establecimientosFiltrados, filtroRed, filtroMicrored]
  );
  const [filtroMes, setFiltroMes] = useState('');
  const [filtroReporteEstrategia, setFiltroReporteEstrategia] = useState('');

  const [sincronizando, setSincronizando] = useState(false);
  const [progresoSync, setProgresoSync] = useState<any>(null);
  const [toastSync, setToastSync] = useState<string | null>(null);
  const [confirmacionSyncAbierta, setConfirmacionSyncAbierta] = useState(false);
  const [ultimoSync, setUltimoSync] = useState<any>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalUsuario, setModalUsuario] = useState<any>(null);
  const [usuariosRefreshKey, setUsuariosRefreshKey] = useState(0);
  const [editingRule, setEditingRule] = useState<any>(null);
  const [formData, setFormData] = useState<any>(null);
  const [guardando, setGuardando] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [eessInicialNominal, setEessInicialNominal] = useState<any>(null);
  const [cargandoMapa, setCargandoMapa] = useState(false);
  const esReporte = activeTab === 'REPORTE';
  const esNominal = activeTab === 'NOMINAL';
  const esMapa = activeTab === 'MAPA';
  const esUsuarios = activeTab === 'USUARIOS';
  const esPerfil = perfilAbierto;
  const esPromsa = activeTab === 'PROMSA';
  const tituloFiltrosAmplios = TITULOS_FILTROS_AMPLIOS[activeTab] || '';
  const usaFiltrosAmplios = Boolean(tituloFiltrosAmplios);
  const esAdmin = usuario?.rol === 'ADMIN';

  const cerrarSesion = useCallback(() => {
    void fetch(API + '/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    olvidarSesion();
    setUsuario(null);
    setEstrategias([]);
    setReglas([]);
    setResumen(null);
    setError(null);
    setAviso(null);
  }, []);

  useEffect(() => {
    registrarExpiracionSesion(cerrarSesion);
  }, [cerrarSesion]);

  useEffect(() => {
    localStorage.setItem('pp0018.secciones', JSON.stringify(secciones));
  }, [secciones]);

  const alternarSeccion = (clave: string) =>
    setSecciones((prev) => ({ ...prev, [clave]: !prev[clave] }));

  /* -------------------------------------------------------------------------------------- */
  /* Sesion                                                                                 */
  /* -------------------------------------------------------------------------------------- */
  useEffect(() => {
    let activo = true;
    (async () => {
      try {
        const restaurada = await renovarAcceso();
        if (!restaurada) return;
        const data = await apiGet('/auth/me');
        if (activo) setUsuario(data.usuario);
      } catch {
        olvidarSesion();
        if (activo) setUsuario(null);
      } finally {
        if (activo) setVerificandoSesion(false);
      }
    })();
    return () => { activo = false; };
  }, []);

  const iniciarSesion = async (identificador: string, password: string, captchaToken: string) => {
    return apiSend('/auth/login', 'POST', { identificador, password, captchaToken });
  };

  const completarInicioSesion = (data: any) => {
    guardarSesion(data.token);
    setUsuario(data.usuario);
    setPerfilAbierto(false);
    setMenuPerfilAbierto(false);
    setError(null);
  };

  const estrategiaActual = useMemo(
    () => estrategias.find((e) => e.codigo === activeTab) || null,
    [estrategias, activeTab]
  );

  /* -------------------------------------------------------------------------------------- */
  /* Carga inicial                                                                          */
  /* -------------------------------------------------------------------------------------- */
  useEffect(() => {
    if (!usuario) return;
    let activo = true;
    setCargandoInicial(true);
    (async () => {
      try {
        const [ests, yrs, eess] = await Promise.all([
          apiGet('/estrategias'),
          apiGet('/anios'),
          apiGet('/establecimientos'),
          new Promise((resolve) => setTimeout(resolve, 3000))
        ]);
        setEstrategias(ests);
        setEstablecimientos(eess);
        const listaAnios = (yrs || []).filter(Boolean);
        setAnios(listaAnios);
        if (listaAnios.length) setAnio((prev) => (listaAnios.includes(prev) ? prev : listaAnios[0]));
        setActiveTab((prev) => {
          if (prev === 'NOMINAL') return prev;
          if (prev === 'REPORTE' && usuario.rol === 'ADMIN') return prev;
          if (prev === 'USUARIOS' && usuario.rol === 'ADMIN') return prev;
          const codigos = (ests || []).map((e: any) => e.codigo);
          return codigos.includes(prev) ? prev : (codigos[0] || 'SALUD_BUCAL');
        });
      } catch (e) {
        if (activo) setError(msg(e));
      } finally {
        if (activo) setCargandoInicial(false);
      }
    })();
    return () => { activo = false; };
  }, [usuario?.id_usuario]);

  /* -------------------------------------------------------------------------------------- */
  /* Reglas                                                                                 */
  /* -------------------------------------------------------------------------------------- */
  const cargarReglas = useCallback(async () => {
    if (!usuario) return false;
    if (!activeTab || activeTab === 'REPORTE' || activeTab === 'USUARIOS' || activeTab === 'NOMINAL' || activeTab === 'MAPA') return false;
    setCargando(true);
    setError(null);
    try {
      const data = await apiGet(`/reglas?estrategia=${encodeURIComponent(activeTab)}&anio=${anio}`);
      setReglas(data.reglas || []);
      return true;
    } catch (e) {
      setError(msg(e));
      return false;
    } finally {
      setCargando(false);
    }
  }, [activeTab, anio, usuario]);

  useEffect(() => { cargarReglas(); }, [cargarReglas]);

  useEffect(() => {
    if (!toastSync) return;
    const timer = window.setTimeout(() => setToastSync(null), 6000);
    return () => window.clearTimeout(timer);
  }, [toastSync]);

  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(null), 6000);
    return () => window.clearTimeout(timer);
  }, [error]);

  useEffect(() => {
    if (!aviso || sincronizando) return;
    const timer = window.setTimeout(() => setAviso(null), 5000);
    return () => window.clearTimeout(timer);
  }, [aviso, sincronizando]);

  // Al cambiar de estrategia o de año, los filtros de producto/subproducto dejan de aplicar.
  useEffect(() => {
    setFiltroProducto('');
    setFiltroSubproducto('');
  }, [activeTab, anio]);

  // El subproducto depende del producto seleccionado.
  useEffect(() => {
    setFiltroSubproducto('');
  }, [filtroProducto]);

  /* -------------------------------------------------------------------------------------- */
  /* Reporte                                                                                */
  /* -------------------------------------------------------------------------------------- */
  const cargarResumen = useCallback(async () => {
    if (!usuario || usuario.rol !== 'ADMIN') return false;
    setCargando(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (anio) params.set('anio', String(anio));
      if (filtroMes) params.set('mes', filtroMes);
      if (filtroEstId) params.set('id_establecimiento', filtroEstId);
      if (filtroRed) params.set('red', filtroRed);
      if (filtroMicrored) params.set('microred', filtroMicrored);
      if (filtroReporteEstrategia) params.set('estrategia', filtroReporteEstrategia);
      const data = await apiGet(`/resumen?${params.toString()}`);
      setResumen(data);
      const estado = await apiGet(`/sync/estado?anio=${anio}`);
      setUltimoSync(estado.estado);
      return true;
    } catch (e) {
      setError(msg(e));
      return false;
    } finally {
      setCargando(false);
    }
  }, [anio, filtroMes, filtroEstId, filtroRed, filtroMicrored, filtroReporteEstrategia, usuario]);

  useEffect(() => {
    if (esReporte) cargarResumen();
  }, [esReporte, cargarResumen]);

  /* -------------------------------------------------------------------------------------- */
  /* Sincronizacion                                                                         */
  /* -------------------------------------------------------------------------------------- */
  const ejecutarSync = () => {
    if (sincronizando) return;
    setConfirmacionSyncAbierta(true);
  };

  const confirmarSync = async () => {
    if (sincronizando) return;
    setConfirmacionSyncAbierta(false);
    setSincronizando(true);
    setError(null);
    setAviso(null);
    setToastSync(null);
    setProgresoSync({ porcentaje: 1, etapa: 'his', mensaje: 'Iniciando sincronización', detalle: 'Preparando la actualización del año ' + anio + '.' });
    try {
      await apiSend('/sync', 'POST', { anio });
      let consultando = false;
      let intervalo: number | undefined;
      const consultarAvance = async () => {
        if (consultando) return;
        consultando = true;
        try {
          const respuesta = await apiGet(`/sync/estado?anio=${anio}`);
          if (respuesta.progreso) setProgresoSync(respuesta.progreso);
          if (!respuesta.en_proceso) {
            if (intervalo !== undefined) window.clearInterval(intervalo);
            const resultado = respuesta.estado;
            setUltimoSync(resultado);
            if (resultado?.estado !== 'OK') {
              setError(`La sincronización falló: ${resultado?.mensaje || respuesta.progreso?.detalle || 'error desconocido'}`);
              setSincronizando(false);
              return;
            }
            setProgresoSync((actual: any) => ({ ...actual, porcentaje: 99, etapa: 'resumen', mensaje: 'Actualizando reporte', detalle: 'El cálculo terminó; cargando los resultados nuevos.' }));
            const reporteActualizado = esReporte ? await cargarResumen() : await cargarReglas();
            if (reporteActualizado) {
              const filas = Number(resultado.filas_staging || 0);
              setProgresoSync((actual: any) => ({ ...actual, porcentaje: 100, etapa: 'completo', mensaje: 'Actualización completada', detalle: filas.toLocaleString('es-PE') + ' filas procesadas.' }));
                            setToastSync('Datos actualizados correctamente: ' + filas.toLocaleString('es-PE') + ' filas procesadas.');
            }
            setSincronizando(false);
          }
        } catch (e) {
          if (intervalo !== undefined) window.clearInterval(intervalo);
          setError('No se pudo consultar el avance de la sincronización: ' + msg(e));
          setSincronizando(false);
        } finally {
          consultando = false;
        }
      };
      intervalo = window.setInterval(consultarAvance, 1000);
    } catch (e) {
      setError(msg(e));
      setSincronizando(false);
    }
  };

  /* -------------------------------------------------------------------------------------- */
  /* CRUD                                                                                   */
  /* -------------------------------------------------------------------------------------- */
  const handleOpenModal = (rule: any = null) => {
    setError(null);
    if (rule) {
      setEditingRule(rule);
      setFormData({
        id_regla: rule.id_regla,
        estrategia: rule.estrategia_codigo,
        subproducto: rule.subproducto || '',
        proceso: rule.proceso || '',
        unidad_medida: rule.unidad_medida || 'Atención',
        fuente: rule.fuente || 'Operacional',
        codigos: [rule.codigos, rule.codigos_exclusion].filter(Boolean).join(', '),
        codigos_requeridos: rule.codigos_requeridos || '',
        tipo_dx: rule.tipo_dx || '',
        valor_lab: rule.valor_lab || '',
        rango_edad: rule.rango_edad || '',
        condicion_sexo: rule.condicion_sexo || 'Ambos',
        id_ups: rule.id_ups || '',
        pab_op: rule.pab_op || '',
        pab_femenino: rule.pab_femenino ?? '',
        pab_masculino: rule.pab_masculino ?? '',
        nivel_restriccion: rule.nivel_restriccion || '',
        restriccion: rule.restriccion || '',
        regla_original: rule.regla_original || ''
      });
    } else {
      setEditingRule(null);
      setFormData({
        id_regla: null,
        estrategia: activeTab === 'REPORTE' ? 'SALUD_BUCAL' : activeTab,
        subproducto: '',
        proceso: '',
        unidad_medida: 'Atención',
        fuente: 'Operacional',
        codigos: '',
        codigos_requeridos: '',
        tipo_dx: '',
        valor_lab: '',
        rango_edad: '',
        condicion_sexo: 'Ambos',
        id_ups: '',
        pab_op: '',
        pab_femenino: '',
        pab_masculino: '',
        nivel_restriccion: '',
        restriccion: '',
        regla_original: ''
      });
    }
    setIsModalOpen(true);
  };

  const handleInputChange = (e: any) => {
    const { name, value } = e.target;
    setFormData((prev: any) => ({ ...prev, [name]: value }));
  };

  const handleSave = async (e: any) => {
    e.preventDefault();
    if (!formData) return;
    setGuardando(true);
    setError(null);
    try {
      if (editingRule) {
        await apiSend(`/reglas/${editingRule.id_regla}`, 'PUT', formData);
        setAviso('Regla actualizada. Recalcule los resultados para ver el nuevo valor.');
      } else {
        await apiSend('/reglas', 'POST', formData);
        setAviso('Regla creada. Recalcule los resultados para ver el nuevo valor.');
      }
      setIsModalOpen(false);
      await cargarReglas();
      const ests = await apiGet('/estrategias');
      setEstrategias(ests);
    } catch (err) {
      setError(msg(err));
    } finally {
      setGuardando(false);
    }
  };

  const handleDelete = async (id: any) => {
    if (!window.confirm('¿Seguro que deseas eliminar esta regla?')) return;
    try {
      await apiSend(`/reglas/${id}`, 'DELETE');
      setAviso('Regla eliminada.');
      await cargarReglas();
      const ests = await apiGet('/estrategias');
      setEstrategias(ests);
    } catch (e) {
      setError(msg(e));
    }
  };

  /* -------------------------------------------------------------------------------------- */
  /* Importar / exportar                                                                    */
  /* -------------------------------------------------------------------------------------- */
  const handleExport = () => {
    if (!reglas.length) return;
    const cols = ['id_regla', 'estrategia', 'subproducto', 'proceso', 'unidad_medida', 'codigos', 'codigos_requeridos', 'codigos_exclusion', 'tipo_dx', 'valor_lab', 'rango_edad', 'condicion_sexo', 'id_ups', 'pab_op', 'pab_femenino', 'pab_masculino', 'restriccion', 'nivel_restriccion', 'valor'];
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [cols.join(';'), ...reglas.map((r) => cols.map((c) => esc(r[c])).join(';'))].join('\r\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `matriz_pp0018_${activeTab}_${anio}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportClick = () => fileInputRef.current?.click();

  const handleImportFile = async (e: any) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const texto = await file.text();
      const data = JSON.parse(texto);
      const lista = Array.isArray(data) ? data : data.reglas;
      if (!Array.isArray(lista)) throw new Error('El archivo no contiene una lista de reglas');
      if (!window.confirm(`Se importarán ${lista.length} reglas y se reemplazarán las existentes. ¿Continuar?`)) return;
      setCargando(true);
      const res = await apiSend('/importar', 'POST', { reglas: lista });
      setAviso(`Importación completada: ${res.insertadas} reglas.`);
      const [ests] = await Promise.all([apiGet('/estrategias')]);
      setEstrategias(ests);
      await cargarReglas();
    } catch (err) {
      setError(msg(err));
    } finally {
      setCargando(false);
    }
  };

  /* -------------------------------------------------------------------------------------- */
  /* Filtro local                                                                           */
  /* -------------------------------------------------------------------------------------- */
  const productosFiltro = useMemo(() => {
    const mapa = new Map<string, any>();
    for (const r of reglas) {
      const clave = r.id_producto == null ? 'null' : String(r.id_producto);
      if (!mapa.has(clave)) {
        mapa.set(clave, { id: clave, nombre: r.producto || 'Sin producto asignado' });
      }
    }
    return [...mapa.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [reglas]);

  const subproductosFiltro = useMemo(() => {
    const mapa = new Map<string, any>();
    for (const r of reglas) {
      if (filtroProducto && String(r.id_producto ?? 'null') !== filtroProducto) continue;
      const clave = String(r.id_subproducto);
      if (!mapa.has(clave)) {
        mapa.set(clave, {
          id: clave,
          codigo: r.codigo_subproducto || '',
          nombre: r.subproducto || ''
        });
      }
    }
    return [...mapa.values()].sort((a, b) =>
      `${a.codigo} ${a.nombre}`.localeCompare(`${b.codigo} ${b.nombre}`, 'es')
    );
  }, [reglas, filtroProducto]);

  const filteredRules = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return reglas.filter((r) => {
      if (filtroProducto && String(r.id_producto ?? 'null') !== filtroProducto) return false;
      if (filtroSubproducto && String(r.id_subproducto) !== filtroSubproducto) return false;
      if (!q) return true;
      return (
        (r.subproducto || '').toLowerCase().includes(q) ||
        (r.codigos || '').toLowerCase().includes(q) ||
        (r.codigos_requeridos || '').toLowerCase().includes(q) ||
        (r.proceso || '').toLowerCase().includes(q) ||
        (r.regla_original || '').toLowerCase().includes(q)
      );
    });
  }, [reglas, searchQuery, filtroProducto, filtroSubproducto]);

  const porMesData = useMemo(
    () => (resumen?.porMes || []).map((m: any) => ({ ...m, nombre: MESES[m.mes - 1] || `Mes ${m.mes}` })),
    [resumen]
  );

  const topEessData = useMemo(
    () => (resumen?.porEstablecimiento || []).slice(0, 10).map((e: any) => ({
      ...e,
      nombre: e.establecimiento?.length > 22 ? `${e.establecimiento.slice(0, 22)}…` : e.establecimiento
    })),
    [resumen]
  );

  /* -------------------------------------------------------------------------------------- */
  /* Render                                                                                 */
  /* -------------------------------------------------------------------------------------- */
  if (verificandoSesion) {
    return (
      <div className="h-screen flex flex-col items-center justify-center gap-3 bg-slate-900 text-slate-300">
        <Loader2 size={32} className="animate-spin text-teal-400" />
        <p className="text-sm">Verificando sesión…</p>
      </div>
    );
  }

  if (!usuario) {
    return <LoginScreen onLogin={iniciarSesion} onAuthenticated={completarInicioSesion} />;
  }

  if (cargandoInicial) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="flex items-center gap-3">
            <div className="bg-teal-500 p-2.5 rounded-xl shadow-lg">
              <Activity size={28} className="text-white" />
            </div>
            <div className="text-left">
              <h1 className="text-white font-bold text-xl leading-tight">OGESS <span className="text-teal-400">Bajo Mayo</span></h1>
              <p className="text-slate-400 text-xs">Supervisión PP0018 · HIS</p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-slate-300 text-sm">
            <Loader2 size={18} className="animate-spin text-teal-400" />
            <span>Cargando información del sistema…</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-100 font-sans text-slate-900">
      <header className="z-30 flex h-16 shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900 pl-[17.5px] pr-4 text-white shadow-sm sm:pr-6">
        <div className="flex min-w-0 items-center gap-3">
          <button onClick={() => setMenuMovilAbierto((abierto) => !abierto)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-slate-800 hover:text-teal-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 sm:hidden" title={menuMovilAbierto ? 'Cerrar menú' : 'Abrir menú'} aria-label={menuMovilAbierto ? 'Cerrar menú' : 'Abrir menú'} aria-expanded={menuMovilAbierto} aria-controls="app-sidebar">
            {menuMovilAbierto ? <X size={20} /> : <Menu size={20} />}
          </button>
          <button onClick={() => setSidebarCompact((compacto) => !compacto)} className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-slate-800 hover:text-teal-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 sm:flex" title={sidebarCompact ? 'Expandir menu' : 'Contraer menu'} aria-label={sidebarCompact ? 'Expandir menu' : 'Contraer menu'} aria-expanded={!sidebarCompact}>
            <Menu size={20} />
          </button>
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="rounded-lg bg-teal-500 p-1.5"><Activity size={21} className="text-white" /></div>
            <div className="min-w-0"><h2 className="whitespace-nowrap text-base font-bold leading-tight">OGESS <span className="text-teal-400">Bajo Mayo</span></h2><p className="whitespace-nowrap text-xs text-slate-400">Gesti&#243;n PP0018 &#183; HIS</p></div>
          </div>
        </div>
        <div className="relative ml-3 shrink-0">
          <button onClick={() => setMenuPerfilAbierto((abierto) => !abierto)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 sm:gap-3 sm:px-3" aria-haspopup="menu" aria-expanded={menuPerfilAbierto} aria-label="Abrir perfil">
            <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-slate-700 text-teal-300">{usuario.foto_perfil ? <img src={usuario.foto_perfil} alt="" className="h-full w-full object-cover" /> : <UserIcon size={19} />}</span>
            <span className="hidden max-w-52 sm:block"><span className="block truncate text-sm font-semibold">{usuario.nombre}</span><span className="block truncate text-xs text-slate-400">{usuario.rol === 'ADMIN' ? 'Administrador' : usuario.rol}</span></span>
            <ChevronRight size={15} className={`hidden text-slate-400 transition-transform sm:block ${menuPerfilAbierto ? 'rotate-90' : ''}`} />
          </button>
          {menuPerfilAbierto && <>
            <button className="fixed inset-0 z-40 cursor-default" onClick={() => setMenuPerfilAbierto(false)} aria-label="Cerrar menú de perfil" />
            <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-72 rounded-2xl border border-slate-200 bg-white p-2.5 text-slate-700 shadow-[0_18px_45px_-18px_rgba(15,23,42,.45)] ring-1 ring-black/5">
              <div className="flex items-center gap-3 rounded-xl bg-gradient-to-br from-teal-50 via-white to-slate-50 px-3 py-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-teal-500 to-teal-700 text-white shadow-sm shadow-teal-900/15">{usuario.foto_perfil ? <img src={usuario.foto_perfil} alt="" className="h-full w-full object-cover" /> : <UserIcon size={21} />}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-slate-900">{usuario.nombre}</p>
                  <span className="mt-1 inline-flex rounded-full border border-teal-200 bg-white/80 px-2 py-0.5 text-[10px] font-semibold text-teal-800">{usuario.rol === 'ADMIN' ? 'Administrador' : usuario.rol}</span>
                </div>
              </div>
              <div className="px-3 pb-3 pt-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Cuenta</p>
                <p className="mt-1 truncate text-xs font-medium text-slate-600">{usuario.usuario}</p>
              </div>
              <div className="border-t border-slate-100 pt-2">
                <button role="menuitem" onClick={() => { setMenuPerfilAbierto(false); setPerfilAbierto(true); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-slate-700 transition-colors hover:bg-teal-50 hover:text-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-700"><UserIcon size={16} /></span>
                  Mi perfil
                  <ChevronRight size={15} className="ml-auto text-slate-400" />
                </button>
                <button role="menuitem" onClick={() => { setMenuPerfilAbierto(false); cerrarSesion(); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-rose-700 transition-colors hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50"><LogOut size={16} /></span>
                  Cerrar sesión
                </button>
              </div>
            </div>
          </>}
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
      {/* Sidebar */}
      {menuMovilAbierto && <button type="button" className="fixed inset-x-0 bottom-0 top-16 z-40 bg-slate-950/50 sm:hidden" onClick={() => setMenuMovilAbierto(false)} aria-label="Cerrar menú de navegación" />}
      <aside id="app-sidebar" className={`${sidebarCompact ? 'sm:w-[72px]' : 'sm:w-64'} fixed bottom-0 left-0 top-16 z-50 flex w-64 shrink-0 flex-col bg-slate-900 shadow-xl transition-transform duration-200 sm:relative sm:inset-auto sm:z-20 sm:h-full sm:translate-x-0 sm:transition-[width] ${menuMovilAbierto ? 'translate-x-0' : '-translate-x-full sm:translate-x-0'}`}>
        <div className="hidden">
          <div className="bg-teal-500 p-1.5 rounded-lg shrink-0">
            <Activity size={21} className="text-white" />
          </div>
          {!sidebarCompact && <div className="whitespace-nowrap">
            <h2 className="text-white font-bold text-base leading-tight">OGESS <span className="text-teal-400">Bajo Mayo</span></h2>
            <p className="text-slate-400 text-xs">Gestión PP0018 · HIS</p>
          </div>}
          <button
            onClick={() => setSidebarCompact((compacto) => !compacto)}
            className="absolute right-0 top-1/2 z-30 flex h-7 w-7 translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-slate-700 bg-slate-900 p-0 text-slate-400 shadow-sm transition-colors hover:bg-slate-800 hover:text-teal-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
            title={sidebarCompact ? 'Expandir menú' : 'Contraer menú'}
            aria-label={sidebarCompact ? 'Expandir menú' : 'Contraer menú'}
            aria-expanded={!sidebarCompact}
          >
            {sidebarCompact ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
          </button>
        </div>

        <div className={`sidebar-navigation min-h-0 flex-1 overflow-x-hidden overflow-y-auto ${sidebarCompact ? 'p-2' : 'p-3'} space-y-0.5`}>
          <SidebarSeccion
            titulo="Estrategias"
            icono={FileText}
            abierta={secciones.estrategias}
            onToggle={() => alternarSeccion('estrategias')}
            compact={sidebarCompact}
          >
            {estrategias.map((e) => {
              const Icon = ICONOS[e.codigo] || FileText;
              return (
                <SidebarItem
                  key={e.codigo}
                  icon={Icon}
                  label={e.nombre}
                  badge={e.reglas_activas ?? e.reglas}
                  isActive={activeTab === e.codigo}
                  onClick={() => navegarDesdeSidebar(e.codigo)}
                  compact={sidebarCompact}
                />
              );
            })}
            {estrategias.length === 0 && (
              <p className="px-2 py-2 text-xs text-slate-500">Sin estrategias asignadas.</p>
            )}
          </SidebarSeccion>

          <SidebarSeccion
            titulo="Reportes"
            icono={Table2}
            abierta={secciones.reportes}
            onToggle={() => alternarSeccion('reportes')}
            compact={sidebarCompact}
          >
            <SidebarItem
              icon={Table2}
              label="Reportes Nominales"
              isActive={esNominal}
              onClick={() => navegarDesdeSidebar('NOMINAL')}
              compact={sidebarCompact}
            />
            <SidebarItem
              icon={MapIcon}
              label="Mapa por Provincias"
              isActive={esMapa}
              onClick={() => navegarDesdeSidebar('MAPA')}
              compact={sidebarCompact}
            />
          </SidebarSeccion>

          {esAdmin && (
            <SidebarSeccion
              titulo="Análisis"
              icono={BarChart3}
              abierta={secciones.analisis}
              onToggle={() => alternarSeccion('analisis')}
              compact={sidebarCompact}
            >
              <SidebarItem
                icon={BarChart3}
                label="Reporte de Extracción"
                isActive={esReporte}
                onClick={() => navegarDesdeSidebar('REPORTE')}
                compact={sidebarCompact}
              />
            </SidebarSeccion>
          )}

          {esAdmin && (
            <SidebarSeccion
              titulo="Administración"
              icono={ShieldCheck}
              abierta={secciones.administracion}
              onToggle={() => alternarSeccion('administracion')}
              compact={sidebarCompact}
            >
              <SidebarItem
                icon={UserCog}
                label="Usuarios y Roles"
                isActive={esUsuarios}
                onClick={() => navegarDesdeSidebar('USUARIOS')}
                compact={sidebarCompact}
              />
            </SidebarSeccion>
          )}
        </div>

        <div className="hidden">
          <div className={`hidden rounded-lg bg-slate-800/60 ${sidebarCompact ? 'p-1' : 'p-1.5'}`}>
            <div className={`flex items-center ${sidebarCompact ? 'justify-center' : 'gap-2'}`}>
              <div className="bg-slate-700 rounded-full p-1.5"><UserIcon size={14} className="text-teal-400" /></div>
              <div className={`${sidebarCompact ? 'hidden' : 'min-w-0 flex-1'}`}>
                <p className="text-slate-200 font-semibold truncate" title={usuario.nombre}>{usuario.nombre}</p>
                <p className="text-[10px] text-slate-400 truncate">{usuario.usuario} · {usuario.rol}</p>
              </div>
            </div>
            <div className={`mt-1.5 flex items-center gap-1 ${sidebarCompact ? 'flex-col' : ''}`}>
              <button
                onClick={cerrarSesion}
                className={`flex items-center justify-center gap-1 ${sidebarCompact ? 'h-8 w-8' : 'flex-1 px-2 py-1 text-[10px]'} rounded bg-slate-700 hover:bg-rose-600 text-slate-200 font-semibold transition-colors`}
                title="Cerrar sesión"
                aria-label="Cerrar sesión"
              >
                <LogOut size={12} className="shrink-0" /> {!sidebarCompact && 'Salir'}
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main */}
      <main className="relative isolate flex-1 flex flex-col min-w-0 min-h-0">
        {esMapa && cargandoMapa && <div role="status" aria-live="polite" className="absolute inset-0 z-[1000] flex items-center justify-center bg-slate-950/40 backdrop-blur-[1px]">
          <div className="flex flex-col items-center gap-3 text-white drop-shadow">
            <Loader2 size={34} className="animate-spin" aria-hidden="true" />
            <p className="text-base font-semibold">Cargando mapa provincial…</p>
          </div>
        </div>}
        {/* Header */}
        <header className={`${esReporte || esNominal || esMapa || esUsuarios || esPerfil || usaFiltrosAmplios ? 'hidden' : ''} bg-white border-b border-slate-200 px-6 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 shrink-0`}>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <h1 className={`font-bold text-slate-800 ${esReporte ? 'text-xl leading-tight whitespace-nowrap' : 'text-lg'}`}>
              {esUsuarios
                ? 'Usuarios y Roles'
                : esNominal
                  ? 'Reportes Nominales'
                  : esMapa
                  ? 'Mapa por Provincias · San Martín'
                  : esReporte
                    ? 'Reporte de Extracción SQL'
                    : (estrategiaActual?.nombre || 'Reglas')}
            </h1>
            {!esReporte && !esUsuarios && !esNominal && !esMapa && (
              <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-2 py-1 rounded">
                {filteredRules.length} de {reglas.length} reglas
              </span>
            )}
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {!esUsuarios && !esReporte && !esNominal && (
              <select
                value={anio}
                onChange={(e) => setAnio(Number(e.target.value))}
                className="h-10 min-w-[132px] px-3 text-sm border border-slate-300 rounded-lg bg-white font-semibold text-slate-700 outline-none focus:border-teal-500"
              >
                {(anios.length ? anios : [anio]).map((a) => (
                  <option key={a} value={a}>Año {a}</option>
                ))}
              </select>
            )}

            {esAdmin && !esUsuarios && (
              <button
                onClick={ejecutarSync}
                disabled={sincronizando}
                className="flex h-10 shrink-0 items-center gap-2 rounded-lg bg-slate-800 px-4 text-sm font-semibold text-white transition-colors hover:bg-slate-900 disabled:opacity-60"
                title="Recalcular reglas contra el HIS"
              >
                {!sincronizando && <RefreshCw size={16} />}
                {sincronizando ? 'Recalculando…' : 'Recalcular'}
              </button>
            )}
          </div>
        </header>

        {/* Notificaciones globales en formato toast */}
        {(error || (aviso && !sincronizando) || toastSync) && (
          <div className="pointer-events-none fixed right-5 top-20 z-[1200] flex w-[min(92vw,26rem)] flex-col gap-2">
            {error && (
              <div role="alert" aria-live="assertive" className="pointer-events-auto flex items-start gap-3 rounded-xl border border-rose-200 bg-white px-4 py-3 text-sm text-slate-700 shadow-xl">
                <AlertCircle size={19} className="mt-0.5 shrink-0 text-rose-600" />
                <span className="flex-1 font-medium">{error}</span>
                <button onClick={() => setError(null)} aria-label="Cerrar notificación" className="rounded p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><X size={16} /></button>
              </div>
            )}
            {aviso && !sincronizando && (
              <div role="status" aria-live="polite" className="pointer-events-auto flex items-start gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm text-slate-700 shadow-xl">
                <CheckCircle2 size={19} className="mt-0.5 shrink-0 text-emerald-600" />
                <span className="flex-1 font-medium">{aviso}</span>
                <button onClick={() => setAviso(null)} aria-label="Cerrar notificación" className="rounded p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><X size={16} /></button>
              </div>
            )}
            {toastSync && (
              <div role="status" aria-live="polite" className="pointer-events-auto flex items-start gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm text-slate-700 shadow-xl">
                <CheckCircle2 size={19} className="mt-0.5 shrink-0 text-emerald-600" />
                <span className="flex-1 font-medium">{toastSync}</span>
                <button onClick={() => setToastSync(null)} aria-label="Cerrar notificación" className="rounded p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><X size={16} /></button>
              </div>
            )}
          </div>
        )}
        {esPerfil ? (
          <PerfilTab usuarioActual={usuario} onBack={() => setPerfilAbierto(false)} onSaved={setUsuario} />
        ) : esUsuarios ? (
          <UsuariosTab estrategias={estrategias} usuarioActual={usuario} modal={modalUsuario} setModal={setModalUsuario} refreshKey={usuariosRefreshKey} setRefreshKey={setUsuariosRefreshKey} setError={setError} />
        ) : esNominal ? (
          <NominalTab
            estrategias={estrategias}
            anio={anio}
            anios={anios.length ? anios : [anio]}
            setAnio={setAnio}
            establecimientos={establecimientosFiltrados}
            setError={setError}
            puedeRecalcular={esAdmin}
            recalculando={sincronizando}
            onRecalcular={ejecutarSync}
            establecimientoInicial={eessInicialNominal}
          />
        ) : esMapa ? (
          <MapaDrilldown apiGet={apiGet} anio={anio} anios={anios.length ? anios : [anio]} setAnio={setAnio} puedeRecalcular={esAdmin} recalculando={sincronizando} onRecalcular={ejecutarSync} onError={setError} onLoadingChange={setCargandoMapa} onOpenNominal={(eess: any) => { setEessInicialNominal(eess); setActiveTab('NOMINAL'); }} />
        ) : esReporte ? (
          <ReporteTab
            resumen={resumen}
            cargando={cargando}
            ultimoSync={ultimoSync}
            porMesData={porMesData}
            topEessData={topEessData}
            filtros={{ anio, mes: filtroMes, red: filtroRed, microred: filtroMicrored, est: filtroEstId, estrategia: filtroReporteEstrategia }}
            opciones={{ anios: anios.length ? anios : [anio], estrategias, redes: redesDisponibles, microredes: microredesDisponibles, establecimientos: establecimientosDisponibles }}
            acciones={{ setAnio, setMes: setFiltroMes, setRed: setFiltroRed, setMicrored: setFiltroMicrored, setEstablecimiento: setFiltroEstId, setEstrategia: setFiltroReporteEstrategia }}
            puedeRecalcular={esAdmin}
            recalculando={sincronizando}
            progresoSync={progresoSync}
            onRecalcular={ejecutarSync}
          />
        ) : (
          <ReglasTab
            esPromsa={esPromsa}
            usaFiltrosAmplios={usaFiltrosAmplios}
            tituloFiltros={tituloFiltrosAmplios}
            anio={anio}
            anios={anios.length ? anios : [anio]}
            setAnio={setAnio}
            puedeRecalcular={esAdmin}
            recalculando={sincronizando}
            onRecalcular={ejecutarSync}
            reglas={filteredRules}
            totalReglas={reglas.length}
            cargando={cargando}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            productos={productosFiltro}
            subproductos={subproductosFiltro}
            filtroProducto={filtroProducto}
            setFiltroProducto={setFiltroProducto}
            filtroSubproducto={filtroSubproducto}
            setFiltroSubproducto={setFiltroSubproducto}
            onNueva={() => handleOpenModal()}
            onEditar={handleOpenModal}
            onEliminar={handleDelete}
            onExport={handleExport}
            onImportClick={handleImportClick}
            puedeEditar={esAdmin}
          />
        )}
      </main>
      </div>

      <input ref={fileInputRef} type="file" accept=".json,application/json" className="hidden" onChange={handleImportFile} />

      {isModalOpen && formData && (
        <ModalRegla
          formData={formData}
          editing={!!editingRule}
          estrategias={estrategias}
          guardando={guardando}
          onChange={handleInputChange}
          onClose={() => setIsModalOpen(false)}
          onSave={handleSave}
        />
      )}
      {confirmacionSyncAbierta && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-labelledby="confirmar-sync-titulo" aria-describedby="confirmar-sync-descripcion" className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="p-6">
              <div className="mb-4 flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700"><RefreshCw size={20} /></span>
                <div>
                  <h2 id="confirmar-sync-titulo" className="text-lg font-bold text-slate-900">Confirmar recálculo</h2>
                  <p id="confirmar-sync-descripcion" className="mt-1 text-sm leading-6 text-slate-600">Se recalcularán todas las reglas contra el HIS para el año <strong className="text-slate-900">{anio}</strong>.</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-900">
                <AlertCircle size={17} className="mt-0.5 shrink-0 text-amber-700" />
                <span>El proceso puede tardar alrededor de un minuto. El reporte se actualizará al terminar.</span>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
              <button onClick={() => setConfirmacionSyncAbierta(false)} className="h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-100">Cancelar</button>
              <button onClick={confirmarSync} className="inline-flex h-10 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white transition hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2"><RefreshCw size={15} /> Recalcular</button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

/* ========================================================================================== */
/* Login                                                                                      */
/* ========================================================================================== */
let turnstileScriptPromise: Promise<void> | null = null;
let cancelarCargaTurnstile: (() => void) | null = null;

function cargarScriptTurnstile(): Promise<void> {
  if ((window as any).turnstile) return Promise.resolve();
  if (turnstileScriptPromise) return turnstileScriptPromise;

  const previo = document.getElementById('cloudflare-turnstile-script');
  if (previo) previo.remove();

  const script = document.createElement('script');
  script.id = 'cloudflare-turnstile-script';
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.async = true;
  script.defer = true;

  const promise = new Promise<void>((resolve, reject) => {
    let finalizado = false;
    const limpiar = () => {
      script.removeEventListener('load', cargar);
      script.removeEventListener('error', fallarCarga);
    };
    const fallar = (error: Error) => {
      if (finalizado) return;
      finalizado = true;
      limpiar();
      script.remove();
      turnstileScriptPromise = null;
      cancelarCargaTurnstile = null;
      reject(error);
    };
    const cargar = () => {
      if (finalizado) return;
      limpiar();
      if ((window as any).turnstile) {
        finalizado = true;
        turnstileScriptPromise = null;
        cancelarCargaTurnstile = null;
        resolve();
      } else {
        fallar(new Error('No se pudo iniciar la verificación de seguridad.'));
      }
    };
    const fallarCarga = () => fallar(new Error('No se pudo cargar Cloudflare. Revisa la conexión e inténtalo de nuevo.'));

    script.addEventListener('load', cargar, { once: true });
    script.addEventListener('error', fallarCarga, { once: true });
    cancelarCargaTurnstile = () => fallar(new Error('La carga de verificación se reinició.'));
    document.head.appendChild(script);
  });

  turnstileScriptPromise = promise;
  return promise;
}

const LOGIN_SLIDES = [
  {
    eyebrow: 'SUPERVISIÓN PP0018 · HIS',
    title: 'Salud e información, conectadas',
    description: 'Seguimiento claro de las actividades y servicios de salud en San Martín.'
  },
  {
    eyebrow: 'INFORMACIÓN OPORTUNA',
    title: 'Datos que ayudan a decidir',
    description: 'Organiza los avances y consulta la información necesaria para cada etapa.'
  },
  {
    eyebrow: 'GESTIÓN DE SALUD',
    title: 'Tecnología para supervisar',
    description: 'Una herramienta digital para acompañar el trabajo de los equipos de salud.'
  }
];

function LoginScreen({ onLogin, onAuthenticated }: any) {
  const [identificador, setIdentificador] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirmacion, setPasswordConfirmacion] = useState('');
  const [mostrarPasswordLogin, setMostrarPasswordLogin] = useState(false);
  const [mostrarPasswordNueva, setMostrarPasswordNueva] = useState(false);
  const [mostrarPasswordConfirmacion, setMostrarPasswordConfirmacion] = useState(false);
  const [modo, setModo] = useState<'login' | 'forgot' | 'set-password'>(() => /^#(?:activar|restablecer)=[A-Za-z0-9_-]{43}$/.test(window.location.hash) ? 'set-password' : 'login');
  const [enlaceCuenta, setEnlaceCuenta] = useState(() => {
    const match = window.location.hash.match(/^#(activar|restablecer)=([A-Za-z0-9_-]{43})$/);
    return match ? { tipo: match[1], token: match[2] } : null;
  });
  const [aviso, setAviso] = useState('');
  const [codigo, setCodigo] = useState('');
  const [desafio, setDesafio] = useState<any>(() => /^#(?:activar|restablecer)=[A-Za-z0-9_-]{43}$/.test(window.location.hash) ? null : leerDesafioOtpPendiente());
  const [espera, setEspera] = useState(() => segundosParaReenviar(desafio));
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [captchaEstado, setCaptchaEstado] = useState<'loading' | 'ready' | 'error'>('loading');
  const [captchaMensaje, setCaptchaMensaje] = useState('');
  const [captchaToken, setCaptchaToken] = useState('');
  const captchaRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [captchaIntento, setCaptchaIntento] = useState(0);
  const [aceptoPoliticas, setAceptoPoliticas] = useState(false);
  const [documentoLegal, setDocumentoLegal] = useState<'terminos' | 'privacidad' | null>(null);
  const [slideIndex, setSlideIndex] = useState(0);
  const IconosPlaneta = [Activity, Network, HeartPulse];
  const slide = LOGIN_SLIDES[slideIndex];
  const passwordGrupos = [/[a-z]/.test(password), /[A-Z]/.test(password), /\d/.test(password), /[^A-Za-z0-9]/.test(password)].filter(Boolean).length;
  const passwordNivel = !password ? 0 : password.length < 15 ? 1 : password.length >= 18 && passwordGrupos === 4 ? 4 : passwordGrupos >= 3 ? 3 : 2;
  const passwordNivelLabel = ['', 'Débil', 'Regular', 'Buena', 'Fuerte'][passwordNivel];
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => setSlideIndex((actual) => (actual + 1) % LOGIN_SLIDES.length), 3000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!documentoLegal) return;
    const cerrarConEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setDocumentoLegal(null); };
    window.addEventListener('keydown', cerrarConEscape);
    return () => window.removeEventListener('keydown', cerrarConEscape);
  }, [documentoLegal]);
  const reintentarCaptcha = () => setCaptchaIntento((intento) => intento + 1);
  const mostrarCaptcha = modo === 'forgot' || (modo === 'login' && (!desafio || espera === 0));

  useEffect(() => {
    if (!enlaceCuenta) return;
    borrarDesafioOtpPendiente();
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, []);

  useEffect(() => {
    if (!mostrarCaptcha) {
      setCaptchaToken('');
      return;
    }

    let activo = true;
    const controlador = new AbortController();
    setCaptchaEstado('loading');
    setCaptchaMensaje('');
    setCaptchaToken('');

    const timeout = window.setTimeout(() => {
      if (!activo) return;
      activo = false;
      controlador.abort();
      cancelarCargaTurnstile?.();
      setCaptchaEstado('error');
      setCaptchaMensaje('La verificación está tardando más de lo esperado. Inténtalo de nuevo.');
    }, 10_000);

    const configPromise = fetch(API + '/auth/config', { credentials: 'include', signal: controlador.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error('No se pudo cargar la configuración de seguridad.');
        return res.json();
      });
    const scriptPromise = cargarScriptTurnstile();

    Promise.all([configPromise, scriptPromise])
      .then(([config]) => {
        if (!activo) return;
        const siteKey = String(config.turnstileSiteKey || '').trim();
        if (!siteKey) throw new Error('La verificación de seguridad no está configurada.');

        const api = (window as any).turnstile;
        if (!api || !captchaRef.current) throw new Error('No se pudo iniciar la verificación de seguridad.');
        if (widgetIdRef.current) {
          try { api.remove(widgetIdRef.current); } catch { /* widget anterior desmontado */ }
          widgetIdRef.current = null;
        }

        const widgetId = api.render(captchaRef.current, {
          sitekey: siteKey,
          theme: 'light',
          size: 'flexible',
          callback: (token: string) => { if (activo) setCaptchaToken(token); },
          'expired-callback': () => { if (activo) setCaptchaToken(''); },
          'error-callback': (codigo?: string) => {
            if (!activo) return;
            setCaptchaToken('');
            setCaptchaEstado('error');
            const detalle = /^\d{6}$/.test(String(codigo || '')) ? ` (código ${codigo})` : '';
            setCaptchaMensaje(`No se pudo completar la verificación${detalle}. Inténtalo de nuevo.`);
          }
        });
        if (!widgetId) throw new Error('No se pudo iniciar la verificación de seguridad.');
        widgetIdRef.current = widgetId;
        window.clearTimeout(timeout);
        setCaptchaEstado('ready');
      })
      .catch((err) => {
        if (!activo) return;
        activo = false;
        window.clearTimeout(timeout);
        controlador.abort();
        cancelarCargaTurnstile?.();
        setCaptchaToken('');
        setCaptchaEstado('error');
        setCaptchaMensaje(err instanceof Error ? err.message : 'No se pudo iniciar la verificación de seguridad.');
      });

    return () => {
      activo = false;
      window.clearTimeout(timeout);
      controlador.abort();
      cancelarCargaTurnstile?.();
      const api = (window as any).turnstile;
      if (widgetIdRef.current && api) {
        try { api.remove(widgetIdRef.current); } catch { /* widget desmontado */ }
      }
      widgetIdRef.current = null;
    };
  }, [mostrarCaptcha, captchaIntento]);

  useEffect(() => {
    if (!desafio) { setEspera(0); return; }
    const actualizarEspera = () => {
      const expiraEn = Number(desafio.expiraEn);
      if (Number.isFinite(expiraEn) && expiraEn <= Date.now()) {
        borrarDesafioOtpPendiente(); setDesafio(null); setCodigo(''); setError('El código venció. Ingresa nuevamente tu correo.'); return;
      }
      setEspera(segundosParaReenviar(desafio));
    };
    actualizarEspera();
    const timer = window.setInterval(actualizarEspera, 1000);
    const alVolver = () => { if (document.visibilityState === 'visible') actualizarEspera(); };
    document.addEventListener('visibilitychange', alVolver);
    window.addEventListener('focus', alVolver);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', alVolver); window.removeEventListener('focus', alVolver); };
  }, [desafio?.challengeId, desafio?.expiraEn, desafio?.reenviarEn]);

  const resetearCaptcha = () => {
    setCaptchaToken('');
    const api = (window as any).turnstile;
    if (widgetIdRef.current && api) { try { api.reset(widgetIdRef.current); } catch { /* widget se desmonta */ } }
  };

  const iniciarConCredenciales = async (e: any) => {
    e.preventDefault();
    if (cargando || !aceptoPoliticas || !captchaToken) {
      if (!aceptoPoliticas) setError('Acepta los términos y condiciones y la política de privacidad para continuar.');
      return;
    }
    setCargando(true); setError(null);
    try {
      const data = await onLogin(identificador.trim(), password, captchaToken);
      if (data.token) {
        borrarDesafioOtpPendiente();
        await onAuthenticated(data);
        return;
      }
      if (!data.requiresCode || !data.challengeId) throw new Error('No se pudo iniciar sesión.');
      const ahora = Date.now();
      const nuevoDesafio = { ...data, expiraEn: ahora + Number(data.segundosExpiracion || OTP_CHALLENGE_TTL_MS / 1000) * 1000, reenviarEn: ahora + Number(data.esperaReenvioSegundos ?? 60) * 1000 };
      guardarDesafioOtpPendiente(nuevoDesafio); setDesafio(nuevoDesafio); setEspera(segundosParaReenviar(nuevoDesafio)); setCodigo('');
      setAviso(data.cuentaPendienteActivacion ? 'Acceso temporal: usa “Activar o recuperar tu acceso” para crear tu contraseña.' : '');
    } catch (err) { setError(msg(err)); }
    finally { setCargando(false); resetearCaptcha(); }
  };

  const solicitarRecuperacion = async (e: any) => {
    e.preventDefault();
    if (cargando || !captchaToken) return;
    setCargando(true); setError(null); setAviso('');
    try {
      const data = await apiSend('/auth/password/forgot', 'POST', { identificador: identificador.trim(), captchaToken });
      setAviso(data.mensaje || 'Si la cuenta existe y está activa, enviaremos instrucciones al correo registrado.');
    } catch (err) { setError(msg(err)); }
    finally { setCargando(false); resetearCaptcha(); }
  };

  const establecerPassword = async (e: any) => {
    e.preventDefault();
    if (cargando || !enlaceCuenta) return;
    if (password !== passwordConfirmacion) { setError('Las contraseñas no coinciden.'); return; }
    if (password.length < 15) { setError('Usa una contraseña de al menos 15 caracteres.'); return; }
    setCargando(true); setError(null); setAviso('');
    try {
      const ruta = enlaceCuenta.tipo === 'activar' ? '/auth/activate' : '/auth/password/reset';
      await apiSend(ruta, 'POST', { token: enlaceCuenta.token, password });
      const cuentaActivada = enlaceCuenta.tipo === 'activar';
      setEnlaceCuenta(null); setModo('login'); setPassword(''); setPasswordConfirmacion(''); setAviso('');
      setMostrarPasswordNueva(false); setMostrarPasswordConfirmacion(false);
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      void Swal.fire({
        toast: true,
        position: 'top-start',
        icon: 'success',
        title: cuentaActivada ? 'Cuenta activada' : 'Contraseña restablecida',
        text: cuentaActivada ? 'Ya puedes iniciar sesión con tu usuario y contraseña.' : 'Ya puedes iniciar sesión con tu nueva contraseña.',
        showConfirmButton: false,
        timer: 5000,
        timerProgressBar: true
      });
    } catch (err) { setError(msg(err)); }
    finally { setCargando(false); }
  };

  const verificarCodigo = async (e: any) => {
    e.preventDefault();
    if (cargando || !aceptoPoliticas || codigo.length !== 8) {
      if (!aceptoPoliticas) setError('Acepta los términos y condiciones y la política de privacidad para continuar.');
      return;
    }
    setCargando(true); setError(null);
    try {
      const data = await apiSend('/auth/verify-code', 'POST', { challengeId: desafio.challengeId, codigo });
      borrarDesafioOtpPendiente();
      await onAuthenticated(data);
    } catch (err) { setError(msg(err)); }
    finally { setCargando(false); }
  };

  const reenviarCodigo = async () => {
    if (cargando || espera > 0 || !aceptoPoliticas || !captchaToken) return;
    setCargando(true); setError(null);
    try {
      const data = await apiSend('/auth/resend-code', 'POST', { challengeId: desafio.challengeId, captchaToken });
      const ahora = Date.now();
      const esperaReenvio = Number(data.esperaReenvioSegundos ?? 60);
      const actualizado = { ...desafio, expiraEn: ahora + Number(data.segundosExpiracion || OTP_CHALLENGE_TTL_MS / 1000) * 1000, reenviarEn: ahora + esperaReenvio * 1000 };
      guardarDesafioOtpPendiente(actualizado); setDesafio(actualizado); setEspera(esperaReenvio); setCodigo('');
    } catch (err) { setError(msg(err)); }
    finally { setCargando(false); resetearCaptcha(); }
  };

  const digitos = Array.from({ length: 8 }, (_, i) => codigo[i] || '');
  const volverAlCorreo = () => { borrarDesafioOtpPendiente(); setDesafio(null); setCodigo(''); setError(null); };
  const enviarFormulario = desafio ? verificarCodigo : modo === 'forgot' ? solicitarRecuperacion : modo === 'set-password' ? establecerPassword : iniciarConCredenciales;
  const requiereCaptcha = modo === 'login' || modo === 'forgot';
  const captchaNecesarioParaEnviar = modo === 'forgot' || (modo === 'login' && !desafio);

  return (
    <main className="auth-page">
      <section className="auth-shell" aria-label="Acceso al sistema de supervisión PP0018">
        <aside className="auth-visual">
          <div className="auth-brand">
            <span className="auth-brand-context">Supervisión PP0018 - HIS</span>
          </div>

          <div className="auth-carousel" aria-label="Información del sistema">
            <div className={'auth-slide-visual auth-slide-' + slideIndex} aria-hidden="true">
            {slideIndex === 0 && <svg className="auth-scene auth-scene-orbit" viewBox="0 0 480 300" fill="none" xmlns="http://www.w3.org/2000/svg">
              <ellipse cx="240" cy="150" rx="168" ry="77" className="auth-orbit-track auth-orbit-turn" />
              <ellipse cx="240" cy="150" rx="132" ry="112" className="auth-orbit-track auth-orbit-track-inner" />
              <path d="M68 150H412" className="auth-orbit-axis" />
              <circle cx="74" cy="150" r="5" className="auth-scene-node" /><circle cx="406" cy="150" r="5" className="auth-scene-node" />
            </svg>}
            {slideIndex === 1 && <svg className="auth-scene auth-scene-network" viewBox="0 0 480 300" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M68 213L143 83L240 181L335 70L412 208M68 213L240 181L412 208M143 83L335 70M143 83L412 208M335 70L68 213" className="auth-network-web" />
              <circle cx="68" cy="213" r="7" className="auth-scene-node" /><circle cx="143" cy="83" r="7" className="auth-scene-node" /><circle cx="240" cy="181" r="7" className="auth-scene-node" /><circle cx="335" cy="70" r="7" className="auth-scene-node" /><circle cx="412" cy="208" r="7" className="auth-scene-node" />
              <circle cx="191" cy="132" r="4" className="auth-scene-node auth-scene-node-small" /><circle cx="286" cy="126" r="4" className="auth-scene-node auth-scene-node-small" />
            </svg>}
            {slideIndex === 2 && <svg className="auth-scene auth-scene-signal" viewBox="0 0 480 300" fill="none" xmlns="http://www.w3.org/2000/svg">
              <ellipse cx="240" cy="150" rx="176" ry="42" className="auth-signal-ring" />
              <ellipse cx="240" cy="150" rx="138" ry="78" className="auth-signal-ring auth-signal-ring-inner" />
              <path d="M50 153H123L143 139L164 168L188 111L212 198L233 143L251 157L270 153H430" className="auth-signal-wave" />
              <circle cx="91" cy="153" r="5" className="auth-scene-node" /><circle cx="390" cy="153" r="5" className="auth-scene-node" />
            </svg>}
            <div className="auth-planets">
              {IconosPlaneta.map((Icono, index) => <span key={index} className={'auth-planet auth-planet-' + index}><Icono size={34} strokeWidth={1.7} /></span>)}
            </div>
          </div>

            <div className="auth-slide-copy" aria-live="polite">
              <span className="auth-slide-eyebrow">{slide.eyebrow}</span>
              <h2 key={'slide-title-' + slideIndex}>{slide.title}</h2>
              <p key={'slide-description-' + slideIndex}>{slide.description}</p>
            </div>
            <div className="auth-carousel-controls" aria-label="Elegir información">
              <div className="auth-carousel-dots">
                {LOGIN_SLIDES.map((item, index) => <button key={item.eyebrow} type="button" aria-label={'Mostrar información ' + (index + 1)} aria-current={slideIndex === index ? 'true' : undefined} onClick={() => setSlideIndex(index)} />)}
              </div>
            </div>
          </div>

          <footer className="auth-institution-footer"><ShieldCheck size={17} strokeWidth={1.8} aria-hidden="true" /><span>Dirección Regional de Salud San Martín</span></footer>
        </aside>

        <div className="auth-form-panel">
          <div className="auth-form-wrap">
            <form onSubmit={enviarFormulario} aria-labelledby="auth-title" aria-busy={cargando}>
              <header className="auth-heading">
                <div className="auth-title-row">
                  {(desafio || modo !== 'login') && <button type="button" disabled={cargando} onClick={() => { if (desafio) volverAlCorreo(); else { setModo('login'); setError(null); setAviso(''); if (enlaceCuenta) { setEnlaceCuenta(null); window.history.replaceState(null, '', window.location.pathname + window.location.search); } } }} aria-label="Volver al inicio de sesión" title="Volver" className="auth-back"><ChevronLeft size={22} /></button>}
                  <h2 id="auth-title">{desafio ? 'Revisa tu correo' : modo === 'forgot' ? 'Activa o recupera tu acceso' : modo === 'set-password' ? (enlaceCuenta?.tipo === 'activar' ? 'Activa tu cuenta' : 'Crea una nueva contraseña') : 'Iniciar sesión'}</h2>
                </div>
                <p>{desafio ? desafio.correoMascarado : modo === 'forgot' ? 'Ingresa tu usuario o correo registrado' : modo === 'set-password' ? 'Usa al menos 15 caracteres' : 'Ingresa tus credenciales institucionales'}</p>
              </header>

              {error && <div role="alert" id="auth-error" className="auth-error"><AlertCircle size={18} /><span>{error}</span></div>}
              {aviso && <div role="status" className="auth-success">{aviso}</div>}

              {!desafio && modo === 'login' && <>
                <div className="auth-field">
                  <label htmlFor="login-usuario">Usuario</label>
                  <div className="auth-input-wrap"><UserIcon size={19} strokeWidth={1.7} aria-hidden="true" /><input id="login-usuario" autoFocus type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} value={identificador} onChange={(e) => setIdentificador(e.target.value)} disabled={cargando} required maxLength={60} aria-describedby={error ? 'auth-error' : undefined} placeholder="Ingresa tu usuario" /></div>
                </div>
                <div className="auth-field">
                  <label htmlFor="login-password">Contraseña</label>
                  <div className="auth-input-wrap"><Lock size={19} strokeWidth={1.7} aria-hidden="true" /><input id="login-password" type={mostrarPasswordLogin ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={cargando} maxLength={1024} aria-describedby={error ? 'auth-error' : undefined} placeholder="Ingresa tu contraseña" /><button className="auth-password-toggle" type="button" onClick={() => setMostrarPasswordLogin((visible) => !visible)} aria-label={mostrarPasswordLogin ? 'Ocultar contraseña' : 'Mostrar contraseña'} aria-pressed={mostrarPasswordLogin}>{mostrarPasswordLogin ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
                </div>
                <div className="auth-resend"><button type="button" onClick={() => { setModo('forgot'); setError(null); setAviso(''); }} disabled={cargando}>¿Olvidaste tu contraseña o no activaste tu cuenta?</button></div>
              </>}

              {!desafio && modo === 'forgot' && <div className="auth-field">
                <label htmlFor="login-recuperar">Usuario o correo electrónico</label>
                <div className="auth-input-wrap"><Mail size={19} strokeWidth={1.7} aria-hidden="true" /><input id="login-recuperar" autoFocus type="text" autoComplete="username" value={identificador} onChange={(e) => setIdentificador(e.target.value)} disabled={cargando} required maxLength={254} aria-describedby={error ? 'auth-error' : undefined} placeholder="Usuario o correo registrado" /></div>
              </div>}

              {!desafio && modo === 'set-password' && <>
                <div className="auth-field auth-password-field">
                  <label htmlFor="password-nueva">Nueva contraseña</label>
                  <div className="auth-input-wrap"><Lock size={19} strokeWidth={1.7} aria-hidden="true" /><input id="password-nueva" autoFocus type={mostrarPasswordNueva ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={cargando} required minLength={15} maxLength={1024} aria-describedby="password-strength-status" placeholder="Mínimo 15 caracteres" /><button className="auth-password-toggle" type="button" onClick={() => setMostrarPasswordNueva((visible) => !visible)} aria-label={mostrarPasswordNueva ? 'Ocultar nueva contraseña' : 'Mostrar nueva contraseña'} aria-pressed={mostrarPasswordNueva}>{mostrarPasswordNueva ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
                  <div className={'password-strength' + (password ? ' is-active' : '')} data-level={passwordNivel}>
                    <div className="password-strength-bars" role="meter" aria-label="Nivel de seguridad de la contraseña" aria-valuemin={0} aria-valuemax={4} aria-valuenow={passwordNivel} aria-valuetext={passwordNivelLabel || 'Sin evaluar'}>
                      {[1, 2, 3, 4].map((nivel) => <span key={nivel} className={passwordNivel >= nivel ? 'is-filled' : ''} />)}
                    </div>
                    <div className="password-strength-meta" id="password-strength-status" aria-live="polite">
                      <span className="password-strength-label">{password ? `Seguridad: ${passwordNivelLabel}` : 'Usa al menos 15 caracteres'}</span>
                      <span className={password.length >= 15 ? 'password-length is-complete' : 'password-length'}>{password.length}/15{password.length >= 15 ? <CheckCircle2 size={15} aria-label="Mínimo de 15 caracteres cumplido" /> : ` · ${15 - password.length === 1 ? 'Falta 1 carácter' : `Faltan ${15 - password.length} caracteres`}`}</span>
                    </div>
                  </div>
                </div>
                <div className="auth-field auth-password-field">
                  <label htmlFor="password-confirmar">Confirma tu contraseña</label>
                  <div className="auth-input-wrap"><Lock size={19} strokeWidth={1.7} aria-hidden="true" /><input id="password-confirmar" type={mostrarPasswordConfirmacion ? 'text' : 'password'} autoComplete="new-password" value={passwordConfirmacion} onChange={(e) => setPasswordConfirmacion(e.target.value)} disabled={cargando} required minLength={15} maxLength={1024} aria-describedby={error ? 'auth-error' : undefined} placeholder="Repite la contraseña" /><button className="auth-password-toggle" type="button" onClick={() => setMostrarPasswordConfirmacion((visible) => !visible)} aria-label={mostrarPasswordConfirmacion ? 'Ocultar confirmación de contraseña' : 'Mostrar confirmación de contraseña'} aria-pressed={mostrarPasswordConfirmacion}>{mostrarPasswordConfirmacion ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
                </div>
              </>}

              {desafio && <div className="auth-field">
                <label htmlFor="login-codigo">Código de acceso</label>
                <div className={'auth-code-wrap' + (error ? ' auth-code-error' : '')}>
                  <div aria-hidden="true" className="auth-code-slots">{digitos.map((digito, i) => <div key={i} className={'auth-code-slot' + (i === Math.min(codigo.length, 7) ? ' auth-code-current' : '')}>{digito || <span />}</div>)}</div>
                  <input id="login-codigo" key={desafio.challengeId} autoFocus inputMode="text" autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} pattern="[A-HJ-NP-Z2-9]{8}" maxLength={8} value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, '').slice(0, 8))} disabled={cargando} required aria-describedby={error ? 'auth-error' : undefined} aria-invalid={Boolean(error)} />
                </div>
              </div>}

              {mostrarCaptcha && requiereCaptcha && <div className="auth-captcha">
                <div ref={captchaRef} className={'auth-captcha-widget' + (captchaEstado === 'error' ? ' is-hidden' : '')} />
                {captchaEstado === 'loading' && <div className="auth-captcha-state" role="status"><Loader2 size={16} className="animate-spin" aria-hidden="true" /><span>Cargando verificación segura…</span></div>}
                {captchaEstado === 'error' && <div className="auth-captcha-state is-error" role="alert"><span>{captchaMensaje}</span><button type="button" onClick={reintentarCaptcha}>Reintentar</button></div>}
              </div>}

              {modo === 'login' && <div className="auth-consent">
                <input id="auth-consent" type="checkbox" required checked={aceptoPoliticas} onChange={(event) => setAceptoPoliticas(event.target.checked)} aria-label="Acepto los términos y condiciones y la política de privacidad" aria-describedby="auth-consent-copy" />
                <p id="auth-consent-copy">Acepto los <button type="button" className="auth-policy-link" onClick={() => setDocumentoLegal('terminos')}>Términos y condiciones</button> y la <button type="button" className="auth-policy-link" onClick={() => setDocumentoLegal('privacidad')}>Política de privacidad</button>.</p>
              </div>}

              <button type="submit" disabled={cargando || (modo === 'login' && !aceptoPoliticas) || (captchaNecesarioParaEnviar && (captchaEstado !== 'ready' || !captchaToken)) || (Boolean(desafio) && codigo.length !== 8) || (modo === 'set-password' && (!enlaceCuenta || password.length < 15 || password !== passwordConfirmacion))} className="auth-submit">
                {cargando ? <Loader2 size={19} className="animate-spin" /> : desafio || modo === 'set-password' ? <ShieldCheck size={19} /> : modo === 'forgot' ? <Mail size={19} /> : <Lock size={19} />}
                <span>{cargando ? 'Procesando…' : desafio ? 'Confirmar y entrar' : modo === 'set-password' ? 'Guardar contraseña' : modo === 'forgot' ? 'Enviar instrucciones' : 'Iniciar sesión'}</span>
                {!cargando && <ChevronRight size={18} className="auth-submit-arrow" />}
              </button>

              {modo === 'forgot' && <div className="auth-resend"><button type="button" onClick={() => { setModo('login'); setError(null); setAviso(''); }} disabled={cargando}>Volver al inicio de sesión</button></div>}
              {desafio && <div className="auth-resend"><button type="button" onClick={reenviarCodigo} disabled={cargando || espera > 0 || !captchaToken || !aceptoPoliticas}>{espera > 0 ? 'Reenviar en ' + String(Math.floor(espera / 60)).padStart(2, '0') + ':' + String(espera % 60).padStart(2, '0') : 'Reenviar código'}</button></div>}
            </form>
          </div>
        </div>
      </section>

      {documentoLegal && <div className="auth-legal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDocumentoLegal(null); }}>
        <section className="auth-legal-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-legal-title">
          <button type="button" className="auth-legal-close" onClick={() => setDocumentoLegal(null)} aria-label="Cerrar"><X size={20} /></button>
          <span className="auth-legal-kicker">ACCESO AL SISTEMA</span>
          <h2 id="auth-legal-title">{documentoLegal === 'terminos' ? 'Términos y condiciones' : 'Política de privacidad'}</h2>
          {documentoLegal === 'terminos' ? <div className="auth-legal-copy">
            <p>El acceso está destinado al personal autorizado para las funciones de supervisión PP0018.</p>
            <p>Tu usuario y contraseña son personales. No los compartas ni utilices credenciales de otra persona.</p>
            <p>Usa la plataforma únicamente para las actividades institucionales que te han sido asignadas y cierra sesión al terminar.</p>
          </div> : <div className="auth-legal-copy">
            <p>El correo registrado se utiliza para activar la cuenta y recuperar la contraseña.</p>
            <p>La verificación de seguridad de Cloudflare Turnstile ayuda a proteger este acceso frente a solicitudes automatizadas.</p>
            <p>Esta pantalla de acceso no solicita información clínica ni datos de pacientes.</p>
          </div>}
          <button type="button" className="auth-legal-done" onClick={() => setDocumentoLegal(null)}>Entendido</button>
        </section>
      </div>}
    </main>
  );
}



async function comprimirFotoPerfil(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Elige una imagen JPG, PNG o WebP.');
  }
  if (file.size > 8 * 1024 * 1024) throw new Error('La imagen original no puede superar 8 MB.');

  const image = await createImageBitmap(file);
  try {
    if (image.width > 12000 || image.height > 12000 || image.width * image.height > 40000000) {
      throw new Error('La imagen tiene dimensiones demasiado grandes.');
    }
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No se pudo preparar la imagen.');

    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const scale = Math.min(canvas.width / image.width, canvas.height / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);

    for (const quality of [0.86, 0.76, 0.66, 0.56, 0.46]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (!blob) throw new Error('No se pudo comprimir la imagen.');
      if (blob.size <= 250 * 1024) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = '';
        for (let index = 0; index < bytes.length; index += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
        }
        return `data:image/jpeg;base64,${btoa(binary)}`;
      }
    }
    throw new Error('La foto no se pudo reducir a 250 KB. Prueba con una imagen más sencilla.');
  } finally {
    image.close();
  }
}

function PerfilTab({ usuarioActual, onBack, onSaved }: any) {
  const [perfil, setPerfil] = useState<any>(usuarioActual);
  const [foto, setFoto] = useState<string | null>(usuarioActual.foto_perfil || null);
  const [fotoModificada, setFotoModificada] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const inputFotoRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let activo = true;
    apiGet('/auth/profile')
      .then((data) => {
        if (!activo) return;
        setPerfil(data.perfil);
        setFoto(data.perfil.foto_perfil || null);
        onSaved(data.perfil);
      })
      .catch((err) => { if (activo) setError(msg(err)); })
      .finally(() => { if (activo) setCargando(false); });
    return () => { activo = false; };
  }, [onSaved]);

  const cambiarFoto = async (event: any) => {
    const file = event.target.files?.[0] as File | undefined;
    event.target.value = '';
    if (!file) return;
    setError('');
    try {
      setFoto(await comprimirFotoPerfil(file));
      setFotoModificada(true);
    } catch (err) {
      setError(msg(err));
    }
  };

  const confirmarQuitarFoto = async () => {
    const resultado = await Swal.fire({
      title: '¿Quitar la foto de perfil?',
      text: 'La foto se quitará de tu cuenta cuando guardes los cambios.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, quitar foto',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      reverseButtons: true,
      heightAuto: false
    });
    if (!resultado.isConfirmed) return;
    setFoto(null);
    setFotoModificada(true);
  };

  const guardarPerfil = async (event: any) => {
    event.preventDefault();
    setGuardando(true);
    setError('');
    try {
      const body: any = { nombre: perfil.nombre.trim(), profesion: String(perfil.profesion || '').trim() };
      if (fotoModificada) body.fotoPerfil = foto;
      const data = await apiSend('/auth/profile', 'PUT', body);
      setPerfil(data.perfil);
      setFoto(data.perfil.foto_perfil || null);
      setFotoModificada(false);
      onSaved(data.perfil);
      await Swal.fire({
        icon: 'success',
        title: 'Cambios guardados',
        text: 'Tu perfil se actualizó correctamente.',
        timer: 1300,
        timerProgressBar: true,
        showConfirmButton: false,
        allowOutsideClick: false,
        allowEscapeKey: false,
        heightAuto: false
      });
      await Swal.fire({
        title: 'Volviendo a la página anterior',
        timer: 450,
        showConfirmButton: false,
        allowOutsideClick: false,
        allowEscapeKey: false,
        heightAuto: false,
        didOpen: () => Swal.showLoading()
      });
      onBack();
    } catch (err) {
      setError(msg(err));
      await Swal.fire({ title: 'No se pudo guardar el perfil', text: msg(err), icon: 'error', confirmButtonText: 'Entendido', confirmButtonColor: '#0f9488' });
    } finally {
      setGuardando(false);
    }
  };

  const iniciales = String(perfil?.nombre || perfil?.usuario || '?')
    .split(/\s+/).filter(Boolean).slice(0, 2).map((parte: string) => parte[0]?.toUpperCase()).join('');
  const rol = perfil?.rol === 'ADMIN' ? 'Administrador' : perfil?.rol;

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-4 sm:p-6">
      <div className="mx-auto max-w-3xl">
        <div className="mb-4 flex items-center gap-3">
          <button type="button" onClick={onBack} aria-label="Volver al sistema" className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"><ChevronLeft size={19} /></button>
          <div><h1 className="text-lg font-bold text-slate-900">Mi perfil</h1><p className="text-xs text-slate-500">Actualiza tu información personal.</p></div>
        </div>

        {error && <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
        <form onSubmit={guardarPerfil} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <section className="border-b border-slate-100 p-5 sm:p-6">
            <h2 className="text-sm font-bold text-slate-800">Información personal</h2>
            <p className="mt-1 text-xs text-slate-500">La foto se ajusta y comprime antes de guardarse.</p>
            <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-center">
              <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-teal-100 bg-gradient-to-br from-teal-50 to-slate-100 text-2xl font-bold text-teal-700">
                {foto ? <img src={foto} alt={`Foto de ${perfil?.nombre || 'perfil'}`} className="h-full w-full object-cover" /> : iniciales}
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-800">Foto de perfil</p>
                <p className="mt-1 text-xs text-slate-500">JPG, PNG o WebP · máximo 8 MB antes de comprimir.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => inputFotoRef.current?.click()} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:border-teal-300 hover:bg-teal-50"><Upload size={14} />{foto ? 'Cambiar foto' : 'Subir foto'}</button>
                  {foto && <button type="button" onClick={() => void confirmarQuitarFoto()} disabled={cargando || guardando} className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"><Trash2 size={14} />Quitar foto</button>}
                </div>
                <input ref={inputFotoRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={cambiarFoto} />
              </div>
            </div>
            <label className="mt-6 block max-w-xl text-xs font-semibold text-slate-600">Nombre completo
              <input value={perfil?.nombre || ''} onChange={(event) => setPerfil((actual: any) => ({ ...actual, nombre: event.target.value }))} maxLength={150} required disabled={cargando || guardando} className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-800 outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-100 disabled:bg-slate-50" />
            </label>
            <label className="mt-4 block max-w-xl text-xs font-semibold text-slate-600">Profesión
              <input value={perfil?.profesion || ''} onChange={(event) => setPerfil((actual: any) => ({ ...actual, profesion: event.target.value }))} maxLength={120} disabled={cargando || guardando} className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-800 outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-100 disabled:bg-slate-50" placeholder="Ej. Enfermero/a, médico/a, obstetra" />
            </label>
          </section>

          <section className="p-5 sm:p-6">
            <h2 className="text-sm font-bold text-slate-800">Datos de la cuenta</h2>
            <dl className="mt-4 grid gap-4 sm:grid-cols-2">
              <div><dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Usuario</dt><dd className="mt-1 text-sm font-medium text-slate-700">{perfil?.usuario || '—'}</dd></div>
              <div><dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Correo de acceso</dt><dd className="mt-1 break-all text-sm font-medium text-slate-700">{perfil?.correo || '—'}</dd><p className="mt-1 text-[11px] text-slate-400">El administrador gestiona los cambios de correo.</p></div>
              <div><dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Rol</dt><dd className="mt-1 text-sm font-medium text-slate-700">{rol || '—'}</dd></div>
              <div className="sm:col-span-2"><dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Estrategias asignadas</dt><dd className="mt-2 flex flex-wrap gap-1.5">{perfil?.estrategias?.length ? perfil.estrategias.map((codigo: string) => <span key={codigo} className="rounded-full border border-teal-100 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800">{codigo}</span>) : <span className="text-sm text-slate-500">{perfil?.rol === 'ADMIN' ? 'Todas las estrategias' : 'Sin estrategias asignadas'}</span>}</dd></div>
            </dl>
          </section>

          <div className="flex justify-end border-t border-slate-100 bg-slate-50/70 px-5 py-4 sm:px-6">
            <button type="submit" disabled={cargando || guardando || !perfil?.nombre?.trim()} className="inline-flex h-10 items-center gap-2 rounded-lg bg-teal-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50">{guardando ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}{guardando ? 'Guardando…' : 'Guardar cambios'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* Usuarios y roles (solo ADMIN)                                                              */
/* ========================================================================================== */
function UsuariosTab({ estrategias, usuarioActual, modal, setModal, refreshKey, setRefreshKey, setError }: any) {
  const [usuarios, setUsuarios] = useState<any[]>([]);
  const [cargando, setCargando] = useState(true);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const data = await apiGet('/usuarios');
      setUsuarios(data.usuarios || []);
    } catch (e) {
      setError(msg(e));
    } finally {
      setCargando(false);
    }
  }, [setError]);

  useEffect(() => { cargar(); }, [cargar, refreshKey]);

  const guardar = async (form: any) => {
    const editando = Boolean(form.id_usuario);
    try {
      const resultado = editando
        ? await apiSend('/usuarios/' + form.id_usuario, 'PUT', form)
        : await apiSend('/usuarios', 'POST', form);
      setModal(null);
      await cargar();
      await Swal.fire({
        title: editando ? 'Usuario actualizado' : 'Usuario creado',
        text: editando
          ? 'Se guardaron los cambios de ' + form.usuario + '.'
          : resultado.invitationSent
            ? 'Se agregó a ' + form.usuario + ' y se envió el enlace para activar su cuenta.'
            : !form.activo
              ? 'Se agregó a ' + form.usuario + ' como inactivo. Al activarlo, podrás enviarle el enlace desde Acciones.'
              : 'Se agregó a ' + form.usuario + '. No se envió el enlace; verifica correo y APP_BASE_URL o espera unos minutos, luego reenvíalo desde Acciones.',
        icon: !editando && !resultado.invitationSent ? 'warning' : 'success',
        confirmButtonText: 'Listo',
        confirmButtonColor: '#0f9488'
      });
    } catch (e) {
      throw e;
    }
  };

  const enviarEnlace = async (u: any) => {
    try {
      const resultado = await apiSend('/usuarios/' + u.id_usuario + '/enviar-enlace', 'POST', {});
      const accion = resultado.proposito === 'ACTIVACION' ? 'activación de cuenta' : 'recuperación de contraseña';
      await Swal.fire({ title: 'Enlace enviado', text: 'Se envió al correo registrado el enlace de ' + accion + '.', icon: 'success', confirmButtonText: 'Listo', confirmButtonColor: '#0f9488' });
    } catch (e) {
      await Swal.fire({ title: 'No se pudo enviar el enlace', text: msg(e), icon: 'error', confirmButtonText: 'Entendido', confirmButtonColor: '#0f9488' });
    }
  };

  const alternarActivo = async (u: any) => {
    const accion = u.activo ? 'desactivar' : 'activar';
    const decision = await Swal.fire({
      title: '¿' + accion[0].toUpperCase() + accion.slice(1) + ' usuario?',
      text: (u.nombre || u.usuario) + (u.activo ? ' ya no podrá' : ' podrá') + ' ingresar a OGESS.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, ' + accion,
      cancelButtonText: 'Cancelar',
      reverseButtons: true,
      confirmButtonColor: u.activo ? '#dc2626' : '#0f9488',
      cancelButtonColor: '#64748b'
    });
    if (!decision.isConfirmed) return;
    try {
      await apiSend('/usuarios/' + u.id_usuario, 'PUT', {
        usuario: u.usuario, nombre: u.nombre, correo: u.correo, rol: u.rol,
        activo: !u.activo, estrategias: u.estrategias
      });
      await cargar();
      await Swal.fire({
        title: u.activo ? 'Usuario desactivado' : 'Usuario activado',
        text: u.activo ? u.usuario + ' ya no puede iniciar sesión.' : u.usuario + ' puede iniciar sesión nuevamente.',
        icon: 'success',
        confirmButtonText: 'Listo',
        confirmButtonColor: '#0f9488'
      });
    } catch (e) {
      await Swal.fire({ title: 'No se pudo ' + accion + ' el usuario', text: msg(e), icon: 'error', confirmButtonText: 'Entendido', confirmButtonColor: '#0f9488' });
    }
  };

  const eliminarUsuario = async (u: any) => {
    const decision = await Swal.fire({
      title: '¿Eliminar usuario permanentemente?',
      text: `Se eliminará la cuenta ${u.usuario}. Si solo quieres impedir su acceso, cancela y usa la opción de desactivar.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Conservar usuario',
      reverseButtons: true,
      confirmButtonColor: '#dc2626',
      cancelButtonColor: '#64748b'
    });
    if (!decision.isConfirmed) return;
    try {
      await apiSend('/usuarios/' + u.id_usuario, 'DELETE');
      await cargar();
      await Swal.fire({
        title: 'Usuario eliminado',
        text: `La cuenta ${u.usuario} fue eliminada.`,
        icon: 'success',
        confirmButtonText: 'Listo',
        confirmButtonColor: '#0f9488'
      });
    } catch (e) {
      await Swal.fire({ title: 'No se pudo eliminar el usuario', text: msg(e), icon: 'error', confirmButtonText: 'Entendido', confirmButtonColor: '#0f9488' });
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-50">
      <div className="flex-1 overflow-auto p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
          <button
            onClick={() => setRefreshKey((value: number) => value + 1)}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2"
            title="Actualizar usuarios"
          >
            <RefreshCw size={16} /> Actualizar
          </button>
          <button
            onClick={() => setModal({ usuario: '', nombre: '', profesion: '', correo: '', rol: 'COORDINADOR', activo: true, estrategias: [] })}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-teal-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2"
          >
            <Plus size={16} /> Nuevo usuario
          </button>
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left border-collapse min-w-[1050px]">
            <thead className="bg-slate-50">
              <tr className="text-slate-500 text-[11px] uppercase tracking-wider font-semibold">
                <th className="py-3 px-4 border-b border-slate-200">Usuario</th>
                <th className="py-3 px-4 border-b border-slate-200">Nombre</th>
                <th className="py-3 px-4 border-b border-slate-200">Correo de acceso</th>
                <th className="py-3 px-4 border-b border-slate-200 w-32">Rol</th>
                <th className="py-3 px-4 border-b border-slate-200">Estrategias</th>
                <th className="py-3 px-4 border-b border-slate-200 w-28">Estado</th>
                <th className="py-3 px-4 border-b border-slate-200 w-36">Último acceso</th>
                <th className="py-3 px-4 border-b border-slate-200 w-28 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cargando ? (
                <tr><td colSpan={8} className="py-12 text-center text-slate-500"><Loader2 className="animate-spin inline mr-2" size={18} /> Cargando usuarios…</td></tr>
              ) : usuarios.length === 0 ? (
                <tr><td colSpan={8} className="py-12 text-center text-slate-500">No hay usuarios registrados.</td></tr>
              ) : usuarios.map((u) => (
                <tr key={u.id_usuario} className="hover:bg-teal-50/30 transition-colors">
                  <td className="py-3 px-4 text-sm font-mono font-semibold text-slate-800">
                    {u.usuario}
                    {u.id_usuario === usuarioActual?.id_usuario && <span className="ml-2 text-[10px] font-sans font-bold text-teal-700 bg-teal-100 px-1.5 py-0.5 rounded">USTED</span>}
                  </td>
                  <td className="py-3 px-4 text-sm text-slate-700">{u.nombre}</td>
                  <td className="py-3 px-4 text-sm text-slate-700">{u.correo || <span className="text-amber-700">Correo pendiente</span>}{u.correo_verificado_en && <span className="ml-2 text-[10px] text-emerald-700">Verificado</span>}</td>
                  <td className="py-3 px-4">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${u.rol === 'ADMIN' ? 'bg-indigo-50 text-indigo-700 border border-indigo-200' : 'bg-teal-50 text-teal-700 border border-teal-200'}`}>
                      {u.rol === 'ADMIN' ? <ShieldCheck size={11} /> : <UserIcon size={11} />}
                      {u.rol}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    {u.rol === 'ADMIN' ? (
                      <span className="text-xs text-slate-500 italic">Todas</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {(u.estrategias || []).length === 0
                          ? <span className="text-xs text-rose-600">Sin asignar</span>
                          : (u.estrategias || []).map((c: string) => (
                              <span key={c} className="px-1.5 py-0.5 bg-slate-100 text-slate-700 border border-slate-200 rounded text-[10px] font-mono font-bold">{c}</span>
                            ))}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${u.activo ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-500 border border-slate-200'}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${u.activo ? 'bg-emerald-500' : 'bg-slate-400'}`}></span>
                      {u.activo ? 'ACTIVO' : 'INACTIVO'}
                    </span>
                    <span className={`mt-1 block text-[10px] font-semibold ${u.credenciales_activadas_en ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {u.credenciales_activadas_en ? 'Acceso configurado' : 'Pendiente de activación'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-500">
                    {u.ultimo_acceso ? new Date(u.ultimo_acceso).toLocaleString('es-PE') : '—'}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex justify-center items-center gap-1">
                      <button onClick={() => setModal({ ...u })} className="p-1.5 text-teal-600 hover:bg-teal-100 rounded-md transition-colors" title="Editar">
                        <Edit2 size={16} />
                      </button>
                      <button onClick={() => enviarEnlace(u)} disabled={!u.activo || !u.correo} className="p-1.5 text-sky-700 hover:bg-sky-100 rounded-md transition-colors disabled:opacity-30 disabled:cursor-not-allowed" title={u.credenciales_activadas_en && u.correo_verificado_en ? 'Enviar enlace de recuperación' : 'Enviar enlace de activación'}>
                        <Mail size={16} />
                      </button>
                      <button
                        onClick={() => alternarActivo(u)}
                        disabled={u.id_usuario === usuarioActual?.id_usuario}
                        className="p-1.5 text-amber-600 hover:bg-amber-100 rounded-md transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        title={u.activo ? 'Desactivar' : 'Activar'}
                      >
                        <Power size={16} />
                      </button>
                      <button
                        onClick={() => eliminarUsuario(u)}
                        disabled={u.id_usuario === usuarioActual?.id_usuario}
                        className="p-1.5 text-rose-600 hover:bg-rose-100 rounded-md transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        title={u.id_usuario === usuarioActual?.id_usuario ? 'No puedes eliminar tu propia cuenta' : 'Eliminar permanentemente'}
                        aria-label={'Eliminar usuario ' + u.usuario}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {modal && (
        <ModalUsuario
          inicial={modal}
          estrategias={estrategias}
          esPropio={modal.id_usuario === usuarioActual?.id_usuario}
          onClose={() => setModal(null)}
          onSave={guardar}
        />
      )}
    </div>
  );
}

function ModalUsuario({ inicial, estrategias, esPropio, onClose, onSave }: any) {
  const [form, setForm] = useState<any>({
    id_usuario: inicial.id_usuario || null,
    usuario: inicial.usuario || '',
    nombre: inicial.nombre || '',
    profesion: inicial.profesion || '',
    correo: inicial.correo || '',
    rol: inicial.rol || 'COORDINADOR',
    activo: inicial.activo !== false,
    estrategias: [...(inicial.estrategias || [])]
  });
  const [guardando, setGuardando] = useState(false);
  const esEdicion = !!form.id_usuario;

  const cambiar = (campo: string, valor: any) => setForm((p: any) => ({ ...p, [campo]: valor }));
  const alternarEstrategia = (codigo: string) => {
    setForm((p: any) => ({
      ...p,
      estrategias: p.estrategias.includes(codigo)
        ? p.estrategias.filter((c: string) => c !== codigo)
        : [...p.estrategias, codigo]
    }));
  };

  const submit = async (e: any) => {
    e.preventDefault();
    setGuardando(true);
    try {
      await onSave(form);
    } catch (err) {
      await Swal.fire({ title: esEdicion ? 'No se pudieron guardar los cambios' : 'No se pudo crear el usuario', text: msg(err), icon: 'error', confirmButtonText: 'Entendido', confirmButtonColor: '#0f9488' });
    } finally {
      setGuardando(false);
    }
  };

  return createPortal(
    <div role="presentation" className="fixed inset-0 z-[1050] flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-sm sm:p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="modal-usuario-title" className="flex max-h-[86vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <div>
            <h3 id="modal-usuario-title" className="text-base font-bold text-slate-800">{esEdicion ? 'Editar Usuario' : 'Nuevo Usuario'}</h3>
            <p className="text-xs text-slate-500">El rol COORDINADOR solo accede a las estrategias marcadas.</p>
          </div>
          <button onClick={onClose} className="p-2 text-slate-400 hover:bg-slate-100 rounded-lg"><X size={20} /></button>
        </div>

        <form onSubmit={submit} className="flex-1 overflow-y-auto p-5 space-y-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Campo label="Usuario *">
              <input value={form.usuario} onChange={(e) => cambiar('usuario', e.target.value)} required className={`${inputClass} font-mono`} placeholder="ej. coord.ocular" />
            </Campo>
            <Campo label="Nombre completo *">
              <input value={form.nombre} onChange={(e) => cambiar('nombre', e.target.value)} required className={inputClass} placeholder="ej. Juan Pérez" />
            </Campo>
          </div>

          <Campo label={esEdicion ? "Correo de acceso (opcional)" : "Correo de acceso *"}>
            <input type="email" autoComplete="email" value={form.correo} onChange={(e) => cambiar('correo', e.target.value)} required={!esEdicion} maxLength={254} className={inputClass} placeholder="persona@correo.com" />
          </Campo>
          <Campo label="Profesión">
            <input value={form.profesion} onChange={(e) => cambiar('profesion', e.target.value)} maxLength={120} className={inputClass} placeholder="Ej. Enfermero/a, médico/a, obstetra" />
          </Campo>
          <Campo label="Rol *">
            <select value={form.rol} onChange={(e) => cambiar('rol', e.target.value)} className={inputClass} disabled={esPropio}>
              <option value="COORDINADOR">COORDINADOR</option>
              <option value="ADMIN">ADMIN</option>
            </select>
            {esPropio && <p className="text-[11px] text-slate-400 mt-1">No puede cambiar su propio rol.</p>}
          </Campo>

          {form.rol === 'COORDINADOR' && (
            <div>
              <span className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Estrategias asignadas *</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {estrategias.map((e: any) => {
                  const Icon = ICONOS[e.codigo] || FileText;
                  const marcada = form.estrategias.includes(e.codigo);
                  return (
                    <label
                      key={e.codigo}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer text-sm transition-colors ${marcada ? 'bg-teal-50 border-teal-300 text-teal-800' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                    >
                      <input type="checkbox" checked={marcada} onChange={() => alternarEstrategia(e.codigo)} className="accent-teal-600" />
                      <Icon size={15} />
                      <span className="flex-1">{e.nombre}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={form.activo}
              onChange={(e) => cambiar('activo', e.target.checked)}
              disabled={esPropio}
              className="accent-teal-600"
            />
            Usuario activo
            {esPropio && <span className="text-[11px] text-slate-400">(no puede desactivarse a sí mismo)</span>}
          </label>

          <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
            <button type="button" onClick={onClose} className="px-5 py-2.5 text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200 font-semibold">Cancelar</button>
            <button type="submit" disabled={guardando} className="px-6 py-2.5 text-white bg-teal-600 rounded-lg hover:bg-teal-700 font-bold flex items-center gap-2 transition-colors shadow-md disabled:opacity-60">
              {guardando ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
              {esEdicion ? 'Guardar Cambios' : 'Crear Usuario'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

/* ========================================================================================== */
/* Tabla de reglas                                                                            */
/* ========================================================================================== */
function ReglasTab({
  esPromsa, usaFiltrosAmplios, tituloFiltros, anio, anios, setAnio, puedeRecalcular, recalculando, onRecalcular,
  reglas, totalReglas, cargando, searchQuery, setSearchQuery,
  productos, subproductos, filtroProducto, setFiltroProducto,
  filtroSubproducto, setFiltroSubproducto,
  onNueva, onEditar, onEliminar, onExport, onImportClick, puedeEditar
}: any) {
  const hayFiltros = !!filtroProducto || !!filtroSubproducto || !!searchQuery;
  return (
    <div className={`flex flex-1 min-h-0 min-w-0 flex-col bg-slate-50 ${usaFiltrosAmplios ? 'overflow-y-auto sm:overflow-hidden p-4 sm:p-6' : ''}`}>
      <div className={usaFiltrosAmplios ? 'flex min-w-0 flex-col sm:flex-1 sm:min-h-0' : 'contents'}>
      {usaFiltrosAmplios && (
        <section className="mb-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm" aria-label={tituloFiltros}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-slate-700">{tituloFiltros}</h2>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="text-xs text-slate-500">{reglas.length} de {totalReglas} reglas</span>
              {hayFiltros && <button type="button" onClick={() => { setFiltroProducto(''); setFiltroSubproducto(''); setSearchQuery(''); }} className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"><X size={14} /> Limpiar</button>}
              {puedeRecalcular && <button onClick={onRecalcular} disabled={recalculando} title="Recalcular reglas contra el HIS" className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:cursor-wait disabled:opacity-60">{!recalculando && <RefreshCw size={14} />}{recalculando ? 'Recalculando…' : 'Recalcular'}</button>}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <label className="min-w-0 text-xs font-semibold text-slate-500">AÑO
              <select value={anio} onChange={(event) => setAnio(Number(event.target.value))} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500">
                {anios.map((valor: number) => <option key={valor} value={valor}>{esPromsa ? valor : `Año ${valor}`}</option>)}
              </select>
            </label>
            <label className="min-w-0 text-xs font-semibold text-slate-500">BÚSQUEDA
              <div className="relative mt-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} aria-hidden="true" />
                <input type={esPromsa ? 'search' : 'text'} placeholder={esPromsa ? 'Subproducto, proceso o código' : 'Buscar por subproducto, proceso o código...'} value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm font-normal text-slate-700 outline-none placeholder:text-slate-400 focus:border-teal-500" />
              </div>
            </label>
            <label className="min-w-0 text-xs font-semibold text-slate-500">PRODUCTO
              <select value={filtroProducto} onChange={(event) => setFiltroProducto(event.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500">
                <option value="">Todos los productos</option>
                {productos.map((producto: any) => <option key={producto.id} value={producto.id}>{producto.nombre}</option>)}
              </select>
            </label>
            <label className="min-w-0 text-xs font-semibold text-slate-500">SUBPRODUCTO
              <select value={filtroSubproducto} onChange={(event) => setFiltroSubproducto(event.target.value)} disabled={!subproductos.length} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500 disabled:bg-slate-100 disabled:text-slate-400">
                <option value="">Todos los subproductos</option>
                {subproductos.map((subproducto: any) => <option key={subproducto.id} value={subproducto.id}>{subproducto.codigo ? `${subproducto.codigo} — ${subproducto.nombre}` : subproducto.nombre}</option>)}
              </select>
            </label>
          </div>
        </section>
      )}
      <div className={`${usaFiltrosAmplios ? 'mb-4 justify-end' : 'border-b border-slate-200 bg-white p-6 justify-between'} flex shrink-0 flex-wrap items-center gap-4`}>
        {!usaFiltrosAmplios && <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input
              type="text"
              placeholder="Buscar por subproducto, proceso o código..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:border-teal-500 focus:ring-2 focus:ring-teal-200 transition-all text-sm outline-none"
            />
          </div>
          <select
            value={filtroProducto}
            onChange={(e) => setFiltroProducto(e.target.value)}
            title="Filtrar por producto"
            className="max-w-[16rem] bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm outline-none focus:bg-white focus:border-teal-500 focus:ring-2 focus:ring-teal-200"
          >
            <option value="">Todos los productos</option>
            {productos.map((p: any) => (
              <option key={p.id} value={p.id}>{p.nombre}</option>
            ))}
          </select>
          <select
            value={filtroSubproducto}
            onChange={(e) => setFiltroSubproducto(e.target.value)}
            title="Filtrar por subproducto"
            disabled={!subproductos.length}
            className="max-w-[22rem] bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm outline-none focus:bg-white focus:border-teal-500 focus:ring-2 focus:ring-teal-200 disabled:opacity-50"
          >
            <option value="">Todos los subproductos</option>
            {subproductos.map((s: any) => (
              <option key={s.id} value={s.id}>
                {s.codigo ? `${s.codigo} — ${s.nombre}` : s.nombre}
              </option>
            ))}
          </select>
          {hayFiltros && (
            <button
              onClick={() => { setFiltroProducto(''); setFiltroSubproducto(''); setSearchQuery(''); }}
              className="flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-300 text-slate-600 text-xs font-semibold hover:bg-slate-50"
              title="Quitar todos los filtros"
            >
              <X size={14} /> Limpiar
            </button>
          )}
          <span className="text-xs text-slate-500 whitespace-nowrap">
            {reglas.length === totalReglas ? `${totalReglas} reglas` : `${reglas.length} de ${totalReglas} reglas`}
          </span>
        </div>}
        <div className="flex flex-wrap items-center gap-3">
          {puedeEditar && (
            <button onClick={onImportClick} className="flex items-center gap-2 bg-white text-slate-600 border border-slate-300 hover:bg-slate-50 px-4 py-2 rounded-lg font-semibold text-sm transition-colors shadow-sm">
              <Upload size={16} /> Importar JSON
            </button>
          )}
          <button onClick={onExport} className="flex items-center gap-2 bg-white text-slate-600 border border-slate-300 hover:bg-slate-50 px-4 py-2 rounded-lg font-semibold text-sm transition-colors shadow-sm">
            <Download size={16} /> Descargar Matriz
          </button>
          {puedeEditar && (
            <button
              onClick={onNueva}
              className="flex items-center gap-2 bg-teal-600 text-white hover:bg-teal-700 px-4 py-2 rounded-lg font-semibold text-sm transition-colors shadow-sm"
            >
              <Plus size={16} /> Nueva Regla
            </button>
          )}
        </div>
      </div>

      <div className={`flex min-w-0 ${usaFiltrosAmplios ? 'min-h-[50vh] flex-none sm:min-h-0 sm:flex-1' : 'flex-1 min-h-0'} ${usaFiltrosAmplios ? '' : 'p-6'}`}>
        {cargando || reglas.length === 0 ? (
          <div role="status" className={`flex min-h-40 w-full items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 ${esPromsa ? 'border-dashed' : ''}`}>
            {cargando ? <span><Loader2 className="animate-spin inline mr-2" size={18} /> Cargando reglas…</span> : esPromsa ? (
              <div className="flex max-w-sm flex-col items-center gap-3 py-8">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-50 text-teal-700"><Users size={27} aria-hidden="true" /></div>
                <h2 className="text-base font-bold text-slate-800">{hayFiltros ? 'No hay coincidencias' : 'Aún no hay reglas en PROMSA'}</h2>
                <p className="text-sm leading-6 text-slate-500">{hayFiltros ? 'Prueba otros términos o limpia los filtros para ver todas las reglas.' : 'Las reglas de esta estrategia aparecerán aquí cuando se agreguen.'}</p>
                {hayFiltros ? <button type="button" onClick={() => { setFiltroProducto(''); setFiltroSubproducto(''); setSearchQuery(''); }} className="mt-1 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Limpiar filtros</button> : puedeEditar ? <button type="button" onClick={onNueva} className="mt-1 inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"><Plus size={16} /> Nueva Regla</button> : null}
              </div>
            ) : <span>{hayFiltros ? 'No se encontraron reglas con estos filtros.' : 'No hay reglas disponibles para esta estrategia.'}</span>}
          </div>
        ) : (
        <div className="rules-viewport min-h-0 w-full overflow-auto rounded-xl border border-slate-200 bg-white shadow-sm" tabIndex={0} role="region" aria-label="Tabla de reglas; desplazamiento horizontal y vertical">
          <table className="rules-table w-full table-fixed text-left border-separate border-spacing-0" style={{ minWidth: puedeEditar ? 1480 : 1384 }}>
            <colgroup>
              <col style={{ width: 240 }} />
              <col style={{ width: 88 }} />
              <col style={{ width: 300 }} />
              <col />
              <col style={{ width: 96 }} />
              <col />
              <col style={{ width: 128 }} />
              <col style={{ width: 96 }} />
              {puedeEditar && <col style={{ width: 96 }} />}
            </colgroup>
            <thead>
              <tr className="text-slate-500 text-[11px] uppercase tracking-wider font-bold">
                <th scope="col" className="rule-process py-3 px-4">Proceso</th>
                <th scope="col" className="rule-unit py-3 px-4">U.M.</th>
                <th scope="col" className="rule-activity py-3 px-4">Subproducto / Actividad</th>
                <th scope="col" className="py-3 px-4">Códigos (CIE/CPT)</th>
                <th scope="col" className="py-3 px-4">Dx / Lab</th>
                <th scope="col" className="py-3 px-4">Población / Restricción</th>
                <th scope="col" className="py-3 px-4">Fuente</th>
                <th scope="col" className="py-3 px-4 text-right">Resultado</th>
                {puedeEditar && (
                  <th scope="col" className="py-3 px-4 text-center">Acciones</th>
                )}
              </tr>
            </thead>
            <tbody>
              {
                reglas.map((rule: any) => (
                  <tr key={rule.id_regla} className="hover:bg-teal-50/30 transition-colors group">
                    <td className="rule-process py-3 px-4 text-xs font-semibold text-teal-700 bg-teal-50">
                      <details className="rule-description">
                        <summary className="cursor-pointer rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-500" title={rule.proceso || 'Sin proceso'}>
                          <span className="rule-description-text line-clamp-3 leading-5">{rule.proceso || '—'}</span>
                        </summary>
                      </details>
                    </td>
                    <td className="rule-unit py-3 px-4 text-xs font-semibold text-slate-600 bg-white">
                      {rule.unidad_medida}
                    </td>
                    <td className="rule-activity py-3 px-4 text-sm text-slate-800 font-medium bg-white">
                      <div className="line-clamp-2" title={rule.subproducto}>{rule.subproducto}</div>
                      {rule.codigo_origen && <div className="text-[10px] text-slate-400 font-mono mt-0.5">{rule.codigo_origen}</div>}
                    </td>
                    <td className="py-3 px-4 align-top">
                      <div className="flex flex-wrap gap-1 max-h-16 overflow-hidden">
                        {rule.codigos
                          ? rule.codigos.split(',').filter(Boolean).map((c: any, i: number) => (
                              <span key={i} className="px-1.5 py-0.5 bg-slate-100 text-slate-700 border border-slate-200 rounded text-[11px] font-mono font-bold break-all">
                                {c.trim()}
                              </span>
                            ))
                          : <span className="text-slate-300">—</span>}
                      </div>
                      {rule.codigos_requeridos && (
                        <div className="mt-1 text-[10px] font-mono text-indigo-600 leading-tight break-words" title={rule.codigos_requeridos}>
                          con: {rule.codigos_requeridos}
                        </div>
                      )}
                      {rule.id_ups && (
                        <div className="mt-0.5 text-[10px] font-mono text-amber-600 break-words">UPS: {rule.id_ups}</div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-[11px] font-bold text-slate-700 flex flex-col gap-0.5">
                        <span className="text-slate-500 font-normal">TD: <span className="text-slate-800 font-bold">{rule.tipo_dx || '—'}</span></span>
                        <span className="text-slate-500 font-normal">Lab: <span className="text-slate-800 font-mono font-bold text-teal-600 bg-teal-50 px-1 rounded">{rule.valor_lab || '—'}</span></span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <div className="flex flex-col gap-1.5">
                        {rule.rango_edad && (
                          <div className="font-semibold text-slate-700 flex items-center gap-1.5 bg-slate-50 w-fit px-1.5 py-0.5 rounded border border-slate-100">
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                            {rule.rango_edad}
                          </div>
                        )}
                        {(rule.condicion_sexo && rule.condicion_sexo !== 'Ambos') && (
                          <div className="font-semibold flex items-center gap-1.5 text-pink-700 bg-pink-50 w-fit px-1.5 py-0.5 rounded border border-pink-200">
                            <Users size={10} /> {rule.condicion_sexo}
                          </div>
                        )}
                        {rule.pab_op && (rule.pab_femenino || rule.pab_masculino) && (
                          <div className="font-semibold text-emerald-700 bg-emerald-50 w-fit px-1.5 py-0.5 rounded border border-emerald-200">
                            Perímetro {rule.pab_op} {rule.pab_femenino ?? '?'} cm F / {rule.pab_masculino ?? '?'} cm M
                          </div>
                        )}
                        {rule.solo_gestante && (
                          <div className="font-semibold text-purple-700 bg-purple-50 w-fit px-1.5 py-0.5 rounded border border-purple-200">Gestante</div>
                        )}
                        {rule.excluir_gestante && (
                          <div className="font-semibold text-slate-500 bg-slate-50 w-fit px-1.5 py-0.5 rounded border border-slate-200">No gestante</div>
                        )}
                        {rule.restriccion && (
                          <div className="text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded font-medium flex items-start gap-1">
                            <AlertCircle size={12} className="mt-0.5 shrink-0" />
                            <span className="line-clamp-2 leading-tight" title={rule.restriccion}>{rule.restriccion}</span>
                          </div>
                        )}
                        {!rule.rango_edad && !rule.restriccion && (!rule.condicion_sexo || rule.condicion_sexo === 'Ambos') && !rule.solo_gestante && !rule.excluir_gestante && (
                          <span className="text-slate-300 italic">Sin restricciones</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <BadgeFuente fuente={rule.fuente} />
                        {rule.activo === false && (
                          <span
                            className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800"
                            title={rule.restriccion || 'Esta sintaxis requiere una revisión técnica antes de calcular resultados.'}
                          >
                            Revisión pendiente
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <span className={`text-sm font-black tabular-nums ${Number(rule.valor) > 0 ? 'text-teal-700' : 'text-slate-300'}`}>
                        {rule.valor === undefined ? '—' : fmt(rule.valor)}
                      </span>
                    </td>
                    {puedeEditar && (
                      <td className="py-3 px-4 text-center">
                        <div className="flex justify-center items-center gap-2">
                          <button onClick={() => onEditar(rule)} className="p-1.5 text-teal-600 hover:bg-teal-100 rounded-md transition-colors" title="Editar">
                            <Edit2 size={16} />
                          </button>
                          <button onClick={() => onEliminar(rule.id_regla)} className="p-1.5 text-rose-500 hover:bg-rose-100 rounded-md transition-colors" title="Eliminar">
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              }
            </tbody>
          </table>
        </div>
        )}
      </div>
      </div>
    </div>
  );
}

/* ========================================================================================== */
/* Reporte                                                                                    */
/* ========================================================================================== */
function ReporteTab({ resumen, cargando, ultimoSync, progresoSync, porMesData, topEessData, filtros, opciones, acciones, puedeRecalcular, recalculando, onRecalcular }: any) {
  const mostrarCarga = Boolean(cargando || recalculando);
  const porcentaje = Math.max(0, Math.min(100, Number(progresoSync?.porcentaje ?? 1)));
  const etapaActual = ({ his: 0, reglas: 1, resumen: 2, completo: 3 } as Record<string, number>)[progresoSync?.etapa] ?? -1;
  const etapasCarga = [
    { id: 'his', label: 'Actualizando datos HIS', icon: Database },
    { id: 'reglas', label: 'Aplicando reglas', icon: Activity },
    { id: 'resumen', label: 'Actualizando resumen', icon: RefreshCw }
  ];
  const kpis = resumen?.kpis || {};
  return (
    <div className="flex flex-col h-full bg-slate-50 p-6 overflow-auto">
      <section className="mb-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-slate-700">Filtros del reporte</h2>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {ultimoSync && <span className="text-xs text-slate-500">Último cálculo: {new Date(ultimoSync.finalizado || ultimoSync.iniciado).toLocaleString('es-PE')}</span>}
            {puedeRecalcular && <button onClick={onRecalcular} disabled={recalculando} title="Recalcular reglas contra el HIS" className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:cursor-wait disabled:opacity-60">{!recalculando && <RefreshCw size={14} />}{recalculando ? 'Recalculando…' : 'Recalcular'}</button>}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <label className="min-w-0 text-xs font-semibold text-slate-500">AÑO
            <select value={filtros.anio} onChange={(e) => acciones.setAnio(Number(e.target.value))} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500">
              {opciones.anios.map((a: number) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">MES
            <select value={filtros.mes} onChange={(e) => acciones.setMes(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500">
              <option value="">Todos los meses</option>
              {MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">ESTRATEGIA
            <select value={filtros.estrategia} onChange={(e) => acciones.setEstrategia(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500">
              <option value="">Todas las estrategias</option>
              {opciones.estrategias.map((e: any) => <option key={e.codigo} value={e.codigo}>{e.nombre}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">RED
            <select value={filtros.red} onChange={(e) => { acciones.setRed(e.target.value); acciones.setMicrored(''); acciones.setEstablecimiento(''); }} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500">
              <option value="">Todas las redes</option>
              {opciones.redes.map((red: string) => <option key={red} value={red}>{red}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">MICRORRED
            <select value={filtros.microred} onChange={(e) => { acciones.setMicrored(e.target.value); acciones.setEstablecimiento(''); }} disabled={!opciones.microredes.length} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500 disabled:bg-slate-100 disabled:text-slate-400">
              <option value="">Todas las microrredes</option>
              {opciones.microredes.map((microred: string) => <option key={microred} value={microred}>{microred}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">ESTABLECIMIENTO
            <select value={filtros.est} onChange={(e) => acciones.setEstablecimiento(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500">
              <option value="">Todos los establecimientos</option>
              {opciones.establecimientos.map((est: any) => <option key={est.id} value={String(est.id)}>{est.nombre}</option>)}
            </select>
          </label>
        </div>
      </section>
      {mostrarCarga && (
        <section role='status' aria-live='polite' aria-busy='true' className='mb-6 flex min-h-[360px] flex-1 flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-10 shadow-sm md:px-10'>
          <div className="w-full max-w-2xl">
            <div className="mb-6 flex items-center gap-4">
              <span className='flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-teal-50 text-teal-700'><Loader2 size={28} className='animate-spin' /></span>
              <div className="min-w-0 flex-1">
                <span className='mb-1 inline-flex items-center gap-2 rounded-full bg-teal-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-teal-800'><span className='h-2 w-2 animate-pulse rounded-full bg-teal-500' />{recalculando ? 'Sincronización en curso' : 'Preparando reporte'}</span>
                <h3 className='text-lg font-bold text-slate-900'>{recalculando ? 'Recalculando supervisión ' + filtros.anio : 'Cargando reporte ' + filtros.anio}</h3>
                <p className='mt-1 text-sm text-slate-500'>{recalculando ? (progresoSync?.detalle || progresoSync?.mensaje || 'Se actualizan las atenciones HIS y las reglas; el resumen aparecerá al finalizar.') : 'Estamos consultando los resultados y preparando los indicadores.'}</p>
              </div>
            </div>
            <div className='mb-2 flex items-center justify-between gap-3 text-xs text-slate-500'>
              <span className='truncate'>{recalculando ? (progresoSync?.mensaje || 'Preparando sincronización') : 'Consultando datos del reporte'}</span>
              {recalculando && <strong className='shrink-0 text-sm font-bold text-teal-800'>{porcentaje}%</strong>}
            </div>
            <div role={recalculando ? 'progressbar' : undefined} aria-valuemin={recalculando ? 0 : undefined} aria-valuemax={recalculando ? 100 : undefined} aria-valuenow={recalculando ? porcentaje : undefined} className='h-2 overflow-hidden rounded-full bg-slate-100'>
              <div className={'h-full rounded-full bg-gradient-to-r from-teal-500 via-teal-400 to-cyan-400 transition-[width] duration-500 ease-out ' + (recalculando ? '' : 'w-1/3 animate-pulse')} style={recalculando ? { width: porcentaje + '%' } : undefined} />
            </div>
            {recalculando && (progresoSync?.filas_procesadas > 0 || progresoSync?.reglas_totales > 0) && <div className='mt-2 flex flex-wrap justify-between gap-2 text-xs text-slate-500'>
              {progresoSync?.filas_procesadas > 0 && <span>{Number(progresoSync.filas_procesadas).toLocaleString('es-PE')} filas HIS cargadas</span>}
              {progresoSync?.reglas_totales > 0 && <span>{progresoSync.reglas_completadas || 0} de {progresoSync.reglas_totales} reglas evaluadas</span>}
            </div>}
            <div className='mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500'>
              {etapasCarga.map((etapa, index) => {
                const Icono = etapa.icon;
                const completada = recalculando && etapaActual > index;
                const activa = recalculando && etapaActual === index;
                return <span key={etapa.id} className={'inline-flex items-center gap-1.5 '+(completada ? 'font-semibold text-emerald-700' : activa ? 'font-semibold text-teal-800' : 'text-slate-400')}>{completada ? <CheckCircle2 size={14} /> : <Icono size={14} className={activa ? 'text-teal-700' : ''} />} {etapa.label}</span>;
              })}
            </div>
          </div>
        </section>
      )}

      <div className={mostrarCarga ? 'hidden' : ''}>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-5 mb-8">
        <KpiCard titulo="Reglas activas" valor={fmt(kpis.reglas_totales)} icon={<FileText size={22} />} color="teal" />
        <KpiCard titulo="Reglas con datos" valor={fmt(kpis.reglas_con_datos)} icon={<CheckCircle2 size={22} />} color="emerald" />
        <KpiCard titulo="Total supervisado" valor={fmt(kpis.total_registros)} icon={<Users size={22} />} color="blue" />
        <KpiCard titulo="Piezas / Sumar Lab" valor={fmt(kpis.total_piezas)} icon={<Activity size={22} />} color="purple" />
      </div>

      <p className="text-xs text-slate-500 -mt-4 mb-8">
        El <strong>total supervisado</strong> agrupa indicadores con distinta unidad (atenciones, personas y casos);
        no es una suma comparable con <strong>piezas</strong>. Use los filtros de mes, estrategia y establecimiento
        para analizarlos por separado.
      </p>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 mb-8">
        <Panel titulo="Evolución mensual" subtitulo="Haz clic en una barra para filtrar por mes">
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={porMesData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="nombre" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} tickFormatter={fmt} />
                <Tooltip cursor={false} formatter={(v) => [fmt(v), 'Registros supervisados']} labelStyle={{ color: '#0f172a', fontWeight: 600 }} contentStyle={{ borderRadius: 8, border: '1px solid #cbd5e1', boxShadow: '0 8px 20px rgba(15, 23, 42, .12)', fontSize: 12 }} />
                <Bar dataKey="total" fill="#0d9488" radius={[5, 5, 0, 0]} maxBarSize={46} animationDuration={500} activeBar={{ fillOpacity: 0.78, stroke: '#0f766e', strokeWidth: 1 }}>
                  {porMesData.map((mes: any) => (
                    <Cell key={mes.mes} cursor="pointer" onClick={() => acciones.setMes(String(filtros.mes) === String(mes.mes) ? '' : String(mes.mes))} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel titulo="Avance por estrategia" subtitulo="Haz clic en una barra para filtrar por estrategia">
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={(resumen?.porEstrategia || []).map((e: any) => ({ ...e, nombre: e.estrategia, codigo: e.estrategia_codigo }))}
                layout="vertical"
                margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} tickFormatter={fmt} />
                <YAxis type="category" dataKey="nombre" width={130} tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                <Tooltip cursor={false} formatter={(v) => [fmt(v), 'Registros supervisados']} labelStyle={{ color: '#0f172a', fontWeight: 600 }} contentStyle={{ borderRadius: 8, border: '1px solid #cbd5e1', boxShadow: '0 8px 20px rgba(15, 23, 42, .12)', fontSize: 12 }} />
                <Bar dataKey="total" radius={[0, 5, 5, 0]} maxBarSize={26} animationDuration={500} activeBar={{ fillOpacity: 0.78, stroke: '#0f172a', strokeWidth: 1 }}>
                  {(resumen?.porEstrategia || []).map((e: any, i: number) => (
                    <Cell key={e.estrategia_codigo || i} cursor="pointer" fill={['#0d9488', '#2563eb', '#7c3aed', '#db2777', '#f59e0b'][i % 5]} onClick={() => acciones.setEstrategia(filtros.estrategia === e.estrategia_codigo ? '' : e.estrategia_codigo)} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <Panel titulo="Top establecimientos" subtitulo="10 establecimientos con mayor volumen">
          <div className="overflow-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-100">
                  <th className="text-left py-2">Establecimiento</th>
                  <th className="text-right py-2 w-28">Registros</th>
                </tr>
              </thead>
              <tbody>
                {topEessData.length === 0 && (
                  <tr><td colSpan={2} className="py-6 text-center text-slate-400">Sin datos para los filtros seleccionados</td></tr>
                )}
                {topEessData.map((e: any) => (
                  <tr key={e.id_establecimiento} className="border-b border-slate-50 last:border-0">
                    <td className="py-2 text-slate-700" title={e.establecimiento}>{e.nombre}</td>
                    <td className="py-2 text-right font-bold tabular-nums text-slate-800">{fmt(e.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel titulo="Top subproductos" subtitulo="15 subproductos con mayor resultado">
          <div className="overflow-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-100">
                  <th className="text-left py-2">Subproducto</th>
                  <th className="text-right py-2 w-24">U.M.</th>
                  <th className="text-right py-2 w-24">Total</th>
                </tr>
              </thead>
              <tbody>
                {(resumen?.topSubproductos || []).length === 0 && (
                  <tr><td colSpan={3} className="py-6 text-center text-slate-400">Sin datos para los filtros seleccionados</td></tr>
                )}
                {(resumen?.topSubproductos || []).map((s: any, i: number) => (
                  <tr key={`${s.subproducto}-${i}`} className="border-b border-slate-50 last:border-0">
                    <td className="py-2 text-slate-700">
                      <div className="line-clamp-2" title={s.subproducto}>{s.subproducto}</div>
                      <div className="text-[10px] text-slate-400">{s.estrategia}</div>
                    </td>
                    <td className="py-2 text-right text-xs text-slate-500">{s.unidad_medida}</td>
                    <td className="py-2 text-right font-bold tabular-nums text-slate-800">{fmt(s.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
      </div>
    </div>
  );
}

const MAPA_COLORES = ['#e2e8f0', '#ccfbf1', '#5eead4', '#14b8a6', '#0f766e'];
const MAPA_CORTES = [0.2, 0.45, 0.7, 1];
const selectMapaClass = 'w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-700 outline-none focus:border-teal-500';

function coordsGeo(geometry: any): number[][] {
  const salida: number[][] = [];
  const visitar = (n: any): void => {
    if (typeof n[0] === 'number') salida.push(n);
    else n.forEach(visitar);
  };
  visitar(geometry?.coordinates || []);
  return salida;
}

function rutaGeo(geometry: any, toXY: (p: number[]) => number[]): string {
  const anillo = (puntos: number[][]) =>
    puntos.map((p, i) => {
      const [x, y] = toXY(p);
      return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ') + ' Z';
  if (geometry?.type === 'Polygon') return geometry.coordinates.map(anillo).join(' ');
  if (geometry?.type === 'MultiPolygon') {
    return geometry.coordinates.flatMap((pol: any) => pol.map(anillo)).join(' ');
  }
  return '';
}

function usarProyeccion(geo: any) {
  return useMemo(() => {
    const features = geo?.features || [];
    if (!features.length) return null;
    const puntos = features.flatMap((f: any) => coordsGeo(f.geometry));
    if (!puntos.length) return null;
    const lons = puntos.map((p: number[]) => p[0]);
    const lats = puntos.map((p: number[]) => p[1]);
    const minLon = Math.min(...lons), maxLon = Math.max(...lons);
    const minLat = Math.min(...lats), maxLat = Math.max(...lats);
    const width = 900, height = 560, pad = 18;
    const escala = Math.min(
      (width - 2 * pad) / (maxLon - minLon || 1),
      (height - 2 * pad) / (maxLat - minLat || 1)
    );
    const offX = (width - (maxLon - minLon) * escala) / 2;
    const offY = (height - (maxLat - minLat) * escala) / 2;
    const toXY = (p: number[]) => [
      (p[0] - minLon) * escala + offX,
      (maxLat - p[1]) * escala + offY
    ];
    return {
      width,
      height,
      shape: features.map((f: any) => ({
        provincia: f.properties.NOMBPROV,
        d: rutaGeo(f.geometry, toXY)
      })),
      etiquetas: features.map((f: any) => {
        const pts = coordsGeo(f.geometry);
        const lon = pts.reduce((s, p) => s + p[0], 0) / pts.length;
        const lat = pts.reduce((s, p) => s + p[1], 0) / pts.length;
        const [x, y] = toXY([lon, lat]);
        return { provincia: f.properties.NOMBPROV, x, y };
      })
    };
  }, [geo]);
}

const FiltroMapa = ({ label, children }: any) => (
  <label className="block min-w-0">
    <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">{label}</span>
    {children}
  </label>
);

function MapaTab({ anio, setError }: any) {
  const [catalogos, setCatalogos] = useState<any>(null);
  const [geo, setGeo] = useState<any>(null);
  const [data, setData] = useState<any>(null);
  const [cargando, setCargando] = useState(false);
  const [estrategia, setEstrategia] = useState('');
  const [idProducto, setIdProducto] = useState('');
  const [idSubproducto, setIdSubproducto] = useState('');
  const [red, setRed] = useState('');
  const [microred, setMicrored] = useState('');
  const [idEstablecimiento, setIdEstablecimiento] = useState('');
  const [estTexto, setEstTexto] = useState('');
  const [estAbierto, setEstAbierto] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [provinciaSeleccionada, setProvinciaSeleccionada] = useState<string | null>(null);
  const mapaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let activo = true;
    (async () => {
      try {
        const res = await fetch('/san_martin_provincias.geojson');
        if (!res.ok) throw new Error(`No se pudo cargar el mapa base (${res.status})`);
        const json = await res.json();
        if (activo) setGeo(json);
      } catch (e) {
        if (activo) setError(msg(e));
      }
    })();
    return () => { activo = false; };
  }, [setError]);

  useEffect(() => {
    let activo = true;
    apiGet('/mapa/catalogos')
      .then((c) => { if (activo) setCatalogos(c); })
      .catch((e) => { if (activo) setError(msg(e)); });
    return () => { activo = false; };
  }, [setError]);

  useEffect(() => {
    let activo = true;
    const temporizador = setTimeout(async () => {
      setCargando(true);
      try {
        const params = new URLSearchParams();
        params.set('anio', String(anio));
        if (estrategia) params.set('estrategia', estrategia);
        if (idProducto) params.set('id_producto', idProducto);
        if (idSubproducto) params.set('id_subproducto', idSubproducto);
        if (red) params.set('red', red);
        if (microred) params.set('microred', microred);
        if (idEstablecimiento) params.set('id_establecimiento', idEstablecimiento);
        const r = await apiGet(`/mapa/provincias?${params.toString()}`);
        if (activo) setData(r);
      } catch (e) {
        if (activo) setError(msg(e));
      } finally {
        if (activo) setCargando(false);
      }
    }, 200);
    return () => { activo = false; clearTimeout(temporizador); };
  }, [anio, estrategia, idProducto, idSubproducto, red, microred, idEstablecimiento, setError]);

  const proyeccion = usarProyeccion(geo);
  const porProvincia = useMemo(() => {
    const m = new Map<string, any>();
    (data?.provincias || []).forEach((p: any) => m.set(p.provincia, p));
    return m;
  }, [data]);
  const maxTotal = useMemo(
    () => Math.max(0, ...(data?.provincias || []).map((p: any) => p.total)),
    [data]
  );
  const listaProvincias = useMemo(() => {
    const nombres = (geo?.features || []).map((f: any) => f.properties.NOMBPROV);
    (data?.provincias || []).forEach((p: any) => { if (!nombres.includes(p.provincia)) nombres.push(p.provincia); });
    return nombres
      .map((nombre: string) => porProvincia.get(nombre) || { provincia: nombre, total: 0, establecimientos: 0, reglas: 0 })
      .sort((a: any, b: any) => b.total - a.total || a.provincia.localeCompare(b.provincia, 'es'));
  }, [geo, data, porProvincia]);
  const sumaMapa = useMemo(
    () => listaProvincias.reduce((s: number, p: any) => s + Number(p.total || 0), 0),
    [listaProvincias]
  );
  const cuadra = data ? sumaMapa === Number(data.total || 0) : true;

  // Los productos sin id no se pueden enviar como filtro numerico al API; se omiten
  // del desplegable para no ofrecer una opcion que no filtraria nada.
  const productos = (catalogos?.productos || []).filter(
    (p: any) => p.id != null && (!estrategia || p.estrategia_codigo === estrategia)
  );
  const subproductos = (catalogos?.subproductos || []).filter(
    (s: any) => (!estrategia || s.estrategia_codigo === estrategia) &&
              (!idProducto || String(s.id_producto) === idProducto)
  );
  const microredes = (catalogos?.microredes || []).filter(
    (m: any) => !red || m.red === red
  );
  const establecimientos = (catalogos?.establecimientos || [])
    .filter((e: any) => (!red || e.red === red) && (!microred || e.microred === microred))
    .filter((e: any) => {
      const q = estTexto.trim().toLowerCase();
      return q ? `${e.nombre} ${e.red || ''} ${e.microred || ''} ${e.provincia || ''}`.toLowerCase().includes(q) : false;
    })
    .slice(0, 20);
  const estSeleccionado = (catalogos?.establecimientos || []).find(
    (e: any) => String(e.id) === idEstablecimiento
  );

  const limpiar = () => {
    setEstrategia(''); setIdProducto(''); setIdSubproducto('');
    setRed(''); setMicrored(''); setIdEstablecimiento(''); setEstTexto(''); setEstAbierto(false);
  };

  const seleccionarProvincia = (nombre: string) => {
    setProvinciaSeleccionada((actual) => actual === nombre ? null : nombre);
  };

  const colorDe = (total: number) => {
    if (!maxTotal || total <= 0) return MAPA_COLORES[0];
    const t = total / maxTotal;
    const i = MAPA_CORTES.findIndex((c) => t <= c);
    return MAPA_COLORES[i < 0 ? 4 : i + 1];
  };

  const activos = [
    estrategia && `Estrategia: ${estrategia}`,
    idProducto && `Producto: ${productos.find((p: any) => String(p.id) === idProducto)?.nombre || idProducto}`,
    idSubproducto && `Subproducto: ${subproductos.find((s: any) => String(s.id) === idSubproducto)?.nombre || idSubproducto}`,
    red && `Red: ${red}`,
    microred && `Microred: ${microred}`,
    estSeleccionado && `EESS: ${estSeleccionado.nombre}`
  ].filter(Boolean) as string[];

  const provinciaActiva = hover || provinciaSeleccionada;
  const hoverData = provinciaActiva ? (porProvincia.get(provinciaActiva) || { provincia: provinciaActiva, total: 0, establecimientos: 0 }) : null;
  const etiquetaActiva = proyeccion?.etiquetas.find((l: any) => l.provincia === provinciaActiva);
  const anchoEtiqueta = Math.max(92, Math.min(170, (provinciaActiva?.length || 0) * 7 + 24));

  return (
    <div className="flex flex-col h-full bg-slate-50 p-6 overflow-auto">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-800">Casos por provincia · San Martín</h2>
          <p className="text-slate-500 text-sm">
            Resultado oficial de <span className="font-mono">SupervisionResultados</span> · año {anio} · coropleta SVG local, sin mosaicos ni servicios externos
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="bg-white border border-slate-200 rounded-lg px-4 py-2 shadow-sm">
            <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Resultado oficial</div>
            <div className="text-xl font-black text-teal-700 tabular-nums">{fmt(data?.total || 0)}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg px-4 py-2 shadow-sm">
            <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Establecimientos</div>
            <div className="text-xl font-black text-slate-700 tabular-nums">{fmt(data?.establecimientos || 0)}</div>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 mb-5 shadow-sm">
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <FiltroMapa label="Estrategia">
            <select className={selectMapaClass} value={estrategia} onChange={(e) => {
              setEstrategia(e.target.value); setIdProducto(''); setIdSubproducto('');
            }}>
              <option value="">Todas las estrategias</option>
              {(catalogos?.estrategias || []).map((e: any) => (
                <option key={e.codigo} value={e.codigo}>{e.nombre}</option>
              ))}
            </select>
          </FiltroMapa>
          <FiltroMapa label="Producto">
            <select className={selectMapaClass} value={idProducto} onChange={(e) => {
              setIdProducto(e.target.value); setIdSubproducto('');
            }} disabled={!catalogos}>
              <option value="">Todos los productos</option>
              {productos.map((p: any, i: number) => (
                <option key={`${p.estrategia_codigo}-${p.id}-${i}`} value={p.id}>{p.nombre}</option>
              ))}
            </select>
          </FiltroMapa>
          <FiltroMapa label="Subproducto">
            <select className={selectMapaClass} value={idSubproducto} onChange={(e) => setIdSubproducto(e.target.value)} disabled={!catalogos}>
              <option value="">Todos los subproductos</option>
              {subproductos.map((s: any, i: number) => (
                <option key={`${s.estrategia_codigo}-${s.id}-${i}`} value={s.id}>{s.codigo ? `${s.codigo} · ` : ''}{s.nombre}</option>
              ))}
            </select>
          </FiltroMapa>
          <FiltroMapa label="Red">
            <select className={selectMapaClass} value={red} onChange={(e) => {
              setRed(e.target.value); setMicrored(''); setIdEstablecimiento(''); setEstTexto('');
            }}>
              <option value="">Todas las redes</option>
              {(catalogos?.redes || []).map((r: any) => (
                <option key={r.nombre} value={r.nombre}>{r.nombre}</option>
              ))}
            </select>
          </FiltroMapa>
          <FiltroMapa label="Microred">
            <select className={selectMapaClass} value={microred} onChange={(e) => {
              setMicrored(e.target.value); setIdEstablecimiento(''); setEstTexto('');
            }}>
              <option value="">Todas las microredes</option>
              {microredes.map((m: any) => (
                <option key={`${m.red}-${m.nombre}`} value={m.nombre}>{m.nombre}</option>
              ))}
            </select>
          </FiltroMapa>
          <FiltroMapa label="Establecimiento">
            <div className="relative">
              <input
                className={selectMapaClass}
                value={estTexto}
                placeholder="Buscar establecimiento…"
                onFocus={() => setEstAbierto(true)}
                onBlur={() => setTimeout(() => setEstAbierto(false), 150)}
                onChange={(e) => {
                  setEstTexto(e.target.value);
                  setIdEstablecimiento('');
                  setEstAbierto(true);
                }}
              />
              {estAbierto && estTexto.trim() && (
                <div className="absolute z-30 w-full mt-1 max-h-64 overflow-auto bg-white border border-slate-200 rounded-lg shadow-lg">
                  {establecimientos.length === 0 && (
                    <div className="px-3 py-2 text-xs text-slate-400">Sin coincidencias</div>
                  )}
                  {establecimientos.map((e: any) => (
                    <button
                      key={e.id}
                      onMouseDown={(ev) => ev.preventDefault()}
                      onClick={() => {
                        setIdEstablecimiento(String(e.id));
                        setEstTexto(e.nombre);
                        setEstAbierto(false);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-slate-50 border-b border-slate-50 last:border-0"
                    >
                      <div className="text-sm text-slate-800 font-medium">{e.nombre}</div>
                      <div className="text-[10px] text-slate-500">{e.provincia || ''} · {e.red || ''} / {e.microred || ''}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </FiltroMapa>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
          {activos.length === 0 ? (
            <span>Sin filtros aplicados · se muestran todas las estrategias permitidas</span>
          ) : activos.map((a) => (
            <span key={a} className="bg-teal-50 text-teal-700 border border-teal-200 rounded-full px-2 py-0.5 font-semibold">{a}</span>
          ))}
          {activos.length > 0 && (
            <button onClick={limpiar} className="underline hover:text-teal-700">Limpiar filtros</button>
          )}
          <span className={`ml-auto font-semibold ${cuadra ? 'text-emerald-600' : 'text-rose-600'}`}>
            {cuadra ? '✓ La suma de provincias cuadra con el total' : '⚠ La suma de provincias no cuadra con el total'}
          </span>
        </div>
      </div>

      {cargando && (
        <div className="mb-3 text-sm text-slate-500 flex items-center gap-2">
          <Loader2 className="animate-spin" size={16} /> Aplicando filtros…
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-5 flex-1 min-h-0">
        <Panel titulo="Departamento de San Martín" subtitulo="Provincias coloreadas por resultado oficial">
          <div ref={mapaRef} className="relative">
            {proyeccion ? (
              <>
                <svg viewBox={`0 0 ${proyeccion.width} ${proyeccion.height}`} className="w-full h-auto bg-slate-50 rounded-lg border border-slate-100">
                  {proyeccion.shape.map((s: any) => {
                    const total = porProvincia.get(s.provincia)?.total || 0;
                    const activa = provinciaActiva === s.provincia;
                    const seleccionada = provinciaSeleccionada === s.provincia;
                    return (
                      <path
                        key={s.provincia}
                        d={s.d}
                        fill={colorDe(total)}
                        stroke={activa ? '#0f766e' : '#ffffff'}
                        strokeWidth={seleccionada ? 3 : activa ? 2.2 : 1.4}
                        role="button"
                        tabIndex={0}
                        aria-label={`${s.provincia}: ${fmt(total)} resultados. Seleccionar provincia`}
                        aria-pressed={seleccionada}
                        className="cursor-pointer outline-none"
                        style={{ transition: 'fill 260ms ease, stroke 200ms ease, stroke-width 200ms ease, filter 200ms ease', filter: activa ? 'drop-shadow(0 2px 4px rgba(15, 118, 110, .3))' : 'none' }}
                        onPointerEnter={() => setHover(s.provincia)}
                        onPointerLeave={() => setHover(null)}
                        onFocus={() => setHover(s.provincia)}
                        onBlur={() => setHover(null)}
                        onClick={() => seleccionarProvincia(s.provincia)}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); seleccionarProvincia(s.provincia); } }}
                      >
                        <title>{`${s.provincia}: ${fmt(total)}`}</title>
                      </path>
                    );
                  })}
                  {proyeccion.etiquetas.map((l: any) => (
                    <text
                      key={l.provincia}
                      x={l.x}
                      y={l.y}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fontSize={provinciaActiva === l.provincia ? 12 : 11}
                      fontWeight={800}
                      fill={provinciaActiva === l.provincia ? '#0f766e' : '#0f172a'}
                      stroke="#ffffff"
                      strokeWidth={3}
                      paintOrder="stroke"
                      pointerEvents="auto"
                      role="button"
                      tabIndex={0}
                      aria-label={`Seleccionar ${l.provincia}`}
                      className="cursor-pointer select-none outline-none"
                      style={{ transition: 'fill 180ms ease, font-size 180ms ease' }}
                      onPointerEnter={() => setHover(l.provincia)}
                      onPointerLeave={() => setHover(null)}
                      onFocus={() => setHover(l.provincia)}
                      onBlur={() => setHover(null)}
                      onClick={() => seleccionarProvincia(l.provincia)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); seleccionarProvincia(l.provincia); } }}
                    >
                      {l.provincia}
                    </text>
                  ))}
                </svg>
                {hoverData && etiquetaActiva && (
                  <g
                    key={hoverData.provincia}
                    transform={`translate(${etiquetaActiva.x}, ${etiquetaActiva.y})`}
                    className="mapa-etiqueta-seleccionada"
                    pointerEvents="none"
                    aria-hidden="true"
                  >
                    <rect x={-anchoEtiqueta / 2} y={-21} width={anchoEtiqueta} height={42} rx={9} fill="#0f172a" stroke="#ffffff" strokeWidth={1.5} />
                    <text x={0} y={-5} textAnchor="middle" fontSize={10} fontWeight={800} fill="#ffffff">{hoverData.provincia}</text>
                    <text x={0} y={10} textAnchor="middle" fontSize={9} fontWeight={600} fill="#ccfbf1">{fmt(hoverData.total)} · {fmt(hoverData.establecimientos || 0)} EESS</text>
                  </g>
                )}
              </>
            ) : (
              <div className="h-80 flex items-center justify-center text-slate-400 text-sm">
                <Loader2 className="animate-spin mr-2" size={16} /> Cargando polígonos de San Martín…
              </div>
            )}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-slate-600">
            <span className="font-bold uppercase tracking-wider text-slate-500">Resultado oficial</span>
            {MAPA_COLORES.map((color, i) => (
              <span key={color} className="flex items-center gap-1.5">
                <span className="inline-block w-4 h-3 rounded-sm border border-slate-200" style={{ background: color }} />
                {i === 0
                  ? 'Sin datos'
                  : `${fmt(Math.round(maxTotal * MAPA_CORTES[i - 1]))} – ${fmt(Math.round(maxTotal * MAPA_CORTES[i]))}`}
              </span>
            ))}
          </div>
          <p className="mt-3 text-[11px] text-slate-400">
            La provincia se toma del catálogo de establecimientos (no de la red). Red y provincia no son equivalentes.
          </p>
        </Panel>

        <Panel titulo="Detalle por provincia" subtitulo="Resultado oficial con los filtros vigentes">
          <div className="overflow-auto max-h-[560px]">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white">
                <tr className="text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-100">
                  <th className="text-left py-2">Provincia</th>
                  <th className="text-right py-2">EESS</th>
                  <th className="text-right py-2">Resultado</th>
                </tr>
              </thead>
              <tbody>
                {listaProvincias.map((p: any) => (
                  <tr
                    key={p.provincia}
                    className={`border-b border-slate-50 last:border-0 cursor-pointer transition-colors duration-200 ${provinciaActiva === p.provincia ? 'bg-teal-50' : 'hover:bg-slate-50'}`}
                    role="button"
                    tabIndex={0}
                    aria-pressed={provinciaSeleccionada === p.provincia}
                    onMouseEnter={() => setHover(p.provincia)}
                    onMouseLeave={() => setHover(null)}
                    onClick={() => seleccionarProvincia(p.provincia)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); seleccionarProvincia(p.provincia); } }}
                  >
                    <td className="py-2 text-slate-700 font-medium">
                      <div className="flex items-center gap-2">
                        <span className="inline-block w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: colorDe(p.total) }} />
                        {p.provincia}
                      </div>
                    </td>
                    <td className="py-2 text-right text-slate-500 tabular-nums">{fmt(p.establecimientos)}</td>
                    <td className="py-2 text-right font-bold text-slate-800 tabular-nums">{fmt(p.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 font-bold">
                  <td className="py-2 text-slate-700">Total</td>
                  <td className="py-2 text-right text-slate-500 tabular-nums">{fmt(data?.establecimientos || 0)}</td>
                  <td className="py-2 text-right text-teal-700 tabular-nums">{fmt(data?.total || 0)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="mt-3 text-[11px] text-slate-400">
            Coincide con la columna Resultado de ESTRATEGIAS. No se incluyen atenciones repetidas ni piezas de laboratorio como cifra separada.
          </p>
        </Panel>
      </div>
    </div>
  );
}


function NominalTab({ estrategias, anio, anios, setAnio, establecimientos, setError, puedeRecalcular, recalculando, onRecalcular, establecimientoInicial }: any) {
  const [estrategia, setEstrategia] = useState('');
  const [producto, setProducto] = useState('');
  const [subproductoId, setSubproductoId] = useState('');
  const [actividades, setActividades] = useState<any[]>([]);
  const [cargandoActividades, setCargandoActividades] = useState(false);
  const [actividad, setActividad] = useState<any>(null);
  const [pacientes, setPacientes] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [totalOficial, setTotalOficial] = useState(0);
  const [cargando, setCargando] = useState(false);

  const [buscar, setBuscar] = useState('');
  const [buscarAplicado, setBuscarAplicado] = useState('');
  const [mes, setMes] = useState('');
  const [red, setRed] = useState('');
  const [microred, setMicrored] = useState('');
  const [idEstablecimiento, setIdEstablecimiento] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => { if (establecimientoInicial?.id) { setIdEstablecimiento(String(establecimientoInicial.id)); setRed(String(establecimientoInicial.red || '')); setMicrored(String(establecimientoInicial.microred || '')); setPage(1); } }, [establecimientoInicial]);
  const pageSize = 50;
  const matrizPageSize = 100;
  const [matrizAbierta, setMatrizAbierta] = useState(false);
  const [matrizFilas, setMatrizFilas] = useState<any[]>([]);
  const [matrizIndicadores, setMatrizIndicadores] = useState<any[]>([]);
  const [matrizCargando, setMatrizCargando] = useState(false);
  const [matrizOperacion, setMatrizOperacion] = useState('consulta');
  const [matrizError, setMatrizError] = useState('');
  const [matrizPagina, setMatrizPagina] = useState(1);
  const [matrizTotal, setMatrizTotal] = useState(0);
  const [matrizMensaje, setMatrizMensaje] = useState('');
  const [matrizFiltros, setMatrizFiltros] = useState({ ...FILTROS_MATRIZ_INICIALES });
  const matrizSolicitudRef = useRef(0);
  const [analisisIndicadores, setAnalisisIndicadores] = useState<any>(null);
  const [analisisCargando, setAnalisisCargando] = useState(false);

  const cargarMatrizNominal = useCallback(async (pagina = 1, filtros = FILTROS_MATRIZ_INICIALES, anioConsulta = anio) => {
    const solicitud = ++matrizSolicitudRef.current;
    setMatrizCargando(true);
    setMatrizOperacion('consulta');
    setMatrizError('');
    setMatrizMensaje('');
    setMatrizAbierta(true);
    setMatrizPagina(pagina);
    try {
      const params = new URLSearchParams({ anio: String(anioConsulta), pagina: String(pagina), limite: String(matrizPageSize) });
      if (filtros.mes) params.set('mes', filtros.mes);
      if (filtros.red) params.set('red', filtros.red);
      if (filtros.microred) params.set('microred', filtros.microred);
      if (filtros.idEstablecimiento) params.set('id_establecimiento', filtros.idEstablecimiento);
      if (filtros.dni) params.set('dni', filtros.dni);
      if (filtros.codigoIndicador) params.set('codigo_indicador', filtros.codigoIndicador);
      const data = await apiGet(`/nominal/reporte?${params.toString()}`);
      if (solicitud !== matrizSolicitudRef.current) return;
      setMatrizFilas(data.filas || []);
      setMatrizIndicadores(data.indicadores || []);
      setMatrizTotal(Number(data.total) || 0);
      setMatrizPagina(Number(data.pagina) || pagina);
    } catch (e) {
      if (solicitud !== matrizSolicitudRef.current) return;
      setMatrizError(msg(e));
      setError(msg(e));
    } finally {
      if (solicitud === matrizSolicitudRef.current) setMatrizCargando(false);
    }
  }, [anio, setError]);

  const actualizarFiltrosMatriz = useCallback((filtros: typeof FILTROS_MATRIZ_INICIALES) => {
    setMatrizFiltros(filtros);
    void cargarMatrizNominal(1, filtros, anio);
  }, [anio, cargarMatrizNominal]);

  const cambiarAnioMatriz = useCallback((nuevoAnio: number) => {
    setAnio(nuevoAnio);
    void cargarMatrizNominal(1, matrizFiltros, nuevoAnio);
  }, [anio, cargarMatrizNominal, matrizFiltros, setAnio]);

  const generarMatrizNominal = async () => {
    try {
      setMatrizCargando(true);
      setMatrizOperacion('generando');
      setMatrizError('');
      const result = await apiSend('/nominal/generar', 'POST', { anio, mes: matrizFiltros.mes || null });
      setMatrizMensaje(`Cálculo completado: ${result.filas} filas con ${result.indicadores} indicadores confirmados.`);
      await cargarMatrizNominal(matrizPagina, matrizFiltros, anio);
    } catch (e) {
      setMatrizError(msg(e));
      setError(msg(e));
    } finally {
      setMatrizCargando(false);
    }
  };

  const analizarIndicadores = async () => {
    try {
      setAnalisisCargando(true);
      const resultado = await apiGet(`/nominal/indicadores/analisis?anio=${encodeURIComponent(anio)}`);
      setAnalisisIndicadores(resultado);
      setMatrizMensaje(`Análisis completado: ${resultado.exactas} coincidencias exactas, ${resultado.ambiguas} ambiguas y ${resultado.sin_coincidencia} sin coincidencia.`);
    } catch (e) {
      setError(msg(e));
    } finally {
      setAnalisisCargando(false);
    }
  };

  const aplicarAnalisis = async () => {
    try {
      setAnalisisCargando(true);
      const resultado = await apiSend('/nominal/indicadores/aplicar-analisis', 'POST', { anio });
      setAnalisisIndicadores(resultado);
      setMatrizMensaje(`${resultado.actualizados} indicadores exactos fueron asociados. ${resultado.ambiguas} ambiguos y ${resultado.sin_coincidencia} sin coincidencia quedaron pendientes.`);
      await cargarMatrizNominal(1, matrizFiltros, anio);
    } catch (e) {
      setError(msg(e));
    } finally {
      setAnalisisCargando(false);
    }
  };

  const importarMatrizCsv = async (event: any) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      setMatrizCargando(true);
      setMatrizOperacion('importando');
      const contenido = await file.text();
      const result = await apiSend('/nominal/importaciones', 'POST', { archivo: file.name, contenido, anio });
      setMatrizMensaje(`Importación completada: ${result.filas_insertadas} filas cargadas; ${result.filas_rechazadas} rechazadas.`);
    } catch (e) {
      setError(msg(e));
    } finally {
      setMatrizCargando(false);
    }
  };

  const redesNominales = useMemo(
    () => [...new Set((establecimientos as any[]).map((e) => String(e.red || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')),
    [establecimientos]
  );
  const redesMatriz = redesNominales;
  const microredesMatriz = useMemo(
    () => [...new Set((establecimientos as any[]).filter((e) => !matrizFiltros.red || String(e.red || '').trim() === matrizFiltros.red).map((e) => String(e.microred || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')),
    [establecimientos, matrizFiltros.red]
  );
  const establecimientosMatriz = useMemo(
    () => (establecimientos as any[]).filter((e) =>
      (!matrizFiltros.red || String(e.red || '').trim() === matrizFiltros.red) &&
      (!matrizFiltros.microred || String(e.microred || '').trim() === matrizFiltros.microred)
    ).sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es')),
    [establecimientos, matrizFiltros.red, matrizFiltros.microred]
  );
  const microredesNominales = useMemo(
    () => [...new Set((establecimientos as any[]).filter((e) => !red || String(e.red || '').trim() === red).map((e) => String(e.microred || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')),
    [establecimientos, red]
  );
  const establecimientosNominales = useMemo(
    () => (establecimientos as any[]).filter((e) =>
      (!red || String(e.red || '').trim() === red) &&
      (!microred || String(e.microred || '').trim() === microred)
    ).sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es')),
    [establecimientos, red, microred]
  );
  const productosNominales = useMemo(() => {
    const opciones = new Map<string, string>();
    actividades.forEach((a: any) => {
      const id = a.id_producto ? String(a.id_producto) : '__SIN_PRODUCTO__';
      opciones.set(id, a.producto || 'Sin producto asignado');
    });
    return [...opciones.entries()].map(([id, nombre]) => ({ id, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [actividades]);
  const subproductosNominales = useMemo(
    () => actividades.filter((a: any) => !producto || String(a.id_producto || '__SIN_PRODUCTO__') === producto),
    [actividades, producto]
  );
  const actividadesVisibles = useMemo(
    () => subproductosNominales.filter((a: any) => !subproductoId || String(a.id_subproducto) === subproductoId),
    [subproductosNominales, subproductoId]
  );

  /* Estrategia inicial / valida frente a cambios de permisos. */
  useEffect(() => {
    if (!estrategias.length) {
      setEstrategia('');
      return;
    }
    setEstrategia((prev: string) =>
      prev && estrategias.some((e: any) => e.codigo === prev) ? prev : estrategias[0].codigo
    );
  }, [estrategias]);

  /* Debounce del buscador. */
  useEffect(() => {
    const t = setTimeout(() => setBuscarAplicado(buscar.trim()), 350);
    return () => clearTimeout(t);
  }, [buscar]);

  /* Reinicia la seleccion al cambiar estrategia o anio. */
  useEffect(() => {
    setActividades([]);
    setProducto('');
    setSubproductoId('');
    setActividad(null);
    setPacientes([]);
    setTotal(0);
    setTotalOficial(0);
    setPage(1);
  }, [estrategia, anio]);

  /* Los totales del panel usan los mismos filtros que la lista nominal. */
  useEffect(() => {
    if (!estrategia) {
      setActividades([]);
      setCargandoActividades(false);
      return;
    }
    let activo = true;
    setCargandoActividades(true);

    const params = new URLSearchParams({ estrategia, anio: String(anio) });
    if (mes) params.set('mes', mes);
    if (red) params.set('red', red);
    if (microred) params.set('microred', microred);
    if (idEstablecimiento) params.set('id_establecimiento', idEstablecimiento);

    apiGet('/nominal/actividades?' + params.toString())
      .then((data) => {
        if (!activo) return;
        const nuevasActividades = data.actividades || [];
        setActividades(nuevasActividades);
        setActividad((actual: any) => actual
          ? nuevasActividades.find((item: any) => item.id_subproducto === actual.id_subproducto) || null
          : null);
      })
      .catch((e) => {
        if (activo) {
          setActividades([]);
          setActividad(null);
          setError(msg(e));
        }
      })
      .finally(() => {
        if (activo) setCargandoActividades(false);
      });

    return () => { activo = false; };
  }, [estrategia, anio, mes, red, microred, idEstablecimiento, setError]);

  /* Pacientes de la actividad seleccionada. */
  useEffect(() => {
    if (!actividad) return;
    if (actividad.estado_sintaxis === 'PENDIENTE_SINTAXIS') { setPacientes([]); setTotal(0); setTotalOficial(0); setCargando(false); return; }
    let activo = true;
    setCargando(true);

    const params = new URLSearchParams({
      id_subproducto: String(actividad.id_subproducto),
      anio: String(anio),
      page: String(page),
      pageSize: String(pageSize)
    });
    if (mes) params.set('mes', mes);
    if (red) params.set('red', red);
    if (microred) params.set('microred', microred);
    if (idEstablecimiento) params.set('id_establecimiento', idEstablecimiento);
    if (buscarAplicado) params.set('buscar', buscarAplicado);

    apiGet(`/nominal/pacientes?${params.toString()}`)
      .then((data) => {
        if (!activo) return;
        setPacientes(data.pacientes || []);
        setTotal(Number(data.total) || 0);
        setTotalOficial(Number(data.total_oficial) || 0);
      })
      .catch((e) => {
        if (activo) setError(msg(e));
      })
      .finally(() => {
        if (activo) setCargando(false);
      });

    return () => { activo = false; };
  }, [actividad, anio, mes, red, microred, idEstablecimiento, buscarAplicado, page, setError]);

  const seleccionar = (a: any) => {
    setActividad(a);
    setPacientes([]);
    setTotal(0);
    setTotalOficial(0);
    setPage(1);
  };

  const cambiarMes = (valor: string) => { setMes(valor); setPage(1); };

  const edadTexto = (fila: any) => {
    if (fila.edad_meses === null || fila.edad_meses === undefined) return '—';
    const meses = Number(fila.edad_meses);
    return meses < 12 ? `${meses} m` : `${Math.floor(meses / 12)} a`;
  };

  const fechaTexto = (valor: string | null) => {
    if (!valor) return '—';
    const [a, m, d] = String(valor).split('-');
    return d && m && a ? `${d}/${m}/${a}` : valor;
  };

  const exportarCsv = () => {
    if (!pacientes.length || !actividad) return;
    const cols = ['Red', 'Microred', 'Establecimiento', 'Fecha de Atención', 'DNI', 'Edad', 'Sexo'];
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const filas = pacientes.map((p) => [
      p.red || '', p.microred || '', p.establecimiento || '',
      fechaTexto(p.fecha_atencion), p.dni || '', edadTexto(p), p.sexo || ''
    ]);
    const csv = [cols.join(';'), ...filas.map((f) => f.map(esc).join(';'))].join('\r\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const nombre = `${actividad.nombre}_${anio}`.replace(/[^a-zA-Z0-9_-]+/g, '_');
    a.href = url;
    a.download = `nominal_${nombre}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const offset = (page - 1) * pageSize;
  const totalPaginas = Math.max(1, Math.ceil(total / pageSize));
  const sinDatos = actividades.length > 0 && actividades.every((a: any) => a.estado_sintaxis !== 'PENDIENTE_SINTAXIS' && !a.total);

  if (matrizAbierta) {
    return (
      <NominalMatrizTab
        anio={anio}
        anios={anios}
        filtros={matrizFiltros}
        redes={redesMatriz}
        microredes={microredesMatriz}
        establecimientos={establecimientosMatriz}
        filas={matrizFilas}
        indicadores={matrizIndicadores}
        cargando={matrizCargando}
        operacion={matrizOperacion}
        error={matrizError}
        pagina={matrizPagina}
        totalFilas={matrizTotal}
        pageSize={matrizPageSize}
        mensaje={matrizMensaje}
        onBack={() => { matrizSolicitudRef.current += 1; setMatrizCargando(false); setMatrizAbierta(false); }}
        onFiltersChange={actualizarFiltrosMatriz}
        onYearChange={cambiarAnioMatriz}
        onImport={importarMatrizCsv}
        onReload={() => cargarMatrizNominal(matrizPagina, matrizFiltros, anio)}
        onPageChange={(pagina: number) => cargarMatrizNominal(pagina, matrizFiltros, anio)}
        onGenerate={generarMatrizNominal}
        analisis={analisisIndicadores}
        analisisCargando={analisisCargando}
        onAnalyze={analizarIndicadores}
        onApplyAnalysis={aplicarAnalisis}
      />
    );
  }

  return (
    <div className="relative flex-1 min-h-0 flex flex-col gap-0 p-0 overflow-y-auto bg-slate-50">
      {cargandoActividades && <div role="status" aria-live="polite" className="absolute inset-0 z-[1000] flex items-center justify-center bg-slate-950/40 backdrop-blur-[1px]">
        <div className="flex flex-col items-center gap-3 text-white drop-shadow">
          <Loader2 size={34} className="animate-spin" aria-hidden="true" />
          <p className="text-base font-semibold">Cargando reporte nominal…</p>
        </div>
      </div>}
      <section className="mx-5 mt-5 shrink-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-slate-700">Filtros del reporte</h2>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {puedeRecalcular && <button onClick={onRecalcular} disabled={recalculando} className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:cursor-wait disabled:opacity-60" title="Recalcular reglas contra el HIS">
              {recalculando ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              {recalculando ? 'Recalculando…' : 'Recalcular'}
            </button>}
            <button onClick={() => cargarMatrizNominal(1, matrizFiltros, anio)} className="flex h-9 shrink-0 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-600 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:opacity-50" disabled={matrizCargando}>
              {matrizCargando ? <Loader2 size={14} className="animate-spin" /> : <Table2 size={14} />}
              Matriz de indicadores
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <label className="min-w-0 text-xs font-semibold text-slate-500">AÑO
            <select value={anio} onChange={(e) => setAnio(Number(e.target.value))} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500">
              {anios.map((a: number) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">MES
            <select value={mes} onChange={(e) => cambiarMes(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500">
              <option value="">Todos los meses</option>
              {MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">ESTRATEGIA
            <select value={estrategia} onChange={(e) => setEstrategia(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500">
              {estrategias.map((e: any) => <option key={e.codigo} value={e.codigo}>{e.nombre}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">PRODUCTO
            <select value={producto} onChange={(e) => { setProducto(e.target.value); setSubproductoId(''); setActividad(null); setPacientes([]); setTotal(0); setTotalOficial(0); setPage(1); }} disabled={!productosNominales.length} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500 disabled:bg-slate-100 disabled:text-slate-400">
              <option value="">Todos los productos</option>
              {productosNominales.map((item) => <option key={item.id} value={item.id}>{item.nombre}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">SUBPRODUCTO
            <select value={subproductoId} onChange={(e) => { setSubproductoId(e.target.value); setActividad(null); setPacientes([]); setTotal(0); setTotalOficial(0); setPage(1); }} disabled={!producto || !subproductosNominales.length} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500 disabled:bg-slate-100 disabled:text-slate-400">
              <option value="">Todos los subproductos</option>
              {subproductosNominales.map((item: any) => <option key={item.id_subproducto} value={String(item.id_subproducto)}>{[item.codigo, item.nombre].filter(Boolean).join(' ')}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">RED
            <select value={red} onChange={(e) => { setRed(e.target.value); setMicrored(''); setIdEstablecimiento(''); setPage(1); }} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500">
              <option value="">Todas las redes</option>
              {redesNominales.map((item: string) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">MICRORRED
            <select value={microred} onChange={(e) => { setMicrored(e.target.value); setIdEstablecimiento(''); setPage(1); }} disabled={!red || !microredesNominales.length} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500 disabled:bg-slate-100 disabled:text-slate-400">
              <option value="">Todas las microrredes</option>
              {microredesNominales.map((item: string) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">ESTABLECIMIENTO
            <select value={idEstablecimiento} onChange={(e) => { setIdEstablecimiento(e.target.value); setPage(1); }} disabled={!establecimientosNominales.length} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500 disabled:bg-slate-100 disabled:text-slate-400">
              <option value="">Todos los establecimientos</option>
              {establecimientosNominales.map((item: any) => <option key={item.id} value={String(item.id)}>{item.nombre}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">BUSCAR
            <span className="relative mt-1 block">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={buscar} onChange={(e) => { setBuscar(e.target.value); setPage(1); }} placeholder="DNI, paciente, establecimiento, red o microred" className="h-10 w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500" />
            </span>
          </label>
        </div>
      </section>

      <div className="flex-1 min-h-[560px] flex flex-col lg:flex-row gap-5 p-5">
        {/* Actividades */}
        <aside className="lg:w-[390px] 2xl:w-[420px] shrink-0 bg-white rounded-2xl border border-slate-200 flex flex-col min-h-[300px] lg:min-h-0">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
            <div>
              <h3 className="text-base font-bold text-slate-800">Subproductos</h3>
              <p className="text-sm text-slate-500">{cargandoActividades ? <span aria-hidden="true" className="inline-block h-4 w-36 animate-pulse rounded bg-slate-100" /> : <>{actividadesVisibles.length}{actividadesVisibles.length !== actividades.length ? ` de ${actividades.length}` : ''} subproductos · año {anio}</>}</p>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {cargandoActividades && !actividades.length ? (
              <div className="p-5 space-y-3">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-12 rounded-lg bg-slate-100 animate-pulse" />
                ))}
              </div>
            ) : actividades.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">
                {estrategia ? 'No hay subproductos para esta estrategia.' : 'Seleccione una estrategia.'}
              </p>
            ) : actividadesVisibles.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">No hay subproductos para estos filtros.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {actividadesVisibles.map((a: any) => {
                  const activa = actividad?.id_subproducto === a.id_subproducto;
                  return (
                    <li key={a.id_subproducto}>
                      <button
                        onClick={() => seleccionar(a)}
                        className={`w-full text-left px-5 py-4 transition-colors ${
                          activa ? 'bg-teal-50 border-l-4 border-teal-600' : 'hover:bg-slate-50 border-l-4 border-transparent'
                        }`}
                      >
                        <p className={`text-base leading-relaxed ${activa ? 'font-bold text-teal-800' : 'font-medium text-slate-700'}`}>
                          {a.nombre}
                        </p>
                        <p className="mt-1 text-sm text-slate-500">{a.producto || 'Sin producto asignado'}</p>
                        <p className="text-sm text-slate-600 mt-1">
                          {a.estado_sintaxis === 'PENDIENTE_SINTAXIS' ? <span className="font-semibold text-amber-700">Pendiente de sintaxis</span> : <>
                            {fmt(a.total)} {etiquetaUnidad(a)}
                            {Number(a.total_citas) !== Number(a.total) && <> · {fmt(a.total_citas)} atenciones</>}
                            {a.reglas > 1 && <> · {a.reglas} reglas</>}
                          </>}</p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* Detalle */}
        <section className="flex-1 min-w-0 bg-white rounded-2xl border border-slate-200 flex flex-col min-h-0">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-800 truncate">
                {actividad ? actividad.nombre : 'Pacientes atendidos'}
              </h3>
              <p className="text-sm text-slate-600">
                {cargandoActividades ? <span aria-hidden="true" className="inline-block h-4 w-64 animate-pulse rounded bg-slate-100" /> : actividad?.estado_sintaxis === 'PENDIENTE_SINTAXIS' ? 'Pendiente de sintaxis; aún no se presenta como resultado.' : actividad ? <>
                  Resultado oficial: <span className="font-semibold text-slate-700">{fmt(totalOficial)} {etiquetaUnidad({ ...actividad, total: totalOficial })}</span>
                  {Number(total) !== Number(totalOficial) && <> · {fmt(total)} atenciones listadas</>}
                  {' con los filtros actuales'}
                </> : 'Seleccione una actividad para ver el detalle nominal'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {cargando && <Loader2 size={18} className="animate-spin text-teal-600" />}
              <button
                onClick={exportarCsv}
                disabled={!pacientes.length || cargandoActividades}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 disabled:opacity-40 transition-colors"
                title="Exportar la página actual a CSV"
              >
                <Download size={17} /> CSV
              </button>
            </div>
          </div>

          {!cargandoActividades && sinDatos && !actividad && (
            <div className="mx-5 mt-4 flex items-start gap-3 text-sm text-amber-800 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg">
              <AlertCircle size={17} className="mt-0.5 shrink-0" />
              <span>No hay atenciones HIS que coincidan con las reglas de esta estrategia para {anio}.</span>
            </div>
          )}

          <div className="flex-1 overflow-auto">
            {cargandoActividades ? (
              <div aria-hidden="true" className="space-y-4 p-5 animate-pulse">
                <div className="grid grid-cols-7 gap-3 pb-1">{Array.from({ length: 7 }).map((_, i) => <div key={i} className="h-7 rounded bg-slate-100 animate-pulse" />)}</div>
                {Array.from({ length: 7 }).map((_, row) => <div key={row} className="grid grid-cols-7 gap-3 border-t border-slate-100 py-3">{Array.from({ length: 7 }).map((_, col) => <div key={col} className="h-8 rounded bg-slate-100 animate-pulse" />)}</div>)}
              </div>
            ) : !actividad ? (
              <div className="h-full min-h-[340px] flex flex-col items-center justify-center gap-2 text-slate-400 px-6 text-center">
                <Table2 size={46} />
                <p className="text-base">Elija una actividad del panel izquierdo.</p>
              </div>
            ) : actividad.estado_sintaxis === 'PENDIENTE_SINTAXIS' ? (
              <div className="h-full min-h-[340px] flex flex-col items-center justify-center gap-2 text-amber-700 px-6 text-center"><AlertCircle size={42} /><p className="text-base font-semibold">Pendiente de sintaxis</p><p className="text-sm text-slate-500">Falta validar la correspondencia y las condiciones para mostrar atenciones.</p></div>
            ) : cargando && pacientes.length === 0 ? (
              <div className="h-full min-h-[340px] flex items-center justify-center">
                <Loader2 size={34} className="animate-spin text-teal-600" />
              </div>
            ) : pacientes.length === 0 ? (
              <div className="h-full min-h-[340px] flex flex-col items-center justify-center gap-2 text-slate-400 px-6 text-center">
                <AlertCircle size={42} />
                <p className="text-base">Sin atenciones para los filtros seleccionados.</p>
              </div>
            ) : (
              <table className="w-full text-base">
                <thead className="bg-slate-50 sticky top-0 z-10">
                  <tr className="text-left text-xs uppercase tracking-wider text-slate-500">
                    <th className="px-4 py-3 font-bold whitespace-nowrap">Red</th>
                    <th className="px-4 py-3 font-bold whitespace-nowrap">Microred</th>
                    <th className="px-4 py-3 font-bold">Establecimiento</th>
                    <th className="px-4 py-3 font-bold whitespace-nowrap">Fecha Atención</th>
                    <th className="px-4 py-3 font-bold whitespace-nowrap">DNI</th>
                    <th className="px-4 py-3 font-bold whitespace-nowrap">Edad</th>
                    <th className="px-4 py-3 font-bold whitespace-nowrap">Sexo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pacientes.map((p, i) => (
                    <tr key={p.id_cita || i} className="hover:bg-slate-50">
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{p.red || '—'}</td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{p.microred || '—'}</td>
                      <td className="px-4 py-3 text-slate-800">{p.establecimiento || `EESS ${p.id_establecimiento ?? ''}`}</td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap tabular-nums">{fechaTexto(p.fecha_atencion)}</td>
                      <td className="px-4 py-3 text-slate-800 whitespace-nowrap tabular-nums">{p.dni || '—'}</td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{edadTexto(p)}</td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{p.sexo || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="px-5 py-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0 text-sm text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Lock size={16} className="text-amber-600" />
              Información nominal: uso exclusivo para supervisión.
            </span>
            <div className="flex items-center gap-2">
              <span className="tabular-nums">
                {cargandoActividades ? <span aria-hidden="true" className="inline-block h-4 w-14 animate-pulse rounded bg-slate-100" /> : total ? `${fmt(offset + 1)}–${fmt(Math.min(offset + pageSize, total))} de ${fmt(total)}` : '0 de 0'}
              </span>
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1 || cargando || cargandoActividades}
                className="p-2 rounded-lg border border-slate-300 hover:bg-slate-50 disabled:opacity-40"
                title="Página anterior"
              >
                <ChevronLeft size={17} />
              </button>
              <span className="tabular-nums">{page} / {totalPaginas}</span>
              <button
                onClick={() => setPage((p) => Math.min(totalPaginas, p + 1))}
                disabled={page >= totalPaginas || cargando || cargandoActividades}
                className="p-2 rounded-lg border border-slate-300 hover:bg-slate-50 disabled:opacity-40"
                title="Página siguiente"
              >
                <ChevronRight size={17} />
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function KpiCard({ titulo, valor, icon, color }: any) {
  const colores = ({
    teal: 'text-teal-700 border-l-teal-500',
    emerald: 'text-emerald-700 border-l-emerald-500',
    blue: 'text-blue-700 border-l-blue-500',
    purple: 'text-purple-700 border-l-purple-500'
  } as Record<string, string>)[color] || 'text-slate-600 border-l-slate-400';
  return (
    <div className={`flex min-h-24 items-center justify-between rounded-lg border border-slate-200 border-l-[3px] bg-white px-5 py-4 ${colores.split(' ').pop()}`}>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">{titulo}</p>
        <p className="mt-1.5 text-[26px] font-semibold leading-none tracking-tight text-slate-800 tabular-nums">{valor}</p>
      </div>
      <div className={`ml-4 shrink-0 ${colores.split(' ')[0]} opacity-80 [&>svg]:h-[19px] [&>svg]:w-[19px]`}>{icon}</div>
    </div>
  );
}

function Panel({ titulo, subtitulo, children }: any) {
  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
      <div className="mb-4">
        <h3 className="font-bold text-slate-800">{titulo}</h3>
        {subtitulo && <p className="text-xs text-slate-500">{subtitulo}</p>}
      </div>
      {children}
    </div>
  );
}

/* ========================================================================================== */
/* Modal de regla                                                                             */
/* ========================================================================================== */
function ModalRegla({ formData, editing, estrategias, guardando, onChange, onClose, onSave }: any) {
  return (
    <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h3 className="text-lg font-bold text-slate-800">{editing ? 'Editar Regla' : 'Nueva Regla'}</h3>
            <p className="text-xs text-slate-500">Los códigos se normalizan automáticamente (CPMS/CPT vs CIE10).</p>
          </div>
          <button onClick={onClose} className="p-2 text-slate-400 hover:bg-slate-100 rounded-lg">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={onSave} className="flex-1 overflow-y-auto p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Campo label="Estrategia">
              <select name="estrategia" value={formData.estrategia} onChange={onChange} className={inputClass}>
                {estrategias.map((e: any) => <option key={e.codigo} value={e.codigo}>{e.nombre}</option>)}
              </select>
            </Campo>
            <Campo label="Fuente">
              <select name="fuente" value={formData.fuente} onChange={onChange} className={inputClass}>
                {FUENTES.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </Campo>
          </div>

          <Campo label="Subproducto / Actividad *">
            <input name="subproducto" value={formData.subproducto} onChange={onChange} required className={inputClass} placeholder="Ej. ALTA BÁSICA ODONTOLÓGICA" />
          </Campo>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Campo label="Proceso">
              <input name="proceso" value={formData.proceso} onChange={onChange} className={inputClass} placeholder="Preventiva, Recuperativa…" />
            </Campo>
            <Campo label="Unidad de medida">
              <select name="unidad_medida" value={formData.unidad_medida} onChange={onChange} className={inputClass}>
                {UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </Campo>
            <Campo label="Condición de sexo">
              <select name="condicion_sexo" value={formData.condicion_sexo} onChange={onChange} className={inputClass}>
                {SEXOS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Campo>
          </div>

          <Campo label="Códigos (separados por coma: CIE10, CPMS, CPT)">
            <input name="codigos" value={formData.codigos} onChange={onChange} className={`${inputClass} font-mono`} placeholder="Ej. U510, Z0128, D1330" />
            <p className="text-xs text-slate-400 mt-1">
              Los códigos 99499.* se guardan como exclusión salvo que la regla los use explícitamente.
            </p>
          </Campo>

          <Campo label="Códigos requeridos «con» (grupos separados por |)">
            <input name="codigos_requeridos" value={formData.codigos_requeridos} onChange={onChange} className={`${inputClass} font-mono`} placeholder="Ej. Z019 con E6690 → E6690 | E780,E781 con 99199.22 → E780,E781|99199.22" />
            <p className="text-xs text-slate-400 mt-1">
              Dentro de un grupo basta uno (O); entre grupos se exigen todos (Y). Use <span className="font-mono">CODIGO:LAB:TD</span> para fijar laboratorio y tipo de diagnóstico (ej. <span className="font-mono">I10X:1|99199.22</span>, <span className="font-mono">Z019::D|E6690::D</span>).
            </p>
          </Campo>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Campo label="Tipo de diagnóstico (TD)">
              <select name="tipo_dx" value={formData.tipo_dx} onChange={onChange} className={inputClass}>
                <option value="">Sin filtro</option>
                <option value="D">D (Definitivo)</option>
                <option value="P">P (Presuntivo)</option>
                <option value="R">R (Reiterativo)</option>
                <option value="D,R">D o R</option>
                {formData.tipo_dx && !['', 'D', 'P', 'R', 'D,R'].includes(formData.tipo_dx) && (
                  <option value={formData.tipo_dx}>{formData.tipo_dx}</option>
                )}
              </select>
            </Campo>
            <Campo label="Valor de laboratorio (Lab)">
              <input name="valor_lab" value={formData.valor_lab} onChange={onChange} className={`${inputClass} font-mono`} placeholder="Ej. 1, TA, G, >=10, 5-9, <5" />
            </Campo>
            <Campo label="Rango de edad">
              <input name="rango_edad" value={formData.rango_edad} onChange={onChange} className={inputClass} placeholder="Ej. 2-11 años, >= 5 años, EDAD =< 3 M" />
            </Campo>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Campo label="ID_UPS (separados por coma)">
              <input name="id_ups" value={formData.id_ups} onChange={onChange} className={`${inputClass} font-mono`} placeholder="Ej. 300201, 303101" />
            </Campo>
            <Campo label="Perímetro: operador">
              <select name="pab_op" value={formData.pab_op} onChange={onChange} className={inputClass}>
                <option value="">Sin filtro</option>
                <option value="<=">≤ (normal)</option>
                <option value=">">&gt; (anormal)</option>
              </select>
            </Campo>
            <Campo label="Perímetro mujer (cm)">
              <input name="pab_femenino" value={formData.pab_femenino} onChange={onChange} type="number" step="0.01" className={inputClass} placeholder="Ej. 88" />
            </Campo>
            <Campo label="Perímetro hombre (cm)">
              <input name="pab_masculino" value={formData.pab_masculino} onChange={onChange} type="number" step="0.01" className={inputClass} placeholder="Ej. 102" />
            </Campo>
          </div>

          <Campo label="Restricción / nivel">
            <input name="restriccion" value={formData.restriccion} onChange={onChange} className={inputClass} placeholder="Ej. Bloquear Nivel I-1" />
          </Campo>

          <Campo label="Nivel de restricción">
            <input name="nivel_restriccion" value={formData.nivel_restriccion} onChange={onChange} className={inputClass} placeholder="Ej. Parcial: no verificable en HIS" />
          </Campo>

          <Campo label="Regla original (texto de la matriz)">
            <textarea name="regla_original" value={formData.regla_original} onChange={onChange} rows={3} className={`${inputClass} resize-y`} />
          </Campo>

          <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
            <button type="button" onClick={onClose} className="px-5 py-2.5 text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200 font-semibold">
              Cancelar
            </button>
            <button type="submit" disabled={guardando} className="px-6 py-2.5 text-white bg-teal-600 rounded-lg hover:bg-teal-700 font-bold flex items-center gap-2 transition-colors shadow-md disabled:opacity-60">
              {guardando ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
              {editing ? 'Guardar Cambios' : 'Añadir Regla'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function NominalMatrizTab({ anio, anios, filtros, redes, microredes, establecimientos, filas, indicadores, cargando, operacion, error, pagina, totalFilas, pageSize, mensaje, onBack, onFiltersChange, onYearChange, onImport, onReload, onPageChange, onGenerate, analisis, analisisCargando, onAnalyze, onApplyAnalysis }: any) {
  const [dniDraft, setDniDraft] = useState(filtros.dni);
  useEffect(() => setDniDraft(filtros.dni), [filtros.dni]);
  useEffect(() => {
    const dni = dniDraft.trim();
    if (dni === filtros.dni) return;
    const timer = window.setTimeout(() => onFiltersChange({ ...filtros, dni }), 350);
    return () => window.clearTimeout(timer);
  }, [dniDraft, filtros, onFiltersChange]);

  const cambiarFiltro = (campo: string, valor: string) => {
    const siguiente = { ...filtros, [campo]: valor };
    if (campo === 'red') { siguiente.microred = ''; siguiente.idEstablecimiento = ''; }
    if (campo === 'microred') siguiente.idEstablecimiento = '';
    onFiltersChange(siguiente);
  };
  const limpiarFiltros = () => { setDniDraft(''); onFiltersChange({ ...FILTROS_MATRIZ_INICIALES }); };

  const descargar = async () => {
    const params = new URLSearchParams({ anio: String(anio), formato: 'csv' });
    if (filtros.mes) params.set('mes', filtros.mes);
    if (filtros.red) params.set('red', filtros.red);
    if (filtros.microred) params.set('microred', filtros.microred);
    if (filtros.idEstablecimiento) params.set('id_establecimiento', filtros.idEstablecimiento);
    if (filtros.dni) params.set('dni', filtros.dni);
    if (filtros.codigoIndicador) params.set('codigo_indicador', filtros.codigoIndicador);
    const res = await fetchAutenticado('/nominal/reporte?' + params.toString());
    if (!res.ok) { alert('No se pudo descargar el reporte'); return; }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reporte_nominal_pp0018_${anio}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const confirmadas = indicadores.filter((i: any) => i.estado === 'CONFIRMADA').length;
  const pendientes = indicadores.filter((i: any) => i.estado !== 'CONFIRMADA').length;
  const totalPaginas = Math.max(1, Math.ceil(totalFilas / pageSize));
  const filaInicial = totalFilas ? (pagina - 1) * pageSize + 1 : 0;
  const filaFinal = Math.min(pagina * pageSize, totalFilas);
  const indicadoresConfirmados = indicadores.filter((i: any) => i.estado === 'CONFIRMADA');
  const columns = ['DNI', 'Tipo_Doc', 'Genero', 'Edad', 'Establecimiento', 'Anio', 'Mes', ...indicadoresConfirmados.map((i: any) => i.codigo), 'Indicadores_Marcados'];
  return (
    <div className="flex-1 min-h-0 flex flex-col gap-4 p-5 overflow-hidden bg-slate-50">
      <div className="flex shrink-0 flex-col gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <button onClick={onBack} type="button" aria-label="Volver a Reportes Nominales" title="Volver a Reportes Nominales" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2"><ChevronLeft size={19} /></button>
          <div className="min-w-0">
            <h2 className="text-xl font-bold tracking-tight text-slate-900">Matriz nominal PP0018 <span className="font-medium text-slate-500">· {anio}</span></h2>
            <p className="mt-1 text-xs text-slate-500">{cargando ? 'Cargando información de la matriz…' : `${fmt(totalFilas)} filas disponibles · ${confirmadas} indicadores confirmados · ${pendientes} pendientes de revisión`}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 cursor-pointer">
            <Upload size={14} /> Importar trama CSV
            <input type="file" accept=".csv,text/csv" onChange={onImport} className="hidden" />
          </label>
          <button onClick={onReload} disabled={cargando} className="flex items-center gap-2 px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RefreshCw size={14} className={cargando ? 'animate-spin' : ''} /> Actualizar</button>
          <button onClick={onAnalyze} disabled={analisisCargando} className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-bold text-indigo-700 transition hover:border-indigo-300 hover:bg-indigo-50 disabled:opacity-40">{analisisCargando ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} {analisisCargando ? 'Analizando…' : 'Analizar códigos'}</button>
          {analisis?.exactas > 0 && <button onClick={onApplyAnalysis} disabled={analisisCargando} className="flex items-center gap-2 px-3 py-2 border border-emerald-300 text-emerald-700 rounded-lg text-xs font-bold hover:bg-emerald-50 disabled:opacity-40"><CheckCircle2 size={14} /> Aplicar exactas</button>}
          <button onClick={onGenerate} disabled={cargando || !confirmadas} className="flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-bold text-teal-800 transition hover:border-teal-300 hover:bg-teal-100 disabled:opacity-40">{cargando && operacion === 'generando' ? <Loader2 size={14} className="animate-spin" /> : <Activity size={14} />} {cargando && operacion === 'generando' ? 'Generando…' : 'Generar confirmados'}</button>
          <button onClick={descargar} disabled={!totalFilas || cargando} className="flex items-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-40"><Download size={14} /> Descargar CSV</button>
        </div>
      </div>
      <section className="shrink-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h3 className="mb-3 text-sm font-bold text-slate-700">Filtros de la matriz</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-4">
          <label className="min-w-0 text-xs font-semibold text-slate-500">AÑO
            <select value={anio} onChange={(e) => onYearChange(Number(e.target.value))} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500">
              {anios.map((item: number) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">MES
            <select value={filtros.mes} onChange={(e) => cambiarFiltro('mes', e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500">
              <option value="">Todos los meses</option>
              {MESES.map((item, index) => <option key={item} value={index + 1}>{item}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">RED
            <select value={filtros.red} onChange={(e) => cambiarFiltro('red', e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500">
              <option value="">Todas las redes</option>
              {redes.map((item: string) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">MICRORRED
            <select value={filtros.microred} onChange={(e) => cambiarFiltro('microred', e.target.value)} disabled={!filtros.red || !microredes.length} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500 disabled:bg-slate-100 disabled:text-slate-400">
              <option value="">Todas las microrredes</option>
              {microredes.map((item: string) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">ESTABLECIMIENTO
            <select value={filtros.idEstablecimiento} onChange={(e) => cambiarFiltro('idEstablecimiento', e.target.value)} disabled={!establecimientos.length} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500 disabled:bg-slate-100 disabled:text-slate-400">
              <option value="">Todos los establecimientos</option>
              {establecimientos.map((item: any) => <option key={item.id} value={String(item.id)}>{item.nombre}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">DNI
            <span className="relative mt-1 block">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={dniDraft} onChange={(e) => setDniDraft(e.target.value)} placeholder="Buscar por DNI" className="h-10 w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500" />
            </span>
          </label>
          <label className="min-w-0 text-xs font-semibold text-slate-500">INDICADOR
            <select value={filtros.codigoIndicador} onChange={(e) => cambiarFiltro('codigoIndicador', e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-700 outline-none focus:border-teal-500">
              <option value="">Todos los indicadores</option>
              {indicadoresConfirmados.map((item: any) => <option key={item.codigo} value={item.codigo}>{[item.codigo, item.nombre].filter(Boolean).join(' · ')}</option>)}
            </select>
          </label>
          <div className="flex items-end justify-end">
            <button type="button" onClick={limpiarFiltros} disabled={!Object.values(filtros).some(Boolean) && !dniDraft} className="h-10 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-600 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:cursor-not-allowed disabled:opacity-50">Limpiar filtros</button>
          </div>
        </div>
      </section>
      {mensaje && <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800"><CheckCircle2 size={15} className="mt-0.5 shrink-0" />{mensaje}</div>}
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">No se pudo cargar la matriz: {error}</div>}
      {analisis && <div className="text-xs text-slate-700 bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-2">
        <div className="font-bold text-indigo-900">Análisis de códigos HIS · {anio}</div>
        <div className="mt-1">{analisis.exactas} exactas · {analisis.ambiguas} ambiguas · {analisis.sin_coincidencia} sin coincidencia.</div>
        {(analisis.ambiguas > 0 || analisis.sin_coincidencia > 0) && <div className="mt-1 text-slate-600">Las ambiguas y sin coincidencia permanecen pendientes; no se confirman automáticamente.</div>}
        <div className="mt-2 max-h-32 overflow-auto space-y-1">
          {(analisis.indicadores || []).filter((item: any) => item.motivo !== 'COINCIDENCIA_EXACTA').map((item: any) => (
            <div key={item.codigo} className="flex flex-wrap gap-x-2 gap-y-1 text-[11px]">
              <span className="font-mono font-bold text-slate-700">{item.codigo}</span>
              <span className={item.motivo === 'AMBIGUA' ? 'text-amber-700' : 'text-slate-500'}>{item.motivo === 'AMBIGUA' ? 'ambigua' : 'sin coincidencia'}</span>
              {item.candidatos?.length > 0 && <span className="text-slate-500">({item.candidatos.map((c: any) => `${c.codigo} · ${c.filas}`).join(', ')})</span>}
            </div>
          ))}
        </div>
      </div>}
      {pendientes > 0 && <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-start gap-2"><AlertCircle size={14} className="mt-0.5 shrink-0" />Los indicadores pendientes se conservan en el catálogo, pero no se presentan como resultados confirmados.</div>}
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="min-h-0 flex-1 overflow-auto">
          {cargando ? (
            <div className="flex h-full min-h-[280px] flex-col items-center justify-center gap-3 px-6 text-center">
              <span className='flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-700'><Loader2 size={24} className='animate-spin' /></span>
              <div>
                <p role='status' aria-live='polite' className='text-sm font-semibold text-slate-800'>{operacion === 'generando' ? 'Generando la matriz nominal…' : operacion === 'importando' ? 'Importando la trama…' : totalFilas ? `Cargando página ${pagina} de ${totalPaginas}` : 'Cargando la matriz nominal…'}</p>
                <p className="mt-1 text-xs text-slate-500">La consulta trae hasta {pageSize} filas por página para mantener la pantalla ágil.</p>
              </div>
              <div className="h-1.5 w-48 overflow-hidden rounded-full bg-slate-100"><div className="h-full w-1/3 animate-pulse rounded-full bg-teal-500" /></div>
            </div>
          ) : error ? (
            <div className="flex h-full min-h-[280px] items-center justify-center px-6 text-center text-sm text-rose-700">No se pudieron cargar los registros. Reintenta con Actualizar.</div>
          ) : !filas.length ? (
            <div className="flex h-full min-h-[280px] items-center justify-center px-6 text-center text-sm text-slate-500">No hay resultados nominales para este periodo.</div>
          ) : (
            <table className="min-w-max w-full text-xs">
              <thead className="sticky top-0 z-10 bg-slate-100 text-slate-600"><tr>{columns.map((column: string) => <th key={column} className="whitespace-nowrap border-b border-slate-200 px-3 py-3 text-left font-semibold">{column}</th>)}</tr></thead>
              <tbody>{filas.map((row: any, index: number) => <tr key={`${row.DNI}-${row.Mes}-${row.Establecimiento}-${index}`} className="border-b border-slate-100 transition-colors hover:bg-teal-50/40">{columns.map((column: string) => <td key={column} className="whitespace-nowrap px-3 py-2.5 text-slate-700">{row[column] === null || row[column] === undefined ? '—' : String(row[column])}</td>)}</tr>)}</tbody>
            </table>
          )}
        </div>
        <footer className="flex shrink-0 flex-col gap-3 border-t border-slate-200 bg-slate-50/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className='text-xs text-slate-500'>{cargando ? 'Actualizando registros…' : totalFilas ? `Mostrando ${fmt(filaInicial)}–${fmt(filaFinal)} de ${fmt(totalFilas)} filas` : 'Sin filas para mostrar'}</p>
          <div className="flex items-center gap-2 self-end sm:self-auto">
            <button onClick={() => onPageChange(pagina - 1)} disabled={cargando || pagina <= 1} aria-label="Página anterior" className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft size={16} /></button>
            <span className="min-w-24 text-center text-xs font-medium text-slate-600">Página {pagina} de {totalPaginas}</span>
            <button onClick={() => onPageChange(pagina + 1)} disabled={cargando || pagina >= totalPaginas} aria-label="Página siguiente" className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:cursor-not-allowed disabled:opacity-40"><ChevronRight size={16} /></button>
          </div>
        </footer>
      </section>
    </div>
  );
}

const inputClass = 'w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:border-teal-500 focus:ring-2 focus:ring-teal-100 transition-all text-sm outline-none';

function Campo({ label, children }: any) {
  return (
    <label className="block">
      <span className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">{label}</span>
      {children}
    </label>
  );
}

