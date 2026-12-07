"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Award,
  Bell,
  Bookmark,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Code2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  GraduationCap,
  Home,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  MapPin,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  Terminal,
  User,
  UserCog,
  Video,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import type {
  CourseItem,
  DayKey,
  NavLinkCategory,
  OymasApiResponse,
  OymasDashboardData,
  OymasSyncPages,
} from "@/types/oymas";

interface OymSyncNativePlugin {
  openLoginAndSync: () => Promise<{ pages?: OymasSyncPages }>;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      OymSync?: OymSyncNativePlugin;
    };
  };
}

type TabId = "inicio" | "horario" | "notas" | "perfil";

const DAYS: { key: DayKey; label: string; full: string }[] = [
  { key: "Lun", label: "Lun", full: "Lunes" },
  { key: "Mar", label: "Mar", full: "Martes" },
  { key: "Mie", label: "Mié", full: "Miércoles" },
  { key: "Jue", label: "Jue", full: "Jueves" },
  { key: "Vie", label: "Vie", full: "Viernes" },
  { key: "Sab", label: "Sáb", full: "Sábado" },
];

const ACCENT_STYLES: Record<
  CourseItem["accent"],
  { bar: string; badge: string; iconBg: string }
> = {
  blue: {
    bar: "bg-blue-500",
    badge: "bg-blue-500/10 text-blue-600 dark:bg-blue-500/20 dark:text-blue-300",
    iconBg: "bg-blue-500/12 text-blue-600 dark:text-blue-400",
  },
  indigo: {
    bar: "bg-indigo-500",
    badge: "bg-indigo-500/10 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300",
    iconBg: "bg-indigo-500/12 text-indigo-600 dark:text-indigo-400",
  },
  emerald: {
    bar: "bg-emerald-500",
    badge: "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300",
    iconBg: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
  },
  amber: {
    bar: "bg-amber-500",
    badge: "bg-amber-500/10 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300",
    iconBg: "bg-amber-500/12 text-amber-600 dark:text-amber-400",
  },
  rose: {
    bar: "bg-rose-500",
    badge: "bg-rose-500/10 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300",
    iconBg: "bg-rose-500/12 text-rose-600 dark:text-rose-400",
  },
  violet: {
    bar: "bg-violet-500",
    badge: "bg-violet-500/10 text-violet-600 dark:bg-violet-500/20 dark:text-violet-300",
    iconBg: "bg-violet-500/12 text-violet-600 dark:text-violet-400",
  },
};

const CATEGORY_LABELS: Record<NavLinkCategory, string> = {
  horario: "Horario",
  calificaciones: "Notas",
  pagos: "Pagos",
  aulas: "Aulas",
  perfil: "Perfil",
  servicios: "Servicios",
  otro: "Otro",
};

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Buenos días";
  if (hour < 19) return "Buenas tardes";
  return "Buenas noches";
}

function getTodayDayKey(): DayKey {
  const day = new Date().getDay(); // 0=Sun..6=Sat
  const map: Record<number, DayKey> = {
    1: "Lun",
    2: "Mar",
    3: "Mie",
    4: "Jue",
    5: "Vie",
    6: "Sab",
  };
  return map[day] ?? "Lun";
}

function formatDop(amount: number): string {
  return new Intl.NumberFormat("es-DO", {
    style: "currency",
    currency: "DOP",
    maximumFractionDigits: 0,
  })
    .format(amount)
    .replace("DOP", "RD$");
}

function formatPeriodLabel(period: string): string {
  const m = period.match(/^(\d{4})\/([123])$/);
  if (!m) return period;
  const [, year, termNum] = m;
  const months =
    termNum === "1" ? "Ene–Abr" : termNum === "2" ? "May–Ago" : "Sep–Dic";
  return `${months} ${year}`;
}

function formatRelativeSync(iso?: string): string {
  if (!iso) return "";
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 60_000) return "Actualizado ahora";
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `Hace ${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Hace ${hrs} h`;
  const days = Math.floor(hrs / 24);
  return `Hace ${days} d`;
}

const LOCAL_CACHE_KEY = "oym_cached_data_v1";
const SYNC_TOKEN_KEY = "oym_sync_token_v1";

function buildBookmarkletCode(appOrigin: string): string {
  const safeOrigin = appOrigin.replace(/\/+$/, "");
  const code = `(async()=>{const A='${safeOrigin}';const b=document.createElement('div');b.style.cssText='position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#0055A5;color:#fff;padding:10px 16px;border-radius:14px;font:600 13px -apple-system,system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.35);max-width:90vw;text-align:center';document.body.appendChild(b);const s=(m,e)=>{b.textContent=m;if(e)b.style.background='#DC2626';};if(!location.hostname.includes('lms2.oymas.edu.do')){s('Abre primero lms2.oymas.edu.do/profile.php',1);setTimeout(()=>b.remove(),4000);return;}s('O&M Mobile: Sincronizando 8 módulos...');try{const o=location.origin,u=location.href,h=document.documentElement.outerHTML,n=x=>new URL(x).pathname.replace(/\\/+$/,''),cp=n(u);const t={profile:o+'/profile.php',asignaturas:o+'/asignaturas.php',assignments:o+'/assignment.php',conferences:o+'/conferencia/',announcements:o+'/anuncio.php',grades:o+'/universidad/relacion-materias/',finance:o+'/universidad/estado-financiero/',schedule:o+'/universidad/horario-clases/'};const pages={};await Promise.all(Object.entries(t).map(async([k,l])=>{if(n(l)===cp){pages[k]={html:h,url:u};return;}try{const r=await fetch(l,{credentials:'include'});if(r.ok){const x=await r.text();if(x.length>500)pages[k]={html:x,url:r.url||l};}}catch{}}));const res=await fetch(A+'/api/oymas',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pages})});const d=await res.json();if(!d.ok)throw new Error(d.message||'Error al sincronizar');const id=d.syncId||d.data?.student?.matricula||'';s('¡Listo! Abriendo O&M Mobile...');location.href=A+'/?synced=1&token='+encodeURIComponent(id);}catch(e){s('Error: '+(e.message||e),1);setTimeout(()=>b.remove(),6000);}})();`;
  return `javascript:${code}`;
}

