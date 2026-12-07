export type ConnectionMode = "live" | "demo";

export type DayKey = "Lun" | "Mar" | "Mie" | "Jue" | "Vie" | "Sab";

export type NavLinkCategory =
  | "horario"
  | "calificaciones"
  | "pagos"
  | "aulas"
  | "perfil"
  | "servicios"
  | "otro";

export interface PortalLink {
  text: string;
  href: string;
  resolvedUrl: string;
  isPhp: boolean;
  category: NavLinkCategory;
}

export interface StudentProfile {
  fullName: string;
  firstName: string;
  matricula: string;
  career: string;
  campus: string;
  term: string;
  status: string;
  email?: string;
  avatarInitials: string;
}

export interface AcademicSummary {
  gpa: number;
  maxGpa: number;
  termAverage: number;
  creditsCompleted: number;
  creditsTotal: number;
  honorsLabel: string;
  lastLevel?: string;
}

export interface FinancialItem {
  title: string;
  amountDop: number;
  surchargeDop?: number;
  dueDate?: string;
  period?: string;
  hasSurcharge?: boolean;
}

export interface FinancialSummary {
  status: "al_dia" | "pendiente" | "vencido";
  statusLabel: string;
  balanceDop: number;
  nextDueDate?: string;
  lastPaymentLabel?: string;
  items?: FinancialItem[];
}

export interface NextClassInfo {
  courseCode: string;
  courseName: string;
  room: string;
  timeRange: string;
  dayLabel: string;
  professor: string;
  startsInLabel: string;
  modality: "Presencial" | "Virtual" | "Semipresencial";
}

export interface AssignmentItem {
  id: string;
  title: string;
  courseName: string;
  courseCode?: string;
  professor?: string;
  section?: string;
  dueDateRaw: string;
  dueDateIso?: string;
  pointsLabel?: string;
  description?: string;
  status: "hoy" | "proxima" | "vencida" | "sin_fecha";
  countdownLabel: string;
  courseUrl?: string;
}

export interface ConferenceItem {
  id: string;
  title: string;
  courseName: string;
  courseCode?: string;
  professor?: string;
  section?: string;
  dateRaw: string;
  dateIso?: string;
  timeRaw: string;
  timeFormatted: string;
  duration?: string;
  joinUrl: string;
  status: "hoy" | "proxima" | "pasada" | "sin_fecha";
  countdownLabel: string;
}

export interface CourseItem {
  id: string;
  code: string;
  name: string;
  section: string;
  credits: number;
  room: string;
  schedule: string;
  days: DayKey[];
  startTime: string;
  endTime: string;
  professor: string;
  modality: "Presencial" | "Virtual" | "Semipresencial";
  accent: "blue" | "indigo" | "emerald" | "amber" | "rose" | "violet";
  attendancePct?: number;
  courseUrl?: string;
  assignments?: AssignmentItem[];
  conferences?: ConferenceItem[];
}

export interface GradeItem {
  courseCode: string;
  courseName: string;
  credits: number;
  section?: string;
  period?: string;
  termGroup?: string;
  parcial1: number | null;
  practicas: number | null;
  examenFinal: number | null;
  total: number | null;
  literal: "A" | "B" | "C" | "D" | "F" | "En curso" | string;
  status: "aprobada" | "en_curso" | "pendiente";
}

export interface DebugMeta {
  sourceUrl: string;
  httpStatus: number;
  pageTitle: string;
  fetchedAt: string;
  htmlLength: number;
  phpLinksCount: number;
  totalLinksCount: number;
  syncedPages?: string[];
  scheduleNotice?: string;
  detectedFields: Record<string, string>;
  warnings: string[];
}

export interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  dateLabel?: string;
  author?: string;
}

export interface PendingCourseItem {
  code: string;
  name: string;
  credits: number;
}

export interface OymasDashboardData {
  mode: ConnectionMode;
  student: StudentProfile;
  academic: AcademicSummary;
  financial: FinancialSummary;
  nextClass: NextClassInfo | null;
  courses: CourseItem[];
  assignments?: AssignmentItem[];
  conferences?: ConferenceItem[];
  announcements?: AnnouncementItem[];
  pendingCourses?: PendingCourseItem[];
  grades: GradeItem[];
  portalLinks: PortalLink[];
  debug: DebugMeta;
}

export interface OymasSyncPages {
  profile?: { html: string; url: string };
  asignaturas?: { html: string; url: string };
  assignments?: { html: string; url: string };
  conferences?: { html: string; url: string };
  announcements?: { html: string; url: string };
  grades?: { html: string; url: string };
  finance?: { html: string; url: string };
  schedule?: { html: string; url: string };
}

export interface OymasRequestBody {
  cookie?: string;
  userAgent?: string;
  demo?: boolean;
  html?: string;
  sourceUrl?: string;
  pages?: OymasSyncPages;
  syncToken?: string;
}

export type OymasErrorReason =
  | "SESSION_EXPIRED_OR_CF"
  | "MISSING_COOKIE"
  | "UPSTREAM_ERROR"
  | "INVALID_REQUEST"
  | "NO_SYNCED_DATA";

export interface OymasApiSuccessResponse {
  ok: true;
  syncId?: string;
  data: OymasDashboardData;
}

export interface OymasApiErrorResponse {
  ok: false;
  reason: OymasErrorReason;
  status?: number;
  message: string;
}

export type OymasApiResponse = OymasApiSuccessResponse | OymasApiErrorResponse;