export default function OymMobilePage() {
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<TabId>("inicio");
  const [selectedDay, setSelectedDay] = useState<DayKey>("Lun");

  // Connection & session state
  const [hasNativeAndroidSync, setHasNativeAndroidSync] = useState<boolean>(false);
  const [syncToken, setSyncToken] = useState<string>("");
  const [tokenInput, setTokenInput] = useState<string>("");
  const [copiedToken, setCopiedToken] = useState<boolean>(false);
  const [copiedBookmarklet, setCopiedBookmarklet] = useState<boolean>(false);
  const [showBookmarkletModal, setShowBookmarkletModal] = useState<boolean>(false);
  const [appOrigin, setAppOrigin] = useState<string>("https://oymapp.vercel.app");
  const [showCookieSection, setShowCookieSection] = useState<boolean>(false);
  const [cookieInput, setCookieInput] = useState<string>("");
  const [userAgentInput, setUserAgentInput] = useState<string>("");
  const [showAdvancedUa, setShowAdvancedUa] = useState<boolean>(false);
  const [showConnectModal, setShowConnectModal] = useState<boolean>(false);
  const [showFinanceModal, setShowFinanceModal] = useState<boolean>(false);
  const [showAnnouncementsModal, setShowAnnouncementsModal] = useState<boolean>(false);
  const [showConferencesModal, setShowConferencesModal] = useState<boolean>(false);
  const [selectedCourse, setSelectedCourse] = useState<CourseItem | null>(null);
  const [selectedGradePeriod, setSelectedGradePeriod] = useState<string>("Recientes");
  const gradePillsRef = useRef<HTMLDivElement | null>(null);

  const selectGradePeriod = (period: string, targetEl?: HTMLElement | null) => {
    setSelectedGradePeriod(period);
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  };

  const scrollGradePills = (delta: number) => {
    gradePillsRef.current?.scrollBy({ left: delta, behavior: "smooth" });
  };

  // Data & request state
  const [data, setData] = useState<OymasDashboardData | null>(null);
  const [loadingMode, setLoadingMode] = useState<"live" | "demo" | null>(null);
  const [errorBanner, setErrorBanner] = useState<{
    reason: string;
    message: string;
    status?: number;
  } | null>(null);

  // Debug accordion state
  const [debugOpen, setDebugOpen] = useState<boolean>(false);
  const [onlyPhpLinks, setOnlyPhpLinks] = useState<boolean>(true);
  const [copiedHref, setCopiedHref] = useState<string | null>(null);

  const persistLocally = (nextData: OymasDashboardData, explicitId?: string) => {
    if (typeof window !== "undefined" && nextData.mode === "live") {
      try {
        window.localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(nextData));
        const mat = nextData.student?.matricula?.trim().toUpperCase();
        const stableId =
          mat && /^\d{2}-[A-Z]{3,5}-\d-\d{3,4}$/.test(mat)
            ? mat
            : explicitId?.trim().toUpperCase();
        if (stableId) {
          window.localStorage.setItem(SYNC_TOKEN_KEY, stableId);
          setSyncToken(stableId);
          setTokenInput(stableId);
        }
      } catch {
        // Ignore storage quota errors
      }
    }
  };

  const loadSyncedData = async (explicitToken?: string) => {
    const activeToken = (explicitToken ?? syncToken).trim();
    if (!activeToken) return false;
    const query = `?token=${encodeURIComponent(activeToken)}`;
    try {
      const res = await fetch(`/api/oymas${query}`, { method: "GET", cache: "no-store" });
      const payload = (await res.json()) as OymasApiResponse;
      if (payload.ok) {
        setData(payload.data);
        persistLocally(payload.data, payload.syncId || activeToken);
        setShowConnectModal(false);
        return true;
      }
      return false;
    } catch {
      // Offline or unreachable: keep localStorage cached snapshot
      return false;
    }
  };

  useEffect(() => {
    setSelectedDay(getTodayDayKey());
    if (typeof window !== "undefined") {
      setUserAgentInput(window.navigator.userAgent);
      const savedTheme = window.localStorage.getItem("oym_theme");
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      const shouldBeDark = savedTheme ? savedTheme === "dark" : prefersDark;
      setDarkMode(shouldBeDark);
      document.documentElement.classList.toggle("dark", shouldBeDark);

      // Detect native Android Capacitor runtime & app origin
      const capWin = window as CapacitorWindow;
      if (
        capWin.Capacitor?.isNativePlatform?.() ||
        typeof capWin.Capacitor?.Plugins?.OymSync?.openLoginAndSync === "function"
      ) {
        setHasNativeAndroidSync(true);
      }
      if (window.location.origin.startsWith("http")) {
        setAppOrigin(window.location.origin);
      }

      // Register lightweight Service Worker for PWA installability & offline shell
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("/sw.js").catch(() => {});
      }

      // Resolve stable student ID (matrícula from ?token= query or localStorage; never randomly regenerated)
      const params = new URLSearchParams(window.location.search);
      const urlToken = params.get("token")?.trim().toUpperCase();
      const savedToken = window.localStorage.getItem(SYNC_TOKEN_KEY)?.trim().toUpperCase() || "";
      const resolvedToken = urlToken || savedToken;
      if (resolvedToken) {
        window.localStorage.setItem(SYNC_TOKEN_KEY, resolvedToken);
        setSyncToken(resolvedToken);
        setTokenInput(resolvedToken);
      }

      // Immediately hydrate last synced snapshot for instant offline startup on mobile
      try {
        const cached = window.localStorage.getItem(LOCAL_CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached) as OymasDashboardData;
          if (parsed?.student?.fullName) {
            setData(parsed);
            if (!resolvedToken && parsed.student.matricula) {
              const mat = parsed.student.matricula.trim().toUpperCase();
              window.localStorage.setItem(SYNC_TOKEN_KEY, mat);
              setSyncToken(mat);
              setTokenInput(mat);
            }
          }
        }
      } catch {
        // Ignore corrupt local cache
      }

      if (resolvedToken) {
        void loadSyncedData(resolvedToken);
      }
    }
  }, []);

  const toggleDarkMode = () => {
    setDarkMode((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        document.documentElement.classList.toggle("dark", next);
        window.localStorage.setItem("oym_theme", next ? "dark" : "light");
      }
      return next;
    });
  };

  const fetchOymas = async (options: { demo: boolean; cookie?: string }) => {
    setErrorBanner(null);
    setLoadingMode(options.demo ? "demo" : "live");

    try {
      const res = await fetch("/api/oymas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          options.demo
            ? { demo: true }
            : {
                cookie: options.cookie ?? cookieInput,
                userAgent: userAgentInput,
                syncToken,
              }
        ),
      });

      const payload = (await res.json()) as OymasApiResponse;

      if (!payload.ok) {
        setErrorBanner({
          reason: payload.reason,
          message: payload.message,
          status: payload.status,
        });
        return;
      }

      setData(payload.data);
      persistLocally(payload.data);
      setShowConnectModal(false);
    } catch {
      setErrorBanner({
        reason: "NETWORK_ERROR",
        message: "Error de red al comunicarse con /api/oymas. Verifica que el servidor local esté activo.",
      });
    } finally {
      setLoadingMode(null);
    }
  };

  const handleRefresh = () => {
    if (!data) return;
    if (data.mode === "demo") {
      void fetchOymas({ demo: true });
    } else if (cookieInput.trim().length > 0) {
      void fetchOymas({ demo: false, cookie: cookieInput });
    } else {
      setLoadingMode("live");
      void loadSyncedData().finally(() => setLoadingMode(null));
    }
  };

  const handleCopyHref = async (href: string) => {
    try {
      await navigator.clipboard.writeText(href);
      setCopiedHref(href);
      setTimeout(() => setCopiedHref(null), 1600);
    } catch {
      // Clipboard API may be unavailable on non-HTTPS origins
    }
  };

  const handleNativeAndroidLogin = async () => {
    const capWin = window as CapacitorWindow;
    const plugin = capWin.Capacitor?.Plugins?.OymSync;
    if (!plugin) return;

    setErrorBanner(null);
    setLoadingMode("live");

    try {
      const nativeResult = await plugin.openLoginAndSync();
      if (!nativeResult?.pages || Object.keys(nativeResult.pages).length === 0) {
        setErrorBanner({
          reason: "NO_SYNCED_DATA",
          message: "No se recibieron datos del portal O&M. Intenta iniciar sesión nuevamente.",
        });
        return;
      }

      const res = await fetch("/api/oymas", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(syncToken ? { "X-Sync-Token": syncToken } : {}),
        },
        body: JSON.stringify({
          pages: nativeResult.pages,
          syncToken,
        }),
      });

      const payload = (await res.json()) as OymasApiResponse;
      if (!payload.ok) {
        setErrorBanner({
          reason: payload.reason,
          message: payload.message,
          status: payload.status,
        });
        return;
      }

      setData(payload.data);
      persistLocally(payload.data);
      setShowConnectModal(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/CANCELLED/i.test(msg)) {
        setErrorBanner({
          reason: "NATIVE_SYNC_ERROR",
          message: "No se pudo completar la sincronización desde el portal O&M. Intenta de nuevo.",
        });
      }
    } finally {
      setLoadingMode(null);
    }
  };

  const handleLinkToken = async () => {
    const cleaned = tokenInput.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
    if (cleaned.length < 4) {
      setErrorBanner({
        reason: "INVALID_TOKEN",
        message: "Ingresa tu matrícula O&M (ej. 23-sisn-8-004).",
      });
      return;
    }
    setErrorBanner(null);
    setLoadingMode("live");
    setSyncToken(cleaned);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(SYNC_TOKEN_KEY, cleaned);
    }
    const found = await loadSyncedData(cleaned);
    setLoadingMode(null);
    if (!found) {
      setErrorBanner({
        reason: "NO_SYNCED_DATA",
        message: `Aún no hay datos sincronizados para ${cleaned}. Abre el portal O&M y toca tu favorito "Sync O&M" (o la extensión en Chrome) para sincronizar.`,
      });
    }
  };

  const handleCopySyncToken = async () => {
    if (!syncToken) return;
    try {
      await navigator.clipboard.writeText(syncToken);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const bookmarkletCode = useMemo(() => buildBookmarkletCode(appOrigin), [appOrigin]);

  const handleCopyBookmarklet = async () => {
    try {
      await navigator.clipboard.writeText(bookmarkletCode);
      setCopiedBookmarklet(true);
      setTimeout(() => setCopiedBookmarklet(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDisconnect = () => {
    setData(null);
    setActiveTab("inicio");
    setErrorBanner(null);
    setShowConnectModal(false);
    setShowFinanceModal(false);
    setShowAnnouncementsModal(false);
    setSelectedCourse(null);
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(LOCAL_CACHE_KEY);
    }
    const query = syncToken ? `?token=${encodeURIComponent(syncToken)}` : "";
    void fetch(`/api/oymas${query}`, { method: "DELETE" }).catch(() => {});
  };

  const totalCredits = useMemo(
    () => (data ? data.courses.reduce((sum, c) => sum + c.credits, 0) : 0),
    [data]
  );

  const filteredLinks = useMemo(() => {
    if (!data) return [];
    return onlyPhpLinks ? data.portalLinks.filter((l) => l.isPhp) : data.portalLinks;
  }, [data, onlyPhpLinks]);

  const coursesForSelectedDay = useMemo(() => {
    if (!data) return [];
    return data.courses
      .filter((c) => c.days.includes(selectedDay))
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [data, selectedDay]);

  const gradeGroups = useMemo(() => {
    if (!data || data.grades.length === 0) return [];
    const map = new Map<string, typeof data.grades>();
    for (const grade of data.grades) {
      const key = grade.period || grade.termGroup || "Cuatrimestre Actual";
      const list = map.get(key) ?? [];
      list.push(grade);
      map.set(key, list);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([periodKey, items]) => ({
        periodKey,
        displayLabel: formatPeriodLabel(periodKey),
        totalCredits: items.reduce((sum, g) => sum + g.credits, 0),
        items,
      }));
  }, [data]);

  const visibleGradeGroups = useMemo(() => {
    if (selectedGradePeriod === "Recientes") return gradeGroups.slice(0, 2);
    if (selectedGradePeriod === "Todos") return gradeGroups;
    return gradeGroups.filter((g) => g.periodKey === selectedGradePeriod);
  }, [gradeGroups, selectedGradePeriod]);

  const renderConnectForm = (isModal: boolean) => (
    <div className="space-y-4">
      {errorBanner && (
        <div className="rounded-2xl border border-red-200 bg-red-50/90 p-3.5 text-left dark:border-red-500/30 dark:bg-red-500/10">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-red-700 dark:text-red-300">
                  {errorBanner.reason === "SESSION_EXPIRED_OR_CF"
                    ? "Sesión expirada o bloqueo Cloudflare"
                    : "No se pudo conectar"}
                </p>
                {errorBanner.status && (
                  <span className="rounded-full bg-red-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-red-700 dark:text-red-300">
                    HTTP {errorBanner.status}
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed text-red-600/90 dark:text-red-300/85">
                {errorBanner.message}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Mobile 1-Tap Bookmarklet Sync CTA (no PC, no Chrome extension) */}
      <button
        type="button"
        onClick={() => setShowBookmarkletModal(true)}
        className="group flex w-full items-center justify-between rounded-2xl bg-gradient-to-br from-[#0055A5] to-[#0A84FF] p-4 text-left text-white shadow-md shadow-blue-900/20 transition-all active:scale-[0.99]"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
            <Bookmark className="h-5 w-5 text-white" />
          </div>
          <div>
            <p className="text-sm font-bold text-white">Sincronizar desde tu celular</p>
            <p className="text-[11px] text-blue-100">
              Favorito 1-clic en Safari / Chrome · Sin PC ni extensión
            </p>
          </div>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-white/80 transition-transform group-hover:translate-x-0.5" />
      </button>

      {/* Option 1: Access by Student Matrícula (stable across all devices) */}
      <div className="rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-[0_2px_10px_rgba(0,0,0,0.03)] dark:border-white/10 dark:bg-[#1C1C1E]">
        <div className="mb-3 flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0055A5]/10 text-[#0055A5] dark:bg-blue-500/20 dark:text-blue-400">
            <Link2 className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
              Entrar con tu Matrícula
            </h2>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Tu matrícula queda vinculada en iPhone, Android y PC
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          <input
            id={isModal ? "oymas-token-modal" : "oymas-token"}
            name="syncToken"
            aria-label="Matrícula O&M"
            type="text"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value.toUpperCase())}
            placeholder="23-SISN-8-004"
            className="min-w-0 flex-1 rounded-xl border border-zinc-200 bg-zinc-50/80 px-3 py-2.5 font-mono text-xs font-semibold tracking-wider text-zinc-800 placeholder:text-zinc-400 focus:border-[#0055A5] focus:bg-white focus:outline-none dark:border-white/10 dark:bg-black/40 dark:text-zinc-100"
          />
          {syncToken && (
            <button
              type="button"
              onClick={() => void handleCopySyncToken()}
              title="Copiar matrícula"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-600 hover:text-zinc-900 dark:border-white/10 dark:bg-black/40 dark:text-zinc-300"
            >
              {copiedToken ? (
                <Check className="h-4 w-4 text-emerald-500" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={loadingMode !== null || tokenInput.trim().length < 4}
          onClick={() => void handleLinkToken()}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[#0055A5] px-4 py-3 text-sm font-semibold text-white shadow-sm transition-all active:scale-[0.98] hover:bg-[#004486] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-[#0A84FF] dark:hover:bg-blue-500"
        >
          {loadingMode === "live" ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Buscando tu perfil sincronizado...
            </>
          ) : (
            <>
              <Wifi className="h-4 w-4" />
              Cargar mis datos
            </>
          )}
        </button>

        {/* Collapsible Cookie Fallback */}
        <button
          type="button"
          onClick={() => setShowCookieSection((prev) => !prev)}
          className="mt-3 flex items-center gap-1 text-[11px] font-medium text-zinc-500 transition-colors hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
        >
          <ChevronRight
            className={`h-3.5 w-3.5 transition-transform ${showCookieSection ? "rotate-90" : ""}`}
          />
          Opciones avanzadas: pegar Cookie manual
        </button>

        {showCookieSection && (
          <div className="mt-2.5 space-y-2 border-t border-zinc-100 pt-2.5 dark:border-white/10">
            <textarea
              id={isModal ? "oymas-cookie-modal" : "oymas-cookie"}
              name="cookie"
              aria-label="Cookie de sesión de lms2.oymas.edu.do"
              value={cookieInput}
              onChange={(e) => setCookieInput(e.target.value)}
              rows={2}
              placeholder="PHPSESSID=abc123...; cf_clearance=xyz789..."
              className="w-full resize-none rounded-xl border border-zinc-200 bg-zinc-50/80 px-3 py-2 font-mono text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-[#0055A5] focus:bg-white focus:outline-none dark:border-white/10 dark:bg-black/40 dark:text-zinc-100 dark:placeholder:text-zinc-500"
            />
            <button
              type="button"
              onClick={() => setShowAdvancedUa((prev) => !prev)}
              className="flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-800 dark:text-zinc-400"
            >
              <ChevronRight
                className={`h-3.5 w-3.5 transition-transform ${showAdvancedUa ? "rotate-90" : ""}`}
              />
              User-Agent personalizado
            </button>
            {showAdvancedUa && (
              <input
                id={isModal ? "oymas-ua-modal" : "oymas-ua"}
                name="userAgent"
                aria-label="User-Agent personalizado"
                type="text"
                value={userAgentInput}
                onChange={(e) => setUserAgentInput(e.target.value)}
                placeholder="Mozilla/5.0 ..."
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/80 px-3 py-2 font-mono text-[11px] text-zinc-700 focus:border-[#0055A5] focus:outline-none dark:border-white/10 dark:bg-black/40 dark:text-zinc-200"
              />
            )}
            <button
              type="button"
              disabled={loadingMode !== null || cookieInput.trim().length === 0}
              onClick={() => void fetchOymas({ demo: false })}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#0055A5]/30 bg-[#0055A5]/10 px-4 py-2.5 text-xs font-semibold text-[#0055A5] disabled:opacity-45 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Probar Cookie directo
            </button>
          </div>
        )}
      </div>

      {/* Divider */}
      <div className="flex items-center gap-3 px-2">
        <div className="h-px flex-1 bg-zinc-200 dark:bg-white/10" />
        <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
          o prueba la interfaz
        </span>
        <div className="h-px flex-1 bg-zinc-200 dark:bg-white/10" />
      </div>

      {/* Option 2: Demo Mode */}
      <button
        type="button"
        disabled={loadingMode !== null}
        onClick={() => void fetchOymas({ demo: true })}
        className="group flex w-full items-center justify-between rounded-2xl border border-zinc-200/80 bg-white p-4 text-left shadow-[0_2px_10px_rgba(0,0,0,0.03)] transition-all active:scale-[0.99] hover:border-[#0055A5]/40 dark:border-white/10 dark:bg-[#1C1C1E] dark:hover:border-blue-500/40"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/12 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400">
            {loadingMode === "demo" ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Sparkles className="h-5 w-5" />
            )}
          </div>
          <div>
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
              Entrar en Modo Demo
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Ing. en Sistemas · <span className="font-mono">23-sisn-8-004</span>
            </p>
          </div>
        </div>
        <ChevronRight className="h-4 w-4 text-zinc-400 transition-transform group-hover:translate-x-0.5" />
      </button>

      {/* Download Android APK Button (shown on Web/Desktop, hidden inside Android APK) */}
      {!hasNativeAndroidSync && !isModal && (
        <a
          href="/downloads/oym-mobile.apk"
          download="OYM-Mobile.apk"
          className="group flex w-full items-center justify-between rounded-2xl border border-emerald-500/25 bg-emerald-500/8 p-3.5 text-left transition-all active:scale-[0.99] hover:border-emerald-500/45 dark:bg-emerald-500/10"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <Download className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-50">
                Descargar App Android (.apk)
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Login directo O&amp;M sin extensión · 4.3 MB
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-emerald-600/70 dark:text-emerald-400/70" />
        </a>
      )}

      {!isModal && (
        <p className="px-2 text-center text-[11px] leading-relaxed text-zinc-400 dark:text-zinc-500">
          Tus datos académicos se sincronizan de forma privada mediante tu código personal y nunca
          guardamos tu contraseña de la O&amp;M.
        </p>
      )}
    </div>
  );

  const renderBookmarkletModal = () =>
    showBookmarkletModal ? (
      <div
        onClick={() => setShowBookmarkletModal(false)}
        className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 backdrop-blur-xs sm:items-center"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="flex max-h-[85dvh] w-full max-w-[420px] flex-col rounded-3xl bg-[#F2F2F7] p-5 shadow-2xl dark:bg-[#141416]"
        >
          <div className="mb-3.5 flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                Sync en 1 toque (Bookmarklet)
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Universal: detecta tu matrícula automáticamente
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowBookmarkletModal(false)}
              aria-label="Cerrar guía bookmarklet"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-200/80 text-zinc-600 dark:bg-white/10 dark:text-zinc-300"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto pr-0.5 text-xs">
            <div className="space-y-2 rounded-2xl border border-zinc-200/70 bg-white p-3.5 dark:border-white/10 dark:bg-[#1C1C1E]">
              <p className="font-semibold text-zinc-900 dark:text-white">
                Configuración (solo 1 vez · 15 seg)
              </p>
              <ol className="list-decimal space-y-1.5 pl-4 text-zinc-600 dark:text-zinc-300">
                <li>
                  Pulsa <strong>Copiar Bookmarklet</strong> abajo.
                </li>
                <li>
                  Guarda cualquier página en <strong>Favoritos</strong> de Safari o Chrome y
                  edítalo: ponle nombre{" "}
                  <code className="font-mono font-semibold">Sync O&amp;M</code> y pega el código en
                  el campo <strong>URL</strong>.
                </li>
                <li>
                  Entra normal a <code className="font-mono">inicio.oymas.edu.do</code> en
                  Safari/Chrome. Al entrar a <code className="font-mono">profile.php</code>, toca
                  tu favorito <code className="font-mono font-semibold">Sync O&amp;M</code>.
                </li>
              </ol>
            </div>

            <div className="rounded-2xl border border-zinc-200/70 bg-white p-3 dark:border-white/10 dark:bg-[#1C1C1E]">
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Código del favorito (listo con tu código)
              </p>
              <textarea
                readOnly
                rows={3}
                value={bookmarkletCode}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full resize-none rounded-xl border border-zinc-200 bg-zinc-50 p-2 font-mono text-[10px] text-zinc-700 dark:border-white/10 dark:bg-black/40 dark:text-zinc-300"
              />
            </div>
          </div>

          <div className="mt-4 space-y-2">
            <button
              type="button"
              onClick={() => void handleCopyBookmarklet()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0055A5] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#004486] dark:bg-[#0A84FF] dark:hover:bg-blue-500"
            >
              {copiedBookmarklet ? (
                <>
                  <Check className="h-4 w-4" />
                  ¡Bookmarklet copiado!
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  Copiar Bookmarklet (Sync O&amp;M)
                </>
              )}
            </button>
            <a
              href="https://inicio.oymas.edu.do/"
              target="_blank"
              rel="noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-xs font-semibold text-zinc-700 dark:border-white/10 dark:bg-[#1C1C1E] dark:text-zinc-200"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Abrir portal O&amp;M (inicio.oymas.edu.do)
            </a>
          </div>
        </div>
      </div>
    ) : null;

  // Initial Connection Screen
  if (!data) {
    return (
      <div className="flex min-h-dvh w-full items-center justify-center sm:py-6">
        <div className="relative flex min-h-dvh w-full max-w-[440px] flex-col justify-between bg-[#F2F2F7] px-5 py-8 dark:bg-black sm:min-h-[820px] sm:rounded-[40px] sm:border sm:border-zinc-300/80 sm:shadow-[0_24px_70px_rgba(0,0,0,0.16)] dark:sm:border-white/10">
          {/* Top bar */}
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/90 px-3 py-1 text-[11px] font-medium text-zinc-600 shadow-xs dark:bg-[#1C1C1E] dark:text-zinc-300">
              <ShieldCheck className="h-3.5 w-3.5 text-[#0055A5] dark:text-blue-400" />
              O&amp;M Mobile · PWA
            </span>
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label="Cambiar tema"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-zinc-700 shadow-xs transition-colors hover:bg-zinc-100 dark:bg-[#1C1C1E] dark:text-zinc-200 dark:hover:bg-[#2C2C2E]"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>

          {/* Brand hero + form */}
          <div className="my-auto py-6">
            <div className="mb-7 text-center">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-[22px] bg-gradient-to-br from-[#0055A5] to-[#007AFF] text-white shadow-lg shadow-blue-600/25">
                <GraduationCap className="h-8 w-8" />
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-white">
                O&amp;M Mobile
              </h1>
              <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                Universidad Dominicana O&amp;M · Cliente Móvil
              </p>
            </div>

            {renderConnectForm(false)}
          </div>

          {/* Footer version */}
          <p className="text-center text-[11px] text-zinc-400 dark:text-zinc-600">
            v1.2 · Next.js PWA + Android APK
          </p>
          {renderBookmarkletModal()}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh w-full justify-center sm:py-6">
      <div className="relative flex min-h-dvh w-full max-w-[440px] flex-col bg-[#F2F2F7] text-zinc-900 dark:bg-black dark:text-zinc-50 sm:min-h-[844px] sm:overflow-hidden sm:rounded-[40px] sm:border sm:border-zinc-300/80 sm:shadow-[0_24px_70px_rgba(0,0,0,0.18)] dark:sm:border-white/10">
        {/* Sticky Translucent iOS Header */}
        <header className="sticky top-0 z-20 border-b border-zinc-200/70 bg-[#F2F2F7]/85 px-5 pb-3.5 pt-5 backdrop-blur-xl dark:border-white/10 dark:bg-black/80">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  {getGreeting()}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide ${
                    data.mode === "live"
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      data.mode === "live" ? "animate-pulse bg-emerald-500" : "bg-amber-500"
                    }`}
                  />
                  {data.mode === "live" ? "En vivo" : "Demo"}
                </span>
              </div>

              <h1 className="mt-0.5 truncate text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
                {data.student.firstName}
              </h1>

              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                <span className="font-mono font-medium text-zinc-700 dark:text-zinc-300">
                  {data.student.matricula}
                </span>
                <span>·</span>
                <span className="truncate">{data.student.term}</span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowConferencesModal(true)}
                aria-label="Ver videoconferencias"
                className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white text-zinc-600 shadow-xs transition-all active:scale-95 hover:text-zinc-900 dark:bg-[#1C1C1E] dark:text-zinc-300 dark:hover:text-white"
              >
                <Video className="h-4 w-4" />
                {data.conferences && data.conferences.length > 0 && (
                  <span
                    className={`absolute right-1.5 top-1.5 h-2 w-2 rounded-full ring-2 ring-white dark:ring-[#1C1C1E] ${
                      data.conferences.some((c) => c.status === "hoy")
                        ? "animate-pulse bg-emerald-500"
                        : "bg-[#0A84FF]"
                    }`}
                  />
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowAnnouncementsModal(true)}
                aria-label="Ver anuncios"
                className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white text-zinc-600 shadow-xs transition-all active:scale-95 hover:text-zinc-900 dark:bg-[#1C1C1E] dark:text-zinc-300 dark:hover:text-white"
              >
                <Bell className="h-4 w-4" />
                {data.announcements && data.announcements.length > 0 && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-[#1C1C1E]" />
                )}
              </button>
              <button
                type="button"
                onClick={handleRefresh}
                disabled={loadingMode !== null}
                aria-label="Actualizar datos"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-zinc-600 shadow-xs transition-all active:scale-95 hover:text-zinc-900 dark:bg-[#1C1C1E] dark:text-zinc-300 dark:hover:text-white"
              >
                <RefreshCw className={`h-4 w-4 ${loadingMode ? "animate-spin" : ""}`} />
              </button>
              <button
                type="button"
                onClick={toggleDarkMode}
                aria-label="Alternar modo oscuro"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-zinc-600 shadow-xs transition-all active:scale-95 hover:text-zinc-900 dark:bg-[#1C1C1E] dark:text-zinc-300 dark:hover:text-white"
              >
                {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </header>

        {/* Scrollable Content */}
        <main className="flex-1 space-y-5 overflow-y-auto px-4 pb-28 pt-4">
          {errorBanner && !showConnectModal && (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
              <div className="flex items-start justify-between gap-2">
                <p>{errorBanner.message}</p>
                <button
                  type="button"
                  onClick={() => setErrorBanner(null)}
                  className="shrink-0 opacity-70 hover:opacity-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* TAB 1: INICIO */}
          {activeTab === "inicio" && (
            <>
              {/* Hero Card: Next Class or Live Profile Summary */}
              {data.nextClass ? (
                <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0055A5] via-[#0062BD] to-[#0A84FF] p-4 text-white shadow-md shadow-blue-900/15">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold backdrop-blur-md">
                      <Clock className="h-3 w-3" />
                      Próxima clase · {data.nextClass.startsInLabel}
                    </span>
                    <span className="rounded-full bg-black/20 px-2.5 py-0.5 font-mono text-[11px] font-medium">
                      {data.nextClass.courseCode}
                    </span>
                  </div>

                  <h2 className="text-lg font-bold leading-snug">{data.nextClass.courseName}</h2>

                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-white/12 p-2.5 text-xs backdrop-blur-sm">
                    <div className="flex items-center gap-1.5 truncate">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-blue-100" />
                      <span className="truncate">{data.nextClass.timeRange}</span>
                    </div>
                    <div className="flex items-center gap-1.5 truncate">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-blue-100" />
                      <span className="truncate">{data.nextClass.room}</span>
                    </div>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-blue-100">
                    <span className="flex items-center gap-1.5 truncate">
                      <User className="h-3.5 w-3.5 shrink-0" />
                      {data.nextClass.professor}
                    </span>
                    <span className="rounded-md bg-white/15 px-2 py-0.5 font-medium text-white">
                      {data.nextClass.modality}
                    </span>
                  </div>
                </section>
              ) : (
                <section className="rounded-2xl bg-gradient-to-br from-[#0055A5] via-[#0062BD] to-[#0A84FF] p-4 text-white shadow-md shadow-blue-900/15">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold backdrop-blur-sm">
                      <GraduationCap className="h-3.5 w-3.5" />
                      Estudiante Activo
                    </span>
                    <span className="rounded-full bg-black/20 px-2.5 py-0.5 font-mono text-[11px] font-medium text-blue-50">
                      {data.academic.lastLevel
                        ? `Nivel ${data.academic.lastLevel}`
                        : data.student.matricula}
                    </span>
                  </div>
                  <h2 className="mt-3 text-lg font-bold leading-snug">{data.student.fullName}</h2>
                  <p className="mt-0.5 text-xs font-medium text-blue-100">{data.student.career}</p>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/12 px-3 py-2 text-[11px] text-blue-50 backdrop-blur-sm">
                    <span className="font-medium">
                      {data.courses.length > 0
                        ? `${data.courses.length} materias activas · ${totalCredits} cr`
                        : data.student.term}
                    </span>
                    {data.academic.creditsCompleted > 0 && (
                      <span className="font-mono font-semibold text-white">
                        {data.academic.creditsCompleted}/{data.academic.creditsTotal} cr
                      </span>
                    )}
                  </div>
                </section>
              )}

              {/* Quick Summary Grid: GPA & Financial Status */}
              <section className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab("notas")}
                  className="rounded-2xl border border-zinc-200/70 bg-white p-3.5 text-left shadow-[0_1px_3px_rgba(0,0,0,0.03)] transition-colors hover:border-blue-500/30 dark:border-white/10 dark:bg-[#1C1C1E]"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                      Índice Acum.
                    </span>
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-500/10 text-[#0055A5] dark:bg-blue-500/20 dark:text-blue-400">
                      <Award className="h-3.5 w-3.5" />
                    </div>
                  </div>
                  <div className="mt-2 flex items-baseline gap-1">
                    <span className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-white">
                      {data.academic.gpa > 0 ? data.academic.gpa.toFixed(2) : "—"}
                    </span>
                    <span className="text-xs text-zinc-400">/ {data.academic.maxGpa.toFixed(1)}</span>
                  </div>
                  <p className="mt-1 truncate text-[11px] font-medium text-[#0055A5] dark:text-blue-400">
                    {data.academic.creditsCompleted > 0
                      ? `${data.academic.creditsCompleted} cr aprobados`
                      : data.academic.gpa > 0
                        ? data.academic.honorsLabel
                        : "Sincroniza Notas"}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setShowFinanceModal(true)}
                  className="rounded-2xl border border-zinc-200/70 bg-white p-3.5 text-left shadow-[0_1px_3px_rgba(0,0,0,0.03)] transition-colors hover:border-blue-500/30 dark:border-white/10 dark:bg-[#1C1C1E]"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                      Finanzas
                    </span>
                    <div
                      className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                        data.financial.status === "vencido"
                          ? "bg-rose-500/12 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400"
                          : data.financial.status === "pendiente"
                            ? "bg-amber-500/12 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400"
                            : "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400"
                      }`}
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-1.5">
                    {data.financial.status === "al_dia" ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                    ) : (
                      <AlertTriangle
                        className={`h-4 w-4 shrink-0 ${
                          data.financial.status === "vencido" ? "text-rose-500" : "text-amber-500"
                        }`}
                      />
                    )}
                    <span className="truncate text-base font-bold text-zinc-900 dark:text-white">
                      {data.financial.balanceDop > 0
                        ? formatDop(data.financial.balanceDop)
                        : data.financial.statusLabel}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-1">
                    <p
                      className={`truncate text-[11px] font-medium ${
                        data.financial.status === "vencido"
                          ? "text-rose-600 dark:text-rose-400"
                          : data.financial.status === "pendiente"
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-zinc-500 dark:text-zinc-400"
                      }`}
                    >
                      {data.financial.balanceDop > 0
                        ? `${data.financial.statusLabel} · Ver detalle`
                        : data.financial.lastPaymentLabel ?? "Ver detalle"}
                    </p>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  </div>
                </button>
              </section>

              {/* Active Courses Section */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-sm font-bold tracking-tight text-zinc-900 dark:text-white">
                    Materias Activas
                  </h2>
                  <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    {data.courses.length > 0
                      ? `${data.courses.length} materias · ${totalCredits} cr`
                      : "Sin horario cargado"}
                  </span>
                </div>

                {data.courses.length > 0 ? (
                  <div className="space-y-2.5">
                    {data.courses.map((course) => {
                      const style = ACCENT_STYLES[course.accent];
                      const courseAssignments = course.assignments ?? [];
                      const nextAsg = courseAssignments[0];
                      const courseConferences = course.conferences ?? [];
                      const nextConf = courseConferences[0];
                      return (
                        <button
                          key={course.id}
                          type="button"
                          onClick={() => setSelectedCourse(course)}
                          className="relative block w-full overflow-hidden rounded-2xl border border-zinc-200/70 bg-white p-3.5 pl-4 text-left shadow-[0_1px_3px_rgba(0,0,0,0.03)] transition-all active:scale-[0.99] hover:border-blue-500/30 dark:border-white/10 dark:bg-[#1C1C1E]"
                        >
                          <div
                            className={`absolute bottom-3 left-0 top-3 w-1 rounded-r-full ${style.bar}`}
                          />
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold ${style.badge}`}
                                >
                                  {course.code}
                                </span>
                                <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                                  {course.section}
                                </span>
                              </div>
                              <h3 className="mt-1 text-sm font-semibold leading-snug text-zinc-900 dark:text-zinc-50">
                                {course.name}
                              </h3>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-600 dark:bg-white/10 dark:text-zinc-300">
                                {course.credits} cr
                              </span>
                              <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                            </div>
                          </div>

                          <div className="mt-2.5 space-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                            {course.schedule && (
                              <div className="flex items-center gap-1.5">
                                <Clock className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                                <span className="truncate">{course.schedule}</span>
                              </div>
                            )}
                            {course.room && (
                              <div className="flex items-center justify-between gap-2">
                                <span className="flex items-center gap-1.5 truncate">
                                  <MapPin className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                                  <span className="truncate">{course.room}</span>
                                </span>
                                <span className="shrink-0 rounded-md bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-white/8 dark:text-zinc-300">
                                  {course.modality}
                                </span>
                              </div>
                            )}
                            <div className="flex items-center justify-between gap-2">
                              <span className="flex items-center gap-1.5 truncate">
                                <User className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                                <span className="truncate">{course.professor}</span>
                              </span>
                              {!course.room && (
                                <span className="shrink-0 rounded-md bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-white/8 dark:text-zinc-300">
                                  {course.modality}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Conference Alert Strip inside Course Card */}
                          {nextConf && (
                            <div
                              className={`mt-2.5 flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[11px] ${
                                nextConf.status === "hoy"
                                  ? "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                                  : "bg-blue-500/10 text-[#0055A5] dark:bg-blue-500/15 dark:text-blue-300"
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                <Video className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate font-medium">{nextConf.title}</span>
                              </span>
                              <span className="shrink-0 font-semibold">
                                {nextConf.countdownLabel}
                              </span>
                            </div>
                          )}

                          {/* Assignment Alert Strip inside Course Card */}
                          {nextAsg && (
                            <div
                              className={`mt-2.5 flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[11px] ${
                                nextAsg.status === "hoy"
                                  ? "bg-rose-500/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                                  : nextAsg.status === "proxima"
                                    ? "bg-amber-500/10 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                                    : "bg-zinc-100 text-zinc-600 dark:bg-white/8 dark:text-zinc-300"
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                <ClipboardList className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate font-medium">
                                  {nextAsg.title}
                                  {courseAssignments.length > 1
                                    ? ` (+${courseAssignments.length - 1})`
                                    : ""}
                                </span>
                              </span>
                              <span className="shrink-0 font-semibold">
                                {nextAsg.countdownLabel}
                              </span>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-dashed border-zinc-300 bg-white/70 p-4 text-center dark:border-white/15 dark:bg-[#1C1C1E]/70">
                    <BookOpen className="mx-auto h-6 w-6 text-zinc-400" />
                    <p className="mt-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                      El perfil base no incluye el detalle de asignaturas
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                      Sincroniza desde la extensión de Chrome para cargar tus materias y
                      asignaciones.
                    </p>
                  </div>
                )}
              </section>

              {data.debug.fetchedAt && (
                <p className="pb-1 text-center text-[11px] text-zinc-400 dark:text-zinc-500">
                  {formatRelativeSync(data.debug.fetchedAt)} ·{" "}
                  {data.mode === "live" ? "Guardado localmente para modo offline" : "Modo Demo"}
                </p>
              )}
            </>
          )}

          {/* TAB 2: HORARIO */}
          {activeTab === "horario" && (
            <section className="space-y-4">
              <div className="px-1">
                <h2 className="text-lg font-bold tracking-tight text-zinc-900 dark:text-white">
                  Horario Semanal
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">{data.student.term}</p>
              </div>

              {data.debug.scheduleNotice && (
                <div className="rounded-2xl border border-amber-200/80 bg-amber-50/90 p-3.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                  <p className="font-semibold">Aviso del portal de horarios</p>
                  <p className="mt-0.5 leading-relaxed opacity-90">{data.debug.scheduleNotice}</p>
                </div>
              )}

              {/* Day segmented pills */}
              <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                {DAYS.map((day) => {
                  const hasClasses = data.courses.some((c) => c.days.includes(day.key));
                  const isActive = selectedDay === day.key;
                  return (
                    <button
                      key={day.key}
                      type="button"
                      onClick={() => setSelectedDay(day.key)}
                      className={`flex min-w-[54px] flex-col items-center rounded-2xl px-3 py-2.5 text-xs font-semibold transition-all ${
                        isActive
                          ? "bg-[#0055A5] text-white shadow-sm dark:bg-[#0A84FF]"
                          : "border border-zinc-200/70 bg-white text-zinc-600 dark:border-white/10 dark:bg-[#1C1C1E] dark:text-zinc-300"
                      }`}
                    >
                      <span>{day.label}</span>
                      <span
                        className={`mt-1.5 h-1.5 w-1.5 rounded-full ${
                          hasClasses
                            ? isActive
                              ? "bg-white"
                              : "bg-[#0055A5] dark:bg-blue-400"
                            : "bg-transparent"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>

              {/* Selected Day Classes */}
              <div className="space-y-2.5">
                <p className="px-1 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  {DAYS.find((d) => d.key === selectedDay)?.full}
                </p>

                {coursesForSelectedDay.length > 0 ? (
                  coursesForSelectedDay.map((course) => {
                    const style = ACCENT_STYLES[course.accent];
                    return (
                      <div
                        key={`${selectedDay}-${course.id}`}
                        className="flex gap-3 rounded-2xl border border-zinc-200/70 bg-white p-3.5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] dark:border-white/10 dark:bg-[#1C1C1E]"
                      >
                        <div className="flex w-14 shrink-0 flex-col items-center justify-center border-r border-zinc-100 pr-3 font-mono text-xs dark:border-white/10">
                          <span className="font-bold text-zinc-900 dark:text-white">
                            {course.startTime}
                          </span>
                          <span className="my-0.5 text-[10px] text-zinc-400">a</span>
                          <span className="text-zinc-500 dark:text-zinc-400">{course.endTime}</span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold ${style.badge}`}
                            >
                              {course.code}
                            </span>
                            <span className="text-[10px] font-medium text-zinc-400">
                              {course.modality}
                            </span>
                          </div>
                          <h3 className="mt-1 text-sm font-semibold text-zinc-900 dark:text-white">
                            {course.name}
                          </h3>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                            <span className="flex items-center gap-1">
                              <MapPin className="h-3 w-3" />
                              {course.room}
                            </span>
                            <span className="flex items-center gap-1 truncate">
                              <User className="h-3 w-3" />
                              {course.professor}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="rounded-2xl border border-zinc-200/70 bg-white p-8 text-center dark:border-white/10 dark:bg-[#1C1C1E]">
                    <CalendarDays className="mx-auto h-7 w-7 text-zinc-300 dark:text-zinc-600" />
                    <p className="mt-2 text-sm font-semibold text-zinc-700 dark:text-zinc-200">
                      Día libre de clases
                    </p>
                    <p className="mt-1 text-xs text-zinc-400">
                      No tienes asignaturas programadas para este día.
                    </p>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* TAB 3: NOTAS */}
          {activeTab === "notas" && (
            <section className="space-y-4">
              <div className="px-1">
                <h2 className="text-lg font-bold tracking-tight text-zinc-900 dark:text-white">
                  Calificaciones y Récord
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Resumen académico del período actual
                </p>
              </div>

              {/* Academic Progress Card */}
              <div className="rounded-2xl border border-zinc-200/70 bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)] dark:border-white/10 dark:bg-[#1C1C1E]">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">Índice Acumulado</p>
                    <div className="mt-0.5 flex items-baseline gap-1.5">
                      <span className="text-3xl font-bold tracking-tight text-zinc-900 dark:text-white">
                        {data.academic.gpa > 0 ? data.academic.gpa.toFixed(2) : "—"}
                      </span>
                      <span className="text-xs text-zinc-400">/ 4.00</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="inline-block rounded-full bg-blue-500/10 px-2.5 py-1 text-[11px] font-semibold text-[#0055A5] dark:bg-blue-500/20 dark:text-blue-300">
                      {data.academic.honorsLabel}
                    </span>
                    {data.academic.termAverage > 0 && (
                      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                        Prom. {data.academic.termAverage.toFixed(1)} / 100
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-4">
                  <div className="mb-1.5 flex items-center justify-between text-[11px]">
                    <span className="font-medium text-zinc-500 dark:text-zinc-400">
                      Progreso del pensum
                    </span>
                    <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-200">
                      {data.academic.creditsCompleted} / {data.academic.creditsTotal} cr
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#0055A5] to-[#0A84FF]"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (data.academic.creditsCompleted / Math.max(1, data.academic.creditsTotal)) *
                              100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Grades Breakdown Grouped by Cuatrimestre */}
              {gradeGroups.length > 0 ? (
                <div className="space-y-4">
                  {/* Cuatrimestre Filter Pills (with wheel scroll, auto-center & arrows) */}
                  {gradeGroups.length > 1 && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => scrollGradePills(-150)}
                        aria-label="Desplazar cuatrimestres a la izquierda"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-zinc-200/70 bg-white text-zinc-500 transition-colors hover:text-zinc-900 dark:border-white/10 dark:bg-[#1C1C1E] dark:text-zinc-400 dark:hover:text-white"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>

                      <div
                        ref={gradePillsRef}
                        onWheel={(e) => {
                          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                            e.currentTarget.scrollLeft += e.deltaY;
                          }
                        }}
                        className="no-scrollbar flex flex-1 gap-1.5 overflow-x-auto scroll-smooth py-0.5"
                      >
                        <button
                          type="button"
                          onClick={(e) => selectGradePeriod("Recientes", e.currentTarget)}
                          className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                            selectedGradePeriod === "Recientes"
                              ? "bg-[#0055A5] text-white dark:bg-[#0A84FF]"
                              : "border border-zinc-200/70 bg-white text-zinc-600 dark:border-white/10 dark:bg-[#1C1C1E] dark:text-zinc-300"
                          }`}
                        >
                          Últimos 2
                        </button>
                        {data.pendingCourses && data.pendingCourses.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => selectGradePeriod("Pendientes", e.currentTarget)}
                            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                              selectedGradePeriod === "Pendientes"
                                ? "bg-amber-500 text-white"
                                : "border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                            }`}
                          >
                            Por cursar ({data.pendingCourses.length})
                          </button>
                        )}
                        {gradeGroups.map((group) => {
                          const isSelected = selectedGradePeriod === group.periodKey;
                          return (
                            <button
                              key={group.periodKey}
                              type="button"
                              onClick={(e) => selectGradePeriod(group.periodKey, e.currentTarget)}
                              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                                isSelected
                                  ? "bg-[#0055A5] text-white dark:bg-[#0A84FF]"
                                  : "border border-zinc-200/70 bg-white text-zinc-600 dark:border-white/10 dark:bg-[#1C1C1E] dark:text-zinc-300"
                              }`}
                            >
                              {group.periodKey}
                            </button>
                          );
                        })}
                        {gradeGroups.length > 2 && (
                          <button
                            type="button"
                            onClick={(e) => selectGradePeriod("Todos", e.currentTarget)}
                            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                              selectedGradePeriod === "Todos"
                                ? "bg-[#0055A5] text-white dark:bg-[#0A84FF]"
                                : "border border-zinc-200/70 bg-white text-zinc-600 dark:border-white/10 dark:bg-[#1C1C1E] dark:text-zinc-300"
                            }`}
                          >
                            Todos ({data.grades.length})
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => scrollGradePills(150)}
                        aria-label="Desplazar cuatrimestres a la derecha"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-zinc-200/70 bg-white text-zinc-500 transition-colors hover:text-zinc-900 dark:border-white/10 dark:bg-[#1C1C1E] dark:text-zinc-400 dark:hover:text-white"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Pending Pensum Courses View ("Por cursar") */}
                  {selectedGradePeriod === "Pendientes" &&
                    data.pendingCourses &&
                    data.pendingCourses.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between px-1">
                          <span className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                            Asignaturas Sin Cursar
                          </span>
                          <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                            {data.pendingCourses.length} mat ·{" "}
                            {data.pendingCourses.reduce((s, p) => s + p.credits, 0)} cr restantes
                          </span>
                        </div>
                        <div className="space-y-2">
                          {data.pendingCourses.map((pc) => (
                            <div
                              key={pc.code}
                              className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200/70 bg-white p-3.5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] dark:border-white/10 dark:bg-[#1C1C1E]"
                            >
                              <div className="min-w-0">
                                <span className="font-mono text-[11px] font-semibold text-zinc-400">
                                  {pc.code}
                                </span>
                                <h3 className="mt-0.5 text-sm font-semibold text-zinc-900 dark:text-white">
                                  {pc.name}
                                </h3>
                              </div>
                              <span className="shrink-0 rounded-full bg-amber-500/12 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                                {pc.credits} cr
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* Grouped Sections by Cuatrimestre */}
                  {selectedGradePeriod !== "Pendientes" &&
                    visibleGradeGroups.map((group) => (
                    <div key={group.periodKey} className="space-y-2">
                      <div className="flex items-center justify-between px-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-200">
                            {group.displayLabel}
                          </span>
                          {group.displayLabel !== group.periodKey && (
                            <span className="rounded bg-zinc-200/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-600 dark:bg-white/10 dark:text-zinc-300">
                              {group.periodKey}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                          {group.items.length} mat · {group.totalCredits} cr
                        </span>
                      </div>

                      <div className="space-y-2">
                        {group.items.map((grade, idx) => {
                          const lit = grade.literal.toUpperCase();
                          const isInProgress = grade.status === "en_curso";
                          const hasBreakdown =
                            grade.parcial1 !== null ||
                            grade.practicas !== null ||
                            grade.examenFinal !== null;

                          const badgeStyle = isInProgress
                            ? "bg-amber-500/12 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300"
                            : lit === "A"
                              ? "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                              : lit === "B"
                                ? "bg-blue-500/12 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300"
                                : lit === "C"
                                  ? "bg-amber-500/12 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300"
                                  : "bg-rose-500/12 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300";

                          return (
                            <div
                              key={`${grade.courseCode}-${grade.period ?? idx}-${idx}`}
                              className="rounded-2xl border border-zinc-200/70 bg-white p-3.5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] dark:border-white/10 dark:bg-[#1C1C1E]"
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <span className="font-mono text-[11px] font-semibold text-zinc-400">
                                    {grade.courseCode} · {grade.credits} cr
                                    {grade.section ? ` · Sec. ${grade.section}` : ""}
                                  </span>
                                  <h3 className="mt-0.5 text-sm font-semibold text-zinc-900 dark:text-white">
                                    {grade.courseName}
                                  </h3>
                                </div>
                                <div className="flex shrink-0 flex-col items-end">
                                  <span
                                    className={`flex h-9 min-w-[36px] items-center justify-center rounded-xl px-2 text-sm font-bold ${badgeStyle}`}
                                  >
                                    {grade.literal}
                                  </span>
                                  {grade.total !== null && (
                                    <span className="mt-1 font-mono text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                                      {grade.total}/100
                                    </span>
                                  )}
                                </div>
                              </div>

                              {hasBreakdown && (
                                <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-zinc-50 p-2 text-center dark:bg-black/40">
                                  <div>
                                    <p className="text-[10px] text-zinc-400">Parcial (30)</p>
                                    <p className="font-mono text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                                      {grade.parcial1 ?? "—"}
                                    </p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] text-zinc-400">Práct. (20)</p>
                                    <p className="font-mono text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                                      {grade.practicas ?? "—"}
                                    </p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] text-zinc-400">Final (50)</p>
                                    <p className="font-mono text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                                      {grade.examenFinal ?? "—"}
                                    </p>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}

                  {/* Expand / Collapse Older Cuatrimestres Button */}
                  {selectedGradePeriod === "Recientes" && gradeGroups.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setSelectedGradePeriod("Todos")}
                      className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-zinc-200/80 bg-white px-4 py-3 text-xs font-semibold text-zinc-600 transition-colors hover:border-[#0055A5]/40 hover:text-[#0055A5] dark:border-white/10 dark:bg-[#1C1C1E] dark:text-zinc-300 dark:hover:text-blue-400"
                    >
                      <ChevronDown className="h-4 w-4" />
                      Ver historial anterior (+{gradeGroups.length - 2} cuatrimestres)
                    </button>
                  )}
                  {selectedGradePeriod === "Todos" && gradeGroups.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setSelectedGradePeriod("Recientes")}
                      className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-zinc-200/80 bg-white px-4 py-3 text-xs font-semibold text-zinc-500 transition-colors hover:text-zinc-900 dark:border-white/10 dark:bg-[#1C1C1E] dark:text-zinc-400 dark:hover:text-white"
                    >
                      Mostrar solo los últimos 2 cuatrimestres
                    </button>
                  )}
                </div>
              ) : (
                <div className="rounded-2xl border border-zinc-200/70 bg-white p-8 text-center dark:border-white/10 dark:bg-[#1C1C1E]">
                  <Award className="mx-auto h-7 w-7 text-zinc-300 dark:text-zinc-600" />
                  <p className="mt-2 text-sm font-semibold text-zinc-700 dark:text-zinc-200">
                    Calificaciones no cargadas aún
                  </p>
                  <p className="mt-1 text-xs text-zinc-400">
                    Conecta el endpoint de calificaciones descubierto en Mapeo Técnico para ver tus
                    notas en vivo.
                  </p>
                </div>
              )}
            </section>
          )}

          {/* TAB 4: PERFIL / CONFIG */}
          {activeTab === "perfil" && (
            <section className="space-y-4">
              {/* Student Profile Card */}
              <div className="rounded-2xl border border-zinc-200/70 bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)] dark:border-white/10 dark:bg-[#1C1C1E]">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#0055A5] to-[#0A84FF] text-lg font-bold text-white shadow-sm">
                    {data.student.avatarInitials}
                  </div>
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-bold text-zinc-900 dark:text-white">
                      {data.student.fullName}
                    </h2>
                    <p className="font-mono text-xs font-medium text-[#0055A5] dark:text-blue-400">
                      {data.student.matricula}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
                      {data.student.career}
                    </p>
                  </div>
                </div>

                <div className="mt-4 divide-y divide-zinc-100 rounded-xl bg-zinc-50/80 text-xs dark:divide-white/5 dark:bg-black/40">
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="text-zinc-500 dark:text-zinc-400">Recinto</span>
                    <span className="font-medium text-zinc-800 dark:text-zinc-200">
                      {data.student.campus}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="text-zinc-500 dark:text-zinc-400">Estado</span>
                    <span className="font-medium text-emerald-600 dark:text-emerald-400">
                      {data.student.status}
                    </span>
                  </div>
                  {data.student.email && (
                    <div className="flex items-center justify-between px-3 py-2">
                      <span className="text-zinc-500 dark:text-zinc-400">Correo</span>
                      <span className="truncate font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                        {data.student.email}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* iOS Grouped Settings */}
              <div className="overflow-hidden rounded-2xl border border-zinc-200/70 bg-white divide-y divide-zinc-100 dark:divide-white/10 dark:border-white/10 dark:bg-[#1C1C1E]">
                {/* Mobile Bookmarklet Sync */}
                <button
                  type="button"
                  onClick={() => setShowBookmarkletModal(true)}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-zinc-50 dark:hover:bg-white/5"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0055A5]/15 text-[#0055A5] dark:bg-blue-500/20 dark:text-blue-400">
                      <Bookmark className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-zinc-900 dark:text-white">
                        Sincronizar desde celular (Bookmarklet)
                      </p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Sin PC ni extensión · Safari iPhone / Chrome Android
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-400" />
                </button>

                {/* Theme Switch */}
                <button
                  type="button"
                  onClick={toggleDarkMode}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-zinc-50 dark:hover:bg-white/5"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400">
                      {darkMode ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
                    </div>
                    <div>
                      <p className="text-sm font-medium text-zinc-900 dark:text-white">
                        Apariencia
                      </p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {darkMode ? "Modo Oscuro activo" : "Modo Claro activo"}
                      </p>
                    </div>
                  </div>
                  <div
                    className={`flex h-6 w-11 items-center rounded-full p-0.5 transition-colors ${
                      darkMode ? "bg-[#0A84FF]" : "bg-zinc-300"
                    }`}
                  >
                    <div
                      className={`h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                        darkMode ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </div>
                </button>

                {/* Copy Sync Code for iPhone / Multi-device */}
                <button
                  type="button"
                  onClick={() => void handleCopySyncToken()}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-zinc-50 dark:hover:bg-white/5"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-500/12 text-[#0055A5] dark:text-blue-400">
                      <Link2 className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-zinc-900 dark:text-white">
                        ID vinculado (Matrícula)
                      </p>
                      <p className="font-mono text-[11px] font-semibold text-[#0055A5] dark:text-blue-400">
                        {syncToken || data.student.matricula.toUpperCase()}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 px-2 py-1 text-[11px] font-semibold text-zinc-600 dark:bg-white/10 dark:text-zinc-300">
                    {copiedToken ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                        Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copiar
                      </>
                    )}
                  </span>
                </button>

                {/* Switch Connection / Paste Cookie */}
                <button
                  type="button"
                  onClick={() => {
                    setErrorBanner(null);
                    setShowConnectModal(true);
                  }}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-zinc-50 dark:hover:bg-white/5"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0055A5]/12 text-[#0055A5] dark:text-blue-400">
                      <KeyRound className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-zinc-900 dark:text-white">
                        Cambiar código o modo Demo
                      </p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Modo actual: {data.mode === "live" ? "En vivo (OYMAS)" : "Demo simulado"}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-400" />
                </button>

                {/* Toggle Technical Mapping inside Profile */}
                <button
                  type="button"
                  onClick={() => setDebugOpen((prev) => !prev)}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-zinc-50 dark:hover:bg-white/5"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                      <Terminal className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-zinc-900 dark:text-white">
                        Mapeo Técnico (Debug)
                      </p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {data.debug.phpLinksCount} rutas .php · {data.debug.totalLinksCount} enlaces
                      </p>
                    </div>
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 text-zinc-400 transition-transform ${
                      debugOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {/* Download Android APK inside Profile */}
                {!hasNativeAndroidSync && (
                  <a
                    href="/downloads/oym-mobile.apk"
                    download="OYM-Mobile.apk"
                    className="flex w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-zinc-50 dark:hover:bg-white/5"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                        <Download className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-zinc-900 dark:text-white">
                          Descargar App Android (.apk)
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          Login directo O&amp;M sin extensión · 4.3 MB
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-zinc-400" />
                  </a>
                )}

                {/* Open original portal */}
                <a
                  href="https://lms2.oymas.edu.do/profile.php"
                  target="_blank"
                  rel="noreferrer"
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-zinc-50 dark:hover:bg-white/5"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-zinc-500/10 text-zinc-600 dark:text-zinc-300">
                      <ExternalLink className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-zinc-900 dark:text-white">
                        Abrir portal web original
                      </p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        lms2.oymas.edu.do/profile.php
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-400" />
                </a>
              </div>

              {/* Technical Debug Panel inside Profile (when toggled) */}
              {debugOpen && (
                <div className="space-y-3.5 rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)] dark:border-white/10 dark:bg-[#1C1C1E]">
                  {data.debug.warnings.length > 0 && (
                    <div className="space-y-1 rounded-xl bg-zinc-50 p-2.5 text-[11px] text-zinc-600 dark:bg-black/40 dark:text-zinc-400">
                      {data.debug.warnings.map((w, idx) => (
                        <p key={idx} className="leading-relaxed">
                          • {w}
                        </p>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      <Code2 className="h-3.5 w-3.5" />
                      Enlaces del portal
                    </span>
                    <div className="inline-flex rounded-lg bg-zinc-100 p-0.5 text-[11px] dark:bg-black/50">
                      <button
                        type="button"
                        onClick={() => setOnlyPhpLinks(true)}
                        className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                          onlyPhpLinks
                            ? "bg-white text-zinc-900 shadow-xs dark:bg-[#2C2C2E] dark:text-white"
                            : "text-zinc-500"
                        }`}
                      >
                        Solo .php ({data.debug.phpLinksCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => setOnlyPhpLinks(false)}
                        className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                          !onlyPhpLinks
                            ? "bg-white text-zinc-900 shadow-xs dark:bg-[#2C2C2E] dark:text-white"
                            : "text-zinc-500"
                        }`}
                      >
                        Todos ({data.debug.totalLinksCount})
                      </button>
                    </div>
                  </div>

                  {filteredLinks.length > 0 && (
                    <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
                      {filteredLinks.map((link, idx) => (
                        <div
                          key={`${link.href}-${idx}`}
                          className="flex items-center justify-between gap-2 rounded-xl border border-zinc-100 bg-zinc-50/70 px-3 py-2 dark:border-white/5 dark:bg-black/35"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-medium text-zinc-800 dark:text-zinc-200">
                                {link.text}
                              </span>
                              <span className="shrink-0 rounded bg-zinc-200/80 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-zinc-600 dark:bg-white/10 dark:text-zinc-300">
                                {CATEGORY_LABELS[link.category]}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate font-mono text-[11px] text-[#0055A5] dark:text-blue-400">
                              {link.href}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleCopyHref(link.href)}
                            title="Copiar href"
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-zinc-500 shadow-xs hover:text-zinc-900 dark:bg-[#2C2C2E] dark:text-zinc-300"
                          >
                            {copiedHref === link.href ? (
                              <Check className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {Object.keys(data.debug.detectedFields).length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                        Campos detectados en DOM
                      </span>
                      <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-100 bg-zinc-50/60 dark:divide-white/5 dark:border-white/5 dark:bg-black/35">
                        {Object.entries(data.debug.detectedFields).map(([k, v]) => (
                          <div
                            key={k}
                            className="flex items-start justify-between gap-3 px-3 py-1.5 text-[11px]"
                          >
                            <span className="shrink-0 font-medium text-zinc-500 dark:text-zinc-400">
                              {k}
                            </span>
                            <span className="truncate text-right font-mono text-zinc-800 dark:text-zinc-200">
                              {v}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Disconnect button */}
              <button
                type="button"
                onClick={handleDisconnect}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-red-200/80 bg-white px-4 py-3.5 text-sm font-semibold text-red-600 shadow-xs transition-colors hover:bg-red-50 dark:border-red-500/20 dark:bg-[#1C1C1E] dark:text-red-400 dark:hover:bg-red-500/10"
              >
                {data.mode === "live" ? (
                  <WifiOff className="h-4 w-4" />
                ) : (
                  <LogOut className="h-4 w-4" />
                )}
                Cerrar sesión y volver al inicio
              </button>
            </section>
          )}
        </main>

        {/* Bottom iOS Tab Bar */}
        <nav
          aria-label="Navegación principal"
          className="fixed bottom-0 left-1/2 z-30 w-full max-w-[440px] -translate-x-1/2 border-t border-zinc-200/80 bg-white/85 px-2 pb-5 pt-2 backdrop-blur-xl dark:border-white/10 dark:bg-[#1C1C1E]/85 sm:absolute sm:rounded-b-[40px]"
        >
          <div className="grid grid-cols-4 gap-1">
            {(
              [
                { id: "inicio", label: "Inicio", icon: Home },
                { id: "horario", label: "Horario", icon: CalendarDays },
                { id: "notas", label: "Notas", icon: Award },
                { id: "perfil", label: "Perfil", icon: UserCog },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const isActive = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`flex flex-col items-center justify-center gap-1 rounded-xl py-1 transition-colors ${
                    isActive
                      ? "text-[#0055A5] dark:text-[#0A84FF]"
                      : "text-zinc-400 hover:text-zinc-600 dark:text-zinc-500 dark:hover:text-zinc-300"
                  }`}
                >
                  <Icon className="h-5 w-5" strokeWidth={isActive ? 2.3 : 1.9} />
                  <span className="text-[10px] font-semibold tracking-tight">{label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Bookmarklet Setup Sheet Modal */}
        {renderBookmarkletModal()}

        {/* Conferences / Meetings Sheet Modal */}
        {showConferencesModal && (
          <div
            onClick={() => setShowConferencesModal(false)}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 backdrop-blur-xs sm:items-center"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[84dvh] w-full max-w-[420px] flex-col rounded-3xl bg-[#F2F2F7] p-5 shadow-2xl dark:bg-[#141416]"
            >
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                    Videoconferencias
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Reuniones y encuentros virtuales programados
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowConferencesModal(false)}
                  aria-label="Cerrar videoconferencias"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-200/80 text-zinc-600 dark:bg-white/10 dark:text-zinc-300"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto pr-0.5">
                {data.conferences && data.conferences.length > 0 ? (
                  data.conferences.map((conf) => (
                    <div
                      key={conf.id}
                      className="rounded-2xl border border-zinc-200/70 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-[#1C1C1E]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="truncate text-[11px] font-semibold text-[#0055A5] dark:text-blue-400">
                          {conf.courseName}
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            conf.status === "hoy"
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : conf.status === "proxima"
                                ? "bg-blue-500/12 text-blue-700 dark:text-blue-300"
                                : "bg-zinc-200 text-zinc-600 dark:bg-white/10 dark:text-zinc-300"
                          }`}
                        >
                          {conf.countdownLabel}
                        </span>
                      </div>

                      <h4 className="mt-1 text-sm font-bold leading-snug text-zinc-900 dark:text-white">
                        {conf.title}
                      </h4>

                      <div className="mt-2 space-y-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                        {conf.professor && (
                          <p className="flex items-center gap-1.5 truncate">
                            <User className="h-3 w-3 shrink-0" />
                            <span className="truncate">
                              {conf.professor}
                              {conf.section ? ` · Sec. ${conf.section}` : ""}
                            </span>
                          </p>
                        )}
                        <p className="flex items-center gap-1.5 font-mono">
                          <Clock className="h-3 w-3 shrink-0" />
                          <span>
                            {conf.dateRaw}
                            {conf.timeFormatted ? ` · ${conf.timeFormatted}` : ""}
                            {conf.duration ? ` · ${conf.duration}` : ""}
                          </span>
                        </p>
                      </div>

                      <a
                        href={conf.joinUrl}
                        target="_blank"
                        rel="noreferrer"
                        className={`mt-3 flex w-full items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-bold text-white transition-all active:scale-[0.98] ${
                          conf.status === "hoy"
                            ? "bg-emerald-600 hover:bg-emerald-700"
                            : "bg-[#0055A5] hover:bg-[#004486] dark:bg-[#0A84FF] dark:hover:bg-blue-500"
                        }`}
                      >
                        <Video className="h-3.5 w-3.5" />
                        Ir a la conferencia
                      </a>
                    </div>
                  ))
                ) : (
                  <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 text-center dark:border-white/10 dark:bg-[#1C1C1E]">
                    <Video className="mx-auto h-7 w-7 text-zinc-300 dark:text-zinc-600" />
                    <p className="mt-2 text-sm font-semibold text-zinc-700 dark:text-zinc-200">
                      Sin videoconferencias programadas
                    </p>
                    <p className="mt-1 text-xs text-zinc-400">
                      Sincroniza con tu favorito Sync O&amp;M para consultar /conferencia/.
                    </p>
                  </div>
                )}
              </div>

              <a
                href="https://lms2.oymas.edu.do/conferencia/"
                target="_blank"
                rel="noreferrer"
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-xs font-semibold text-zinc-700 dark:border-white/10 dark:bg-[#1C1C1E] dark:text-zinc-200"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Abrir Videoconferencias en O&amp;M+
              </a>
            </div>
          </div>
        )}

        {/* Announcements Sheet Modal */}
        {showAnnouncementsModal && (
          <div
            onClick={() => setShowAnnouncementsModal(false)}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 backdrop-blur-xs sm:items-center"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[82dvh] w-full max-w-[420px] flex-col rounded-3xl bg-[#F2F2F7] p-5 shadow-2xl dark:bg-[#141416]"
            >
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                    Anuncios O&amp;M
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Avisos recientes del portal académico
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAnnouncementsModal(false)}
                  aria-label="Cerrar anuncios"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-200/80 text-zinc-600 dark:bg-white/10 dark:text-zinc-300"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 space-y-2.5 overflow-y-auto pr-0.5">
                {data.announcements && data.announcements.length > 0 ? (
                  data.announcements.map((ann) => (
                    <div
                      key={ann.id}
                      className="rounded-2xl border border-zinc-200/70 bg-white p-3.5 dark:border-white/10 dark:bg-[#1C1C1E]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-sm font-semibold leading-snug text-zinc-900 dark:text-white">
                          {ann.title}
                        </h4>
                        {ann.dateLabel && (
                          <span className="shrink-0 rounded-md bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 dark:bg-white/10 dark:text-zinc-300">
                            {ann.dateLabel}
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                        {ann.body}
                      </p>
                    </div>
                  ))
                ) : (
                  <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 text-center dark:border-white/10 dark:bg-[#1C1C1E]">
                    <Bell className="mx-auto h-7 w-7 text-zinc-300 dark:text-zinc-600" />
                    <p className="mt-2 text-sm font-semibold text-zinc-700 dark:text-zinc-200">
                      Sin anuncios nuevos
                    </p>
                    <p className="mt-1 text-xs text-zinc-400">
                      Sincroniza desde Chrome para revisar los avisos de /anuncio.php.
                    </p>
                  </div>
                )}
              </div>

              <a
                href="https://lms2.oymas.edu.do/anuncio.php"
                target="_blank"
                rel="noreferrer"
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#0055A5] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#004486] dark:bg-[#0A84FF] dark:hover:bg-blue-500"
              >
                <ExternalLink className="h-4 w-4" />
                Ver todos en O&amp;M+
              </a>
            </div>
          </div>
        )}

        {/* Course & Assignments Detail Sheet Modal */}
        {selectedCourse && (
          <div
            onClick={() => setSelectedCourse(null)}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 backdrop-blur-xs sm:items-center"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[82dvh] w-full max-w-[420px] flex-col rounded-3xl bg-[#F2F2F7] p-5 shadow-2xl dark:bg-[#141416]"
            >
              <div className="mb-4 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        ACCENT_STYLES[selectedCourse.accent].badge
                      }`}
                    >
                      {selectedCourse.code}
                    </span>
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {selectedCourse.section} · {selectedCourse.credits} cr
                    </span>
                  </div>
                  <h3 className="mt-1 text-base font-bold leading-snug text-zinc-900 dark:text-white">
                    {selectedCourse.name}
                  </h3>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    {selectedCourse.professor}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedCourse(null)}
                  aria-label="Cerrar detalle de materia"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-200/80 text-zinc-600 dark:bg-white/10 dark:text-zinc-300"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto pr-0.5">
                {/* Course Conferences (with 1-tap Join button) */}
                {selectedCourse.conferences && selectedCourse.conferences.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                        Videoconferencias
                      </span>
                      <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        {selectedCourse.conferences.length} programada(s)
                      </span>
                    </div>
                    {selectedCourse.conferences.map((conf) => (
                      <div
                        key={conf.id}
                        className="rounded-2xl border border-emerald-500/25 bg-white p-3.5 dark:bg-[#1C1C1E]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="text-sm font-semibold leading-snug text-zinc-900 dark:text-white">
                            {conf.title}
                          </h4>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              conf.status === "hoy"
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                : "bg-blue-500/12 text-blue-700 dark:text-blue-300"
                            }`}
                          >
                            {conf.countdownLabel}
                          </span>
                        </div>
                        <p className="mt-1.5 flex items-center gap-1 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                          <Clock className="h-3 w-3" />
                          {conf.dateRaw}
                          {conf.timeFormatted ? ` · ${conf.timeFormatted}` : ""}
                          {conf.duration ? ` · ${conf.duration}` : ""}
                        </p>
                        <a
                          href={conf.joinUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                        >
                          <Video className="h-3.5 w-3.5" />
                          Ir a la conferencia
                        </a>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    Asignaciones
                  </span>
                  <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    {selectedCourse.assignments?.length ?? 0} registradas
                  </span>
                </div>

                {selectedCourse.assignments && selectedCourse.assignments.length > 0 ? (
                  selectedCourse.assignments.map((asg) => (
                    <div
                      key={asg.id}
                      className="rounded-2xl border border-zinc-200/70 bg-white p-3.5 dark:border-white/10 dark:bg-[#1C1C1E]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-sm font-semibold leading-snug text-zinc-900 dark:text-white">
                          {asg.title}
                        </h4>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            asg.status === "hoy"
                              ? "bg-rose-500/15 text-rose-600 dark:text-rose-300"
                              : asg.status === "proxima"
                                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                : "bg-zinc-200 text-zinc-600 dark:bg-white/10 dark:text-zinc-300"
                          }`}
                        >
                          {asg.countdownLabel}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                        <span className="flex items-center gap-1 font-mono">
                          <Clock className="h-3 w-3" />
                          Entrega: {asg.dueDateRaw || "Sin fecha"}
                        </span>
                        {asg.pointsLabel && <span>· {asg.pointsLabel}</span>}
                      </div>

                      {asg.description && (
                        <p className="mt-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                          {asg.description}
                        </p>
                      )}
                    </div>
                  ))
                ) : (
                  <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 text-center dark:border-white/10 dark:bg-[#1C1C1E]">
                    <ClipboardList className="mx-auto h-7 w-7 text-zinc-300 dark:text-zinc-600" />
                    <p className="mt-2 text-sm font-semibold text-zinc-700 dark:text-zinc-200">
                      Sin asignaciones pendientes
                    </p>
                    <p className="mt-1 text-xs text-zinc-400">
                      No aparecen tareas activas en assignment.php para esta materia.
                    </p>
                  </div>
                )}
              </div>

              <a
                href={selectedCourse.courseUrl || "https://lms2.oymas.edu.do/asignaturas.php"}
                target="_blank"
                rel="noreferrer"
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#0055A5] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#004486] dark:bg-[#0A84FF] dark:hover:bg-blue-500"
              >
                <ExternalLink className="h-4 w-4" />
                {selectedCourse.courseUrl
                  ? "Entrar al aula de esta materia"
                  : "Abrir Asignaturas en O&M+"}
              </a>
            </div>
          </div>
        )}

        {/* Finance Detail Sheet Modal */}
        {showFinanceModal && (
          <div
            onClick={() => setShowFinanceModal(false)}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 backdrop-blur-xs sm:items-center"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[82dvh] w-full max-w-[420px] flex-col rounded-3xl bg-[#F2F2F7] p-5 shadow-2xl dark:bg-[#141416]"
            >
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                    Estado de Cuenta y Pagos
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Desglose financiero · {data.student.matricula}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowFinanceModal(false)}
                  aria-label="Cerrar finanzas"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-200/80 text-zinc-600 dark:bg-white/10 dark:text-zinc-300"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Balance Hero inside Finance Sheet */}
              <div className="mb-4 rounded-2xl border border-zinc-200/70 bg-white p-4 dark:border-white/10 dark:bg-[#1C1C1E]">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">Balance total</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      data.financial.status === "vencido"
                        ? "bg-rose-500/15 text-rose-600 dark:text-rose-300"
                        : data.financial.status === "pendiente"
                          ? "bg-amber-500/15 text-amber-600 dark:text-amber-300"
                          : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                    }`}
                  >
                    {data.financial.statusLabel}
                  </span>
                </div>
                <p className="mt-1 font-mono text-2xl font-bold text-zinc-900 dark:text-white">
                  {formatDop(data.financial.balanceDop)}
                </p>
                {data.financial.items && data.financial.items.length > 0 && (
                  <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                    {data.financial.items.length} cargos registrados · Recargos totales:{" "}
                    {formatDop(
                      data.financial.items.reduce((s, i) => s + (i.surchargeDop ?? 0), 0)
                    )}
                  </p>
                )}
              </div>

              {/* Scrollable List of Charges */}
              <div className="flex-1 space-y-2 overflow-y-auto pr-0.5">
                {data.financial.items && data.financial.items.length > 0 ? (
                  data.financial.items.map((item, idx) => (
                    <div
                      key={`${item.title}-${item.dueDate ?? idx}-${idx}`}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200/70 bg-white p-3.5 dark:border-white/10 dark:bg-[#1C1C1E]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">
                            {item.title}
                          </p>
                          <span
                            className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                              item.hasSurcharge
                                ? "bg-rose-500/15 text-rose-600 dark:text-rose-300"
                                : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                            }`}
                          >
                            {item.hasSurcharge ? "Recargo" : "Vigente"}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                          {[
                            item.surchargeDop ? `Recargo: ${formatDop(item.surchargeDop)}` : null,
                            item.dueDate ? `Vence: ${item.dueDate}` : null,
                            item.period ? `Período ${item.period}` : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 font-mono text-sm font-bold ${
                          item.hasSurcharge
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-zinc-900 dark:text-zinc-100"
                        }`}
                      >
                        {formatDop(item.amountDop)}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 text-center dark:border-white/10 dark:bg-[#1C1C1E]">
                    <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-500" />
                    <p className="mt-2 text-sm font-semibold text-zinc-800 dark:text-zinc-100">
                      Sin pagos pendientes
                    </p>
                    <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                      {data.financial.nextDueDate || "Tu cuenta financiera está al día."}
                    </p>
                  </div>
                )}
              </div>

              <a
                href="https://lms2.oymas.edu.do/universidad/estado-financiero/"
                target="_blank"
                rel="noreferrer"
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#0055A5] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#004486] dark:bg-[#0A84FF] dark:hover:bg-blue-500"
              >
                <ExternalLink className="h-4 w-4" />
                Ir a pagar en el portal O&amp;M
              </a>
            </div>
          </div>
        )}

        {/* Connection Sheet Modal (when changing Cookie / Demo from Profile) */}
        {showConnectModal && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 backdrop-blur-xs sm:items-center">
            <div className="w-full max-w-[420px] rounded-3xl bg-[#F2F2F7] p-5 shadow-2xl dark:bg-[#141416]">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                    Cambiar conexión
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Conecta con cookie real o cambia a Modo Demo
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowConnectModal(false)}
                  aria-label="Cerrar modal"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-200/80 text-zinc-600 dark:bg-white/10 dark:text-zinc-300"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {renderConnectForm(true)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
